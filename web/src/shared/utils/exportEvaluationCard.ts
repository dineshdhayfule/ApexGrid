import { getPodiumColor } from './format';
import {
  copyCanvasAsPng,
  downloadCanvasAsPng,
  drawCanvasBackdrop,
  drawRoundedRect,
  drawStandardCardFooter,
  drawStandardCardHeader,
  CANVAS_PALETTE,
} from './canvasPrimitives';

export type EvalExportPreset = 'season' | 'round';

export interface EvalSeasonRoundDot {
  code: string;
  outcome: 'winner' | 'podium' | 'miss';
}

export interface EvalSeasonExportOptions {
  year: number;
  evaluatedRounds: number;
  totalRounds: number;
  winnerHits: number;
  winnerInPodiumHits: number;
  avgMae: number | null;
  avgSpearman: number | null;
  avgTop10Overlap: number | null;
  avgDnfAccuracy: number | null;
  modelLabel?: string;
  rounds: EvalSeasonRoundDot[];
}

export interface EvalPodiumEntry {
  pos: number;
  abbr: string;
  teamColor: string;
  badge?: string;
}

export interface EvalRoundExportOptions {
  year: number;
  displayName: string;
  trackKey: string;
  roundNum?: number | null;
  predictedTop3: EvalPodiumEntry[];
  actualTop3: EvalPodiumEntry[];
  mae: number | null;
  spearman: number | null;
  top10Hits: number | null;
  dnfAccuracy: number | null;
  modelLabel?: string;
}

export function renderEvalSeasonCardCanvas(opts: EvalSeasonExportOptions): HTMLCanvasElement {
  const W = 1200;
  const H = 630;
  const marginX = 56;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  drawCanvasBackdrop(ctx, W, H);
  drawStandardCardHeader(ctx, W, marginX, {
    badgeText: `${opts.evaluatedRounds}/${opts.totalRounds} ROUNDS EVALUATED`,
    title: `${opts.year} Season Model Evaluation`,
    subtitle: 'WALK-FORWARD TOURNAMENT BENCHMARK  ·  POST-RACE SCORECARD',
  });

  const kpis: Array<{ label: string; value: string; sub: string; color: string }> = [
    {
      label: 'WINNER HITS',
      value: `${opts.winnerHits}/${opts.evaluatedRounds}`,
      sub: opts.evaluatedRounds > 0 ? `${Math.round((opts.winnerHits / opts.evaluatedRounds) * 100)}% exact P1` : '—',
      color: CANVAS_PALETTE.accentAmber,
    },
    {
      label: 'WINNER ON PODIUM',
      value: `${opts.winnerInPodiumHits}/${opts.evaluatedRounds}`,
      sub: opts.evaluatedRounds > 0 ? `${Math.round((opts.winnerInPodiumHits / opts.evaluatedRounds) * 100)}% in pred top-3` : '—',
      color: CANVAS_PALETTE.accentGreen,
    },
    {
      label: 'AVG MAE (EXP)',
      value: opts.avgMae != null ? opts.avgMae.toFixed(2) : '—',
      sub: 'positions (lower is better)',
      color: CANVAS_PALETTE.accentCyan,
    },
    {
      label: 'AVG SPEARMAN',
      value: opts.avgSpearman != null ? opts.avgSpearman.toFixed(3) : '—',
      sub: 'rank correlation',
      color: CANVAS_PALETTE.accentCyan,
    },
    {
      label: 'TOP-10 OVERLAP',
      value: opts.avgTop10Overlap != null ? `${opts.avgTop10Overlap.toFixed(1)}/10` : '—',
      sub: 'avg points finishers hit',
      color: CANVAS_PALETTE.textPrimary,
    },
    {
      label: 'DNF ACCURACY',
      value: opts.avgDnfAccuracy != null ? `${opts.avgDnfAccuracy.toFixed(1)}%` : '—',
      sub: 'retirement classification',
      color: CANVAS_PALETTE.accentGreen,
    },
  ];

  const kpiGap = 18;
  const kpiW = (W - marginX * 2 - kpiGap * 2) / 3;
  const kpiH = 118;
  kpis.forEach((k, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const kx = marginX + col * (kpiW + kpiGap);
    const ky = 178 + row * (kpiH + 16);

    drawRoundedRect(ctx, kx, ky, kpiW, kpiH, 10);
    ctx.fillStyle = CANVAS_PALETTE.surface;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.save();
    drawRoundedRect(ctx, kx, ky, kpiW, kpiH, 10);
    ctx.clip();
    ctx.fillStyle = k.color;
    ctx.fillRect(kx, ky, kpiW, 3);
    ctx.restore();

    ctx.fillStyle = CANVAS_PALETTE.textMuted;
    ctx.font = '700 11px ui-monospace, Consolas, monospace';
    ctx.fillText(k.label, kx + 20, ky + 30);

    ctx.fillStyle = k.color;
    ctx.font = '800 36px ui-monospace, Consolas, monospace';
    ctx.fillText(k.value, kx + 20, ky + 76);

    ctx.fillStyle = CANVAS_PALETTE.textMuted;
    ctx.font = '500 12px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(k.sub, kx + 20, ky + 100);
  });

  const stripY = 456;
  ctx.fillStyle = CANVAS_PALETTE.textMuted;
  ctx.font = '700 11px ui-monospace, Consolas, monospace';
  ctx.fillText('ROUND-BY-ROUND OUTCOME', marginX, stripY - 12);

  const legendItems: Array<{ label: string; color: string }> = [
    { label: 'WINNER HIT', color: CANVAS_PALETTE.accentAmber },
    { label: 'PODIUM HIT', color: CANVAS_PALETTE.accentGreen },
    { label: 'MISS', color: CANVAS_PALETTE.textSubtle },
  ];
  let lx = W - marginX;
  for (let i = legendItems.length - 1; i >= 0; i -= 1) {
    const it = legendItems[i];
    ctx.font = '600 10px ui-monospace, Consolas, monospace';
    const tw = ctx.measureText(it.label).width;
    lx -= tw;
    ctx.fillStyle = CANVAS_PALETTE.textMuted;
    ctx.fillText(it.label, lx, stripY - 12);
    lx -= 12;
    ctx.fillStyle = it.color;
    ctx.fillRect(lx, stripY - 20, 8, 8);
    lx -= 16;
  }

  const count = Math.max(1, opts.rounds.length);
  const chipGap = 5;
  const chipW = (W - marginX * 2 - chipGap * (count - 1)) / count;
  const chipH = 54;
  opts.rounds.forEach((r, idx) => {
    const cx = marginX + idx * (chipW + chipGap);
    const bg =
      r.outcome === 'winner'
        ? 'rgba(245, 183, 0, 0.16)'
        : r.outcome === 'podium'
          ? 'rgba(34, 197, 94, 0.16)'
          : 'rgba(255, 255, 255, 0.04)';
    const border =
      r.outcome === 'winner'
        ? CANVAS_PALETTE.accentAmber
        : r.outcome === 'podium'
          ? CANVAS_PALETTE.accentGreen
          : 'rgba(255, 255, 255, 0.12)';
    drawRoundedRect(ctx, cx, stripY, chipW, chipH, 5);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = r.outcome === 'winner' ? CANVAS_PALETTE.accentAmber : r.outcome === 'podium' ? CANVAS_PALETTE.accentGreen : CANVAS_PALETTE.textSecondary;
    ctx.font = '700 10px ui-monospace, Consolas, monospace';
    const cw = ctx.measureText(r.code).width;
    ctx.fillText(r.code, cx + (chipW - cw) / 2, stripY + 24);

    ctx.fillStyle = CANVAS_PALETTE.textMuted;
    ctx.font = '600 9px ui-monospace, Consolas, monospace';
    const rn = `R${idx + 1}`;
    const rnw = ctx.measureText(rn).width;
    ctx.fillText(rn, cx + (chipW - rnw) / 2, stripY + 42);
  });

  drawStandardCardFooter(
    ctx,
    W,
    marginX,
    568,
    598,
    `MODEL: ${opts.modelLabel || 'Auto Walk-Forward'}`,
    'APEXGRID EVALUATION ARCHIVE',
  );
  return canvas;
}

export function renderEvalRoundCardCanvas(opts: EvalRoundExportOptions): HTMLCanvasElement {
  const W = 1200;
  const H = 630;
  const marginX = 56;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  drawCanvasBackdrop(ctx, W, H);
  const roundPrefix = opts.roundNum != null ? `R${String(opts.roundNum).padStart(2, '0')} · ` : '';
  drawStandardCardHeader(ctx, W, marginX, {
    badgeText: 'ROUND EVALUATION',
    title: `${roundPrefix}${opts.displayName} ${opts.year}`,
    subtitle: 'PREDICTED VS. ACTUAL PODIUM  ·  POST-RACE ACCURACY',
  });

  const colW = 342;
  const colGap = 24;
  const startY = 186;
  const cardH = 334;
  const drawPodCol = (title: string, entries: EvalPodiumEntry[], x: number, accentBar: string) => {
    drawRoundedRect(ctx, x, startY, colW, cardH, 10);
    ctx.fillStyle = CANVAS_PALETTE.surface;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.save();
    drawRoundedRect(ctx, x, startY, colW, cardH, 10);
    ctx.clip();
    ctx.fillStyle = accentBar;
    ctx.fillRect(x, startY, colW, 4);
    ctx.restore();

    ctx.fillStyle = CANVAS_PALETTE.textMuted;
    ctx.font = '700 12px ui-monospace, Consolas, monospace';
    ctx.fillText(title, x + 22, startY + 34);

    entries.slice(0, 3).forEach((entry, idx) => {
      const ry = startY + 58 + idx * 86;
      drawRoundedRect(ctx, x + 18, ry, colW - 36, 72, 8);
      ctx.fillStyle = CANVAS_PALETTE.surfaceDeep;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = getPodiumColor(entry.pos);
      ctx.font = '800 20px ui-monospace, Consolas, monospace';
      ctx.fillText(`P${entry.pos}`, x + 34, ry + 43);

      ctx.fillStyle = entry.teamColor || CANVAS_PALETTE.accentCyan;
      ctx.fillRect(x + 76, ry + 18, 4, 36);

      ctx.fillStyle = CANVAS_PALETTE.textPrimary;
      ctx.font = '800 28px ui-monospace, Consolas, monospace';
      ctx.fillText(entry.abbr, x + 92, ry + 46);

      if (entry.badge) {
        const isExact = entry.badge === 'EXACT';
        const isPod = entry.badge === 'PODIUM';
        const bCol = isExact ? CANVAS_PALETTE.accentAmber : isPod ? CANVAS_PALETTE.accentGreen : CANVAS_PALETTE.textSecondary;
        const bBg = isExact
          ? 'rgba(245, 183, 0, 0.14)'
          : isPod
            ? 'rgba(34, 197, 94, 0.14)'
            : 'rgba(255, 255, 255, 0.06)';
        ctx.font = '700 11px ui-monospace, Consolas, monospace';
        const bw = ctx.measureText(entry.badge).width + 16;
        const bx = x + colW - 32 - bw;
        drawRoundedRect(ctx, bx, ry + 24, bw, 24, 4);
        ctx.fillStyle = bBg;
        ctx.fill();
        ctx.strokeStyle = bCol;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = bCol;
        ctx.fillText(entry.badge, bx + 8, ry + 40);
      }
    });
  };

  drawPodCol('PREDICTED PODIUM', opts.predictedTop3, marginX, CANVAS_PALETTE.accentCyan);
  drawPodCol('ACTUAL PODIUM', opts.actualTop3, marginX + colW + colGap, CANVAS_PALETTE.accentGreen);

  const kx = marginX + (colW + colGap) * 2;
  const kw = W - marginX - kx;
  const rightKpis: Array<{ label: string; value: string; color: string }> = [
    { label: 'MAE (EXPECTED)', value: opts.mae != null ? opts.mae.toFixed(2) : '—', color: CANVAS_PALETTE.accentCyan },
    { label: 'SPEARMAN R', value: opts.spearman != null ? opts.spearman.toFixed(3) : '—', color: CANVAS_PALETTE.accentCyan },
    { label: 'TOP-10 OVERLAP', value: opts.top10Hits != null ? `${opts.top10Hits}/10` : '—', color: CANVAS_PALETTE.accentAmber },
    { label: 'DNF ACCURACY', value: opts.dnfAccuracy != null ? `${opts.dnfAccuracy.toFixed(1)}%` : '—', color: CANVAS_PALETTE.accentGreen },
  ];
  const kh = (cardH - 12 * 3) / 4;
  rightKpis.forEach((k, i) => {
    const ky = startY + i * (kh + 12);
    drawRoundedRect(ctx, kx, ky, kw, kh, 8);
    ctx.fillStyle = CANVAS_PALETTE.surface;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = CANVAS_PALETTE.textMuted;
    ctx.font = '700 11px ui-monospace, Consolas, monospace';
    ctx.fillText(k.label, kx + 18, ky + 27);

    ctx.fillStyle = k.color;
    ctx.font = '800 28px ui-monospace, Consolas, monospace';
    ctx.fillText(k.value, kx + 18, ky + 59);
  });

  drawStandardCardFooter(
    ctx,
    W,
    marginX,
    568,
    598,
    `MODEL: ${opts.modelLabel || 'Auto Walk-Forward'}`,
    'APEXGRID EVALUATION ARCHIVE',
  );
  return canvas;
}

export function downloadEvalSeasonCardPng(opts: EvalSeasonExportOptions): void {
  downloadCanvasAsPng(renderEvalSeasonCardCanvas(opts), `apexgrid-${opts.year}-eval-season.png`);
}

export function copyEvalSeasonCardPng(opts: EvalSeasonExportOptions): Promise<boolean> {
  return copyCanvasAsPng(renderEvalSeasonCardCanvas(opts));
}

export function downloadEvalRoundCardPng(opts: EvalRoundExportOptions): void {
  const slug = opts.trackKey.replace(/[^a-z0-9_-]/gi, '_').toLowerCase();
  downloadCanvasAsPng(renderEvalRoundCardCanvas(opts), `apexgrid-${opts.year}-${slug}-eval.png`);
}

export function copyEvalRoundCardPng(opts: EvalRoundExportOptions): Promise<boolean> {
  return copyCanvasAsPng(renderEvalRoundCardCanvas(opts));
}
