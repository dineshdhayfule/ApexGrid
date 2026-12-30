import { getPodiumColor, isClassifiedStatus } from './format';

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value == null) return '';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function rowsToCsv(
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>,
): string {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return lines.join('\n');
}

export function downloadCsvFile(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) {
    console.warn('[ApexGrid] navigator.clipboard.writeText failed, falling back to execCommand:', err);
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch (err) {
    console.warn('[ApexGrid] Fallback clipboard copy failed:', err);
    return false;
  }
}

function safeFixed(val: number | null | undefined, digits = 1): string {
  return val != null && Number.isFinite(val) ? val.toFixed(digits) : '0.0';
}

function safeExpFinish(val: number | null | undefined): string {
  return val != null && Number.isFinite(val) ? `P${val.toFixed(1)}` : '—';
}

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

const DRIVER_FULL_NAMES: Record<string, string> = {
  ALB: 'Alexander Albon',
  ALO: 'Fernando Alonso',
  ANT: 'Andrea Kimi Antonelli',
  BEA: 'Oliver Bearman',
  BOR: 'Gabriel Bortoleto',
  BOT: 'Valtteri Bottas',
  COL: 'Franco Colapinto',
  DEV: 'Nyck de Vries',
  DOO: 'Jack Doohan',
  GAS: 'Pierre Gasly',
  HAD: 'Isack Hadjar',
  HAM: 'Lewis Hamilton',
  HIR: 'Ryo Hirakawa',
  HUL: 'Nico Hulkenberg',
  LAW: 'Liam Lawson',
  LEC: 'Charles Leclerc',
  LIN: 'Arvid Lindblad',
  MAG: 'Kevin Magnussen',
  NOR: 'Lando Norris',
  OCO: 'Esteban Ocon',
  PER: 'Sergio Perez',
  PIA: 'Oscar Piastri',
  RIC: 'Daniel Ricciardo',
  RUS: 'George Russell',
  SAI: 'Carlos Sainz',
  SAR: 'Logan Sargeant',
  STR: 'Lance Stroll',
  TSU: 'Yuki Tsunoda',
  VER: 'Max Verstappen',
  ZHO: 'Guanyu Zhou',
};

function getDriverFullName(abbr: string, provided?: string): string {
  const clean = provided?.trim();
  if (clean) return clean;
  return DRIVER_FULL_NAMES[abbr.trim().toUpperCase()] ?? '';
}

function formatWeightsSuffix(weights: Record<string, number> | null | undefined, modelLabel: string): string {
  if (!weights || /\d+\/\d+\/\d+/.test(modelLabel) || /%/.test(modelLabel)) return '';
  const rf = weights.rf;
  const xgb = weights.xgb;
  const ridge = weights.ridge;
  if (rf == null && xgb == null && ridge == null) return '';
  const parts = [
    Math.round((rf ?? 0) * (Math.max(rf ?? 0, xgb ?? 0, ridge ?? 0) <= 1 ? 100 : 1)),
    Math.round((xgb ?? 0) * (Math.max(rf ?? 0, xgb ?? 0, ridge ?? 0) <= 1 ? 100 : 1)),
    Math.round((ridge ?? 0) * (Math.max(rf ?? 0, xgb ?? 0, ridge ?? 0) <= 1 ? 100 : 1)),
  ];
  return ` (${parts.join('/')})`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawApexGridMark(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Outer FIA Red racing line
  ctx.fillStyle = '#e10600';
  ctx.beginPath();
  ctx.moveTo(2, 21);
  ctx.lineTo(13.2, 5.4);
  ctx.quadraticCurveTo(14.9, 3, 17.9, 3);
  ctx.lineTo(52.4, 3);
  ctx.lineTo(49.2, 7.5);
  ctx.lineTo(19.4, 7.5);
  ctx.lineTo(9.7, 21);
  ctx.closePath();
  ctx.fill();

  // Inner FIA Red apex line
  ctx.beginPath();
  ctx.moveTo(13.5, 21);
  ctx.lineTo(19.8, 12.2);
  ctx.quadraticCurveTo(21.1, 10.5, 23.3, 10.5);
  ctx.lineTo(46.8, 10.5);
  ctx.lineTo(43.9, 14.5);
  ctx.lineTo(25.2, 14.5);
  ctx.lineTo(20.5, 21);
  ctx.closePath();
  ctx.fill();

  // Tight-channel white finish slash
  ctx.fillStyle = '#f5f5f5';
  ctx.beginPath();
  ctx.moveTo(41.8, 21);
  ctx.lineTo(54.7, 3);
  ctx.lineTo(61.1, 3);
  ctx.lineTo(48.2, 21);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawStatBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  pctVal: number,
  color: string,
) {
  const h = 5;
  const fillW = Math.max(0, Math.min(100, pctVal)) / 100 * w;
  drawRoundedRect(ctx, x, y, w, h, 2.5);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.11)';
  ctx.fill();
  if (fillW > 0.5) {
    drawRoundedRect(ctx, x, y, Math.max(4, fillW), h, 2.5);
    ctx.fillStyle = color;
    ctx.fill();
  }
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

function drawCanvasBackdrop(ctx: CanvasRenderingContext2D, W: number, H: number) {
  // AMOLED background
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, W, H);

  // Subtle dark telemetry grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.032)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, H);
    ctx.stroke();
  }
  for (let y = 0; y <= H; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(W, y + 0.5);
    ctx.stroke();
  }

  // Top FIA Red accent bar
  ctx.fillStyle = '#e10600';
  ctx.fillRect(0, 0, W, 5);
}

function drawCanvasHeader(
  ctx: CanvasRenderingContext2D,
  W: number,
  marginX: number,
  opts: PredictionExportOptions,
  subtitle: string,
  compact = false,
) {
  const brandY = compact ? 24 : 30;
  drawApexGridMark(ctx, marginX, brandY, compact ? 0.8 : 0.9);
  ctx.fillStyle = '#f5f5f5';
  ctx.font = compact
    ? '700 18px system-ui, -apple-system, Segoe UI, sans-serif'
    : '700 21px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText('APEXGRID', marginX + (compact ? 58 : 64), brandY + (compact ? 17 : 19));

  const stageText = opts.stageLabel.toUpperCase();
  ctx.font = '700 14px ui-monospace, Consolas, monospace';
  const badgeW = ctx.measureText(stageText).width + 30;
  const badgeX = W - marginX - badgeW;
  drawRoundedRect(ctx, badgeX, brandY - 3, badgeW, 32, 6);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.10)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.50)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#38bdf8';
  ctx.fillText(stageText, badgeX + 15, brandY + 18);

  const titleY = compact ? 92 : 118;
  ctx.fillStyle = '#f5f5f5';
  ctx.font = compact
    ? '800 36px system-ui, -apple-system, Segoe UI, sans-serif'
    : '800 44px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(`${opts.displayName} ${opts.year}`, marginX, titleY);

  ctx.fillStyle = '#b3b3bc';
  ctx.font = '600 14px ui-monospace, Consolas, monospace';
  ctx.fillText(subtitle, marginX, titleY + (compact ? 26 : 30));
}

function drawCanvasFooter(
  ctx: CanvasRenderingContext2D,
  W: number,
  marginX: number,
  ruleY: number,
  textY: number,
  opts: PredictionExportOptions,
) {
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(marginX, ruleY);
  ctx.lineTo(W - marginX, ruleY);
  ctx.stroke();

  ctx.fillStyle = '#b3b3bc';
  ctx.font = '500 14px ui-monospace, Consolas, monospace';
  const baseModel = opts.modelLabel || 'Auto Walk-Forward';
  const weightsSuffix = formatWeightsSuffix(opts.weights, baseModel);
  ctx.fillText(`MODEL: ${baseModel}${weightsSuffix}`, marginX, textY);

  const rightMeta = opts.nSimulations
    ? opts.nSimulationsEstimated
      ? `~${opts.nSimulations.toLocaleString()} MONTE CARLO DRAWS (EST.)`
      : `${opts.nSimulations.toLocaleString()} MONTE CARLO DRAWS`
    : 'APEXGRID ARCHIVE';
  ctx.fillText(rightMeta, W - marginX - ctx.measureText(rightMeta).width, textY);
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

    // Card background + outer amber bloom on P1
    ctx.save();
    drawRoundedRect(ctx, cx, cy, cardW, ch, 10);
    if (isP1) {
      ctx.shadowColor = 'rgba(245, 183, 0, 0.24)';
      ctx.shadowBlur = 22;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;

      const grad = ctx.createLinearGradient(cx, cy, cx, cy + ch);
      grad.addColorStop(0, '#12110c');
      grad.addColorStop(0.28, '#0a0a0c');
      grad.addColorStop(1, '#050506');
      ctx.fillStyle = grad;
    } else {
      const grad = ctx.createLinearGradient(cx, cy, cx, cy + ch);
      grad.addColorStop(0, '#111114');
      grad.addColorStop(1, '#050506');
      ctx.fillStyle = grad;
    }
    ctx.fill();

    // Reset shadow before drawing border so the stroke stays razor-sharp
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.strokeStyle = isP1 ? 'rgba(245, 183, 0, 0.78)' : 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = isP1 ? 1.5 : 1;
    ctx.stroke();
    ctx.restore();

    // Top pedestal accent bar (slightly thicker gold cap on P1)
    ctx.save();
    drawRoundedRect(ctx, cx, cy, cardW, ch, 10);
    ctx.clip();
    ctx.fillStyle = accent;
    ctx.fillRect(cx, cy, cardW, isP1 ? 6 : 4);
    ctx.restore();

    const padX = compact ? 18 : 22;
    const innerW = cardW - padX * 2;

    if (compact) {
      const expY = bottomY - 14;
      const winY = bottomY - 46;
      const divY = winY - 24;
      const teamY = divY - 14;
      const nameY = teamY - 20;
      const codeY = nameY - 52;

      ctx.fillStyle = accent;
      ctx.font = '700 16px ui-monospace, Consolas, monospace';
      ctx.fillText(`P${d.pos}`, cx + padX, isP1 ? cy + 28 : cy + 24);

      ctx.fillStyle = d.teamColor || '#38bdf8';
      ctx.fillRect(cx + padX, codeY, 4, 34);
      ctx.fillStyle = '#f5f5f5';
      ctx.font = '800 38px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText(d.abbr, cx + padX + 13, codeY + 30);

      const fullName = getDriverFullName(d.abbr, d.fullName);
      if (fullName) {
        ctx.fillStyle = '#f5f5f5';
        ctx.font = '500 15px system-ui, -apple-system, Segoe UI, sans-serif';
        ctx.fillText(fullName.slice(0, 26), cx + padX, nameY);
      }

      ctx.fillStyle = d.teamColor || '#38bdf8';
      ctx.fillRect(cx + padX, teamY - 10, 3, 12);
      ctx.fillStyle = '#b3b3bc';
      ctx.font = '500 13px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText((d.team ?? '').slice(0, 26), cx + padX + 9, teamY);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx + padX, divY);
      ctx.lineTo(cx + cardW - padX, divY);
      ctx.stroke();

      ctx.fillStyle = '#b3b3bc';
      ctx.font = '600 11px ui-monospace, Consolas, monospace';
      ctx.fillText('WIN %', cx + padX, winY);
      const winStr = `${safeFixed(d.winPct, 1)}%`;
      ctx.fillStyle = '#38bdf8';
      ctx.font = '700 17px ui-monospace, Consolas, monospace';
      ctx.fillText(winStr, cx + cardW - padX - ctx.measureText(winStr).width, winY);
      drawStatBar(ctx, cx + padX, winY + 7, innerW, Number.isFinite(d.winPct) ? d.winPct : 0, '#38bdf8');

      ctx.fillStyle = '#b3b3bc';
      ctx.font = '600 11px ui-monospace, Consolas, monospace';
      ctx.fillText('PODIUM %  /  EXP', cx + padX, expY);
      const expStr = `${safeFixed(d.podPct, 1)}% · ${safeExpFinish(d.expFinish)}`;
      ctx.fillStyle = '#22c55e';
      ctx.font = '700 15px ui-monospace, Consolas, monospace';
      ctx.fillText(expStr, cx + cardW - padX - ctx.measureText(expStr).width, expY);
    } else {
      const expY = bottomY - 18;
      const podY = bottomY - 52;
      const winY = bottomY - 94;
      const divY = winY - 30;
      const teamY = divY - 16;
      const nameY = teamY - 22;
      const codeY = nameY - 64;

      ctx.fillStyle = accent;
      ctx.font = '700 18px ui-monospace, Consolas, monospace';
      ctx.fillText(`P${d.pos}`, cx + padX, isP1 ? cy + 32 : cy + 28);

      ctx.fillStyle = d.teamColor || '#38bdf8';
      ctx.fillRect(cx + padX, codeY, 5, 42);

      ctx.fillStyle = '#f5f5f5';
      ctx.font = '800 46px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText(d.abbr, cx + padX + 15, codeY + 37);

      const fullName = getDriverFullName(d.abbr, d.fullName);
      if (fullName) {
        ctx.fillStyle = '#f5f5f5';
        ctx.font = '500 17px system-ui, -apple-system, Segoe UI, sans-serif';
        ctx.fillText(fullName.slice(0, 26), cx + padX, nameY);
      }

      ctx.fillStyle = d.teamColor || '#38bdf8';
      ctx.fillRect(cx + padX, teamY - 11, 3, 13);
      ctx.fillStyle = '#b3b3bc';
      ctx.font = '500 14px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText((d.team ?? '').slice(0, 26), cx + padX + 10, teamY);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx + padX, divY);
      ctx.lineTo(cx + cardW - padX, divY);
      ctx.stroke();

      ctx.fillStyle = '#b3b3bc';
      ctx.font = '600 12px ui-monospace, Consolas, monospace';
      ctx.fillText('WIN %', cx + padX, winY);
      const winStr = `${safeFixed(d.winPct, 1)}%`;
      ctx.fillStyle = '#38bdf8';
      ctx.font = '700 20px ui-monospace, Consolas, monospace';
      ctx.fillText(winStr, cx + cardW - padX - ctx.measureText(winStr).width, winY);
      drawStatBar(ctx, cx + padX, winY + 8, innerW, Number.isFinite(d.winPct) ? d.winPct : 0, '#38bdf8');

      ctx.fillStyle = '#b3b3bc';
      ctx.font = '600 12px ui-monospace, Consolas, monospace';
      ctx.fillText('PODIUM %', cx + padX, podY);
      const podStr = `${safeFixed(d.podPct, 1)}%`;
      ctx.fillStyle = '#22c55e';
      ctx.font = '700 20px ui-monospace, Consolas, monospace';
      ctx.fillText(podStr, cx + cardW - padX - ctx.measureText(podStr).width, podY);
      drawStatBar(ctx, cx + padX, podY + 8, innerW, Number.isFinite(d.podPct) ? d.podPct : 0, '#22c55e');

      ctx.fillStyle = '#b3b3bc';
      ctx.font = '600 12px ui-monospace, Consolas, monospace';
      ctx.fillText('EXP FINISH', cx + padX, expY);
      const expStr = safeExpFinish(d.expFinish);
      ctx.fillStyle = '#f5f5f5';
      ctx.font = '700 20px ui-monospace, Consolas, monospace';
      ctx.fillText(expStr, cx + cardW - padX - ctx.measureText(expStr).width, expY);
    }
  }
}

function isDriverClassified(status: string | null | undefined, pos: number | null | undefined): boolean {
  if (!status) return pos != null;
  return isClassifiedStatus(status);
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
  // Total = 1080px with or without actuals column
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

  // Table container header
  const headH = 34;
  drawRoundedRect(ctx, marginX, topY, tableW, headH + rows.length * rowH, 10);
  ctx.fillStyle = '#0a0a0c';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.save();
  drawRoundedRect(ctx, marginX, topY, tableW, headH + rows.length * rowH, 10);
  ctx.clip();

  ctx.fillStyle = '#111114';
  ctx.fillRect(marginX, topY, tableW, headH);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.beginPath();
  ctx.moveTo(marginX, topY + headH);
  ctx.lineTo(marginX + tableW, topY + headH);
  ctx.stroke();

  const drawRight = (txt: string, rightX: number, y: number) => {
    ctx.fillText(txt, rightX - ctx.measureText(txt).width, y);
  };

  ctx.fillStyle = '#8a8a93';
  ctx.font = '700 11px ui-monospace, Consolas, monospace';
  const hy = topY + 21;
  ctx.fillText('PRED', xPred + 14, hy);
  ctx.fillText('DRIVER / TEAM', xDriver + 8, hy);
  drawRight('GRID / Δ', xGrid + cols.grid - 10, hy);
  drawRight('EXP', xExp + cols.exp - 10, hy);
  drawRight('WIN %', xWin + cols.win - 12, hy);
  drawRight('POD %', xPod + cols.pod - 10, hy);
  drawRight('PTS %', xPts + cols.pts - 10, hy);
  drawRight('DNF %', xDnf + cols.dnf - 10, hy);
  if (includeActuals) {
    drawRight('ACT / ERR', xAct + cols.act - 14, hy);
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

    // Pred
    ctx.fillStyle = r.pos <= 3 ? getPodiumColor(r.pos) : '#f5f5f5';
    ctx.font = '700 14px ui-monospace, Consolas, monospace';
    ctx.fillText(`P${r.pos}`, xPred + 14, textY);

    // Driver + team
    ctx.fillStyle = r.teamColor || '#38bdf8';
    ctx.fillRect(xDriver + 8, ry + Math.round((rowH - 18) / 2), 4, 18);
    ctx.fillStyle = '#f5f5f5';
    ctx.font = '700 14px ui-monospace, Consolas, monospace';
    ctx.fillText(r.abbr, xDriver + 20, textY);

    ctx.fillStyle = '#b3b3bc';
    ctx.font = '500 13px system-ui, -apple-system, Segoe UI, sans-serif';
    const maxTeamChars = includeActuals ? 19 : 30;
    ctx.fillText((r.team ?? '').slice(0, maxTeamChars), xDriver + 62, textY);

    // Grid / Δ
    const gridLabel = r.isPitLaneStart ? 'PL' : r.grid != null ? `P${r.grid}` : '—';
    const deltaVal = r.delta ?? (r.grid != null ? r.grid - r.pos : null);
    const deltaStr = deltaVal != null ? (deltaVal > 0 ? `+${deltaVal}` : `${deltaVal}`) : '';
    ctx.font = '600 13px ui-monospace, Consolas, monospace';
    const rightGridX = xGrid + cols.grid - 10;
    if (deltaVal !== null && deltaStr) {
      ctx.fillStyle = deltaVal > 0 ? '#22c55e' : deltaVal < 0 ? '#ff4d48' : '#8a8a93';
      const dw = ctx.measureText(deltaStr).width;
      ctx.fillText(deltaStr, rightGridX - dw, textY);
      ctx.fillStyle = '#b3b3bc';
      drawRight(`${gridLabel} `, rightGridX - dw - 3, textY);
    } else {
      ctx.fillStyle = '#b3b3bc';
      drawRight(gridLabel, rightGridX, textY);
    }

    // Exp
    ctx.fillStyle = '#f5f5f5';
    ctx.font = '600 13px ui-monospace, Consolas, monospace';
    drawRight(r.expFinish != null && Number.isFinite(r.expFinish) ? r.expFinish.toFixed(1) : '—', xExp + cols.exp - 10, textY);

    // Win% horizontal team-colored progress bar + %
    const winPct = Number.isFinite(r.winPct) ? r.winPct : 0;
    const winLabel = `${safeFixed(winPct, 1)}%`;
    ctx.font = '700 13px ui-monospace, Consolas, monospace';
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
      ctx.fillStyle = r.teamColor || '#38bdf8';
      ctx.fill();
    }
    ctx.fillStyle = winPct >= 10 ? '#38bdf8' : winPct < 0.5 ? '#8a8a93' : '#d4d4d8';
    drawRight(winLabel, xWin + cols.win - 12, textY);

    // Pod%
    const podPct = r.podPct != null && Number.isFinite(r.podPct) ? r.podPct : 0;
    ctx.fillStyle = podPct < 0.5 ? '#8a8a93' : '#22c55e';
    ctx.font = '600 13px ui-monospace, Consolas, monospace';
    drawRight(`${safeFixed(podPct, 1)}%`, xPod + cols.pod - 10, textY);

    // Pts%
    const ptsPct = r.ptsPct != null && Number.isFinite(r.ptsPct) ? r.ptsPct : 0;
    ctx.fillStyle = ptsPct >= 50 ? '#f5b700' : ptsPct < 0.5 ? '#8a8a93' : '#d4d4d8';
    drawRight(`${safeFixed(ptsPct, 1)}%`, xPts + cols.pts - 10, textY);

    // DNF%
    const dnfPct = r.dnfPct != null && Number.isFinite(r.dnfPct) ? r.dnfPct : 0;
    ctx.fillStyle = dnfPct >= 20 ? '#ff4d48' : dnfPct < 0.5 ? '#8a8a93' : '#b3b3bc';
    drawRight(`${safeFixed(dnfPct, 1)}%`, xDnf + cols.dnf - 10, textY);

    // Act / Err
    if (includeActuals) {
      const classified = isDriverClassified(r.actualStatus, r.actualPos);
      const actLabel =
        r.actualPos == null && !r.actualStatus
          ? '—'
          : !classified
            ? /dns|did not start/i.test(r.actualStatus ?? '')
              ? 'DNS'
              : 'DNF'
            : r.actualPos != null
              ? `P${r.actualPos}`
              : '—';
      const rightActX = xAct + cols.act - 14;
      if (classified && r.actualPos != null) {
        const err = r.pos - r.actualPos;
        const errStr = err === 0 ? '±0' : err > 0 ? `+${err}` : `${err}`;
        ctx.fillStyle = Math.abs(err) <= 1 ? '#22c55e' : Math.abs(err) === 2 ? '#b3b3bc' : '#f5b700';
        const ew = ctx.measureText(errStr).width;
        ctx.font = '700 12px ui-monospace, Consolas, monospace';
        ctx.fillText(errStr, rightActX - ew, textY);
        ctx.fillStyle = r.actualPos <= 3 ? getPodiumColor(r.actualPos) : '#f5f5f5';
        ctx.font = '700 13px ui-monospace, Consolas, monospace';
        drawRight(`${actLabel} `, rightActX - ew - 4, textY);
      } else {
        ctx.fillStyle = actLabel === '—' ? '#8a8a93' : '#ff4d48';
        ctx.font = '700 13px ui-monospace, Consolas, monospace';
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

  if (preset === 'podium') {
    drawCanvasHeader(ctx, W, marginX, opts, 'PREDICTED PODIUM  ·  MONTE CARLO FORECAST', false);
    drawSteppedPodium(ctx, W, marginX, opts.drivers, 540, 276, 298, false);
    drawCanvasFooter(ctx, W, marginX, 568, 598, opts);
    return canvas;
  }

  if (preset === 'top10') {
    drawCanvasHeader(ctx, W, marginX, opts, 'PODIUM & TOP 10 FORECAST  ·  MONTE CARLO SIMULATION', true);
    drawSteppedPodium(ctx, W, marginX, opts.drivers, 418, 214, 236, true);
    const top10 = [...opts.drivers].sort((a, b) => a.pos - b.pos).slice(0, 10);
    drawClassificationTable(ctx, marginX, 444, 48, top10, Boolean(opts.includeActuals));
    drawCanvasFooter(ctx, W, marginX, 982, 1012, opts);
    return canvas;
  }

  // 'full' (1200 × 1320)
  drawCanvasHeader(ctx, W, marginX, opts, 'FULL GRID CLASSIFICATION  ·  MONTE CARLO SIMULATION', true);
  const fullRows = [...opts.drivers].sort((a, b) => a.pos - b.pos).slice(0, 24);
  const rowH = fullRows.length > 20 ? 44 : 46;
  drawClassificationTable(ctx, marginX, 148, rowH, fullRows, Boolean(opts.includeActuals));
  drawCanvasFooter(ctx, W, marginX, 1258, 1290, opts);
  return canvas;
}

function filenameForPreset(opts: PredictionExportOptions): string {
  const slug = opts.trackKey.replace(/[^a-z0-9_-]/gi, '_').toLowerCase();
  const suffix =
    opts.preset === 'top10' ? 'top10' : opts.preset === 'full' ? 'grid' : 'podium';
  return `apexgrid-${opts.year}-${slug}-${suffix}.png`;
}

function triggerAnchorDownload(href: string, filename: string): void {
  const link = document.createElement('a');
  link.download = filename;
  link.href = href;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function downloadCanvasAsPng(canvas: HTMLCanvasElement, filename: string): void {
  const fallbackToDataUrl = () => {
    try {
      triggerAnchorDownload(canvas.toDataURL('image/png'), filename);
    } catch (err) {
      console.warn('[ApexGrid] Canvas PNG download failed:', err);
    }
  };
  if (typeof canvas.toBlob === 'function') {
    try {
      canvas.toBlob((blob) => {
        if (!blob) {
          fallbackToDataUrl();
          return;
        }
        const url = URL.createObjectURL(blob);
        triggerAnchorDownload(url, filename);
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, 'image/png');
      return;
    } catch (err) {
      console.warn('[ApexGrid] canvas.toBlob failed, falling back to toDataURL:', err);
    }
  }
  fallbackToDataUrl();
}

async function copyCanvasAsPng(canvas: HTMLCanvasElement): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard ||
    typeof navigator.clipboard.write !== 'function' ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false;
  }
  let blob: Blob | null = null;
  try {
    blob = await new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob(resolve, 'image/png');
      } catch (err) {
        console.warn('[ApexGrid] canvas.toBlob failed during clipboard copy:', err);
        resolve(null);
      }
    });
  } catch (err) {
    console.warn('[ApexGrid] Failed to create PNG blob:', err);
    blob = null;
  }
  if (!blob) return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch (err) {
    console.warn('[ApexGrid] navigator.clipboard.write failed for PNG:', err);
    return false;
  }
}

export function downloadPredictionCardPng(opts: PredictionExportOptions): void {
  downloadCanvasAsPng(renderPredictionCardCanvas(opts), filenameForPreset(opts));
}

export function copyPredictionCardPng(opts: PredictionExportOptions): Promise<boolean> {
  return copyCanvasAsPng(renderPredictionCardCanvas(opts));
}

// ---------- Evaluation Tab PNG Exports ----------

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

  // Header
  drawApexGridMark(ctx, marginX, 30, 0.9);
  ctx.fillStyle = '#f5f5f5';
  ctx.font = '700 21px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText('APEXGRID', marginX + 64, 49);

  const badgeText = `${opts.evaluatedRounds}/${opts.totalRounds} ROUNDS EVALUATED`;
  ctx.font = '700 13px ui-monospace, Consolas, monospace';
  const badgeW = ctx.measureText(badgeText).width + 28;
  const badgeX = W - marginX - badgeW;
  drawRoundedRect(ctx, badgeX, 27, badgeW, 32, 6);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.10)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.50)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#38bdf8';
  ctx.fillText(badgeText, badgeX + 14, 48);

  ctx.fillStyle = '#f5f5f5';
  ctx.font = '800 42px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(`${opts.year} Season Model Evaluation`, marginX, 118);

  ctx.fillStyle = '#b3b3bc';
  ctx.font = '600 14px ui-monospace, Consolas, monospace';
  ctx.fillText('WALK-FORWARD TOURNAMENT BENCHMARK  ·  POST-RACE SCORECARD', marginX, 146);

  // 6 KPI Cards (3x2 grid)
  const kpis: Array<{ label: string; value: string; sub: string; color: string }> = [
    {
      label: 'WINNER HITS',
      value: `${opts.winnerHits}/${opts.evaluatedRounds}`,
      sub: opts.evaluatedRounds > 0 ? `${Math.round((opts.winnerHits / opts.evaluatedRounds) * 100)}% exact P1` : '—',
      color: '#f5b700',
    },
    {
      label: 'WINNER ON PODIUM',
      value: `${opts.winnerInPodiumHits}/${opts.evaluatedRounds}`,
      sub: opts.evaluatedRounds > 0 ? `${Math.round((opts.winnerInPodiumHits / opts.evaluatedRounds) * 100)}% in pred top-3` : '—',
      color: '#22c55e',
    },
    {
      label: 'AVG MAE (EXP)',
      value: opts.avgMae != null ? opts.avgMae.toFixed(2) : '—',
      sub: 'positions (lower is better)',
      color: '#38bdf8',
    },
    {
      label: 'AVG SPEARMAN',
      value: opts.avgSpearman != null ? opts.avgSpearman.toFixed(3) : '—',
      sub: 'rank correlation',
      color: '#38bdf8',
    },
    {
      label: 'TOP-10 OVERLAP',
      value: opts.avgTop10Overlap != null ? `${opts.avgTop10Overlap.toFixed(1)}/10` : '—',
      sub: 'avg points finishers hit',
      color: '#f5f5f5',
    },
    {
      label: 'DNF ACCURACY',
      value: opts.avgDnfAccuracy != null ? `${opts.avgDnfAccuracy.toFixed(1)}%` : '—',
      sub: 'retirement classification',
      color: '#22c55e',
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
    ctx.fillStyle = '#0a0a0c';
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

    ctx.fillStyle = '#8a8a93';
    ctx.font = '700 11px ui-monospace, Consolas, monospace';
    ctx.fillText(k.label, kx + 20, ky + 30);

    ctx.fillStyle = k.color;
    ctx.font = '800 36px ui-monospace, Consolas, monospace';
    ctx.fillText(k.value, kx + 20, ky + 76);

    ctx.fillStyle = '#8a8a93';
    ctx.font = '500 12px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(k.sub, kx + 20, ky + 100);
  });

  // Round-by-Round Hit/Miss Strip
  const stripY = 456;
  ctx.fillStyle = '#8a8a93';
  ctx.font = '700 11px ui-monospace, Consolas, monospace';
  ctx.fillText('ROUND-BY-ROUND OUTCOME', marginX, stripY - 12);

  // Mini legend on right
  const legendItems: Array<{ label: string; color: string }> = [
    { label: 'WINNER HIT', color: '#f5b700' },
    { label: 'PODIUM HIT', color: '#22c55e' },
    { label: 'MISS', color: '#7c7c8a' },
  ];
  let lx = W - marginX;
  for (let i = legendItems.length - 1; i >= 0; i -= 1) {
    const it = legendItems[i];
    ctx.font = '600 10px ui-monospace, Consolas, monospace';
    const tw = ctx.measureText(it.label).width;
    lx -= tw;
    ctx.fillStyle = '#8a8a93';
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
        ? '#f5b700'
        : r.outcome === 'podium'
          ? '#22c55e'
          : 'rgba(255, 255, 255, 0.12)';
    drawRoundedRect(ctx, cx, stripY, chipW, chipH, 5);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = r.outcome === 'winner' ? '#f5b700' : r.outcome === 'podium' ? '#22c55e' : '#b3b3bc';
    ctx.font = '700 10px ui-monospace, Consolas, monospace';
    const cw = ctx.measureText(r.code).width;
    ctx.fillText(r.code, cx + (chipW - cw) / 2, stripY + 24);

    ctx.fillStyle = '#8a8a93';
    ctx.font = '600 9px ui-monospace, Consolas, monospace';
    const rn = `R${idx + 1}`;
    const rnw = ctx.measureText(rn).width;
    ctx.fillText(rn, cx + (chipW - rnw) / 2, stripY + 42);
  });

  // Footer
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.beginPath();
  ctx.moveTo(marginX, 568);
  ctx.lineTo(W - marginX, 568);
  ctx.stroke();

  ctx.fillStyle = '#b3b3bc';
  ctx.font = '500 14px ui-monospace, Consolas, monospace';
  ctx.fillText(`MODEL: ${opts.modelLabel || 'Auto Walk-Forward'}`, marginX, 598);
  const rightTxt = 'APEXGRID EVALUATION ARCHIVE';
  ctx.fillText(rightTxt, W - marginX - ctx.measureText(rightTxt).width, 598);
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

  // Header
  drawApexGridMark(ctx, marginX, 30, 0.9);
  ctx.fillStyle = '#f5f5f5';
  ctx.font = '700 21px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText('APEXGRID', marginX + 64, 49);

  const badgeText = 'ROUND EVALUATION';
  ctx.font = '700 13px ui-monospace, Consolas, monospace';
  const badgeW = ctx.measureText(badgeText).width + 28;
  const badgeX = W - marginX - badgeW;
  drawRoundedRect(ctx, badgeX, 27, badgeW, 32, 6);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.10)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.50)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#38bdf8';
  ctx.fillText(badgeText, badgeX + 14, 48);

  const roundPrefix = opts.roundNum != null ? `R${String(opts.roundNum).padStart(2, '0')} · ` : '';
  ctx.fillStyle = '#f5f5f5';
  ctx.font = '800 42px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(`${roundPrefix}${opts.displayName} ${opts.year}`, marginX, 118);

  ctx.fillStyle = '#b3b3bc';
  ctx.font = '600 14px ui-monospace, Consolas, monospace';
  ctx.fillText('PREDICTED VS. ACTUAL PODIUM  ·  POST-RACE ACCURACY', marginX, 146);

  // Left/Center Podium Comparison Columns (Pred vs Actual)
  const colW = 342;
  const colGap = 24;
  const startY = 186;
  const cardH = 334;
  const drawPodCol = (title: string, entries: EvalPodiumEntry[], x: number, accentBar: string) => {
    drawRoundedRect(ctx, x, startY, colW, cardH, 10);
    ctx.fillStyle = '#0a0a0c';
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

    ctx.fillStyle = '#8a8a93';
    ctx.font = '700 12px ui-monospace, Consolas, monospace';
    ctx.fillText(title, x + 22, startY + 34);

    entries.slice(0, 3).forEach((entry, idx) => {
      const ry = startY + 58 + idx * 86;
      drawRoundedRect(ctx, x + 18, ry, colW - 36, 72, 8);
      ctx.fillStyle = '#050506';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = getPodiumColor(entry.pos);
      ctx.font = '800 20px ui-monospace, Consolas, monospace';
      ctx.fillText(`P${entry.pos}`, x + 34, ry + 43);

      ctx.fillStyle = entry.teamColor || '#38bdf8';
      ctx.fillRect(x + 76, ry + 18, 4, 36);

      ctx.fillStyle = '#f5f5f5';
      ctx.font = '800 28px ui-monospace, Consolas, monospace';
      ctx.fillText(entry.abbr, x + 92, ry + 46);

      if (entry.badge) {
        const isExact = entry.badge === 'EXACT';
        const isPod = entry.badge === 'PODIUM';
        const bCol = isExact ? '#f5b700' : isPod ? '#22c55e' : '#b3b3bc';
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

  drawPodCol('PREDICTED PODIUM', opts.predictedTop3, marginX, '#38bdf8');
  drawPodCol('ACTUAL PODIUM', opts.actualTop3, marginX + colW + colGap, '#22c55e');

  // Right KPI Column
  const kx = marginX + (colW + colGap) * 2;
  const kw = W - marginX - kx;
  const rightKpis: Array<{ label: string; value: string; color: string }> = [
    { label: 'MAE (EXPECTED)', value: opts.mae != null ? opts.mae.toFixed(2) : '—', color: '#38bdf8' },
    { label: 'SPEARMAN R', value: opts.spearman != null ? opts.spearman.toFixed(3) : '—', color: '#38bdf8' },
    { label: 'TOP-10 OVERLAP', value: opts.top10Hits != null ? `${opts.top10Hits}/10` : '—', color: '#f5b700' },
    { label: 'DNF ACCURACY', value: opts.dnfAccuracy != null ? `${opts.dnfAccuracy.toFixed(1)}%` : '—', color: '#22c55e' },
  ];
  const kh = (cardH - 12 * 3) / 4;
  rightKpis.forEach((k, i) => {
    const ky = startY + i * (kh + 12);
    drawRoundedRect(ctx, kx, ky, kw, kh, 8);
    ctx.fillStyle = '#0a0a0c';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#8a8a93';
    ctx.font = '700 11px ui-monospace, Consolas, monospace';
    ctx.fillText(k.label, kx + 18, ky + 27);

    ctx.fillStyle = k.color;
    ctx.font = '800 28px ui-monospace, Consolas, monospace';
    ctx.fillText(k.value, kx + 18, ky + 59);
  });

  // Footer
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.beginPath();
  ctx.moveTo(marginX, 568);
  ctx.lineTo(W - marginX, 568);
  ctx.stroke();

  ctx.fillStyle = '#b3b3bc';
  ctx.font = '500 14px ui-monospace, Consolas, monospace';
  ctx.fillText(`MODEL: ${opts.modelLabel || 'Auto Walk-Forward'}`, marginX, 598);
  const rightTxt = 'APEXGRID EVALUATION ARCHIVE';
  ctx.fillText(rightTxt, W - marginX - ctx.measureText(rightTxt).width, 598);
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

// ---------- Standings Tab PNG Exports ----------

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

  // Header
  drawApexGridMark(ctx, marginX, 28, 0.88);
  ctx.fillStyle = '#f5f5f5';
  ctx.font = '700 20px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText('APEXGRID', marginX + 62, 46);

  const badgeText = opts.scopeLabel.toUpperCase();
  ctx.font = '700 13px ui-monospace, Consolas, monospace';
  const badgeW = ctx.measureText(badgeText).width + 28;
  const badgeX = W - marginX - badgeW;
  drawRoundedRect(ctx, badgeX, 25, badgeW, 32, 6);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.10)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.50)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#38bdf8';
  ctx.fillText(badgeText, badgeX + 14, 46);

  const title =
    opts.preset === 'wdc'
      ? `${opts.year} Drivers' Championship`
      : opts.preset === 'wcc'
        ? `${opts.year} Constructors' Championship`
        : `${opts.year} Teammate Head-to-Head`;
  ctx.fillStyle = '#f5f5f5';
  ctx.font = '800 40px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(title, marginX, 110);

  const subtitle = isH2H
    ? `QUALI H2H  ·  RACE H2H  ·  POINTS SPLIT (${opts.roundsCount} ROUNDS)`
    : `CHAMPIONSHIP STANDINGS  ·  ${opts.roundsCount} ROUNDS SCORED`;
  ctx.fillStyle = '#b3b3bc';
  ctx.font = '600 14px ui-monospace, Consolas, monospace';
  ctx.fillText(subtitle, marginX, 138);

  if (isH2H) {
    const h2h = (opts.h2hRows ?? []).slice(0, 12);
    const startY = 172;
    const rowH = Math.min(68, Math.floor((H - startY - 84) / Math.max(1, h2h.length)));
    const innerW = W - marginX * 2;

    // Column header strip
    ctx.fillStyle = '#8a8a93';
    ctx.font = '700 11px ui-monospace, Consolas, monospace';
    ctx.fillText('TEAM / BATTLE', marginX + 18, startY - 10);
    ctx.fillText('POINTS SPLIT', marginX + 410, startY - 10);
    const rq = 'QUALI H2H';
    ctx.fillText(rq, marginX + innerW - 190 - ctx.measureText(rq).width, startY - 10);
    const rr = 'RACE H2H';
    ctx.fillText(rr, marginX + innerW - 18 - ctx.measureText(rr).width, startY - 10);

    h2h.forEach((item, idx) => {
      const ry = startY + idx * rowH;
      const cardH = rowH - 8;
      drawRoundedRect(ctx, marginX, ry, innerW, cardH, 8);
      ctx.fillStyle = '#0a0a0c';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = item.teamColor || '#38bdf8';
      ctx.fillRect(marginX, ry + 8, 4, cardH - 16);

      const midY = ry + Math.round(cardH / 2);
      ctx.fillStyle = '#f5f5f5';
      ctx.font = '700 15px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText(item.team.slice(0, 22), marginX + 18, midY - 4);

      ctx.fillStyle = '#b3b3bc';
      ctx.font = '700 13px ui-monospace, Consolas, monospace';
      ctx.fillText(`${item.driverA}  vs  ${item.driverB}`, marginX + 18, midY + 15);

      // Points split bar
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
        ctx.fillStyle = item.teamColor || '#38bdf8';
        ctx.fill();
      }
      ctx.font = '700 12px ui-monospace, Consolas, monospace';
      ctx.fillStyle = '#f5f5f5';
      ctx.fillText(`${item.driverA} ${item.ptsA}`, barX, barY - 7);
      const bStr = `${item.ptsB} ${item.driverB}`;
      ctx.fillStyle = '#b3b3bc';
      ctx.fillText(bStr, barX + barW - ctx.measureText(bStr).width, barY - 7);

      // Quali H2H
      ctx.font = '800 17px ui-monospace, Consolas, monospace';
      ctx.fillStyle = item.qualiA >= item.qualiB ? '#38bdf8' : '#f5f5f5';
      const qStr = `${item.qualiA}–${item.qualiB}`;
      ctx.fillText(qStr, marginX + innerW - 190 - ctx.measureText(qStr).width, midY + 6);

      // Race H2H
      ctx.fillStyle = item.raceA >= item.raceB ? '#22c55e' : '#f5f5f5';
      const rStr = `${item.raceA}–${item.raceB}`;
      ctx.fillText(rStr, marginX + innerW - 18 - ctx.measureText(rStr).width, midY + 6);
    });

    drawCanvasFooter(ctx, W, marginX, 976, 1006, {
      year: opts.year,
      displayName: title,
      trackKey: 'standings',
      stageLabel: opts.scopeLabel,
      modelLabel: 'ApexGrid Season Telemetry',
      drivers: [],
    });
    return canvas;
  }

  // WDC / WCC Leaderboard (1200 × 630): Stepped Top 3 (left) + Top 10 table (right)
  const rows = (opts.rows ?? []).slice(0, 10);
  const leaderPts = rows[0]?.points ?? 0;
  const maxPts = Math.max(1, leaderPts);

  // Left stepped podium column
  const leftW = 368;
  const pCardY = 172;
  const pCardH = 368;
  drawRoundedRect(ctx, marginX, pCardY, leftW, pCardH, 10);
  ctx.fillStyle = '#0a0a0c';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#8a8a93';
  ctx.font = '700 11px ui-monospace, Consolas, monospace';
  ctx.fillText('CHAMPIONSHIP TOP 3', marginX + 20, pCardY + 30);

  const top3 = rows.slice(0, 3);
  top3.forEach((r, idx) => {
    const isP1 = idx === 0;
    const ry = pCardY + 50 + idx * 102;
    drawRoundedRect(ctx, marginX + 16, ry, leftW - 32, 88, 8);
    ctx.fillStyle = isP1 ? '#12110c' : '#050506';
    ctx.fill();
    ctx.strokeStyle = isP1 ? 'rgba(245, 183, 0, 0.65)' : 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = isP1 ? 1.5 : 1;
    ctx.stroke();

    ctx.fillStyle = getPodiumColor(r.rank);
    ctx.font = '800 18px ui-monospace, Consolas, monospace';
    ctx.fillText(`P${r.rank}`, marginX + 30, ry + 34);

    ctx.fillStyle = r.teamColor || '#38bdf8';
    ctx.fillRect(marginX + 68, ry + 16, 4, 34);

    ctx.fillStyle = '#f5f5f5';
    ctx.font = '800 22px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(r.label.slice(0, 14), marginX + 82, ry + 36);

    if (r.subLabel) {
      ctx.fillStyle = '#b3b3bc';
      ctx.font = '500 12px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText(r.subLabel.slice(0, 20), marginX + 82, ry + 54);
    }

    const ptsStr = `${r.points}`;
    ctx.fillStyle = isP1 ? '#f5b700' : '#38bdf8';
    ctx.font = '800 24px ui-monospace, Consolas, monospace';
    ctx.fillText(ptsStr, marginX + leftW - 30 - ctx.measureText(ptsStr).width, ry + 38);

    ctx.fillStyle = '#8a8a93';
    ctx.font = '600 10px ui-monospace, Consolas, monospace';
    const gapLabel = idx === 0 ? 'LEADER' : `−${(leaderPts - r.points).toFixed(0)} PTS`;
    ctx.fillText(gapLabel, marginX + leftW - 30 - ctx.measureText(gapLabel).width, ry + 54);

    ctx.fillStyle = '#b3b3bc';
    ctx.font = '600 11px ui-monospace, Consolas, monospace';
    ctx.fillText(`${r.wins} W  ·  ${r.podiums} POD`, marginX + 30, ry + 75);
  });

  // Right Top 10 table
  const tx = marginX + leftW + 22;
  const tw = W - marginX - tx;
  const headH = 32;
  const rowH = (pCardH - headH) / Math.max(1, rows.length);

  drawRoundedRect(ctx, tx, pCardY, tw, pCardH, 10);
  ctx.fillStyle = '#0a0a0c';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.save();
  drawRoundedRect(ctx, tx, pCardY, tw, pCardH, 10);
  ctx.clip();

  ctx.fillStyle = '#111114';
  ctx.fillRect(tx, pCardY, tw, headH);
  ctx.fillStyle = '#8a8a93';
  ctx.font = '700 10px ui-monospace, Consolas, monospace';
  const drawRight = (txt: string, rx: number, y: number) => {
    ctx.fillText(txt, rx - ctx.measureText(txt).width, y);
  };
  ctx.fillText('POS', tx + 14, pCardY + 20);
  ctx.fillText(opts.preset === 'wdc' ? 'DRIVER' : 'CONSTRUCTOR', tx + 58, pCardY + 20);
  drawRight('PTS', tx + tw - 170, pCardY + 20);
  drawRight('GAP', tx + tw - 104, pCardY + 20);
  drawRight('W/P', tx + tw - 16, pCardY + 20);

  rows.forEach((r, idx) => {
    const ry = pCardY + headH + idx * rowH;
    const midY = ry + rowH / 2 + 4;
    if (idx % 2 === 1) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
      ctx.fillRect(tx, ry, tw, rowH);
    }

    ctx.fillStyle = r.rank <= 3 ? getPodiumColor(r.rank) : '#b3b3bc';
    ctx.font = '700 13px ui-monospace, Consolas, monospace';
    ctx.fillText(`P${r.rank}`, tx + 14, midY);

    ctx.fillStyle = r.teamColor || '#38bdf8';
    ctx.fillRect(tx + 56, ry + rowH / 2 - 7, 3, 14);

    ctx.fillStyle = '#f5f5f5';
    ctx.font = '700 13px ui-monospace, Consolas, monospace';
    ctx.fillText(r.label.slice(0, 18), tx + 66, midY);

    // Subtle inline team progress bar
    const barX = tx + 245;
    const barW = Math.max(40, tw - 480);
    if (barW > 40) {
      drawRoundedRect(ctx, barX, ry + rowH / 2 - 3, barW, 5, 2.5);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.fill();
      drawRoundedRect(ctx, barX, ry + rowH / 2 - 3, Math.max(4, (r.points / maxPts) * barW), 5, 2.5);
      ctx.fillStyle = r.teamColor || '#38bdf8';
      ctx.fill();
    }

    ctx.fillStyle = '#f5f5f5';
    ctx.font = '700 13px ui-monospace, Consolas, monospace';
    drawRight(`${r.points}`, tx + tw - 170, midY);

    ctx.fillStyle = idx === 0 ? '#f5b700' : '#b3b3bc';
    ctx.font = '600 12px ui-monospace, Consolas, monospace';
    drawRight(idx === 0 ? '—' : `−${(leaderPts - r.points).toFixed(0)}`, tx + tw - 104, midY);

    ctx.fillStyle = '#22c55e';
    ctx.font = '600 12px ui-monospace, Consolas, monospace';
    drawRight(`${r.wins}/${r.podiums}`, tx + tw - 16, midY);
  });

  ctx.restore();

  // Footer
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.beginPath();
  ctx.moveTo(marginX, 568);
  ctx.lineTo(W - marginX, 568);
  ctx.stroke();

  ctx.fillStyle = '#b3b3bc';
  ctx.font = '500 14px ui-monospace, Consolas, monospace';
  ctx.fillText(`APEXGRID ${opts.preset.toUpperCase()} STANDINGS`, marginX, 598);
  const rMeta = `${opts.scopeLabel.toUpperCase()} · ${opts.roundsCount} ROUNDS`;
  ctx.fillText(rMeta, W - marginX - ctx.measureText(rMeta).width, 598);
  return canvas;
}

export function downloadStandingsCardPng(opts: StandingsExportOptions): void {
  downloadCanvasAsPng(
    renderStandingsCardCanvas(opts),
    `apexgrid-${opts.year}-standings-${opts.preset}.png`,
  );
}

export function copyStandingsCardPng(opts: StandingsExportOptions): Promise<boolean> {
  return copyCanvasAsPng(renderStandingsCardCanvas(opts));
}
