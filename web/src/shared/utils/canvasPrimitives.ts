import { isClassifiedStatus } from './format';

/**
 * Pure AMOLED dark-mode palette shared across PNG export card renderers.
 * Synced with `web/src/shared/styles/tokens.css` (black, cyan, crimson-red; no purple).
 */
export const CANVAS_PALETTE = {
  bg: '#000000',
  surface: '#0a0a0c',
  surfaceElevated: '#111114',
  surfaceDeep: '#050506',
  surfaceGold: '#12110c',
  textPrimary: '#f5f5f5',
  textSecondary: '#b3b3bc',
  textMuted: '#8a8a93',
  textSubtle: '#7c7c8a',
  textLight: '#d4d4d8',
  accentRed: '#e10600',
  accentRedBright: '#ff4d48',
  accentCyan: '#38bdf8',
  accentCyanTint: 'rgba(56, 189, 248, 0.10)',
  accentCyanBorder: 'rgba(56, 189, 248, 0.50)',
  accentGreen: '#22c55e',
  accentGreenTint: 'rgba(34, 197, 94, 0.16)',
  accentAmber: '#f5b700',
  accentAmberTint: 'rgba(245, 183, 0, 0.16)',
  borderSubtle: 'rgba(255, 255, 255, 0.08)',
  borderMuted: 'rgba(255, 255, 255, 0.10)',
  borderStrong: 'rgba(255, 255, 255, 0.12)',
  gridLine: 'rgba(255, 255, 255, 0.032)',
} as const;

export const DRIVER_FULL_NAMES: Record<string, string> = {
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

export function safeFixed(val: number | null | undefined, digits = 1): string {
  return val != null && Number.isFinite(val) ? val.toFixed(digits) : '0.0';
}

export function safeExpFinish(val: number | null | undefined): string {
  return val != null && Number.isFinite(val) ? `P${val.toFixed(1)}` : '—';
}

export function getDriverFullName(abbr: string, provided?: string): string {
  const clean = provided?.trim();
  if (clean) return clean;
  return DRIVER_FULL_NAMES[abbr.trim().toUpperCase()] ?? '';
}

export function formatWeightsSuffix(
  weights: Record<string, number> | null | undefined,
  modelLabel: string,
): string {
  if (!weights || /\d+\/\d+\/\d+/.test(modelLabel) || /%/.test(modelLabel)) return '';
  const rf = weights.rf;
  const xgb = weights.xgb;
  const ridge = weights.ridge;
  if (rf == null && xgb == null && ridge == null) return '';
  const scale = Math.max(rf ?? 0, xgb ?? 0, ridge ?? 0) <= 1 ? 100 : 1;
  const parts = [
    Math.round((rf ?? 0) * scale),
    Math.round((xgb ?? 0) * scale),
    Math.round((ridge ?? 0) * scale),
  ];
  return ` (${parts.join('/')})`;
}

export function isDriverClassified(
  status: string | null | undefined,
  pos: number | null | undefined,
): boolean {
  if (!status) return pos != null;
  return isClassifiedStatus(status);
}

export function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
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

export function drawApexGridMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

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

export function drawStatBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  pctVal: number,
  color: string,
): void {
  const h = 5;
  const fillW = (Math.max(0, Math.min(100, pctVal)) / 100) * w;
  drawRoundedRect(ctx, x, y, w, h, 2.5);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.11)';
  ctx.fill();
  if (fillW > 0.5) {
    drawRoundedRect(ctx, x, y, Math.max(4, fillW), h, 2.5);
    ctx.fillStyle = color;
    ctx.fill();
  }
}

export function drawCanvasBackdrop(ctx: CanvasRenderingContext2D, W: number, H: number): void {
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, W, H);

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

  ctx.fillStyle = '#e10600';
  ctx.fillRect(0, 0, W, 5);
}

export interface StandardCardHeaderOpts {
  badgeText: string;
  title: string;
  subtitle: string;
  compact?: boolean;
  titleFontSize?: number;
  badgeFontSize?: number;
  subtitleGap?: number;
}

export function drawStandardCardHeader(
  ctx: CanvasRenderingContext2D,
  W: number,
  marginX: number,
  opts: StandardCardHeaderOpts,
): void {
  const compact = Boolean(opts.compact);
  const brandY = compact ? 24 : 30;
  drawApexGridMark(ctx, marginX, brandY, compact ? 0.8 : 0.9);
  ctx.fillStyle = '#f5f5f5';
  ctx.font = compact
    ? '700 18px system-ui, -apple-system, Segoe UI, sans-serif'
    : '700 21px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText('APEXGRID', marginX + (compact ? 58 : 64), brandY + (compact ? 17 : 19));

  const badgeText = opts.badgeText.toUpperCase();
  ctx.font = `700 ${opts.badgeFontSize ?? 13}px ui-monospace, Consolas, monospace`;
  const badgeW = ctx.measureText(badgeText).width + 28;
  const badgeX = W - marginX - badgeW;
  drawRoundedRect(ctx, badgeX, brandY - 3, badgeW, 32, 6);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.10)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.50)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#38bdf8';
  ctx.fillText(badgeText, badgeX + 14, brandY + 18);

  const titleY = compact ? 92 : 118;
  const titleSize = opts.titleFontSize ?? (compact ? 36 : 42);
  ctx.fillStyle = '#f5f5f5';
  ctx.font = `800 ${titleSize}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.fillText(opts.title, marginX, titleY);

  ctx.fillStyle = '#b3b3bc';
  ctx.font = '600 14px ui-monospace, Consolas, monospace';
  ctx.fillText(opts.subtitle, marginX, titleY + (opts.subtitleGap ?? (compact ? 26 : 28)));
}

export function drawStandardCardFooter(
  ctx: CanvasRenderingContext2D,
  W: number,
  marginX: number,
  ruleY: number,
  textY: number,
  leftText: string,
  rightText: string,
): void {
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(marginX, ruleY);
  ctx.lineTo(W - marginX, ruleY);
  ctx.stroke();

  ctx.fillStyle = '#b3b3bc';
  ctx.font = '500 14px ui-monospace, Consolas, monospace';
  ctx.fillText(leftText, marginX, textY);
  ctx.fillText(rightText, W - marginX - ctx.measureText(rightText).width, textY);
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

export function downloadCanvasAsPng(canvas: HTMLCanvasElement, filename: string): void {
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

export async function copyCanvasAsPng(canvas: HTMLCanvasElement): Promise<boolean> {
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
