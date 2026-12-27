import type { FleetAccount, FleetInvoice } from '../types';

export type FleetCreditLevel = 'ok' | 'warning' | 'exceeded';

export interface FleetCreditStatus {
  limit: number;
  outstanding: number;
  remaining: number;
  overrun: number;
  percent: number;
  level: FleetCreditLevel;
}

const STORAGE_PREFIX = 'lavepro_fleet_credit_limits_';

export function defaultFleetCreditLimit(account: FleetAccount): number {
  return Math.max(Math.round(account.monthlyAmount || 0) * 2, 50_000);
}

export function computeFleetCreditStatus(
  account: FleetAccount,
  invoices: FleetInvoice[],
  customLimit?: number
): FleetCreditStatus {
  const limit =
    typeof customLimit === 'number' && Number.isFinite(customLimit) && customLimit > 0
      ? Math.round(customLimit)
      : defaultFleetCreditLimit(account);

  const outstanding = invoices
    .filter(
      (invoice) =>
        invoice.fleetAccountId === account.id &&
        invoice.status !== 'paid' &&
        invoice.status !== 'draft'
    )
    .reduce((sum, invoice) => sum + Math.max(0, Math.round(invoice.amount || 0)), 0);

  const percent = limit > 0 ? Math.round((outstanding / limit) * 100) : 0;
  const remaining = Math.max(0, limit - outstanding);
  const overrun = Math.max(0, outstanding - limit);
  const level: FleetCreditLevel =
    outstanding >= limit ? 'exceeded' : percent >= 75 ? 'warning' : 'ok';

  return { limit, outstanding, remaining, overrun, percent, level };
}

export function loadFleetCreditLimits(stationId: string): Record<string, number> {
  try {
    if (typeof window === 'undefined') return {};
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${stationId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveFleetCreditLimit(
  stationId: string,
  accountId: string,
  limit: number
): Record<string, number> {
  const current = loadFleetCreditLimits(stationId);
  const next = { ...current };
  if (Number.isFinite(limit) && limit > 0) {
    next[accountId] = Math.round(limit);
  } else {
    delete next[accountId];
  }
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(`${STORAGE_PREFIX}${stationId}`, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota errors.
  }
  return next;
}
