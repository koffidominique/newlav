import type {
  InternalConversation,
  InternalConversationCategory,
  InternalConversationStatus,
  InternalMessage,
  InternalMessageContextRef,
  Station,
  UserAccount,
  UserRole,
} from '../types';

export const INTERNAL_CATEGORY_META: Record<
  InternalConversationCategory,
  { label: string; shortLabel: string; badgeClass: string }
> = {
  general: {
    label: 'Général',
    shortLabel: 'Général',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  operations: {
    label: 'Opérations & Baies',
    shortLabel: 'Opérations',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  caisse: {
    label: 'Caisse & Encaissement',
    shortLabel: 'Caisse',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  stock: {
    label: 'Stocks & Produits',
    shortLabel: 'Stock',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  equipe: {
    label: 'Équipe & Présences',
    shortLabel: 'Équipe',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  incident: {
    label: 'Incident & Remise',
    shortLabel: 'Incident',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};

export const INTERNAL_STATUS_LABELS: Record<InternalConversationStatus, string> = {
  open: 'Ouverte',
  resolved: 'Résolue',
  archived: 'Archivée',
};

export const ROLE_SHORT_LABELS: Record<UserRole, string> = {
  owner: 'Propriétaire',
  manager: 'Gérant',
  cashier: 'Caissier',
  super_admin: 'Support',
};

export const QUICK_TEMPLATES: Array<{
  id: string;
  label: string;
  category: InternalConversationCategory;
  priority: 'normal' | 'urgent';
  body: string;
}> = [
  {
    id: 'tpl_stock',
    label: 'Stock critique',
    category: 'stock',
    priority: 'urgent',
    body: 'Bonjour, un produit de lavage est sous le seuil critique. Pouvez-vous valider la commande de réapprovisionnement ?',
  },
  {
    id: 'tpl_cash',
    label: 'Écart de caisse',
    category: 'caisse',
    priority: 'urgent',
    body: 'Point caisse : un écart a été constaté lors du comptage. Je vous transmets le détail pour vérification.',
  },
  {
    id: 'tpl_discount',
    label: 'Validation remise',
    category: 'incident',
    priority: 'normal',
    body: 'Un client fidèle demande une remise exceptionnelle sur son ticket. Pouvez-vous confirmer votre accord ?',
  },
  {
    id: 'tpl_bay',
    label: 'Retard / Panne baie',
    category: 'operations',
    priority: 'urgent',
    body: 'Alerte terrain : ralentissement ou problème technique constaté sur une baie. Merci de confirmer la conduite à tenir.',
  },
  {
    id: 'tpl_shift',
    label: 'Passage de relais',
    category: 'equipe',
    priority: 'normal',
    body: 'Tout est en ordre côté station pour la relève. Les tickets en cours et la caisse sont à jour.',
  },
];

export function sortMessagesChronologically(messages: InternalMessage[]): InternalMessage[] {
  return [...messages].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

export function getLastInternalMessage(conversation: InternalConversation): InternalMessage | null {
  if (conversation.messages.length === 0) return null;
  const sorted = sortMessagesChronologically(conversation.messages);
  return sorted[sorted.length - 1] ?? null;
}

export function isMessageReadByUser(message: InternalMessage, userId: string): boolean {
  if (!userId) return true;
  if (message.senderId === userId) return true;
  return Array.isArray(message.readBy) && message.readBy.includes(userId);
}

export function countUnreadInConversation(
  conversation: InternalConversation,
  userId: string
): number {
  if (!userId) return 0;
  return conversation.messages.filter((msg) => !isMessageReadByUser(msg, userId)).length;
}

export function countTotalUnreadInternalMessages(
  conversations: InternalConversation[],
  userId: string
): number {
  if (!userId) return 0;
  return conversations.reduce(
    (sum, conv) => sum + (conv.status === 'archived' ? 0 : countUnreadInConversation(conv, userId)),
    0
  );
}

export function isMessageReadByOther(message: InternalMessage, senderId: string): boolean {
  return (message.readBy ?? []).some((readerId) => readerId !== senderId);
}

export function sortConversations(conversations: InternalConversation[]): InternalConversation[] {
  return [...conversations].sort((a, b) => {
    const aArchived = a.status === 'archived' ? 1 : 0;
    const bArchived = b.status === 'archived' ? 1 : 0;
    if (aArchived !== bArchived) return aArchived - bArchived;

    const aPinned = a.pinned ? 1 : 0;
    const bPinned = b.pinned ? 1 : 0;
    if (aPinned !== bPinned) return bPinned - aPinned;

    const aTime = Date.parse(a.lastMessageAt || a.updatedAt || a.createdAt) || 0;
    const bTime = Date.parse(b.lastMessageAt || b.updatedAt || b.createdAt) || 0;
    return bTime - aTime;
  });
}

export type InternalConversationFilterStatus = InternalConversationStatus | 'all' | 'unread' | 'read';

export interface InternalConversationFilter {
  query?: string;
  category?: InternalConversationCategory | 'all';
  status?: InternalConversationFilterStatus;
  userId?: string;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function countConversationsByStatus(
  conversations: InternalConversation[],
  userId: string
): Record<InternalConversationFilterStatus, number> {
  const counts: Record<InternalConversationFilterStatus, number> = {
    all: 0,
    unread: 0,
    read: 0,
    open: 0,
    resolved: 0,
    archived: 0,
  };

  for (const conv of conversations) {
    if (conv.status === 'archived') {
      counts.archived += 1;
      continue;
    }
    counts.all += 1;
    if (conv.status === 'open') counts.open += 1;
    if (conv.status === 'resolved') counts.resolved += 1;
    if (countUnreadInConversation(conv, userId) > 0) counts.unread += 1;
    else counts.read += 1;
  }

  return counts;
}

export function filterConversations(
  conversations: InternalConversation[],
  filter: InternalConversationFilter
): InternalConversation[] {
  const query = normalizeSearchText(filter.query ?? '');
  const category = filter.category ?? 'all';
  const status = filter.status ?? 'all';
  const userId = filter.userId ?? '';

  return sortConversations(conversations).filter((conv) => {
    if (category !== 'all' && conv.category !== category) return false;
    if (status === 'unread') {
      if (conv.status === 'archived' || countUnreadInConversation(conv, userId) === 0) return false;
    } else if (status === 'read') {
      if (conv.status === 'archived' || countUnreadInConversation(conv, userId) > 0) return false;
    } else if (status !== 'all' && conv.status !== status) {
      return false;
    } else if (status === 'all' && conv.status === 'archived') {
      return false;
    }
    if (!query) return true;
    const inSubject = normalizeSearchText(conv.subject).includes(query);
    const inMessages = conv.messages.some(
      (msg) =>
        normalizeSearchText(msg.body).includes(query) ||
        normalizeSearchText(msg.senderName).includes(query) ||
        (msg.contextRef ? normalizeSearchText(msg.contextRef.label).includes(query) : false)
    );
    return inSubject || inMessages;
  });
}

export function formatDayHeading(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (diffDays === 0) return 'Aujourd’hui';
  if (diffDays === 1) return 'Hier';
  return new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short',
    day: '2-digit',
    month: 'long',
  }).format(date);
}

export function groupMessagesByDay(
  messages: InternalMessage[],
  now = new Date()
): Array<{ dayKey: string; label: string; messages: InternalMessage[] }> {
  const sorted = sortMessagesChronologically(messages);
  const groups: Array<{ dayKey: string; label: string; messages: InternalMessage[] }> = [];
  for (const msg of sorted) {
    const dayKey = msg.createdAt.slice(0, 10);
    const lastGroup = groups[groups.length - 1];
    if (lastGroup && lastGroup.dayKey === dayKey) {
      lastGroup.messages.push(msg);
    } else {
      groups.push({
        dayKey,
        label: formatDayHeading(msg.createdAt, now),
        messages: [msg],
      });
    }
  }
  return groups;
}

export function getStationCounterpart(
  station: Station | null,
  users: UserAccount[],
  currentUser: UserAccount
): { name: string; roleLabel: string; phone?: string } {
  if (!station) return { name: 'Équipe station', roleLabel: 'Interlocuteur' };
  if (currentUser.role === 'owner') {
    const manager = users.find(
      (u) => u.ownerId === station.ownerId && (u.role === 'manager' || u.role === 'cashier')
    );
    return {
      name: manager?.fullName || station.managerName || 'Gérant de station',
      roleLabel: manager ? ROLE_SHORT_LABELS[manager.role] : 'Gérant',
      phone: manager?.phone || station.managerPhone || undefined,
    };
  }
  const owner = users.find((u) => u.id === station.ownerId);
  return {
    name: owner?.fullName || 'Propriétaire',
    roleLabel: 'Propriétaire',
    phone: owner?.phone || station.phone || undefined,
  };
}

export function contextRefTargetTab(ref: InternalMessageContextRef): string {
  switch (ref.type) {
    case 'ticket':
      return 'tickets';
    case 'bay':
      return 'bays';
    case 'inventory':
      return 'finance';
    case 'cash':
      return 'cash';
    default:
      return 'dashboard';
  }
}

export function isLocalId(id: string): boolean {
  return /^(iconv|imsg)_/.test(id);
}

/**
 * Derives a clean daily task draft from an internal message.
 */
export function buildTaskFromMessage(
  message: InternalMessage,
  conversation: Pick<InternalConversation, 'subject' | 'priority'>
): { title: string; kind: 'urgent' | 'routine' } {
  const snippet = message.body.replace(/\s+/g, ' ').trim();
  const base = snippet || conversation.subject.trim() || 'Suivi message interne';
  const title = base.length > 118 ? `${base.slice(0, 117).trimEnd()}…` : base;
  const kind: 'urgent' | 'routine' =
    message.priority === 'urgent' || conversation.priority === 'urgent' ? 'urgent' : 'routine';
  return { title, kind };
}

export interface CashSummaryDraftInput {
  stationName: string;
  theoreticalTotal: number;
  expectedTotal: number;
  actualTotal: number;
  differenceTotal: number;
  operatingExpenses: number;
  advances: number;
  notes?: string;
}

function formatFcfaSimple(amount: number): string {
  return `${Math.round(amount).toLocaleString('fr-FR')} FCFA`;
}

/**
 * Generates a structured urgent alert message when a bay exceeds its estimated duration
 * or requires maintenance attention.
 */
export function buildBayDelayAlertInput(params: {
  bayId: string;
  bayName: string;
  bayStatus: 'occupied' | 'drying' | 'maintenance';
  elapsedMinutes?: number;
  estimatedMinutes?: number;
  ticketNumber?: string;
  plateNumber?: string;
}) {
  const refLabel = params.ticketNumber
    ? `${params.bayName} · ${params.ticketNumber}`
    : params.bayName;

  if (params.bayStatus === 'maintenance') {
    return {
      subject: `Maintenance · ${params.bayName}`,
      category: 'operations' as InternalConversationCategory,
      priority: 'urgent' as const,
      body: `Alerte terrain : ${params.bayName} est actuellement en maintenance et indisponible. Merci de confirmer l’intervention prévue.`,
      contextRef: {
        type: 'bay' as const,
        id: params.bayId,
        label: refLabel,
      },
    };
  }

  const elapsed = params.elapsedMinutes ?? 0;
  const estimated = params.estimatedMinutes ?? 0;
  const overBy = Math.max(0, elapsed - estimated);
  const vehiclePart = params.plateNumber
    ? ` (véhicule ${params.plateNumber}${params.ticketNumber ? ` · ${params.ticketNumber}` : ''})`
    : '';

  return {
    subject: `Retard ${params.bayName} (+${overBy} min)`,
    category: 'operations' as InternalConversationCategory,
    priority: 'urgent' as const,
    body: `Alerte délai sur ${params.bayName}${vehiclePart} : ${elapsed} min écoulées pour ${estimated} min estimées (+${overBy} min de retard). Besoin d’un renfort ou d’une consigne.`,
    contextRef: {
      type: 'bay' as const,
      id: params.bayId,
      label: refLabel,
    },
  };
}

/**
 * Generates an end-of-day cash register Z closing summary for the Owner <-> Manager channel.
 */
export function buildCashClosingSummaryInput(input: CashSummaryDraftInput) {
  const hasVariance = input.differenceTotal !== 0;
  const sign = input.differenceTotal > 0 ? '+' : '';
  const dateLabel = new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date());

  const lines = [
    `Clôture de caisse Z — ${input.stationName} (${dateLabel})`,
    `• Théorique : ${formatFcfaSimple(input.theoreticalTotal)}`,
    `• Attendu compté : ${formatFcfaSimple(input.expectedTotal)}`,
    `• Réel saisi : ${formatFcfaSimple(input.actualTotal)}`,
    `• Écart Z : ${sign}${formatFcfaSimple(input.differenceTotal)}${hasVariance ? ' (à vérifier)' : ' (équilibré)'}`,
    `• Dépenses : ${formatFcfaSimple(input.operatingExpenses)} · Avances laveurs : ${formatFcfaSimple(input.advances)}`,
  ];
  if (input.notes?.trim()) {
    lines.push(`• Note : ${input.notes.trim()}`);
  }

  return {
    subject: hasVariance
      ? `Clôture Z avec écart (${sign}${formatFcfaSimple(input.differenceTotal)})`
      : `Clôture Z · ${dateLabel}`,
    category: 'caisse' as InternalConversationCategory,
    priority: hasVariance ? ('urgent' as const) : ('normal' as const),
    body: lines.join('\n'),
    contextRef: {
      type: 'cash' as const,
      label: `Clôture Z · ${dateLabel}`,
    },
  };
}

/**
 * Generates a focused urgent alert for an existing cash discrepancy.
 */
export function buildCashVarianceAlertInput(input: CashSummaryDraftInput) {
  const sign = input.differenceTotal > 0 ? '+' : '';
  const direction = input.differenceTotal < 0 ? 'manquant' : 'excédent';
  return {
    subject: `Écart de caisse (${sign}${formatFcfaSimple(input.differenceTotal)})`,
    category: 'caisse' as InternalConversationCategory,
    priority: 'urgent' as const,
    body: `Signalement d’écart sur ${input.stationName} : ${sign}${formatFcfaSimple(input.differenceTotal)} (${direction}). Attendu : ${formatFcfaSimple(input.expectedTotal)} · Réel compté : ${formatFcfaSimple(input.actualTotal)}. Merci de vérifier ensemble.`,
    contextRef: {
      type: 'cash' as const,
      label: `Écart caisse · ${sign}${formatFcfaSimple(input.differenceTotal)}`,
    },
  };
}

/**
 * Generates an urgent stock reorder request for the Owner <-> Manager channel.
 */
export function buildLowStockReorderAlertInput(params: {
  stationName: string;
  items: Array<{
    id: string;
    name: string;
    quantity: number;
    minThreshold: number;
    unit: string;
    suggestedQty: number;
    estimatedCost: number;
    supplierName?: string;
  }>;
}) {
  const count = params.items.length;
  const totalCost = params.items.reduce((sum, item) => sum + Math.max(0, item.estimatedCost), 0);
  const singleItem = count === 1 ? params.items[0] : undefined;
  const lines = [
    `Demande de réapprovisionnement — ${params.stationName}`,
    ...params.items.map((item) => {
      const supplier = item.supplierName ? ` · ${item.supplierName}` : '';
      const cost = item.estimatedCost > 0 ? ` (est. ${formatFcfaSimple(item.estimatedCost)})` : '';
      return `• ${item.name} : reste ${item.quantity} ${item.unit} (seuil ${item.minThreshold}) → commander ${item.suggestedQty} ${item.unit}${cost}${supplier}`;
    }),
  ];
  if (totalCost > 0) {
    lines.push(`Total estimé : ${formatFcfaSimple(totalCost)}`);
  }

  return {
    subject: singleItem
      ? `Réappro stock · ${singleItem.name}`
      : `Réappro stock · ${count} produit${count > 1 ? 's' : ''} critique${count > 1 ? 's' : ''}`,
    category: 'stock' as InternalConversationCategory,
    priority: 'urgent' as const,
    body: lines.join('\n'),
    contextRef: {
      type: 'inventory' as const,
      id: singleItem?.id,
      label: singleItem ? singleItem.name : `${count} alertes stock`,
    },
  };
}

/**
 * Generates a daily washer attendance and absence summary for the Owner <-> Manager channel.
 */
export function buildAttendanceSummaryInput(params: {
  stationName: string;
  date: string;
  totalWashers: number;
  presentNames: string[];
  lateNames: string[];
  absentNames: string[];
  unrecordedNames: string[];
}) {
  const hasIssue = params.absentNames.length > 0 || params.lateNames.length > 0;
  const lines = [
    `Pointage équipe — ${params.stationName} (${params.date})`,
    `• Présents : ${params.presentNames.length} / ${params.totalWashers}${params.presentNames.length > 0 ? ` (${params.presentNames.join(', ')})` : ''}`,
    `• En retard : ${params.lateNames.length}${params.lateNames.length > 0 ? ` (${params.lateNames.join(', ')})` : ''}`,
    `• Absents : ${params.absentNames.length}${params.absentNames.length > 0 ? ` (${params.absentNames.join(', ')})` : ''}`,
  ];
  if (params.unrecordedNames.length > 0) {
    lines.push(`• Non pointés : ${params.unrecordedNames.length} (${params.unrecordedNames.join(', ')})`);
  }

  return {
    subject: hasIssue
      ? `Pointage ${params.date} · ${params.absentNames.length} absent${params.absentNames.length > 1 ? 's' : ''}, ${params.lateNames.length} retard${params.lateNames.length > 1 ? 's' : ''}`
      : `Pointage ${params.date} · Équipe au complet`,
    category: 'equipe' as InternalConversationCategory,
    priority: hasIssue ? ('urgent' as const) : ('normal' as const),
    body: lines.join('\n'),
  };
}

/**
 * Generates a weekly or monthly revenue & profit digest for the Owner <-> Manager channel.
 */
export function buildPeriodDigestInput(params: {
  stationName: string;
  period: 'week' | 'month';
  from: string;
  to: string;
  revenue: number;
  operatingExpenses: number;
  advances: number;
  paidPayroll: number;
  net: number;
  tickets: number;
  previousRevenue: number;
  previousNet: number;
}) {
  const periodLabel = params.period === 'week' ? 'hebdomadaire' : 'mensuel';
  const revenueDelta = params.revenue - params.previousRevenue;
  const revenueDeltaPct =
    params.previousRevenue > 0
      ? Math.round((revenueDelta / params.previousRevenue) * 100)
      : null;
  const deltaText =
    revenueDeltaPct !== null
      ? ` (${revenueDeltaPct >= 0 ? '+' : ''}${revenueDeltaPct}% vs période préc.)`
      : revenueDelta !== 0
        ? ` (${revenueDelta >= 0 ? '+' : ''}${formatFcfaSimple(revenueDelta)} vs période préc.)`
        : '';

  const lines = [
    `Bilan ${periodLabel} — ${params.stationName} (${params.from} → ${params.to})`,
    `• CA encaissé : ${formatFcfaSimple(params.revenue)}${deltaText}`,
    `• Tickets payés : ${params.tickets}`,
    `• Dépenses : ${formatFcfaSimple(params.operatingExpenses)} · Avances : ${formatFcfaSimple(params.advances)}`,
    `• Paie versée : ${formatFcfaSimple(params.paidPayroll)}`,
    `• Résultat net : ${formatFcfaSimple(params.net)} (préc. ${formatFcfaSimple(params.previousNet)})`,
  ];

  return {
    subject: `Bilan ${periodLabel} · ${params.stationName} (${params.from})`,
    category: 'caisse' as InternalConversationCategory,
    priority: params.net < 0 ? ('urgent' as const) : ('normal' as const),
    body: lines.join('\n'),
    contextRef: {
      type: 'cash' as const,
      label: `Bilan ${periodLabel} · ${params.from}`,
    },
  };
}

/**
 * Generates a compact shift handover summary for the Owner <-> Manager channel.
 */
export function buildShiftHandoverInput(params: {
  stationName: string;
  revenueToday: number;
  completedCount: number;
  activeBays: number;
  totalBays: number;
  overdueBays: number;
  waitingTickets: number;
  cashOpen: boolean;
  openingFloat?: number;
  urgentTasksPending: number;
  lowStockCount?: number;
}) {
  const nowLabel = new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date());

  const hasAlert =
    params.overdueBays > 0 ||
    params.urgentTasksPending > 0 ||
    (params.lowStockCount ?? 0) > 0;

  const lines = [
    `Relève de poste — ${params.stationName} (${nowLabel})`,
    `• Recette du jour : ${formatFcfaSimple(params.revenueToday)} (${params.completedCount} livré${params.completedCount > 1 ? 's' : ''})`,
    `• Baies actives : ${params.activeBays} / ${params.totalBays}${params.overdueBays > 0 ? ` · ${params.overdueBays} en retard` : ''}`,
    `• File d’attente : ${params.waitingTickets} véhicule${params.waitingTickets > 1 ? 's' : ''}`,
    `• Caisse : ${params.cashOpen ? `Ouverte (fond ${formatFcfaSimple(params.openingFloat ?? 0)})` : 'Fermée'}`,
  ];

  if (params.urgentTasksPending > 0) {
    lines.push(`• Tâches urgentes restantes : ${params.urgentTasksPending}`);
  }
  if ((params.lowStockCount ?? 0) > 0) {
    lines.push(`• Alertes stock bas : ${params.lowStockCount} produit(s)`);
  }

  return {
    subject: `Relève ${params.stationName} · ${nowLabel}`,
    category: 'operations' as InternalConversationCategory,
    priority: hasAlert ? ('urgent' as const) : ('normal' as const),
    body: lines.join('\n'),
  };
}


