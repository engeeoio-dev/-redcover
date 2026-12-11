import React, { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { ArrowLeft, Loader2, MessageCircle, Search, Send, Users } from 'lucide-react';
import { db } from '../../services/firebase/firebaseConfig';
import { toIsoString } from '../../services/firebase/storageService';
import { UserProfile } from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';
import { GroupRoom, GroupRoomDM, GroupRoomDMMessage, openGroupRoomDM, sendGroupRoomDM } from '../../services/firebase/groupRoomService';

interface Props {
  currentUser: UserProfile;
  users: UserProfile[];
  rooms: GroupRoom[];
  addToast: (message: string, type?: any) => void;
}

const time = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
};

export const GroupRoomDMsView: React.FC<Props> = ({ currentUser, users, rooms, addToast }) => {
  const [threads, setThreads] = useState<GroupRoomDM[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(new URLSearchParams(window.location.search).get('dmId'));
  const [messages, setMessages] = useState<GroupRoomDMMessage[]>([]);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const userMap = useMemo(() => new Map(users.map((user) => [user.uid, user])), [users]);
  const thread = threads.find((item) => item.id === selectedId) || null;
  const peerId = thread?.participantIds.find((uid) => uid !== currentUser.uid) || '';
  const peer = userMap.get(peerId);

  useEffect(() => {
    const memberRooms = rooms.filter((room) => room.memberIds.includes(currentUser.uid) && !room.isArchived);
    const snapshotsByRoom = new Map<string, GroupRoomDM[]>();
    const waitingFor = new Set(memberRooms.map((room) => room.id));
    let active = true;
    setLoading(memberRooms.length > 0);
    setThreads([]);
    if (!memberRooms.length) return () => { active = false; };
    const unsubscribers = memberRooms.map((room) => onSnapshot(
      query(collection(db, 'groupRoomDMs'), where('roomId', '==', room.id), where('participantIds', 'array-contains', currentUser.uid)),
      (snap) => {
        const next = snap.docs.map((item) => ({
          id: item.id, roomId: String(item.data().roomId || room.id), roomName: String(item.data().roomName || room.name),
          participantIds: Array.isArray(item.data().participantIds) ? item.data().participantIds : [],
          lastMessage: String(item.data().lastMessage || ''), lastSenderId: String(item.data().lastSenderId || ''),
          createdAt: toIsoString(item.data().createdAt), updatedAt: toIsoString(item.data().updatedAt),
        } satisfies GroupRoomDM));
        snapshotsByRoom.set(room.id, next);
        waitingFor.delete(room.id);
        if (!active) return;
        const all = [...snapshotsByRoom.values()].flat();
        all.sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());
        setThreads(all);
        setLoading(waitingFor.size > 0);
      },
      (error) => {
        console.warn('Room DM list subscription failed:', error);
        waitingFor.delete(room.id);
        if (active) {
          setLoading(waitingFor.size > 0);
          addToast('Could not load room DMs. Check Firestore rules deployment.', 'error');
        }
      },
    ));
    return () => { active = false; unsubscribers.forEach((unsubscribe) => unsubscribe()); };
  }, [rooms, currentUser.uid, addToast]);

  useEffect(() => {
    if (!thread) {
      setMessages([]);
      return;
    }
    return onSnapshot(query(collection(db, 'groupRoomDMs', thread.id, 'messages'), orderBy('createdAt', 'asc')), (snap) => {
      setMessages(snap.docs.map((item) => ({
        id: item.id, threadId: thread.id, senderId: String(item.data().senderId || ''),
        senderName: String(item.data().senderName || 'Reader'), senderAvatar: String(item.data().senderAvatar || ''),
        text: String(item.data().text || ''), createdAt: toIsoString(item.data().createdAt),
      } satisfies GroupRoomDMMessage)));
    }, () => addToast('This room DM is unavailable. Both people must remain room members.', 'error'));
  }, [thread?.id, addToast]);

  const startDM = async (room: GroupRoom, otherUid: string) => {
    setBusy(true);
    try {
      const id = await openGroupRoomDM(room.id, otherUid);
      setSelectedId(id);
    } catch (error) {
      console.error('Could not open room DM:', error);
      addToast('Could not start a DM. Both readers must still belong to that room.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!thread || !text.trim() || busy) return;
    const outgoing = text.trim();
    setText('');
    setBusy(true);
    try {
      await sendGroupRoomDM(thread.id, outgoing);
    } catch (error) {
      console.error('Room DM send failed:', error);
      setText(outgoing);
      addToast('Message could not be sent. You may have left the room.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const contacts = rooms.filter((room) => room.memberIds.includes(currentUser.uid) && !room.isArchived).flatMap((room) => room.memberIds.filter((uid) => uid !== currentUser.uid).map((uid) => ({ room, uid, user: userMap.get(uid) }))).filter((item) => item.user && `${item.user.displayName} ${item.user.username} ${item.room.name}`.toLowerCase().includes(search.toLowerCase()));

  return <div className="flex min-h-0 flex-1 overflow-hidden bg-white dark:bg-[#16161A]">
    <aside className={`${selectedId ? 'hidden md:flex' : 'flex'} w-full min-h-0 flex-col border-r border-[#DDDDE3] dark:border-[#2C2C35] md:w-[34%] md:min-w-[280px] md:max-w-[400px]`}>
      <div className="border-b border-[#DDDDE3] p-4 dark:border-[#2C2C35]"><p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#E43136]">Private room conversations</p><h2 className="mt-1 text-base font-bold text-[#202027] dark:text-white">Room DMs</h2><label className="mt-3 flex h-10 items-center gap-2 rounded-xl border border-[#DDDDE3] px-3 text-[#858590] dark:border-[#363640]"><Search className="h-4 w-4" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a member or room" className="min-w-0 flex-1 bg-transparent text-xs outline-none" /></label></div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-[#858590]">Conversations</div>
        {loading ? <div className="p-5 text-center text-xs text-[#858590]">Loading room DMs…</div> : threads.map((item) => {
          const other = userMap.get(item.participantIds.find((uid) => uid !== currentUser.uid) || '');
          return <button key={item.id} type="button" onClick={() => setSelectedId(item.id)} className={`flex w-full items-center gap-2.5 border-b border-[#F0F0F3] px-3 py-3 text-left dark:border-[#292930] ${selectedId === item.id ? 'bg-[#FFF1F2] dark:bg-[#2B191D]' : 'hover:bg-[#FAFAFB] dark:hover:bg-[#1D1D24]'}`}><UserAvatar photoURL={other?.photoURL} name={other?.displayName || 'Reader'} size="md" /><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-[#303039] dark:text-white">{other?.displayName || 'Room reader'}</span><span className="block truncate text-[10px] text-[#8B8B95]">{item.roomName} · {item.lastMessage || 'Start a conversation'}</span></span></button>;
        })}
        {!loading && threads.length === 0 && <p className="px-4 py-3 text-[11px] text-[#858590]">No room DMs yet. Start one from a room member list below.</p>}
        <div className="mt-3 border-t border-[#E8E8ED] px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-[#858590] dark:border-[#303039]">Members in your rooms</div>
        {contacts.map(({ room, uid, user }) => <div key={`${room.id}:${uid}`} className="flex items-center gap-2 border-b border-[#F0F0F3] px-3 py-2 dark:border-[#292930]"><UserAvatar photoURL={user?.photoURL} name={user?.displayName || 'Reader'} size="sm" /><span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-medium text-[#303039] dark:text-white">{user?.displayName || 'Reader'}</span><span className="block truncate text-[9px] text-[#8B8B95]">{room.name}</span></span><button type="button" disabled={busy} onClick={() => void startDM(room, uid)} className="rounded-lg border border-[#E43136]/25 px-2 py-1 text-[9px] font-semibold text-[#E43136] disabled:opacity-50">DM</button></div>)}
      </div>
    </aside>
    <section className={`${selectedId ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}>
      {thread ? <>
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-[#DDDDE3] px-3 dark:border-[#2C2C35]"><button type="button" onClick={() => setSelectedId(null)} className="md:hidden" aria-label="Back to DMs"><ArrowLeft className="h-4 w-4" /></button><UserAvatar photoURL={peer?.photoURL} name={peer?.displayName || 'Reader'} size="sm" /><div className="min-w-0"><p className="truncate text-xs font-bold text-[#303039] dark:text-white">{peer?.displayName || 'Room reader'}</p><p className="truncate text-[10px] text-[#858590]">Private DM · {thread.roomName}</p></div></header>
        <div className="flex-1 space-y-3 overflow-y-auto p-3 sm:p-5">{messages.length ? messages.map((message) => <div key={message.id} className={`flex items-end gap-2 ${message.senderId === currentUser.uid ? 'justify-end' : 'justify-start'}`}>{message.senderId !== currentUser.uid && <UserAvatar photoURL={message.senderAvatar} name={message.senderName} size="sm" />}<div className={`max-w-[84%] rounded-2xl px-3 py-2 ${message.senderId === currentUser.uid ? 'rounded-br-sm bg-[#E43136] text-white' : 'rounded-bl-sm bg-[#F1F1F4] text-[#202027] dark:bg-[#24242C] dark:text-white'}`}><p className="whitespace-pre-wrap break-words text-xs leading-relaxed">{message.text}</p><time className="mt-1 block text-right text-[9px] opacity-60">{time(message.createdAt)}</time></div>{message.senderId === currentUser.uid && <UserAvatar photoURL={currentUser.photoURL} name={currentUser.displayName} size="sm" />}</div>) : <div className="flex h-full flex-col items-center justify-center text-center"><MessageCircle className="mb-2 h-9 w-9 text-[#E43136]" /><p className="text-sm font-semibold text-[#303039] dark:text-white">Start a private chat</p><p className="mt-1 text-xs text-[#858590]">Only these two members can read this DM while both remain in the room.</p></div>}</div>
        <form onSubmit={submit} className="flex shrink-0 gap-2 border-t border-[#DDDDE3] p-3 dark:border-[#2C2C35]"><input value={text} onChange={(event) => setText(event.target.value)} maxLength={3000} placeholder={`Message ${peer?.displayName || 'reader'}…`} className="min-w-0 flex-1 rounded-xl border border-[#DDDDE3] bg-[#F7F7F9] px-3 py-2.5 text-xs outline-none focus:border-[#E43136] dark:border-[#363640] dark:bg-[#1B1B22]" /><button type="submit" disabled={busy || !text.trim()} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#E43136] text-white disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}</button></form>
      </> : <div className="flex flex-1 flex-col items-center justify-center p-6 text-center"><Users className="mb-3 h-10 w-10 text-[#E43136]" /><h3 className="text-sm font-bold text-[#303039] dark:text-white">Your room DMs</h3><p className="mt-1 max-w-sm text-xs text-[#858590]">Private messages are separate from Hub chats and only work between current members of the same room.</p></div>}
    </section>
  </div>;
};
