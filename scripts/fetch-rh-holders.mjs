// Robinhood 链代币持有人数 —— 单独拉，拉完写回 api/_rh-tokens.js 的 h 字段。
//
// 为什么从建库脚本里拆出来：Robinscan 逐个查一个币要 ~700ms，650 个串行就是 10 分钟，
// 中途一断整轮全白跑（建库脚本前面还有 CoinGecko / GeckoTerminal 的几分钟）。
// 这个脚本只干一件事，且每完成一批就落盘缓存，断了再跑接着来。
//
// 用法：node scripts/fetch-rh-holders.mjs          （补齐缺的，写回数据库）
//      node scripts/fetch-rh-holders.mjs --all     （连已有的也重新拉一遍，刷新旧值）
//      node scripts/fetch-rh-holders.mjs --limit 200
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..');
const DB = path.join(ROOT, 'api', '_rh-tokens.js');
const CACHE = path.join(ROOT, 'scripts', '.rh-holders-cache.json');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36';
const ALL = process.argv.includes('--all');
const LIMIT = (() => { const i = process.argv.indexOf('--limit'); return i > 0 ? Number(process.argv[i + 1]) : Infinity; })();
// 并发 4：实测单个 ~700ms，串行太慢；再高 Robinscan 就开始丢请求了。
const CONC = 4;

const get = async (u, ms = 12000) => {
  const r = await fetch(u, { headers: { 'User-Agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
};

// ── 读数据库 ──
const raw = fs.readFileSync(DB, 'utf8');
const head = raw.slice(0, raw.indexOf('export default '));
const db = JSON.parse(raw.slice(raw.indexOf('{', raw.indexOf('export default ')), raw.lastIndexOf(';')));
console.log('数据库', db.tokens.length, '个代币，已有持有人数', db.tokens.filter(t => t.h != null).length);

// ── 读缓存（断点续跑的关键）──
let cache = {};
try { cache = JSON.parse(fs.readFileSync(CACHE, 'utf8')); console.log('缓存命中', Object.keys(cache).length, '个'); } catch { /* 第一次跑没有缓存 */ }
const saveCache = () => fs.writeFileSync(CACHE, JSON.stringify(cache));

// ── 先扫榜单：一次 50 个，比逐个问快得多 ──
let bulk = 0;
for (const [p, pages] of [['stocks', 6], ['tokens', 2]]) {
  for (let i = 1; i <= pages; i++) {
    try {
      const jj = await get(`https://robinscan.io/api/${p}?page=${i}&pageSize=50`);
      for (const t of jj.items || []) {
        const a = (t.address || '').toLowerCase();
        if (a && t.holderCount != null) { cache[a] = t.holderCount; bulk++; }
      }
      if ((jj.items || []).length < 50) break;
    } catch (e) { console.log('榜单', p, i, e.message); }
  }
}
saveCache();
console.log('榜单覆盖', bulk, '个');

// ── 剩下的逐个问 ──
const todo = db.tokens
  .filter(t => t.a && (ALL || cache[t.a] == null))
  .slice(0, LIMIT === Infinity ? undefined : LIMIT)
  .map(t => t.a);
console.log('待逐个补', todo.length, '个，并发', CONC, '，预计', Math.ceil(todo.length * 0.7 / CONC / 60), '分钟');

let done = 0, fail = 0, i = 0;
const t0 = Date.now();
await Promise.all(Array.from({ length: CONC }, async () => {
  while (i < todo.length) {
    const a = todo[i++];
    try {
      const jj = await get(`https://robinscan.io/api/tokens/${a}`);
      if (jj?.holderCount != null) { cache[a] = jj.holderCount; done++; } else fail++;
    } catch { fail++; }
    // 每 40 个落一次盘：断在哪儿都不用重来
    if ((done + fail) % 40 === 0) {
      saveCache();
      const el = (Date.now() - t0) / 1000;
      console.log(`  ${done + fail}/${todo.length} 成功 ${done} 失败 ${fail} · ${el.toFixed(0)}s · 剩约 ${Math.ceil((todo.length - done - fail) * el / (done + fail) / 60)} 分钟`);
    }
  }
}));
saveCache();
console.log('逐个补完：成功', done, '失败', fail, '耗时', Math.round((Date.now() - t0) / 1000), '秒');

// ── 写回数据库 ──
let wrote = 0;
for (const t of db.tokens) {
  const h = cache[t.a];
  if (h != null) { t.h = h; wrote++; }
}
db.holdersAt = new Date().toISOString();
fs.writeFileSync(DB, head + 'export default ' + JSON.stringify(db) + ';\n');
console.log('写回', DB);
console.log('持有人数覆盖', wrote, '/', db.tokens.length, `（${(wrote / db.tokens.length * 100).toFixed(0)}%）`);
