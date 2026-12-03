// Vercel serverless: proxy Binance Alpha token list (CORS workaround)
// GET /api/alpha          → 原样透传（holders.html 等页面用到 holders/liquidity/fdv/count24h 等全字段）
// GET /api/alpha?slim=1   → 只保留看板真正用到的 11 个字段 + 收敛浮点精度（836KB → ~120KB）
//                           上游价格是 30+ 位小数字符串，光精度就占掉一大块体积。

// 行情页(index.html)实际读到的字段，其余（iconUrl/chainIconUrl/rwaInfo/tokenId…）一律丢弃
const SLIM_FIELDS = [
  'symbol', 'name', 'chainName', 'contractAddress', 'alphaId',
  'offline', 'cexOffDisplay',
];
// 数值字段：字符串 → 收敛精度后的数字
const NUM_FIELDS = ['price', 'percentChange24h', 'volume24h', 'marketCap'];
// 积分倍数 / 空投 / TGE 状态。行情页的"积分/空投"列要用，之前漏在 slim 之外，
// 导致该列恒为空。为省体积只在非默认值时才输出（mulPoint 默认 1，两个 flag 默认 false）。
function addStatus(out, row) {
  const mp = +row.mulPoint;
  if (isFinite(mp) && mp > 1) out.mulPoint = mp;
  if (row.onlineAirdrop) out.onlineAirdrop = true;
  if (row.onlineTge) out.onlineTge = true;
}

// 价格保留 8 位有效数字（够 meme 币的 0.000001234 级别），成交额/市值保留 2 位小数
function trimNum(key, v) {
  const n = +v;
  if (!isFinite(n) || n === 0) return 0;
  if (key === 'price') return +n.toPrecision(8);
  if (key === 'percentChange24h') return +n.toFixed(2);
  return Math.round(n * 100) / 100;
}

function slim(row) {
  const out = {};
  for (const k of SLIM_FIELDS) if (row[k] !== undefined && row[k] !== null) out[k] = row[k];
  for (const k of NUM_FIELDS) out[k] = trimNum(k, row[k]);
  addStatus(out, row);
  return out;
}

export default async function handler(req, res) {
  try {
    const r = await fetch(
      'https://www.binance.com/bapi/defi/v1/public/wallet-direct/buw/wallet/cex/alpha/all/token/list',
      {
        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
        // 没有超时的话上游卡住会一直挂到平台上限，把这个函数的额度耗光
        signal: AbortSignal.timeout(15000),
      }
    );
    const data = await r.json();
    res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');
    res.setHeader('Access-Control-Allow-Origin', '*');

    const wantSlim = req.query?.slim === '1' || req.query?.slim === 'true';
    if (wantSlim && data?.code === '000000' && Array.isArray(data.data)) {
      return res.status(200).json({
        code: '000000',
        success: true,
        slim: true,
        data: data.data.map(slim),
      });
    }
    res.status(200).json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
