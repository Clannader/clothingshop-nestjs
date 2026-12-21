/**
 * Create by oliver.wu 2026/12/15
 */
import { Injectable, Inject } from '@nestjs/common';
import { CommonResult, DeleteResultDto } from '@/common/dto';
import { UserTokenSchemaService } from '@/entities/services';
import { UserToken, UserTokenDocument } from '@/entities/schema';

import { crc32 } from 'node:zlib';
import { createHash, randomBytes } from 'node:crypto';

/** 随机段长度（30 位 Base62） */
const RANDOM_LENGTH: number = 30;

/** token 前缀 → 类别映射 */
const TOKEN_PREFIXES = Object.freeze({
  cmp_: Object.freeze({
    tokenType: 'classic',
    label: 'Personal access token (classic)',
  }),
  cms_pat_: Object.freeze({
    tokenType: 'fine_grained',
    label: 'Fine-grained personal access token',
  }),
  cmo_: Object.freeze({ tokenType: 'oauth', label: 'OAuth access token' }),
  cmu_: Object.freeze({
    tokenType: 'user_to_server',
    label: 'User-to-server token',
  }),
  cms_: Object.freeze({
    tokenType: 'server_to_server',
    label: 'Server-to-server token',
  }),
  cmr_: Object.freeze({ tokenType: 'refresh', label: 'OAuth refresh token' }),
});

/** checksum 段长度（CRC32 的 uint32 用 6 位 Base62 足够：62^6 ≈ 5.7e10 > 2^32 ≈ 4.3e9） */
const CHECKSUM_LENGTH = 6;

/** Base62 字母表 */
const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

@Injectable()
export class UserTokenService {
  generateToken(prefix = 'cmp_') {
    // 考虑要不要拆分一个类专门写token生成
    const tokenId = `token_${randomBytes(6).toString('hex')}`;
    const token = this.getTokenString(prefix);
    const tokenStore = {
      tokenId,
      digest: this.sha256Digest(token),
      // user,
      // tokenType,
      prefix,
      // scopes: [...scopes],
      // permissions: [...permissions],
      // clientId,
      // issuedAt,
      // expiresAt: issuedAt + ttlMs,
      // lastUsedAt: issuedAt,
      // revoked: false,
      // revokedAt: null,
    };
    console.log(tokenStore);
    return token;
  }

  deleteToken() {}

  modifyToken() {}

  private getTokenString(prefix = 'cmp_') {
    if (!Object.prototype.hasOwnProperty.call(TOKEN_PREFIXES, prefix)) {
      throw new TypeError(
        `generateToken: 未知 token 前缀 ${JSON.stringify(prefix)}`,
      );
    }
    const payload = this.randomBase62(RANDOM_LENGTH);
    const checksum = this.computeChecksum(prefix + payload);
    return prefix + payload + checksum;
  }

  private sha256Digest(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private toBase62(num: number, length: number) {
    if (!Number.isInteger(num) || num < 0) {
      throw new TypeError(`toBase62: num 必须为非负整数，收到 ${num}`);
    }
    if (!Number.isInteger(length) || length <= 0) {
      throw new TypeError(`toBase62: length 必须为正整数，收到 ${length}`);
    }
    let n = num;
    let out = '';
    do {
      out = BASE62[n % 62] + out;
      n = Math.floor(n / 62);
    } while (n > 0);
    return out.padStart(length, '0');
  }

  private randomBase62(length: number) {
    if (!Number.isInteger(length) || length <= 0) {
      throw new TypeError(`randomBase62: length 必须为正整数，收到 ${length}`);
    }
    let out = '';
    while (out.length < length) {
      for (const byte of randomBytes(length)) {
        if (byte < 248) out += BASE62[byte % 62];
        if (out.length === length) break;
      }
    }
    return out;
  }

  private computeChecksum(payload: string) {
    return this.toBase62(crc32(payload), CHECKSUM_LENGTH);
  }
}
