// createRsaPem.mjs — 检查 pem/rsa 下最近一次 RSA 密钥生成时间，超过 30 天自动生成新密钥对
// 密钥目录名使用 MongoDB ObjectId（24 位十六进制）：按 _id 排序规则排序后末尾即最新，且可从目录名反解生成时间
// 用法: node scripts/createRsaPem.mjs（在项目任意位置运行均可，自动定位项目根）
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';

const { Types } = mongoose;

/**
 * 合法的 ObjectId 目录名：24 位十六进制
 * 不用 Types.ObjectId.isValid：它对任意 12 字节字符串也返回 true，目录名场景会误判
 */
const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

/**
 * 确保目录存在：不存在则创建
 * @param {string} dir 目录绝对路径
 * @returns {string} 目录绝对路径（便于继续拼接下级路径）
 */
function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir);
    console.log(`[pem/rsa] 目录不存在，已创建：${dir}`);
  }
  return dir;
}

// 1. 项目根目录下没有 pem 目录则创建
const pemDir = ensureDir(path.join(projectRoot, 'pem'));
// 2. pem 目录下没有 rsa 目录则创建
const rsaDir = ensureDir(path.join(pemDir, 'rsa'));
const getRsaDirList = fs
  .readdirSync(rsaDir)
  .filter((rsaId) => OBJECT_ID_PATTERN.test(rsaId));
// 按 MongoDB _id 排序规则排序：ObjectId 高 4 字节为大端序秒级时间戳，
// 其 24 位十六进制字符串的字典序与 _id 的 BSON 字节序一致，排序后末尾即最新一版密钥
getRsaDirList.sort();
const latestRsaId = getRsaDirList.at(-1);
// 最近生成 rsa 目录的时间：直接从目录名(ObjectId)反解时间戳，不依赖文件系统 ctime（checkout/拷贝会改变 ctime）
const latestTime = latestRsaId
  ? new Types.ObjectId(latestRsaId).getTimestamp().getTime()
  : 0;
const createRsaKey = () => {
  // 目录名使用 MongoDB ObjectId：天然按生成时间有序，可从目录名反解时间戳
  const rsaIdDir = ensureDir(
    path.join(rsaDir, new Types.ObjectId().toHexString()),
  );
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 4096, // 密钥长度
    publicKeyEncoding: {
      type: 'spki', // 公钥格式标准
      format: 'pem', // 输出格式
    },
    privateKeyEncoding: {
      type: 'pkcs8', // 私钥格式标准
      format: 'pem',
      // cipher: 'aes-256-cbc', // 可选：对私钥文件进行加密保护
      // passphrase: 'your-secret-passphrase' // 私钥文件的密码
    },
  });

  // 如果私钥加上了密码,解密的时候也需要加上密码
  // privateDecrypt 同样需要匹配加密时的配置
  // const decrypted = crypto.privateDecrypt({
  //   key: privateKey, // 私钥pem
  //   passphrase: 'your-secret-passphrase', // 如果私钥文件加密了，必须提供此参数
  //   padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
  //   oaepHash: 'sha256'
  // }, encryptedData);

  fs.writeFileSync(path.join(rsaIdDir, 'public-rsa.pem'), publicKey);
  fs.writeFileSync(path.join(rsaIdDir, 'private-rsa.pem'), privateKey);
  fs.writeFileSync(
    path.join(rsaIdDir, 'private-aes.ini'),
    crypto.randomBytes(32).toString('hex'),
  );

  console.log('密钥对生成成功!');
};

if (Date.now() - latestTime > 30 * 24 * 60 * 60 * 1000) {
  createRsaKey();
}
