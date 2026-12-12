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
SITE_BASE_URL = "https://nobuhiro-uwu.github.io/guidelines-jp"
SOURCES_PATH = ROOT / "sources.json"
STATE_PATH = ROOT / "data" / "state.json"
REVISIONS_PATH = ROOT / "data" / "official_revisions.json"
STATUTES_DIR = ROOT / "data" / "statutes"
DOCS_DIR = ROOT / "docs"
DATA_DIR = DOCS_DIR / "data"
DOCS_DATA_DIR = DATA_DIR / "docs"
RAW_DIR = DOCS_DIR / "raw"

STATUTE_META = {
    "act": {
        "key": "act",
        "label": "個人情報保護法",
        "full_title": "個人情報の保護に関する法律",
        "law_id": "415AC0000000057",
        "egov_url": "https://laws.e-gov.go.jp/law/415AC0000000057",
        "houritsu_history_url": "https://github.com/Kohei-Wada/houritsu/commits/main/laws/act/415/415AC0000000057.md",
    },
    "order": {
        "key": "order",
        "label": "個人情報保護法施行令",
        "full_title": "個人情報の保護に関する法律施行令",
        "law_id": "415CO0000000507",
        "egov_url": "https://laws.e-gov.go.jp/law/415CO0000000507",
        "houritsu_history_url": "https://github.com/Kohei-Wada/houritsu/commits/main/laws/cabinet-order/415/415CO0000000507.md",
    },
    "rule": {
        "key": "rule",
        "label": "個人情報保護法施行規則",
        "full_title": "個人情報の保護に関する法律施行規則",
        "law_id": "428M60020000003",
        "egov_url": "https://laws.e-gov.go.jp/law/428M60020000003",
        "houritsu_history_url": "https://github.com/Kohei-Wada/houritsu/commits/main/laws/rule/428/428M60020000003.md",
    },
}


def kanji_to_int(text: str) -> int | None:
    """日本の法令の漢数字（例: 二十七、百六十六、十）を整数へ変換。"""
    s = text.strip().translate(str.maketrans("０１２３４５６７８９", "0123456789"))
    if s.isdigit():
        return int(s)
    digits = {"〇": 0, "零": 0, "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}
    units = {"十": 10, "百": 100, "千": 1000}
    total = 0
    cur = 0
    for ch in s:
        if ch in digits:
            cur = digits[ch]
        elif ch in units:
            u = units[ch]
            total += (cur if cur > 0 else 1) * u
            cur = 0
        else:
            return None
    total += cur
    return total if total > 0 else None


def parse_article_key(heading: str) -> str | None:
    """'第二十七条（第三者提供の制限）' や '第十七条の二（...）' から '27' / '17-2' を抽出。"""
    m = re.match(r"^第([〇零一二三四五六七八九十百千0-9０-９]+)条(?:の([〇零一二三四五六七八九十百千0-9０-９]+))?(?:の([〇零一二三四五六七八九十百千0-9０-９]+))?", heading.strip())
    if not m:
        return None
    parts: list[str] = []
    for g in m.groups():
        if g is None:
            continue
        n = kanji_to_int(g)
        if n is None:
            return None
        parts.append(str(n))
    return "-".join(parts) if parts else None


def build_statutes_payload() -> dict:
    """data/statutes/*.md から条文辞書を構築する。"""
    laws_meta: dict[str, dict] = {}
    articles: dict[str, dict] = {}

    if not STATUTES_DIR.exists():
        return {"laws": laws_meta, "articles": articles}

    for key, info in STATUTE_META.items():
        path = STATUTES_DIR / f"{key}_{info['law_id']}.md"
        if not path.exists():
            continue
        raw = path.read_text(encoding="utf-8")
        enforced = ""
        law_num = ""
        body = raw
        if raw.startswith("---\n"):
            end = raw.find("\n---\n", 4)
            if end != -1:
                fm = raw[4:end]
                body = raw[end + 5:]
                m_enf = re.search(r'enforced:\s*"?([0-9-]+)"?', fm)
                if m_enf:
                    enforced = m_enf.group(1)
                m_num = re.search(r'law_num:\s*"([^"]+)"', fm)
                if m_num:
                    law_num = m_num.group(1)

        laws_meta[key] = {
            **info,
            "law_num": law_num,
            "enforced": enforced,
        }

        # 本則のみを対象（附則の同名条文で上書きされないようにする）
        cur_heading = ""
        cur_lines: list[str] = []
        in_fusoku = False

        def flush_article():
            if not cur_heading or in_fusoku:
                return
            art_num = parse_article_key(cur_heading)
            if not art_num:
                return
            art_id = f"{key}:{art_num}"
            if art_id not in articles:
                articles[art_id] = {
                    "law_key": key,
                    "article_num": art_num,
                    "heading": cur_heading,
                    "body": "\n".join(cur_lines).strip(),
                }

        for line in body.splitlines():
            if re.match(r"^#{1,3}\s+附\s*則", line):
                flush_article()
                in_fusoku = True
                cur_heading = ""
                cur_lines = []
                continue
            if in_fusoku:
                continue
            m_art = re.match(r"^#{2,6}\s+(第[〇零一二三四五六七八九十百千0-9０-９]+条.*)$", line)
            if m_art:
                flush_article()
                cur_heading = m_art.group(1).strip()
                cur_lines = []
            elif re.match(r"^#{1,6}\s+", line):
                flush_article()
                cur_heading = ""
                cur_lines = []
            elif cur_heading:
                cur_lines.append(line)
        flush_article()

    return {"laws": laws_meta, "articles": articles}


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
            heading_display = cur_title
            # Q&A の「Ｑ１－１」だけの見出しに、1行目の質問文を自動で添えて検索結果を見やすくする
            if re.match(r"^[ＱQ][０-９0-9]", cur_title) and len(cur_title) <= 16:
                first_line = ""
                for ln in cur_lines:
                    s = ln.strip()
                    if s and not s.startswith("**Ａ") and not s.startswith("**A"):
                        first_line = re.sub(r"[*_`]", "", s)
                        break
                if first_line:
                    short_q = first_line[:90] + ("…" if len(first_line) > 90 else "")
                    heading_display = f"{cur_title}　{short_q}"
            sections.append({
                "id": f"sec-{sec_idx}",
                "level": cur_level,
                "heading": heading_display,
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
        "    <title>個人情報・AIルール検索（非公式）</title>\n"
        "    <description>国の個人情報保護・AI事業者ガイドラインとQ&amp;AをMarkdown化し改定差分を追跡する非公式アーカイブ</description>\n"
        "    <language>ja</language>\n"
        f"    <lastBuildDate>{now_rfc}</lastBuildDate>\n"
        + "\n".join(items_xml)
        + "\n  </channel>\n</rss>\n"
    )


def main() -> int:
    cfg = json.loads(SOURCES_PATH.read_text(encoding="utf-8"))
    state = json.loads(STATE_PATH.read_text(encoding="utf-8")) if STATE_PATH.exists() else {"documents": {}}
    official_revisions = (
        json.loads(REVISIONS_PATH.read_text(encoding="utf-8")) if REVISIONS_PATH.exists() else []
    )
    latest_rev_by_doc: dict[str, dict] = {}
    for rev in official_revisions:
        did = rev.get("doc_id", "")
        if did and did not in latest_rev_by_doc:
            latest_rev_by_doc[did] = rev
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
            "latest_revision_pdf": latest_rev_by_doc.get(src["id"]),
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
        json.dumps(
            {
                "built_at": built_at,
                "commits": history,
                "official_revisions": official_revisions,
            },
            ensure_ascii=False,
            indent=2,
        ) + "\n",
        encoding="utf-8",
    )

    statutes_payload = build_statutes_payload()
    (DATA_DIR / "statutes.json").write_text(
        json.dumps(
            {
                "built_at": built_at,
                "source_note": "e-Gov法令検索（デジタル庁）をもとに構造化された Kohei-Wada/houritsu の最新データから条文を抽出。",
                **statutes_payload,
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    # AI エージェント & ブラウザ共用の推薦トピック設定と llms.txt を生成
    recommend_topics = [
        {
            "id": "leak",
            "label": "漏えい・紛失・誤送信が起きたとき",
            "triggers": ["漏えい", "漏洩", "漏れ", "流出", "誤送信", "紛失", "ランサムウェア", "不正アクセス", "乗っ取り", "事故", "インシデント", "報告"],
            "expand": ["漏えい", "報告", "本人への通知", "安全管理措置"],
            "recommended_docs": ["ppc-guidelines-tsusoku", "ppc-appi-qa"],
            "reason": "漏えい等の報告義務・本人通知の基準と具体的な対応例が載っています。",
        },
        {
            "id": "overseas-cloud",
            "label": "海外クラウド・国外サービス・越境移転",
            "triggers": ["海外", "外国", "国外", "クラウド", "aws", "gcp", "azure", "google", "saas", "openai", "米国", "アメリカ", "eu", "越境", "サーバー"],
            "expand": ["外国にある第三者", "外国", "クラウド", "越境", "委託"],
            "recommended_docs": ["ppc-guidelines-offshore", "ppc-appi-qa"],
            "reason": "国外サーバーや海外企業へデータを渡す際の同意・情報提供・例外ルールが載っています。",
        },
        {
            "id": "police-inquiry",
            "label": "警察・捜査機関などへの情報提供・照会",
            "triggers": ["警察", "捜査", "照会", "検察", "裁判所", "弁護士会"],
            "expand": ["警察", "照会", "捜査", "法令に基づく場合", "第三者提供", "同意"],
            "recommended_docs": ["ppc-appi-qa", "ppc-guidelines-tsusoku"],
            "reason": "警察からの捜査関係事項照会に対し、本人同意なく回答・提供できる条件が載っています。",
        },
        {
            "id": "camera",
            "label": "防犯カメラ・顔認証・映像データ",
            "triggers": ["カメラ", "防犯カメラ", "監視カメラ", "録画", "映像", "動画", "顔認証", "顔識別", "写真", "撮影"],
            "expand": ["カメラ", "防犯カメラ", "顔識別", "利用目的", "個人識別符号"],
            "recommended_docs": ["ppc-appi-qa", "ppc-guidelines-tsusoku"],
            "reason": "防犯カメラ映像の個人情報該当性や通知・公表の実務Q&Aが充実しています。",
        },
        {
            "id": "thirdparty-transfer",
            "label": "他社への提供・共有・業務委託・名簿",
            "triggers": ["第三者", "他社", "外部", "共有", "渡す", "提供", "委託", "外注", "名簿", "名刺", "営業", "共同利用", "オプトアウト", "警察", "弁護士"],
            "expand": ["第三者提供", "委託", "共同利用", "確認", "記録", "オプトアウト"],
            "recommended_docs": ["ppc-guidelines-thirdparty", "ppc-guidelines-tsusoku", "ppc-appi-qa"],
            "reason": "同意が必要な範囲、委託・共同利用の例外、提供時の確認・記録義務が整理されています。",
        },
        {
            "id": "employee-sensitive",
            "label": "従業員情報・健康診断・要配慮個人情報",
            "triggers": ["社員", "従業員", "バイト", "採用", "人事", "健康診断", "病歴", "診断書", "医療", "障害", "要配慮", "犯罪歴", "センシティブ"],
            "expand": ["要配慮個人情報", "従業者", "健康", "取得", "同意"],
            "recommended_docs": ["ppc-guidelines-tsusoku", "ppc-appi-qa"],
            "reason": "要配慮個人情報の定義・取得時の事前同意・従業者監督のルールが確認できます。",
        },
        {
            "id": "contact-info",
            "label": "メールアドレス・氏名・住所・Cookie等",
            "triggers": ["メール", "メアド", "メルマガ", "メールアドレス", "電話番号", "住所", "氏名", "名前", "cookie", "クッキー", "ipアドレス", "id", "顧客"],
            "expand": ["メールアドレス", "個人情報", "個人関連情報", "識別"],
            "recommended_docs": ["ppc-appi-qa", "ppc-guidelines-tsusoku"],
            "reason": "メールアドレス単体や Cookie 等が個人情報・個人関連情報に当たるかの具体例が載っています。",
        },
        {
            "id": "ai-governance",
            "label": "AI事業者ガイドライン・AIエージェント・生成AIの運用",
            "triggers": ["aiエージェント", "生成ai", "ai事業者", "aiガバナンス", "広島ai", "フィジカルai", "ハルシネーション", "バイアス", "ai開発", "ai提供", "ai利用", "チェックリスト", "ai"],
            "expand": ["AI", "AIエージェント", "ガバナンス", "安全性", "公平性", "透明性", "人間中心", "プライバシー保護"],
            "recommended_docs": ["soumu-ai-guideline-main", "soumu-ai-guideline-checklist"],
            "reason": "AI開発者・提供者・利用者の責務、AIエージェントや生成AIのリスク対策、実務チェックリストがまとまっています。",
        },
        {
            "id": "anonymization-ai",
            "label": "データ分析・学習データ・仮名加工・匿名加工",
            "triggers": ["機械学習", "学習", "分析", "統計", "加工", "匿名", "仮名", "ビッグデータ", "マスキング", "データ活用"],
            "expand": ["仮名加工情報", "匿名加工情報", "加工", "統計", "利用目的"],
            "recommended_docs": ["ppc-guidelines-anonymous", "ppc-appi-qa", "soumu-ai-guideline-main"],
            "reason": "個人を特定できない形への加工基準と、データ分析・AI学習時のルールがまとまっています。",
        },
        {
            "id": "security",
            "label": "安全管理措置・パスワード・暗号化・社内規程",
            "triggers": ["安全管理", "セキュリティ", "暗号化", "パスワード", "アクセス制御", "規程", "ポリシー", "プライバシーポリシー", "中小企業", "管理"],
            "expand": ["安全管理措置", "基本方針", "規律", "組織的", "技術的"],
            "recommended_docs": ["ppc-guidelines-tsusoku", "ppc-appi-qa"],
            "reason": "組織的・人的・物理的・技術的安全管理措置の具体手法（中小規模事業者向けの特例含む）が載っています。",
        },
        {
            "id": "public-sector",
            "label": "自治体・市役所・公立学校・行政機関の実務",
            "triggers": ["自治体", "市役所", "県庁", "役所", "公務員", "行政機関", "公立", "国立大学", "学校", "条例", "開示請求", "窓口"],
            "expand": ["行政機関等", "地方公共団体", "保有個人情報", "開示", "利用目的"],
            "recommended_docs": ["ppc-guidelines-administrative", "ppc-koutekibumon-qa"],
            "reason": "自治体・国・独立行政法人・公立学校向けの基準と窓口実務Q&Aがまとまっています。",
        },
    ]
    # トップの検索例・主要シーンに対して「まず読むQ&A」を Q番号プレフィックスから自動解決して埋め込む
    scene_specs = [
        {
            "id": "scene-overseas-cloud",
            "match_all": [["海外", "外国", "国外"], ["クラウド", "サーバ", "サーバー", "aws", "google", "saas"]],
            "doc_id": "ppc-appi-qa",
            "heading_prefix": "Ｑ12－４",
            "note": "外国事業者のクラウドを利用するとき、外国にある第三者への提供に当たるかの基本判断です。",
        },
        {
            "id": "scene-camera-police",
            "match_all": [["警察", "捜査"], ["渡", "提供", "照会", "回答", "カメラ", "映像"]],
            "doc_id": "ppc-appi-qa",
            "heading_prefix": "Ｑ７－17",
            "note": "警察からの照会に対し、本人の同意なく回答・提供できる条件と確認事項です。",
        },
        {
            "id": "scene-email-leak",
            "match_all": [["メール", "メアド", "メールアドレス", "電話番号", "住所"], ["漏えい", "漏洩", "漏れ", "流出", "誤送信"]],
            "doc_id": "ppc-appi-qa",
            "heading_prefix": "Ｑ６－11",
            "note": "メールアドレス等が漏えいしたときに、個人情報保護委員会への報告対象に当たるかの基準です。",
        },
        {
            "id": "scene-health-check",
            "match_all": [["健康診断", "健診", "病歴", "診断書"]],
            "doc_id": "ppc-appi-qa",
            "heading_prefix": "Ｑ１－28",
            "note": "健康診断の結果が「要配慮個人情報」に該当すること（取得時の同意・厳重な管理の前提）を確認できます。",
        },
        {
            "id": "scene-business-card",
            "match_all": [["名刺"]],
            "doc_id": "ppc-appi-qa",
            "heading_prefix": "Ｑ４－16",
            "note": "名刺交換で得た連絡先を自社の営業・広告案内等に使えるか（利用目的の考え方）の具体例です。",
        },
        {
            "id": "scene-city-hall",
            "match_all": [["市役所", "自治体", "役所", "行政機関", "地方公共団体", "窓口"]],
            "doc_id": "ppc-koutekibumon-qa",
            "heading_prefix": "Ｑ３－３－２",
            "note": "自治体や行政機関が保有個人情報を利用・提供する際の基本的な留意事項です。",
        },
        {
            "id": "scene-ai-agent-business",
            "match_all": [["ai", "生成ai", "aiエージェント"], ["業務", "導入", "注意", "チェック", "リスク", "ガイドライン", "ガバナンス", "使"]],
            "doc_id": "soumu-ai-guideline-checklist",
            "heading_prefix": "別添7 A",
            "note": "AIを開発・提供・利用する全主体が最初に点検すべき共通指針のチェックリストです。",
        },
    ]

    featured_scenes: list[dict] = []
    for sp in scene_specs:
        matched_entry = next(
            (e for e in search_entries if e["doc_id"] == sp["doc_id"] and e["heading"].startswith(sp["heading_prefix"])),
            None,
        )
        if matched_entry:
            featured_scenes.append({
                "id": sp["id"],
                "match_all": sp["match_all"],
                "doc_id": matched_entry["doc_id"],
                "doc_title": matched_entry["doc_title"],
                "sec_id": matched_entry["sec_id"],
                "heading": matched_entry["heading"],
                "url": matched_entry["url"],
                "note": sp["note"],
                "excerpt": matched_entry["text"][:160] + ("…" if len(matched_entry["text"]) > 160 else ""),
            })

    (DATA_DIR / "recommend_topics.json").write_text(
        json.dumps(
            {"built_at": built_at, "topics": recommend_topics, "featured_scenes": featured_scenes},
            ensure_ascii=False,
            indent=2,
        ) + "\n",
        encoding="utf-8",
    )

    # AI エージェント向け llms.txt を生成
    llms_lines = [
        "# 個人情報・AIルール検索（非公式 / guidelines-jp）",
        "",
        "> 個人情報保護委員会および総務省・経済産業省が公開する公式ガイドライン・Q&A（公共データ利用規約 第1.0版 / PDL1.0 準拠）を Markdown 化し、改定履歴を管理する非公式アーカイブです。",
        "> 回答や調査に利用する場合は、必ず出典（各省庁ウェブサイト・公式URL）を明記してください。",
        "",
        "## 目的別おすすめ資料（AI エージェント向けルーティング）",
        "",
    ]
    doc_by_id = {d["id"]: d for d in catalog_docs}
    for t in recommend_topics:
        recs = []
        for did in t["recommended_docs"]:
            if did in doc_by_id:
                recs.append(f"[{doc_by_id[did]['short_title']}](./raw/{did}.md)")
        llms_lines.append(f"- **{t['label']}**：{' / '.join(recs)} — {t['reason']}")
    llms_lines.extend([
        "",
        "## 収録ドキュメント一覧（Markdown 原文 / 構造化 JSON）",
        "",
    ])
    for d in catalog_docs:
        llms_lines.append(
            f"- [{d['title']}](./raw/{d['id']}.md) | [JSON](./data/docs/{d['id']}.json) | [公式一次ページ]({d['url']}) — {d['summary']}（{d['revision_note']}）"
        )
    llms_lines.extend([
        "",
        "## 機械可読インデックス",
        "",
        "- [カタログ JSON](./data/catalog.json)",
        "- [トピック推薦マップ JSON](./data/recommend_topics.json)",
        "- [全セクション検索インデックス JSON](./data/search_index.json)",
        "- [改定履歴 JSON](./data/history.json)",
        "- [更新 RSS フィード](./feed.xml)",
        "",
    ])
    (DOCS_DIR / "llms.txt").write_text("\n".join(llms_lines), encoding="utf-8")

    (DOCS_DIR / "feed.xml").write_text(build_rss(catalog, history), encoding="utf-8")

    # SEO 用 sitemap.xml と robots.txt を生成
    today = dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).strftime("%Y-%m-%d")
    sitemap_urls = [
        (f"{SITE_BASE_URL}/", "1.0", "daily"),
        (f"{SITE_BASE_URL}/llms.txt", "0.7", "daily"),
    ]
    sitemap_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(
            f"  <url>\n    <loc>{u}</loc>\n    <lastmod>{today}</lastmod>\n    <changefreq>{freq}</changefreq>\n    <priority>{prio}</priority>\n  </url>"
            for u, prio, freq in sitemap_urls
        )
        + "\n</urlset>\n"
    )
    (DOCS_DIR / "sitemap.xml").write_text(sitemap_xml, encoding="utf-8")
    (DOCS_DIR / "robots.txt").write_text(
        f"User-agent: *\nAllow: /\n\nSitemap: {SITE_BASE_URL}/sitemap.xml\n",
        encoding="utf-8",
    )

    print(f"Built site data: {len(catalog_docs)} docs, {len(search_entries)} sections, {len(history)} commits.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
