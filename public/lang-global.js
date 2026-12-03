/* Shared language toggle for non-index pages. */
(function () {
  'use strict';
  var KEY = 'ru7.lang';
  function stripLangPrefix(pathname) {
    if (pathname === '/en' || pathname.indexOf('/en/') === 0) return pathname.slice(3) || '/';
    if (pathname === '/zh' || pathname.indexOf('/zh/') === 0) return pathname.slice(3) || '/';
    if (pathname === '/dashboard') return '/';
    return pathname || '/';
  }
  function withLangPrefix(pathname, lang) {
    var base = stripLangPrefix(pathname || '/');
    if (lang === 'en') return base === '/' ? '/en' : '/en' + base;
    return base;
  }
  function isInternalUrl(u) {
    return u.origin === location.origin;
  }
  function patchInternalAnchors(lang) {
    var anchors = document.querySelectorAll('a[href]');
    for (var i = 0; i < anchors.length; i++) {
      var a = anchors[i];
      var raw = a.getAttribute('href');
      if (!raw) continue;
      if (raw.indexOf('javascript:') === 0 || raw.indexOf('mailto:') === 0 || raw.indexOf('tel:') === 0) continue;
      if (raw[0] === '#') continue;
      try {
        var u = new URL(raw, location.origin);
        if (!isInternalUrl(u)) continue;
        if (u.pathname.indexOf('/api/') === 0) continue;
        if (/\.[a-z0-9]+$/i.test(u.pathname)) continue;
        u.pathname = withLangPrefix(u.pathname, lang);
        u.searchParams.delete('lang');
        var next = u.pathname + (u.search || '') + (u.hash || '');
        a.setAttribute('href', next);
      } catch (e) {}
    }
  }
  function getLang() {
    try {
      var p = (location.pathname || '').toLowerCase();
      if (p === '/en' || p.indexOf('/en/') === 0) return 'en';
      if (p === '/zh' || p.indexOf('/zh/') === 0) return 'zh';
      var q = new URLSearchParams(location.search).get('lang');
      if (q === 'en' || q === 'zh') return q;
      var s = localStorage.getItem(KEY);
      return (s === 'en' || s === 'zh') ? s : 'zh';
    } catch (e) {
      return 'zh';
    }
  }
  function setLang(next) {
    var lang = next === 'en' ? 'en' : 'zh';
    try { localStorage.setItem(KEY, lang); } catch (e) {}
    try {
      var u = new URL(location.href);
      u.pathname = withLangPrefix(u.pathname, lang);
      u.searchParams.delete('lang');
      history.replaceState(null, '', u.toString());
    } catch (e) {}
    apply(lang);
  }
  function apply(lang) {
    document.documentElement.setAttribute('lang', lang === 'en' ? 'en' : 'zh-CN');
    var btn = document.getElementById('langBtn');
    if (btn) btn.textContent = lang === 'en' ? '中文' : 'EN';
    try {
      var u = new URL(location.href);
      u.pathname = withLangPrefix(u.pathname, lang);
      u.searchParams.delete('lang');
      history.replaceState(null, '', u.toString());
    } catch (e) {}
    patchInternalAnchors(lang);
    if (window.RU7I18N && typeof window.RU7I18N.apply === 'function') {
      window.RU7I18N.apply(lang);
    }
  }
  window.toggleLangGlobal = function () {
    setLang(getLang() === 'en' ? 'zh' : 'en');
  };
  window.addEventListener('DOMContentLoaded', function () {
    apply(getLang());
  });
})();
