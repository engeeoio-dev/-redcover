import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Plus,
  Radio,
  Trash2,
  X,
  Check,
  Users,
  ArrowRight,
} from 'lucide-react';
import { Friendship, ReadingInvitation, ReadingSession, UserProfile } from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';
import {
  acceptReadingInvitation,
  createCoReadingServer,
  declineReadingInvitation,
  deleteCoReadingServer,
} from '../../services/firebase/readingSessionService';

interface CoReadingServersPanelProps {
  currentUser: UserProfile;
  users: UserProfile[];
  friendships: Friendship[];
  sessions: ReadingSession[];
  invitations: ReadingInvitation[];
  addToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const CoReadingServersPanel: React.FC<CoReadingServersPanelProps> = ({
  currentUser,
  users,
  friendships,
  sessions,
  invitations,
  addToast,
}) => {
  const navigate = useNavigate();
  const [showCreate, setShowCreate] = useState(false);
  const [serverName, setServerName] = useState('');
  const [selectedFriendUid, setSelectedFriendUid] = useState('');
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState('');

  const myServers = useMemo(
    () =>
      sessions
        .filter((s) => s.status !== 'ended')
        .sort((a, b) => Date.parse(b.updatedAt || '') - Date.parse(a.updatedAt || '')),
    [sessions]
  );

  const pendingInvites = useMemo(
    () =>
      invitations.filter(
        (inv) => inv.inviteeId === currentUser.uid && inv.status === 'pending'
      ),
    [invitations, currentUser.uid]
  );

  const friendsList = useMemo(() => {
    const friendIds = new Set<string>();
    friendships.forEach((f) => {
      if (f.status !== 'accepted') return;
      if (f.requesterId === currentUser.uid) friendIds.add(f.receiverId);
      else if (f.receiverId === currentUser.uid) friendIds.add(f.requesterId);
    });
    const accepted = users.filter((u) => friendIds.has(u.uid));
    if (accepted.length > 0) return accepted;
    return users.filter((u) => u.uid !== currentUser.uid).slice(0, 30);
  }, [friendships, users, currentUser.uid]);

  const handleCreateServer = async (e: React.FormEvent) => {
    e.preventDefault();
    const invitee = users.find((u) => u.uid === selectedFriendUid);
    if (!invitee) {
      addToast('Please select a friend to invite.', 'error');
      return;
    }
    setCreating(true);
    try {
      const name = serverName.trim() || `${currentUser.displayName}'s Room`;
      const { sessionId } = await createCoReadingServer(name, currentUser, invitee);
      setShowCreate(false);
      setServerName('');
      setSelectedFriendUid('');
      addToast(`Server created & invite sent to ${invitee.displayName}!`, 'success');
      navigate(`/co-reading/${sessionId}`);
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Could not create server.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleAcceptInvite = async (inv: ReadingInvitation) => {
    setBusyId(inv.id);
    try {
      await acceptReadingInvitation(inv.id, inv.sessionId, currentUser);
      addToast('Joined co-reading server!', 'success');
      navigate(`/co-reading/${inv.sessionId}`);
    } catch {
      addToast('Could not accept invite.', 'error');
    } finally {
      setBusyId('');
    }
  };

  const handleDeclineInvite = async (inv: ReadingInvitation) => {
    setBusyId(inv.id);
    try {
      await declineReadingInvitation(inv.id);
      addToast('Invite declined.', 'info');
    } catch {
      addToast('Could not decline invite.', 'error');
    } finally {
      setBusyId('');
    }
  };

  const handleDeleteServer = async (session: ReadingSession) => {
    if (!window.confirm('Delete this server? All live chats inside it will also be deleted.')) {
      return;
    }
    setBusyId(session.id);
    try {
      await deleteCoReadingServer(session.id);
      addToast('Server and its chats deleted.', 'info');
    } catch {
      addToast('Could not delete server.', 'error');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
      <div className="mx-auto max-w-2xl space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#202020] dark:text-[#F4F4F6]">
              Co-Reading Servers
            </h2>
            <p className="text-xs text-[#6E6E77] dark:text-[#9E9EA8]">
              Create a server, invite a friend, then drop any RedCode in chat to read live.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#E43136] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C9272D] cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Create Server
          </button>
        </div>

        {/* Pending Invitations */}
        {pendingInvites.length > 0 && (
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6E6E77] dark:text-[#9E9EA8]">
              Pending Invites ({pendingInvites.length})
            </h3>
            <div className="space-y-2">
              {pendingInvites.map((inv) => (
                <div
                  key={inv.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[#E43136]/30 bg-[#E43136]/5 p-3.5 dark:bg-[#E43136]/10"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar photoURL={inv.inviterAvatar} name={inv.inviterName} size="md" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#202020] dark:text-white">
                        {inv.bookTitle || `${inv.inviterName}'s Server`}
                      </p>
                      <p className="truncate text-xs text-[#6E6E77] dark:text-[#C4C4CE]">
                        Invited by {inv.inviterName}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === inv.id}
                      onClick={() => void handleAcceptInvite(inv)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Join
                    </button>
                    <button
                      type="button"
                      disabled={busyId === inv.id}
                      onClick={() => void handleDeclineInvite(inv)}
                      className="rounded-lg border border-[#DDDDE3] dark:border-[#333340] px-2.5 py-1.5 text-xs font-medium text-[#6E6E77] dark:text-[#C4C4CE] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Active / Waiting Servers */}
        <section className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6E6E77] dark:text-[#9E9EA8]">
            Your Servers ({myServers.length})
          </h3>
          {myServers.length > 0 ? (
            <div className="space-y-2.5">
              {myServers.map((s) => {
                const isHost = s.hostId === currentUser.uid;
                const partnerName = isHost ? s.participantName : s.hostName;
                const partnerAvatar = isHost ? s.participantAvatar : s.hostAvatar;
                const hasBook = Boolean(s.bookId);

                return (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-[#DDDDE3] bg-white p-3.5 dark:border-[#2C2C35] dark:bg-[#16161A]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {s.bookCover ? (
                        <img
                          src={s.bookCover}
                          alt={s.bookTitle}
                          className="h-12 w-9 shrink-0 rounded-md object-cover border border-white/10"
                        />
                      ) : (
                        <div className="flex h-12 w-9 shrink-0 items-center justify-center rounded-md bg-[#E43136]/15 text-[#E43136]">
                          <BookOpen className="h-4 w-4" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-[#202020] dark:text-white">
                            {s.bookTitle || 'Co-Reading Server'}
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${
                              s.status === 'active'
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            <Radio className="h-2.5 w-2.5" />
                            {s.status === 'active' ? 'Live' : 'Waiting'}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#6E6E77] dark:text-[#9E9EA8]">
                          <UserAvatar photoURL={partnerAvatar} name={partnerName} size="xs" />
                          <span className="truncate">
                            with {partnerName || 'Partner'} · {hasBook ? `Page ${s.currentPage}` : 'Drop RedCode in chat'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => navigate(`/co-reading/${s.id}`)}
                        className="inline-flex items-center gap-1 rounded-xl bg-[#E43136] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#C9272D] cursor-pointer"
                      >
                        Open
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                      {isHost && (
                        <button
                          type="button"
                          disabled={busyId === s.id}
                          onClick={() => void handleDeleteServer(s)}
                          title="Delete server & chats"
                          className="rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] p-1.5 text-[#777780] hover:border-red-500 hover:text-red-500 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-[#DDDDE3] dark:border-[#2C2C35] bg-white/50 dark:bg-[#16161A]/60 px-6 py-12 text-center">
              <Users className="mx-auto mb-2.5 h-8 w-8 text-[#E43136]" />
              <p className="text-sm font-semibold text-[#202020] dark:text-white">
                No Co-Reading Servers Yet
              </p>
              <p className="mt-1 text-xs text-[#6E6E77] dark:text-[#9E9EA8]">
                Create a server, invite a friend, and drop any book’s RedCode in chat to read together live.
              </p>
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#E43136] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C9272D] cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Create First Server
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Create Server Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <form
            onSubmit={(e) => void handleCreateServer(e)}
            className="w-full max-w-md space-y-4 rounded-2xl border border-[#DDDDE3] bg-white p-5 shadow-2xl dark:border-[#2C2C35] dark:bg-[#16161A]"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#202020] dark:text-white">
                Create Co-Reading Server
              </h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-lg p-1 text-[#777780] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#4E4E59] dark:text-[#C4C4CE]">
                Server Name
              </label>
              <input
                type="text"
                value={serverName}
                onChange={(e) => setServerName(e.target.value)}
                placeholder={`${currentUser.displayName}'s Reading Room`}
                maxLength={80}
                className="w-full rounded-xl border border-[#DDDDE3] bg-[#F8F8FA] px-3 py-2 text-xs text-[#202020] focus:border-[#E43136] focus:outline-none dark:border-[#2C2C35] dark:bg-[#1C1C23] dark:text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#4E4E59] dark:text-[#C4C4CE]">
                Invite a Friend
              </label>
              {friendsList.length > 0 ? (
                <div className="max-h-52 space-y-1 overflow-y-auto pr-1">
                  {friendsList.map((u) => {
                    const active = selectedFriendUid === u.uid;
                    return (
                      <button
                        key={u.uid}
                        type="button"
                        onClick={() => setSelectedFriendUid(u.uid)}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-[#E43136] bg-[#E43136]/10'
                            : 'border-[#DDDDE3] dark:border-[#2C2C35] hover:border-[#E43136]/50'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <UserAvatar photoURL={u.photoURL} name={u.displayName} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[#202020] dark:text-white">
                              {u.displayName}
                            </p>
                            <p className="truncate text-[10px] text-[#777780]">@{u.username}</p>
                          </div>
                        </div>
                        {active && <Check className="h-4 w-4 shrink-0 text-[#E43136]" />}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="rounded-xl border border-dashed border-[#DDDDE3] dark:border-[#2C2C35] p-3 text-xs text-[#777780]">
                  Add a friend first to invite them to a co-reading server.
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={creating || !selectedFriendUid}
              className="w-full rounded-xl bg-[#E43136] py-2.5 text-xs font-semibold text-white hover:bg-[#C9272D] disabled:opacity-50 cursor-pointer"
            >
              {creating ? 'Creating Server...' : 'Create & Send Invite'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
