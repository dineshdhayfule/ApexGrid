(function () {
  "use strict";

  let seasonData = null;
  let currentIdx = 0;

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

  const els = {
    summaryKpis: byId("summary-kpis"),
    errorBanner: byId("error-banner"),
    errorText: byId("error-text"),
    retryBtn: byId("retry-btn"),
    overviewSection: byId("overview-section"),
    explorerSection: byId("race-explorer"),
    overviewBody: document.querySelector("#overview-table tbody"),
    roundSelect: byId("round-select"),
    prevBtn: byId("prev-round"),
    nextBtn: byId("next-round"),
    raceMeta: byId("race-meta"),
    podiumCards: byId("podium-cards"),
    driversBody: document.querySelector("#drivers-table tbody"),
    modelsBody: document.querySelector("#models-table tbody"),
  };

  function setErrorState(message) {
    if (els.errorText) {
      els.errorText.textContent = `Failed to load data/2026_season.json (${message}).`;
    }
    if (els.errorBanner) els.errorBanner.classList.remove("hidden");
    if (els.overviewSection) els.overviewSection.classList.add("hidden");
    if (els.explorerSection) els.explorerSection.classList.add("hidden");
    if (els.summaryKpis) {
      els.summaryKpis.innerHTML =
        '<div class="kpi-card"><div class="kpi-label">Data Unavailable</div><div class="kpi-val">—</div><div class="kpi-sub">Retry loading above</div></div>';
    }
  }

  function clearErrorState() {
    if (els.errorBanner) els.errorBanner.classList.add("hidden");
    if (els.overviewSection) els.overviewSection.classList.remove("hidden");
    if (els.explorerSection) els.explorerSection.classList.remove("hidden");
  }

  function renderSummary(s) {
    if (!els.summaryKpis || !s) return;
    const evalRounds = Number(s.evaluated_rounds) || 0;
    const winPct = evalRounds ? ((Number(s.winner_hits) / evalRounds) * 100).toFixed(1) : null;
    const podPct = evalRounds ? ((Number(s.winner_in_podium_hits) / evalRounds) * 100).toFixed(1) : null;
    const cards = [
      ["Races Evaluated", `${fmt(s.evaluated_rounds)} / ${fmt(s.total_rounds)}`, "Full 2026 calendar"],
      ["Exact Winner Hits", `${fmt(s.winner_hits)} / ${fmt(s.evaluated_rounds)}`, winPct !== null ? `${esc(winPct)}% P1 accuracy` : "—"],
      ["Winner on Podium", `${fmt(s.winner_in_podium_hits)} / ${fmt(s.evaluated_rounds)}`, podPct !== null ? `${esc(podPct)}% top-3 finish` : "—"],
      ["Exact 3/3 Podiums", `${fmt(s.exact_podium_set_hits)} / ${fmt(s.evaluated_rounds)}`, `Avg ${fmt(s.avg_top3_overlap)} / 3`],
      ["Avg Top-10 Hit Rate", `${fmt(s.avg_top10_overlap)} / 10`, `Top 5: ${fmt(s.avg_top5_overlap)} / 5`],
      ["Avg Classified MAE", fmt(s.avg_mae_expected), `Spearman ${fmt(s.avg_spearman)}`],
    ];
    els.summaryKpis.innerHTML = cards
      .map(
        ([lbl, val, sub]) =>
          `<div class="kpi-card"><div class="kpi-label">${esc(lbl)}</div><div class="kpi-val">${val}</div><div class="kpi-sub">${sub}</div></div>`
      )
      .join("");
  }

  function renderOverviewOnce(rounds) {
    if (!els.overviewBody) return;
    els.overviewBody.innerHTML = rounds
      .map((r, idx) => {
        const ev = r.evaluation || {};
        const preds = Array.isArray(r.predictions) ? r.predictions : [];
        const predP1 = preds[0] ? preds[0].abbr : "—";
        const actP1Row = preds.find((p) => p.actual_pos === 1);
        const actP1 = actP1Row ? actP1Row.abbr : "—";
        const hitBadge = r.winner_hit
          ? '<span class="tag-hit">HIT</span>'
          : '<span class="tag-miss">MISS</span>';
        const t3 = ev.top3_overlap !== undefined && ev.top3_overlap !== null ? `${esc(ev.top3_overlap)}/3` : "—";
        const t5 = ev.top5_overlap !== undefined && ev.top5_overlap !== null ? `${esc(ev.top5_overlap)}/5` : "—";
        const t10 = ev.top10_overlap !== undefined && ev.top10_overlap !== null ? `${esc(ev.top10_overlap)}/10` : "—";
        return `<tr class="clickable" data-idx="${idx}" tabindex="0" role="button" aria-selected="false" aria-label="Round ${esc(r.round)}: ${esc(r.race_name)}">
          <td>${esc(r.round)}</td>
          <td><strong>${esc(r.race_name)}</strong></td>
          <td><span class="muted">${esc(r.stage || "pending")}</span></td>
          <td>${esc(predP1)}</td>
          <td>${esc(actP1)}</td>
          <td>${hitBadge}</td>
          <td>${t3}</td>
          <td>${t5}</td>
          <td>${t10}</td>
          <td>${fmt(ev.mae_expected)}</td>
          <td>${fmt(ev.spearman)}</td>
        </tr>`;
      })
      .join("");

    const activateRow = (row) => {
      if (!row || row.dataset.idx === undefined) return;
      selectRoundByIndex(Number(row.dataset.idx), true);
      if (els.explorerSection) {
        els.explorerSection.scrollIntoView({ behavior: "smooth" });
      }
    };

    els.overviewBody.addEventListener("click", (e) => {
      const row = e.target.closest("tr[data-idx]");
      activateRow(row);
    });

    els.overviewBody.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const row = e.target.closest("tr[data-idx]");
      if (!row) return;
      e.preventDefault();
      activateRow(row);
    });
  }

  function updateOverviewSelection(activeIdx) {
    if (!els.overviewBody) return;
    els.overviewBody.querySelectorAll("tr[data-idx]").forEach((tr) => {
      const isSelected = Number(tr.dataset.idx) === activeIdx;
      tr.classList.toggle("selected-row", isSelected);
      tr.setAttribute("aria-selected", isSelected ? "true" : "false");
    });
  }

  function selectRoundByIndex(idx, updateHash) {
    if (!seasonData || !Array.isArray(seasonData.rounds) || seasonData.rounds.length === 0) return;
    const clampedIdx = Math.max(0, Math.min(idx, seasonData.rounds.length - 1));
    currentIdx = clampedIdx;

    const r = seasonData.rounds[currentIdx];
    const ev = r.evaluation || {};
    const preds = Array.isArray(r.predictions) ? r.predictions : [];

    if (els.roundSelect) els.roundSelect.value = String(currentIdx);
    if (els.prevBtn) els.prevBtn.disabled = currentIdx <= 0;
    if (els.nextBtn) els.nextBtn.disabled = currentIdx >= seasonData.rounds.length - 1;

    updateOverviewSelection(currentIdx);

    if (updateHash && window.history && typeof window.history.replaceState === "function") {
      window.history.replaceState(null, "", `#round=${encodeURIComponent(r.round)}`);
    }

    if (els.raceMeta) {
      els.raceMeta.innerHTML = [
        `<span class="pill">Round <strong>${esc(r.round)}</strong> — ${esc(r.race_name)}</span>`,
        `<span class="pill ${r.winner_hit ? "hit" : "miss"}">Winner: <strong>${r.winner_hit ? "EXACT HIT" : "MISS"}</strong></span>`,
        `<span class="pill">Starters: <strong>${fmt(ev.starters)}</strong> | Classified: <strong>${fmt(ev.classified)}</strong> | DNF: <strong>${fmt(ev.dnf_count)}</strong></span>`,
        `<span class="pill">MAE: <strong>${fmt(ev.mae_expected)}</strong> | Spearman: <strong>${fmt(ev.spearman)}</strong></span>`,
        `<span class="pill">DNF Acc: <strong>${fmt(ev.dnf_accuracy, "%")}</strong></span>`,
      ].join("");
    }

    if (els.podiumCards) {
      const predTop3 = preds.slice(0, 3);
      const actTop3 = preds
        .filter((p) => p.actual_pos !== null && p.actual_pos !== undefined && p.actual_pos <= 3)
        .sort((a, b) => a.actual_pos - b.actual_pos);
      els.podiumCards.innerHTML = `
        <article class="card">
          <h3 class="card-heading">Predicted Podium</h3>
          ${
            predTop3
              .map(
                (p, i) =>
                  `<div><strong>P${i + 1} ${esc(p.abbr)}</strong> <span class="muted">(${esc(p.team)})</span> — Win ${fmt(p.win_prob, "%")} | Pod ${fmt(p.top3_prob, "%")}</div>`
              )
              .join("") || '<div class="muted">Not available</div>'
          }
        </article>
        <article class="card">
          <h3 class="card-heading">Actual Podium</h3>
          ${
            actTop3
              .map(
                (p) =>
                  `<div><strong>P${esc(p.actual_pos)} ${esc(p.abbr)}</strong> <span class="muted">(${esc(p.team)})</span> — Pred P${fmt(p.predicted_pos)}</div>`
              )
              .join("") || '<div class="muted">Not available</div>'
          }
        </article>
      `;
    }

    if (els.driversBody) {
      els.driversBody.innerHTML = preds
        .map((p) => {
          const gridDisp = p.is_pit_lane_start ? "PL" : fmt(p.grid_pos);
          const rangeDisp = p.p10 !== null && p.p90 !== null ? esc(`P${p.p10}-P${p.p90}`) : "—";
          const actDisp = p.actual_pos !== null && p.actual_pos !== undefined ? esc(`P${p.actual_pos}`) : "—";
          let deltaDisp = "—";
          let deltaCls = "";
          if (p.actual_pos !== null && p.actual_pos !== undefined && p.predicted_pos !== null && p.predicted_pos !== undefined) {
            const d = p.predicted_pos - p.actual_pos;
            deltaDisp = d > 0 ? `+${d}` : String(d);
            deltaCls = d > 0 ? "delta-pos" : d < 0 ? "delta-neg" : "";
          }
          return `<tr>
            <td><strong>P${fmt(p.predicted_pos)}</strong></td>
            <td><strong>${esc(p.abbr)}</strong></td>
            <td class="muted">${esc(p.team)}</td>
            <td>${gridDisp}</td>
            <td>${fmt(p.expected_finish)}</td>
            <td>${rangeDisp}</td>
            <td>${fmt(p.win_prob, "%")}</td>
            <td>${fmt(p.top3_prob, "%")}</td>
            <td>${fmt(p.points_prob, "%")}</td>
            <td>${fmt(p.dnf_prob, "%")}</td>
            <td class="muted">${esc(p.strategy || "—")}</td>
            <td><strong>${actDisp}</strong></td>
            <td class="${deltaCls}">${esc(deltaDisp)}</td>
            <td class="muted">${esc(p.actual_status || "—")}</td>
          </tr>`;
        })
        .join("");
    }

    if (els.modelsBody) {
      const models = Array.isArray(r.model_comparison) ? r.model_comparison : [];
      els.modelsBody.innerHTML = models
        .map(
          (m) => `<tr>
            <td>${esc(m.model_name)}</td>
            <td>${fmt(m.rf_weight)}</td>
            <td>${fmt(m.xgb_weight)}</td>
            <td>${fmt(m.ridge_weight)}</td>
            <td>${fmt(m.mae)}</td>
            <td>${fmt(m.spearman)}</td>
            <td>${fmt(m.pairwise_accuracy)}</td>
          </tr>`
        )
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
        renderOverviewOnce(data.rounds);
        if (els.roundSelect) {
          els.roundSelect.innerHTML = data.rounds
            .map((r, idx) => `<option value="${idx}">Round ${esc(r.round)}: ${esc(r.race_name)}</option>`)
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
