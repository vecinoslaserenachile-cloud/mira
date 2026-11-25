export interface RegressionPointInput {
  index: number;
  label: string;
  value: number;
}

export interface ForecastDayPoint {
  dayOffset: number; // 1..7
  label: string; // "+1d" .. "+7d"
  xIndex: number; // lastIndex + dayOffset / 7
  projectedValue: number;
}

export interface LinearTrendProjection {
  slopePerWeek: number;
  slopePerDay: number;
  intercept: number;
  rSquared: number;
  sampleSize: number;
  lastIndex: number;
  lastObservedValue: number;
  projectedDay7Value: number;
  deltaFromLast: number;
  deltaPercent: number;
  direction: 'alcista' | 'estable' | 'bajista';
  trendPoints: Array<{ xIndex: number; fittedValue: number }>;
  forecastDays: ForecastDayPoint[];
}

export function computeLinearTrendProjection(
  points: RegressionPointInput[],
  options?: { fallbackValue?: number; maxValue?: number }
): LinearTrendProjection {
  const maxVal = options?.maxValue ?? Number.POSITIVE_INFINITY;
  const clampVal = (v: number) => Math.max(0, Math.min(maxVal, v));

  const validPoints = points.filter((p) => Number.isFinite(p.value) && p.value > 0);
  const lastIndex = points.length > 0 ? points[points.length - 1].index : 3;
  const lastPoint = validPoints[validPoints.length - 1] ?? points[points.length - 1];
  const lastObservedValue =
    lastPoint && lastPoint.value > 0 ? lastPoint.value : Math.max(0, options?.fallbackValue ?? 0);

  if (validPoints.length < 2) {
    const flatVal = clampVal(lastObservedValue);
    const forecastDays: ForecastDayPoint[] = Array.from({ length: 7 }, (_, i) => {
      const dayOffset = i + 1;
      return {
        dayOffset,
        label: `+${dayOffset}d`,
        xIndex: lastIndex + dayOffset / 7,
        projectedValue: Number(flatVal.toFixed(3)),
      };
    });

    return {
      slopePerWeek: 0,
      slopePerDay: 0,
      intercept: flatVal,
      rSquared: validPoints.length === 1 ? 1 : 0,
      sampleSize: validPoints.length,
      lastIndex,
      lastObservedValue,
      projectedDay7Value: Number(flatVal.toFixed(3)),
      deltaFromLast: 0,
      deltaPercent: 0,
      direction: 'estable',
      trendPoints: points.map((p) => ({ xIndex: p.index, fittedValue: flatVal })),
      forecastDays,
    };
  }

  const n = validPoints.length;
  const meanX = validPoints.reduce((sum, p) => sum + p.index, 0) / n;
  const meanY = validPoints.reduce((sum, p) => sum + p.value, 0) / n;

  let ssXX = 0;
  let ssXY = 0;
  let ssYY = 0;
  for (const p of validPoints) {
    const dx = p.index - meanX;
    const dy = p.value - meanY;
    ssXX += dx * dx;
    ssXY += dx * dy;
    ssYY += dy * dy;
  }

  const slopePerWeek = ssXX > 0 ? ssXY / ssXX : 0;
  const intercept = meanY - slopePerWeek * meanX;

  let ssRes = 0;
  for (const p of validPoints) {
    const predicted = slopePerWeek * p.index + intercept;
    const err = p.value - predicted;
    ssRes += err * err;
  }
  const rSquared = ssYY > 1e-9 ? Math.max(0, Math.min(1, 1 - ssRes / ssYY)) : 1;

  const trendPoints = points.map((p) => ({
    xIndex: p.index,
    fittedValue: Number(clampVal(slopePerWeek * p.index + intercept).toFixed(3)),
  }));

  const forecastDays: ForecastDayPoint[] = Array.from({ length: 7 }, (_, i) => {
    const dayOffset = i + 1;
    const xIndex = lastIndex + dayOffset / 7;
    return {
      dayOffset,
      label: `+${dayOffset}d`,
      xIndex,
      projectedValue: Number(clampVal(slopePerWeek * xIndex + intercept).toFixed(3)),
    };
  });

  const projectedDay7Value = forecastDays[6].projectedValue;
  const deltaFromLast = Number((projectedDay7Value - lastObservedValue).toFixed(3));
  const deltaPercent =
    lastObservedValue > 0 ? Number(((deltaFromLast / lastObservedValue) * 100).toFixed(1)) : 0;

  const relThreshold = Math.max(0.02, lastObservedValue * 0.015);
  const direction: LinearTrendProjection['direction'] =
    slopePerWeek > relThreshold ? 'alcista' : slopePerWeek < -relThreshold ? 'bajista' : 'estable';

  return {
    slopePerWeek,
    slopePerDay: slopePerWeek / 7,
    intercept,
    rSquared: Number(rSquared.toFixed(2)),
    sampleSize: n,
    lastIndex,
    lastObservedValue,
    projectedDay7Value,
    deltaFromLast,
    deltaPercent,
    direction,
    trendPoints,
    forecastDays,
  };
}
