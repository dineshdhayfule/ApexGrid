import { isClassifiedStatus, isDnsStatus } from '../../shared/utils/format';

/** Formats a driver's race classification status as P{pos}, DNS, DNF, or '-'. */
export function formatRaceStatusLabel(
  status: string | null | undefined,
  actualPos: number | null | undefined,
): string {
  const classified = status != null ? isClassifiedStatus(status) : actualPos != null;
  if (actualPos == null && !status) return '-';
  if (!classified) return isDnsStatus(status) ? 'DNS' : 'DNF';
  return actualPos != null ? `P${actualPos}` : '-';
}

/** Computes horizontal flip positioning for SVG hover tooltips so they stay inside the chart. */
export function getTooltipFlipPosition(
  pctX: number,
  pctY?: number,
  flipThreshold = 58,
): { left?: string; right?: string; top?: string } {
  const pos: { left?: string; right?: string; top?: string } =
    pctX > flipThreshold
      ? { right: `${Math.max(2, 100 - pctX + 2).toFixed(1)}%` }
      : { left: `${Math.max(2, pctX + 2).toFixed(1)}%` };
  if (pctY != null) {
    pos.top = `${Math.max(6, Math.min(74, pctY)).toFixed(1)}%`;
  }
  return pos;
}
