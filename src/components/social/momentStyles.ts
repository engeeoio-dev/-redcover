export type MomentFontId = 'modern' | 'editorial' | 'typewriter' | 'signature' | 'bold';

export interface MomentFontOption {
  id: MomentFontId;
  label: string;
  className: string;
  fontFamily: string;
}

export const MOMENT_FONTS: MomentFontOption[] = [
  { id: 'modern', label: 'Modern', className: 'font-sans font-medium', fontFamily: 'Inter, system-ui, sans-serif' },
  { id: 'editorial', label: 'Serif', className: 'font-serif font-medium', fontFamily: 'Georgia, Cambria, serif' },
  { id: 'typewriter', label: 'Mono', className: 'font-mono', fontFamily: 'ui-monospace, SFMono-Regular, monospace' },
  { id: 'signature', label: 'Script', className: 'font-serif italic font-semibold', fontFamily: '"Brush Script MT", Georgia, cursive' },
  { id: 'bold', label: 'Poster', className: 'font-display font-extrabold tracking-tight', fontFamily: 'system-ui, sans-serif' },
];

export const MOMENT_TEXT_COLORS: Array<{ id: string; label: string; hex: string }> = [
  { id: 'white', label: 'White', hex: '#FFFFFF' },
  { id: 'ink', label: 'Ink', hex: '#18181F' },
  { id: 'rose', label: 'Rose', hex: '#FF6B7A' },
  { id: 'gold', label: 'Gold', hex: '#FCD34D' },
  { id: 'sky', label: 'Sky', hex: '#7DD3FC' },
  { id: 'mint', label: 'Mint', hex: '#6EE7B7' },
  { id: 'lavender', label: 'Lavender', hex: '#D8B4FE' },
];

export interface MomentCardBackground {
  id: string;
  label: string;
  css: string;
  defaultTextColor: string;
}

export const MOMENT_BACKGROUNDS: MomentCardBackground[] = [
  { id: 'midnight', label: 'Midnight', css: 'linear-gradient(135deg, #140E12 0%, #0A0A0D 50%, #0D111A 100%)', defaultTextColor: '#FFFFFF' },
  { id: 'sunset', label: 'Sunset', css: 'linear-gradient(135deg, #FF512F 0%, #DD2476 100%)', defaultTextColor: '#FFFFFF' },
  { id: 'aurora', label: 'Aurora', css: 'linear-gradient(135deg, #4F46E5 0%, #9333EA 50%, #EC4899 100%)', defaultTextColor: '#FFFFFF' },
  { id: 'ocean', label: 'Ocean', css: 'linear-gradient(135deg, #0F2027 0%, #203A43 50%, #2C5364 100%)', defaultTextColor: '#FFFFFF' },
  { id: 'emerald', label: 'Emerald', css: 'linear-gradient(135deg, #064E3B 0%, #047857 55%, #10B981 100%)', defaultTextColor: '#FFFFFF' },
  { id: 'rose', label: 'Blush', css: 'linear-gradient(135deg, #FFF1F2 0%, #FCE7F3 50%, #F3E8FF 100%)', defaultTextColor: '#18181F' },
  { id: 'obsidian', label: 'Obsidian', css: '#111116', defaultTextColor: '#FFFFFF' },
  { id: 'paper', label: 'Cream', css: '#FAF6EE', defaultTextColor: '#18181F' },
];

export interface ParsedMomentText {
  fontId: MomentFontId;
  textColor: string;
  bgId: string;
  cleanText: string;
}

export function encodeMomentTextStyle(
  text: string,
  fontId: MomentFontId,
  textColor: string,
  bgId: string
): string {
  const clean = text.trim();
  if (!clean) return '';
  if (fontId === 'modern' && textColor === '#FFFFFF' && bgId === 'midnight') {
    return clean;
  }
  const safeColor = textColor.replace(/\|/g, '');
  return `[style:${fontId}|${safeColor}|${bgId}] ${clean}`;
}

export function parseMomentTextStyle(rawText: string): ParsedMomentText {
  const raw = rawText || '';
  const match = raw.match(/^\[style:([a-z]+)\|([^|\]]+)\|([a-z0-9_-]+)\]\s*([\s\S]*)$/i);
  if (!match) {
    return {
      fontId: 'modern',
      textColor: '#FFFFFF',
      bgId: 'midnight',
      cleanText: raw,
    };
  }
  const fontCandidate = match[1].toLowerCase() as MomentFontId;
  const validFont = MOMENT_FONTS.some((f) => f.id === fontCandidate) ? fontCandidate : 'modern';
  return {
    fontId: validFont,
    textColor: match[2] || '#FFFFFF',
    bgId: match[3] || 'midnight',
    cleanText: match[4] || '',
  };
}
