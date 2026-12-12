(() => {
  const GROUPS = [
    {
      key: "business_core",
      title: "事業をする人・企業向け（まず見る2冊）",
      desc: "個人情報の扱い方の基本と、現場でよく迷う質問への回答です。",
    },
    {
      key: "business_specific",
      title: "特定の場面で使うルール（事業者向け）",
      desc: "海外サービスの利用、他社とのデータ受け渡し、データ加工などの個別ルールです。",
    },
    {
      key: "public_sector",
      title: "自治体・官公庁・公立学校向け",
      desc: "行政機関や独立行政法人等が個人情報を扱う際の基準と Q&A です。",
    },
  ];

  const state = {
    catalog: null,
    searchIndex: null,
    history: null,
    activeView: "search",
    searchScope: "all",
    currentDoc: null,
    currentRawText: "",
    currentRawFilename: "",
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatDateJp(iso) {
    if (!iso) return "-";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString("ja-JP", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  }

  function formatDateTimeJp(iso) {
    if (!iso) return "-";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString("ja-JP", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function renderInlineMd(text) {
    let s = escapeHtml(text);
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/&lt;br&gt;/g, "<br>");
    return s;
  }

  function renderSimpleMarkdown(md) {
    if (!md) return "";
    const lines = md.split("\n");
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      if (line.trim().startsWith("|") && i + 1 < lines.length && lines[i + 1].trim().startsWith("| ---")) {
        const headerCells = line.trim().slice(1, -1).split("|").map((c) => c.trim());
        i += 2;
        const bodyRows = [];
        while (i < lines.length && lines[i].trim().startsWith("|")) {
          bodyRows.push(lines[i].trim().slice(1, -1).split("|").map((c) => c.trim()));
          i += 1;
        }
        out.push("<table><thead><tr>" + headerCells.map((c) => `<th>${renderInlineMd(c)}</th>`).join("") + "</tr></thead><tbody>");
        for (const r of bodyRows) {
          out.push("<tr>" + r.map((c) => `<td>${renderInlineMd(c)}</td>`).join("") + "</tr>");
        }
        out.push("</tbody></table>");
        continue;
      }

      if (/^\s*-\s+/.test(line)) {
        out.push("<ul>");
        while (i < lines.length && /^\s*-\s+/.test(lines[i])) {
          out.push(`<li>${renderInlineMd(lines[i].replace(/^\s*-\s+/, ""))}</li>`);
          i += 1;
        }
        out.push("</ul>");
        continue;
      }

      if (/^\s*\d+\.\s+/.test(line)) {
        out.push("<ol>");
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          out.push(`<li>${renderInlineMd(lines[i].replace(/^\s*\d+\.\s+/, ""))}</li>`);
          i += 1;
        }
        out.push("</ol>");
        continue;
      }

      if (!line.trim()) {
        i += 1;
        continue;
      }

      const para = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !lines[i].trim().startsWith("|") &&
        !/^\s*-\s+/.test(lines[i]) &&
        !/^\s*\d+\.\s+/.test(lines[i])
      ) {
        para.push(lines[i]);
        i += 1;
      }
      out.push(`<p>${renderInlineMd(para.join("<br>"))}</p>`);
    }

    return out.join("\n");
  }

  function switchView(viewName) {
    state.activeView = viewName;
    ["search", "updates", "about", "reader"].forEach((v) => {
      const panel = $(`view-${v}`);
      if (panel) panel.hidden = v !== viewName;
    });
    document.querySelectorAll(".nav-link").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.view === viewName);
    });
    if (viewName !== "reader" && window.location.hash.startsWith("#doc=")) {
      history.replaceState(null, "", "#top");
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderDirectory() {
    if (!state.catalog) return;
    const container = $("directoryContainer");
    const docs = state.catalog.documents;

    container.innerHTML = GROUPS.map((g) => {
      const items = docs.filter((d) => d.audience_group === g.key);
      if (!items.length) return "";
      const rows = items
        .map((doc) => {
          const rev = doc.revision_note ? `公式表記：${doc.revision_note}` : "";
          return `
            <div class="doc-row">
              <div class="doc-row-main">
                <button type="button" class="doc-row-title-btn open-doc-btn" data-doc-id="${escapeHtml(doc.id)}">
                  ${escapeHtml(doc.short_title)}
                </button>
                <p class="doc-row-summary">${escapeHtml(doc.summary || doc.title)}</p>
                ${rev ? `<p class="doc-row-rev">${escapeHtml(rev)}</p>` : ""}
              </div>
              <div class="doc-row-actions">
                <button type="button" class="text-action open-doc-btn" data-doc-id="${escapeHtml(doc.id)}">読む</button>
                <a class="text-action" href="${escapeHtml(doc.url)}" target="_blank" rel="noopener">公式 ↗</a>
              </div>
            </div>
          `;
        })
        .join("");

      return `
        <div class="group-block">
          <h2 class="group-heading">${escapeHtml(g.title)}</h2>
          <p class="group-desc">${escapeHtml(g.desc)}</p>
          <div class="doc-list">${rows}</div>
        </div>
      `;
    }).join("");

    container.querySelectorAll(".open-doc-btn").forEach((btn) => {
      btn.addEventListener("click", () => openDocument(btn.dataset.docId));
    });
  }

  function renderDevFiles() {
    if (!state.catalog) return;
    const box = $("devFilesList");
    box.innerHTML = state.catalog.documents
      .map(
        (doc) => `
          <div class="dev-file-row">
            <span>${escapeHtml(doc.short_title)}</span>
            <button type="button" class="text-action open-raw-btn" data-doc-id="${escapeHtml(doc.id)}">
              Markdown を見る / 保存
            </button>
          </div>
        `
      )
      .join("");

    box.querySelectorAll(".open-raw-btn").forEach((btn) => {
      btn.addEventListener("click", () => openRawModal(btn.dataset.docId));
    });
  }

  function humanizeCommitTitle(commit) {
    if (commit.subject.startsWith("Initial import")) {
      return `初回取り込み（全 ${commit.files.length} 資料を収録）`;
    }
    if (commit.subject.startsWith("Update guidelines:")) {
      return `公式資料の改定を反映（${commit.files.length} 件）`;
    }
    return commit.subject;
  }

  function mapPathToTitle(path) {
    if (!state.catalog) return path;
    const found = state.catalog.documents.find((d) => d.output_path === path);
    return found ? found.short_title : path;
  }

  function renderDiffHtml(diffText) {
    if (!diffText) return "";
    const lines = diffText.split("\n").map((l) => {
      let cls = "diff-line";
      if (l.startsWith("+") && !l.startsWith("+++")) cls += " diff-add";
      else if (l.startsWith("-") && !l.startsWith("---")) cls += " diff-del";
      else if (l.startsWith("@@") || l.startsWith("diff --git")) cls += " diff-hunk";
      return `<div class="${cls}">${escapeHtml(l)}</div>`;
    });
    return `<div class="diff-block">${lines.join("")}</div>`;
  }

  function renderHistory() {
    const list = $("historyList");
    if (state.catalog) {
      $("updatesMetaLine").textContent = `最終確認：${formatDateTimeJp(state.catalog.last_checked_at)}`;
    }
    if (!state.history || !state.history.commits.length) {
      list.innerHTML = '<p class="muted-note">まだ改定の記録はありません。</p>';
      return;
    }

    list.innerHTML = state.history.commits
      .map((c) => {
        const filesHtml = c.files
          .map((f) => `<li>${escapeHtml(mapPathToTitle(f.path))}</li>`)
          .join("");
        const diffHtml = c.diff_excerpt
          ? renderDiffHtml(c.diff_excerpt)
          : '<p class="history-note">初回の取り込み記録です。次回以降、公式ページが改定されたときに追加・削除された箇所がここに表示されます。</p>';
        return `
          <article class="history-entry">
            <div class="history-date">${escapeHtml(formatDateJp(c.date))}</div>
            <h2 class="history-title">${escapeHtml(humanizeCommitTitle(c))}</h2>
            ${diffHtml}
            <ul class="history-files">${filesHtml}</ul>
          </article>
        `;
      })
      .join("");
  }

  async function openDocument(docId, targetSecId = null) {
    const res = await fetch(`./data/docs/${encodeURIComponent(docId)}.json`);
    if (!res.ok) return;
    const doc = await res.json();
    state.currentDoc = doc;

    switchView("reader");

    const typeLabel = doc.doc_type === "qa" ? "よくある質問（Q&A）" : "ガイドライン";
    $("readerKicker").textContent = `${doc.org} · ${typeLabel}${doc.revision_note ? ` · ${doc.revision_note}` : ""}`;
    $("readerTitle").textContent = doc.title;
    $("readerSourceLink").href = doc.url;
    $("readerSourceNotice").innerHTML =
      `出典：${escapeHtml(doc.org)}ウェブサイト（<a href="${escapeHtml(doc.url)}" target="_blank" rel="noopener">${escapeHtml(doc.url)}</a>）を加工して作成。` +
      `<a href="${escapeHtml(doc.license_url)}" target="_blank" rel="noopener">${escapeHtml(doc.license)}</a>準拠（非公式）。`;

    renderToc(doc.sections, "");
    $("tocFilterInput").value = "";

    $("readerArticle").innerHTML = doc.sections
      .map((sec) => {
        const tag = `h${Math.min(6, Math.max(2, sec.level))}`;
        return `
          <section class="doc-section" id="${escapeHtml(sec.id)}">
            <${tag}>${escapeHtml(sec.heading)}</${tag}>
            ${renderSimpleMarkdown(sec.content)}
          </section>
        `;
      })
      .join("");

    window.location.hash = targetSecId ? `doc=${docId}&sec=${targetSecId}` : `doc=${docId}`;
    if (targetSecId) {
      const el = document.getElementById(targetSecId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        el.classList.add("is-highlighted");
        setTimeout(() => el.classList.remove("is-highlighted"), 2600);
      }
    }
  }

  function renderToc(sections, query) {
    const q = query.trim().toLowerCase();
    const filtered = q ? sections.filter((s) => s.heading.toLowerCase().includes(q)) : sections;
    $("readerTocList").innerHTML = filtered
      .map(
        (s) =>
          `<a class="toc-item toc-lv-${Math.min(6, Math.max(2, s.level))}" href="#${escapeHtml(s.id)}" data-sec="${escapeHtml(s.id)}">${escapeHtml(s.heading)}</a>`
      )
      .join("");

    $("readerTocList").querySelectorAll(".toc-item").forEach((a) => {
      a.addEventListener("click", (e) => {
        e.preventDefault();
        const el = document.getElementById(a.dataset.sec);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  }

  /* UTF-8 で確実に取得してサイト内モーダルに表示（ブラウザ直接開きによる文字化けを完全防止） */
  async function openRawModal(docId) {
    const docMeta = state.catalog?.documents.find((d) => d.id === docId);
    const title = docMeta ? docMeta.short_title : docId;
    $("rawModalTitle").textContent = `${title} — 原文テキスト（Markdown）`;
    $("rawModalSub").textContent = "UTF-8 テキスト（AI 参照・ローカル調査向け）";
    $("rawModalContent").textContent = "読み込み中…";
    $("copyFeedback").textContent = "";
    $("rawModalBackdrop").hidden = false;
    document.body.style.overflow = "hidden";

    try {
      const res = await fetch(`./raw/${encodeURIComponent(docId)}.md`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      const text = new TextDecoder("utf-8").decode(buf);
      state.currentRawText = text;
      state.currentRawFilename = `${docId}.md`;
      $("rawModalContent").textContent = text;
    } catch (err) {
      $("rawModalContent").textContent = "原文テキストを読み込めませんでした。";
      console.error(err);
    }
  }

  function closeRawModal() {
    $("rawModalBackdrop").hidden = true;
    document.body.style.overflow = "";
  }

  function makeSnippet(text, query) {
    const lower = text.toLowerCase();
    const idx = lower.indexOf(query.toLowerCase());
    if (idx === -1) return escapeHtml(text.slice(0, 130)) + (text.length > 130 ? "…" : "");
    const start = Math.max(0, idx - 45);
    const end = Math.min(text.length, idx + query.length + 95);
    const before = escapeHtml(text.slice(start, idx));
    const match = escapeHtml(text.slice(idx, idx + query.length));
    const after = escapeHtml(text.slice(idx + query.length, end));
    return `${start > 0 ? "…" : ""}${before}<mark>${match}</mark>${after}${end < text.length ? "…" : ""}`;
  }

  function runSearch(rawQuery) {
    const q = rawQuery.trim();
    const sec = $("searchResultsSection");
    const dir = $("directorySection");
    $("searchClearBtn").hidden = !q;

    if (!q || q.length < 2) {
      sec.hidden = true;
      dir.hidden = false;
      return;
    }

    sec.hidden = false;
    dir.hidden = true;

    if (!state.searchIndex) {
      $("searchSummary").textContent = "検索データを準備しています…";
      $("searchResultsList").innerHTML = "";
      return;
    }

    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    let hits = [];
    for (const entry of state.searchIndex) {
      if (state.searchScope !== "all" && entry.doc_type !== state.searchScope) continue;
      const hay = (entry.heading + " " + entry.text).toLowerCase();
      if (terms.every((t) => hay.includes(t))) {
        // 見出し一致と Q&A をやや上位に並べる（一般の人が答えに辿り着きやすくする）
        const score =
          (entry.heading.toLowerCase().includes(terms[0]) ? 20 : 0) +
          (entry.doc_type === "qa" ? 5 : 0);
        hits.push({ entry, score });
      }
    }

    hits.sort((a, b) => b.score - a.score);
    const shown = hits.slice(0, 40);

    if (!hits.length) {
      $("searchSummary").textContent = `「${q}」に一致する箇所は見つかりませんでした。別の言葉でお試しください。`;
      $("searchResultsList").innerHTML = "";
      return;
    }

    $("searchSummary").textContent = `「${q}」に一致：${hits.length.toLocaleString()} 件（上位 ${shown.length} 件を表示）`;
    $("searchResultsList").innerHTML = shown
      .map(({ entry: h }) => {
        const kind = h.doc_type === "qa" ? "Q&A" : "ガイドライン";
        return `
          <article class="hit-row">
            <div class="hit-meta">${escapeHtml(h.doc_title)} · ${kind}</div>
            <button type="button" class="hit-heading" data-doc-id="${escapeHtml(h.doc_id)}" data-sec-id="${escapeHtml(h.sec_id)}">
              ${escapeHtml(h.heading)}
            </button>
            <p class="hit-snippet">${makeSnippet(h.text, terms[0])}</p>
          </article>
        `;
      })
      .join("");

    $("searchResultsList").querySelectorAll(".hit-heading").forEach((btn) => {
      btn.addEventListener("click", () => openDocument(btn.dataset.docId, btn.dataset.secId));
    });
  }

  function setupEvents() {
    document.querySelectorAll(".nav-link").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    $("brandLink").addEventListener("click", (e) => {
      e.preventDefault();
      $("searchInput").value = "";
      runSearch("");
      switchView("search");
    });

    $("searchInput").addEventListener("input", (e) => runSearch(e.target.value));
    $("searchClearBtn").addEventListener("click", () => {
      $("searchInput").value = "";
      runSearch("");
      $("searchInput").focus();
    });

    document.querySelectorAll(".example-queries .text-action").forEach((btn) => {
      btn.addEventListener("click", () => {
        $("searchInput").value = btn.dataset.query;
        runSearch(btn.dataset.query);
      });
    });

    document.querySelectorAll(".scope-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.searchScope = btn.dataset.scope;
        document.querySelectorAll(".scope-btn").forEach((b) => b.classList.toggle("is-active", b === btn));
        runSearch($("searchInput").value);
      });
    });

    $("backToSearchBtn").addEventListener("click", () => switchView("search"));
    $("tocFilterInput").addEventListener("input", (e) => {
      if (state.currentDoc) renderToc(state.currentDoc.sections, e.target.value);
    });

    $("openRawModalBtn").addEventListener("click", () => {
      if (state.currentDoc) openRawModal(state.currentDoc.id);
    });
    $("closeRawModalBtn").addEventListener("click", closeRawModal);
    $("rawModalBackdrop").addEventListener("click", (e) => {
      if (e.target === $("rawModalBackdrop")) closeRawModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("rawModalBackdrop").hidden) closeRawModal();
    });

    $("copyRawBtn").addEventListener("click", async () => {
      if (!state.currentRawText) return;
      try {
        await navigator.clipboard.writeText(state.currentRawText);
        $("copyFeedback").textContent = "コピーしました";
      } catch {
        $("copyFeedback").textContent = "コピーに失敗しました";
      }
    });

    $("downloadRawBtn").addEventListener("click", () => {
      if (!state.currentRawText) return;
      // UTF-8 BOM を付けず標準 UTF-8 として保存（テキストエディタ・Git・AI で標準的に読める）
      const blob = new Blob([state.currentRawText], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = state.currentRawFilename || "guideline.md";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    });
  }

  async function init() {
    setupEvents();
    try {
      const [catRes, histRes, idxRes] = await Promise.all([
        fetch("./data/catalog.json"),
        fetch("./data/history.json"),
        fetch("./data/search_index.json"),
      ]);
      state.catalog = await catRes.json();
      state.history = await histRes.json();
      state.searchIndex = await idxRes.json();

      renderDirectory();
      renderDevFiles();
      renderHistory();

      if (window.location.hash.startsWith("#doc=")) {
        const params = new URLSearchParams(window.location.hash.slice(1));
        const d = params.get("doc");
        const s = params.get("sec");
        if (d) openDocument(d, s);
      }
    } catch (err) {
      $("directoryContainer").innerHTML =
        '<p class="muted-note">データを読み込めませんでした。HTTP サーバー経由（GitHub Pages または python3 -m http.server）でご覧ください。</p>';
      console.error(err);
    }
  }

  init();
})();
