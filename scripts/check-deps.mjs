// check-deps.mjs — 批量查询 package.json 依赖的最新版本，生成 Markdown 报告
// 用法: node scripts/check-deps.mjs（在项目任意位置运行均可，自动定位项目根）
// 数据源: registry.npmmirror.com（直连快，100 个包约 3 秒）；npmmirror 未收录时回退官方源一次
// 版本线规则: major>=1 按同 major 线取最新稳定版 = 「最新中版本」；npm 最新稳定发布 = 「最新大版本」
// 运行产物: <项目根>/fileLogs/dependency-version-check.md（每次运行全量重新查询，不使用缓存，避免报告使用过期数据；fileLogs 目录不存在时自动创建）
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// 项目名 = 项目根目录名（跨项目复用时报告标题自动跟随目录名）
const PROJECT_NAME = basename(PROJECT_ROOT);
const REG = 'https://registry.npmmirror.com';
const REG_FALLBACK = 'https://registry.npmjs.org';
const HEADERS = { Accept: 'application/vnd.npm.install-v1+json' };
const OUT_FILE = resolve(
  join(PROJECT_ROOT, 'fileLogs'),
  'dependency-version-check.md',
);

const pkg = JSON.parse(
  readFileSync(resolve(PROJECT_ROOT, 'package.json'), 'utf8'),
);
const groups = [
  { key: 'dependencies', list: pkg.dependencies || {} },
  { key: 'devDependencies', list: pkg.devDependencies || {} },
];
const items = groups.flatMap((g) =>
  Object.entries(g.list).map(([name, spec]) => ({ name, spec, type: g.key })),
);

const parseVer = (v) => {
  const m = /^v?(\d+)\.(\d+)\.(\d+)([-+].*)?$/.exec(v);
  return m && { major: +m[1], minor: +m[2], patch: +m[3], pre: Boolean(m[4]) };
};
const cmp = (a, b) =>
  a.major - b.major || a.minor - b.minor || a.patch - b.patch;
const fmt = (v) => `${v.major}.${v.minor}.${v.patch}`;
const maxBy = (list, key) =>
  list.reduce((x, y) => (cmp(key(x), key(y)) >= 0 ? x : y));

async function fetchT(url, ms) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    return await fetch(url, { headers: HEADERS, signal: ac.signal });
  } finally {
    clearTimeout(t);
  }
}

async function fetchPkg(name) {
  let r = await fetchT(`${REG}/${encodeURIComponent(name)}`, 30000);
  if (r.status === 404) {
    // npmmirror 未收录（私有 scope 包），回退官方源
    r = await fetchT(`${REG_FALLBACK}/${encodeURIComponent(name)}`, 45000);
  }
  if (!r.ok)
    throw new Error(
      r.status === 404 ? 'registry 未收录(私有包?)' : `HTTP ${r.status}`,
    );
  const j = await r.json();
  return {
    latest: j['dist-tags']?.latest ?? null,
    versions: Object.keys(j.versions || {}),
  };
}

// 8 并发查询；失败项在末尾串行补跑一轮。返回 { meta: 包名→元数据, failed: 包名→错误信息 }
async function pool(list, size = 8) {
  const meta = new Map();
  const failed = new Map();
  let i = 0,
    done = 0;
  const lane = async () => {
    while (i < list.length) {
      const it = list[i++];
      try {
        meta.set(it.name, await fetchPkg(it.name));
      } catch (e) {
        failed.set(it.name, e.message);
      }
      if (++done % 20 === 0) console.log(`  进度 ${done}/${list.length}`);
    }
  };
  await Promise.all(Array.from({ length: size }, lane));
  if (failed.size) {
    console.log(`补跑 ${failed.size} 个失败项...`);
    for (const [name] of [...failed]) {
      try {
        meta.set(name, await fetchPkg(name));
        failed.delete(name);
      } catch (e) {
        failed.set(name, e.message);
      }
    }
  }
  return { meta, failed };
}

// 探针预检：不通立即退出
try {
  await fetchT(`${REG}/express`, 10000);
  console.log('npmmirror 探针 OK，开始批量查询...');
} catch (e) {
  console.error('npmmirror 探针失败，退出:', e.message);
  process.exit(1);
}

const t0 = Date.now();
console.log(`共 ${items.length} 个依赖，8 并发查询中...`);
const { meta, failed } = await pool(items);

// ---- 分析 ----
function analyze(it, failed) {
  const entry = meta.get(it.name);
  if (!entry)
    return { status: 'unknown', err: failed.get(it.name) || '查询失败' };
  const stable = entry.versions.map(parseVer).filter((v) => v && !v.pre);
  if (!stable.length) return { status: 'unknown', err: '无稳定版本' };
  const baseStr = it.spec.replace(/^[\^~>=<\s]+/, '');
  const base = parseVer(baseStr);
  if (!base) return { status: 'unknown', err: `无法解析声明 \`${it.spec}\`` };
  const exists = entry.versions.includes(baseStr);
  // 同线最新：major>=1 按同 major 线；0.x 按同 major.minor 线
  const sameLine = stable.filter((v) =>
    base.major >= 1
      ? v.major === base.major
      : v.major === 0 && v.minor === base.minor,
  );
  const lineLatest = sameLine.length ? maxBy(sameLine, (v) => v) : base;
  const latest = entry.latest ? parseVer(entry.latest) : null;
  const absLatest = latest && !latest.pre ? latest : maxBy(stable, (v) => v);

  const newerLine = cmp(lineLatest, base) > 0;
  const newerAbsLine =
    base.major >= 1
      ? absLatest.major > lineLatest.major
      : absLatest.major > base.major ||
        (absLatest.major === base.major && absLatest.minor > base.minor);

  let status;
  if (!exists) status = 'missing';
  else if (newerAbsLine) status = 'major';
  else if (newerLine) status = 'minor';
  else status = 'ok';
  return { lineLatest, absLatest, status };
}

const label = {
  ok: '✅ 已最新',
  minor: '⬆️ 线内可升',
  major: '⚠️ 有新大版本线',
  missing: '❗ 声明版本不存在',
  unknown: '❓',
};

const now = new Date().toLocaleString('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour12: false,
});
let md = `# 依赖版本检查报告 — ${PROJECT_NAME}

- 项目：\`${pkg.name}\` v${pkg.version}
- 生成时间：${now}（CST）
- 生成方式：\`node scripts/check-deps.mjs\`
- 数据源：registry.npmmirror.com（install-v1 精简元数据，仅统计稳定版，排除预发布；未收录的私有包回退官方源查询）
- 列说明：
  - **当前声明**：package.json 中的 semver 范围
  - **最新中版本**：当前声明所在版本线内的最新稳定版（major≥1 按同 major 线，0.x 按同 major.minor 线），\`npm update\` 在 ^ 范围内可直接升到
  - **最新大版本**：npm 上最新发布的稳定版本（可能跨 major，升级需评估 breaking changes）
  - 状态：✅ 已最新 / ⬆️ 线内可升级 / ⚠️ 存在更高大版本线 / ❗ 声明版本在 registry 不存在 / ❓ 查询失败
`;

const counters = { ok: 0, minor: 0, major: 0, missing: 0, unknown: 0 };
const majorList = [];
const missingList = [];
for (const g of groups) {
  const rows = items.filter((i) => i.type === g.key);
  md += `\n## ${g.key}（${rows.length} 个）\n\n| 包名 | 当前声明 | 最新中版本（当前线内） | 最新大版本（npm 最新稳定） | 状态 |\n|---|---|---|---|---|\n`;
  for (const it of rows) {
    const a = analyze(it, failed);
    counters[a.status]++;
    if (a.status === 'major')
      majorList.push(`${it.name}: \`${it.spec}\` → ${fmt(a.absLatest)}`);
    if (a.status === 'missing')
      missingList.push(
        `${it.name}: 声明 \`${it.spec}\`（线内实际最新 ${fmt(a.lineLatest)}）`,
      );
    if (a.status === 'unknown') {
      md += `| ${it.name} | \`${it.spec}\` | - | - | ❓ ${a.err} |\n`;
      continue;
    }
    const extra =
      a.status === 'missing' ? `（线内实际最新 ${fmt(a.lineLatest)}）` : '';
    md += `| ${it.name} | \`${it.spec}\` | ${fmt(a.lineLatest)} | ${fmt(a.absLatest)} | ${label[a.status]}${extra} |\n`;
  }
}

md += `\n## 汇总\n
- ✅ 已最新：${counters.ok}
- ⬆️ 线内可升级（minor/patch）：${counters.minor}
- ⚠️ 存在新大版本线：${counters.major}
- ❗ 声明版本不存在：${counters.missing}
- ❓ 查询失败：${counters.unknown}
`;
if (majorList.length)
  md += `\n### ⚠️ 有新大版本线的包\n\n${majorList.map((s) => `- ${s}`).join('\n')}\n`;
if (missingList.length)
  md += `\n### ❗ 声明版本在 registry 不存在的包（install 时会按 ^ 语义解析到线内已有版本或报错，建议修正声明）\n\n${missingList.map((s) => `- ${s}`).join('\n')}\n`;

// 输出目录不存在时自动创建（跨项目复用时目标项目可能没有 fileLogs/）
mkdirSync(dirname(OUT_FILE), { recursive: true });
writeFileSync(OUT_FILE, md, 'utf8');
console.log(
  `报告已生成: ${OUT_FILE}（耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s）`,
);
if (failed.size)
  console.log(
    '查询失败:',
    [...failed.entries()].map(([k, v]) => `${k}(${v})`).join(', '),
  );
