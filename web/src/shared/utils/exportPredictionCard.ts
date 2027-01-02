import { getPodiumColor } from './format';
import { formatDriverName } from './driverNames';
import {
  copyCanvasAsPng,
  downloadCanvasAsPng,
  drawCanvasBackdrop,
  drawRoundedRect,
  drawStandardCardFooter,
  drawStandardCardHeader,
  drawStatBar,
  drawTruncatedText,
  ensureCanvasFontsReady,
  formatWeightsSuffix,
  isDriverClassified,
  safeExpFinish,
  safeFixed,
  CANVAS_PALETTE,
} from './canvasPrimitives';

export interface PodiumCardDriver {
  pos: number;
  abbr: string;
  fullName?: string;
  team: string;
  winPct: number;
  podPct: number;
  expFinish: number | null;
  teamColor: string;
}

export type PredictionExportPreset = 'podium' | 'top10' | 'full';

export interface PredictionExportDriver extends PodiumCardDriver {
  grid?: number | null;
  isPitLaneStart?: boolean;
  delta?: number | null;
  ptsPct?: number;
  dnfPct?: number;
  p10?: number | null;
  p90?: number | null;
  actualPos?: number | null;
  actualStatus?: string | null;
}

export interface PredictionExportOptions {
  preset?: PredictionExportPreset;
  includeActuals?: boolean;
  year: number;
  displayName: string;
  trackKey: string;
  stageLabel: string;
  modelLabel?: string;
  weights?: Record<string, number> | null;
  nSimulations?: number;
  nSimulationsEstimated?: boolean;
  drivers: PredictionExportDriver[];
}

function drawSteppedPodium(
  ctx: CanvasRenderingContext2D,
  W: number,
  marginX: number,
  drivers: PredictionExportDriver[],
  bottomY: number,
  sideH: number,
  centerH: number,
  compact = false,
) {
  const byPos = [...drivers].sort((a, b) => a.pos - b.pos).slice(0, 3);
  const p1 = byPos[0];
  const p2 = byPos[1];
  const p3 = byPos[2];
  const gap = 24;
  const cardW = (W - marginX * 2 - gap * 2) / 3;
  const sideY = bottomY - sideH;
  const centerY = bottomY - centerH;
  const slots: Array<{ driver: PredictionExportDriver | undefined; x: number; y: number; h: number }> = [];
  if (p2) slots.push({ driver: p2, x: marginX, y: sideY, h: sideH });
  if (p1) slots.push({ driver: p1, x: marginX + cardW + gap, y: centerY, h: centerH });
  if (p3) slots.push({ driver: p3, x: marginX + (cardW + gap) * 2, y: sideY, h: sideH });

  for (const slot of slots) {
    const d = slot.driver;
    if (!d) continue;
    const isP1 = d.pos === 1;
    const accent = getPodiumColor(d.pos);
    const { x: cx, y: cy, h: ch } = slot;

    ctx.save();
    drawRoundedRect(ctx, cx, cy, cardW, ch, 10);
    if (isP1) {
      ctx.shadowColor = 'rgba(245, 183, 0, 0.24)';
      ctx.shadowBlur = 22;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;

      const grad = ctx.createLinearGradient(cx, cy, cx, cy + ch);
      grad.addColorStop(0, CANVAS_PALETTE.surfaceGold);
      grad.addColorStop(0.28, CANVAS_PALETTE.surface);
      grad.addColorStop(1, CANVAS_PALETTE.surfaceDeep);
      ctx.fillStyle = grad;
    } else {
      const grad = ctx.createLinearGradient(cx, cy, cx, cy + ch);
      grad.addColorStop(0, CANVAS_PALETTE.surfaceElevated);
      grad.addColorStop(1, CANVAS_PALETTE.surfaceDeep);
      ctx.fillStyle = grad;
    }
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.strokeStyle = isP1 ? 'rgba(245, 183, 0, 0.78)' : 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = isP1 ? 1.5 : 1;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, cx, cy, cardW, ch, 10);
    ctx.clip();
    ctx.fillStyle = accent;
    ctx.fillRect(cx, cy, cardW, isP1 ? 6 : 4);
    ctx.restore();

    const padX = compact ? 18 : 22;
    const innerW = cardW - padX * 2;

    if (compact) {
      const expY = bottomY - 16;
      const winY = bottomY - 46;
      const divY = winY - 22;
      const teamY = divY - 18;
      const nameBaseline = teamY - 20;
      const nameTop = nameBaseline - 18;

      ctx.fillStyle = accent;
      ctx.font = '700 16px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText(`P${d.pos}`, cx + padX, isP1 ? cy + 28 : cy + 26);

      const fullName = formatDriverName(d.abbr, 'full', d.fullName) || d.abbr;
      const barH = teamY + 2 - nameTop;
      ctx.fillStyle = d.teamColor || CANVAS_PALETTE.accentCyan;
      ctx.fillRect(cx + padX, nameTop, 4, barH);

      ctx.fillStyle = CANVAS_PALETTE.textPrimary;
      ctx.font = '700 21px "IBM Plex Sans", system-ui, -apple-system, Segoe UI, sans-serif';
      drawTruncatedText(ctx, fullName, cx + padX + 13, nameBaseline, innerW - 13);

      ctx.fillStyle = CANVAS_PALETTE.textSecondary;
      ctx.font = '500 13px "IBM Plex Sans", system-ui, -apple-system, Segoe UI, sans-serif';
      drawTruncatedText(ctx, d.team ?? '', cx + padX + 13, teamY, innerW - 13);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx + padX, divY);
      ctx.lineTo(cx + cardW - padX, divY);
      ctx.stroke();

      ctx.fillStyle = CANVAS_PALETTE.textSecondary;
      ctx.font = '600 11px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText('Win %', cx + padX, winY);
      const winStr = `${safeFixed(d.winPct, 1)}%`;
      ctx.fillStyle = CANVAS_PALETTE.accentCyan;
      ctx.font = '700 17px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText(winStr, cx + cardW - padX - ctx.measureText(winStr).width, winY);
      drawStatBar(ctx, cx + padX, winY + 7, innerW, Number.isFinite(d.winPct) ? d.winPct : 0, CANVAS_PALETTE.accentCyan);

      ctx.fillStyle = CANVAS_PALETTE.textSecondary;
      ctx.font = '600 11px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText('Podium %  /  Exp', cx + padX, expY);
      const expStr = `${safeFixed(d.podPct, 1)}% · ${safeExpFinish(d.expFinish)}`;
      ctx.fillStyle = CANVAS_PALETTE.accentGreen;
      ctx.font = '700 15px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText(expStr, cx + cardW - padX - ctx.measureText(expStr).width, expY);
    } else {
      const expY = bottomY - 18;
      const podY = bottomY - 52;
      const winY = bottomY - 90;
      const divY = winY - 26;
      const teamY = divY - 20;
      const nameBaseline = teamY - 24;
      const nameTop = nameBaseline - 22;

      ctx.fillStyle = accent;
      ctx.font = '700 18px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText(`P${d.pos}`, cx + padX, isP1 ? cy + 34 : cy + 30);

      const fullName = formatDriverName(d.abbr, 'full', d.fullName) || d.abbr;
      const barH = teamY + 2 - nameTop;
      ctx.fillStyle = d.teamColor || CANVAS_PALETTE.accentCyan;
      ctx.fillRect(cx + padX, nameTop, 5, barH);

      ctx.fillStyle = CANVAS_PALETTE.textPrimary;
      ctx.font = '700 26px "IBM Plex Sans", system-ui, -apple-system, Segoe UI, sans-serif';
      drawTruncatedText(ctx, fullName, cx + padX + 15, nameBaseline, innerW - 15);

      ctx.fillStyle = CANVAS_PALETTE.textSecondary;
      ctx.font = '500 14px "IBM Plex Sans", system-ui, -apple-system, Segoe UI, sans-serif';
      drawTruncatedText(ctx, d.team ?? '', cx + padX + 15, teamY, innerW - 15);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx + padX, divY);
      ctx.lineTo(cx + cardW - padX, divY);
      ctx.stroke();

      ctx.fillStyle = CANVAS_PALETTE.textSecondary;
      ctx.font = '600 12px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText('Win %', cx + padX, winY);
      const winStr = `${safeFixed(d.winPct, 1)}%`;
      ctx.fillStyle = CANVAS_PALETTE.accentCyan;
      ctx.font = '700 20px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText(winStr, cx + cardW - padX - ctx.measureText(winStr).width, winY);
      drawStatBar(ctx, cx + padX, winY + 8, innerW, Number.isFinite(d.winPct) ? d.winPct : 0, CANVAS_PALETTE.accentCyan);

      ctx.fillStyle = CANVAS_PALETTE.textSecondary;
      ctx.font = '600 12px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText('Podium %', cx + padX, podY);
      const podStr = `${safeFixed(d.podPct, 1)}%`;
      ctx.fillStyle = CANVAS_PALETTE.accentGreen;
      ctx.font = '700 20px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText(podStr, cx + cardW - padX - ctx.measureText(podStr).width, podY);
      drawStatBar(ctx, cx + padX, podY + 8, innerW, Number.isFinite(d.podPct) ? d.podPct : 0, CANVAS_PALETTE.accentGreen);

      ctx.fillStyle = CANVAS_PALETTE.textSecondary;
      ctx.font = '600 12px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText('Exp finish', cx + padX, expY);
      const expStr = safeExpFinish(d.expFinish);
      ctx.fillStyle = CANVAS_PALETTE.textPrimary;
      ctx.font = '700 20px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText(expStr, cx + cardW - padX - ctx.measureText(expStr).width, expY);
    }
  }
}

function drawClassificationTable(
  ctx: CanvasRenderingContext2D,
  marginX: number,
  topY: number,
  rowH: number,
  rows: PredictionExportDriver[],
  includeActuals: boolean,
) {
  const tableW = 1080;
  const cols = includeActuals
    ? { pred: 58, driver: 240, grid: 96, exp: 80, win: 210, pod: 96, pts: 96, dnf: 88, act: 116 }
    : { pred: 58, driver: 356, grid: 96, exp: 80, win: 210, pod: 96, pts: 96, dnf: 88, act: 0 };

  const xPred = marginX;
  const xDriver = xPred + cols.pred;
  const xGrid = xDriver + cols.driver;
  const xExp = xGrid + cols.grid;
  const xWin = xExp + cols.exp;
  const xPod = xWin + cols.win;
  const xPts = xPod + cols.pod;
  const xDnf = xPts + cols.pts;
  const xAct = xDnf + cols.dnf;

  const maxWin = Math.max(1, ...rows.map((r) => r.winPct));

  const headH = 34;
  drawRoundedRect(ctx, marginX, topY, tableW, headH + rows.length * rowH, 10);
  ctx.fillStyle = CANVAS_PALETTE.surface;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.save();
  drawRoundedRect(ctx, marginX, topY, tableW, headH + rows.length * rowH, 10);
  ctx.clip();

  ctx.fillStyle = CANVAS_PALETTE.surfaceElevated;
  ctx.fillRect(marginX, topY, tableW, headH);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.beginPath();
  ctx.moveTo(marginX, topY + headH);
  ctx.lineTo(marginX + tableW, topY + headH);
  ctx.stroke();

  const drawRight = (txt: string, rightX: number, y: number) => {
    ctx.fillText(txt, rightX - ctx.measureText(txt).width, y);
  };

  ctx.fillStyle = CANVAS_PALETTE.textMuted;
  ctx.font = '700 11px "IBM Plex Mono", ui-monospace, monospace';
  const hy = topY + 21;
  ctx.fillText('Pred', xPred + 14, hy);
  ctx.fillText('Driver / Team', xDriver + 8, hy);
  drawRight('Grid / Δ', xGrid + cols.grid - 10, hy);
  drawRight('Exp', xExp + cols.exp - 10, hy);
  drawRight('Win %', xWin + cols.win - 12, hy);
  drawRight('Pod %', xPod + cols.pod - 10, hy);
  drawRight('Pts %', xPts + cols.pts - 10, hy);
  drawRight('DNF %', xDnf + cols.dnf - 10, hy);
  if (includeActuals) {
    drawRight('Act / Err', xAct + cols.act - 14, hy);
  }

  rows.forEach((r, idx) => {
    const ry = topY + headH + idx * rowH;
    const textY = ry + Math.round(rowH / 2) + 5;
    if (idx % 2 === 1) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
      ctx.fillRect(marginX, ry, tableW, rowH);
    }
    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.beginPath();
      ctx.moveTo(marginX, ry);
      ctx.lineTo(marginX + tableW, ry);
      ctx.stroke();
    }

    ctx.fillStyle = r.pos <= 3 ? getPodiumColor(r.pos) : CANVAS_PALETTE.textPrimary;
    ctx.font = '700 14px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillText(`P${r.pos}`, xPred + 14, textY);

    ctx.fillStyle = r.teamColor || CANVAS_PALETTE.accentCyan;
    ctx.fillRect(xDriver + 8, ry + Math.round((rowH - 18) / 2), 4, 18);
    ctx.fillStyle = CANVAS_PALETTE.textPrimary;
    ctx.font = '700 13px "IBM Plex Sans", system-ui, -apple-system, Segoe UI, sans-serif';
    const driverLabel = includeActuals
      ? formatDriverName(r.abbr, 'short', r.fullName)
      : formatDriverName(r.abbr, 'full', r.fullName);
    const driverMaxW = Math.max(80, cols.driver - 28);
    const driverLabelW = drawTruncatedText(ctx, driverLabel, xDriver + 18, textY, driverMaxW);

    ctx.fillStyle = CANVAS_PALETTE.textSecondary;
    ctx.font = '500 12px "IBM Plex Sans", system-ui, -apple-system, Segoe UI, sans-serif';
    const teamX = xDriver + 26 + driverLabelW;
    const teamMaxW = xGrid - 8 - teamX;
    if (teamMaxW > 36) {
      drawTruncatedText(ctx, r.team ?? '', teamX, textY, teamMaxW);
    }

    const gridLabel = r.isPitLaneStart ? 'pl' : r.grid != null ? `P${r.grid}` : '-';
    const deltaVal = r.delta ?? (r.grid != null ? r.grid - r.pos : null);
    const deltaStr = deltaVal != null ? (deltaVal > 0 ? `+${deltaVal}` : `${deltaVal}`) : '';
    ctx.font = '600 13px "IBM Plex Mono", ui-monospace, monospace';
    const rightGridX = xGrid + cols.grid - 10;
    if (deltaVal !== null && deltaStr) {
      ctx.fillStyle = deltaVal > 0 ? CANVAS_PALETTE.accentGreen : deltaVal < 0 ? CANVAS_PALETTE.accentRedBright : CANVAS_PALETTE.textMuted;
      const dw = ctx.measureText(deltaStr).width;
      ctx.fillText(deltaStr, rightGridX - dw, textY);
      ctx.fillStyle = CANVAS_PALETTE.textSecondary;
      drawRight(`${gridLabel} `, rightGridX - dw - 3, textY);
    } else {
      ctx.fillStyle = CANVAS_PALETTE.textSecondary;
      drawRight(gridLabel, rightGridX, textY);
    }

    ctx.fillStyle = CANVAS_PALETTE.textPrimary;
    ctx.font = '600 13px "IBM Plex Mono", ui-monospace, monospace';
    drawRight(r.expFinish != null && Number.isFinite(r.expFinish) ? r.expFinish.toFixed(1) : '-', xExp + cols.exp - 10, textY);

    const winPct = Number.isFinite(r.winPct) ? r.winPct : 0;
    const winLabel = `${safeFixed(winPct, 1)}%`;
    ctx.font = '700 13px "IBM Plex Mono", ui-monospace, monospace';
    const barAreaX = xWin + 12;
    const barAreaW = cols.win - 80;
    const barH = 6;
    const barY = ry + Math.round((rowH - barH) / 2);
    drawRoundedRect(ctx, barAreaX, barY, barAreaW, barH, 3);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fill();
    if (winPct > 0.2) {
      const fillW = Math.max(4, (winPct / maxWin) * barAreaW);
      drawRoundedRect(ctx, barAreaX, barY, Math.min(barAreaW, fillW), barH, 3);
      ctx.fillStyle = r.teamColor || CANVAS_PALETTE.accentCyan;
      ctx.fill();
    }
    ctx.fillStyle = winPct >= 10 ? CANVAS_PALETTE.accentCyan : winPct < 0.5 ? CANVAS_PALETTE.textMuted : CANVAS_PALETTE.textLight;
    drawRight(winLabel, xWin + cols.win - 12, textY);

    const podPct = r.podPct != null && Number.isFinite(r.podPct) ? r.podPct : 0;
    ctx.fillStyle = podPct < 0.5 ? CANVAS_PALETTE.textMuted : CANVAS_PALETTE.accentGreen;
    ctx.font = '600 13px "IBM Plex Mono", ui-monospace, monospace';
    drawRight(`${safeFixed(podPct, 1)}%`, xPod + cols.pod - 10, textY);

    const ptsPct = r.ptsPct != null && Number.isFinite(r.ptsPct) ? r.ptsPct : 0;
    ctx.fillStyle = ptsPct >= 50 ? CANVAS_PALETTE.accentAmber : ptsPct < 0.5 ? CANVAS_PALETTE.textMuted : CANVAS_PALETTE.textLight;
    drawRight(`${safeFixed(ptsPct, 1)}%`, xPts + cols.pts - 10, textY);

    const dnfPct = r.dnfPct != null && Number.isFinite(r.dnfPct) ? r.dnfPct : 0;
    ctx.fillStyle = dnfPct >= 20 ? CANVAS_PALETTE.accentRedBright : dnfPct < 0.5 ? CANVAS_PALETTE.textMuted : CANVAS_PALETTE.textSecondary;
    drawRight(`${safeFixed(dnfPct, 1)}%`, xDnf + cols.dnf - 10, textY);

    if (includeActuals) {
      const classified = isDriverClassified(r.actualStatus, r.actualPos);
      const actLabel =
        r.actualPos == null && !r.actualStatus
          ? '-'
          : !classified
            ? /dns|did not start/i.test(r.actualStatus ?? '')
              ? 'DNS'
              : 'DNF'
            : r.actualPos != null
              ? `P${r.actualPos}`
              : '-';
      const rightActX = xAct + cols.act - 14;
      if (classified && r.actualPos != null) {
        const err = r.pos - r.actualPos;
        const errStr = err === 0 ? '±0' : err > 0 ? `+${err}` : `${err}`;
        ctx.fillStyle = Math.abs(err) <= 1 ? CANVAS_PALETTE.accentGreen : Math.abs(err) === 2 ? CANVAS_PALETTE.textSecondary : CANVAS_PALETTE.accentAmber;
        const ew = ctx.measureText(errStr).width;
        ctx.font = '700 12px "IBM Plex Mono", ui-monospace, monospace';
        ctx.fillText(errStr, rightActX - ew, textY);
        ctx.fillStyle = r.actualPos <= 3 ? getPodiumColor(r.actualPos) : CANVAS_PALETTE.textPrimary;
        ctx.font = '700 13px "IBM Plex Mono", ui-monospace, monospace';
        drawRight(`${actLabel} `, rightActX - ew - 4, textY);
      } else {
        ctx.fillStyle = actLabel === '-' ? CANVAS_PALETTE.textMuted : CANVAS_PALETTE.accentRedBright;
        ctx.font = '700 13px "IBM Plex Mono", ui-monospace, monospace';
        drawRight(actLabel, rightActX, textY);
      }
    }
  });

  ctx.restore();
}

export function renderPredictionCardCanvas(opts: PredictionExportOptions): HTMLCanvasElement {
  const preset: PredictionExportPreset = opts.preset ?? 'podium';
  const W = 1200;
  const marginX = 56;
  const H = preset === 'podium' ? 630 : preset === 'top10' ? 1040 : 1320;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  drawCanvasBackdrop(ctx, W, H);

  const baseModel = opts.modelLabel || 'Auto Walk-Forward';
  const weightsSuffix = formatWeightsSuffix(opts.weights, baseModel);
  const leftFooter = `Model: ${baseModel}${weightsSuffix}`;
  const rightFooter = opts.nSimulations
    ? opts.nSimulationsEstimated
      ? `~${opts.nSimulations.toLocaleString()} Monte Carlo draws (est.)`
      : `${opts.nSimulations.toLocaleString()} Monte Carlo draws`
    : 'ApexGrid Archive';

  if (preset === 'podium') {
    drawStandardCardHeader(ctx, W, marginX, {
      badgeText: opts.stageLabel,
      title: `${opts.displayName} ${opts.year}`,
      subtitle: 'Predicted podium  ·  Monte Carlo forecast',
      compact: false,
      titleFontSize: 44,
      badgeFontSize: 14,
      subtitleGap: 30,
    });
    drawSteppedPodium(ctx, W, marginX, opts.drivers, 540, 236, 260, false);
    drawStandardCardFooter(ctx, W, marginX, 568, 598, leftFooter, rightFooter);
    return canvas;
  }

  if (preset === 'top10') {
    drawStandardCardHeader(ctx, W, marginX, {
      badgeText: opts.stageLabel,
      title: `${opts.displayName} ${opts.year}`,
      subtitle: 'Podium & Top 10 forecast  ·  Monte Carlo simulation',
      compact: true,
      badgeFontSize: 14,
    });
    drawSteppedPodium(ctx, W, marginX, opts.drivers, 418, 178, 198, true);
    const top10 = [...opts.drivers].sort((a, b) => a.pos - b.pos).slice(0, 10);
    drawClassificationTable(ctx, marginX, 444, 48, top10, Boolean(opts.includeActuals));
    drawStandardCardFooter(ctx, W, marginX, 982, 1012, leftFooter, rightFooter);
    return canvas;
  }

  drawStandardCardHeader(ctx, W, marginX, {
    badgeText: opts.stageLabel,
    title: `${opts.displayName} ${opts.year}`,
    subtitle: 'Full grid classification  ·  Monte Carlo simulation',
    compact: true,
    badgeFontSize: 14,
  });
  const fullRows = [...opts.drivers].sort((a, b) => a.pos - b.pos).slice(0, 24);
  const rowH = fullRows.length > 20 ? 44 : 46;
  drawClassificationTable(ctx, marginX, 148, rowH, fullRows, Boolean(opts.includeActuals));
  drawStandardCardFooter(ctx, W, marginX, 1258, 1290, leftFooter, rightFooter);
  return canvas;
}

function filenameForPreset(opts: PredictionExportOptions): string {
  const slug = opts.trackKey.replace(/[^a-z0-9_-]/gi, '_').toLowerCase();
  const suffix =
    opts.preset === 'top10' ? 'top10' : opts.preset === 'full' ? 'grid' : 'podium';
  return `apexgrid-${opts.year}-${slug}-${suffix}.png`;
}

export function downloadPredictionCardPng(opts: PredictionExportOptions): void {
  void ensureCanvasFontsReady().then(() => {
    downloadCanvasAsPng(renderPredictionCardCanvas(opts), filenameForPreset(opts));
  });
}

export async function copyPredictionCardPng(opts: PredictionExportOptions): Promise<boolean> {
  await ensureCanvasFontsReady();
  return copyCanvasAsPng(renderPredictionCardCanvas(opts));
}
