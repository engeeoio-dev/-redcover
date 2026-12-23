import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  MessageSquare,
  BookMarked,
  Users,
  History,
  Send,
  Trash2,
  Check,
  X,
  Ban,
  BookOpen,
  UserPlus,
  Search,
  Plus,
  ArrowLeft,
  MoreVertical,
  Smile,
  Paperclip,
  Image as ImageIcon,
  FileText,
  CheckCheck,
  Clock,
  AlertCircle,
  RotateCcw,
  ExternalLink,
  Bookmark,
  Lock,
  Globe,
  UserCheck,
  UserMinus,
  Flag,
  ChevronRight,
  Loader2,
  Copy,
  Edit3,
  Sparkles,
  UsersRound,
  Library,
  Clock3,
} from 'lucide-react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  updateDoc,
  deleteDoc,
} from 'firebase/firestore';
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage } from '../services/firebase/firebaseConfig';
import { toIsoString } from '../services/firebase/storageService';
import { markRtdbMessagesRead } from '../services/firebase/rtdbChatService';
import { useRedcover } from '../contexts/RedcoverContext';
import { Book, Chapter, Chat, ChatMessage, Friendship, getBookReaderPath, GroupMessage, UserProfile } from '../models/types';
import { BookCover, EmptyState, UserAvatar } from '../components/common/UIPrimitives';
import { ChatView } from '../components/chat/ChatView';
import { ChatActivityCard } from '../components/chat/ChatActivityCard';
import { ChatCardCustomizerModal } from '../components/chat/ChatCardCustomizerModal';
import { parseChatCardStyle } from '../components/chat/chatCardStyles';
import { readChatPins, readMuteTimes, saveMuteTime, toggleChatPin } from '../components/chat/chatCardPreferences';

import { ConversationList } from '../components/chat/ConversationList';
import { SocialHubTab } from '../components/social/SocialHubTab';
import { MomentsBar } from '../components/social/MomentsBar';
import { MomentViewerModal } from '../components/social/MomentViewerModal';
import { GroupChatView } from '../components/groups/GroupChatView';
import { CreateGroupModal } from '../components/groups/CreateGroupModal';
import { SharedReadingSessionView } from '../components/reading/SharedReadingSessionView';
import { TogetherServersView } from '../components/together/TogetherServersView';
import { TOGETHER_SERVERS_ENABLED } from '../config/featureFlags';

interface ParsedAttachment {
  type: 'image' | 'file' | 'book' | 'moment';
  label: string;
  url: string;
  extra?: string;
  caption: string;
  momentText?: string;
}

function parseMessageContent(rawText: string): {
  attachment: ParsedAttachment | null;
  cleanText: string;
} {
  const trimmed = (rawText || '').trim();
  const match = trimmed.match(/^\[attachment:(image|file|book|moment):([^\]]+)\]\s*([\s\S]*)$/i);
  if (!match) {
    return { attachment: null, cleanText: rawText };
  }
  const type = match[1].toLowerCase() as 'image' | 'file' | 'book' | 'moment';
  const payload = match[2];
  const caption = (match[3] || '').trim();

  if (type === 'book') {
    const [bookId = '', bookTitle = 'Book', bookCover = ''] = payload.split('|');
    return {
      attachment: {
        type: 'book',
        label: bookTitle,
        url: bookId,
        extra: bookCover,
        caption,
      },
      cleanText: caption,
    };
  }

  if (type === 'moment') {
    const [momentId = '', , authorName = 'Moment', cover = '', ...textParts] = payload.split('|');
    return {
      attachment: {
        type: 'moment',
        label: authorName,
        url: momentId,
        extra: cover,
        caption,
        momentText: textParts.join('|'),
      },
      cleanText: caption,
    };
  }

  const pipeIdx = payload.indexOf('|');
  const fileName = pipeIdx >= 0 ? payload.slice(0, pipeIdx) : 'Attachment';
  const downloadUrl = pipeIdx >= 0 ? payload.slice(pipeIdx + 1) : payload;
  return {
    attachment: {
      type,
      label: fileName,
      url: downloadUrl,
      caption,
    },
    cleanText: caption,
  };
}

function formatConversationPreview(lastMessage: string): string {
  if (!lastMessage) return 'No messages yet';
  const { attachment, cleanText } = parseMessageContent(lastMessage);
  if (attachment) {
    if (attachment.type === 'image') return cleanText ? `📷 ${cleanText}` : '📷 Photo';
    if (attachment.type === 'file') return cleanText ? `📎 ${cleanText}` : `📎 ${attachment.label}`;
    if (attachment.type === 'book') return `📚 ${attachment.label}`;
    if (attachment.type === 'moment') return cleanText ? `✨ ${cleanText}` : '✨ Replied to a moment';
  }
  return lastMessage;
}

function formatRelativeChatTime(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return 'Now';
  if (diffMins < 60) return `${diffMins}m`;
  const isSameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();
  if (isSameDay) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear();
  if (isYesterday) return 'Yesterday';
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatDateSeparator(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Recent';
  const now = new Date();
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();
  if (isToday) return 'Today';

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear();
  if (isYesterday) return 'Yesterday';

  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });
}

const QUICK_EMOJIS = [
  '😊',
  '📚',
  '🔥',
  '❤️',
  '👏',
  '✨',
  '🙌',
  '🤔',
  '🎉',
  '💡',
  '☕',
  '🌟',
  '👍',
  '😍',
  '🤩',
  '💬',
];

interface ViewedBookRecord {
  bookId: string;
  viewedAt: string;
}

export const HubPage: React.FC = () => {
  const { firebaseUser, currentUser } = useRedcover();

  if (!firebaseUser || !currentUser) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <EmptyState
          title="Sign In to Use Hub"
          description="Message readers, manage your books, and view your reading activity."
          actionLabel="Sign In"
          actionTo="/auth"
        />
      </div>
    );
  }

  return <AuthenticatedHubPage firebaseUser={firebaseUser} currentUser={currentUser} />;
};

const AuthenticatedHubPage: React.FC<{
  firebaseUser: NonNullable<ReturnType<typeof useRedcover>['firebaseUser']>;
  currentUser: UserProfile;
}> = ({ firebaseUser, currentUser }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    isAdmin,
    books,
    users,
    reviews,
    readingProgress,
    savedBooks,
    follows,
    friendships,
    chats,
    groups,
    groupInvitations,
    readingSessions,
    readingInvitations,
    addToast,
    toggleSaveBook,
    deleteBook,
    updateUserProfile,
    toggleFollowUser,
    sendFriendRequest,
    updateFriendshipStatus,
    cancelFriendRequest,
    removeFriendship,
    blockUser,
    startOrGetChat,
    clearChatUnreadCount,
    deleteChat,
    setChatNickname,
    setChatMuted,
    sendChatMessage,
    reactToChatMessage,
    editChatMessage,
    unsendChatMessage,
    deleteMessageForMe,
    submitReport,
    acceptedFriends,
    createGroup,
    inviteUserToGroup,
    acceptGroupInvitation,
    declineGroupInvitation,
    leaveGroup,
    removeGroupMember,
    sendGroupMessage,
    reactToGroupMessage,
    forwardChatMessage,
    inviteToReadTogether,
    moments,
    savedMoments,
    removeSavedMoment,
    toggleMomentHighlight,
  } = useRedcover();

  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get('groupId')
  );
  const [groupInviteBusyId, setGroupInviteBusyId] = useState<string | null>(null);
  const [showCreateGroupModal, setShowCreateGroupModal] = useState<boolean>(false);
  const [showSavedMoments, setShowSavedMoments] = useState<boolean>(false);
  const [selectedSavedMomentId, setSelectedSavedMomentId] = useState<string | null>(null);
  const selectedSavedMoment = useMemo(
    () => savedMoments.find((moment) => moment.id === selectedSavedMomentId) || null,
    [savedMoments, selectedSavedMomentId]
  );

  const myGroups = useMemo(() => {
    if (!currentUser) return [];
    return groups.filter(
      (g) => g.creatorId === currentUser.uid || g.members?.includes(currentUser.uid)
    );
  }, [groups, currentUser]);

  const activeGroup = useMemo(
    () => myGroups.find((g) => g.id === selectedGroupId) || (myGroups.length > 0 ? myGroups[0] : null),
    [myGroups, selectedGroupId]
  );

  const activeReadingSession = useMemo(() => {
    const sessionId = searchParams.get('sessionId');
    if (sessionId) return readingSessions.find((s) => s.id === sessionId) || null;
    return readingSessions.find((s) => s.status === 'active') || null;
  }, [readingSessions, searchParams]);

  const [groupMessages, setGroupMessages] = useState<GroupMessage[]>([]);
  useEffect(() => {
    if (!activeGroup) {
      setGroupMessages([]);
      return;
    }
    const q = query(collection(db, 'groups', activeGroup.id, 'messages'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: GroupMessage[] = snap.docs
          .map((d) => ({
            id: d.id,
            groupId: activeGroup.id,
            senderId: String(d.data().senderId || ''),
            senderName: String(d.data().senderName || 'Reader'),
            senderAvatar: String(d.data().senderAvatar || ''),
            text: String(d.data().text || ''),
            reactions: d.data().reactions || {},
            replyTo: d.data().replyTo,
            attachmentType: d.data().attachmentType,
            bookAttachment: d.data().bookAttachment,
            roomAttachment: d.data().roomAttachment,
            isForwarded: Boolean(d.data().isForwarded),
            forwardedFrom: d.data().forwardedFrom,
            createdAt: toIsoString(d.data().createdAt),
          }))
          .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
        setGroupMessages(list);
      },
      () => setGroupMessages([])
    );
    return () => unsub();
  }, [activeGroup?.id]);

  const [sessionChapters, setSessionChapters] = useState<Chapter[]>([]);
  useEffect(() => {
    if (!activeReadingSession) {
      setSessionChapters([]);
      return;
    }
    const unsub = onSnapshot(
      collection(db, 'books', activeReadingSession.bookId, 'chapters'),
      (snap) => {
        const list: Chapter[] = snap.docs
          .map((d) => ({
            id: d.id,
            bookId: activeReadingSession.bookId,
            authorId: String(d.data().authorId || ''),
            bookStatus: (d.data().bookStatus || 'published') as any,
            chapterNumber: Number(d.data().chapterNumber || d.data().order || 1),
            title: String(d.data().title || `Chapter ${d.data().chapterNumber || d.data().order || 1}`),
            content: String(d.data().content || ''),
            createdAt: toIsoString(d.data().createdAt),
            updatedAt: toIsoString(d.data().updatedAt || d.data().createdAt),
          }))
          .sort((a, b) => a.chapterNumber - b.chapterNumber);
        setSessionChapters(list);
      },
      () => setSessionChapters([])
    );
    return () => unsub();
  }, [activeReadingSession?.bookId]);

  const activeHubSection = useMemo(() => {
    if (location.pathname.includes('/hub/chats') || location.pathname.includes('/hub/groups')) return 'chats';
    if (location.pathname.includes('/hub/for-you')) return 'for-you';
    if (TOGETHER_SERVERS_ENABLED && location.pathname.includes('/hub/servers')) return 'servers';
    if (location.pathname.includes('/hub/reading')) return 'reading';
    if (location.pathname.includes('/hub/books')) return 'books';
    if (location.pathname.includes('/hub/requests')) return 'requests';
    if (location.pathname.includes('/hub/blocked')) return 'blocked';
    if (location.pathname.includes('/hub/social')) return 'friends';
    if (location.pathname.includes('/hub/history')) return 'history';
    return 'chats';
  }, [location.pathname]);

  const chatActivityMode = location.pathname.includes('/hub/groups') ? 'groups' : 'direct';
  const [discoverySearch, setDiscoverySearch] = useState('');
  const [discoverySeed] = useState(() => Math.random());
  const discoveryUsers = useMemo(() => {
    const q = discoverySearch.trim().replace(/^@/, '').toLowerCase();
    return users.filter((user) => user.uid !== currentUser.uid && (!q || `${user.username} ${user.displayName}`.toLowerCase().includes(q)))
      .map((user) => ({ user, rank: Math.sin([...user.uid].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1000003, 7) + discoverySeed * 10000) }))
      .sort((a, b) => a.rank - b.rank).slice(0, 30).map(({ user }) => user);
  }, [users, currentUser.uid, discoverySearch, discoverySeed]);

  // Sub-navigation states
  const [booksSubTab, setBooksSubTab] = useState<
    'uploads' | 'saved' | 'reviewed' | 'drafts' | 'published'
  >('uploads');
  const [booksSearchQuery, setBooksSearchQuery] = useState('');

  const [socialSubTab, setSocialSubTab] = useState<
    'friends' | 'requests' | 'sent' | 'followers' | 'following' | 'blocked'
  >('friends');
  const [socialSearchQuery, setSocialSearchQuery] = useState('');

  const [historySubTab, setHistorySubTab] = useState<
    'recently_read' | 'recently_viewed' | 'reading_activity'
  >('recently_read');
  const [historySearchQuery, setHistorySearchQuery] = useState('');

  // Direct Chats states
  const [selectedChatId, setSelectedChatId] = useState<string | null>(
    searchParams.get('chatId')
  );
  const chatPanelRef = useRef<HTMLDivElement | null>(null);
  const chatClosingRef = useRef(false);
  const chatAnimationRef = useRef<Animation | null>(null);
  const chatOpenOriginRef = useRef<DOMRect | null>(null);
  const chatPendingOriginRef = useRef<DOMRect | null>(null);
  const [mobileChatView, setMobileChatView] = useState<'list' | 'chat'>(
    searchParams.get('chatId') ? 'chat' : 'list'
  );
  const [chatFilter, setChatFilter] = useState<'all' | 'unread' | 'friends'>('all');
  const [friendSearchQuery, setFriendSearchQuery] = useState('');
  const [showChatCardCustomizer, setShowChatCardCustomizer] = useState(false);
  const [conversationSearch, setConversationSearch] = useState('');
  const [conversationSearchOpen, setConversationSearchOpen] = useState(false);
  const [chatPinRevision, setChatPinRevision] = useState(0);
  const [chatMuteTimes, setChatMuteTimes] = useState<Record<string, number>>(() => readMuteTimes(currentUser.uid));
  useEffect(() => {
    const refresh = () => setChatPinRevision((value) => value + 1);
    window.addEventListener('rc-pinned-chats-changed', refresh);
    window.addEventListener('storage', refresh);
    return () => { window.removeEventListener('rc-pinned-chats-changed', refresh); window.removeEventListener('storage', refresh); };
  }, []);
  const [visibleChatsCount, setVisibleChatsCount] = useState(25);

  // Active Chat Messages & Composer states
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [documentVisible, setDocumentVisible] = useState(
    typeof document === 'undefined' || document.visibilityState === 'visible'
  );
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [visibleMessagesCount, setVisibleMessagesCount] = useState(40);
  const [firstUnreadMessageId, setFirstUnreadMessageId] = useState<string | null>(null);
  const [messageInput, setMessageInput] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  const [failedMessageText, setFailedMessageText] = useState<string | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showBookShareModal, setShowBookShareModal] = useState(false);
  const [bookShareSearch, setBookShareSearch] = useState('');
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<{
    type: 'image' | 'file' | 'book';
    label: string;
    url: string;
    extra?: string;
  } | null>(null);
  const [showChatMoreMenu, setShowChatMoreMenu] = useState(false);
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);

  // Nickname & Delete Chat Modal states
  const [nicknameModal, setNicknameModal] = useState<{
    chatId: string;
    partnerUid: string;
    partnerName: string;
    currentNickname: string;
  } | null>(null);
  const [nicknameInput, setNicknameInput] = useState('');
  const [deleteConfirmChat, setDeleteConfirmChat] = useState<{
    chatId: string;
    partnerName: string;
  } | null>(null);
  const [activeCardMenuId, setActiveCardMenuId] = useState<string | null>(null);

  // New Chat Modal states
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [newChatSearchQuery, setNewChatSearchQuery] = useState('');
  const [startingChatWithUid, setStartingChatWithUid] = useState<string | null>(null);

  // Refs
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const handleVisibilityChange = () => {
      setDocumentVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  // Sync URL `chatId` param with selected chat
  useEffect(() => {
    const paramId = searchParams.get('chatId');
    if (paramId) {
      setSelectedChatId(paramId);
      setMobileChatView('chat');
    } else {
      // If URL does not have chatId, only revert on mobile if user explicitly cleared it
      setMobileChatView('list');
    }
  }, [searchParams]);

  // Set default chat for desktop/tablet dual-pane mode when conversations load
  useEffect(() => {
    if (!selectedChatId && chats.length > 0) {
      setSelectedChatId(chats[0].id);
    }
  }, [chats, selectedChatId]);

  const activeChat = useMemo(() => {
    if (!selectedChatId) return null;
    const directMatch = chats.find((c) => c.id === selectedChatId);
    if (directMatch) return directMatch;

    // Check participant match (e.g. if selectedChatId is chat_uidA_uidB or user id)
    const participantMatch = chats.find((c) => {
      if (selectedChatId.startsWith('chat_')) {
        return (
          selectedChatId.includes(c.participantA) &&
          selectedChatId.includes(c.participantB)
        );
      }
      return (
        c.participantA === selectedChatId || c.participantB === selectedChatId
      );
    });
    if (participantMatch) return participantMatch;

    // Synthetic fallback chat if selectedChatId is a deterministically formatted chat or user id
    if (currentUser && selectedChatId.startsWith('chat_')) {
      const parts = selectedChatId.replace('chat_', '').split('_');
      if (parts.length >= 2) {
        const partnerUid = parts[0] === currentUser.uid ? parts[1] : parts[0];
        const partnerUser = users.find((u) => u.uid === partnerUid);
        return {
          id: selectedChatId,
          participantA: currentUser.uid,
          participantB: partnerUid,
          participantAName: currentUser.displayName,
          participantBName: partnerUser?.displayName || 'Reader',
          participantAAvatar: currentUser.photoURL || '',
          participantBAvatar: partnerUser?.photoURL || '',
          lastMessage: 'Conversation started',
          lastSenderId: currentUser.uid,
          unreadCountA: 0,
          unreadCountB: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        } as Chat;
      }
    }
    return null;
  }, [chats, selectedChatId, currentUser, users]);

  // Reset pagination & popovers when switching conversations
  useEffect(() => {
    setVisibleMessagesCount(40);
    setFirstUnreadMessageId(null);
    setShowEmojiPicker(false);
    setShowAttachMenu(false);
    setShowChatMoreMenu(false);
  }, [activeChat?.id]);

  // Only clear unread and mark messages read while the conversation is actually visible.
  useEffect(() => {
    if (
      !firebaseUser ||
      !activeChat?.id ||
      activeHubSection !== 'chats' ||
      !documentVisible
    ) return;
    const isDesktop = window.matchMedia('(min-width: 768px)').matches;
    if (!isDesktop && mobileChatView !== 'chat') return;

    const unreadMessages = messages.filter(
      (message) => message.receiverId === firebaseUser.uid && message.status !== 'read'
    );
    if (unreadMessages.length > 0) {
      setMessages((prev) =>
        prev.map((message) =>
          message.receiverId === firebaseUser.uid && message.status !== 'read'
            ? { ...message, status: 'read' }
            : message
        )
      );
      Promise.all(
        unreadMessages.map((message) =>
          updateDoc(doc(db, 'chats', activeChat.id, 'messages', message.id), { status: 'read' })
        )
      ).catch((error) => console.warn('Firestore read receipt update notice:', error));
      void markRtdbMessagesRead(activeChat.id, firebaseUser.uid, unreadMessages);
    }

    const isA = activeChat.participantA === firebaseUser.uid;
    const unreadCount = isA ? activeChat.unreadCountA : activeChat.unreadCountB;
    if (unreadCount > 0) void clearChatUnreadCount(activeChat.id);
  }, [
    firebaseUser?.uid,
    activeChat,
    messages,
    activeHubSection,
    mobileChatView,
    documentVisible,
    clearChatUnreadCount,
  ]);

  // Authoritative real-time messages listener for the active chat
  useEffect(() => {
    if (!firebaseUser || !activeChat) {
      setMessages([]);
      setMessagesLoading(false);
      return;
    }

    const currentChatId = activeChat.id;
    const cacheKey = `rc_chat_msgs_${currentChatId}`;
    let cachedList: ChatMessage[] = [];
    try {
      const raw = localStorage.getItem(cacheKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          // Strictly isolate: only include messages that belong to this chat
          cachedList = parsed.filter(
            (m) => m.chatId === currentChatId && !m.id?.startsWith('msg_opt_')
          );
        }
      }
    } catch {}

    // Immediately isolate message state to this conversation
    setMessages(cachedList);
    setMessagesLoading(cachedList.length === 0);

    // Merge the Firestore messages with the local cache without flickering.
    const mergeIncomingMessages = (incomingList: ChatMessage[]) => {
      if (!incomingList || incomingList.length === 0) return;
      const validIncoming = incomingList.filter((m) => m.chatId === currentChatId);
      if (validIncoming.length === 0) return;

      setMessages((prev) => {
        const map = new Map<string, ChatMessage>();
        // Only keep messages belonging to this current chat
        for (const m of prev) {
          if (m.chatId === currentChatId) {
            map.set(m.id, m);
          }
        }
        for (const m of validIncoming) {
          const existing = map.get(m.id);
          if (existing) {
            map.set(m.id, {
              ...existing,
              ...m,
              reactions: m.reactions ?? existing.reactions,
              replyTo: m.replyTo || existing.replyTo,
              status: m.status !== 'sending' ? m.status : existing.status,
            });
          } else {
            map.set(m.id, m);
          }
        }
         const merged = Array.from(map.values()).sort(
          (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        );
        try {
           localStorage.setItem(cacheKey, JSON.stringify(merged.slice(-100)));
        } catch {}
         return merged.slice(-100);
      });
      setMessagesLoading(false);
    };

    // Keep list queries constrained to the signed-in participant so Firestore
    // security rules can authorize each query without treating rules as filters.
    const mapMessages = (snap: any): ChatMessage[] => snap.docs.map((d: any) => {
      const raw = d.data();
      return {
        id: d.id,
        chatId: String(raw.chatId || currentChatId),
        senderId: String(raw.senderId || ''),
        receiverId: String(raw.receiverId || ''),
        text: String(raw.text || ''),
        status: (raw.status as ChatMessage['status']) || 'sent',
        reactions: raw.reactions || {},
        replyTo: raw.replyTo,
        bookAttachment: raw.bookAttachment,
        redCode: raw.redCode,
        isForwarded: Boolean(raw.isForwarded),
        isEdited: Boolean(raw.isEdited),
        editedAt: raw.editedAt ? toIsoString(raw.editedAt) : undefined,
        isDeleted: Boolean(raw.isDeleted),
        isDeletedForEveryone: Boolean(raw.isDeletedForEveryone || raw.isDeleted),
        deletedAt: raw.deletedAt ? toIsoString(raw.deletedAt) : undefined,
        deletedForUsers: raw.deletedForUsers || [],
        createdAt: toIsoString(raw.createdAt),
      };
    });
    const handleMessageError = (err: unknown) => {
      console.warn('Firestore chat subscription notice for', currentChatId, err);
      setMessagesLoading(false);
    };
    const handleSentMessages = (snap: any) => {
      mergeIncomingMessages(mapMessages(snap));
      setMessagesLoading(false);
    };
    const handleReceivedMessages = (snap: any) => {
      const received = mapMessages(snap);
      mergeIncomingMessages(received);
      setMessagesLoading(false);
      const firstUnread = received.find((m) => m.status !== 'read');
      if (firstUnread) setFirstUnreadMessageId((prev) => prev || firstUnread.id);

    };

    const messagesRef = collection(db, 'chats', currentChatId, 'messages');
    const unsubSent = onSnapshot(
      query(messagesRef, where('senderId', '==', firebaseUser.uid), orderBy('createdAt', 'desc'), limit(100)),
      handleSentMessages,
      handleMessageError
    );
    const unsubReceived = onSnapshot(
      query(messagesRef, where('receiverId', '==', firebaseUser.uid), orderBy('createdAt', 'desc'), limit(100)),
      handleReceivedMessages,
      handleMessageError
    );

    return () => {
      unsubSent();
      unsubReceived();
      setMessages([]);
    };
  }, [firebaseUser?.uid, activeChat?.id]);

  // Auto-scroll to latest message when new messages arrive
  useEffect(() => {
    if (!messages.length) return;
    const timer = setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, 50);
    return () => clearTimeout(timer);
  }, [messages.length, activeChat?.id]);

  // Viewed books for History -> Recently Viewed
  const viewedBookRecords = useMemo<ViewedBookRecord[]>(() => {
    if (!firebaseUser) return [];
    try {
      const raw = localStorage.getItem(`rc_viewed_books_${firebaseUser.uid}`);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }, [firebaseUser, readingProgress.length, books.length]);

  if (!firebaseUser || !currentUser) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <EmptyState
          title="Sign In to Use Hub"
          description="Message readers, manage your books, and view your reading activity."
          actionLabel="Sign In"
          actionTo="/auth"
        />
      </div>
    );
  }

  // Relationship Sets
  const savedSet = new Set(savedBooks.map((s) => s.bookId));
  const followingIds = new Set(
    follows.filter((f) => f.followerId === currentUser.uid).map((f) => f.followingId)
  );
  const followerIds = new Set(
    follows.filter((f) => f.followingId === currentUser.uid).map((f) => f.followerId)
  );

  const acceptedFriendships = friendships.filter((f) => f.status === 'accepted');
  const friendUidSet = new Set(
    acceptedFriendships.map((f) =>
      f.requesterId === currentUser.uid ? f.receiverId : f.requesterId
    )
  );
  const incomingRequests = friendships.filter(
    (f) => f.status === 'pending' && f.receiverId === currentUser.uid
  );
  const sentRequests = friendships.filter(
    (f) => f.status === 'pending' && f.requesterId === currentUser.uid
  );
  const blockedRelationships = friendships.filter((f) => f.status === 'blocked');
  const blockedByMeSet = new Set(
    blockedRelationships
      .filter((f) => f.requesterId === currentUser.uid)
      .map((f) => f.receiverId)
  );
  const blockedMeSet = new Set(
    blockedRelationships
      .filter((f) => f.receiverId === currentUser.uid)
      .map((f) => f.requesterId)
  );

  const getChatPartner = (chat: Chat): {
    uid: string;
    displayName: string;
    nickname: string;
    otherNickname: string;
    originalName: string;
    username: string;
    photoURL: string;
    bio: string;
    isOnline: boolean;
    showOnlineStatus: boolean;
    userObj: UserProfile | null;
  } => {
    const isA = chat.participantA === currentUser.uid;
    const partnerId = isA ? chat.participantB : chat.participantA;
    const fallbackName = isA ? chat.participantBName : chat.participantAName;
    const fallbackAvatar = isA ? chat.participantBAvatar : chat.participantAAvatar;
    const foundUser = users.find((u) => u.uid === partnerId) || null;
    const baseDisplayName = foundUser?.displayName || fallbackName || 'Redcover Reader';
    const username =
      foundUser?.username ||
      baseDisplayName.toLowerCase().replace(/[^a-z0-9]/g, '') ||
      'reader';
    const photoURL = foundUser?.photoURL || fallbackAvatar || '';
    const bio = foundUser?.bio || '';
    const isOnline = Boolean(foundUser?.isOnline && foundUser.showOnlineStatus !== false);

    // Nickname support (per-user custom alias)
    const localNick = currentUser ? localStorage.getItem(`rc_nick_${currentUser.uid}_${partnerId}`) : null;
    const remoteNick = chat.nicknames?.[currentUser.uid];
    const nickname = (localNick || remoteNick || '').trim();
    const otherNickname = (chat.nicknames?.[partnerId] || '').trim();
    const effectiveDisplayName = nickname || baseDisplayName;

    return {
      uid: partnerId,
      displayName: effectiveDisplayName,
      nickname,
      otherNickname,
      originalName: baseDisplayName,
      username,
      photoURL,
      bio,
      isOnline,
      showOnlineStatus: foundUser?.showOnlineStatus ?? true,
      userObj: foundUser
        ? { ...foundUser, displayName: effectiveDisplayName }
        : {
            uid: partnerId,
            displayName: effectiveDisplayName,
            username,
            photoURL,
            coverURL: '',
            bio,
            role: 'user',
            membershipPlan: 'free',
            followersCount: 0,
            followingCount: 0,
            booksCount: 0,
            streakDays: 0,
            points: 0,
            isOnline,
            showOnlineStatus: true,
            publicActivity: true,
            createdAt: chat.updatedAt,
            updatedAt: chat.updatedAt,
          },
    };
  };

  const getUserRelationship = (targetUid: string): {
    friendship: Friendship | undefined;
    isFriend: boolean;
    isIncomingPending: boolean;
    isSentPending: boolean;
    isBlockedByMe: boolean;
    hasBlockedMe: boolean;
    isFollowing: boolean;
    followsMe: boolean;
  } => {
    const friendship = friendships.find(
      (f) =>
        (f.requesterId === currentUser.uid && f.receiverId === targetUid) ||
        (f.requesterId === targetUid && f.receiverId === currentUser.uid)
    );
    return {
      friendship,
      isFriend: friendship?.status === 'accepted',
      isIncomingPending:
        friendship?.status === 'pending' && friendship.receiverId === currentUser.uid,
      isSentPending:
        friendship?.status === 'pending' && friendship.requesterId === currentUser.uid,
      isBlockedByMe: blockedByMeSet.has(targetUid),
      hasBlockedMe: blockedMeSet.has(targetUid),
      isFollowing: followingIds.has(targetUid),
      followsMe: followerIds.has(targetUid),
    };
  };

  const activePartner = activeChat ? getChatPartner(activeChat) : null;
  const activePartnerRel = activePartner ? getUserRelationship(activePartner.uid) : null;

  const deduplicatedChats = useMemo(() => {
    const map = new Map<string, Chat>();
    const sorted = [...chats].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
    sorted.forEach((c) => {
      const partner = getChatPartner(c);
      // Strict friend check: If not an accepted friend, exclude from conversation list
      if (!friendUidSet.has(partner.uid)) return;

      if (!map.has(partner.uid)) {
        // Clone object to safely mutate in useMemo without touching raw state
        map.set(partner.uid, { ...c });
      } else {
        const existing = map.get(partner.uid)!;
        const isA = c.participantA === currentUser.uid;
        const unread = isA ? c.unreadCountA : c.unreadCountB;
        if (unread > 0) {
          const exIsA = existing.participantA === currentUser.uid;
          if (exIsA) existing.unreadCountA += unread;
          else existing.unreadCountB += unread;
        }
      }
    });
    return Array.from(map.values());
  }, [chats, users, currentUser?.uid, friendUidSet]);

  useEffect(() => {
    const refreshMutes = () => setChatMuteTimes(readMuteTimes(currentUser.uid));
    window.addEventListener('storage', refreshMutes);
    const timer = window.setInterval(() => {
      const now = Date.now();
      const stored = readMuteTimes(currentUser.uid);
      let changed = false;
      Object.entries(stored).forEach(([chatId, until]) => {
        if (until <= now) {
          delete stored[chatId];
          changed = true;
          const chat = chats.find((item) => item.id === chatId);
          if (chat?.mutedBy?.includes(currentUser.uid)) void setChatMuted(chatId, false);
        }
      });
      if (changed) {
        localStorage.setItem(`rc_chat_mute_times_${currentUser.uid}`, JSON.stringify(stored));
        setChatMuteTimes(stored);
      }
    }, 30_000);
    return () => { window.removeEventListener('storage', refreshMutes); window.clearInterval(timer); };
  }, [currentUser.uid, chats, setChatMuted]);

  const totalUnreadChats = useMemo(() => {
    return deduplicatedChats.reduce((acc, c) => {
      const partner = getChatPartner(c);
      // Never count unread from the currently active conversation!
      if (activePartner && partner.uid === activePartner.uid) return acc;
      if (activeChat && c.id === activeChat.id) return acc;
      const unread = c.participantA === currentUser.uid ? c.unreadCountA : c.unreadCountB;
      return acc + (unread > 0 ? 1 : 0);
    }, 0);
  }, [deduplicatedChats, activePartner, activeChat, currentUser.uid]);

  const filteredChats = useMemo(() => {
    const q = conversationSearch.trim().toLowerCase();
    return deduplicatedChats.filter((chat) => {
      const partner = getChatPartner(chat);
      const isCurrentlyOpen = activePartner && partner.uid === activePartner.uid;
      const rawUnread =
        chat.participantA === currentUser.uid ? chat.unreadCountA : chat.unreadCountB;
      const unread = isCurrentlyOpen ? 0 : rawUnread;
      if (chatFilter === 'unread' && unread <= 0) return false;
      if (chatFilter === 'friends' && !friendUidSet.has(partner.uid)) return false;
      if (!q) return true;
      return (
        partner.displayName.toLowerCase().includes(q) ||
        partner.username.toLowerCase().includes(q) ||
        (chat.lastMessage || '').toLowerCase().includes(q)
      );
    }).sort((a, b) => {
      const pins = readChatPins(currentUser.uid);
      return Number(pins.includes(b.id)) - Number(pins.includes(a.id));
    });
  }, [deduplicatedChats, conversationSearch, chatFilter, friendUidSet, activePartner, currentUser.uid, chatPinRevision]);

  const displayedChats = filteredChats.slice(0, visibleChatsCount);

  const newChatUsers = useMemo(() => {
    const q = newChatSearchQuery.trim().toLowerCase();
    // Strictly friends only for starting new direct conversations
    const friendUsers = users.filter((u) => u.uid !== currentUser.uid && friendUidSet.has(u.uid));
    const sorted = [...friendUsers].sort((a, b) => (b.followersCount || 0) - (a.followersCount || 0));
    if (!q) return sorted.slice(0, 30);
    return sorted.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q)
    );
  }, [users, currentUser.uid, newChatSearchQuery, friendUidSet]);

  const friendSearchNormalized = friendSearchQuery.trim().replace(/^@/, '').toLowerCase();
  const friendsTabFriends = useMemo(() => {
    return [...acceptedFriends]
      .filter((friend) => {
        if (!friendSearchNormalized) return true;
        return `${friend.displayName} ${friend.username}`.toLowerCase().includes(friendSearchNormalized);
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  }, [acceptedFriends, friendSearchNormalized]);

  const friendsTabPeople = useMemo(() => {
    if (!friendSearchNormalized) return [];
    return users
      .filter((person) => {
        if (person.uid === currentUser.uid) return false;
        if (friendUidSet.has(person.uid)) return false;
        if (blockedByMeSet.has(person.uid) || blockedMeSet.has(person.uid)) return false;
        return `${person.displayName} ${person.username}`.toLowerCase().includes(friendSearchNormalized);
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName))
      .slice(0, 20);
  }, [users, currentUser.uid, friendSearchNormalized, friendUidSet, blockedByMeSet, blockedMeSet]);

  const findAcceptedFriendshipWith = (targetUid: string) =>
    friendships.find(
      (f) =>
        f.status === 'accepted' &&
        ((f.requesterId === currentUser.uid && f.receiverId === targetUid) ||
          (f.requesterId === targetUid && f.receiverId === currentUser.uid))
    );

  const handleSelectConversation = (chatId: string, origin?: DOMRect) => {
    chatClosingRef.current = false;
    chatAnimationRef.current?.cancel();
    if (origin) {
      chatOpenOriginRef.current = origin;
      chatPendingOriginRef.current = origin;
    } else {
      chatOpenOriginRef.current = null;
      chatPendingOriginRef.current = null;
    }
    setSelectedChatId(chatId);
    setMobileChatView('chat');
    setSearchParams({ chatId }, { replace: true });
    clearChatUnreadCount(chatId);
  };

  useEffect(() => {
    const origin = chatPendingOriginRef.current;
    const panel = chatPanelRef.current;
    if (mobileChatView !== 'chat' || !origin || !panel) return;
    chatPendingOriginRef.current = null;
    const panelRect = panel.getBoundingClientRect();
    const fromTransform = `translate(${origin.left - panelRect.left}px, ${origin.top - panelRect.top}px) scale(${Math.max(0.02, origin.width / panelRect.width)}, ${Math.max(0.02, origin.height / panelRect.height)})`;
    panel.style.transformOrigin = 'top left';
    const animation = panel.animate(
      [
        { transform: fromTransform, borderRadius: '18px', opacity: 0.72, filter: 'saturate(.85)' },
        { transform: 'translate(0, 0) scale(1, 1)', borderRadius: '0px', opacity: 1, filter: 'saturate(1)' },
      ],
      { duration: 390, easing: 'cubic-bezier(.18,.78,.22,1)' }
    );
    chatAnimationRef.current = animation;
    void animation.finished.then(() => { panel.style.transformOrigin = ''; }).catch(() => { panel.style.transformOrigin = ''; });
  }, [mobileChatView, selectedChatId]);

  const handleCloseConversation = async () => {
    if (chatClosingRef.current) return;
    chatClosingRef.current = true;
    chatAnimationRef.current?.cancel();
    chatPendingOriginRef.current = null;
    const panel = chatPanelRef.current;
    const origin = chatOpenOriginRef.current;
    if (panel && origin) {
      const panelRect = panel.getBoundingClientRect();
      const toTransform = `translate(${origin.left - panelRect.left}px, ${origin.top - panelRect.top}px) scale(${Math.max(0.02, origin.width / panelRect.width)}, ${Math.max(0.02, origin.height / panelRect.height)})`;
      panel.style.transformOrigin = 'top left';
      try {
        const closingAnimation = panel.animate(
          [
            { transform: 'translate(0, 0) scale(1, 1)', borderRadius: '0px', opacity: 1 },
            { transform: toTransform, borderRadius: '18px', opacity: 0.72 },
          ],
          { duration: 320, easing: 'cubic-bezier(.55,.05,.8,.35)', fill: 'forwards' }
        );
        chatAnimationRef.current = closingAnimation;
        await closingAnimation.finished;
      } catch { /* The panel may be removed by navigation while animating. */ }
      panel.style.transformOrigin = '';
    }
    setMobileChatView('list');
    setSearchParams({}, { replace: true });
    chatOpenOriginRef.current = null;
    chatClosingRef.current = false;
  };

  const handleStartConversationWithUser = async (targetUser: UserProfile) => {
    const rel = getUserRelationship(targetUser.uid);
    if (rel.isBlockedByMe) {
      addToast('Unblock this user first to start a chat.', 'info');
      return;
    }
    if (rel.hasBlockedMe) {
      addToast('Cannot message this user.', 'error');
      return;
    }
    setStartingChatWithUid(targetUser.uid);
    try {
      const chatId = await startOrGetChat(targetUser);
      if (chatId) {
        setShowNewChatModal(false);
        setNewChatSearchQuery('');
        handleSelectConversation(chatId);
      }
    } catch (err: any) {
      addToast(err?.message || 'Could not start chat.', 'error');
    } finally {
      setStartingChatWithUid(null);
    }
  };

  const handleFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>,
    attachmentType: 'image' | 'file'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeChat) return;

    const maxBytes = 20 * 1024 * 1024;
    if (file.size > maxBytes) {
      addToast('Maximum file size is 20MB.', 'error');
      return;
    }
    if (attachmentType === 'image' && !file.type.startsWith('image/')) {
      addToast('Please select a valid image file.', 'error');
      return;
    }

    setUploadingAttachment(true);
    setShowAttachMenu(false);
    try {
      const { uploadFileToRedcoverStorage } = await import('../services/firebase/storageService');
      const downloadUrl = await uploadFileToRedcoverStorage(
        'chat_attachments',
        activeChat.id,
        file
      );

      setPendingAttachment({
        type: attachmentType,
        label: file.name,
        url: downloadUrl,
      });
      textareaRef.current?.focus();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Upload failed.', 'error');
    } finally {
      setUploadingAttachment(false);
    }
  };

  const handleSendMessage = async (overrideText?: string) => {
    if (!activeChat || sendingMessage) return;

    if (activePartnerRel?.isBlockedByMe || activePartnerRel?.hasBlockedMe) {
      addToast('Messaging is unavailable for this conversation.', 'error');
      return;
    }

    const baseText = (overrideText !== undefined ? overrideText : messageInput).trim();
    if (!baseText && !pendingAttachment) return;

    let composedPayload = baseText;
    if (pendingAttachment) {
      if (pendingAttachment.type === 'book') {
        composedPayload = `[attachment:book:${pendingAttachment.url}|${pendingAttachment.label}|${pendingAttachment.extra || ''}] ${baseText}`.trim();
      } else {
        composedPayload = `[attachment:${pendingAttachment.type}:${pendingAttachment.label}|${pendingAttachment.url}] ${baseText}`.trim();
      }
    }

    if (composedPayload.length > 1950) {
      composedPayload = composedPayload.slice(0, 1950);
    }

    setSendingMessage(true);
    setFailedMessageText(null);
    if (overrideText === undefined) setMessageInput('');
    const previousAttachment = pendingAttachment;
    setPendingAttachment(null);
    setShowEmojiPicker(false);

    try {
      await sendChatMessage(activeChat, composedPayload);
    } catch {
      setFailedMessageText(composedPayload);
      if (previousAttachment) setPendingAttachment(previousAttachment);
    } finally {
      setSendingMessage(false);
    }
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleDeleteMessage = async (msg: ChatMessage) => {
    if (!activeChat) return;
    if (!isAdmin && msg.senderId !== currentUser.uid) return;
    try {
      await deleteDoc(doc(db, 'chats', activeChat.id, 'messages', msg.id));
    } catch {
      addToast('Cannot delete message.', 'info');
    }
  };

  // Books Data
  const myUploadedBooks = useMemo(
    () => books.filter((b) => b.authorId === currentUser.uid),
    [books, currentUser.uid]
  );
  const myDraftBooks = useMemo(
    () => myUploadedBooks.filter((b) => b.status === 'draft'),
    [myUploadedBooks]
  );
  const myPublishedBooks = useMemo(
    () => myUploadedBooks.filter((b) => b.status === 'published'),
    [myUploadedBooks]
  );
  const mySavedBookObjects = useMemo(
    () => books.filter((b) => savedSet.has(b.id)),
    [books, savedBooks]
  );
  const myReviews = useMemo(
    () => reviews.filter((r) => r.userId === currentUser.uid),
    [reviews, currentUser.uid]
  );

  const progressByBookId = useMemo(() => {
    const map = new Map<string, (typeof readingProgress)[number]>();
    readingProgress.forEach((p) => map.set(p.bookId, p));
    return map;
  }, [readingProgress]);

  // History Data
  const recentlyReadItems = useMemo(() => {
    return [...readingProgress]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .map((prog) => {
        const book = books.find((b) => b.id === prog.bookId);
        return book ? { book, progress: prog, accessedAt: prog.updatedAt } : null;
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [readingProgress, books]);

  const recentlyViewedItems = useMemo(() => {
    const seen = new Set<string>();
    const combined: {
      book: Book;
      progress?: (typeof readingProgress)[number];
      accessedAt: string;
    }[] = [];

    viewedBookRecords.forEach((rec) => {
      const book = books.find((b) => b.id === rec.bookId);
      if (book && !seen.has(book.id)) {
        seen.add(book.id);
        combined.push({
          book,
          progress: progressByBookId.get(book.id),
          accessedAt: rec.viewedAt,
        });
      }
    });

    recentlyReadItems.forEach((item) => {
      if (!seen.has(item.book.id)) {
        seen.add(item.book.id);
        combined.push(item);
      }
    });

    return combined.sort(
      (a, b) => new Date(b.accessedAt).getTime() - new Date(a.accessedAt).getTime()
    );
  }, [viewedBookRecords, recentlyReadItems, books, progressByBookId]);

  const visibleMessages = useMemo(
    () => messages.slice(Math.max(0, messages.length - visibleMessagesCount)),
    [messages, visibleMessagesCount]
  );

  return (
    <div className="flex-1 min-h-0 w-full max-w-[1440px] mx-auto flex flex-col overflow-hidden bg-white dark:bg-[#16161A] md:border-x border-[#DDDDE3] dark:border-[#2C2C35]">
      <div className={`${activeHubSection === 'chats' ? 'hidden' : ''} shrink-0 border-b border-[#DDDDE3] bg-[#FAFAFC] p-2 sm:px-4 sm:py-3 dark:border-[#2C2C35] dark:bg-[#141419]`}>
        <nav aria-label="Workspace navigation" className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {[
            { id: 'for-you', label: 'For You', to: '/hub/for-you', icon: Sparkles, color: 'text-pink-500' },
            { id: 'friends', label: 'Friends', to: '/hub/social', icon: UsersRound, color: 'text-violet-500' },
            { id: 'requests', label: 'Requests', to: '/hub/requests', icon: UserPlus, color: 'text-sky-500' },
            { id: 'blocked', label: 'Blocked', to: '/hub/blocked', icon: Ban, color: 'text-rose-500' },
            { id: 'books', label: 'Your Books', to: '/hub/books', icon: Library, color: 'text-amber-500' },
            { id: 'history', label: 'History', to: '/hub/history', icon: Clock3, color: 'text-indigo-500' },
            ...(activeReadingSession ? [{ id: 'reading', label: 'Co-Reading', to: `/hub/reading?sessionId=${activeReadingSession.id}`, icon: BookOpen, color: 'text-emerald-500' }] : []),
          ].map(({ id, label, to, icon: Icon, color }) => <Link key={id} to={to} replace aria-current={activeHubSection === id ? 'page' : undefined} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-2 text-[11px] font-semibold leading-tight sm:gap-2 sm:px-4 sm:text-sm ${activeHubSection === id ? 'border-pink-300 bg-[#FCE5EE] text-[#9C265D] dark:border-[#854362] dark:bg-[#59243E] dark:text-pink-100' : 'border-[#E0E0E8] bg-white text-[#555560] hover:bg-black/5 dark:border-[#34343E] dark:bg-[#202028] dark:text-[#C4C4CE] dark:hover:bg-white/5'}`}>
            <Icon className={`h-4 w-4 shrink-0 sm:h-5 sm:w-5 ${color}`} /><span>{label}</span>
          </Link>)}
        </nav>
      </div>
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      {activeHubSection === 'chats' && (
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-[#DDDDE3] bg-white px-3 dark:border-[#2C2C35] dark:bg-[#16161A] sm:px-5">
          <button type="button" onClick={() => navigate('/hub/for-you', { replace: true })} aria-label="Back to For You" title="Back to For You" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E5E5EB] text-[#555560] transition hover:bg-[#F4F4F6] dark:border-[#363640] dark:text-[#C4C4CE] dark:hover:bg-white/10">
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="hidden text-sm font-bold text-[#202020] dark:text-white sm:block">Chats</h1>
          <div role="tablist" aria-label="Chat type" className="ml-auto flex rounded-xl bg-[#F1F1F4] p-1 dark:bg-[#202028]">
            <button type="button" role="tab" aria-selected={chatActivityMode === 'direct'} onClick={() => navigate('/hub/chats', { replace: true })} className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${chatActivityMode === 'direct' ? 'bg-white text-[#202020] shadow-sm dark:bg-[#34343E] dark:text-white' : 'text-[#777782] hover:text-[#202020] dark:text-[#A5A5B2] dark:hover:text-white'}`}>Direct Chats</button>
            <button type="button" role="tab" aria-selected={chatActivityMode === 'groups'} onClick={() => navigate('/hub/groups', { replace: true })} className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${chatActivityMode === 'groups' ? 'bg-white text-[#202020] shadow-sm dark:bg-[#34343E] dark:text-white' : 'text-[#777782] hover:text-[#202020] dark:text-[#A5A5B2] dark:hover:text-white'}`}>Groups</button>
          </div>
          {chatActivityMode === 'direct' && <button type="button" onClick={() => setShowNewChatModal(true)} aria-label="New chat" title="New chat" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E43136] text-white transition hover:bg-[#C8282D] sm:w-auto sm:gap-1.5 sm:px-3">
            <Plus className="h-4 w-4" /><span className="hidden text-xs font-semibold sm:inline">New chat</span>
          </button>}
        </header>
      )}
      {/* =====================================================================
          A. COMPACT FIXED HUB NAVIGATION BAR (h-12, shrink-0)
      ===================================================================== */}
      <div
        className={`h-12 shrink-0 px-3 sm:px-5 border-b border-[#DDDDE3] dark:border-[#2C2C35] bg-white dark:bg-[#16161A] items-center justify-between gap-2 ${['for-you', 'friends', 'requests', 'blocked', 'books', 'history', 'chats'].includes(activeHubSection) ? 'hidden' : ''} ${
          activeHubSection === 'chats' && mobileChatView === 'chat' ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="hidden items-center gap-1 overflow-x-auto no-scrollbar">
          {[
            {
              id: 'chats',
              to: '/hub/chats',
              label: 'Direct Chats',
              icon: MessageSquare,
              badge: totalUnreadChats > 0 ? totalUnreadChats : null,
            },
            {
              id: 'groups',
              to: '/hub/groups',
              label: 'Groups',
              icon: Users,
              badge: groupInvitations.filter((g) => g.status === 'pending').length || null,
            },
            ...(TOGETHER_SERVERS_ENABLED
              ? [{
                  id: 'servers',
                  to: '/hub/servers',
                  label: 'Together Servers',
                  icon: BookOpen,
                  badge: null,
                }]
              : []),
            {
              id: 'social',
              to: '/hub/social',
              label: 'Social & Discovery',
              icon: UserPlus,
              badge: incomingRequests.length > 0 ? incomingRequests.length : null,
            },
            ...(activeReadingSession
              ? [
                  {
                    id: 'reading',
                    to: `/hub/reading?sessionId=${activeReadingSession.id}`,
                    label: 'Co-Reading',
                    icon: BookOpen,
                    badge: 'LIVE',
                  },
                ]
              : []),
            {
              id: 'books',
              to: '/hub/books',
              label: 'Your Books',
              icon: BookMarked,
              badge: null,
            },
            {
              id: 'history',
              to: '/hub/history',
              label: 'History',
              icon: History,
              badge: null,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeHubSection === tab.id;
            return (
              <Link
                key={tab.id}
                to={tab.to}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-[#E43136] text-white'
                    : 'text-[#6E6E77] dark:text-[#9E9EA8] hover:text-[#202020] dark:hover:text-white hover:bg-[#FAFAFB] dark:hover:bg-[#1E1E24]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
                {tab.badge !== null && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${
                      isActive ? 'bg-white/25 text-white' : 'bg-[#E43136] text-white'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </div>

        {activeHubSection === 'books' && (
          <Link
            to="/create"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#E43136] hover:bg-[#C8282D] text-white text-xs font-semibold shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Book</span>
          </Link>
        )}
      </div>

      {/* =====================================================================
          B. FIXED WORKSPACE CONTENT AREA (flex-1 min-h-0 overflow-hidden)
      ===================================================================== */}

      {TOGETHER_SERVERS_ENABLED && activeHubSection === 'servers' && currentUser && (
        <TogetherServersView currentUser={currentUser} />
      )}

      {/* 1. DIRECT CHATS (Two-Panel Instagram Web DM Layout) */}
      {activeHubSection === 'for-you' && <section className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-6">
        <div className="mx-auto max-w-4xl">
          <div className="mb-5 rounded-3xl bg-gradient-to-br from-violet-100 via-pink-50 to-sky-100 p-4 sm:p-7 dark:from-[#30213D] dark:via-[#232039] dark:to-[#183247]">
            <Sparkles className="mb-2 h-6 w-6 text-violet-500" />
            <h1 className="text-2xl font-bold sm:text-3xl">For You</h1>
            <p className="mt-1 text-sm text-[#626273] dark:text-[#C4C4D4]">Discover readers and explore your community.</p>
          </div>
          <div className="mb-4">
            <button
              type="button"
              onClick={() => setShowSavedMoments((open) => !open)}
              className="flex w-full items-center justify-between gap-2 rounded-2xl border border-[#E2E2EB] bg-white p-4 text-left transition hover:border-violet-400 dark:border-[#343440] dark:bg-[#1A1A22]"
            >
              <span className="flex items-center gap-2 text-sm font-bold sm:text-base">
                <Bookmark className="h-4 w-4 text-violet-500" />
                <span>Moments</span>
                <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-700 dark:bg-violet-950/50 dark:text-violet-200">{savedMoments.length}</span>
              </span>
              <ChevronRight className={`h-4 w-4 text-[#858590] transition-transform ${showSavedMoments ? 'rotate-90' : ''}`} />
            </button>
            {showSavedMoments && (
              savedMoments.length === 0 ? (
                <p className="mt-2 rounded-2xl border border-dashed border-[#E2E2EB] p-4 text-center text-xs text-[#777782] dark:border-[#343440]">No saved moments yet. Save moments from the Chats tab.</p>
              ) : (
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  {savedMoments.map((moment) => {
                    const isPublic = (moment.highlightedBy || []).includes(currentUser.uid);
                    const savedAtIso = moment.savedAt?.[currentUser.uid] || moment.createdAt;
                    const savedDate = savedAtIso
                      ? new Date(savedAtIso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
                      : '';
                    return (
                      <div key={moment.id} className="rounded-2xl border border-[#E2E2EB] bg-white p-3 dark:border-[#343440] dark:bg-[#1A1A22]">
                        <button
                          type="button"
                          onClick={() => setSelectedSavedMomentId(moment.id)}
                          className="flex w-full items-center gap-3 text-left cursor-pointer"
                        >
                          <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#E43136] via-[#B9272D] to-[#5B1F3A]">
                            {moment.photos[0] ? (
                              <img src={moment.photos[0]} alt={`${moment.authorName}'s moment`} className="h-full w-full object-cover" />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center p-1.5 text-center text-[9px] font-medium leading-tight text-white line-clamp-3 overflow-hidden">
                                {moment.text || 'Moment'}
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-sm font-semibold">{moment.authorName}</span>
                              {isPublic && (
                                <span className="shrink-0 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">Public</span>
                              )}
                            </div>
                            {moment.text && (
                              <p className="mt-0.5 line-clamp-2 text-xs text-[#6E6E77] dark:text-[#A5A5B2]">{moment.text}</p>
                            )}
                            <p className="mt-1 text-[10px] text-[#8E8E98]">Saved {savedDate}</p>
                          </div>
                        </button>
                        <div className="mt-2.5 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void toggleMomentHighlight(moment.id, !isPublic)}
                            className={`flex-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer transition-colors ${
                              isPublic
                                ? 'border border-[#DDDDE3] text-[#555560] hover:border-violet-400 dark:border-[#3A3A46] dark:text-[#C1C1CA]'
                                : 'bg-violet-600 text-white hover:bg-violet-700'
                            }`}
                          >
                            {isPublic ? 'Make private' : 'Make public'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm('Remove this moment permanently? It will be deleted from Firebase storage too.')) {
                                void removeSavedMoment(moment.id);
                              }
                            }}
                            className="rounded-lg border border-red-200 px-2.5 py-1.5 text-[11px] font-semibold text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:text-red-300 dark:hover:bg-red-950/40 cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            )}
          </div>
          <label className="relative mb-4 block">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#858590]" />
            <input type="search" value={discoverySearch} onChange={(event) => setDiscoverySearch(event.target.value)} placeholder="Search usernames" className="h-11 w-full rounded-2xl border border-[#DDDDE5] bg-[#FAFAFC] pl-10 pr-3 text-sm outline-none focus:border-violet-400 dark:border-[#363641] dark:bg-[#202028]" />
          </label>
          <h2 className="mb-3 text-sm font-bold sm:text-lg">Readers to discover</h2>
          {discoveryUsers.length ? <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {discoveryUsers.map((user) => <Link key={user.uid} to={`/profile/${user.uid}`} className="flex min-w-0 items-center gap-2 rounded-2xl border border-[#E2E2EB] p-2.5 hover:bg-violet-50 dark:border-[#343440] dark:hover:bg-[#252535]">
              <UserAvatar user={user} size="md" showPresence />
              <span className="min-w-0"><span className="block truncate text-sm font-semibold">{user.displayName}</span><span className="block truncate text-xs text-[#777782] dark:text-[#A5A5B2]">@{user.username}</span></span>
            </Link>)}
          </div> : <p className="text-sm text-[#777782]">No readers found.</p>}
        </div>
        {selectedSavedMoment && (
          <MomentViewerModal
            moment={selectedSavedMoment}
            onClose={() => setSelectedSavedMomentId(null)}
            currentUserId={currentUser.uid}
          />
        )}
      </section>}
      {activeHubSection === 'chats' && chatActivityMode === 'direct' && (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* LEFT PANEL: Responsive conversation list (Compact tablet, full-screen mobile, fixed desktop) */}
          <div
            className={`w-full md:w-[62%] md:max-w-[960px] border-r border-[#DDDDE3] dark:border-[#2C2C35] flex-col min-h-0 overflow-hidden bg-white dark:bg-[#16161A] ${
              mobileChatView === 'chat' ? 'hidden md:flex' : 'flex'
            }`}
          >

            {/* Fixed Left Controls */}
            <div className="flex min-w-0 items-center gap-1 border-b border-[#DDDDE3] px-3 py-2 dark:border-[#2C2C35] shrink-0">
              <div className="flex min-w-0 items-center gap-1">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'unread', label: 'Unread' },
                  { id: 'friends', label: 'Friends' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setChatFilter(tab.id as typeof chatFilter)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      chatFilter === tab.id
                        ? 'bg-[#202020] dark:bg-white text-white dark:text-[#202020]'
                        : 'text-[#6E6E77] hover:bg-[#FAFAFB] dark:hover:bg-[#1E1E24]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setShowChatCardCustomizer(true)} className="flex h-8 shrink-0 items-center gap-1 rounded-lg border border-fuchsia-200 bg-gradient-to-r from-violet-50 to-pink-50 px-2 text-[10px] font-bold text-violet-700 transition hover:border-fuchsia-400 hover:shadow-sm dark:border-fuchsia-900/50 dark:from-violet-950/30 dark:to-pink-950/30 dark:text-fuchsia-200" title="Customize how your chat card looks to other readers"><Sparkles className="h-3.5 w-3.5" /><span className="hidden sm:inline">Card design</span><span className="sm:hidden">Design</span></button>
              <div className="ml-auto flex min-w-0 items-center justify-end gap-1">
                {conversationSearchOpen && <input autoFocus type="search" value={conversationSearch} onChange={(e) => setConversationSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setConversationSearch(''); setConversationSearchOpen(false); } }} placeholder="Search conversations" className="h-8 w-[min(42vw,220px)] min-w-0 rounded-lg border border-[#DDDDE3] bg-[#FAFAFB] px-2 text-xs text-[#202020] outline-none focus:border-[#E43136] dark:border-[#2C2C35] dark:bg-[#0F0F12] dark:text-[#F4F4F6]" />}
                <button type="button" aria-label={conversationSearchOpen ? 'Close conversation search' : 'Search conversations'} title="Search conversations" onClick={() => { if (conversationSearchOpen) setConversationSearch(''); setConversationSearchOpen((open) => !open); }} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#777782] transition hover:bg-[#F2F2F6] hover:text-[#E43136] dark:hover:bg-[#252530]">
                  {conversationSearchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* Moments strip */}
            <div className="px-3 py-2.5 border-b border-[#DDDDE3] dark:border-[#2C2C35] shrink-0">
              <MomentsBar
                currentUserId={currentUser.uid}
                currentUser={currentUser}
                moments={moments}
                friendships={friendships}
                allUsers={users}
              />
            </div>

            {/* Independently Scrollable Conversation List */}
            <div className="flex-1 min-h-0 overflow-y-auto p-2 sm:p-3">
              {chatFilter === 'friends' ? (
                <div className="space-y-3">
                  <label className="relative block">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#858590]" />
                    <input
                      type="search"
                      value={friendSearchQuery}
                      onChange={(e) => setFriendSearchQuery(e.target.value)}
                      placeholder="Search friends or add new friends..."
                      className="h-10 w-full rounded-xl border border-[#DDDDE3] bg-[#FAFAFB] pl-9 pr-3 text-xs text-[#202020] outline-none focus:border-[#E43136] dark:border-[#2C2C35] dark:bg-[#0F0F12] dark:text-[#F4F4F6]"
                    />
                  </label>

                  {friendsTabFriends.length > 0 && (
                    <div>
                      <p className="px-1 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#858590]">
                        Your Friends ({friendsTabFriends.length})
                      </p>
                      <div className="space-y-1.5">
                        {friendsTabFriends.map((friend) => {
                          const friendship = findAcceptedFriendshipWith(friend.uid);
                          return (
                            <div
                              key={friend.uid}
                              className="flex items-center gap-2 rounded-xl border border-[#E9E9EE] bg-white p-2 dark:border-[#2C2C35] dark:bg-[#1A1A22]"
                            >
                              <button
                                type="button"
                                onClick={() => void handleStartConversationWithUser(friend)}
                                className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                              >
                                <UserAvatar user={friend} size="md" showPresence />
                                <span className="min-w-0">
                                  <span className="block truncate text-xs font-semibold">{friend.displayName}</span>
                                  <span className="block truncate text-[10px] text-[#858590]">@{friend.username}</span>
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleStartConversationWithUser(friend)}
                                title="Message"
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E43136]/10 text-[#E43136] hover:bg-[#E43136] hover:text-white transition-colors cursor-pointer"
                              >
                                <MessageSquare className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!friendship) return;
                                  if (!window.confirm(`Remove ${friend.displayName} from friends?`)) return;
                                  await removeFriendship(friendship.id);
                                }}
                                title="Remove friend"
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E1E1E8] text-[#777782] hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:border-[#34343E] dark:hover:bg-red-950/30 cursor-pointer"
                              >
                                <UserMinus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {friendSearchNormalized && (
                    <div>
                      <p className="px-1 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#858590]">
                        People ({friendsTabPeople.length})
                      </p>
                      {friendsTabPeople.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-[#E2E2EB] p-4 text-center text-xs text-[#777782] dark:border-[#343440]">
                          No readers found for "{friendSearchQuery.trim()}".
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {friendsTabPeople.map((person) => {
                            const rel = getUserRelationship(person.uid);
                            return (
                              <div
                                key={person.uid}
                                className="flex items-center gap-2 rounded-xl border border-[#E9E9EE] bg-white p-2 dark:border-[#2C2C35] dark:bg-[#1A1A22]"
                              >
                                <Link to={`/profile/${person.uid}`} className="flex min-w-0 flex-1 items-center gap-2.5">
                                  <UserAvatar user={person} size="md" />
                                  <span className="min-w-0">
                                    <span className="block truncate text-xs font-semibold">{person.displayName}</span>
                                    <span className="block truncate text-[10px] text-[#858590]">@{person.username}</span>
                                  </span>
                                </Link>
                                {rel.isIncomingPending && rel.friendship ? (
                                  <button
                                    type="button"
                                    onClick={() => void updateFriendshipStatus(rel.friendship!.id, 'accepted')}
                                    className="shrink-0 rounded-lg bg-[#E43136] px-2.5 py-1.5 text-[10px] font-semibold text-white cursor-pointer"
                                  >
                                    Accept
                                  </button>
                                ) : rel.isSentPending ? (
                                  <span className="shrink-0 rounded-lg border border-[#DDDDE3] px-2.5 py-1.5 text-[10px] font-semibold text-[#777782] dark:border-[#34343E]">
                                    Requested
                                  </span>
                                ) : rel.isBlockedByMe || rel.hasBlockedMe ? (
                                  <span className="shrink-0 rounded-lg border border-[#DDDDE3] px-2.5 py-1.5 text-[10px] font-semibold text-[#777782] dark:border-[#34343E]">
                                    Blocked
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => void sendFriendRequest(person)}
                                    className="flex shrink-0 items-center gap-1 rounded-lg border border-[#E43136] px-2.5 py-1.5 text-[10px] font-semibold text-[#E43136] hover:bg-[#E43136] hover:text-white transition-colors cursor-pointer"
                                  >
                                    <UserPlus className="h-3 w-3" />
                                    Add Friend
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {!friendSearchNormalized && friendsTabFriends.length === 0 && (
                    <p className="rounded-xl border border-dashed border-[#E2E2EB] p-5 text-center text-xs text-[#777782] dark:border-[#343440]">
                      No friends yet. Search people above to send friend requests.
                    </p>
                  )}
                </div>
              ) : displayedChats.length === 0 ? (
                <div className="p-6 text-center space-y-2.5">
                  <p className="text-xs font-semibold text-[#202020] dark:text-[#F4F4F6]">
                    No conversations found
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowNewChatModal(true)}
                    className="px-3 py-1.5 rounded-lg bg-[#E43136] text-white text-xs font-semibold cursor-pointer"
                  >
                    Start New Chat
                  </button>
                </div>
              ) : (
                <>
                  <div className="chat-activity-grid">
                  {displayedChats.map((chat) => {
                    const partner = getChatPartner(chat);
                    const isSelected = Boolean(
                      activeChat && (activeChat.id === chat.id || (activePartner && partner.uid === activePartner.uid))
                    );
                    const rawUnread =
                      chat.participantA === currentUser.uid
                        ? chat.unreadCountA
                        : chat.unreadCountB;
                    const unread = isSelected ? 0 : rawUnread;
                    const previewText = formatConversationPreview(chat.lastMessage);
                    const isFromMe = chat.lastSenderId === currentUser.uid;
                    const muted = Boolean(chat.mutedBy?.includes(currentUser.uid) || (chatMuteTimes[chat.id] && chatMuteTimes[chat.id] > Date.now()));
                    const pinned = readChatPins(currentUser.uid).includes(chat.id);
                    return <ChatActivityCard key={chat.id} id={chat.id} user={partner.userObj || undefined} name={partner.displayName} username={partner.username} unread={unread} preview={`${isFromMe ? 'You' : partner.displayName}: ${previewText}`} time={formatRelativeChatTime(chat.updatedAt)} pinned={pinned} muted={muted} onOpen={(origin) => handleSelectConversation(chat.id, origin)} onPin={() => { if (!toggleChatPin(currentUser.uid, chat.id)) addToast('You can pin up to 3 chats. Unpin one first.', 'info'); else setChatPinRevision((v) => v + 1); }} onMute={(hours) => { const until = hours === null ? Number.MAX_SAFE_INTEGER : Date.now() + hours * 60 * 60 * 1000; saveMuteTime(currentUser.uid, chat.id, until); setChatMuteTimes(readMuteTimes(currentUser.uid)); void setChatMuted(chat.id, true); }} onUnmute={() => { saveMuteTime(currentUser.uid, chat.id, null); setChatMuteTimes(readMuteTimes(currentUser.uid)); void setChatMuted(chat.id, false); }} onNickname={() => { setNicknameModal({ chatId: chat.id, partnerUid: partner.uid, partnerName: partner.originalName, currentNickname: partner.nickname }); setNicknameInput(partner.nickname); }} onDelete={() => setDeleteConfirmChat({ chatId: chat.id, partnerName: partner.displayName })} />;
                  })}
                  </div>

                  {filteredChats.length > visibleChatsCount && (
                    <div className="p-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => setVisibleChatsCount((prev) => prev + 25)}
                        className="text-xs font-semibold text-[#E43136] hover:underline cursor-pointer"
                      >
                        Load more
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* RIGHT PANEL: Dedicated full-screen chat on mobile (fixed inset-0 like WhatsApp/Instagram), fluid compact right column on tablet & desktop */}
          <div
            ref={chatPanelRef}
            className={`min-h-0 bg-white dark:bg-[#16161A] md:static md:inset-auto md:z-auto md:flex md:flex-1 md:items-center md:justify-center md:bg-[#F4F4F6] md:p-3 md:dark:bg-[#0F0F12] ${
              mobileChatView === 'list'
                ? 'hidden'
                : 'fixed inset-x-0 top-[env(safe-area-inset-top)] bottom-0 z-50 flex min-h-0 flex-col w-full pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]'
            }`}
          >
            {activeChat && activePartner ? (
              <div className="desktop-chat-square-container">
                <div className="desktop-chat-square-frame md:rounded-3xl md:border md:border-[#E4E4EC] md:shadow-xl md:dark:border-[#2E2E39]">
              <ChatView
                key={activeChat.id}
                chat={activeChat}
                messages={messages}
                currentUserId={currentUser.uid}
                otherUser={activePartner.userObj || undefined}
                profileUser={
                  activePartner.userObj
                    ? { ...activePartner.userObj, displayName: activePartner.originalName }
                    : undefined
                }
                otherNickname={activePartner.otherNickname}
                allBooks={books}
                allFriends={acceptedFriends}
                allUsers={users}
                follows={follows}
                friendships={friendships}
                isFriend={activePartnerRel?.isFriend ?? false}
                friendship={activePartnerRel?.friendship}
                onBack={() => { void handleCloseConversation(); }}
                onSendMessage={async (text, options) => {
                  if (!currentUser || !activePartner || !activeChat) return;
                  const stableMsgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
                  const optMsg: ChatMessage = {
                    id: stableMsgId,
                    chatId: activeChat.id,
                    senderId: currentUser.uid,
                    receiverId: activePartner.uid,
                    text: text.trim(),
                    status: 'sending',
                    reactions: {},
                    replyTo: options?.replyTo,
                    bookAttachment: options?.bookAttachment,
                    redCode: options?.redCode,
                    createdAt: new Date().toISOString(),
                  };
                  setMessages((prev) => {
                    if (prev.some((m) => m.id === stableMsgId)) return prev;
                    return [...prev, optMsg];
                  });

                  try {
                    await sendChatMessage(activeChat, text, {
                      ...options,
                      messageId: stableMsgId,
                    });
                    setMessages((prev) =>
                      prev.map((m) =>
                        m.id === stableMsgId ? { ...m, status: 'sent' } : m
                      )
                    );
                  } catch (err) {
                    console.error('Chat send error:', err);
                    const cacheKey = `rc_chat_msgs_${activeChat.id}`;
                    setMessages((prev) => {
                      const rolledBack = prev.filter((message) => message.id !== stableMsgId);
                      try { localStorage.setItem(cacheKey, JSON.stringify(rolledBack.slice(-100))); } catch {}
                      return rolledBack;
                    });
                    throw err;
                  }
                }}
                partnerNickname={activePartner.nickname}
                onEditNickname={() => {
                  setNicknameModal({
                    chatId: activeChat.id,
                    partnerUid: activePartner.uid,
                    partnerName: activePartner.originalName,
                    currentNickname: activePartner.nickname,
                  });
                  setNicknameInput(activePartner.nickname);
                }}
                onDeleteChat={() => {
                  setDeleteConfirmChat({
                    chatId: activeChat.id,
                    partnerName: activePartner.displayName,
                  });
                }}
                onSendFriendRequest={async (targetUser) => {
                  await sendFriendRequest(targetUser);
                }}
                onAcceptFriendRequest={async (friendshipId) => {
                  await updateFriendshipStatus(friendshipId, 'accepted');
                }}
                onReactToMessage={async (messageId, emoji) => {
                  await reactToChatMessage(activeChat.id, messageId, emoji);
                }}
                onEditMessage={async (messageId, newText) => {
                  await editChatMessage(activeChat.id, messageId, newText);
                }}
                onUnsendMessage={async (messageId) => {
                  await unsendChatMessage(activeChat.id, messageId);
                }}
                onDeleteForMeMessage={async (messageId) => {
                  await deleteMessageForMe(activeChat.id, messageId);
                }}
                onForwardMessage={async (text, recipientUids) => {
                  await forwardChatMessage(text, recipientUids);
                  addToast('Message forwarded', 'success');
                }}
                onSubmitReport={async (reason, details, targetId) => {
                  await submitReport('user', targetId, 'Chat Message', `${reason}: ${details}`);
                  addToast('Report submitted for review', 'info');
                }}
                onSubmitUserReport={async (reason, details, targetId) => {
                  await submitReport(
                    'user',
                    targetId,
                    activePartner.originalName,
                    details ? `${reason}: ${details}` : reason
                  );
                  addToast('Report submitted for review', 'info');
                }}
                onBlockUser={async (targetUser) => {
                  await blockUser(targetUser);
                }}
                onToggleMute={async () => {
                  await setChatMuted(activeChat.id, !activeChat.mutedBy?.includes(currentUser.uid));
                }}
                onInviteToRead={async (book) => {
                  if (!activePartner) return;
                  if (!activePartner.isOnline) {
                    addToast(`${activePartner.displayName} is currently offline. You can invite them to read together when they come online.`, 'info');
                    return;
                  }
                  try {
                    await inviteToReadTogether(
                      book,
                      (activePartner.userObj || {
                        uid: activePartner.uid,
                        displayName: activePartner.displayName,
                        photoURL: activePartner.photoURL,
                        username: activePartner.username,
                        coverURL: '',
                        bio: '',
                        role: 'user',
                        membershipPlan: 'free',
                        followersCount: 0,
                        followingCount: 0,
                        booksCount: 0,
                        streakDays: 0,
                        points: 0,
                        isOnline: false,
                        showOnlineStatus: true,
                        publicActivity: true,
                        createdAt: '',
                        updatedAt: '',
                      }) as UserProfile,
                      `Let's read "${book.title}" together!`
                    );
                  } catch (err: any) {
                    addToast(err?.message || 'Could not send reading invitation.', 'error');
                  }
                }}
              />
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
                <MessageSquare className="w-8 h-8 text-[#E43136] mb-2" />
                <p className="text-sm font-bold text-[#202020] dark:text-[#F4F4F6]">
                  Your Messages
                </p>
                <p className="text-xs text-[#6E6E77] mt-0.5 mb-3">
                  Select a conversation or start a new chat.
                </p>
                <button
                  type="button"
                  onClick={() => setShowNewChatModal(true)}
                  className="px-3.5 py-2 rounded-xl bg-[#E43136] text-white text-xs font-semibold cursor-pointer"
                >
                  New Chat
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          2. YOUR BOOKS (Dedicated Fixed Panel + Scrollable Book Grid)
      ===================================================================== */}
      {activeHubSection === 'books' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {/* Fixed Sub-Toolbar */}
          <div className="px-3 sm:px-5 py-2.5 border-b border-[#DDDDE3] dark:border-[#2C2C35] bg-[#FAFAFB] dark:bg-[#141418] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {[
                { id: 'uploads', label: 'My Uploads', count: myUploadedBooks.length },
                { id: 'saved', label: 'Saved & Marked', count: mySavedBookObjects.length },
                { id: 'reviewed', label: 'Reviewed', count: myReviews.length },
                { id: 'drafts', label: 'Drafts', count: myDraftBooks.length },
                { id: 'published', label: 'Published', count: myPublishedBooks.length },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setBooksSubTab(tab.id as typeof booksSubTab)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                    booksSubTab === tab.id
                      ? 'bg-[#202020] dark:bg-white text-white dark:text-[#202020]'
                      : 'text-[#6E6E77] hover:text-[#202020] dark:hover:text-white'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="text-[10px] opacity-80">({tab.count})</span>
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-[#6E6E77] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={booksSearchQuery}
                onChange={(e) => setBooksSearchQuery(e.target.value)}
                placeholder="Filter books..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white dark:bg-[#1E1E24] border border-[#DDDDE3] dark:border-[#2C2C35] text-xs"
              />
            </div>
          </div>

          {/* Independently Scrollable Books Area */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5">
            {booksSubTab === 'reviewed' ? (
              myReviews.length === 0 ? (
                <EmptyState
                  title="No Reviews Yet"
                  description="Books you review will appear here."
                  actionLabel="Explore Books"
                  actionTo="/explore"
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {myReviews.map((rev) => {
                    const book = books.find((b) => b.id === rev.bookId);
                    return (
                      <div
                        key={rev.id}
                        className="p-3.5 rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] flex gap-3 bg-white dark:bg-[#1E1E24]"
                      >
                        {book && (
                          <Link
                            to={`/book/${book.id}`}
                            className="w-14 h-20 rounded-lg overflow-hidden shrink-0"
                          >
                            <BookCover book={book} className="w-full h-full" />
                          </Link>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <Link
                              to={book ? `/book/${book.id}` : '/explore'}
                              className="font-bold text-xs sm:text-sm truncate hover:text-[#E43136]"
                            >
                              {book?.title || rev.bookTitle || 'Book'}
                            </Link>
                          </div>
                          <p className="text-xs text-[#6E6E77] line-clamp-2 mt-1">
                            {rev.text}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : (
              (() => {
                const sourceList =
                  booksSubTab === 'uploads'
                    ? myUploadedBooks
                    : booksSubTab === 'saved'
                    ? mySavedBookObjects
                    : booksSubTab === 'drafts'
                    ? myDraftBooks
                    : myPublishedBooks;

                const filtered = sourceList.filter((b) => {
                  if (!booksSearchQuery.trim()) return true;
                  const q = booksSearchQuery.toLowerCase();
                  return (
                    b.title.toLowerCase().includes(q) ||
                    b.authorName.toLowerCase().includes(q)
                  );
                });

                if (filtered.length === 0) {
                  return (
                    <EmptyState
                      title="No Books Found"
                      description={
                        booksSubTab === 'saved'
                          ? 'Save books while browsing to see them here.'
                          : 'Create a book in the Author Studio.'
                      }
                      actionLabel={booksSubTab === 'saved' ? 'Explore' : 'Create Book'}
                      actionTo={booksSubTab === 'saved' ? '/explore' : '/create'}
                    />
                  );
                }

                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {filtered.map((book) => {
                      const isOwner = book.authorId === currentUser.uid;
                      const isSaved = savedSet.has(book.id);
                      return (
                        <div
                          key={book.id}
                          className="p-3 rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] flex gap-3 bg-white dark:bg-[#1E1E24]"
                        >
                          <Link
                            to={`/book/${book.id}`}
                            className="w-16 h-24 rounded-lg overflow-hidden shrink-0"
                          >
                            <BookCover book={book} className="w-full h-full" />
                          </Link>

                          <div className="flex-1 min-w-0 flex flex-col justify-between">
                            <div>
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-[10px] font-bold text-[#E43136] truncate">
                                  {book.category}
                                </span>
                                <span className="text-[10px] uppercase font-semibold text-[#6E6E77]">
                                  {book.status}
                                </span>
                              </div>
                              <Link
                                to={`/book/${book.id}`}
                                className="block font-bold text-xs sm:text-sm truncate hover:text-[#E43136] mt-0.5"
                              >
                                {book.title}
                              </Link>
                              <p className="text-[11px] text-[#6E6E77] truncate">
                                {book.authorName}
                              </p>
                            </div>

                            <div className="flex items-center gap-1.5 pt-2">
                              <Link
                                to={getBookReaderPath(book)}
                                className="px-2.5 py-1 rounded-md bg-[#E43136] text-white text-[11px] font-semibold"
                              >
                                Read
                              </Link>
                              {isOwner ? (
                                <>
                                  <Link
                                    to={`/create?edit=${book.id}`}
                                    className="px-2.5 py-1 rounded-md border border-[#DDDDE3] dark:border-[#2C2C35] text-[11px] font-semibold"
                                  >
                                    Edit
                                  </Link>
                                  <button
                                    type="button"
                                    onClick={() => deleteBook(book.id)}
                                    className="p-1 text-[#DC3545] ml-auto cursor-pointer"
                                    title="Delete"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => toggleSaveBook(book)}
                                  className="px-2.5 py-1 rounded-md border border-[#DDDDE3] dark:border-[#2C2C35] text-[11px] font-semibold cursor-pointer"
                                >
                                  {isSaved ? 'Saved' : 'Save'}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          3. SOCIAL & DISCOVERY (Dedicated Friend Management & Recommendations)
      ===================================================================== */}
      {['friends', 'requests', 'blocked'].includes(activeHubSection) && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <SocialHubTab
            section={activeHubSection === 'requests' ? 'requests' : activeHubSection === 'blocked' ? 'blocked' : 'friends'}
            currentUserId={currentUser.uid}
            currentUser={currentUser}
            allUsers={users}
            friendships={friendships}
            groupInvitations={groupInvitations}
            onAcceptGroupInvitation={async (invitationId, groupId) => {
              try {
                await acceptGroupInvitation(invitationId, groupId);
                setSelectedGroupId(groupId);
                addToast('Joined the group.', 'success');
              } catch {
                addToast('Could not join this group. Please try again.', 'error');
              }
            }}
            onDeclineGroupInvitation={async (invitationId, groupId) => {
              try {
                await declineGroupInvitation(invitationId, groupId);
                addToast('Group invitation declined.', 'info');
              } catch {
                addToast('Could not decline this invitation. Please try again.', 'error');
              }
            }}
            allBooks={books}
            onSendFriendRequest={async (target) => {
              await sendFriendRequest(target);
            }}
            onAcceptFriendRequest={async (friendshipId) => {
              await updateFriendshipStatus(friendshipId, 'accepted');
            }}
            onDeclineFriendRequest={async (friendshipId) => {
              await updateFriendshipStatus(friendshipId, 'rejected');
            }}
            onCancelFriendRequest={async (friendshipId) => {
              await cancelFriendRequest(friendshipId);
            }}
            onRemoveFriendship={async (friendshipId) => {
              await removeFriendship(friendshipId);
            }}
            onStartChat={async (target) => {
              const cId = await startOrGetChat(target);
              if (cId) navigate(`/hub/chats?chatId=${cId}`, { replace: true });
            }}
          />
        </div>
      )}

      {/* =====================================================================
          4. GROUPS (Two-panel layout: Groups List + GroupChatView)
      ===================================================================== */}
      {activeHubSection === 'chats' && chatActivityMode === 'groups' && (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* LEFT PANEL: Group list + Invitations */}
          <div
            className={`w-full lg:w-[31%] lg:min-w-[290px] lg:max-w-[380px] border-r border-[#DDDDE3] dark:border-[#2C2C35] flex flex-col min-h-0 overflow-hidden bg-white dark:bg-[#16161A] ${
              selectedGroupId ? 'hidden lg:flex' : 'flex'
            }`}
          >
            {/* Top Toolbar */}
            <div className="p-3 border-b border-[#DDDDE3] dark:border-[#2C2C35] flex items-center justify-between gap-2 shrink-0">
              <div>
                <h2 className="font-bold text-sm text-[#202020] dark:text-[#F4F4F6]">Reading Groups</h2>
                <p className="text-[11px] text-[#6E6E77]">{myGroups.length} groups joined</p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateGroupModal(true)}
                className="px-2.5 py-1.5 rounded-lg bg-[#E43136] hover:bg-[#C8282D] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New</span>
              </button>
            </div>

            {/* Pending Invitations Banner */}
            {groupInvitations.filter((gi) => gi.status === 'pending').length > 0 && (
              <div className="p-2.5 bg-[#FFF3F4] dark:bg-[#E43136]/10 border-b border-[#E43136]/20 shrink-0 space-y-2">
                <p className="text-xs font-bold text-[#E43136]">Pending Group Invitations</p>
                {groupInvitations
                  .filter((gi) => gi.status === 'pending')
                  .map((inv) => (
                    <div
                      key={inv.id}
                      className="p-2 bg-white dark:bg-[#1E1E24] rounded-lg border border-[#DDDDE3] dark:border-[#2C2C35] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-xs text-[#202020] dark:text-[#F4F4F6] truncate">
                          {inv.groupName}
                        </p>
                        <p className="text-[10px] text-[#6E6E77] truncate">From {inv.inviterName}</p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={groupInviteBusyId === inv.id}
                          onClick={async () => {
                            if (groupInviteBusyId) return;
                            setGroupInviteBusyId(inv.id);
                            try {
                              await acceptGroupInvitation(inv.id, inv.groupId);
                              setSelectedGroupId(inv.groupId);
                              addToast(`Joined group "${inv.groupName}"!`, 'success');
                            } catch {
                              addToast(`Could not join "${inv.groupName}". Please try again.`, 'error');
                            } finally {
                              setGroupInviteBusyId(null);
                            }
                          }}
                          className="px-2 py-1 rounded bg-[#198754] text-white text-[11px] font-semibold cursor-pointer"
                        >
                          {groupInviteBusyId === inv.id ? 'Joining…' : 'Accept'}
                        </button>
                        <button
                          type="button"
                          disabled={groupInviteBusyId === inv.id}
                          onClick={async () => {
                            if (groupInviteBusyId) return;
                            setGroupInviteBusyId(inv.id);
                            try {
                              await declineGroupInvitation(inv.id, inv.groupId);
                              addToast('Declined invitation', 'info');
                            } catch {
                              addToast('Could not decline this invitation. Please try again.', 'error');
                            } finally {
                              setGroupInviteBusyId(null);
                            }
                          }}
                          className="px-2 py-1 rounded border border-[#DDDDE3] text-[#6E6E77] text-[11px] font-semibold cursor-pointer"
                        >
                          {groupInviteBusyId === inv.id ? 'Working…' : 'Decline'}
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}

            {/* Scrollable Groups List */}
            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#F1F1F4] dark:divide-[#2C2C35]">
              {myGroups.length === 0 ? (
                <div className="p-6 text-center space-y-2.5">
                  <div className="w-10 h-10 rounded-full bg-[#FFF3F4] dark:bg-[#E43136]/15 flex items-center justify-center mx-auto text-[#E43136]">
                    <Users className="w-5 h-5" />
                  </div>
                  <p className="text-xs font-semibold text-[#202020] dark:text-[#F4F4F6]">
                    No Reading Groups Yet
                  </p>
                  <p className="text-[11px] text-[#6E6E77]">
                    Create a group to discuss books, share reading goals, and connect with other readers.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowCreateGroupModal(true)}
                    className="px-3.5 py-1.5 rounded-lg bg-[#E43136] text-white text-xs font-semibold cursor-pointer"
                  >
                    Create a Group
                  </button>
                </div>
              ) : (
                myGroups.map((group) => {
                  const isSelected = activeGroup?.id === group.id;
                  const memberCount = group.members?.length || 1;
                  return (
                    <button
                      key={group.id}
                      type="button"
                      onClick={() => setSelectedGroupId(group.id)}
                      className={`w-full px-3.5 py-3 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#FFF3F4] dark:bg-[#E43136]/15 border-l-3 border-l-[#E43136]'
                          : 'hover:bg-[#FAFAFB] dark:hover:bg-[#1E1E24]'
                      }`}
                    >
                      {group.avatarURL ? (
                        <img
                          src={group.avatarURL}
                          alt={group.name}
                          className="w-10 h-10 rounded-full object-cover shrink-0 border border-[#DDDDE3] dark:border-[#2C2C35]"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-[#E43136]/10 text-[#E43136] font-bold flex items-center justify-center shrink-0 border border-[#E43136]/20 text-sm">
                          {group.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs sm:text-sm font-bold text-[#202020] dark:text-[#F4F4F6] truncate">
                            {group.name}
                          </span>
                          <span className="text-[10px] text-[#6E6E77] shrink-0">
                            {formatRelativeChatTime(group.lastMessageAt || group.updatedAt)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <p className="text-xs text-[#6E6E77] truncate">
                            {group.lastMessage || 'No messages yet'}
                          </p>
                          <span className="text-[10px] text-[#6E6E77] shrink-0">
                            {memberCount} {memberCount === 1 ? 'member' : 'members'}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* RIGHT PANEL: Active Group Chat or Empty State */}
          <div
            className={`flex-1 flex flex-col min-h-0 overflow-hidden bg-white dark:bg-[#16161A] ${
              !selectedGroupId && myGroups.length > 0 ? 'hidden lg:flex' : 'flex'
            }`}
          >
            {activeGroup ? (
              <GroupChatView
                group={activeGroup}
                messages={groupMessages}
                currentUserId={currentUser.uid}
                allUsers={users}
                allBooks={books}
                allFriends={acceptedFriends}
                onBack={() => setSelectedGroupId(null)}
                onSendMessage={async (text, options) => {
                  await sendGroupMessage(activeGroup.id, text, options);
                }}
                onReactToMessage={async (groupId, messageId, emoji) => {
                  await reactToGroupMessage(groupId, messageId, emoji);
                }}
                onInviteMember={async (targetUser) => {
                  await inviteUserToGroup(
                    activeGroup.id,
                    activeGroup.name,
                    activeGroup.avatarURL,
                    targetUser
                  );
                  addToast(`Invited ${targetUser.displayName} to group`, 'success');
                }}
                onRemoveMember={async (memberId) => {
                  await removeGroupMember(activeGroup.id, memberId);
                  addToast('Member removed from group', 'info');
                }}
                onLeaveGroup={async () => {
                  await leaveGroup(activeGroup.id);
                  setSelectedGroupId(null);
                  addToast('Left group', 'info');
                }}
                onForwardMessage={async (text, recipientUids) => {
                  await forwardChatMessage(text, recipientUids);
                  addToast('Message forwarded', 'success');
                }}
                onSubmitReport={async (reason, details, targetId) => {
                  await submitReport('user', targetId, 'Group Message', `${reason}: ${details}`);
                  addToast('Report submitted for review', 'info');
                }}
              />
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
                <div className="w-14 h-14 rounded-full bg-[#FFF3F4] dark:bg-[#E43136]/15 flex items-center justify-center text-[#E43136]">
                  <Users className="w-7 h-7" />
                </div>
                <h3 className="text-sm font-bold text-[#202020] dark:text-[#F4F4F6]">
                  Select a Group
                </h3>
                <p className="text-xs text-[#6E6E77] max-w-sm">
                  Choose a reading group from the list or create a new group to read together and discuss books.
                </p>
                <button
                  type="button"
                  onClick={() => setShowCreateGroupModal(true)}
                  className="px-4 py-2 rounded-xl bg-[#E43136] text-white text-xs font-semibold cursor-pointer shadow-sm hover:bg-[#C8282D]"
                >
                  Create New Group
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          5. CO-READING (Synchronized live reader + remote control + discussion)
      ===================================================================== */}
      {activeHubSection === 'reading' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {activeReadingSession ? (
            <SharedReadingSessionView
              session={activeReadingSession}
              book={books.find((b) => b.id === activeReadingSession.bookId) || books[0]}
              chapters={sessionChapters}
              currentUser={currentUser}
              remoteUser={users.find(
                (u) =>
                  u.uid ===
                  (activeReadingSession.hostId === currentUser.uid
                    ? activeReadingSession.participantId
                    : activeReadingSession.hostId)
              )}
              onExitSession={() => navigate('/hub/chats', { replace: true })}
            />
          ) : (
            <div className="flex-1 flex items-center justify-center p-6">
              <EmptyState
                title="No Active Co-Reading Session"
                description="Invite a friend to read a book together with synchronized page turning and real-time discussion!"
                actionLabel="Explore Books"
                actionTo="/explore"
              />
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          4. HISTORY (Dedicated Fixed Panel + Scrollable Compact Rows)
      ===================================================================== */}
      {activeHubSection === 'history' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {/* Fixed Sub-Toolbar */}
          <div className="px-3 sm:px-5 py-2.5 border-b border-[#DDDDE3] dark:border-[#2C2C35] bg-[#FAFAFB] dark:bg-[#141418] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {[
                { id: 'recently_read', label: 'Recently Read', count: recentlyReadItems.length },
                { id: 'recently_viewed', label: 'Recently Viewed', count: recentlyViewedItems.length },
                {
                  id: 'reading_activity',
                  label: 'Reading Activity',
                  count: recentlyReadItems.filter((i) => i.progress.percentage < 100).length,
                },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setHistorySubTab(tab.id as typeof historySubTab)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1 ${
                    historySubTab === tab.id
                      ? 'bg-[#202020] dark:bg-white text-white dark:text-[#202020]'
                      : 'text-[#6E6E77] hover:text-[#202020] dark:hover:text-white'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="text-[10px] opacity-80">({tab.count})</span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  updateUserProfile({ publicActivity: !currentUser.publicActivity })
                }
                className="px-2.5 py-1.5 rounded-lg border border-[#DDDDE3] dark:border-[#2C2C35] bg-white dark:bg-[#1E1E24] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {currentUser.publicActivity ? (
                  <>
                    <Globe className="w-3.5 h-3.5 text-[#198754]" /> Public
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5 text-[#6E6E77]" /> Private
                  </>
                )}
              </button>

              <div className="relative w-44 sm:w-52">
                <Search className="w-3.5 h-3.5 text-[#6E6E77] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={historySearchQuery}
                  onChange={(e) => setHistorySearchQuery(e.target.value)}
                  placeholder="Filter history..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white dark:bg-[#1E1E24] border border-[#DDDDE3] dark:border-[#2C2C35] text-xs"
                />
              </div>
            </div>
          </div>

          {/* Independently Scrollable History List */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5">
            {(() => {
              const rawItems =
                historySubTab === 'recently_read'
                  ? recentlyReadItems
                  : historySubTab === 'reading_activity'
                  ? recentlyReadItems.filter((i) => i.progress.percentage < 100)
                  : recentlyViewedItems;

              const filtered = rawItems.filter((item) => {
                if (!historySearchQuery.trim()) return true;
                const q = historySearchQuery.toLowerCase();
                return (
                  item.book.title.toLowerCase().includes(q) ||
                  item.book.authorName.toLowerCase().includes(q)
                );
              });

              if (filtered.length === 0) {
                return (
                  <EmptyState
                    title="No History Yet"
                    description="Books you read or open will appear here."
                    actionLabel="Explore"
                    actionTo="/explore"
                  />
                );
              }

              return (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filtered.map(({ book, progress, accessedAt }) => {
                    const pct = progress?.percentage ?? 0;
                    return (
                      <div
                        key={`${book.id}-${accessedAt}`}
                        className="p-3 rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] bg-white dark:bg-[#1E1E24] flex items-center gap-3"
                      >
                        <Link
                          to={`/book/${book.id}`}
                          className="w-12 h-16 rounded-lg overflow-hidden shrink-0"
                        >
                          <BookCover book={book} className="w-full h-full" />
                        </Link>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <Link
                              to={`/book/${book.id}`}
                              className="font-bold text-xs sm:text-sm truncate hover:text-[#E43136]"
                            >
                              {book.title}
                            </Link>
                            <span className="text-[10px] text-[#6E6E77] shrink-0">
                              {formatRelativeChatTime(accessedAt)}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#6E6E77] truncate">
                            {book.authorName}
                          </p>
                          <div className="flex items-center gap-2 mt-1.5">
                            <div className="flex-1 h-1.5 bg-[#FAFAFB] dark:bg-[#141418] rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[#E43136] rounded-full"
                                style={{ width: `${Math.min(100, pct)}%` }}
                              />
                            </div>
                            <span className="text-[10px] font-bold text-[#E43136] tabular-nums">
                              {pct}%
                            </span>
                          </div>
                        </div>

                        <Link
                          to={getBookReaderPath(book)}
                          className="px-3 py-1.5 rounded-lg bg-[#E43136] text-white text-xs font-semibold shrink-0"
                        >
                          Read
                        </Link>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 1: NEW CHAT USER SEARCH
      ===================================================================== */}
      {showNewChatModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1E1E24] rounded-2xl border border-[#DDDDE3] dark:border-[#2C2C35] w-full max-w-md overflow-hidden shadow-xl flex flex-col max-h-[75vh]">
            <div className="p-3.5 border-b border-[#DDDDE3] dark:border-[#2C2C35] flex items-center justify-between">
              <h3 className="font-bold text-sm text-[#202020] dark:text-[#F4F4F6]">
                New Message
              </h3>
              <button
                type="button"
                onClick={() => setShowNewChatModal(false)}
                className="p-1 text-[#6E6E77] hover:text-[#202020] dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-[#DDDDE3] dark:border-[#2C2C35]">
              <input
                type="text"
                autoFocus
                value={newChatSearchQuery}
                onChange={(e) => setNewChatSearchQuery(e.target.value)}
                placeholder="Search by name or @username..."
                className="w-full px-3 py-2 rounded-lg bg-[#FAFAFB] dark:bg-[#141418] border border-[#DDDDE3] dark:border-[#2C2C35] text-xs focus:outline-none focus:border-[#E43136]"
              />
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#F1F1F4] dark:divide-[#2C2C35]">
              {newChatUsers.map((u) => {
                const rel = getUserRelationship(u.uid);
                const isDisabled = rel.isBlockedByMe || rel.hasBlockedMe;
                return (
                  <div
                    key={u.uid}
                    onClick={() => {
                      if (!isDisabled && startingChatWithUid !== u.uid) {
                        handleStartConversationWithUser(u);
                      }
                    }}
                    className={`p-3 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isDisabled
                        ? 'opacity-40 cursor-not-allowed'
                        : 'hover:bg-[#FAFAFB] dark:hover:bg-[#25252D] active:bg-[#FFF3F4] dark:active:bg-[#E43136]/15'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <UserAvatar user={u} size="sm" showPresence />
                      <div className="min-w-0">
                        <p className="font-bold text-xs text-[#202020] dark:text-[#F4F4F6] truncate">
                          {u.displayName}
                        </p>
                        <p className="text-[11px] text-[#6E6E77] truncate">@{u.username}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isDisabled || startingChatWithUid === u.uid}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleStartConversationWithUser(u);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#E43136] disabled:opacity-40 text-white text-xs font-semibold shrink-0 cursor-pointer"
                    >
                      {startingChatWithUid === u.uid ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        'Chat'
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 2: SHARE BOOK IN CHAT
      ===================================================================== */}
      {showBookShareModal && activeChat && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1E1E24] rounded-2xl border border-[#DDDDE3] dark:border-[#2C2C35] w-full max-w-md overflow-hidden shadow-xl flex flex-col max-h-[75vh]">
            <div className="p-3.5 border-b border-[#DDDDE3] dark:border-[#2C2C35] flex items-center justify-between">
              <h3 className="font-bold text-sm">Share Book</h3>
              <button
                type="button"
                onClick={() => setShowBookShareModal(false)}
                className="p-1 text-[#6E6E77] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 border-b border-[#DDDDE3] dark:border-[#2C2C35]">
              <input
                type="text"
                value={bookShareSearch}
                onChange={(e) => setBookShareSearch(e.target.value)}
                placeholder="Search books..."
                className="w-full px-3 py-2 rounded-lg bg-[#FAFAFB] dark:bg-[#141418] border border-[#DDDDE3] dark:border-[#2C2C35] text-xs"
              />
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-[#F1F1F4] dark:divide-[#2C2C35]">
              {books
                .filter((b) => b.status === 'published')
                .filter((b) =>
                  !bookShareSearch.trim()
                    ? true
                    : b.title.toLowerCase().includes(bookShareSearch.toLowerCase())
                )
                .slice(0, 20)
                .map((b) => (
                  <div
                    key={b.id}
                    className="p-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-11 rounded overflow-hidden shrink-0">
                        <BookCover book={b} className="w-full h-full" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-xs truncate">{b.title}</p>
                        <p className="text-[11px] text-[#6E6E77] truncate">{b.authorName}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPendingAttachment({
                          type: 'book',
                          label: b.title,
                          url: b.id,
                          extra: b.coverURL,
                        });
                        setShowBookShareModal(false);
                        textareaRef.current?.focus();
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#E43136] text-white text-xs font-semibold shrink-0 cursor-pointer"
                    >
                      Attach
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 3: IMAGE LIGHTBOX
      ===================================================================== */}
      {lightboxImageUrl && (
        <div
          onClick={() => setLightboxImageUrl(null)}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
        >
          <img
            src={lightboxImageUrl}
            alt="Attachment"
            className="max-w-full max-h-[85vh] rounded-xl object-contain"
          />
        </div>
      )}

      {/* =====================================================================
          MODAL 4: CREATE GROUP MODAL
      ===================================================================== */}
      <CreateGroupModal
        isOpen={showCreateGroupModal}
        onClose={() => setShowCreateGroupModal(false)}
        friends={acceptedFriends}
        allUsers={users}
        onCreateGroup={async (name, desc, avatar, invitees) => {
          const gId = await createGroup(name, desc, avatar, invitees);
          setSelectedGroupId(gId);
        }}
      />

      {/* =====================================================================
          MODAL 5: EDIT NICKNAME MODAL
      ===================================================================== */}
      {showChatCardCustomizer && <ChatCardCustomizerModal user={currentUser} style={parseChatCardStyle(currentUser.chatCardStyle)} onClose={() => setShowChatCardCustomizer(false)} onSave={async (style) => { await updateUserProfile({ chatCardStyle: style ? JSON.stringify(style) : '' }); }} />}
      {nicknameModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#16161D] border border-[#DDDDE3] dark:border-[#2A2A36] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3 pb-2 border-b border-black/5 dark:border-white/5">
              <div className="flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-[#E43136]" />
                <h3 className="text-sm font-bold text-[#202020] dark:text-white">
                  Set Contact Nickname
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setNicknameModal(null)}
                className="p-1 rounded-md text-[#8E8E98] hover:text-black dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#6E6E77] dark:text-[#9E9EA8] mb-3">
              Custom nickname for <strong className="text-[#202020] dark:text-white">{nicknameModal.partnerName}</strong>. Only you will see this nickname.
            </p>

            <input
              type="text"
              value={nicknameInput}
              onChange={(e) => setNicknameInput(e.target.value)}
              placeholder="e.g. Muzammil 👑 or Bestie"
              maxLength={40}
              className="w-full px-3.5 py-2 text-xs rounded-xl border border-[#DDDDE3] dark:border-[#2A2A36] bg-[#FAFAFB] dark:bg-[#121217] text-[#202020] dark:text-white focus:outline-none focus:border-[#E43136] mb-4"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  setChatNickname(nicknameModal.chatId, nicknameModal.partnerUid, nicknameInput.trim());
                  setNicknameModal(null);
                }
              }}
            />

            <div className="flex items-center justify-between gap-2">
              {nicknameModal.currentNickname ? (
                <button
                  type="button"
                  onClick={() => {
                    setChatNickname(nicknameModal.chatId, nicknameModal.partnerUid, '');
                    setNicknameModal(null);
                  }}
                  className="text-xs text-red-500 hover:underline cursor-pointer"
                >
                  Remove Nickname
                </button>
              ) : <div />}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setNicknameModal(null)}
                  className="px-3 py-1.5 rounded-xl border border-[#DDDDE3] dark:border-[#2A2A36] text-xs font-semibold text-[#6E6E77] hover:text-black dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setChatNickname(nicknameModal.chatId, nicknameModal.partnerUid, nicknameInput.trim());
                    setNicknameModal(null);
                  }}
                  className="px-4 py-1.5 rounded-xl bg-[#E43136] hover:bg-[#D92D32] text-xs font-bold text-white shadow-xs cursor-pointer"
                >
                  Save Nickname
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 6: DELETE CHAT CONFIRMATION MODAL
      ===================================================================== */}
      {deleteConfirmChat && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#16161D] border border-red-500/30 p-5 shadow-2xl text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-10 rounded-full bg-red-500/10 text-red-600 dark:text-red-400 mx-auto mb-3 flex items-center justify-center">
              <Trash2 className="w-5 h-5" />
            </div>

            <h3 className="text-sm font-bold text-[#202020] dark:text-white mb-1.5">
              Delete Conversation?
            </h3>

            <p className="text-xs text-[#6E6E77] dark:text-[#9E9EA8] mb-5 leading-relaxed">
              Are you sure you want to delete your conversation with <strong className="text-[#202020] dark:text-white">{deleteConfirmChat.partnerName}</strong>? All message history will be removed.
            </p>

            <div className="flex items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteConfirmChat(null)}
                className="flex-1 py-2 px-3 rounded-xl border border-[#DDDDE3] dark:border-[#2A2A36] text-xs font-semibold text-[#6E6E77] hover:text-black dark:hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const targetId = deleteConfirmChat.chatId;
                  setDeleteConfirmChat(null);
                  await deleteChat(targetId);
                  if (selectedChatId === targetId) {
                    setSelectedChatId(null);
                  }
                }}
                className="flex-1 py-2 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                Delete Chat
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
};
