export interface ChatCardStyle {
  presetId?: string;
  emoji?: string;
  backgroundUrl?: string;
}

export const CHAT_CARD_PRESETS = [
  { id: 'aurora', name: 'Neon Aurora', emoji: '✨', background: 'linear-gradient(135deg,#0f766e,#6d28d9 55%,#db2777)' },
  { id: 'sunset', name: 'Velvet Sunset', emoji: '🌅', background: 'linear-gradient(135deg,#7c2d12,#db2777 52%,#7c3aed)' },
  { id: 'ocean', name: 'Ocean Dream', emoji: '🌊', background: 'linear-gradient(135deg,#0c4a6e,#2563eb 52%,#22d3ee)' },
  { id: 'garden', name: 'Moon Garden', emoji: '🌙', background: 'linear-gradient(135deg,#14532d,#047857 52%,#a3e635)' },
  { id: 'berry', name: 'Berry Pop', emoji: '🍓', background: 'linear-gradient(135deg,#881337,#e11d48 52%,#f472b6)' },
  { id: 'cosmos', name: 'Cosmic Ink', emoji: '🪐', background: 'linear-gradient(135deg,#111827,#4338ca 52%,#a855f7)' },
  { id: 'citrus', name: 'Citrus Glow', emoji: '🍋', background: 'linear-gradient(135deg,#365314,#84cc16 52%,#facc15)' },
  { id: 'candy', name: 'Candy Cloud', emoji: '🍬', background: 'linear-gradient(135deg,#be185d,#c084fc 55%,#38bdf8)' },
  { id: 'ember', name: 'Ember Night', emoji: '🔥', background: 'linear-gradient(135deg,#431407,#b91c1c 55%,#f97316)' },
  { id: 'lavender', name: 'Lavender Haze', emoji: '🦋', background: 'linear-gradient(135deg,#312e81,#7c3aed 55%,#f0abfc)' },
] as const;

export function parseChatCardStyle(value?: string): ChatCardStyle | null {
  if (!value?.trim()) return null;
  try {
    const parsed = JSON.parse(value) as Partial<ChatCardStyle>;
    const presetId = CHAT_CARD_PRESETS.some((preset) => preset.id === parsed.presetId) ? parsed.presetId : undefined;
    const emoji = typeof parsed.emoji === 'string' ? parsed.emoji.slice(0, 8) : undefined;
    const backgroundUrl = typeof parsed.backgroundUrl === 'string' && parsed.backgroundUrl.startsWith('https://')
      ? parsed.backgroundUrl.slice(0, 5000)
      : undefined;
    if (!presetId && !emoji && !backgroundUrl) return null;
    return {
      ...(presetId ? { presetId } : {}),
      ...(emoji ? { emoji } : {}),
      ...(backgroundUrl ? { backgroundUrl } : {}),
    };
  } catch {
    return null;
  }
}
