(function () {
  "use strict";

  const radar = window.RADAR;
  const byId = (id) => document.getElementById(id);
  const rowsBody = byId("protocol-rows");
  const detailPanel = byId("detail-panel");
  const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

  if (!radar || !Array.isArray(radar.rows)) {
    rowsBody.innerHTML = '<tr><td colspan="9" class="null-value">Radar data is unavailable.</td></tr>';
    return;
  }

  const state = {
    search: "",
    category: "",
    chain: "",
    watchlistOnly: false,
    sort: "rank",
    descending: false,
    selectedSlug: "",
    compareSlugs: [],
  };
  const rows = radar.rows;
  const missingCategory = "__uncategorised__";
  const categoryLabel = (category) => category || "Uncategorised";
  const slugLabel = (row) => row.slug || "";

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
  }

  function compactMoney(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return "—";
    const absolute = Math.abs(value);
    const units = [
      [1e12, "T"],
      [1e9, "B"],
      [1e6, "M"],
      [1e3, "K"],
    ];
    for (const [threshold, suffix] of units) {
      if (absolute >= threshold) {
        const scaled = absolute / threshold;
        const digits = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
        const rounded = Number(scaled.toFixed(digits));
        return `${value < 0 ? "-$" : "$"}${rounded}${suffix}`;
      }
    }
    return `${value < 0 ? "-$" : "$"}${numberFormat.format(absolute)}`;
  }

  function formatPercent(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return "—";
    const rounded = Number(Math.abs(value).toFixed(2));
    const sign = value > 0 ? "+" : value < 0 ? "−" : "+";
    return `${sign}${rounded}%`;
  }

  function dateLabel(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "—";
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isNaN(date.getTime())
      ? value
      : new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }).format(date);
  }

  function confidenceLabel(row) {
    return ["High", "Moderate", "Low"].includes(row.confidence) ? row.confidence : "—";
  }

  function valueRange(row) {
    return typeof row.value_low_usd === "number" && Number.isFinite(row.value_low_usd)
      && typeof row.value_high_usd === "number" && Number.isFinite(row.value_high_usd)
      ? `${compactMoney(row.value_low_usd)} – ${compactMoney(row.value_high_usd)}`
      : "—";
  }

  function ratioLabel(value) {
    return typeof value === "number" && Number.isFinite(value) ? value.toFixed(2) : "—";
  }

  function rangeMarker(row) {
    const low = row.value_low_usd;
    const high = row.value_high_usd;
    const implied = row.implied_value_usd;
    if (![low, high, implied].every((value) => typeof value === "number" && Number.isFinite(value)) || high < low) return 50;
    if (high === low) return 50;
    const progress = low > 0 && high > 0 && implied > 0
      ? (Math.log(implied) - Math.log(low)) / (Math.log(high) - Math.log(low))
      : (implied - low) / (high - low);
    return Math.max(0, Math.min(100, progress * 100));
  }

  function populateOverview() {
    const stats = radar.stats || {};
    byId("snapshot-date").textContent = dateLabel(radar.generated_from);
    byId("snapshot-date").dateTime = radar.generated_from || "";
    byId("stat-ranked").textContent = numberFormat.format(rows.length);
    byId("stat-watchlist").textContent = numberFormat.format(stats.watchlist_count ?? rows.filter((row) => row.watchlist).length);
    byId("stat-tvl").textContent = compactMoney(stats.total_tvl);
    byId("stat-live").textContent = numberFormat.format(stats.live_count ?? 0);
    byId("floor-note").textContent = `Estimate floor ${compactMoney(radar.floor_usd)}`;

    const methodology = Array.isArray(radar.methodology) ? radar.methodology : [];
    byId("methodology-list").innerHTML = methodology.map((item) => `<li>${escapeHtml(item)}</li>`).join("");

    const setAside = Array.isArray(radar.set_aside) ? radar.set_aside : [];
    byId("set-aside-hint").textContent = `${numberFormat.format(setAside.length)} products of assets that already trade`;
    byId("set-aside-rows").innerHTML = setAside.map((item) => `<tr>
      <td>${escapeHtml(item.name || item.slug || "Unnamed")}</td>
      <td>${escapeHtml(categoryLabel(item.category))}</td>
      <td>${compactMoney(item.tvl_usd)}</td>
      <td>${escapeHtml(item.reason || "—")}</td>
    </tr>`).join("");

    const categories = new Set(rows.map((row) => row.category || missingCategory));
    const select = byId("category-filter");
    [...categories].sort((a, b) =>
      (a === missingCategory ? "Uncategorised" : a).localeCompare(
        b === missingCategory ? "Uncategorised" : b,
        undefined,
        { sensitivity: "base" },
      ),
    ).forEach((category) => {
      const option = document.createElement("option");
      option.value = category;
      option.textContent = category === missingCategory ? "Uncategorised" : category;
      select.append(option);
    });
  }

  function visibleRows() {
    const query = state.search.trim().toLocaleLowerCase();
    const chainQuery = state.chain.trim().toLocaleLowerCase();
    const filtered = rows.filter((row) => {
      const matchesSearch = !query || `${row.name || ""} ${slugLabel(row)}`.toLocaleLowerCase().includes(query);
      const matchesCategory = !state.category
        || (state.category === missingCategory ? !row.category : row.category === state.category);
      const chains = Array.isArray(row.chains) ? row.chains : [];
      const matchesChain = !chainQuery || chains.some((chain) => String(chain).toLocaleLowerCase().includes(chainQuery));
      return matchesSearch && matchesCategory && matchesChain && (!state.watchlistOnly || row.watchlist);
    });

    const key = state.sort;
    filtered.sort((a, b) => {
      let result = 0;
      if (key === "name" || key === "category") {
        const first = key === "name" ? (a.name || "") : categoryLabel(a.category);
        const second = key === "name" ? (b.name || "") : categoryLabel(b.category);
        result = first.localeCompare(second, undefined, { sensitivity: "base" });
      } else {
        const first = a[key];
        const second = b[key];
        const firstValid = typeof first === "number" && Number.isFinite(first);
        const secondValid = typeof second === "number" && Number.isFinite(second);
        if (!firstValid && !secondValid) result = 0;
        else if (!firstValid) return 1;
        else if (!secondValid) return -1;
        else result = first - second;
      }
      if (result === 0 && key !== "rank") result = (a.rank || 0) - (b.rank || 0);
      return state.descending ? -result : result;
    });
    return filtered;
  }

  function renderTable() {
    const filtered = visibleRows();
    byId("result-count").textContent = `${numberFormat.format(filtered.length)} shown`;
    byId("empty-state").hidden = filtered.length !== 0;
    rowsBody.innerHTML = filtered.map((row) => {
      const category = categoryLabel(row.category);
      const chains = Array.isArray(row.chains) && row.chains.length ? row.chains.join(", ") : "—";
      const changeClass = row.change_7d == null
        ? "null-value"
        : row.change_7d > 0 ? "change-positive" : row.change_7d < 0 ? "change-negative" : "change-flat";
      const watch = row.watchlist
        ? '<span class="watch-marker" aria-label="On watchlist" title="On watchlist">★</span>'
        : '<span class="watch-empty" aria-hidden="true">—</span>';
      const compareAdded = state.compareSlugs.includes(slugLabel(row));
      return `<tr data-slug="${escapeHtml(slugLabel(row))}" aria-selected="${slugLabel(row) === state.selectedSlug}">
        <td class="rank-cell"><span class="rank-badge">${escapeHtml(row.rank ?? "—")}</span></td>
        <td><span class="protocol-cell"><span class="protocol-identity"><span class="protocol-avatar" aria-hidden="true">${escapeHtml((row.name || row.slug || "?").slice(0, 2))}</span><span><span class="protocol-name">${escapeHtml(row.name || row.slug || "Unnamed")}</span><span class="protocol-slug">${escapeHtml(row.slug)}</span></span></span><button class="compare-toggle${compareAdded ? " is-added" : ""}" type="button" aria-pressed="${compareAdded}">${compareAdded ? "✓ Added" : "+ Compare"}</button></span></td>
        <td><span class="category-pill" title="${escapeHtml(category)}">${escapeHtml(category)}</span></td>
        <td><span class="chain-text" title="${escapeHtml(chains)}">${escapeHtml(chains)}</span></td>
        <td class="numeric money-cell">${compactMoney(row.tvl_usd)}</td>
        <td class="numeric ${changeClass}">${formatPercent(row.change_7d)}</td>
        <td class="numeric"><span class="confidence-pill conf-${confidenceLabel(row).toLocaleLowerCase()}" title="Confidence ${escapeHtml(row.confidence_score ?? "—")}/100 from ${escapeHtml(row.peers ?? "—")} peers">${escapeHtml(confidenceLabel(row))}</span></td>
        <td class="numeric value-cell">${compactMoney(row.implied_value_usd)}</td>
        <td class="watch-col">${watch}</td>
      </tr>`;
    }).join("");
    rowsBody.querySelectorAll("tr").forEach((tr) => {
      tr.addEventListener("click", () => selectProtocol(tr.dataset.slug));
      tr.addEventListener("keydown", (event) => {
        if (event.target.closest("button")) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          selectProtocol(tr.dataset.slug);
        }
      });
      tr.tabIndex = 0;
      tr.classList.toggle("top-rank", Number(tr.cells[0].textContent) <= 3);
      const compareButton = tr.querySelector(".compare-toggle");
      compareButton.addEventListener("click", (event) => {
        event.stopPropagation();
        toggleCompare(tr.dataset.slug);
      });
    });
    renderCompareBar();
    updateSortHeaders();
  }

  function updateSortHeaders() {
    document.querySelectorAll("th button[data-sort]").forEach((button) => {
      const active = button.dataset.sort === state.sort || (state.sort === "rank" && button.dataset.sort === "rank");
      button.setAttribute("aria-sort", active ? (state.descending ? "descending" : "ascending") : "none");
      const indicator = button.querySelector("span");
      if (indicator) indicator.textContent = active ? (state.descending ? "↓" : "↑") : "↕";
    });
    byId("sort-select").value = ["rank", "tvl_usd", "change_7d", "confidence_score", "name"].includes(state.sort) ? state.sort : "rank";
  }

  function renderDetail(row) {
    if (!row) {
      detailPanel.innerHTML = `<div class="detail-placeholder"><span class="placeholder-mark" aria-hidden="true">◎</span><p class="eyebrow">Protocol brief</p><h2>Select a protocol</h2><p>Choose a row to see its complete radar profile.</p></div>`;
      return;
    }
    const chains = Array.isArray(row.chains) && row.chains.length ? row.chains.join(", ") : "—";
    const steps = Array.isArray(row.farm_steps) ? row.farm_steps : [];
    const flags = Array.isArray(row.flags) ? row.flags.filter((flag) => typeof flag === "string") : [];
    const confidence = confidenceLabel(row);
    const peers = typeof row.peers === "number" && Number.isFinite(row.peers) ? row.peers : "—";
    const score = typeof row.confidence_score === "number" && Number.isFinite(row.confidence_score)
      ? row.confidence_score
      : "—";
    const comparable = Array.isArray(radar.comparables)
      ? radar.comparables.find((entry) => entry.category === (row.category || "Uncategorized"))
      : null;
    const topPeers = comparable && Array.isArray(comparable.top_peers) ? comparable.top_peers : [];
    const comparablesContent = comparable
      ? `<p class="thesis">Median mcap/TVL ${ratioLabel(comparable.median_ratio)}x across ${escapeHtml(comparable.peers ?? "—")} tokenised peers (middle half: ${ratioLabel(comparable.q1)}x to ${ratioLabel(comparable.q3)}x)</p>${topPeers.length ? `<ul class="peer-list">${topPeers.map((peer) => `<li><span>${escapeHtml(peer.name || peer.slug || "Unnamed")}</span><span>${compactMoney(peer.mcap_usd)} <b>${ratioLabel(peer.ratio)}x</b></span></li>`).join("")}</ul>` : ""}`
      : '<p class="thesis">No tokenised peers in this category; the global median multiple was used.</p>';
    const facts = [
      ["Category", categoryLabel(row.category)],
      ["Chains", chains],
      ["TVL", compactMoney(row.tvl_usd)],
      ["7d change", formatPercent(row.change_7d)],
      ["Confidence", `${confidence} · ${score}/100`],
      ["Comparables", `${peers} tokenised peers`],
      ["Listed", dateLabel(row.listed_at)],
      ["Watchlist", row.watchlist ? "Included" : "Not included"],
      ["Category ratio", typeof row.category_ratio === "number" ? `${row.category_ratio.toFixed(3)}×` : "—"],
    ];
    detailPanel.innerHTML = `
      <header class="detail-header">
        <div class="detail-overline"><span class="detail-rank">Rank #${escapeHtml(row.rank ?? "—")}</span>${row.watchlist ? '<span class="detail-watch">★ Watchlist</span>' : ""}</div>
        <div class="detail-title-row"><span class="detail-avatar" aria-hidden="true">${escapeHtml((row.name || row.slug || "?").slice(0, 2))}</span><div><h2>${escapeHtml(row.name || row.slug || "Unnamed")}</h2><span class="detail-slug">${escapeHtml(row.slug)}</span></div></div>
      </header>
      ${flags.length ? `<div class="detail-flags">${flags.map((flag) => `<span class="flag-chip">${escapeHtml(flag)}</span>`).join("")}</div>` : ""}
      <section class="estimate"><span class="estimate-label">Implied value</span><div class="estimate-value">${compactMoney(row.implied_value_usd)}</div><div class="value-range">Range ${escapeHtml(valueRange(row))}</div><div class="range-track" aria-label="Implied value position in range"><span class="range-marker" style="left: ${rangeMarker(row)}%"></span></div><div class="estimate-meta"><span>Model estimate</span><span>Floor ${compactMoney(radar.floor_usd)}</span></div></section>
      <section class="detail-facts" aria-label="Protocol data">${facts.map(([label, value]) => `<div class="fact"><span class="fact-label">${escapeHtml(label)}</span><span class="fact-value">${escapeHtml(value)}</span></div>`).join("")}</section>
      <section class="detail-section"><h3>Valuation thesis</h3><p class="thesis">${escapeHtml(row.thesis || "No thesis supplied.")}</p></section>
      <section class="detail-section"><h3>Category comparables</h3>${comparablesContent}</section>
      <section class="detail-section"><h3>Activity plan</h3>${row.farm_summary ? `<p class="farm-summary">${escapeHtml(row.farm_summary)}</p>` : ""}${steps.length ? `<ol class="farm-list">${steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>` : '<p class="thesis">No activity steps supplied.</p>'}</section>
      <section class="detail-section"><span class="ratio-note">Category mcap / TVL reference: <strong>${typeof row.category_ratio === "number" ? `${row.category_ratio.toFixed(3)}×` : "—"}</strong></span></section>`;
  }

  function renderCompareBar() {
    const chosen = state.compareSlugs.map((slug) => rows.find((row) => row.slug === slug)).filter(Boolean);
    byId("compare-bar").hidden = chosen.length === 0;
    byId("compare-selection").innerHTML = chosen.map((row) => `<span class="compare-name">${escapeHtml(row.name || row.slug)}</span>`).join('<span class="compare-divider">vs</span>');
    byId("compare-open").disabled = chosen.length !== 2;
  }

  function toggleCompare(slug) {
    const current = state.compareSlugs.indexOf(slug);
    if (current !== -1) state.compareSlugs.splice(current, 1);
    else {
      if (state.compareSlugs.length === 2) state.compareSlugs.shift();
      state.compareSlugs.push(slug);
    }
    renderTable();
  }

  function renderComparison() {
    const compared = state.compareSlugs.map((slug) => rows.find((row) => row.slug === slug)).filter(Boolean);
    if (compared.length !== 2) return;
    const [first, second] = compared;
    const compareValue = (row) => {
      const chains = Array.isArray(row.chains) ? row.chains : [];
      const confidence = confidenceLabel(row);
      const score = typeof row.confidence_score === "number" && Number.isFinite(row.confidence_score) ? row.confidence_score : "—";
      const peers = typeof row.peers === "number" && Number.isFinite(row.peers) ? row.peers : "—";
      return [
        row.rank ?? "—",
        categoryLabel(row.category),
        `${chains.length} · ${chains.length ? chains.join(", ") : "—"}`,
        compactMoney(row.tvl_usd),
        formatPercent(row.change_7d),
        compactMoney(row.implied_value_usd),
        valueRange(row),
        `${confidence} · ${score}/100`,
        `${peers} tokenised peers`,
        dateLabel(row.listed_at),
        row.watchlist ? "Included" : "Not included",
        row.thesis || "No thesis supplied.",
        row.farm_summary || "—",
      ];
    };
    const labels = ["Rank", "Category", "Chains", "TVL", "7d change", "Implied value", "Value range", "Confidence", "Comparables", "Listed date", "Watchlist", "Thesis", "Farm plan"];
    const firstValues = compareValue(first);
    const secondValues = compareValue(second);
    byId("compare-content").innerHTML = `<table class="compare-table"><thead><tr><th></th><th>${escapeHtml(first.name || first.slug || "Unnamed")}</th><th>${escapeHtml(second.name || second.slug || "Unnamed")}</th></tr></thead><tbody>${labels.map((label, index) => `<tr class="${index >= 11 ? "compare-long" : ""}"><th scope="row">${escapeHtml(label)}</th><td>${escapeHtml(firstValues[index])}</td><td>${escapeHtml(secondValues[index])}</td></tr>`).join("")}</tbody></table>`;
    byId("compare-modal").hidden = false;
    byId("compare-close").focus();
  }

  function closeComparison() {
    byId("compare-modal").hidden = true;
    byId("compare-open").focus();
  }

  function selectProtocol(slug) {
    const row = rows.find((entry) => entry.slug === slug);
    if (!row) return;
    state.selectedSlug = slug;
    renderTable();
    renderDetail(row);
  }

  function applyFilters() {
    state.search = byId("search-input").value;
    state.category = byId("category-filter").value;
    state.chain = byId("chain-filter").value;
    state.watchlistOnly = byId("watchlist-filter").checked;
    renderTable();
  }

  byId("search-input").addEventListener("input", applyFilters);
  byId("category-filter").addEventListener("change", applyFilters);
  byId("chain-filter").addEventListener("input", applyFilters);
  byId("watchlist-filter").addEventListener("change", applyFilters);
  byId("filters").addEventListener("submit", (event) => event.preventDefault());
  byId("reset-filters").addEventListener("click", () => {
    byId("search-input").value = "";
    byId("category-filter").value = "";
    byId("chain-filter").value = "";
    byId("watchlist-filter").checked = false;
    applyFilters();
  });
  byId("sort-select").addEventListener("change", (event) => {
    state.sort = event.target.value;
    state.descending = state.sort !== "rank" && state.sort !== "name";
    renderTable();
  });
  document.querySelectorAll("th button[data-sort]").forEach((button) => {
    button.addEventListener("click", () => {
      if (state.sort === button.dataset.sort) state.descending = !state.descending;
      else {
        state.sort = button.dataset.sort;
        state.descending = state.sort !== "name" && state.sort !== "category";
      }
      renderTable();
    });
  });
  byId("compare-open").addEventListener("click", renderComparison);
  byId("compare-clear").addEventListener("click", () => {
    state.compareSlugs = [];
    renderTable();
  });
  byId("compare-close").addEventListener("click", closeComparison);
  byId("compare-modal").addEventListener("click", (event) => {
    if (event.target === byId("compare-modal")) closeComparison();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !byId("compare-modal").hidden) closeComparison();
  });

  populateOverview();
  const params = new URLSearchParams(window.location.search);
  const requestedCategory = params.get("category");
  if (requestedCategory) {
    const option = [...byId("category-filter").options].find(
      (entry) => entry.value.toLocaleLowerCase() === requestedCategory.toLocaleLowerCase()
        || (entry.value === missingCategory && requestedCategory.toLocaleLowerCase() === "uncategorized")
        || entry.textContent.toLocaleLowerCase() === requestedCategory.toLocaleLowerCase(),
    );
    if (option) byId("category-filter").value = option.value;
  }
  applyFilters();
  const requestedSlug = params.get("focus");
  const focusedRow = requestedSlug && rows.find((row) => row.slug === requestedSlug);
  if (focusedRow) selectProtocol(focusedRow.slug);
  else if (rows.length) selectProtocol(rows[0].slug);
}());
