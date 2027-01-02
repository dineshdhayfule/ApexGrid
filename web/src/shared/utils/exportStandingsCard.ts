import { getPodiumColor } from './format';
import { formatDriverName } from './driverNames';
import {
  copyCanvasAsPng,
  downloadCanvasAsPng,
  drawCanvasBackdrop,
  drawRoundedRect,
  drawStandardCardFooter,
  drawStandardCardHeader,
  drawTruncatedText,
  ensureCanvasFontsReady,
  CANVAS_PALETTE,
} from './canvasPrimitives';

export type StandingsExportPreset = 'wdc' | 'wcc' | 'h2h';

export interface StandingsLeaderboardRow {
  rank: number;
  label: string;
  subLabel?: string;
  teamColor: string;
  points: number;
  wins: number;
  podiums: number;
}

export interface StandingsH2HRow {
  team: string;
  teamColor: string;
  driverA: string;
  driverB: string;
  ptsA: number;
  ptsB: number;
  qualiA: number;
  qualiB: number;
  raceA: number;
  raceB: number;
}

export interface StandingsExportOptions {
  preset: StandingsExportPreset;
  year: number;
  scopeLabel: string;
  roundsCount: number;
  rows?: StandingsLeaderboardRow[];
  h2hRows?: StandingsH2HRow[];
}

export function renderStandingsCardCanvas(opts: StandingsExportOptions): HTMLCanvasElement {
  const isH2H = opts.preset === 'h2h';
  const W = 1200;
  const H = isH2H ? 1040 : 630;
  const marginX = 56;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  drawCanvasBackdrop(ctx, W, H);

  const title =
    opts.preset === 'wdc'
      ? `${opts.year} Drivers' Championship`
      : opts.preset === 'wcc'
        ? `${opts.year} Constructors' Championship`
        : `${opts.year} Teammate Head-to-Head`;
  const subtitle = isH2H
    ? `Quali H2H  ·  Race H2H  ·  Points split (${opts.roundsCount} rounds)`
    : `Championship standings  ·  ${opts.roundsCount} rounds scored`;

  drawStandardCardHeader(ctx, W, marginX, {
    badgeText: opts.scopeLabel,
    title,
    subtitle,
    titleFontSize: 40,
  });

  if (isH2H) {
    const h2h = (opts.h2hRows ?? []).slice(0, 12);
    const startY = 172;
    const rowH = Math.min(68, Math.floor((H - startY - 84) / Math.max(1, h2h.length)));
    const innerW = W - marginX * 2;

    ctx.fillStyle = CANVAS_PALETTE.textMuted;
    ctx.font = '700 11px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillText('Team / Battle', marginX + 18, startY - 10);
    ctx.fillText('Points split', marginX + 410, startY - 10);
    const rq = 'Quali H2H';
    ctx.fillText(rq, marginX + innerW - 190 - ctx.measureText(rq).width, startY - 10);
    const rr = 'Race H2H';
    ctx.fillText(rr, marginX + innerW - 18 - ctx.measureText(rr).width, startY - 10);

    h2h.forEach((item, idx) => {
      const ry = startY + idx * rowH;
      const cardH = rowH - 8;
      drawRoundedRect(ctx, marginX, ry, innerW, cardH, 8);
      ctx.fillStyle = CANVAS_PALETTE.surface;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = item.teamColor || CANVAS_PALETTE.accentCyan;
      ctx.fillRect(marginX, ry + 8, 4, cardH - 16);

      const midY = ry + Math.round(cardH / 2);
      ctx.fillStyle = CANVAS_PALETTE.textPrimary;
      ctx.font = '700 15px "IBM Plex Sans", system-ui, -apple-system, Segoe UI, sans-serif';
      drawTruncatedText(ctx, item.team, marginX + 18, midY - 4, 370);

      ctx.fillStyle = CANVAS_PALETTE.textSecondary;
      ctx.font = '700 13px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText(`${item.driverA}  vs  ${item.driverB}`, marginX + 18, midY + 15);

      const totalPts = Math.max(1, item.ptsA + item.ptsB);
      const barX = marginX + 410;
      const barW = 300;
      const barY = midY - 4;
      const fracA = item.ptsA / totalPts;
      drawRoundedRect(ctx, barX, barY, barW, 8, 4);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fill();
      if (fracA > 0) {
        drawRoundedRect(ctx, barX, barY, Math.max(6, barW * fracA), 8, 4);
        ctx.fillStyle = item.teamColor || CANVAS_PALETTE.accentCyan;
        ctx.fill();
      }
      ctx.font = '700 12px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillStyle = CANVAS_PALETTE.textPrimary;
      ctx.fillText(`${item.driverA} ${item.ptsA}`, barX, barY - 7);
      const bStr = `${item.ptsB} ${item.driverB}`;
      ctx.fillStyle = CANVAS_PALETTE.textSecondary;
      ctx.fillText(bStr, barX + barW - ctx.measureText(bStr).width, barY - 7);

      ctx.font = '700 17px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillStyle = item.qualiA >= item.qualiB ? CANVAS_PALETTE.accentCyan : CANVAS_PALETTE.textPrimary;
      const qStr = `${item.qualiA}–${item.qualiB}`;
      ctx.fillText(qStr, marginX + innerW - 190 - ctx.measureText(qStr).width, midY + 6);

      ctx.fillStyle = item.raceA >= item.raceB ? CANVAS_PALETTE.accentGreen : CANVAS_PALETTE.textPrimary;
      const rStr = `${item.raceA}–${item.raceB}`;
      ctx.fillText(rStr, marginX + innerW - 18 - ctx.measureText(rStr).width, midY + 6);
    });

    drawStandardCardFooter(
      ctx,
      W,
      marginX,
      976,
      1006,
      'Model: ApexGrid Season Telemetry',
      'ApexGrid Archive',
    );
    return canvas;
  }

  const rows = (opts.rows ?? []).slice(0, 10);
  const leaderPts = rows[0]?.points ?? 0;
  const maxPts = Math.max(1, leaderPts);

  const leftW = 368;
  const pCardY = 172;
  const pCardH = 368;
  drawRoundedRect(ctx, marginX, pCardY, leftW, pCardH, 10);
  ctx.fillStyle = CANVAS_PALETTE.surface;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = CANVAS_PALETTE.textMuted;
  ctx.font = '700 11px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillText('Championship Top 3', marginX + 20, pCardY + 30);

  const top3 = rows.slice(0, 3);
  top3.forEach((r, idx) => {
    const isP1 = idx === 0;
    const ry = pCardY + 50 + idx * 102;
    drawRoundedRect(ctx, marginX + 16, ry, leftW - 32, 88, 8);
    ctx.fillStyle = isP1 ? CANVAS_PALETTE.surfaceGold : CANVAS_PALETTE.surfaceDeep;
    ctx.fill();
    ctx.strokeStyle = isP1 ? 'rgba(245, 183, 0, 0.65)' : 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = isP1 ? 1.5 : 1;
    ctx.stroke();

    ctx.fillStyle = getPodiumColor(r.rank);
    ctx.font = '700 18px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillText(`P${r.rank}`, marginX + 30, ry + 34);

    ctx.fillStyle = r.teamColor || CANVAS_PALETTE.accentCyan;
    ctx.fillRect(marginX + 68, ry + 16, 4, 34);

    const ptsStr = `${r.points}`;
    ctx.fillStyle = isP1 ? CANVAS_PALETTE.accentAmber : CANVAS_PALETTE.accentCyan;
    ctx.font = '700 24px "IBM Plex Mono", ui-monospace, monospace';
    const ptsW = ctx.measureText(ptsStr).width;
    const ptsX = marginX + leftW - 30 - ptsW;
    ctx.fillText(ptsStr, ptsX, ry + 38);

    ctx.fillStyle = CANVAS_PALETTE.textPrimary;
    ctx.font = '700 20px "IBM Plex Sans", system-ui, -apple-system, Segoe UI, sans-serif';
    const topLabel =
      opts.preset === 'wdc' && /^[A-Z]{2,4}$/i.test(r.label.trim())
        ? formatDriverName(r.label, 'full')
        : r.label;
    drawTruncatedText(ctx, topLabel, marginX + 82, ry + 36, Math.max(60, ptsX - (marginX + 82) - 10));

    if (r.subLabel) {
      ctx.fillStyle = CANVAS_PALETTE.textSecondary;
      ctx.font = '500 12px "IBM Plex Sans", system-ui, -apple-system, Segoe UI, sans-serif';
      drawTruncatedText(ctx, r.subLabel, marginX + 82, ry + 54, Math.max(60, ptsX - (marginX + 82) - 10));
    }

    ctx.fillStyle = CANVAS_PALETTE.textMuted;
    ctx.font = '600 11px "IBM Plex Mono", ui-monospace, monospace';
    const gapLabel = idx === 0 ? 'Leader' : `−${(leaderPts - r.points).toFixed(0)} pts`;
    ctx.fillText(gapLabel, marginX + leftW - 30 - ctx.measureText(gapLabel).width, ry + 54);

    ctx.fillStyle = CANVAS_PALETTE.textSecondary;
    ctx.font = '600 11px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillText(`${r.wins} W  ·  ${r.podiums} POD`, marginX + 30, ry + 75);
  });

  const tx = marginX + leftW + 22;
  const tw = W - marginX - tx;
  const headH = 32;
  const rowH = (pCardH - headH) / Math.max(1, rows.length);

  drawRoundedRect(ctx, tx, pCardY, tw, pCardH, 10);
  ctx.fillStyle = CANVAS_PALETTE.surface;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.save();
  drawRoundedRect(ctx, tx, pCardY, tw, pCardH, 10);
  ctx.clip();

  ctx.fillStyle = CANVAS_PALETTE.surfaceElevated;
  ctx.fillRect(tx, pCardY, tw, headH);
  ctx.fillStyle = CANVAS_PALETTE.textMuted;
  ctx.font = '700 11px "IBM Plex Mono", ui-monospace, monospace';
  const drawRight = (txt: string, rx: number, y: number) => {
    ctx.fillText(txt, rx - ctx.measureText(txt).width, y);
  };
  ctx.fillText('Pos', tx + 14, pCardY + 20);
  ctx.fillText(opts.preset === 'wdc' ? 'Driver' : 'Constructor', tx + 58, pCardY + 20);
  drawRight('Pts', tx + tw - 170, pCardY + 20);
  drawRight('Gap', tx + tw - 104, pCardY + 20);
  drawRight('W/P', tx + tw - 16, pCardY + 20);

  rows.forEach((r, idx) => {
    const ry = pCardY + headH + idx * rowH;
    const midY = ry + rowH / 2 + 4;
    if (idx % 2 === 1) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
      ctx.fillRect(tx, ry, tw, rowH);
    }

    ctx.fillStyle = r.rank <= 3 ? getPodiumColor(r.rank) : CANVAS_PALETTE.textSecondary;
    ctx.font = '700 13px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillText(`P${r.rank}`, tx + 14, midY);

    ctx.fillStyle = r.teamColor || CANVAS_PALETTE.accentCyan;
    ctx.fillRect(tx + 56, ry + rowH / 2 - 7, 3, 14);

    ctx.fillStyle = CANVAS_PALETTE.textPrimary;
    ctx.font = '700 13px "IBM Plex Sans", system-ui, -apple-system, Segoe UI, sans-serif';
    const rowLabel =
      opts.preset === 'wdc' && /^[A-Z]{2,4}$/i.test(r.label.trim())
        ? formatDriverName(r.label, 'full')
        : r.label;
    const barX = tx + 245;
    drawTruncatedText(ctx, rowLabel, tx + 66, midY, Math.max(80, barX - (tx + 66) - 10));

    const barW = Math.max(40, tw - 480);
    if (barW > 40) {
      drawRoundedRect(ctx, barX, ry + rowH / 2 - 3, barW, 5, 2.5);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.fill();
      drawRoundedRect(ctx, barX, ry + rowH / 2 - 3, Math.max(4, (r.points / maxPts) * barW), 5, 2.5);
      ctx.fillStyle = r.teamColor || CANVAS_PALETTE.accentCyan;
      ctx.fill();
    }

    ctx.fillStyle = CANVAS_PALETTE.textPrimary;
    ctx.font = '700 13px "IBM Plex Mono", ui-monospace, monospace';
    drawRight(`${r.points}`, tx + tw - 170, midY);

    ctx.fillStyle = idx === 0 ? CANVAS_PALETTE.accentAmber : CANVAS_PALETTE.textSecondary;
    ctx.font = '600 12px "IBM Plex Mono", ui-monospace, monospace';
    drawRight(idx === 0 ? '-' : `−${(leaderPts - r.points).toFixed(0)}`, tx + tw - 104, midY);

    ctx.fillStyle = CANVAS_PALETTE.accentGreen;
    ctx.font = '600 12px "IBM Plex Mono", ui-monospace, monospace';
    drawRight(`${r.wins}/${r.podiums}`, tx + tw - 16, midY);
  });

  ctx.restore();

  drawStandardCardFooter(
    ctx,
    W,
    marginX,
    568,
    598,
    `ApexGrid ${opts.preset.toUpperCase()} Standings`,
    `${opts.scopeLabel} · ${opts.roundsCount} rounds`,
  );
  return canvas;
}

export function downloadStandingsCardPng(opts: StandingsExportOptions): void {
  void ensureCanvasFontsReady().then(() => {
    downloadCanvasAsPng(
      renderStandingsCardCanvas(opts),
      `apexgrid-${opts.year}-standings-${opts.preset}.png`,
    );
  });
}

export async function copyStandingsCardPng(opts: StandingsExportOptions): Promise<boolean> {
  await ensureCanvasFontsReady();
  return copyCanvasAsPng(renderStandingsCardCanvas(opts));
}
