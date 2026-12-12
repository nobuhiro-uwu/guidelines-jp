#!/usr/bin/env python3
"""
guidelines/**/*.md と git log から GitHub Pages 用の静的サイトデータ（JSON / RSS）を生成する。
Python 標準ライブラリのみ使用。
"""

from __future__ import annotations

import datetime as dt
import html
import json
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCES_PATH = ROOT / "sources.json"
STATE_PATH = ROOT / "data" / "state.json"
DOCS_DIR = ROOT / "docs"
DATA_DIR = DOCS_DIR / "data"
DOCS_DATA_DIR = DATA_DIR / "docs"
RAW_DIR = DOCS_DIR / "raw"


def parse_markdown_sections(md_text: str) -> tuple[dict[str, str], list[dict]]:
    """フロントマターを分離し、見出し単位のセクション配列を作る。"""
    meta: dict[str, str] = {}
    body = md_text
    if md_text.startswith("---\n"):
        end = md_text.find("\n---\n", 4)
        if end != -1:
            fm_block = md_text[4:end]
            body = md_text[end + 5:]
            for line in fm_block.splitlines():
                if ":" in line:
                    k, v = line.split(":", 1)
                    meta[k.strip()] = v.strip().strip('"')

    # 先頭の注意書きブロック後の '---' 以降を本文セクション化
    lines = body.splitlines()
    sections: list[dict] = []
    cur_title = meta.get("title", "概要")
    cur_level = 1
    cur_lines: list[str] = []
    sec_idx = 0

    def flush():
        nonlocal sec_idx
        content = "\n".join(cur_lines).strip()
        if content or sec_idx > 0:
            sec_idx += 1
            sections.append({
                "id": f"sec-{sec_idx}",
                "level": cur_level,
                "heading": cur_title,
                "content": content,
            })

    in_preamble = True
    for line in lines:
        if in_preamble and line.strip() == "---":
            in_preamble = False
            cur_lines = []
            continue
        if in_preamble:
            continue
        m = re.match(r"^(#{2,6})\s+(.*)$", line)
        if m:
            flush()
            cur_level = len(m.group(1))
            cur_title = m.group(2).strip()
            cur_lines = []
        else:
            cur_lines.append(line)
    flush()

    return meta, sections


def collect_git_history(limit: int = 30) -> list[dict]:
    """git log から guidelines/ 配下の変更履歴と diff 抜粋を取得する。"""
    if not (ROOT / ".git").exists():
        return []
    try:
        log_out = subprocess.check_output(
            [
                "git", "log", f"-n{limit}",
                "--date=iso-strict",
                "--pretty=format:%H%x1f%ad%x1f%s",
                "--", "guidelines",
            ],
            cwd=ROOT,
            text=True,
            stderr=subprocess.DEVNULL,
        )
    except Exception:
        return []

    commits: list[dict] = []
    for row in log_out.splitlines():
        if not row.strip():
            continue
        parts = row.split("\x1f")
        if len(parts) != 3:
            continue
        sha, date_iso, subject = parts
        try:
            stat_out = subprocess.check_output(
                ["git", "show", "--numstat", "--pretty=format:", sha, "--", "guidelines"],
                cwd=ROOT,
                text=True,
                stderr=subprocess.DEVNULL,
            )
        except Exception:
            stat_out = ""

        files: list[dict] = []
        for sline in stat_out.splitlines():
            sp = sline.split("\t")
            if len(sp) == 3:
                added, deleted, path = sp
                files.append({
                    "path": path,
                    "added": int(added) if added.isdigit() else 0,
                    "deleted": int(deleted) if deleted.isdigit() else 0,
                })

        # 変更コミット（初回以外、または差分が小さめ）の抜粋 diff を最大120行取得
        diff_excerpt = ""
        try:
            parent_check = subprocess.run(
                ["git", "rev-parse", "--verify", f"{sha}^"],
                cwd=ROOT,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            if parent_check.returncode == 0:
                raw_diff = subprocess.check_output(
                    ["git", "diff", "-U2", f"{sha}^", sha, "--", "guidelines"],
                    cwd=ROOT,
                    text=True,
                    stderr=subprocess.DEVNULL,
                )
                diff_lines = raw_diff.splitlines()
                if len(diff_lines) > 160:
                    diff_excerpt = "\n".join(diff_lines[:160]) + f"\n... (以下 {len(diff_lines) - 160} 行省略)"
                else:
                    diff_excerpt = raw_diff
        except Exception:
            pass

        commits.append({
            "sha": sha,
            "short_sha": sha[:7],
            "date": date_iso,
            "subject": subject,
            "files": files,
            "diff_excerpt": diff_excerpt,
        })
    return commits


def build_rss(catalog: dict, history: list[dict]) -> str:
    now_rfc = dt.datetime.now(dt.timezone.utc).strftime("%a, %d %b %Y %H:%M:%S +0000")
    items_xml: list[str] = []
    for c in history[:20]:
        file_names = ", ".join(f["path"] for f in c["files"])
        desc = f"{c['subject']}（対象: {file_names}）"
        items_xml.append(
            "    <item>\n"
            f"      <title>{html.escape(c['subject'])}</title>\n"
            f"      <description>{html.escape(desc)}</description>\n"
            f"      <guid isPermaLink=\"false\">{html.escape(c['sha'])}</guid>\n"
            f"      <pubDate>{html.escape(c['date'])}</pubDate>\n"
            "    </item>"
        )
    if not items_xml:
        items_xml.append(
            "    <item>\n"
            "      <title>初回アーカイブ構築</title>\n"
            f"      <description>収録ガイドライン {len(catalog['documents'])} 件の変換を完了しました。</description>\n"
            f"      <guid isPermaLink=\"false\">initial-{catalog['built_at']}</guid>\n"
            f"      <pubDate>{now_rfc}</pubDate>\n"
            "    </item>"
        )

    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<rss version="2.0">\n'
        "  <channel>\n"
        "    <title>公的ガイドライン履歴アーカイブ (guidelines-jp)</title>\n"
        "    <description>国の公的ガイドライン・Q&amp;AをMarkdown化し改定差分を追跡する非公式アーカイブ</description>\n"
        "    <language>ja</language>\n"
        f"    <lastBuildDate>{now_rfc}</lastBuildDate>\n"
        + "\n".join(items_xml)
        + "\n  </channel>\n</rss>\n"
    )


def main() -> int:
    cfg = json.loads(SOURCES_PATH.read_text(encoding="utf-8"))
    state = json.loads(STATE_PATH.read_text(encoding="utf-8")) if STATE_PATH.exists() else {"documents": {}}
    built_at = dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).isoformat(timespec="seconds")

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    DOCS_DATA_DIR.mkdir(parents=True, exist_ok=True)
    RAW_DIR.mkdir(parents=True, exist_ok=True)

    catalog_docs: list[dict] = []
    search_entries: list[dict] = []

    for src in cfg["sources"]:
        md_path = ROOT / src["output_path"]
        if not md_path.exists():
            continue
        md_text = md_path.read_text(encoding="utf-8")
        (RAW_DIR / f"{src['id']}.md").write_text(md_text, encoding="utf-8")
        meta, sections = parse_markdown_sections(md_text)
        st = state.get("documents", {}).get(src["id"], {})

        doc_summary = {
            "id": src["id"],
            "category": src["category"],
            "audience_group": src.get("audience_group", "business_core"),
            "title": src["title"],
            "short_title": src["short_title"],
            "summary": src.get("summary", ""),
            "org": src["org"],
            "url": src["url"],
            "license": src["license"],
            "license_url": src["license_url"],
            "doc_type": src.get("doc_type", "guideline"),
            "output_path": src["output_path"],
            "revision_note": meta.get("revision_note") or st.get("revision_note", ""),
            "chars": len(md_text),
            "sections_count": len(sections),
            "last_checked_at": st.get("last_checked_at", built_at),
            "last_changed_at": st.get("last_changed_at", built_at),
        }
        catalog_docs.append(doc_summary)

        # 個別ドキュメント JSON
        doc_payload = {
            **doc_summary,
            "sections": sections,
        }
        (DOCS_DATA_DIR / f"{src['id']}.json").write_text(
            json.dumps(doc_payload, ensure_ascii=False),
            encoding="utf-8",
        )

        # 検索インデックス（軽量化のため各セクション先頭と本文を保持）
        for sec in sections:
            plain = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", sec["content"])
            plain = re.sub(r"[*_`#>|]", " ", plain)
            plain = re.sub(r"\s+", " ", plain).strip()
            if not plain and not sec["heading"]:
                continue
            search_entries.append({
                "doc_id": src["id"],
                "doc_title": src["short_title"],
                "doc_type": src.get("doc_type", "guideline"),
                "audience_group": src.get("audience_group", "business_core"),
                "org": src["org"],
                "url": src["url"],
                "sec_id": sec["id"],
                "heading": sec["heading"],
                "text": plain,
            })

    catalog = {
        "project": cfg["project"],
        "description": cfg["description"],
        "built_at": built_at,
        "last_checked_at": state.get("updated_at", built_at),
        "documents": catalog_docs,
    }
    (DATA_DIR / "catalog.json").write_text(
        json.dumps(catalog, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    (DATA_DIR / "search_index.json").write_text(
        json.dumps(search_entries, ensure_ascii=False),
        encoding="utf-8",
    )

    history = collect_git_history()
    (DATA_DIR / "history.json").write_text(
        json.dumps({"built_at": built_at, "commits": history}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    (DOCS_DIR / "feed.xml").write_text(build_rss(catalog, history), encoding="utf-8")

    print(f"Built site data: {len(catalog_docs)} docs, {len(search_entries)} sections, {len(history)} commits.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
