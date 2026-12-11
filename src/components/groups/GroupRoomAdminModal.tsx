import React, { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { Archive, Ban, Check, Copy, Crown, Loader2, MessageSquare, Settings, Shield, Users, X } from 'lucide-react';
import { db } from '../../services/firebase/firebaseConfig';
import { toIsoString } from '../../services/firebase/storageService';
import { UserProfile } from '../../models/types';
import { GroupRoom, manageGroupRoom } from '../../services/firebase/groupRoomService';
import { UserAvatar } from '../common/UIPrimitives';

const CATEGORY_OPTIONS = [
  ['general', 'General'], ['book-club', 'Book club'], ['new-releases', 'New releases'],
  ['fantasy-sci-fi', 'Fantasy & sci-fi'], ['graphic-novels', 'Graphic novels'],
  ['writers', 'Writers'], ['language', 'Language learning'], ['other', 'Other'],
];

interface GroupRoomAdminModalProps {
  room: GroupRoom;
  currentUser: UserProfile;
  users: UserProfile[];
  isPlatformAdmin: boolean;
  onClose: () => void;
  addToast: (message: string, type?: any) => void;
}

interface RoomAuditEntry {
  id: string;
  action: string;
  actorId: string;
  targetId?: string;
  createdAt: string;
}

export const GroupRoomAdminModal: React.FC<GroupRoomAdminModalProps> = ({ room, currentUser, users, isPlatformAdmin, onClose, addToast }) => {
  const isCreator = room.creatorId === currentUser.uid;
  const isRoomAdmin = isPlatformAdmin || isCreator || Boolean(room.adminIds?.includes(currentUser.uid));
  const isModerator = isRoomAdmin || Boolean(room.moderatorIds?.includes(currentUser.uid));
  const [name, setName] = useState(room.name);
  const [topic, setTopic] = useState(room.topic);
  const [category, setCategory] = useState(room.category || 'general');
  const [joinPolicy, setJoinPolicy] = useState<'open' | 'approval'>(room.joinPolicy || 'open');
  const [allowBookSharing, setAllowBookSharing] = useState(room.allowBookSharing !== false);
  const [memberLimit, setMemberLimit] = useState(room.memberLimit || 1000);
  const [slowModeSeconds, setSlowModeSeconds] = useState(room.slowModeSeconds || 0);
  const [memberSearch, setMemberSearch] = useState('');
  const [busyKey, setBusyKey] = useState('');
  const [audit, setAudit] = useState<RoomAuditEntry[]>([]);

  useEffect(() => {
    if (!isModerator) return;
    return onSnapshot(query(collection(db, 'groupRooms', room.id, 'moderationLog'), orderBy('createdAt', 'desc'), limit(30)), (snap) => {
      setAudit(snap.docs.map((item) => ({
        id: item.id,
        action: String(item.data().action || ''),
        actorId: String(item.data().actorId || ''),
        targetId: String(item.data().targetId || ''),
        createdAt: toIsoString(item.data().createdAt),
      })));
    }, () => setAudit([]));
  }, [isModerator, room.id]);

  const userMap = useMemo(() => new Map(users.map((user) => [user.uid, user])), [users]);
  const pendingUsers = (room.pendingUserIds || []).map((uid) => userMap.get(uid)).filter(Boolean) as UserProfile[];
  const roomMembers = room.memberIds.map((uid) => userMap.get(uid)).filter(Boolean) as UserProfile[];
  const bannedUsers = (room.bannedUserIds || []).map((uid) => userMap.get(uid)).filter(Boolean) as UserProfile[];
  const filteredMembers = roomMembers.filter((user) => `${user.displayName} ${user.username}`.toLowerCase().includes(memberSearch.toLowerCase()));

  const run = async (action: string, payload: Record<string, unknown> = {}, success?: string) => {
    const key = `${action}:${String(payload.uid || payload.userId || payload.messageId || '')}`;
    if (busyKey) return;
    setBusyKey(key);
    try {
      await manageGroupRoom(room.id, action, payload);
      if (success) addToast(success, 'success');
      if (action === 'room.archive') onClose();
    } catch (error) {
      console.error(`Room action ${action} failed:`, error);
      const code = (error as { code?: string })?.code;
      addToast(code === 'functions/permission-denied' ? 'Your room role does not allow that action.' : 'Room change failed. Check Functions deployment and retry.', 'error');
    } finally {
      setBusyKey('');
    }
  };

  const saveSettings = async (event: React.FormEvent) => {
    event.preventDefault();
    await run('settings.update', { name, topic, category, joinPolicy, allowBookSharing, memberLimit: Number(memberLimit), slowModeSeconds: Number(slowModeSeconds) }, 'Room settings saved.');
  };

  const copyRoomLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/hub/group-rooms?roomId=${encodeURIComponent(room.id)}`);
      addToast('Room link copied.', 'success');
    } catch {
      addToast('Could not copy the room link on this device.', 'error');
    }
  };

  const busy = Boolean(busyKey);
  const selectClass = 'w-full rounded-lg border border-[#DDDDE3] bg-white px-3 py-2 text-xs text-[#202027] outline-none focus:border-[#E43136] dark:border-[#363640] dark:bg-[#18181F] dark:text-white';
  const inputClass = 'w-full rounded-lg border border-[#DDDDE3] bg-white px-3 py-2 text-xs text-[#202027] outline-none focus:border-[#E43136] dark:border-[#363640] dark:bg-[#18181F] dark:text-white';

  return <div className="fixed inset-0 z-[70] grid place-items-center bg-black/55 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={`${room.name} room settings`}>
    <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#E4E4EA] bg-white shadow-2xl dark:border-[#34343E] dark:bg-[#15151A]">
      <header className="flex items-center justify-between gap-3 border-b border-[#E8E8ED] px-4 py-3 dark:border-[#303039] sm:px-5">
        <div className="flex min-w-0 items-center gap-3"><div className="grid h-9 w-9 place-items-center rounded-xl bg-[#E43136]/10 text-[#E43136]"><Settings className="h-4 w-4" /></div><div className="min-w-0"><h2 className="truncate text-sm font-bold text-[#202027] dark:text-white">Room settings</h2><p className="truncate text-[11px] text-[#777782]">{room.name}{room.isOfficial ? ' · Redcover Official' : ''}</p></div></div>
        <button type="button" onClick={onClose} aria-label="Close room settings" className="rounded-lg p-2 text-[#777782] hover:bg-black/5 dark:hover:bg-white/10"><X className="h-4 w-4" /></button>
      </header>
      <div className="flex-1 overflow-y-auto p-4 sm:p-5">
        {isRoomAdmin && <form onSubmit={saveSettings} className="space-y-4">
          <div className="flex items-center justify-between gap-2"><div><h3 className="text-xs font-bold text-[#202027] dark:text-white">Room identity</h3><p className="text-[10px] text-[#777782]">Set the room name, topic, and discovery category.</p></div><button type="button" onClick={() => void copyRoomLink()} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#DDDDE3] px-2.5 py-2 text-[10px] font-semibold text-[#555560] hover:border-[#E43136] dark:border-[#363640] dark:text-white"><Copy className="h-3.5 w-3.5" />Copy link</button></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-[10px] font-semibold text-[#777782]">Room name<input className={inputClass} maxLength={60} value={name} onChange={(event) => setName(event.target.value)} /></label>
            <label className="space-y-1 text-[10px] font-semibold text-[#777782]">Category<select className={selectClass} value={category} onChange={(event) => setCategory(event.target.value)}>{CATEGORY_OPTIONS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
            <label className="space-y-1 text-[10px] font-semibold text-[#777782] sm:col-span-2">Room topic<textarea className={`${inputClass} min-h-16 resize-y`} maxLength={180} value={topic} onChange={(event) => setTopic(event.target.value)} /></label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-[10px] font-semibold text-[#777782]">Who can join?<select className={selectClass} value={joinPolicy} onChange={(event) => setJoinPolicy(event.target.value as 'open' | 'approval')}><option value="open">Anyone can join</option><option value="approval">Ask an admin first</option></select></label>
            <label className="space-y-1 text-[10px] font-semibold text-[#777782]">Member limit<input className={inputClass} type="number" min={2} max={1000} value={memberLimit} onChange={(event) => setMemberLimit(Number(event.target.value))} /></label>
            <label className="space-y-1 text-[10px] font-semibold text-[#777782]">Slow mode<select className={selectClass} value={slowModeSeconds} onChange={(event) => setSlowModeSeconds(Number(event.target.value))}>{[[0, 'Off'], [5, '5 seconds'], [10, '10 seconds'], [30, '30 seconds'], [60, '1 minute']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            <label className="flex min-h-10 items-center gap-2 rounded-lg border border-[#E6E6EB] px-3 text-xs text-[#4D4D57] dark:border-[#363640] dark:text-white"><input type="checkbox" checked={allowBookSharing} onChange={(event) => setAllowBookSharing(event.target.checked)} className="accent-[#E43136]" /> Allow sharing published books</label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#ECECF0] pt-3 dark:border-[#303039]">
            <button type="button" disabled={busy} onClick={() => void run('room.archive', {}, 'Room archived.')} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[11px] font-semibold text-[#9A3940] hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-950/20"><Archive className="h-3.5 w-3.5" />Archive room</button>
            <button type="submit" disabled={busy || !name.trim()} className="inline-flex items-center gap-1.5 rounded-lg bg-[#E43136] px-3 py-2 text-[11px] font-semibold text-white disabled:opacity-50">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}Save settings</button>
          </div>
        </form>}

        {isModerator && <div className="mt-5 grid gap-4 border-t border-[#E8E8ED] pt-5 dark:border-[#303039] lg:grid-cols-2">
          <section className="space-y-2">
            <div className="flex items-center justify-between"><div><h3 className="text-xs font-bold text-[#202027] dark:text-white">Join requests</h3><p className="text-[10px] text-[#777782]">Approve readers waiting to enter.</p></div><span className="rounded-full bg-[#E43136]/10 px-2 py-1 text-[10px] font-bold text-[#E43136]">{pendingUsers.length}</span></div>
            {pendingUsers.length ? pendingUsers.map((user) => <div key={user.uid} className="flex items-center gap-2 rounded-xl border border-[#E7E7EC] p-2 dark:border-[#363640]"><UserAvatar photoURL={user.photoURL} name={user.displayName} size="sm" /><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-[#303039] dark:text-white">{user.displayName}</p><p className="truncate text-[10px] text-[#888892]">@{user.username}</p></div><button disabled={busy} onClick={() => void run('join.approve', { uid: user.uid }, `Approved ${user.displayName}.`)} className="rounded-lg bg-emerald-600 px-2 py-1.5 text-[10px] font-semibold text-white disabled:opacity-50">Approve</button></div>) : <p className="rounded-xl bg-[#F8F8FA] p-3 text-[11px] text-[#858590] dark:bg-[#1B1B22]">No one is waiting to join.</p>}
          </section>
          <section className="space-y-2">
            <div><h3 className="text-xs font-bold text-[#202027] dark:text-white">Room members</h3><p className="text-[10px] text-[#777782]">Assign helpers or manage access.</p></div>
            <input className={inputClass} value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} placeholder="Filter room members" />
            <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
              {filteredMembers.map((user) => {
                const admin = user.uid === room.creatorId || room.adminIds?.includes(user.uid);
                const mod = room.moderatorIds?.includes(user.uid);
                const canEditRoles = isRoomAdmin && user.uid !== room.creatorId && user.uid !== currentUser.uid;
                return <div key={user.uid} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-[#F7F7F9] dark:hover:bg-[#1E1E25]"><UserAvatar photoURL={user.photoURL} name={user.displayName} size="sm" /><span className="min-w-0 flex-1 truncate text-[11px] font-medium text-[#303039] dark:text-white">{user.displayName}</span>{admin ? <span className="inline-flex items-center gap-1 text-[9px] text-amber-600"><Crown className="h-3 w-3" />Admin</span> : mod ? <span className="inline-flex items-center gap-1 text-[9px] text-blue-600"><Shield className="h-3 w-3" />Mod</span> : null}
                  {canEditRoles && <div className="flex gap-1">{isCreator && <button title={admin ? 'Remove admin' : 'Make admin'} disabled={busy} onClick={() => void run(admin ? 'admin.remove' : 'admin.add', { uid: user.uid })} className="rounded p-1 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/20"><Crown className="h-3.5 w-3.5" /></button>}<button title={mod ? 'Remove moderator' : 'Make moderator'} disabled={busy} onClick={() => void run(mod ? 'moderator.remove' : 'moderator.add', { uid: user.uid })} className="rounded p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/20"><Shield className="h-3.5 w-3.5" /></button><button title="Ban from room" disabled={busy} onClick={() => void run('member.ban', { uid: user.uid }, `${user.displayName} was removed from this room.`)} className="rounded p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20"><Ban className="h-3.5 w-3.5" /></button></div>}
                </div>;
              })}
              {!filteredMembers.length && <p className="p-2 text-[10px] text-[#858590]">No matching members.</p>}
            </div>
          </section>
          {!!bannedUsers.length && <section className="space-y-2 lg:col-span-2"><h3 className="text-xs font-bold text-[#202027] dark:text-white">Room bans <span className="text-[#888892]">({bannedUsers.length})</span></h3><div className="flex flex-wrap gap-2">{bannedUsers.map((user) => <div key={user.uid} className="flex items-center gap-2 rounded-xl border border-red-200 px-2 py-1.5 dark:border-red-900/40"><span className="text-[11px] text-[#44444D] dark:text-white">{user.displayName}</span><button disabled={busy} onClick={() => void run('member.unban', { uid: user.uid }, `${user.displayName} can join again.`)} className="text-[10px] font-semibold text-[#E43136]">Unban</button></div>)}</div></section>}
          <section className="space-y-2 lg:col-span-2"><div className="flex items-center gap-1.5"><MessageSquare className="h-3.5 w-3.5 text-[#E43136]" /><h3 className="text-xs font-bold text-[#202027] dark:text-white">Recent room actions</h3></div>{audit.length ? <div className="grid gap-1 sm:grid-cols-2">{audit.slice(0, 10).map((entry) => <div key={entry.id} className="rounded-lg bg-[#F8F8FA] px-2.5 py-2 text-[10px] text-[#666671] dark:bg-[#1B1B22] dark:text-[#B6B6C0]"><span className="font-semibold">{entry.action.replaceAll('.', ' ')}</span> · {userMap.get(entry.actorId)?.displayName || 'Room staff'}{entry.targetId ? ` → ${userMap.get(entry.targetId)?.displayName || entry.targetId}` : ''}<span className="ml-2 text-[#9999A2]">{entry.createdAt ? new Date(entry.createdAt).toLocaleString() : ''}</span></div>)}</div> : <p className="text-[10px] text-[#858590]">No moderation actions yet.</p>}</section>
        </div>}
        {!isModerator && <div className="mt-5 rounded-xl bg-[#F7F7F9] p-3 text-[11px] text-[#777782] dark:bg-[#1B1B22]">Only room admins and moderators can see private member controls and moderation history.</div>}
      </div>
    </div>
  </div>;
};
