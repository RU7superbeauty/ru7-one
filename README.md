# RU7 Dashboard

开源的加密 + 美股市场数据看板：实时行情、合约数据（OI / 费率 / 多空比 / 爆仓）、链上大户与持仓分析、预测市场、Hyperliquid、DeFi LP，以及 AI 问答 / 选股。纯静态前端 + Vercel Serverless Functions，无需构建。

An open-source crypto + US-equity market dashboard (live prices, derivatives, on-chain analytics, prediction markets, Hyperliquid, DeFi LP, AI Q&A). Static frontend + Vercel serverless functions, no build step. UI is Chinese-first with an English layer (`/en`).

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FRU7superbeauty%2Fru7-one)

> ⚠️ 本项目展示的所有数据与 AI 输出仅供参考，**不构成任何投资建议**。Information only — not investment advice.

## 目录结构

```
public/        静态页面（首页、/stocks 美股终端、/hyperliquid、/polymarket、/holders、/coin、/lp …）
public/js/     首页脚本，按板块拆分（core / market / signals / chat / hot / futures …，init.js 最后加载）
api/           Vercel Functions：行情、衍生品、链上、美股、AI 等数据接口
mcp/           MCP server，把看板数据暴露给 Claude / Cursor 等 AI 客户端
scripts/       本地辅助脚本（生成 Robinhood 代币表等）
vercel.json    路由、缓存头、Cron
```

## 部署（Vercel）

1. 点上方的 **Deploy with Vercel** 按钮，或 Fork 本仓库后在 Vercel 中 Import。Framework 选 **Other**，构建命令已写在 `vercel.json`，无需修改。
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

首页的「信号」卡片和 AI 对话依赖一个独立的后端（原项目用的是 Cloudflare Worker），本仓库不包含。没配置时这两块会显示「未配置」，其余功能正常。

如需接入，设置环境变量 `SIGNALS_WORKER_URL` 指向你的后端即可，它需要提供两个接口：

- `GET  {SIGNALS_WORKER_URL}/api/signals/{type}`：返回对应信号的 JSON
- `POST {SIGNALS_WORKER_URL}/api/bot1/chat`：接收 `{ message, history, lang }`，返回 `{ response, model }`

## MCP server

`mcp/` 把行情、合约、链上等工具暴露给支持 MCP 的 AI 客户端：

```bash
cd mcp && npm i
RU7_API_BASE=https://your-domain.com node server.js
```

## 开发约定

- **无构建**：`public/` 下都是直接被浏览器加载的普通脚本，共享全局作用域。首页脚本在 `public/js/`，加载顺序写在 `index.html` 里，`init.js` 必须排最后。
- **往 HTML 里拼数据**：文本和属性值用 `esc(x)`；放进内联事件（`onclick="fn(...)"`）里的实参用 `jsArg(x)`，不要手写 `'${esc(x)}'`——HTML 属性会先把实体解码，引号会漏进 JS。
- **代码检查**：`npx eslint@9 .`（配置在 `eslint.config.mjs`，不需要安装依赖）。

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
