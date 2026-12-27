import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Plus,
  CarFront,
  Clock,
  CheckCircle2,
  Wrench,
  Sparkles,
  AlertTriangle,
  Play,
  Users,
  X,
  Trash2,
  BellRing,
} from 'lucide-react';
import type { Bay, BayStatus, PlanDefinition, WashTicket, Washer } from '../types';
import { ticketNetAmount } from '../lib/p2';
import { formatElapsedMinutes, formatFCFA, getVehicleLabel } from '../utils/format';
import {
  ElevatedCard,
  MOTION_EASE,
  MOTION_SPRING,
  MotionProgressBar,
  StaggerGrid,
  StaggerItem,
} from './MotionPrimitives';
import { baySchema } from '../lib/validation/schemas';

interface Props {
  bays: Bay[];
  tickets: WashTicket[];
  washers: Washer[];
  plan: PlanDefinition;
  nowMs: number;
  onAddBay: (name: string, type: Bay['type']) => void;
  onAssignTicketToBay: (bayId: string, ticketId: string, washerIds: string[]) => void;
  onAdvanceBayStatus: (bayId: string, nextStatus: BayStatus | 'complete') => void;
  onToggleMaintenance: (bayId: string) => void;
  onDeleteBay: (bayId: string) => void;
  onOpenNewTicket: () => void;
  onAlertBay?: (bay: Bay, elapsedMinutes: number, ticket?: WashTicket) => void;
}

export function BaysView({
  bays,
  tickets,
  washers,
  plan,
  nowMs,
  onAddBay,
  onAssignTicketToBay,
  onAdvanceBayStatus,
  onToggleMaintenance,
  onDeleteBay,
  onAlertBay,
}: Props) {
  const [assignModalBay, setAssignModalBay] = useState<Bay | null>(null);
  const [selectedTicketId, setSelectedTicketId] = useState('');
  const [selectedWasherIds, setSelectedWasherIds] = useState<string[]>([]);
  const [showAddBay, setShowAddBay] = useState(false);
  const [newBayName, setNewBayName] = useState('');
  const [newBayType, setNewBayType] = useState<Bay['type']>('standard');
  const [filter, setFilter] = useState<'all' | BayStatus>('all');
  const [formError, setFormError] = useState('');
  const [alertedBayIds, setAlertedBayIds] = useState<Set<string>>(() => new Set());

  const waitingTickets = [...tickets]
    .filter((t) => t.status === 'waiting')
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const availableBays = bays.filter((b) => b.status === 'available');
  const availableWashers = washers.filter((w) => w.status === 'disponible');
  const canAddBay = plan.maxBays === -1 || bays.length < plan.maxBays;
  const filteredBays = bays.filter((b) => (filter === 'all' ? true : b.status === filter));

  const openAssignModal = (bay: Bay) => {
    setAssignModalBay(bay);
    setSelectedTicketId(waitingTickets[0]?.id ?? '');
    const freeWasher = washers.find((w) => w.status === 'disponible');
    setSelectedWasherIds(freeWasher ? [freeWasher.id] : []);
  };

  const toggleWasherSelection = (id: string) => {
    setSelectedWasherIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleConfirmAssign = () => {
    if (!assignModalBay || !selectedTicketId) return;
    onAssignTicketToBay(assignModalBay.id, selectedTicketId, selectedWasherIds);
    setAssignModalBay(null);
  };

  const handleQuickAssign = (bay: Bay) => {
    const nextTicket = waitingTickets[0];
    if (!nextTicket) return;
    const freeWasher = washers.find((w) => w.status === 'disponible') ?? washers[0];
    onAssignTicketToBay(bay.id, nextTicket.id, freeWasher ? [freeWasher.id] : []);
  };

  const handleCreateBay = () => {
    setFormError('');
    const label = newBayName.trim() || `Baie ${bays.length + 1}`;
    const validation = baySchema.safeParse({
      number: bays.length + 1,
      name: label,
      type: newBayType,
      estimatedMinutes: 30,
    });
    if (!validation.success) {
      setFormError(validation.error.issues[0]?.message ?? 'Baie invalide.');
      return;
    }
    onAddBay(validation.data.name, validation.data.type);
    setNewBayName('');
    setShowAddBay(false);
  };

  return (
    <div className="space-y-6">
      {formError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{formError}</p>}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
            Système de baies de lavage
          </h1>
          <p className="text-sm text-slate-600 tabular-nums">
            {bays.length} baie{bays.length > 1 ? 's' : ''} active{bays.length > 1 ? 's' : ''}
            {plan.maxBays !== -1 ? ` sur ${plan.maxBays} autorisées (${plan.name})` : ' · Illimitées'}
            {' · '}
            {waitingTickets.length} ticket{waitingTickets.length > 1 ? 's' : ''} en attente d’attribution
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <motion.button
            type="button"
            whileHover={canAddBay ? { scale: 1.03, y: -1 } : undefined}
            whileTap={canAddBay ? { scale: 0.96 } : undefined}
            transition={MOTION_SPRING}
            disabled={!canAddBay}
            onClick={() => setShowAddBay(true)}
            className="btn-primary-elevated inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Ajouter une baie
          </motion.button>
        </div>
      </div>

      {/* Animated Filter Segmented Bar */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-200/70 p-1 w-fit border border-slate-300/40">
        {(
          [
            { id: 'all', label: 'Toutes' },
            { id: 'available', label: 'Libres' },
            { id: 'occupied', label: 'En lavage' },
            { id: 'drying', label: 'Finition' },
            { id: 'maintenance', label: 'Maintenance' },
          ] as const
        ).map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`relative z-10 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                active ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="bays-filter-pill"
                  transition={MOTION_SPRING}
                  className="absolute inset-0 -z-10 rounded-lg bg-white shadow-sm border border-slate-200/80"
                />
              )}
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Live Waiting Queue & Washer Availability Strip */}
      {(waitingTickets.length > 0 || washers.length > 0) && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 surface-elevated rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-amber-600" />
                <h2 className="font-display text-sm font-bold text-slate-900">
                  File d’attente en direct
                </h2>
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[0.6875rem] font-bold text-amber-800 tabular-nums">
                  {waitingTickets.length}
                </span>
              </div>
              {availableBays.length > 0 ? (
                <span className="text-[0.6875rem] font-semibold text-emerald-700">
                  {availableBays.length} baie{availableBays.length > 1 ? 's' : ''} libre{availableBays.length > 1 ? 's' : ''}
                </span>
              ) : (
                <span className="text-[0.6875rem] font-semibold text-amber-700">
                  Toutes les baies sont occupées
                </span>
              )}
            </div>

            {waitingTickets.length === 0 ? (
              <p className="text-xs text-slate-500">Aucun véhicule en attente pour le moment.</p>
            ) : (
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {waitingTickets.slice(0, 6).map((ticket) => {
                  const waitMin = formatElapsedMinutes(ticket.createdAt, nowMs);
                  const longWait = waitMin >= 20;
                  const targetBay = availableBays[0];
                  return (
                    <div
                      key={ticket.id}
                      className={`shrink-0 w-[210px] rounded-xl border p-3 space-y-2 ${
                        longWait
                          ? 'border-amber-300 bg-amber-50/70'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-mono text-[0.625rem] font-bold text-sky-700">
                            {ticket.ticketNumber}
                          </p>
                          <p className="text-xs font-extrabold text-slate-900 truncate">
                            {ticket.plateNumber}
                          </p>
                          <p className="text-[0.6875rem] text-slate-500 truncate">
                            {ticket.formulaName}
                          </p>
                        </div>
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[0.625rem] font-bold tabular-nums shrink-0 ${
                            longWait
                              ? 'bg-amber-200 text-amber-900'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {waitMin} min
                        </span>
                      </div>
                      {targetBay && (
                        <button
                          type="button"
                          onClick={() => {
                            const freeWasher = availableWashers[0] ?? washers[0];
                            onAssignTicketToBay(
                              targetBay.id,
                              ticket.id,
                              freeWasher ? [freeWasher.id] : []
                            );
                          }}
                          className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-sky-700 px-2.5 py-1.5 text-[0.6875rem] font-semibold text-white hover:bg-sky-800"
                        >
                          <Play className="h-3 w-3" />
                          Lancer · {targetBay.name}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="lg:col-span-4 surface-elevated rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-sky-700" />
                <h2 className="font-display text-sm font-bold text-slate-900">Laveurs</h2>
              </div>
              <span className="text-[0.6875rem] font-bold text-emerald-700 tabular-nums">
                {availableWashers.length} / {washers.length} dispo
              </span>
            </div>
            {washers.length === 0 ? (
              <p className="text-xs text-slate-500">Aucun laveur enregistré.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {washers.slice(0, 8).map((w) => (
                  <span
                    key={w.id}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[0.6875rem] font-semibold ${
                      w.status === 'disponible'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-slate-100 text-slate-500'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        w.status === 'disponible' ? 'bg-emerald-500' : 'bg-slate-400'
                      }`}
                    />
                    <span className="max-w-[110px] truncate">{w.fullName}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Add Bay Drawer */}
      <AnimatePresence>
        {showAddBay && (
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.98 }}
            transition={{ duration: 0.25, ease: MOTION_EASE }}
            className="surface-elevated-sky rounded-2xl p-5"
          >
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-sm font-bold text-slate-900">Nouvelle baie de lavage</h2>
              <button type="button" onClick={() => setShowAddBay(false)} className="text-slate-400 hover:text-slate-700">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1 min-w-0">
                <label className="block text-xs font-semibold text-slate-600 mb-1">Nom de la baie</label>
                <input
                  type="text"
                  value={newBayName}
                  onChange={(e) => setNewBayName(e.target.value)}
                  placeholder={`Ex. Baie ${bays.length + 1} · Express`}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-sky-600"
                />
              </div>
              <div className="sm:w-auto">
                <label className="block text-xs font-semibold text-slate-600 mb-1">Type d’équipement</label>
                <select
                  value={newBayType}
                  onChange={(e) => setNewBayType(e.target.value as Bay['type'])}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-sky-600"
                >
                  <option value="standard">Standard</option>
                  <option value="haute_pression">Haute pression</option>
                  <option value="finition">Finition & Polish</option>
                  <option value="moteur">Moteur & 4x4</option>
                </select>
              </div>
              <motion.button
                type="button"
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.96 }}
                onClick={handleCreateBay}
                className="w-full sm:w-auto min-h-[44px] btn-primary-elevated rounded-xl px-4 py-2 text-sm font-semibold text-white whitespace-nowrap"
              >
                Créer la baie
              </motion.button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Elevated Bays Grid */}
      <StaggerGrid className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
        {filteredBays.map((bay) => {
          const ticket = tickets.find((t) => t.id === bay.currentTicketId);
          const assignedWashers = washers.filter((w) => bay.assignedWasherIds.includes(w.id));
          const elapsed = bay.startedAt ? formatElapsedMinutes(bay.startedAt, nowMs) : 0;
          const progress =
            bay.status === 'available' || bay.status === 'maintenance'
              ? 0
              : Math.min(100, Math.round((elapsed / Math.max(1, bay.estimatedMinutes)) * 100));
          const overdue =
            (bay.status === 'occupied' || bay.status === 'drying') &&
            elapsed > bay.estimatedMinutes;

          return (
            <StaggerItem key={bay.id} className="flex">
              <ElevatedCard
                variant={
                  overdue
                    ? 'amber'
                    : bay.status === 'occupied' || bay.status === 'drying'
                      ? 'sky'
                      : 'default'
                }
                className={`flex flex-col w-full rounded-3xl p-6 ${overdue ? 'ring-1 ring-amber-400/60' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-extrabold text-slate-900">{bay.name}</h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Baie #{bay.number} · {bay.type.replace('_', ' ')}
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-bold ${
                      overdue
                        ? 'text-amber-700'
                        : bay.status === 'available'
                          ? 'text-emerald-700'
                          : bay.status === 'occupied'
                            ? 'text-sky-700'
                            : bay.status === 'drying'
                              ? 'text-indigo-700'
                              : 'text-slate-500'
                    }`}
                  >
                    {overdue && (
                      <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                        <span className="absolute inline-flex h-full w-full rounded-full bg-amber-500 opacity-75 motion-safe:animate-ping" />
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-600" />
                      </span>
                    )}
                    {overdue
                      ? 'Temps dépassé'
                      : bay.status === 'available'
                        ? 'Libre'
                        : bay.status === 'occupied'
                          ? 'En lavage'
                          : bay.status === 'drying'
                            ? 'Séchage & finition'
                            : 'Maintenance'}
                  </span>
                </div>

                <div className="mt-5 flex-1">
                  {ticket ? (
                    <div className="space-y-3.5">
                      <div className="flex items-baseline justify-between gap-2 pb-3 border-b border-slate-200/70">
                        <div>
                          <span className="font-mono text-xs font-bold text-sky-700 tabular-nums">
                            {ticket.ticketNumber}
                          </span>
                          <p className="font-display text-lg font-extrabold text-slate-900 tracking-tight tabular-nums">
                            {ticket.plateNumber}
                          </p>
                          <p className="text-xs text-slate-500">
                            {ticket.clientName} · {getVehicleLabel(ticket.vehicleType)}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-mono text-sm font-extrabold text-slate-900 tabular-nums">
                            {formatFCFA(ticketNetAmount(ticket))}
                          </p>
                          <p className="text-xs text-slate-500">{ticket.formulaName}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 text-xs text-slate-600">
                        <Users className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">
                          {assignedWashers.length > 0
                            ? assignedWashers.map((w) => w.fullName).join(', ')
                            : 'Aucun laveur assigné'}
                        </span>
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span
                            className={`inline-flex items-center gap-1 font-semibold tabular-nums ${
                              overdue
                                ? 'text-amber-700 font-bold motion-safe:animate-pulse'
                                : 'text-slate-700'
                            }`}
                          >
                            {overdue ? (
                              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                            ) : (
                              <Clock className="h-3.5 w-3.5 text-slate-400" />
                            )}
                            {elapsed} min écoulées
                            {overdue && (
                              <span className="ml-0.5 font-mono text-[0.6875rem] text-orange-700">
                                (+{elapsed - bay.estimatedMinutes} min)
                              </span>
                            )}
                          </span>
                          <span className="text-slate-500 tabular-nums">
                            Estimé {bay.estimatedMinutes} min
                          </span>
                        </div>
                        <MotionProgressBar
                          percent={Math.max(8, progress)}
                          barClassName={`h-full rounded-full ${
                            overdue
                              ? 'bg-gradient-to-r from-amber-500 to-orange-600 motion-safe:animate-pulse'
                              : bay.status === 'drying'
                                ? 'bg-gradient-to-r from-indigo-500 to-indigo-700'
                                : 'bg-gradient-to-r from-sky-500 to-sky-700'
                          }`}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200/70 bg-slate-50/80 py-8 px-4 text-center">
                      {bay.status === 'maintenance' ? (
                        <>
                          <Wrench className="h-7 w-7 text-slate-400" />
                          <p className="mt-2 text-sm font-semibold text-slate-700">Baie en maintenance</p>
                          <p className="text-xs text-slate-500">Réactivez dès la fin d’intervention</p>
                        </>
                      ) : (
                        <>
                          <CarFront className="h-7 w-7 text-emerald-600" />
                          <p className="mt-2 text-sm font-semibold text-slate-800">Baie disponible</p>
                          <p className="text-xs text-slate-500">
                            {waitingTickets.length > 0
                              ? `${waitingTickets.length} véhicule(s) attendent en file`
                              : 'Créez un ticket pour démarrer'}
                          </p>
                        </>
                      )}
                    </div>
                  )}
                </div>

                <div className="mt-5 pt-4 border-t border-slate-200/70 flex items-center gap-2">
                  {bay.status === 'available' && (
                    <>
                      <motion.button
                        type="button"
                        whileHover={waitingTickets.length > 0 ? { scale: 1.025 } : undefined}
                        whileTap={waitingTickets.length > 0 ? { scale: 0.96 } : undefined}
                        transition={MOTION_SPRING}
                        onClick={() => handleQuickAssign(bay)}
                        disabled={waitingTickets.length === 0}
                        className="flex-1 btn-primary-elevated inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-white disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Lancer suivant
                      </motion.button>
                      {waitingTickets.length > 0 && (
                        <button
                          type="button"
                          onClick={() => openAssignModal(bay)}
                          title="Choisir un autre ticket ou laveur"
                          aria-label="Choisir manuellement"
                          className="btn-soft-elevated rounded-xl px-2.5 py-2.5 text-xs font-semibold text-slate-600"
                        >
                          <Users className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.08 }}
                        whileTap={{ scale: 0.92 }}
                        onClick={() => onToggleMaintenance(bay.id)}
                        title="Mettre en maintenance"
                        className="btn-soft-elevated rounded-xl px-3 py-2.5 text-xs font-medium text-slate-600"
                      >
                        <Wrench className="h-3.5 w-3.5" />
                      </motion.button>
                    </>
                  )}

                  {bay.status === 'occupied' && (
                    <>
                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.025 }}
                        whileTap={{ scale: 0.96 }}
                        onClick={() => onAdvanceBayStatus(bay.id, 'drying')}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2.5 text-xs font-semibold text-white shadow-md hover:bg-indigo-700 whitespace-nowrap"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        Passer en finition
                      </motion.button>
                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.04 }}
                        whileTap={{ scale: 0.95 }}
                        onClick={() => onAdvanceBayStatus(bay.id, 'complete')}
                        className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2.5 text-xs font-semibold text-emerald-800 shadow-sm hover:bg-emerald-100 whitespace-nowrap"
                      >
                        Terminer
                      </motion.button>
                    </>
                  )}

                  {bay.status === 'drying' && (
                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.025 }}
                      whileTap={{ scale: 0.96 }}
                      onClick={() => onAdvanceBayStatus(bay.id, 'complete')}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2.5 text-xs font-semibold text-white shadow-lg shadow-emerald-600/25 hover:bg-emerald-700 whitespace-nowrap"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Terminer & libérer la baie
                    </motion.button>
                  )}

                  {bay.status === 'maintenance' && (
                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.025 }}
                      whileTap={{ scale: 0.96 }}
                      onClick={() => onToggleMaintenance(bay.id)}
                      className="flex-1 btn-dark-elevated rounded-xl px-3 py-2.5 text-xs font-semibold text-white whitespace-nowrap"
                    >
                      Remettre en service
                    </motion.button>
                  )}
                  {(overdue || bay.status === 'maintenance') && onAlertBay && (
                    <button
                      type="button"
                      disabled={alertedBayIds.has(bay.id)}
                      onClick={() => {
                        onAlertBay(bay, elapsed, ticket);
                        setAlertedBayIds((prev) => new Set(prev).add(bay.id));
                      }}
                      title={
                        alertedBayIds.has(bay.id)
                          ? 'Alerte envoyée dans la messagerie'
                          : 'Alerter le propriétaire dans la messagerie interne'
                      }
                      aria-label={`Alerter pour ${bay.name}`}
                      className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors disabled:opacity-70 ${
                        alertedBayIds.has(bay.id)
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                      }`}
                    >
                      <BellRing className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onDeleteBay(bay.id)}
                    title="Supprimer la baie"
                    aria-label={`Supprimer la baie ${bay.name}`}
                    className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </ElevatedCard>
            </StaggerItem>
          );
        })}
      </StaggerGrid>

      {/* Spring Assign Ticket Modal */}
      <AnimatePresence>
        {assignModalBay && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 12 }}
              transition={MOTION_SPRING}
              className="w-full max-w-md rounded-3xl surface-elevated p-6"
            >
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="font-display text-lg font-extrabold text-slate-900">
                    Assigner à {assignModalBay.name}
                  </h3>
                  <p className="text-xs text-slate-500">Choisissez le ticket et le(s) laveur(s)</p>
                </div>
                <button
                  type="button"
                  onClick={() => setAssignModalBay(null)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Ticket en attente
                  </label>
                  <select
                    value={selectedTicketId}
                    onChange={(e) => setSelectedTicketId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-sky-600"
                  >
                    {waitingTickets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.ticketNumber} · {t.plateNumber} — {t.formulaName} ({formatFCFA(ticketNetAmount(t))})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Laveur(s) assigné(s)
                  </label>
                  <div className="grid grid-cols-1 gap-2 max-h-48 overflow-y-auto">
                    {washers.map((w) => {
                      const checked = selectedWasherIds.includes(w.id);
                      return (
                        <motion.button
                          key={w.id}
                          type="button"
                          whileHover={{ scale: 1.01 }}
                          whileTap={{ scale: 0.98 }}
                          onClick={() => toggleWasherSelection(w.id)}
                          className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-left text-sm transition-colors ${
                            checked
                              ? 'border-sky-500 bg-sky-50 text-sky-900 shadow-sm'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <div>
                            <p className="font-semibold text-xs">{w.fullName}</p>
                            <p className="text-[0.6875rem] text-slate-500">{w.specialty}</p>
                          </div>
                          <span className="text-[0.6875rem] font-semibold">
                            {checked ? 'Sélectionné' : w.status === 'disponible' ? 'Disponible' : 'Occupé'}
                          </span>
                        </motion.button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="mt-6 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAssignModalBay(null)}
                  className="btn-soft-elevated rounded-xl px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Annuler
                </button>
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.96 }}
                  onClick={handleConfirmAssign}
                  disabled={!selectedTicketId}
                  className="btn-primary-elevated rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"
                >
                  Démarrer le lavage
                </motion.button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
