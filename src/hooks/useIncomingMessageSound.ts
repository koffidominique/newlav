import { useCallback, useEffect, useRef, useState } from 'react';
import type { InternalConversation } from '../types';
import {
  MESSAGE_SOUND_EVENT,
  MESSAGE_SOUND_STORAGE_KEY,
  detectNewIncomingMessageIds,
  isMessageSoundEnabled,
  playIncomingMessageChime,
  setMessageSoundEnabled,
  unlockMessageAudio,
} from '../lib/internalMessageSound';
import { showPwaNotification } from '../lib/pwaNotifications';

const BROWSER_ALERTS_STORAGE_KEY = 'lavepro_internal_msg_browser_alerts';
const BROWSER_ALERTS_EVENT = 'lavepro:msg-browser-alerts-change';

export type BrowserAlertPermission = NotificationPermission | 'unsupported';

export function getBrowserAlertPermission(): BrowserAlertPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export function isBrowserAlertsEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  if (getBrowserAlertPermission() !== 'granted') return false;
  try {
    const raw = window.localStorage.getItem(BROWSER_ALERTS_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setBrowserAlertsEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BROWSER_ALERTS_STORAGE_KEY, String(enabled));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
  try {
    window.dispatchEvent(new CustomEvent<boolean>(BROWSER_ALERTS_EVENT, { detail: enabled }));
  } catch {
    // Ignore environments without CustomEvent dispatch.
  }
}

export interface UseIncomingMessageSoundOptions {
  conversations: InternalConversation[];
  currentUserId: string;
  stationId: string;
  ready: boolean;
}

/**
 * Synced mute/unmute preference for internal message chimes across components and tabs.
 */
export function useMessageSoundPreference() {
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isMessageSoundEnabled());
  const soundEnabledRef = useRef(soundEnabled);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onCustomEvent = (event: Event) => {
      const detail = (event as CustomEvent<boolean>).detail;
      if (typeof detail === 'boolean') setSoundEnabled(detail);
      else setSoundEnabled(isMessageSoundEnabled());
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === MESSAGE_SOUND_STORAGE_KEY) {
        setSoundEnabled(isMessageSoundEnabled());
      }
    };
    window.addEventListener(MESSAGE_SOUND_EVENT, onCustomEvent);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(MESSAGE_SOUND_EVENT, onCustomEvent);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const toggleSound = useCallback(() => {
    const next = !soundEnabledRef.current;
    setSoundEnabled(next);
    setMessageSoundEnabled(next);
    if (next) {
      unlockMessageAudio();
      playIncomingMessageChime({ force: true });
    }
  }, []);

  return { soundEnabled, soundEnabledRef, toggleSound };
}

/**
 * Synced browser notification preference for internal messages received while the tab is hidden.
 */
export function useBrowserAlertPreference() {
  const [permission, setPermission] = useState<BrowserAlertPermission>(() => getBrowserAlertPermission());
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(() => isBrowserAlertsEnabled());
  const alertsEnabledRef = useRef(alertsEnabled);

  useEffect(() => {
    alertsEnabledRef.current = alertsEnabled;
  }, [alertsEnabled]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => {
      setPermission(getBrowserAlertPermission());
      setAlertsEnabled(isBrowserAlertsEnabled());
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === BROWSER_ALERTS_STORAGE_KEY) sync();
    };
    window.addEventListener(BROWSER_ALERTS_EVENT, sync);
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', sync);
    return () => {
      window.removeEventListener(BROWSER_ALERTS_EVENT, sync);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', sync);
    };
  }, []);

  const toggleBrowserAlerts = useCallback(async (): Promise<'enabled' | 'disabled' | 'denied' | 'unsupported'> => {
    const currentPermission = getBrowserAlertPermission();
    if (currentPermission === 'unsupported') {
      setPermission('unsupported');
      return 'unsupported';
    }
    if (currentPermission === 'denied') {
      setPermission('denied');
      setAlertsEnabled(false);
      return 'denied';
    }
    if (currentPermission === 'default') {
      try {
        const result = await Notification.requestPermission();
        setPermission(result);
        if (result !== 'granted') {
          setAlertsEnabled(false);
          setBrowserAlertsEnabled(false);
          return 'denied';
        }
        setAlertsEnabled(true);
        setBrowserAlertsEnabled(true);
        return 'enabled';
      } catch {
        return 'denied';
      }
    }
    const next = !alertsEnabledRef.current;
    setAlertsEnabled(next);
    setBrowserAlertsEnabled(next);
    return next ? 'enabled' : 'disabled';
  }, []);

  return { permission, alertsEnabled, alertsEnabledRef, toggleBrowserAlerts };
}

/**
 * Plays a discreet chime and triggers a browser notification (when the tab is hidden)
 * when a genuinely new unread internal message arrives after initial hydration.
 */
export function useIncomingMessageSound({
  conversations,
  currentUserId,
  stationId,
  ready,
}: UseIncomingMessageSoundOptions) {
  const { soundEnabled, soundEnabledRef, toggleSound } = useMessageSoundPreference();
  const { alertsEnabled, alertsEnabledRef, toggleBrowserAlerts } = useBrowserAlertPreference();
  const seenIdsRef = useRef<Set<string> | null>(null);
  const contextKeyRef = useRef<string>('');

  // Unlock AudioContext on the first user interaction so future chimes play smoothly.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const unlock = () => unlockMessageAudio();
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    window.addEventListener('keydown', unlock, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Watch incoming messages after hydration; reset baseline when switching user/station.
  useEffect(() => {
    if (!ready || !currentUserId || !stationId) {
      seenIdsRef.current = null;
      contextKeyRef.current = '';
      return;
    }

    const nextKey = `${currentUserId}:${stationId}`;
    if (contextKeyRef.current !== nextKey || seenIdsRef.current === null) {
      const { nextIds } = detectNewIncomingMessageIds(new Set(), conversations, currentUserId);
      seenIdsRef.current = nextIds;
      contextKeyRef.current = nextKey;
      return;
    }

    const { nextIds, newIncomingIds } = detectNewIncomingMessageIds(
      seenIdsRef.current,
      conversations,
      currentUserId
    );
    seenIdsRef.current = nextIds;

    if (newIncomingIds.length > 0) {
      if (soundEnabledRef.current) {
        playIncomingMessageChime();
      }
      if (
        alertsEnabledRef.current &&
        typeof document !== 'undefined' &&
        document.hidden &&
        getBrowserAlertPermission() === 'granted'
      ) {
        const latestId = newIncomingIds[newIncomingIds.length - 1];
        for (const conv of conversations) {
          const msg = conv.messages.find((m) => m.id === latestId);
          if (msg) {
            const snippet = msg.body.length > 110 ? `${msg.body.slice(0, 109)}…` : msg.body;
            void showPwaNotification(
              `${msg.senderName} · ${conv.subject}`,
              snippet,
              `internal-msg-${conv.id}`
            );
            break;
          }
        }
      }
    }
  }, [conversations, currentUserId, stationId, ready, soundEnabledRef, alertsEnabledRef]);

  return { soundEnabled, toggleSound, alertsEnabled, toggleBrowserAlerts };
}
