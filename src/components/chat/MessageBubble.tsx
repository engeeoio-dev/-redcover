import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Reply,
  Forward,
  Smile,
  MoreHorizontal,
  Edit2,
  Trash2,
  Copy,
  Flag,
  Check,
  CheckCheck,
  Clock,
  CornerDownRight,
  FileText,
  Play,
  Pause,
  Download,
  ExternalLink,
  Volume2,
  BookOpen,
  X,
  Plus,
  Eye,
  EyeOff,
  Bomb,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { doc, increment, onSnapshot, setDoc } from 'firebase/firestore';
import { deleteObject, ref as storageRef } from 'firebase/storage';
import { db, storage } from '../../services/firebase/firebaseConfig';
import { EphemeralMediaViewer } from './EphemeralMediaViewer';
import { ChatBubbleColors, ChatMessage, ChatMessageReply, UserProfile, Book } from '../../models/types';
import { RedCodeCard } from '../books/RedCodeCard';
import { detectRedCodeInText, findBookByRedCode } from '../../services/firebase/redCodeService';
import { EmojiPickerTray } from './EmojiPickerTray';
import { MessageReactions } from './MessageReactions';
import { formatReplyDisplay } from './chatMessageAttachments';
import { ChatVideoPlayer } from './ChatVideoPlayer';

interface MessageBubbleProps {
  message: ChatMessage;
  isOwn: boolean;
  currentUserId: string;
  senderProfile?: UserProfile;
  otherUser?: UserProfile;
  allUsers?: UserProfile[];
  allBooks: Book[];
  textScale?: number;
  density?: 'compact' | 'normal' | 'comfortable';
  bubbleColors?: ChatBubbleColors;
  onReply: (message: ChatMessage) => void;
  onForward: (message: ChatMessage) => void;
  onReact: (messageId: string, emoji: string) => void;
  onEdit: (messageId: string, newText: string) => Promise<void>;
  onUnsend: (messageId: string) => Promise<void>;
  onDeleteForMe: (messageId: string) => Promise<void>;
  onReport: (message: ChatMessage) => void;
  onScrollToMessage?: (messageId: string) => void;
  onInviteToRead?: (book: Book) => void;
  onTogglePin?: (message: ChatMessage) => void;
  isPinned?: boolean;
  groupSenderName?: string;
  groupSenderAvatar?: string;
  groupSenderBadge?: 'Creator' | 'Admin' | null;
}

function readableTextColor(background?: string): string | undefined {
  if (!background) return undefined;
  if (background.includes('gradient(')) return '#FFFFFF';
  const hex = background.trim().match(/^#([\da-f]{3}|[\da-f]{6})$/i)?.[1];
  let rgb: [number, number, number] | null = null;
  if (hex) {
    const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex;
    rgb = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
  } else {
    const match = background.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
    if (match) rgb = [Number(match[1]), Number(match[2]), Number(match[3])];
  }
  if (!rgb) return undefined;
  const linear = rgb.map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  return luminance > 0.42 ? '#17171C' : '#FFFFFF';
}

const QUICK_REACTION_EMOJIS = ['❤️', '👍', '😂', '😮', '😢', '🙏'];

/**
 * Parses attachment tokens like [attachment:image:LABEL|URL] or [attachment:file:...] or [attachment:voice:...]
 */
interface BundleMediaItem {
  kind: 'image' | 'video';
  url: string;
  name?: string;
  filterCss?: string;
}

interface ParsedAttachment {
  type: 'image' | 'video' | 'file' | 'voice' | 'book' | 'moment' | 'ephemeral' | 'ephemeral_bundle' | 'bundle' | null;
  ephemeralKind?: 'image' | 'video';
  ephemeralLimit?: number;
  filterCss?: string;
  bundleItems?: BundleMediaItem[];
  url: string;
  label: string;
  extra?: string;
  cleanText: string;
  momentText?: string;
}

function parseMessageAttachment(rawText: string): ParsedAttachment {
  if (!rawText) return { type: null, url: '', label: '', cleanText: '' };

  if (rawText.startsWith('[attachment:bundle:')) {
    const endIdx = rawText.indexOf(']');
    if (endIdx > 0) {
      const jsonStr = rawText.slice('[attachment:bundle:'.length, endIdx);
      const remainder = rawText.slice(endIdx + 1).trim();
      try {
        const parsed = JSON.parse(jsonStr);
        if (Array.isArray(parsed)) {
          return {
            type: 'bundle',
            url: parsed[0]?.url || '',
            label: `${parsed.length} items`,
            cleanText: remainder,
            bundleItems: parsed.filter((x) => x && typeof x.url === 'string'),
          };
        }
      } catch {}
    }
  }

  if (rawText.startsWith('[attachment:ephemeral_bundle:')) {
    const endIdx = rawText.indexOf(']');
    if (endIdx > 0) {
      const inner = rawText.slice('[attachment:ephemeral_bundle:'.length, endIdx);
      const pipeIdx = inner.indexOf('|');
      if (pipeIdx > 0) {
        const limitVal = Number(inner.slice(0, pipeIdx)) === 2 ? 2 : 1;
        const jsonStr = inner.slice(pipeIdx + 1);
        const remainder = rawText.slice(endIdx + 1).trim();
        try {
          const parsed = JSON.parse(jsonStr);
          if (Array.isArray(parsed)) {
            const validItems = parsed.filter((x) => x && typeof x.url === 'string') as BundleMediaItem[];
            return {
              type: 'ephemeral_bundle',
              ephemeralLimit: limitVal,
              url: validItems[0]?.url || '',
              label: `${validItems.length} items`,
              cleanText: remainder,
              bundleItems: validItems,
            };
          }
        } catch {}
      }
    }
  }

  const match = rawText.match(/^\[attachment:(image|video|file|voice|book|moment|ephemeral):([^\]]+)\](.*)$/s);
  if (!match) {
    return { type: null, url: '', label: '', cleanText: rawText };
  }

  const [, type, payload, remainder] = match;
  const parts = payload.split('|');
  let url = '';
  let label = '';
  let extra = '';
  let momentText = '';
  let ephemeralKind: 'image' | 'video' | undefined;
  let ephemeralLimit: number | undefined;
  let filterCss: string | undefined;

  if (type === 'image') {
    if (parts.length >= 2) {
      label = parts[0];
      url = parts[1];
    } else {
      url = parts[0];
    }
  } else if (type === 'file' || type === 'video') {
    if (parts.length >= 2) {
      label = parts[0];
      url = parts[1];
      extra = parts[2] || '';
      filterCss = parts[3] || undefined;
    } else {
      url = parts[0];
    }
  } else if (type === 'ephemeral') {
    ephemeralKind = parts[0] === 'video' ? 'video' : 'image';
    ephemeralLimit = Math.max(1, Math.min(2, Number(parts[1]) || 1));
    url = parts[2] || '';
    filterCss = parts[3] || 'none';
  } else if (type === 'voice') {
    url = parts[0];
    extra = parts[1] || '0:00';
  } else if (type === 'book') {
    url = parts[0];
    label = parts[1] || '';
    extra = parts[2] || '';
  } else if (type === 'moment') {
    url = parts[0] || '';
    label = parts[2] || 'Moment';
    extra = parts[3] || '';
    momentText = parts.slice(4).join('|');
  }

  return {
    type: type as any,
    url,
    label,
    extra,
    cleanText: (remainder || '').trim(),
    momentText,
    ephemeralKind,
    ephemeralLimit,
    filterCss,
  };
}

/**
 * Checks whether text consists purely of Unicode emojis.
 * Returns { isEmojiOnly: boolean, count: number }
 */
function getEmojiOnlyInfo(text: string): { isEmojiOnly: boolean; count: number } {
  if (!text) return { isEmojiOnly: false, count: 0 };
  const trimmed = text.trim();
  if (!trimmed) return { isEmojiOnly: false, count: 0 };

  // Strip all recognized emoji characters, modifiers, joiners, variation selectors
  const cleaned = trimmed.replace(
    /(?:\p{Extended_Pictographic}|\p{Emoji_Presentation}|\p{Emoji}\uFE0F|\u200D|\uFE0F|\p{Emoji_Modifier}|\s)+/gu,
    ''
  );
  if (cleaned.length > 0) {
    return { isEmojiOnly: false, count: 0 };
  }

  // Count individual emoji units
  let count = 0;
  if (typeof Intl !== 'undefined' && (Intl as any).Segmenter) {
    const segmenter = new (Intl as any).Segmenter('en', { granularity: 'grapheme' });
    const segments = Array.from(segmenter.segment(trimmed));
    count = segments.filter((s: any) => s.segment.trim().length > 0).length;
  } else {
    const matches = trimmed.match(/\p{Extended_Pictographic}|\p{Emoji_Presentation}/gu);
    count = matches ? matches.length : 0;
  }

  return { isEmojiOnly: true, count };
}

function renderLinkedMessageText(text: string, isOwn: boolean): React.ReactNode {
  const urlPattern = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = urlPattern.exec(text)) !== null) {
    const rawUrl = match[0];
    const trailing = rawUrl.match(/[.,!?;:)\]}]+$/)?.[0] || '';
    const linkText = trailing ? rawUrl.slice(0, -trailing.length) : rawUrl;
    const href = /^https?:\/\//i.test(linkText) ? linkText : `https://${linkText}`;
    let isValidUrl = false;
    try {
      const parsed = new URL(href);
      isValidUrl = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      isValidUrl = false;
    }

    nodes.push(text.slice(lastIndex, match.index));
    if (isValidUrl) {
      nodes.push(
        <a
          key={`message-link-${key++}`}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className={`break-all underline underline-offset-2 ${isOwn ? 'decoration-white/60 hover:decoration-white' : 'text-[#E43136] hover:decoration-[#E43136]'}`}
          onClick={(event) => event.stopPropagation()}
        >
          {linkText}
        </a>
      );
    } else {
      nodes.push(linkText);
    }
    if (trailing) nodes.push(trailing);
    lastIndex = match.index + rawUrl.length;
  }

  nodes.push(text.slice(lastIndex));
  return nodes;
}

export const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  isOwn,
  currentUserId,
  senderProfile,
  otherUser,
  allUsers = [],
  allBooks,
  textScale = 12,
  density = 'compact',
  bubbleColors,
  onReply,
  onForward,
  onReact,
  onEdit,
  onUnsend,
  onDeleteForMe,
  onReport,
  onScrollToMessage,
  onInviteToRead,
  onTogglePin,
  isPinned = false,
  groupSenderName,
  groupSenderAvatar,
  groupSenderBadge,
}) => {
  if (message.deletedForUsers && message.deletedForUsers.includes(currentUserId)) {
    return null;
  }

  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(message.text);
  const [showFullEmojiPicker, setShowFullEmojiPicker] = useState(false);
  const [showActionDropdown, setShowActionDropdown] = useState(false);
  const [menuClosing, setMenuClosing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const closeMenuTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressTap = useRef(false);
  const lastTouchAt = useRef(0);
  const ephemeralStorageKey = `rc_ephemeral_views_${currentUserId}_${message.chatId}_${message.id}`;
  const readLocalEphemeralViews = () => {
    try {
      return Number(localStorage.getItem(ephemeralStorageKey) || 0) || 0;
    } catch {
      return 0;
    }
  };

  const [swipeOffset, setSwipeOffset] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [lightboxZoom, setLightboxZoom] = useState(1);
  const [ephemeralOpen, setEphemeralOpen] = useState(false);
  const [ephemeralViewsUsed, setEphemeralViewsUsed] = useState<number>(readLocalEphemeralViews);
  const [ephemeralOpenedByPartner, setEphemeralOpenedByPartner] = useState(false);
  const [ephemeralRemainingAtOpen, setEphemeralRemainingAtOpen] = useState(0);

  // Audio Voice Player state
  const [isPlayingVoice, setIsPlayingVoice] = useState(false);
  const [voiceProgress, setVoiceProgress] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const bubbleWrapperRef = useRef<HTMLDivElement | null>(null);

  const [menuDirection, setMenuDirection] = useState<'up' | 'down'>('up');
  const [menuAlign, setMenuAlign] = useState<'left' | 'right'>('right');

  const openActionMenu = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (closeMenuTimer.current) clearTimeout(closeMenuTimer.current);
    setMenuClosing(false);
    setExpanded(true);
    suppressTap.current = true;
    window.dispatchEvent(new CustomEvent('rc-chat-bubble-open', { detail: message.id }));
    if (bubbleWrapperRef.current) {
      const rect = bubbleWrapperRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      // If less than 280px below and more space above, open UPWARDS
      if (spaceBelow < 280 && spaceAbove > 200) {
        setMenuDirection('up');
      } else {
        setMenuDirection('down');
      }
      setMenuAlign(isOwn ? 'right' : 'left');
    }
    setShowActionDropdown(true);
  };

  const closeActionMenu = () => {
    setMenuClosing(true);
    if (closeMenuTimer.current) clearTimeout(closeMenuTimer.current);
    closeMenuTimer.current = setTimeout(() => {
      setShowActionDropdown(false);
      setMenuClosing(false);
    }, 170);
  };

  useEffect(() => {
    const handleOtherBubble = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== message.id) {
        setExpanded(false);
        setShowActionDropdown(false);
      }
    };
    window.addEventListener('rc-chat-bubble-open', handleOtherBubble);
    return () => {
      window.removeEventListener('rc-chat-bubble-open', handleOtherBubble);
      if (closeMenuTimer.current) clearTimeout(closeMenuTimer.current);
      if (longPressTimer.current) clearTimeout(longPressTimer.current);
    };
  }, [message.id]);

  useEffect(() => {
    if (!expanded) return;
    const handleOutside = (event: PointerEvent) => {
      const target = event.target as Element | null;
      const bubble = target?.closest('[data-chat-bubble]');
      if (bubble && bubbleWrapperRef.current?.contains(bubble)) return;
      if (target?.closest('[role="menu"]') && bubbleWrapperRef.current?.contains(target)) return;
      setExpanded(false);
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [expanded]);

  const touchStartX = useRef<number>(0);
  const touchStartY = useRef<number>(0);
  const swipeDistance = useRef<number>(0);
  const isSwiping = useRef<boolean>(false);
  const longPressTimer = useRef<any>(null);

  const attachment = parseMessageAttachment(message.text || '');
  const displayText = attachment.type ? attachment.cleanText : (message.text || '');
  const isEphemeral = attachment.type === 'ephemeral' || attachment.type === 'ephemeral_bundle';

  const deleteEphemeralStorageObjects = () => {
    const urls =
      attachment.type === 'ephemeral_bundle'
        ? (attachment.bundleItems || []).map((item) => item.url).filter(Boolean)
        : attachment.url
        ? [attachment.url]
        : [];
    for (const u of urls) {
      void deleteObject(storageRef(storage, u)).catch(() => {});
    }
  };

  useEffect(() => {
    if (!isEphemeral || !message.chatId || !message.id || message.chatId.startsWith('group_')) return;
    const viewRef = doc(db, 'chats', message.chatId, 'ephemeralViews', message.id);
    return onSnapshot(
      viewRef,
      (snap) => {
        if (!snap.exists()) {
          setEphemeralViewsUsed(0);
          setEphemeralOpenedByPartner(false);
          return;
        }
        const viewsBy = (snap.data()?.viewsBy || {}) as Record<string, number>;
        const serverCount = Number(viewsBy[currentUserId] || 0);
        const mergedCount = Math.max(serverCount, readLocalEphemeralViews());
        setEphemeralViewsUsed(mergedCount);
        const partnerViews = Object.entries(viewsBy)
          .filter(([uid]) => uid !== message.senderId)
          .reduce((sum, [, count]) => sum + Number(count || 0), 0);
        const partnerFinished = partnerViews >= (attachment.ephemeralLimit || 1);
        setEphemeralOpenedByPartner(partnerFinished);
        if (isOwn && partnerFinished) {
          deleteEphemeralStorageObjects();
        }
      },
      () => {}
    );
  }, [isEphemeral, attachment.ephemeralLimit, message.chatId, message.id, message.senderId, currentUserId]);

  const handleOpenEphemeral = async () => {
    if (!isEphemeral || (!attachment.url && !(attachment.bundleItems && attachment.bundleItems.length > 0))) return;
    const limit = attachment.ephemeralLimit || 1;
    const currentUsed = Math.max(ephemeralViewsUsed, readLocalEphemeralViews());
    if (isOwn || currentUsed >= limit) return;
    const nextUsed = currentUsed + 1;
    try {
      localStorage.setItem(ephemeralStorageKey, String(nextUsed));
    } catch {}
    setEphemeralViewsUsed(nextUsed);
    setEphemeralRemainingAtOpen(Math.max(0, limit - nextUsed));
    setEphemeralOpen(true);
    try {
      await setDoc(
        doc(db, 'chats', message.chatId, 'ephemeralViews', message.id),
        {
          [`viewsBy.${currentUserId}`]: increment(1),
          lastViewedAt: Date.now(),
        },
        { merge: true }
      );
    } catch {}
  };

  // Detect whether this message should be rendered without a bubble (1 to 4 emojis like Instagram)
  const emojiInfo = getEmojiOnlyInfo(displayText);
  const isFramelessEmoji =
    !attachment.type &&
    !message.bookAttachment &&
    !message.replyTo &&
    emojiInfo.isEmojiOnly &&
    emojiInfo.count > 0 &&
    emojiInfo.count < 5;

  // Cleanup audio on unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const toggleVoicePlayback = (audioUrl: string) => {
    if (!audioRef.current) {
      const audio = new Audio(audioUrl);
      audioRef.current = audio;

      audio.ontimeupdate = () => {
        if (audio.duration) {
          setVoiceProgress((audio.currentTime / audio.duration) * 100);
        }
      };

      audio.onended = () => {
        setIsPlayingVoice(false);
        setVoiceProgress(0);
      };
    }

    if (isPlayingVoice) {
      audioRef.current.pause();
      setIsPlayingVoice(false);
    } else {
      audioRef.current.play().then(() => {
        setIsPlayingVoice(true);
      }).catch((e) => {
        console.warn('Audio play failed:', e);
      });
    }
  };

  // Check if message is unsent for everyone
  if (message.isDeletedForEveryone) {
    return (
      <div className={`flex w-full my-0.5 sm:my-1 ${isOwn ? 'justify-end' : 'justify-start'}`}>
        <div
          style={{ fontSize: `${Math.max(10, textScale - 2)}px` }}
          className="px-2.5 py-1 rounded-lg bg-[#F0F0F3] dark:bg-[#1A1A22] text-[#8E8E98] italic border border-[#E5E5EB] dark:border-[#22222A]"
        >
          This message was unsent
        </div>
      </div>
    );
  }

  // Touch swipe to reply
  const handleTouchStart = (e: React.TouchEvent) => {
    if (!(e.target as HTMLElement).closest('[data-chat-bubble]') || (e.target as HTMLElement).closest('button, a, input, audio')) return;
    lastTouchAt.current = Date.now();
    suppressTap.current = false;
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
    isSwiping.current = false;
    swipeDistance.current = 0;
    setSwipeOffset(0);

    longPressTimer.current = setTimeout(() => {
      if (!isSwiping.current) {
        openActionMenu();
      }
    }, 450);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const diffX = e.touches[0].clientX - touchStartX.current;
    const diffY = e.touches[0].clientY - touchStartY.current;

    if (Math.abs(diffY) > 12 && Math.abs(diffY) > Math.abs(diffX)) {
      if (longPressTimer.current) clearTimeout(longPressTimer.current);
      setSwipeOffset(0);
      swipeDistance.current = 0;
      return;
    }

    const replyDirection = isOwn ? diffX < 0 : diffX > 0;
    if (replyDirection && Math.abs(diffX) > 12) {
      isSwiping.current = true;
      if (longPressTimer.current) clearTimeout(longPressTimer.current);
      swipeDistance.current = Math.min(Math.abs(diffX), 72);
      setSwipeOffset((isOwn ? -1 : 1) * swipeDistance.current);
    } else if (!replyDirection && Math.abs(diffX) > 12) {
      swipeDistance.current = 0;
      setSwipeOffset(0);
    }
  };

  const handleTouchEnd = () => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
    if (swipeDistance.current >= 48) {
      onReply(message);
    }
    swipeDistance.current = 0;
    setSwipeOffset(0);
    isSwiping.current = false;
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (Date.now() - lastTouchAt.current < 800) return;
    if (e.button !== 0 || !(e.target as HTMLElement).closest('[data-chat-bubble]') || (e.target as HTMLElement).closest('button, a, input, audio')) return;
    suppressTap.current = false;
    longPressTimer.current = setTimeout(() => openActionMenu(), 450);
  };

  const cancelMouseHold = () => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
  };

  const toggleExpanded = (e: React.MouseEvent) => {
    if (!(e.target as HTMLElement).closest('[data-chat-bubble]')) return;
    if ((e.target as HTMLElement).closest('button, a, input, audio, [role="menu"]')) return;
    if (suppressTap.current) {
      suppressTap.current = false;
      return;
    }
    if (showActionDropdown) return;
    if (!expanded) window.dispatchEvent(new CustomEvent('rc-chat-bubble-open', { detail: message.id }));
    setExpanded((value) => !value);
  };

  const handleSaveEdit = async () => {
    if (!editText.trim()) return;
    try {
      await onEdit(message.id, editText.trim());
      setIsEditing(false);
    } catch (err) {
      console.error(err);
    }
  };

  // Detect 6-digit redcode if not already attached
  const detectedCode = !message.bookAttachment ? detectRedCodeInText(displayText) : null;
  const detectedBook = detectedCode ? findBookByRedCode(detectedCode, allBooks) : undefined;

  // Format timestamp
  const formatTime = (iso: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    return isNaN(d.getTime())
      ? ''
      : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div
      id={`msg_${message.id}`}
      className={`group relative w-full flex flex-col my-0.5 transition-all select-none animate-in fade-in slide-in-from-bottom-1 duration-200 ${
        isOwn ? 'items-end' : 'items-start'
      }`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      style={{
        touchAction: 'pan-y',
      }}
    >
      {/* Forwarded Header */}
      {message.isForwarded && (
        <div className="flex items-center gap-1 text-[11px] text-[#777782] dark:text-[#9A9AA6] italic mb-0.5 px-1">
          <Forward className="w-3 h-3 text-[#E43136]" />
          <span>Forwarded</span>
        </div>
      )}

      {/* Group Sender Label (Instagram-style above incoming bubble) */}
      {!isOwn && groupSenderName && (
        <div className="flex items-center gap-1.5 mb-0.5 ml-8 px-1">
          <span className="text-[11px] font-semibold text-[#6E6E77] dark:text-[#9E9EA8]">
            {groupSenderName}
          </span>
          {groupSenderBadge && (
            <span className="text-[9px] px-1.5 py-0.2 rounded-md font-bold bg-[#E43136]/12 text-[#E43136]">
              {groupSenderBadge}
            </span>
          )}
        </div>
      )}

      {/* Quoted Reply Preview */}
      {message.replyTo && (() => {
        const replyDisplay = formatReplyDisplay(message.replyTo);
        return (
          <div
            onClick={() => onScrollToMessage && onScrollToMessage(message.replyTo!.id)}
            style={{ fontSize: `${Math.max(10, textScale - 2)}px` }}
            className={`flex items-center gap-2 mb-1 px-2.5 py-1.5 rounded-xl bg-white/92 dark:bg-[#181822]/92 backdrop-blur-md border border-black/10 dark:border-white/12 border-l-3 border-l-[#E43136] shadow-xs max-w-[76%] sm:max-w-[340px] cursor-pointer hover:opacity-90 ${
              isOwn ? 'self-end' : 'self-start'
            }`}
          >
            <CornerDownRight className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-[#E43136] shrink-0" />
            {replyDisplay.mediaUrl && (
              <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-black/10 border border-black/10 dark:border-white/15">
                {replyDisplay.mediaType === 'video' ? (
                  <>
                    <video src={replyDisplay.mediaUrl} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                    <span className="absolute inset-0 flex items-center justify-center bg-black/35">
                      <Play className="h-3 w-3 text-white fill-white" />
                    </span>
                  </>
                ) : (
                  <img src={replyDisplay.mediaUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                )}
              </div>
            )}
            <div className="min-w-0 flex-1 truncate text-left">
              <span className="font-semibold text-[#E43136] block text-[9px] sm:text-[10px]">
                {message.replyTo.senderName}
              </span>
              <span className="text-[#22222A] dark:text-[#ECECF2] truncate block text-[10px] sm:text-[11px]">
                {replyDisplay.text}
              </span>
            </div>
          </div>
        );
      })()}

      {Math.abs(swipeOffset) > 10 && (
        <span
          aria-hidden="true"
          className={`absolute top-1/2 z-0 -translate-y-1/2 rounded-full bg-[#E43136]/10 p-2 text-[#E43136] transition-opacity ${isOwn ? 'right-1' : 'left-1'}`}
          style={{ opacity: Math.min(Math.abs(swipeOffset) / 48, 1) }}
        >
          <Reply className="h-4 w-4" />
        </span>
      )}

      {/* Bubble Row with Floating Toolbar */}
      <div
        ref={bubbleWrapperRef}
        className={`relative ${showActionDropdown ? 'z-50' : 'z-[1]'} flex w-full min-w-0 items-center gap-1.5 ${isOwn ? 'flex-row justify-end' : 'flex-row justify-start'}`}
        style={{ transform: swipeOffset ? `translateX(${swipeOffset}px)` : undefined, transition: swipeOffset ? 'none' : 'transform 160ms ease-out' }}
        onMouseDown={handleMouseDown}
        onMouseUp={cancelMouseHold}
        onMouseLeave={cancelMouseHold}
        onContextMenu={(e) => { e.preventDefault(); openActionMenu(e); }}
        onClick={toggleExpanded}
      >
        {!isOwn && groupSenderName && (
          <img
            src={groupSenderAvatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(groupSenderName)}&background=E43136&color=fff&size=64`}
            alt={groupSenderName}
            className="order-0 self-end w-6 h-6 rounded-full object-cover shrink-0 mb-0.5 border border-black/10 dark:border-white/10"
          />
        )}
        {/* Floating Quick Action Menu (Desktop Hover only: strictly hidden below lg: 1024px to prevent horizontal scroll) */}
        <div
          className={`${isOwn ? 'order-1' : 'order-2'} hidden lg:flex opacity-0 group-hover:opacity-100 transition-opacity items-center gap-0.5 px-2 py-1 rounded-full bg-white dark:bg-[#1E1E28] shadow-lg border border-[#E5E5EB] dark:border-[#2E2E3C] z-10 shrink-0 ${
            isOwn ? 'mr-1' : 'ml-1'
          }`}
        >
          {/* Quick Reaction Emojis */}
          <div className="flex items-center gap-0.5 mr-1 pr-1 border-r border-[#E5E5EB] dark:border-[#2A2A36]">
            {QUICK_REACTION_EMOJIS.slice(0, 4).map((emoji) => (
              <button
                key={emoji}
                onClick={() => onReact(message.id, emoji)}
                className="w-6 h-6 flex items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-xs transition-transform hover:scale-130 active:scale-95 cursor-pointer"
              >
                {emoji}
              </button>
            ))}
            <button
              onClick={() => setShowFullEmojiPicker(!showFullEmojiPicker)}
              title="All Emojis"
              className="w-6 h-6 flex items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-[#6E6E77] text-xs transition-transform hover:scale-120 cursor-pointer"
            >
              <Smile className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            onClick={() => onReply(message)}
            title="Reply"
            className="p-1 rounded-full text-[#6E6E77] hover:text-[#202020] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Reply className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => onForward(message)}
            title="Forward"
            className="p-1 rounded-full text-[#6E6E77] hover:text-[#202020] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Forward className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={(e) => openActionMenu(e)}
            title="More Options"
            className="p-1 rounded-full text-[#6E6E77] hover:text-[#202020] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <MoreHorizontal className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Full Emoji Picker Popover with Outside Click Dismiss */}
        {showFullEmojiPicker && (
          <>
            <div
              className="fixed inset-0 z-30"
              onClick={() => setShowFullEmojiPicker(false)}
            />
            <div className={`absolute bottom-full mb-2 z-40 ${isOwn ? 'right-0' : 'left-0'}`}>
              <EmojiPickerTray
                onSelectEmoji={(emoji) => {
                  onReact(message.id, emoji);
                  setShowFullEmojiPicker(false);
                }}
                onClose={() => setShowFullEmojiPicker(false)}
                title="React with Emoji"
              />
            </div>
          </>
        )}

        {/* Action Menu Dropdown with Outside Click Dismiss */}
        {showActionDropdown && (
          <>
            <div
              className="fixed inset-0 z-30"
              onClick={(e) => { e.stopPropagation(); closeActionMenu(); }}
            />
            <div
              role="menu"
              onClick={(e) => e.stopPropagation()}
              className={`chat-action-menu absolute z-40 w-56 max-w-[calc(100vw-2rem)] rounded-2xl bg-white dark:bg-[#1E1E28] shadow-2xl border border-[#DDDDE3] dark:border-[#2E2E3C] py-1 text-xs overflow-hidden ${menuClosing ? 'chat-action-menu-closing' : ''} ${menuDirection === 'up' ? 'chat-menu-up' : 'chat-menu-down'} ${menuAlign === 'right' ? 'chat-menu-right' : 'chat-menu-left'} ${
                menuDirection === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'
              } ${menuAlign === 'right' ? 'right-0' : 'left-0'}`}
            >
              {/* Quick Reaction Emojis Bar at top of dropdown (Desktop & Mobile) */}
              <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-[#F0F0F3] dark:border-[#2A2A36] bg-[#FAFAFC] dark:bg-[#181822]">
                <div className="flex items-center gap-1">
                  {QUICK_REACTION_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      onClick={() => {
                        onReact(message.id, emoji);
                        setShowActionDropdown(false);
                      }}
                      className="w-6 h-6 flex items-center justify-center rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-sm transition-transform hover:scale-125 active:scale-95 cursor-pointer"
                      title={emoji}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => {
                    setShowActionDropdown(false);
                    setShowFullEmojiPicker(true);
                  }}
                  title="More reactions"
                  className="w-6 h-6 flex items-center justify-center rounded-full text-[#777] hover:text-[#222] dark:hover:text-white hover:bg-black/10 dark:hover:bg-white/10 text-xs cursor-pointer ml-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                onClick={() => {
                  onReply(message);
                  setShowActionDropdown(false);
                }}
                className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer font-medium"
              >
                <Reply className="w-3.5 h-3.5 text-[#E43136]" />
                <span>Reply</span>
              </button>

              {onTogglePin && (
                <button
                  onClick={() => { onTogglePin(message); setShowActionDropdown(false); }}
                  className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  <span className="text-[#E43136]">{isPinned ? '✓' : '⌖'}</span>
                  <span>{isPinned ? 'Remove from pins' : 'Pin message'}</span>
                </button>
              )}

            <button
              onClick={() => {
                onForward(message);
                setShowActionDropdown(false);
              }}
              className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
            >
              <Forward className="w-3.5 h-3.5" />
              <span>Forward</span>
            </button>

            <button
              onClick={() => {
                navigator.clipboard.writeText(displayText || message.text);
                setShowActionDropdown(false);
              }}
              className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy text</span>
            </button>

            {isOwn && !attachment.type && (
              <button
                onClick={() => {
                  setIsEditing(true);
                  setShowActionDropdown(false);
                }}
                className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                <Edit2 className="w-3.5 h-3.5 text-blue-500" />
                <span>Edit message</span>
              </button>
            )}

            <button
              onClick={() => {
                onDeleteForMe(message.id);
                setShowActionDropdown(false);
              }}
              className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5 text-amber-500" />
              <span>Delete for me</span>
            </button>

            {isOwn && (
              <button
                onClick={() => {
                  onUnsend(message.id);
                  setShowActionDropdown(false);
                }}
                className="w-full px-3 py-2 text-left flex items-center gap-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/20 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Unsend for everyone</span>
              </button>
            )}

            <button
              onClick={() => {
                onReport(message);
                setShowActionDropdown(false);
              }}
              className="w-full px-3 py-2 text-left flex items-center gap-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/20 cursor-pointer"
            >
              <Flag className="w-3.5 h-3.5" />
              <span>Report</span>
            </button>
          </div>
          </>
        )}

        {/* Message Bubble Body or Frameless Emoji (Instagram style) */}
        {isFramelessEmoji ? (
          <div data-chat-bubble className={`chat-bubble-surface ${showActionDropdown ? 'chat-bubble-held' : ''} flex flex-col select-none ${isOwn ? 'order-2' : 'order-1'}`}>
            <div
              className={`leading-none select-none tracking-tight ${
                emojiInfo.count === 1
                  ? 'text-6xl my-1'
                  : emojiInfo.count === 2
                  ? 'text-5xl my-1'
                  : 'text-4xl my-0.5'
              }`}
            >
              {renderLinkedMessageText(displayText, isOwn)}
            </div>
            <div
              className={`chat-message-meta ${expanded ? 'chat-message-meta-expanded' : ''} flex items-center gap-1 text-[10px] text-[#8E8E98] whitespace-nowrap shrink-0 leading-none ${
                isOwn ? 'justify-end' : 'justify-start'
              }`}
              aria-hidden={!expanded}
            >
              <span className="whitespace-nowrap shrink-0">{formatTime(message.createdAt)}</span>
              {isOwn && (
                <span>
                  {message.status === 'sending' && <Clock className="w-2.5 h-2.5 animate-spin" />}
                  {message.status === 'sent' && <Check className="w-3 h-3" />}
                  {message.status === 'delivered' && <CheckCheck className="w-3 h-3 text-[#8E8E98]" />}
                  {message.status === 'read' && <CheckCheck className="w-3 h-3 text-sky-500" />}
                </span>
              )}
            </div>
          </div>
        ) : (
          <div
            data-chat-bubble
            tabIndex={0}
            aria-label={expanded ? 'Collapse message details' : 'Expand message details'}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (!expanded) window.dispatchEvent(new CustomEvent('rc-chat-bubble-open', { detail: message.id }));
                setExpanded((value) => !value);
              }
            }}
            className={`chat-bubble-surface ${showActionDropdown ? 'chat-bubble-held' : ''} ${isOwn ? 'order-2' : 'order-1'} min-w-0 max-w-[72%] sm:max-w-[340px] [overflow-wrap:anywhere] break-words rounded-2xl relative shadow-2xs ${
              density === 'compact'
                ? 'px-2.5 py-1.5 sm:px-3 sm:py-2'
                : density === 'comfortable'
                ? 'px-4 py-2.5 sm:px-4 sm:py-3'
                : 'px-3 py-2 sm:px-3.5 sm:py-2.5'
            } ${
              isOwn
                ? 'bg-[#E43136] text-white rounded-tr-xs'
                : 'bg-white dark:bg-[#1A1A22] text-[#202020] dark:text-[#F4F4F6] border border-[#E5E5EB] dark:border-[#282834] rounded-tl-xs'
            }`}
            style={{
              background: (isOwn ? bubbleColors?.outgoing : bubbleColors?.incoming) || undefined,
              color: readableTextColor(isOwn ? bubbleColors?.outgoing : bubbleColors?.incoming),
            }}
          >
            {/* Inline Edit Mode */}
            {isEditing ? (
              <div className="flex flex-col gap-2">
                <input
                  type="text"
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white/20 text-white outline-none placeholder:text-white/60"
                  autoFocus
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    onClick={() => setIsEditing(false)}
                    className="px-2 py-0.5 rounded text-[11px] bg-black/20 hover:bg-black/30 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveEdit}
                    className="px-2.5 py-0.5 rounded text-[11px] bg-white text-[#E43136] font-semibold cursor-pointer"
                  >
                    Save
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* 0. Attached Moment Card (reply to a moment) */}
                {attachment.type === 'moment' && (
                  <div
                    className={`mb-2 rounded-xl overflow-hidden border ${
                      isOwn
                        ? 'bg-white/10 border-white/20 text-white'
                        : 'bg-[#F4F4F6] dark:bg-[#20202A] border-[#E5E5EB] dark:border-[#2E2E3E] text-[#202020] dark:text-white'
                    }`}
                  >
                    {attachment.extra && (
                      <img
                        src={attachment.extra}
                        alt={`${attachment.label}'s moment`}
                        onClick={() => setLightboxOpen(true)}
                        className="w-full max-h-44 object-cover cursor-pointer"
                      />
                    )}
                    <div className="p-2.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider opacity-70">
                        ✨ Moment · {attachment.label}
                      </div>
                      {attachment.momentText && (
                        <p className="mt-1 text-xs leading-snug opacity-90 whitespace-pre-wrap break-words">
                          {attachment.momentText}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* 1. Photo Attachment Preview */}
                {attachment.type === 'image' && attachment.url && (
                  <div className="mb-2 rounded-xl overflow-hidden shadow-xs border border-black/10">
                    <img
                      src={attachment.url}
                      alt={attachment.label || 'Photo'}
                      loading="lazy"
                      onClick={() => {
                        setLightboxIndex(0);
                        setLightboxZoom(1);
                        setLightboxOpen(true);
                      }}
                      className="max-h-72 w-full object-cover hover:scale-102 transition-transform cursor-pointer"
                    />
                  </div>
                )}

                {/* 1b. Video Attachment Player */}
                {attachment.type === 'video' && attachment.url && (
                  <div className="mb-2">
                    <ChatVideoPlayer
                      src={attachment.url}
                      label={attachment.label}
                      extra={attachment.extra}
                      filterCss={attachment.filterCss}
                      onExpand={() => {
                        setLightboxIndex(0);
                        setLightboxZoom(1);
                        setLightboxOpen(true);
                      }}
                    />
                  </div>
                )}

                {/* 1d. Photo / Video Bundle Grid */}
                {attachment.type === 'bundle' && attachment.bundleItems && attachment.bundleItems.length > 0 && (
                  <div className="mb-2 grid grid-cols-2 gap-1 rounded-xl overflow-hidden max-w-[260px]">
                    {attachment.bundleItems.slice(0, 4).map((item, idx) => {
                      const extraCount = attachment.bundleItems!.length - 4;
                      return (
                        <button
                          key={`${item.url}-${idx}`}
                          type="button"
                          onClick={() => {
                            setLightboxIndex(idx);
                            setLightboxZoom(1);
                            setLightboxOpen(true);
                          }}
                          className="relative aspect-square overflow-hidden bg-black cursor-pointer group"
                        >
                          {item.kind === 'video' ? (
                            <>
                              <video src={item.url} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                              <span className="absolute inset-0 flex items-center justify-center bg-black/30">
                                <Play className="w-6 h-6 text-white fill-white/80" />
                              </span>
                            </>
                          ) : (
                            <img src={item.url} alt={item.name || 'Photo'} loading="lazy" className="h-full w-full object-cover group-hover:scale-105 transition-transform" />
                          )}
                          {idx === 3 && extraCount > 0 && (
                            <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-base font-bold text-white">
                              +{extraCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* 1c. Ephemeral (1x / 2x View Once / Twice) Media Pill */}
                {(attachment.type === 'ephemeral' || attachment.type === 'ephemeral_bundle') && (() => {
                  const limit = attachment.ephemeralLimit || 1;
                  const expired = isOwn ? ephemeralOpenedByPartner : ephemeralViewsUsed >= limit;
                  const remaining = Math.max(0, limit - ephemeralViewsUsed);
                  const kindLabel =
                    attachment.type === 'ephemeral_bundle'
                      ? `Bundle (${attachment.bundleItems?.length || 0} items)`
                      : attachment.ephemeralKind === 'video'
                      ? 'Video'
                      : 'Photo';

                  return (
                    <button
                      type="button"
                      disabled={isOwn || expired}
                      onClick={() => void handleOpenEphemeral()}
                      className={`mb-1 flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-all ${
                        expired
                          ? 'border-white/15 bg-black/20 opacity-65 cursor-default'
                          : isOwn
                          ? 'border-white/25 bg-white/10 cursor-default'
                          : 'border-white/30 bg-white/15 hover:bg-white/25 cursor-pointer'
                      }`}
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/20">
                        {expired ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : isOwn ? (
                          <Bomb className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate">
                          {expired
                            ? 'Opened · Expired'
                            : isOwn
                            ? `Sent ${limit}x ${kindLabel}`
                            : `Tap to view ${kindLabel}`}
                        </span>
                        <span className="block text-[10px] font-normal opacity-80">
                          {expired
                            ? 'No longer viewable'
                            : isOwn
                            ? limit === 1
                              ? 'View once'
                              : 'View twice'
                            : `${remaining} ${remaining === 1 ? 'view' : 'views'} left`}
                        </span>
                      </span>
                    </button>
                  );
                })()}

                {/* 2. Document Attachment Card */}
                {attachment.type === 'file' && attachment.url && (
                  <a
                    href={attachment.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`flex items-center gap-3 p-2.5 mb-2 rounded-xl border transition-colors ${
                      isOwn
                        ? 'bg-white/10 hover:bg-white/20 border-white/20 text-white'
                        : 'bg-[#F4F4F6] dark:bg-[#20202A] hover:bg-[#EDEDF0] dark:hover:bg-[#282834] border-[#E5E5EB] dark:border-[#2E2E3E] text-[#202020] dark:text-white'
                    }`}
                  >
                    <div className="w-9 h-9 rounded-lg bg-[#E43136]/15 flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5 text-[#E43136]" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate">
                        {attachment.label || 'Document'}
                      </div>
                      <div className="text-[10px] opacity-75 truncate">
                        {attachment.extra || 'Click to download / view'}
                      </div>
                    </div>
                    <Download className="w-4 h-4 shrink-0 opacity-80" />
                  </a>
                )}

                {/* 3. Interactive Voice Note Audio Player */}
                {attachment.type === 'voice' && attachment.url && (
                  <div
                    className={`flex items-center gap-2 sm:gap-2.5 p-1.5 sm:p-2 mb-1.5 sm:mb-2 rounded-xl border w-full min-w-0 max-w-full ${
                      isOwn
                        ? 'bg-white/10 border-white/20 text-white'
                        : 'bg-[#F4F4F6] dark:bg-[#20202A] border-[#E5E5EB] dark:border-[#2E2E3E] text-[#202020] dark:text-white'
                    }`}
                  >
                    <button
                      onClick={() => toggleVoicePlayback(attachment.url)}
                      className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center shrink-0 shadow-xs cursor-pointer transition-transform hover:scale-105 active:scale-95 ${
                        isOwn ? 'bg-white text-[#E43136]' : 'bg-[#E43136] text-white'
                      }`}
                    >
                      {isPlayingVoice ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                    </button>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-0.5 sm:gap-1 h-3.5 sm:h-4 flex-1 min-w-0">
                        {[40, 70, 30, 90, 60, 45, 80, 50, 75, 35, 95, 60, 40, 85, 55].map((h, i) => {
                          const active = (i / 15) * 100 <= voiceProgress;
                          return (
                            <div
                              key={i}
                              style={{ height: `${h}%` }}
                              className={`w-0.5 sm:w-1 flex-1 max-w-[3px] sm:max-w-[4px] rounded-full transition-colors ${
                                active
                                  ? isOwn
                                    ? 'bg-white'
                                    : 'bg-[#E43136]'
                                  : isOwn
                                  ? 'bg-white/30'
                                  : 'bg-black/20 dark:bg-white/20'
                              }`}
                            />
                          );
                        })}
                      </div>
                      <div className="flex items-center justify-between text-[9px] sm:text-[10px] opacity-80 mt-1">
                        <span className="flex items-center gap-1 font-mono truncate">
                          <Volume2 className="w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0" /> Voice Note
                        </span>
                        <span className="font-mono shrink-0 ml-1">{attachment.extra || '0:15'}</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Plain Message Text / Caption */}
                {displayText && (
                  <p
                    style={{ fontSize: `${textScale}px`, lineHeight: 1.35 }}
                    className="whitespace-pre-wrap break-words select-none"
                  >
                    {displayText}
                  </p>
                )}

                {/* Explicit Book Attachment */}
                {message.bookAttachment && (
                  <div className="mt-2">
                    <RedCodeCard
                      bookId={message.bookAttachment.id || message.bookAttachment.bookId || ''}
                      title={message.bookAttachment.title}
                      author={message.bookAttachment.author || message.bookAttachment.authorName || 'Author'}
                      coverURL={message.bookAttachment.coverURL}
                      description={message.bookAttachment.description}
                      redCode={message.bookAttachment.redCode}
                      compact
                    />
                  </div>
                )}

                {/* Auto-detected RedCode Book Card */}
                {detectedBook && !message.bookAttachment && (
                  <div className="mt-2">
                    <RedCodeCard
                      bookId={detectedBook.id}
                      title={detectedBook.title}
                      author={detectedBook.authorName}
                      coverURL={detectedBook.coverURL}
                      description={detectedBook.shortDescription}
                      redCode={detectedCode!}
                      compact
                    />
                  </div>
                )}

                {/* Timestamp & Meta Indicators */}
                <div
                  style={{ fontSize: `${Math.max(9, textScale - 3)}px` }}
                  className={`chat-message-meta ${expanded ? 'chat-message-meta-expanded' : ''} flex items-center justify-end gap-1 font-mono select-none whitespace-nowrap shrink-0 leading-none ${
                    isOwn ? 'text-white/80' : 'text-[#8E8E98]'
                  }`}
                  aria-hidden={!expanded}
                >
                  {message.isEdited && <span className="italic mr-0.5 whitespace-nowrap shrink-0">Edited</span>}
                  <span className="whitespace-nowrap shrink-0">{formatTime(message.createdAt)}</span>

                  {/* Delivery State Icons (Own messages) */}
                  {isOwn && (
                    <span className="shrink-0 flex items-center">
                      {message.status === 'sending' && <Clock className="w-2.5 h-2.5 animate-spin" />}
                      {message.status === 'sent' && <Check className="w-2.5 h-2.5 sm:w-3 sm:h-3" />}
                      {message.status === 'delivered' && <CheckCheck className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-white/70" />}
                      {message.status === 'read' && <CheckCheck className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-sky-300" />}
                    </span>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Reactions float over the bubble edge; they never create a row of their own. */}
      {Object.values(message.reactions || {}).some((ids) => Array.isArray(ids) && ids.length > 0) && (
        <div className={`absolute -bottom-2 z-[2] max-w-[90%] pointer-events-none ${isOwn ? 'right-0' : 'left-0'}`}>
          <div className="pointer-events-auto">
            <MessageReactions reactions={message.reactions} currentUserId={currentUserId} allUsers={allUsers} onReact={(emoji) => onReact(message.id, emoji)} align={isOwn ? 'right' : 'left'} />
          </div>
        </div>
      )}

      {ephemeralOpen && isEphemeral && (attachment.url || (attachment.bundleItems && attachment.bundleItems.length > 0)) && (
        <EphemeralMediaViewer
          kind={attachment.ephemeralKind || 'image'}
          url={attachment.url}
          filterCss={attachment.filterCss}
          items={attachment.type === 'ephemeral_bundle' ? attachment.bundleItems : undefined}
          viewLimit={attachment.ephemeralLimit || 1}
          viewsRemainingAfterThis={ephemeralRemainingAtOpen}
          onClose={() => {
            setEphemeralOpen(false);
            if (ephemeralRemainingAtOpen <= 0) {
              deleteEphemeralStorageObjects();
            }
          }}
        />
      )}

      {/* Zoomable + Downloadable Lightbox Modal for Photos, Videos & Bundles */}
      {lightboxOpen && (attachment.url || (attachment.bundleItems && attachment.bundleItems.length > 0)) && (() => {
        const items: BundleMediaItem[] =
          attachment.type === 'bundle' && attachment.bundleItems?.length
            ? attachment.bundleItems
            : [{ kind: attachment.type === 'video' ? 'video' : 'image', url: attachment.url, name: attachment.label }];
        const active = items[lightboxIndex] || items[0];

        const modal = (
          <div
            onClick={() => setLightboxOpen(false)}
            onWheel={(e) => {
              if (active.kind !== 'image') return;
              setLightboxZoom((z) => Math.max(1, Math.min(3.5, Number((z + (e.deltaY < 0 ? 0.25 : -0.25)).toFixed(2)))));
            }}
            className="fixed inset-0 z-[110] bg-black/92 backdrop-blur-md flex flex-col justify-between p-4"
          >
            <div className="flex items-center justify-between gap-2 text-white" onClick={(e) => e.stopPropagation()}>
              <span className="text-xs font-semibold text-white/75 truncate">
                {items.length > 1 ? `${lightboxIndex + 1} / ${items.length}` : active.name || 'Media'}
              </span>
              <div className="flex items-center gap-1.5">
                {active.kind === 'image' && (
                  <div className="flex items-center gap-1 rounded-full bg-white/10 px-2 py-1">
                    <button
                      type="button"
                      onClick={() => setLightboxZoom((z) => Math.max(1, Number((z - 0.5).toFixed(2))))}
                      className="p-1 hover:text-[#EC4899] cursor-pointer"
                      title="Zoom out"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <span className="text-[11px] font-mono w-10 text-center">{Math.round(lightboxZoom * 100)}%</span>
                    <button
                      type="button"
                      onClick={() => setLightboxZoom((z) => Math.min(3.5, Number((z + 0.5).toFixed(2))))}
                      className="p-1 hover:text-[#EC4899] cursor-pointer"
                      title="Zoom in"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                    {lightboxZoom > 1 && (
                      <button
                        type="button"
                        onClick={() => setLightboxZoom(1)}
                        className="p-1 hover:text-[#EC4899] cursor-pointer"
                        title="Reset zoom"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
                <a
                  href={active.url}
                  download={active.name || (active.kind === 'video' ? 'video.mp4' : 'photo.jpg')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/15 hover:bg-white/25 px-3 py-1.5 text-xs font-semibold text-white"
                  title="Download"
                >
                  <Download className="w-4 h-4" />
                  <span className="hidden sm:inline">Download</span>
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  className="rounded-full bg-white/15 hover:bg-white/25 p-2 cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="relative flex-1 flex items-center justify-center overflow-auto" onClick={(e) => e.stopPropagation()}>
              {items.length > 1 && lightboxIndex > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setLightboxIndex((i) => i - 1);
                    setLightboxZoom(1);
                  }}
                  className="absolute left-2 z-10 rounded-full bg-black/60 p-2 text-white hover:bg-black/80 cursor-pointer"
                  aria-label="Previous"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}
              {active.kind === 'video' ? (
                <div className="w-full max-w-[92vw]">
                  <ChatVideoPlayer
                    src={active.url}
                    label={active.name}
                    filterCss={active.filterCss}
                    autoPlay
                    maxHeightClass="max-h-[80vh]"
                  />
                </div>
              ) : (
                <img
                  src={active.url}
                  alt={active.name || 'Photo preview'}
                  style={{ transform: `scale(${lightboxZoom})`, transformOrigin: 'center' }}
                  className="max-w-[90vw] max-h-[80vh] object-contain rounded-xl shadow-2xl transition-transform duration-150"
                />
              )}
              {items.length > 1 && lightboxIndex < items.length - 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setLightboxIndex((i) => i + 1);
                    setLightboxZoom(1);
                  }}
                  className="absolute right-2 z-10 rounded-full bg-black/60 p-2 text-white hover:bg-black/80 cursor-pointer"
                  aria-label="Next"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
            </div>
            <div className="h-2" />
          </div>
        );

        return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
      })()}
    </div>
  );
};
