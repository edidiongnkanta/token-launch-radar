(function () {
  "use strict";

  const radar = window.RADAR;
  const byId = (id) => document.getElementById(id);
  const rowsBody = byId("protocol-rows");
  const detailPanel = byId("detail-panel");
  const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

  if (!radar || !Array.isArray(radar.rows)) {
    rowsBody.innerHTML = '<tr><td colspan="8" class="null-value">Radar data is unavailable.</td></tr>';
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
        if (first == null && second == null) result = 0;
        else if (first == null) return 1;
        else if (second == null) return -1;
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
      return `<tr data-slug="${escapeHtml(slugLabel(row))}" aria-selected="${slugLabel(row) === state.selectedSlug}">
        <td class="rank-cell"><span class="rank-badge">${escapeHtml(row.rank ?? "—")}</span></td>
        <td><span class="protocol-cell"><span class="protocol-avatar" aria-hidden="true">${escapeHtml((row.name || row.slug || "?").slice(0, 2))}</span><span><span class="protocol-name">${escapeHtml(row.name || row.slug || "Unnamed")}</span><span class="protocol-slug">${escapeHtml(row.slug)}</span></span></span></td>
        <td><span class="category-pill" title="${escapeHtml(category)}">${escapeHtml(category)}</span></td>
        <td><span class="chain-text" title="${escapeHtml(chains)}">${escapeHtml(chains)}</span></td>
        <td class="numeric money-cell">${compactMoney(row.tvl_usd)}</td>
        <td class="numeric ${changeClass}">${formatPercent(row.change_7d)}</td>
        <td class="numeric value-cell">${compactMoney(row.implied_value_usd)}</td>
        <td class="watch-col">${watch}</td>
      </tr>`;
    }).join("");
    rowsBody.querySelectorAll("tr").forEach((tr) => {
      tr.addEventListener("click", () => selectProtocol(tr.dataset.slug));
      tr.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          selectProtocol(tr.dataset.slug);
        }
      });
      tr.tabIndex = 0;
      tr.classList.toggle("top-rank", Number(tr.cells[0].textContent) <= 3);
    });
    updateSortHeaders();
  }

  function updateSortHeaders() {
    document.querySelectorAll("th button[data-sort]").forEach((button) => {
      const active = button.dataset.sort === state.sort || (state.sort === "rank" && button.dataset.sort === "rank");
      button.setAttribute("aria-sort", active ? (state.descending ? "descending" : "ascending") : "none");
      const indicator = button.querySelector("span");
      if (indicator) indicator.textContent = active ? (state.descending ? "↓" : "↑") : "↕";
    });
    byId("sort-select").value = ["rank", "tvl_usd", "change_7d", "name"].includes(state.sort) ? state.sort : "rank";
  }

  function renderDetail(row) {
    if (!row) {
      detailPanel.innerHTML = `<div class="detail-placeholder"><span class="placeholder-mark" aria-hidden="true">◎</span><p class="eyebrow">Protocol brief</p><h2>Select a protocol</h2><p>Choose a row to see its complete radar profile.</p></div>`;
      return;
    }
    const chains = Array.isArray(row.chains) && row.chains.length ? row.chains.join(", ") : "—";
    const steps = Array.isArray(row.farm_steps) ? row.farm_steps : [];
    const facts = [
      ["Category", categoryLabel(row.category)],
      ["Chains", chains],
      ["TVL", compactMoney(row.tvl_usd)],
      ["7d change", formatPercent(row.change_7d)],
      ["Listed", dateLabel(row.listed_at)],
      ["Watchlist", row.watchlist ? "Included" : "Not included"],
      ["Category ratio", typeof row.category_ratio === "number" ? `${row.category_ratio.toFixed(3)}×` : "—"],
    ];
    detailPanel.innerHTML = `
      <header class="detail-header">
        <div class="detail-overline"><span class="detail-rank">Rank #${escapeHtml(row.rank ?? "—")}</span>${row.watchlist ? '<span class="detail-watch">★ Watchlist</span>' : ""}</div>
        <div class="detail-title-row"><span class="detail-avatar" aria-hidden="true">${escapeHtml((row.name || row.slug || "?").slice(0, 2))}</span><div><h2>${escapeHtml(row.name || row.slug || "Unnamed")}</h2><span class="detail-slug">${escapeHtml(row.slug)}</span></div></div>
      </header>
      <section class="estimate"><span class="estimate-label">Implied value</span><div class="estimate-value">${compactMoney(row.implied_value_usd)}</div><div class="estimate-meta"><span>Model estimate</span><span>Floor ${compactMoney(radar.floor_usd)}</span></div></section>
      <section class="detail-facts" aria-label="Protocol data">${facts.map(([label, value]) => `<div class="fact"><span class="fact-label">${escapeHtml(label)}</span><span class="fact-value">${escapeHtml(value)}</span></div>`).join("")}</section>
      <section class="detail-section"><h3>Valuation thesis</h3><p class="thesis">${escapeHtml(row.thesis || "No thesis supplied.")}</p></section>
      <section class="detail-section"><h3>Activity plan</h3>${steps.length ? `<ol class="farm-list">${steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>` : '<p class="thesis">No activity steps supplied.</p>'}</section>
      <section class="detail-section"><span class="ratio-note">Category mcap / TVL reference: <strong>${typeof row.category_ratio === "number" ? `${row.category_ratio.toFixed(3)}×` : "—"}</strong></span></section>`;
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
