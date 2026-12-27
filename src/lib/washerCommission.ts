import type { Expense, PayrollEntry, Washer, WashTicket } from '../types';
import { ticketNetAmount } from './p2';

export interface WasherCommissionRow {
  washerId: string;
  washerName: string;
  specialty: string;
  commissionPercent: number;
  washesCount: number;
  revenueGenerated: number;
  commissionEarned: number;
  advances: number;
  paidOut: number;
  estimatedNetDue: number;
}

function dateSlice(iso: string | undefined): string {
  return (iso ?? '').slice(0, 10);
}

function inPeriod(iso: string | undefined, start: string, end: string): boolean {
  const day = dateSlice(iso);
  if (!day) return false;
  return day >= start && day <= end;
}

/**
 * Computes each washer's commission earnings, advances, paid payroll, and
 * remaining net balance for a given date range using paid, non-cancelled tickets.
 */
export function buildWasherCommissionBreakdown(params: {
  washers: Washer[];
  tickets: WashTicket[];
  expenses: Expense[];
  payrollEntries: PayrollEntry[];
  periodStart: string;
  periodEnd: string;
  defaultCommissionRate?: number;
}): WasherCommissionRow[] {
  const defaultRate = params.defaultCommissionRate ?? 20;
  const stats = new Map<
    string,
    { washesCount: number; revenueGenerated: number; advances: number; paidOut: number }
  >();

  for (const washer of params.washers) {
    stats.set(washer.id, { washesCount: 0, revenueGenerated: 0, advances: 0, paidOut: 0 });
  }

  for (const ticket of params.tickets) {
    if (!ticket.paid || ticket.status === 'cancelled') continue;
    if (!inPeriod(ticket.completedAt || ticket.createdAt, params.periodStart, params.periodEnd)) continue;
    const assigned = ticket.washerIds.filter((id) => stats.has(id));
    if (assigned.length === 0) continue;
    const share = ticketNetAmount(ticket) / assigned.length;
    for (const id of assigned) {
      const bucket = stats.get(id)!;
      bucket.washesCount += 1;
      bucket.revenueGenerated += share;
    }
  }

  for (const expense of params.expenses) {
    if (expense.category !== 'washer_advance' || !expense.washerId) continue;
    if (!inPeriod(expense.expenseDate || expense.createdAt, params.periodStart, params.periodEnd)) continue;
    const bucket = stats.get(expense.washerId);
    if (bucket) bucket.advances += expense.amount;
  }

  for (const entry of params.payrollEntries) {
    if (entry.status !== 'paid') continue;
    const overlaps = entry.periodEnd.slice(0, 10) >= params.periodStart && entry.periodStart.slice(0, 10) <= params.periodEnd;
    if (!overlaps) continue;
    const bucket = stats.get(entry.washerId);
    if (bucket) bucket.paidOut += entry.netPay;
  }

  return params.washers
    .map((washer) => {
      const bucket = stats.get(washer.id) ?? {
        washesCount: 0,
        revenueGenerated: 0,
        advances: 0,
        paidOut: 0,
      };
      const rate =
        typeof washer.commissionPercent === 'number' && Number.isFinite(washer.commissionPercent)
          ? washer.commissionPercent
          : defaultRate;
      const revenueGenerated = Math.round(bucket.revenueGenerated);
      const commissionEarned = Math.round((revenueGenerated * rate) / 100);
      const advances = Math.round(bucket.advances);
      const paidOut = Math.round(bucket.paidOut);
      return {
        washerId: washer.id,
        washerName: washer.fullName,
        specialty: washer.specialty,
        commissionPercent: rate,
        washesCount: bucket.washesCount,
        revenueGenerated,
        commissionEarned,
        advances,
        paidOut,
        estimatedNetDue: Math.max(0, commissionEarned - advances - paidOut),
      };
    })
    .sort((a, b) => b.commissionEarned - a.commissionEarned || b.washesCount - a.washesCount);
}
