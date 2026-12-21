import React, { useEffect, useMemo, useRef, useState } from 'react';
import { collection, onSnapshot, or, query, where } from 'firebase/firestore';
import { Activity, ArrowLeft, Ban, BookOpen, Check, Copy, CornerUpLeft, Crown, Flag, Info, Loader2, MessageCircle, MoreHorizontal, Pencil, Pin, Plus, Search, Settings, Shield, Share2, Sparkles, UserPlus, UserRound, Users, X, Volume2, VolumeX } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { db } from '../../services/firebase/firebaseConfig';
import { toIsoString } from '../../services/firebase/storageService';
import { Book, ChatMessageReply, Friendship, UserProfile } from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';
import { subscribeUserPresence, UserPresenceState } from '../../services/firebase/presenceService';
import { RedCodeCard } from '../books/RedCodeCard';
import { ChatComposer } from '../chat/ChatComposer';
import { GroupRoomAdminModal } from './GroupRoomAdminModal';
import { GroupRoomDMsView } from './GroupRoomDMsView';
import { GroupRoomCommunityView } from './GroupRoomCommunityView';
import { RedBowlRoomInviteCard, RedBowlRoomLinkPreviews, textWithoutRedBowlRoomLinks } from './RedBowlRoomInviteCard';
import { RoomOverflowText } from './RoomOverflowText';
import { ImageCropModal } from '../common/ImageCropModal';
import { playRedBowlMessageSound } from './redBowlMessageSound';
import {
  createGroupRoom,
  getRedBowlProfiles,
  GroupRoom,
  GroupRoomMessage,
  RedBowlProfile,
  joinGroupRoom,
  leaveGroupRoom,
  manageGroupRoom,
  openGroupRoomDM,
  seedOfficialGroupRooms,
  sendGroupRoomMessage,
  saveRedBowlProfile,
  manageRedBowlFriendship,
  sendRedBowlFriendRequest,
  blockRedBowlUser,
  recordRedBowlProfileView,
  recordRedBowlActiveTime,
} from '../../services/firebase/groupRoomService';

interface GroupRoomsViewProps {
  currentUser: UserProfile;
  users: UserProfile[];
  books: Book[];
  friendships: Friendship[];
  acceptedFriends: UserProfile[];
  updateFriendshipStatus: (friendshipId: string, status: Friendship['status']) => Promise<void>;
  sendFriendRequest: (targetUser: UserProfile) => Promise<void>;
  blockUser: (targetUser: UserProfile) => Promise<void>;
  removeFriendship: (friendshipId: string) => Promise<void>;
  submitReport: (targetType: 'post' | 'book' | 'user' | 'comment', targetId: string, targetTitle: string, reason: string) => Promise<void>;
  isPlatformAdmin: boolean;
  addToast: (message: string, type?: any) => void;
}

function formatTime(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
}

function formatActivityAge(value?: string, now = Date.now()): string {
  if (!value) return '';
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return '';
  const elapsed = Math.max(0, now - timestamp);
  if (elapsed < 45_000) return 'a few seconds ago';
  if (elapsed < 60_000) return 'just now';
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

function formatRoomMemberCount(count: number): string {
  if (count < 100) return String(count);
  return `${Math.floor(count / 100) * 100}+`;
}

const ROOM_LOGO_GRADIENTS: [string, string][] = [
  ['#FF5570', '#B51F56'], ['#FF9A3D', '#D84E28'], ['#B65CFF', '#6335C9'],
  ['#43A5FF', '#3D55D9'], ['#2CD6B0', '#148579'], ['#F3C84B', '#D87923'],
  ['#FF6FB5', '#B93585'], ['#8B9BFF', '#514BC4'], ['#43C7E8', '#2879B8'],
  ['#9AD94C', '#398C54'], ['#F07856', '#A93D66'], ['#6AD0C6', '#4C62C7'],
];

function getRoomGradientColors(room: Pick<GroupRoom, 'id' | 'name'>): [string, string] {
  const key = room.id || room.name;
  let hash = 0;
  for (let index = 0; index < key.length; index += 1) hash = (hash * 31 + key.charCodeAt(index)) | 0;
  return ROOM_LOGO_GRADIENTS[(hash >>> 0) % ROOM_LOGO_GRADIENTS.length];
}

function getRoomLogoStyle(room: Pick<GroupRoom, 'id' | 'name'>): React.CSSProperties {
  const [start, end] = getRoomGradientColors(room);
  return { backgroundImage: `linear-gradient(135deg, ${start}, ${end})` };
}

function getMemberGradientStyle(uid: string): React.CSSProperties {
  let hash = 0;
  for (let index = 0; index < uid.length; index += 1) hash = (hash * 31 + uid.charCodeAt(index)) | 0;
  const [start, end] = ROOM_LOGO_GRADIENTS[(hash >>> 0) % ROOM_LOGO_GRADIENTS.length];
  return { backgroundImage: `linear-gradient(135deg, ${start}, ${end})` };
}

const BowlMemberAvatar: React.FC<{ uid: string; name: string; photoURL?: string; size?: 'sm' | 'md'; online?: boolean }> = ({ uid, name, photoURL, size = 'md', online }) => {
  const dimension = size === 'sm' ? 'h-8 w-8 text-[10px]' : 'h-9 w-9 text-xs';
  return <span className={`relative block shrink-0 rounded-xl ${dimension}`}>
    <span className={`grid h-full w-full place-items-center overflow-hidden rounded-xl font-bold text-white ${!photoURL ? '' : 'bg-[#25252E]'}`} style={!photoURL ? getMemberGradientStyle(uid) : undefined}>
      {photoURL ? <img src={photoURL} alt="" className="h-full w-full object-cover" /> : name.slice(0, 1).toUpperCase()}
    </span>
    {online !== undefined && <span className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-[#111116] ${online ? 'bg-emerald-400' : 'bg-amber-300'}`} />}
  </span>;
};

function parseGroupRoom(item: { id: string; data: () => Record<string, any> }): GroupRoom {
  const data = item.data();
  return {
    id: item.id, name: String(data.name || 'Reading room'), logoDataUrl: String(data.logoDataUrl || ''),
    topic: String(data.topic || ''), creatorId: String(data.creatorId || ''), creatorName: String(data.creatorName || 'Reader'),
    memberIds: Array.isArray(data.memberIds) ? data.memberIds : [], adminIds: Array.isArray(data.adminIds) ? data.adminIds : [],
    coAdminIds: Array.isArray(data.coAdminIds) ? data.coAdminIds : [], staffIds: Array.isArray(data.staffIds) ? data.staffIds : [],
    moderatorIds: Array.isArray(data.moderatorIds) ? data.moderatorIds : [], pendingUserIds: Array.isArray(data.pendingUserIds) ? data.pendingUserIds : [],
    bannedUserIds: Array.isArray(data.bannedUserIds) ? data.bannedUserIds : [], isPublic: data.isPublic === true,
    visibility: ['public', 'private', 'password'].includes(data.visibility) ? data.visibility : (data.isPublic === true ? 'public' : 'private'), rules: String(data.rules || ''),
    isOfficial: data.isOfficial === true, officialOrder: Number(data.officialOrder || 0) || undefined,
    category: String(data.category || 'general'), joinPolicy: data.joinPolicy === 'approval' ? 'approval' : 'open',
    allowBookSharing: data.allowBookSharing !== false,
    slowModeSeconds: Number(data.slowModeSeconds || 0), isArchived: data.isArchived === true,
    pinnedMessageId: String(data.pinnedMessageId || ''), pinnedMessageText: String(data.pinnedMessageText || ''),
    lastMessage: String(data.lastMessage || ''), lastSenderId: String(data.lastSenderId || ''),
    lastMessageAt: toIsoString(data.lastMessageAt), createdAt: toIsoString(data.createdAt), updatedAt: toIsoString(data.updatedAt),
  };
}

export const GroupRoomsView: React.FC<GroupRoomsViewProps> = ({ currentUser, users, books, friendships, acceptedFriends, updateFriendshipStatus, sendFriendRequest, blockUser, removeFriendship, submitReport, isPlatformAdmin, addToast }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [rooms, setRooms] = useState<GroupRoom[]>([]);
  const [roomsLoadError, setRoomsLoadError] = useState('');
  const [requestsLoadError, setRequestsLoadError] = useState('');
  const [listenerRetryVersion, setListenerRetryVersion] = useState(0);
  const [redBowlFriendships, setRedBowlFriendships] = useState<Friendship[]>([]);
  const [messages, setMessages] = useState<GroupRoomMessage[]>([]);
  const [pinnedMessages, setPinnedMessages] = useState<{ id: string; messageId: string; text: string; senderName: string; pinnedAt: string }[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(() => new URLSearchParams(window.location.search).get('roomId'));
  const [roomName, setRoomName] = useState('');
  const [topic, setTopic] = useState('');
  const [category, setCategory] = useState('general');
  const [roomVisibility, setRoomVisibility] = useState<'public' | 'private' | 'password'>('public');
  const [roomJoinPolicy, setRoomJoinPolicy] = useState<'open' | 'approval'>('open');
  const [roomPassword, setRoomPassword] = useState('');
  const [roomRules, setRoomRules] = useState('');
  const [joinPasswordRoom, setJoinPasswordRoom] = useState<GroupRoom | null>(null);
  const [joinPassword, setJoinPassword] = useState('');
  const [roomSearch, setRoomSearch] = useState('');
  const [workspaceTab, setWorkspaceTab] = useState<'discover' | 'my-rooms' | 'requests' | 'room-dms' | 'community'>('community');
  const [messagesHasUnread, setMessagesHasUnread] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [showRoomSettings, setShowRoomSettings] = useState(false);
  const [showRoomAbout, setShowRoomAbout] = useState(false);
  const [showRoomMembers, setShowRoomMembers] = useState(false);
  const [showRoomMenu, setShowRoomMenu] = useState(false);
  const [myRoomCardMenuId, setMyRoomCardMenuId] = useState<string | null>(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [showProfileEditor, setShowProfileEditor] = useState(false);
  const [profileEditorTab, setProfileEditorTab] = useState<'profile' | 'settings' | 'privacy' | 'activity'>('profile');
  const [selectedReaderProfile, setSelectedReaderProfile] = useState<UserProfile | null>(null);
  const [showReaderProfileFull, setShowReaderProfileFull] = useState(false);
  const [selectedMessageActions, setSelectedMessageActions] = useState<GroupRoomMessage | null>(null);
  const [selectedMemberActions, setSelectedMemberActions] = useState<string | null>(null);
  const [swipingMessage, setSwipingMessage] = useState<{ id: string; offset: number } | null>(null);
  const [showPinnedList, setShowPinnedList] = useState(false);
  const [mentionToInsert, setMentionToInsert] = useState<{ uid: string; username: string; token: number } | null>(null);
  const messagePressTimer = useRef<number | null>(null);
  const messageTouchStart = useRef<{ x: number; y: number } | null>(null);
  const messageElements = useRef<Record<string, HTMLDivElement | null>>({});
  useEffect(() => {
    const dismissFloatingChatUi = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const insideMessageActions = Boolean(target?.closest('[data-message-action-menu], [data-message-action-trigger]'));
      if (!insideMessageActions) setSelectedMessageActions(null);
      if (target?.closest('[data-room-message]')) {
        if (!insideMessageActions) { setExpandedMessageIds(new Set()); setSwipingMessage(null); }
        return;
      }
      setExpandedMessageIds(new Set());
      setSwipingMessage(null);
      if (!target?.closest('[data-room-member-actions]')) setSelectedMemberActions(null);
    };
    document.addEventListener('pointerdown', dismissFloatingChatUi);
    return () => document.removeEventListener('pointerdown', dismissFloatingChatUi);
  }, []);
  const [profileName, setProfileName] = useState('');
  const [profileUsername, setProfileUsername] = useState('');
  const [profileAvatar, setProfileAvatar] = useState('');
  const [profileCropFile, setProfileCropFile] = useState<File | null>(null);
  const [profileBio, setProfileBio] = useState('');
  const [profileCountry, setProfileCountry] = useState('');
  const [profileGender, setProfileGender] = useState('Prefer not to say');
  const [allowBowlMessages, setAllowBowlMessages] = useState(true);
  const [allowBowlFriendRequests, setAllowBowlFriendRequests] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [bowlProfiles, setBowlProfiles] = useState<Record<string, RedBowlProfile>>({});
  const [roomPresence, setRoomPresence] = useState<Record<string, UserPresenceState>>({});
  const [expandedMessageIds, setExpandedMessageIds] = useState<Set<string>>(() => new Set());
  const [showCreateRoom, setShowCreateRoom] = useState(false);
  const [messageSoundsEnabled, setMessageSoundsEnabled] = useState(() => localStorage.getItem('redball:sounds-muted') !== 'true');
  const seenMessageSounds = useRef(new Map<string, string>());
  const seenNotificationSounds = useRef<Set<string> | null>(null);
  const seenFriendRequestSounds = useRef<Set<string> | null>(null);
  const seenRoomRequestSounds = useRef<Set<string> | null>(null);
  const [memberSearch, setMemberSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null);
  const [lastReadByRoom, setLastReadByRoom] = useState<Record<string, number>>(() => {
    try { return JSON.parse(localStorage.getItem(`redball:last-read:${currentUser.uid}`) || '{}'); } catch { return {}; }
  });
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [replyingTo, setReplyingTo] = useState<ChatMessageReply | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const roomSearchInputRef = useRef<HTMLInputElement>(null);
  const roomNameInputRef = useRef<HTMLInputElement>(null);
  const selectedRoomIdRef = useRef(selectedRoomId);
  const activeTimePendingRef = useRef(0);
  const activeTimeRequestRef = useRef(false);
  const activeTimePendingKey = `redball:pending-active:${currentUser.uid}`;
  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => { selectedRoomIdRef.current = selectedRoomId; }, [selectedRoomId]);
  useEffect(() => {
    try { activeTimePendingRef.current = Math.max(0, Number(localStorage.getItem(activeTimePendingKey)) || 0); } catch { activeTimePendingRef.current = 0; }
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
      activeTimePendingRef.current += 30;
      try { localStorage.setItem(activeTimePendingKey, String(activeTimePendingRef.current)); } catch { /* activity still records for this session */ }
      if (activeTimePendingRef.current < 60 || activeTimeRequestRef.current) return;
      activeTimeRequestRef.current = true;
      void recordRedBowlActiveTime(60).then(({ activeSeconds, level }) => {
        activeTimePendingRef.current = Math.max(0, activeTimePendingRef.current - 60);
        try { localStorage.setItem(activeTimePendingKey, String(activeTimePendingRef.current)); } catch { /* ignore unavailable storage */ }
        setBowlProfiles((previous) => ({ ...previous, [currentUser.uid]: { ...previous[currentUser.uid], uid: currentUser.uid, activeSeconds, level } }));
      }).catch((error) => console.warn('Could not save Red Bowl active time:', error)).finally(() => { activeTimeRequestRef.current = false; });
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [currentUser.uid, activeTimePendingKey]);
  useEffect(() => {
    const requestedRoom = new URLSearchParams(location.search).get('roomId');
    if (requestedRoom) setSelectedRoomId(requestedRoom);
  }, [location.search]);

  const profileUidKey = useMemo(() => [...new Set([
    currentUser.uid,
    ...(rooms.find((room) => room.id === selectedRoomId)?.memberIds || []),
    ...acceptedFriends.map((user) => user.uid),
    ...users.slice(0, 99).map((user) => user.uid),
  ])].slice(0, 100).join(','), [currentUser.uid, acceptedFriends, rooms, selectedRoomId, users]);
  useEffect(() => {
    const uids = profileUidKey.split(',').filter(Boolean);
    let active = true;
    const unsubscribers: (() => void)[] = [];
    for (let index = 0; index < uids.length; index += 30) {
      const batchUids = uids.slice(index, index + 30);
      unsubscribers.push(onSnapshot(query(collection(db, 'redBowlPublicProfiles'), where('uid', 'in', batchUids)), (snapshot) => {
        if (!active) return;
        const updates = Object.fromEntries(snapshot.docs.map((item) => {
          const data = item.data();
          return [item.id, {
            uid: item.id,
            displayName: String(data.displayName || 'Red Bowl reader'),
            username: String(data.username || 'reader'),
            avatarDataUrl: String(data.avatarDataUrl || ''),
            bio: String(data.bio || ''),
            country: String(data.country || ''),
            gender: String(data.gender || ''),
          } satisfies RedBowlProfile];
        }));
        setBowlProfiles((previous) => ({ ...previous, ...updates }));
      }, (error) => console.warn('Red Bowl public profile subscription failed:', error)));
    }
    void getRedBowlProfiles(uids).then((profiles) => {
      if (!active) return;
      const next = Object.fromEntries(profiles.map((profile) => [profile.uid, profile]));
      setBowlProfiles(next);
      const own = next[currentUser.uid];
      if (own) {
        setProfileName(own.displayName);
        setProfileUsername(own.username);
        setProfileAvatar(own.avatarDataUrl);
        setProfileBio(own.bio || '');
        setProfileCountry(own.country || '');
        setProfileGender(own.gender || 'Prefer not to say');
        setAllowBowlMessages(own.allowMessagesFromAnyone !== false);
        setAllowBowlFriendRequests(own.allowFriendRequestsFromAnyone !== false);
      }
    }).catch((error) => {
      console.warn('Red Bowl profiles unavailable:', error);
    });
    return () => { active = false; unsubscribers.forEach((unsubscribe) => unsubscribe()); };
  }, [currentUser.uid, profileUidKey]);

  useEffect(() => {
    const publicRoomsQuery = query(collection(db, 'groupRooms'), where('isPublic', '==', true));
    const memberRoomsQuery = query(collection(db, 'groupRooms'), where('memberIds', 'array-contains', currentUser.uid));
    const publicRooms = new Map<string, GroupRoom>();
    const memberRooms = new Map<string, GroupRoom>();
    const publishRooms = () => {
      const combined = new Map([...publicRooms, ...memberRooms]);
      const next = [...combined.values()];
      next.sort((a, b) => Number(Boolean(b.isOfficial)) - Number(Boolean(a.isOfficial)) || (a.officialOrder || 999) - (b.officialOrder || 999) || new Date(b.lastMessageAt || b.createdAt).getTime() - new Date(a.lastMessageAt || a.createdAt).getTime());
      setRooms(next);
    };
    const failSubscription = (error: unknown) => {
      console.warn('Group rooms subscription failed:', error);
      const code = String((error as { code?: string })?.code || '');
      const message = code.includes('permission-denied')
        ? 'Red Bowl room access was denied. Check the signed-in account and deploy the current Firestore rules to the Red Bowl database.'
        : code.includes('failed-precondition')
          ? 'Red Bowl rooms need a Firestore index. Open the Firebase error details and create the suggested index.'
          : code.includes('unavailable')
            ? 'Red Bowl rooms are temporarily unreachable. Check your connection and retry.'
            : 'Could not load rooms. Retry in a moment.';
      setRoomsLoadError(message);
    };
    const stopPublic = onSnapshot(publicRoomsQuery, (snapshot) => { setRoomsLoadError(''); publicRooms.clear(); snapshot.docs.forEach((item) => publicRooms.set(item.id, parseGroupRoom(item))); publishRooms(); }, failSubscription);
    const stopMember = onSnapshot(memberRoomsQuery, (snapshot) => { setRoomsLoadError(''); memberRooms.clear(); snapshot.docs.forEach((item) => memberRooms.set(item.id, parseGroupRoom(item))); publishRooms(); }, failSubscription);
    return () => { stopPublic(); stopMember(); };
  }, [currentUser.uid, listenerRetryVersion]);

  useEffect(() => {
    const requestsQuery = query(collection(db, 'redBowlFriendships'), or(
      where('requesterId', '==', currentUser.uid),
      where('receiverId', '==', currentUser.uid),
    ));
    return onSnapshot(requestsQuery, (snapshot) => {
      setRequestsLoadError('');
      setRedBowlFriendships(snapshot.docs.map((item) => ({ id: item.id, requesterId: String(item.data().requesterId || ''), receiverId: String(item.data().receiverId || ''), requesterName: String(item.data().requesterName || ''), receiverName: String(item.data().receiverName || ''), requesterAvatar: '', receiverAvatar: '', blockerId: String(item.data().blockerId || ''), status: item.data().status as Friendship['status'], createdAt: toIsoString(item.data().createdAt), updatedAt: toIsoString(item.data().updatedAt) })));
    }, (error) => {
      console.warn('Red Bowl connections subscription failed:', error);
      const code = String((error as { code?: string })?.code || '');
      setRequestsLoadError(code.includes('permission-denied')
        ? 'Red Bowl requests were blocked by Firestore rules. Deploy the current rules, then reload this page.'
        : code.includes('unavailable') ? 'Red Bowl requests are temporarily unreachable. Check your connection and retry.' : 'Could not load Red Bowl requests. Retry in a moment.');
    });
  }, [currentUser.uid, listenerRetryVersion]);

  const joinedRoomIdsKey = useMemo(() => rooms.filter((room) => room.memberIds.includes(currentUser.uid) && !room.isArchived).map((room) => room.id).sort().join(','), [rooms, currentUser.uid]);
  useEffect(() => {
    const unsubscribers: (() => void)[] = [];
    const watchThreads = (snapshot: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => {
      for (const item of snapshot.docs) {
        const data = item.data();
        const senderId = String(data.lastSenderId || '');
        const signature = `${senderId}:${toIsoString(data.updatedAt)}:${String(data.lastMessage || '')}`;
        const previous = seenMessageSounds.current.get(item.id);
      let mutedThreadIds: string[] = [];
      try { mutedThreadIds = JSON.parse(localStorage.getItem(`redbowl:muted-dms:${currentUser.uid}`) || '[]'); } catch { mutedThreadIds = []; }
      if (messageSoundsEnabled && !mutedThreadIds.includes(item.id) && previous && previous !== signature && senderId && senderId !== currentUser.uid) playRedBowlMessageSound();
        seenMessageSounds.current.set(item.id, signature);
      }
    };
    unsubscribers.push(onSnapshot(query(collection(db, 'redBowlDMs'), where('participantIds', 'array-contains', currentUser.uid)), watchThreads, (error) => console.warn('Red Bowl DM sound subscription failed:', error)));
    for (const roomId of joinedRoomIdsKey.split(',').filter(Boolean)) {
      unsubscribers.push(onSnapshot(query(collection(db, 'groupRoomDMs'), where('roomId', '==', roomId), where('participantIds', 'array-contains', currentUser.uid)), watchThreads, (error) => console.warn('Room DM sound subscription failed:', error)));
    }
    unsubscribers.push(onSnapshot(query(collection(db, 'notifications'), where('recipientId', '==', currentUser.uid)), (snapshot) => {
      const ids = new Set(snapshot.docs.map((item) => item.id));
      if (messageSoundsEnabled && seenNotificationSounds.current && snapshot.docs.some((item) => !seenNotificationSounds.current?.has(item.id) && item.data().read !== true)) playRedBowlMessageSound();
      seenNotificationSounds.current = ids;
    }, (error) => console.warn('Red Bowl notification sound subscription failed:', error)));
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [currentUser.uid, joinedRoomIdsKey, messageSoundsEnabled]);

  useEffect(() => {
    const incomingIds = new Set(redBowlFriendships.filter((item) => item.status === 'pending' && item.receiverId === currentUser.uid).map((item) => item.id));
    if (messageSoundsEnabled && seenFriendRequestSounds.current && [...incomingIds].some((id) => !seenFriendRequestSounds.current?.has(id))) playRedBowlMessageSound();
    seenFriendRequestSounds.current = incomingIds;
  }, [redBowlFriendships, currentUser.uid, messageSoundsEnabled]);

  useEffect(() => {
    const incomingIds = new Set(rooms.filter((room) => [room.creatorId, ...(room.adminIds || []), ...(room.coAdminIds || []), ...(room.moderatorIds || [])].includes(currentUser.uid))
      .flatMap((room) => (room.pendingUserIds || []).map((uid) => `${room.id}:${uid}`)));
    if (messageSoundsEnabled && seenRoomRequestSounds.current && [...incomingIds].some((id) => !seenRoomRequestSounds.current?.has(id))) playRedBowlMessageSound();
    seenRoomRequestSounds.current = incomingIds;
  }, [rooms, currentUser.uid, messageSoundsEnabled]);

  const sendBowlFriendRequest = async (target: UserProfile) => { await sendRedBowlFriendRequest(target.uid); };
  const updateBowlFriendship = async (id: string, status: Friendship['status']) => { await manageRedBowlFriendship(id, status === 'accepted' ? 'accept' : 'reject'); };
  const removeBowlFriendship = async (id: string) => { const relation = redBowlFriendships.find((item) => item.id === id); await manageRedBowlFriendship(id, relation?.status === 'blocked' ? 'unblock' : 'remove'); };
  const blockBowlUser = async (target: UserProfile) => { const relation = redBowlFriendships.find((item) => [item.requesterId, item.receiverId].includes(target.uid) && [item.requesterId, item.receiverId].includes(currentUser.uid)); if (relation) await manageRedBowlFriendship(relation.id, 'block'); else await blockRedBowlUser(target.uid); };
  const openReaderProfile = (reader: UserProfile | null, forceFull = false) => {
    if (!reader) return;
    setSelectedReaderProfile(reader);
    setShowReaderProfileFull(forceFull || !isRoomModerator);
    if (reader.uid !== currentUser.uid) void recordRedBowlProfileView(reader.uid).then((visitorsLabel) => setBowlProfiles((previous) => ({ ...previous, [reader.uid]: { ...previous[reader.uid], uid: reader.uid, displayName: reader.displayName, username: reader.username, avatarDataUrl: reader.photoURL || '', visitorsLabel } }))).catch(() => undefined);
  };
  const insertRoomMention = (reader: UserProfile) => {
    setMentionToInsert({ uid: reader.uid, username: reader.username, token: Date.now() });
    window.setTimeout(() => setMentionToInsert(null), 150);
  };
  const beginRoomReply = (message: GroupRoomMessage) => {
    setReplyingTo({ id: message.id, text: message.text || `Shared ${message.bookAttachment?.title || 'a book'}`, senderName: message.senderName, senderId: message.senderId });
    const sender = usersById.get(message.senderId);
    if (sender && sender.uid !== currentUser.uid) insertRoomMention(sender);
  };

  const activeRoom = useMemo(() => rooms.find((room) => room.id === selectedRoomId) || null, [rooms, selectedRoomId]);
  const bowlUser = useMemo<UserProfile>(() => {
    const profile = bowlProfiles[currentUser.uid];
    return { ...currentUser, displayName: profile?.displayName || `Reader ${currentUser.uid.slice(-4)}`, username: profile?.username || `rb_${currentUser.uid.slice(0, 10).toLowerCase()}`, photoURL: profile?.avatarDataUrl || '', coverURL: '', bio: profile?.bio || '', followersCount: 0, followingCount: 0, booksCount: 0, isOnline: false, showOnlineStatus: false, publicActivity: false, redBowlAllowMessagesFromAnyone: profile?.allowMessagesFromAnyone !== false, redBowlAllowFriendRequestsFromAnyone: profile?.allowFriendRequestsFromAnyone !== false } as UserProfile;
  }, [currentUser, bowlProfiles]);
  const bowlUsers = useMemo(() => users.map((user) => {
    const profile = bowlProfiles[user.uid];
    return { ...user, displayName: profile?.displayName || `Reader ${user.uid.slice(-4)}`, username: profile?.username || `rb_${user.uid.slice(0, 10).toLowerCase()}`, photoURL: profile?.avatarDataUrl || '', coverURL: '', bio: profile?.bio || '', isOnline: false, showOnlineStatus: false, publicActivity: false, redBowlAllowMessagesFromAnyone: profile?.allowMessagesFromAnyone !== false, redBowlAllowFriendRequestsFromAnyone: profile?.allowFriendRequestsFromAnyone !== false } as UserProfile;
  }), [users, bowlProfiles]);
  const usersById = useMemo(() => new Map(bowlUsers.map((user) => [user.uid, user])), [bowlUsers]);
  const acceptedBowlFriends = useMemo(() => redBowlFriendships.filter((item) => item.status === 'accepted').map((item) => usersById.get(item.requesterId === currentUser.uid ? item.receiverId : item.requesterId)).filter((user): user is UserProfile => Boolean(user)), [redBowlFriendships, usersById, currentUser.uid]);
  useEffect(() => {
    if (!showProfileEditor) return;
    const profile = bowlProfiles[currentUser.uid];
    setProfileName(profile?.displayName || bowlUser.displayName);
    setProfileUsername(profile?.username || bowlUser.username);
    setProfileAvatar(profile?.avatarDataUrl || '');
    setProfileBio(profile?.bio || '');
    setProfileCountry(profile?.country || '');
    setProfileGender(profile?.gender || 'Prefer not to say');
    setAllowBowlMessages(profile?.allowMessagesFromAnyone !== false);
    setAllowBowlFriendRequests(profile?.allowFriendRequestsFromAnyone !== false);
  }, [showProfileEditor, currentUser.uid, bowlUser, bowlProfiles]);
  const isMember = Boolean(activeRoom?.memberIds.includes(currentUser.uid));
  const isCreator = activeRoom?.creatorId === currentUser.uid;
  const isRoomAdmin = Boolean(activeRoom && (isPlatformAdmin || isCreator || activeRoom.adminIds?.includes(currentUser.uid)));
  const isRoomModerator = Boolean(isRoomAdmin || activeRoom?.coAdminIds?.includes(currentUser.uid) || activeRoom?.staffIds?.includes(currentUser.uid) || activeRoom?.moderatorIds?.includes(currentUser.uid));
  const activeRoomMembers = useMemo(() => {
    if (!activeRoom) return [];
    const term = memberSearch.trim().toLowerCase();
    return activeRoom.memberIds.map((uid) => {
      const user = usersById.get(uid);
      if (user) return user;
      const profile = bowlProfiles[uid];
      return { uid, displayName: profile?.displayName || `Reader ${uid.slice(-4)}`, username: profile?.username || `reader_${uid.slice(-4)}`, photoURL: profile?.avatarDataUrl || '' } as UserProfile;
    })
      .filter((user) => !term || `${user.displayName} ${user.username}`.toLowerCase().includes(term))
      .sort((a, b) => Number(roomPresence[b.uid]?.state === 'online') - Number(roomPresence[a.uid]?.state === 'online') || Number(b.uid === activeRoom.creatorId) - Number(a.uid === activeRoom.creatorId) || a.displayName.localeCompare(b.displayName));
  }, [activeRoom, usersById, bowlProfiles, memberSearch, roomPresence]);
  useEffect(() => {
    if (!activeRoom) { setRoomPresence({}); return; }
    const memberIds = [...new Set(activeRoom.memberIds)];
    setRoomPresence((previous) => {
      const next: Record<string, UserPresenceState> = {};
      memberIds.forEach((uid) => { next[uid] = previous[uid] || { state: 'offline', lastChanged: 0 }; });
      return next;
    });
    const unsubscribers = memberIds.map((uid) => subscribeUserPresence(uid, (presence) => {
      setRoomPresence((previous) => previous[uid]?.state === presence.state && previous[uid]?.lastChanged === presence.lastChanged ? previous : { ...previous, [uid]: presence });
    }));
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [activeRoom?.id, activeRoom?.memberIds.join('|')]);
  const onlineRoomMembers = useMemo(() => activeRoomMembers.filter((user) => roomPresence[user.uid]?.state === 'online'), [activeRoomMembers, roomPresence]);
  const offlineRoomMembers = useMemo(() => activeRoomMembers.filter((user) => roomPresence[user.uid]?.state !== 'online'), [activeRoomMembers, roomPresence]);
  const shareableBooks = useMemo(() => books.filter((book) => book.status === 'published'), [books]);
  const markRoomRead = (room: GroupRoom) => {
    const timestamp = Date.now();
    setLastReadByRoom((previous) => {
      const next = { ...previous, [room.id]: timestamp };
      try { localStorage.setItem(`redball:last-read:${currentUser.uid}`, JSON.stringify(next)); } catch { /* Storage may be disabled. */ }
      return next;
    });
  };
  const filteredRooms = useMemo(() => {
    const term = roomSearch.trim().toLocaleLowerCase();
    return rooms.filter((room) => {
      const matchesText = !term || `${room.name} ${room.topic} ${room.creatorName} ${room.category || ''} ${room.id}`.toLocaleLowerCase().includes(term);
      const matchesCategory = categoryFilter === 'all' || (categoryFilter === 'official' ? room.isOfficial : room.category === categoryFilter);
      const isMember = room.memberIds.includes(currentUser.uid);
      const isManager = room.creatorId === currentUser.uid || room.adminIds?.includes(currentUser.uid) || room.coAdminIds?.includes(currentUser.uid) || room.staffIds?.includes(currentUser.uid) || room.moderatorIds?.includes(currentUser.uid) || isPlatformAdmin;
      const hasRequest = room.pendingUserIds?.includes(currentUser.uid) || (isManager && Boolean(room.pendingUserIds?.length));
      const matchesWorkspace = workspaceTab === 'discover' || (workspaceTab === 'my-rooms' ? isMember : hasRequest);
      const availableInDiscover = workspaceTab !== 'discover' || !room.isArchived;
      return matchesText && matchesCategory && matchesWorkspace && availableInDiscover;
    });
  }, [rooms, roomSearch, categoryFilter, workspaceTab, currentUser.uid, isPlatformAdmin]);
  const joinedRoomsSorted = useMemo(() => rooms
    .filter((room) => room.memberIds.includes(currentUser.uid))
    .sort((a, b) => new Date(b.lastMessageAt || b.createdAt).getTime() - new Date(a.lastMessageAt || a.createdAt).getTime()), [rooms, currentUser.uid]);
  const sidebarRooms = workspaceTab === 'discover' ? joinedRoomsSorted : filteredRooms;
  const myCreatedRooms = useMemo(() => filteredRooms.filter((room) => room.creatorId === currentUser.uid), [filteredRooms, currentUser.uid]);
  const myJoinedRooms = useMemo(() => filteredRooms.filter((room) => room.creatorId !== currentUser.uid && room.memberIds.includes(currentUser.uid)), [filteredRooms, currentUser.uid]);

  useEffect(() => {
    if (!activeRoom || !isMember) {
      setMessages([]);
      return;
    }
    return onSnapshot(collection(db, 'groupRooms', activeRoom.id, 'messages'), (snapshot) => {
      const next = snapshot.docs.map((item) => {
        const data = item.data();
        return {
          id: item.id,
          roomId: activeRoom.id,
          senderId: String(data.senderId || ''),
          senderName: String(data.senderName || 'Reader'),
          senderAvatar: String(data.senderAvatar || ''),
          text: String(data.text || ''),
          createdAt: toIsoString(data.createdAt),
          replyTo: data.replyTo,
          mentions: Array.isArray(data.mentions) ? data.mentions : [],
          bookAttachment: data.bookAttachment,
          roomAttachment: data.roomAttachment,
          isDeletedForEveryone: data.isDeletedForEveryone === true,
          deletedAt: data.deletedAt ? toIsoString(data.deletedAt) : undefined,
        } satisfies GroupRoomMessage;
      });
      next.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      setMessages(next);
    }, (error) => {
      console.warn('Group room messages subscription failed:', error);
      addToast('Could not load room messages. Please retry.', 'error');
    });
  }, [activeRoom?.id, isMember, addToast]);

  useEffect(() => {
    if (!activeRoom || !isMember) { setPinnedMessages([]); return; }
    return onSnapshot(collection(db, 'groupRooms', activeRoom.id, 'pinnedMessages'), (snapshot) => {
      setPinnedMessages(snapshot.docs.map((item) => ({ id: item.id, messageId: String(item.data().messageId || item.id), text: String(item.data().text || ''), senderName: String(item.data().senderName || 'Reader'), pinnedAt: toIsoString(item.data().pinnedAt) })).sort((a, b) => new Date(b.pinnedAt).getTime() - new Date(a.pinnedAt).getTime()));
    }, (error) => console.warn('Pinned room messages subscription failed:', error));
  }, [activeRoom?.id, isMember]);

  useEffect(() => {
    if (activeRoom && isMember) markRoomRead(activeRoom);
  }, [activeRoom?.id, activeRoom?.lastMessageAt, isMember]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeRoom?.id]);

  useEffect(() => {
    const targetId = new URLSearchParams(window.location.search).get('messageId');
    if (!targetId || !activeRoom || !messages.length) return;
    const timer = window.setTimeout(() => messageElements.current[targetId]?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 120);
    return () => window.clearTimeout(timer);
  }, [activeRoom?.id, messages.length]);

  const mentionCandidates = useMemo(() => activeRoom ? activeRoom.memberIds
    .filter((uid) => uid !== currentUser.uid)
    .map((uid) => bowlProfiles[uid])
    .filter((profile): profile is RedBowlProfile => Boolean(profile))
    .map((profile) => ({ uid: profile.uid, username: profile.username, displayName: profile.displayName })) : [], [activeRoom, currentUser.uid, bowlProfiles]);

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (creating || !roomName.trim()) return;
    setCreating(true);
    try {
      const id = await createGroupRoom(roomName, topic, category, { visibility: roomVisibility, joinPolicy: roomJoinPolicy, password: roomPassword, rules: roomRules });
      setSelectedRoomId(id);
      setShowCreateRoom(false);
      setRoomName('');
      setTopic('');
      setCategory('general');
      setRoomVisibility('public');
      setRoomJoinPolicy('open');
      setRoomPassword('');
      setRoomRules('');
      addToast('Room created. Invite readers by sharing its name.', 'success');
    } catch (error) {
      console.error('Create group room failed:', error);
      const code = String((error as { code?: string })?.code || '').replace(/^functions\//, '');
      const details = String((error as { message?: string })?.message || '').replace(/^FirebaseError:\s*/i, '').slice(0, 180);
      const message = code === 'permission-denied'
        ? `Room creation was denied: ${details || 'this account is not currently allowed to create rooms.'}`
        : code === 'not-found'
          ? 'Room creation service is not deployed yet. Deploy createRedBowlRoom and retry.'
          : `Could not create room${details ? `: ${details}` : '. Check your connection and retry.'}`;
      addToast(message, 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = async (room: GroupRoom) => {
    if (room.visibility === 'private') {
      addToast('This is a private room. Ask its owner for an invitation.', 'error');
      return;
    }
    if (room.visibility === 'password' && joinPasswordRoom?.id !== room.id) {
      setJoinPasswordRoom(room);
      setJoinPassword('');
      return;
    }
    setBusyRoomId(room.id);
    try {
      const status = await joinGroupRoom(room.id, room.visibility === 'password' ? joinPassword : undefined);
      if (status === 'joined') {
        setSelectedRoomId(room.id);
        setJoinPasswordRoom(null);
        setJoinPassword('');
        addToast(`Joined ${room.name}.`, 'success');
      } else {
        setJoinPasswordRoom(null);
        setJoinPassword('');
        setSelectedRoomId(room.id);
        addToast(`Join request sent to ${room.name} moderators.`, 'success');
      }
    } catch (error) {
      console.error('Join group room failed:', error);
      const details = (error as { message?: string; code?: string })?.message || (error as { code?: string })?.code || 'Unknown error';
      addToast(`Could not join ${room.name}: ${details.replace(/^FirebaseError:\s*/i, '').slice(0, 180)}`, 'error');
    } finally {
      setBusyRoomId(null);
    }
  };

  const handleSaveBowlProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    if (savingProfile) return;
    setSavingProfile(true);
    try {
      await saveRedBowlProfile({ displayName: profileName.trim(), username: profileUsername.trim().replace(/^@/, ''), avatarDataUrl: profileAvatar, bio: profileBio, country: profileCountry, gender: profileGender, allowMessagesFromAnyone: allowBowlMessages, allowFriendRequestsFromAnyone: allowBowlFriendRequests });
      const profiles = await getRedBowlProfiles([currentUser.uid]);
      setBowlProfiles((previous) => ({ ...previous, ...Object.fromEntries(profiles.map((profile) => [profile.uid, profile])) }));
      setShowProfileEditor(false);
      addToast('Red Bowl profile updated.', 'success');
    } catch (error) {
      addToast((error as { message?: string })?.message || 'Could not save the Red Bowl profile.', 'error');
    } finally { setSavingProfile(false); }
  };

  const handleCroppedBowlAvatar = async (file: File) => {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read the cropped picture.'));
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(file);
    });
    if (dataUrl.length > 360000) throw new Error('The cropped profile picture is still too large. Choose a simpler image.');
    setProfileAvatar(dataUrl);
    setProfileCropFile(null);
  };

  const handleSeedOfficialRooms = async () => {
    setBusyRoomId('official-seed');
    try {
      const result = await seedOfficialGroupRooms();
      addToast(`${result.created.length} official rooms created${result.existing.length ? `; ${result.existing.length} already existed` : ''}.`, 'success');
    } catch (error) {
      console.error('Seed official rooms failed:', error);
      const details = (error as { message?: string; code?: string })?.message || (error as { code?: string })?.code || 'Unknown error';
      addToast(`Official rooms could not be initialized: ${details.replace(/^FirebaseError:\s*/i, '').slice(0, 200)}`, 'error');
    } finally {
      setBusyRoomId(null);
    }
  };

  const handleMessageAction = async (action: 'message.pin' | 'message.unpin' | 'message.delete' | 'message.mention.remove' | 'member.ban' | 'member.kick', message: GroupRoomMessage, reason?: string, mentionUid?: string) => {
    if (!activeRoom) return;
    try {
      await manageGroupRoom(activeRoom.id, action, action.startsWith('member.') ? { uid: message.senderId, reason } : { messageId: message.id, ...(mentionUid ? { uid: mentionUid } : {}) });
      addToast(action === 'message.pin' ? 'Message pinned.' : action === 'message.unpin' ? 'Pinned message removed.' : action === 'message.delete' ? 'Message and its shared content removed.' : action === 'message.mention.remove' ? 'Mention removed.' : action === 'member.ban' ? 'Reader banned from this room.' : 'Reader removed from this room.', 'success');
    } catch (error) {
      console.error('Room message action failed:', error);
      addToast('Could not update that message. Check your room permissions and retry.', 'error');
    }
  };


  const handleLeave = async () => {
    if (!activeRoom) return;
    setBusyRoomId(activeRoom.id);
    try {
      await leaveGroupRoom(activeRoom.id);
      setSelectedRoomId(null);
      addToast('You left the room.', 'info');
    } catch (error) {
      console.error('Leave group room failed:', error);
      addToast('Could not leave the room. Please retry.', 'error');
    } finally {
      setBusyRoomId(null);
    }
  };

  const startRoomDM = async (otherUid: string) => {
    if (!activeRoom || otherUid === currentUser.uid) return;
    setBusyRoomId(`dm:${otherUid}`);
    try {
      const threadId = await openGroupRoomDM(activeRoom.id, otherUid);
      window.history.replaceState({}, '', `/rooms?dmId=${encodeURIComponent(threadId)}`);
      setShowRoomMembers(false);
      setWorkspaceTab('room-dms');
      setSelectedRoomId(null);
    } catch (error) {
      console.error('Could not open room member DM:', error);
      addToast('Could not start a DM. Both readers must still belong to this room.', 'error');
    } finally {
      setBusyRoomId(null);
    }
  };

  const copyInviteLink = async (room: GroupRoom) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/rooms?roomId=${encodeURIComponent(room.id)}`);
      addToast(`Invite link copied for ${room.name}.`, 'success');
    } catch {
      addToast('Could not copy this room link on your device.', 'error');
    }
  };

  const runRoomCardAction = async (room: GroupRoom, action: 'open' | 'share' | 'about' | 'members' | 'manage' | 'leave') => {
    setMyRoomCardMenuId(null);
    if (action === 'open') {
      markRoomRead(room);
      setSelectedRoomId(room.id);
      // Open the room in the same chat workspace used by the Rooms tab.
      // My Rooms is a room directory, so switch out of its card-list view.
      setWorkspaceTab('discover');
      return;
    }
    if (action === 'share') return void await copyInviteLink(room);
    if (action === 'about' || action === 'members' || action === 'manage') {
      setSelectedRoomId(room.id);
      if (action === 'about') setShowRoomAbout(true);
      if (action === 'members') setShowRoomMembers(true);
      if (action === 'manage') setShowRoomSettings(true);
      return;
    }
    if (!window.confirm(`Leave “${room.name}”? You can rejoin later if the room is open.`)) return;
    setBusyRoomId(room.id);
    try {
      await leaveGroupRoom(room.id);
      if (selectedRoomId === room.id) setSelectedRoomId(null);
      addToast(`You left ${room.name}.`, 'info');
    } catch (error) {
      console.error('Leave room from card menu failed:', error);
      addToast('Could not leave this room. Please retry.', 'error');
    } finally {
      setBusyRoomId(null);
    }
  };

  const renderMyRoomSection = (title: string, description: string, roomItems: GroupRoom[], emptyText: string) => <section className="mt-7">
    <div className="mb-3 flex items-end justify-between gap-3"><div><h3 className="text-sm font-bold text-[#272730] dark:text-white">{title}</h3><p className="mt-1 text-[11px] text-[#858590]">{description}</p></div><span className="rounded-full bg-[#F1F1F4] px-2.5 py-1 text-[10px] font-semibold text-[#666670] dark:bg-[#26262E] dark:text-[#C4C4CC]">{roomItems.length}</span></div>
    {roomItems.length ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{roomItems.map((room) => {
      const canManage = isPlatformAdmin || room.creatorId === currentUser.uid || room.adminIds?.includes(currentUser.uid) || room.coAdminIds?.includes(currentUser.uid) || room.staffIds?.includes(currentUser.uid) || room.moderatorIds?.includes(currentUser.uid);
      const menuOpen = myRoomCardMenuId === room.id;
      return <article key={room.id} className="relative overflow-visible rounded-2xl border border-[#E7E7EC] bg-white shadow-sm dark:border-[#33333D] dark:bg-[#19191F]"><div className="flex items-start gap-3 p-4"><div style={!room.logoDataUrl ? getRoomLogoStyle(room) : undefined} className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-none bg-[#E43136]/10 text-lg font-bold text-white">{room.logoDataUrl ? <img src={room.logoDataUrl} alt="" className="h-full w-full object-cover" /> : room.name.slice(0, 2).toUpperCase()}</div><div className="min-w-0 flex-1"><div className="flex items-start gap-2"><div className="flex min-w-0 flex-1 items-center gap-2"><h4 className="min-w-0 flex-1 text-sm font-bold text-[#25252E] dark:text-white"><RoomOverflowText>{room.name}</RoomOverflowText></h4>{room.isOfficial && <span className="shrink-0 rounded-full bg-[#E43136]/10 px-2 py-0.5 text-[9px] font-bold text-[#E43136]">Official</span>}{room.isArchived && <span className="shrink-0 rounded-full bg-amber-500/10 px-2 py-0.5 text-[9px] font-semibold text-amber-700 dark:text-amber-300">Archived</span>}</div><div className="relative shrink-0"><button type="button" aria-label={`More options for ${room.name}`} aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMyRoomCardMenuId(menuOpen ? null : room.id)} className="rounded-lg p-1.5 text-[#777782] hover:bg-[#F2F2F5] hover:text-[#E43136] dark:hover:bg-[#292930]"><MoreHorizontal className="h-4 w-4" /></button>{menuOpen && <><button type="button" aria-label="Close room menu" className="fixed inset-0 z-20 cursor-default" onClick={() => setMyRoomCardMenuId(null)} /><div role="menu" aria-label={`${room.name} options`} className="absolute right-0 top-9 z-30 w-48 rounded-xl border border-[#E4E4EA] bg-white p-1.5 shadow-xl dark:border-[#363640] dark:bg-[#202027]"><button role="menuitem" type="button" onClick={() => void runRoomCardAction(room, 'open')} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[#F5F5F7] dark:hover:bg-white/10"><BookOpen className="h-3.5 w-3.5 text-[#E43136]" />Open room</button>{room.visibility !== 'private' && <button role="menuitem" type="button" onClick={() => void runRoomCardAction(room, 'share')} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[#F5F5F7] dark:hover:bg-white/10"><Share2 className="h-3.5 w-3.5 text-[#E43136]" />Copy invite link</button>}<button role="menuitem" type="button" onClick={() => void runRoomCardAction(room, 'about')} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[#F5F5F7] dark:hover:bg-white/10"><Info className="h-3.5 w-3.5 text-[#E43136]" />Room information</button><button role="menuitem" type="button" onClick={() => void runRoomCardAction(room, 'members')} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[#F5F5F7] dark:hover:bg-white/10"><Users className="h-3.5 w-3.5 text-[#E43136]" />View members</button>{canManage && <button role="menuitem" type="button" onClick={() => void runRoomCardAction(room, 'manage')} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[#F5F5F7] dark:hover:bg-white/10"><Settings className="h-3.5 w-3.5 text-[#E43136]" />Room control center</button>}{room.creatorId !== currentUser.uid && <button role="menuitem" type="button" disabled={busyRoomId === room.id} onClick={() => void runRoomCardAction(room, 'leave')} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-red-600 hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-950/30"><ArrowLeft className="h-3.5 w-3.5" />Leave room</button>}</div></>}</div></div><p className="mt-1 line-clamp-2 min-h-8 text-[11px] leading-relaxed text-[#777782]">{room.topic || 'A Red Bowl reader community'}</p></div></div><div className="flex items-center justify-between gap-2 border-t border-[#F0F0F3] px-4 py-3 text-[10px] text-[#858590] dark:border-[#2C2C35]"><span className="min-w-0 truncate">{formatRoomMemberCount(room.memberIds.length)} readers · {room.lastMessage ? `${room.lastSenderId === currentUser.uid ? 'You' : usersById.get(room.lastSenderId)?.displayName || 'Reader'}: ${room.lastMessage}` : 'No messages yet'}</span><button type="button" onClick={() => void runRoomCardAction(room, 'open')} className="shrink-0 rounded-lg bg-[#E43136] px-3 py-2 font-semibold text-white">Open</button></div></article>;
    })}</div> : <div className="rounded-xl border border-dashed border-[#DDDDE3] bg-white px-4 py-5 text-xs text-[#858590] dark:border-[#33333D] dark:bg-[#19191F]">{roomSearch ? `No rooms in this section match “${roomSearch}”.` : emptyText}</div>}
  </section>;

  const renderRoomMember = (user: UserProfile, online: boolean) => {
    const role = user.uid === activeRoom?.creatorId ? 'Owner' : activeRoom?.adminIds?.includes(user.uid) ? 'Admin' : activeRoom?.coAdminIds?.includes(user.uid) ? 'Co-admin' : activeRoom?.staffIds?.includes(user.uid) ? 'Staff' : activeRoom?.moderatorIds?.includes(user.uid) ? 'Moderator' : 'Member';
    const profile = bowlProfiles[user.uid];
    const photo = profile?.avatarDataUrl || user.photoURL;
    const menuOpen = selectedMemberActions === user.uid;
    return <div key={user.uid} data-room-member-actions className="rounded-xl">
      <div className="flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-white/5">
        <button type="button" onClick={() => setSelectedReaderProfile(user)} className="relative h-10 w-10 shrink-0 rounded-xl" aria-label={`View ${user.displayName}'s profile`}><span className="grid h-10 w-10 place-items-center overflow-hidden rounded-xl text-xs font-bold text-white" style={!photo ? getMemberGradientStyle(user.uid) : undefined}>{photo ? <img src={photo} alt="" className="h-full w-full rounded-xl object-cover" /> : user.displayName.slice(0,1).toUpperCase()}</span><span className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-[#111116] ${online ? 'bg-emerald-400' : 'bg-amber-300'}`} /></button>
        <button type="button" onClick={() => setSelectedMemberActions(menuOpen ? null : user.uid)} aria-expanded={menuOpen} className="min-w-0 flex-1 text-left"><span className={`block truncate text-[11px] font-semibold ${online ? 'text-white' : 'text-[#D8D8DE]'}`}>{user.displayName}{user.uid === currentUser.uid ? ' (you)' : ''}</span><span className="block truncate text-[9px] text-[#858590]">@{user.username} · {role}</span></button>
      </div>
      {menuOpen && <div role="menu" className="ml-12 mb-1 rounded-xl border border-[#383842] bg-[#1B1B22] p-1 shadow-lg"><button role="menuitem" type="button" onClick={() => { openReaderProfile(user, true); setSelectedMemberActions(null); }} className="block w-full rounded-lg px-2.5 py-2 text-left text-[10px] text-white hover:bg-white/10">View profile</button>{user.uid !== currentUser.uid && <button role="menuitem" type="button" onClick={() => { void startRoomDM(user.uid); setSelectedMemberActions(null); }} className="block w-full rounded-lg px-2.5 py-2 text-left text-[10px] text-white hover:bg-white/10">Message</button>}{isRoomModerator && user.uid !== currentUser.uid && user.uid !== activeRoom?.creatorId && <button role="menuitem" type="button" onClick={() => { const reason = window.prompt(`Why are you banning ${user.displayName} from this room?`); if (reason?.trim() && activeRoom) void manageGroupRoom(activeRoom.id, 'member.ban', { uid: user.uid, reason }).then(() => addToast('Reader banned from this room.', 'success')).catch(() => addToast('Could not ban this reader.', 'error')); setSelectedMemberActions(null); }} className="block w-full rounded-lg px-2.5 py-2 text-left text-[10px] text-red-300 hover:bg-white/10">Ban from room</button>}</div>}
    </div>;
  };

  return (
    <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden bg-white dark:bg-[#16161A]">
      <header className="relative flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#DDDDE3] bg-white/90 px-3 py-2 dark:border-[#2C2C35] dark:bg-[#111116]/90 sm:px-4">
        <div className="flex w-[calc(100%-80px)] min-w-0 items-center gap-2 md:w-auto"><button type="button" onClick={() => setProfileMenuOpen((open) => !open)} aria-label="Open Red Bowl profile settings" aria-expanded={profileMenuOpen} className="shrink-0 rounded-full ring-offset-2 transition hover:ring-2 hover:ring-[#E43136]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E43136]"><UserAvatar photoURL={bowlProfiles[currentUser.uid]?.avatarDataUrl || currentUser.photoURL} name={bowlUser.displayName} size="sm" /></button><div className="min-w-0"><h1 className="truncate text-xs font-bold text-[#202027] dark:text-white">@{bowlUser.username}</h1><p className="max-w-[34vw] truncate text-[9px] text-[#858590] sm:max-w-64 sm:text-[10px]">{bowlProfiles[currentUser.uid]?.bio || 'Add a short bio to your profile'}</p></div><button type="button" onClick={() => navigate('/', { replace: true })} className="ml-1 shrink-0 rounded-lg px-2 py-1 text-[10px] font-medium text-[#858590] hover:bg-[#F3F3F5] hover:text-[#E43136] dark:hover:bg-white/10">Go Back</button></div>
        <nav aria-label="Group room sections" className={`${selectedRoomId ? 'hidden md:flex' : 'order-3 grid w-full grid-cols-4'} gap-0.5 rounded-2xl border border-[#ECECF1] bg-[#F4F4F6] p-1 dark:border-white/5 dark:bg-[#1B1B22] md:order-none md:w-auto md:gap-1 md:rounded-xl`}>
          {([['community', 'Centers'], ['my-rooms', 'My Rooms'], ['discover', 'Rooms'], ['room-dms', 'Messages']] as const).map(([id, label]) => <button key={id} type="button" onClick={() => { setWorkspaceTab(id); setSelectedRoomId(null); }} className={`relative flex min-w-0 items-center justify-center gap-0.5 rounded-xl px-1 py-2 text-[9px] font-bold leading-none transition sm:text-[10px] md:shrink-0 md:rounded-lg md:px-2.5 md:py-1.5 md:text-[11px] ${workspaceTab === id ? 'bg-gradient-to-r from-[#FF6680] via-[#9A64E8] to-[#4F8DEB] text-white shadow-md shadow-[#9A64E8]/20' : 'text-[#70707A] hover:text-[#202027] dark:text-[#B9B9C2] dark:hover:text-white'}`}>{label}{id === 'room-dms' && messagesHasUnread && <span className="absolute right-1 top-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#E43136] ring-2 ring-[#F4F4F6] dark:ring-[#1B1B22]" title="Unread messages or requests" />}</button>)}
        </nav>
        <div className="absolute left-3 top-12 z-50">

          {profileMenuOpen && <><button type="button" aria-label="Close profile menu" className="fixed inset-0 z-40 cursor-default" onClick={() => setProfileMenuOpen(false)} /><section className="absolute left-0 top-0 z-50 w-64 overflow-hidden rounded-2xl border border-[#E4E4EA] bg-white p-2 shadow-2xl dark:border-[#363640] dark:bg-[#19191F]"><div className="flex items-center gap-2.5 border-b border-[#EEEEF2] px-2 py-2.5 dark:border-[#303039]"><UserAvatar photoURL={bowlUser.photoURL} name={bowlUser.displayName} size="md" /><div className="min-w-0"><p className="truncate text-xs font-bold text-[#272730] dark:text-white">{bowlUser.displayName}</p><p className="truncate text-[10px] text-[#858590]">@{bowlUser.username}</p></div></div><button type="button" onClick={() => { setProfileMenuOpen(false); openReaderProfile(bowlUser, true); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-[#474751] hover:bg-[#FFF3F4] hover:text-[#E43136] dark:text-[#D1D1D8] dark:hover:bg-[#2A1C20]"><UserRound className="h-4 w-4" />My Red Bowl profile</button><button type="button" onClick={() => { setProfileName(bowlUser.displayName); setProfileUsername(bowlUser.username); setProfileAvatar(bowlUser.photoURL); setProfileMenuOpen(false); setProfileEditorTab('profile'); setShowProfileEditor(true); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-[#474751] hover:bg-[#FFF3F4] hover:text-[#E43136] dark:text-[#D1D1D8] dark:hover:bg-[#2A1C20]"><UserRound className="h-4 w-4" />Manage Red Bowl profile</button>{[[Settings, 'Settings', '/settings'], [Activity, 'Activities', `/profile/${currentUser.uid}?tab=activity`], [Shield, 'Privacy', '/settings'], [Crown, 'Become a member', '/membership']].map(([Icon, label, path]: any) => <button key={label} type="button" onClick={() => { setProfileMenuOpen(false); if (label === 'Become a member') navigate(path); else { setProfileEditorTab(label === 'Activities' ? 'activity' : label === 'Privacy' ? 'privacy' : label === 'Settings' ? 'settings' : 'profile'); setShowProfileEditor(true); } }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-[#474751] hover:bg-[#FFF3F4] hover:text-[#E43136] dark:text-[#D1D1D8] dark:hover:bg-[#2A1C20]"><Icon className="h-4 w-4" />{label}</button>)}<button type="button" onClick={() => { setMessageSoundsEnabled((enabled) => { localStorage.setItem('redball:sounds-muted', String(enabled)); return !enabled; }); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-[#474751] hover:bg-[#FFF3F4] dark:text-[#D1D1D8] dark:hover:bg-[#2A1C20]">{messageSoundsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}{messageSoundsEnabled ? 'Mute message sounds' : 'Enable message sounds'}</button></section></>}
        </div>
      </header>
      {(roomsLoadError || (workspaceTab === 'requests' && requestsLoadError)) && <div role="alert" className="flex shrink-0 items-center justify-between gap-3 border-b border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-800 dark:border-red-950 dark:bg-red-950/30 dark:text-red-200"><span>{workspaceTab === 'requests' && requestsLoadError ? requestsLoadError : roomsLoadError}</span><button type="button" onClick={() => { setRoomsLoadError(''); setRequestsLoadError(''); setListenerRetryVersion((version) => version + 1); }} className="shrink-0 rounded-lg border border-current/20 px-3 py-1.5 font-semibold">Retry</button></div>}
      {workspaceTab === 'room-dms' ? <GroupRoomDMsView currentUser={bowlUser} users={bowlUsers} rooms={rooms} friendships={redBowlFriendships} acceptedFriends={acceptedBowlFriends} updateFriendshipStatus={updateBowlFriendship} sendFriendRequest={sendBowlFriendRequest} blockUser={blockBowlUser} removeFriendship={removeBowlFriendship} addToast={addToast} onUnreadChange={setMessagesHasUnread} /> : workspaceTab === 'community' ? <GroupRoomCommunityView currentUser={bowlUser} users={bowlUsers} rooms={rooms} addToast={addToast} /> : <div className="flex min-h-0 flex-1 overflow-hidden">
      {workspaceTab !== 'my-rooms' && <aside className={`${workspaceTab === 'discover' || selectedRoomId ? 'hidden lg:flex' : 'flex'} w-full lg:w-[31%] lg:min-w-[290px] lg:max-w-[380px] min-h-0 flex-col border-r border-[#DDDDE3] dark:border-[#2C2C35]`}>
        <div className="border-b border-[#DDDDE3] bg-white p-3 dark:border-[#2C2C35] dark:bg-[#111116]">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#E43136]">{workspaceTab === 'discover' ? 'Your communities' : workspaceTab === 'requests' ? 'Invitations & requests' : 'Red Ball'}</p>
              <h2 className="mt-0.5 text-sm font-bold text-[#202020] dark:text-white">{workspaceTab === 'discover' ? 'Joined rooms' : workspaceTab === 'requests' ? 'Requests' : 'Reader lounge'}</h2>
            </div>
          </div>
          {workspaceTab !== 'discover' && <label className="mb-3 flex h-10 items-center gap-2 rounded-xl border border-[#DDDDE3] bg-white px-3 text-[#777782] shadow-sm focus-within:border-[#E43136] dark:border-[#33333D] dark:bg-[#111116]">
            <Search className="h-4 w-4 shrink-0" />
            <input ref={roomSearchInputRef} value={roomSearch} onChange={(event) => setRoomSearch(event.target.value)} placeholder="Search rooms or topics" aria-label="Search group rooms" className="min-w-0 flex-1 bg-transparent text-xs text-[#202020] outline-none placeholder:text-[#9999A3] dark:text-white" />
            {roomSearch && <button type="button" onClick={() => setRoomSearch('')} aria-label="Clear room search" className="rounded-full p-1 hover:bg-black/5 dark:hover:bg-white/10"><X className="h-3.5 w-3.5" /></button>}
          </label>}
          <div className="mt-2 flex items-center justify-between px-0.5 text-[10px] text-[#858590]"><span>{workspaceTab === 'discover' ? 'Latest activity first' : `${filteredRooms.length} matching rooms`}</span><span>{sidebarRooms.length}</span></div>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#F1F1F4] dark:divide-[#2C2C35]">
          {sidebarRooms.length === 0 ? (
            <div className="mx-3 mt-4 rounded-2xl border border-dashed border-[#DDDDE3] p-5 text-center dark:border-[#33333D]">
              <BookOpen className="mx-auto mb-2 h-8 w-8 text-[#E43136]" />
              <p className="text-xs font-semibold text-[#202020] dark:text-white">{workspaceTab === 'requests' ? 'No pending room requests' : workspaceTab === 'discover' ? 'No joined rooms yet' : 'No rooms found'}</p>
              <p className="mt-1 text-[11px] text-[#777782]">{workspaceTab === 'requests' ? 'Join requests you send or receive will appear here.' : workspaceTab === 'discover' ? 'Join a room from the Rooms list to see it here.' : 'Try another search, category, or create a room.'}</p>
            </div>
          ) : sidebarRooms.map((room) => {
            const joined = room.memberIds.includes(currentUser.uid);
            const requested = room.pendingUserIds?.includes(currentUser.uid) || false;
            const banned = room.bannedUserIds?.includes(currentUser.uid) || false;
            const selected = room.id === selectedRoomId;
            const lastActivityMs = room.lastMessageAt ? new Date(room.lastMessageAt).getTime() : 0;
            const activityElapsed = lastActivityMs > 0 ? Math.max(0, clockNow - lastActivityMs) : Number.POSITIVE_INFINITY;
            const recentActivity = activityElapsed <= 10 * 60 * 1000;
            const unread = Boolean(lastActivityMs && room.lastSenderId !== currentUser.uid && (lastReadByRoom[room.id] || 0) < lastActivityMs);
            return (
              <div key={room.id} className={`group flex items-center gap-2.5 px-3.5 py-3 transition-colors ${selected ? 'bg-[#FFF3F4] dark:bg-[#E43136]/15 border-l-[3px] border-[#E43136]' : 'hover:bg-[#FAFAFB] dark:hover:bg-[#1D1D24]'}`}>
                <div style={!room.logoDataUrl ? getRoomLogoStyle(room) : undefined} className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-none bg-[#E43136]/10 text-sm font-bold text-white">{room.logoDataUrl ? <img src={room.logoDataUrl} alt="" className="h-full w-full object-cover" /> : room.name.slice(0, 1).toUpperCase()}</div>
                <button type="button" onClick={() => { setSelectedRoomId(room.id); markRoomRead(room); }} className="min-w-0 flex-1 text-left">
                  <span className="flex items-center gap-1.5"><RoomOverflowText className="flex-1 text-xs font-bold text-[#202020] dark:text-white">{room.name}</RoomOverflowText><span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${room.visibility === 'private' ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-100' : room.visibility === 'password' ? 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-200' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-200'}`}>{room.visibility === 'private' ? 'Private' : room.visibility === 'password' ? 'Password' : 'Public'}</span>{room.isOfficial && <span className="shrink-0 rounded-full bg-[#E43136]/10 px-1.5 py-0.5 text-[9px] font-bold text-[#E43136]">Official</span>}{room.isArchived && <span className="rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700 dark:text-amber-300">Archived</span>}{joined && <span className="rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700 dark:text-emerald-400">Joined</span>}</span>
                  <span className={`mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] ${recentActivity ? unread ? 'font-semibold text-blue-700 dark:text-sky-300' : 'text-sky-700 dark:text-sky-300' : unread ? 'font-semibold text-fuchsia-700 dark:text-fuchsia-300' : 'text-[#777782]'}`}><RoomOverflowText className="flex-1">{room.lastMessage ? `${room.lastSenderId === currentUser.uid ? 'You' : usersById.get(room.lastSenderId)?.displayName || 'Red Bowl reader'}: ${room.lastMessage}` : room.topic || `Started by ${usersById.get(room.creatorId)?.displayName || 'Red Bowl reader'}`}</RoomOverflowText>{unread && <span className={`h-2 w-2 shrink-0 rounded-full ring-2 ${recentActivity ? 'bg-blue-500 ring-blue-100 dark:ring-blue-400/20' : 'bg-fuchsia-500 ring-fuchsia-100 dark:ring-fuchsia-400/20'}`} title={recentActivity ? 'Unread message from the last 10 minutes' : 'Unseen message'} />}</span>
                  <span className="mt-1 flex items-center justify-between gap-2 text-[10px]"><span className="truncate text-[#92929C]">{formatRoomMemberCount(room.memberIds.length)} {room.memberIds.length === 1 ? 'reader' : 'readers'} · {(room.category || 'general').replaceAll('-', ' ')}</span><span className={`shrink-0 rounded-full px-2 py-0.5 font-semibold ${recentActivity ? 'bg-sky-100 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300' : unread ? 'bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-400/15 dark:text-fuchsia-300' : 'bg-[#F1F1F4] text-[#777782] dark:bg-[#26262E] dark:text-[#C4C4CC]'}`}>{lastActivityMs ? <>{formatActivityAge(room.lastMessageAt, clockNow)} · {unread ? 'UNREAD' : 'SEEN'}</> : 'No messages yet'}</span></span>
                </button>
                {workspaceTab === 'requests' && (room.creatorId === currentUser.uid || room.adminIds?.includes(currentUser.uid) || room.coAdminIds?.includes(currentUser.uid) || room.moderatorIds?.includes(currentUser.uid)) && Boolean(room.pendingUserIds?.length) ? (
                  <button type="button" onClick={() => { setSelectedRoomId(room.id); setShowRoomSettings(true); }} className="rounded-lg border border-[#E43136]/30 px-2.5 py-1.5 text-[10px] font-semibold text-[#E43136]">{room.pendingUserIds?.length} review</button>
                ) : joined ? (
                  <button type="button" onClick={() => setSelectedRoomId(room.id)} className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-[#E43136] hover:bg-[#E43136]/10">{room.isArchived ? 'Manage' : 'Open'}</button>
                ) : (
                  <button type="button" disabled={busyRoomId === room.id || requested || banned} onClick={() => void handleJoin(room)} className="rounded-lg bg-[#E43136] px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50">{banned ? 'Blocked' : requested ? 'Requested' : busyRoomId === room.id ? 'Joining…' : room.joinPolicy === 'approval' ? 'Request' : 'Join'}</button>
                )}
              </div>
            );
          })}
        </div>
      </aside>}

        <section className={`${workspaceTab === 'my-rooms' || workspaceTab === 'discover' || selectedRoomId ? 'flex' : 'hidden lg:flex'} min-w-0 flex-1 min-h-0 flex-col`}>
      {workspaceTab === 'my-rooms' && !activeRoom && <div className="min-h-0 flex-1 overflow-y-auto bg-[#FAFAFB] p-4 dark:bg-[#111116] sm:p-6 lg:p-8">
          <div className="mx-auto max-w-6xl">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#E43136]">Your reading communities</p><h2 className="mt-1 text-2xl font-bold text-[#202027] dark:text-white">My Rooms</h2><p className="mt-1 text-xs text-[#777782]">Rooms you joined or manage, with the latest activity.</p></div><button type="button" onClick={() => setShowCreateRoom(true)} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#E43136] px-4 text-xs font-semibold text-white"><Plus className="h-4 w-4" />Create room</button></div>
            <label className="mb-5 flex h-11 max-w-xl items-center gap-2 rounded-xl border border-[#DDDDE3] bg-white px-3 text-[#777782] shadow-sm focus-within:border-[#E43136] dark:border-[#33333D] dark:bg-[#19191F]"><Search className="h-4 w-4 shrink-0" /><input value={roomSearch} onChange={(event) => setRoomSearch(event.target.value)} placeholder="Search your rooms" className="min-w-0 flex-1 bg-transparent text-xs outline-none" />{roomSearch && <button type="button" onClick={() => setRoomSearch('')} aria-label="Clear search"><X className="h-4 w-4" /></button>}</label>
            {renderMyRoomSection('Rooms you created', 'Rooms where you are the owner.', myCreatedRooms, 'You have not created any rooms yet.')}
            {renderMyRoomSection('Rooms you joined', 'Other communities you have joined.', myJoinedRooms, 'You have not joined any other rooms yet. Explore Rooms to find one.')}
          </div>
        </div>}
        {workspaceTab === 'requests' && <div className="min-h-0 flex-1 overflow-y-auto bg-[#FAFAFB] p-4 dark:bg-[#111116] sm:p-6"><div className="mx-auto max-w-4xl"><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#E43136]">Red Bowl inbox</p><h2 className="mt-1 text-2xl font-bold text-[#202027] dark:text-white">Requests</h2><p className="mt-1 text-xs text-[#777782]">Friend requests and room join requests in one place.</p>
          <section className="mt-6"><h3 className="mb-2 text-xs font-bold text-[#303039] dark:text-white">Friend requests</h3><div className="divide-y divide-[#F0F0F3] overflow-hidden rounded-2xl border border-[#E7E7EC] bg-white dark:divide-[#2C2C35] dark:border-[#33333D] dark:bg-[#19191F]">{redBowlFriendships.filter((item) => item.status === 'pending' && (item.receiverId === currentUser.uid || item.requesterId === currentUser.uid)).map((item) => { const inbound = item.receiverId === currentUser.uid; const person = usersById.get(inbound ? item.requesterId : item.receiverId); return <div key={item.id} className="flex items-center gap-3 p-3"><UserAvatar photoURL={person?.photoURL || ''} name={person?.displayName || 'Red Bowl reader'} size="md" /><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-[#303039] dark:text-white">{person?.displayName || 'Red Bowl reader'} <span className="font-normal text-[#858590]">@{person?.username || 'reader'}</span></p><p className="mt-0.5 text-[10px] text-[#858590]">{inbound ? 'Sent you a friend request' : 'Friend request sent · waiting for a reply'}</p></div>{inbound ? <><button type="button" onClick={() => void updateFriendshipStatus(item.id, 'accepted')} className="rounded-lg bg-[#E43136] px-3 py-2 text-[10px] font-semibold text-white">Accept</button><button type="button" onClick={() => void updateFriendshipStatus(item.id, 'rejected')} className="rounded-lg px-2 py-2 text-[10px] text-[#777782]">Decline</button></> : <span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-[9px] font-semibold text-amber-700 dark:text-amber-300">Pending</span>}</div>; })}{redBowlFriendships.filter((item) => item.status === 'pending' && (item.receiverId === currentUser.uid || item.requesterId === currentUser.uid)).length === 0 && <p className="p-4 text-xs text-[#858590]">No pending friend requests.</p>}</div></section>
          <section className="mt-6"><h3 className="mb-2 text-xs font-bold text-[#303039] dark:text-white">Room requests</h3><div className="grid gap-3 sm:grid-cols-2">{rooms.filter((room) => room.pendingUserIds?.includes(currentUser.uid) || ((room.creatorId === currentUser.uid || room.adminIds?.includes(currentUser.uid) || room.coAdminIds?.includes(currentUser.uid) || room.moderatorIds?.includes(currentUser.uid)) && Boolean(room.pendingUserIds?.length))).map((room) => { const incoming = room.creatorId === currentUser.uid || room.adminIds?.includes(currentUser.uid) || room.coAdminIds?.includes(currentUser.uid) || room.moderatorIds?.includes(currentUser.uid); return <article key={room.id} className="flex items-center gap-3 rounded-2xl border border-[#E7E7EC] bg-white p-4 dark:border-[#33333D] dark:bg-[#19191F]"><div style={getRoomLogoStyle(room)} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-sm font-bold text-white">{room.name.slice(0, 2).toUpperCase()}</div><div className="min-w-0 flex-1"><p className="truncate text-xs font-bold text-[#303039] dark:text-white">{room.name}</p><p className="text-[10px] text-[#858590]">{incoming ? `${room.pendingUserIds?.length || 0} readers waiting for approval` : 'Your join request is pending'}</p></div>{incoming ? <button type="button" onClick={() => { setSelectedRoomId(room.id); setShowRoomSettings(true); }} className="rounded-lg bg-[#E43136] px-3 py-2 text-[10px] font-semibold text-white">Review</button> : <span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-[9px] font-semibold text-amber-700 dark:text-amber-300">Pending</span>}</article>; })}{rooms.filter((room) => room.pendingUserIds?.includes(currentUser.uid) || ((room.creatorId === currentUser.uid || room.adminIds?.includes(currentUser.uid) || room.coAdminIds?.includes(currentUser.uid) || room.moderatorIds?.includes(currentUser.uid)) && Boolean(room.pendingUserIds?.length))).length === 0 && <p className="rounded-xl border border-dashed border-[#DDDDE3] p-4 text-xs text-[#858590] dark:border-[#363640]">No pending room requests.</p>}</div></section>
        </div></div>}
        {workspaceTab !== 'requests' && (activeRoom ? <>
          <header className="h-14 shrink-0 px-3 sm:px-4 border-b border-white/15 bg-gradient-to-r from-[#E43136] via-[#9A45D1] to-[#4F8DEB] text-white flex items-center justify-between gap-2 shadow-sm">
            <div className="flex min-w-0 items-center gap-2.5">
              <button type="button" onClick={() => setSelectedRoomId(null)} className="lg:hidden p-1 text-[#777782]" aria-label="Back to rooms"><ArrowLeft className="w-5 h-5" /></button>
              <div style={!activeRoom.logoDataUrl ? getRoomLogoStyle(activeRoom) : undefined} className="grid h-9 w-9 place-items-center overflow-hidden rounded-none text-[10px] font-bold text-white">{activeRoom.logoDataUrl ? <img src={activeRoom.logoDataUrl} alt="" className="h-full w-full object-cover" /> : activeRoom.name.slice(0, 2).toUpperCase()}</div>
              <div className="min-w-0"><h3 className="flex items-center gap-1.5 truncate text-sm font-bold text-white">{activeRoom.name}{activeRoom.isOfficial && <span className="shrink-0 rounded-full bg-white/15 px-1.5 py-0.5 text-[9px] font-bold text-white">Redcover Official</span>}</h3><p className="text-[10px] text-white/75 truncate">{activeRoom.topic || `${formatRoomMemberCount(activeRoom.memberIds.length)} readers · ${(activeRoom.category || 'general').replaceAll('-', ' ')}`} · Managed by {usersById.get(activeRoom.creatorId)?.displayName || 'Red Bowl reader'}</p></div>
            </div>
            <div className="relative flex items-center gap-1 shrink-0">
              <button type="button" onClick={() => { setShowRoomMembers((value) => !value); setShowRoomMenu(false); }} aria-expanded={showRoomMembers} title="View room members" className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[11px] font-semibold text-white hover:bg-white/15 lg:hidden"><Users className="h-4 w-4" />{formatRoomMemberCount(activeRoom.memberIds.length)}</button>
              <button type="button" onClick={() => { setShowRoomMenu((value) => !value); setShowRoomMembers(false); }} aria-label="Room options" aria-expanded={showRoomMenu} className="rounded-lg p-2 text-white hover:bg-white/15"><MoreHorizontal className="h-4 w-4" /></button>
              {showRoomMenu && <div className="absolute right-0 top-11 z-30 w-52 overflow-hidden rounded-xl border border-[#E4E4EA] bg-white p-1.5 shadow-xl dark:border-[#363640] dark:bg-[#1B1B22]">
                <button type="button" onClick={() => { setShowRoomAbout(true); setShowRoomMenu(false); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[#35353E] hover:bg-[#F6F6F8] dark:text-white dark:hover:bg-[#292930]"><Info className="h-4 w-4 text-[#E43136]" />About this room</button>
                <button type="button" onClick={() => { void copyInviteLink(activeRoom); setShowRoomMenu(false); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[#35353E] hover:bg-[#F6F6F8] dark:text-white dark:hover:bg-[#292930]"><Share2 className="h-4 w-4 text-[#E43136]" />Share room invite</button>
                {isRoomModerator && <button type="button" onClick={() => { setShowRoomSettings(true); setShowRoomMenu(false); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[#35353E] hover:bg-[#F6F6F8] dark:text-white dark:hover:bg-[#292930]"><Settings className="h-4 w-4 text-[#E43136]" />Room control center</button>}
                {isMember && !isCreator && <button type="button" onClick={() => { setShowRoomMenu(false); void handleLeave(); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[#B82D34] hover:bg-red-50 dark:hover:bg-red-950/20"><ArrowLeft className="h-4 w-4" />Leave room</button>}
              </div>}
              <button type="button" onClick={() => { setSelectedRoomId(null); setReplyingTo(null); setShowRoomMenu(false); setShowRoomMembers(false); }} aria-label="Close room" title="Close room" className="rounded-lg p-2 text-white transition hover:bg-white/15"><X className="h-4 w-4" /></button>
            </div>
          </header>
          {pinnedMessages.length > 0 && <button type="button" onClick={() => setShowPinnedList(true)} className="flex w-full shrink-0 items-center gap-2 border-b border-[#E5D6FF] bg-gradient-to-r from-[#FFF4F5] via-[#F7F0FF] to-[#EFF7FF] px-3 py-2 text-left dark:border-white/10 dark:from-[#24191F] dark:via-[#211A2B] dark:to-[#172231]"><Pin className="h-4 w-4 shrink-0 text-[#9A45D1]" /><span className="min-w-0 flex-1"><span className="block text-[9px] font-bold uppercase tracking-wide text-[#9A45D1]">Pinned · {pinnedMessages.length}</span><span className="block truncate text-[11px] font-semibold text-[#303039] dark:text-white">{pinnedMessages[0].text || `${pinnedMessages[0].senderName} pinned a message`}</span></span><span className="shrink-0 text-[10px] font-semibold text-[#7B56B2] dark:text-[#D2B8FF]">View all</span></button>}
          {activeRoom.isArchived && <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-300 bg-amber-50 px-4 py-2 text-[11px] text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200"><span>This room is archived and read-only. Room admins can restore it from settings.</span>{isRoomAdmin && <button type="button" onClick={() => setShowRoomSettings(true)} className="font-semibold underline underline-offset-2">Restore room</button>}</div>}
          <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-4 sm:px-5">
            <div className="mx-auto w-full max-w-3xl">
              {messages.length === 0 && isMember && <div className="py-16 text-center"><BookOpen className="mx-auto mb-2 w-10 h-10 text-[#E43136]" /><p className="text-sm font-semibold text-[#202020] dark:text-white">Welcome to {activeRoom.name}</p><p className="mt-1 text-xs text-[#777782]">Share a book or start chatting with the room.</p></div>}
              {messages.map((message, index) => {
                const own = message.senderId === currentUser.uid;
                const samePrevious = index > 0 && messages[index - 1].senderId === message.senderId;
                const sameNext = index < messages.length - 1 && messages[index + 1].senderId === message.senderId;
                const showSender = index === 0 || messages[index - 1].senderId !== message.senderId;
                const sender = usersById.get(message.senderId);
                const senderProfile = bowlProfiles[message.senderId];
                const isAdmin = Boolean(activeRoom.creatorId === message.senderId || activeRoom.adminIds?.includes(message.senderId) || activeRoom.coAdminIds?.includes(message.senderId));
                const isMod = Boolean(!isAdmin && activeRoom.moderatorIds?.includes(message.senderId));
                const isStaff = Boolean(!isAdmin && !isMod && activeRoom.staffIds?.includes(message.senderId));
                const roleLabel = isAdmin ? 'Admin' : isMod ? 'Mod' : isStaff ? 'Staff' : '';
                const expanded = expandedMessageIds.has(message.id);
                return <div key={message.id} data-room-message className={`flex items-end gap-1.5 sm:gap-2 ${showSender ? 'mt-4' : 'mt-0.5'} ${own ? 'justify-end' : 'justify-start'}`}>
                  {!own && showSender && <button type="button" onClick={() => openReaderProfile(sender || null)} className="shrink-0 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#E43136]" aria-label={`View ${message.senderName}'s profile`}><BowlMemberAvatar uid={message.senderId} name={senderProfile?.displayName || sender?.displayName || message.senderName || 'Reader'} photoURL={senderProfile?.avatarDataUrl || sender?.photoURL} size="sm" /></button>}
                  {!own && !showSender && <span className="h-8 w-8 shrink-0" />}
                  <div className={`max-w-[78%] sm:max-w-[62%] ${own ? 'items-end' : 'items-start'} flex min-w-0 flex-col`}>
                  {showSender && <button type="button" onClick={() => { if (!own && sender) insertRoomMention(sender); }} className={`mb-1 inline-flex max-w-full items-center gap-1 truncate px-1 text-[10px] font-bold ${isAdmin ? 'text-red-400' : isMod ? 'text-amber-300' : isStaff ? 'text-sky-300' : 'text-[#A8A8B4]'}`}>
                    <span className="truncate">@{senderProfile?.username || sender?.username || 'reader'}</span>{roleLabel && <span className="shrink-0 opacity-90">({roleLabel})</span>}{isAdmin && <Crown className="h-3 w-3 shrink-0" />}{isMod && <Shield className="h-3 w-3 shrink-0" />}
                  </button>}
                  <div style={{ transform: swipingMessage?.id === message.id && swipingMessage.offset ? `translateX(${own ? -swipingMessage.offset : swipingMessage.offset}px)` : undefined }} className={`relative max-w-full cursor-pointer px-3 py-2 text-[13px] leading-[1.4] transition-[transform,border-radius] duration-150 ease-out ${own ? 'bg-[#E43136] text-white' : 'bg-[#F1F1F4] text-[#202020] dark:bg-[#22222A] dark:text-white'} rounded-2xl ${own ? `${samePrevious ? 'rounded-tr-md ' : ''}${sameNext ? 'rounded-br-md' : 'rounded-br-sm'}` : `${samePrevious ? 'rounded-tl-md ' : ''}${sameNext ? 'rounded-bl-md' : 'rounded-bl-sm'}`}`} onClick={(event) => { if ((event.target as HTMLElement).closest('button')) return; setExpandedMessageIds((previous) => previous.has(message.id) ? new Set() : new Set([message.id])); }} onDoubleClick={() => beginRoomReply(message)} onContextMenu={(event) => { event.preventDefault(); setSelectedMessageActions(message); }} onTouchStart={(event) => { const touch = event.touches[0]; messageTouchStart.current = { x: touch.clientX, y: touch.clientY }; messagePressTimer.current = window.setTimeout(() => setSelectedMessageActions(message), 550); }} onTouchEnd={(event) => { if (messagePressTimer.current) window.clearTimeout(messagePressTimer.current); const start = messageTouchStart.current; const touch = event.changedTouches[0]; const distance = start ? touch.clientX - start.x : 0; const towardReply = own ? -distance : distance; if (start && towardReply > 65 && towardReply > Math.abs(touch.clientY - start.y)) { setSwipingMessage({ id: message.id, offset: 44 }); beginRoomReply(message); window.setTimeout(() => setSwipingMessage(null), 180); } else setSwipingMessage(null); messageTouchStart.current = null; }} onTouchMove={(event) => { const touch = event.touches[0]; const start = messageTouchStart.current; if (start && Math.abs(touch.clientY - start.y) > 12 && messagePressTimer.current) window.clearTimeout(messagePressTimer.current); if (start) { const distance = touch.clientX - start.x; const towardReply = own ? -distance : distance; if (towardReply > 4 && towardReply > Math.abs(touch.clientY - start.y)) setSwipingMessage({ id: message.id, offset: Math.min(44, towardReply * 0.45) }); } }} title="Tap for message details · Swipe to reply">
                    {swipingMessage?.id === message.id && <span className={`absolute top-1/2 -translate-y-1/2 text-[#E43136] transition-opacity ${own ? '-right-6' : '-left-6'}`}><CornerUpLeft className="h-4 w-4" /></span>}
                    {!message.isDeletedForEveryone && message.replyTo && <div className="mb-1 border-l-2 border-[#E43136] pl-2 text-[10px] opacity-75">{usersById.get(message.replyTo.senderId || '')?.displayName || 'Red Bowl reader'}: {message.replyTo.text}</div>}
                    {message.isDeletedForEveryone ? <p className="text-[11px] italic opacity-70">Message removed.</p> : <>
                      {message.roomAttachment && <RedBowlRoomInviteCard room={message.roomAttachment} onNotice={addToast} />}
                      {!message.roomAttachment && <RedBowlRoomLinkPreviews text={message.text} onNotice={addToast} />}
                      {message.bookAttachment && <div className="mb-2"><RedCodeCard bookId={message.bookAttachment.id || message.bookAttachment.bookId || ''} title={message.bookAttachment.title} author={message.bookAttachment.author || message.bookAttachment.authorName || 'Author'} coverURL={message.bookAttachment.coverURL} description={message.bookAttachment.description} redCode={message.bookAttachment.redCode} /></div>}
                      {textWithoutRedBowlRoomLinks(message.text) && <p className="whitespace-pre-wrap break-words text-[12px] leading-[1.35]">{textWithoutRedBowlRoomLinks(message.text).split(/(@[\w.]+)/g).map((part, index) => { const mention = (message.mentions || []).find((item) => `@${item.username}`.toLowerCase() === part.toLowerCase()); return mention ? <button key={`${message.id}-mention-${index}`} type="button" onClick={() => { if (own && !message.replyTo) void handleMessageAction('message.mention.remove', message, undefined, mention.uid); }} className={mention.uid === currentUser.uid ? 'rounded bg-[#FFE66D]/20 px-1 font-bold text-[#D39B00] underline decoration-[#FFE66D]/70 dark:text-[#FFE66D]' : 'rounded bg-black/5 px-1 font-medium text-[#777782] dark:bg-white/10 dark:text-[#B6B6C0]'}>{part}</button> : part; })}</p>}
                    </>}
                  {expanded && !message.isDeletedForEveryone && <div className="mt-1.5 flex items-center justify-end gap-2 border-t border-current/10 pt-1"><span className="text-[9px] opacity-70">{formatTime(message.createdAt)}{pinnedMessages.some((pin) => pin.messageId === message.id) ? ' · pinned' : ''}</span><button data-message-action-trigger type="button" aria-label="Message actions" title="Message actions" onClick={() => setSelectedMessageActions((current) => current?.id === message.id ? null : message)} className="rounded p-0.5 opacity-80 hover:bg-black/10"><MoreHorizontal className="h-3.5 w-3.5" /></button></div>}
                  </div>
                  {selectedMessageActions?.id === message.id && !message.isDeletedForEveryone && <div data-message-action-menu role="menu" aria-label="Message actions" className={`mt-1 w-44 overflow-hidden rounded-xl border border-[#383842] bg-[#1B1B22] p-1 shadow-xl ${own ? 'self-end' : 'self-start'}`}>
                    <button role="menuitem" type="button" onClick={() => { beginRoomReply(message); setSelectedMessageActions(null); }} className="block w-full rounded-lg px-2.5 py-2 text-left text-[11px] text-white hover:bg-white/10">Reply</button>
                    <button role="menuitem" type="button" onClick={() => { void navigator.clipboard.writeText(message.text || '').then(() => addToast('Message copied.', 'success')).catch(() => addToast('Could not copy this message.', 'error')); setSelectedMessageActions(null); }} className="block w-full rounded-lg px-2.5 py-2 text-left text-[11px] text-white hover:bg-white/10">Copy text</button>
                    <button role="menuitem" type="button" onClick={() => { openReaderProfile(sender || null, true); setSelectedMessageActions(null); }} className="block w-full rounded-lg px-2.5 py-2 text-left text-[11px] text-white hover:bg-white/10">View profile</button>
                    {isRoomModerator && <button role="menuitem" type="button" onClick={() => { const pinned = pinnedMessages.some((item) => item.messageId === message.id); void handleMessageAction(pinned ? 'message.unpin' : 'message.pin', message); setSelectedMessageActions(null); }} className="block w-full rounded-lg px-2.5 py-2 text-left text-[11px] text-white hover:bg-white/10">{pinnedMessages.some((item) => item.messageId === message.id) ? 'Unpin message' : 'Pin message'}</button>}
                    {(own || isRoomModerator) && !message.isDeletedForEveryone && <button role="menuitem" type="button" onClick={() => { void handleMessageAction('message.delete', message); setSelectedMessageActions(null); }} className="block w-full rounded-lg px-2.5 py-2 text-left text-[11px] text-red-300 hover:bg-white/10">Remove message and attachments</button>}
                    {isRoomModerator && !own && <>
                      <button role="menuitem" type="button" onClick={() => { const reason = window.prompt('Reason for banning this reader from the room?'); if (reason?.trim()) void handleMessageAction('member.ban', message, reason); setSelectedMessageActions(null); }} className="block w-full rounded-lg px-2.5 py-2 text-left text-[11px] text-red-300 hover:bg-white/10">Ban from room</button>
                      <button role="menuitem" type="button" onClick={() => { void handleMessageAction('member.kick', message); setSelectedMessageActions(null); }} className="block w-full rounded-lg px-2.5 py-2 text-left text-[11px] text-red-300 hover:bg-white/10">Kick from room</button>
                    </>}
                  </div>}
                  </div>
                </div>;
              })}
              <div ref={messagesEndRef} />
            </div>
          </div>
          {isMember && !activeRoom.isArchived ? <ChatComposer key={activeRoom.id} compact maxWords={400} chatId={`group-room_${activeRoom.id}`} allBooks={shareableBooks} mentionCandidates={mentionCandidates} mentionToInsert={mentionToInsert} replyingTo={replyingTo} onCancelReply={() => setReplyingTo(null)} onDropReply={setReplyingTo} onSendMessage={async (text, options) => { await sendGroupRoomMessage(activeRoom, bowlUser, text, options); const mentionUids = options?.mentionUids || []; if (mentionUids.length) { const key = `redball:recent-mentions:${currentUser.uid}`; let previous: string[] = []; try { const saved = JSON.parse(localStorage.getItem(key) || "[]"); if (Array.isArray(saved)) previous = saved.filter((uid): uid is string => typeof uid === "string"); } catch { /* start with an empty history */ } try { localStorage.setItem(key, JSON.stringify([...new Set([...previous, ...mentionUids])].slice(-100))); } catch { /* suggestions still use server-side mention history */ } } }} /> : !isMember ? <div className="border-t border-[#DDDDE3] p-3 text-center dark:border-[#2C2C35]"><p className="mb-2 text-xs text-[#777782]">{activeRoom.isArchived ? 'This room is closed to new readers.' : activeRoom.joinPolicy === 'approval' ? 'Ask a room moderator to join before you can read and post.' : 'Join the room to see the conversation and share books.'}</p>{!activeRoom.isArchived && <button type="button" disabled={busyRoomId === activeRoom.id || activeRoom.bannedUserIds?.includes(currentUser.uid) || activeRoom.pendingUserIds?.includes(currentUser.uid)} onClick={() => void handleJoin(activeRoom)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#E43136] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">{activeRoom.pendingUserIds?.includes(currentUser.uid) ? <><Check className="h-3.5 w-3.5" />Request sent</> : busyRoomId === activeRoom.id ? 'Joining…' : activeRoom.joinPolicy === 'approval' ? 'Request to join' : 'Join room'}</button>}</div> : <div className="border-t border-[#DDDDE3] p-3 text-center text-xs text-[#858590] dark:border-[#2C2C35]">Archived room · read-only</div>}
          </div>
          <aside aria-label="Room members" className="hidden w-56 shrink-0 flex-col border-l border-[#2C2C35] bg-[#111116] lg:flex xl:w-64">
            <header className="border-b border-[#2C2C35] px-4 py-4"><div className="flex items-center justify-between"><h4 className="text-xs font-bold text-white">Members</h4><span className="rounded-full bg-white/5 px-2 py-1 text-[10px] font-semibold text-[#C4C4CC]">{formatRoomMemberCount(activeRoom.memberIds.length)}</span></div><p className="mt-1 text-[10px] text-[#858590]"><span className="text-emerald-400">{onlineRoomMembers.length} online</span> · {offlineRoomMembers.length} offline</p></header>
            <label className="m-3 flex h-9 items-center gap-2 rounded-lg border border-[#303039] bg-[#19191F] px-2.5 text-[#858590]"><Search className="h-3.5 w-3.5" /><input value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} placeholder="Find a member" className="min-w-0 flex-1 bg-transparent text-[11px] text-white outline-none placeholder:text-[#777782]" /></label>
            <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
              {onlineRoomMembers.length > 0 && <p className="px-2 pb-1 pt-2 text-[9px] font-bold uppercase tracking-[.14em] text-emerald-400">Online · {onlineRoomMembers.length}</p>}
              {onlineRoomMembers.map((user) => renderRoomMember(user, true))}{offlineRoomMembers.length > 0 && <p className="px-2 pb-1 pt-4 text-[9px] font-bold uppercase tracking-[.14em] text-[#B6A256]">Offline · {offlineRoomMembers.length}</p>}
              {offlineRoomMembers.map((user) => renderRoomMember(user, false))}{activeRoomMembers.length === 0 && <p className="px-3 py-8 text-center text-xs text-[#858590]">No members match that search.</p>}
            </div>
          </aside>
          </div>
        </> : workspaceTab === 'discover' ? <div className="relative min-h-0 flex-1 overflow-y-auto bg-[radial-gradient(ellipse_at_15%_0%,rgba(255,112,147,.16),transparent_34%),radial-gradient(ellipse_at_90%_12%,rgba(83,193,255,.14),transparent_32%),radial-gradient(ellipse_at_60%_95%,rgba(177,111,255,.12),transparent_38%),linear-gradient(135deg,#FCFAFF,#F8FBFF_52%,#FFF9FC)] dark:bg-[radial-gradient(ellipse_at_15%_0%,rgba(255,92,131,.14),transparent_34%),radial-gradient(ellipse_at_90%_12%,rgba(63,154,255,.14),transparent_32%),radial-gradient(ellipse_at_60%_95%,rgba(170,103,255,.12),transparent_38%),linear-gradient(135deg,#111116,#15151D_52%,#19141B)]">
          <div className="mx-auto w-full max-w-5xl space-y-4 p-3 pb-6 sm:space-y-6 sm:p-6 lg:p-8">
            <section className="rounded-2xl border border-white/80 bg-white/85 p-3 shadow-[0_18px_55px_-38px_rgba(92,65,170,.45)] backdrop-blur-xl dark:border-white/10 dark:bg-[#19191F]/90 sm:p-5">
              <div className="mb-3 flex items-end justify-between gap-2"><div className="min-w-0"><p className="text-[9px] font-bold uppercase tracking-[.16em] text-[#E43136] sm:text-[10px]">Discover Red Bowl</p><h3 className="mt-1 text-lg font-bold text-[#25252E] dark:text-white sm:text-2xl">Find your next reading room</h3></div><span className="shrink-0 rounded-full bg-[#F3F0FF] px-2.5 py-1 text-[9px] font-semibold text-[#7654C7] dark:bg-[#302744] dark:text-[#D3C3FF] sm:text-[10px]">{rooms.filter((room) => room.isPublic && !room.isArchived).length} public</span></div>
              <label className="flex h-12 items-center gap-2.5 rounded-2xl border border-[#DDDDE3] bg-[#FAFAFB] px-3.5 text-[#777782] shadow-sm transition focus-within:border-[#9A64E8] focus-within:ring-4 focus-within:ring-[#9A64E8]/10 dark:border-[#383842] dark:bg-[#111116]"><Search className="h-4 w-4 shrink-0 text-[#9A64E8]" /><input value={roomSearch} onChange={(event) => setRoomSearch(event.target.value)} placeholder="Search rooms, books, or topics" aria-label="Search public rooms" className="min-w-0 flex-1 bg-transparent text-sm text-[#25252E] outline-none placeholder:text-[#9999A3] dark:text-white" />{roomSearch && <button type="button" onClick={() => setRoomSearch('')} aria-label="Clear search" className="rounded-full p-2 hover:bg-black/5 dark:hover:bg-white/10"><X className="h-4 w-4" /></button>}</label>
              <div className="mt-3 flex gap-2 overflow-x-auto pb-1 no-scrollbar">{[['all','All rooms'],['official','Official'],['book-club','Book clubs'],['new-releases','New'],['fantasy-sci-fi','Fantasy'],['graphic-novels','Graphic'],['writers','Writers']].map(([id,label]) => <button key={id} type="button" onClick={() => setCategoryFilter(id)} className={`shrink-0 rounded-full border px-3 py-1.5 text-[10px] font-semibold transition ${categoryFilter === id ? 'border-[#6D54D8] bg-[#6D54D8] text-white shadow-sm' : 'border-[#E2DFEA] bg-white/80 text-[#686477] hover:border-[#A47BEE] dark:border-[#383842] dark:bg-[#17171D] dark:text-[#C4C4CC]'}`}>{label}</button>)}</div>
            </section>

            {!roomSearch.trim() && <section aria-label="Your joined rooms" className="rounded-2xl border border-white/70 bg-white/75 p-3 shadow-sm backdrop-blur-lg dark:border-white/10 dark:bg-[#19191F]/80 lg:hidden">
              <div className="mb-2.5 flex items-center justify-between gap-2"><div><p className="text-[9px] font-bold uppercase tracking-[.15em] text-[#6D54D8]">Your rooms</p><h3 className="mt-0.5 text-sm font-bold text-[#292932] dark:text-white">Joined rooms</h3></div><span className="rounded-full bg-[#F0EAFE] px-2.5 py-1 text-[9px] font-bold text-[#7654C7] dark:bg-[#302744] dark:text-[#D3C3FF]">{joinedRoomsSorted.length}</span></div>
              {joinedRoomsSorted.length ? <div className="flex snap-x gap-2.5 overflow-x-auto pb-1 no-scrollbar">{joinedRoomsSorted.map((room) => { const lastAt = room.lastMessageAt ? new Date(room.lastMessageAt).getTime() : 0; const elapsed = lastAt ? Math.max(0, clockNow - lastAt) : Number.POSITIVE_INFINITY; const recent = elapsed <= 10 * 60 * 1000; const unread = Boolean(lastAt && room.lastSenderId !== currentUser.uid && (lastReadByRoom[room.id] || 0) < lastAt); return <button key={room.id} type="button" onClick={() => { markRoomRead(room); setSelectedRoomId(room.id); }} className="flex w-[min(82vw,280px)] shrink-0 snap-start items-center gap-3 rounded-xl border border-[#E7E4F0] bg-white/90 p-3 text-left shadow-sm transition active:scale-[.98] dark:border-[#363640] dark:bg-[#202027]"><div style={!room.logoDataUrl ? getRoomLogoStyle(room) : undefined} className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-none text-sm font-extrabold text-white">{room.logoDataUrl ? <img src={room.logoDataUrl} alt="" className="h-full w-full object-cover" /> : room.name.slice(0, 2).toUpperCase()}</div><span className="min-w-0 flex-1"><span className="flex items-center gap-1.5"><RoomOverflowText className="flex-1 text-xs font-bold text-[#292932] dark:text-white">{room.name}</RoomOverflowText>{unread && <span className={`h-2 w-2 shrink-0 rounded-full ${recent ? 'bg-blue-500' : 'bg-fuchsia-500'}`} />}</span><span className={`mt-1 block min-w-0 text-[10px] ${recent ? 'text-blue-700 dark:text-sky-300' : unread ? 'text-fuchsia-700 dark:text-fuchsia-300' : 'text-[#777782]'}`}><RoomOverflowText>{room.lastMessage ? `${room.lastSenderId === currentUser.uid ? 'You' : usersById.get(room.lastSenderId)?.displayName || 'Reader'}: ${room.lastMessage}` : room.topic || 'Start the conversation'}</RoomOverflowText></span><span className={`mt-1 block text-[9px] font-semibold ${recent ? 'text-sky-600 dark:text-sky-300' : 'text-[#92929C]'}`}>{formatActivityAge(room.lastMessageAt, clockNow) || 'No messages yet'}{unread ? ' · Unread' : ''}</span></span></button>; })}</div> : <p className="rounded-xl bg-white/75 px-3 py-3 text-[11px] text-[#777782] dark:bg-[#202027] dark:text-[#B6B6C0]">Join a room below and it will appear here, sorted by its latest message.</p>}
            </section>}

            {(() => { const publicRooms = rooms.filter((room) => room.isPublic && !room.isArchived && (!roomSearch.trim() || `${room.name} ${room.topic} ${room.creatorName} ${room.category || ''}`.toLocaleLowerCase().includes(roomSearch.trim().toLocaleLowerCase()))); const leadingRoom = [...publicRooms].sort((a, b) => b.memberIds.length - a.memberIds.length || new Date(b.lastMessageAt || b.createdAt).getTime() - new Date(a.lastMessageAt || a.createdAt).getTime())[0]; const officialRooms = publicRooms.filter((room) => room.isOfficial).sort((a, b) => (a.officialOrder || 99) - (b.officialOrder || 99)); const communityRooms = publicRooms.filter((room) => !room.isOfficial); const renderRoomCard = (room: GroupRoom) => {
              const member = room.memberIds.includes(currentUser.uid);
              const pending = room.pendingUserIds?.includes(currentUser.uid);
              const unread = Boolean(room.lastMessageAt && room.lastSenderId !== currentUser.uid && (lastReadByRoom[room.id] || 0) < new Date(room.lastMessageAt).getTime());
              const recentActivity = Boolean(room.lastMessageAt && clockNow - new Date(room.lastMessageAt).getTime() <= 10 * 60 * 1000);
              const managerName = usersById.get(room.creatorId)?.displayName || room.creatorName || 'Reader';
              return <article key={room.id} className="group relative min-h-[190px] overflow-hidden rounded-3xl border border-white/80 bg-white/90 shadow-[0_18px_52px_-38px_rgba(66,67,142,.32)] transition hover:-translate-y-0.5 hover:shadow-[0_24px_62px_-38px_rgba(94,70,174,.45)] dark:border-white/10 dark:bg-[#19191F]/95 sm:min-h-[230px]">
                <div style={{ backgroundImage: `linear-gradient(180deg, ${getRoomGradientColors(room)[0]}, ${getRoomGradientColors(room)[1]})` }} className="absolute inset-y-0 left-0 w-1.5" />
                <div className="grid min-h-[190px] gap-4 p-4 pl-6 sm:min-h-[230px] sm:grid-cols-[minmax(0,1fr)_200px] sm:items-center sm:gap-5 sm:p-7 sm:pl-9">
                  <div className="flex min-w-0 items-start gap-3 sm:gap-5">
                    <div style={!room.logoDataUrl ? getRoomLogoStyle(room) : undefined} className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-none bg-[#E43136]/10 text-base font-extrabold tracking-wide text-white shadow-inner sm:h-[76px] sm:w-[76px] sm:text-lg">{room.logoDataUrl ? <img src={room.logoDataUrl} alt="" className="h-full w-full object-cover" /> : room.name.slice(0, 2).toUpperCase()}</div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2"><h4 className="min-w-0 flex-1 text-lg font-extrabold tracking-tight text-[#292932] dark:text-white sm:text-xl"><RoomOverflowText>{room.name}</RoomOverflowText></h4>{room.isOfficial && <span className="rounded-full bg-[#E43136]/10 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wide text-[#E43136]">Official room</span>}<span className={`rounded-full px-2.5 py-1 text-[9px] font-bold ${room.visibility === 'private' ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-100' : room.visibility === 'password' ? 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-200' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-200'}`}>{room.visibility === 'private' ? 'Private' : room.visibility === 'password' ? 'Password protected' : 'Public'}</span></div>
                      <p className="mt-1.5 line-clamp-2 max-w-3xl text-[11px] leading-relaxed text-[#686873] dark:text-[#B8B8C2] sm:mt-2 sm:line-clamp-3 sm:text-[13px]">{room.topic || 'A reader community on Red Bowl. Join the conversation and meet readers.'}</p>
                      {member && room.lastMessage && <p className={`mt-2 truncate text-[11px] ${recentActivity ? unread ? 'font-semibold text-blue-700 dark:text-sky-300' : 'text-sky-700 dark:text-sky-300' : unread ? 'font-semibold text-fuchsia-700 dark:text-fuchsia-300' : 'text-[#858590]'}`}>{room.lastSenderId === currentUser.uid ? 'You' : usersById.get(room.lastSenderId)?.displayName || 'Reader'}: {room.lastMessage}</p>}
                      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[9px] sm:mt-4 sm:gap-2 sm:text-[10px]">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F5F7] px-2.5 py-1.5 font-semibold text-[#555560] dark:bg-[#25252D] dark:text-[#D4D4DB]"><Users className="h-3.5 w-3.5 text-[#E43136]" />{formatRoomMemberCount(room.memberIds.length)} readers</span>
                        <span className="rounded-full border border-[#E9E9EE] px-2.5 py-1.5 capitalize text-[#777782] dark:border-[#383842] dark:text-[#B6B6BF]">{(room.category || 'general').replaceAll('-', ' ')}</span>
                        <span className="truncate text-[#858590]">Managed by <strong className="font-semibold text-[#5E5E68] dark:text-[#D0D0D6]">{managerName}</strong></span>{room.lastMessageAt && <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 font-bold ${recentActivity ? 'bg-blue-100 text-blue-700 dark:bg-blue-400/15 dark:text-sky-300' : unread ? 'bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-400/15 dark:text-fuchsia-300' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300'}`}><span className={`h-1.5 w-1.5 rounded-full ${recentActivity ? 'bg-blue-500' : unread ? 'bg-fuchsia-500' : 'bg-emerald-500'}`} />{unread ? 'UNSEEN' : 'SEEN'} · {formatActivityAge(room.lastMessageAt, clockNow)}</span>}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-t border-[#F0F0F3] pt-4 dark:border-[#303039] sm:flex-col sm:items-stretch sm:justify-center sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0 dark:sm:border-[#303039]">
                    <div className="text-[10px] text-[#858590]">{room.visibility === 'private' ? 'Invite only · hidden from discovery' : room.visibility === 'password' ? `Password required${room.joinPolicy === 'approval' ? ' · then moderator approval' : ''}` : room.joinPolicy === 'approval' ? 'Public · moderator approval required' : 'Public · open to readers'}</div>
                    <button type="button" disabled={busyRoomId === room.id || Boolean(pending)} onClick={() => { if (member) { markRoomRead(room); setSelectedRoomId(room.id); } else void handleJoin(room); }} className="inline-flex h-10 shrink-0 items-center justify-center rounded-xl bg-[#E43136] px-5 text-xs font-bold text-white shadow-sm transition hover:bg-[#CE292F] disabled:opacity-60">{busyRoomId === room.id ? <Loader2 className="h-4 w-4 animate-spin" /> : member ? 'Open room' : pending ? 'Request pending' : room.joinPolicy === 'approval' ? 'Request to join' : 'Join room'}</button>
                    <button type="button" onClick={() => { setSelectedRoomId(room.id); setShowRoomAbout(true); }} className="hidden text-center text-[10px] font-semibold text-[#777782] hover:text-[#E43136] sm:block">Room details</button>
                  </div>
                </div>
              </article>;
            }; return roomSearch.trim() ? <section><div className="mb-3 flex items-end justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-[#6D54D8]">Search results</p><h3 className="mt-1 text-lg font-bold text-[#292932] dark:text-white">Rooms matching “{roomSearch.trim()}”</h3></div><span className="text-[10px] text-[#858590]">{publicRooms.length} found</span></div>{publicRooms.length ? <div className="mx-auto grid w-full max-w-4xl grid-cols-1 gap-5">{[...publicRooms].sort((a, b) => b.memberIds.length - a.memberIds.length || new Date(b.lastMessageAt || b.createdAt).getTime() - new Date(a.lastMessageAt || a.createdAt).getTime()).map(renderRoomCard)}</div> : <div className="rounded-2xl border border-dashed border-[#DDDDE3] bg-white p-6 text-center dark:border-[#383842] dark:bg-[#19191F]"><BookOpen className="mx-auto h-7 w-7 text-[#6D54D8]" /><p className="mt-2 text-sm font-semibold text-[#33333D] dark:text-white">No rooms match that search</p><p className="mt-1 text-xs text-[#858590]">Try another room name or topic.</p></div>}</section> : <>
              {leadingRoom && <section><div className="mb-3 flex items-end justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-[#6D54D8]">Top leading group</p><h3 className="mt-1 text-lg font-bold text-[#292932] dark:text-white">Most readers · {leadingRoom.name}</h3></div><span className="text-[10px] text-[#858590]">{formatRoomMemberCount(leadingRoom.memberIds.length)} readers</span></div><div className="mx-auto grid w-full max-w-4xl grid-cols-1 gap-5">{renderRoomCard(leadingRoom)}</div></section>}
              {officialRooms.filter((room) => room.id !== leadingRoom?.id).length > 0 && <section><div className="mb-3 flex items-end justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-[#E43136]">From Redcover</p><h3 className="mt-1 text-lg font-bold text-[#292932] dark:text-white">Official reader rooms</h3><p className="mt-1 text-[11px] text-[#858590]">Book clubs, new releases, fantasy, and graphic storytelling.</p></div><span className="text-[10px] text-[#858590]">{officialRooms.filter((room) => room.id !== leadingRoom?.id).length} rooms</span></div><div className="mx-auto grid w-full max-w-4xl grid-cols-1 gap-5">{officialRooms.filter((room) => room.id !== leadingRoom?.id).map(renderRoomCard)}</div></section>}
              {isPlatformAdmin && officialRooms.length === 0 && <section className="rounded-2xl border border-[#F0D9DC] bg-white p-4 dark:border-[#4A292E] dark:bg-[#19191F]"><h3 className="text-sm font-bold text-[#292932] dark:text-white">Official rooms are not set up yet</h3><p className="mt-1 text-xs text-[#777782]">Initialize the four configured Redcover reader rooms in the live project.</p><button type="button" disabled={busyRoomId === 'official-seed'} onClick={() => void handleSeedOfficialRooms()} className="mt-3 inline-flex h-9 items-center gap-2 rounded-lg bg-[#E43136] px-3 text-[11px] font-semibold text-white disabled:opacity-60">{busyRoomId === 'official-seed' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}Initialize official rooms</button></section>}
              <section><div className="mb-3 flex items-end justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-[#777782]">Explore the community</p><h3 className="mt-1 text-lg font-bold text-[#292932] dark:text-white">All public rooms</h3></div><span className="text-[10px] text-[#858590]">{communityRooms.filter((room) => room.id !== leadingRoom?.id).length} rooms</span></div>{communityRooms.filter((room) => room.id !== leadingRoom?.id).length ? <div className="mx-auto grid w-full max-w-4xl grid-cols-1 gap-5">{communityRooms.filter((room) => room.id !== leadingRoom?.id).map(renderRoomCard)}</div> : <div className="rounded-2xl border border-dashed border-[#DDDDE3] bg-white p-6 text-center dark:border-[#383842] dark:bg-[#19191F]"><BookOpen className="mx-auto h-7 w-7 text-[#E43136]" /><p className="mt-2 text-sm font-semibold text-[#33333D] dark:text-white">No other public rooms yet</p><p className="mt-1 text-xs text-[#858590]">Create a room from My Rooms and it will appear here for readers to discover.</p></div>}</section>
            </>; })()}

            {!roomSearch.trim() && <section aria-label="Advertisement space" className="relative flex min-h-[104px] items-center justify-center overflow-hidden rounded-2xl border border-white/70 bg-gradient-to-r from-[#FFF1E9] via-[#F3F0FF] to-[#E9F9FF] px-4 py-5 shadow-sm dark:border-white/10 dark:from-[#38251F] dark:via-[#282239] dark:to-[#1A2D36] sm:min-h-[128px]"><div className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-b from-[#FF9A3D] via-[#B65CFF] to-[#43A5FF]" /><div className="text-center"><span className="text-[9px] font-bold uppercase tracking-[.18em] text-[#747080] dark:text-[#C7C3D1]">Advertisement</span><p className="mt-1 text-[10px] text-[#8A8794] dark:text-[#AAA6B4]">Reserved banner space · AdSense placement</p></div></section>}

            {!roomSearch.trim() && <section className="relative overflow-hidden rounded-2xl border border-white/70 bg-gradient-to-r from-[#FDE8F0] via-[#EFEAFF] to-[#E4F6FF] p-5 shadow-[0_18px_55px_-38px_rgba(116,71,196,.6)] dark:border-white/10 dark:from-[#38202B] dark:via-[#282238] dark:to-[#1C2B36] sm:p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-start gap-3"><div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#FF7395] via-[#B367E8] to-[#609EF7] text-white shadow-md"><Users className="h-5 w-5" /></div><div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-[#E43136]">Meet fellow readers</p><h3 className="mt-1 text-lg font-bold text-[#272730] dark:text-white">A little book talk goes a long way.</h3><p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#72727D] dark:text-[#B5B5BF]">Browse reader profiles, find people with shared interests, and start a conversation from Red Bowl Messages. Your message and friend-request privacy settings still apply.</p></div></div><button type="button" onClick={() => { setSelectedRoomId(null); setWorkspaceTab('room-dms'); }} className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#FF657E] via-[#AB62DF] to-[#568FE8] px-4 text-xs font-bold text-white shadow-md transition hover:brightness-105"><UserRound className="h-4 w-4" />Find readers</button></div>
            </section>}
            {!roomSearch.trim() && <p className="pb-2 text-center text-[10px] text-[#9696A0]">Only active public rooms appear here. Private rooms stay visible to their members.</p>}
          </div>
        </div> : workspaceTab === 'my-rooms' ? null : <div className="relative flex-1 overflow-y-auto bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-[#FFF3F4] via-white to-white dark:from-[#29191C] dark:via-[#16161A] dark:to-[#16161A]"><div className="mx-auto flex min-h-full max-w-3xl items-center justify-center p-5 sm:p-10"><div className="w-full rounded-3xl border border-[#EEE6E7] bg-white/85 p-6 text-center shadow-sm dark:border-[#393035] dark:bg-[#1C1A20]/90"><Users className="mx-auto h-10 w-10 text-[#E43136]" /><h3 className="mt-3 text-xl font-bold text-[#202027] dark:text-white">Choose a room</h3><p className="mt-2 text-sm text-[#73737E]">Open a room from the list to read and chat with its members.</p></div></div></div>)}
      </section>
      </div>}
      {showRoomMembers && activeRoom && <div className="absolute inset-0 z-[60] bg-black/35 lg:hidden" onClick={() => setShowRoomMembers(false)}>
        <aside className="absolute inset-y-0 right-0 flex w-full max-w-sm flex-col border-l border-[#E5E5EA] bg-white shadow-2xl dark:border-[#363640] dark:bg-[#17171D]" onClick={(event) => event.stopPropagation()}>
          <header className="flex items-center justify-between border-b border-[#ECECF0] px-4 py-3 dark:border-[#303039]"><div><h2 className="text-sm font-bold text-[#282831] dark:text-white">Readers in this room</h2><p className="mt-0.5 text-[10px] text-[#858590]">{formatRoomMemberCount(activeRoom.memberIds.length)} members · room roles</p></div><button type="button" onClick={() => setShowRoomMembers(false)} aria-label="Close member list" className="rounded-lg p-2 text-[#757580] hover:bg-[#F3F3F5] dark:hover:bg-[#282830]"><X className="h-4 w-4" /></button></header>
          <div className="border-b border-[#ECECF0] p-3 dark:border-[#303039]"><label className="flex h-10 items-center gap-2 rounded-xl border border-[#DDDDE3] px-3 text-[#858590] dark:border-[#363640]"><Search className="h-4 w-4" /><input value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} placeholder="Search room members" className="min-w-0 flex-1 bg-transparent text-xs outline-none" /></label></div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {activeRoomMembers.map((user) => {
              const role = user.uid === activeRoom.creatorId ? 'Owner' : activeRoom.adminIds?.includes(user.uid) ? 'Admin' : activeRoom.coAdminIds?.includes(user.uid) ? 'Co-admin' : activeRoom.staffIds?.includes(user.uid) ? 'Staff' : activeRoom.moderatorIds?.includes(user.uid) ? 'Moderator' : 'Member';
              const online = roomPresence[user.uid]?.state === 'online';
              const profile = bowlProfiles[user.uid];
              const photo = profile?.avatarDataUrl || user.photoURL;
              return <div key={user.uid} className="flex items-center gap-2.5 rounded-xl px-2 py-2.5 hover:bg-[#F8F8FA] dark:hover:bg-[#22222A]"><button type="button" onClick={() => setSelectedReaderProfile(user)} className="rounded-full text-left" aria-label={`View ${user.displayName}'s profile`}><BowlMemberAvatar uid={user.uid} name={profile?.displayName || user.displayName} photoURL={photo} online={online} /></button><button type="button" onClick={() => openReaderProfile(user, true)} className="min-w-0 flex-1 text-left"><span className="block truncate text-xs font-semibold text-[#303039] dark:text-white">{user.displayName}</span><span className="mt-0.5 block truncate text-[10px] text-[#858590]">@{user.username} · {role}</span></button>{isMember && user.uid !== currentUser.uid && <button type="button" disabled={busyRoomId === `dm:${user.uid}`} onClick={() => void startRoomDM(user.uid)} className="shrink-0 rounded-lg border border-[#E43136]/25 px-2.5 py-1.5 text-[10px] font-semibold text-[#E43136] disabled:opacity-50">{busyRoomId === `dm:${user.uid}` ? 'Opening…' : 'Message'}</button>}</div>;
            })}
            {activeRoomMembers.length === 0 && <p className="px-3 py-8 text-center text-xs text-[#858590]">No members match that search.</p>}
          </div>
          <footer className="border-t border-[#ECECF0] p-3 text-[10px] text-[#858590] dark:border-[#303039]"><span className="text-emerald-500">Green</span> means online · <span className="text-amber-500">yellow</span> means offline. Online members appear first.</footer>
        </aside>
      </div>}
      {showRoomAbout && activeRoom && <div className="absolute inset-0 z-[60] grid place-items-center overflow-y-auto bg-black/45 p-3" onClick={() => setShowRoomAbout(false)}>
        <section role="dialog" aria-modal="true" aria-label={`${activeRoom.name} room information`} className="my-auto w-full max-w-lg overflow-hidden rounded-2xl border border-[#E4E4EA] bg-white shadow-2xl dark:border-[#363640] dark:bg-[#18181F]" onClick={(event) => event.stopPropagation()}>
          <header className="flex items-center gap-3 border-b border-[#ECECF0] p-4 dark:border-[#303039]"><div style={!activeRoom.logoDataUrl ? getRoomLogoStyle(activeRoom) : undefined} className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-none text-xs font-bold text-white">{activeRoom.logoDataUrl ? <img src={activeRoom.logoDataUrl} alt="" className="h-full w-full object-cover" /> : activeRoom.name.slice(0, 2).toUpperCase()}</div><div className="min-w-0 flex-1"><p className="text-[9px] font-bold uppercase tracking-[.16em] text-[#E43136]">Room information</p><h2 className="text-base font-bold text-[#25252E] dark:text-white"><RoomOverflowText>{activeRoom.name}</RoomOverflowText></h2></div><button type="button" onClick={() => setShowRoomAbout(false)} aria-label="Close room information" className="rounded-lg p-2 text-[#777782] hover:bg-[#F4F4F6] dark:hover:bg-[#292930]"><X className="h-4 w-4" /></button></header>
          <div className="space-y-4 p-4 sm:p-5"><p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-[#50505A] dark:text-[#D6D6DC]">{activeRoom.topic || 'A Redcover reading room for discussing books and meeting readers.'}</p>{activeRoom.rules && <section className="rounded-xl border border-[#E7E7EC] p-3 dark:border-[#363640]"><h3 className="text-[10px] font-bold uppercase tracking-wide text-[#E43136]">Room rules</h3><p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-[#50505A] dark:text-[#D6D6DC]">{activeRoom.rules}</p></section>}<dl className="grid grid-cols-2 gap-2"><div className="rounded-xl bg-[#F7F7F9] p-3 dark:bg-[#22222A]"><dt className="text-[10px] text-[#858590]">Visibility</dt><dd className="mt-1 text-xs font-semibold text-[#303039] dark:text-white">{activeRoom.visibility === 'private' ? 'Private · invite only' : activeRoom.visibility === 'password' ? 'Password protected' : 'Public · discoverable'}</dd></div><div className="rounded-xl bg-[#F7F7F9] p-3 dark:bg-[#22222A]"><dt className="text-[10px] text-[#858590]">Managed by</dt><dd className="mt-1 truncate text-xs font-semibold text-[#303039] dark:text-white">{usersById.get(activeRoom.creatorId)?.displayName || 'Red Bowl reader'}</dd></div><div className="rounded-xl bg-[#F7F7F9] p-3 dark:bg-[#22222A]"><dt className="text-[10px] text-[#858590]">Readers</dt><dd className="mt-1 text-xs font-semibold text-[#303039] dark:text-white">{formatRoomMemberCount(activeRoom.memberIds.length)} readers · no fixed cap</dd></div><div className="rounded-xl bg-[#F7F7F9] p-3 dark:bg-[#22222A]"><dt className="text-[10px] text-[#858590]">Category</dt><dd className="mt-1 capitalize text-xs font-semibold text-[#303039] dark:text-white">{(activeRoom.category || 'general').replaceAll('-', ' ')}</dd></div><div className="rounded-xl bg-[#F7F7F9] p-3 dark:bg-[#22222A]"><dt className="text-[10px] text-[#858590]">Joining</dt><dd className="mt-1 text-xs font-semibold text-[#303039] dark:text-white">{activeRoom.visibility === 'private' ? 'Owner invitation only' : activeRoom.visibility === 'password' ? `Password${activeRoom.joinPolicy === 'approval' ? ' + moderator approval' : ' required'}` : activeRoom.joinPolicy === 'approval' ? 'Moderator approval required' : 'Open to all readers'}</dd></div></dl><div className="flex flex-wrap gap-2 border-t border-[#ECECF0] pt-3 dark:border-[#303039]">{activeRoom.visibility !== 'private' && <button type="button" onClick={() => void copyInviteLink(activeRoom)} className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#DDDDE3] px-3 text-xs font-semibold text-[#45454F] hover:border-[#E43136] hover:text-[#E43136] dark:border-[#363640] dark:text-white"><Share2 className="h-4 w-4" />Copy invite link</button>}{!isMember && !activeRoom.isArchived && <button type="button" disabled={busyRoomId === activeRoom.id} onClick={() => void handleJoin(activeRoom)} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#E43136] px-4 text-xs font-semibold text-white disabled:opacity-50">{activeRoom.joinPolicy === 'approval' ? 'Request to join' : 'Join room'}</button>}</div></div>
        </section>
      </div>}
      {showPinnedList && activeRoom && <div className="absolute inset-0 z-[86] grid place-items-end bg-black/55 p-0 sm:place-items-center sm:p-4" onClick={() => setShowPinnedList(false)}><section role="dialog" aria-modal="true" aria-label="Pinned room messages" className="max-h-[80dvh] w-full max-w-lg overflow-hidden rounded-t-2xl border border-[#E4E4EA] bg-white shadow-2xl dark:border-[#363640] dark:bg-[#19191F] sm:rounded-2xl" onClick={(event) => event.stopPropagation()}><header className="flex items-center justify-between border-b border-[#ECECF0] p-4 dark:border-[#303039]"><div className="flex items-center gap-2"><Pin className="h-4 w-4 text-[#E43136]" /><h2 className="text-sm font-bold">Pinned messages · {pinnedMessages.length}</h2></div><button type="button" onClick={() => setShowPinnedList(false)} aria-label="Close pinned messages"><X className="h-4 w-4" /></button></header><div className="max-h-[65dvh] divide-y divide-[#ECECF0] overflow-y-auto dark:divide-[#303039]">{pinnedMessages.map((pin) => <div key={pin.id} className="flex items-center gap-2 p-3"><button type="button" onClick={() => { messageElements.current[pin.messageId]?.scrollIntoView({ behavior: 'smooth', block: 'center' }); setShowPinnedList(false); }} className="min-w-0 flex-1 rounded-lg p-1 text-left hover:bg-black/5 dark:hover:bg-white/5"><span className="block text-[10px] font-semibold text-[#E43136]">{pin.senderName}</span><span className="mt-0.5 block truncate text-xs">{pin.text || 'Shared content'}</span></button>{isRoomModerator && <button type="button" onClick={() => { const target = messages.find((message) => message.id === pin.messageId); if (target) void handleMessageAction('message.unpin', target); else void manageGroupRoom(activeRoom.id, 'message.unpin', { messageId: pin.messageId }).catch(() => addToast('Could not unpin this message.', 'error')); }} className="rounded-lg border border-[#DDDDE3] px-2.5 py-2 text-[10px] font-semibold text-[#B82D34] dark:border-[#363640]">Unpin</button>}</div>)}{pinnedMessages.length === 0 && <p className="p-6 text-center text-xs text-[#858590]">No pinned messages yet.</p>}</div></section></div>}
      {showCreateRoom && workspaceTab === 'my-rooms' && <div className="absolute inset-0 z-[70] grid place-items-center overflow-y-auto bg-black/50 p-3" onClick={() => setShowCreateRoom(false)}><form onSubmit={handleCreate} role="dialog" aria-modal="true" aria-label="Create a room" className="my-auto w-full max-w-lg rounded-2xl border border-[#E4E4EA] bg-white p-4 shadow-2xl dark:border-[#363640] dark:bg-[#19191F]" onClick={(event) => event.stopPropagation()}><div className="mb-4 flex items-start gap-3"><div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#E43136]/10 text-[#E43136]"><Plus className="h-5 w-5" /></div><div className="min-w-0 flex-1"><h2 className="text-base font-bold text-[#282831] dark:text-white">Create a Red Bowl room</h2><p className="mt-0.5 text-xs text-[#858590]">Choose who can discover and join it. Access is enforced by the server.</p></div><button type="button" onClick={() => setShowCreateRoom(false)} aria-label="Close" className="rounded-lg p-2"><X className="h-4 w-4" /></button></div><label className="mb-3 block text-[11px] font-semibold">Room name<input ref={roomNameInputRef} autoFocus value={roomName} onChange={(event) => setRoomName(event.target.value)} maxLength={60} placeholder="e.g. Fantasy readers" className="mt-1.5 h-10 w-full rounded-xl border border-[#DDDDE3] bg-transparent px-3 text-xs font-normal dark:border-[#363640]" /></label><label className="mb-3 block text-[11px] font-semibold">Description / topic<textarea value={topic} onChange={(event) => setTopic(event.target.value)} maxLength={180} placeholder="What will readers talk about here?" className="mt-1.5 min-h-20 w-full rounded-xl border border-[#DDDDE3] bg-transparent px-3 py-2.5 text-xs font-normal dark:border-[#363640]" /></label><label className="mb-3 block text-[11px] font-semibold">Category<select value={category} onChange={(event) => setCategory(event.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-[#DDDDE3] bg-transparent px-3 text-xs dark:border-[#363640] dark:text-white">{[['general','General'],['book-club','Book club'],['new-releases','New releases'],['fantasy-sci-fi','Fantasy & sci-fi'],['graphic-novels','Graphic novels'],['writers','Writers'],['language','Language learning'],['other','Other']].map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label><fieldset className="mb-3 rounded-xl border border-[#E7E7EC] p-3 dark:border-[#363640]"><legend className="px-1 text-[11px] font-bold">Who can access this room?</legend><div className="grid gap-2 sm:grid-cols-3">{([['public','Public','Listed in Rooms; anyone can join or request approval.'],['private','Private','Hidden from discovery; only current members can open it.'],['password','Password','Listed publicly; readers must enter the password to join.']] as const).map(([value,label,hint]) => <label key={value} className={`cursor-pointer rounded-xl border p-2.5 ${roomVisibility===value?'border-[#E43136] bg-[#E43136]/5':'border-[#E7E7EC] dark:border-[#363640]'}`}><span className="flex items-center gap-2 text-xs font-bold"><input type="radio" name="roomVisibility" checked={roomVisibility===value} onChange={() => setRoomVisibility(value)} />{label}</span><span className="mt-1 block text-[10px] text-[#858590]">{hint}</span></label>)}</div></fieldset>{roomVisibility!=='private' && <label className="mb-3 block text-[11px] font-semibold">Join access<select value={roomJoinPolicy} onChange={(event)=>setRoomJoinPolicy(event.target.value as 'open' | 'approval')} className="mt-1.5 h-10 w-full rounded-xl border border-[#DDDDE3] bg-transparent px-3 text-xs dark:border-[#363640] dark:text-white"><option value="open">Open — join immediately</option><option value="approval">Approval — moderators review requests</option></select><span className="mt-1 block text-[10px] font-normal text-[#858590]">Password rooms check the password first, then apply this approval setting.</span></label>}{roomVisibility==='password' && <label className="mb-3 block text-[11px] font-semibold">Room password<input type="password" autoComplete="new-password" value={roomPassword} onChange={(event)=>setRoomPassword(event.target.value)} minLength={6} maxLength={64} required className="mt-1.5 h-10 w-full rounded-xl border border-[#DDDDE3] bg-transparent px-3 text-xs dark:border-[#363640]" placeholder="At least 6 characters"/><span className="mt-1 block text-[10px] font-normal text-[#858590]">Stored as a server-side password hash; never shown publicly.</span></label>}<label className="mb-4 block text-[11px] font-semibold">Room rules <span className="font-normal text-[#858590]">(optional)</span><textarea value={roomRules} onChange={(event)=>setRoomRules(event.target.value)} maxLength={1200} placeholder="Be respectful, stay on topic, use spoiler warnings…" className="mt-1.5 min-h-16 w-full rounded-xl border border-[#DDDDE3] bg-transparent px-3 py-2.5 text-xs font-normal dark:border-[#363640]"/><span className="mt-1 block text-right text-[10px] font-normal text-[#858590]">{roomRules.length}/1200</span></label><div className="flex justify-end gap-2 border-t border-[#EEEEF2] pt-3"><button type="button" onClick={()=>setShowCreateRoom(false)} className="rounded-xl border px-4 py-2 text-xs">Cancel</button><button disabled={creating||!roomName.trim()||(roomVisibility==='password'&&roomPassword.length<6)} className="inline-flex items-center gap-2 rounded-xl bg-[#E43136] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">{creating?<Loader2 className="h-4 w-4 animate-spin"/>:<Plus className="h-4 w-4"/>}Create room</button></div></form></div>}
      {joinPasswordRoom && <div className="absolute inset-0 z-[72] grid place-items-center bg-black/55 p-3" onClick={()=>setJoinPasswordRoom(null)}><form role="dialog" aria-modal="true" aria-label="Enter room password" onSubmit={(event)=>{event.preventDefault();void handleJoin(joinPasswordRoom);}} onClick={(event)=>event.stopPropagation()} className="w-full max-w-sm rounded-2xl border bg-white p-4 shadow-2xl dark:border-[#363640] dark:bg-[#19191F]"><div className="flex items-start gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-amber-500/10 text-amber-600"><Shield className="h-5 w-5"/></div><div className="min-w-0 flex-1"><h2 className="text-sm font-bold">Password-protected room</h2><p className="mt-1 text-xs text-[#858590]">Enter the password for {joinPasswordRoom.name}.</p></div><button type="button" onClick={()=>setJoinPasswordRoom(null)} aria-label="Close"><X className="h-4 w-4"/></button></div><input type="password" autoFocus autoComplete="current-password" value={joinPassword} onChange={(event)=>setJoinPassword(event.target.value)} className="mt-4 h-10 w-full rounded-xl border border-[#DDDDE3] bg-transparent px-3 text-xs dark:border-[#363640]" placeholder="Room password"/><div className="mt-4 flex justify-end gap-2"><button type="button" onClick={()=>setJoinPasswordRoom(null)} className="rounded-xl border px-3 py-2 text-xs">Cancel</button><button type="submit" disabled={!joinPassword||busyRoomId===joinPasswordRoom.id} className="rounded-xl bg-[#E43136] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{busyRoomId===joinPasswordRoom.id?'Checking…':'Continue'}</button></div></form></div>}
      {selectedReaderProfile && !showReaderProfileFull && (() => { const profile = bowlProfiles[selectedReaderProfile.uid]; const person = usersById.get(selectedReaderProfile.uid) || selectedReaderProfile; return <div className="absolute inset-0 z-[75] grid place-items-center bg-black/55 p-3" onClick={() => setSelectedReaderProfile(null)}><section role="dialog" aria-modal="true" aria-label="Reader details" className="w-full max-w-sm rounded-2xl border border-[#363640] bg-white p-4 shadow-2xl dark:bg-[#19191F]" onClick={(event) => event.stopPropagation()}><div className="flex items-center gap-3"><UserAvatar photoURL={profile?.avatarDataUrl || ''} name={profile?.displayName || person.displayName} size="lg" /><div className="min-w-0 flex-1 text-left"><p className="truncate text-sm font-bold">{profile?.displayName || person.displayName}</p><p className="truncate text-xs text-[#858590]">@{profile?.username || person.username}</p><p className="mt-1 line-clamp-2 text-[10px] text-[#858590]">{profile?.bio || 'Red Bowl reader'}</p></div><button type="button" onClick={() => setSelectedReaderProfile(null)} aria-label="Close reader details"><X className="h-4 w-4" /></button></div><div className="mt-4 grid grid-cols-2 gap-2"><button type="button" onClick={() => { setShowReaderProfileFull(true); }} className="rounded-xl bg-[#E43136] px-3 py-2.5 text-xs font-bold text-white">View profile</button>{isRoomModerator && <button type="button" onClick={() => { const reason = window.prompt('Reason for banning this reader from the room?'); if (reason?.trim() && activeRoom) void manageGroupRoom(activeRoom.id, 'member.ban', { uid: person.uid, reason }).then(() => addToast('Reader banned from this room.', 'success')).catch(() => addToast('Could not ban this reader.', 'error')); setSelectedReaderProfile(null); }} className="rounded-xl border border-[#E43136]/40 px-3 py-2.5 text-xs font-bold text-[#B82D34]">Ban from room</button>}</div></section></div>; })()}
      {selectedReaderProfile && showReaderProfileFull && (() => {
        const profile = bowlProfiles[selectedReaderProfile.uid];
        const person = usersById.get(selectedReaderProfile.uid) || selectedReaderProfile;
        const isOwnProfile = person.uid === currentUser.uid;
        const relation = redBowlFriendships.find((item) => [item.requesterId, item.receiverId].includes(person.uid) && [item.requesterId, item.receiverId].includes(currentUser.uid));
        const genderLabel = profile?.gender === 'Man' ? 'a male' : profile?.gender === 'Woman' ? 'a female' : profile?.gender ? profile.gender.toLowerCase() : '';
        const intro = genderLabel ? `I am ${genderLabel}${profile?.country ? ` from ${profile.country}` : ''}.` : profile?.country ? `I am from ${profile.country}.` : '';
        const activeSeconds = profile?.activeSeconds || 0;
        const level = profile?.level || 0;
        const milestones = [2, 4, 8, 10, 12, 16, 20, 24, 30, 36];
        const nextHours = level < 10 ? milestones[level] : 36 * (level - 8);
        const previousHours = level === 0 ? 0 : level < 10 ? milestones[level - 1] : 36 * (level - 9);
        const progress = Math.max(0, Math.min(100, ((activeSeconds / 3600 - previousHours) / Math.max(1, nextHours - previousHours)) * 100));
        return <div className="absolute inset-0 z-[75] overflow-y-auto bg-[#FAFAFB] dark:bg-[#111116]" role="dialog" aria-modal="true" aria-label={`${profile?.displayName || person.displayName} profile`}>
          <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col px-4 pb-6">
            <header className="sticky top-0 z-10 -mx-4 flex h-14 items-center gap-3 border-b border-[#E7E7EC] bg-[#FAFAFB]/90 px-4 backdrop-blur-xl dark:border-[#303039] dark:bg-[#111116]/90">
              <button type="button" onClick={() => { if (isRoomModerator) setShowReaderProfileFull(false); else setSelectedReaderProfile(null); }} aria-label="Back" className="rounded-full p-2 hover:bg-black/5 dark:hover:bg-white/10"><ArrowLeft className="h-5 w-5" /></button>
              <span className="text-sm font-semibold">Reader profile</span>
            </header>
            <main className="mx-auto flex w-full max-w-md flex-1 flex-col pt-7 text-center">
              <div className="mx-auto mb-4 h-40 w-40 overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-[#FF5570] to-[#6335C9] shadow-xl">{profile?.avatarDataUrl ? <img src={profile.avatarDataUrl} alt={`${profile.displayName} profile`} className="h-full w-full object-cover" /> : <div className="grid h-full w-full place-items-center text-5xl font-bold text-white">{(profile?.displayName || person.displayName || 'R').slice(0, 1).toUpperCase()}</div>}</div>
              <h1 className="text-2xl font-extrabold text-[#25252E] dark:text-white">{profile?.displayName || person.displayName}</h1>
              <p className="mt-1 text-sm text-[#858590]">@{profile?.username || person.username}</p>
              <div className="mt-3 flex items-center justify-center gap-2">
                {isOwnProfile ? <button type="button" aria-label="Edit Red Bowl profile" title="Edit profile" onClick={() => { setProfileEditorTab('profile'); setShowProfileEditor(true); }} className="grid h-10 w-10 place-items-center rounded-xl bg-[#E43136] text-white hover:bg-[#CE292F]"><Pencil className="h-4 w-4" /></button> : <>
                  <button type="button" aria-label={relation?.status === 'accepted' ? 'Friends' : relation?.status === 'pending' ? 'Friend request pending' : 'Add friend'} title={relation?.status === 'accepted' ? 'Friends' : relation?.status === 'pending' ? 'Request pending' : 'Add friend'} disabled={Boolean(relation)} onClick={() => void sendRedBowlFriendRequest(person.uid).then(() => addToast('Friend request sent.', 'success')).catch(() => addToast('Could not send friend request.', 'error'))} className="grid h-10 w-10 place-items-center rounded-xl bg-[#E43136] text-white disabled:opacity-50"><UserPlus className="h-4 w-4" /></button>
                  <button type="button" aria-label="Message reader" title="Message" onClick={() => { void startRoomDM(person.uid).then(() => { setSelectedReaderProfile(null); setWorkspaceTab('room-dms'); }).catch(() => addToast('Could not open this room DM.', 'error')); }} className="grid h-10 w-10 place-items-center rounded-xl border border-[#DDDDE3] dark:border-[#363640]"><MessageCircle className="h-4 w-4" /></button>
                  <button type="button" aria-label="Block reader" title="Block" onClick={() => void blockBowlUser(person).then(() => { addToast('Reader blocked.', 'success'); setSelectedReaderProfile(null); }).catch(() => addToast('Could not block this reader.', 'error'))} className="grid h-10 w-10 place-items-center rounded-xl border border-[#DDDDE3] text-[#B82D34] dark:border-[#363640]"><Ban className="h-4 w-4" /></button>
                  <button type="button" aria-label="Report reader" title="Report" onClick={() => { const reason = window.prompt('Why are you reporting this reader?'); if (reason?.trim()) void submitReport('user', person.uid, profile?.displayName || person.displayName, reason); }} className="grid h-10 w-10 place-items-center rounded-xl border border-[#DDDDE3] dark:border-[#363640]"><Flag className="h-4 w-4" /></button>
                </>}
              </div>
              <p className="mt-4 min-h-6 whitespace-pre-wrap break-words text-sm leading-relaxed text-[#555560] dark:text-[#D6D6DC]">{profile?.bio || 'No introduction added yet.'}</p>
              <RedBowlRoomLinkPreviews text={profile?.bio || ''} onNotice={addToast} />
              {intro && <p className="mt-2 text-xs text-[#777782]">{intro}</p>}
              <section className="mt-6 rounded-2xl border border-[#E8E4EF] bg-white/70 p-4 text-left dark:border-[#34303B] dark:bg-[#19171F]" aria-label="Red Bowl level">
                <div className="flex items-center justify-between gap-3"><div className="flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-[#FF5570] to-[#6335C9] text-white"><Sparkles className="h-4 w-4" /></span><div><p className="text-[10px] font-semibold uppercase tracking-wide text-[#858590]">Red Bowl level</p><p className="text-sm font-extrabold">Level {level}</p></div></div><span className="text-[10px] text-[#858590]">{Math.floor(activeSeconds / 3600)}h active</span></div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#ECEAF0] dark:bg-[#302C37]"><div className="h-full rounded-full bg-gradient-to-r from-[#FF5570] to-[#7654E8] transition-all" style={{ width: `${progress}%` }} /></div>
                <p className="mt-2 text-[10px] text-[#777782]">{level === 0 ? 'Spend 2 active hours in Red Bowl to reach Level 1.' : `Next level at ${nextHours} active hours · ${Math.max(0, ((nextHours * 3600 - activeSeconds) / 3600)).toFixed(1)}h to go`}</p>
              </section>
              <div className="mt-auto flex justify-end pt-5"><div className="rounded-lg border border-[#E8E4EF] px-2.5 py-1.5 text-right dark:border-[#34303B]"><span className="block text-[8px] font-semibold uppercase tracking-wide text-[#858590]">Visitors</span><span className="text-xs font-bold text-[#555560] dark:text-[#D6D6DC]">{profile?.visitorsLabel || '0'}</span></div></div>
            </main>
          </div>
        </div>;
      })()}
      {profileCropFile && <ImageCropModal file={profileCropFile} kind="avatar" onCancel={() => setProfileCropFile(null)} onSave={handleCroppedBowlAvatar} />}
      {showProfileEditor && <div className="absolute inset-0 z-[80] grid place-items-center overflow-y-auto bg-black/50 p-3" onClick={() => setShowProfileEditor(false)}><form onSubmit={handleSaveBowlProfile} role="dialog" aria-modal="true" aria-label="Edit Red Bowl profile and privacy" className="my-auto w-full max-w-lg rounded-2xl border border-[#E4E4EA] bg-white p-4 shadow-2xl dark:border-[#363640] dark:bg-[#19191F]" onClick={(event) => event.stopPropagation()}><div className="mb-4 flex items-center justify-between"><div><h2 className="text-sm font-bold text-[#282831] dark:text-white">Red Bowl identity & privacy</h2><p className="mt-1 text-[10px] text-[#858590]">This profile is separate from your Redcover identity.</p></div><button type="button" onClick={() => setShowProfileEditor(false)} aria-label="Close"><X className="h-4 w-4" /></button></div><nav aria-label="Red Bowl profile settings" className="mb-4 grid grid-cols-4 gap-1 rounded-xl bg-[#F3F3F6] p-1 dark:bg-[#24242C]">{([['profile','Profile'],['settings','Settings'],['privacy','Privacy'],['activity','Activities']] as const).map(([id,label]) => <button key={id} type="button" onClick={() => setProfileEditorTab(id)} className={`rounded-lg px-2 py-2 text-[10px] font-semibold ${profileEditorTab === id ? 'bg-white text-[#E43136] shadow-sm dark:bg-[#34343D]' : 'text-[#777782]'}`}>{label}</button>)}</nav><div className={profileEditorTab === 'profile' ? 'block' : 'hidden'}><div className="mb-4 flex items-center gap-3"><UserAvatar photoURL={profileAvatar} name={profileName} size="lg" /><label className="cursor-pointer rounded-lg border border-[#DDDDE3] px-3 py-2 text-[11px] font-semibold dark:border-[#363640]">Change picture<input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; if (!file.type.startsWith('image/')) { addToast('Choose an image file.', 'error'); return; } if (file.size > 10 * 1024 * 1024) { addToast('Choose an image under 10 MB to crop.' , 'error'); return; } setProfileCropFile(file); }} /></label></div><div className="grid gap-3 sm:grid-cols-2"><label className="block text-[11px] font-semibold">Display name<input value={profileName} onChange={(event) => setProfileName(event.target.value)} maxLength={36} className="mt-1.5 h-10 w-full rounded-xl border border-[#DDDDE3] bg-transparent px-3 text-xs font-normal dark:border-[#363640]" /></label><label className="block text-[11px] font-semibold">Username<input value={profileUsername} onChange={(event) => setProfileUsername(event.target.value.replace(/^@/, ''))} maxLength={20} pattern="(?=.{4,20}$)(?=.*[A-Za-z])[A-Za-z0-9]+([._][A-Za-z0-9]+)*" className="mt-1.5 h-10 w-full rounded-xl border border-[#DDDDE3] bg-transparent px-3 text-xs font-normal dark:border-[#363640]" /><span className="mt-1 block text-[10px] font-normal text-[#858590]">4–20 characters, with letters and optional numbers, dots, or underscores. Up to 3 changes per 14 days.</span></label><label className="block text-[11px] font-semibold sm:col-span-2">Bio<textarea value={profileBio} onChange={(event) => setProfileBio(event.target.value)} maxLength={500} placeholder="Tell readers about yourself" className="mt-1.5 min-h-20 w-full rounded-xl border border-[#DDDDE3] bg-transparent p-3 text-xs font-normal dark:border-[#363640]" /></label><label className="block text-[11px] font-semibold">Country<input value={profileCountry} onChange={(event) => setProfileCountry(event.target.value)} maxLength={64} placeholder="Country" className="mt-1.5 h-10 w-full rounded-xl border border-[#DDDDE3] bg-transparent px-3 text-xs font-normal dark:border-[#363640]" /></label><label className="block text-[11px] font-semibold">Gender<select value={profileGender} onChange={(event) => setProfileGender(event.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-[#DDDDE3] bg-white px-3 text-xs font-normal dark:border-[#363640] dark:bg-[#19191F]"><option>Prefer not to say</option><option>Woman</option><option>Man</option><option>Non-binary</option></select></label></div></div>{profileEditorTab === 'settings' && <section className="mb-4 space-y-3 rounded-xl border border-[#EEEEF2] p-3 dark:border-[#303039]"><div><h3 className="text-xs font-bold text-[#303039] dark:text-white">Red Bowl notifications</h3><p className="mt-1 text-[10px] text-[#858590]">Choose whether this device plays a short sound for new DMs and Red Bowl alerts.</p></div><label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={messageSoundsEnabled} onChange={() => setMessageSoundsEnabled((enabled) => { const next = !enabled; localStorage.setItem('redball:sounds-muted', String(!next)); return next; })} /><span><strong>Play message and notification sounds</strong><span className="mt-0.5 block text-[10px] text-[#858590]">Muted conversations stay silent even when this is on.</span></span></label><p className="border-t border-[#EEEEF2] pt-2 text-[10px] text-[#858590] dark:border-[#303039]">Conversation-specific mute is available from the DM header.</p></section>}
{profileEditorTab === 'privacy' && <section className="mb-4 space-y-3 rounded-xl border border-[#EEEEF2] p-3 dark:border-[#303039]"><div><h3 className="text-xs font-bold text-[#303039] dark:text-white">Who can contact you?</h3><p className="mt-1 text-[10px] text-[#858590]">The server checks these preferences when someone tries to start a Red Bowl DM or send a friend request.</p></div><label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={allowBowlFriendRequests} onChange={(event) => setAllowBowlFriendRequests(event.target.checked)} /><span><strong>Allow friend requests from anyone</strong><span className="mt-0.5 block text-[10px] text-[#858590]">Turn off to stop new Red Bowl friend requests.</span></span></label><label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={allowBowlMessages} onChange={(event) => setAllowBowlMessages(event.target.checked)} /><span><strong>Allow messages from anyone</strong><span className="mt-0.5 block text-[10px] text-[#858590]">When off, only accepted Red Bowl friends can start a DM.</span></span></label><p className="border-t border-[#EEEEF2] pt-2 text-[10px] text-[#858590] dark:border-[#303039]">Review and unblock readers from Messages → Blocked.</p></section>}
{profileEditorTab === 'activity' && (() => { const own = bowlProfiles[currentUser.uid]; const activeSeconds = Math.max(0, own?.activeSeconds || 0); const level = Math.max(0, own?.level || 0); const milestones = [2,4,8,10,12,16,20,24,30,36]; const nextHours = level < 10 ? milestones[level] : 36 * (level - 8); const previousHours = level === 0 ? 0 : level < 10 ? milestones[level - 1] : 36 * (level - 9); const progress = Math.max(0, Math.min(100, ((activeSeconds - previousHours * 3600) / Math.max(1, (nextHours - previousHours) * 3600)) * 100)); return <section className="mb-4 rounded-xl border border-[#E8E4EF] bg-gradient-to-br from-[#FFF4F6] via-white to-[#F3F0FF] p-4 dark:border-[#34303B] dark:from-[#281B22] dark:via-[#19191F] dark:to-[#211B2B]"><div className="flex items-center justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-wide text-[#858590]">Red Bowl level</p><p className="text-2xl font-extrabold text-[#303039] dark:text-white">Level {level}</p></div><span className="rounded-lg bg-white/80 px-3 py-2 text-right text-[10px] text-[#777782] shadow-sm dark:bg-black/20"><strong className="block text-sm text-[#303039] dark:text-white">{Math.floor(activeSeconds / 3600)}h {Math.floor((activeSeconds % 3600) / 60)}m</strong>active time</span></div><div className="mt-4 h-2 overflow-hidden rounded-full bg-[#E8E5ED] dark:bg-[#34303B]"><div className="h-full rounded-full bg-gradient-to-r from-[#FF5570] via-[#9A45D1] to-[#4F8DEB] transition-all" style={{ width: `${progress}%` }} /></div><p className="mt-2 text-[10px] text-[#777782]">{level === 0 ? 'Spend 2 active hours in Red Bowl to reach Level 1.' : `Next level at ${nextHours} hours · ${Math.max(0, (nextHours * 3600 - activeSeconds) / 3600).toFixed(1)} hours to go`}</p><p className="mt-3 border-t border-[#E8E4EF] pt-3 text-[10px] leading-relaxed text-[#777782] dark:border-[#34303B]">Activity time counts only while Red Bowl is visible and this tab is focused.</p></section>; })()}{(profileEditorTab === 'profile' || profileEditorTab === 'privacy') && <button disabled={savingProfile || !profileName.trim() || !/^(?=.{4,20}$)(?=.*[A-Za-z])[A-Za-z0-9]+(?:[._][A-Za-z0-9]+)*$/.test(profileUsername)} className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#E43136] text-xs font-semibold text-white disabled:opacity-50">{savingProfile && <Loader2 className="h-4 w-4 animate-spin" />}Save {profileEditorTab === 'privacy' ? 'privacy settings' : 'Red Bowl profile'}</button>}</form></div>}
      {showRoomSettings && activeRoom && <GroupRoomAdminModal room={activeRoom} currentUser={bowlUser} users={bowlUsers} isPlatformAdmin={isPlatformAdmin} onClose={() => setShowRoomSettings(false)} addToast={addToast} />}
    </div>
  );
};
