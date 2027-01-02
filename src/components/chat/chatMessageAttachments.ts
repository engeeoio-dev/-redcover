import { ChatMessageBookAttachment, ChatMessageReply } from '../../models/types';

export type ChatAttachmentType =
  | 'image'
  | 'video'
  | 'file'
  | 'voice'
  | 'book'
  | 'moment'
  | 'ephemeral'
  | 'ephemeral_bundle'
  | 'bundle'
  | null;

export interface ParsedChatAttachment {
  type: ChatAttachmentType;
  url: string;
  label: string;
  extra?: string;
  cleanText: string;
  ephemeralKind?: 'image' | 'video';
  bundleItems?: { kind: 'image' | 'video'; url: string; name?: string }[];
}

export function parseChatMessageAttachment(rawText: string): ParsedChatAttachment {
  if (!rawText) return { type: null, url: '', label: '', cleanText: '' };

  if (rawText.startsWith('[attachment:bundle:')) {
    const endIdx = rawText.indexOf(']');
    if (endIdx > 0) {
      const jsonStr = rawText.slice('[attachment:bundle:'.length, endIdx);
      const remainder = rawText.slice(endIdx + 1).trim();
      try {
        const parsed = JSON.parse(jsonStr);
        if (Array.isArray(parsed)) {
          const items = parsed.filter((x) => x && typeof x.url === 'string');
          return {
            type: 'bundle',
            url: items[0]?.url || '',
            label: `${items.length} items`,
            cleanText: remainder,
            bundleItems: items,
          };
        }
      } catch {}
    }
  }

  if (rawText.startsWith('[attachment:ephemeral_bundle:')) {
    const endIdx = rawText.indexOf(']');
    const remainder = endIdx > 0 ? rawText.slice(endIdx + 1).trim() : '';
    return {
      type: 'ephemeral_bundle',
      url: '',
      label: 'View once media',
      cleanText: remainder,
    };
  }

  if (rawText.startsWith('[attachment:ephemeral:')) {
    const endIdx = rawText.indexOf(']');
    const payload = endIdx > 0 ? rawText.slice('[attachment:ephemeral:'.length, endIdx) : '';
    const remainder = endIdx > 0 ? rawText.slice(endIdx + 1).trim() : '';
    const parts = payload.split('|');
    const kind = parts[0] === 'video' ? 'video' : 'image';
    return {
      type: 'ephemeral',
      ephemeralKind: kind,
      url: '',
      label: kind === 'video' ? 'View once video' : 'View once photo',
      cleanText: remainder,
    };
  }

  if (rawText.startsWith('[attachment:moment:')) {
    const endIdx = rawText.indexOf(']');
    const remainder = endIdx > 0 ? rawText.slice(endIdx + 1).trim() : '';
    return {
      type: 'moment',
      url: '',
      label: 'Moment',
      cleanText: remainder,
    };
  }

  const match = rawText.match(/^\[attachment:(image|video|file|voice|book):([^\]]+)\](.*)$/s);
  if (!match) {
    return { type: null, url: '', label: '', cleanText: rawText };
  }

  const [, type, payload, remainder] = match;
  const parts = payload.split('|');
  let url = '';
  let label = '';
  let extra = '';

  if (type === 'image' || type === 'video') {
    if (parts.length >= 2) {
      label = parts[0];
      url = parts[1];
      extra = parts[2] || '';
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

function summarizeParsedAttachment(
  parsed: ParsedChatAttachment,
  bookAttachment?: ChatMessageBookAttachment
): { text: string; mediaType?: 'image' | 'video'; mediaUrl?: string } {
  const caption = parsed.cleanText ? ` ${parsed.cleanText}` : '';

  if (parsed.type === 'image') {
    return {
      text: `📷 Photo${caption}`.slice(0, 300),
      mediaType: 'image',
      mediaUrl: parsed.url || undefined,
    };
  }
  if (parsed.type === 'video') {
    return {
      text: `🎬 Video${caption}`.slice(0, 300),
      mediaType: 'video',
      mediaUrl: parsed.url || undefined,
    };
  }
  if (parsed.type === 'bundle' && parsed.bundleItems && parsed.bundleItems.length > 0) {
    const first = parsed.bundleItems[0];
    return {
      text: `🖼️ ${parsed.bundleItems.length} media items${caption}`.slice(0, 300),
      mediaType: first.kind === 'video' ? 'video' : 'image',
      mediaUrl: first.url || undefined,
    };
  }
  if (parsed.type === 'ephemeral') {
    return {
      text: `${parsed.ephemeralKind === 'video' ? '🎬 View once video' : '📷 View once photo'}${caption}`.slice(0, 300),
    };
  }
  if (parsed.type === 'ephemeral_bundle') {
    return {
      text: `🔒 View once media${caption}`.slice(0, 300),
    };
  }
  if (parsed.type === 'file') {
    return {
      text: `📎 ${parsed.label || 'File attachment'}${caption}`.slice(0, 300),
    };
  }
  if (parsed.type === 'voice') {
    return {
      text: `🎤 Voice message${parsed.extra ? ` (${parsed.extra})` : ''}`.slice(0, 300),
    };
  }
  if (parsed.type === 'book' || bookAttachment) {
    return {
      text: `📚 ${bookAttachment?.title || parsed.label || 'Book'}`.slice(0, 300),
    };
  }
  if (parsed.type === 'moment') {
    return {
      text: `✨ Replied to moment${caption}`.slice(0, 300),
    };
  }
  return {
    text: (parsed.cleanText || 'Message').slice(0, 300),
  };
}

export function buildReplyPreview(
  targetMsg: { id: string; text?: string; senderId: string; bookAttachment?: ChatMessageBookAttachment },
  senderName: string
): ChatMessageReply {
  const parsed = parseChatMessageAttachment(targetMsg.text || '');
  const summary = summarizeParsedAttachment(parsed, targetMsg.bookAttachment);
  const reply: ChatMessageReply = {
    id: targetMsg.id,
    text: summary.text,
    senderName,
    senderId: targetMsg.senderId,
  };
  if (summary.mediaType && summary.mediaUrl) {
    reply.mediaType = summary.mediaType;
    reply.mediaUrl = summary.mediaUrl;
  }
  return reply;
}

export function formatReplyDisplay(
  replyTo: Pick<ChatMessageReply, 'id' | 'text' | 'senderId' | 'mediaType' | 'mediaUrl'> & {
    senderName?: string;
  }
): {
  text: string;
  mediaType?: 'image' | 'video';
  mediaUrl?: string;
} {
  const raw = (replyTo.text || '').trim();
  const cleanUrlText = (val: string) => {
    if (/https?:\/\/firebasestorage\.googleapis\.com\/\S+/i.test(val)) {
      const stripped = val.replace(/https?:\/\/firebasestorage\.googleapis\.com\/\S+/gi, '').trim();
      if (stripped) return stripped;
      return replyTo.mediaType === 'video' ? '🎬 Video' : '📷 Photo';
    }
    return val || 'Message';
  };

  if (replyTo.mediaType && replyTo.mediaUrl) {
    if (raw.startsWith('[attachment:')) {
      const parsed = parseChatMessageAttachment(raw);
      return {
        text: summarizeParsedAttachment(parsed).text,
        mediaType: replyTo.mediaType,
        mediaUrl: replyTo.mediaUrl,
      };
    }
    return {
      text: cleanUrlText(raw),
      mediaType: replyTo.mediaType,
      mediaUrl: replyTo.mediaUrl,
    };
  }
  if (raw.startsWith('[attachment:')) {
    const parsed = parseChatMessageAttachment(raw);
    return summarizeParsedAttachment(parsed);
  }
  const urlMatch = raw.match(/(https?:\/\/firebasestorage\.googleapis\.com\/\S+)/i);
  if (urlMatch) {
    const url = urlMatch[1];
    const isVideo = /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url) || /%2Fvideos%2F|video/i.test(url);
    return {
      text: cleanUrlText(raw),
      mediaType: isVideo ? 'video' : 'image',
      mediaUrl: url,
    };
  }
  return { text: raw || 'Message' };
}
