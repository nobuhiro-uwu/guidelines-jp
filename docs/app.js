(() => {
  const state = {
    catalog: null,
    searchIndex: null,
    history: null,
    filter: "all",
    currentDoc: null,
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatDate(iso) {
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
    // links [label](url)
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    // bold **text**
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    // line break inside table cells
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

      // Table
      if (line.trim().startsWith("|") && i + 1 < lines.length && lines[i + 1].trim().startsWith("| ---")) {
        const headerCells = line.trim().slice(1, -1).split("|").map((c) => c.trim());
        i += 2;
        const bodyRows = [];
        while (i < lines.length && lines[i].trim().startsWith("|")) {
          const cells = lines[i].trim().slice(1, -1).split("|").map((c) => c.trim());
          bodyRows.push(cells);
          i += 1;
        }
        out.push("<table><thead><tr>" + headerCells.map((c) => `<th>${renderInlineMd(c)}</th>`).join("") + "</tr></thead><tbody>");
        for (const r of bodyRows) {
          out.push("<tr>" + r.map((c) => `<td>${renderInlineMd(c)}</td>`).join("") + "</tr>");
        }
        out.push("</tbody></table>");
        continue;
      }

      // Unordered list
      if (/^\s*-\s+/.test(line)) {
        out.push("<ul>");
        while (i < lines.length && /^\s*-\s+/.test(lines[i])) {
          const item = lines[i].replace(/^\s*-\s+/, "");
          out.push(`<li>${renderInlineMd(item)}</li>`);
          i += 1;
        }
        out.push("</ul>");
        continue;
      }

      // Ordered list
      if (/^\s*\d+\.\s+/.test(line)) {
        out.push("<ol>");
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          const item = lines[i].replace(/^\s*\d+\.\s+/, "");
          out.push(`<li>${renderInlineMd(item)}</li>`);
          i += 1;
        }
        out.push("</ol>");
        continue;
      }

      if (!line.trim()) {
        i += 1;
        continue;
      }

      // Paragraph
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

  function renderCatalog() {
    const grid = $("catalogGrid");
    if (!state.catalog) return;
    const docs = state.catalog.documents.filter(
      (d) => state.filter === "all" || d.doc_type === state.filter
    );
    if (!docs.length) {
      grid.innerHTML = '<p class="loading-text">該当するドキュメントはありません。</p>';
      return;
    }

    grid.innerHTML = docs
      .map((doc) => {
        const typeBadge =
          doc.doc_type === "qa"
            ? '<span class="badge badge-qa">Q&amp;A</span>'
            : '<span class="badge">ガイドライン</span>';
        const rev = doc.revision_note
          ? `<p class="doc-card-rev">公式表記：${escapeHtml(doc.revision_note)}</p>`
          : "";
        return `
          <article class="doc-card">
            <div>
              <div class="doc-badges">
                ${typeBadge}
                <span class="badge badge-org">${escapeHtml(doc.org)}</span>
              </div>
              <h3 class="doc-card-title">${escapeHtml(doc.title)}</h3>
              ${rev}
              <div class="doc-card-stats">
                <span>約 ${doc.chars.toLocaleString()} 文字</span>
                <span>${doc.sections_count.toLocaleString()} セクション</span>
              </div>
            </div>
            <div class="doc-card-actions">
              <button type="button" class="btn-primary open-doc-btn" data-doc-id="${escapeHtml(doc.id)}">サイト内で読む</button>
              <a class="btn-secondary" href="${escapeHtml(doc.url)}" target="_blank" rel="noopener">公式ページ ↗</a>
              <a class="btn-secondary" href="./raw/${escapeHtml(doc.id)}.md" target="_blank" rel="noopener">Markdown</a>
            </div>
          </article>
        `;
      })
      .join("");

    grid.querySelectorAll(".open-doc-btn").forEach((btn) => {
      btn.addEventListener("click", () => openDocument(btn.dataset.docId));
    });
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
    return `<div class="diff-box">${lines.join("")}</div>`;
  }

  function renderHistory() {
    const list = $("historyList");
    if (!state.history || !state.history.commits.length) {
      list.innerHTML =
        '<div class="history-card"><p>まだ改定履歴がありません。次回の公式更新から自動で新旧差分が記録されます。</p></div>';
      return;
    }

    list.innerHTML = state.history.commits
      .map((c) => {
        const filesHtml = c.files
          .map(
            (f) =>
              `<li><code>${escapeHtml(f.path)}</code> <span class="stat-add">+${f.added}</span> / <span class="stat-del">-${f.deleted}</span></li>`
          )
          .join("");
        const diffHtml = c.diff_excerpt
          ? renderDiffHtml(c.diff_excerpt)
          : '<p class="loading-text" style="margin:10px 0 0;">初回アーカイブ構築コミットのため差分表示は省略しています。次回以降の公式改定時に変更箇所（追加・削除）が表示されます。</p>';
        return `
          <article class="history-card">
            <div class="history-head">
              <span class="history-subject">${escapeHtml(c.subject)}</span>
              <span class="history-meta">${escapeHtml(formatDate(c.date))} · ${escapeHtml(c.short_sha)}</span>
            </div>
            <ul class="history-files">${filesHtml}</ul>
            ${diffHtml}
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

    $("homeView").hidden = true;
    $("readerView").hidden = false;

    const typeBadge =
      doc.doc_type === "qa"
        ? '<span class="badge badge-qa">Q&amp;A</span>'
        : '<span class="badge">ガイドライン</span>';
    $("readerBadges").innerHTML = `${typeBadge}<span class="badge badge-org">${escapeHtml(doc.org)}</span>`;
    $("readerTitle").textContent = doc.title;
    $("readerSourceLink").href = doc.url;
    $("readerRawLink").href = `./raw/${encodeURIComponent(doc.id)}.md`;
    $("readerSourceNotice").innerHTML =
      `出典：${escapeHtml(doc.org)}ウェブサイト（<a href="${escapeHtml(doc.url)}" target="_blank" rel="noopener">${escapeHtml(doc.url)}</a>）を加工して作成。` +
      (doc.revision_note ? ` ／ 公式表記：<strong>${escapeHtml(doc.revision_note)}</strong>` : "") +
      ` ／ <a href="${escapeHtml(doc.license_url)}" target="_blank" rel="noopener">${escapeHtml(doc.license)}</a>準拠（非公式アーカイブ）`;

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
        el.classList.add("highlight-flash");
        setTimeout(() => el.classList.remove("highlight-flash"), 2200);
      }
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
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

  function showHome() {
    $("readerView").hidden = true;
    $("homeView").hidden = false;
    state.currentDoc = null;
    if (window.location.hash.startsWith("#doc=")) {
      history.replaceState(null, "", "#top");
    }
  }

  function makeSnippet(text, query) {
    const lower = text.toLowerCase();
    const idx = lower.indexOf(query.toLowerCase());
    if (idx === -1) return escapeHtml(text.slice(0, 140)) + (text.length > 140 ? "..." : "");
    const start = Math.max(0, idx - 50);
    const end = Math.min(text.length, idx + query.length + 90);
    const before = escapeHtml(text.slice(start, idx));
    const match = escapeHtml(text.slice(idx, idx + query.length));
    const after = escapeHtml(text.slice(idx + query.length, end));
    return `${start > 0 ? "..." : ""}${before}<mark>${match}</mark>${after}${end < text.length ? "..." : ""}`;
  }

  function runSearch(rawQuery) {
    const q = rawQuery.trim();
    const box = $("searchResults");
    $("searchClearBtn").hidden = !q;

    if (!q || q.length < 2) {
      box.hidden = true;
      box.innerHTML = "";
      return;
    }
    if (!state.searchIndex) {
      box.hidden = false;
      box.innerHTML = '<p class="search-summary">検索インデックスを読み込み中...</p>';
      return;
    }

    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = [];
    for (const entry of state.searchIndex) {
      const hay = (entry.heading + " " + entry.text).toLowerCase();
      if (terms.every((t) => hay.includes(t))) {
        hits.push(entry);
      }
    }

    const shown = hits.slice(0, 30);
    box.hidden = false;
    if (!hits.length) {
      box.innerHTML = `<p class="search-summary">「${escapeHtml(q)}」に一致する箇所は見つかりませんでした。</p>`;
      return;
    }

    box.innerHTML =
      `<p class="search-summary">「<strong>${escapeHtml(q)}</strong>」に一致：<strong>${hits.length.toLocaleString()}</strong> 件（上位 ${shown.length} 件を表示）</p>` +
      shown
        .map(
          (h) => `
        <div class="search-hit">
          <div class="search-hit-head">
            <button type="button" class="search-hit-title" data-doc-id="${escapeHtml(h.doc_id)}" data-sec-id="${escapeHtml(h.sec_id)}">
              ${escapeHtml(h.heading)}
            </button>
            <span class="search-hit-doc">${escapeHtml(h.doc_title)}</span>
          </div>
          <p class="search-hit-snippet">${makeSnippet(h.text, terms[0])}</p>
        </div>
      `
        )
        .join("");

    box.querySelectorAll(".search-hit-title").forEach((btn) => {
      btn.addEventListener("click", () => {
        box.hidden = true;
        openDocument(btn.dataset.docId, btn.dataset.secId);
      });
    });
  }

  function setupEvents() {
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach((b) => {
          b.classList.toggle("active", b === btn);
          b.setAttribute("aria-selected", b === btn ? "true" : "false");
        });
        document.querySelectorAll(".tab-panel").forEach((p) => {
          const active = p.id === `tab-${btn.dataset.tab}`;
          p.classList.toggle("active", active);
          p.hidden = !active;
        });
      });
    });

    document.querySelectorAll(".filter-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.filter = btn.dataset.filter;
        document.querySelectorAll(".filter-btn").forEach((b) => b.classList.toggle("active", b === btn));
        renderCatalog();
      });
    });

    $("searchInput").addEventListener("input", (e) => runSearch(e.target.value));
    $("searchClearBtn").addEventListener("click", () => {
      $("searchInput").value = "";
      runSearch("");
      $("searchInput").focus();
    });

    document.querySelectorAll(".tag-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        $("searchInput").value = btn.dataset.query;
        runSearch(btn.dataset.query);
      });
    });

    $("backToListBtn").addEventListener("click", showHome);
    $("brandLink").addEventListener("click", (e) => {
      e.preventDefault();
      showHome();
    });

    $("tocFilterInput").addEventListener("input", (e) => {
      if (state.currentDoc) renderToc(state.currentDoc.sections, e.target.value);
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

      $("metaDocCount").textContent = `収録: ${state.catalog.documents.length} 件`;
      $("metaLastChecked").textContent = `最終確認: ${formatDate(state.catalog.last_checked_at)}`;

      renderCatalog();
      renderHistory();

      // ハッシュ直接指定に対応 (#doc=xxx&sec=yyy)
      if (window.location.hash.startsWith("#doc=")) {
        const params = new URLSearchParams(window.location.hash.slice(1));
        const d = params.get("doc");
        const s = params.get("sec");
        if (d) openDocument(d, s);
      }
    } catch (err) {
      $("catalogGrid").innerHTML = `<p class="loading-text">データの読み込みに失敗しました。ローカルファイル直開きではなく、HTTPサーバー（GitHub Pages や python3 -m http.server）経由でご覧ください。</p>`;
      console.error(err);
    }
  }

  init();
})();
