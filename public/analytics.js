// RU7 Dashboard 统一分析入口 — Google Analytics 4（零成本方案）
//
// 用法：在每个 HTML 的 <head> 顶部（建议紧跟 /theme.js 之后）添加：
//     <script src="/analytics.js?v=1"></script>
//
// 自定义事件埋点：业务代码可调用 window.ru7track('event_name', { foo: 'bar' })
// 自动埋点：Tab 切换、HL 子 Tab、币种点击、外链跳转、hashchange 已自动收录
//
// 配置：把 GA4 Measurement ID 填到下方 GA4_MEASUREMENT_ID 即可启用
(function () {
  'use strict';

  // ─────────────────────────────────────────────────────────
  // 配置
  // ─────────────────────────────────────────────────────────
  // 从 Google Analytics → 管理 → 数据流 → Web → 测量 ID 获取，格式 G-XXXXXXXXXX
  // 留空则脚本不会发任何数据
  const GA4_MEASUREMENT_ID = ''; // 填你自己的 GA4 测量 ID

  // 仅在这些 host 上启用追踪；本地开发不会发数据
  const PROD_HOST_REGEX = /(vercel\.app)/i; // 加上你的域名

  // ─────────────────────────────────────────────────────────
  // 环境判断
  // ─────────────────────────────────────────────────────────
  if (location.protocol === 'file:') return;

  const isProd = PROD_HOST_REGEX.test(location.hostname);
  const isDev = !isProd;
  const inTelegram = !!(window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData);

  if (isDev) window.__RU7_DEBUG_ANALYTICS = true;

  // ─────────────────────────────────────────────────────────
  // 1. Google Analytics 4 (gtag.js) — 仅在 prod 且配置了 ID 时加载
  // ─────────────────────────────────────────────────────────
  function loadGA4() {
    if (!isProd) return;
    if (!GA4_MEASUREMENT_ID || !/^G-[A-Z0-9]+$/i.test(GA4_MEASUREMENT_ID)) return;

    const s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(GA4_MEASUREMENT_ID);
    document.head.appendChild(s);

    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag() { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', GA4_MEASUREMENT_ID, {
      send_page_view: true,
      anonymize_ip: true,
      page_path: location.pathname + location.search,
      page_title: document.title
    });
  }

  // ─────────────────────────────────────────────────────────
  // 2. 统一埋点 API：window.ru7track(eventName, params)
  //    上报到 GA4
  // ─────────────────────────────────────────────────────────
  function flattenParams(params) {
    const out = {};
    if (!params) return out;
    Object.keys(params).forEach(function (k) {
      const v = params[k];
      if (v == null) return;
      if (typeof v === 'object') {
        try { out[k] = JSON.stringify(v).slice(0, 200); } catch (e) { /* noop */ }
      } else {
        out[k] = String(v).slice(0, 200);
      }
    });
    return out;
  }

  window.ru7track = function (eventName, params) {
    if (!eventName) return;
    const flat = flattenParams(params);
    try {
      if (typeof window.gtag === 'function') {
        window.gtag('event', eventName, flat);
      }
      if (window.__RU7_DEBUG_ANALYTICS) {
        // eslint-disable-next-line no-console
        console.log('[ru7track]', eventName, flat);
      }
    } catch (e) {
      // 任何分析失败都不应影响主业务
    }
  };

  // ─────────────────────────────────────────────────────────
  // 3. 自动埋点（事件委托 — 业务代码 0 修改）
  // ─────────────────────────────────────────────────────────
  function attachAutoTracking() {
    document.addEventListener('click', function (e) {
      const t = e.target;
      if (!t || !t.closest) return;

      const mainTab = t.closest('.tabs button, .tabs a');
      if (mainTab) {
        window.ru7track('tab_switch', {
          tab_label: (mainTab.textContent || '').trim().slice(0, 32),
          tab_id: mainTab.id || '',
          page: location.pathname
        });
        return;
      }

      const hlTab = t.closest('.hl-tabs button');
      if (hlTab) {
        window.ru7track('hl_subtab_switch', {
          label: (hlTab.textContent || '').trim().slice(0, 32),
          page: location.pathname
        });
        return;
      }

      const link = t.closest('a[href]');
      if (link) {
        const href = link.getAttribute('href') || '';
        if (href.startsWith('/coin')) {
          const m = href.match(/[?&]s=([^&]+)/);
          window.ru7track('coin_click', {
            symbol: m ? decodeURIComponent(m[1]) : '',
            from_page: location.pathname,
            method: 'link'
          });
        } else if (/^https?:\/\//i.test(href) && href.indexOf(location.host) === -1) {
          let host = '';
          try { host = new URL(href).hostname; } catch (err) { /* noop */ }
          window.ru7track('external_link_click', {
            host: host,
            href: href.slice(0, 200),
            from_page: location.pathname
          });
        }
        return;
      }

      const tracked = t.closest('[data-track]');
      if (tracked) {
        const meta = {};
        const attrs = tracked.attributes;
        for (let i = 0; i < attrs.length; i++) {
          const a = attrs[i];
          if (a.name.indexOf('data-track-') === 0) {
            meta[a.name.slice(11)] = a.value;
          }
        }
        meta.page = location.pathname;
        window.ru7track(tracked.getAttribute('data-track') || 'custom_click', meta);
      }
    }, { passive: true });

    if (!window.__ru7_open_patched) {
      const origOpen = window.open;
      window.open = function (url) {
        try {
          if (typeof url === 'string') {
            if (url.startsWith('/coin') || url.indexOf('/coin?') !== -1) {
              const m = url.match(/[?&]s=([^&]+)/);
              window.ru7track('coin_click', {
                symbol: m ? decodeURIComponent(m[1]) : '',
                from_page: location.pathname,
                method: 'window.open'
              });
            } else if (/^https?:\/\//i.test(url) && url.indexOf(location.host) === -1) {
              let host = '';
              try { host = new URL(url).hostname; } catch (err) { /* noop */ }
              window.ru7track('external_link_click', {
                host: host,
                href: url.slice(0, 200),
                from_page: location.pathname,
                method: 'window.open'
              });
            }
          }
        } catch (err) { /* noop */ }
        return origOpen.apply(window, arguments);
      };
      window.__ru7_open_patched = true;
    }

    window.addEventListener('hashchange', function () {
      window.ru7track('hash_change', {
        hash: location.hash.slice(0, 64),
        page: location.pathname
      });
    }, { passive: true });
  }

  // ─────────────────────────────────────────────────────────
  // 4. 用户上下文 — Telegram WebApp（不收集可识别 ID）
  // ─────────────────────────────────────────────────────────
  function setUserContext() {
    if (!inTelegram) return;
    try {
      const u = window.Telegram.WebApp.initDataUnsafe && window.Telegram.WebApp.initDataUnsafe.user;
      if (!u || !u.id) return;
      const hashedId = (String(u.id).split('').reduce(function (a, c) { return ((a << 5) - a + c.charCodeAt(0)) | 0; }, 0) >>> 0).toString(36);
      if (typeof window.gtag === 'function') {
        window.gtag('set', 'user_properties', {
          tg_user_hash: 'tg_' + hashedId,
          tg_lang: u.language_code || 'unknown',
          platform: 'telegram_webapp'
        });
      }
      window.ru7track('telegram_session_start', {
        tg_user_hash: 'tg_' + hashedId,
        tg_lang: u.language_code || 'unknown'
      });
    } catch (e) { /* noop */ }
  }

  // ─────────────────────────────────────────────────────────
  // 启动
  // ─────────────────────────────────────────────────────────
  loadGA4();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      attachAutoTracking();
      setUserContext();
    });
  } else {
    attachAutoTracking();
    setUserContext();
  }
})();
