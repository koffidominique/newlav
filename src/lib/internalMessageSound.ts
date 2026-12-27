import type { InternalConversation } from '../types';
import { isMessageReadByUser } from './internalMessaging';

export const MESSAGE_SOUND_STORAGE_KEY = 'lavepro_internal_msg_sound_enabled';
export const MESSAGE_SOUND_EVENT = 'lavepro:msg-sound-change';
const MIN_CHIME_INTERVAL_MS = 1200;

let sharedAudioContext: AudioContext | null = null;
let lastChimeAtMs = 0;

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function getOrCreateAudioContext(): AudioContext | null {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    try {
      sharedAudioContext = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedAudioContext;
}

/**
 * Gently unlocks the shared AudioContext after a user gesture so incoming
 * realtime chimes can play cleanly without browser autoplay blocking.
 */
export function unlockMessageAudio(): void {
  const ctx = getOrCreateAudioContext();
  if (!ctx || ctx.state !== 'suspended') return;
  void ctx.resume().catch(() => undefined);
}

export function isMessageSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(MESSAGE_SOUND_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setMessageSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MESSAGE_SOUND_STORAGE_KEY, String(enabled));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
  try {
    window.dispatchEvent(new CustomEvent<boolean>(MESSAGE_SOUND_EVENT, { detail: enabled }));
  } catch {
    // Ignore environments without CustomEvent dispatch support.
  }
}

/**
 * Plays a discreet, soft two-note sine chime (~240ms, peak gain 0.06).
 * Returns true if the tone was scheduled, false if skipped or blocked.
 */
export function playIncomingMessageChime(options?: { force?: boolean }): boolean {
  const force = options?.force ?? false;
  if (!force && !isMessageSoundEnabled()) return false;

  const nowMs = Date.now();
  if (!force && nowMs - lastChimeAtMs < MIN_CHIME_INTERVAL_MS) return false;

  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    const start = ctx.currentTime + 0.01;
    const notes: Array<{ freq: number; offset: number; duration: number; peak: number }> = [
      { freq: 587.33, offset: 0, duration: 0.14, peak: 0.055 }, // D5
      { freq: 880.0, offset: 0.085, duration: 0.2, peak: 0.045 }, // A5
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, start + note.offset);

      const t0 = start + note.offset;
      const tAttack = t0 + 0.015;
      const tEnd = t0 + note.duration;

      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(note.peak, tAttack);
      gain.gain.exponentialRampToValueAtTime(0.0001, tEnd);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(tEnd + 0.02);
    }

    lastChimeAtMs = nowMs;
    return true;
  } catch {
    return false;
  }
}

export interface IncomingMessageScanResult {
  nextIds: Set<string>;
  newIncomingIds: string[];
}

/**
 * Pure detector comparing previously seen message IDs against current
 * conversations. Returns newly arrived unread messages from another user
 * inside non-archived conversations.
 */
export function detectNewIncomingMessageIds(
  previousIds: ReadonlySet<string>,
  conversations: InternalConversation[],
  currentUserId: string
): IncomingMessageScanResult {
  const nextIds = new Set<string>();
  const newIncomingIds: string[] = [];

  for (const conv of conversations) {
    for (const msg of conv.messages) {
      nextIds.add(msg.id);
      if (!currentUserId) continue;
      if (conv.status === 'archived') continue;
      if (previousIds.has(msg.id)) continue;
      if (msg.senderId === currentUserId) continue;
      if (isMessageReadByUser(msg, currentUserId)) continue;
      newIncomingIds.push(msg.id);
    }
  }

  return { nextIds, newIncomingIds };
}
