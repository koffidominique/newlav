import { useCallback, useEffect, useRef, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { UserAccount } from '../types';

export interface OnlineMember {
  userId: string;
  fullName: string;
  role: UserAccount['role'];
  onlineAt: string;
}

export interface TypingState {
  userId: string;
  fullName: string;
  conversationId: string;
  expiresAt: number;
}

interface UseInternalChatPresenceOptions {
  stationId: string | null;
  currentUser: UserAccount | null;
  activeConversationId: string | null;
}

/**
 * Live presence & typing indicators backed by Supabase Realtime
 * broadcast/presence channels (no simulated updates when offline).
 */
export function useInternalChatPresence({
  stationId,
  currentUser,
  activeConversationId,
}: UseInternalChatPresenceOptions) {
  const [onlineMembers, setOnlineMembers] = useState<OnlineMember[]>([]);
  const [typingUsers, setTypingUsers] = useState<TypingState[]>([]);
  const [connected, setConnected] = useState(false);
  const channelRef = useRef<ReturnType<NonNullable<typeof supabase>['channel']> | null>(null);
  const lastTypingBroadcastRef = useRef(0);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase || !stationId || !currentUser) {
      setOnlineMembers([]);
      setTypingUsers([]);
      setConnected(false);
      return;
    }

    const client = supabase;
    const channel = client.channel(`internal-chat:${stationId}`, {
      config: { presence: { key: currentUser.id } },
    });
    channelRef.current = channel;

    channel.on('presence', { event: 'sync' }, () => {
      const raw = channel.presenceState<OnlineMember>();
      const members: OnlineMember[] = [];
      for (const entries of Object.values(raw)) {
        const latest = entries[entries.length - 1];
        if (latest && latest.userId !== currentUser.id) {
          members.push(latest);
        }
      }
      setOnlineMembers(members);
    });

    channel.on('broadcast', { event: 'typing' }, ({ payload }) => {
      const data = payload as Partial<TypingState> & { active?: boolean };
      if (!data.userId || data.userId === currentUser.id || !data.conversationId) return;
      if (data.active === false) {
        setTypingUsers((prev) =>
          prev.filter((t) => !(t.userId === data.userId && t.conversationId === data.conversationId))
        );
        return;
      }
      const expiresAt = Date.now() + 3500;
      setTypingUsers((prev) => {
        const next = prev.filter(
          (t) => !(t.userId === data.userId && t.conversationId === data.conversationId)
        );
        return [
          ...next,
          {
            userId: data.userId!,
            fullName: data.fullName ?? 'Collègue',
            conversationId: data.conversationId!,
            expiresAt,
          },
        ];
      });
    });

    channel.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        setConnected(true);
        await channel.track({
          userId: currentUser.id,
          fullName: currentUser.fullName,
          role: currentUser.role,
          onlineAt: new Date().toISOString(),
        });
      } else {
        setConnected(false);
      }
    });

    return () => {
      channelRef.current = null;
      setConnected(false);
      void client.removeChannel(channel);
    };
  }, [stationId, currentUser?.id, currentUser?.fullName, currentUser?.role]);

  // Prune stale typing events based on expiry timestamp
  useEffect(() => {
    if (typingUsers.length === 0) return;
    const timeout = window.setTimeout(() => {
      const now = Date.now();
      setTypingUsers((prev) => prev.filter((item) => item.expiresAt > now));
    }, 1000);
    return () => window.clearTimeout(timeout);
  }, [typingUsers]);

  const sendTyping = useCallback(
    (active: boolean) => {
      const channel = channelRef.current;
      if (!channel || !currentUser || !activeConversationId) return;
      const now = Date.now();
      if (active && now - lastTypingBroadcastRef.current < 1200) return;
      lastTypingBroadcastRef.current = active ? now : 0;
      void channel.send({
        type: 'broadcast',
        event: 'typing',
        payload: {
          userId: currentUser.id,
          fullName: currentUser.fullName,
          conversationId: activeConversationId,
          active,
        },
      });
    },
    [currentUser, activeConversationId]
  );

  const activeTypingNames = typingUsers
    .filter((t) => t.conversationId === activeConversationId && t.expiresAt > Date.now())
    .map((t) => t.fullName);

  return {
    connected,
    onlineMembers,
    activeTypingNames,
    sendTyping,
  };
}
