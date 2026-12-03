// 全局主题切换 — light/dark 模式
// 用法: 在每个 HTML 的 <head> 顶部加 <script src="/theme.js"></script>
// 自动: 应用保存的主题、注入 light 覆盖 CSS、注入浮动切换按钮、持久化到 localStorage
(function () {
  const KEY = 'ru7-theme';
  const root = document.documentElement;
  const saved = (function () { try { return localStorage.getItem(KEY); } catch { return null; } })();
  const initial = saved === 'light' ? 'light' : 'dark';
  root.setAttribute('data-theme', initial);

  // ────────────────────────────────────────────────────────────────
  // Light 模式 — 精修调色板（参考 TradingView / Coinglass / Linear）
  // 暖灰底 + 纯白卡片 + 中性蓝灰文字 + 加深红绿但不刺眼
  // ────────────────────────────────────────────────────────────────
  const LIGHT_CSS = `
[data-theme="light"]{
  /* Palette — 参考 Coinglass / Binance 行业标准 */
  --bg:#f9f9f9;            /* 页面底色，Coinglass 同款 */
  --bg2:#eff2f5;           /* 表头 / hover，Coinglass tableHead 同款 */
  --surface:#ffffff;       /* 卡片底 */
  --surface2:#f5f5f5;      /* 副卡片，Coinglass tcard 同款 */
  --border:#dfdfdf;        /* divider，Coinglass progridDivider 同款 */
  --border2:#c4c8ce;       /* 强边框 */
  --mint:#14b8a6;
  --mint-dim:rgba(20,184,166,.10);
  --pink:#db2777;
  --pink-dim:rgba(219,39,119,.08);
  --rose:#be185d;
  --orange:#ea580c;
  --text:#1a1a1a;
  --text2:#525866;
  --text3:#9aa0aa;
  --white:#0b0e11;
  --green:#22c55e;
  --green-dim:rgba(34,197,94,.08);
  --green-bg:rgba(34,197,94,.12);
  --red:#ef4444;
  --red-dim:rgba(239,68,68,.08);
  --red-bg:rgba(239,68,68,.12);
  --yellow:#eab308;
  --r:6px;
  --r2:10px;
  --bg-elevated:#ffffff;
  --accent:#14b8a6;
  --accent-dim:rgba(20,184,166,.10);
  --radius:6px;
}
[data-theme="light"]{color-scheme:light}
[data-theme="dark"]{color-scheme:dark}
[data-theme="light"] body{background:var(--bg);color:var(--text)}

/* ── 子页顶栏 / 卡片（holders / hyper / polymarket / coin）── */
[data-theme="light"] .top-sticky{background:var(--bg)!important;border-bottom-color:var(--border)!important}
[data-theme="light"] .top-sticky .top{background:transparent!important;border-bottom-color:transparent!important}
[data-theme="light"] .fw-panel{box-shadow:0 8px 32px rgba(15,23,42,.12)!important}
[data-theme="light"] .wf-row.wf-big{background:rgba(15,23,42,.02)!important}
[data-theme="light"] .wf-row.wf-mega{background:rgba(20,184,166,.04)!important}
[data-theme="light"] .bb-frame{background:var(--surface)!important;border-color:var(--border)!important}
[data-theme="light"] #fhChart,[data-theme="light"] #liqCanvas{background:var(--bg)}
[data-theme="light"] .mob-nav{box-shadow:0 -4px 16px rgba(15,23,42,.08)!important}
[data-theme="light"] .change-core{border-color:rgba(20,184,166,.25)!important}

/* ── 通用：覆盖硬编码 dark-only 背景 ── */
/* .cd-h 在 index.html 用了 dark gradient */
[data-theme="light"] .cd-h{background:linear-gradient(145deg,#ffffff 0%,#f7f8fa 100%)!important}
/* 顶部 status 等内嵌 rgba dark */
[data-theme="light"] .top{background:#ffffff!important;border-bottom-color:var(--border)!important}
[data-theme="light"] .top h1{color:var(--white)!important}
[data-theme="light"] .top .tabs button{color:var(--text2)!important}
[data-theme="light"] .top .tabs button.on{color:var(--mint)!important}
[data-theme="light"] .top .st{color:var(--text2)!important}

/* 表头 sticky — Coinglass tableHead/tableHove 同款 */
[data-theme="light"] th{background:#eff2f5!important;color:var(--text2)!important;border-bottom-color:var(--border)!important}
[data-theme="light"] td{border-top-color:var(--border)!important}
[data-theme="light"] tr:hover td{background:#eff2f5!important}

/* Banner — 关键修复：原 CSS 给 img 设了 opacity:.45/.4（dark 下让图融入暗底）
   light 下白底配 45% 透明 = 严重糊化。这里强制 opacity:1，并提一点饱和度让插画饱满 */
[data-theme="light"] .tab-banner img,
[data-theme="light"] .page-banner img{
  opacity:1!important;
  filter:saturate(1.15) contrast(1.04)!important
}
[data-theme="light"] .tab-banner .tb-overlay,
[data-theme="light"] .page-banner .pb-overlay,
[data-theme="light"] .page-banner .pb-ov{background:transparent!important;color:#fff!important}
[data-theme="light"] .tab-banner .tb-title,
[data-theme="light"] .page-banner .pb-t{
  color:#fff!important;
  text-shadow:0 2px 6px rgba(0,0,0,.85),0 0 14px rgba(0,0,0,.55)!important
}
[data-theme="light"] .tab-banner .tb-sub,
[data-theme="light"] .page-banner .pb-s{
  color:rgba(255,255,255,.95)!important;
  text-shadow:0 1px 5px rgba(0,0,0,.85),0 0 10px rgba(0,0,0,.5)!important
}

/* Chat 面板 */
[data-theme="light"] .chat-hd,[data-theme="light"] .chat-msgs,[data-theme="light"] .chat-input{
  background:var(--surface)!important;border-color:var(--border)!important
}
[data-theme="light"] .chat-msg.bot{background:var(--bg2)!important;color:var(--text)!important}
[data-theme="light"] .chat-msg.user{background:var(--mint-dim)!important;color:var(--text)!important}

/* Modal 黑色蒙版 → 半透白 */
[data-theme="light"] .modal-bg,[data-theme="light"] .modal-backdrop,[data-theme="light"] .alert-modal-bg{
  background:rgba(15,23,42,.35)!important;backdrop-filter:blur(2px)
}
/* 选股按钮（select chain）等小元素 */
[data-theme="light"] .ct{background:var(--surface)!important;border-color:var(--border)!important;color:var(--text2)!important}
[data-theme="light"] .ct.on{background:var(--mint-dim)!important;color:var(--mint)!important;border-color:var(--mint)!important}
/* search 下拉 */
[data-theme="light"] .search-results,[data-theme="light"] .sr-item{background:var(--surface)!important;border-color:var(--border)!important;color:var(--text)!important}
[data-theme="light"] .sr-item:hover{background:var(--bg2)!important}
/* fr 进度条颜色 */
[data-theme="light"] .fr .b{opacity:.85}
/* 区段标题 */
[data-theme="light"] .sh{color:var(--white)!important}
[data-theme="light"] .sh .hint{color:var(--text3)!important}
/* hint-h 提示行 */
[data-theme="light"] .hint-h{color:var(--text3)!important;border-bottom-color:var(--border)!important}

/* 各信号 card 在 dark 下 hover 用 rgba(0,0,0,.25) 阴影 */
[data-theme="light"] .sc:hover,[data-theme="light"] .cd:hover{box-shadow:0 2px 10px rgba(15,23,42,.06)!important}
[data-theme="light"] .sc,[data-theme="light"] .cd{box-shadow:0 1px 2px rgba(15,23,42,.04)}

/* 输入框 / select */
[data-theme="light"] input,[data-theme="light"] select,[data-theme="light"] textarea{
  background:var(--surface)!important;color:var(--text)!important;border-color:var(--border)!important
}
[data-theme="light"] input::placeholder,[data-theme="light"] textarea::placeholder{color:var(--text3)!important}

/* 按钮 */
[data-theme="light"] button.ct,[data-theme="light"] button.tb2,[data-theme="light"] .back{
  background:var(--surface)!important;color:var(--text2)!important;border-color:var(--border)!important
}
[data-theme="light"] button.ct.on{background:var(--mint-dim)!important;color:var(--mint)!important;border-color:var(--mint)!important}

/* watchlist strip */
[data-theme="light"] .wl-strip{background:var(--surface)!important;border-color:var(--border)!important}
[data-theme="light"] .wl-item{background:var(--bg2)!important;color:var(--text)!important;border-color:var(--border)!important}

/* macroStrip / status badges */
[data-theme="light"] .mi,[data-theme="light"] .stat,[data-theme="light"] .ind{background:var(--surface)!important;border-color:var(--border)!important}
[data-theme="light"] .ms{background:transparent!important}

/* 涨跌徽章/底色 — 与 dark 一致的 #22c55e/#ef4444，only 调透明度 */
[data-theme="light"] .glow-g,[data-theme="light"] tr.glow-g td{background:rgba(34,197,94,.07)!important}
[data-theme="light"] .glow-r,[data-theme="light"] tr.glow-r td{background:rgba(239,68,68,.07)!important}
[data-theme="light"] .b-long{background:rgba(34,197,94,.12)!important;color:#16a34a!important}
[data-theme="light"] .b-short{background:rgba(239,68,68,.12)!important;color:#dc2626!important}
[data-theme="light"] .b-bin{background:rgba(234,88,12,.12)!important;color:#c2410c!important}
[data-theme="light"] .b-bybit{background:rgba(219,39,119,.12)!important;color:#be185d!important}
[data-theme="light"] .b-okx{background:rgba(20,184,166,.12)!important;color:#0d9488!important}
[data-theme="light"] .b-hype{background:rgba(20,184,166,.14)!important;color:#0d9488!important}
[data-theme="light"] .badge-on{background:rgba(20,184,166,.14)!important;color:var(--mint)!important}
[data-theme="light"] .badge-off{background:rgba(154,163,178,.14)!important;color:var(--text3)!important}
[data-theme="light"] .badge-spot{background:rgba(34,197,94,.12)!important;color:#16a34a!important}
[data-theme="light"] .badge-chain{background:rgba(20,184,166,.10)!important;color:#0d9488!important}

/* sym hover */
[data-theme="light"] .sym{color:var(--text)!important}
[data-theme="light"] .sym:hover{color:var(--mint)!important}

/* 进度条 (.bw / .b) 底色 */
[data-theme="light"] .bw{background:#e5e7eb!important}

/* 通用 rgba(255,255,255,.X) text — 在 light 下统一变深色（弱化文字也要可见）*/
[data-theme="light"] [style*="rgba(255,255,255,.85)"],
[data-theme="light"] [style*="rgba(255, 255, 255, 0.85)"]{color:var(--text)!important}
[data-theme="light"] [style*="rgba(255,255,255,.75)"],
[data-theme="light"] [style*="rgba(255, 255, 255, 0.75)"]{color:var(--text2)!important}
[data-theme="light"] [style*="rgba(255,255,255,.55)"],
[data-theme="light"] [style*="rgba(255, 255, 255, 0.55)"]{color:var(--text3)!important}
[data-theme="light"] [style*="rgba(255,255,255,.45)"],
[data-theme="light"] [style*="rgba(255, 255, 255, 0.45)"]{color:var(--text3)!important}
/* 极弱 12% 白用作水印 / Caveat 字体 → light 下转为极弱黑 */
[data-theme="light"] [style*="rgba(255,255,255,.12)"],
[data-theme="light"] [style*="rgba(255, 255, 255, 0.12)"]{color:rgba(15,23,42,.10)!important}

/* hyperliquid.html 内 hardcoded 白字 / 白底 selectors */
[data-theme="light"] .hot-card .hc-meta{color:var(--text2)!important}
[data-theme="light"] .xyz-cat-tag{background:rgba(15,23,42,.06)!important;color:var(--text2)!important}
[data-theme="light"] .wf-row.wf-big{background:rgba(15,23,42,.025)!important}
[data-theme="light"] .lev-t,[data-theme="light"] .wp-lev .lev-mid,
[data-theme="light"] .wp-lev .lev-high,[data-theme="light"] .wp-lev .lev-extreme{
  /* 这些已经用了 var(--orange/yellow/red) 文字 + rgba 浅底，仍然 OK */
}

/* 顶部 watermark 关闭按钮 — 弹窗底是黑的，按钮保持白字 */

/* 表头 sticky background fix（之前已加，这里再保险）*/
[data-theme="light"] th{background:#eff2f5!important}

/* logo 不需要反相，但若太抢戏可加柔化 */
[data-theme="light"] img[src*="logo"]{filter:none}
/* .tab-banner img filter is set in banner block above */

/* scrollbar — Chromium */
[data-theme="light"] ::-webkit-scrollbar{width:10px;height:10px}
[data-theme="light"] ::-webkit-scrollbar-track{background:var(--bg)}
[data-theme="light"] ::-webkit-scrollbar-thumb{background:#cbd0d8;border-radius:5px}
[data-theme="light"] ::-webkit-scrollbar-thumb:hover{background:#a8aebb}

/* 选择高亮 */
[data-theme="light"] ::selection{background:rgba(8,145,178,.20);color:var(--text)}

/* src-tag 在 light 下的对比 */
[data-theme="light"] .src-tag{background:var(--bg2)!important}

/* stocks 终端 sticky 区 / 图表 tooltip */
[data-theme="light"] .f9-head{background:color-mix(in srgb,var(--bg) 96%,transparent)!important}
[data-theme="light"] .chart-wrap .ctip{background:color-mix(in srgb,var(--surface) 96%,transparent)!important;border-color:var(--border)!important}
[data-theme="light"] .gate{background:color-mix(in srgb,var(--bg) 88%,transparent)!important}

/* coinank 页面 sym/td 已用 var，无需特别覆盖 */

/* 开屏欢迎弹窗：.welcome-box 背景写死了 #161616，light 下文字不可见 */
[data-theme="light"] .welcome-mask{background:rgba(15,23,42,.40)!important}
[data-theme="light"] .welcome-box{
  background:linear-gradient(145deg,#ffffff 0%,#f5f6f8 100%)!important;
  border-color:var(--border)!important;
  box-shadow:0 24px 64px rgba(15,23,42,.18)!important
}
[data-theme="light"] .wm-close{background:rgba(0,0,0,.08)!important;color:var(--text2)!important}
[data-theme="light"] .wm-close:hover{background:rgba(0,0,0,.15)!important;color:var(--text)!important}
[data-theme="light"] .wm-story{color:var(--text)!important}
[data-theme="light"] .wm-sub{color:var(--text3)!important}
[data-theme="light"] .wm-divider{background:linear-gradient(90deg,transparent,var(--border),transparent)!important}
[data-theme="light"] .wm-sign-date{color:var(--text3)!important}
[data-theme="light"] .wm-enter{color:#fff!important;background:linear-gradient(135deg,var(--mint),#0d9488)!important}

/* 主题切换按钮 — 优先嵌入 .top 顶栏 (.ru7-theme-toggle.in-nav)，无 .top 时浮动在右上角 */
.ru7-theme-toggle{
  cursor:pointer;user-select:none;line-height:1;
  border-radius:5px;border:1px solid var(--border);background:var(--surface);
  color:var(--text2);
  display:inline-flex;align-items:center;justify-content:center;
  transition:transform .12s,border-color .12s,color .12s;
}
.ru7-theme-toggle:hover{color:var(--mint);border-color:var(--mint)}
.ru7-theme-toggle.in-nav{
  width:26px;height:26px;font-size:13px;flex-shrink:0;
}
.ru7-theme-toggle.floating{
  position:fixed;top:8px;right:8px;z-index:9999;
  width:32px;height:32px;font-size:15px;
  box-shadow:0 2px 8px rgba(15,23,42,.18);
}
[data-theme="dark"] .ru7-theme-toggle.floating{box-shadow:0 2px 8px rgba(0,0,0,.45)}
@media print{.ru7-theme-toggle{display:none}}
`;
  const styleEl = document.createElement('style');
  styleEl.id = 'ru7-theme-css';
  styleEl.textContent = LIGHT_CSS;
  (document.head || document.documentElement).appendChild(styleEl);

  function applyThemeMeta(t) {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = t === 'light' ? '#f9f9f9' : '#0a0a0a';
    root.style.colorScheme = t === 'light' ? 'light' : 'dark';
  }

  function setTheme(t) {
    root.setAttribute('data-theme', t);
    applyThemeMeta(t);
    try { localStorage.setItem(KEY, t); } catch {}
    const btn = document.getElementById('ru7-theme-toggle');
    if (btn) {
      btn.textContent = t === 'light' ? '🌙' : '☀️';
      btn.title = t === 'light' ? '切换到夜间' : '切换到日间';
    }
    // 通知页面：iframe / canvas 等内嵌组件随主题重载
    try { window.dispatchEvent(new CustomEvent('ru7-theme-change', { detail: { theme: t } })); } catch {}
    _themeListeners.forEach((fn) => { try { fn(t); } catch (e) { console.warn('[ru7-theme]', e); } });
  }
  applyThemeMeta(initial);
  window.ru7SetTheme = setTheme;
  window.ru7EmbedTheme = function () {
    return root.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  };
  const _themeListeners = new Set();
  window.ru7OnThemeChange = function (fn) {
    if (typeof fn === 'function') _themeListeners.add(fn);
    return () => _themeListeners.delete(fn);
  };
  window.ru7ToggleTheme = function () {
    setTheme(root.getAttribute('data-theme') === 'light' ? 'dark' : 'light');
  };

  function injectButton() {
    if (document.getElementById('ru7-theme-toggle')) return;
    const b = document.createElement('button');
    b.id = 'ru7-theme-toggle';
    b.type = 'button';
    b.onclick = window.ru7ToggleTheme;
    b.textContent = root.getAttribute('data-theme') === 'light' ? '🌙' : '☀️';
    b.title = root.getAttribute('data-theme') === 'light' ? '切换到夜间' : '切换到日间';
    // 优先放进 .top 顶栏（一般在状态指示器附近），找不到时浮动右上
    const top = document.querySelector('.top');
    if (top) {
      b.className = 'ru7-theme-toggle in-nav';
      // 插到 .top 末尾（紧贴右侧已有按钮如「暂停」）
      const actions = top.querySelector('.top-actions');
      if (actions) {
        actions.appendChild(b);
      } else {
        const lastBtn = top.querySelector('button:last-of-type, .pauseBtn');
        if (lastBtn && lastBtn.parentElement === top) {
          lastBtn.insertAdjacentElement('beforebegin', b);
        } else {
          top.appendChild(b);
        }
      }
    } else {
      b.className = 'ru7-theme-toggle floating';
      document.body.appendChild(b);
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectButton, { once: true });
  } else {
    injectButton();
  }
})();
