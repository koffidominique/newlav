import { useMemo, useState } from 'react';
import { AlertTriangle, Download, FileText, Lock, ShieldCheck } from 'lucide-react';
import type { ERPDatabase, Station } from '../types';
import {
  classifyAuditAnomaly,
  countAuditAnomalies,
  filterAuditEntriesByAnomaly,
  type AuditAnomalyFilter,
} from '../lib/auditAnomalies';
import type { ReportRow } from '../lib/reportRows';
import { formatXof } from '../lib/p2';
import { AUDIT_ACTION_LABELS } from './AuditLogView';
import { EmptyState } from './QueryState';

interface Props {
  db: ERPDatabase;
  station: Station;
  canViewAudit: boolean;
  canViewFinancials: boolean;
}

export function AuditView({ db, station, canViewAudit, canViewFinancials }: Props) {
  const [query, setQuery] = useState('');
  const [anomalyFilter, setAnomalyFilter] = useState<AuditAnomalyFilter>('all');
  const stationEntries = useMemo(
    () => db.auditEntries.filter((entry) => entry.stationId === station.id),
    [db.auditEntries, station.id]
  );
  const anomalyCounts = useMemo(() => countAuditAnomalies(stationEntries), [stationEntries]);
  const entries = useMemo(() => filterAuditEntriesByAnomaly(stationEntries, anomalyFilter)
    .filter((entry) => !query.trim() || `${entry.label} ${entry.actorName} ${entry.reason || ''} ${entry.ticketId || ''}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [stationEntries, anomalyFilter, query]);
  const actionLabel = (action: keyof typeof AUDIT_ACTION_LABELS) => AUDIT_ACTION_LABELS[action] ?? action;
  const rows: ReportRow[] = entries.map((entry) => ({
    Date: entry.createdAt,
    Action: actionLabel(entry.action),
    Auteur: entry.actorName,
    Ticket: entry.ticketId || '—',
    Ancien: canViewFinancials ? entry.oldValue ?? '—' : '•••',
    Nouveau: canViewFinancials ? entry.newValue ?? '—' : '•••',
    Montant: canViewFinancials ? entry.amount ?? 0 : '•••',
    Motif: entry.reason || '—',
  }));
  const exportRows = async (format: 'csv' | 'pdf') => {
    if (!rows.length || !canViewFinancials) return;
    const name = `Audit-${station.name}-${new Date().toISOString().slice(0, 10)}`;
    try {
      const exporters = await import('../lib/exports');
      if (format === 'csv') exporters.downloadCsv(rows, name);
      else await exporters.downloadPdf(`Journal d’audit · ${station.name}`, rows, name);
    } catch {
      setExportError('Export impossible. Réessayez.');
    }
  };
  const [exportError, setExportError] = useState<string | null>(null);

  if (!canViewAudit) {
    return <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center"><Lock className="mx-auto h-8 w-8 text-slate-400" /><h1 className="mt-4 font-display text-2xl font-extrabold text-slate-900">Audit réservé aux permissions opérationnelles</h1></div>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h1 className="font-display text-2xl font-extrabold text-slate-900">Journal d’audit</h1><p className="mt-1 text-sm text-slate-600">Annulations, remises et modifications de prix · {station.name}</p></div><div className="flex gap-2"><button type="button" disabled={!canViewFinancials || !rows.length} onClick={() => void exportRows('csv')} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 disabled:opacity-40"><Download className="h-4 w-4" />CSV</button><button type="button" disabled={!canViewFinancials || !rows.length} onClick={() => void exportRows('pdf')} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-40"><FileText className="h-4 w-4" />PDF</button></div></div>
      {exportError && <p role="alert" className="text-sm text-rose-700">{exportError}</p>}
      <div className="rounded-2xl border border-sky-100 bg-sky-50 p-4 text-xs leading-relaxed text-sky-800"><ShieldCheck className="mr-2 inline h-4 w-4" />Les entrées sont conservées avec la date, l’auteur et le motif. Elles ne sont pas effacées lors d’une suppression de ticket.</div>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filtres rapides d’anomalies">
        {(
          [
            { id: 'all', label: `Toutes (${anomalyCounts.all})` },
            { id: 'anomalies', label: `Anomalies (${anomalyCounts.anomalies})` },
            { id: 'voids', label: `Annulations (${anomalyCounts.voids})` },
            { id: 'discounts', label: `Remises & prix (${anomalyCounts.discounts})` },
            { id: 'cash_gaps', label: `Écarts & cash (${anomalyCounts.cash_gaps})` },
          ] as Array<{ id: AuditAnomalyFilter; label: string }>
        ).map((chip) => {
          const active = anomalyFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setAnomalyFilter(chip.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                active
                  ? chip.id === 'all'
                    ? 'border-sky-600 bg-sky-600 text-white'
                    : 'border-rose-600 bg-rose-600 text-white'
                  : chip.id !== 'all' && anomalyCounts[chip.id] > 0
                    ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {chip.id !== 'all' && <AlertTriangle className="h-3.5 w-3.5" />}
              {chip.label}
            </button>
          );
        })}
      </div>
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher un ticket, un auteur ou un motif…" className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none focus:border-sky-600" />
      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead><tr className="border-b border-slate-100 text-[0.6875rem] uppercase tracking-wide text-slate-400"><th className="px-4 py-3">Date</th><th>Action</th><th>Auteur</th><th>Ticket</th><th>Ancien → nouveau</th><th>Montant</th><th>Motif</th></tr></thead><tbody>{entries.map((entry) => { const anomaly = classifyAuditAnomaly(entry); return <tr key={entry.id} className={`border-b border-slate-50 last:border-0 ${anomaly ? 'bg-rose-50/20' : ''}`}><td className="px-4 py-3 text-xs text-slate-500">{new Date(entry.createdAt).toLocaleString('fr-FR')}</td><td className="py-3 font-semibold text-slate-800">{anomaly ? <span className="inline-flex items-center gap-1 rounded-lg bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-800"><AlertTriangle className="h-3 w-3" />{actionLabel(entry.action)}</span> : actionLabel(entry.action)}</td><td className="py-3 text-xs">{entry.actorName}</td><td className="py-3 font-mono text-xs">{entry.ticketId || '—'}</td><td className="py-3 text-xs">{canViewFinancials ? `${entry.oldValue ?? '—'} → ${entry.newValue ?? '—'}` : '•••'}</td><td className="py-3 text-xs font-bold">{canViewFinancials ? entry.amount !== undefined ? formatXof(entry.amount) : '—' : '•••'}</td><td className="max-w-[220px] py-3 text-xs text-slate-500">{entry.reason || '—'}</td></tr>; })}</tbody></table>{entries.length === 0 && <EmptyState title="Aucune entrée d’audit" message="Les actions de cette station apparaîtront ici." />}</div>
      </section>
    </div>
  );
}
