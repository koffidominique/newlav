import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  Archive,
  ArrowLeft,
  Bell,
  BellOff,
  CarFront,
  Check,
  CheckCheck,
  CheckCircle2,
  CheckSquare,
  Clock,
  Edit3,
  ImagePlus,
  Loader2,
  MessageSquare,
  Package,
  Paperclip,
  Pin,
  Plus,
  ReceiptText,
  Reply,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  WalletCards,
  X,
  Zap,
} from 'lucide-react';
import type {
  Bay,
  InternalConversation,
  InternalConversationCategory,
  InternalConversationStatus,
  InternalMessage,
  InternalMessageAttachment,
  InternalMessageContextRef,
  InternalMessagePriority,
  InventoryItem,
  Station,
  UserAccount,
  WashTicket,
} from '../types';
import type { CreateConversationInput, SendMessageInput } from '../hooks/useInternalMessagingActions';
import { useInternalChatPresence } from '../hooks/useInternalChatPresence';
import {
  useBrowserAlertPreference,
  useMessageSoundPreference,
} from '../hooks/useIncomingMessageSound';
import {
  INTERNAL_CATEGORY_META,
  INTERNAL_STATUS_LABELS,
  QUICK_TEMPLATES,
  ROLE_SHORT_LABELS,
  buildTaskFromMessage,
  contextRefTargetTab,
  countConversationsByStatus,
  countUnreadInConversation,
  filterConversations,
  getLastInternalMessage,
  getStationCounterpart,
  groupMessagesByDay,
  isLocalId,
  isMessageReadByOther,
  type InternalConversationFilterStatus,
} from '../lib/internalMessaging';
import {
  MAX_ATTACHMENTS_PER_MESSAGE,
  isSafeImageUrl,
  prepareInternalChatAttachment,
} from '../lib/internalChatMedia';
import { internalConversationSchema, internalMessageSchema } from '../lib/validation/schemas';
import { formatDateShort, formatTimeShort } from '../utils/format';
import { EmptyState } from './QueryState';

export interface InternalMessagingViewProps {
  station: Station;
  currentUser: UserAccount;
  users: UserAccount[];
  conversations: InternalConversation[];
  tickets: WashTicket[];
  bays: Bay[];
  inventory: InventoryItem[];
  isOnline: boolean;
  onCreateConversation: (input: CreateConversationInput) => string | null;
  onSendMessage: (input: SendMessageInput) => boolean;
  onEditMessage: (conversationId: string, messageId: string, newBody: string) => boolean;
  onDeleteMessage: (conversationId: string, messageId: string) => void | Promise<void>;
  onMarkRead: (conversationId: string) => void;
  onTogglePin: (conversationId: string) => void;
  onUpdateStatus: (conversationId: string, status: InternalConversationStatus) => void;
  onDeleteConversation: (conversationId: string) => void | Promise<void>;
  onOpenTab: (tab: string) => void;
  onAddTask?: (title: string, kind: 'urgent' | 'routine') => void;
}

const CONTEXT_ICONS = {
  ticket: ReceiptText,
  bay: CarFront,
  inventory: Package,
  cash: WalletCards,
};

const CATEGORIES = Object.keys(INTERNAL_CATEGORY_META) as InternalConversationCategory[];

export function InternalMessagingView({
  station,
  currentUser,
  users,
  conversations,
  tickets,
  bays,
  inventory,
  isOnline,
  onCreateConversation,
  onSendMessage,
  onEditMessage,
  onDeleteMessage,
  onMarkRead,
  onTogglePin,
  onUpdateStatus,
  onDeleteConversation,
  onOpenTab,
  onAddTask,
}: InternalMessagingViewProps) {
  const { soundEnabled, toggleSound } = useMessageSoundPreference();
  const { permission: browserPermission, alertsEnabled, toggleBrowserAlerts } = useBrowserAlertPreference();
  const [selectedId, setSelectedId] = useState<string>('');
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<InternalConversationCategory | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<InternalConversationFilterStatus>('all');

  const [showNew, setShowNew] = useState(false);
  const [newSubject, setNewSubject] = useState('');
  const [newCategory, setNewCategory] = useState<InternalConversationCategory>('operations');
  const [newPriority, setNewPriority] = useState<InternalMessagePriority>('normal');
  const [newBody, setNewBody] = useState('');
  const [newContext, setNewContext] = useState<InternalMessageContextRef | undefined>(undefined);
  const [newAttachments, setNewAttachments] = useState<InternalMessageAttachment[]>([]);

  const [draft, setDraft] = useState('');
  const [draftPriority, setDraftPriority] = useState<InternalMessagePriority>('normal');
  const [draftContext, setDraftContext] = useState<InternalMessageContextRef | undefined>(undefined);
  const [draftAttachments, setDraftAttachments] = useState<InternalMessageAttachment[]>([]);
  const [uploadingTarget, setUploadingTarget] = useState<'new' | 'reply' | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; name: string } | null>(null);
  const [convertedMsgIds, setConvertedMsgIds] = useState<Set<string>>(() => new Set());

  const [replyTo, setReplyTo] = useState<InternalMessage | null>(null);
  const [showContextPicker, setShowContextPicker] = useState<'new' | 'reply' | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);

  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingBody, setEditingBody] = useState('');
  const [formError, setFormError] = useState('');

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const newFileInputRef = useRef<HTMLInputElement | null>(null);
  const replyFileInputRef = useRef<HTMLInputElement | null>(null);

  const statusCounts = useMemo(
    () => countConversationsByStatus(conversations, currentUser.id),
    [conversations, currentUser.id]
  );

  const hasActiveFilters =
    searchQuery.trim().length > 0 || categoryFilter !== 'all' || statusFilter !== 'all';

  const resetFilters = () => {
    setSearchQuery('');
    setCategoryFilter('all');
    setStatusFilter('all');
  };

  const filteredConversations = useMemo(
    () =>
      filterConversations(conversations, {
        query: searchQuery,
        category: categoryFilter,
        status: statusFilter,
        userId: currentUser.id,
      }),
    [conversations, searchQuery, categoryFilter, statusFilter, currentUser.id]
  );

  const selected = useMemo(
    () =>
      conversations.find((c) => c.id === selectedId) ??
      filteredConversations[0] ??
      null,
    [conversations, selectedId, filteredConversations]
  );

  useEffect(() => {
    if (!selectedId && filteredConversations[0]) {
      setSelectedId(filteredConversations[0].id);
    }
  }, [selectedId, filteredConversations]);

  // Mark active conversation read whenever opened or new incoming messages arrive.
  useEffect(() => {
    if (!selected) return;
    if (selected.messages.some((m) => m.senderId !== currentUser.id && !(m.readBy ?? []).includes(currentUser.id))) {
      onMarkRead(selected.id);
    }
  }, [selected, currentUser.id, onMarkRead]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [selected?.id, selected?.messages.length]);

  useEffect(() => {
    if (!lightboxImage) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setLightboxImage(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxImage]);

  const { connected: presenceConnected, onlineMembers, activeTypingNames, sendTyping } =
    useInternalChatPresence({
      stationId: station.id,
      currentUser,
      activeConversationId: selected?.id ?? null,
    });

  const counterpart = useMemo(
    () => getStationCounterpart(station, users, currentUser),
    [station, users, currentUser]
  );

  const totalUnread = useMemo(
    () =>
      conversations.reduce(
        (sum, conv) => sum + (conv.status === 'archived' ? 0 : countUnreadInConversation(conv, currentUser.id)),
        0
      ),
    [conversations, currentUser.id]
  );

  const contextOptions = useMemo<InternalMessageContextRef[]>(() => {
    const items: InternalMessageContextRef[] = [];
    tickets
      .filter((t) => t.status !== 'completed' && t.status !== 'cancelled')
      .slice(0, 6)
      .forEach((t) => {
        items.push({
          type: 'ticket',
          id: t.id,
          label: `${t.ticketNumber} · ${t.plateNumber || 'Sans plaque'}`,
        });
      });
    bays.slice(0, 6).forEach((b) => {
      items.push({
        type: 'bay',
        id: b.id,
        label: b.name,
      });
    });
    inventory
      .filter((i) => i.quantity <= i.minThreshold)
      .slice(0, 5)
      .forEach((i) => {
        items.push({
          type: 'inventory',
          id: i.id,
          label: `${i.name} (${i.quantity} ${i.unit})`,
        });
      });
    items.push({
      type: 'cash',
      label: 'Session de caisse du jour',
    });
    return items;
  }, [tickets, bays, inventory]);

  const handleSelectConversation = (convId: string) => {
    setSelectedId(convId);
    setMobileShowThread(true);
    setReplyTo(null);
    setEditingMsgId(null);
    setShowContextPicker(null);
    setFormError('');
  };

  const handlePickPhotos = async (target: 'new' | 'reply', files: FileList | null) => {
    if (!files || files.length === 0) return;
    setFormError('');
    const existing = target === 'new' ? newAttachments : draftAttachments;
    const remaining = MAX_ATTACHMENTS_PER_MESSAGE - existing.length;
    if (remaining <= 0) {
      setFormError(`Maximum ${MAX_ATTACHMENTS_PER_MESSAGE} photos par message.`);
      return;
    }
    setUploadingTarget(target);
    try {
      const slice = Array.from(files).slice(0, remaining);
      const prepared: InternalMessageAttachment[] = [];
      for (const file of slice) {
        prepared.push(await prepareInternalChatAttachment(file, station.id, isOnline));
      }
      if (target === 'new') setNewAttachments((prev) => [...prev, ...prepared]);
      else setDraftAttachments((prev) => [...prev, ...prepared]);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Impossible d’ajouter cette photo.');
    } finally {
      setUploadingTarget(null);
      if (target === 'new' && newFileInputRef.current) newFileInputRef.current.value = '';
      if (target === 'reply' && replyFileInputRef.current) replyFileInputRef.current.value = '';
    }
  };

  const handleToggleBrowserAlerts = async () => {
    const result = await toggleBrowserAlerts();
    if (result === 'denied') {
      setFormError('Les notifications navigateur sont bloquées. Autorisez-les dans les réglages du navigateur.');
    } else if (result === 'unsupported') {
      setFormError('Ce navigateur ne prend pas en charge les notifications système.');
    } else {
      setFormError('');
    }
  };

  const handleConvertToTask = (msg: InternalMessage) => {
    if (!onAddTask || !selected) return;
    const draftTask = buildTaskFromMessage(msg, selected);
    onAddTask(draftTask.title, draftTask.kind);
    setConvertedMsgIds((prev) => {
      const next = new Set(prev);
      next.add(msg.id);
      return next;
    });
  };

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    const effectiveBody = newBody.trim() || (newAttachments.length > 0 ? 'Photo jointe' : '');
    const validation = internalConversationSchema.safeParse({
      subject: newSubject,
      category: newCategory,
      priority: newPriority,
      body: effectiveBody,
      contextRef: newContext,
      attachments: newAttachments.length > 0 ? newAttachments : undefined,
    });
    if (!validation.success) {
      setFormError(validation.error.issues[0]?.message ?? 'Discussion invalide.');
      return;
    }
    const createdId = onCreateConversation(validation.data);
    if (!createdId) return;
    setSelectedId(createdId);
    setMobileShowThread(true);
    setShowNew(false);
    setNewSubject('');
    setNewBody('');
    setNewPriority('normal');
    setNewContext(undefined);
    setNewAttachments([]);
    setShowContextPicker(null);
  };

  const submitReply = () => {
    if (!selected) return;
    setFormError('');
    const effectiveBody = draft.trim() || (draftAttachments.length > 0 ? 'Photo jointe' : '');
    const validation = internalMessageSchema.safeParse({
      body: effectiveBody,
      priority: draftPriority,
      replyToId: replyTo?.id,
      contextRef: draftContext,
      attachments: draftAttachments.length > 0 ? draftAttachments : undefined,
    });
    if (!validation.success) {
      setFormError(validation.error.issues[0]?.message ?? 'Message invalide.');
      return;
    }
    const sent = onSendMessage({
      conversationId: selected.id,
      body: validation.data.body,
      priority: validation.data.priority,
      replyToId: validation.data.replyToId,
      contextRef: validation.data.contextRef,
      attachments: validation.data.attachments,
    });
    if (!sent) return;
    setDraft('');
    setDraftPriority('normal');
    setDraftContext(undefined);
    setDraftAttachments([]);
    setReplyTo(null);
    setShowTemplates(false);
    setShowContextPicker(null);
    sendTyping(false);
  };

  const handleReplySubmit = (e: FormEvent) => {
    e.preventDefault();
    submitReply();
  };

  const handleDraftKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitReply();
    }
  };

  const handleSaveEdit = (messageId: string) => {
    if (!selected) return;
    if (!onEditMessage(selected.id, messageId, editingBody)) return;
    setEditingMsgId(null);
    setEditingBody('');
  };

  const groupedMessages = useMemo(
    () => (selected ? groupMessagesByDay(selected.messages) : []),
    [selected]
  );

  const messageById = useMemo(
    () => new Map((selected?.messages ?? []).map((m) => [m.id, m])),
    [selected]
  );

  const renderContextPicker = (target: 'new' | 'reply') => {
    if (showContextPicker !== target) return null;
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold text-slate-700">Joindre un élément de la station</p>
          <button
            type="button"
            onClick={() => setShowContextPicker(null)}
            className="text-slate-400 hover:text-slate-700"
            aria-label="Fermer le sélecteur"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {contextOptions.map((opt, idx) => {
            const Icon = CONTEXT_ICONS[opt.type];
            return (
              <button
                key={`${opt.type}-${opt.id ?? idx}`}
                type="button"
                onClick={() => {
                  if (target === 'new') setNewContext(opt);
                  else setDraftContext(opt);
                  setShowContextPicker(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-sky-400 hover:text-sky-700"
              >
                <Icon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="max-w-[200px] truncate">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900">
            Messagerie interne · Owner ↔ Gérant
          </h1>
          <p className="mt-1 text-sm text-slate-600 flex flex-wrap items-center gap-2">
            <span>
              Canal privé <strong className="text-slate-800">{station.name}</strong> · Interlocuteur :{' '}
              <strong className="text-slate-800">{counterpart.name}</strong> ({counterpart.roleLabel})
            </span>
            {presenceConnected && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[0.6875rem] font-semibold text-emerald-700">
                <span
                  className={`h-2 w-2 rounded-full ${
                    onlineMembers.length > 0 ? 'bg-emerald-500' : 'bg-slate-300'
                  }`}
                />
                {onlineMembers.length > 0
                  ? `${onlineMembers.length} connecté${onlineMembers.length > 1 ? 's' : ''}`
                  : 'Temps réel actif'}
              </span>
            )}
            {totalUnread > 0 && (
              <span className="inline-flex items-center rounded-full bg-sky-700 px-2.5 py-0.5 text-[0.6875rem] font-bold text-white tabular-nums">
                {totalUnread} non lu{totalUnread > 1 ? 's' : ''}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleSound}
            aria-pressed={soundEnabled}
            aria-label={
              soundEnabled
                ? 'Désactiver le signal sonore des nouveaux messages'
                : 'Activer le signal sonore des nouveaux messages'
            }
            title={soundEnabled ? 'Signal sonore activé' : 'Signal sonore coupé'}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              soundEnabled
                ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                : 'border-slate-200 bg-slate-100 text-slate-500 hover:bg-slate-200/70'
            }`}
          >
            {soundEnabled ? (
              <Volume2 className="h-4 w-4 text-sky-700 shrink-0" />
            ) : (
              <VolumeX className="h-4 w-4 shrink-0" />
            )}
            <span className="hidden sm:inline">{soundEnabled ? 'Son actif' : 'Muet'}</span>
          </button>

          {browserPermission !== 'unsupported' && (
            <button
              type="button"
              onClick={() => void handleToggleBrowserAlerts()}
              aria-pressed={alertsEnabled}
              aria-label={
                alertsEnabled
                  ? 'Désactiver les notifications navigateur en arrière-plan'
                  : 'Activer les notifications navigateur en arrière-plan'
              }
              title={
                alertsEnabled
                  ? 'Alertes navigateur actives (onglet masqué)'
                  : browserPermission === 'denied'
                    ? 'Notifications bloquées dans le navigateur'
                    : 'Activer les alertes quand l’onglet est masqué'
              }
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                alertsEnabled
                  ? 'border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100/80'
                  : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
              }`}
            >
              {alertsEnabled ? (
                <Bell className="h-4 w-4 text-sky-700 shrink-0" />
              ) : (
                <BellOff className="h-4 w-4 shrink-0" />
              )}
              <span className="hidden sm:inline">{alertsEnabled ? 'Alertes' : 'Alertes off'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setShowNew((prev) => !prev);
              setFormError('');
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-sky-800 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Nouvelle discussion
          </button>
        </div>
      </div>

      {formError && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
          {formError}
        </p>
      )}

      {/* New conversation form */}
      {showNew && (
        <form
          onSubmit={handleCreate}
          className="surface-elevated rounded-2xl border border-sky-200 p-5 space-y-3 animate-slide-up"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-slate-900">
              Ouvrir une discussion interne
            </h2>
            <button
              type="button"
              onClick={() => setShowNew(false)}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Fermer le formulaire"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <input
              type="text"
              required
              value={newSubject}
              onChange={(e) => setNewSubject(e.target.value)}
              placeholder="Sujet (ex: Commande shampoing, Écart caisse soir...)"
              className="sm:col-span-6 min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-sky-600"
            />
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as InternalConversationCategory)}
              className="sm:col-span-3 min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-sky-600"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {INTERNAL_CATEGORY_META[cat].label}
                </option>
              ))}
            </select>
            <select
              value={newPriority}
              onChange={(e) => setNewPriority(e.target.value as InternalMessagePriority)}
              className="sm:col-span-3 min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-sky-600"
            >
              <option value="normal">Priorité normale</option>
              <option value="urgent">Priorité urgente</option>
            </select>
          </div>

          {/* Quick templates */}
          <div className="flex flex-wrap gap-1.5">
            {QUICK_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => {
                  if (!newSubject.trim()) setNewSubject(tpl.label);
                  setNewCategory(tpl.category);
                  setNewPriority(tpl.priority);
                  setNewBody(tpl.body);
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[0.6875rem] font-semibold text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
              >
                {tpl.label}
              </button>
            ))}
          </div>

          <textarea
            required
            rows={3}
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            placeholder="Rédigez votre consigne, question ou alerte terrain..."
            className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm outline-none focus:border-sky-600"
          />

          {newContext && (
            <div className="inline-flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800">
              <span>Élément lié : {newContext.label}</span>
              <button type="button" onClick={() => setNewContext(undefined)} aria-label="Retirer l’élément lié">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {newAttachments.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {newAttachments.map((att) => (
                <div
                  key={att.id}
                  className="relative h-16 w-16 overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
                >
                  <img src={att.url} alt={att.name} className="h-full w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setNewAttachments((prev) => prev.filter((item) => item.id !== att.id))}
                    aria-label="Retirer la photo"
                    className="absolute right-0.5 top-0.5 rounded-full bg-slate-900/75 p-0.5 text-white hover:bg-slate-900"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {renderContextPicker('new')}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowContextPicker((prev) => (prev === 'new' ? null : 'new'))}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Paperclip className="h-3.5 w-3.5" />
                Joindre un ticket / baie / stock
              </button>
              <input
                ref={newFileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="hidden"
                onChange={(e) => void handlePickPhotos('new', e.target.files)}
              />
              <button
                type="button"
                disabled={uploadingTarget === 'new' || newAttachments.length >= MAX_ATTACHMENTS_PER_MESSAGE}
                onClick={() => newFileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {uploadingTarget === 'new' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ImagePlus className="h-3.5 w-3.5" />
                )}
                Photo preuve
              </button>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowNew(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={uploadingTarget === 'new'}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                Envoyer
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Two-pane Messenger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Conversation List */}
        <section
          className={`lg:col-span-4 surface-elevated rounded-2xl overflow-hidden flex flex-col max-h-[680px] ${
            mobileShowThread ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="p-3.5 border-b border-slate-100 space-y-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Rechercher dans la messagerie interne"
                placeholder="Rechercher un sujet, message, expéditeur, plaque..."
                className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-8 text-xs outline-none focus:border-sky-600 focus:bg-white"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Effacer la recherche"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Filtrer les discussions par statut">
              {(
                [
                  { id: 'all', label: 'Actives' },
                  { id: 'unread', label: 'Non lues' },
                  { id: 'read', label: 'Lues' },
                  { id: 'resolved', label: 'Résolues' },
                  { id: 'archived', label: 'Archives' },
                ] as const
              ).map((chip) => {
                const count = statusCounts[chip.id];
                const isActive = statusFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setStatusFilter(chip.id)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[0.6875rem] font-semibold whitespace-nowrap transition-colors ${
                      isActive
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    <span>{chip.label}</span>
                    <span
                      className={`tabular-nums text-[0.625rem] ${
                        isActive
                          ? 'text-slate-300'
                          : chip.id === 'unread' && count > 0
                            ? 'font-bold text-sky-700'
                            : 'text-slate-400'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as InternalConversationCategory | 'all')}
              aria-label="Filtrer par catégorie"
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-sky-600"
            >
              <option value="all">Toutes les catégories</option>
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {INTERNAL_CATEGORY_META[cat].label}
                </option>
              ))}
            </select>

            {hasActiveFilters && (
              <div className="flex items-center justify-between text-[0.6875rem] text-slate-500">
                <span className="tabular-nums">
                  {filteredConversations.length} résultat{filteredConversations.length > 1 ? 's' : ''}
                </span>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="font-semibold text-sky-700 hover:text-sky-800 hover:underline"
                >
                  Réinitialiser
                </button>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {filteredConversations.length === 0 ? (
              <div className="p-4 space-y-3">
                <EmptyState
                  title={hasActiveFilters ? 'Aucun résultat' : 'Aucune discussion'}
                  message={
                    hasActiveFilters
                      ? 'Aucune discussion ne correspond à votre recherche ou aux filtres sélectionnés.'
                      : 'Ouvrez une discussion pour échanger directement avec le gérant ou le propriétaire.'
                  }
                />
                {hasActiveFilters && (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Réinitialiser les filtres
                    </button>
                  </div>
                )}
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const unread = countUnreadInConversation(conv, currentUser.id);
                const last = getLastInternalMessage(conv);
                const meta = INTERNAL_CATEGORY_META[conv.category];
                const isActive = selected?.id === conv.id;
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => handleSelectConversation(conv.id)}
                    className={`w-full px-4 py-3.5 text-left transition-colors ${
                      isActive ? 'bg-sky-50/90 border-l-2 border-l-sky-600' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {conv.pinned && <Pin className="h-3.5 w-3.5 shrink-0 text-amber-500" />}
                        <p className={`text-sm truncate ${unread > 0 ? 'font-extrabold text-slate-900' : 'font-semibold text-slate-800'}`}>
                          {conv.subject}
                        </p>
                      </div>
                      {unread > 0 && (
                        <span className="shrink-0 min-w-5 h-5 px-1.5 rounded-full bg-sky-700 text-[0.625rem] font-bold text-white flex items-center justify-center tabular-nums">
                          {unread > 9 ? '9+' : unread}
                        </span>
                      )}
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className={`rounded-md border px-1.5 py-0.5 text-[0.625rem] font-semibold ${meta.badgeClass}`}>
                        {meta.shortLabel}
                      </span>
                      {conv.priority === 'urgent' && (
                        <span className="inline-flex items-center gap-0.5 rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[0.625rem] font-bold text-rose-700">
                          <Zap className="h-2.5 w-2.5" /> Urgent
                        </span>
                      )}
                      {conv.status !== 'open' && (
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[0.625rem] font-semibold text-slate-600">
                          {INTERNAL_STATUS_LABELS[conv.status]}
                        </span>
                      )}
                    </div>

                    {last && (
                      <p className={`mt-1.5 text-xs line-clamp-1 ${unread > 0 ? 'font-medium text-slate-800' : 'text-slate-500'}`}>
                        <span className="font-semibold">{last.senderId === currentUser.id ? 'Vous' : last.senderName.split(' ')[0]} :</span>{' '}
                        {last.body}
                      </p>
                    )}

                    <p className="mt-1 text-[0.6875rem] text-slate-400 tabular-nums">
                      {formatDateShort(conv.lastMessageAt)} · {formatTimeShort(conv.lastMessageAt)}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Active Conversation Thread */}
        <section
          className={`lg:col-span-8 surface-elevated rounded-2xl flex flex-col min-h-[520px] max-h-[680px] overflow-hidden ${
            !mobileShowThread ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {selected ? (
            <>
              {/* Thread header */}
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-white/80">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileShowThread(false)}
                    className="lg:hidden rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
                    aria-label="Retour aux discussions"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="font-display text-base font-bold text-slate-900 truncate">
                        {selected.subject}
                      </h2>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[0.625rem] font-semibold ${INTERNAL_CATEGORY_META[selected.category].badgeClass}`}
                      >
                        {INTERNAL_CATEGORY_META[selected.category].shortLabel}
                      </span>
                      {selected.priority === 'urgent' && (
                        <span className="inline-flex items-center gap-0.5 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[0.625rem] font-bold text-rose-700">
                          <Zap className="h-2.5 w-2.5" /> Urgent
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {INTERNAL_STATUS_LABELS[selected.status]} · {selected.messages.length} message{selected.messages.length > 1 ? 's' : ''}
                      {!isOnline && ' · Hors ligne (file d’attente active)'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onTogglePin(selected.id)}
                    aria-label={selected.pinned ? 'Désépingler' : 'Épingler'}
                    title={selected.pinned ? 'Désépingler' : 'Épingler'}
                    className={`rounded-lg border p-2 transition-colors ${
                      selected.pinned
                        ? 'border-amber-200 bg-amber-50 text-amber-600'
                        : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                    }`}
                  >
                    <Pin className="h-4 w-4" />
                  </button>

                  {selected.status === 'open' ? (
                    <button
                      type="button"
                      onClick={() => onUpdateStatus(selected.id, 'resolved')}
                      title="Marquer résolue"
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Résoudre</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onUpdateStatus(selected.id, 'open')}
                      title="Rouvrir la discussion"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Rouvrir</span>
                    </button>
                  )}

                  {selected.status !== 'archived' && (
                    <button
                      type="button"
                      onClick={() => onUpdateStatus(selected.id, 'archived')}
                      aria-label="Archiver"
                      title="Archiver"
                      className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"
                    >
                      <Archive className="h-4 w-4" />
                    </button>
                  )}

                  {(currentUser.role === 'owner' || selected.createdBy === currentUser.id) && (
                    <button
                      type="button"
                      onClick={() => {
                        void onDeleteConversation(selected.id);
                      }}
                      aria-label="Supprimer la discussion"
                      title="Supprimer la discussion"
                      className="rounded-lg border border-rose-200 p-2 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Messages timeline */}
              <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4 bg-slate-50/50">
                {groupedMessages.map((group) => (
                  <div key={group.dayKey} className="space-y-3">
                    <div className="flex justify-center">
                      <span className="rounded-full border border-slate-200 bg-white px-3 py-0.5 text-[0.6875rem] font-semibold text-slate-500 shadow-xs">
                        {group.label}
                      </span>
                    </div>

                    {group.messages.map((msg) => {
                      const isMine = msg.senderId === currentUser.id;
                      const quoted = msg.replyToId ? messageById.get(msg.replyToId) : undefined;
                      const isEditing = editingMsgId === msg.id;
                      const readByOther = isMine && isMessageReadByOther(msg, currentUser.id);
                      const isPendingLocal = !isOnline && isLocalId(msg.id);
                      const canEdit = isMine;
                      const canDelete = isMine || currentUser.role === 'owner';
                      const ContextIcon = msg.contextRef ? CONTEXT_ICONS[msg.contextRef.type] : null;

                      return (
                        <div key={msg.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                          <div
                            className={`group max-w-[86%] sm:max-w-[75%] rounded-2xl px-4 py-3 text-sm shadow-xs ${
                              isMine
                                ? 'bg-slate-900 text-white rounded-br-sm'
                                : 'bg-white text-slate-900 border border-slate-200 rounded-bl-sm'
                            }`}
                          >
                            {/* Meta line */}
                            <div
                              className={`flex items-center gap-2 text-[0.6875rem] font-semibold mb-1 ${
                                isMine ? 'text-sky-300' : 'text-sky-700'
                              }`}
                            >
                              <span>
                                {isMine ? 'Vous' : msg.senderName}
                              </span>
                              <span className={isMine ? 'text-slate-400' : 'text-slate-500'}>
                                · {ROLE_SHORT_LABELS[msg.senderRole]}
                              </span>
                              {msg.priority === 'urgent' && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-rose-500/20 px-1.5 py-0.5 text-[0.625rem] font-bold text-rose-300">
                                  <Zap className="h-2.5 w-2.5" /> Urgent
                                </span>
                              )}
                            </div>

                            {/* Quoted reply */}
                            {quoted && (
                              <div
                                className={`mb-2 rounded-lg border-l-2 px-2.5 py-1.5 text-xs ${
                                  isMine
                                    ? 'border-sky-400 bg-white/10 text-slate-200'
                                    : 'border-sky-500 bg-slate-50 text-slate-600'
                                }`}
                              >
                                <p className="font-semibold text-[0.625rem] opacity-80">
                                  En réponse à {quoted.senderName}
                                </p>
                                <p className="line-clamp-2">{quoted.body}</p>
                              </div>
                            )}

                            {/* Body or inline editor */}
                            {isEditing ? (
                              <div className="space-y-2">
                                <textarea
                                  rows={2}
                                  value={editingBody}
                                  onChange={(e) => setEditingBody(e.target.value)}
                                  className="w-full rounded-lg border border-slate-400 bg-slate-800 px-2.5 py-1.5 text-xs text-white outline-none"
                                />
                                <div className="flex justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setEditingMsgId(null)}
                                    className="rounded-lg border border-white/20 px-2.5 py-1 text-[0.6875rem] font-semibold text-slate-200"
                                  >
                                    Annuler
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveEdit(msg.id)}
                                    className="rounded-lg bg-sky-600 px-2.5 py-1 text-[0.6875rem] font-semibold text-white"
                                  >
                                    Enregistrer
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <p className="whitespace-pre-wrap leading-relaxed">{msg.body}</p>
                            )}

                            {/* Photo proof attachments */}
                            {msg.attachments && msg.attachments.length > 0 && (
                              <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                                {msg.attachments
                                  .filter((att) => isSafeImageUrl(att.url))
                                  .map((att) => (
                                    <button
                                      key={att.id}
                                      type="button"
                                      onClick={() => setLightboxImage({ url: att.url, name: att.name })}
                                      className="group/img relative overflow-hidden rounded-xl border border-white/15 bg-slate-800/40 focus:outline-none focus:ring-2 focus:ring-sky-500"
                                      title={`Agrandir ${att.name}`}
                                    >
                                      <img
                                        src={att.url}
                                        alt={att.name}
                                        className="h-28 w-full object-cover transition-transform duration-200 group-hover/img:scale-105"
                                      />
                                    </button>
                                  ))}
                              </div>
                            )}

                            {/* Clickable context reference */}
                            {msg.contextRef && ContextIcon && (
                              <button
                                type="button"
                                onClick={() => onOpenTab(contextRefTargetTab(msg.contextRef!))}
                                className={`mt-2 inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[0.6875rem] font-semibold transition-colors ${
                                  isMine
                                    ? 'border-white/20 bg-white/10 text-sky-200 hover:bg-white/20'
                                    : 'border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100'
                                }`}
                              >
                                <ContextIcon className="h-3 w-3 shrink-0" />
                                <span>{msg.contextRef.label}</span>
                              </button>
                            )}

                            {/* Footer: time, read status & actions */}
                            <div
                              className={`mt-2 flex items-center justify-between gap-3 text-[0.625rem] ${
                                isMine ? 'text-slate-400' : 'text-slate-400'
                              }`}
                            >
                              <div className="flex items-center gap-1.5 tabular-nums">
                                <span>{formatTimeShort(msg.createdAt)}</span>
                                {msg.editedAt && <span>· modifié</span>}
                                {isMine && (
                                  <span
                                    title={
                                      isPendingLocal
                                        ? 'En attente de synchronisation'
                                        : readByOther
                                          ? 'Lu'
                                          : 'Envoyé'
                                    }
                                    className="inline-flex items-center"
                                  >
                                    {isPendingLocal ? (
                                      <Clock className="h-3 w-3 text-amber-400" />
                                    ) : readByOther ? (
                                      <CheckCheck className="h-3.5 w-3.5 text-sky-400" />
                                    ) : (
                                      <Check className="h-3 w-3" />
                                    )}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2 opacity-80 group-hover:opacity-100 transition-opacity">
                                <button
                                  type="button"
                                  onClick={() => setReplyTo(msg)}
                                  className={`inline-flex items-center gap-0.5 hover:underline ${
                                    isMine ? 'text-slate-300 hover:text-white' : 'text-slate-500 hover:text-sky-700'
                                  }`}
                                  title="Répondre"
                                >
                                  <Reply className="h-3 w-3" />
                                  <span className="hidden sm:inline">Citer</span>
                                </button>
                                {onAddTask && (
                                  <button
                                    type="button"
                                    disabled={convertedMsgIds.has(msg.id)}
                                    onClick={() => handleConvertToTask(msg)}
                                    className={`inline-flex items-center gap-0.5 hover:underline disabled:opacity-75 ${
                                      convertedMsgIds.has(msg.id)
                                        ? isMine ? 'text-emerald-300' : 'text-emerald-700'
                                        : isMine ? 'text-slate-300 hover:text-emerald-300' : 'text-slate-500 hover:text-emerald-700'
                                    }`}
                                    title={convertedMsgIds.has(msg.id) ? 'Déjà converti en tâche' : 'Convertir en tâche du jour'}
                                  >
                                    <CheckSquare className="h-3 w-3" />
                                    <span className="hidden sm:inline">
                                      {convertedMsgIds.has(msg.id) ? 'Ajoutée' : 'Tâche'}
                                    </span>
                                  </button>
                                )}
                                {canEdit && !isEditing && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMsgId(msg.id);
                                      setEditingBody(msg.body);
                                    }}
                                    className="text-slate-300 hover:text-white"
                                    aria-label="Modifier le message"
                                    title="Modifier"
                                  >
                                    <Edit3 className="h-3 w-3" />
                                  </button>
                                )}
                                {canDelete && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void onDeleteMessage(selected.id, msg.id);
                                    }}
                                    className={isMine ? 'text-slate-300 hover:text-rose-300' : 'text-slate-400 hover:text-rose-600'}
                                    aria-label="Supprimer le message"
                                    title="Supprimer"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))}

                {activeTypingNames.length > 0 && (
                  <div className="flex justify-start">
                    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-500 italic">
                      {activeTypingNames.join(', ')} est en train d’écrire…
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer */}
              <form onSubmit={handleReplySubmit} className="border-t border-slate-100 bg-white p-3.5 space-y-2.5">
                {replyTo && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                    <div className="min-w-0">
                      <span className="font-bold">Réponse à {replyTo.senderName} :</span>{' '}
                      <span className="truncate opacity-80">{replyTo.body}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      aria-label="Annuler la citation"
                      className="text-sky-700 hover:text-sky-900"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {draftContext && (
                  <div className="inline-flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800">
                    <span>Lié : {draftContext.label}</span>
                    <button type="button" onClick={() => setDraftContext(undefined)} aria-label="Retirer l’élément lié">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {showTemplates && (
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => {
                          setDraft(tpl.body);
                          setDraftPriority(tpl.priority);
                          setShowTemplates(false);
                        }}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[0.6875rem] font-semibold text-slate-700 hover:border-sky-400 hover:bg-sky-50 hover:text-sky-800"
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                )}

                {draftAttachments.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {draftAttachments.map((att) => (
                      <div
                        key={att.id}
                        className="relative h-14 w-14 overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
                      >
                        <img src={att.url} alt={att.name} className="h-full w-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setDraftAttachments((prev) => prev.filter((item) => item.id !== att.id))}
                          aria-label="Retirer la photo"
                          className="absolute right-0.5 top-0.5 rounded-full bg-slate-900/75 p-0.5 text-white hover:bg-slate-900"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {renderContextPicker('reply')}

                <div className="flex items-end gap-2">
                  <div className="flex-1 space-y-2">
                    <textarea
                      rows={2}
                      value={draft}
                      onChange={(e) => {
                        setDraft(e.target.value);
                        sendTyping(e.target.value.trim().length > 0);
                      }}
                      onKeyDown={handleDraftKeyDown}
                      placeholder={`Écrire à ${counterpart.name}… (Entrée pour envoyer, Maj+Entrée pour sauter une ligne)`}
                      className="w-full resize-none rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-sky-600 focus:bg-white"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setDraftPriority((p) => (p === 'urgent' ? 'normal' : 'urgent'))}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[0.6875rem] font-semibold transition-colors ${
                          draftPriority === 'urgent'
                            ? 'border-rose-300 bg-rose-50 text-rose-700'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <Zap className="h-3 w-3" />
                        Urgent
                      </button>
                      <input
                        ref={replyFileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        className="hidden"
                        onChange={(e) => void handlePickPhotos('reply', e.target.files)}
                      />
                      <button
                        type="button"
                        disabled={uploadingTarget === 'reply' || draftAttachments.length >= MAX_ATTACHMENTS_PER_MESSAGE}
                        onClick={() => replyFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[0.6875rem] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                      >
                        {uploadingTarget === 'reply' ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <ImagePlus className="h-3 w-3" />
                        )}
                        Photo
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowContextPicker((prev) => (prev === 'reply' ? null : 'reply'))}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[0.6875rem] font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        <Paperclip className="h-3 w-3" />
                        Lier
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowTemplates((v) => !v)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[0.6875rem] font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        Modèles rapides
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={uploadingTarget === 'reply'}
                    className="inline-flex h-[46px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <Send className="h-4 w-4" />
                    <span className="hidden sm:inline">Envoyer</span>
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center text-slate-500">
              <MessageSquare className="h-10 w-10 text-slate-300 mb-3" />
              <p className="text-sm font-semibold text-slate-700">
                Messagerie interne de votre station
              </p>
              <p className="mt-1 max-w-sm text-xs text-slate-500">
                Centralisez vos consignes, validations de remise, alertes stock et suivis de caisse entre le propriétaire et le gérant.
              </p>
              <button
                type="button"
                onClick={() => setShowNew(true)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800"
              >
                <Plus className="h-3.5 w-3.5" />
                Démarrer une discussion
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Full-screen photo proof lightbox */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Aperçu photo : ${lightboxImage.name}`}
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-xs"
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            aria-label="Fermer l’aperçu"
            className="absolute right-4 top-4 rounded-full bg-white/15 p-2.5 text-white hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] max-w-[92vw] space-y-2 text-center"
          >
            <img
              src={lightboxImage.url}
              alt={lightboxImage.name}
              className="max-h-[82vh] max-w-full rounded-2xl object-contain shadow-2xl"
            />
            <p className="text-xs font-medium text-slate-300">{lightboxImage.name}</p>
          </div>
        </div>
      )}
    </div>
  );
}
