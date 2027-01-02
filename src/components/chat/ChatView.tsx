import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { arrayRemove, arrayUnion, doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  ArrowLeft,
  ArrowDown,
  Sparkles,
  Info,
  UserPlus,
  ShieldAlert,
  Lock,
  Loader2,
  Edit3,
  Palette,
  Sliders,
  X,
  Search,
  Images,
  Bell,
  BellOff,
  MoreVertical,
  Pin,
  Ban,
  Flag,
  Phone,
} from 'lucide-react';
import {
  Chat,
  ChatMessage,
  UserProfile,
  Book,
  ChatBubbleColors,
  ChatWallpaperConfig,
  Follow,
  Friendship,
} from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';
import { MessageBubble } from './MessageBubble';
import { buildReplyPreview, formatReplyDisplay } from './chatMessageAttachments';
import { ChatComposer } from './ChatComposer';
import { ChatWallpaperModal } from './ChatWallpaperModal';
import { ChatSizeModal } from './ChatSizeModal';
import { ForwardModal } from './ForwardModal';
import { ReportModal } from './ReportModal';
import { ChatContactDetails } from './ChatContactDetails';
import { readChatPins, toggleChatPin as togglePinnedChat } from './chatCardPreferences';
import { subscribeUserPresence, formatPresenceStatus, UserPresenceState } from '../../services/firebase/presenceService';
import {
  sendRtdbChatSystemEvent,
  setChatPresenceState,
  setRtdbChatTyping,
  subscribePartnerChatPresence,
  subscribeRtdbChatTyping,
} from '../../services/firebase/rtdbChatService';
import {
  formatCallDuration,
  useCoReadingVoiceCall,
  VoiceCallChatBanner,
} from '../reading/CoReadingVoiceCall';
import { db } from '../../services/firebase/firebaseConfig';

interface ChatViewProps {
  chat: Chat;
  messages: ChatMessage[];
  currentUserId: string;
  otherUser?: UserProfile;
  profileUser?: UserProfile;
  otherNickname?: string;
  allBooks: Book[];
  allFriends: UserProfile[];
  allUsers?: UserProfile[];
  follows?: Follow[];
  friendships?: Friendship[];
  isFriend: boolean;
  friendship?: Friendship;
  onBack?: () => void;
  onSendMessage: (text: string, options?: any) => Promise<void>;
  onSendFriendRequest: (targetUser: UserProfile) => Promise<void>;
  onAcceptFriendRequest: (friendshipId: string) => Promise<void>;
  onReactToMessage: (messageId: string, emoji: string) => Promise<void>;
  onEditMessage: (messageId: string, newText: string) => Promise<void>;
  onUnsendMessage: (messageId: string) => Promise<void>;
  onDeleteForMeMessage: (messageId: string) => Promise<void>;
  onForwardMessage: (messageText: string, recipientUids: string[]) => Promise<void>;
  onSubmitReport: (reason: string, details: string, targetId: string) => Promise<void>;
  onSubmitUserReport?: (reason: string, details: string, targetId: string) => Promise<void>;
  onBlockUser?: (targetUser: UserProfile) => Promise<void>;
  onToggleMute?: () => Promise<void>;
  partnerNickname?: string;
  onEditNickname?: () => void;
  onDeleteChat?: () => void;
  onInviteToRead?: (book: Book) => Promise<void>;
  hasMoreMessages?: boolean;
  onLoadOlderMessages?: () => void;
}

export const ChatView: React.FC<ChatViewProps> = ({
  chat,
  messages,
  currentUserId,
  otherUser,
  allBooks,
  allFriends,
  allUsers = [],
  follows = [],
  friendships = [],
  isFriend,
  friendship,
  onBack,
  onSendMessage,
  onSendFriendRequest,
  onAcceptFriendRequest,
  profileUser,
  otherNickname,
  onReactToMessage,
  onEditMessage,
  onUnsendMessage,
  onDeleteForMeMessage,
  onForwardMessage,
  onSubmitReport,
  onSubmitUserReport,
  onBlockUser,
  onToggleMute,
  partnerNickname,
  onEditNickname,
  onDeleteChat,
  onInviteToRead,
  hasMoreMessages = false,
  onLoadOlderMessages,
}) => {
  const [wallpaperModalOpen, setWallpaperModalOpen] = useState(false);
  const [toolbarMenuOpen, setToolbarMenuOpen] = useState(false);
  const [reportUserOpen, setReportUserOpen] = useState(false);
  const [blockConfirmOpen, setBlockConfirmOpen] = useState(false);
  const [chatPinned, setChatPinned] = useState(() => {
    return readChatPins(currentUserId).includes(chat.id);
  });
  useEffect(() => {
    const syncPinnedState = () => setChatPinned(readChatPins(currentUserId).includes(chat.id));
    syncPinnedState();
    window.addEventListener('rc-pinned-chats-changed', syncPinnedState);
    window.addEventListener('storage', syncPinnedState);
    return () => {
      window.removeEventListener('rc-pinned-chats-changed', syncPinnedState);
      window.removeEventListener('storage', syncPinnedState);
    };
  }, [currentUserId, chat.id]);
  const toggleChatPin = () => {
    if (!togglePinnedChat(currentUserId, chat.id)) {
      setProfileActionError('You can pin up to 3 chats. Unpin one first.');
      return;
    }
    setChatPinned(readChatPins(currentUserId).includes(chat.id));
  };
  const [forwardModalOpen, setForwardModalOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [selectedMessageForForward, setSelectedMessageForForward] = useState<ChatMessage | null>(null);
  const [selectedMessageForReport, setSelectedMessageForReport] = useState<ChatMessage | null>(null);
  const [replyingTo, setReplyingTo] = useState<any>(null);
  const [sizeModalOpen, setSizeModalOpen] = useState(false);
  const [otherIsTyping, setOtherIsTyping] = useState(false);
  const [partnerChatPresence, setPartnerChatPresence] = useState<{
    inChat: boolean;
    lastSeenAt: number;
  }>({ inChat: false, lastSeenAt: 0 });
  const [eyesVisible, setEyesVisible] = useState(false);
  const [eyesExiting, setEyesExiting] = useState(false);
  const [contactDetailsOpen, setContactDetailsOpen] = useState(false);
  const [profilePreviewOpen, setProfilePreviewOpen] = useState(false);
  const [profileSearchOpen, setProfileSearchOpen] = useState(false);
  const [profileSearchQuery, setProfileSearchQuery] = useState('');
  const [profileActionBusy, setProfileActionBusy] = useState(false);
  const [profileActionError, setProfileActionError] = useState('');
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const shouldFollowLatestRef = useRef(true);
  const lastObservedMessageRef = useRef<{
    chatId: string;
    messageId: string | null;
  }>({
    chatId: chat.id,
    messageId: messages[messages.length - 1]?.id || null,
  });
  const hasInitializedMessagesRef = useRef(false);
  const [newMessagesCount, setNewMessagesCount] = useState(0);

  // Chat text & bubble size customizer (defaults smaller on mobile)
  const [chatTextScale, setChatTextScale] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('rc_chat_text_scale');
      if (saved) return Number(saved);
      return typeof window !== 'undefined' && window.innerWidth < 768 ? 12 : 13;
    } catch {
      return 12;
    }
  });

  const [bubbleDensity, setBubbleDensity] = useState<'compact' | 'normal' | 'comfortable'>(() => {
    try {
      const saved = localStorage.getItem('rc_chat_bubble_density');
      if (saved) return saved as any;
      return typeof window !== 'undefined' && window.innerWidth < 768 ? 'compact' : 'normal';
    } catch {
      return 'compact';
    }
  });

  const handleUpdateTextScale = (size: number) => {
    setChatTextScale(size);
    try {
      localStorage.setItem('rc_chat_text_scale', String(size));
    } catch {}
  };

  const handleUpdateDensity = (d: 'compact' | 'normal' | 'comfortable') => {
    setBubbleDensity(d);
    try {
      localStorage.setItem('rc_chat_bubble_density', d);
    } catch {}
  };

  const handleResetSize = () => {
    const defaultScale = typeof window !== 'undefined' && window.innerWidth < 768 ? 12 : 13;
    const defaultDensity = typeof window !== 'undefined' && window.innerWidth < 768 ? 'compact' : 'normal';
    setChatTextScale(defaultScale);
    setBubbleDensity(defaultDensity);
    try {
      localStorage.setItem('rc_chat_text_scale', String(defaultScale));
      localStorage.setItem('rc_chat_bubble_density', defaultDensity);
    } catch {}
  };

  // Wallpaper is shared in a separate per-chat settings document; bubble colors remain personal.
  const wallpaperSettingsRef = useMemo(() => doc(db, 'chats', chat.id, 'settings', 'appearance'), [chat.id]);
  const pinnedSettingsRef = useMemo(() => doc(db, 'chats', chat.id, 'settings', 'pins'), [chat.id]);
  const [pinnedMessageIds, setPinnedMessageIds] = useState<string[]>([]);
  const [showPinnedMessages, setShowPinnedMessages] = useState(false);
  const bubbleColorsKey = `redcover_bubble_colors_${currentUserId}_${chat.id}`;
  const readWallpaper = () => {
    try {
      const saved = localStorage.getItem(`redcover_wallpaper_${currentUserId}_${chat.id}`);
      return saved ? JSON.parse(saved) : { type: 'default', value: '#FAFAFB' };
    } catch {
      return { type: 'default', value: '#FAFAFB' };
    }
  };

  const readBubbleColors = () => {
    try {
      const saved = localStorage.getItem(bubbleColorsKey);
      return saved
        ? JSON.parse(saved)
        : { incoming: '', outgoing: 'linear-gradient(135deg, #EC4899 0%, #8B5CF6 55%, #3B82F6 100%)' };
    } catch {
      return { incoming: '', outgoing: 'linear-gradient(135deg, #EC4899 0%, #8B5CF6 55%, #3B82F6 100%)' };
    }
  };
  const [wallpaper, setWallpaper] = useState<ChatWallpaperConfig>(readWallpaper);
  const [hasSharedWallpaper, setHasSharedWallpaper] = useState(false);
  const [bubbleColors, setBubbleColors] = useState<ChatBubbleColors>(readBubbleColors);

  useEffect(() => onSnapshot(pinnedSettingsRef, (snapshot) => {
    const ids = snapshot.exists() ? snapshot.data().messageIds : [];
    setPinnedMessageIds(Array.isArray(ids) ? ids.filter((id: unknown): id is string => typeof id === 'string').slice(-50) : []);
  }, (error) => console.warn('Pinned message listener notice:', error)), [pinnedSettingsRef]);

  const handleTogglePin = async (message: ChatMessage) => {
    const isPinned = pinnedMessageIds.includes(message.id);
    const nextIds = isPinned
      ? pinnedMessageIds.filter((id) => id !== message.id)
      : [...pinnedMessageIds, message.id].slice(-50);
    setPinnedMessageIds(nextIds);
    try {
      await setDoc(pinnedSettingsRef, {
        messageIds: isPinned ? arrayRemove(message.id) : arrayUnion(message.id),
        updatedAt: serverTimestamp(),
      }, { merge: true });
      await onSendMessage(
        isPinned
          ? `📌 ${myDisplayName} unpinned a message`
          : `📌 ${myDisplayName} pinned a message`
      );
    } catch (error) {
      setPinnedMessageIds(pinnedMessageIds);
      console.warn('Could not update pinned message:', error);
    }
  };

  const brightnessKey = `redcover_wallpaper_brightness_${currentUserId}_${chat.id}`;
  const readLocalBrightness = () => {
    try {
      const v = Number(localStorage.getItem(brightnessKey));
      return Number.isFinite(v) && v >= 30 && v <= 130 ? v : undefined;
    } catch {
      return undefined;
    }
  };

  useEffect(() => {
    setHasSharedWallpaper(false);
    let fallbackWallpaper: ChatWallpaperConfig = { type: 'default' as const, value: '#FAFAFB' };
    try {
      const savedWallpaper = localStorage.getItem(`redcover_wallpaper_${currentUserId}_${chat.id}`);
      if (savedWallpaper) fallbackWallpaper = JSON.parse(savedWallpaper);
      const localBrightness = readLocalBrightness();
      if (localBrightness !== undefined && fallbackWallpaper.brightness === undefined) {
        fallbackWallpaper.brightness = localBrightness;
      }
      const savedBubbleColors = localStorage.getItem(bubbleColorsKey);
      setWallpaper(fallbackWallpaper);
      setBubbleColors(
        savedBubbleColors
          ? JSON.parse(savedBubbleColors)
          : { incoming: '', outgoing: 'linear-gradient(135deg, #EC4899 0%, #8B5CF6 55%, #3B82F6 100%)' }
      );
    } catch {
      setBubbleColors({ incoming: '', outgoing: 'linear-gradient(135deg, #EC4899 0%, #8B5CF6 55%, #3B82F6 100%)' });
    }
    return onSnapshot(wallpaperSettingsRef, (snapshot) => {
      const localBrightness = readLocalBrightness();
      if (!snapshot.exists()) {
        setWallpaper(fallbackWallpaper);
        setHasSharedWallpaper(false);
        return;
      }
      const saved = snapshot.data().wallpaper;
      if (saved && ['default', 'solid', 'preset', 'custom'].includes(saved.type) && typeof saved.value === 'string') {
        const config = saved as ChatWallpaperConfig;
        setWallpaper({
          ...config,
          brightness: localBrightness ?? config.brightness ?? 100,
        });
        setHasSharedWallpaper(true);
      } else {
        setHasSharedWallpaper(false);
      }
    }, (error) => {
      console.warn('Shared chat wallpaper listener notice:', error);
      setWallpaper(fallbackWallpaper);
      setHasSharedWallpaper(false);
    });
  }, [wallpaperSettingsRef, currentUserId, chat.id, bubbleColorsKey]);

  const handleSelectTheme = async (
    newWallpaper: ChatWallpaperConfig,
    newBubbleColors: ChatBubbleColors,
    scope: 'all' | 'me'
  ) => {
    if (newWallpaper.value.length > 700000) {
      throw new Error('That wallpaper is too large to sync. Choose an image under 500 KB.');
    }
    const previousWallpaper = wallpaper;
    const wallpaperChanged = !hasSharedWallpaper || JSON.stringify(newWallpaper) !== JSON.stringify(wallpaper);
    setWallpaper(newWallpaper);
    setBubbleColors(newBubbleColors);
    try {
      localStorage.setItem(`redcover_wallpaper_${currentUserId}_${chat.id}`, JSON.stringify(newWallpaper));
      if (typeof newWallpaper.brightness === 'number') {
        localStorage.setItem(brightnessKey, String(newWallpaper.brightness));
      }
      localStorage.setItem(bubbleColorsKey, JSON.stringify(newBubbleColors));
    } catch {}

    if (scope === 'all') {
      if (wallpaperChanged) {
        try {
          await setDoc(wallpaperSettingsRef, {
            wallpaper: newWallpaper,
            updatedAt: serverTimestamp(),
          }, { merge: true });
        } catch (error) {
          setWallpaper(previousWallpaper);
          throw error;
        }
      }
      await onSendMessage(`🎨 ${myDisplayName} changed the chat theme & wallpaper`).catch(() => {});
    }
  };

  // Real-time Presence subscription for other user
  const [otherPresence, setOtherPresence] = useState<UserPresenceState | null>(null);
  const [, setPresenceClock] = useState(0);

  useEffect(() => {
    const partnerOnline = otherPresence ? otherPresence.state === 'online' : Boolean(otherUser?.isOnline);
    if (partnerChatPresence.inChat && partnerOnline) {
      setEyesExiting(false);
      setEyesVisible(true);
      return;
    }
    if (!eyesVisible) return;
    setEyesExiting(true);
    const t = window.setTimeout(() => {
      setEyesVisible(false);
      setEyesExiting(false);
    }, 220);
    return () => window.clearTimeout(t);
  }, [partnerChatPresence.inChat, otherPresence, otherUser?.isOnline, eyesVisible]);

  useEffect(() => {
    const timer = window.setInterval(() => setPresenceClock((value) => value + 1), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!otherUser?.uid) return;
    const unsub = subscribeUserPresence(otherUser.uid, (p) => {
      setOtherPresence(p);
    });
    return () => unsub();
  }, [otherUser?.uid]);

  const presenceStatus = formatPresenceStatus(
    otherPresence,
    otherUser?.isOnline,
    otherUser?.showOnlineStatus ?? true
  );
  const otherUserId = chat.participantA === currentUserId ? chat.participantB : chat.participantA;

  useEffect(() => {
    if (!otherUserId) {
      setOtherIsTyping(false);
      return;
    }
    return subscribeRtdbChatTyping(chat.id, otherUserId, setOtherIsTyping);
  }, [chat.id, otherUserId]);

  useEffect(() => {
    return () => {
      void setRtdbChatTyping(chat.id, currentUserId, false).catch((error) => {
        console.warn('RTDB typing cleanup notice:', error);
      });
    };
  }, [chat.id, currentUserId]);

  const handleTypingChange = (isTyping: boolean) => {
    void setRtdbChatTyping(chat.id, currentUserId, isTyping).catch((error) => {
      console.warn('RTDB typing update notice:', error);
    });
  };

  // Message scroll handling
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior });
    });
  };

  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;
    const onResize = () => {
      if (shouldFollowLatestRef.current) {
        scrollToBottom('auto');
      }
    };
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, [chat.id]);

  useEffect(() => {
    const latestMessage = messages[messages.length - 1];
    const observed = lastObservedMessageRef.current;
    const latestMessageId = latestMessage?.id || null;

    if (!hasInitializedMessagesRef.current || observed.chatId !== chat.id) {
      hasInitializedMessagesRef.current = true;
      lastObservedMessageRef.current = { chatId: chat.id, messageId: latestMessageId };
      shouldFollowLatestRef.current = true;
      setNewMessagesCount(0);
      scrollToBottom('auto');
      return;
    }

    if (!latestMessage || latestMessage.id === observed.messageId) return;
    lastObservedMessageRef.current = { chatId: chat.id, messageId: latestMessage.id };

    if (shouldFollowLatestRef.current || latestMessage.senderId === currentUserId) {
      shouldFollowLatestRef.current = true;
      setNewMessagesCount(0);
      scrollToBottom('smooth');
    } else {
      setNewMessagesCount((count) => count + 1);
    }
  }, [messages, chat.id, currentUserId]);

  const handleMessagesScroll = () => {
    const container = messagesContainerRef.current;
    if (!container) return;
    shouldFollowLatestRef.current =
      container.scrollHeight - container.scrollTop - container.clientHeight < 100;
    if (shouldFollowLatestRef.current) setNewMessagesCount(0);
  };

  const handleScrollToMessage = (messageId: string) => {
    const el = document.getElementById(`msg_${messageId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('ring-2', 'ring-[#E43136]');
      setTimeout(() => el.classList.remove('ring-2', 'ring-[#E43136]'), 2000);
    }
  };

  const otherName = otherUser?.displayName || (chat.participantA === currentUserId ? chat.participantBName : chat.participantAName) || 'Reader';
  const otherAvatar = otherUser?.photoURL || (chat.participantA === currentUserId ? chat.participantBAvatar : chat.participantAAvatar) || '';
  const profileSearchResults = profileSearchQuery.trim()
    ? messages.filter((message) =>
        !message.isDeletedForEveryone &&
        !message.isDeleted &&
        !message.deletedForUsers?.includes(currentUserId) &&
        (message.text || '').toLocaleLowerCase().includes(profileSearchQuery.trim().toLocaleLowerCase())
      ).slice(-8).reverse()
    : [];

  const handleProfileMute = async () => {
    if (!onToggleMute || profileActionBusy) return;
    setProfileActionBusy(true);
    setProfileActionError('');
    try {
      await onToggleMute();
    } catch (error) {
      setProfileActionError(error instanceof Error ? error.message : 'Could not update notifications.');
    } finally {
      setProfileActionBusy(false);
    }
  };

  // Wallpaper styling
  const getWallpaperStyle = (): React.CSSProperties => {
    if (wallpaper.type === 'solid') {
      return { backgroundColor: wallpaper.value };
    }
    if (wallpaper.type === 'preset') {
      if (wallpaper.value === 'pattern_library') {
        return {
          backgroundImage: 'radial-gradient(rgba(228,49,54,0.15) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        };
      }
      if (wallpaper.value === 'pattern_parchment') {
        return {
          background: 'linear-gradient(135deg, #FBF8F1 0%, #F5EEDB 100%)',
        };
      }
      if (wallpaper.value === 'pattern_crimson_haze') {
        return {
          background: 'linear-gradient(135deg, rgba(228,49,54,0.06) 0%, transparent 60%)',
        };
      }
      if (wallpaper.value === 'pattern_constellations') {
        return {
          backgroundColor: '#09090D',
          backgroundImage: 'radial-gradient(rgba(255,255,255,0.18) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        };
      }
      if (wallpaper.value === 'pattern_berry_aurora') {
        return { background: 'linear-gradient(135deg, #1E102E 0%, #131B3A 50%, #0E1F2E 100%)' };
      }
      if (wallpaper.value === 'pattern_sunset_velvet') {
        return { background: 'linear-gradient(135deg, #2A121D 0%, #1D122B 55%, #0F172A 100%)' };
      }
    }
    if (wallpaper.type === 'custom' && wallpaper.value) {
      return {
        backgroundImage: `url(${wallpaper.value})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      };
    }
    return {};
  };

  const formatDayLabel = (isoDate: string) => {
    const date = new Date(isoDate);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
    if (sameDay(date, today)) return 'Today';
    if (sameDay(date, yesterday)) return 'Yesterday';
    return new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric' }).format(date);
  };
  const pinnedMessages = pinnedMessageIds
    .map((id) => messages.find((message) => message.id === id))
    .filter((message): message is ChatMessage => Boolean(message && !message.isDeleted && !message.isDeletedForEveryone));

  const myLiveUser = allUsers.find((u) => u.uid === currentUserId);
  const myDisplayName =
    myLiveUser?.displayName ||
    (chat.participantA === currentUserId
      ? chat.participantAName || 'Reader'
      : chat.participantBName || 'Reader');
  const otherIdForPresence =
    chat.participantA === currentUserId ? chat.participantB : chat.participantA;

  // Broadcast live "in-chat" presence so partner sees 👀 when we're actively viewing this chat
  useEffect(() => {
    if (!chat.id || !currentUserId) return;
    void setChatPresenceState(chat.id, currentUserId, document.visibilityState !== 'hidden');

    const heartbeat = window.setInterval(() => {
      if (document.visibilityState !== 'hidden' && document.hasFocus()) {
        void setChatPresenceState(chat.id, currentUserId, true);
      }
    }, 10_000);

    const handleVisibility = () => {
      void setChatPresenceState(chat.id, currentUserId, document.visibilityState !== 'hidden');
    };
    const handleFocus = () => {
      if (document.visibilityState !== 'hidden') {
        void setChatPresenceState(chat.id, currentUserId, true);
      }
    };
    const handlePageHide = () => {
      void setChatPresenceState(chat.id, currentUserId, false);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('blur', handlePageHide);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('blur', handlePageHide);
      window.removeEventListener('pagehide', handlePageHide);
      void setChatPresenceState(chat.id, currentUserId, false);
    };
  }, [chat.id, currentUserId]);

  useEffect(() => {
    if (!chat.id || !otherIdForPresence) return;
    return subscribePartnerChatPresence(chat.id, otherIdForPresence, setPartnerChatPresence);
  }, [chat.id, otherIdForPresence]);

  const voiceCall = useCoReadingVoiceCall({
    sessionId: chat.id,
    collectionRoot: 'chats',
    currentUser: { uid: currentUserId, displayName: myDisplayName } as UserProfile,
    partnerName: otherName,
    onLogCallEvent: async (message) => {
      await onSendMessage(message);
    },
  });

  const wallpaperBrightness = typeof wallpaper.brightness === 'number' ? wallpaper.brightness : 100;
  const wallpaperBrightnessOverlay =
    wallpaperBrightness === 100
      ? undefined
      : wallpaperBrightness < 100
      ? `rgba(0, 0, 0, ${Math.min(0.8, Math.max(0, (100 - wallpaperBrightness) / 100)).toFixed(2)})`
      : `rgba(255, 255, 255, ${Math.min(0.45, Math.max(0, (wallpaperBrightness - 100) / 100)).toFixed(2)})`;

  return (
    <div className="rc-chat-appearance flex-1 h-full flex flex-col relative overflow-hidden bg-[#FAFAFB] dark:bg-[#0E0E12]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          ...getWallpaperStyle(),
          filter: wallpaperBrightness !== 100 ? `brightness(${wallpaperBrightness}%)` : undefined,
        }}
      />
      {wallpaperBrightnessOverlay && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0"
          style={{ backgroundColor: wallpaperBrightnessOverlay }}
        />
      )}
      <audio
        ref={voiceCall.remoteAudioRef}
        autoPlay
        playsInline
        style={{ position: 'fixed', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
      />
      {/* Fixed Chat Header (Frosted Glass + Theme Gradient Tint) */}
      <div className="relative mx-2 mt-2 h-14 shrink-0 rounded-2xl border border-white/40 bg-white/75 px-3 shadow-[0_8px_28px_rgba(24,24,36,.12)] backdrop-blur-2xl flex items-center justify-between z-20 dark:border-white/10 dark:bg-[#171720]/75 dark:shadow-[0_8px_28px_rgba(0,0,0,.35)] sm:mx-3 sm:mt-3 sm:h-14 sm:px-4">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl opacity-[0.12] dark:opacity-[0.18]"
          style={{ background: bubbleColors.outgoing || 'linear-gradient(135deg, #EC4899 0%, #8B5CF6 55%, #3B82F6 100%)' }}
        />
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
          {onBack && (
            <button
              onClick={onBack}
              className="w-8 h-8 -ml-1 rounded-lg text-[#6E6E77] hover:text-[#202020] dark:hover:text-white flex items-center justify-center cursor-pointer active:bg-black/5 dark:active:bg-white/5 transition-colors shrink-0"
              aria-label="Back to conversations"
              title="Back"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}

          <button type="button" onClick={() => setProfilePreviewOpen(true)} className="relative shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E43136]" aria-label={`Preview ${otherName}'s profile`}>
            <UserAvatar user={{ displayName: otherName, photoURL: otherAvatar, isOnline: presenceStatus.isOnline, showOnlineStatus: otherUser?.showOnlineStatus ?? true }} size="md" showPresence={false} />
            {presenceStatus.isOnline && (
              <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#121217]" />
            )}
          </button>

          <div className="min-w-0">
            <h3 className="text-base sm:text-sm font-semibold text-[#202020] dark:text-[#F4F4F6] truncate flex items-center gap-1 sm:gap-1.5">
              <button type="button" onClick={() => setProfilePreviewOpen(true)} className="truncate text-left hover:text-[#E43136] focus:outline-none focus-visible:underline">
                <span>{otherName}</span>
              </button>
              {partnerNickname && (
                <span className="text-[9px] sm:text-[10px] text-[#6E6E77] font-normal truncate">
                  ({otherUser?.displayName || 'Contact'})
                </span>
              )}
              {onEditNickname && (
                <button
                  type="button"
                  onClick={onEditNickname}
                  className="p-0.5 rounded text-[#8E8E98] hover:text-[#E43136] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                  title="Edit Contact Nickname"
                >
                  <Edit3 className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                </button>
              )}
              {otherUser?.role === 'author' && (
                <span className="px-1 py-0.2 rounded text-[9px] sm:text-[10px] font-semibold bg-[#E43136]/15 text-[#E43136]">
                  Author
                </span>
              )}
            </h3>
            <p className="text-[10px] sm:text-[11px] text-[#6E6E77] dark:text-[#9E9EA8] truncate">
              {otherIsTyping ? (
                <span className="inline-flex items-center gap-1 text-[#E43136]" role="status">
                  Typing
                  <span className="inline-flex gap-0.5" aria-hidden="true">
                    <span className="animate-bounce">.</span>
                    <span className="animate-bounce [animation-delay:120ms]">.</span>
                    <span className="animate-bounce [animation-delay:240ms]">.</span>
                  </span>
                </span>
              ) : presenceStatus.text || `@${otherUser?.username || 'reader'}`}
            </p>
          </div>
        </div>

        {/* Controls */}
        <div className="flex shrink-0 items-center gap-1">
          {voiceCall.status === 'idle' ? (
            <button
              type="button"
              onClick={() => void voiceCall.startCall()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400 cursor-pointer transition-colors"
              title="Start free voice call"
              aria-label="Start voice call"
            >
              <Phone className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void voiceCall.endCall()}
              className="px-2 py-1 rounded-xl bg-emerald-500/15 border border-emerald-500/50 text-emerald-600 dark:text-emerald-300 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              title="End voice call"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span className="font-mono tabular-nums">
                {voiceCall.status === 'connected' ? formatCallDuration(voiceCall.durationSec) : voiceCall.status}
              </span>
            </button>
          )}
        <button type="button" aria-label="Chat options" aria-expanded={toolbarMenuOpen} onClick={() => setToolbarMenuOpen(!toolbarMenuOpen)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#6E6E77] hover:bg-black/5 dark:text-[#B5B5C0] dark:hover:bg-white/10"><MoreVertical className="h-5 w-5" /></button>
          <button
            onClick={() => setProfilePreviewOpen(true)}
            className={`p-1.5 sm:p-2 rounded-xl transition-colors cursor-pointer ${
              profilePreviewOpen
                ? 'bg-[#FFF3F4] text-[#E43136] dark:bg-[#E43136]/15'
                : 'text-[#6E6E77] hover:text-[#202020] dark:hover:text-white hover:bg-[#F1F1F4] dark:hover:bg-[#1C1C24]'
            }`}
            title="Chat profile and options"
            aria-label="Chat profile and options"
          >
            <Info className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
        </div>
        {toolbarMenuOpen && <>
          <div className="fixed inset-0 z-30" onClick={() => setToolbarMenuOpen(false)} />
          <div role="menu" className="absolute right-3 top-full z-40 mt-1 w-52 rounded-2xl border border-[#DDDDE3] bg-white p-1.5 shadow-xl dark:border-[#30303A] dark:bg-[#1B1B23]">
            {[
              { label: 'Theme and wallpaper', icon: Palette, action: () => setWallpaperModalOpen(true) },
              { label: 'Chat size', icon: Sliders, action: () => setSizeModalOpen(true) },
              { label: chat.mutedBy?.includes(currentUserId) ? 'Unmute chat' : 'Mute chat', icon: BellOff, action: () => void handleProfileMute(), disabled: !onToggleMute || profileActionBusy },
              { label: chatPinned ? 'Unpin chat' : 'Pin chat', icon: Pin, action: toggleChatPin },
              { label: 'Block user', icon: Ban, action: () => setBlockConfirmOpen(true), disabled: !onBlockUser || !otherUser },
              { label: 'Report user', icon: Flag, action: () => setReportUserOpen(true), disabled: !onSubmitUserReport || !otherUser },
              { label: 'Profile and details', icon: Info, action: () => setProfilePreviewOpen(true) },
            ].map(({ label, icon: Icon, action, disabled }) => <button key={label} type="button" role="menuitem" disabled={disabled} onClick={() => { setToolbarMenuOpen(false); action(); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-[#303039] hover:bg-black/5 disabled:opacity-40 dark:text-[#EEEEF3] dark:hover:bg-white/10"><Icon className="h-4 w-4" />{label}</button>)}
          </div>
        </>}
      </div>

      <VoiceCallChatBanner
        status={voiceCall.status}
        callerName={voiceCall.callerName}
        durationSec={voiceCall.durationSec}
        muted={voiceCall.muted}
        speakerMuted={voiceCall.speakerMuted}
        audioBlocked={voiceCall.audioBlocked}
        iceState={voiceCall.iceState}
        errorMsg={voiceCall.errorMsg}
        fullScreen
        partnerName={otherName}
        partnerUsername={otherUser?.username}
        partnerAvatar={otherAvatar}
        onAccept={() => void voiceCall.acceptCall()}
        onDecline={() => void voiceCall.declineCall()}
        onToggleMute={voiceCall.toggleMute}
        onToggleSpeaker={voiceCall.toggleSpeaker}
        onTapAudio={() => void voiceCall.playRemoteAudio()}
        onEnd={() => void voiceCall.endCall()}
      />

      {pinnedMessages.length > 0 && (() => {
        const latestPinned = pinnedMessages[pinnedMessages.length - 1];
        const latestDisplay = formatReplyDisplay({
          id: latestPinned.id,
          text: latestPinned.text,
          senderId: latestPinned.senderId,
        });
        return (
          <div className="rc-pinned-banner shrink-0 border-b border-[#E5E5EB] dark:border-[#2B2B35] bg-[#FFF8F0] dark:bg-[#211B19]">
            <button type="button" onClick={() => setShowPinnedMessages((value) => !value)} className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[11px] text-[#6C5135] dark:text-[#F2C992] cursor-pointer">
              <span aria-hidden="true">📌</span>
              <span className="font-semibold shrink-0">Pinned · {pinnedMessages.length}</span>
              <span className="rc-pinned-text min-w-0 flex-1 truncate text-[#2B2622] dark:text-[#F5EDE4] font-medium">
                {latestDisplay.text || 'Pinned message'}
              </span>
            </button>
            {showPinnedMessages && <div className="max-h-36 overflow-y-auto border-t border-[#E5D9CB] dark:border-[#3B3029]">
              {pinnedMessages.map((message) => {
                const pinDisplay = formatReplyDisplay({
                  id: message.id,
                  text: message.text,
                  senderId: message.senderId,
                });
                return (
                  <div key={message.id} className="flex items-center gap-2 px-3 py-1.5 text-xs">
                    <button type="button" onClick={() => { handleScrollToMessage(message.id); setShowPinnedMessages(false); }} className="min-w-0 flex-1 truncate text-left text-[#2B2622] dark:text-[#F5EDE4] cursor-pointer">
                      {pinDisplay.text || 'Pinned message'}
                    </button>
                    <button type="button" onClick={() => handleTogglePin(message)} className="text-[#E43136] font-semibold shrink-0 cursor-pointer">Unpin</button>
                  </div>
                );
              })}
            </div>}
          </div>
        );
      })()}

      {/* Main Body (Messages + Context Drawer) */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative" style={getWallpaperStyle()}>
        {/* Messages Scroll Area */}
        <div
          ref={messagesContainerRef}
          onScroll={handleMessagesScroll}
          className="flex-1 min-w-0 min-h-0 overflow-y-auto overscroll-contain px-3 py-3 sm:px-4 sm:py-4 flex flex-col"
        >
          {/* Messages Stream */}
          <div className="mt-auto w-full space-y-1.5">
            {hasMoreMessages && onLoadOlderMessages && messages.length > 0 && (
              <div className="flex justify-center pb-2">
                <button
                  type="button"
                  onClick={onLoadOlderMessages}
                  className="rounded-full border border-black/10 dark:border-white/15 bg-white/80 dark:bg-[#1B1B24]/80 backdrop-blur-md px-3.5 py-1 text-[11px] font-semibold text-[#555560] dark:text-[#C4C4CE] hover:border-[#E43136] hover:text-[#E43136] transition-colors cursor-pointer"
                >
                  Load older messages
                </button>
              </div>
            )}
            {messages.length === 0 ? (
              <div className="text-center py-16 text-xs text-[#8E8E98]">
                <p className="font-semibold text-sm text-[#202020] dark:text-[#E2E2E8] mb-1">
                  Say hello to {otherName}!
                </p>
                <p>Start a discussion or share books using 6-digit RedCodes.</p>
              </div>
            ) : (
              messages.map((msg, index) => {
                const currentDay = new Date(msg.createdAt).toDateString();
                const previousDay = index > 0 ? new Date(messages[index - 1].createdAt).toDateString() : '';
                if (
                  msg.messageType === 'system' ||
                  /^(📞|🎨|📌|📏)\s/.test(msg.text || '')
                ) {
                  const actor = msg.senderId === currentUserId ? 'You' : otherName;
                  const eventLabel: Record<string, string> = {
                    wallpaper_changed: 'changed the shared chat wallpaper',
                    bubble_color_changed: 'updated their personal message colors',
                    message_pinned: 'pinned a message',
                    message_unpinned: 'removed a message from pins',
                  };
                  const pinnedTarget = msg.systemTargetId ? messages.find((item) => item.id === msg.systemTargetId) : undefined;
                  const isRawTimeline = /^(📞|🎨|📌|📏)\s/.test(msg.text || '');
                  const liveActorName = msg.senderId === currentUserId ? myDisplayName : (otherUser?.displayName || otherName);
                  const formatLiveSystemText = (raw: string) => {
                    const m = raw.match(/^(📞|🎨|📌|📏)\s+.+?\s+(started a voice call|changed the chat theme|pinned a message|unpinned a message|updated chat size)([\s\S]*)$/);
                    if (m) return `${m[1]} ${liveActorName} ${m[2]}${m[3]}`;
                    return raw;
                  };
                  return <React.Fragment key={msg.id}>
                    {currentDay !== previousDay && <div className="flex justify-center py-3"><span className="rounded-full bg-black/5 dark:bg-white/10 px-3 py-1 text-[10px] font-medium text-[#777780] dark:text-[#B8B8C1]">{formatDayLabel(msg.createdAt)}</span></div>}
                    <div className="flex justify-center py-1 pointer-events-none select-none">
                      <span className="inline-flex max-w-[92%] flex-wrap items-center justify-center gap-x-1.5 rounded-full bg-black/15 dark:bg-white/10 backdrop-blur-md px-3 py-1 text-[10px] text-[#4E4E59] dark:text-white/75 text-center">
                        <span>{isRawTimeline ? formatLiveSystemText(msg.text) : `${actor} ${eventLabel[msg.systemEvent || ''] || msg.text}`}{pinnedTarget ? `: “${pinnedTarget.text.slice(0, 72)}”` : ''}</span>
                        <time className="whitespace-nowrap text-[9px] opacity-70" dateTime={msg.createdAt}>{new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(msg.createdAt))}</time>
                      </span>
                    </div>
                  </React.Fragment>;
                }
                return <React.Fragment key={msg.id}>
                {currentDay !== previousDay && <div className="flex justify-center py-3"><span className="rounded-full bg-black/5 dark:bg-white/10 px-3 py-1 text-[10px] font-medium text-[#777780] dark:text-[#B8B8C1]">{formatDayLabel(msg.createdAt)}</span></div>}
                <MessageBubble
                  message={msg}
                  isOwn={msg.senderId === currentUserId}
                  currentUserId={currentUserId}
                  senderProfile={msg.senderId === currentUserId ? undefined : otherUser}
                  otherUser={otherUser}
                  allUsers={allUsers}
                  allBooks={allBooks}
                  textScale={chatTextScale}
                  density={bubbleDensity}
                  onInviteToRead={onInviteToRead}
                  onReply={(targetMsg) => {
                    setReplyingTo(
                      buildReplyPreview(
                        targetMsg,
                        targetMsg.senderId === currentUserId ? 'You' : otherName
                      )
                    );
                  }}
                  onForward={(targetMsg) => {
                    setSelectedMessageForForward(targetMsg);
                    setForwardModalOpen(true);
                  }}
                  onReact={onReactToMessage}
                  bubbleColors={bubbleColors}
                  onEdit={onEditMessage}
                  onUnsend={onUnsendMessage}
                  onDeleteForMe={onDeleteForMeMessage}
                  onReport={(targetMsg) => {
                    setSelectedMessageForReport(targetMsg);
                    setReportModalOpen(true);
                  }}
                  onScrollToMessage={handleScrollToMessage}
                  onTogglePin={handleTogglePin}
                  isPinned={pinnedMessageIds.includes(msg.id)}
                />
                </React.Fragment>;
              })
            )}
            <div ref={messagesEndRef} />
            {otherIsTyping && (
              <div className="flex items-end justify-start px-1 pt-1">
                <div className="inline-flex items-center gap-1 rounded-2xl rounded-bl-xs border border-[#E5E5EB] bg-white px-3.5 py-2.5 shadow-2xs dark:border-[#2C2C3A] dark:bg-[#1E1E28]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#777780] dark:bg-[#A4A4AE] animate-bounce" />
                  <span className="h-1.5 w-1.5 rounded-full bg-[#777780] dark:bg-[#A4A4AE] animate-bounce [animation-delay:140ms]" />
                  <span className="h-1.5 w-1.5 rounded-full bg-[#777780] dark:bg-[#A4A4AE] animate-bounce [animation-delay:280ms]" />
                </div>
              </div>
            )}
            {(() => {
              const lastVisible = [...messages]
                .reverse()
                .find((m) => m.messageType !== 'system');
              if (!lastVisible || lastVisible.senderId !== currentUserId) return null;
              const lastCreatedMs = Date.parse(lastVisible.createdAt || '') || 0;
              const hasSeen =
                lastVisible.status === 'read' ||
                (partnerChatPresence.lastSeenAt > 0 && partnerChatPresence.lastSeenAt >= lastCreatedMs);

              const formatSeenAgo = (ms: number): string => {
                const diffSec = Math.max(1, Math.floor((Date.now() - ms) / 1000));
                if (diffSec < 60) return 'Seen just now';
                const mins = Math.floor(diffSec / 60);
                if (mins < 60) return `Seen ${mins}m ago`;
                const hrs = Math.floor(mins / 60);
                if (hrs < 24) return `Seen ${hrs} ${hrs === 1 ? 'hour' : 'hours'} ago`;
                const days = Math.floor(hrs / 24);
                return `Seen ${days} ${days === 1 ? 'day' : 'days'} ago`;
              };

              if (eyesVisible) {
                return (
                  <div className="flex items-center justify-start overflow-hidden px-1 pt-1">
                    <span
                      className={`inline-flex items-center text-xl sm:text-2xl leading-none select-none ${
                        eyesExiting ? 'rc-eyes-exit' : 'rc-eyes-watch'
                      }`}
                      title={`${otherName} is viewing this chat`}
                    >
                      👀
                    </span>
                  </div>
                );
              }

              if (hasSeen && partnerChatPresence.lastSeenAt > 0) {
                return (
                  <div className="flex items-center justify-start px-1 pt-0.5">
                    <span className="text-[10px] font-medium text-[#777780] dark:text-[#9E9EA8]">
                      {formatSeenAgo(partnerChatPresence.lastSeenAt)}
                    </span>
                  </div>
                );
              }

              return null;
            })()}
          </div>
        </div>

        {newMessagesCount > 0 && (
          <button
            type="button"
            onClick={() => {
              shouldFollowLatestRef.current = true;
              setNewMessagesCount(0);
              scrollToBottom('smooth');
            }}
            className="absolute bottom-3 right-4 z-20 inline-flex items-center gap-1.5 rounded-full bg-white dark:bg-[#24242D] px-3 py-2 text-xs font-semibold text-[#E43136] shadow-lg border border-[#E43136]/20 hover:bg-[#FFF3F4] dark:hover:bg-[#32191C] transition-colors"
            aria-label={`Jump to ${newMessagesCount} new ${newMessagesCount === 1 ? 'message' : 'messages'}`}
          >
            <ArrowDown className="w-3.5 h-3.5" />
            {newMessagesCount} new {newMessagesCount === 1 ? 'message' : 'messages'}
          </button>
        )}

        {otherUser && (
          <ChatContactDetails
            isOpen={contactDetailsOpen}
            onClose={() => setContactDetailsOpen(false)}
            user={profileUser || otherUser}
            allUsers={allUsers}
            follows={follows}
            friendships={friendships}
            books={allBooks}
            chatId={chat.id}
            messages={messages}
            currentUserId={currentUserId}
            nickname={partnerNickname || ''}
            otherNickname={otherNickname}
            presenceText={otherIsTyping ? 'Typing…' : presenceStatus.text}
            onEditNickname={() => {
              setContactDetailsOpen(false);
              onEditNickname?.();
            }}
            onBlockUser={async () => {
              if (!onBlockUser) throw new Error('Blocking is unavailable right now.');
              await onBlockUser(otherUser);
            }}
            isMuted={Boolean(chat.mutedBy?.includes(currentUserId))}
            onToggleMute={async () => {
              if (!onToggleMute) throw new Error('Mute settings are unavailable right now.');
              await onToggleMute();
            }}
            onChangeTheme={() => {
              setContactDetailsOpen(false);
              setWallpaperModalOpen(true);
            }}
            onSubmitUserReport={async (reason, details, targetId) => {
              if (!onSubmitUserReport) throw new Error('Reporting is unavailable right now.');
              await onSubmitUserReport(reason, details, targetId);
            }}
            onDeleteChat={() => {
              setContactDetailsOpen(false);
              onDeleteChat?.();
            }}
          />
        )}
        {profilePreviewOpen && otherUser && (
          <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/55 p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) { setProfilePreviewOpen(false); setProfileSearchOpen(false); setProfileActionError(''); } }}>
            <section role="dialog" aria-modal="true" aria-label={`${otherName}'s chat profile`} className="relative max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-[#E5E5EB] bg-white px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3 text-[#202020] shadow-2xl dark:border-[#30303A] dark:bg-[#16161D] dark:text-white sm:rounded-3xl sm:px-6 sm:pb-6 sm:pt-5">
              <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[#D5D5DC] dark:bg-[#44444D] sm:hidden" />
              <button type="button" onClick={() => { setProfilePreviewOpen(false); setProfileSearchOpen(false); setProfileActionError(''); }} aria-label="Close chat profile" className="absolute right-3 top-3 rounded-full p-2 text-[#777780] hover:bg-black/5 dark:hover:bg-white/10"><X className="h-4 w-4" /></button>

              <div className="flex flex-col items-center border-b border-[#ECECF0] pb-5 pt-1 text-center dark:border-[#2B2B33]">
                <div className="mb-3"><UserAvatar user={{ ...otherUser, displayName: otherName, photoURL: otherAvatar, isOnline: presenceStatus.isOnline }} size="xl" showPresence /></div>
                <h3 className="max-w-full truncate text-lg font-bold">{otherName}</h3>
                {otherUser.username && <p className="mt-0.5 text-xs text-[#777780] dark:text-[#A4A4AE]">@{otherUser.username}</p>}
                {otherUser.showOnlineStatus !== false && presenceStatus.text && (
                  <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-[#777780] dark:text-[#A4A4AE]" aria-live="polite">
                    <span className={`h-2 w-2 rounded-full ${presenceStatus.isOnline ? 'bg-emerald-500' : 'bg-[#A4A4AE]'}`} />
                    {presenceStatus.text}
                  </p>
                )}
                <Link to={`/profile/${otherUser.uid}`} onClick={() => setProfilePreviewOpen(false)} className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-[#E43136] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#C92D33] sm:w-auto sm:min-w-40">View profile</Link>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-4 sm:grid-cols-4">
                <button type="button" onClick={() => void handleProfileMute()} disabled={!onToggleMute || profileActionBusy} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#E5E5EB] bg-white px-3 py-2 text-xs font-semibold transition hover:border-[#E43136]/50 hover:text-[#E43136] disabled:opacity-50 dark:border-[#30303A] dark:bg-[#1C1C23]">
                  {chat.mutedBy?.includes(currentUserId) ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
                  {profileActionBusy ? 'Saving…' : chat.mutedBy?.includes(currentUserId) ? 'Unmute' : 'Mute'}
                </button>
                <button type="button" onClick={() => { setProfilePreviewOpen(false); setContactDetailsOpen(true); }} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#E5E5EB] bg-white px-3 py-2 text-xs font-semibold transition hover:border-[#E43136]/50 hover:text-[#E43136] dark:border-[#30303A] dark:bg-[#1C1C23]">
                  <Images className="h-4 w-4" /> Shared media
                </button>
                <button type="button" onClick={() => setProfileSearchOpen((open) => !open)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#E5E5EB] bg-white px-3 py-2 text-xs font-semibold transition hover:border-[#E43136]/50 hover:text-[#E43136] dark:border-[#30303A] dark:bg-[#1C1C23]">
                  <Search className="h-4 w-4" /> Search chat
                </button>
                <button type="button" disabled={!onEditNickname} onClick={() => { setProfilePreviewOpen(false); onEditNickname?.(); }} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#E5E5EB] bg-white px-3 py-2 text-xs font-semibold transition hover:border-[#E43136]/50 hover:text-[#E43136] disabled:opacity-50 dark:border-[#30303A] dark:bg-[#1C1C23]">
                  <Edit3 className="h-4 w-4" /> Nickname
                </button>
              </div>

              {profileActionError && <p role="alert" className="mt-3 text-center text-xs text-red-600">{profileActionError}</p>}

              {profileSearchOpen && (
                <div className="mt-4 rounded-2xl border border-[#E5E5EB] p-3 dark:border-[#30303A]">
                  <label htmlFor="chat-profile-search" className="mb-2 block text-xs font-semibold">Search messages</label>
                  <input id="chat-profile-search" type="search" value={profileSearchQuery} onChange={(event) => setProfileSearchQuery(event.target.value)} placeholder="Type a word or phrase…" className="h-11 w-full rounded-xl border border-[#E5E5EB] bg-[#FAFAFB] px-3 text-sm outline-none focus:border-[#E43136] dark:border-[#30303A] dark:bg-[#1C1C23]" />
                  {profileSearchQuery.trim() && <div className="mt-2 max-h-48 space-y-1 overflow-y-auto">
                    {profileSearchResults.length ? profileSearchResults.map((match) => (
                      <button key={match.id} type="button" onClick={() => { setProfilePreviewOpen(false); setProfileSearchOpen(false); handleScrollToMessage(match.id); }} className="block w-full rounded-xl px-3 py-2 text-left text-xs transition hover:bg-[#F4F4F6] dark:hover:bg-[#24242C]">
                        <span className="mb-0.5 block text-[10px] text-[#8A8A93]">{match.senderId === currentUserId ? 'You' : otherName} · {new Date(match.createdAt).toLocaleString()}</span>
                        <span className="line-clamp-2">{match.text}</span>
                      </button>
                    )) : <p className="px-2 py-3 text-center text-xs text-[#777780]">No matching messages in this chat.</p>}
                  </div>}
                </div>
              )}

              <button type="button" onClick={() => { setProfilePreviewOpen(false); setContactDetailsOpen(true); }} className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#E5E5EB] px-3 py-2 text-xs font-semibold text-[#777780] transition hover:border-amber-500 hover:text-amber-700 dark:border-[#30303A] dark:text-[#A4A4AE] dark:hover:text-amber-300">
                <ShieldAlert className="h-4 w-4" /> More chat options · Report or block
              </button>
            </section>
          </div>
        )}
      </div>

      {/* Permission Check Banner & Fixed Message Composer */}
      {!isFriend ? (
        <div className="p-4 bg-[#FFF5F5] dark:bg-[#1F1214] border-t border-[#E43136]/30 text-center">
          <div className="flex items-center justify-center gap-2 text-xs font-semibold text-[#E43136] mb-1.5">
            <Lock className="w-4 h-4" />
            <span>Private Messaging is Restricted to Accepted Friends</span>
          </div>
          <p className="text-[11px] text-[#6E6E77] dark:text-[#9E9EA8] max-w-md mx-auto mb-3">
            To protect reader privacy, conversations require an accepted friendship.
          </p>

          {friendship?.status === 'pending' && friendship.receiverId === currentUserId ? (
            <button
              onClick={() => onAcceptFriendRequest(friendship.id)}
              className="px-4 py-1.5 rounded-xl text-xs font-semibold text-white bg-[#E43136] hover:bg-[#D92D32] transition-colors shadow-xs cursor-pointer"
            >
              Accept Friend Request
            </button>
          ) : friendship?.status === 'pending' && friendship.requesterId === currentUserId ? (
            <div className="flex flex-col items-center gap-2" role="status" aria-live="polite">
              <span className="text-xs font-medium text-[#6E6E77] dark:text-[#9E9EA8]">
                Friend request sent. Waiting for {otherName} to accept.
              </span>
            </div>
          ) : otherUser ? (
            <button
              onClick={() => onSendFriendRequest(otherUser)}
              className="px-4 py-1.5 rounded-xl text-xs font-semibold text-white bg-[#E43136] hover:bg-[#D92D32] transition-colors shadow-xs cursor-pointer inline-flex items-center gap-1.5"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Send Friend Request to Chat</span>
            </button>
          ) : null}
        </div>
      ) : (
        <ChatComposer
          chatId={chat.id}
          onSendMessage={onSendMessage}
          onTypingChange={handleTypingChange}
          replyingTo={replyingTo}
          onCancelReply={() => setReplyingTo(null)}
          onDropReply={setReplyingTo}
          allBooks={allBooks}
          textScale={chatTextScale}
          themeAccent={bubbleColors.outgoing}
        />
      )}

      {/* Modals */}
      <ChatSizeModal
        isOpen={sizeModalOpen}
        onClose={() => setSizeModalOpen(false)}
        textScale={chatTextScale}
        density={bubbleDensity}
        onUpdateTextScale={handleUpdateTextScale}
        onUpdateDensity={handleUpdateDensity}
        onReset={handleResetSize}
        onApplyScope={(scope) => {
          if (scope === 'all') {
            void onSendMessage(`📏 ${myDisplayName} updated chat size (${chatTextScale}px · ${bubbleDensity})`).catch(() => {});
          }
        }}
      />

      <ChatWallpaperModal
        isOpen={wallpaperModalOpen}
        onClose={() => setWallpaperModalOpen(false)}
        currentWallpaper={wallpaper}
        currentBubbleColors={bubbleColors}
        onSelectTheme={handleSelectTheme}
      />

      <ForwardModal
        isOpen={forwardModalOpen}
        onClose={() => {
          setForwardModalOpen(false);
          setSelectedMessageForForward(null);
        }}
        messageText={selectedMessageForForward?.text || 'Book Attachment'}
        friends={allFriends}
        onForward={async (recipientUids) => {
          if (!selectedMessageForForward) return;
          await onForwardMessage(selectedMessageForForward.text, recipientUids);
        }}
      />

      <ReportModal
        isOpen={reportUserOpen}
        onClose={() => setReportUserOpen(false)}
        targetType="user"
        targetId={otherUser?.uid || ''}
        targetTitle={otherName}
        onSubmitReport={async (reason, details) => {
          if (!otherUser || !onSubmitUserReport) throw new Error('Reporting is unavailable.');
          await onSubmitUserReport(reason, details, otherUser.uid);
        }}
      />
      {blockConfirmOpen && otherUser && <div className="fixed inset-0 z-[70] grid place-items-center bg-black/55 p-4" onClick={() => setBlockConfirmOpen(false)}>
        <section role="dialog" aria-modal="true" aria-label="Confirm block" className="w-full max-w-sm rounded-2xl bg-white p-5 text-[#202020] shadow-xl dark:bg-[#1B1B23] dark:text-white" onClick={(event) => event.stopPropagation()}>
          <h3 className="text-lg font-semibold">Block {otherName}?</h3>
          <p className="mt-2 text-sm text-[#777780] dark:text-[#A4A4AE]">They will be blocked from interacting with you.</p>
          {profileActionError && <p role="alert" className="mt-2 text-sm text-red-500">{profileActionError}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setBlockConfirmOpen(false)} className="rounded-xl px-4 py-2 text-sm">Cancel</button>
            <button type="button" disabled={profileActionBusy} onClick={async () => {
              if (!onBlockUser) return;
              setProfileActionBusy(true); setProfileActionError('');
              try { await onBlockUser(otherUser); setBlockConfirmOpen(false); }
              catch (error) { setProfileActionError(error instanceof Error ? error.message : 'Could not block user.'); }
              finally { setProfileActionBusy(false); }
            }} className="rounded-xl bg-[#E43136] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Block</button>
          </div>
        </section>
      </div>}

      <ReportModal
        isOpen={reportModalOpen}
        onClose={() => {
          setReportModalOpen(false);
          setSelectedMessageForReport(null);
        }}
        targetType="message"
        targetId={selectedMessageForReport?.id || ''}
        targetTitle={`Message from ${otherName}`}
        onSubmitReport={async (reason, details) => {
          if (!selectedMessageForReport) return;
          await onSubmitReport(reason, details, selectedMessageForReport.id);
        }}
      />
    </div>
  );
};
