export const chatPinsKey = (uid: string) => `rc_pinned_chats_${uid}`;
export const chatMuteTimesKey = (uid: string) => `rc_chat_mute_times_${uid}`;

export function readChatPins(uid: string): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(chatPinsKey(uid)) || '[]');
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string').slice(0, 3) : [];
  } catch { return []; }
}

export function toggleChatPin(uid: string, chatId: string): boolean {
  const pins = readChatPins(uid);
  const pinned = pins.includes(chatId);
  if (!pinned && pins.length >= 3) return false;
  localStorage.setItem(chatPinsKey(uid), JSON.stringify(pinned ? pins.filter((id) => id !== chatId) : [...pins, chatId]));
  window.dispatchEvent(new Event('rc-pinned-chats-changed'));
  return true;
}

export function readMuteTimes(uid: string): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(chatMuteTimesKey(uid)) || '{}') || {}; } catch { return {}; }
}

export function saveMuteTime(uid: string, chatId: string, until: number | null) {
  const times = readMuteTimes(uid);
  if (until === null) delete times[chatId];
  else times[chatId] = until;
  localStorage.setItem(chatMuteTimesKey(uid), JSON.stringify(times));
}
