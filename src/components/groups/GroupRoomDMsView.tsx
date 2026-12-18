import React, { useEffect, useMemo, useRef, useState } from 'react';
import { collection, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { ArrowLeft, Flag, Loader2, MessageCircle, MoreHorizontal, Pencil, Reply, Search, Send, Trash2, Users, Volume2, VolumeX, X } from 'lucide-react';
import { db } from '../../services/firebase/firebaseConfig';
import { toIsoString } from '../../services/firebase/storageService';
import { Friendship, UserProfile } from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';
import { GroupRoom, GroupRoomDM, GroupRoomDMMessage, sendGroupRoomDM, openRedBowlDM, sendRedBowlDM, manageGroupRoom, manageRedBowlDMMessage, markRedBowlDMRead } from '../../services/firebase/groupRoomService';
import { RedBowlRoomLinkPreviews, textWithoutRedBowlRoomLinks } from './RedBowlRoomInviteCard';

interface Props {
  currentUser: UserProfile;
  users: UserProfile[];
  rooms: GroupRoom[];
  friendships: Friendship[];
  acceptedFriends: UserProfile[];
  updateFriendshipStatus: (friendshipId: string, status: Friendship['status']) => Promise<void>;
  sendFriendRequest: (targetUser: UserProfile) => Promise<void>;
  blockUser: (targetUser: UserProfile) => Promise<void>;
  removeFriendship: (friendshipId: string) => Promise<void>;
  addToast: (message: string, type?: any) => void;
  onUnreadChange?: (hasUnread: boolean) => void;
}

const time = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
};
const readSeenAt = (key: string) => { try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; } };

export const GroupRoomDMsView: React.FC<Props> = ({ currentUser, users, rooms, friendships, acceptedFriends, updateFriendshipStatus, sendFriendRequest, blockUser, removeFriendship, addToast, onUnreadChange }) => {
  const [threads, setThreads] = useState<GroupRoomDM[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(new URLSearchParams(window.location.search).get('dmId'));
  const [messages, setMessages] = useState<GroupRoomDMMessage[]>([]);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [profileUser, setProfileUser] = useState<UserProfile | null>(null);
  const [mentionedByIds, setMentionedByIds] = useState<string[]>([]);
  const [sentMentionIds] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(`redball:recent-mentions:${currentUser.uid}`) || '[]').filter((uid: unknown) => typeof uid === 'string'); }
    catch { return []; }
  });
  const [section, setSection] = useState<'conversations' | 'people' | 'requests' | 'friends' | 'blocked'>('conversations');
  const [sendingRequestTo, setSendingRequestTo] = useState<string | null>(null);
  const [seenVersion, setSeenVersion] = useState(0);
  const [replyingTo, setReplyingTo] = useState<GroupRoomDMMessage | null>(null);
  const [editingMessage, setEditingMessage] = useState<GroupRoomDMMessage | null>(null);
  const [openMessageMenu, setOpenMessageMenu] = useState<string | null>(null);
  const [messageActionBusy, setMessageActionBusy] = useState<string | null>(null);
  const [mutedThreadIds, setMutedThreadIds] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(`redbowl:muted-dms:${currentUser.uid}`) || '[]').filter((id: unknown) => typeof id === 'string'); } catch { return []; } });
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messageListRef = useRef<HTMLDivElement>(null);
  const initialMessagesLoadRef = useRef(false);
  const [seenRequestSignature, setSeenRequestSignature] = useState(() => { try { return localStorage.getItem(`redbowl:requests-seen:${currentUser.uid}`) || ''; } catch { return ''; } });
  const userMap = useMemo(() => new Map(users.map((user) => [user.uid, user])), [users]);
  const thread = threads.find((item) => item.id === selectedId) || null;
  const peerId = thread?.participantIds.find((uid) => uid !== currentUser.uid) || '';
  const peer = userMap.get(peerId);
  const unreadThreadIds = useMemo(() => new Set(threads.filter((item) => item.lastSenderId && item.lastSenderId !== currentUser.uid && new Date(item.updatedAt).getTime() > Math.max(readSeenAt(`redbowl:dm-seen:${currentUser.uid}:${item.id}`), new Date(item.readBy?.[currentUser.uid] || 0).getTime())).map((item) => item.id)), [threads, currentUser.uid, seenVersion]);
  useEffect(() => {
    if (!thread || thread.lastSenderId === currentUser.uid) return;
    try { localStorage.setItem(`redbowl:dm-seen:${currentUser.uid}:${thread.id}`, String(Date.now())); } catch { /* seen state remains in memory */ }
    setSeenVersion((version) => version + 1);
    if (thread.kind === 'direct' && new Date(thread.updatedAt).getTime() > new Date(thread.readBy?.[currentUser.uid] || 0).getTime()) void markRedBowlDMRead(thread.id).catch((error) => console.warn('Could not sync DM read status:', error));
  }, [thread?.id, thread?.updatedAt, thread?.lastSenderId, thread?.readBy?.[currentUser.uid], thread?.kind, currentUser.uid]);

  useEffect(() => onSnapshot(
    query(collection(db, 'notifications'), where('recipientId', '==', currentUser.uid)),
    (snap) => setMentionedByIds([...new Set(snap.docs.filter((item) => item.data().type === 'red_bowl_mention').map((item) => String(item.data().actorId || '')).filter(Boolean))]),
    (error) => console.warn('Could not load Red Bowl mention history for suggestions:', error),
  ), [currentUser.uid]);

  useEffect(() => {
    const memberRooms = rooms.filter((room) => room.memberIds.includes(currentUser.uid) && !room.isArchived);
    const snapshotsByRoom = new Map<string, GroupRoomDM[]>();
    const waitingFor = new Set(memberRooms.map((room) => room.id));
    let active = true;
    setLoading(true);
    setThreads([]);
    const directThreads: GroupRoomDM[] = [];
    const publish = () => {
      if (!active) return;
      const all = [...[...snapshotsByRoom.values()].flat(), ...directThreads];
      all.sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());
      setThreads(all);
      setLoading(waitingFor.size > 0);
    };
    const unsubscribers = memberRooms.map((room) => onSnapshot(
      query(collection(db, 'groupRoomDMs'), where('roomId', '==', room.id), where('participantIds', 'array-contains', currentUser.uid)),
      (snap) => {
        const next = snap.docs.map((item) => ({
          id: item.id, roomId: String(item.data().roomId || room.id), roomName: room.name,
          participantIds: Array.isArray(item.data().participantIds) ? item.data().participantIds : [],
          lastMessage: String(item.data().lastMessage || ''), lastSenderId: String(item.data().lastSenderId || ''),
          createdAt: toIsoString(item.data().createdAt), updatedAt: toIsoString(item.data().updatedAt),
        } satisfies GroupRoomDM));
        snapshotsByRoom.set(room.id, next);
        waitingFor.delete(room.id);
        publish();
      },
      (error) => {
        console.warn('Room DM list subscription failed:', error);
        waitingFor.delete(room.id);
        if (active) {
          publish();
          addToast('Could not load some conversations. Please refresh and retry.', 'error');
        }
      },
    ));
    unsubscribers.push(onSnapshot(query(collection(db, 'redBowlDMs'), where('participantIds', 'array-contains', currentUser.uid)), (snap) => {
      const next = snap.docs.map((item) => ({
        id: item.id, roomId: '', roomName: 'Direct message', kind: 'direct' as const,
        participantIds: Array.isArray(item.data().participantIds) ? item.data().participantIds : [],
        lastMessage: String(item.data().lastMessage || ''), lastSenderId: String(item.data().lastSenderId || ''),
        createdAt: toIsoString(item.data().createdAt), updatedAt: toIsoString(item.data().updatedAt),
        readBy: item.data().readBy && typeof item.data().readBy === 'object' ? Object.fromEntries(Object.entries(item.data().readBy as Record<string, unknown>).map(([uid,value]) => [uid,toIsoString(value)])) : {},
      }));
      directThreads.splice(0, directThreads.length, ...next);
      publish();
    }, (error) => { console.warn('Red Bowl DM subscription failed:', error); if (active) addToast('Could not load Red Bowl messages. Please retry.', 'error'); }));
    return () => { active = false; unsubscribers.forEach((unsubscribe) => unsubscribe()); };
  }, [rooms, currentUser.uid, addToast]);

  useEffect(() => {
    if (!thread) {
      setMessages([]);
      setReplyingTo(null);
      setEditingMessage(null);
      initialMessagesLoadRef.current = false;
      return;
    }
    initialMessagesLoadRef.current = true;
    const messagesCollection = thread.kind === 'direct' ? collection(db, 'redBowlDMs', thread.id, 'messages') : collection(db, 'groupRoomDMs', thread.id, 'messages');
    return onSnapshot(query(messagesCollection, orderBy('createdAt', 'asc')), (snap) => {
      const nextMessages = snap.docs.map((item) => ({
        id: item.id, threadId: thread.id, senderId: String(item.data().senderId || ''),
        senderName: String(item.data().senderName || 'Reader'), senderAvatar: String(item.data().senderAvatar || ''),
        text: String(item.data().text || ''), createdAt: toIsoString(item.data().createdAt),
        editedAt: toIsoString(item.data().editedAt), isDeletedForEveryone: item.data().isDeletedForEveryone === true,
        replyTo: item.data().replyTo && typeof item.data().replyTo === 'object' ? item.data().replyTo as GroupRoomDMMessage['replyTo'] : undefined,
      } satisfies GroupRoomDMMessage));
      setMessages(nextMessages);
      if (initialMessagesLoadRef.current) {
        initialMessagesLoadRef.current = false;
        requestAnimationFrame(() => messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' }));
      }
    }, () => addToast('This room DM is unavailable. Both people must remain room members.', 'error'));
  }, [thread?.id, addToast]);

  useEffect(() => {
    const list = messageListRef.current;
    if (!list) return;
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 180;
    if (nearBottom) messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, thread?.id]);

  const startDirectDM = async (otherUid: string) => {
    setBusy(true);
    try { const id = await openRedBowlDM(otherUid); setSelectedId(id); setSection('conversations'); }
    catch (error) { addToast((error as { message?: string })?.message || 'Could not open this conversation. This reader may require a friendship first.', 'error'); }
    finally { setBusy(false); }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!thread || !text.trim() || busy) return;
    const outgoing = text.trim();
    const wordCount = outgoing.split(/\s+/).filter(Boolean).length;
    if (wordCount > 400) { addToast('Direct messages are limited to 400 words.', 'error'); return; }
    setText('');
    setBusy(true);
    try {
      if (editingMessage) {
        await manageRedBowlDMMessage(thread.id, editingMessage.id, 'edit', { text: outgoing });
        setEditingMessage(null);
        addToast('Message updated.', 'success');
      } else if (thread.kind === 'direct') await sendRedBowlDM(thread.id, outgoing, replyingTo ? { id: replyingTo.id, senderName: replyingTo.senderName, text: replyingTo.text.slice(0, 180) } : undefined);
      else await sendGroupRoomDM(thread.id, outgoing);
      setReplyingTo(null);
    } catch (error) {
      console.error('Room DM send failed:', error);
      setText(outgoing);
      addToast((error as { message?: string })?.message || 'Message could not be sent. Please retry.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const runMessageAction = async (message: GroupRoomDMMessage, action: 'reply' | 'edit' | 'delete' | 'report') => {
    if (!thread) return;
    setOpenMessageMenu(null);
    if (action === 'reply') { setReplyingTo(message); setEditingMessage(null); return; }
    if (action === 'edit') { setEditingMessage(message); setReplyingTo(null); setText(message.text); return; }
    const ownMessage = message.senderId === currentUser.uid;
    if (action === 'delete' && !window.confirm('Delete this message for everyone in this conversation?')) return;
    const reason = action === 'report' ? window.prompt('Why are you reporting this message?') : undefined;
    if (action === 'report' && !reason?.trim()) return;
    setMessageActionBusy(message.id);
    try {
      await manageRedBowlDMMessage(thread.id, message.id, action, action === 'report' ? { reason: reason!.trim() } : {});
      addToast(action === 'delete' ? 'Message deleted for both readers.' : 'Message reported to the safety team.', 'success');
    } catch (error) {
      addToast((error as { message?: string })?.message || 'Could not update this message. Please retry.', 'error');
    } finally { setMessageActionBusy(null); }
  };

  const suggestedUsers = useMemo(() => {
    const interactedIds = new Set([...threads.flatMap((item) => item.participantIds.filter((uid) => uid !== currentUser.uid)), ...mentionedByIds, ...sentMentionIds]);
    return [...users].filter((user) => user.uid !== currentUser.uid && interactedIds.has(user.uid)).sort(() => Math.random() - 0.5).slice(0, Math.random() < 0.5 ? 5 : 6);
  }, [users, threads, mentionedByIds, sentMentionIds, currentUser.uid]);
  const incomingRequests = friendships.filter((item) => item.status === 'pending' && item.receiverId === currentUser.uid);
  const outgoingRequests = friendships.filter((item) => item.status === 'pending' && item.requesterId === currentUser.uid);
  const roomRequestSignature = rooms.flatMap((room) => [
    ...(room.pendingUserIds || []).map((uid) => `${room.id}:${uid}`),
    ...(room.pendingUserIds?.length && [room.creatorId, ...(room.adminIds || []), ...(room.coAdminIds || []), ...(room.moderatorIds || [])].includes(currentUser.uid) ? [`${room.id}:pending:${room.pendingUserIds.length}`] : []),
  ]).sort().join('|');
  const requestSignature = [...friendships.filter((item) => item.status === 'pending' && [item.requesterId, item.receiverId].includes(currentUser.uid)).map((item) => `${item.id}:${item.status}:${item.updatedAt}`), roomRequestSignature].sort().join('|');
  const hasUnreadRequests = Boolean(requestSignature && requestSignature !== seenRequestSignature);
  useEffect(() => { onUnreadChange?.(hasUnreadRequests || unreadThreadIds.size > 0); }, [hasUnreadRequests, unreadThreadIds, onUnreadChange]);
  useEffect(() => {
    if (section !== 'requests' || !requestSignature) return;
    setSeenRequestSignature(requestSignature);
    try { localStorage.setItem(`redbowl:requests-seen:${currentUser.uid}`, requestSignature); } catch { /* keep seen state for this session */ }
  }, [section, requestSignature, currentUser.uid]);
  const requestRoomItems = rooms.flatMap((room) => {
    const incoming = (room.creatorId === currentUser.uid || room.adminIds?.includes(currentUser.uid) || room.coAdminIds?.includes(currentUser.uid) || room.moderatorIds?.includes(currentUser.uid));
    return (room.pendingUserIds || []).filter((uid) => incoming || uid === currentUser.uid).map((uid) => ({ room, uid, incoming }));
  });
  const sendRequest = async (person: UserProfile) => {
    setSendingRequestTo(person.uid);
    try { await sendFriendRequest(person); addToast(`Friend request sent to ${person.displayName}.`, 'success'); }
    catch (error) { addToast((error as { message?: string })?.message || 'Could not send friend request. Please retry.', 'error'); }
    finally { setSendingRequestTo(null); }
  };
  const myBlocks = friendships.filter((item) => item.status === 'blocked' && (item as Friendship & { blockerId?: string }).blockerId === currentUser.uid);
  const people = users.filter((user) => user.uid !== currentUser.uid && `${user.displayName} ${user.username}`.toLowerCase().includes(search.toLowerCase())).slice(0, 100);
  const filteredThreads = threads.filter((item) => {
    const other = userMap.get(item.participantIds.find((uid) => uid !== currentUser.uid) || '');
    return `${other?.displayName || ''} ${other?.username || ''} ${item.roomName} ${item.lastMessage}`.toLowerCase().includes(search.trim().toLowerCase());
  });
  const toggleThreadMute = (threadId: string) => setMutedThreadIds((current) => {
    const next = current.includes(threadId) ? current.filter((id) => id !== threadId) : [...current, threadId];
    try { localStorage.setItem(`redbowl:muted-dms:${currentUser.uid}`, JSON.stringify(next)); } catch { /* mute applies for this session */ }
    return next;
  });

  return <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white dark:bg-[#16161A]">
    <nav aria-label="Messages sections" className="flex shrink-0 gap-1 overflow-x-auto border-b border-[#DDDDE3] bg-white px-3 py-2 dark:border-[#2C2C35] dark:bg-[#111116]">{([['conversations', 'Messages'], ['people', 'Find people'], ['requests', 'Requests'], ['friends', 'Friends'], ['blocked', 'Blocked']] as const).map(([id, label]) => <button key={id} type="button" onClick={() => { setSection(id); setSelectedId(null); }} className={`relative shrink-0 rounded-lg px-3 py-2 text-[11px] font-semibold ${section === id ? 'bg-[#E43136] text-white' : 'text-[#6F6F79] hover:bg-[#F4F4F6] dark:text-[#C4C4CC] dark:hover:bg-[#24242B]'}`}>{label}{id === 'requests' && hasUnreadRequests && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#E43136] ring-2 ring-white dark:ring-[#111116]" aria-label="Unread requests" />}{id === 'conversations' && unreadThreadIds.size > 0 && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#E43136] ring-2 ring-white dark:ring-[#111116]" aria-label="Unread messages" />}</button>)}</nav>
    <div className="flex min-h-0 flex-1 overflow-hidden">
    <aside className={`${selectedId ? 'hidden md:flex' : 'flex'} w-full min-h-0 flex-col border-r border-[#DDDDE3] dark:border-[#2C2C35] md:w-[34%] md:min-w-[280px] md:max-w-[400px]`}>
      <div className="border-b border-[#DDDDE3] p-4 dark:border-[#2C2C35]"><p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#E43136]">Red Bowl · Messages</p><h2 className="mt-1 text-base font-bold text-[#202027] dark:text-white">{section === 'conversations' ? 'Messages' : section === 'people' ? 'Find Red Bowl readers' : section === 'requests' ? 'Friend requests' : section === 'friends' ? 'Friends' : 'Blocked readers'}</h2>{section !== 'requests' && <label className="mt-3 flex h-10 items-center gap-2 rounded-xl border border-[#DDDDE3] px-3 text-[#858590] dark:border-[#363640]"><Search className="h-4 w-4" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={section === 'people' ? 'Search all real Red Bowl users' : 'Find a member or room'} className="min-w-0 flex-1 bg-transparent text-xs outline-none" /></label>}</div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {section === 'requests' && incomingRequests.map((request) => { const person = userMap.get(request.requesterId); return <div key={request.id} className="flex items-center gap-2 border-b border-[#F0F0F3] px-3 py-3 dark:border-[#292930]"><UserAvatar photoURL={person?.photoURL || ''} name={person?.displayName || 'Red Bowl reader'} size="md" /><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold">{person?.displayName || 'Red Bowl reader'}</p><p className="text-[10px] text-[#858590]">@{person?.username || 'reader'} sent a friend request</p></div><button type="button" onClick={() => void updateFriendshipStatus(request.id, 'accepted')} className="rounded-lg bg-[#E43136] px-2.5 py-1.5 text-[10px] font-semibold text-white">Accept</button><button type="button" onClick={() => void updateFriendshipStatus(request.id, 'rejected')} className="rounded-lg px-2 py-1.5 text-[10px] text-[#777782]">Decline</button></div>; })}
        {section === 'requests' && incomingRequests.length === 0 && outgoingRequests.length === 0 && requestRoomItems.length === 0 && <p className="p-5 text-center text-xs text-[#858590]">No pending friend or room requests.</p>}
        {section === 'requests' && outgoingRequests.map((request) => { const person = userMap.get(request.receiverId); return <div key={request.id} className="flex items-center gap-2 border-b border-[#F0F0F3] px-3 py-3 dark:border-[#292930]"><UserAvatar photoURL={person?.photoURL || ''} name={person?.displayName || 'Red Bowl reader'} size="md" /><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold">{person?.displayName || 'Red Bowl reader'}</p><p className="text-[10px] text-[#858590]">Friend request sent · waiting for reply</p></div><span className="rounded-full bg-amber-500/10 px-2 py-1 text-[9px] font-semibold text-amber-700 dark:text-amber-300">Pending</span></div>; })}
        {section === 'requests' && requestRoomItems.map(({ room, uid, incoming }) => { const person = userMap.get(uid); return <div key={`${room.id}:${uid}`} className="flex items-center gap-2 border-b border-[#F0F0F3] px-3 py-3 dark:border-[#292930]"><div style={{background: 'linear-gradient(135deg,#f97316,#db2777,#7c3aed)'}} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-xs font-bold text-white">{room.name.slice(0,2).toUpperCase()}</div><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold">{incoming ? person?.displayName || 'Reader' : room.name}</p><p className="truncate text-[10px] text-[#858590]">{incoming ? `Requested to join ${room.name}` : `Join request pending · ${room.name}`}</p></div>{incoming ? <><button type="button" onClick={() => void manageGroupRoom(room.id, 'join.approve', { uid }).then(() => addToast(`${person?.displayName || 'Reader'} joined ${room.name}.`, 'success')).catch((error) => addToast((error as {message?:string})?.message || 'Could not approve room request.', 'error'))} className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[10px] font-semibold text-white">Approve</button><button type="button" onClick={() => void manageGroupRoom(room.id, 'join.reject', { uid }).then(() => addToast('Room request declined.', 'success')).catch(() => addToast('Could not decline room request.', 'error'))} className="rounded-lg px-2 py-1.5 text-[10px] text-[#777782]">Decline</button></> : <span className="rounded-full bg-amber-500/10 px-2 py-1 text-[9px] font-semibold text-amber-700 dark:text-amber-300">Pending</span>}</div>; })}
        {section === 'people' && people.map((person) => { const relation = friendships.find((item) => [item.requesterId, item.receiverId].includes(person.uid) && [item.requesterId, item.receiverId].includes(currentUser.uid)); const canRequest = (person as any).redBowlAllowFriendRequestsFromAnyone !== false; const canMessage = (person as any).redBowlAllowMessagesFromAnyone !== false || relation?.status === 'accepted'; const isFriend = relation?.status === 'accepted'; const isPending = relation?.status === 'pending'; const isBlocked = relation?.status === 'blocked'; const actionLabel = isFriend ? 'Friends' : isPending ? (relation?.requesterId === currentUser.uid ? 'Pending' : 'Requested you') : isBlocked ? 'Blocked' : sendingRequestTo === person.uid ? 'Sending…' : 'Add friend'; return <div key={person.uid} className="flex items-center gap-2 border-b border-[#F0F0F3] px-3 py-3 dark:border-[#292930]"><UserAvatar photoURL={person.photoURL || ''} name={person.displayName} size="md" /><button type="button" onClick={() => setProfileUser(person)} className="min-w-0 flex-1 text-left"><span className="block truncate text-xs font-semibold">{person.displayName}</span><span className="text-[10px] text-[#858590]">@{person.username}</span></button>{!isBlocked && <button type="button" disabled={!canRequest || isFriend || isPending || sendingRequestTo === person.uid} onClick={() => void sendRequest(person)} className={`rounded-lg border px-2.5 py-1.5 text-[10px] font-semibold disabled:cursor-default ${isFriend ? 'border-emerald-600/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : isPending ? 'border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'border-[#E43136]/30 text-[#E43136] disabled:opacity-60'}`}>{canRequest || isFriend || isPending ? actionLabel : 'Requests off'}</button>}{isBlocked && <span className="text-[9px] text-[#858590]">Blocked</span>}<button type="button" disabled={busy || !canMessage} title={canMessage ? 'Open direct message' : 'Friend first'} onClick={() => void startDirectDM(person.uid)} className="rounded-lg bg-[#E43136] px-2.5 py-1.5 text-[10px] font-semibold text-white disabled:bg-[#A7A7AE]">{canMessage ? 'Message' : 'Friend first'}</button></div>; })}
        {section === 'friends' && acceptedFriends.filter((user) => `${user.displayName} ${user.username}`.toLowerCase().includes(search.toLowerCase())).map((person) => <div key={person.uid} className="flex items-center gap-2 border-b border-[#F0F0F3] px-3 py-3 dark:border-[#292930]"><UserAvatar photoURL={person.photoURL} name={person.displayName} size="md" /><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{person.displayName}</span><span className="text-[10px] text-[#858590]">@{person.username}</span></span></div>)}
        {section === 'friends' && acceptedFriends.length === 0 && <p className="p-5 text-center text-xs text-[#858590]">Your Redcover friends will appear here.</p>}
        {section === 'blocked' && myBlocks.map((item) => { const otherUid = item.requesterId === currentUser.uid ? item.receiverId : item.requesterId; const person = userMap.get(otherUid); return <div key={item.id} className="flex items-center gap-2 border-b border-[#F0F0F3] px-3 py-3 dark:border-[#292930]"><UserAvatar photoURL={person?.photoURL || ''} name={person?.displayName || 'Red Bowl reader'} size="md" /><span className="min-w-0 flex-1 truncate text-xs font-semibold">{person?.displayName || 'Red Bowl reader'}</span><button type="button" onClick={() => void removeFriendship(item.id)} className="rounded-lg border border-[#E43136]/30 px-2.5 py-1.5 text-[10px] font-semibold text-[#E43136]">Unblock</button></div>; })}
        {section === 'blocked' && myBlocks.length === 0 && <p className="p-5 text-center text-xs text-[#858590]">No readers blocked by you.</p>}
        {section === 'conversations' && <>
        <div className="px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-[#858590]">Conversations</div>
        {loading ? <div className="p-5 text-center text-xs text-[#858590]">Loading room DMs…</div> : filteredThreads.map((item) => {
          const other = userMap.get(item.participantIds.find((uid) => uid !== currentUser.uid) || '');
          const unread = unreadThreadIds.has(item.id);
          return <button key={item.id} type="button" onClick={() => setSelectedId(item.id)} className={`flex w-full items-center gap-2.5 border-b border-[#F0F0F3] px-3 py-3 text-left dark:border-[#292930] ${selectedId === item.id ? 'bg-[#FFF1F2] dark:bg-[#2B191D]' : unread ? 'bg-[#FFF9F0] dark:bg-amber-400/5' : 'hover:bg-[#FAFAFB] dark:hover:bg-[#1D1D24]'}`}><UserAvatar photoURL={other?.photoURL} name={other?.displayName || 'Reader'} size="md" /><span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><span className={`truncate text-xs ${unread ? 'font-bold text-[#303039] dark:text-white' : 'font-semibold text-[#555560] dark:text-[#D0D0D7]'}`}>{other?.displayName || 'Room reader'}</span><time className={`shrink-0 text-[9px] ${unread ? 'font-bold text-[#E43136]' : 'text-[#8B8B95]'}`}>{time(item.updatedAt)}</time></span><span className="flex items-center gap-1.5"><span className={`block truncate text-[10px] ${unread ? 'font-semibold text-[#555560] dark:text-[#D0D0D7]' : 'text-[#8B8B95]'}`}>{item.lastMessage || 'Start a conversation'}</span>{mutedThreadIds.includes(item.id) && <VolumeX className="h-3 w-3 shrink-0 text-[#858590]" />}{unread && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#E43136]" />}</span></span></button>;
        })}
        {section === 'conversations' && !loading && filteredThreads.length === 0 && threads.length > 0 && <p className="px-4 py-5 text-center text-xs text-[#858590]">No conversations match “{search}”.</p>}
        {!loading && threads.length === 0 && <p className="px-4 py-3 text-[11px] text-[#858590]">No room DMs yet. Start one from a room member list below.</p>}
        <div className="mt-3 border-t border-[#E8E8ED] px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-[#858590] dark:border-[#303039]">Readers you may know</div>
        {suggestedUsers.map((user) => <button key={user.uid} type="button" onClick={() => setProfileUser(user)} className="flex w-full items-center gap-2.5 border-b border-[#F0F0F3] px-3 py-2.5 text-left hover:bg-[#FAFAFB] dark:border-[#292930] dark:hover:bg-[#1D1D24]"><UserAvatar photoURL={user.photoURL || ''} name={user.displayName} size="sm" /><span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-medium text-[#303039] dark:text-white">{user.displayName}</span><span className="block truncate text-[9px] text-[#8B8B95]">@{user.username} · recent chat or room mention</span></span><span className="text-[9px] font-semibold text-[#E43136]">View</span></button>)}
        {suggestedUsers.length === 0 && <p className="px-3 py-3 text-[10px] text-[#858590]">Readers you have chatted with or who mentioned you in a room will appear here.</p>}
        </>}
      </div>
    </aside>
    <section className={`${selectedId ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}>
      {thread ? <>
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-[#DDDDE3] px-3 dark:border-[#2C2C35]"><button type="button" onClick={() => setSelectedId(null)} className="md:hidden" aria-label="Back to DMs"><ArrowLeft className="h-4 w-4" /></button><UserAvatar photoURL={peer?.photoURL} name={peer?.displayName || 'Reader'} size="sm" /><div className="min-w-0 flex-1"><p className="truncate text-xs font-bold text-[#303039] dark:text-white">{peer?.displayName || 'Room reader'}</p><p className="truncate text-[10px] text-[#858590]">{thread.kind === 'direct' ? 'Red Bowl direct message' : 'Room DM'}</p></div>{thread.kind === 'direct' && <button type="button" onClick={() => toggleThreadMute(thread.id)} aria-label={mutedThreadIds.includes(thread.id) ? 'Unmute conversation' : 'Mute conversation'} title={mutedThreadIds.includes(thread.id) ? 'Unmute conversation' : 'Mute conversation'} className="rounded-lg p-2 text-[#777782] hover:bg-[#F4F4F6] dark:hover:bg-white/10">{mutedThreadIds.includes(thread.id) ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}</button>}</header>
        <div ref={messageListRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 sm:p-5" onClick={() => openMessageMenu && setOpenMessageMenu(null)}>{messages.length ? messages.map((message) => <div key={message.id} className={`flex items-end gap-2 ${message.senderId === currentUser.uid ? 'justify-end' : 'justify-start'}`}>
          {message.senderId !== currentUser.uid && <UserAvatar photoURL={userMap.get(message.senderId)?.photoURL || ''} name={userMap.get(message.senderId)?.displayName || 'Red Bowl reader'} size="sm" />}
          <div className={`relative max-w-[84%] rounded-2xl px-3 py-2 ${message.senderId === currentUser.uid ? 'rounded-br-sm bg-[#E43136] text-white' : 'rounded-bl-sm bg-[#F1F1F4] text-[#202027] dark:bg-[#24242C] dark:text-white'}`}>
            {message.replyTo && <button type="button" onClick={(event) => event.stopPropagation()} className="mb-1.5 block w-full rounded-lg border-l-2 border-current/50 bg-black/5 px-2 py-1 text-left text-[10px] opacity-80 dark:bg-white/5"><span className="block font-semibold">{message.replyTo.senderName}</span><span className="block truncate">{message.replyTo.text}</span></button>}
            {message.isDeletedForEveryone ? <p className="text-xs italic opacity-75">This message was deleted</p> : <>{textWithoutRedBowlRoomLinks(message.text) && <p className="whitespace-pre-wrap break-words text-xs leading-relaxed">{textWithoutRedBowlRoomLinks(message.text)}</p>}<RedBowlRoomLinkPreviews text={message.text} onNotice={addToast} /></>}
            <div className="mt-1 flex items-center justify-end gap-1.5 text-[9px] opacity-60"><time>{time(message.createdAt)}</time>{message.editedAt && <span>edited</span>}{thread.kind === 'direct' && !message.isDeletedForEveryone && <div className="relative" onClick={(event) => event.stopPropagation()}><button type="button" aria-label="Message actions" aria-expanded={openMessageMenu === message.id} onClick={() => setOpenMessageMenu(openMessageMenu === message.id ? null : message.id)} className="rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10"><MoreHorizontal className="h-3.5 w-3.5" /></button>{openMessageMenu === message.id && <><button type="button" aria-label="Close message actions" className="fixed inset-0 z-20 cursor-default" onClick={() => setOpenMessageMenu(null)} /><div role="menu" className="absolute bottom-6 right-0 z-30 min-w-36 rounded-xl border border-[#E4E4EA] bg-white p-1 text-[#303039] shadow-xl dark:border-[#363640] dark:bg-[#1B1B22] dark:text-white"><button role="menuitem" type="button" onClick={() => void runMessageAction(message, 'reply')} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] hover:bg-[#F4F4F6] dark:hover:bg-white/10"><Reply className="h-3.5 w-3.5" />Reply</button>{message.senderId === currentUser.uid && <><button role="menuitem" type="button" onClick={() => void runMessageAction(message, 'edit')} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] hover:bg-[#F4F4F6] dark:hover:bg-white/10"><Pencil className="h-3.5 w-3.5" />Edit</button><button role="menuitem" type="button" disabled={messageActionBusy === message.id} onClick={() => void runMessageAction(message, 'delete')} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] text-red-600 hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-950/30"><Trash2 className="h-3.5 w-3.5" />Delete for everyone</button></>}{message.senderId !== currentUser.uid && <button role="menuitem" type="button" disabled={messageActionBusy === message.id} onClick={() => void runMessageAction(message, 'report')} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] text-red-600 hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-950/30"><Flag className="h-3.5 w-3.5" />Report message</button>}</div></>}</div>}</div>
          </div>
          {message.senderId === currentUser.uid && <UserAvatar photoURL={currentUser.photoURL} name={currentUser.displayName} size="sm" />}
        </div>) : <div className="flex h-full flex-col items-center justify-center text-center"><MessageCircle className="mb-2 h-9 w-9 text-[#E43136]" /><p className="text-sm font-semibold text-[#303039] dark:text-white">Start a private chat</p><p className="mt-1 text-xs text-[#858590]">Only you and this reader can access this private conversation.</p></div>}<div ref={messagesEndRef} /></div>
        <form onSubmit={submit} className="shrink-0 border-t border-[#DDDDE3] p-3 dark:border-[#2C2C35]">{(replyingTo || editingMessage) && <div className="mb-2 flex items-center gap-2 rounded-lg bg-[#F6F6F8] px-2.5 py-2 text-[10px] dark:bg-[#24242C]"><span className="min-w-0 flex-1 truncate">{editingMessage ? 'Editing your message' : `Replying to ${replyingTo?.senderName}: ${replyingTo?.text}`}</span><button type="button" onClick={() => { setReplyingTo(null); setEditingMessage(null); if (editingMessage) setText(''); }} aria-label="Cancel reply or edit"><X className="h-3.5 w-3.5" /></button></div>}<div className="flex gap-2"><textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={3000} rows={1} placeholder={editingMessage ? 'Edit your message…' : `Message ${peer?.displayName || 'reader'}…`} className="max-h-28 min-w-0 flex-1 resize-y rounded-xl border border-[#DDDDE3] bg-[#F7F7F9] px-3 py-2.5 text-xs outline-none focus:border-[#E43136] dark:border-[#363640] dark:bg-[#1B1B22]" /><button type="submit" disabled={busy || !text.trim() || text.trim().split(/\s+/).filter(Boolean).length > 400} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#E43136] text-white disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}</button></div><p className="mt-1 text-right text-[9px] text-[#858590]">{text.trim() ? text.trim().split(/\s+/).filter(Boolean).length : 0}/400 words</p></form>
      </> : <div className="flex flex-1 flex-col items-center justify-center p-6 text-center"><Users className="mb-3 h-10 w-10 text-[#E43136]" /><h3 className="text-sm font-bold text-[#303039] dark:text-white">Your Red Bowl messages</h3><p className="mt-1 max-w-sm text-xs text-[#858590]">Search Red Bowl readers or open a conversation from one of your rooms.</p></div>}
    </section>
    {profileUser && <div className="fixed inset-0 z-[100] grid place-items-center bg-black/50 p-4" onClick={() => setProfileUser(null)}><section role="dialog" aria-modal="true" aria-label="Red Bowl profile" className="w-full max-w-sm rounded-2xl border border-[#E7E7EC] bg-white p-5 shadow-2xl dark:border-[#33333D] dark:bg-[#19191F]" onClick={(event) => event.stopPropagation()}><div className="mb-4 flex justify-end"><button type="button" onClick={() => setProfileUser(null)} aria-label="Close profile">×</button></div><div className="flex items-center gap-3"><UserAvatar photoURL={profileUser.photoURL} name={profileUser.displayName} size="lg" /><div className="min-w-0"><h3 className="truncate text-base font-bold text-[#282831] dark:text-white">{profileUser.displayName}</h3><p className="text-xs text-[#858590]">@{profileUser.username}</p></div></div><p className="mt-4 whitespace-pre-wrap break-words text-sm text-[#50505A] dark:text-[#D6D6DC]">{profileUser.bio || 'This reader has not added a bio yet.'}</p><RedBowlRoomLinkPreviews text={profileUser.bio || ''} onNotice={addToast} /><p className="mt-2 text-xs text-[#858590]">{(profileUser as any).country || 'Country not shared'}{(profileUser as any).gender ? ` · ${(profileUser as any).gender}` : ''}</p><div className="mt-5 flex flex-wrap gap-2"><button type="button" onClick={() => void sendFriendRequest(profileUser)} disabled={(profileUser as any).redBowlAllowFriendRequestsFromAnyone === false} className="rounded-lg border border-[#E43136]/30 px-3 py-2 text-xs font-semibold text-[#E43136] disabled:opacity-50">Add friend</button><button type="button" onClick={() => void startDirectDM(profileUser.uid)} disabled={(profileUser as any).redBowlAllowMessagesFromAnyone === false} className="rounded-lg bg-[#E43136] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Message</button><button type="button" onClick={() => void blockUser(profileUser)} className="rounded-lg border border-[#DDDDE3] px-3 py-2 text-xs dark:border-[#363640]">Block</button></div></section></div>}  </div></div>;
};
