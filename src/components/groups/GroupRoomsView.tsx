import React, { useEffect, useMemo, useRef, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { ArrowLeft, BookOpen, Loader2, Plus, Search, Users, X } from 'lucide-react';
import { db } from '../../services/firebase/firebaseConfig';
import { toIsoString } from '../../services/firebase/storageService';
import { Book, ChatMessageReply, UserProfile } from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';
import { RedCodeCard } from '../books/RedCodeCard';
import { ChatComposer } from '../chat/ChatComposer';
import {
  createGroupRoom,
  GroupRoom,
  GroupRoomMessage,
  joinGroupRoom,
  leaveGroupRoom,
  sendGroupRoomMessage,
} from '../../services/firebase/groupRoomService';

interface GroupRoomsViewProps {
  currentUser: UserProfile;
  books: Book[];
  addToast: (message: string, type?: any) => void;
}

function formatTime(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
}

export const GroupRoomsView: React.FC<GroupRoomsViewProps> = ({ currentUser, books, addToast }) => {
  const [rooms, setRooms] = useState<GroupRoom[]>([]);
  const [messages, setMessages] = useState<GroupRoomMessage[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [roomName, setRoomName] = useState('');
  const [topic, setTopic] = useState('');
  const [roomSearch, setRoomSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<ChatMessageReply | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const roomSearchInputRef = useRef<HTMLInputElement>(null);
  const roomNameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const roomsQuery = query(collection(db, 'groupRooms'), where('isPublic', '==', true));
    return onSnapshot(roomsQuery, (snapshot) => {
      const next = snapshot.docs.map((item) => {
        const data = item.data();
        return {
          id: item.id,
          name: String(data.name || 'Reading room'),
          topic: String(data.topic || ''),
          creatorId: String(data.creatorId || ''),
          creatorName: String(data.creatorName || 'Reader'),
          memberIds: Array.isArray(data.memberIds) ? data.memberIds : [],
          isPublic: data.isPublic === true,
          lastMessage: String(data.lastMessage || ''),
          lastSenderId: String(data.lastSenderId || ''),
          lastMessageAt: toIsoString(data.lastMessageAt),
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        } satisfies GroupRoom;
      });
      next.sort((a, b) => new Date(b.lastMessageAt || b.createdAt).getTime() - new Date(a.lastMessageAt || a.createdAt).getTime());
      setRooms(next);
    }, (error) => {
      console.warn('Group rooms subscription failed:', error);
      addToast('Could not load group rooms. Check your connection and Firestore rules.', 'error');
    });
  }, [addToast]);

  const activeRoom = useMemo(() => rooms.find((room) => room.id === selectedRoomId) || null, [rooms, selectedRoomId]);
  const isMember = Boolean(activeRoom?.memberIds.includes(currentUser.uid));
  const isCreator = activeRoom?.creatorId === currentUser.uid;
  const shareableBooks = useMemo(() => books.filter((book) => book.status === 'published'), [books]);
  const filteredRooms = useMemo(() => {
    const term = roomSearch.trim().toLocaleLowerCase();
    if (!term) return rooms;
    return rooms.filter((room) =>
      `${room.name} ${room.topic} ${room.creatorName}`.toLocaleLowerCase().includes(term)
    );
  }, [rooms, roomSearch]);

  useEffect(() => {
    if (!activeRoom) {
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
          bookAttachment: data.bookAttachment,
        } satisfies GroupRoomMessage;
      });
      next.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      setMessages(next);
    }, (error) => {
      console.warn('Group room messages subscription failed:', error);
      addToast('Could not load room messages. Please retry.', 'error');
    });
  }, [activeRoom?.id, addToast]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeRoom?.id]);

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (creating || !roomName.trim()) return;
    setCreating(true);
    try {
      const id = await createGroupRoom(roomName, topic, currentUser);
      setSelectedRoomId(id);
      setRoomName('');
      setTopic('');
      addToast('Room created. Invite readers by sharing its name.', 'success');
    } catch (error) {
      console.error('Create group room failed:', error);
      const code = (error as { code?: string })?.code;
      addToast(
        code === 'permission-denied'
          ? 'Firebase denied room creation. Deploy the new rules with: firebase deploy --only firestore:rules --project red-cover'
          : 'Could not create room. Check your connection and try again.',
        'error'
      );
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = async (room: GroupRoom) => {
    setBusyRoomId(room.id);
    try {
      await joinGroupRoom(room.id, currentUser.uid);
      setSelectedRoomId(room.id);
      addToast(`Joined ${room.name}.`, 'success');
    } catch (error) {
      console.error('Join group room failed:', error);
      addToast('Could not join this room. Please refresh and retry.', 'error');
    } finally {
      setBusyRoomId(null);
    }
  };

  const handleLeave = async () => {
    if (!activeRoom) return;
    setBusyRoomId(activeRoom.id);
    try {
      await leaveGroupRoom(activeRoom.id, currentUser.uid);
      setSelectedRoomId(null);
      addToast('You left the room.', 'info');
    } catch (error) {
      console.error('Leave group room failed:', error);
      addToast('Could not leave the room. Please retry.', 'error');
    } finally {
      setBusyRoomId(null);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex overflow-hidden bg-white dark:bg-[#16161A]">
      <aside className={`${selectedRoomId ? 'hidden lg:flex' : 'flex'} w-full lg:w-[31%] lg:min-w-[290px] lg:max-w-[380px] min-h-0 flex-col border-r border-[#DDDDE3] dark:border-[#2C2C35]`}>
        <div className="border-b border-[#DDDDE3] dark:border-[#2C2C35] bg-gradient-to-b from-[#FFF8F8] to-white dark:from-[#1D1719] dark:to-[#16161A] p-4">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#E43136]">Read together</p>
              <h2 className="text-base font-bold text-[#202020] dark:text-white">Group Rooms</h2>
              <p className="mt-0.5 text-[11px] text-[#6E6E77]">Find readers, chat, and share books.</p>
            </div>
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#E43136]/10 text-[#E43136]"><Users className="w-4 h-4" /></div>
          </div>
          <label className="mb-3 flex h-10 items-center gap-2 rounded-xl border border-[#DDDDE3] bg-white px-3 text-[#777782] shadow-sm focus-within:border-[#E43136] dark:border-[#33333D] dark:bg-[#111116]">
            <Search className="h-4 w-4 shrink-0" />
            <input ref={roomSearchInputRef} value={roomSearch} onChange={(event) => setRoomSearch(event.target.value)} placeholder="Search rooms or topics" aria-label="Search group rooms" className="min-w-0 flex-1 bg-transparent text-xs text-[#202020] outline-none placeholder:text-[#9999A3] dark:text-white" />
            {roomSearch && <button type="button" onClick={() => setRoomSearch('')} aria-label="Clear room search" className="rounded-full p-1 hover:bg-black/5 dark:hover:bg-white/10"><X className="h-3.5 w-3.5" /></button>}
          </label>
          <form onSubmit={handleCreate} className="rounded-xl border border-[#E8E8ED] bg-white/80 p-2.5 dark:border-[#33333D] dark:bg-[#111116]/80">
            <div className="mb-2 text-[11px] font-semibold text-[#4F4F59] dark:text-[#D4D4DA]">Start a room</div>
            <input ref={roomNameInputRef} value={roomName} onChange={(event) => setRoomName(event.target.value)} maxLength={60} placeholder="Give your room a name" className="mb-2 h-9 w-full rounded-lg border border-[#DDDDE3] bg-transparent px-3 text-xs outline-none focus:border-[#E43136] dark:border-[#33333D]" />
            <div className="flex gap-2">
              <input value={topic} onChange={(event) => setTopic(event.target.value)} maxLength={180} placeholder="Topic (optional)" className="h-9 min-w-0 flex-1 rounded-lg border border-[#DDDDE3] bg-transparent px-3 text-xs outline-none focus:border-[#E43136] dark:border-[#33333D]" />
              <button disabled={creating || !roomName.trim()} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#E43136] px-3 text-xs font-semibold text-white transition hover:bg-[#C8282D] disabled:opacity-50">
                {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Create
              </button>
            </div>
          </form>
          <div className="mt-3 flex items-center justify-between px-0.5 text-[10px] text-[#858590]"><span>{roomSearch ? `${filteredRooms.length} matches` : 'Open to all readers'}</span><span>{rooms.length} {rooms.length === 1 ? 'room' : 'rooms'}</span></div>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#F1F1F4] dark:divide-[#2C2C35]">
          {rooms.length === 0 ? (
            <div className="mx-3 mt-4 rounded-2xl border border-dashed border-[#DDDDE3] p-5 text-center dark:border-[#33333D]">
              <BookOpen className="mx-auto mb-2 h-8 w-8 text-[#E43136]" />
              <p className="text-xs font-semibold text-[#202020] dark:text-white">No rooms yet</p>
              <p className="mt-1 text-[11px] text-[#777782]">Create the first room and invite readers to join the conversation.</p>
            </div>
          ) : filteredRooms.length === 0 ? (
            <div className="p-7 text-center">
              <Search className="mx-auto mb-2 h-7 w-7 text-[#A0A0AA]" />
              <p className="text-xs font-semibold text-[#202020] dark:text-white">No rooms match “{roomSearch}”</p>
              <button type="button" onClick={() => setRoomSearch('')} className="mt-2 text-[11px] font-semibold text-[#E43136]">Clear search</button>
            </div>
          ) : filteredRooms.map((room) => {
            const joined = room.memberIds.includes(currentUser.uid);
            const selected = room.id === selectedRoomId;
            return (
              <div key={room.id} className={`group flex items-center gap-2.5 px-3.5 py-3 transition-colors ${selected ? 'bg-[#FFF3F4] dark:bg-[#E43136]/15 border-l-[3px] border-[#E43136]' : 'hover:bg-[#FAFAFB] dark:hover:bg-[#1D1D24]'}`}>
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#FFE4E6] to-[#FFF7F7] text-sm font-bold text-[#E43136] dark:from-[#4A2025] dark:to-[#27181A]">{room.name.slice(0, 1).toUpperCase()}</div>
                <button type="button" onClick={() => joined && setSelectedRoomId(room.id)} disabled={!joined} className="min-w-0 flex-1 text-left disabled:cursor-default">
                  <span className="flex items-center gap-1.5"><span className="truncate text-xs font-bold text-[#202020] dark:text-white">{room.name}</span>{joined && <span className="rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700 dark:text-emerald-400">Joined</span>}</span>
                  <span className="mt-0.5 block truncate text-[11px] text-[#777782]">{room.topic || room.lastMessage || `Started by ${room.creatorName}`}</span>
                  <span className="mt-1 block text-[10px] text-[#92929C]">{room.memberIds.length} {room.memberIds.length === 1 ? 'reader' : 'readers'}{room.lastMessageAt ? ` · Active ${formatTime(room.lastMessageAt)}` : ''}</span>
                </button>
                {joined ? (
                  <button type="button" onClick={() => setSelectedRoomId(room.id)} className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-[#E43136] hover:bg-[#E43136]/10">Open</button>
                ) : (
                  <button type="button" disabled={busyRoomId === room.id} onClick={() => void handleJoin(room)} className="rounded-lg bg-[#E43136] px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50">{busyRoomId === room.id ? 'Joining…' : 'Join'}</button>
                )}
              </div>
            );
          })}
        </div>
      </aside>

      <section className={`${selectedRoomId ? 'flex' : 'hidden lg:flex'} min-w-0 flex-1 min-h-0 flex-col`}>
        {activeRoom ? <>
          <header className="h-14 shrink-0 px-3 sm:px-4 border-b border-[#DDDDE3] dark:border-[#2C2C35] flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <button type="button" onClick={() => setSelectedRoomId(null)} className="lg:hidden p-1 text-[#777782]" aria-label="Back to rooms"><ArrowLeft className="w-5 h-5" /></button>
              <div className="w-9 h-9 rounded-xl bg-[#E43136]/10 text-[#E43136] grid place-items-center"><Users className="w-4 h-4" /></div>
              <div className="min-w-0"><h3 className="text-sm font-bold truncate text-[#202020] dark:text-white">{activeRoom.name}</h3><p className="text-[10px] text-[#777782] truncate">{activeRoom.topic || `${activeRoom.memberIds.length} readers · book chat room`}</p></div>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-[#777782] shrink-0"><Users className="w-3.5 h-3.5" />{activeRoom.memberIds.length}{isMember && !isCreator ? <button type="button" onClick={() => void handleLeave()} className="ml-1 text-[#E43136]">Leave</button> : null}</div>
          </header>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-4 sm:px-5">
            <div className="mx-auto w-full max-w-3xl space-y-3">
              {messages.length === 0 && <div className="py-16 text-center"><BookOpen className="mx-auto mb-2 w-10 h-10 text-[#E43136]" /><p className="text-sm font-semibold text-[#202020] dark:text-white">Welcome to {activeRoom.name}</p><p className="mt-1 text-xs text-[#777782]">Share a book or start chatting with the room.</p></div>}
              {messages.map((message) => {
                const own = message.senderId === currentUser.uid;
                return <div key={message.id} className={`flex items-end gap-2 ${own ? 'justify-end' : 'justify-start'}`}>
                  {!own && <UserAvatar photoURL={message.senderAvatar} name={message.senderName} size="sm" />}
                  <div className={`max-w-[86%] sm:max-w-[70%] rounded-2xl px-3 py-2 ${own ? 'bg-[#E43136] text-white rounded-br-sm' : 'bg-[#F1F1F4] dark:bg-[#22222A] text-[#202020] dark:text-white rounded-bl-sm'}`} onDoubleClick={() => setReplyingTo({ id: message.id, text: message.text || `Shared ${message.bookAttachment?.title || 'a book'}`, senderName: message.senderName, senderId: message.senderId })} title="Double click to reply">
                    {!own && <div className="mb-1 text-[10px] font-semibold opacity-70">{message.senderName}</div>}
                    {message.replyTo && <div className="mb-1 border-l-2 border-[#E43136] pl-2 text-[10px] opacity-75">{message.replyTo.senderName}: {message.replyTo.text}</div>}
                    {message.bookAttachment && <div className="mb-2"><RedCodeCard bookId={message.bookAttachment.id || message.bookAttachment.bookId || ''} title={message.bookAttachment.title} author={message.bookAttachment.author || message.bookAttachment.authorName || 'Author'} coverURL={message.bookAttachment.coverURL} description={message.bookAttachment.description} redCode={message.bookAttachment.redCode} /></div>}
                    {message.text && <p className="whitespace-pre-wrap break-words text-xs leading-relaxed">{message.text}</p>}
                    <div className="mt-1 text-right text-[9px] opacity-60">{formatTime(message.createdAt)}</div>
                  </div>
                  {own && <UserAvatar photoURL={currentUser.photoURL} name={currentUser.displayName} size="sm" />}
                </div>;
              })}
              <div ref={messagesEndRef} />
            </div>
          </div>
          {isMember ? <ChatComposer key={activeRoom.id} chatId={`group-room_${activeRoom.id}`} allBooks={shareableBooks} replyingTo={replyingTo} onCancelReply={() => setReplyingTo(null)} onDropReply={setReplyingTo} onSendMessage={(text, options) => sendGroupRoomMessage(activeRoom, currentUser, text, options)} /> : <div className="border-t border-[#DDDDE3] dark:border-[#2C2C35] p-3 text-center text-xs text-[#777782]">Join this room to chat and share books.</div>}
        </> : <div className="relative flex-1 overflow-y-auto bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-[#FFF3F4] via-white to-white dark:from-[#29191C] dark:via-[#16161A] dark:to-[#16161A]">
          <div className="mx-auto flex min-h-full max-w-3xl items-center justify-center p-5 sm:p-10">
            <div className="w-full rounded-3xl border border-[#EEE6E7] bg-white/85 p-6 text-center shadow-[0_24px_80px_-48px_rgba(80,20,30,0.4)] backdrop-blur sm:p-10 dark:border-[#393035] dark:bg-[#1C1A20]/90">
              <div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-[22px] bg-gradient-to-br from-[#FFEAEC] to-[#FFF7F7] text-[#E43136] shadow-inner dark:from-[#4B2228] dark:to-[#2A1A1E]"><Users className="h-7 w-7" /></div>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#E43136]">Read together</p>
              <h3 className="mx-auto mt-2 max-w-lg text-2xl font-bold leading-tight text-[#202027] dark:text-white sm:text-3xl">Good books make better conversations.</h3>
              <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-[#73737E]">Find a room around a book or topic, join the chat, and share published books right in the conversation.</p>
              <div className="mx-auto mt-7 grid max-w-xl grid-cols-1 gap-2 text-left sm:grid-cols-3">
                {[
                  ['01', 'Find a room', 'Search titles and topics'],
                  ['02', 'Join the chat', 'Meet fellow readers'],
                  ['03', 'Share a book', 'Pick from the catalog'],
                ].map(([number, title, detail]) => <div key={number} className="rounded-xl border border-[#F0ECEE] bg-white/70 p-3 dark:border-[#33303A] dark:bg-[#17161B]"><span className="text-[10px] font-bold text-[#E43136]">{number}</span><p className="mt-1 text-xs font-semibold text-[#303039] dark:text-white">{title}</p><p className="mt-0.5 text-[10px] text-[#858590]">{detail}</p></div>)}
              </div>
              <div className="mt-7 flex flex-wrap justify-center gap-2">
                <button type="button" onClick={() => roomSearchInputRef.current?.focus()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#DDDDE3] px-4 text-xs font-semibold text-[#45454F] transition hover:border-[#E43136] hover:text-[#E43136] dark:border-[#393943] dark:text-white"><Search className="h-4 w-4" />Explore rooms</button>
                <button type="button" onClick={() => roomNameInputRef.current?.focus()} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#E43136] px-4 text-xs font-semibold text-white transition hover:bg-[#C8282D]"><Plus className="h-4 w-4" />Create a room</button>
              </div>
              <p className="mt-5 text-[10px] text-[#9696A0]">Public rooms are visible to signed-in readers. You need to join before you can post.</p>
            </div>
          </div>
        </div>}
      </section>
    </div>
  );
};
