export type ChatAttachmentType = 'image' | 'file' | 'voice' | 'book' | null;

export interface ParsedChatAttachment {
  type: ChatAttachmentType;
  url: string;
  label: string;
  extra?: string;
  cleanText: string;
}

export function parseChatMessageAttachment(rawText: string): ParsedChatAttachment {
  if (!rawText) return { type: null, url: '', label: '', cleanText: '' };

  const match = rawText.match(/^\[attachment:(image|file|voice|book):([^\]]+)\](.*)$/s);
  if (!match) {
    return { type: null, url: '', label: '', cleanText: rawText };
  }

  const [, type, payload, remainder] = match;
  const parts = payload.split('|');
  let url = '';
  let label = '';
  let extra = '';

  if (type === 'image') {
    if (parts.length >= 2) {
      label = parts[0];
      url = parts[1];
    } else {
      url = parts[0];
    }
  } else if (type === 'file') {
    if (parts.length >= 2) {
      label = parts[0];
      url = parts[1];
      extra = parts[2] || '';
    } else {
      url = parts[0];
    }
  } else if (type === 'voice') {
    url = parts[0];
    extra = parts[1] || '0:00';
  } else if (type === 'book') {
    url = parts[0];
    label = parts[1] || '';
    extra = parts[2] || '';
  }

  return {
    type: type as Exclude<ChatAttachmentType, null>,
    url,
    label,
    extra,
    cleanText: (remainder || '').trim(),
  };
}
