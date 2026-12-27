import type { WashTicket } from '../types';
import { ticketNetAmount } from './p2';

export const CLIENT_PRESET_TAGS = [
  'VIP',
  'Flotte',
  'Régulier',
  'Exigeant',
  'Sans parfum',
  'Facture',
] as const;

export type ClientPresetTag = (typeof CLIENT_PRESET_TAGS)[number];

export interface ClientPrivateMeta {
  note: string;
  tags: string[];
  updatedAt?: string;
}

export interface ClientFormulaStats {
  favoriteFormula: string | null;
  favoriteFormulaCount: number;
  averageTicket: number;
  daysSinceLastVisit: number | null;
}

const STORAGE_PREFIX = 'lavepro_client_meta_';
const EMPTY_META: ClientPrivateMeta = { note: '', tags: [] };

export function loadAllClientMeta(stationId: string): Record<string, ClientPrivateMeta> {
  try {
    if (typeof window === 'undefined') return {};
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${stationId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ClientPrivateMeta>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function loadClientMeta(stationId: string, clientId: string): ClientPrivateMeta {
  const all = loadAllClientMeta(stationId);
  const entry = all[clientId];
  if (!entry) return EMPTY_META;
  return {
    note: typeof entry.note === 'string' ? entry.note : '',
    tags: Array.isArray(entry.tags) ? entry.tags.filter((t) => typeof t === 'string') : [],
    updatedAt: entry.updatedAt,
  };
}

export function saveClientMeta(
  stationId: string,
  clientId: string,
  meta: Pick<ClientPrivateMeta, 'note' | 'tags'>
): ClientPrivateMeta {
  const saved: ClientPrivateMeta = {
    note: meta.note.trim(),
    tags: [...new Set(meta.tags.map((t) => t.trim()).filter(Boolean))],
    updatedAt: new Date().toISOString(),
  };
  try {
    if (typeof window !== 'undefined') {
      const all = loadAllClientMeta(stationId);
      all[clientId] = saved;
      window.localStorage.setItem(`${STORAGE_PREFIX}${stationId}`, JSON.stringify(all));
    }
  } catch {
    // Ignore storage quota errors in restricted browsers.
  }
  return saved;
}

export function computeClientFormulaStats(
  history: WashTicket[],
  nowMs = Date.now()
): ClientFormulaStats {
  const valid = history.filter((t) => t.status !== 'cancelled');
  if (valid.length === 0) {
    return {
      favoriteFormula: null,
      favoriteFormulaCount: 0,
      averageTicket: 0,
      daysSinceLastVisit: null,
    };
  }

  const counts = new Map<string, number>();
  let totalNet = 0;
  let paidCount = 0;
  let latestMs = 0;

  for (const ticket of valid) {
    const label = ticket.formulaName?.trim();
    if (label) {
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    if (ticket.paid) {
      totalNet += ticketNetAmount(ticket);
      paidCount += 1;
    }
    const ts = Date.parse(ticket.completedAt || ticket.createdAt);
    if (Number.isFinite(ts) && ts > latestMs) {
      latestMs = ts;
    }
  }

  let favoriteFormula: string | null = null;
  let favoriteFormulaCount = 0;
  for (const [label, count] of counts.entries()) {
    if (count > favoriteFormulaCount) {
      favoriteFormula = label;
      favoriteFormulaCount = count;
    }
  }

  const averageTicket = paidCount > 0 ? Math.round(totalNet / paidCount) : 0;
  const daysSinceLastVisit =
    latestMs > 0 ? Math.max(0, Math.floor((nowMs - latestMs) / 86_400_000)) : null;

  return { favoriteFormula, favoriteFormulaCount, averageTicket, daysSinceLastVisit };
}
