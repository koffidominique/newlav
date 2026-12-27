import { useMemo } from 'react';
import { Clock, Flame } from 'lucide-react';
import type { WashTicket } from '../types';

export const HEATMAP_DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'] as const;
export const HEATMAP_HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] as const;

export interface PeakHoursHeatmapData {
  grid: number[][]; // [dayIndex 0=Lun..6=Dim][hourIndex]
  maxCount: number;
  totalCount: number;
  peakDayLabel: string | null;
  peakHour: number | null;
  peakCount: number;
}

export function computePeakHoursHeatmap(tickets: WashTicket[]): PeakHoursHeatmapData {
  const grid = HEATMAP_DAYS.map(() => HEATMAP_HOURS.map(() => 0));
  let maxCount = 0;
  let totalCount = 0;
  let peakDayIdx = -1;
  let peakHourIdx = -1;

  for (const ticket of tickets) {
    if (ticket.status === 'cancelled') continue;
    const date = new Date(ticket.createdAt);
    if (Number.isNaN(date.getTime())) continue;
    const hour = date.getHours();
    const hourIdx = HEATMAP_HOURS.indexOf(hour as (typeof HEATMAP_HOURS)[number]);
    if (hourIdx === -1) continue;
    // JS getDay(): 0 = Sun .. 6 = Sat -> convert to 0 = Mon .. 6 = Sun
    const dayIdx = (date.getDay() + 6) % 7;
    const next = (grid[dayIdx]![hourIdx] ?? 0) + 1;
    grid[dayIdx]![hourIdx] = next;
    totalCount += 1;
    if (next > maxCount) {
      maxCount = next;
      peakDayIdx = dayIdx;
      peakHourIdx = hourIdx;
    }
  }

  return {
    grid,
    maxCount,
    totalCount,
    peakDayLabel: peakDayIdx >= 0 ? HEATMAP_DAYS[peakDayIdx]! : null,
    peakHour: peakHourIdx >= 0 ? HEATMAP_HOURS[peakHourIdx]! : null,
    peakCount: maxCount,
  };
}

function intensityClass(count: number, maxCount: number): string {
  if (count <= 0 || maxCount <= 0) return 'bg-slate-100 text-slate-300';
  const ratio = count / maxCount;
  if (ratio >= 0.75) return 'bg-sky-700 text-white font-bold';
  if (ratio >= 0.5) return 'bg-sky-500 text-white font-semibold';
  if (ratio >= 0.25) return 'bg-sky-300 text-sky-950 font-medium';
  return 'bg-sky-100 text-sky-800';
}

export function PeakHoursHeatmap({ tickets }: { tickets: WashTicket[] }) {
  const data = useMemo(() => computePeakHoursHeatmap(tickets), [tickets]);

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-slate-900">
            <Clock className="h-5 w-5 text-sky-700" />
            Carte des heures de pointe
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Volume de tickets créés par jour et par heure ({data.totalCount} lavage{data.totalCount > 1 ? 's' : ''} analysé{data.totalCount > 1 ? 's' : ''})
          </p>
        </div>

        {data.peakDayLabel && data.peakHour !== null && (
          <div className="inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
            <Flame className="h-4 w-4 text-amber-600" />
            <span>
              Pic : {data.peakDayLabel} {data.peakHour}h ({data.peakCount} lavage{data.peakCount > 1 ? 's' : ''})
            </span>
          </div>
        )}
      </div>

      {data.totalCount === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 py-10 text-center text-xs text-slate-500">
          Créez quelques tickets pour révéler vos créneaux d’affluence.
        </div>
      ) : (
        <div className="overflow-x-auto pb-1">
          <div className="min-w-[640px]">
            <div className="grid grid-cols-[44px_repeat(14,minmax(0,1fr))] gap-1 mb-1">
              <div />
              {HEATMAP_HOURS.map((hour) => (
                <div
                  key={hour}
                  className="text-center font-mono text-[0.625rem] font-semibold text-slate-400"
                >
                  {hour}h
                </div>
              ))}
            </div>
            <div className="space-y-1">
              {HEATMAP_DAYS.map((dayLabel, dayIdx) => (
                <div
                  key={dayLabel}
                  className="grid grid-cols-[44px_repeat(14,minmax(0,1fr))] gap-1 items-center"
                >
                  <span className="text-xs font-bold text-slate-600">{dayLabel}</span>
                  {HEATMAP_HOURS.map((hour, hourIdx) => {
                    const count = data.grid[dayIdx]![hourIdx] ?? 0;
                    return (
                      <div
                        key={hour}
                        title={`${dayLabel} ${hour}h : ${count} lavage${count > 1 ? 's' : ''}`}
                        className={`flex h-8 items-center justify-center rounded-lg font-mono text-[0.625rem] tabular-nums transition-transform hover:scale-105 ${intensityClass(
                          count,
                          data.maxCount
                        )}`}
                      >
                        {count > 0 ? count : ''}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
            <div className="mt-3 flex items-center justify-end gap-2 text-[0.625rem] font-semibold text-slate-500">
              <span>Calme</span>
              <span className="h-3 w-3 rounded bg-slate-100 border border-slate-200" />
              <span className="h-3 w-3 rounded bg-sky-100" />
              <span className="h-3 w-3 rounded bg-sky-300" />
              <span className="h-3 w-3 rounded bg-sky-500" />
              <span className="h-3 w-3 rounded bg-sky-700" />
              <span>Forte affluence</span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
