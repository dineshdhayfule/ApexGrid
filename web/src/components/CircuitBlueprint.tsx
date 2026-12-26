import { useMemo, useState } from 'react';
import { getCircuitPath, type CircuitDrsZone } from '../circuitPaths';
import type { CircuitTopology } from '../types';

interface CircuitBlueprintProps {
  trackKey: string;
  displayName: string;
  topology: CircuitTopology;
  showMarkings?: boolean;
}

interface Pt {
  x: number;
  y: number;
}

interface PlacedMarker {
  text: string;
  lx: number;
  ly: number;
  px: number;
  py: number;
  leader?: boolean;
  detail?: string;
}

interface SectorMarker extends PlacedMarker {
  tx: number;
  ty: number;
  nx: number;
  ny: number;
}

interface HoverTip {
  title: string;
  detail: string;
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

function inLegendZone(_x: number, _y: number): boolean {
  return false;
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
    !inLegendZone(x, y) && placed.every((p) => Math.hypot(p.x - x, p.y - y) >= minRadius);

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
  const safe = inLegendZone(fallback.lx, fallback.ly)
    ? clampCoord(px - nx * baseOffset * dirs[0], py - ny * baseOffset * dirs[0])
    : fallback;
  placed.push({ x: safe.lx, y: safe.ly });
  return { ...safe, leader: false };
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

export function CircuitBlueprint({
  trackKey,
  displayName,
  topology,
  showMarkings = true,
}: CircuitBlueprintProps) {
  const spec = getCircuitPath(trackKey);
  const [hoveredSector, setHoveredSector] = useState<'S1' | 'S2' | 'S3' | null>(null);
  const [hoverTip, setHoverTip] = useState<HoverTip | null>(null);

  const geometry = useMemo(() => {
    if (!spec) return null;
    const parsed = parseClosedPolyline(spec.d);
    if (parsed.total <= 0) return null;
    const { pts, cum, total, area, pathD, overpass } = fitTrackToBox(parsed.pts, spec.overpass);
    if (total <= 0) return null;

    const sign = spec.normalSign ?? (area >= 0 ? 1 : -1);
    const isFigure8 = Boolean(spec.overpass);
    const placed: Array<{ x: number; y: number }> = [];

    // Priority 1: S/F
    const sf = smoothedNormalAt(pts, cum, total, spec.sfFrac * total, sign, isFigure8);
    const sfPos = placeNonOverlapping(sf.x, sf.y, sf.nx, sf.ny, 24, placed, undefined, false);

    // Priority 2: DRS 1..N outer parallel rails + detection dots + labels (handle wrapped spans)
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
            const stPos = placeNonOverlapping(st.x, st.y, st.nx, st.ny, 18, placed, -1, true, 22);
            return { ...st, ...stPos };
          })()
        : null;

    // Priority 3: 3-Sector colored ribbons & divider markers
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

    // Priority 4: T1..Tn corner callouts (curated FIA corners or curvature-peak fallback)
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
  }, [spec]);

  if (!spec || !geometry) {
    return (
      <div className="blueprint-canvas blueprint-fallback" role="img" aria-label={`${displayName} outline pending`}>
        <span className="badge badge-amber">TELEMETRY OUTLINE PENDING</span>
        <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
          {topology.circuit_type.toUpperCase()} · {topology.turns ?? '—'} TURNS ·{' '}
          {topology.track_length_km != null ? `${topology.track_length_km} KM` : '—'}
        </div>
      </div>
    );
  }

  const { pathD, overpass, sf, startLine, sectorRibbons, drsRailPaths, drsDetectionPts, drsLabels, sectors, corners } = geometry;

  return (
    <div className="blueprint-canvas chart-tooltip-host" onMouseLeave={() => { setHoveredSector(null); setHoverTip(null); }}>
      {hoverTip && (
        <div className="chart-tooltip mono" role="tooltip" style={{ left: 10, top: 10 }}>
          <span>{hoverTip.title}</span>
          <span className="chart-tooltip-sub">{hoverTip.detail}</span>
        </div>
      )}
      <svg
        viewBox="0 0 800 480"
        className="blueprint-svg"
        role="img"
        aria-label={`${displayName} circuit telemetry blueprint`}
      >
        <defs>
          <pattern id={`bp-grid-${trackKey}`} width="32" height="32" patternUnits="userSpaceOnUse">
            <path
              d="M 32 0 L 0 0 0 32"
              fill="none"
              stroke="rgba(255, 255, 255, 0.04)"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          </pattern>
        </defs>

        <rect x="0" y="0" width="800" height="480" fill="var(--surface-0)" />
        <rect x="0" y="0" width="800" height="480" fill={`url(#bp-grid-${trackKey})`} />

        {/* 1. Base asphalt ribbon */}
        <path
          d={pathD}
          fill="none"
          stroke="var(--surface-3)"
          strokeWidth="9"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />

        {/* 2. 3-Sector colored center ribbons (S1 Red, S2 Cyan, S3 Amber) */}
        <g key={`draw-${trackKey}`}>
          {sectorRibbons.s1.map((sp, idx) => (
            <path
              key={`s1-${idx}`}
              className="bp-sector-ribbon bp-draw"
              pathLength={1}
              d={sp}
              fill="none"
              stroke="var(--red)"
              strokeWidth={hoveredSector === 'S1' ? '5' : '3.2'}
              opacity={hoveredSector && hoveredSector !== 'S1' ? '0.35' : '1'}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              onMouseEnter={() => { setHoveredSector('S1'); setHoverTip({ title: 'SECTOR 1', detail: sectors[0]?.detail ?? 'Fixed spatial sector 1' }); }}
              onMouseLeave={() => { setHoveredSector(null); setHoverTip(null); }}
            />
          ))}
          {sectorRibbons.s2.map((sp, idx) => (
            <path
              key={`s2-${idx}`}
              className="bp-sector-ribbon bp-draw"
              pathLength={1}
              style={{ animationDelay: '0.85s' }}
              d={sp}
              fill="none"
              stroke="var(--cyan)"
              strokeWidth={hoveredSector === 'S2' ? '5' : '3.2'}
              opacity={hoveredSector && hoveredSector !== 'S2' ? '0.35' : '1'}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              onMouseEnter={() => { setHoveredSector('S2'); setHoverTip({ title: 'SECTOR 2', detail: sectors[1]?.detail ?? 'Fixed spatial sector 2' }); }}
              onMouseLeave={() => { setHoveredSector(null); setHoverTip(null); }}
            />
          ))}
          {sectorRibbons.s3.map((sp, idx) => (
            <path
              key={`s3-${idx}`}
              className="bp-sector-ribbon bp-draw"
              pathLength={1}
              style={{ animationDelay: '1.70s' }}
              d={sp}
              fill="none"
              stroke="var(--amber)"
              strokeWidth={hoveredSector === 'S3' ? '5' : '3.2'}
              opacity={hoveredSector && hoveredSector !== 'S3' ? '0.35' : '1'}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              onMouseEnter={() => { setHoveredSector('S3'); setHoverTip({ title: 'SECTOR 3', detail: sectors[2]?.detail ?? 'Fixed spatial sector 3' }); }}
              onMouseLeave={() => { setHoveredSector(null); setHoverTip(null); }}
            />
          ))}
        </g>

        {/* 3. DRS outer parallel rails & detection points */}
        {drsRailPaths.map((rail, idx) => (
          <path
            key={`drs-rail-${trackKey}-${idx}`}
            className="bp-drs-rail bp-drs-reveal svg-focus-target"
            tabIndex={0}
            role="button"
            aria-label={`DRS / Active-Aero zone ${rail.zoneIdx}`}
            d={rail.d}
            fill="none"
            stroke="var(--cyan)"
            strokeWidth="2.5"
            strokeDasharray="6 4"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.95"
            vectorEffect="non-scaling-stroke"
            onMouseEnter={() => setHoverTip({ title: `DRS / AERO ${rail.zoneIdx}`, detail: rail.hasDet ? 'Schematic straight-line zone with detection marker' : 'Schematic straight-line activation reference' })}
            onFocus={() => setHoverTip({ title: `DRS / AERO ${rail.zoneIdx}`, detail: rail.hasDet ? 'Schematic straight-line zone with detection marker' : 'Schematic straight-line activation reference' })}
            onMouseLeave={() => setHoverTip(null)}
            onBlur={() => setHoverTip(null)}
          />
        ))}
        {showMarkings &&
          drsDetectionPts.map((pt, idx) => (
            <g
              key={`drs-det-${trackKey}-${idx}`}
              className="bp-drs-reveal svg-focus-target"
              role="button"
              tabIndex={0}
              aria-label={`DRS ${pt.zoneIdx} detection point`}
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => setHoverTip({ title: `DRS ${pt.zoneIdx} DETECTION`, detail: '1s gap detection line reference' })}
              onFocus={() => setHoverTip({ title: `DRS ${pt.zoneIdx} DETECTION`, detail: '1s gap detection line reference' })}
              onMouseLeave={() => setHoverTip(null)}
              onBlur={() => setHoverTip(null)}
            >
              <circle cx={pt.x} cy={pt.y} r="9" fill="transparent" />
              <circle
                cx={pt.x}
                cy={pt.y}
                r="3.2"
                fill="var(--cyan)"
                stroke="var(--surface-0)"
                strokeWidth="1.5"
              />
            </g>
          ))}

        {/* 4. Optional overpass bridge marker (e.g. Suzuka figure-8 crossover) */}
        {overpass && (
          <g transform={`translate(${overpass.x}, ${overpass.y}) rotate(${overpass.angle})`}>
            <rect x="-14" y="-7" width="28" height="14" fill="var(--surface-0)" opacity="0.9" rx="2" />
            <line
              x1="-14"
              y1="0"
              x2="14"
              y2="0"
              stroke="var(--surface-3)"
              strokeWidth="9"
              vectorEffect="non-scaling-stroke"
            />
            <line
              x1="-14"
              y1="0"
              x2="14"
              y2="0"
              stroke="var(--text-secondary)"
              strokeWidth="2.5"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        )}

        {/* Sector divider ticks (S2/S3 boundary ticks) */}
        {showMarkings &&
          sectors.slice(1).map((sec) => (
            <line
              key={`tick-${sec.text}`}
              x1={sec.tx - sec.nx * 9}
              y1={sec.ty - sec.ny * 9}
              x2={sec.tx + sec.nx * 9}
              y2={sec.ty + sec.ny * 9}
              stroke="var(--text-muted)"
              strokeWidth="1.5"
              strokeDasharray="3 2"
              vectorEffect="non-scaling-stroke"
            />
          ))}

        {/* Staggered race start tick + racing-direction chevron (when distinct from S/F) */}
        {startLine && (() => {
          const tipX = startLine.x + startLine.tx * 9;
          const tipY = startLine.y + startLine.ty * 9;
          const baseX = startLine.x + startLine.tx * 1.5;
          const baseY = startLine.y + startLine.ty * 1.5;
          const chevPts = [
            `${tipX.toFixed(1)},${tipY.toFixed(1)}`,
            `${(baseX + startLine.nx * 5.2).toFixed(1)},${(baseY + startLine.ny * 5.2).toFixed(1)}`,
            `${(baseX - startLine.nx * 5.2).toFixed(1)},${(baseY - startLine.ny * 5.2).toFixed(1)}`,
          ].join(' ');
          return (
            <g className="bp-start-marker" aria-hidden="true">
              <line
                x1={startLine.x - startLine.nx * 11}
                y1={startLine.y - startLine.ny * 11}
                x2={startLine.x + startLine.nx * 11}
                y2={startLine.y + startLine.ny * 11}
                stroke="var(--medal-silver)"
                strokeWidth="2"
                strokeDasharray="2 2"
                vectorEffect="non-scaling-stroke"
              />
              <polygon
                points={chevPts}
                fill="var(--medal-silver)"
                stroke="var(--surface-0)"
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
            </g>
          );
        })()}

        {/* Start / Finish perpendicular tick + ambient pulse ring */}
        <circle
          cx={sf.x}
          cy={sf.y}
          r="9"
          fill="none"
          stroke="var(--red)"
          strokeWidth="1.5"
          className="sf-pulse-ring"
        />
        <line
          x1={sf.x - sf.nx * 14}
          y1={sf.y - sf.ny * 14}
          x2={sf.x + sf.nx * 14}
          y2={sf.y + sf.ny * 14}
          stroke="var(--red)"
          strokeWidth="3"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />

        {/* Telemetry Text Markings Layer with surface-0 halo */}
        {showMarkings && (
          <g fontFamily="var(--font-mono)" textAnchor="middle" dominantBaseline="central" style={{ fontVariantNumeric: 'tabular-nums' }}>
            {corners.map((c) => (
              <g
                key={c.text}
                className="bp-corner-marker svg-focus-target"
                role="button"
                tabIndex={0}
                aria-label={c.detail || c.text}
                onMouseEnter={() => setHoverTip({ title: c.text, detail: c.detail || 'Corner marker' })}
                onFocus={() => setHoverTip({ title: c.text, detail: c.detail || 'Corner marker' })}
                onMouseLeave={() => setHoverTip(null)}
                onBlur={() => setHoverTip(null)}
              >
                {c.leader && (
                  <line
                    x1={c.px}
                    y1={c.py}
                    x2={c.lx}
                    y2={c.ly}
                    stroke="var(--text-muted)"
                    strokeWidth="1"
                    opacity="0.6"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                <text
                  x={c.lx}
                  y={c.ly}
                  fill="var(--text-muted)"
                  fontSize="11"
                  fontWeight="600"
                  paintOrder="stroke"
                  stroke="var(--surface-0)"
                  strokeWidth="4"
                  strokeLinejoin="round"
                >
                  {c.text}
                </text>
              </g>
            ))}

            {sectors.map((sec) => (
              <g
                key={sec.text}
                style={{ cursor: 'pointer' }}
                onMouseEnter={() => {
                  const s = sec.text as 'S1' | 'S2' | 'S3';
                  setHoveredSector(s);
                  setHoverTip({ title: sec.text, detail: sec.detail || 'Fixed spatial sector' });
                }}
                onMouseLeave={() => { setHoveredSector(null); setHoverTip(null); }}
              >
                {sec.leader && (
                  <line
                    x1={sec.px}
                    y1={sec.py}
                    x2={sec.lx}
                    y2={sec.ly}
                    stroke="var(--text-secondary)"
                    strokeWidth="1"
                    opacity="0.55"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                <text
                  x={sec.lx}
                  y={sec.ly}
                  fill="var(--text-secondary)"
                  fontSize="11"
                  fontWeight="700"
                  paintOrder="stroke"
                  stroke="var(--surface-0)"
                  strokeWidth="4"
                  strokeLinejoin="round"
                >
                  {sec.text}
                </text>
              </g>
            ))}

            {drsLabels.map((dl) => (
              <g
                key={dl.text}
                style={{ cursor: 'pointer' }}
                onMouseEnter={() => setHoverTip({ title: dl.text, detail: dl.detail || 'Schematic DRS / Active-Aero zone' })}
                onMouseLeave={() => setHoverTip(null)}
              >
                {dl.leader && (
                  <line
                    x1={dl.px}
                    y1={dl.py}
                    x2={dl.lx}
                    y2={dl.ly}
                    stroke="var(--cyan)"
                    strokeWidth="1"
                    opacity="0.55"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                <text
                  x={dl.lx}
                  y={dl.ly}
                  fill="var(--cyan)"
                  fontSize="11"
                  fontWeight="700"
                  paintOrder="stroke"
                  stroke="var(--surface-0)"
                  strokeWidth="4"
                  strokeLinejoin="round"
                >
                  {dl.text}
                </text>
              </g>
            ))}

            {startLine && (
              <text
                x={startLine.lx}
                y={startLine.ly}
                fill="var(--medal-silver)"
                fontSize="10"
                fontWeight="700"
                letterSpacing="0.06em"
                paintOrder="stroke"
                stroke="var(--surface-0)"
                strokeWidth="4"
                strokeLinejoin="round"
              >
                START
              </text>
            )}

            <text
              x={sf.lx}
              y={sf.ly}
              fill="var(--red-text)"
              fontSize="13"
              fontWeight="700"
              letterSpacing="0.08em"
              paintOrder="stroke"
              stroke="var(--surface-0)"
              strokeWidth="4"
              strokeLinejoin="round"
            >
              S/F
            </text>
          </g>
        )}
      </svg>

      <div className="blueprint-legend mono">
        <span
          style={{ cursor: 'pointer', color: hoveredSector === 'S1' ? 'var(--text)' : undefined }}
          onMouseEnter={() => setHoveredSector('S1')}
          onMouseLeave={() => setHoveredSector(null)}
        >
          <i style={{ background: 'var(--red)' }} /> S1
        </span>
        <span
          style={{ cursor: 'pointer', color: hoveredSector === 'S2' ? 'var(--text)' : undefined }}
          onMouseEnter={() => setHoveredSector('S2')}
          onMouseLeave={() => setHoveredSector(null)}
        >
          <i style={{ background: 'var(--cyan)' }} /> S2
        </span>
        <span
          style={{ cursor: 'pointer', color: hoveredSector === 'S3' ? 'var(--text)' : undefined }}
          onMouseEnter={() => setHoveredSector('S3')}
          onMouseLeave={() => setHoveredSector(null)}
        >
          <i style={{ background: 'var(--amber)' }} /> S3
        </span>
        <span title="Schematic straight-line DRS / 2026 active-aero reference zones">
          <i className="legend-drs-dash" /> DRS/Aero ({topology.drs_zones ?? spec.drsFractions.length})
        </span>
        <span>
          <i className="legend-sf-tick" /> S/F
        </span>
        {startLine && (
          <span>
            <i className="legend-start-tick" /> START
          </span>
        )}
        {showMarkings && corners.length > 0 && (
          <span>
            <i style={{ background: 'var(--text-muted)' }} />{' '}
            {spec.corners && spec.corners.length > 0
              ? `Key Turns (${corners.length}/${topology.turns ?? spec.corners.length})`
              : `Turns (${corners.length})`}
          </span>
        )}
        <span className="blueprint-sector-note">
          {hoveredSector ? (
            <strong style={{ color: hoveredSector === 'S1' ? 'var(--red-text)' : hoveredSector === 'S2' ? 'var(--cyan)' : 'var(--amber)' }}>
              {hoveredSector} ACTIVE
            </strong>
          ) : (
            'Fixed spatial sectors'
          )}
        </span>
      </div>
    </div>
  );
}
