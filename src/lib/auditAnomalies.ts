import type { AuditEntry } from '../types';

export type AuditAnomalyFilter = 'all' | 'anomalies' | 'voids' | 'discounts' | 'cash_gaps';
export type AuditAnomalyCategory = 'voids' | 'discounts' | 'cash_gaps';

const CASH_GAP_PATTERN = /écart|ecart|manquant|rejet|infruct|refus/i;

export function classifyAuditAnomaly(entry: AuditEntry): AuditAnomalyCategory | null {
  if (entry.action === 'ticket_cancelled') return 'voids';
  if (entry.action === 'ticket_discount' || entry.action === 'ticket_price_changed') {
    return 'discounts';
  }
  if (
    entry.action === 'cash_reference_failed' ||
    entry.action === 'cash_request_rejected' ||
    CASH_GAP_PATTERN.test(`${entry.label} ${entry.reason ?? ''}`)
  ) {
    return 'cash_gaps';
  }
  return null;
}

export function countAuditAnomalies(entries: AuditEntry[]): Record<AuditAnomalyFilter, number> {
  const counts: Record<AuditAnomalyFilter, number> = {
    all: entries.length,
    anomalies: 0,
    voids: 0,
    discounts: 0,
    cash_gaps: 0,
  };
  for (const entry of entries) {
    const category = classifyAuditAnomaly(entry);
    if (!category) continue;
    counts.anomalies += 1;
    counts[category] += 1;
  }
  return counts;
}

export function filterAuditEntriesByAnomaly(
  entries: AuditEntry[],
  filter: AuditAnomalyFilter
): AuditEntry[] {
  if (filter === 'all') return entries;
  return entries.filter((entry) => {
    const category = classifyAuditAnomaly(entry);
    if (filter === 'anomalies') return category !== null;
    return category === filter;
  });
}
