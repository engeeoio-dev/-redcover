import React, { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { RoomOverflowText } from './RoomOverflowText';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Loader2, LockKeyhole, Users } from 'lucide-react';
import { RedBowlRoomInvite } from '../../models/types';
import { db } from '../../services/firebase/firebaseConfig';
import { joinGroupRoom, previewRedBowlRoomLink } from '../../services/firebase/groupRoomService';

export function extractRedBowlRoomLinks(text: string): string[] {
  const matches = text.match(/(?:https?:\/\/[^\s<>"')\]]+|\/rooms(?:\?[^\s<>"')\]]*)?)/gi) || [];
  const valid = matches.filter((candidate) => {
    try {
      const url = new URL(candidate.startsWith('/') ? candidate : candidate, window.location.origin);
      const host = url.hostname.toLowerCase();
      return ['redcover.app', 'www.redcover.app', 'redbowl.redcover.app', 'localhost', '127.0.0.1'].includes(host)
        && (url.pathname === '/rooms' || /^\/rooms\/[^/]+/.test(url.pathname))
        && Boolean(url.searchParams.get('roomId') || url.pathname.match(/^\/rooms\/([^/]+)/)?.[1]);
    } catch { return false; }
  });
  return [...new Set(valid.map((value) => value.replace(/[),.;!?]+$/, '')))];
}

export function textWithoutRedBowlRoomLinks(text: string): string {
  return extractRedBowlRoomLinks(text).reduce((result, link) => result.replace(link, ''), text)
    .replace(/[ \t]{2,}/g, ' ').trim();
}

function compactRoomCount(count: number): string {
  return count < 100 ? String(count) : `${Math.floor(count / 100) * 100}+`;
}

interface CardProps {
  room?: RedBowlRoomInvite;
  roomLink?: string;
  onNotice?: (message: string, type?: 'success' | 'error') => void;
}

export const RedBowlRoomInviteCard: React.FC<CardProps> = ({ room: suppliedRoom, roomLink, onNotice }) => {
  const navigate = useNavigate();
  const [room, setRoom] = useState<RedBowlRoomInvite | null>(suppliedRoom || null);
  const [loading, setLoading] = useState(!suppliedRoom && Boolean(roomLink));
  const [isMember, setIsMember] = useState(false);
  const [checkingMembership, setCheckingMembership] = useState(Boolean(suppliedRoom || roomLink));
  const [joining, setJoining] = useState(false);
  const [password, setPassword] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    if (suppliedRoom) {
      setRoom(suppliedRoom);
      setLoading(false);
      setCheckingMembership(true);
      void previewRedBowlRoomLink(suppliedRoom.inviteUrl || suppliedRoom.id).then((preview) => {
        if (active) { setRoom(preview); setIsMember(preview.isMember === true); }
      }).catch(() => {
        if (active) setIsMember(false);
      }).finally(() => { if (active) setCheckingMembership(false); });
      return () => { active = false; };
    }
    if (!roomLink) { setRoom(null); setLoading(false); setCheckingMembership(false); return; }
    setLoading(true);
    setCheckingMembership(true);
    void previewRedBowlRoomLink(roomLink).then((preview) => {
      if (active) { setRoom(preview); setIsMember(preview.isMember === true); setError(''); }
    }).catch((reason) => {
      if (active) { setRoom(null); setIsMember(false); setError((reason as { message?: string })?.message || 'This public room could not be previewed.'); }
    }).finally(() => { if (active) { setLoading(false); setCheckingMembership(false); } });
    return () => { active = false; };
  }, [suppliedRoom, roomLink]);

  useEffect(() => {
    if (!room?.id) return;
    return onSnapshot(doc(db, 'groupRooms', room.id), (snapshot) => {
      if (!snapshot.exists()) return;
      const data = snapshot.data();
      const memberIds = Array.isArray(data.memberIds) ? data.memberIds : [];
      setRoom((previous) => previous ? {
        ...previous,
        name: String(data.name || previous.name),
        description: String(data.topic || previous.description || ''),
        logoDataUrl: String(data.logoDataUrl || ''),
        ownerUid: String(data.creatorId || previous.ownerUid || ''),
        memberCount: memberIds.length,
        category: String(data.category || 'general'),
        visibility: data.visibility === 'password' ? 'password' : previous.visibility,
        joinPolicy: data.joinPolicy === 'approval' ? 'approval' : 'open',
      } : previous);
    }, (error) => console.warn('Red Bowl room invite live update unavailable:', error));
  }, [room?.id]);

  useEffect(() => {
    if (!room?.ownerUid) return;
    return onSnapshot(doc(db, 'redBowlPublicProfiles', room.ownerUid), (snapshot) => {
      if (!snapshot.exists()) return;
      const username = String(snapshot.data().username || 'room owner');
      setRoom((previous) => previous ? { ...previous, ownerUsername: username } : previous);
    }, (error) => console.warn('Red Bowl room owner profile update unavailable:', error));
  }, [room?.ownerUid]);

  const join = async () => {
    if (!room || joining) return;
    if (isMember) {
      navigate(`/rooms?roomId=${encodeURIComponent(room.id)}`, { replace: true });
      return;
    }
    if (room.visibility === 'password' && !needsPassword) { setNeedsPassword(true); return; }
    if (room.visibility === 'password' && password.length < 6) { setError('Enter the room password to continue.'); return; }
    setJoining(true); setError('');
    try {
      const status = await joinGroupRoom(room.id, room.visibility === 'password' ? password : undefined);
      if (status === 'joined') {
        setIsMember(true);
        onNotice?.('You joined the room.', 'success');
        navigate(`/rooms?roomId=${encodeURIComponent(room.id)}`, { replace: true });
      } else {
        onNotice?.('Join request sent to the room moderators.', 'success');
        // Keep the destination consistent for open, join, and approval-based invites.
        // The room view keeps messages hidden until a moderator approves membership.
        navigate(`/rooms?roomId=${encodeURIComponent(room.id)}`, { replace: true });
      }
    } catch (reason) {
      const message = (reason as { message?: string })?.message || 'Could not join this room.';
      setError(message);
      onNotice?.(message, 'error');
    } finally { setJoining(false); }
  };

  if (!room) return loading ? <div className="my-2 h-24 animate-pulse rounded-2xl border border-white/10 bg-black/10" /> : null;

  return <article className="my-2 w-full max-w-xl overflow-hidden rounded-2xl border border-[#E7D8FF] bg-gradient-to-br from-white via-[#FFF9FB] to-[#F3EEFF] text-left shadow-sm dark:border-[#49335E] dark:from-[#211B2A] dark:via-[#211A25] dark:to-[#1A2030]">
    <div className="flex items-start gap-3 p-4 sm:p-5">
      <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-none bg-gradient-to-br from-[#FF6680] via-[#9A64E8] to-[#4F8DEB] text-sm font-extrabold text-white shadow-md">
        {room.logoDataUrl ? <img src={room.logoDataUrl} alt="" className="h-full w-full object-cover" /> : room.name.slice(0, 2).toUpperCase()}
      </div>
      <div className="min-w-0 flex-1">
        <span className="text-[9px] font-bold uppercase tracking-[.16em] text-[#9A64E8]">Red Bowl room invite</span>
        <h3 className="mt-0.5 text-lg font-extrabold leading-tight text-[#25252E] dark:text-white sm:text-xl"><RoomOverflowText>{room.name}</RoomOverflowText></h3>
        <p className="mt-2 line-clamp-5 whitespace-pre-wrap break-words text-xs leading-relaxed text-[#666672] dark:text-[#C5C1CE]">{room.description || 'Join this Red Bowl community and meet fellow readers.'}</p>
      </div>
    </div>
    <div className="flex flex-col gap-3 border-t border-[#E9E1F2] bg-white/65 px-4 py-3 dark:border-white/10 dark:bg-black/10 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[11px] font-semibold text-[#494954] dark:text-[#E0DDE7]">Managed by <strong className="text-[#9A64E8]">@{room.ownerUsername || 'room owner'}</strong></p>
        <p className="mt-1 flex items-center gap-1.5 text-[10px] text-[#858590]"><Users className="h-3.5 w-3.5" />{compactRoomCount(room.memberCount)} readers <span>·</span><span className="capitalize">{room.category.replaceAll('-', ' ')}</span><span>·</span>{room.visibility === 'password' ? 'Password protected' : room.joinPolicy === 'approval' ? 'Approval required' : 'Public room'}</p>
        {needsPassword && room.visibility === 'password' && <input autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} type="password" placeholder="Room password" className="mt-2 h-9 w-full max-w-xs rounded-lg border border-[#DDDDE3] bg-white px-3 text-xs outline-none focus:border-[#9A64E8] dark:border-[#49434F] dark:bg-[#17151C]" />}
        {error && <p className="mt-1.5 text-[10px] text-red-600 dark:text-red-300">{error}</p>}
      </div>
      <button type="button" disabled={joining || checkingMembership} onClick={() => void join()} className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#E43136] to-[#9A45D1] px-4 text-xs font-bold text-white shadow-sm transition hover:brightness-105 disabled:opacity-60">
        {joining || checkingMembership ? <Loader2 className="h-4 w-4 animate-spin" /> : room.visibility === 'password' && !isMember ? <LockKeyhole className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}
        {checkingMembership ? 'Checking room…' : isMember ? 'Open room' : room.visibility === 'password' && !needsPassword ? 'Enter password' : room.joinPolicy === 'approval' ? 'Request to join' : 'Join room'}
      </button>
    </div>
  </article>;
};

export const RedBowlRoomLinkPreviews: React.FC<{ text: string; onNotice?: CardProps['onNotice'] }> = ({ text, onNotice }) => {
  const links = extractRedBowlRoomLinks(text);
  if (!links.length) return null;
  return <div className="mt-2 space-y-2">{links.map((link) => <RedBowlRoomInviteCard key={link} roomLink={link} onNotice={onNotice} />)}</div>;
};
