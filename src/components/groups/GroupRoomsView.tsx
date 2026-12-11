import React, { useEffect, useMemo, useRef, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { ArrowLeft, BookOpen, Loader2, Plus, Users } from 'lucide-react';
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
  const [creating, setCreating] = useState(false);
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<ChatMessageReply | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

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
      addToast('Could not create room. Check Firestore permissions and try again.', 'error');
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
        <div className="p-3 border-b border-[#DDDDE3] dark:border-[#2C2C35]">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div>
              <h2 className="text-sm font-bold text-[#202020] dark:text-white">Group Rooms</h2>
              <p className="text-[11px] text-[#6E6E77]">Open rooms to chat and share books</p>
            </div>
            <Users className="w-4 h-4 mt-1 text-[#E43136]" />
          </div>
          <form onSubmit={handleCreate} className="space-y-2">
            <input value={roomName} onChange={(event) => setRoomName(event.target.value)} maxLength={60} placeholder="Room name" className="w-full rounded-lg border border-[#DDDDE3] dark:border-[#33333D] bg-transparent px-3 py-2 text-xs outline-none focus:border-[#E43136]" />
            <div className="flex gap-2">
              <input value={topic} onChange={(event) => setTopic(event.target.value)} maxLength={180} placeholder="What are you reading? (optional)" className="min-w-0 flex-1 rounded-lg border border-[#DDDDE3] dark:border-[#33333D] bg-transparent px-3 py-2 text-xs outline-none focus:border-[#E43136]" />
              <button disabled={creating || !roomName.trim()} className="shrink-0 rounded-lg bg-[#E43136] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50 inline-flex items-center gap-1">
                {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />} Create
              </button>
            </div>
          </form>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#F1F1F4] dark:divide-[#2C2C35]">
          {rooms.length === 0 ? (
            <div className="p-6 text-center">
              <BookOpen className="w-9 h-9 mx-auto mb-2 text-[#E43136]" />
              <p className="text-xs font-semibold text-[#202020] dark:text-white">No rooms yet</p>
              <p className="mt-1 text-[11px] text-[#777782]">Create one, then others can find and join it.</p>
            </div>
          ) : rooms.map((room) => {
            const joined = room.memberIds.includes(currentUser.uid);
            const selected = room.id === selectedRoomId;
            return (
              <div key={room.id} className={`px-3 py-3 flex items-center gap-2 ${selected ? 'bg-[#FFF3F4] dark:bg-[#E43136]/15 border-l-[3px] border-[#E43136]' : ''}`}>
                <button type="button" onClick={() => joined && setSelectedRoomId(room.id)} disabled={!joined} className="min-w-0 flex-1 text-left disabled:cursor-default">
                  <span className="block text-xs font-bold text-[#202020] dark:text-white truncate">{room.name}</span>
                  <span className="block text-[11px] text-[#777782] truncate">{room.lastMessage || room.topic || 'Start the conversation'}</span>
                  <span className="mt-1 block text-[10px] text-[#8E8E98]">{room.memberIds.length} {room.memberIds.length === 1 ? 'reader' : 'readers'}{room.lastMessageAt ? ` · ${formatTime(room.lastMessageAt)}` : ''}</span>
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
        </> : <div className="flex-1 grid place-items-center p-6 text-center"><div><Users className="mx-auto mb-3 h-10 w-10 text-[#E43136]" /><h3 className="text-sm font-bold text-[#202020] dark:text-white">Choose a group room</h3><p className="mt-1 max-w-sm text-xs text-[#777782]">Join an open room or create one to talk about books together.</p></div></div>}
      </section>
    </div>
  );
};
