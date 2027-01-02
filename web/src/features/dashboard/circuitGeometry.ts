import type { CircuitDrsZone, CircuitPathSpec } from './circuitPaths';

export interface Pt {
  x: number;
  y: number;
}

export interface PlacedMarker {
  text: string;
  lx: number;
  ly: number;
  px: number;
  py: number;
  leader?: boolean;
  detail?: string;
}

export interface SectorMarker extends PlacedMarker {
  tx: number;
  ty: number;
  nx: number;
  ny: number;
}

function parseClosedPolyline(d: string): { pts: Pt[]; cum: number[]; total: number; area: number } {
  const nums = d.match(/-?\d+(?:\.\d+)?/g);
  if (!nums || nums.length < 4) return { pts: [], cum: [], total: 0, area: 0 };
  const pts: Pt[] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    pts.push({ x: Number(nums[i]), y: Number(nums[i + 1]) });
  }
  const closed = [...pts, pts[0]];
  const cum = [0];
  let total = 0;
  let area = 0;
  for (let i = 1; i < closed.length; i++) {
    total += Math.hypot(closed[i].x - closed[i - 1].x, closed[i].y - closed[i - 1].y);
    cum.push(total);
    area += closed[i - 1].x * closed[i].y - closed[i].x * closed[i - 1].y;
  }
  return { pts: closed, cum, total, area };
}

function fitTrackToBox(
  pts: Pt[],
  overpass?: { x: number; y: number; angle: number },
): {
  pts: Pt[];
  cum: number[];
  total: number;
  area: number;
  pathD: string;
  overpass?: { x: number; y: number; angle: number };
} {
  if (pts.length < 2) {
    return { pts, cum: [0], total: 0, area: 0, pathD: '', overpass };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const boxW = Math.max(1e-6, maxX - minX);
  const boxH = Math.max(1e-6, maxY - minY);
  const safeMinX = 36;
  const safeMaxX = 764;
  const safeMinY = 36;
  const safeMaxY = 444;
  const targetW = safeMaxX - safeMinX;
  const targetH = safeMaxY - safeMinY;
  const scale = Math.min(1.15, targetW / boxW, targetH / boxH);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const targetCx = (safeMinX + safeMaxX) / 2;
  const targetCy = (safeMinY + safeMaxY) / 2;

  const tx = (x: number) => targetCx + (x - cx) * scale;
  const ty = (y: number) => targetCy + (y - cy) * scale;

  const fitted = pts.map((p) => ({ x: tx(p.x), y: ty(p.y) }));
  const cum = [0];
  let total = 0;
  let area = 0;
  for (let i = 1; i < fitted.length; i++) {
    total += Math.hypot(fitted[i].x - fitted[i - 1].x, fitted[i].y - fitted[i - 1].y);
    cum.push(total);
    area += fitted[i - 1].x * fitted[i].y - fitted[i].x * fitted[i - 1].y;
  }
  const unique = fitted.slice(0, -1);
  const pathD =
    unique.length > 0
      ? `M ${unique[0].x.toFixed(1)} ${unique[0].y.toFixed(1)} ` +
        unique.slice(1).map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ') +
        ' Z'
      : '';
  const fittedOverpass = overpass
    ? { ...overpass, x: tx(overpass.x), y: ty(overpass.y) }
    : undefined;

  return { pts: fitted, cum, total, area, pathD, overpass: fittedOverpass };
}

function pointAtDist(pts: Pt[], cum: number[], dist: number): { x: number; y: number; tx: number; ty: number } {
  if (pts.length < 2) return { x: 400, y: 240, tx: 1, ty: 0 };
  const total = cum[cum.length - 1] || 1;
  const target = ((dist % total) + total) % total;
  let idx = 1;
  while (idx < cum.length - 1 && cum[idx] < target) idx++;
  const prevLen = cum[idx - 1];
  const segLen = Math.max(1e-6, cum[idx] - prevLen);
  const t = (target - prevLen) / segLen;
  const a = pts[idx - 1];
  const b = pts[idx];
  return {
    x: a.x + t * (b.x - a.x),
    y: a.y + t * (b.y - a.y),
    tx: (b.x - a.x) / segLen,
    ty: (b.y - a.y) / segLen,
  };
}

function smoothedNormalAt(
  pts: Pt[],
  cum: number[],
  total: number,
  dist: number,
  sign: number,
  isFigure8: boolean,
): { x: number; y: number; tx: number; ty: number; nx: number; ny: number } {
  const p = pointAtDist(pts, cum, dist);
  const pPrev = pointAtDist(pts, cum, dist - 14);
  const pNext = pointAtDist(pts, cum, dist + 14);
  const dx = pNext.x - pPrev.x;
  const dy = pNext.y - pPrev.y;
  const len = Math.max(1e-6, Math.hypot(dx, dy));
  const tx = dx / len;
  const ty = dy / len;
  let nx = sign * ty;
  let ny = -sign * tx;

  if (isFigure8 && total > 0) {
    const cx = p.x - 400;
    const cy = p.y - 240;
    if (nx * cx + ny * cy < 0) {
      nx = -nx;
      ny = -ny;
    }
  }
  return { x: p.x, y: p.y, tx, ty, nx, ny };
}

function clampCoord(lx: number, ly: number): { lx: number; ly: number } {
  return {
    lx: Math.max(24, Math.min(776, lx)),
    ly: Math.max(24, Math.min(456, ly)),
  };
}

function placeNonOverlapping(
  px: number,
  py: number,
  nx: number,
  ny: number,
  baseOffset: number,
  placed: Array<{ x: number; y: number }>,
  sideOverride?: 1 | -1,
  allowExtended = false,
  minRadius = 32,
): { lx: number; ly: number; leader: boolean } {
  const dirs: Array<1 | -1> = sideOverride ? [sideOverride, (sideOverride === 1 ? -1 : 1)] : [1, -1];

  const isClear = (x: number, y: number) =>
    placed.every((p) => Math.hypot(p.x - x, p.y - y) >= minRadius);

  for (const dir of dirs) {
    const cand = clampCoord(px + nx * baseOffset * dir, py + ny * baseOffset * dir);
    if (isClear(cand.lx, cand.ly)) {
      placed.push({ x: cand.lx, y: cand.ly });
      return { ...cand, leader: false };
    }
  }

  if (allowExtended) {
    for (const dir of dirs) {
      const ext = baseOffset + 14;
      const cand = clampCoord(px + nx * ext * dir, py + ny * ext * dir);
      if (isClear(cand.lx, cand.ly)) {
        placed.push({ x: cand.lx, y: cand.ly });
        return { ...cand, leader: true };
      }
    }
  }

  const fallback = clampCoord(px + nx * baseOffset * dirs[0], py + ny * baseOffset * dirs[0]);
  placed.push({ x: fallback.lx, y: fallback.ly });
  return { ...fallback, leader: false };
}

function circDist(a: number, b: number): number {
  const d = Math.abs(a - b) % 1;
  return d > 0.5 ? 1 - d : d;
}

function slicePolyline(pts: Pt[], cum: number[], startFrac: number, endFrac: number): string {
  const total = cum[cum.length - 1];
  if (total <= 0 || pts.length < 2) return '';
  const d0 = startFrac * total;
  const d1 = endFrac * total;
  const p0 = pointAtDist(pts, cum, d0);
  const p1 = pointAtDist(pts, cum, d1);
  const out: Pt[] = [{ x: p0.x, y: p0.y }];
  for (let i = 1; i < cum.length - 1; i++) {
    if (cum[i] > d0 && cum[i] < d1) {
      out.push(pts[i]);
    }
  }
  out.push({ x: p1.x, y: p1.y });
  return `M ${out[0].x.toFixed(1)} ${out[0].y.toFixed(1)} ` +
    out.slice(1).map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
}

function sliceWrappedPolyline(pts: Pt[], cum: number[], startFrac: number, endFrac: number): string[] {
  const s = ((startFrac % 1) + 1) % 1;
  const e = ((endFrac % 1) + 1) % 1;
  if (Math.abs(s - e) < 1e-6) {
    return [slicePolyline(pts, cum, 0, 1)];
  }
  if (s < e) {
    return [slicePolyline(pts, cum, s, e)].filter(Boolean);
  }
  return [slicePolyline(pts, cum, s, 1.0), slicePolyline(pts, cum, 0.0, e)].filter(Boolean);
}

function offsetSpan(
  pts: Pt[],
  cum: number[],
  total: number,
  sFrac: number,
  eFrac: number,
  sign: number,
  isFigure8: boolean,
  offsetPx: number,
): string {
  const d0 = sFrac * total;
  const d1 = eFrac * total;
  const len = d1 - d0;
  if (len <= 1e-3) return '';
  const steps = Math.max(4, Math.ceil(len / 10));
  const out: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const dist = d0 + (len * i) / steps;
    const n = smoothedNormalAt(pts, cum, total, dist, sign, isFigure8);
    out.push({ x: n.x + n.nx * offsetPx, y: n.y + n.ny * offsetPx });
  }
  return `M ${out[0].x.toFixed(1)} ${out[0].y.toFixed(1)} ` +
    out.slice(1).map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
}

function offsetPolyline(
  pts: Pt[],
  cum: number[],
  total: number,
  startFrac: number,
  endFrac: number,
  sign: number,
  isFigure8: boolean,
  offsetPx: number,
): string[] {
  const s = ((startFrac % 1) + 1) % 1;
  const e = ((endFrac % 1) + 1) % 1;
  if (s <= e) {
    return [offsetSpan(pts, cum, total, s, e, sign, isFigure8, offsetPx)].filter(Boolean);
  }
  return [
    offsetSpan(pts, cum, total, s, 1.0, sign, isFigure8, offsetPx),
    offsetSpan(pts, cum, total, 0.0, e, sign, isFigure8, offsetPx),
  ].filter(Boolean);
}

export function buildCircuitBlueprintGeometry(spec: CircuitPathSpec | null | undefined) {
  if (!spec) return null;
  const parsed = parseClosedPolyline(spec.d);
  if (parsed.total <= 0) return null;
  const { pts, cum, total, area, pathD, overpass } = fitTrackToBox(parsed.pts, spec.overpass);
  if (total <= 0) return null;

  const sign = spec.normalSign ?? (area >= 0 ? 1 : -1);
  const isFigure8 = Boolean(spec.overpass);
  const placed: Array<{ x: number; y: number }> = [];

  const sf = smoothedNormalAt(pts, cum, total, spec.sfFrac * total, sign, isFigure8);
  const sfPos = placeNonOverlapping(sf.x, sf.y, sf.nx, sf.ny, 24, placed, undefined, false);

  const drsList: CircuitDrsZone[] =
    spec.drsZones && spec.drsZones.length > 0
      ? spec.drsZones
      : spec.drsFractions.map(([startFrac, endFrac]): CircuitDrsZone => ({ startFrac, endFrac }));
  const drsRailPaths: Array<{ d: string; zoneIdx: number; hasDet: boolean }> = [];
  const drsDetectionPts: Array<{ x: number; y: number; zoneIdx: number }> = [];
  const drsLabels: PlacedMarker[] = [];
  drsList.forEach((zone, idx) => {
    const { startFrac: s, endFrac: e, detectionFrac } = zone;
    const hasDet = detectionFrac != null;
    offsetPolyline(pts, cum, total, s, e, sign, isFigure8, 8.5).forEach((d) => {
      if (d) drsRailPaths.push({ d, zoneIdx: idx + 1, hasDet });
    });
    if (detectionFrac != null) {
      const dp = pointAtDist(pts, cum, detectionFrac * total);
      drsDetectionPts.push({ x: dp.x, y: dp.y, zoneIdx: idx + 1 });
    }
    const span = s <= e ? e - s : e + 1.0 - s;
    let midFrac = (s + span * 0.5) % 1;
    if (circDist(midFrac, spec.sfFrac) < 0.04) {
      midFrac = (s + span * 0.68) % 1;
    }
    const mid = smoothedNormalAt(pts, cum, total, midFrac * total, sign, isFigure8);
    const pos = placeNonOverlapping(mid.x, mid.y, mid.nx, mid.ny, 20, placed, undefined, true);
    drsLabels.push({
      text: `DRS ${idx + 1}`,
      px: mid.x,
      py: mid.y,
      detail: `Straight-line DRS / Active-Aero Zone ${idx + 1}${hasDet ? ' · Detection point marked' : ''}`,
      ...pos,
    });
  });

  const startLine =
    spec.startOffsetFrac != null
      ? (() => {
          const st = smoothedNormalAt(
            pts,
            cum,
            total,
            ((spec.sfFrac + spec.startOffsetFrac) % 1) * total,
            sign,
            isFigure8,
          );
          let stPos = { lx: st.x, ly: st.y, leader: false };
          const tryOffsets: Array<{ off: number; dir: 1 | -1; tan: number }> = [
            { off: 30, dir: -1, tan: 0 },
            { off: 30, dir: 1, tan: 0 },
            { off: 48, dir: -1, tan: 0 },
            { off: 48, dir: 1, tan: 0 },
            { off: 36, dir: -1, tan: -46 },
            { off: 36, dir: -1, tan: 46 },
            { off: 36, dir: 1, tan: -46 },
            { off: 36, dir: 1, tan: 46 },
            { off: 64, dir: -1, tan: 0 },
            { off: 64, dir: 1, tan: 0 },
          ];
          const isClearStart = (x: number, y: number) =>
            placed.every((p) => Math.abs(p.x - x) >= 62 || Math.abs(p.y - y) >= 24);
          let found = false;
          for (const c of tryOffsets) {
            const cand = clampCoord(
              st.x + st.nx * c.off * c.dir + st.tx * c.tan,
              st.y + st.ny * c.off * c.dir + st.ty * c.tan,
            );
            if (isClearStart(cand.lx, cand.ly)) {
              placed.push({ x: cand.lx, y: cand.ly });
              stPos = { ...cand, leader: Math.abs(c.tan) > 0 || c.off > 32 };
              found = true;
              break;
            }
          }
          if (!found) {
            stPos = placeNonOverlapping(st.x, st.y, st.nx, st.ny, 48, placed, -1, true, 64);
          }
          return { ...st, ...stPos };
        })()
      : null;

  const [s2Frac, s3Frac] = spec.sectorFracs ?? [0.333, 0.667];
  const s2Start = (spec.sfFrac + s2Frac) % 1;
  const s3Start = (spec.sfFrac + s3Frac) % 1;
  const sectorRibbons = {
    s1: sliceWrappedPolyline(pts, cum, spec.sfFrac, s2Start),
    s2: sliceWrappedPolyline(pts, cum, s2Start, s3Start),
    s3: sliceWrappedPolyline(pts, cum, s3Start, spec.sfFrac),
  };
  const s1Pct = Math.round(s2Frac * 100);
  const s2Pct = Math.round((s3Frac - s2Frac) * 100);
  const s3Pct = Math.max(0, 100 - s1Pct - s2Pct);
  const sectorDefs: Array<{ text: string; frac: number; tickFrac: number; detail: string }> = [
    { text: 'S1', frac: (spec.sfFrac + s2Frac * 0.5) % 1, tickFrac: spec.sfFrac, detail: `Sector 1 · ~${s1Pct}% of lap (fixed spatial)` },
    { text: 'S2', frac: (spec.sfFrac + (s2Frac + s3Frac) * 0.5) % 1, tickFrac: s2Start, detail: `Sector 2 · ~${s2Pct}% of lap (fixed spatial)` },
    { text: 'S3', frac: (spec.sfFrac + (s3Frac + 1.0) * 0.5) % 1, tickFrac: s3Start, detail: `Sector 3 · ~${s3Pct}% of lap (fixed spatial)` },
  ];
  const sectors: SectorMarker[] = sectorDefs.map((sd) => {
    const midN = smoothedNormalAt(pts, cum, total, sd.frac * total, sign, isFigure8);
    const tickN = smoothedNormalAt(pts, cum, total, sd.tickFrac * total, sign, isFigure8);
    const pos = placeNonOverlapping(midN.x, midN.y, midN.nx, midN.ny, 21, placed, undefined, true);
    return { text: sd.text, px: midN.x, py: midN.y, tx: tickN.x, ty: tickN.y, nx: tickN.nx, ny: tickN.ny, detail: sd.detail, ...pos };
  });

  const corners: PlacedMarker[] = [];
  if (spec.corners && spec.corners.length > 0) {
    const compactList =
      spec.corners.length > 10 && spec.corners.some((c) => c.key)
        ? spec.corners.filter((c) => c.key)
        : spec.corners;
    for (const cl of compactList) {
      const n = smoothedNormalAt(pts, cum, total, cl.frac * total, sign, isFigure8);
      const pos = placeNonOverlapping(n.x, n.y, n.nx, n.ny, 20, placed, cl.side, true);
      corners.push({
        text: `T${cl.num}`,
        px: n.x,
        py: n.y,
        detail: `Turn ${cl.num}${cl.key ? ' · Key FIA corner' : ''}`,
        ...pos,
      });
    }
  } else {
    const nPts = pts.length - 1;
    const peaks: Array<{ frac: number; angle: number }> = [];
    for (let i = 0; i < nPts; i++) {
      const prev = pts[(i - 1 + nPts) % nPts];
      const curr = pts[i];
      const next = pts[(i + 1) % nPts];
      const v1x = curr.x - prev.x;
      const v1y = curr.y - prev.y;
      const v2x = next.x - curr.x;
      const v2y = next.y - curr.y;
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      if (l1 < 1e-3 || l2 < 1e-3) continue;
      const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
      const angle = Math.acos(dot);
      const frac = cum[i] / total;
      if (circDist(frac, spec.sfFrac) < 0.04) continue;
      if (overpass && Math.hypot(curr.x - overpass.x, curr.y - overpass.y) < 28) continue;
      if (angle > 0.35) {
        peaks.push({ frac, angle });
      }
    }
    peaks.sort((a, b) => b.angle - a.angle);
    const picked: Array<{ frac: number }> = [];
    for (const p of peaks) {
      if (picked.length >= 8) break;
      if (picked.every((k) => circDist(k.frac, p.frac) >= 0.065)) {
        picked.push({ frac: p.frac });
      }
    }
    picked.sort((a, b) => ((a.frac - spec.sfFrac + 1) % 1) - ((b.frac - spec.sfFrac + 1) % 1));
    picked.forEach((p, idx) => {
      const n = smoothedNormalAt(pts, cum, total, p.frac * total, sign, isFigure8);
      const pos = placeNonOverlapping(n.x, n.y, n.nx, n.ny, 20, placed, undefined, true);
      corners.push({ text: `T${idx + 1}`, px: n.x, py: n.y, ...pos });
    });
  }

  return {
    pathD,
    overpass,
    sectorRibbons,
    drsRailPaths,
    drsDetectionPts,
    drsLabels,
    sf: { ...sf, ...sfPos },
    startLine,
    sectors,
    corners,
  };
}
