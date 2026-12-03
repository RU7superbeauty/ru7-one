#!/usr/bin/env python3
"""Scan public/ for encoding, theme head, and common corruption."""
from __future__ import annotations

import glob
import os
import re

BASE = os.path.join(os.path.dirname(__file__), "..", "public")


def main() -> None:
    issues: list[tuple[str, str]] = []
    for path in sorted(glob.glob(os.path.join(BASE, "**/*"), recursive=True)):
        if not os.path.isfile(path):
            continue
        ext = os.path.splitext(path)[1].lower()
        if ext not in (".html", ".js", ".css"):
            continue
        rel = os.path.relpath(path, BASE).replace("\\", "/")
        raw = open(path, "rb").read()
        if raw.startswith(b"\xef\xbb\xbf"):
            issues.append((rel, "UTF-8 BOM"))
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError as e:
            issues.append((rel, f"invalid UTF-8: {e}"))
            continue
        if "\ufffd" in text:
            issues.append((rel, f"U+FFFD × {text.count(chr(0xfffd))}"))
        if "`n" in text:
            issues.append((rel, "literal `n (broken PowerShell newline)"))
        if ext == ".html":
            m = re.search(r"<title>([^<]*)</title>", text)
            if m and re.search(r"[\u4e00-\u9fff]\?", m.group(1)):
                issues.append((rel, f"broken title: {m.group(1)[:50]}"))
            n_theme = len(re.findall(r'theme\.js\?v=', text))
            if n_theme > 1:
                issues.append((rel, f"duplicate theme.js ({n_theme})"))
            if "hyper-test" not in rel and "theme-tokens.css" not in text:
                issues.append((rel, "missing theme-tokens.css"))
            if "ru7-theme" not in text and "hyper-test" not in rel:
                if 'localStorage.getItem(\'ru7-theme\')' not in text:
                    issues.append((rel, "missing FOUC bootstrap script"))

    print("=== Issues ===")
    if issues:
        for rel, msg in issues:
            print(f"  {rel}: {msg}")
    else:
        print("  (none)")

    print("\n=== HTML titles & Chinese char count ===")
    for path in sorted(glob.glob(os.path.join(BASE, "*.html"))):
        name = os.path.basename(path)
        text = open(path, encoding="utf-8").read()
        title = re.search(r"<title>([^<]+)</title>", text)
        han = sum(1 for c in text if "\u4e00" <= c <= "\u9fff")
        tit = title.group(1) if title else "?"
        tokens = "theme-tokens" in text
        tjs = re.findall(r'theme\.js\?v=\d+', text)
        print(f"  {name:20} title={tit[:40]!r} han={han:4} tokens={tokens} theme={tjs}")


if __name__ == "__main__":
    main()
