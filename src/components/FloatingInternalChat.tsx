import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CheckSquare,
  Maximize2,
  MessageSquare,
  Send,
  X,
  Zap,
} from 'lucide-react';
import type {
  InternalConversation,
  InternalMessagePriority,
  Station,
  UserAccount,
} from '../types';
import type { SendMessageInput } from '../hooks/useInternalMessagingActions';
import {
  buildTaskFromMessage,
  countUnreadInConversation,
  getStationCounterpart,
  sortConversations,
  sortMessagesChronologically,
} from '../lib/internalMessaging';
import { isSafeImageUrl } from '../lib/internalChatMedia';
import { formatTimeShort } from '../utils/format';

export interface FloatingInternalChatProps {
  station: Station;
  currentUser: UserAccount;
  users: UserAccount[];
  conversations: InternalConversation[];
  unreadCount: number;
  onSendMessage: (input: SendMessageInput) => boolean;
  onMarkRead: (conversationId: string) => void;
  onOpenFullView: () => void;
  onAddTask: (title: string, kind: 'urgent' | 'routine') => void;
}

export function FloatingInternalChat({
  station,
  currentUser,
  users,
  conversations,
  unreadCount,
  onSendMessage,
  onMarkRead,
  onOpenFullView,
  onAddTask,
}: FloatingInternalChatProps) {
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string>('');
  const [draft, setDraft] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [error, setError] = useState('');
  const [convertedIds, setConvertedIds] = useState<Set<string>>(() => new Set());
  const listEndRef = useRef<HTMLDivElement | null>(null);

  const activeConversations = useMemo(
    () => sortConversations(conversations).filter((c) => c.status !== 'archived'),
    [conversations]
  );

  const selected = useMemo(() => {
    if (selectedId) {
      const found = activeConversations.find((c) => c.id === selectedId);
      if (found) return found;
    }
    const firstUnread = activeConversations.find(
      (c) => countUnreadInConversation(c, currentUser.id) > 0
    );
    return firstUnread ?? activeConversations[0] ?? null;
  }, [activeConversations, selectedId, currentUser.id]);

  const orderedMessages = useMemo(
    () => (selected ? sortMessagesChronologically(selected.messages).slice(-25) : []),
    [selected]
  );

  const counterpart = useMemo(
    () => getStationCounterpart(station, users, currentUser),
    [station, users, currentUser]
  );

  // Mark read automatically whenever the quick-chat drawer is open on a thread with unread messages.
  useEffect(() => {
    if (!open || !selected) return;
    if (countUnreadInConversation(selected, currentUser.id) > 0) {
      onMarkRead(selected.id);
    }
  }, [open, selected, currentUser.id, onMarkRead]);

  useEffect(() => {
    if (!open) return;
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [open, selected?.id, orderedMessages.length]);

  const sendReply = () => {
    if (!selected) return;
    const clean = draft.trim();
    if (!clean) return;
    setError('');
    const priority: InternalMessagePriority = urgent ? 'urgent' : 'normal';
    const ok = onSendMessage({
      conversationId: selected.id,
      body: clean,
      priority,
    });
    if (!ok) {
      setError('Impossible d’envoyer ce message.');
      return;
    }
    setDraft('');
    setUrgent(false);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    sendReply();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendReply();
    }
  };

  return (
    <div className="fixed bottom-20 right-4 lg:bottom-6 lg:right-6 z-30 flex flex-col items-end gap-3 no-print">
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            role="dialog"
            aria-label="Chat rapide interne"
            className="w-[calc(100vw-2rem)] max-w-[370px] rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[min(70vh,520px)]"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 bg-slate-900 px-4 py-3 text-white">
              <div className="min-w-0">
                <p className="text-xs font-bold truncate">
                  {counterpart.name} · {station.name}
                </p>
                <p className="text-[0.6875rem] text-slate-300 truncate">
                  Canal interne rapide
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenFullView();
                  }}
                  title="Ouvrir la messagerie complète"
                  aria-label="Ouvrir la messagerie complète"
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
                >
                  <Maximize2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Fermer le chat rapide"
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Conversation switcher */}
            {activeConversations.length > 1 && (
              <div className="border-b border-slate-100 bg-slate-50 px-3 py-2">
                <select
                  value={selected?.id ?? ''}
                  onChange={(e) => setSelectedId(e.target.value)}
                  aria-label="Choisir une discussion"
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-sky-600"
                >
                  {activeConversations.map((conv) => {
                    const unread = countUnreadInConversation(conv, currentUser.id);
                    return (
                      <option key={conv.id} value={conv.id}>
                        {unread > 0 ? `(${unread}) ` : ''}
                        {conv.subject}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            {/* Messages */}
            <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2.5 bg-slate-50/60 min-h-[200px]">
              {!selected ? (
                <div className="flex flex-col items-center justify-center py-8 text-center text-slate-500">
                  <MessageSquare className="h-7 w-7 text-slate-300 mb-2" />
                  <p className="text-xs font-semibold text-slate-700">Aucune discussion active</p>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onOpenFullView();
                    }}
                    className="mt-3 rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-800"
                  >
                    Démarrer dans la messagerie
                  </button>
                </div>
              ) : (
                orderedMessages.map((msg) => {
                  const isMine = msg.senderId === currentUser.id;
                  const converted = convertedIds.has(msg.id);
                  return (
                    <div key={msg.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs shadow-xs ${
                          isMine
                            ? 'bg-slate-900 text-white rounded-br-sm'
                            : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
                        }`}
                      >
                        <p className={`text-[0.625rem] font-semibold mb-0.5 ${isMine ? 'text-sky-300' : 'text-sky-700'}`}>
                          {isMine ? 'Vous' : msg.senderName}
                        </p>
                        <p className="whitespace-pre-wrap leading-relaxed">{msg.body}</p>
                        {msg.attachments && msg.attachments.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {msg.attachments
                              .filter((att) => isSafeImageUrl(att.url))
                              .map((att) => (
                                <img
                                  key={att.id}
                                  src={att.url}
                                  alt={att.name}
                                  className="h-14 w-14 rounded-lg object-cover border border-white/20"
                                />
                              ))}
                          </div>
                        )}
                        <div className="mt-1 flex items-center justify-between gap-2 text-[0.625rem] text-slate-400">
                          <span className="tabular-nums">{formatTimeShort(msg.createdAt)}</span>
                          <button
                            type="button"
                            disabled={converted}
                            onClick={() => {
                              const draftTask = buildTaskFromMessage(msg, selected);
                              onAddTask(draftTask.title, draftTask.kind);
                              setConvertedIds((prev) => new Set(prev).add(msg.id));
                            }}
                            title="Convertir en tâche du jour"
                            className={`inline-flex items-center gap-0.5 hover:underline ${
                              converted
                                ? isMine ? 'text-emerald-300' : 'text-emerald-700'
                                : isMine ? 'text-slate-300 hover:text-emerald-300' : 'text-slate-500 hover:text-emerald-700'
                            }`}
                          >
                            <CheckSquare className="h-2.5 w-2.5" />
                            <span>{converted ? 'Ajoutée' : 'Tâche'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={listEndRef} />
            </div>

            {/* Reply bar */}
            {selected && (
              <form onSubmit={handleSubmit} className="border-t border-slate-100 bg-white p-2.5 space-y-1.5">
                {error && <p className="text-[0.6875rem] font-medium text-rose-600 px-1">{error}</p>}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setUrgent((prev) => !prev)}
                    aria-pressed={urgent}
                    title="Marquer urgent"
                    className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                      urgent
                        ? 'border-rose-300 bg-rose-50 text-rose-600'
                        : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
                    }`}
                  >
                    <Zap className="h-4 w-4" />
                  </button>
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="Réponse rapide…"
                    className="flex-1 min-w-0 h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs outline-none focus:border-sky-600 focus:bg-white"
                  />
                  <button
                    type="submit"
                    disabled={!draft.trim()}
                    aria-label="Envoyer la réponse rapide"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-700 text-white hover:bg-sky-800 disabled:opacity-40"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </div>
              </form>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Launcher */}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label={open ? 'Fermer le chat interne rapide' : 'Ouvrir le chat interne rapide'}
        className="relative inline-flex h-12 w-12 items-center justify-center rounded-full bg-slate-900 text-white shadow-lg ring-1 ring-white/15 transition-transform hover:scale-105 hover:bg-slate-800 active:scale-95"
      >
        {open ? <X className="h-5 w-5" /> : <MessageSquare className="h-5 w-5" />}
        {!open && unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-sky-500 px-1 text-[0.625rem] font-extrabold text-white shadow-sm tabular-nums ring-2 ring-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>
    </div>
  );
}
