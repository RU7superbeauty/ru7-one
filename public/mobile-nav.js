/**
 * ru7.one — shared mobile bottom navigation (≤768px).
 * Injected on main trading pages; highlights route + index hash tabs.
 * v4: /stocks 美股专题
 * v5: /lp LP 做市
 */
(function () {
  const MQ = window.matchMedia('(max-width: 768px)');

  const ITEMS = [
    { id: 'market', label: '首页', icon: '🏠', href: '/#market', tab: true },
    { id: 'signal', label: '信号', icon: '📡', href: '/#signal', tab: true },
    { id: 'macro', label: '宏观', icon: '🌐', href: '/#macro', tab: true },
    { id: 'hot', label: '热点', icon: '🔥', href: '/#hot', tab: true },
    { id: 'lp', label: 'LP', icon: '🧊', href: '/lp', path: '/lp' },
    { id: 'polymarket', label: '预测', icon: '🔮', href: '/polymarket', path: '/polymarket' },
    { id: 'holders', label: '链上', icon: '⛓', href: '/holders', path: '/holders' },
    { id: 'stocks', label: '美股', icon: '🇺🇸', href: '/stocks', path: '/stocks' },
    { id: 'hyper', label: 'HL', icon: '⚡', href: '/hyperliquid', path: '/hyperliquid' },
    { id: 'chat', label: 'Chat', icon: '💬', href: '/#chat', tab: true },
  ];

  function pathname() {
    const raw = location.pathname || '/';
    const noLang = (raw === '/en' || raw.startsWith('/en/')) ? (raw.slice(3) || '/') : ((raw === '/zh' || raw.startsWith('/zh/')) ? (raw.slice(3) || '/') : raw);
    const p = noLang.replace(/\/$/, '') || '/';
    return p;
  }
  function currentLang() {
    const p = (location.pathname || '').toLowerCase();
    if (p === '/en' || p.indexOf('/en/') === 0) return 'en';
    if (p === '/zh' || p.indexOf('/zh/') === 0) return 'zh';
    try {
      const q = new URLSearchParams(location.search).get('lang');
      if (q === 'en' || q === 'zh') return q;
      const s = localStorage.getItem('ru7.lang');
      if (s === 'en' || s === 'zh') return s;
    } catch {}
    return 'zh';
  }
  function homeBase() {
    return currentLang() === 'en' ? '/en' : '/';
  }
  function withLangHref(href) {
    if (!href || href[0] !== '/') return href;
    if (currentLang() !== 'en') return href;
    if (href === '/') return '/en';
    return '/en' + href;
  }

  function homeTab() {
    const h = (location.hash || '#market').slice(1);
    return h || 'market';
  }

  function activeId() {
    const p = pathname();
    if (p === '/coin' || p.startsWith('/coin/') || p === '/dashboard') return 'market';
    if (p === '/' || p === '/index.html') {
      const t = homeTab();
      if (t === 'hl') return 'hyper';
      return ITEMS.some((i) => i.id === t) ? t : 'market';
    }
    const hit = ITEMS.find((i) => i.path && (p === i.path || p.startsWith(i.path + '/')));
    return hit ? hit.id : null;
  }

  function render() {
    let nav = document.getElementById('mobNav');
    if (!nav) {
      nav = document.createElement('nav');
      nav.className = 'mob-nav';
      nav.id = 'mobNav';
      nav.setAttribute('aria-label', '主导航');
      document.body.appendChild(nav);
    }
    const cur = activeId();
    nav.innerHTML = ITEMS.map((it) => {
      const on = cur === it.id ? ' class="on"' : '';
      if (it.tab) {
        return `<button type="button" data-nav="${it.id}" data-tab="${it.id}"${on}><span class="mn-ico">${it.icon}</span><span class="mn-lbl">${it.label}</span></button>`;
      }
      return `<a href="${withLangHref(it.href)}" data-nav="${it.id}"${on}><span class="mn-ico">${it.icon}</span><span class="mn-lbl">${it.label}</span></a>`;
    }).join('');

    // 单行横滑：把当前页对应项滚动到居中可见
    const act = nav.querySelector('.on');
    if (act) nav.scrollLeft = Math.max(0, act.offsetLeft - nav.clientWidth / 2 + act.offsetWidth / 2);

    nav.onclick = (e) => {
      const btn = e.target.closest('button[data-tab]');
      if (!btn) return;
      e.preventDefault();
      const tab = btn.getAttribute('data-tab');
      if (pathname() === '/' || pathname() === '/index.html' || pathname() === '/dashboard') {
        if (typeof window.switchTab === 'function') window.switchTab(tab);
        else location.hash = tab;
      } else {
        location.href = homeBase() + '#' + tab;
      }
    };
  }

  function applyLayout() {
    const on = MQ.matches;
    document.body.classList.toggle('has-mob-nav', on);
    if (on) render();
    else {
      document.getElementById('mobNav')?.remove();
    }
  }

  function syncActive() {
    if (!MQ.matches) return;
    const cur = activeId();
    document.querySelectorAll('#mobNav [data-nav]').forEach((el) => {
      el.classList.toggle('on', el.getAttribute('data-nav') === cur);
    });
  }

  window.Ru7MobNav = { syncActive, render };

  MQ.addEventListener('change', applyLayout);
  window.addEventListener('hashchange', syncActive);
  window.addEventListener('popstate', syncActive);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      applyLayout();
      syncActive();
    });
  } else {
    applyLayout();
    syncActive();
  }
})();
