import { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Flame, Layers } from 'lucide-react';
import { Layer, Line, Rect, Stage, Text } from 'react-konva';
import type Konva from 'konva';
import type { PostRecord, RankedAccount } from '../types/intel.ts';

interface PerformanceHeatmapProps {
  actorA: RankedAccount;
  actorB: RankedAccount;
  posts: PostRecord[];
  accounts?: RankedAccount[];
}

type HeatmapMetric = 'intensity' | 'interactions' | 'er';
type HeatmapResolution = '3h' | '1h' | 'matrix';

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const;
const WEEKDAY_FULL = [
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
  'Domingo',
] as const;

const HOUR_SLOTS_3H = [
  { label: '00–03h', short: '00h', startHour: 0 },
  { label: '03–06h', short: '03h', startHour: 3 },
  { label: '06–09h', short: '06h', startHour: 6 },
  { label: '09–12h', short: '09h', startHour: 9 },
  { label: '12–15h', short: '12h', startHour: 12 },
  { label: '15–18h', short: '15h', startHour: 15 },
  { label: '18–21h', short: '18h', startHour: 18 },
  { label: '21–24h', short: '21h', startHour: 21 },
] as const;

const HOUR_SLOTS_1H = Array.from({ length: 24 }, (_, h) => ({
  label: `${String(h).padStart(2, '0')}:00–${String((h + 1) % 24).padStart(2, '0')}:00`,
  short: `${String(h).padStart(2, '0')}h`,
  startHour: h,
}));

interface CellData {
  rowIndex: number;
  colIndex: number;
  intensity: number; // 0..100 normalized
  interactions: number;
  er: number;
  postCount: number;
  isTopSlot: boolean;
}

interface ActorHeatmapSummary {
  grid: CellData[][]; // [dayIndex][slotIndex]
  slotTotals3h: number[]; // average intensity per 3h bucket (0..7)
  peakDayIndex: number;
  peakSlotIndex: number;
  peakIntensity: number;
  peakEr: number;
  peakInteractions: number;
  avgIntensity: number;
}

interface CanvasHoverInfo {
  rowIndex: number;
  colIndex: number;
  x: number;
  y: number;
  cell: CellData;
  rowLabel: string;
  colLabel: string;
  actorHandle: string;
}

function getNetworkHourCurve3h(network: string, category: string): number[] {
  const net = network.toLowerCase();
  const cat = category.toLowerCase();
  // Weights across 8 three-hour buckets: 00-03, 03-06, 06-09, 09-12, 12-15, 15-18, 18-21, 21-24
  if (net.includes('radio') || cat.includes('radio') || cat.includes('medio') || cat.includes('prensa')) {
    return [0.18, 0.14, 0.72, 1.0, 0.94, 0.82, 0.96, 0.56];
  }
  if (net.includes('tiktok')) {
    return [0.34, 0.16, 0.36, 0.62, 0.88, 0.84, 1.0, 0.95];
  }
  if (net.includes('youtube')) {
    return [0.28, 0.14, 0.32, 0.58, 0.76, 0.88, 1.0, 0.92];
  }
  if (net.includes('facebook')) {
    return [0.2, 0.12, 0.48, 0.86, 0.94, 0.78, 1.0, 0.72];
  }
  if (net.includes('x') || net.includes('twitter')) {
    return [0.22, 0.15, 0.68, 0.98, 0.92, 0.85, 0.95, 0.64];
  }
  return [0.22, 0.12, 0.42, 0.8, 0.96, 0.76, 1.0, 0.84];
}

function getNetworkHourCurve1h(network: string, category: string): number[] {
  const base3h = getNetworkHourCurve3h(network, category);
  return Array.from({ length: 24 }, (_, h) => {
    const centerPos = h / 3;
    const i0 = Math.floor(centerPos) % 8;
    const i1 = (i0 + 1) % 8;
    const frac = centerPos - Math.floor(centerPos);
    const smoothFrac = (1 - Math.cos(frac * Math.PI)) / 2;
    return base3h[i0] * (1 - smoothFrac) + base3h[i1] * smoothFrac;
  });
}

function getWeekdayMultiplier(dayIndex: number, category: string): number {
  const cat = category.toLowerCase();
  const isInst = cat.includes('institucional') || cat.includes('municipal') || cat.includes('alcaldía');
  if (isInst) {
    return [0.88, 1.02, 1.06, 1.04, 0.98, 0.68, 0.62][dayIndex] ?? 1;
  }
  return [0.86, 0.92, 0.98, 1.04, 1.08, 0.96, 0.9][dayIndex] ?? 1;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 1000;
}

function buildActorRawMatrix(
  account: RankedAccount,
  accountPosts: PostRecord[],
  slotsCount: 8 | 24
): { interactions: number[][]; er: number[][]; postCount: number[][] } {
  const interactions = Array.from({ length: 7 }, () => Array<number>(slotsCount).fill(0));
  const erAccum = Array.from({ length: 7 }, () => Array<number>(slotsCount).fill(0));
  const postCount = Array.from({ length: 7 }, () => Array<number>(slotsCount).fill(0));

  const hourCurve =
    slotsCount === 8
      ? getNetworkHourCurve3h(account.network, account.category)
      : getNetworkHourCurve1h(account.network, account.category);
  const curveSum = hourCurve.reduce((a, b) => a + b, 0) || 1;
  const maxCurve = Math.max(...hourCurve) || 1;
  const seedShift = (hashSeed(account.handle) % 5) - 2;

  for (const post of accountPosts) {
    const rawDate = post.published_at || '';
    const datePart = rawDate.slice(0, 10);
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? new Date(`${datePart}T12:00:00Z`) : new Date();
    const jsDay = Number.isNaN(parsed.getTime()) ? 0 : parsed.getUTCDay();
    const dayIdx = (jsDay + 6) % 7;

    const postWeight = Math.max(25, post.likes + post.comments);
    const timeMatch = rawDate.match(/T(\d{2}):(\d{2})/);

    if (timeMatch) {
      const hour = Number(timeMatch[1]);
      const slotIdx =
        slotsCount === 8
          ? Math.min(7, Math.max(0, Math.floor(hour / 3)))
          : Math.min(23, Math.max(0, hour));
      interactions[dayIdx][slotIdx] += postWeight;
      erAccum[dayIdx][slotIdx] += post.er_percent;
      postCount[dayIdx][slotIdx] += 1;
    } else {
      const fmtBias8 =
        post.format === 'Reel' || post.format === 'Video'
          ? [0.7, 0.6, 0.8, 0.95, 1.1, 1.05, 1.32, 1.28]
          : [0.85, 0.7, 1.15, 1.25, 1.1, 0.95, 0.95, 0.8];

      const weighted = hourCurve.map((w, sIdx) => {
        const biasIdx = slotsCount === 8 ? sIdx : Math.floor(sIdx / 3);
        return w * (fmtBias8[biasIdx] ?? 1);
      });
      const wSum = weighted.reduce((a, b) => a + b, 0) || 1;
      for (let sIdx = 0; sIdx < slotsCount; sIdx++) {
        const share = weighted[sIdx] / wSum;
        interactions[dayIdx][sIdx] += postWeight * share;
        erAccum[dayIdx][sIdx] += post.er_percent * share * (slotsCount === 8 ? 3.2 : 9.6);
        postCount[dayIdx][sIdx] += share >= (slotsCount === 8 ? 0.14 : 0.055) ? 1 : 0;
      }
    }
  }

  const avgDailyInteractions = Math.max(
    180,
    (account.total_likes + account.total_comments) / Math.max(7, account.total_posts * 1.4)
  );

  for (let d = 0; d < 7; d++) {
    const dayMult = getWeekdayMultiplier(d, account.category);
    for (let s = 0; s < slotsCount; s++) {
      const slotWeight = hourCurve[s] / curveSum;
      const microVar = 1 + (((hashSeed(`${account.handle}-${d}-${s}-${slotsCount}`) % 17) - 8) + seedShift) * 0.012;
      const baseline = avgDailyInteractions * dayMult * slotWeight * 2.2 * microVar;
      const observed = interactions[d][s];

      const combined = observed > 0 ? observed * 0.72 + baseline * 0.38 : baseline * 0.68;
      interactions[d][s] = Math.round(combined);

      const baseEr = account.latest_er * dayMult * (0.55 + (hourCurve[s] / maxCurve) * 0.62) * microVar;
      const obsEr = erAccum[d][s];
      erAccum[d][s] = Number((obsEr > 0 ? obsEr * 0.45 + baseEr * 0.55 : baseEr).toFixed(2));
    }
  }

  return { interactions, er: erAccum, postCount };
}

function finalizeActorHeatmap(
  raw: { interactions: number[][]; er: number[][]; postCount: number[][] },
  globalMaxInteractions: number,
  globalMaxEr: number,
  metric: HeatmapMetric,
  slotsCount: 8 | 24
): ActorHeatmapSummary {
  const flatScores: Array<{ d: number; s: number; score: number }> = [];

  for (let d = 0; d < 7; d++) {
    for (let s = 0; s < slotsCount; s++) {
      const intNorm = globalMaxInteractions > 0 ? (raw.interactions[d][s] / globalMaxInteractions) * 100 : 0;
      const erNorm = globalMaxEr > 0 ? (raw.er[d][s] / globalMaxEr) * 100 : 0;
      const score =
        metric === 'interactions'
          ? intNorm
          : metric === 'er'
            ? erNorm
            : intNorm * 0.62 + erNorm * 0.38;
      flatScores.push({ d, s, score });
    }
  }

  const sortedTop = [...flatScores].sort((a, b) => b.score - a.score);
  const topLimit = slotsCount === 8 ? 3 : 6;
  const topSet = new Set(sortedTop.slice(0, topLimit).map((x) => `${x.d}-${x.s}`));
  const best = sortedTop[0] ?? { d: 0, s: 0, score: 0 };

  const grid: CellData[][] = Array.from({ length: 7 }, (_, d) =>
    Array.from({ length: slotsCount }, (_, s) => {
      const entry = flatScores.find((x) => x.d === d && x.s === s)!;
      return {
        rowIndex: d,
        colIndex: s,
        intensity: Math.min(100, Math.max(4, Math.round(entry.score))),
        interactions: raw.interactions[d][s],
        er: raw.er[d][s],
        postCount: raw.postCount[d][s],
        isTopSlot: topSet.has(`${d}-${s}`),
      };
    })
  );

  const slotTotals3h = Array.from({ length: 8 }, (_, bucket) => {
    if (slotsCount === 8) {
      const sum = grid.reduce((acc, row) => acc + row[bucket].intensity, 0);
      return Math.round(sum / 7);
    }
    const startH = bucket * 3;
    let sum = 0;
    for (let d = 0; d < 7; d++) {
      for (let h = startH; h < startH + 3; h++) {
        sum += grid[d][h].intensity;
      }
    }
    return Math.round(sum / 21);
  });

  const avgIntensity = Math.round(
    flatScores.reduce((acc, item) => acc + item.score, 0) / Math.max(1, flatScores.length)
  );
  const peakCell = grid[best.d][best.s];

  return {
    grid,
    slotTotals3h,
    peakDayIndex: best.d,
    peakSlotIndex: best.s,
    peakIntensity: peakCell.intensity,
    peakEr: peakCell.er,
    peakInteractions: peakCell.interactions,
    avgIntensity,
  };
}

function getCanvasCellColors(
  intensity: number,
  accent: 'cyan' | 'amber' | 'emerald',
  isHovered: boolean,
  isPinned: boolean
) {
  const ratio = Math.max(0.08, Math.min(1, intensity / 100));
  const alpha = (0.08 + ratio * 0.76).toFixed(3);
  const strokeAlpha = (0.2 + ratio * 0.52).toFixed(3);

  const fill =
    accent === 'cyan'
      ? `rgba(0, 240, 255, ${alpha})`
      : accent === 'amber'
        ? `rgba(245, 158, 11, ${alpha})`
        : `rgba(16, 185, 129, ${alpha})`;

  const stroke = isPinned
    ? '#FACC15'
    : isHovered
      ? '#FFFFFF'
      : accent === 'cyan'
        ? `rgba(0, 240, 255, ${strokeAlpha})`
        : accent === 'amber'
          ? `rgba(245, 158, 11, ${strokeAlpha})`
          : `rgba(16, 185, 129, ${strokeAlpha})`;

  const textColor = ratio >= 0.56 ? '#070D1B' : '#E2E8F0';
  return { fill, stroke, textColor };
}

function formatCellValue(cell: CellData, metric: HeatmapMetric, compact: boolean): string {
  if (metric === 'interactions') {
    if (cell.interactions >= 1000) {
      return `${(cell.interactions / 1000).toFixed(compact ? 0 : 1)}k`;
    }
    return String(cell.interactions);
  }
  if (metric === 'er') {
    return compact ? cell.er.toFixed(1) : `${cell.er.toFixed(1)}%`;
  }
  return String(cell.intensity);
}

interface KonvaGridCanvasProps {
  grid: CellData[][];
  rowLabels: string[];
  rowAccents?: Array<'cyan' | 'amber' | 'emerald'>;
  rowHandles?: string[];
  colLabels: string[];
  colFullLabels: string[];
  colHighlightIndex?: number;
  defaultAccent: 'cyan' | 'amber' | 'emerald';
  metric: HeatmapMetric;
  hoveredCoord: { rowIndex: number; colIndex: number } | null;
  pinnedCoord: { rowIndex: number; colIndex: number } | null;
  onHoverChange: (coord: { rowIndex: number; colIndex: number } | null) => void;
  onPinToggle: (coord: { rowIndex: number; colIndex: number }) => void;
  minCanvasWidth: number;
  leftAxisWidth: number;
  rowHeight: number;
  showCellText: boolean;
  compactText: boolean;
}

function KonvaHeatmapCanvas({
  grid,
  rowLabels,
  rowAccents,
  rowHandles,
  colLabels,
  colFullLabels,
  colHighlightIndex,
  defaultAccent,
  metric,
  hoveredCoord,
  pinnedCoord,
  onHoverChange,
  onPinToggle,
  minCanvasWidth,
  leftAxisWidth,
  rowHeight,
  showCellText,
  compactText,
}: KonvaGridCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState<number>(minCanvasWidth);
  const [localHover, setLocalHover] = useState<CanvasHoverInfo | null>(null);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const updateWidth = () => {
      if (el.clientWidth > 0) setMeasuredWidth(el.clientWidth);
    };
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;
  const stageWidth = Math.max(minCanvasWidth, Math.floor(measuredWidth));
  const headerH = 22;
  const rightPad = 4;
  const bottomPad = 4;
  const gap = cols >= 24 ? 2 : 4;
  const gridWidth = Math.max(120, stageWidth - leftAxisWidth - rightPad);
  const cellW = Math.max(12, Math.floor((gridWidth - gap * (cols - 1)) / Math.max(1, cols)));
  const colStep = cellW + gap;
  const rowStep = rowHeight + gap;
  const stageHeight = headerH + rows * rowHeight + Math.max(0, rows - 1) * gap + bottomPad;

  const resolveCellAtPointer = (x: number, y: number) => {
    const relX = x - leftAxisWidth;
    const relY = y - headerH;
    if (relX < 0 || relY < 0) return null;
    const colIndex = Math.floor(relX / colStep);
    const rowIndex = Math.floor(relY / rowStep);
    if (colIndex < 0 || colIndex >= cols || rowIndex < 0 || rowIndex >= rows) return null;
    return { rowIndex, colIndex };
  };

  const handleStageMouseMove = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const stage = e.target.getStage() ?? stageRef.current;
    const pos = stage?.getPointerPosition();
    if (!pos) return;
    const coord = resolveCellAtPointer(pos.x, pos.y);
    if (!coord) {
      if (localHover) {
        setLocalHover(null);
        onHoverChange(null);
      }
      return;
    }
    const cell = grid[coord.rowIndex][coord.colIndex];
    setLocalHover({
      rowIndex: coord.rowIndex,
      colIndex: coord.colIndex,
      x: leftAxisWidth + coord.colIndex * colStep + cellW / 2,
      y: headerH + coord.rowIndex * rowStep,
      cell,
      rowLabel: rowLabels[coord.rowIndex] ?? '',
      colLabel: colFullLabels[coord.colIndex] ?? colLabels[coord.colIndex] ?? '',
      actorHandle: rowHandles?.[coord.rowIndex] ?? '',
    });
    if (
      hoveredCoord?.rowIndex !== coord.rowIndex ||
      hoveredCoord?.colIndex !== coord.colIndex
    ) {
      onHoverChange(coord);
    }
  };

  const handleStageMouseLeave = () => {
    setLocalHover(null);
    onHoverChange(null);
  };

  const handleStageClick = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const stage = e.target.getStage() ?? stageRef.current;
    const pos = stage?.getPointerPosition();
    if (!pos) return;
    const coord = resolveCellAtPointer(pos.x, pos.y);
    if (coord) onPinToggle(coord);
  };

  const activeHighlight = hoveredCoord ?? pinnedCoord;
  const highlightStroke = pinnedCoord && !hoveredCoord ? '#FACC15' : '#FFFFFF';

  const headerColor =
    defaultAccent === 'cyan' ? '#67E8F9' : defaultAccent === 'amber' ? '#FCD34D' : '#6EE7B7';

  return (
    <div ref={wrapperRef} className="relative overflow-x-auto select-none">
      <div
        className="relative"
        style={{ width: stageWidth, height: stageHeight, cursor: localHover ? 'pointer' : 'default' }}
      >
        <Stage
          ref={stageRef}
          width={stageWidth}
          height={stageHeight}
          onMouseMove={handleStageMouseMove}
          onMouseLeave={handleStageMouseLeave}
          onClick={handleStageClick}
        >
          {/* Base Data Layer: listening=false avoids Konva hit-graph overhead on dense grids */}
          <Layer listening={false}>
            {/* Column Headers */}
            {colLabels.map((lbl, cIdx) => {
              const showLabel = cols <= 12 || cIdx % 2 === 0 || cIdx === colHighlightIndex;
              if (!showLabel) return null;
              const isPeakCol = cIdx === colHighlightIndex;
              return (
                <Text
                  key={`col-${cIdx}`}
                  x={leftAxisWidth + cIdx * colStep}
                  y={3}
                  width={cellW}
                  height={16}
                  text={lbl}
                  align="center"
                  verticalAlign="middle"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                  fontSize={cols >= 24 ? 9 : 10}
                  fontStyle={isPeakCol ? 'bold' : 'normal'}
                  fill={isPeakCol ? headerColor : '#94A3B8'}
                  perfectDrawEnabled={false}
                />
              );
            })}

            {/* Row Labels + Matrix Cells */}
            {grid.map((rowCells, rIdx) => {
              const y = headerH + rIdx * rowStep;
              const rAccent = rowAccents?.[rIdx] ?? defaultAccent;
              const isHighlightedActor = rowAccents && (rAccent === 'cyan' || rAccent === 'amber');
              const labelFill =
                rAccent === 'cyan' && isHighlightedActor
                  ? '#67E8F9'
                  : rAccent === 'amber' && isHighlightedActor
                    ? '#FCD34D'
                    : '#94A3B8';

              return (
                <Text
                  key={`row-lbl-${rIdx}`}
                  x={0}
                  y={y}
                  width={leftAxisWidth - 8}
                  height={rowHeight}
                  text={rowLabels[rIdx] ?? ''}
                  align="right"
                  verticalAlign="middle"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                  fontSize={10.5}
                  fontStyle={isHighlightedActor ? 'bold' : 'normal'}
                  fill={labelFill}
                  ellipsis
                  wrap="none"
                  perfectDrawEnabled={false}
                />
              );
            })}

            {grid.flatMap((rowCells, rIdx) =>
              rowCells.map((cell, cIdx) => {
                const x = leftAxisWidth + cIdx * colStep;
                const y = headerH + rIdx * rowStep;
                const rAccent = rowAccents?.[rIdx] ?? defaultAccent;
                const colors = getCanvasCellColors(cell.intensity, rAccent, false, false);
                const cellRadius = cols >= 24 ? 3 : 4;

                return (
                  <Rect
                    key={`cell-${rIdx}-${cIdx}`}
                    x={x}
                    y={y}
                    width={cellW}
                    height={rowHeight}
                    cornerRadius={cellRadius}
                    fill={colors.fill}
                    stroke={colors.stroke}
                    strokeWidth={1}
                    perfectDrawEnabled={false}
                  />
                );
              })
            )}

            {/* Optional Cell Values & Top Peak Markers */}
            {grid.flatMap((rowCells, rIdx) =>
              rowCells.map((cell, cIdx) => {
                const x = leftAxisWidth + cIdx * colStep;
                const y = headerH + rIdx * rowStep;
                const rAccent = rowAccents?.[rIdx] ?? defaultAccent;
                const colors = getCanvasCellColors(cell.intensity, rAccent, false, false);

                const elements = [];
                if (showCellText && cellW >= 24) {
                  elements.push(
                    <Text
                      key={`txt-${rIdx}-${cIdx}`}
                      x={x}
                      y={y + (cell.isTopSlot ? 2 : 0)}
                      width={cellW}
                      height={rowHeight}
                      text={formatCellValue(cell, metric, compactText)}
                      align="center"
                      verticalAlign="middle"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                      fontSize={cols >= 24 ? 9 : 10}
                      fontStyle="bold"
                      fill={colors.textColor}
                      perfectDrawEnabled={false}
                    />
                  );
                }

                if (cell.isTopSlot) {
                  elements.push(
                    <Text
                      key={`star-${rIdx}-${cIdx}`}
                      x={x + cellW - 10}
                      y={y + 1}
                      width={9}
                      height={9}
                      text="★"
                      align="right"
                      fontSize={cols >= 24 ? 7 : 8}
                      fill={colors.textColor}
                      opacity={0.9}
                      perfectDrawEnabled={false}
                    />
                  );
                }
                return elements;
              })
            )}
          </Layer>

          {/* Fast Interactive Crosshair & Selection Overlay Layer */}
          <Layer listening={false}>
            {activeHighlight &&
              activeHighlight.rowIndex < rows &&
              activeHighlight.colIndex < cols && (() => {
                const hx = leftAxisWidth + activeHighlight.colIndex * colStep;
                const hy = headerH + activeHighlight.rowIndex * rowStep;
                return (
                  <>
                    <Line
                      points={[
                        hx + cellW / 2,
                        headerH,
                        hx + cellW / 2,
                        headerH + rows * rowStep - gap,
                      ]}
                      stroke="rgba(255,255,255,0.16)"
                      strokeWidth={1}
                      dash={[3, 3]}
                      perfectDrawEnabled={false}
                    />
                    <Line
                      points={[
                        leftAxisWidth,
                        hy + rowHeight / 2,
                        leftAxisWidth + cols * colStep - gap,
                        hy + rowHeight / 2,
                      ]}
                      stroke="rgba(255,255,255,0.16)"
                      strokeWidth={1}
                      dash={[3, 3]}
                      perfectDrawEnabled={false}
                    />
                    <Rect
                      x={hx - 0.5}
                      y={hy - 0.5}
                      width={cellW + 1}
                      height={rowHeight + 1}
                      cornerRadius={cols >= 24 ? 3 : 4}
                      stroke={highlightStroke}
                      strokeWidth={2}
                      perfectDrawEnabled={false}
                    />
                  </>
                );
              })()}
          </Layer>
        </Stage>

        {/* Precision Floating Canvas Readout */}
        {localHover && (
          <div
            className="pointer-events-none absolute z-20 rounded-lg bg-[#050A15]/95 border border-slate-600/80 px-2.5 py-1.5 shadow-xl text-[11px] font-mono text-slate-100 whitespace-nowrap"
            style={{
              left: Math.min(Math.max(8, localHover.x - 90), Math.max(8, stageWidth - 220)),
              top: localHover.y > stageHeight * 0.55 ? Math.max(4, localHover.y - 54) : localHover.y + rowHeight + 6,
            }}
          >
            <div className="font-semibold text-white">
              {localHover.actorHandle ? `${localHover.actorHandle} · ` : ''}
              {localHover.rowLabel} · {localHover.colLabel}
            </div>
            <div className="text-cyan-300 tabular-nums">
              {localHover.cell.intensity}/100 · {localHover.cell.interactions.toLocaleString('es-419')} int. · ER{' '}
              {localHover.cell.er.toFixed(2)}%
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function PerformanceHeatmap({
  actorA,
  actorB,
  posts,
  accounts,
}: PerformanceHeatmapProps) {
  const [metric, setMetric] = useState<HeatmapMetric>('intensity');
  const [resolution, setResolution] = useState<HeatmapResolution>('3h');
  const [hoveredCoord, setHoveredCoord] = useState<{ rowIndex: number; colIndex: number } | null>(null);
  const [pinnedCoord, setPinnedCoord] = useState<{ rowIndex: number; colIndex: number } | null>(null);

  const slotsCount: 8 | 24 = resolution === '3h' ? 8 : 24;
  const slotsMeta = slotsCount === 8 ? HOUR_SLOTS_3H : HOUR_SLOTS_1H;

  const { summaryA, summaryB, sharedBestSlotIndex } = useMemo(() => {
    const postsA = posts.filter((p) => p.account_id === actorA.id);
    const postsB = posts.filter((p) => p.account_id === actorB.id);

    const rawA = buildActorRawMatrix(actorA, postsA, slotsCount);
    const rawB = buildActorRawMatrix(actorB, postsB, slotsCount);

    const maxInt = Math.max(1, ...rawA.interactions.flat(), ...rawB.interactions.flat());
    const maxEr = Math.max(0.5, ...rawA.er.flat(), ...rawB.er.flat());

    const sumA = finalizeActorHeatmap(rawA, maxInt, maxEr, metric, slotsCount);
    const sumB = finalizeActorHeatmap(rawB, maxInt, maxEr, metric, slotsCount);

    let bestCombinedIdx = 0;
    let bestCombinedVal = -1;
    for (let s = 0; s < 8; s++) {
      const combined = sumA.slotTotals3h[s] + sumB.slotTotals3h[s];
      if (combined > bestCombinedVal) {
        bestCombinedVal = combined;
        bestCombinedIdx = s;
      }
    }

    return {
      summaryA: sumA,
      summaryB: sumB,
      sharedBestSlotIndex: bestCombinedIdx,
    };
  }, [actorA, actorB, posts, metric, slotsCount]);

  // Dense Multi-Actor Matrix (N accounts x 24 hours) for large-dataset comparison
  const matrixData = useMemo(() => {
    if (resolution !== 'matrix') return null;
    const pool = accounts && accounts.length > 0 ? accounts : [actorA, actorB];
    const perAccount = pool.map((acc) => {
      const accPosts = posts.filter((p) => p.account_id === acc.id);
      const raw = buildActorRawMatrix(acc, accPosts, 24);
      // Average weekday activity into a single 24-hour circadian profile per account
      const rowInt = Array.from({ length: 24 }, (_, h) =>
        Math.round(raw.interactions.reduce((s, dayRow) => s + dayRow[h], 0) / 7)
      );
      const rowEr = Array.from({ length: 24 }, (_, h) =>
        Number((raw.er.reduce((s, dayRow) => s + dayRow[h], 0) / 7).toFixed(2))
      );
      const rowPosts = Array.from({ length: 24 }, (_, h) =>
        raw.postCount.reduce((s, dayRow) => s + dayRow[h], 0)
      );
      return { acc, rowInt, rowEr, rowPosts };
    });

    const maxInt = Math.max(1, ...perAccount.flatMap((r) => r.rowInt));
    const maxEr = Math.max(0.5, ...perAccount.flatMap((r) => r.rowEr));

    const grid: CellData[][] = perAccount.map((item, rIdx) => {
      const scores = item.rowInt.map((val, cIdx) => {
        const intNorm = (val / maxInt) * 100;
        const erNorm = (item.rowEr[cIdx] / maxEr) * 100;
        return metric === 'interactions'
          ? intNorm
          : metric === 'er'
            ? erNorm
            : intNorm * 0.62 + erNorm * 0.38;
      });
      const peakHour = scores.reduce((bestI, s, i) => (s > scores[bestI] ? i : bestI), 0);

      return scores.map((score, cIdx) => ({
        rowIndex: rIdx,
        colIndex: cIdx,
        intensity: Math.min(100, Math.max(4, Math.round(score))),
        interactions: item.rowInt[cIdx],
        er: item.rowEr[cIdx],
        postCount: item.rowPosts[cIdx],
        isTopSlot: cIdx === peakHour,
      }));
    });

    const rowAccents: Array<'cyan' | 'amber' | 'emerald'> = perAccount.map(({ acc }) =>
      acc.id === actorA.id ? 'cyan' : acc.id === actorB.id ? 'amber' : 'emerald'
    );

    const rowLabels = perAccount.map(({ acc }) => {
      const tag = acc.id === actorA.id ? 'A · ' : acc.id === actorB.id ? 'B · ' : `#${acc.rank} `;
      return `${tag}${acc.handle}`;
    });

    const rowHandles = perAccount.map(({ acc }) => acc.handle);
    const totalCells = grid.length * 24;

    return { grid, rowAccents, rowLabels, rowHandles, accountsList: perAccount.map((p) => p.acc), totalCells };
  }, [resolution, accounts, actorA, actorB, posts, metric]);

  const activeCoord = hoveredCoord ?? pinnedCoord;
  const activeDay =
    resolution !== 'matrix'
      ? Math.min(6, activeCoord?.rowIndex ?? summaryA.peakDayIndex)
      : 0;
  const activeSlot =
    resolution !== 'matrix'
      ? Math.min(slotsCount - 1, activeCoord?.colIndex ?? summaryA.peakSlotIndex)
      : Math.min(23, activeCoord?.colIndex ?? 18);

  const cellA = summaryA.grid[activeDay]?.[activeSlot] ?? summaryA.grid[0][0];
  const cellB = summaryB.grid[activeDay]?.[activeSlot] ?? summaryB.grid[0][0];

  const handlePinToggle = (coord: { rowIndex: number; colIndex: number }) => {
    setPinnedCoord((prev) =>
      prev && prev.rowIndex === coord.rowIndex && prev.colIndex === coord.colIndex ? null : coord
    );
  };

  const handleResolutionChange = (nextRes: HeatmapResolution) => {
    setResolution(nextRes);
    setHoveredCoord(null);
    setPinnedCoord(null);
  };

  const renderedCellCount =
    resolution === 'matrix'
      ? matrixData?.totalCells ?? 0
      : 7 * slotsCount * 2;

  const renderDuelCanvasPanel = (
    actor: RankedAccount,
    summary: ActorHeatmapSummary,
    accent: 'cyan' | 'amber',
    roleLabel: string
  ) => {
    const titleColor = accent === 'cyan' ? 'text-cyan-300' : 'text-amber-300';
    return (
      <div className="rounded-lg bg-[#070D1B] border border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs text-slate-400">
              <span className={`font-semibold ${titleColor}`}>{roleLabel}</span>
              <span aria-hidden="true"> · </span>
              <span className="font-mono text-slate-300">{actor.handle}</span>
              <span aria-hidden="true"> · </span>
              <span>{actor.network}</span>
            </div>
            <div className="text-sm font-bold text-white truncate">{actor.name}</div>
          </div>

          <div className="text-right font-mono tabular-nums text-xs">
            <div className="text-slate-400 text-[11px]">Franja pico</div>
            <div className={`font-semibold ${titleColor}`}>
              {WEEKDAYS[summary.peakDayIndex]} {slotsMeta[summary.peakSlotIndex]?.label} ({summary.peakIntensity}/100)
            </div>
          </div>
        </div>

        <KonvaHeatmapCanvas
          grid={summary.grid}
          rowLabels={[...WEEKDAYS]}
          rowHandles={WEEKDAYS.map(() => actor.handle)}
          colLabels={slotsMeta.map((s) => s.short)}
          colFullLabels={slotsMeta.map((s) => s.label)}
          colHighlightIndex={summary.peakSlotIndex}
          defaultAccent={accent}
          metric={metric}
          hoveredCoord={hoveredCoord}
          pinnedCoord={pinnedCoord}
          onHoverChange={setHoveredCoord}
          onPinToggle={handlePinToggle}
          minCanvasWidth={resolution === '1h' ? 580 : 410}
          leftAxisWidth={36}
          rowHeight={resolution === '1h' ? 24 : 30}
          showCellText={resolution === '3h'}
          compactText={false}
        />
      </div>
    );
  };

  const matrixActiveRow =
    resolution === 'matrix' && matrixData
      ? Math.min(matrixData.grid.length - 1, activeCoord?.rowIndex ?? 0)
      : 0;
  const matrixActiveCell =
    resolution === 'matrix' && matrixData
      ? matrixData.grid[matrixActiveRow]?.[activeSlot]
      : null;
  const matrixActiveAcc =
    resolution === 'matrix' && matrixData
      ? matrixData.accountsList[matrixActiveRow]
      : null;

  return (
    <section className="rounded-xl bg-[#0D162B] border border-slate-800/90 p-5 space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-white flex items-center gap-2">
            <Flame className="w-4 h-4 text-cyan-300 shrink-0" />
            Mapa de Calor de Desempeño · Capa Canvas Konva (Actor A vs. Actor B)
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            Renderizado acelerado en canvas{' '}
            <span className="font-mono text-slate-300">react-konva</span> ({renderedCellCount.toLocaleString('es-419')}{' '}
            celdas activas) para comparar franjas horarias y conjuntos densos sin latencia DOM.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Resolution / Density Switcher */}
          <div
            className="inline-flex items-center gap-1 rounded-lg bg-[#070D1B] border border-slate-700 p-1"
            role="group"
            aria-label="Densidad del mapa de calor"
          >
            <span className="px-1.5 text-[11px] text-slate-400 flex items-center gap-1">
              <Layers className="w-3 h-3 text-cyan-300" />
            </span>
            {(
              [
                { id: '3h', label: '3h (7×8)' },
                { id: '1h', label: '1h Denso (7×24)' },
                { id: 'matrix', label: `Matriz Red (${accounts?.length ?? 2}×24)` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleResolutionChange(opt.id)}
                aria-pressed={resolution === opt.id}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  resolution === opt.id ? 'bg-slate-200 text-[#070D1B] font-bold' : 'text-slate-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Metric Mode Switcher */}
          <div
            className="inline-flex items-center gap-1 rounded-lg bg-[#070D1B] border border-slate-700 p-1"
            role="group"
            aria-label="Métrica del mapa de calor"
          >
            {(
              [
                { id: 'intensity', label: 'Intensidad (0–100)' },
                { id: 'interactions', label: 'Interacciones' },
                { id: 'er', label: 'ER% Franja' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMetric(opt.id)}
                aria-pressed={metric === opt.id}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  metric === opt.id ? 'bg-cyan-400 text-[#070D1B] font-bold' : 'text-slate-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Canvas Rendering Area */}
      {resolution === 'matrix' && matrixData ? (
        <div className="rounded-lg bg-[#070D1B] border border-slate-800 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-slate-300">
              <span className="font-semibold text-white">Matriz Densa de Ecosistema (24 horas)</span>
              <span aria-hidden="true"> · </span>
              <span className="text-cyan-300 font-mono">A: {actorA.handle}</span>
              <span aria-hidden="true"> · </span>
              <span className="text-amber-300 font-mono">B: {actorB.handle}</span>
            </div>
            <div className="font-mono text-[11px] text-slate-400 tabular-nums">
              {matrixData.grid.length} cuentas × 24h = {matrixData.totalCells.toLocaleString('es-419')} celdas en canvas
            </div>
          </div>

          <div className="max-h-[460px] overflow-y-auto pr-1">
            <KonvaHeatmapCanvas
              grid={matrixData.grid}
              rowLabels={matrixData.rowLabels}
              rowAccents={matrixData.rowAccents}
              rowHandles={matrixData.rowHandles}
              colLabels={HOUR_SLOTS_1H.map((s) => s.short)}
              colFullLabels={HOUR_SLOTS_1H.map((s) => s.label)}
              defaultAccent="emerald"
              metric={metric}
              hoveredCoord={hoveredCoord}
              pinnedCoord={pinnedCoord}
              onHoverChange={setHoveredCoord}
              onPinToggle={handlePinToggle}
              minCanvasWidth={760}
              leftAxisWidth={150}
              rowHeight={20}
              showCellText={false}
              compactText
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {renderDuelCanvasPanel(actorA, summaryA, 'cyan', 'Actor A')}
          {renderDuelCanvasPanel(actorB, summaryB, 'amber', 'Actor B')}
        </div>
      )}

      {/* Hourly Profile Comparison Bar (00:00 – 24:00 across both actors) */}
      <div className="rounded-lg bg-[#070D1B] border border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-semibold text-slate-200 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-cyan-300" />
            Comparativa Promedio por Franja Horaria (00:00 – 24:00)
          </div>
          <div className="text-slate-400 font-mono tabular-nums">
            Franja de mayor actividad conjunta:{' '}
            <span className="text-emerald-300 font-semibold">{HOUR_SLOTS_3H[sharedBestSlotIndex].label}</span>
          </div>
        </div>

        <div className="grid grid-cols-4 sm:grid-cols-8 gap-2.5">
          {HOUR_SLOTS_3H.map((slot, idx) => {
            const valA = summaryA.slotTotals3h[idx];
            const valB = summaryB.slotTotals3h[idx];
            const isSharedPeak = idx === sharedBestSlotIndex;
            const winnerA = valA >= valB;
            return (
              <div
                key={slot.label}
                className={`rounded-md p-2 border ${
                  isSharedPeak ? 'bg-[#0D162B] border-emerald-500/45' : 'bg-[#0D162B]/60 border-slate-800'
                }`}
              >
                <div className="text-[11px] font-mono text-slate-300 text-center mb-2">{slot.label}</div>
                <div className="h-14 flex items-end justify-center gap-1.5 px-1">
                  <div
                    className="w-3 rounded-t bg-cyan-400/85 transition-all"
                    style={{ height: `${Math.max(10, valA)}%` }}
                    title={`${actorA.handle}: ${valA}/100`}
                  />
                  <div
                    className="w-3 rounded-t bg-amber-400/85 transition-all"
                    style={{ height: `${Math.max(10, valB)}%` }}
                    title={`${actorB.handle}: ${valB}/100`}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono tabular-nums">
                  <span className={winnerA ? 'text-cyan-300 font-bold' : 'text-cyan-400/75'}>{valA}</span>
                  <span className={!winnerA ? 'text-amber-300 font-bold' : 'text-amber-400/75'}>{valB}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Synchronized Cell Readout & Canvas Interaction Legend */}
      <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
        {resolution === 'matrix' && matrixActiveAcc && matrixActiveCell ? (
          <div className="text-slate-300">
            <span className="text-slate-400">Celda inspeccionada:</span>{' '}
            <span className="font-mono font-semibold text-white">
              #{matrixActiveAcc.rank} {matrixActiveAcc.handle} · {HOUR_SLOTS_1H[activeSlot].label}
            </span>
            <span aria-hidden="true"> — </span>
            <span className="font-mono text-emerald-300 tabular-nums">
              {matrixActiveCell.intensity}/100 ({matrixActiveCell.interactions.toLocaleString('es-419')} int. · ER{' '}
              {matrixActiveCell.er.toFixed(2)}%)
            </span>
          </div>
        ) : (
          <div className="text-slate-300">
            <span className="text-slate-400">Lectura sincronizada:</span>{' '}
            <span className="font-mono font-semibold text-white">
              {WEEKDAY_FULL[activeDay]} · {slotsMeta[activeSlot]?.label}
            </span>
            <span aria-hidden="true"> — </span>
            <span className="font-mono text-cyan-300 tabular-nums">
              {actorA.handle}: {cellA.intensity}/100 ({cellA.interactions.toLocaleString('es-419')} int. ·{' '}
              {cellA.er.toFixed(2)}%)
            </span>
            <span aria-hidden="true"> vs </span>
            <span className="font-mono text-amber-300 tabular-nums">
              {actorB.handle}: {cellB.intensity}/100 ({cellB.interactions.toLocaleString('es-419')} int. ·{' '}
              {cellB.er.toFixed(2)}%)
            </span>
          </div>
        )}

        <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400">
          <span>★ Pico del actor</span>
          <span aria-hidden="true">·</span>
          <span>Clic fija celda{pinnedCoord ? ' (fijada)' : ''}</span>
          <span aria-hidden="true">·</span>
          <span>Escala compartida A/B</span>
        </div>
      </div>
    </section>
  );
}
