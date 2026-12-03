#!/usr/bin/env python3
"""Ensure theme bootstrap + theme.js on all HTML (UTF-8, no BOM)."""
from __future__ import annotations

import glob
import os
import re

ROOT = os.path.join(os.path.dirname(__file__), "..", "public")

BOOTSTRAP = """  <script>!function(){try{var t=localStorage.getItem('ru7-theme');if(t==='light'||t==='dark'){var r=document.documentElement;r.setAttribute('data-theme',t);r.style.colorScheme=t==='light'?'light':'dark';var m=document.querySelector('meta[name=theme-color]');if(m)m.content=t==='light'?'#f9f9f9':'#0a0a0a'}}catch(e){}}()</script>
  <link rel="stylesheet" href="/theme-tokens.css?v=1">
  <script src="/theme.js?v=8"></script>"""

THEME_SCRIPT_RE = re.compile(r'\n?<script src="/theme\.js\?v=\d+"></script>\n?', re.I)
MOBILE_CSS_RE = re.compile(r'href="/mobile\.css(?:\?v=\d+)?"')
THEME_JS = '  <script src="/theme.js?v=8"></script>'


def patch(path: str) -> None:
    with open(path, "r", encoding="utf-8-sig") as f:
        text = f.read()

    text = THEME_SCRIPT_RE.sub("\n", text)
    text = MOBILE_CSS_RE.sub('href="/mobile.css?v=3"', text)

    if 'href="/theme-tokens.css?v=1"' not in text:
        if '<meta charset="UTF-8">' in text:
            text = text.replace('<meta charset="UTF-8">', '<meta charset="UTF-8">\n' + BOOTSTRAP, 1)
        elif '<meta charset="utf-8">' in text:
            text = text.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n' + BOOTSTRAP, 1)
        else:
            print("SKIP (no charset):", os.path.basename(path))
            return
    elif 'theme.js?v=' not in text:
        text = text.replace(
            '<link rel="stylesheet" href="/theme-tokens.css?v=1">',
            '<link rel="stylesheet" href="/theme-tokens.css?v=1">\n' + THEME_JS,
            1,
        )

    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    has_js = 'theme.js?v=8' in text
    print(f"patched: {os.path.basename(path)} theme.js={has_js}")


def main() -> None:
    for path in sorted(glob.glob(os.path.join(ROOT, "*.html"))):
        patch(path)


if __name__ == "__main__":
    main()
