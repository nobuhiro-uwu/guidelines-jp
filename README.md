# 個人情報・AIルール検索（非公式 / guidelines-jp）

* **公開サイト：** https://nobuhiro-uwu.github.io/guidelines-jp/
* **制作記事（Zenn）：** https://zenn.dev/nobuhiro_uwu/articles/7573e626c1f85b
* **AI エージェント向け案内（llms.txt）：** https://nobuhiro-uwu.github.io/guidelines-jp/llms.txt

> **非公式アーカイブ・免責事項**  
> 本リポジトリおよび公開サイトは、個人による非公式のオープンプロジェクトです。国の機関・地方公共団体が作成した公式サービスではありません。  
> 法務・行政手続きにおける最終確認は、必ず各ページに記載された**公式の一次情報ページ**をご参照ください。

## これは何か

日本の公的ガイドライン・Q&A（**個人情報保護委員会**の主要ガイドライン・Q&A 8本および**総務省・経済産業省「AI事業者ガイドライン（第1.2版）」**本編・チェックリスト2本、計10資料）を公式一次情報から取得して **Markdown 化**し、横断検索・条文参照・改定履歴を **Git と Web** で確認できるようにする仕組みです。

* **一般の方・事業者・法務担当者向け**：ブラウザから横断全文検索・見出し閲覧・改定履歴の確認ができ、常に公式一次ページへ直接移動できます。
* **エンジニア・AI 開発者・研究者向け**：1ガイドライン＝1 Markdown で構造化されているため、`git diff` で改定箇所を追いやすく、ローカル検索や AI の根拠データとしても利用できます。

## 収録データと出典・ライセンス

現在収録している個人情報保護委員会および総務省・経済産業省のコンテンツは、いずれも **[公共データ利用規約（第1.0版 / PDL1.0）](https://www.ppc.go.jp/notice/kiyaku)**（[総務省利用規約](https://www.soumu.go.jp/menu_kyotsuu/policy/tyosaku.html)）に準拠して加工（Markdown 形式への変換・整形）し、各ファイルに出典 URL と加工表記を明記しています。また、ガイドライン本文中の条文ポップアップ参照には [Kohei-Wada/houritsu](https://github.com/Kohei-Wada/houritsu) の最新条文データを利用しています。

| ファイル | タイトル | 出典（公式一次情報） |
|---|---|---|
| `guidelines/ppc/guidelines_tsusoku.md` | 個人情報保護法ガイドライン（通則編） | [公式ページ](https://www.ppc.go.jp/personalinfo/legal/guidelines_tsusoku/) |
| `guidelines/ppc/guidelines_offshore.md` | 外国にある第三者への提供編 | [公式ページ](https://www.ppc.go.jp/personalinfo/legal/guidelines_offshore/) |
| `guidelines/ppc/guidelines_thirdparty.md` | 第三者提供時の確認・記録義務編 | [公式ページ](https://www.ppc.go.jp/personalinfo/legal/guidelines_thirdparty/) |
| `guidelines/ppc/guidelines_anonymous.md` | 仮名加工情報・匿名加工情報編 | [公式ページ](https://www.ppc.go.jp/personalinfo/legal/guidelines_anonymous/) |
| `guidelines/ppc/guidelines_ninteidantai.md` | 認定個人情報保護団体編 | [公式ページ](https://www.ppc.go.jp/personalinfo/legal/guidelines_ninteidantai/) |
| `guidelines/ppc/appi_qa.md` | 「ガイドライン」に関するQ&A（事業者向け） | [公式ページ](https://www.ppc.go.jp/personalinfo/faq/APPI_QA/) |
| `guidelines/ppc/guidelines_administrative.md` | 行政機関等編 | [公式ページ](https://www.ppc.go.jp/personalinfo/legal/guidelines_administrative/) |
| `guidelines/ppc/koutekibumon_qa.md` | 事務対応ガイド（行政機関等向け）Q&A | [公式ページ](https://www.ppc.go.jp/personalinfo/legal/koutekibumon_qa/) |
| `guidelines/ai/ai_guideline_v12_main.md` | AI事業者ガイドライン（第1.2版）本編（総務省・経済産業省） | [公式PDF](https://www.soumu.go.jp/main_content/001064279.pdf) |
| `guidelines/ai/ai_guideline_v12_checklist.md` | AI事業者ガイドライン（第1.2版）チェックリスト（別添7） | [公式PDF](https://www.soumu.go.jp/main_content/001064289.pdf) |

## ローカルでの動かし方（Python 3 標準ライブラリのみ・外部パッケージ不要）

一次情報を取得して Markdown を更新し、静的サイトデータを再生成します。

```bash
python3 scripts/fetch_and_convert.py
python3 scripts/build_site.py
```

手元で Web 画面をプレビューするには、`docs/` をローカル配信します。

```bash
python3 -m http.server 8000 --directory docs
```

ブラウザで `http://localhost:8000` を開いて確認できます。

## GitHub Pages での公開方法

1. このリポジトリを GitHub へ push します。
2. GitHub の **Settings → Pages → Source** で「Deploy from a branch」、Branch を `main`、フォルダを `/docs` に設定します。
3. `.github/workflows/update.yml` により、毎朝（JST 06:30）公式ページを確認し、本文に改定があったときだけ自動コミット＆サイト更新が行われます。

## 設計ポリシー

* **サーバー負荷への配慮**：`robots.txt` を確認したうえで、リクエスト間隔を空けて1日1回のみ確認します。
* **ノイズのない差分**：Markdown 本文には毎回変わる取得日時を入れず、内容が実際に変わったときだけ Git コミットを生成します。
* **権利・公式性の尊重**：すべてのページ・ファイルに出典 URL、加工表記、および非公式である旨を明示します。オープンデータ／二次利用条件が明確でない資料は、関係機関へ確認のうえ対応します。
