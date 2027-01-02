import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ArrowLeft,
  Users,
  Info,
  UserPlus,
  Shield,
  ShieldOff,
  LogOut,
  X,
  Trash2,
  Crown,
  Search,
  Pencil,
  Check,
  Camera,
  Pin,
  AtSign,
  Sliders,
  Palette,
} from 'lucide-react';
import {
  collection,
  doc,
  onSnapshot,
  setDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../../services/firebase/firebaseConfig';
import {
  Group,
  GroupMessage,
  UserProfile,
  Book,
  ChatMessage,
  ChatMessageReply,
  ChatWallpaperConfig,
  ChatBubbleColors,
} from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';
import { ChatComposer } from '../chat/ChatComposer';
import { MessageBubble } from '../chat/MessageBubble';
import { buildReplyPreview, formatReplyDisplay } from '../chat/chatMessageAttachments';
import { ForwardModal } from '../chat/ForwardModal';
import { ReportModal } from '../chat/ReportModal';
import { ChatSizeModal } from '../chat/ChatSizeModal';
import { ChatWallpaperModal } from '../chat/ChatWallpaperModal';

interface GroupChatViewProps {
  group: Group;
  messages: GroupMessage[];
  currentUserId: string;
  allUsers: UserProfile[];
  allBooks: Book[];
  allFriends: UserProfile[];
  onBack?: () => void;
  onSendMessage: (text: string, options?: any) => Promise<void>;
  onReactToMessage?: (groupId: string, messageId: string, emoji: string) => Promise<void>;
  onEditMessage?: (groupId: string, messageId: string, newText: string) => Promise<void>;
  onUnsendMessage?: (groupId: string, messageId: string) => Promise<void>;
  onInviteMember: (targetUser: UserProfile) => Promise<void>;
  onRemoveMember: (memberId: string) => Promise<void>;
  onToggleAdmin?: (memberId: string, makeAdmin: boolean) => Promise<void>;
  onUpdateGroup?: (updates: { name?: string; description?: string; avatarURL?: string }) => Promise<void>;
  onLeaveGroup: () => Promise<void>;
  onDeleteGroup?: () => Promise<void>;
  onForwardMessage: (messageText: string, recipientUids: string[]) => Promise<void>;
  onSubmitReport: (reason: string, details: string, targetId: string) => Promise<void>;
}

export const GroupChatView: React.FC<GroupChatViewProps> = ({
  group,
  messages,
  currentUserId,
  allUsers,
  allBooks,
  allFriends,
  onBack,
  onSendMessage,
  onReactToMessage,
  onEditMessage,
  onUnsendMessage,
  onInviteMember,
  onRemoveMember,
  onToggleAdmin,
  onUpdateGroup,
  onLeaveGroup,
  onDeleteGroup,
  onForwardMessage,
  onSubmitReport,
}) => {
  const [infoOpen, setInfoOpen] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteSearch, setInviteSearch] = useState('');
  const [replyingTo, setReplyingTo] = useState<ChatMessageReply | null>(null);
  const [forwardModalOpen, setForwardModalOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [selectedMessageForForward, setSelectedMessageForForward] = useState<ChatMessage | null>(null);
  const [selectedMessageForReport, setSelectedMessageForReport] = useState<ChatMessage | null>(null);

  // Search & Pin & Mention & Display Size
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [mentionPickerOpen, setMentionPickerOpen] = useState(false);
  const [pinnedMessageId, setPinnedMessageId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(`rc_group_pin_${group.id}`);
    } catch {
      return null;
    }
  });
  const [sizeModalOpen, setSizeModalOpen] = useState(false);
  const [chatTextScale, setChatTextScale] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('rc_chat_text_scale'));
      if (saved >= 10 && saved <= 18) return saved;
    } catch {}
    return typeof window !== 'undefined' && window.innerWidth < 768 ? 11 : 13;
  });
  const [bubbleDensity, setBubbleDensity] = useState<'compact' | 'normal' | 'comfortable'>(() => {
    try {
      const saved = localStorage.getItem('rc_chat_bubble_density');
      if (saved === 'compact' || saved === 'normal' || saved === 'comfortable') return saved;
    } catch {}
    return typeof window !== 'undefined' && window.innerWidth < 768 ? 'compact' : 'normal';
  });

  // Group Info Edit state
  const [isEditingInfo, setIsEditingInfo] = useState(false);
  const [editName, setEditName] = useState(group.name);
  const [editDesc, setEditDesc] = useState(group.description || '');
  const [savingInfo, setSavingInfo] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [localDeletedIds, setLocalDeletedIds] = useState<Set<string>>(new Set());

  // Wallpaper & Theme state (shared "all" or local "me")
  const [wallpaperModalOpen, setWallpaperModalOpen] = useState(false);
  const [sharedTheme, setSharedTheme] = useState<{
    wallpaper: ChatWallpaperConfig;
    bubbleColors: ChatBubbleColors;
  }>({
    wallpaper: { type: 'default', value: '', brightness: 100 },
    bubbleColors: { outgoing: '#E43136', incoming: '' },
  });
  const [localThemeOverride, setLocalThemeOverride] = useState<{
    wallpaper: ChatWallpaperConfig;
    bubbleColors: ChatBubbleColors;
  } | null>(() => {
    try {
      const raw = localStorage.getItem(`rc_group_theme_${group.id}`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  // Member seen-by & typing states
  const [memberStates, setMemberStates] = useState<
    Record<string, { lastReadMessageId?: string; isTyping?: boolean; updatedAtMs?: number }>
  >({});
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSentRef = useRef(false);
  const lastMarkedReadRef = useRef<string>('');

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const scrollGroupToBottom = (smooth = false) => {
    const el = scrollContainerRef.current;
    if (el) {
      requestAnimationFrame(() => {
        el.scrollTo({
          top: el.scrollHeight,
          behavior: smooth ? 'smooth' : 'auto',
        });
      });
    } else {
      messagesEndRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
    }
  };

  useEffect(() => {
    setEditName(group.name);
    setEditDesc(group.description || '');
    setIsEditingInfo(false);
    setConfirmDeleteOpen(false);
    lastMarkedReadRef.current = '';
    try {
      setPinnedMessageId(localStorage.getItem(`rc_group_pin_${group.id}`));
      const rawTheme = localStorage.getItem(`rc_group_theme_${group.id}`);
      setLocalThemeOverride(rawTheme ? JSON.parse(rawTheme) : null);
    } catch {
      setPinnedMessageId(null);
      setLocalThemeOverride(null);
    }
  }, [group.id, group.name, group.description]);

  // Subscribe to group memberState (seen-by, typing, and shared theme)
  useEffect(() => {
    if (!group.id) return;
    const unsub = onSnapshot(
      collection(db, 'groups', group.id, 'memberState'),
      (snap) => {
        const nextStates: Record<string, { lastReadMessageId?: string; isTyping?: boolean; updatedAtMs?: number }> = {};
        snap.docs.forEach((d) => {
          const data = d.data() || {};
          if (d.id === 'theme') {
            if (data.wallpaper || data.bubbleColors) {
              setSharedTheme({
                wallpaper: data.wallpaper || { type: 'default', value: '', brightness: 100 },
                bubbleColors: data.bubbleColors || { outgoing: '#E43136', incoming: '' },
              });
            }
            return;
          }
          const ts = data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now();
          nextStates[d.id] = {
            lastReadMessageId: typeof data.lastReadMessageId === 'string' ? data.lastReadMessageId : undefined,
            isTyping: Boolean(data.isTyping),
            updatedAtMs: ts,
          };
        });
        setMemberStates(nextStates);
      },
      () => {}
    );
    return () => unsub();
  }, [group.id]);

  // Active typing users (other members who typed within last 10s)
  const typingMembers = useMemo(() => {
    const now = Date.now();
    return Object.entries(memberStates)
      .filter(([uid, st]) => uid !== currentUserId && st.isTyping && (!st.updatedAtMs || now - st.updatedAtMs < 12000))
      .map(([uid]) => allUsers.find((u) => u.uid === uid))
      .filter((u): u is UserProfile => Boolean(u));
  }, [memberStates, currentUserId, allUsers]);

  // Map messageId -> members whose lastReadMessageId equals this messageId
  const seenByMessageMap = useMemo(() => {
    const map: Record<string, UserProfile[]> = {};
    Object.entries(memberStates).forEach(([uid, st]) => {
      if (uid === currentUserId || !st.lastReadMessageId) return;
      const user = allUsers.find((u) => u.uid === uid);
      if (!user) return;
      if (!map[st.lastReadMessageId]) map[st.lastReadMessageId] = [];
      map[st.lastReadMessageId].push(user);
    });
    return map;
  }, [memberStates, currentUserId, allUsers]);

  const activeWallpaper = localThemeOverride?.wallpaper || sharedTheme.wallpaper;
  const activeBubbleColors = localThemeOverride?.bubbleColors || sharedTheme.bubbleColors;

  const getGroupWallpaperStyle = (): React.CSSProperties => {
    const wp = activeWallpaper;
    if (wp.type === 'solid') return { backgroundColor: wp.value };
    if (wp.type === 'preset') {
      if (wp.value === 'pattern_library') {
        return {
          backgroundImage: 'radial-gradient(rgba(228,49,54,0.15) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        };
      }
      if (wp.value === 'pattern_parchment') return { background: 'linear-gradient(135deg, #FBF8F1 0%, #F5EEDB 100%)' };
      if (wp.value === 'pattern_crimson_haze') return { background: 'linear-gradient(135deg, rgba(228,49,54,0.06) 0%, transparent 60%)' };
      if (wp.value === 'pattern_constellations') {
        return {
          backgroundColor: '#09090D',
          backgroundImage: 'radial-gradient(rgba(255,255,255,0.18) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        };
      }
      if (wp.value === 'pattern_berry_aurora') return { background: 'linear-gradient(135deg, #1E102E 0%, #131B3A 50%, #0E1F2E 100%)' };
      if (wp.value === 'pattern_sunset_velvet') return { background: 'linear-gradient(135deg, #2A121D 0%, #1D122B 55%, #0F172A 100%)' };
    }
    if (wp.type === 'custom' && wp.value) {
      return {
        backgroundImage: `url(${wp.value})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      };
    }
    return {};
  };

  const wallpaperBrightness = typeof activeWallpaper.brightness === 'number' ? activeWallpaper.brightness : 100;
  const wallpaperBrightnessOverlay =
    wallpaperBrightness === 100
      ? undefined
      : wallpaperBrightness < 100
      ? `rgba(0, 0, 0, ${Math.min(0.8, Math.max(0, (100 - wallpaperBrightness) / 100)).toFixed(2)})`
      : `rgba(255, 255, 255, ${Math.min(0.45, Math.max(0, (wallpaperBrightness - 100) / 100)).toFixed(2)})`;

  const handleGroupTypingChange = (isTyping: boolean) => {
    if (!group.id || !currentUserId) return;
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    if (isTyping) {
      typingTimeoutRef.current = setTimeout(() => {
        lastTypingSentRef.current = false;
        void setDoc(
          doc(db, 'groups', group.id, 'memberState', currentUserId),
          { uid: currentUserId, isTyping: false, updatedAt: serverTimestamp() },
          { merge: true }
        ).catch(() => {});
      }, 4000);
    }
    if (lastTypingSentRef.current === isTyping) return;
    lastTypingSentRef.current = isTyping;
    void setDoc(
      doc(db, 'groups', group.id, 'memberState', currentUserId),
      { uid: currentUserId, isTyping, updatedAt: serverTimestamp() },
      { merge: true }
    ).catch(() => {});
  };

  const handleSelectGroupTheme = async (
    wallpaper: ChatWallpaperConfig,
    bubbleColors: ChatBubbleColors,
    scope: 'all' | 'me'
  ) => {
    if (scope === 'me') {
      const next = { wallpaper, bubbleColors };
      setLocalThemeOverride(next);
      try {
        localStorage.setItem(`rc_group_theme_${group.id}`, JSON.stringify(next));
      } catch {}
    } else {
      setLocalThemeOverride(null);
      try {
        localStorage.removeItem(`rc_group_theme_${group.id}`);
      } catch {}
      setSharedTheme({ wallpaper, bubbleColors });
      await setDoc(
        doc(db, 'groups', group.id, 'memberState', 'theme'),
        { wallpaper, bubbleColors, updatedBy: currentUserId, updatedAt: serverTimestamp() },
        { merge: true }
      ).catch(() => {});
      const me = allUsers.find((u) => u.uid === currentUserId);
      const myName = me?.displayName || 'Someone';
      await onSendMessage(`🎨 ${myName} changed the group theme & wallpaper`).catch(() => {});
    }
  };

  const lastMessageId = messages.length > 0 ? messages[messages.length - 1].id : '';
  useEffect(() => {
    if (!searchQuery.trim()) {
      scrollGroupToBottom(true);
    }
  }, [messages.length, lastMessageId, typingMembers.length, group.id, searchQuery]);

  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;
    const onResize = () => {
      if (!searchQuery.trim()) {
        scrollGroupToBottom(false);
      }
    };
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, [group.id, searchQuery]);

  useEffect(() => {
    if (!group.id || !currentUserId || messages.length === 0) return;
    const latest = messages[messages.length - 1];
    if (!latest?.id || lastMarkedReadRef.current === latest.id) return;
    lastMarkedReadRef.current = latest.id;
    void setDoc(
      doc(db, 'groups', group.id, 'memberState', currentUserId),
      { uid: currentUserId, lastReadMessageId: latest.id, updatedAt: serverTimestamp() },
      { merge: true }
    ).catch(() => {});
  }, [group.id, currentUserId, messages]);

  const isAdmin = group.admins.includes(currentUserId) || group.creatorId === currentUserId;
  const isCreator = group.creatorId === currentUserId;
  const isMember = group.members.includes(currentUserId);

  const userMap = useMemo(() => {
    const map = new Map<string, UserProfile>();
    allUsers.forEach((u) => map.set(u.uid, u));
    return map;
  }, [allUsers]);

  const activeMembers = useMemo(
    () => group.members.map((uid) => userMap.get(uid)).filter(Boolean) as UserProfile[],
    [group.members, userMap]
  );
  const pendingInvitees = useMemo(
    () => group.pendingInvitees.map((uid) => userMap.get(uid)).filter(Boolean) as UserProfile[],
    [group.pendingInvitees, userMap]
  );

  const friendUidSet = useMemo(() => new Set(allFriends.map((f) => f.uid)), [allFriends]);
  const nonMemberCandidates = useMemo(
    () =>
      allUsers
        .filter(
          (u) =>
            !group.members.includes(u.uid) &&
            !group.pendingInvitees.includes(u.uid) &&
            (u.displayName.toLowerCase().includes(inviteSearch.toLowerCase()) ||
              u.username.toLowerCase().includes(inviteSearch.toLowerCase()))
        )
        .sort((a, b) => Number(friendUidSet.has(b.uid)) - Number(friendUidSet.has(a.uid))),
    [allUsers, group.members, group.pendingInvitees, inviteSearch, friendUidSet]
  );

  const visibleMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return messages.filter((m) => {
      if (localDeletedIds.has(m.id)) return false;
      if (!q) return true;
      return (
        (m.text || '').toLowerCase().includes(q) ||
        (m.senderName || '').toLowerCase().includes(q) ||
        (m.bookAttachment?.title || '').toLowerCase().includes(q)
      );
    });
  }, [messages, searchQuery, localDeletedIds]);

  const pinnedMessage = useMemo(
    () => (pinnedMessageId ? messages.find((m) => m.id === pinnedMessageId && !m.isDeletedForEveryone) : undefined),
    [messages, pinnedMessageId]
  );

  const scrollToMessage = (messageId: string) => {
    const el = document.getElementById(`msg_${messageId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('ring-2', 'ring-[#E43136]/60', 'rounded-2xl');
    setTimeout(() => el.classList.remove('ring-2', 'ring-[#E43136]/60', 'rounded-2xl'), 1400);
  };

  const handleTogglePin = (msg: ChatMessage) => {
    const next = pinnedMessageId === msg.id ? null : msg.id;
    setPinnedMessageId(next);
    try {
      if (next) localStorage.setItem(`rc_group_pin_${group.id}`, next);
      else localStorage.removeItem(`rc_group_pin_${group.id}`);
    } catch {}
  };

  const handleGroupAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUpdateGroup) return;
    if (file.size > 5 * 1024 * 1024) return;
    setUploadingAvatar(true);
    try {
      const { uploadFileToRedcoverStorage } = await import('../../services/firebase/storageService');
      const url = await uploadFileToRedcoverStorage('chat_attachments', 'group_avatars', file);
      await onUpdateGroup({ avatarURL: url });
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSaveGroupInfo = async () => {
    if (!onUpdateGroup || !editName.trim()) return;
    setSavingInfo(true);
    try {
      await onUpdateGroup({ name: editName.trim(), description: editDesc.trim() });
      setIsEditingInfo(false);
    } finally {
      setSavingInfo(false);
    }
  };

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

  return (
    <div className="flex-1 h-full flex flex-col relative overflow-hidden bg-[#FAFAFB] dark:bg-[#0B0B10]">
      {/* Group Header */}
      <div className="h-14 shrink-0 px-3 sm:px-4 border-b border-[#E5E5EB] dark:border-[#22222A] bg-white/95 dark:bg-[#121217]/95 backdrop-blur-md flex items-center justify-between gap-2 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="p-1.5 -ml-1 rounded-xl text-[#6E6E77] hover:text-[#202020] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
              title="Back to groups"
              aria-label="Back to groups"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setInfoOpen((prev) => !prev)}
            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
          >
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-gradient-to-br from-[#E43136] to-[#EC4899] text-white flex items-center justify-center font-bold text-sm shrink-0 overflow-hidden shadow-xs ring-2 ring-[#E43136]/15">
              {group.avatarURL ? (
                <img src={group.avatarURL} alt={group.name} className="w-full h-full object-cover" />
              ) : (
                <Users className="w-4 h-4 sm:w-5 sm:h-5" />
              )}
            </div>

            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#202020] dark:text-[#F4F4F6] truncate group-hover:text-[#E43136] transition-colors">
                {group.name}
              </h3>
              <p className="text-[11px] text-[#6E6E77] dark:text-[#9E9EA8] truncate">
                {group.members.length} member{group.members.length === 1 ? '' : 's'}
                {group.pendingInvitees.length > 0 && ` · ${group.pendingInvitees.length} pending`}
              </p>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              setSearchOpen((prev) => !prev);
              if (searchOpen) setSearchQuery('');
            }}
            className={`p-2 rounded-xl transition-colors cursor-pointer ${
              searchOpen
                ? 'bg-[#FFF3F4] text-[#E43136] dark:bg-[#E43136]/15'
                : 'text-[#6E6E77] hover:text-[#202020] dark:hover:text-white hover:bg-[#F1F1F4] dark:hover:bg-[#1C1C24]'
            }`}
            title="Search messages"
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setWallpaperModalOpen(true)}
            className="p-2 rounded-xl text-[#6E6E77] hover:text-[#E43136] hover:bg-[#F1F1F4] dark:hover:bg-[#1C1C24] transition-colors cursor-pointer"
            title="Theme & Wallpaper"
            aria-label="Theme & Wallpaper"
          >
            <Palette className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setSizeModalOpen(true)}
            className="p-2 rounded-xl text-[#6E6E77] hover:text-[#202020] dark:hover:text-white hover:bg-[#F1F1F4] dark:hover:bg-[#1C1C24] transition-colors cursor-pointer"
            title="Bubble Size"
          >
            <Sliders className="w-4 h-4" />
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowInviteModal(true)}
              className="px-2.5 py-1.5 rounded-xl bg-[#FFF3F4] text-[#E43136] dark:bg-[#E43136]/15 hover:bg-[#E43136] hover:text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Invite</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setInfoOpen(!infoOpen)}
            className={`p-2 rounded-xl transition-colors cursor-pointer ${
              infoOpen
                ? 'bg-[#FFF3F4] text-[#E43136] dark:bg-[#E43136]/15'
                : 'text-[#6E6E77] hover:text-[#202020] dark:hover:text-white hover:bg-[#F1F1F4] dark:hover:bg-[#1C1C24]'
            }`}
            title="Group Info"
          >
            <Info className="w-4 h-4" />
          </button>

          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="hidden md:inline-flex p-2 rounded-xl text-[#6E6E77] hover:text-[#E43136] hover:bg-[#F1F1F4] dark:hover:bg-[#1C1C24] transition-colors cursor-pointer"
              title="Close group"
              aria-label="Close group"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* In-Chat Search Bar */}
      {searchOpen && (
        <div className="px-3 py-2 bg-white dark:bg-[#14141B] border-b border-[#E5E5EB] dark:border-[#22222A] flex items-center gap-2 z-10">
          <Search className="w-3.5 h-3.5 text-[#8E8E98] shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search messages, members, or books..."
            autoFocus
            className="flex-1 bg-transparent text-xs text-[#202020] dark:text-white outline-none placeholder:text-[#8E8E98]"
          />
          {searchQuery && (
            <span className="text-[10px] text-[#8E8E98] shrink-0">
              {visibleMessages.length} found
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSearchOpen(false);
            }}
            className="p-1 rounded-lg text-[#8E8E98] hover:text-[#202020] dark:hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Pinned Message Banner */}
      {pinnedMessage && (() => {
        const pinDisplay = formatReplyDisplay({
          id: pinnedMessage.id,
          text: pinnedMessage.text,
          senderId: pinnedMessage.senderId,
        });
        return (
          <div
            onClick={() => scrollToMessage(pinnedMessage.id)}
            className="rc-pinned-banner shrink-0 px-3 py-1.5 bg-[#FFF6F6] dark:bg-[#22161B] border-b border-[#E43136]/25 flex items-center justify-between gap-2 cursor-pointer z-10"
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <Pin className="w-3.5 h-3.5 text-[#E43136] shrink-0" />
              <span className="text-[10px] font-bold text-[#E43136] shrink-0">
                Pinned · {pinnedMessage.senderName}
              </span>
              <span className="rc-pinned-text text-xs text-[#22222A] dark:text-[#F0F0F5] truncate min-w-0 flex-1">
                {pinDisplay.text || 'Pinned message'}
              </span>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPinnedMessageId(null);
                try {
                  localStorage.removeItem(`rc_group_pin_${group.id}`);
                } catch {}
              }}
              className="p-1 rounded text-[#8E8E98] hover:text-[#E43136] cursor-pointer shrink-0"
              title="Unpin"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        );
      })()}

      {/* Main Body */}
      <div className="flex-1 flex overflow-hidden relative bg-[#FAFAFB] dark:bg-[#0E0E12]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 transition-all duration-300"
          style={{
            ...getGroupWallpaperStyle(),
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
        {/* Messages Stream */}
        <div
          ref={scrollContainerRef}
          className="relative z-10 flex-1 min-w-0 min-h-0 overflow-y-auto overscroll-contain px-2.5 py-3 sm:px-4 sm:py-4 flex flex-col"
        >
          <div className="mt-auto w-full space-y-1.5">
            {visibleMessages.length === 0 ? (
              <div className="text-center py-12 px-4 space-y-3">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#E43136]/15 to-[#EC4899]/15 text-[#E43136] flex items-center justify-center mx-auto">
                  <Users className="w-7 h-7" />
                </div>
                <div>
                  <p className="font-bold text-sm text-[#202020] dark:text-white">
                    {searchQuery ? 'No matching messages' : `Welcome to ${group.name}!`}
                  </p>
                  <p className="text-xs text-[#8E8E98] mt-1 max-w-xs mx-auto">
                    {searchQuery
                      ? 'Try another keyword or clear search.'
                      : 'Send photos, voice notes, 1x/2x secure snaps, or RedCode books.'}
                  </p>
                </div>
                {!searchQuery && isMember && (
                  <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => onSendMessage('📚 What book is everyone reading right now?')}
                      className="px-3 py-1.5 rounded-full bg-white dark:bg-[#1C1C26] border border-[#E5E5EB] dark:border-[#2C2C3A] text-[11px] font-semibold text-[#202020] dark:text-white hover:border-[#E43136] cursor-pointer"
                    >
                      📖 Current Reads?
                    </button>
                    <button
                      type="button"
                      onClick={() => onSendMessage('⭐ Drop your top book recommendation!')}
                      className="px-3 py-1.5 rounded-full bg-white dark:bg-[#1C1C26] border border-[#E5E5EB] dark:border-[#2C2C3A] text-[11px] font-semibold text-[#202020] dark:text-white hover:border-[#E43136] cursor-pointer"
                    >
                      ⭐ Recommendations
                    </button>
                  </div>
                )}
              </div>
            ) : (
              visibleMessages.map((msg) => {
                const isOwn = msg.senderId === currentUserId;
                const senderUser = userMap.get(msg.senderId);
                const senderBadge =
                  msg.senderId === group.creatorId
                    ? 'Creator'
                    : group.admins.includes(msg.senderId)
                    ? 'Admin'
                    : null;

                const adaptedMessage: ChatMessage = {
                  id: msg.id,
                  chatId: `group_${group.id}`,
                  senderId: msg.senderId,
                  receiverId: group.id,
                  text: msg.text,
                  status: 'read',
                  createdAt: msg.createdAt,
                  replyTo: msg.replyTo,
                  reactions: msg.reactions,
                  isEdited: msg.isEdited,
                  editedAt: msg.editedAt,
                  isDeletedForEveryone: msg.isDeletedForEveryone,
                  deletedForUsers: msg.deletedForUsers,
                  isForwarded: msg.isForwarded,
                  forwardedFrom: msg.forwardedFrom,
                  attachmentType: msg.attachmentType,
                  bookAttachment: msg.bookAttachment,
                };

                const seenUsers = seenByMessageMap[msg.id] || [];

                return (
                  <React.Fragment key={msg.id}>
                    <MessageBubble
                      message={adaptedMessage}
                      isOwn={isOwn}
                      currentUserId={currentUserId}
                      senderProfile={senderUser}
                      allUsers={allUsers}
                      allBooks={allBooks}
                      textScale={chatTextScale}
                      density={bubbleDensity}
                      bubbleColors={activeBubbleColors}
                      groupSenderName={!isOwn ? (senderUser?.displayName || msg.senderName) : undefined}
                      groupSenderAvatar={!isOwn ? (senderUser?.photoURL || msg.senderAvatar) : undefined}
                      groupSenderBadge={!isOwn ? senderBadge : null}
                      isPinned={pinnedMessageId === msg.id}
                      onReply={(m) =>
                        setReplyingTo(
                          buildReplyPreview(
                            m,
                            senderUser?.displayName || msg.senderName
                          )
                        )
                      }
                      onForward={(m) => {
                        setSelectedMessageForForward(m);
                        setForwardModalOpen(true);
                      }}
                      onReact={(messageId, emoji) => {
                        void onReactToMessage?.(group.id, messageId, emoji);
                      }}
                      onEdit={async (messageId, newText) => {
                        if (onEditMessage) await onEditMessage(group.id, messageId, newText);
                      }}
                      onUnsend={async (messageId) => {
                        if (onUnsendMessage) await onUnsendMessage(group.id, messageId);
                      }}
                      onDeleteForMe={async (messageId) => {
                        setLocalDeletedIds((prev) => new Set(prev).add(messageId));
                      }}
                      onReport={(m) => {
                        setSelectedMessageForReport(m);
                        setReportModalOpen(true);
                      }}
                      onScrollToMessage={scrollToMessage}
                      onTogglePin={handleTogglePin}
                    />
                    {seenUsers.length > 0 && (
                      <div className="flex items-center justify-end gap-0.5 pr-1 pt-0.5 pb-1">
                        {seenUsers.slice(0, 6).map((u) => (
                          <img
                            key={u.uid}
                            src={u.photoURL || `https://ui-avatars.com/api/?name=${encodeURIComponent(u.displayName || 'U')}&size=32`}
                            alt={u.displayName}
                            title={`Seen by ${u.displayName}`}
                            className="w-4 h-4 rounded-full object-cover ring-1 ring-white dark:ring-[#121217]"
                          />
                        ))}
                        {seenUsers.length > 6 && (
                          <span className="text-[9px] font-bold text-[#8E8E98] ml-0.5">
                            +{seenUsers.length - 6}
                          </span>
                        )}
                      </div>
                    )}
                  </React.Fragment>
                );
              })
            )}

            {/* Instagram-style Multi-User Typing Indicator */}
            {typingMembers.length > 0 && (
              <div className="flex items-center gap-2 pt-1.5 pl-1">
                <div className="flex -space-x-1.5">
                  {typingMembers.slice(0, 3).map((u) => (
                    <img
                      key={u.uid}
                      src={u.photoURL || `https://ui-avatars.com/api/?name=${encodeURIComponent(u.displayName || 'U')}&size=48`}
                      alt={u.displayName}
                      title={`${u.displayName} is typing`}
                      className="w-6 h-6 rounded-full object-cover ring-2 ring-white dark:ring-[#121217]"
                    />
                  ))}
                </div>
                <div className="inline-flex items-center gap-1 px-3 py-2 rounded-2xl bg-[#EFEFF4] dark:bg-[#1E1E28]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#8E8E98] animate-bounce [animation-delay:-0.3s]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#8E8E98] animate-bounce [animation-delay:-0.15s]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#8E8E98] animate-bounce" />
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        </div>

        {infoOpen && (
          <button
            type="button"
            aria-label="Close group information"
            onClick={() => setInfoOpen(false)}
            className="absolute inset-0 z-20 bg-black/35 lg:hidden"
          />
        )}

        {/* Group Info Drawer */}
        {infoOpen && (
          <div className="absolute inset-y-0 right-0 z-30 w-80 max-w-[90vw] shrink-0 border-l border-[#E5E5EB] dark:border-[#22222A] bg-white dark:bg-[#121217] p-5 overflow-y-auto animate-in slide-in-from-right duration-200 lg:static lg:z-auto lg:w-80 lg:max-w-none">
            <div className="text-center pb-4 border-b border-[#E5E5EB] dark:border-[#22222A]">
              <div className="relative w-20 h-20 rounded-full bg-gradient-to-br from-[#E43136] to-[#EC4899] text-white flex items-center justify-center font-bold text-xl mx-auto mb-3 overflow-hidden shadow-md">
                {group.avatarURL ? (
                  <img src={group.avatarURL} alt={group.name} className="w-full h-full object-cover" />
                ) : (
                  <Users className="w-9 h-9" />
                )}
                {isAdmin && onUpdateGroup && (
                  <label
                    className="absolute inset-0 bg-black/45 opacity-0 hover:opacity-100 transition-opacity flex items-center justify-center cursor-pointer"
                    title="Change group photo"
                  >
                    <Camera className="w-5 h-5 text-white" />
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingAvatar}
                      onChange={handleGroupAvatarChange}
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              {isEditingInfo ? (
                <div className="space-y-2 text-left">
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    maxLength={80}
                    className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-xl bg-[#F4F4F6] dark:bg-[#1B1B24] text-[#202020] dark:text-white outline-none focus:ring-2 focus:ring-[#E43136]"
                  />
                  <textarea
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                    rows={2}
                    maxLength={300}
                    placeholder="Group description..."
                    className="w-full px-2.5 py-1.5 text-xs rounded-xl bg-[#F4F4F6] dark:bg-[#1B1B24] text-[#202020] dark:text-white outline-none focus:ring-2 focus:ring-[#E43136] resize-none"
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditName(group.name);
                        setEditDesc(group.description || '');
                        setIsEditingInfo(false);
                      }}
                      className="px-2.5 py-1 rounded-lg text-[11px] bg-[#F4F4F6] dark:bg-[#22222C] text-[#6E6E77] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={savingInfo || !editName.trim()}
                      onClick={handleSaveGroupInfo}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#E43136] text-white inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Check className="w-3 h-3" />
                      <span>{savingInfo ? 'Saving…' : 'Save'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-center gap-1.5">
                    <h4 className="font-bold text-base text-[#202020] dark:text-white truncate">
                      {group.name}
                    </h4>
                    {isAdmin && onUpdateGroup && (
                      <button
                        type="button"
                        onClick={() => setIsEditingInfo(true)}
                        className="p-1 rounded-lg text-[#8E8E98] hover:text-[#E43136] cursor-pointer"
                        title="Edit group info"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {group.description && (
                    <p className="text-xs text-[#6E6E77] dark:text-[#9E9EA8] mt-1 leading-relaxed">
                      {group.description}
                    </p>
                  )}
                </>
              )}
            </div>

            {/* Members Section */}
            <div className="py-4 border-b border-[#E5E5EB] dark:border-[#22222A]">
              <div className="flex items-center justify-between mb-3">
                <h5 className="text-xs font-bold text-[#6E6E77] dark:text-[#9E9EA8] uppercase tracking-wider">
                  Members ({activeMembers.length})
                </h5>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setShowInviteModal(true)}
                    className="text-xs text-[#E43136] font-semibold hover:underline cursor-pointer"
                  >
                    + Add
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                {activeMembers.map((m) => {
                  const memberIsCreator = m.uid === group.creatorId;
                  const memberIsAdmin = group.admins.includes(m.uid);
                  return (
                    <div key={m.uid} className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <UserAvatar photoURL={m.photoURL} name={m.displayName} size="sm" />
                        <div className="truncate">
                          <div className="font-semibold text-[#202020] dark:text-white truncate">
                            {m.displayName}
                          </div>
                          <div className="text-[10px] text-[#8E8E98]">@{m.username}</div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {memberIsCreator ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 inline-flex items-center gap-0.5">
                            <Crown className="w-3 h-3" />
                            Creator
                          </span>
                        ) : memberIsAdmin ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-500/15 text-blue-600 dark:text-blue-400 inline-flex items-center gap-0.5">
                            <Shield className="w-3 h-3" />
                            Admin
                          </span>
                        ) : null}

                        {isAdmin && !memberIsCreator && m.uid !== currentUserId && onToggleAdmin && (
                          <button
                            type="button"
                            onClick={() => onToggleAdmin(m.uid, !memberIsAdmin)}
                            className="p-1 text-[#8E8E98] hover:text-blue-500 cursor-pointer"
                            title={memberIsAdmin ? 'Remove Admin' : 'Make Admin'}
                          >
                            {memberIsAdmin ? <ShieldOff className="w-3.5 h-3.5" /> : <Shield className="w-3.5 h-3.5" />}
                          </button>
                        )}

                        {isAdmin && !memberIsCreator && m.uid !== currentUserId && (
                          <button
                            type="button"
                            onClick={() => onRemoveMember(m.uid)}
                            className="p-1 text-[#8E8E98] hover:text-red-500 cursor-pointer"
                            title="Remove Member"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Pending Invitees */}
            {pendingInvitees.length > 0 && (
              <div className="py-4 border-b border-[#E5E5EB] dark:border-[#22222A]">
                <h5 className="text-xs font-bold text-[#6E6E77] dark:text-[#9E9EA8] uppercase tracking-wider mb-2">
                  Pending Invitations ({pendingInvitees.length})
                </h5>
                <div className="space-y-1.5">
                  {pendingInvitees.map((p) => (
                    <div key={p.uid} className="flex items-center gap-2 text-xs opacity-70">
                      <UserAvatar photoURL={p.photoURL} name={p.displayName} size="sm" />
                      <span className="truncate">{p.displayName}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="pt-4 space-y-2">
              <button
                type="button"
                onClick={onLeaveGroup}
                className="w-full py-2 px-3 rounded-xl border border-red-200 dark:border-red-900/40 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/20 text-xs font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Leave Group</span>
              </button>

              {isCreator && onDeleteGroup && (
                !confirmDeleteOpen ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(true)}
                    className="w-full py-2 px-3 rounded-xl bg-red-600/10 text-red-600 hover:bg-red-600 hover:text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Group</span>
                  </button>
                ) : (
                  <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/40 space-y-2">
                    <p className="text-[11px] font-semibold text-red-600 dark:text-red-400 text-center">
                      Delete this group permanently?
                    </p>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteOpen(false)}
                        className="flex-1 py-1 rounded-lg bg-white dark:bg-[#1E1E26] text-xs font-medium cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={onDeleteGroup}
                        className="flex-1 py-1 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )
              )}
            </div>
          </div>
        )}
      </div>

      {/* Quick @Mention Member Strip */}
      {isMember && activeMembers.length > 1 && (
        <div className="px-3 py-1 bg-white/80 dark:bg-[#121217]/80 border-t border-[#EFEFF3] dark:border-[#1E1E26] flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setMentionPickerOpen((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 cursor-pointer transition-colors ${
              mentionPickerOpen
                ? 'bg-[#E43136] text-white'
                : 'bg-[#F3F3F6] dark:bg-[#1E1E28] text-[#6E6E77] dark:text-[#9E9EA8] hover:text-[#202020] dark:hover:text-white'
            }`}
          >
            <AtSign className="w-2.5 h-2.5" />
            <span>Tag</span>
          </button>
          {mentionPickerOpen &&
            activeMembers
              .filter((m) => m.uid !== currentUserId)
              .map((m) => (
                <button
                  key={m.uid}
                  type="button"
                  onClick={() => {
                    void onSendMessage(`@${m.username} `);
                    setMentionPickerOpen(false);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FFF3F4] dark:bg-[#E43136]/15 text-[#E43136] text-[10px] font-semibold shrink-0 cursor-pointer hover:bg-[#E43136] hover:text-white transition-colors"
                >
                  <span>@{m.username}</span>
                </button>
              ))}
        </div>
      )}

      {/* Composer */}
      {isMember ? (
        <ChatComposer
          chatId={`group_${group.id}`}
          textScale={chatTextScale}
          themeAccent={activeBubbleColors.outgoing}
          onTypingChange={handleGroupTypingChange}
          onSendMessage={onSendMessage}
          replyingTo={replyingTo}
          onCancelReply={() => setReplyingTo(null)}
          onDropReply={setReplyingTo}
          allBooks={allBooks}
        />
      ) : (
        <div className="p-3 text-center text-xs text-[#8E8E98] bg-[#F4F4F6] dark:bg-[#121217] border-t border-[#E5E5EB] dark:border-[#22222A]">
          You must be an accepted member of this group to send messages.
        </div>
      )}

      {/* Invite Member Modal */}
      {showInviteModal && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={() => setShowInviteModal(false)}
        >
          <div
            className="w-full max-w-sm bg-white dark:bg-[#121217] rounded-2xl shadow-2xl border border-[#E5E5EB] dark:border-[#22222A] overflow-hidden flex flex-col max-h-[80vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-[#E5E5EB] dark:border-[#22222A] flex items-center justify-between">
              <h4 className="font-semibold text-sm text-[#202020] dark:text-white">
                Invite to {group.name}
              </h4>
              <button
                type="button"
                onClick={() => setShowInviteModal(false)}
                className="p-1 rounded-lg text-[#8E8E98] hover:text-[#202020] dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-[#E5E5EB] dark:border-[#22222A]">
              <input
                type="text"
                value={inviteSearch}
                onChange={(e) => setInviteSearch(e.target.value)}
                placeholder="Search readers to invite..."
                className="w-full px-3 py-1.5 text-xs rounded-xl bg-[#F4F4F6] dark:bg-[#1B1B22] text-[#202020] dark:text-white outline-none"
              />
            </div>

            <div className="p-2 overflow-y-auto space-y-1 flex-1">
              {nonMemberCandidates.length === 0 ? (
                <p className="text-center text-xs text-[#8E8E98] py-6">No readers found</p>
              ) : (
                nonMemberCandidates.slice(0, 20).map((u) => (
                  <div
                    key={u.uid}
                    className="flex items-center justify-between p-2.5 rounded-xl hover:bg-[#F4F4F6] dark:hover:bg-[#181820]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <UserAvatar photoURL={u.photoURL} name={u.displayName} size="sm" />
                      <div className="truncate">
                        <div className="font-semibold text-xs text-[#202020] dark:text-white truncate flex items-center gap-1.5">
                          <span>{u.displayName}</span>
                          {friendUidSet.has(u.uid) && (
                            <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                              Friend
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-[#8E8E98]">@{u.username}</div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={async () => {
                        await onInviteMember(u);
                        setShowInviteModal(false);
                      }}
                      className="px-3 py-1 rounded-xl text-xs font-semibold text-white bg-[#E43136] hover:bg-[#D92D32] transition-colors cursor-pointer"
                    >
                      Invite
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Forward Modal */}
      {selectedMessageForForward && (
        <ForwardModal
          isOpen={forwardModalOpen}
          onClose={() => {
            setForwardModalOpen(false);
            setSelectedMessageForForward(null);
          }}
          messageText={selectedMessageForForward.text}
          friends={allFriends}
          onForward={async (recipientUids) => {
            await onForwardMessage(selectedMessageForForward.text, recipientUids);
          }}
        />
      )}

      {/* Report Modal */}
      {selectedMessageForReport && (
        <ReportModal
          isOpen={reportModalOpen}
          onClose={() => {
            setReportModalOpen(false);
            setSelectedMessageForReport(null);
          }}
          targetType="message"
          targetId={selectedMessageForReport.id}
          targetTitle={selectedMessageForReport.text.slice(0, 60) || 'Group message'}
          onSubmitReport={async (reason, details) => {
            await onSubmitReport(reason, details, selectedMessageForReport.senderId);
          }}
        />
      )}

      {/* Wallpaper & Theme Modal */}
      <ChatWallpaperModal
        isOpen={wallpaperModalOpen}
        onClose={() => setWallpaperModalOpen(false)}
        currentWallpaper={activeWallpaper}
        currentBubbleColors={activeBubbleColors}
        onSelectTheme={handleSelectGroupTheme}
      />

      {/* Bubble Size Modal */}
      <ChatSizeModal
        isOpen={sizeModalOpen}
        onClose={() => setSizeModalOpen(false)}
        textScale={chatTextScale}
        density={bubbleDensity}
        onUpdateTextScale={handleUpdateTextScale}
        onUpdateDensity={handleUpdateDensity}
        onReset={() => {
          const defScale = typeof window !== 'undefined' && window.innerWidth < 768 ? 11 : 13;
          const defDensity = typeof window !== 'undefined' && window.innerWidth < 768 ? 'compact' : 'normal';
          handleUpdateTextScale(defScale);
          handleUpdateDensity(defDensity);
        }}
      />
    </div>
  );
};
