export interface DailyRevenueTargetProgress {
  target: number;
  revenue: number;
  percent: number;
  remaining: number;
  surplus: number;
  achieved: boolean;
}

export const DEFAULT_DAILY_REVENUE_TARGET = 50_000;
const STORAGE_PREFIX = 'lavepro_daily_revenue_target_';

export function computeDailyRevenueTargetProgress(
  revenue: number,
  target: number
): DailyRevenueTargetProgress {
  const safeTarget = Math.max(1, Math.round(target || DEFAULT_DAILY_REVENUE_TARGET));
  const safeRevenue = Math.max(0, Math.round(revenue || 0));
  const percent = Math.round((safeRevenue / safeTarget) * 100);
  const remaining = Math.max(0, safeTarget - safeRevenue);
  const surplus = Math.max(0, safeRevenue - safeTarget);
  return {
    target: safeTarget,
    revenue: safeRevenue,
    percent,
    remaining,
    surplus,
    achieved: safeRevenue >= safeTarget,
  };
}

export function loadDailyRevenueTarget(stationId: string): number {
  try {
    if (typeof window === 'undefined') return DEFAULT_DAILY_REVENUE_TARGET;
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${stationId}`);
    if (!raw) return DEFAULT_DAILY_REVENUE_TARGET;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : DEFAULT_DAILY_REVENUE_TARGET;
  } catch {
    return DEFAULT_DAILY_REVENUE_TARGET;
  }
}

export function saveDailyRevenueTarget(stationId: string, target: number): number {
  const safe = Math.max(1_000, Math.round(target || DEFAULT_DAILY_REVENUE_TARGET));
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(`${STORAGE_PREFIX}${stationId}`, String(safe));
    }
  } catch {
    // Ignore storage quota errors.
  }
  return safe;
}
