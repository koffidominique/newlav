import { useCallback } from 'react';
import { containsCashReferenceCode } from '../lib/cashSubscriptionUtils';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { isUuid } from '../store/entityMapper';
import { generateId, sanitizeText } from '../utils/format';
import { useAlertDialog } from '../components/ui/AlertDialogProvider';
import type {
  InternalConversation,
  InternalConversationCategory,
  InternalConversationStatus,
  InternalMessageAttachment,
  InternalMessageContextRef,
  InternalMessagePriority,
  Station,
  UserAccount,
} from '../types';
import type { AppActions, FireToast } from './appDeps';

export interface InternalMessagingActionsDeps {
  conversations: InternalConversation[];
  activeStation: Station | null;
  currentUser: UserAccount | null;
  updateStation: AppActions['updateStation'];
  fireToast: FireToast;
}

export interface CreateConversationInput {
  subject: string;
  category: InternalConversationCategory;
  priority: InternalMessagePriority;
  body: string;
  contextRef?: InternalMessageContextRef;
  attachments?: InternalMessageAttachment[];
}

export interface SendMessageInput {
  conversationId: string;
  body: string;
  priority?: InternalMessagePriority;
  replyToId?: string;
  contextRef?: InternalMessageContextRef;
  attachments?: InternalMessageAttachment[];
}

export function useInternalMessagingActions({
  conversations,
  activeStation,
  currentUser,
  updateStation,
  fireToast,
}: InternalMessagingActionsDeps) {
  const { confirm } = useAlertDialog();

  const handleCreateConversation = useCallback(
    (input: CreateConversationInput): string | null => {
      if (!activeStation || !currentUser) return null;
      if (containsCashReferenceCode(input.subject) || containsCashReferenceCode(input.body)) {
        fireToast(
          'Message refusé',
          'Par sécurité, aucun code de validation cash ne peut être partagé dans la messagerie.',
          'warning'
        );
        return null;
      }

      const nowIso = new Date().toISOString();
      const conversationId = generateId('iconv');
      const messageId = generateId('imsg');
      const cleanSubject = sanitizeText(input.subject, 140);
      const cleanBody = sanitizeText(input.body, 2000);

      const newConversation: InternalConversation = {
        id: conversationId,
        localId: conversationId,
        stationId: activeStation.id,
        ownerId: activeStation.ownerId,
        createdBy: currentUser.id,
        subject: cleanSubject,
        category: input.category,
        priority: input.priority,
        status: 'open',
        pinned: false,
        createdAt: nowIso,
        updatedAt: nowIso,
        lastMessageAt: nowIso,
        messages: [
          {
            id: messageId,
            localId: messageId,
            conversationId,
            stationId: activeStation.id,
            senderId: currentUser.id,
            senderName: currentUser.fullName,
            senderRole: currentUser.role,
            body: cleanBody,
            priority: input.priority,
            contextRef: input.contextRef,
            attachments: input.attachments && input.attachments.length > 0 ? input.attachments : undefined,
            readBy: [currentUser.id],
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ],
      };

      updateStation((station) => ({
        ...station,
        internalConversations: [newConversation, ...station.internalConversations],
      }));
      fireToast('Discussion ouverte', cleanSubject, 'success');
      return conversationId;
    },
    [activeStation, currentUser, updateStation, fireToast]
  );

  const handleSendMessage = useCallback(
    (input: SendMessageInput): boolean => {
      if (!currentUser) return false;
      if (containsCashReferenceCode(input.body)) {
        fireToast(
          'Message refusé',
          'Par sécurité, aucun code de validation cash ne peut être envoyé dans le chat.',
          'warning'
        );
        return false;
      }

      const nowIso = new Date().toISOString();
      const messageId = generateId('imsg');
      const cleanBody = sanitizeText(input.body, 2000);

      updateStation((station) => ({
        ...station,
        internalConversations: station.internalConversations.map((conv) => {
          if (conv.id !== input.conversationId) return conv;
          return {
            ...conv,
            status: conv.status === 'resolved' ? 'open' : conv.status,
            lastMessageAt: nowIso,
            updatedAt: nowIso,
            messages: [
              ...conv.messages,
              {
                id: messageId,
                localId: messageId,
                conversationId: conv.id,
                stationId: conv.stationId,
                senderId: currentUser.id,
                senderName: currentUser.fullName,
                senderRole: currentUser.role,
                body: cleanBody,
                priority: input.priority ?? 'normal',
                replyToId: input.replyToId,
                contextRef: input.contextRef,
                attachments: input.attachments && input.attachments.length > 0 ? input.attachments : undefined,
                readBy: [currentUser.id],
                createdAt: nowIso,
                updatedAt: nowIso,
              },
            ],
          };
        }),
      }));
      return true;
    },
    [currentUser, updateStation, fireToast]
  );

  const handleEditMessage = useCallback(
    (conversationId: string, messageId: string, newBody: string): boolean => {
      if (!currentUser) return false;
      if (containsCashReferenceCode(newBody)) {
        fireToast(
          'Modification refusée',
          'Aucun code de validation cash ne peut être ajouté dans un message.',
          'warning'
        );
        return false;
      }
      const cleanBody = sanitizeText(newBody, 2000);
      if (!cleanBody) return false;
      const nowIso = new Date().toISOString();

      updateStation((station) => ({
        ...station,
        internalConversations: station.internalConversations.map((conv) => {
          if (conv.id !== conversationId) return conv;
          return {
            ...conv,
            updatedAt: nowIso,
            messages: conv.messages.map((msg) => {
              if (msg.id !== messageId || msg.senderId !== currentUser.id) return msg;
              return { ...msg, body: cleanBody, editedAt: nowIso, updatedAt: nowIso };
            }),
          };
        }),
      }));
      fireToast('Message modifié', 'Votre modification est enregistrée.', 'info');
      return true;
    },
    [currentUser, updateStation, fireToast]
  );

  const handleDeleteMessage = useCallback(
    async (conversationId: string, messageId: string) => {
      if (!currentUser) return;
      const conv = conversations.find((c) => c.id === conversationId);
      const msg = conv?.messages.find((m) => m.id === messageId);
      if (!conv || !msg) return;
      const canDelete = msg.senderId === currentUser.id || currentUser.role === 'owner';
      if (!canDelete) return;

      if (
        !(await confirm({
          title: 'Supprimer ce message ?',
          description: 'Le message sera retiré de cette discussion interne.',
          confirmLabel: 'Supprimer',
          variant: 'destructive',
        }))
      ) {
        return;
      }

      const nowIso = new Date().toISOString();
      updateStation((station) => ({
        ...station,
        internalConversations: station.internalConversations.map((item) => {
          if (item.id !== conversationId) return item;
          return {
            ...item,
            updatedAt: nowIso,
            messages: item.messages.filter((m) => m.id !== messageId),
          };
        }),
      }));
      fireToast('Message supprimé', conv.subject, 'info');
    },
    [conversations, currentUser, confirm, updateStation, fireToast]
  );

  const handleMarkConversationRead = useCallback(
    (conversationId: string) => {
      if (!currentUser) return;
      const conv = conversations.find((c) => c.id === conversationId);
      if (!conv) return;
      const hasUnread = conv.messages.some(
        (msg) => msg.senderId !== currentUser.id && !(msg.readBy ?? []).includes(currentUser.id)
      );
      if (!hasUnread) return;

      const nowIso = new Date().toISOString();
      updateStation((station) => ({
        ...station,
        internalConversations: station.internalConversations.map((item) => {
          if (item.id !== conversationId) return item;
          return {
            ...item,
            messages: item.messages.map((msg) => {
              if (msg.senderId === currentUser.id || (msg.readBy ?? []).includes(currentUser.id)) {
                return msg;
              }
              return {
                ...msg,
                readBy: [...(msg.readBy ?? []), currentUser.id],
                updatedAt: nowIso,
              };
            }),
          };
        }),
      }));

      // Best-effort atomic server RPC when online and synced.
      if (isSupabaseConfigured && supabase && isUuid(conversationId)) {
        void supabase.rpc('mark_internal_conversation_read', {
          p_conversation_id: conversationId,
        });
      }
    },
    [conversations, currentUser, updateStation]
  );

  const handleTogglePin = useCallback(
    (conversationId: string) => {
      const nowIso = new Date().toISOString();
      updateStation((station) => ({
        ...station,
        internalConversations: station.internalConversations.map((conv) =>
          conv.id === conversationId
            ? { ...conv, pinned: !conv.pinned, updatedAt: nowIso }
            : conv
        ),
      }));
    },
    [updateStation]
  );

  const handleUpdateStatus = useCallback(
    (conversationId: string, status: InternalConversationStatus) => {
      const nowIso = new Date().toISOString();
      updateStation((station) => ({
        ...station,
        internalConversations: station.internalConversations.map((conv) =>
          conv.id === conversationId ? { ...conv, status, updatedAt: nowIso } : conv
        ),
      }));
      const labels: Record<InternalConversationStatus, string> = {
        open: 'Discussion rouverte',
        resolved: 'Discussion marquée résolue',
        archived: 'Discussion archivée',
      };
      fireToast(labels[status], 'L’équipe verra le statut mis à jour.', 'info');
    },
    [updateStation, fireToast]
  );

  const handleDeleteConversation = useCallback(
    async (conversationId: string) => {
      if (!currentUser) return;
      const conv = conversations.find((c) => c.id === conversationId);
      if (!conv) return;
      const canDelete = currentUser.role === 'owner' || conv.createdBy === currentUser.id;
      if (!canDelete) return;

      if (
        !(await confirm({
          title: 'Supprimer cette discussion ?',
          description: `La discussion « ${conv.subject} » et tous ses messages seront supprimés.`,
          confirmLabel: 'Supprimer la discussion',
          variant: 'destructive',
        }))
      ) {
        return;
      }

      updateStation((station) => ({
        ...station,
        internalConversations: station.internalConversations.filter((c) => c.id !== conversationId),
      }));
      fireToast('Discussion supprimée', conv.subject, 'info');
    },
    [conversations, currentUser, confirm, updateStation, fireToast]
  );

  return {
    handleCreateConversation,
    handleSendMessage,
    handleEditMessage,
    handleDeleteMessage,
    handleMarkConversationRead,
    handleTogglePin,
    handleUpdateStatus,
    handleDeleteConversation,
  };
}
