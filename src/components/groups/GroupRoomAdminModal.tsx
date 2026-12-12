import React, { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { Archive, Ban, Check, Copy, Crown, Image as ImageIcon, Loader2, MessageSquare, Settings, Shield, Users, X } from 'lucide-react';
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
  reason?: string;
  details?: { role?: string; senderId?: string; messagePreview?: string };
  createdAt: string;
}

interface RoomBanRecord {
  userId: string;
  active: boolean;
  reason: string;
  bannedBy: string;
  unbannedBy?: string;
  createdAt: string;
}

export const GroupRoomAdminModal: React.FC<GroupRoomAdminModalProps> = ({ room, currentUser, users, isPlatformAdmin, onClose, addToast }) => {
  const isCreator = room.creatorId === currentUser.uid;
  const isRoomAdmin = isPlatformAdmin || isCreator || Boolean(room.adminIds?.includes(currentUser.uid));
  const isCoAdmin = Boolean(room.coAdminIds?.includes(currentUser.uid));
  const isModerator = isRoomAdmin || isCoAdmin || Boolean(room.staffIds?.includes(currentUser.uid) || room.moderatorIds?.includes(currentUser.uid));
  const [activePanel, setActivePanel] = useState<'overview' | 'members' | 'staff' | 'bans' | 'activity'>('overview');
  const [name, setName] = useState(room.name);
  const [logoDataUrl, setLogoDataUrl] = useState(room.logoDataUrl || '');
  const [topic, setTopic] = useState(room.topic);
  const [category, setCategory] = useState(room.category || 'general');
  const [joinPolicy, setJoinPolicy] = useState<'open' | 'approval'>(room.joinPolicy || 'open');
  const [allowBookSharing, setAllowBookSharing] = useState(room.allowBookSharing !== false);
  const [slowModeSeconds, setSlowModeSeconds] = useState(room.slowModeSeconds || 0);
  const [memberSearch, setMemberSearch] = useState('');
  const [inviteSearch, setInviteSearch] = useState('');
  const [busyKey, setBusyKey] = useState('');
  const [audit, setAudit] = useState<RoomAuditEntry[]>([]);
  const [banRecords, setBanRecords] = useState<RoomBanRecord[]>([]);
  const [membershipDates, setMembershipDates] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isModerator) return;
    return onSnapshot(query(collection(db, 'groupRooms', room.id, 'moderationLog'), orderBy('createdAt', 'desc'), limit(30)), (snap) => {
      setAudit(snap.docs.map((item) => ({
        id: item.id,
        action: String(item.data().action || ''),
        actorId: String(item.data().actorId || ''),
        targetId: String(item.data().targetId || ''),
        reason: String(item.data().reason || ''),
        details: item.data().details || undefined,
        createdAt: toIsoString(item.data().createdAt),
      })));
    }, () => setAudit([]));
  }, [isModerator, room.id]);

  useEffect(() => {
    if (!isModerator) return;
    return onSnapshot(collection(db, 'groupRooms', room.id, 'bans'), (snap) => {
      setBanRecords(snap.docs.map((item) => ({
        userId: String(item.data().userId || item.id),
        active: item.data().active === true,
        reason: String(item.data().reason || ''),
        bannedBy: String(item.data().bannedBy || ''),
        unbannedBy: String(item.data().unbannedBy || ''),
        createdAt: toIsoString(item.data().createdAt),
      })).sort((a, b) => Number(b.active) - Number(a.active)));
    }, () => setBanRecords([]));
  }, [isModerator, room.id]);

  useEffect(() => {
    if (!isModerator) return;
    return onSnapshot(collection(db, 'groupRooms', room.id, 'roomMembers'), (snap) => {
      const dates: Record<string, string> = {};
      snap.docs.forEach((item) => {
        const data = item.data();
        if (data.status === 'active' && data.joinedAt) dates[item.id] = toIsoString(data.joinedAt);
      });
      setMembershipDates(dates);
    }, () => setMembershipDates({}));
  }, [isModerator, room.id]);

  const userMap = useMemo(() => new Map(users.map((user) => [user.uid, user])), [users]);
  const pendingUsers = (room.pendingUserIds || []).map((uid) => userMap.get(uid)).filter(Boolean) as UserProfile[];
  const roomMembers = room.memberIds.map((uid) => userMap.get(uid)).filter(Boolean) as UserProfile[];
  const bannedIds = new Set([...(room.bannedUserIds || []), ...banRecords.filter((ban) => ban.active).map((ban) => ban.userId)]);
  const bannedUsers = [...bannedIds].map((uid) => userMap.get(uid)).filter(Boolean) as UserProfile[];
  const filteredMembers = roomMembers.filter((user) => `${user.displayName} ${user.username}`.toLowerCase().includes(memberSearch.toLowerCase()));
  const inviteCandidates = users.filter((user) => user.uid !== currentUser.uid && !room.memberIds.includes(user.uid) && !room.bannedUserIds?.includes(user.uid) && `${user.displayName} ${user.username}`.toLowerCase().includes(inviteSearch.toLowerCase())).slice(0, 5);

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
    await run('settings.update', { name, logoDataUrl, topic, category, joinPolicy, allowBookSharing, slowModeSeconds: Number(slowModeSeconds) }, 'Room settings saved.');
  };

  const handleLogoSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 220 * 1024) {
      addToast('Room logo must be PNG, JPEG, or WebP under 220 KB.', 'error');
      event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setLogoDataUrl(String(reader.result || ''));
    reader.onerror = () => addToast('Could not read this logo file.', 'error');
    reader.readAsDataURL(file);
  };

  const confirmBan = (user: UserProfile) => {
    const reason = window.prompt(`Why are you banning ${user.displayName} from this room?`);
    if (reason === null) return;
    if (!reason.trim()) {
      addToast('Please provide a reason for the ban.', 'error');
      return;
    }
    if (!window.confirm(`Ban ${user.displayName} from ${room.name}?`)) return;
    void run('member.ban', { uid: user.uid, reason: reason.trim() }, `${user.displayName} was banned from this room.`);
  };

  const confirmKick = (user: UserProfile) => {
    if (window.confirm(`Remove ${user.displayName} from ${room.name}? They can rejoin unless they are separately banned.`)) {
      void run('member.kick', { uid: user.uid }, `${user.displayName} was removed from the room.`);
    }
  };

  const copyRoomLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/rooms?roomId=${encodeURIComponent(room.id)}`);
      addToast('Room link copied.', 'success');
    } catch {
      addToast('Could not copy the room link on this device.', 'error');
    }
  };

  const busy = Boolean(busyKey);
  const selectClass = 'w-full rounded-lg border border-[#DDDDE3] bg-white px-3 py-2 text-xs text-[#202027] outline-none focus:border-[#E43136] dark:border-[#363640] dark:bg-[#18181F] dark:text-white';
  const inputClass = 'w-full rounded-lg border border-[#DDDDE3] bg-white px-3 py-2 text-xs text-[#202027] outline-none focus:border-[#E43136] dark:border-[#363640] dark:bg-[#18181F] dark:text-white';

  return <div className="fixed inset-0 z-[70] grid place-items-center bg-black/55 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={`${room.name} room control center`}>
    <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#E4E4EA] bg-white shadow-2xl dark:border-[#34343E] dark:bg-[#15151A]">
      <header className="flex items-center justify-between gap-3 border-b border-[#E8E8ED] px-4 py-3 dark:border-[#303039] sm:px-5">
        <div className="flex min-w-0 items-center gap-3"><div className="grid h-9 w-9 place-items-center rounded-xl bg-[#E43136]/10 text-[#E43136]"><Settings className="h-4 w-4" /></div><div className="min-w-0"><h2 className="truncate text-sm font-bold text-[#202027] dark:text-white">Room Control Center</h2><p className="truncate text-[11px] text-[#777782]">{room.name}{room.isOfficial ? ' · Redcover Official' : ''}{room.isArchived ? ' · Archived' : ''}</p></div></div>
        <button type="button" onClick={onClose} aria-label="Close room settings" className="rounded-lg p-2 text-[#777782] hover:bg-black/5 dark:hover:bg-white/10"><X className="h-4 w-4" /></button>
      </header>
      {isModerator && <nav aria-label="Room administration pages" className="flex shrink-0 gap-1 overflow-x-auto border-b border-[#E8E8ED] px-3 py-2 dark:border-[#303039] sm:px-5">{([['overview', 'Overview'], ['members', 'Members'], ['staff', 'Staff'], ['bans', 'Bans'], ['activity', 'Activity log']] as const).map(([id, label]) => <button key={id} type="button" onClick={() => setActivePanel(id)} className={`shrink-0 rounded-lg px-3 py-1.5 text-[10px] font-semibold ${activePanel === id ? 'bg-[#E43136] text-white' : 'text-[#777782] hover:bg-[#F4F4F6] dark:hover:bg-[#22222A]'}`}>{label}</button>)}</nav>}
      <div className="flex-1 overflow-y-auto p-4 sm:p-5">
        {activePanel === 'overview' && isRoomAdmin && <form onSubmit={saveSettings} className="space-y-4">
          <div className="flex items-center justify-between gap-2"><div><h3 className="text-xs font-bold text-[#202027] dark:text-white">Room identity</h3><p className="text-[10px] text-[#777782]">Set the room name, topic, and discovery category.</p></div>{room.visibility !== 'private' && <button type="button" onClick={() => void copyRoomLink()} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#DDDDE3] px-2.5 py-2 text-[10px] font-semibold text-[#555560] hover:border-[#E43136] dark:border-[#363640] dark:text-white"><Copy className="h-3.5 w-3.5" />Copy link</button>}</div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-[10px] font-semibold text-[#777782]">Room name<input className={inputClass} maxLength={60} value={name} onChange={(event) => setName(event.target.value)} /></label>
            <label className="space-y-1 text-[10px] font-semibold text-[#777782]">Category<select className={selectClass} value={category} onChange={(event) => setCategory(event.target.value)}>{CATEGORY_OPTIONS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
            <div className="flex items-center gap-3 rounded-xl border border-[#E7E7EC] p-3 dark:border-[#363640] sm:col-span-2"><div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-none bg-[#E43136]/10 text-lg font-bold text-[#E43136]">{logoDataUrl ? <img src={logoDataUrl} alt="Room logo preview" className="h-full w-full object-cover" /> : <ImageIcon className="h-5 w-5" />}</div><div className="min-w-0 flex-1"><p className="text-xs font-semibold text-[#303039] dark:text-white">Room logo</p><p className="mt-0.5 text-[10px] text-[#777782]">PNG, JPEG, or WebP · up to 220 KB. Stored with the room profile.</p><div className="mt-2 flex gap-2"><label className="cursor-pointer rounded-lg border border-[#DDDDE3] px-2.5 py-1.5 text-[10px] font-semibold text-[#555560] dark:border-[#363640] dark:text-white">Choose image<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={handleLogoSelect} /></label>{logoDataUrl && <button type="button" onClick={() => setLogoDataUrl('')} className="rounded-lg px-2.5 py-1.5 text-[10px] font-semibold text-[#E43136]">Remove</button>}</div></div></div>
            <label className="space-y-1 text-[10px] font-semibold text-[#777782] sm:col-span-2">Room topic<textarea className={`${inputClass} min-h-16 resize-y`} maxLength={180} value={topic} onChange={(event) => setTopic(event.target.value)} /></label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-[10px] font-semibold text-[#777782]">Who can join?<select className={selectClass} value={joinPolicy} onChange={(event) => setJoinPolicy(event.target.value as 'open' | 'approval')}><option value="open">Anyone can join</option><option value="approval">Ask an admin first</option></select></label>
            <label className="space-y-1 text-[10px] font-semibold text-[#777782]">Slow mode<select className={selectClass} value={slowModeSeconds} onChange={(event) => setSlowModeSeconds(Number(event.target.value))}>{[[0, 'Off'], [5, '5 seconds'], [10, '10 seconds'], [30, '30 seconds'], [60, '1 minute']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            <label className="flex min-h-10 items-center gap-2 rounded-lg border border-[#E6E6EB] px-3 text-xs text-[#4D4D57] dark:border-[#363640] dark:text-white"><input type="checkbox" checked={allowBookSharing} onChange={(event) => setAllowBookSharing(event.target.checked)} className="accent-[#E43136]" /> Allow sharing published books</label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#ECECF0] pt-3 dark:border-[#303039]">
            {room.isArchived ? <button type="button" disabled={busy} onClick={() => window.confirm(`Restore ${room.name} to room discovery?`) && void run('room.restore', {}, 'Room restored.')} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 dark:text-emerald-300 dark:hover:bg-emerald-950/20"><Check className="h-3.5 w-3.5" />Restore room</button> : <button type="button" disabled={busy} onClick={() => window.confirm(`Archive ${room.name}? Readers will no longer be able to find or join it.`) && void run('room.archive', {}, 'Room archived.')} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[11px] font-semibold text-[#9A3940] hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-950/20"><Archive className="h-3.5 w-3.5" />Archive room</button>}
            <button type="submit" disabled={busy || !name.trim()} className="inline-flex items-center gap-1.5 rounded-lg bg-[#E43136] px-3 py-2 text-[11px] font-semibold text-white disabled:opacity-50">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}Save settings</button>
          </div>
        </form>}

        {activePanel === 'members' && isModerator && <div className="mt-1 grid gap-4 lg:grid-cols-2">
          {(isRoomAdmin || isCoAdmin) && <section className="space-y-2 lg:col-span-2"><div><h3 className="text-xs font-bold text-[#202027] dark:text-white">Invite readers</h3><p className="text-[10px] text-[#777782]">Direct invites add them to the room. Private rooms stay hidden from discovery.</p></div><input className={inputClass} value={inviteSearch} onChange={(event) => setInviteSearch(event.target.value)} placeholder="Find a Red Bowl reader to invite" />{inviteSearch.trim() && <div className="grid gap-1 sm:grid-cols-2">{inviteCandidates.map((user) => <div key={user.uid} className="flex items-center gap-2 rounded-xl border border-[#E7E7EC] p-2 dark:border-[#363640]"><UserAvatar photoURL={user.photoURL} name={user.displayName} size="sm" /><span className="min-w-0 flex-1 truncate text-[11px] font-semibold">{user.displayName} <span className="font-normal text-[#858590]">@{user.username}</span></span><button type="button" disabled={busy} onClick={() => void run('member.add', { uid: user.uid }, `${user.displayName} added to the room.`)} className="rounded-lg bg-[#E43136] px-2.5 py-1.5 text-[10px] font-semibold text-white disabled:opacity-50">Add</button></div>)}{!inviteCandidates.length && <p className="text-[10px] text-[#858590]">No eligible reader found.</p>}</div>}</section>}
          <section className="space-y-2 lg:col-span-2">
            <div className="flex items-center justify-between"><div><h3 className="text-xs font-bold text-[#202027] dark:text-white">Join requests</h3><p className="text-[10px] text-[#777782]">Approve readers waiting to enter.</p></div><span className="rounded-full bg-[#E43136]/10 px-2 py-1 text-[10px] font-bold text-[#E43136]">{pendingUsers.length}</span></div>
            {pendingUsers.length ? pendingUsers.map((user) => <div key={user.uid} className="flex items-center gap-2 rounded-xl border border-[#E7E7EC] p-2 dark:border-[#363640]"><UserAvatar photoURL={user.photoURL} name={user.displayName} size="sm" /><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-[#303039] dark:text-white">{user.displayName}</p><p className="truncate text-[10px] text-[#888892]">@{user.username}</p></div><button disabled={busy} onClick={() => void run('join.approve', { uid: user.uid }, `Approved ${user.displayName}.`)} className="rounded-lg bg-emerald-600 px-2 py-1.5 text-[10px] font-semibold text-white disabled:opacity-50">Approve</button><button disabled={busy} onClick={() => void run('join.reject', { uid: user.uid }, `Declined ${user.displayName}'s request.`)} className="rounded-lg px-2 py-1.5 text-[10px] font-semibold text-[#777782] disabled:opacity-50">Decline</button></div>) : <p className="rounded-xl bg-[#F8F8FA] p-3 text-[11px] text-[#858590] dark:bg-[#1B1B22]">No one is waiting to join.</p>}
          </section>
          <section className="space-y-2">
            <div><h3 className="text-xs font-bold text-[#202027] dark:text-white">Room members</h3><p className="text-[10px] text-[#777782]">Assign helpers or manage access.</p></div>
            <input className={inputClass} value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} placeholder="Filter room members" />
            <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
              {filteredMembers.map((user) => {
                const admin = user.uid === room.creatorId || room.adminIds?.includes(user.uid);
                const mod = room.moderatorIds?.includes(user.uid);
                const canEditRoles = isRoomAdmin && user.uid !== room.creatorId && user.uid !== currentUser.uid;
                const canModerateMember = isModerator && user.uid !== room.creatorId && user.uid !== currentUser.uid && !room.adminIds?.includes(user.uid) && (isRoomAdmin || (!room.coAdminIds?.includes(user.uid) && !room.staffIds?.includes(user.uid) && !room.moderatorIds?.includes(user.uid)));
                return <div key={user.uid} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-[#F7F7F9] dark:hover:bg-[#1E1E25]"><UserAvatar photoURL={user.photoURL} name={user.displayName} size="sm" /><span className="min-w-0 flex-1 truncate text-[11px] font-medium text-[#303039] dark:text-white">{user.displayName}<span className="mt-0.5 block text-[9px] font-normal text-[#858590]">{membershipDates[user.uid] ? `Joined ${new Date(membershipDates[user.uid]).toLocaleString()}` : user.uid === room.creatorId ? 'Owner since room creation' : 'Historical join date unavailable'}</span></span>{admin ? <span className="inline-flex items-center gap-1 text-[9px] text-amber-600"><Crown className="h-3 w-3" />Admin</span> : mod ? <span className="inline-flex items-center gap-1 text-[9px] text-blue-600"><Shield className="h-3 w-3" />Mod</span> : null}
                  {(canEditRoles || canModerateMember) && <div className="flex gap-1">{isCreator && canEditRoles && <button title={admin ? 'Remove admin' : 'Make admin'} disabled={busy} onClick={() => void run(admin ? 'admin.remove' : 'admin.add', { uid: user.uid })} className="rounded p-1 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/20"><Crown className="h-3.5 w-3.5" /></button>}{canModerateMember && <><button title="Remove from room" disabled={busy} onClick={() => confirmKick(user)} className="rounded p-1 text-orange-600 hover:bg-orange-50 dark:hover:bg-orange-950/20">Kick</button><button title="Ban from room" disabled={busy} onClick={() => confirmBan(user)} className="rounded p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20"><Ban className="h-3.5 w-3.5" /></button></>}</div>}
                </div>;
              })}
              {!filteredMembers.length && <p className="p-2 text-[10px] text-[#858590]">No matching members.</p>}
            </div>
          </section>
          {!!bannedUsers.length && <section className="space-y-2 lg:col-span-2"><h3 className="text-xs font-bold text-[#202027] dark:text-white">Room bans <span className="text-[#888892]">({bannedUsers.length})</span></h3><div className="flex flex-wrap gap-2">{bannedUsers.map((user) => <div key={user.uid} className="flex items-center gap-2 rounded-xl border border-red-200 px-2 py-1.5 dark:border-red-900/40"><span className="text-[11px] text-[#44444D] dark:text-white">{user.displayName}</span><button disabled={busy} onClick={() => void run('member.unban', { uid: user.uid }, `${user.displayName} can join again.`)} className="text-[10px] font-semibold text-[#E43136]">Unban</button></div>)}</div></section>}
        </div>}
        {activePanel === 'staff' && isModerator && <section className="space-y-3">
          <div><h3 className="text-sm font-bold text-[#202027] dark:text-white">Staff and role assignments</h3><p className="mt-1 text-[11px] text-[#777782]">Owner appoints admins. Admins and co-admins manage staff and moderators under role limits.</p></div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{[
            ['Owner', [room.creatorId]], ['Admins', room.adminIds || []], ['Co-admins', room.coAdminIds || []], ['Staff', room.staffIds || []], ['Moderators', room.moderatorIds || []],
          ].map(([label, ids]) => <div key={String(label)} className="rounded-xl border border-[#E7E7EC] p-3 dark:border-[#363640]"><h4 className="mb-2 text-[10px] font-bold uppercase tracking-wide text-[#777782]">{String(label)} · {(ids as string[]).length}</h4><div className="space-y-1">{(ids as string[]).map((uid) => <div key={uid} className="flex items-center gap-2"><UserAvatar photoURL={userMap.get(uid)?.photoURL} name={userMap.get(uid)?.displayName || uid} size="sm" /><span className="min-w-0 flex-1 truncate text-[11px] text-[#33333D] dark:text-white">{userMap.get(uid)?.displayName || uid}</span></div>)}</div></div>)}
          </div>
          <div className="rounded-xl border border-[#E7E7EC] p-3 dark:border-[#363640]"><h4 className="mb-2 text-xs font-semibold text-[#33333D] dark:text-white">Promote or remove a role</h4><p className="mb-3 text-[10px] text-[#777782]">Only joined room members can be assigned staff roles.</p><div className="max-h-72 space-y-1 overflow-y-auto">{roomMembers.map((user) => {
            const targetId = user.uid;
            const isOwner = targetId === room.creatorId;
            const isAdmin = room.adminIds?.includes(targetId) || false;
            const isCo = room.coAdminIds?.includes(targetId) || false;
            const isStaffMember = room.staffIds?.includes(targetId) || false;
            const isMod = room.moderatorIds?.includes(targetId) || false;
            const canEdit = targetId !== currentUser.uid && !isOwner && (!(!isRoomAdmin && (isAdmin || isCo)));
            return <div key={targetId} className="flex flex-wrap items-center gap-2 rounded-lg bg-[#F8F8FA] px-2 py-2 dark:bg-[#1B1B22]"><UserAvatar photoURL={user.photoURL} name={user.displayName} size="sm" /><span className="min-w-0 flex-1 truncate text-[11px] font-medium text-[#303039] dark:text-white">{user.displayName}</span><span className="text-[9px] text-[#858590]">{isOwner ? 'Owner' : isAdmin ? 'Admin' : isCo ? 'Co-admin' : isStaffMember ? 'Staff' : isMod ? 'Moderator' : 'Member'}</span>{canEdit && <div className="flex flex-wrap gap-1">{isCreator && <button type="button" disabled={busy} onClick={() => void run(isAdmin ? 'admin.remove' : 'admin.add', { uid: targetId })} className="rounded-md border px-2 py-1 text-[9px] font-semibold text-amber-700 dark:border-[#48413A] dark:text-amber-300">{isAdmin ? 'Remove admin' : 'Make admin'}</button>}{isRoomAdmin && !isAdmin && <button type="button" disabled={busy} onClick={() => void run(isCo ? 'coadmin.remove' : 'coadmin.add', { uid: targetId })} className="rounded-md border px-2 py-1 text-[9px] font-semibold text-purple-700 dark:border-[#48413A] dark:text-purple-300">{isCo ? 'Remove co-admin' : 'Make co-admin'}</button>}{(isRoomAdmin || isCoAdmin) && !isAdmin && !isCo && (isStaffMember ? <button type="button" disabled={busy} onClick={() => void run('staff.remove', { uid: targetId })} className="rounded-md border px-2 py-1 text-[9px] font-semibold text-sky-700 dark:border-[#48413A] dark:text-sky-300">Remove staff</button> : isMod ? <button type="button" disabled={busy} onClick={() => void run('moderator.remove', { uid: targetId })} className="rounded-md border px-2 py-1 text-[9px] font-semibold text-blue-700 dark:border-[#48413A] dark:text-blue-300">Remove mod</button> : <><button type="button" disabled={busy} onClick={() => void run('staff.add', { uid: targetId })} className="rounded-md border px-2 py-1 text-[9px] font-semibold text-sky-700 dark:border-[#48413A] dark:text-sky-300">Add staff</button><button type="button" disabled={busy} onClick={() => void run('moderator.add', { uid: targetId })} className="rounded-md border px-2 py-1 text-[9px] font-semibold text-blue-700 dark:border-[#48413A] dark:text-blue-300">Make mod</button></>)}</div>}{(isRoomAdmin || isCoAdmin) && canEdit && !isAdmin && !isCo && <button type="button" disabled={busy} onClick={() => confirmBan(user)} className="rounded-md border border-red-200 px-2 py-1 text-[9px] font-semibold text-red-700 dark:border-red-900/50 dark:text-red-300">Ban</button>}</div>;
          })}</div></div>
        </section>}
        {activePanel === 'bans' && isModerator && <section className="space-y-3"><div><h3 className="text-sm font-bold text-[#202027] dark:text-white">Room bans</h3><p className="mt-1 text-[11px] text-[#777782]">Active bans and the reason/staff record for each decision.</p></div>{banRecords.length ? <div className="overflow-x-auto rounded-xl border border-[#E7E7EC] dark:border-[#363640]"><table className="w-full min-w-[620px] text-left text-[10px]"><thead className="bg-[#F8F8FA] text-[#777782] dark:bg-[#1B1B22]"><tr><th className="p-2.5">Reader</th><th className="p-2.5">Status</th><th className="p-2.5">Reason</th><th className="p-2.5">Action by</th><th className="p-2.5">When</th><th className="p-2.5"></th></tr></thead><tbody>{banRecords.map((ban) => <tr key={ban.userId} className="border-t border-[#ECECF0] dark:border-[#303039]"><td className="p-2.5 font-semibold text-[#33333D] dark:text-white">{userMap.get(ban.userId)?.displayName || ban.userId}</td><td className="p-2.5">{ban.active ? 'Active' : 'Lifted'}</td><td className="max-w-64 p-2.5 text-[#666671] dark:text-[#B6B6C0]">{ban.reason || '—'}</td><td className="p-2.5">{userMap.get(ban.active ? ban.bannedBy : ban.unbannedBy || ban.bannedBy)?.displayName || 'Room staff'}</td><td className="p-2.5">{ban.createdAt ? new Date(ban.createdAt).toLocaleString() : '—'}</td><td className="p-2.5">{ban.active && <button type="button" disabled={busy} onClick={() => void run('member.unban', { uid: ban.userId }, 'Ban lifted.')} className="font-semibold text-[#E43136]">Unban</button>}</td></tr>)}</tbody></table></div> : <p className="rounded-xl bg-[#F8F8FA] p-4 text-xs text-[#777782] dark:bg-[#1B1B22]">No ban history recorded in this room yet.</p>}</section>}
        {activePanel === 'activity' && isModerator && <section className="space-y-3"><div><h3 className="text-sm font-bold text-[#202027] dark:text-white">Complete room activity</h3><p className="mt-1 text-[11px] text-[#777782]">Message removals, pins, membership decisions and staff changes.</p></div>{audit.length ? <div className="space-y-2">{audit.map((entry) => <article key={entry.id} className="rounded-xl border border-[#E7E7EC] p-3 dark:border-[#363640]"><div className="flex flex-wrap items-start justify-between gap-2"><p className="text-xs font-semibold capitalize text-[#303039] dark:text-white">{entry.action.replaceAll('.', ' ')}</p><time className="text-[10px] text-[#858590]">{entry.createdAt ? new Date(entry.createdAt).toLocaleString() : ''}</time></div><p className="mt-1 text-[10px] text-[#666671] dark:text-[#B6B6C0]">By {userMap.get(entry.actorId)?.displayName || 'Room staff'}{entry.targetId ? ` · For ${userMap.get(entry.targetId)?.displayName || entry.targetId}` : ''}{entry.details?.role ? ` · Role: ${entry.details.role}` : ''}{entry.details?.senderId ? ` · Message author: ${userMap.get(entry.details.senderId)?.displayName || entry.details.senderId}` : ''}</p>{entry.reason && <p className="mt-1 text-[10px] text-[#777782]">Reason: {entry.reason}</p>}{entry.details?.messagePreview && <blockquote className="mt-2 rounded-lg bg-[#F8F8FA] px-2.5 py-2 text-[10px] text-[#666671] dark:bg-[#1B1B22] dark:text-[#B6B6C0]">{entry.details.messagePreview}</blockquote>}</article>)}</div> : <p className="rounded-xl bg-[#F8F8FA] p-4 text-xs text-[#777782] dark:bg-[#1B1B22]">No activity has been recorded yet.</p>}</section>}
        {!isModerator && <div className="mt-5 rounded-xl bg-[#F7F7F9] p-3 text-[11px] text-[#777782] dark:bg-[#1B1B22]">Only room admins and moderators can see private member controls and moderation history.</div>}
      </div>
    </div>
  </div>;
};
