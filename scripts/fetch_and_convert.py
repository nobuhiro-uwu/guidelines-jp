#!/usr/bin/env python3
"""
公的ガイドライン（HTML版）を公式一次情報から取得し、
決定論的な Markdown ファイルへ変換するスクリプト（Python 標準ライブラリのみ）。
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import html
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCES_PATH = ROOT / "sources.json"
STATE_PATH = ROOT / "data" / "state.json"
REVISIONS_PATH = ROOT / "data" / "official_revisions.json"
STATUTES_DIR = ROOT / "data" / "statutes"
PPC_LEGAL_INDEX_URL = "https://www.ppc.go.jp/personalinfo/legal/"
STATUTE_SOURCES = [
    {
        "key": "act",
        "label": "個人情報保護法",
        "full_title": "個人情報の保護に関する法律",
        "law_id": "415AC0000000057",
        "raw_url": "https://raw.githubusercontent.com/Kohei-Wada/houritsu/main/laws/act/415/415AC0000000057.md",
        "egov_url": "https://laws.e-gov.go.jp/law/415AC0000000057",
        "houritsu_history_url": "https://github.com/Kohei-Wada/houritsu/commits/main/laws/act/415/415AC0000000057.md",
    },
    {
        "key": "order",
        "label": "個人情報保護法施行令",
        "full_title": "個人情報の保護に関する法律施行令",
        "law_id": "415CO0000000507",
        "raw_url": "https://raw.githubusercontent.com/Kohei-Wada/houritsu/main/laws/cabinet-order/415/415CO0000000507.md",
        "egov_url": "https://laws.e-gov.go.jp/law/415CO0000000507",
        "houritsu_history_url": "https://github.com/Kohei-Wada/houritsu/commits/main/laws/cabinet-order/415/415CO0000000507.md",
    },
    {
        "key": "rule",
        "label": "個人情報保護法施行規則",
        "full_title": "個人情報の保護に関する法律施行規則",
        "law_id": "428M60020000003",
        "raw_url": "https://raw.githubusercontent.com/Kohei-Wada/houritsu/main/laws/rule/428/428M60020000003.md",
        "egov_url": "https://laws.e-gov.go.jp/law/428M60020000003",
        "houritsu_history_url": "https://github.com/Kohei-Wada/houritsu/commits/main/laws/rule/428/428M60020000003.md",
    },
]
USER_AGENT = "guidelines-jp-bot/0.1 (+https://github.com/nobuhiro-uwu/guidelines-jp; civic-tech non-commercial archive)"


class Node:
    def __init__(self, tag: str, attrs: dict[str, str] | None = None, text: str = ""):
        self.tag = tag
        self.attrs = attrs or {}
        self.text = text
        self.children: list[Node] = []

    def cls_list(self) -> list[str]:
        return self.attrs.get("class", "").split()

    def has_class(self, name: str) -> bool:
        return name in self.cls_list()


VOID_TAGS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input",
    "link", "meta", "param", "source", "track", "wbr",
}


class DOMBuilder(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("document")
        self.stack: list[Node] = [self.root]

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]):
        t = tag.lower()
        attr_dict = {k.lower(): (v or "") for k, v in attrs}
        node = Node(t, attr_dict)
        self.stack[-1].children.append(node)
        if t not in VOID_TAGS:
            self.stack.append(node)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]):
        t = tag.lower()
        attr_dict = {k.lower(): (v or "") for k, v in attrs}
        node = Node(t, attr_dict)
        self.stack[-1].children.append(node)

    def handle_endtag(self, tag: str):
        t = tag.lower()
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == t:
                del self.stack[i:]
                break

    def handle_data(self, data: str):
        if data:
            self.stack[-1].children.append(Node("#text", text=data))


def find_first(node: Node, tag: str) -> Node | None:
    if node.tag == tag:
        return node
    for ch in node.children:
        found = find_first(ch, tag)
        if found is not None:
            return found
    return None


def plain_text(node: Node) -> str:
    if node.tag == "#text":
        return node.text
    if node.tag in ("script", "style"):
        return ""
    if node.tag == "br":
        return "\n"
    parts = [plain_text(ch) for ch in node.children]
    return "".join(parts)


def clean_inline(text: str) -> str:
    text = text.replace("\u00a0", " ").replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t\f\v]+", " ", text)
    text = re.sub(r" *\n *", "\n", text)
    return text.strip()


def extract_revision_note(main_node: Node) -> str:
    """冒頭の右寄せ段落から改定履歴表記（例: 平成28年11月（令和5年12月一部改正））を抽出。"""
    def walk(node: Node) -> list[str]:
        res: list[str] = []
        if node.tag == "p":
            style = node.attrs.get("style", "").replace(" ", "").lower()
            raw_lines = [clean_inline(l) for l in plain_text(node).splitlines()]
            lines = [l for l in raw_lines if l and l != "個人情報保護委員会"]
            txt = " ".join(lines)
            if ("text-align:right" in style or "令和" in txt or "平成" in txt) and len(txt) < 160:
                if any(k in txt for k in ("改正", "制定", "更新", "令和", "平成")) and "PDF版" not in txt:
                    res.append(txt)
        for ch in node.children:
            if len(res) >= 2:
                break
            res.extend(walk(ch))
        return res

    candidates = walk(main_node)
    return candidates[0] if candidates else ""


class PPCMarkdownRenderer:
    def __init__(self, base_url: str, doc_type: str):
        self.base_url = base_url
        self.doc_type = doc_type
        self.lines: list[str] = []
        self.skip_toc_heading = False
        self.seen_qa_body = False

    def resolve_url(self, href: str) -> str:
        if not href:
            return ""
        if href.startswith("#"):
            return href
        return urllib.parse.urljoin(self.base_url, href)

    def render_inline(self, node: Node) -> str:
        if node.tag == "#text":
            return re.sub(r"[ \t\r\n]+", " ", node.text.replace("\u00a0", " "))
        if node.tag in ("script", "style"):
            return ""
        if node.tag == "br":
            return "  \n"
        if node.tag == "img":
            src = node.attrs.get("src", "")
            alt = node.attrs.get("alt", "").strip()
            if "icon_pdf" in src or "icon_" in src or not alt:
                return ""
            return f"（図：{alt}）"
        if node.tag == "a":
            href = node.attrs.get("href", "").strip()
            inner = clean_inline("".join(self.render_inline(ch) for ch in node.children))
            if not inner:
                return ""
            if not href or href.startswith("#") or href.startswith("javascript:"):
                return inner
            full = self.resolve_url(href)
            return f"[{inner}]({full})"
        if node.tag in ("strong", "b"):
            inner = clean_inline("".join(self.render_inline(ch) for ch in node.children))
            return f"**{inner}**" if inner else ""
        if node.tag == "sup":
            inner = clean_inline("".join(self.render_inline(ch) for ch in node.children))
            return f"^{inner}" if inner else ""
        if node.tag == "sub":
            inner = clean_inline("".join(self.render_inline(ch) for ch in node.children))
            return f"_{inner}" if inner else ""
        return "".join(self.render_inline(ch) for ch in node.children)

    def is_toc_block(self, node: Node) -> bool:
        if node.tag == "ul" and (node.has_class("toc") or node.has_class("faq-index")):
            return True
        if node.tag == "ul" and node.has_class("list-main") and not self.seen_qa_body:
            # Q&A ページの冒頭目次リスト（faq-index を含む）を検出
            if self._contains_class(node, "faq-index") and not self._contains_class(node, "faq-list"):
                return True
        return False

    def _contains_class(self, node: Node, cls: str) -> bool:
        if node.has_class(cls):
            return True
        return any(self._contains_class(ch, cls) for ch in node.children)

    def is_pdf_header_links(self, node: Node) -> bool:
        if node.tag == "p":
            txt = clean_inline(plain_text(node))
            if "PDF版" in txt and ("新旧対照表" in txt or "PDF :" in txt) and len(txt) < 120:
                return True
        return False

    def emit_blank(self):
        if self.lines and self.lines[-1] != "":
            self.lines.append("")

    def render_table(self, table_node: Node):
        caption_text = ""
        rows: list[list[tuple[bool, str]]] = []

        def collect_rows(n: Node):
            nonlocal caption_text
            if n.tag == "caption":
                caption_text = clean_inline(self.render_inline(n))
            elif n.tag == "tr":
                row: list[tuple[bool, str]] = []
                for cell in n.children:
                    if cell.tag in ("th", "td"):
                        cell_md = self.render_cell(cell)
                        row.append((cell.tag == "th", cell_md))
                if row:
                    rows.append(row)
            else:
                for ch in n.children:
                    collect_rows(ch)

        collect_rows(table_node)
        if not rows:
            return

        self.emit_blank()
        if caption_text:
            self.lines.append(f"**{caption_text}**")
            self.lines.append("")

        max_cols = max(len(r) for r in rows)
        norm_rows: list[list[str]] = []
        for r in rows:
            vals = [c[1] for c in r]
            while len(vals) < max_cols:
                vals.append("")
            norm_rows.append(vals)

        first_is_header = all(is_th for is_th, _ in rows[0]) if rows[0] else False
        if first_is_header:
            header = norm_rows[0]
            body = norm_rows[1:]
        else:
            header = [f"項目{i + 1}" if max_cols > 1 else "内容" for i in range(max_cols)]
            body = norm_rows

        self.lines.append("| " + " | ".join(header) + " |")
        self.lines.append("| " + " | ".join(["---"] * max_cols) + " |")
        for b in body:
            self.lines.append("| " + " | ".join(b) + " |")
        self.emit_blank()

    def render_cell(self, cell: Node) -> str:
        parts: list[str] = []

        def walk_cell(n: Node):
            if n.tag == "#text":
                t = re.sub(r"[ \t\r\n]+", " ", n.text.replace("\u00a0", " "))
                if t.strip():
                    parts.append(t)
            elif n.tag == "br":
                parts.append("<br>")
            elif n.tag in ("p", "li", "div"):
                sub = clean_inline("".join(self.render_inline(ch) for ch in n.children))
                if sub:
                    prefix = "・" if n.tag == "li" else ""
                    parts.append(prefix + sub + "<br>")
            else:
                for ch in n.children:
                    walk_cell(ch)

        walk_cell(cell)
        text = "".join(parts)
        text = re.sub(r"(<br>\s*)+$", "", text)
        text = re.sub(r"\s*<br>\s*", "<br>", text)
        text = text.replace("|", "\\|").replace("\n", "<br>")
        return text.strip()

    def render_list(self, list_node: Node, depth: int = 0):
        ordered = list_node.tag == "ol"
        idx = 1
        indent = "  " * depth
        for ch in list_node.children:
            if ch.tag != "li":
                continue
            # li の中にさらに list-main / faq-list など大きな構造が入る場合（APPI Q&A の末尾など）
            if self._contains_class(ch, "faq-list") or any(c.tag in ("h2", "h3", "h4", "dl") for c in ch.children):
                for sub in ch.children:
                    self.render_block(sub)
                continue
            if ch.has_class("faq-index"):
                continue

            inline_parts: list[str] = []
            nested_blocks: list[Node] = []
            for sub in ch.children:
                if sub.tag in ("ul", "ol", "table", "dl"):
                    nested_blocks.append(sub)
                elif sub.tag in ("p", "div"):
                    t = clean_inline(self.render_inline(sub))
                    if t:
                        inline_parts.append(t)
                else:
                    t = self.render_inline(sub)
                    if t:
                        inline_parts.append(t)

            item_text = clean_inline(" ".join(inline_parts)).replace("\n", f"\n{indent}  ")
            marker = f"{idx}." if ordered else "-"
            if item_text:
                self.lines.append(f"{indent}{marker} {item_text}")
                idx += 1
            for nb in nested_blocks:
                if nb.tag in ("ul", "ol"):
                    self.render_list(nb, depth + 1)
                elif nb.tag == "table":
                    self.render_table(nb)
                elif nb.tag == "dl":
                    self.render_dl(nb)

    def render_dl(self, dl_node: Node):
        is_faq = dl_node.has_class("faq-list")
        if is_faq:
            self.seen_qa_body = True
            self.skip_toc_heading = False
        self.emit_blank()
        for ch in dl_node.children:
            if ch.tag == "dt":
                txt = clean_inline(self.render_inline(ch))
                if txt:
                    if is_faq:
                        self.emit_blank()
                        self.lines.append(f"##### {txt}")
                        self.emit_blank()
                    else:
                        self.lines.append(f"**{txt}**")
            elif ch.tag == "dd":
                if is_faq and (ch.has_class("faq-q1") or ch.has_class("faq-q") or ch.has_class("faq-a")):
                    self.render_faq_dd(ch)
                else:
                    # dd の中に p, ul, ol, table 等がある場合
                    has_block = any(c.tag in ("p", "ul", "ol", "table", "dl", "div") for c in ch.children)
                    if has_block:
                        for sub in ch.children:
                            self.render_block(sub)
                    else:
                        txt = clean_inline(self.render_inline(ch))
                        if txt:
                            self.lines.append(txt)
                            self.emit_blank()
        self.emit_blank()

    def render_faq_dd(self, dd: Node):
        head = ""
        body_nodes: list[Node] = []
        for ch in dd.children:
            if ch.tag == "span" and ch.has_class("faq-head"):
                head = clean_inline(plain_text(ch))
            elif ch.tag == "br":
                continue
            else:
                body_nodes.append(ch)

        if head:
            if dd.has_class("faq-a"):
                self.lines.append(f"**{head}**")
                self.emit_blank()
            else:
                self.emit_blank()
                self.lines.append(f"###### {head}")
                self.emit_blank()

        for bn in body_nodes:
            self.render_block(bn)
        self.emit_blank()

    def render_block(self, node: Node):
        if node.tag in ("script", "style", "nav", "header", "footer"):
            return
        if node.tag == "#text":
            txt = clean_inline(node.text)
            if txt:
                self.lines.append(txt)
            return

        if self.is_toc_block(node) or self.is_pdf_header_links(node):
            return

        if node.tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            txt = clean_inline(self.render_inline(node))
            if not txt:
                return
            if txt == "目次":
                self.skip_toc_heading = True
                return
            if self.doc_type == "qa" and not self.seen_qa_body and self.skip_toc_heading:
                return
            if self.skip_toc_heading:
                self.skip_toc_heading = False
            level = int(node.tag[1])
            # h2 -> ##, h3 -> ###, ... (h1 はフロントマター後のタイトル用に予約)
            md_level = max(2, min(6, level))
            self.emit_blank()
            self.lines.append(f"{'#' * md_level} {txt}")
            self.emit_blank()
            return

        if node.tag == "p":
            txt = clean_inline(self.render_inline(node))
            if not txt:
                return
            if self.doc_type == "qa" and not self.seen_qa_body and (self.skip_toc_heading or txt.startswith("[FAQ検索]")):
                return
            # 冒頭の改定日付・委員会名のみの右寄せ段落はフロントマターに入れるためスキップ可（ただし本文注記は残す）
            style = node.attrs.get("style", "").replace(" ", "").lower()
            if "text-align:right" in style and "個人情報保護委員会" in txt and len(txt) < 120:
                return
            self.emit_blank()
            self.lines.append(txt)
            self.emit_blank()
            return

        if node.tag in ("ul", "ol"):
            self.emit_blank()
            self.render_list(node, depth=0)
            self.emit_blank()
            return

        if node.tag == "dl":
            self.render_dl(node)
            return

        if node.tag == "table":
            self.render_table(node)
            return

        if node.tag == "hr":
            self.emit_blank()
            self.lines.append("---")
            self.emit_blank()
            return

        # div 等コンテナ
        if node.has_class("toc") or node.has_class("p-pagetop") or node.has_class("l-breadcrumb"):
            return
        # もし div の中にブロック要素がなければ段落として出力
        has_block = any(
            c.tag in ("div", "p", "ul", "ol", "dl", "table", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article")
            for c in node.children
        )
        if not has_block:
            txt = clean_inline(self.render_inline(node))
            if txt:
                self.emit_blank()
                self.lines.append(txt)
                self.emit_blank()
            return

        for ch in node.children:
            self.render_block(ch)

    def render(self, main_node: Node) -> str:
        self.render_block(main_node)
        out = "\n".join(self.lines)
        out = re.sub(r"\n{3,}", "\n\n", out)
        return out.strip() + "\n"


def html_to_markdown(raw_html: str, source: dict) -> tuple[str, str]:
    builder = DOMBuilder()
    builder.feed(raw_html)
    main_node = find_first(builder.root, "main") or find_first(builder.root, "body") or builder.root

    revision_note = extract_revision_note(main_node)
    renderer = PPCMarkdownRenderer(base_url=source["url"], doc_type=source.get("doc_type", "guideline"))
    body_md = renderer.render(main_node)

    # 先頭の見出しがタイトルと完全に重複していれば整理
    frontmatter_lines = [
        "---",
        f'id: "{source["id"]}"',
        f'title: "{source["title"]}"',
        f'org: "{source["org"]}"',
        f'source_url: "{source["url"]}"',
        f'license: "{source["license"]}"',
        f'license_url: "{source["license_url"]}"',
        f'revision_note: "{revision_note}"',
        "unofficial: true",
        "---",
        "",
        f'# {source["title"]}',
        "",
        f'> **出典・利用上の注意（非公式アーカイブ）**  ',
        f'> 出典：{source["org"]}ウェブサイト（{source["url"]}）を加工（Markdown形式への変換・整形）して作成。  ',
        f'> 利用規約：[{source["license"]}]({source["license_url"]}) に準拠。  ',
        f'> 本ファイルは個人による非公式の変換アーカイブであり、{source["org"]}が作成したものではありません。正確な最新情報・法的確認は必ず公式一次ページをご参照ください。',
        "",
    ]
    if revision_note:
        frontmatter_lines.append(f"**公式表記の改定情報：** {revision_note}")
        frontmatter_lines.append("")
    frontmatter_lines.append("---")
    frontmatter_lines.append("")

    full_md = "\n".join(frontmatter_lines) + "\n" + body_md
    full_md = re.sub(r"\n{3,}", "\n\n", full_md)
    return full_md, revision_note


def fetch_url(url: str) -> tuple[str, dict[str, str]]:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "ja,en;q=0.5",
        },
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw_bytes = resp.read()
        charset = resp.headers.get_content_charset() or "utf-8"
        text = raw_bytes.decode(charset, errors="replace")
        meta = {
            "etag": resp.headers.get("ETag", ""),
            "last_modified": resp.headers.get("Last-Modified", ""),
            "content_length": str(len(raw_bytes)),
        }
        return text, meta


def load_state() -> dict:
    if STATE_PATH.exists():
        return json.loads(STATE_PATH.read_text(encoding="utf-8"))
    return {"updated_at": "", "documents": {}}


def save_state(state: dict):
    STATE_PATH.parent.mkdir(parents=True, exist_ok=True)
    STATE_PATH.write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def zenkaku_to_hankaku_digits(s: str) -> str:
    return s.translate(str.maketrans("０１２３４５６７８９", "0123456789"))


def infer_revision_doc(href: str, label: str) -> tuple[str, str]:
    low = href.lower()
    if "guidelines01" in low or "guidlines01" in low or "通則編" in label:
        return "ppc-guidelines-tsusoku", "ガイドライン（通則編）"
    if "guidelines02" in low or "guidlines02" in low or "外国にある第三者" in label:
        return "ppc-guidelines-offshore", "外国にある第三者への提供編"
    if "guidelines03" in low or "guidlines03" in low or "確認・記録義務" in label:
        return "ppc-guidelines-thirdparty", "第三者提供時の確認・記録義務編"
    if "guidelines04" in low or "guidlines04" in low or "仮名加工" in label or "匿名加工" in label:
        return "ppc-guidelines-anonymous", "仮名加工情報・匿名加工情報編"
    if "nintei_dantai" in low or "認定個人情報保護団体" in label:
        return "ppc-guidelines-ninteidantai", "認定個人情報保護団体編"
    if "appi_qa" in low or "q＆a" in label.lower() or "q&a" in label.lower():
        if "kouteki" in low or "行政機関" in label:
            return "ppc-koutekibumon-qa", "行政機関等向け Q&A"
        return "ppc-appi-qa", "よくある質問（事業者向け Q&A）"
    if "koutekibumon_guidelines" in low or "行政機関等編" in label:
        return "ppc-guidelines-administrative", "ガイドライン（行政機関等編）"
    if "koutekibumon_qa" in low or "事務対応ガイド" in label:
        return "ppc-koutekibumon-qa", "行政機関等向け Q&A"
    if "houritsu" in low or "sekourei" in low or "kisoku" in low:
        return "statute", "法律・政令・規則"
    return "other", "その他・関連資料"


def parse_revision_date(href: str, label: str) -> tuple[str, str]:
    """和暦表記またはファイル名 YYMMDD から (sort_date YYYY-MM-DD, display_date) を返す。"""
    norm = zenkaku_to_hankaku_digits(label)
    m = re.search(r"(令和|平成)\s*(\d+|元)\s*年\s*(\d+)\s*月(?:\s*(\d+)\s*日)?", norm)
    if m:
        era, y_str, mo_str, d_str = m.group(1), m.group(2), m.group(3), m.group(4)
        y_num = 1 if y_str == "元" else int(y_str)
        west_y = (2018 + y_num) if era == "令和" else (1988 + y_num)
        mo = int(mo_str)
        day = int(d_str) if d_str else 1
        disp = f"{era}{y_str}年{mo}月" + (f"{day}日" if d_str else "")
        return f"{west_y:04d}-{mo:02d}-{day:02d}", disp

    fn = Path(href).name
    m2 = re.match(r"^(\d{2})(\d{2})(\d{2})_", fn)
    if m2:
        yy, mo, dd = int(m2.group(1)), int(m2.group(2)), int(m2.group(3))
        if 18 <= yy <= 40 and 1 <= mo <= 12 and 1 <= dd <= 31:
            west_y = 2000 + yy
            reiwa = west_y - 2018
            disp = f"令和{reiwa}年{mo}月{dd}日" if reiwa >= 1 else f"{west_y}年{mo}月{dd}日"
            return f"{west_y:04d}-{mo:02d}-{dd:02d}", disp

    m3 = re.match(r"^(\d{2})(\d{2})_", fn)
    if m3:
        yy, mo = int(m3.group(1)), int(m3.group(2))
        if 18 <= yy <= 40 and 1 <= mo <= 12:
            west_y = 2000 + yy
            reiwa = west_y - 2018
            disp = f"令和{reiwa}年{mo}月" if reiwa >= 1 else f"{west_y}年{mo}月"
            return f"{west_y:04d}-{mo:02d}-01", disp

    return "0000-00-00", ""


def fetch_official_revisions() -> list[dict]:
    """PPC 法令・ガイドライン一覧ページから公式の新旧対照表・Q&A更新PDF一覧を抽出。"""
    raw_html, _ = fetch_url(PPC_LEGAL_INDEX_URL)
    seen_urls: set[str] = set()
    items: list[dict] = []

    for m in re.finditer(r'<a[^>]+href="(/files/pdf/[^"]+)"[^>]*>(.*?)</a>', raw_html, re.S):
        href = m.group(1)
        label = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", html.unescape(m.group(2)))).strip()
        if not any(k in href.lower() or k in label for k in ("shinkyu", "sinkyu", "tsuikakoushin", "新旧対照表", "追加・更新")):
            continue
        full_url = urllib.parse.urljoin(PPC_LEGAL_INDEX_URL, href)
        if full_url in seen_urls:
            continue
        seen_urls.add(full_url)

        doc_id, doc_label = infer_revision_doc(href, label)
        if doc_id == "other":
            continue
        sort_date, date_disp = parse_revision_date(href, label)
        # サイズ表記を分離
        size_m = re.search(r"\(PDF\s*:\s*([^)]+)\)", label)
        size_str = size_m.group(1).strip() if size_m else ""
        clean_label = re.sub(r"\s*\(PDF\s*:[^)]+\)\s*", "", label).strip()
        if clean_label == "新旧対照表":
            clean_label = f"{doc_label} 新旧対照表（最新版）"

        items.append({
            "doc_id": doc_id,
            "doc_label": doc_label,
            "date": sort_date,
            "date_display": date_disp,
            "title": clean_label,
            "pdf_size": size_str,
            "url": full_url,
            "source_org": "個人情報保護委員会",
        })

    items.sort(key=lambda x: (x["date"], x["doc_id"]), reverse=True)
    REVISIONS_PATH.parent.mkdir(parents=True, exist_ok=True)
    REVISIONS_PATH.write_text(json.dumps(items, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return items


def fetch_statutes() -> list[str]:
    """Kohei-Wada/houritsu から個人情報保護法・施行令・施行規則の最新 Markdown を取得して保存。"""
    STATUTES_DIR.mkdir(parents=True, exist_ok=True)
    fetched: list[str] = []
    for st in STATUTE_SOURCES:
        raw_md, _ = fetch_url(st["raw_url"])
        out = STATUTES_DIR / f"{st['key']}_{st['law_id']}.md"
        out.write_text(raw_md, encoding="utf-8")
        fetched.append(st["key"])
    return fetched


def main() -> int:
    parser = argparse.ArgumentParser(description="Fetch and convert official guidelines to Markdown.")
    parser.add_argument("--only", help="Comma-separated source IDs to process")
    parser.add_argument("--sleep", type=float, default=1.0, help="Seconds to wait between HTTP requests")
    args = parser.parse_args()

    cfg = json.loads(SOURCES_PATH.read_text(encoding="utf-8"))
    sources = cfg["sources"]
    if args.only:
        allowed = {s.strip() for s in args.only.split(",") if s.strip()}
        sources = [s for s in sources if s["id"] in allowed]

    state = load_state()
    now_iso = dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).isoformat(timespec="seconds")
    changed_ids: list[str] = []
    errors: list[str] = []

    for i, src in enumerate(sources):
        if i > 0 and args.sleep > 0:
            time.sleep(args.sleep)
        print(f"[{i+1}/{len(sources)}] Fetching {src['id']} ({src['url']}) ...", flush=True)
        try:
            raw_html, http_meta = fetch_url(src["url"])
            md, revision_note = html_to_markdown(raw_html, src)
        except Exception as e:
            msg = f"ERROR {src['id']}: {e}"
            print(msg, file=sys.stderr)
            errors.append(msg)
            continue

        out_path = ROOT / src["output_path"]
        out_path.parent.mkdir(parents=True, exist_ok=True)

        new_hash = hashlib.sha256(md.encode("utf-8")).hexdigest()
        old_md = out_path.read_text(encoding="utf-8") if out_path.exists() else ""
        old_hash = hashlib.sha256(old_md.encode("utf-8")).hexdigest() if old_md else ""

        if new_hash != old_hash:
            out_path.write_text(md, encoding="utf-8")
            changed_ids.append(src["id"])
            status = "UPDATED"
        else:
            status = "UNCHANGED"

        state["documents"][src["id"]] = {
            "title": src["title"],
            "short_title": src["short_title"],
            "org": src["org"],
            "url": src["url"],
            "output_path": src["output_path"],
            "revision_note": revision_note,
            "sha256": new_hash,
            "chars": len(md),
            "lines": md.count("\n"),
            "last_checked_at": now_iso,
            "last_changed_at": now_iso if status == "UPDATED" else state["documents"].get(src["id"], {}).get("last_changed_at", now_iso),
            "etag": http_meta.get("etag", ""),
            "last_modified": http_meta.get("last_modified", ""),
        }
        print(f"  -> {status} ({len(md):,} chars, revision='{revision_note}')", flush=True)

    state["updated_at"] = now_iso
    save_state(state)

    if not args.only:
        try:
            time.sleep(args.sleep)
            revs = fetch_official_revisions()
            print(f"[revisions] Extracted {len(revs)} official revision PDFs from PPC index.", flush=True)
        except Exception as e:
            print(f"WARN revisions: {e}", file=sys.stderr)
        try:
            time.sleep(args.sleep)
            st_keys = fetch_statutes()
            print(f"[statutes] Fetched {len(st_keys)} related statutes from houritsu ({', '.join(st_keys)}).", flush=True)
        except Exception as e:
            print(f"WARN statutes: {e}", file=sys.stderr)

    print(f"\nDone. Changed: {len(changed_ids)}, Errors: {len(errors)}")
    if changed_ids:
        print("Changed IDs:", ", ".join(changed_ids))
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
