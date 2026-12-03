# -*- coding: utf-8 -*-
"""Regenerate public/stocks.html with correct UTF-8 (no BOM)."""
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "public" / "stocks.html"

HTML = r'''<!DOCTYPE html>
<html lang="zh-CN" data-theme="dark">
<head>
  <meta charset="UTF-8">
  <script>!function(){try{var t=localStorage.getItem('ru7-theme');if(t==='light'||t==='dark'){var r=document.documentElement;r.setAttribute('data-theme',t);r.style.colorScheme=t==='light'?'light':'dark';var m=document.querySelector('meta[name=theme-color]');if(m)m.content=t==='light'?'#f9f9f9':'#0a0a0a'}}catch(e){}}()</script>
  <link rel="stylesheet" href="/theme-tokens.css?v=1">
  <script src="/theme.js?v=8"></script>
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="theme-color" content="#0a0a0a">
  <title>RU7 \u00b7 \u7f8e\u80a1\u7ec8\u7aef</title>
  <link rel="icon" href="/logo.jpg">
  <link rel="stylesheet" href="/mobile.css?v=3">
  <link rel="stylesheet" href="/stocks.css?v=12">
  <script src="/analytics.js?v=1"></script>
  <script src="/mobile-nav.js?v=5"></script>
  <script src="/stocks-watchlist.js?v=3"></script>
</head>
<body>
<div class="top">
  <a href="/" class="back">\u8fd4\u56de\u9996\u9875</a>
  <h1>RU7 <span class="mk">\u7f8e\u80a1</span> \u7ec8\u7aef <span class="sub">\u53cc\u89c6\u56fe</span></h1>
  <div class="cmd">
    <span class="pmt mono">&gt;</span>
    <input id="cmdIn" placeholder="\u4ee3\u7801 / \u547d\u4ee4 / \u81ea\u7136\u8bed\u8a00" maxlength="80" autocomplete="off"
           onkeydown="if(event.key==='Enter')Stocks.go(this.value)">
    <button class="go mono" type="button" onclick="Stocks.go(document.getElementById('cmdIn').value)">GO</button>
  </div>
  <div class="mkt" id="mktSession" title="\u5e02\u573a\u4ea4\u6613\u65f6\u6bb5"><span class="md"></span><span class="mt">\u2014</span><span class="mc num"></span></div>
  <div class="sp"></div>
  <div class="st"><span class="d" id="stDot"></span><span id="stTxt">\u52a0\u8f7d\u4e2d</span></div>
  <button class="tb" type="button" title="\u5237\u65b0" onclick="Stocks.refreshAll()">\u21bb</button>
</div>

<div class="tape"><div class="tape-track" id="tapeTrack"></div></div>

<div class="main">

  <div id="view-discovery" class="view on">
    <div class="ask-bar">
      <span class="ask-ic">\u95ee</span>
      <input id="askIn" autocomplete="off" placeholder="\u81ea\u7136\u8bed\u8a00\u9009\u80a1 / \u95ee\u677f\u5757 / \u4f8b\uff1a\u5b58\u50a8\u6982\u5ff5\u80a1\u6709\u54ea\u4e9b\uff1fAVGO \u548c MRVL \u54ea\u4e2a\u5f3a\uff1f"
             onkeydown="if(event.key==='Enter'){Stocks.go(this.value);this.blur();}">
      <button type="button" class="ask-go" onclick="Stocks.go(document.getElementById('askIn').value)">\u63d0\u95ee</button>
    </div>
    <div id="screenResult" class="screen-result" style="display:none"></div>
    <div class="kol-entry" onclick="Stocks.kol('xiaomustock')">
      <span class="ke-ic">\u1d54f</span>
      <span class="ke-t"><b>\u5927V \u6301\u4ed3\u84b8\u998f</b><span class="ke-s">\u8bfb\u53d6 X \u63a8\u6587 \u00b7 Grok \u89e3\u6790\u89c2\u70b9 \u00b7 \u5339\u914d\u5b9e\u65f6\u884c\u60c5</span></span>
      <span class="ke-go mono">\u8fdb\u5165 \u2192</span>
    </div>
    <div class="sh">\u5b8f\u89c2 <span class="hint">10Y/13W/SPY \u00b7 60s \u5237\u65b0</span><span class="badge live">Yahoo</span><span class="upd-ts" id="upd-macro"></span></div>
    <div class="ms" id="macroStrip"><div class="ld">\u52a0\u8f7d\u5b8f\u89c2\u2026</div></div>

    <div class="sh">\u5e02\u573a\u5bbd\u5ea6 <span class="hint">\u89c2\u5bdf\u6c60\u6da8\u8dcc\u5bb6\u6570</span><span class="badge live">Yahoo</span><span class="upd-ts" id="upd-breadth"></span></div>
    <div class="stats" id="breadthStats"></div>

    <div class="sh">\u677f\u5757\u70ed\u529b <span class="hint">SPDR \u884c\u4e1a ETF \u00b7 \u70b9\u51fb\u8fdb F9</span><span class="upd-ts" id="upd-heat"></span></div>
    <div class="heat" id="heatmap"><div class="ld">\u52a0\u8f7d\u677f\u5757\u2026</div></div>

    <div class="sh">\u4e94\u699c\u901f\u89c8 <span class="hint">\u6da8 / \u8dcc / \u91cf / \u70ed\u8bae / \u5e02\u503c</span><span class="upd-ts" id="upd-boards"></span></div>
    <div class="boards" id="boards">
      <div class="board"><div class="bh"><span class="ic up"></span>\u6da8\u5e45\u699c</div><div id="bdUp"><div class="ld">\u2014</div></div></div>
      <div class="board"><div class="bh"><span class="ic down"></span>\u8dcc\u5e45\u699c</div><div id="bdDown"><div class="ld">\u2014</div></div></div>
      <div class="board"><div class="bh"><span class="ic vol"></span>\u6210\u4ea4\u699c</div><div id="bdVol"><div class="ld">\u2014</div></div></div>
      <div class="board"><div class="bh"><span class="ic hot"></span>\u70ed\u8bae\u699c</div><div id="bdHot"><div class="ld">\u2014</div></div></div>
      <div class="board"><div class="bh"><span class="ic mcap"></span>Top \u5e02\u503c</div><div id="bdMcap"><div class="ld">\u2014</div></div></div>
    </div>

    <div class="sh">\u5e02\u573a\u5feb\u8baf <span class="hint">Finnhub + Google \u00b7 \u8fd1 48h</span><span class="badge">\u65b0\u95fb</span><span class="upd-ts" id="upd-news"></span></div>
    <div class="cd"><div id="marketNews" style="padding:4px 12px"><div class="ld">\u52a0\u8f7d\u5feb\u8baf\u2026</div></div></div>

    <div class="sh">\u73b0\u8d27\u89c2\u5bdf\u6c60 <span class="hint">\u5206\u7ec4\u7b5b\u9009 \u00b7 \u70b9\u51fb\u8fdb F9</span><span class="upd-ts" id="upd-spot"></span></div>
    <div class="cd">
      <div class="cd-h"><h2>\u7f8e\u80a1\u73b0\u8d27</h2><span class="cnt" id="spotCnt">\u2014</span></div>
      <div class="fbar" id="spotFbar">
        <button type="button" class="fb on" data-g="all">\u5168\u90e8</button>
        <button type="button" class="fb ai" data-g="ai">\u4e3b\u9898AI\u80a1</button>
        <button type="button" class="fb" data-g="index">\u6307\u6570</button>
        <button type="button" class="fb" data-g="etf">\u884c\u4e1aETF</button>
        <button type="button" class="fb" data-g="mag7">\u79d1\u6280\u5de8\u5934</button>
        <button type="button" class="fb" data-g="semis">\u534a\u5bfc\u4f53</button>
        <button type="button" class="fb" data-g="software">\u8f6f\u4ef6</button>
        <button type="button" class="fb" data-g="finance">\u91d1\u878d</button>
        <button type="button" class="fb" data-g="consumer">\u6d88\u8d39</button>
        <button type="button" class="fb" data-g="energy">\u80fd\u6e90</button>
        <button type="button" class="fb" data-g="bio">\u533b\u836f</button>
        <button type="button" class="fb" data-g="industrial">\u5de5\u4e1a</button>
        <button type="button" class="fb" data-g="china">\u4e2d\u6982</button>
        <button type="button" class="fb" data-g="reit">REIT</button>
        <button type="button" class="fb" data-g="highvol">\u9ad8\u6ce2\u52a8</button>
        <button type="button" class="fb" data-g="custom">\u6211\u7684\u81ea\u9009</button>
        <span class="grow"></span>
        <input class="fi" id="spotSearch" placeholder="\u641c\u7d22">
      </div>
      <div class="tbl-scroll" id="spotTable"><div class="ld">\u52a0\u8f7d\u89c2\u5bdf\u6c60\u2026</div></div>
    </div>

    <div class="sh">Hyperliquid XYZ \u6c38\u7eed <span class="hint">24/7 \u94fe\u4e0a\u5408\u7ea6</span><span class="badge">HIP-3</span><span class="upd-ts" id="upd-hl"></span></div>
    <div class="cd">
      <div class="cd-h"><h2>XYZ \u6c38\u7eed\u5408\u7ea6</h2><span class="cnt" id="hlCnt">\u2014</span></div>
      <div class="fbar" id="hlFbar">
        <button type="button" class="fb on" data-c="all">\u5168\u90e8</button>
        <button type="button" class="fb" data-c="stock">\u80a1\u7968</button>
        <button type="button" class="fb" data-c="index">\u6307\u6570</button>
        <button type="button" class="fb" data-c="commodity">\u5546\u54c1</button>
        <button type="button" class="fb" data-c="forex">\u5916\u6c47</button>
        <button type="button" class="fb" data-c="other">\u5176\u4ed6</button>
        <span class="grow"></span>
        <input class="fi" id="hlSearch" placeholder="\u641c\u7d22">
      </div>
      <div class="tbl-scroll" id="hlTable"><div class="ld">\u52a0\u8f7d HL XYZ\u2026</div></div>
    </div>

    <div class="sh">\u672c\u5468\u8d22\u62a5 <span class="hint">\u89c2\u5bdf\u6c60\u5185 \u00b7 \u672a\u6765 7 \u5929</span><span class="badge">Finnhub</span><span class="upd-ts" id="upd-earn"></span></div>
    <div class="cd"><div id="earnWeek" style="padding:8px 12px"><div class="ld">\u52a0\u8f7d\u8d22\u62a5\u65e5\u5386\u2026</div></div></div>

    <div class="sh">\u7f8e\u80a1 BTC / ETH ETF \u8d44\u91d1\u6d41 <span class="hint">\u65e5\u51c0\u6d41\u5165 / \u7d2f\u8ba1 / AUM</span><span class="badge">SoSoValue</span><span class="upd-ts" id="upd-etf"></span></div>
    <div class="cd"><div id="etfFlow" style="padding:8px 12px"><div class="ld">\u52a0\u8f7d\u4e2d\u2026</div></div></div>

    <div class="links">
      <a href="/hyper">Hyperliquid \u6570\u636e\u4eea\u8868\u677f \u2192</a>
      <a href="/">\u8fd4\u56de\u4ea4\u6613\u65e5\u8bb0 \u2192</a>
    </div>
    <div class="data-src">Yahoo 60s \u00b7 HL 120s \u00b7 Apewisdom 10min \u00b7 SEC/FINRA/AV 10min</div>
  </div>

  <div id="view-f9" class="view">
    <div class="f9-head">
      <button class="back" type="button" onclick="Stocks.back()">\u2190 \u8fd4\u56de\u5bfc\u89c8</button>
      <div class="row1" style="margin-top:8px">
        <span class="sym mono" id="f9Sym">\u2014</span>
        <span class="name" id="f9Name"></span>
        <span class="exch" id="f9Exch"></span>
        <span class="px num" id="f9Px">\u2014</span>
        <span class="chg num" id="f9Chg"></span>
        <span class="upd-f9q" id="upd-f9quote"></span>
      </div>
      <div class="row2" id="f9Stats"></div>
      <div class="f9-tabs" id="f9Tabs">
        <button type="button" class="on" data-sec="trend">\u8d70\u52bf <span class="fc">GP</span></button>
        <button type="button" data-sec="profile">\u8d44\u6599 <span class="fc">DES</span></button>
        <button type="button" data-sec="fin">\u8d22\u52a1 <span class="fc">FA</span></button>
        <button type="button" data-sec="chips">\u7b79\u7801 <span class="fc">SI/13F</span></button>
        <button type="button" data-sec="gex">\u671f\u6743 <span class="fc">GEX</span></button>
        <button type="button" data-sec="ai" class="ai-tab">AI \u7814\u5224 <span class="fc">\u2605</span></button>
      </div>
    </div>

    <div class="f9-sec on" data-sec="trend">
      <div class="chart-card">
        <div class="chart-head">
          <span style="font-size:11px;font-weight:700;color:var(--white)">K \u7ebf</span>
          <span class="grow" style="flex:1"></span>
          <button class="rg" data-rg="1d">1D</button>
          <button class="rg on" data-rg="5d">5D</button>
          <button class="rg" data-rg="1mo">1M</button>
          <button class="rg" data-rg="6mo">6M</button>
          <button class="rg" data-rg="1y">1Y</button>
          <span class="upd-ts" id="upd-f9chart"></span>
        </div>
        <div class="chart-wrap" id="f9Chart"><div class="ld">\u52a0\u8f7d\u8d70\u52bf\u2026</div></div>
        <div class="tech-panel" id="f9Tech"></div>
      </div>
      <div class="detail-card" id="basisCard" style="display:none">
        <h3>\u73b0\u8d27 vs HL XYZ \u57fa\u5dee <span class="badge">SPOT \u00b7 HL</span></h3>
        <div class="basis" id="basisGrid"></div>
        <div class="note" id="basisNote"></div>
      </div>
    </div>

    <div class="f9-sec" data-sec="profile">
      <div class="detail-grid">
        <div class="detail-card"><h3>\u6982\u89c8 / \u4f30\u503c <span class="upd-ts" id="upd-f9fund"></span><span class="badge" id="bgOverview">AV</span></h3><div id="dOverview" class="empty">\u2014</div></div>
        <div class="detail-card"><h3>\u5206\u6790\u5e08\u5171\u8bc6 <span class="badge" id="bgRec">Finnhub</span></h3><div id="dRec" class="empty">\u2014</div></div>
      </div>
      <div class="detail-grid" style="margin-top:10px">
        <div class="detail-card ai-card"><h3>X \u8206\u60c5 <span class="hint" style="font-weight:400;color:var(--text3)">Grok \u68c0\u7d22\u8fd1\u671f X \u00b7 \u975e\u6295\u8d44\u5efa\u8bae</span><span class="upd-ts" id="upd-f9grok"></span><span class="badge" id="bgGrok">Grok</span></h3><div id="dGrokX" class="empty">\u8f93\u5165\u4ee3\u7801\u540e\u52a0\u8f7d\u2026</div></div>
        <div class="detail-card"><h3>\u4e2a\u80a1\u65b0\u95fb <span class="hint" style="font-weight:400;color:var(--text3)">\u8fd1 2 \u5468 \u00b7 \u70b9\u51fb\u6807\u9898</span><span class="upd-ts" id="upd-f9news"></span><span class="badge">Google News</span></h3><div id="dNews" class="empty">\u8f93\u5165\u4ee3\u7801\u540e\u52a0\u8f7d\u2026</div></div>
      </div>
    </div>

    <div class="f9-sec" data-sec="fin">
      <div class="detail-card"><h3>\u8d22\u62a5 vs \u9884\u671f <span class="badge" id="bgEarn">AV / FH</span></h3><div id="dEarnings" class="empty">\u2014</div></div>
    </div>

    <div class="f9-sec" data-sec="chips">
      <div class="detail-grid">
        <div class="detail-card"><h3>\u505a\u7a7a\u6570\u636e <span class="badge" id="bgShort">FINRA</span></h3><div id="dShort" class="empty">\u2014</div></div>
        <div class="detail-card"><h3>\u5185\u90e8\u4eba\u4ea4\u6613 <span class="badge" id="bgInsider">SEC Form 4</span></h3><div id="dInsider" class="empty">\u2014</div></div>
        <div class="detail-card" style="grid-column:1/-1"><h3>\u8d85\u7ea7\u6295\u8d44\u8005\u6301\u4ed3 <span class="hint" style="font-weight:400;color:var(--text3)">Dataroma \u00b7 \u5982 Buffett / Ackman \u7b49</span><span class="badge">Dataroma</span></h3><div id="dSuper" class="empty">\u2014</div></div>
        <div class="detail-card" style="grid-column:1/-1"><h3>13F \u673a\u6784\u6301\u4ed3 <span class="badge">SEC</span></h3><div id="d13f" class="empty">\u2014</div></div>
      </div>
    </div>

    <div class="f9-sec" data-sec="gex">
      <div class="detail-card"><h3>\u671f\u6743 GEX / Gamma \u5899 <span class="hint" style="font-weight:400;color:var(--text3)">\u8fd1 \u00b120% \u884c\u6743\u4ef7\u805a\u5408</span><span class="upd-ts" id="upd-f9gex"></span><span class="badge" id="bgGex">Polygon</span></h3><div id="dGex" class="empty">\u8f93\u5165\u4ee3\u7801\u540e\u52a0\u8f7d\u2026</div></div>
    </div>

    <div class="f9-sec" data-sec="ai">
      <div class="detail-card ai-card">
        <h3>AI \u7814\u5224 <span class="hint" style="font-weight:400;color:var(--text3)">\u7ed3\u6784\u5316\u591a\u7a7a \u00b7 \u9700\u914d\u7f6e LLM Key</span><span class="upd-ts" id="upd-f9ai"></span><span class="badge" id="bgAi">Claude</span></h3>
        <div id="dAiTake" class="empty">\u8f93\u5165\u4ee3\u7801\u540e\u751f\u6210\u2026</div>
      </div>
    </div>

    <div class="src-status" id="srcStatus"></div>
  </div>

  <div id="view-kol" class="view">
    <div class="kol-head">
      <button class="back" type="button" onclick="Stocks.back()">\u2190 \u8fd4\u56de\u5bfc\u89c8</button>
      <h2>\u5927V \u6301\u4ed3\u84b8\u998f <span class="hint">\u8bfb\u53d6 X \u63a8\u6587 \u00b7 Grok \u89e3\u6790 \u00b7 \u5339\u914d\u5b9e\u65f6\u884c\u60c5</span></h2>
      <div class="kol-bar">
        <span class="pmt mono">@</span>
        <input id="kolIn" placeholder="X \u7528\u6237\u540d\uff08\u5982 xiaomustock\uff09" autocomplete="off"
               onkeydown="if(event.key==='Enter')Stocks.kol(this.value)">
        <button class="go mono" type="button" onclick="Stocks.kol(document.getElementById('kolIn').value)">\u84b8\u998f</button>
      </div>
      <div class="kol-eg">\u793a\u4f8b\uff1a
        <button type="button" class="fb" onclick="Stocks.kol('xiaomustock')">@xiaomustock \u5ddd\u6c90</button>
        <button type="button" class="fb" onclick="Stocks.kol('EnHeng456')">@EnHeng456 \u55ef\u54fc</button>
      </div>
    </div>
    <div id="kolResult"><div class="empty" style="padding:20px;text-align:center">\u8f93\u5165 X \u7528\u6237\u540d\uff0c\u84b8\u998f\u8fd1\u671f\u63a8\u6587\u4e2d\u7684\u6301\u4ed3\u89c2\u70b9</div></div>
  </div>

</div>

<script src="/stocks.js?v=18"></script>
</body>
</html>
'''

if __name__ == "__main__":
    OUT.write_text(HTML.encode("utf-8").decode("unicode_escape"), encoding="utf-8", newline="\n")
    print("wrote", OUT)
