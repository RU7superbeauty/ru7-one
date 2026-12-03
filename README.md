# RU7 Dashboard

开源的加密 + 美股市场数据看板：实时行情、合约数据（OI / 费率 / 多空比 / 爆仓）、链上大户与持仓分析、预测市场、Hyperliquid、DeFi LP，以及 AI 问答 / 选股。纯静态前端 + Vercel Serverless Functions，无需构建。

An open-source crypto + US-equity market dashboard (live prices, derivatives, on-chain analytics, prediction markets, Hyperliquid, DeFi LP, AI Q&A). Static frontend + Vercel serverless functions, no build step. UI is Chinese-first with an English layer (`/en`).

> ⚠️ 本项目展示的所有数据与 AI 输出仅供参考，**不构成任何投资建议**。Information only — not investment advice.

## 目录结构

```
public/        静态页面（首页、/stocks 美股终端、/hyperliquid、/polymarket、/holders、/coin、/lp …）
api/           Vercel Functions：行情、衍生品、链上、美股、AI 等数据接口
mcp/           MCP server，把看板数据暴露给 Claude / Cursor 等 AI 客户端
scripts/       本地辅助脚本（生成 Robinhood 代币表等）
vercel.json    路由、缓存头、Cron
```

## 部署（Vercel）

1. Fork 本仓库，在 Vercel 中 Import。Framework 选 **Other**，构建命令已写在 `vercel.json`，无需修改。
2. 参照 [`.env.example`](.env.example) 在 Vercel → Settings → Environment Variables 填入你需要的 key。**全部可选**：没配置的数据源会显示「未配置」，不影响其它板块。
3. 部署完成后访问你的域名即可。

本地开发：

```bash
npm i -g vercel
cp .env.example .env.local   # 填入 key
vercel dev                   # http://localhost:3000
```

## 数据源

| 板块 | 数据源 | 需要的变量 |
|---|---|---|
| 现货 / 合约行情 | Binance、Bybit、OKX、HTX、Upbit、Bithumb、Hyperliquid、Aster、CoinGecko 等公开 API | 无 |
| 合约数据（OI、费率、多空比、爆仓） | Coinglass | `CG_API_KEY` |
| 大户动向 / 资金流 | Etherscan | `ETHERSCAN_API_KEY` |
| ETF 资金流 | SoSoValue | `SOSOVALUE_API_KEY` |
| 美股行情 | Yahoo Finance（公开） | 无 |
| 美股新闻 / 财报 / 基本面 | Finnhub、Alpha Vantage、SEC EDGAR | `FINNHUB_API_KEY` 等 |
| 预测市场 | Polymarket（公开） | 无 |
| DEX | DexScreener、GeckoTerminal（公开） | 无 |
| AI 问答 / 选股 / 翻译 | DeepSeek 或 Anthropic | `DEEPSEEK_API_KEY` / `ANTHROPIC_API_KEY` |
| 推特持仓蒸馏 / 热点叙事 | xAI Grok | `XAI_API_KEY`、`HOT_KOLS` |

使用第三方数据时请遵守各数据源的服务条款，部分付费接口不允许二次分发。

### 不在本仓库的部分

首页的「信号」卡片和 AI 对话依赖一个独立的 Cloudflare Worker（`/api/sig/*`、`/api/bot1/chat`），本仓库不包含。不部署 Worker 时这两块会显示为空，其余功能正常。如需接入，把 `vercel.json` 中的 `https://YOUR-WORKER.workers.dev` 换成你的 Worker 地址，并设置 `SIGNALS_WORKER_URL`。

## MCP server

`mcp/` 把行情、合约、链上等工具暴露给支持 MCP 的 AI 客户端：

```bash
cd mcp && npm i
RU7_API_BASE=https://your-domain.com node server.js
```

## 安全提示

- `api/` 下的 AI 类接口（`ai-screen`、`ai-stock-take`、`grok-x`、`kol-portfolio`、`translate`、`hot-digest`）和 `api/tool/*` **没有鉴权**，只依赖 CDN 缓存。公开部署时，别人可以换参数绕过缓存直接消耗你的 API 额度。建议在 Vercel Firewall 里配置限流，并在各 AI 平台设置用量上限。
- `api/bybit-closed-pnl` 会把 `BYBIT_API_KEY` 对应账户的已平仓盈亏**公开展示**。不需要就别配置；需要的话请用只读子账户。
- 不要把 `.env*` 提交进仓库（已在 `.gitignore` 中排除）。

## 统计

`public/analytics.js` 内置 GA4 埋点，默认关闭。填入你自己的 `GA4_MEASUREMENT_ID` 并把域名加进 `PROD_HOST_REGEX` 即可启用。

## 图片素材

`public/img/` 与 `public/logo.jpg` 为占位图，可替换为你自己有权使用的图片。

## License

[GNU AGPL-3.0](LICENSE)。如果你修改本项目并以网络服务形式对外提供，需要按 AGPL 第 13 条向用户提供对应的源代码。
