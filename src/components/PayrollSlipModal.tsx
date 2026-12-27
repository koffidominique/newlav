import { Download, Printer, X } from 'lucide-react';
import type { Expense, PayrollEntry, Station, WashTicket, Washer } from '../types';
import { formatFCFA, getPaymentLabel } from '../utils/format';
import { payrollReceiptNumber } from '../utils/p1';
import { ticketNetAmount } from '../lib/p2';
import type { ReportRow } from '../lib/exports';

interface Props {
  open: boolean;
  station: Station;
  washer: Washer;
  periodStart: string;
  periodEnd: string;
  grossCommission: number;
  advanceAmount: number;
  netPay: number;
  tickets: WashTicket[];
  expenses: Expense[];
  entry?: PayrollEntry;
  onClose: () => void;
}

function inDateRange(iso: string, startDate: string, endDate: string): boolean {
  const day = String(iso || '').slice(0, 10);
  return day >= startDate && day <= endDate;
}

export function PayrollSlipModal({
  open,
  station,
  washer,
  periodStart,
  periodEnd,
  grossCommission,
  advanceAmount,
  netPay,
  tickets,
  expenses,
  entry,
  onClose,
}: Props) {
  if (!open) return null;

  const startDate = periodStart.slice(0, 10);
  const endDate = periodEnd.slice(0, 10);
  const slipNumber = entry ? payrollReceiptNumber(entry) : `PREV-${washer.id.slice(-4).toUpperCase()}-${startDate.slice(0, 7).replace('-', '')}`;

  const workedTickets = tickets
    .filter(
      (ticket) =>
        ticket.stationId === washer.stationId &&
        ticket.paid &&
        ticket.status !== 'cancelled' &&
        ticket.washerIds.includes(washer.id) &&
        inDateRange(ticket.completedAt || ticket.createdAt, startDate, endDate)
    )
    .sort((a, b) => (a.completedAt || a.createdAt).localeCompare(b.completedAt || b.createdAt));

  const advances = expenses
    .filter(
      (expense) =>
        expense.stationId === washer.stationId &&
        expense.category === 'washer_advance' &&
        expense.washerId === washer.id &&
        inDateRange(expense.expenseDate, startDate, endDate)
    )
    .sort((a, b) => a.expenseDate.localeCompare(b.expenseDate));

  const handleDownloadPdf = async () => {
    const rows: ReportRow[] = [
      ...workedTickets.map((ticket) => {
        const shares = Math.max(1, ticket.washerIds.length);
        const net = ticketNetAmount(ticket);
        const comm =
          washer.payrollRule === 'fixed'
            ? 0
            : Math.round((net * washer.commissionPercent) / 100 / shares);
        return {
          Date: (ticket.completedAt || ticket.createdAt).slice(0, 10),
          Type: 'Lavage',
          Détail: `${ticket.ticketNumber} · ${ticket.plateNumber} · ${ticket.formulaName}${shares > 1 ? ` (part 1/${shares})` : ''}`,
          Montant: comm,
        };
      }),
      ...advances.map((adv) => ({
        Date: adv.expenseDate.slice(0, 10),
        Type: 'Avance déduite',
        Détail: adv.label,
        Montant: -Math.abs(adv.amount),
      })),
      {
        Date: endDate,
        Type: 'TOTAL',
        Détail: `Net ${entry?.status === 'paid' ? 'versé' : 'à payer'}`,
        Montant: netPay,
      },
    ];
    if (rows.length === 1 && washer.payrollRule === 'fixed') {
      rows.unshift({
        Date: startDate,
        Type: 'Salaire fixe',
        Détail: 'Base mensuelle',
        Montant: grossCommission,
      });
    }
    const exporters = await import('../lib/exports');
    await exporters.downloadPdf(
      `Bulletin de paie · ${washer.fullName}`,
      rows,
      `Bulletin-${washer.fullName.replace(/\s+/g, '-')}-${startDate.slice(0, 7)}`,
      `${station.name} · ${slipNumber} · Période ${startDate} au ${endDate}`
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-6 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Bulletin de paie ${washer.fullName}`}
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="font-display text-base font-extrabold text-slate-900">
              Bulletin de paie · {washer.fullName}
            </h2>
            <p className="text-xs text-slate-500">
              {slipNumber} · {startDate} → {endDate}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              PDF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              <Printer className="h-3.5 w-3.5" />
              Imprimer
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer"
              className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-5 sm:p-6">
          <article className="receipt-print-sheet mx-auto w-full rounded-2xl border border-slate-200 bg-white p-6 text-slate-900">
            <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <p className="text-[0.6875rem] font-bold uppercase tracking-wider text-sky-700">
                  Bulletin de paie
                </p>
                <h3 className="mt-0.5 font-display text-xl font-extrabold text-slate-900">
                  {station.name}
                </h3>
                <p className="text-xs text-slate-500">
                  {station.commune}, {station.city}
                  {station.phone ? ` · ${station.phone}` : ''}
                </p>
              </div>
              <div className="text-left sm:text-right">
                <p className="font-mono text-xs font-bold text-slate-900">{slipNumber}</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Période : {startDate} au {endDate}
                </p>
                <span
                  className={`mt-1.5 inline-flex rounded-md px-2 py-0.5 text-[0.6875rem] font-bold ${
                    entry?.status === 'paid'
                      ? 'bg-emerald-50 text-emerald-700'
                      : entry?.status === 'pending'
                        ? 'bg-amber-50 text-amber-800'
                        : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {entry?.status === 'paid'
                    ? `Versé${entry.paymentMethod ? ` · ${getPaymentLabel(entry.paymentMethod)}` : ''}`
                    : entry?.status === 'pending'
                      ? 'En attente de versement'
                      : 'Relevé provisoire'}
                </span>
              </div>
            </header>

            <section className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3.5 text-xs">
              <div>
                <p className="text-[0.625rem] font-bold uppercase tracking-wide text-slate-400">
                  Employé / Laveur
                </p>
                <p className="mt-0.5 font-bold text-slate-900">{washer.fullName}</p>
                {washer.phone && <p className="text-slate-600">{washer.phone}</p>}
              </div>
              <div>
                <p className="text-[0.625rem] font-bold uppercase tracking-wide text-slate-400">
                  Mode de rémunération
                </p>
                <p className="mt-0.5 font-bold text-slate-900">
                  {washer.payrollRule === 'fixed'
                    ? 'Salaire fixe mensuel'
                    : `Commission ${washer.commissionPercent}%`}
                </p>
                <p className="text-slate-600">{workedTickets.length} lavage(s) sur la période</p>
              </div>
            </section>

            {workedTickets.length > 0 && (
              <section className="mt-5">
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                  Détail des lavages ({workedTickets.length})
                </h4>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Ticket & Véhicule</th>
                        <th className="px-3 py-2 text-right">Net ticket</th>
                        <th className="px-3 py-2 text-right">Part / Comm.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {workedTickets.map((ticket) => {
                        const shares = Math.max(1, ticket.washerIds.length);
                        const net = ticketNetAmount(ticket);
                        const comm =
                          washer.payrollRule === 'fixed'
                            ? 0
                            : Math.round((net * washer.commissionPercent) / 100 / shares);
                        return (
                          <tr key={ticket.id}>
                            <td className="px-3 py-2 tabular-nums text-slate-600">
                              {(ticket.completedAt || ticket.createdAt).slice(0, 10)}
                            </td>
                            <td className="px-3 py-2">
                              <span className="font-mono font-bold text-slate-900">
                                {ticket.ticketNumber}
                              </span>{' '}
                              <span className="text-slate-600">
                                {ticket.plateNumber} · {ticket.formulaName}
                              </span>
                              {shares > 1 && (
                                <span className="ml-1 text-[0.625rem] text-slate-400">
                                  (1/{shares})
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                              {formatFCFA(net)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-slate-900">
                              {washer.payrollRule === 'fixed' ? 'Inclus' : formatFCFA(comm)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {advances.length > 0 && (
              <section className="mt-5">
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-amber-700">
                  Avances déduites ({advances.length})
                </h4>
                <div className="divide-y divide-amber-100 rounded-xl border border-amber-200 bg-amber-50/40 text-xs">
                  {advances.map((adv) => (
                    <div key={adv.id} className="flex items-center justify-between gap-3 px-3 py-2">
                      <div>
                        <span className="font-semibold text-slate-900">{adv.label}</span>
                        <span className="ml-2 text-slate-500 tabular-nums">
                          {adv.expenseDate.slice(0, 10)}
                        </span>
                      </div>
                      <span className="font-mono font-bold tabular-nums text-amber-800">
                        −{formatFCFA(adv.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="mt-5 space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>
                  {washer.payrollRule === 'fixed' ? 'Salaire de base' : 'Total commissions brutes'}
                </span>
                <span className="font-mono font-bold tabular-nums text-slate-900">
                  {formatFCFA(grossCommission)}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs text-amber-700">
                <span>Avances déduites</span>
                <span className="font-mono font-bold tabular-nums">
                  −{formatFCFA(advanceAmount)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 pt-2.5 text-base font-extrabold text-slate-900">
                <span>{entry?.status === 'paid' ? 'Net versé' : 'Net à payer'}</span>
                <span className="font-mono tabular-nums text-emerald-700">
                  {formatFCFA(netPay)}
                </span>
              </div>
            </section>

            <footer className="mt-6 grid grid-cols-2 gap-6 pt-2 text-xs text-slate-500">
              <div>
                <p className="font-semibold text-slate-700">Signature du gérant</p>
                <div className="mt-8 border-b border-dashed border-slate-300" />
              </div>
              <div>
                <p className="font-semibold text-slate-700">Signature du laveur</p>
                <div className="mt-8 border-b border-dashed border-slate-300" />
              </div>
            </footer>
          </article>
        </div>
      </div>
    </div>
  );
}
