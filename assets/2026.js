(function () {
  "use strict";

  const TEAM_COLORS = [
    ["red bull", "#1e41ff"],
    ["ferrari", "#e8002d"],
    ["mclaren", "#ff8000"],
    ["mercedes", "#27f4d2"],
    ["aston martin", "#229971"],
    ["alpine", "#0093cc"],
    ["williams", "#64c4ff"],
    ["racing bulls", "#6692ff"],
    ["rb", "#6692ff"],
    ["audi", "#f50537"],
    ["sauber", "#52e252"],
    ["haas", "#b6babd"],
    ["cadillac", "#d4af37"],
  ];

  function teamColor(teamName) {
    const key = String(teamName || "").toLowerCase();
    for (let i = 0; i < TEAM_COLORS.length; i++) {
      if (key.includes(TEAM_COLORS[i][0])) return TEAM_COLORS[i][1];
    }
    return "#5c5c5c";
  }

  let seasonData = null;
  let currentIdx = 0;
  let activeFilter = "all";
  let sortKey = "predicted_pos";
  let sortDir = "asc";

  const byId = (id) => document.getElementById(id);
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[c]));
  const fmt = (v, suffix = "") => (v === null || v === undefined ? "—" : esc(`${v}${suffix}`));
  const clampPct = (v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(100, n));
  };

  const els = {
    summaryKpis: byId("summary-kpis"),
    errorBanner: byId("error-banner"),
    errorText: byId("error-text"),
    retryBtn: byId("retry-btn"),
    shell: byId("pitwall-shell"),
    railList: byId("rail-list"),
    filterStatus: byId("filter-status"),
    stageBadge: byId("tower-stage-badge"),
    roundSelect: byId("round-select"),
    prevBtn: byId("prev-round"),
    nextBtn: byId("next-round"),
    raceMeta: byId("race-meta"),
    podiumCards: byId("podium-cards"),
    driversTable: byId("drivers-table"),
    driversBody: document.querySelector("#drivers-table tbody"),
    strategyNote: byId("strategy-note"),
    modelsBody: document.querySelector("#models-table tbody"),
  };

  function driverMarkup(abbr, team) {
    return `<span class="drv-cell"><span class="team-bar" style="background:${teamColor(team)}" aria-hidden="true"></span><span>${esc(abbr)}</span></span>`;
  }

  function outcomeTag(r) {
    if (r.winner_hit) return { cls: "hit", label: "HIT" };
    if (r.winner_in_podium) return { cls: "pod", label: "POD" };
    return { cls: "miss", label: "MISS" };
  }

  function setErrorState(message) {
    if (els.errorText) {
      els.errorText.textContent = `ERROR: Unable to load data/2026_season.json (${message}).`;
    }
    if (els.errorBanner) els.errorBanner.classList.remove("hidden");
    if (els.shell) els.shell.classList.add("hidden");
    if (els.summaryKpis) {
      els.summaryKpis.innerHTML =
        '<div class="tel-cell"><div class="tel-label">Status</div><div class="tel-val">ERR</div><div class="tel-sub">RETRY ABOVE</div></div>';
    }
  }

  function clearErrorState() {
    if (els.errorBanner) els.errorBanner.classList.add("hidden");
    if (els.shell) els.shell.classList.remove("hidden");
  }

  function renderSummary(s) {
    if (!els.summaryKpis || !s) return;
    const evalRounds = Number(s.evaluated_rounds) || 0;
    const winPct = evalRounds ? ((Number(s.winner_hits) / evalRounds) * 100).toFixed(1) : null;
    const podPct = evalRounds ? ((Number(s.winner_in_podium_hits) / evalRounds) * 100).toFixed(1) : null;
    const cells = [
      ["accent", "Rounds Evaluated", `${fmt(s.evaluated_rounds)} / ${fmt(s.total_rounds)}`, "POST_RACE COMPLETE"],
      ["accent", "Exact Winners", `${fmt(s.winner_hits)} / ${fmt(s.evaluated_rounds)}`, winPct !== null ? `${esc(winPct)}% P1 HIT` : "—"],
      ["cyan", "Winner on Podium", `${fmt(s.winner_in_podium_hits)} / ${fmt(s.evaluated_rounds)}`, podPct !== null ? `${esc(podPct)}% TOP-3` : "—"],
      ["cyan", "Classified MAE", fmt(s.avg_mae_expected), `SPEARMAN ${fmt(s.avg_spearman)}`],
      ["", "Exact 3/3 Podiums", `${fmt(s.exact_podium_set_hits)} / ${fmt(s.evaluated_rounds)}`, `AVG ${fmt(s.avg_top3_overlap)} / 3`],
      ["", "Top-10 Overlap", `${fmt(s.avg_top10_overlap)} / 10`, `TOP-5: ${fmt(s.avg_top5_overlap)} / 5`],
      ["", "DNF Accuracy", fmt(s.avg_dnf_accuracy, "%"), "STARTERS RELIABILITY"],
    ];
    els.summaryKpis.innerHTML = cells
      .map(
        ([cls, lbl, val, sub]) =>
          `<div class="tel-cell${cls ? " " + cls : ""}"><div class="tel-label">${esc(lbl)}</div><div class="tel-val">${val}</div><div class="tel-sub">${sub}</div></div>`
      )
      .join("");
  }

  function matchesFilter(r, filterKey) {
    if (filterKey === "hit") return Boolean(r.winner_hit);
    if (filterKey === "pod") return Boolean(!r.winner_hit && r.winner_in_podium);
    if (filterKey === "miss") return !r.winner_hit && !r.winner_in_podium;
    if (filterKey === "podium3") return Boolean(r.evaluation && r.evaluation.top3_overlap === 3);
    return true;
  }

  function applyFilter(filterKey) {
    activeFilter = filterKey;
    document.querySelectorAll(".filter-bar .chip[data-filter]").forEach((btn) => {
      const isActive = btn.dataset.filter === filterKey;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-pressed", isActive ? "true" : "false");
    });

    if (!els.railList || !seasonData || !Array.isArray(seasonData.rounds)) return;
    let shown = 0;
    els.railList.querySelectorAll("button.rail-row[data-idx]").forEach((btn) => {
      const idx = Number(btn.dataset.idx);
      const r = seasonData.rounds[idx];
      const show = r ? matchesFilter(r, filterKey) : false;
      btn.classList.toggle("hidden", !show);
      if (show) shown += 1;
    });
    if (els.filterStatus) {
      els.filterStatus.textContent = `${shown} / ${seasonData.rounds.length}`;
    }
  }

  function renderRailOnce(rounds) {
    if (!els.railList) return;
    els.railList.innerHTML = rounds
      .map((r, idx) => {
        const preds = Array.isArray(r.predictions) ? r.predictions : [];
        const predP1 = preds[0] ? preds[0].abbr : "—";
        const actP1Row = preds.find((p) => p.actual_pos === 1);
        const actP1 = actP1Row ? actP1Row.abbr : "—";
        const tag = outcomeTag(r);
        const ev = r.evaluation || {};
        const rdStr = `R${String(r.round).padStart(2, "0")}`;
        const gpShort = String(r.race_name || "").replace(/\s+Grand Prix$/i, "");
        return `<button type="button" class="rail-row" role="option" data-idx="${idx}" aria-selected="false">
          <span class="rail-rd">${esc(rdStr)}</span>
          <span style="min-width:0">
            <span class="rail-gp" style="display:block">${esc(gpShort)}</span>
            <span class="rail-sub">${esc(predP1)} &rarr; ${esc(actP1)} · MAE ${fmt(ev.mae_expected)}</span>
          </span>
          <span class="rail-right"><span class="tag-pill ${tag.cls}">${tag.label}</span></span>
        </button>`;
      })
      .join("");

    els.railList.addEventListener("click", (e) => {
      const btn = e.target.closest("button.rail-row[data-idx]");
      if (!btn) return;
      selectRoundByIndex(Number(btn.dataset.idx), true);
    });
  }

  function updateRailSelection(activeIdx) {
    if (!els.railList) return;
    els.railList.querySelectorAll("button.rail-row[data-idx]").forEach((btn) => {
      const isSelected = Number(btn.dataset.idx) === activeIdx;
      btn.classList.toggle("selected", isSelected);
      btn.setAttribute("aria-selected", isSelected ? "true" : "false");
    });
  }

  function computeDelta(p) {
    if (p.actual_pos === null || p.actual_pos === undefined || p.predicted_pos === null || p.predicted_pos === undefined) {
      return null;
    }
    return Number(p.predicted_pos) - Number(p.actual_pos);
  }

  function sortPredictions(preds) {
    const mult = sortDir === "asc" ? 1 : -1;
    return preds.slice().sort((a, b) => {
      const av = sortKey === "delta" ? computeDelta(a) : a[sortKey];
      const bv = sortKey === "delta" ? computeDelta(b) : b[sortKey];
      const aNull = av === null || av === undefined || !Number.isFinite(Number(av));
      const bNull = bv === null || bv === undefined || !Number.isFinite(Number(bv));
      if (aNull && bNull) return 0;
      if (aNull) return 1;
      if (bNull) return -1;
      if (Number(av) === Number(bv)) return (Number(a.predicted_pos) || 99) - (Number(b.predicted_pos) || 99);
      return (Number(av) - Number(bv)) * mult;
    });
  }

  function updateSortHeaders() {
    if (!els.driversTable) return;
    els.driversTable.querySelectorAll("th[data-sort]").forEach((th) => {
      const key = th.dataset.sort;
      const aria = key === sortKey ? (sortDir === "asc" ? "ascending" : "descending") : "none";
      th.setAttribute("aria-sort", aria);
    });
  }

  function renderDriversTable(preds) {
    if (!els.driversBody) return;
    const sorted = sortPredictions(preds);
    const maxGrid = Math.max(22, preds.length);

    els.driversBody.innerHTML = sorted
      .map((p) => {
        const isPodRow = Number(p.predicted_pos) >= 1 && Number(p.predicted_pos) <= 3;
        const gridDisp = p.is_pit_lane_start ? "PL" : fmt(p.grid_pos);
        const hasRange = p.p10 !== null && p.p10 !== undefined && p.p90 !== null && p.p90 !== undefined;
        let rangeHtml = "—";
        if (hasRange) {
          const leftPct = ((Math.max(1, Number(p.p10)) - 1) / (maxGrid - 1)) * 100;
          const rightPct = ((Math.min(maxGrid, Number(p.p90)) - 1) / (maxGrid - 1)) * 100;
          const widthPct = Math.max(3, rightPct - leftPct);
          const expNum = Number(p.expected_finish);
          const dotPct = Number.isFinite(expNum)
            ? ((Math.max(1, Math.min(maxGrid, expNum)) - 1) / (maxGrid - 1)) * 100
            : leftPct;
          rangeHtml = `<div class="range-label">${esc(`P${p.p10}–P${p.p90}`)}</div>
            <div class="range-track" aria-hidden="true">
              <div class="range-fill" style="left:${leftPct.toFixed(1)}%;width:${widthPct.toFixed(1)}%"></div>
              <div class="range-dot" style="left:${dotPct.toFixed(1)}%"></div>
            </div>`;
        }

        const winBar = `<div class="prob-bar" aria-hidden="true"><div class="prob-bar-fill win" style="width:${clampPct(p.win_prob).toFixed(1)}%"></div></div>`;
        const podBar = `<div class="prob-bar" aria-hidden="true"><div class="prob-bar-fill" style="width:${clampPct(p.top3_prob).toFixed(1)}%"></div></div>`;

        const actDisp = p.actual_pos !== null && p.actual_pos !== undefined ? esc(`P${p.actual_pos}`) : "—";
        const delta = computeDelta(p);
        const deltaDisp = delta === null ? "—" : delta > 0 ? `+${delta}` : String(delta);
        const deltaCls = delta === null ? "zero" : delta > 0 ? "pos" : delta < 0 ? "neg" : "zero";

        return `<tr${isPodRow ? ' class="pos-podium"' : ""}>
          <td class="num pos-cell">P${fmt(p.predicted_pos)}</td>
          <td>${driverMarkup(p.abbr, p.team)}</td>
          <td class="muted">${esc(p.team)}</td>
          <td class="num">${gridDisp}</td>
          <td class="num">${fmt(p.expected_finish)}</td>
          <td class="range-cell">${rangeHtml}</td>
          <td class="num prob-cell">${fmt(p.win_prob, "%")}${winBar}</td>
          <td class="num prob-cell">${fmt(p.top3_prob, "%")}${podBar}</td>
          <td class="num">${fmt(p.points_prob, "%")}</td>
          <td class="num">${fmt(p.dnf_prob, "%")}</td>
          <td class="muted">${esc(p.strategy || "—")}</td>
          <td class="num"><strong>${actDisp}</strong></td>
          <td class="num"><span class="delta-badge ${deltaCls}">${esc(deltaDisp)}</span></td>
          <td class="muted">${esc(p.actual_status || "—")}</td>
        </tr>`;
      })
      .join("");

    if (els.strategyNote) {
      const missingStrat = preds.every((p) => !p.strategy);
      if (missingStrat && preds.length > 0) {
        els.strategyNote.textContent = "// NOTE: Pit strategy data omitted in this round's archived CSV export.";
        els.strategyNote.classList.remove("hidden");
      } else {
        els.strategyNote.textContent = "";
        els.strategyNote.classList.add("hidden");
      }
    }
    updateSortHeaders();
  }

  function selectRoundByIndex(idx, updateHash) {
    if (!seasonData || !Array.isArray(seasonData.rounds) || seasonData.rounds.length === 0) return;
    const clampedIdx = Math.max(0, Math.min(idx, seasonData.rounds.length - 1));
    currentIdx = clampedIdx;

    const r = seasonData.rounds[currentIdx];
    const ev = r.evaluation || {};
    const preds = Array.isArray(r.predictions) ? r.predictions : [];
    const tag = outcomeTag(r);

    if (els.roundSelect) els.roundSelect.value = String(currentIdx);
    if (els.prevBtn) els.prevBtn.disabled = currentIdx <= 0;
    if (els.nextBtn) els.nextBtn.disabled = currentIdx >= seasonData.rounds.length - 1;
    if (els.stageBadge) {
      els.stageBadge.textContent = `${String(r.stage || "pending").toUpperCase()} · ${String(r.status_quality || "missing").toUpperCase()}`;
      els.stageBadge.className = `tag-pill ${r.status_quality === "complete" ? "hit" : r.status_quality === "partial" ? "partial" : ""}`;
    }

    updateRailSelection(currentIdx);

    if (updateHash && window.history && typeof window.history.replaceState === "function") {
      window.history.replaceState(null, "", `#round=${encodeURIComponent(r.round)}`);
    }

    if (els.raceMeta) {
      els.raceMeta.innerHTML = [
        `<span class="meta-chip"><strong>R${String(r.round).padStart(2, "0")}</strong> ${esc(r.race_name)}</span>`,
        `<span class="meta-chip ${tag.cls === "miss" ? "miss" : "hit"}">P1: <strong>${tag.label}</strong></span>`,
        `<span class="meta-chip">STR <strong>${fmt(ev.starters)}</strong> · CLS <strong>${fmt(ev.classified)}</strong> · DNF <strong>${fmt(ev.dnf_count)}</strong></span>`,
        `<span class="meta-chip">MAE <strong>${fmt(ev.mae_expected)}</strong> · ρ <strong>${fmt(ev.spearman)}</strong></span>`,
        `<span class="meta-chip">POD <strong>${fmt(ev.top3_overlap)}/3</strong> · T5 <strong>${fmt(ev.top5_overlap)}/5</strong> · T10 <strong>${fmt(ev.top10_overlap)}/10</strong></span>`,
        `<span class="meta-chip">BRIER(POD) <strong>${fmt(ev.podium_brier)}</strong> · BRIER(DNF) <strong>${fmt(ev.dnf_brier)}</strong> · DNF ACC <strong>${fmt(ev.dnf_accuracy, "%")}</strong></span>`,
      ].join("");
    }

    if (els.podiumCards) {
      const predTop3 = preds.slice(0, 3);
      const actTop3 = preds
        .filter((p) => p.actual_pos !== null && p.actual_pos !== undefined && p.actual_pos <= 3)
        .sort((a, b) => a.actual_pos - b.actual_pos);
      const predSet = new Set(predTop3.map((p) => p.abbr));
      const actSet = new Set(actTop3.map((p) => p.abbr));

      els.podiumCards.innerHTML = `
        <div class="podium-col">
          <div class="podium-head">Predicted Top 3</div>
          ${
            predTop3
              .map((p, i) => {
                const badge = actSet.has(p.abbr) ? '<span class="tag-pill hit">IN TOP 3</span>' : "";
                return `<div class="podium-row">
                  <span><span class="muted">P${i + 1}</span> ${driverMarkup(p.abbr, p.team)}</span>
                  <span>${badge} <span class="muted">W ${fmt(p.win_prob, "%")}</span></span>
                </div>`;
              })
              .join("") || '<div class="muted">—</div>'
          }
        </div>
        <div class="podium-col">
          <div class="podium-head actual">Actual Top 3</div>
          ${
            actTop3
              .map((p) => {
                const badge = predSet.has(p.abbr) ? '<span class="tag-pill hit">MATCH</span>' : "";
                return `<div class="podium-row">
                  <span><span class="muted">P${esc(p.actual_pos)}</span> ${driverMarkup(p.abbr, p.team)}</span>
                  <span>${badge} <span class="muted">PRD P${fmt(p.predicted_pos)}</span></span>
                </div>`;
              })
              .join("") || '<div class="muted">—</div>'
          }
        </div>
      `;
    }

    renderDriversTable(preds);

    if (els.modelsBody) {
      const models = Array.isArray(r.model_comparison) ? r.model_comparison : [];
      const finiteMaes = models.map((m) => Number(m.mae)).filter((v) => Number.isFinite(v));
      const bestMae = finiteMaes.length ? Math.min(...finiteMaes) : null;

      els.modelsBody.innerHTML = models
        .map((m) => {
          const isBest = bestMae !== null && Number(m.mae) === bestMae;
          const isMulti = typeof m.model_name === "string" && m.model_name.includes("Validated Multi-Model");
          const rowCls = isBest || isMulti ? ' class="best-model-row"' : "";
          const badge = isBest ? ' <span class="tag-pill pod">BEST MAE</span>' : "";
          return `<tr${rowCls}>
            <td>${esc(m.model_name)}${badge}</td>
            <td class="num">${fmt(m.rf_weight)}</td>
            <td class="num">${fmt(m.xgb_weight)}</td>
            <td class="num">${fmt(m.ridge_weight)}</td>
            <td class="num">${fmt(m.mae)}</td>
            <td class="num">${fmt(m.spearman)}</td>
            <td class="num">${fmt(m.pairwise_accuracy)}</td>
          </tr>`;
        })
        .join("");
    }
  }

  function resolveInitialIndex(rounds) {
    const match = /^#round=(\d+)$/.exec(window.location.hash || "");
    if (!match) return 0;
    const targetRound = Number(match[1]);
    const idx = rounds.findIndex((r) => Number(r.round) === targetRound);
    return idx >= 0 ? idx : 0;
  }

  let controlsBound = false;
  function bindControls() {
    if (controlsBound) return;
    controlsBound = true;

    if (els.roundSelect) {
      els.roundSelect.addEventListener("change", (e) => selectRoundByIndex(Number(e.target.value), true));
    }
    if (els.prevBtn) {
      els.prevBtn.addEventListener("click", () => {
        if (currentIdx > 0) selectRoundByIndex(currentIdx - 1, true);
      });
    }
    if (els.nextBtn) {
      els.nextBtn.addEventListener("click", () => {
        if (seasonData && currentIdx < seasonData.rounds.length - 1) {
          selectRoundByIndex(currentIdx + 1, true);
        }
      });
    }
    if (els.retryBtn) {
      els.retryBtn.addEventListener("click", loadSeasonData);
    }

    document.querySelectorAll(".filter-bar .chip[data-filter]").forEach((btn) => {
      btn.addEventListener("click", () => applyFilter(btn.dataset.filter || "all"));
    });

    if (els.driversTable) {
      els.driversTable.querySelectorAll("th[data-sort] .sort-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const th = btn.closest("th[data-sort]");
          if (!th) return;
          const key = th.dataset.sort;
          if (sortKey === key) {
            sortDir = sortDir === "asc" ? "desc" : "asc";
          } else {
            sortKey = key;
            sortDir = key === "win_prob" || key === "top3_prob" || key === "delta" ? "desc" : "asc";
          }
          if (seasonData && seasonData.rounds[currentIdx]) {
            renderDriversTable(
              Array.isArray(seasonData.rounds[currentIdx].predictions) ? seasonData.rounds[currentIdx].predictions : []
            );
          }
        });
      });
    }
  }

  function loadSeasonData() {
    clearErrorState();
    fetch("data/2026_season.json")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (!data || !Array.isArray(data.rounds)) {
          throw new Error("Invalid JSON structure");
        }
        seasonData = data;
        renderSummary(data.summary);
        renderRailOnce(data.rounds);
        applyFilter(activeFilter);
        if (els.roundSelect) {
          els.roundSelect.innerHTML = data.rounds
            .map((r, idx) => `<option value="${idx}">R${String(r.round).padStart(2, "0")}: ${esc(r.race_name)}</option>`)
            .join("");
        }
        bindControls();
        selectRoundByIndex(resolveInitialIndex(data.rounds), false);
      })
      .catch((err) => {
        bindControls();
        setErrorState(err && err.message ? err.message : "Network error");
      });
  }

  loadSeasonData();
})();
