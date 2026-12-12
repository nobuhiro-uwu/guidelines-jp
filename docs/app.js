(() => {
  const GROUPS = [
    {
      key: "business_core",
      num: "01",
      short: "事業をする人向け（個人情報・基本）",
      title: "事業をする人・企業向け（個人情報・まず見る2冊）",
      desc: "個人情報の扱い方の基本と、現場でよく迷う質問への回答です。",
    },
    {
      key: "ai_business",
      num: "02",
      short: "AI を開発・提供・利用する人向け",
      title: "AI を開発・提供・利用する人向け（総務省・経産省）",
      desc: "生成AI・AIエージェントのリスク対策、ガバナンス構築、実務チェックリストです。",
    },
    {
      key: "business_specific",
      num: "03",
      short: "特定の場面（個人情報）",
      title: "特定の場面で使うルール（個人情報・事業者向け）",
      desc: "海外サービスの利用、他社とのデータ受け渡し、データ加工などの個別ルールです。",
    },
    {
      key: "public_sector",
      num: "04",
      short: "自治体・官公庁・学校向け",
      title: "自治体・官公庁・公立学校向け",
      desc: "行政機関や独立行政法人等が個人情報を扱う際の基準と Q&A です。",
    },
  ];

  const state = {
    catalog: null,
    searchIndex: null,
    history: null,
    statutes: null,
    topics: [],
    featuredScenes: [],
    activeView: "search",
    searchScope: "all",
    revisionFilter: "all",
    revisionLimit: 20,
    lastHits: [],
    lastQuery: "",
    currentDoc: null,
    currentRawText: "",
    currentRawFilename: "",
    tocObserver: null,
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

  function toHalfDigits(str) {
    return str.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  }

  function linkifyStatutes(escapedHtml) {
    if (!state.statutes || !state.statutes.articles) return escapedHtml;
    const articles = state.statutes.articles;
    // HTML タグ内を壊さないよう、タグとテキストを分離してテキスト部分だけ置換
    const parts = escapedHtml.split(/(<[^>]+>)/g);
    const pattern = /(施行規則|規則|施行令|政令|法)\s*第\s*([0-9０-９]+)\s*条(?:\s*の\s*([0-9０-９]+))?(?:\s*第\s*[0-9０-９]+\s*項)?/g;
    return parts
      .map((part) => {
        if (part.startsWith("<")) return part;
        return part.replace(pattern, (full, prefix, numRaw, subRaw) => {
          const lawKey =
            prefix === "法"
              ? "act"
              : prefix === "施行令" || prefix === "政令"
              ? "order"
              : "rule";
          const n = toHalfDigits(numRaw);
          const sub = subRaw ? `-${toHalfDigits(subRaw)}` : "";
          const artId = `${lawKey}:${n}${sub}`;
          if (!articles[artId]) return full;
          return `<button type="button" class="statute-ref" data-statute-id="${escapeHtml(artId)}" title="クリックして条文を表示">${full}</button>`;
        });
      })
      .join("");
  }

  function renderInlineMd(text, enableStatuteLinks = false) {
    let s = escapeHtml(text);
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/&lt;br&gt;/g, "<br>");
    if (enableStatuteLinks) s = linkifyStatutes(s);
    return s;
  }

  function renderSimpleMarkdown(md, enableStatuteLinks = false) {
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
        out.push("<table><thead><tr>" + headerCells.map((c) => `<th>${renderInlineMd(c, enableStatuteLinks)}</th>`).join("") + "</tr></thead><tbody>");
        for (const r of bodyRows) {
          out.push("<tr>" + r.map((c) => `<td>${renderInlineMd(c, enableStatuteLinks)}</td>`).join("") + "</tr>");
        }
        out.push("</tbody></table>");
        continue;
      }

      if (/^\s*-\s+/.test(line)) {
        out.push("<ul>");
        while (i < lines.length && /^\s*-\s+/.test(lines[i])) {
          out.push(`<li>${renderInlineMd(lines[i].replace(/^\s*-\s+/, ""), enableStatuteLinks)}</li>`);
          i += 1;
        }
        out.push("</ul>");
        continue;
      }

      if (/^\s*\d+\.\s+/.test(line)) {
        out.push("<ol>");
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          out.push(`<li>${renderInlineMd(lines[i].replace(/^\s*\d+\.\s+/, ""), enableStatuteLinks)}</li>`);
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
      out.push(`<p>${renderInlineMd(para.join("<br>"), enableStatuteLinks)}</p>`);
    }

    return out.join("\n");
  }

  function updateNavIndicator() {
    const indicator = $("navIndicator");
    if (!indicator) return;
    const active = document.querySelector(".site-nav .nav-link.is-active");
    if (!active) {
      indicator.style.opacity = "0";
      return;
    }
    indicator.style.opacity = "1";
    indicator.style.width = `${active.offsetWidth}px`;
    indicator.style.transform = `translateX(${active.offsetLeft}px)`;
  }

  function triggerEnterAnimation(el) {
    if (!el) return;
    el.classList.remove("is-entering");
    void el.offsetWidth;
    el.classList.add("is-entering");
  }

  function switchView(viewName) {
    state.activeView = viewName;
    ["search", "updates", "about", "reader"].forEach((v) => {
      const panel = $(`view-${v}`);
      if (!panel) return;
      const show = v === viewName;
      panel.hidden = !show;
      if (show) triggerEnterAnimation(panel);
    });
    document.querySelectorAll(".nav-link").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.view === viewName);
    });
    updateNavIndicator();
    if (viewName !== "reader" && window.location.hash.startsWith("#doc=")) {
      history.replaceState(null, "", "#top");
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderDirectory() {
    if (!state.catalog) return;
    const container = $("directoryContainer");
    const docs = state.catalog.documents;

    const jumpHtml = `
      <nav class="directory-jump" aria-label="立場から選ぶ">
        <span class="hint-label">立場から選ぶ</span>
        ${GROUPS.map(
          (g) =>
            `<button type="button" class="jump-link" data-group="group-${escapeHtml(g.key)}"><span class="jump-num">${escapeHtml(g.num)}</span>${escapeHtml(g.short)}</button>`
        ).join("")}
      </nav>
    `;

    const groupsHtml = GROUPS.map((g) => {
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
        <div class="group-block" id="group-${escapeHtml(g.key)}">
          <div class="group-header">
            <span class="group-num">${escapeHtml(g.num)}</span>
            <div class="group-header-text">
              <h2 class="group-heading">${escapeHtml(g.title)}</h2>
              <p class="group-desc">${escapeHtml(g.desc)}</p>
            </div>
          </div>
          <div class="doc-list">${rows}</div>
        </div>
      `;
    }).join("");

    container.innerHTML = jumpHtml + groupsHtml;

    container.querySelectorAll(".jump-link").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = document.getElementById(btn.dataset.group);
        if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });

    container.querySelectorAll(".doc-row").forEach((row) => {
      const btn = row.querySelector(".open-doc-btn");
      if (!btn) return;
      row.style.cursor = "pointer";
      row.addEventListener("click", (e) => {
        if (e.target.closest("a")) return;
        openDocument(btn.dataset.docId);
      });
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

  function renderOfficialRevisions() {
    const filterBox = $("revisionFilters");
    const listBox = $("officialRevisionsList");
    const revs = state.history?.official_revisions || [];

    if (!revs.length) {
      filterBox.innerHTML = "";
      listBox.innerHTML = '<p class="muted-note">公式の新旧対照表データはまだ読み込まれていません。</p>';
      return;
    }

    const filterChoices = [
      { key: "all", label: `すべて（${revs.length}）` },
      { key: "soumu-ai-guideline-main", label: "AI事業者ガイドライン" },
      { key: "ppc-guidelines-tsusoku", label: "通則編" },
      { key: "ppc-guidelines-offshore", label: "外国提供編" },
      { key: "ppc-guidelines-thirdparty", label: "確認・記録編" },
      { key: "ppc-guidelines-anonymous", label: "仮名・匿名" },
      { key: "ppc-appi-qa", label: "事業者 Q&A" },
      { key: "ppc-guidelines-administrative", label: "行政機関等編" },
      { key: "ppc-koutekibumon-qa", label: "行政機関 Q&A" },
      { key: "statute", label: "法律・政令" },
    ];

    filterBox.innerHTML = filterChoices
      .map(
        (c) =>
          `<button type="button" class="scope-btn${state.revisionFilter === c.key ? " is-active" : ""}" data-rev-filter="${escapeHtml(c.key)}">${escapeHtml(c.label)}</button>`
      )
      .join("");

    filterBox.querySelectorAll(".scope-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.revisionFilter = btn.dataset.revFilter;
        state.revisionLimit = 20;
        renderOfficialRevisions();
      });
    });

    const filtered =
      state.revisionFilter === "all"
        ? revs
        : revs.filter((r) => r.doc_id === state.revisionFilter);
    const shown = filtered.slice(0, state.revisionLimit);

    listBox.innerHTML =
      shown
        .map(
          (r) => `
            <div class="rev-row">
              <div class="rev-row-main">
                <div class="rev-row-meta">
                  <span>${escapeHtml(r.date_display || r.date)}</span>
                  <span>${escapeHtml(r.doc_label)}</span>
                  ${r.pdf_size ? `<span>PDF ${escapeHtml(r.pdf_size)}</span>` : ""}
                </div>
                <p class="rev-row-title">${escapeHtml(r.title)}</p>
              </div>
              <a class="text-action" href="${escapeHtml(r.url)}" target="_blank" rel="noopener">新旧対照表 PDF ↗</a>
            </div>
          `
        )
        .join("") +
      (filtered.length > shown.length
        ? `<div class="rev-more-wrap"><button type="button" id="showMoreRevsBtn" class="text-action">さらに表示（残り ${filtered.length - shown.length} 件）</button></div>`
        : "");

    const moreBtn = $("showMoreRevsBtn");
    if (moreBtn) {
      moreBtn.addEventListener("click", () => {
        state.revisionLimit += 30;
        renderOfficialRevisions();
      });
    }
  }

  function renderHistory() {
    renderOfficialRevisions();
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
    const latestPdfHtml = doc.latest_revision_pdf
      ? ` ／ <a href="${escapeHtml(doc.latest_revision_pdf.url)}" target="_blank" rel="noopener">最新の新旧対照表（公式PDF）↗</a>`
      : "";
    $("readerSourceNotice").innerHTML =
      `出典：${escapeHtml(doc.org)}ウェブサイト（<a href="${escapeHtml(doc.url)}" target="_blank" rel="noopener">${escapeHtml(doc.url)}</a>）を加工して作成。` +
      `<a href="${escapeHtml(doc.license_url)}" target="_blank" rel="noopener">${escapeHtml(doc.license)}</a>準拠（非公式）。${latestPdfHtml}`;

    renderToc(doc.sections, "");
    $("tocFilterInput").value = "";

    const enableStatute = doc.category === "ppc";
    const tipEl = $("readerTip");
    if (tipEl) tipEl.hidden = !enableStatute;

    $("readerArticle").innerHTML = doc.sections
      .map((sec) => {
        const tag = `h${Math.min(6, Math.max(2, sec.level))}`;
        return `
          <section class="doc-section" id="${escapeHtml(sec.id)}">
            <${tag}>${renderInlineMd(sec.heading, enableStatute)}</${tag}>
            ${renderSimpleMarkdown(sec.content, enableStatute)}
          </section>
        `;
      })
      .join("");

    $("readerArticle").querySelectorAll(".statute-ref").forEach((btn) => {
      btn.addEventListener("click", () => openStatuteModal(btn.dataset.statuteId));
    });

    window.location.hash = targetSecId ? `doc=${docId}&sec=${targetSecId}` : `doc=${docId}`;
    setupTocObserver();
    if (targetSecId) {
      const el = document.getElementById(targetSecId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        el.classList.add("is-highlighted");
        setTimeout(() => el.classList.remove("is-highlighted"), 2600);
      }
    }
  }

  function setupTocObserver() {
    if (state.tocObserver) {
      state.tocObserver.disconnect();
      state.tocObserver = null;
    }
    if (!("IntersectionObserver" in window)) return;
    const sections = document.querySelectorAll("#readerArticle .doc-section");
    if (!sections.length) return;
    state.tocObserver = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((e) => e.isIntersecting);
        if (!visible) return;
        const id = visible.target.id;
        document.querySelectorAll("#readerTocList .toc-item").forEach((a) => {
          a.classList.toggle("is-current", a.dataset.sec === id);
        });
      },
      { rootMargin: "-12% 0px -72% 0px", threshold: 0 }
    );
    sections.forEach((s) => state.tocObserver.observe(s));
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
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "start" });
          el.classList.remove("is-highlighted");
          void el.offsetWidth;
          el.classList.add("is-highlighted");
          setTimeout(() => el.classList.remove("is-highlighted"), 1800);
        }
      });
    });
  }

  function openStatuteModal(statuteId) {
    if (!state.statutes || !state.statutes.articles[statuteId]) return;
    const art = state.statutes.articles[statuteId];
    const law = state.statutes.laws[art.law_key];
    $("statuteModalLaw").textContent =
      `${law.full_title}${law.law_num ? `（${law.law_num}）` : ""}${law.enforced ? ` · ${law.enforced} 施行版` : ""}`;
    $("statuteModalTitle").textContent = art.heading;
    $("statuteEgovLink").href = law.egov_url;
    $("statuteHouritsuLink").href = law.houritsu_history_url;
    $("statuteModalBody").innerHTML = renderSimpleMarkdown(art.body, false);
    $("statuteModalFoot").textContent =
      "出典：e-Gov法令検索（デジタル庁）をもとに構造化された Kohei-Wada/houritsu の最新データから表示しています。公式の最新条文は e-Gov にてご確認ください。";
    $("statuteModalBackdrop").hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeStatuteModal() {
    $("statuteModalBackdrop").hidden = true;
    document.body.style.overflow = "";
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

  async function openLlmsTxtModal() {
    $("rawModalTitle").textContent = "llms.txt — AI エージェント向け案内";
    $("rawModalSub").textContent = "目的別おすすめ資料と機械可読インデックス一覧（UTF-8）";
    $("rawModalContent").textContent = "読み込み中…";
    $("copyFeedback").textContent = "";
    $("rawModalBackdrop").hidden = false;
    document.body.style.overflow = "hidden";

    try {
      const res = await fetch("./llms.txt");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      const text = new TextDecoder("utf-8").decode(buf);
      state.currentRawText = text;
      state.currentRawFilename = "llms.txt";
      $("rawModalContent").textContent = text;
    } catch (err) {
      $("rawModalContent").textContent = "llms.txt を読み込めませんでした。";
      console.error(err);
    }
  }

  /* 日本語の自然文（相談文）から検索語・意図トピックを抽出する */
  function analyzeQuery(rawQuery) {
    const normalized = rawQuery.trim().toLowerCase();
    // 1. 意図トピックとの照合
    const matchedTopics = [];
    const expandedTerms = new Set();
    const preferredDocs = new Map();

    for (const topic of state.topics) {
      const matchedTriggers = topic.triggers.filter((tr) => normalized.includes(tr.toLowerCase()));
      if (matchedTriggers.length > 0) {
        matchedTopics.push({ topic, weight: matchedTriggers.length, matchedTriggers });
        for (const ex of topic.expand) expandedTerms.add(ex.toLowerCase());
        for (const did of topic.recommended_docs) {
          preferredDocs.set(did, (preferredDocs.get(did) || 0) + matchedTriggers.length);
        }
      }
    }
    matchedTopics.sort((a, b) => b.weight - a.weight);

    // 2. 自然文から直接キーワード（漢字・カタカナ・英数字のまとまり、およびスペース区切り）を抽出
    const stopWords = new Set([
      "こと", "もの", "とき", "場合", "方法", "対応", "ルール", "規定", "基準", "確認",
      "大丈夫", "可能", "必要", "教えて", "知りたい", "について", "したい", "ですか", "ますか",
    ]);
    const directSet = new Set();

    // 空白や記号で分けた塊が短ければそのまま採用
    for (const piece of normalized.split(/[\s、。？！?!・／/（）()「」]+/)) {
      if (piece.length >= 2 && piece.length <= 14 && !stopWords.has(piece)) {
        directSet.add(piece);
      }
    }
    // 漢字・カタカナ・英数字の連続語（2文字以上）を抜き出す
    const tokenMatches = normalized.match(/[一-龥々ヶ]{2,}|[ァ-ヴー]{2,}|[a-z0-9]{2,}/g) || [];
    for (const tok of tokenMatches) {
      if (!stopWords.has(tok)) directSet.add(tok);
    }
    // よく使う1文字＋ひらがな複合語やトリガー一致語も直接語へ
    for (const mt of matchedTopics) {
      for (const tr of mt.matchedTriggers) directSet.add(tr.toLowerCase());
    }

    const directTerms = Array.from(directSet);
    const expandList = Array.from(expandedTerms).filter((t) => !directSet.has(t));

    return {
      raw: rawQuery.trim(),
      directTerms,
      expandTerms: expandList,
      matchedTopics,
      preferredDocs,
    };
  }

  function makeSnippetMulti(text, highlightTerms) {
    const lower = text.toLowerCase();
    let bestIdx = -1;
    let bestTerm = "";
    for (const t of highlightTerms) {
      if (!t || t.length < 2) continue;
      const idx = lower.indexOf(t);
      if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
        bestIdx = idx;
        bestTerm = t;
      }
    }
    if (bestIdx === -1) return escapeHtml(text.slice(0, 140)) + (text.length > 140 ? "…" : "");
    const start = Math.max(0, bestIdx - 45);
    const end = Math.min(text.length, bestIdx + bestTerm.length + 100);
    let slice = escapeHtml(text.slice(start, end));

    // 長い語から順にハイライト（最大4語）
    const unique = Array.from(new Set(highlightTerms.filter((t) => t.length >= 2)))
      .sort((a, b) => b.length - a.length)
      .slice(0, 4);
    for (const term of unique) {
      const escapedTerm = escapeHtml(term).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      slice = slice.replace(new RegExp(`(${escapedTerm})`, "gi"), "<mark>$1</mark>");
    }
    return `${start > 0 ? "…" : ""}${slice}${end < text.length ? "…" : ""}`;
  }

  function findFeaturedScene(rawQuery) {
    const low = rawQuery.trim().toLowerCase();
    if (!low || !state.featuredScenes.length) return null;
    for (const sc of state.featuredScenes) {
      const ok = sc.match_all.every((group) =>
        group.some((kw) => low.includes(kw.toLowerCase()))
      );
      if (ok) return sc;
    }
    return null;
  }

  function renderRecommendations(analysis, scoredHits, featuredScene) {
    const box = $("recommendBox");
    if (!state.catalog) {
      box.hidden = true;
      return;
    }

    const docById = new Map(state.catalog.documents.map((d) => [d.id, d]));
    const docBestHit = new Map();
    const docScore = new Map();

    for (const { entry, score } of scoredHits) {
      docScore.set(entry.doc_id, (docScore.get(entry.doc_id) || 0) + Math.min(score, 30));
      if (!docBestHit.has(entry.doc_id)) {
        docBestHit.set(entry.doc_id, entry);
      }
    }
    for (const [did, w] of analysis.preferredDocs.entries()) {
      docScore.set(did, (docScore.get(did) || 0) + w * 40);
    }

    const rankedDocIds = Array.from(docScore.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([did]) => did)
      .filter((did) => docById.has(did))
      .slice(0, featuredScene ? 2 : 3);

    if (!featuredScene && !rankedDocIds.length) {
      box.hidden = true;
      return;
    }

    const featuredHtml = featuredScene
      ? `
        <div class="featured-qa-block">
          <p class="recommend-label">この場面でまず読む Q&amp;A</p>
          <div class="featured-qa-item">
            <div class="recommend-item-head">
              <button type="button" class="featured-qa-btn rec-jump-btn" data-doc-id="${escapeHtml(featuredScene.doc_id)}" data-sec-id="${escapeHtml(featuredScene.sec_id)}">
                ${escapeHtml(featuredScene.heading)}
              </button>
              <a class="text-action" href="${escapeHtml(featuredScene.url)}" target="_blank" rel="noopener">公式 ↗</a>
            </div>
            <p class="recommend-reason">${escapeHtml(featuredScene.note)}</p>
            <p class="featured-qa-meta">${escapeHtml(featuredScene.doc_title)}</p>
          </div>
        </div>
      `
      : "";

    const topicReasonByDoc = new Map();
    for (const { topic } of analysis.matchedTopics) {
      for (const did of topic.recommended_docs) {
        if (!topicReasonByDoc.has(did)) {
          topicReasonByDoc.set(did, `${topic.label}：${topic.reason}`);
        }
      }
    }

    const docsHtml = rankedDocIds.length
      ? `
        <div class="${featuredScene ? "related-docs-block" : ""}">
          <p class="recommend-label">${featuredScene ? "あわせて確認したい資料" : "まず読むと早いおすすめ資料"}</p>
          <div class="recommend-list">
            ${rankedDocIds
              .map((did) => {
                const doc = docById.get(did);
                const best = docBestHit.get(did);
                const reason = topicReasonByDoc.get(did) || doc.summary;
                const bestSecHtml = best
                  ? `<p class="recommend-best-sec">関連する見出し：<button type="button" class="text-action rec-jump-btn" style="padding:1px 4px;font-size:0.82rem;" data-doc-id="${escapeHtml(did)}" data-sec-id="${escapeHtml(best.sec_id)}">${escapeHtml(best.heading)}</button></p>`
                  : "";
                return `
                  <div class="recommend-item">
                    <div class="recommend-item-head">
                      <button type="button" class="recommend-doc-btn rec-jump-btn" data-doc-id="${escapeHtml(did)}" data-sec-id="${best ? escapeHtml(best.sec_id) : ""}">
                        ${escapeHtml(doc.short_title)}
                      </button>
                      <a class="text-action" href="${escapeHtml(doc.url)}" target="_blank" rel="noopener">公式 ↗</a>
                    </div>
                    <p class="recommend-reason">${escapeHtml(reason)}</p>
                    ${bestSecHtml}
                  </div>
                `;
              })
              .join("")}
          </div>
        </div>
      `
      : "";

    box.hidden = false;
    box.innerHTML = featuredHtml + docsHtml;

    box.querySelectorAll(".rec-jump-btn").forEach((btn) => {
      btn.addEventListener("click", () => openDocument(btn.dataset.docId, btn.dataset.secId || null));
    });
  }

  function runSearch(rawQuery) {
    const q = rawQuery.trim();
    state.lastQuery = q;
    const sec = $("searchResultsSection");
    const dir = $("directorySection");
    const field = document.querySelector(".search-field");
    if (field) field.classList.toggle("has-value", Boolean(q));
    $("searchClearBtn").hidden = !q;
    $("copyForAiStatus").textContent = "";

    // URL クエリを静かに同期（共有しやすいように）
    const url = new URL(window.location.href);
    if (q) url.searchParams.set("q", q);
    else url.searchParams.delete("q");
    history.replaceState(null, "", url.pathname + url.search + url.hash);

    if (!q || q.length < 2) {
      sec.hidden = true;
      dir.hidden = false;
      state.lastHits = [];
      return;
    }

    sec.hidden = false;
    dir.hidden = true;

    if (!state.searchIndex) {
      $("recommendBox").hidden = true;
      $("searchSummary").textContent = "検索データを準備しています…";
      $("searchResultsList").innerHTML = "";
      $("copyForAiBtn").hidden = true;
      return;
    }

    const analysis = analyzeQuery(q);
    const featuredScene = findFeaturedScene(q);
    const highlightTerms = [...analysis.directTerms, ...analysis.expandTerms];

    // 希少語ほど高く評価する IDF 重み（例：「警察」「名刺」「健康診断」など具体的な語を優先）
    const totalDocs = state.searchIndex.length || 1;
    const idfMap = new Map();
    for (const term of highlightTerms) {
      let df = 0;
      for (const e of state.searchIndex) {
        if (e.heading.toLowerCase().includes(term) || e.text.toLowerCase().includes(term)) df += 1;
      }
      const idf = Math.log(1 + totalDocs / (df + 1));
      idfMap.set(term, Math.max(0.6, Math.min(4.2, idf)));
    }

    const scored = [];
    for (const entry of state.searchIndex) {
      if (state.searchScope !== "all" && entry.doc_type !== state.searchScope) continue;
      const headLow = entry.heading.toLowerCase();
      const bodyLow = entry.text.toLowerCase();
      let score = 0;
      let directMatchedCount = 0;

      // 完全フレーズ一致（短い語句のとき強く評価）
      if (q.length <= 16 && (headLow.includes(q.toLowerCase()) || bodyLow.includes(q.toLowerCase()))) {
        score += headLow.includes(q.toLowerCase()) ? 48 : 24;
      }

      for (const term of analysis.directTerms) {
        const inHead = headLow.includes(term);
        const inBody = bodyLow.includes(term);
        if (inHead || inBody) {
          directMatchedCount += 1;
          const w = idfMap.get(term) || 1;
          if (inHead) score += 12 * w;
          if (inBody) score += 5 * w;
        }
      }

      for (const term of analysis.expandTerms) {
        const w = idfMap.get(term) || 1;
        if (headLow.includes(term)) score += 6 * w;
        else if (bodyLow.includes(term)) score += 2 * w;
      }

      if (score <= 0) continue;

      // 複数語が同時に一致したセクションを強く優先
      if (directMatchedCount >= 2) score += directMatchedCount * 12;
      if (analysis.preferredDocs.has(entry.doc_id)) {
        score += Math.min(12, analysis.preferredDocs.get(entry.doc_id) * 5);
      }
      if (entry.doc_type === "qa") score += 4;
      // 場面ピンポイント一致のQ&Aは一覧側でも先頭付近に来るよう加点
      if (featuredScene && entry.doc_id === featuredScene.doc_id && entry.sec_id === featuredScene.sec_id) {
        score += 220;
      }

      scored.push({ entry, score });
    }

    scored.sort((a, b) => b.score - a.score);
    state.lastHits = scored.slice(0, 5).map((s) => s.entry);

    renderRecommendations(analysis, scored, featuredScene);

    const shown = scored.slice(0, 35);
    if (!scored.length) {
      $("searchSummary").textContent = `「${q}」に一致する箇所は見つかりませんでした。別の言葉でお試しください。`;
      $("searchResultsList").innerHTML = "";
      $("copyForAiBtn").hidden = true;
      return;
    }

    $("copyForAiBtn").hidden = false;
    $("searchSummary").textContent = `関連する箇所：${scored.length.toLocaleString()} 件（関連度が高い上位 ${shown.length} 件を表示）`;
    $("searchResultsList").innerHTML = shown
      .map(({ entry: h }, idx) => {
        const kind = h.doc_type === "qa" ? "Q&A" : "ガイドライン";
        const delay = Math.min(idx, 10) * 26;
        return `
          <article class="hit-row" style="--stagger:${delay}ms;">
            <div class="hit-meta">${escapeHtml(h.doc_title)} · ${kind}</div>
            <button type="button" class="hit-heading" data-doc-id="${escapeHtml(h.doc_id)}" data-sec-id="${escapeHtml(h.sec_id)}">
              ${escapeHtml(h.heading)}
            </button>
            <p class="hit-snippet">${makeSnippetMulti(h.text, highlightTerms)}</p>
          </article>
        `;
      })
      .join("");

    // 行全体をクリックしても開けるようにして操作感を高める
    $("searchResultsList").querySelectorAll(".hit-row").forEach((row) => {
      const btn = row.querySelector(".hit-heading");
      row.style.cursor = "pointer";
      row.addEventListener("click", () => openDocument(btn.dataset.docId, btn.dataset.secId));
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
        const field = document.querySelector(".search-field");
        if (field) {
          field.classList.add("is-pulsing");
          setTimeout(() => field.classList.remove("is-pulsing"), 240);
        }
        $("searchInput").value = btn.dataset.query;
        runSearch(btn.dataset.query);
      });
    });

    window.addEventListener("resize", updateNavIndicator);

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
    const llmsBtn = $("openLlmsTxtBtn");
    if (llmsBtn) llmsBtn.addEventListener("click", openLlmsTxtModal);

    $("copyForAiBtn").addEventListener("click", async () => {
      if (!state.lastHits.length) return;
      const excerpts = state.lastHits
        .map(
          (h, idx) =>
            `[${idx + 1}] ${h.doc_title}「${h.heading}」\n出典：個人情報保護委員会（${h.url}）\n${h.text.slice(0, 600)}${h.text.length > 600 ? "…" : ""}`
        )
        .join("\n\n");
      const prompt =
        `以下の個人情報保護委員会の公式ガイドライン・Q&Aの抜粋を根拠として、次の疑問にわかりやすく答えてください。抜粋に書かれていないことは推測せず、確認が必要な点として明記してください。\n\n` +
        `【知りたいこと】\n${state.lastQuery}\n\n` +
        `【参照する公式資料の抜粋】\n${excerpts}`;
      try {
        await navigator.clipboard.writeText(prompt);
        $("copyForAiStatus").textContent = "コピーしました";
      } catch {
        $("copyForAiStatus").textContent = "コピーに失敗しました";
      }
    });
    $("closeRawModalBtn").addEventListener("click", closeRawModal);
    $("rawModalBackdrop").addEventListener("click", (e) => {
      if (e.target === $("rawModalBackdrop")) closeRawModal();
    });
    $("closeStatuteModalBtn").addEventListener("click", closeStatuteModal);
    $("statuteModalBackdrop").addEventListener("click", (e) => {
      if (e.target === $("statuteModalBackdrop")) closeStatuteModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!$("rawModalBackdrop").hidden) closeRawModal();
        if (!$("statuteModalBackdrop").hidden) closeStatuteModal();
      }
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
      const [catRes, histRes, idxRes, topicRes, statRes] = await Promise.all([
        fetch("./data/catalog.json"),
        fetch("./data/history.json"),
        fetch("./data/search_index.json"),
        fetch("./data/recommend_topics.json"),
        fetch("./data/statutes.json"),
      ]);
      state.catalog = await catRes.json();
      state.history = await histRes.json();
      state.searchIndex = await idxRes.json();
      const topicJson = await topicRes.json();
      state.topics = topicJson.topics || [];
      state.featuredScenes = topicJson.featured_scenes || [];
      state.statutes = statRes.ok ? await statRes.json() : null;

      renderDirectory();
      renderDevFiles();
      renderHistory();
      requestAnimationFrame(updateNavIndicator);

      // URL クエリ ?q=... からの直接おすすめ表示に対応
      const urlQuery = new URLSearchParams(window.location.search).get("q");
      if (urlQuery) {
        $("searchInput").value = urlQuery;
        runSearch(urlQuery);
      }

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
