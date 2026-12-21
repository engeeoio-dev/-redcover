import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  Check,
  Copy,
  Crown,
  Loader2,
  MessageSquare,
  Plus,
  Radio,
  RefreshCw,
  Send,
  Settings,
  Shield,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../../services/firebase/firebaseConfig';
import { subscribeUserPresence, UserPresenceState } from '../../services/firebase/presenceService';
import { useRedcover } from '../../contexts/RedcoverContext';
import {
  Chapter,
  TogetherServer,
  TogetherServerCapacity,
  TogetherServerInvite,
  TogetherServerMessage,
  TogetherServerProfile,
  UserProfile,
} from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';
import { PdfCanvasReader } from '../reader/PdfCanvasReader';
import { toIsoString } from '../../services/firebase/storageService';
import {
  addMemberByTogetherKey,
  cancelTogetherServerInvite,
  createTogetherServer,
  ensureTogetherServerProfile,
  leaveTogetherServer,
  promoteTogetherServerCoAdmin,
  removeTogetherServerMember,
  respondToTogetherServerInvite,
  rotateTogetherServerKey,
  sendTogetherServerMessage,
  setTogetherServerAddApproval,
  setTogetherServerBook,
  setTogetherServerReaderPresence,
  subscribeServerInvites,
  subscribeTogetherServerInvites,
  subscribeTogetherServerMessages,
  subscribeTogetherServerProfile,
  subscribeTogetherServers,
  resolveTogetherServerKey,
  updateTogetherServerReadingPosition,
  updateTogetherServerSettings,
} from '../../services/firebase/togetherServerService';
import { detectRedCodeInText, findBookByRedCode } from '../../services/firebase/redCodeService';

const CAPACITIES: TogetherServerCapacity[] = [2, 4, 10];
const KEY_CANDIDATE_PATTERN = /^RC-[A-Z0-9_-]*$/i;

function getActionErrorMessage(error: unknown, fallback: string): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'permission-denied'
  ) {
    return `Firebase permission denied this request. Check your verified account and Together Server permissions.`;
  }
  return error instanceof Error ? error.message : fallback;
}

interface TogetherServersViewProps {
  currentUser: UserProfile;
}

export const TogetherServersView: React.FC<TogetherServersViewProps> = ({ currentUser }) => {
  const { users, books, sendFriendRequest, addToast } = useRedcover();
  const [searchParams, setSearchParams] = useSearchParams();
  const [servers, setServers] = useState<TogetherServer[]>([]);
  const [profile, setProfile] = useState<TogetherServerProfile | null>(null);
  const [incomingInvites, setIncomingInvites] = useState<TogetherServerInvite[]>([]);
  const [outgoingInvites, setOutgoingInvites] = useState<TogetherServerInvite[]>([]);
  const [messages, setMessages] = useState<TogetherServerMessage[]>([]);
  const [selectedServerId, setSelectedServerId] = useState(searchParams.get('serverId') || '');
  const [membersOpen, setMembersOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [serverName, setServerName] = useState('');
  const [serverCapacity, setServerCapacity] = useState<TogetherServerCapacity>(2);
  const [settingsName, setSettingsName] = useState('');
  const [settingsCapacity, setSettingsCapacity] = useState<TogetherServerCapacity>(2);
  const [settingsRemotePolicy, setSettingsRemotePolicy] =
    useState<TogetherServer['remotePolicy']>('admins');
  const [settingsRemoteHolder, setSettingsRemoteHolder] = useState('');
  const [messageText, setMessageText] = useState('');
  const [keyPreview, setKeyPreview] = useState<{
    key: string;
    userId?: string;
    user?: Pick<UserProfile, 'uid' | 'username' | 'displayName' | 'photoURL'>;
    requiresApprovalForAdds?: boolean;
    loading: boolean;
    error?: string;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [busyAction, setBusyAction] = useState('');
  const [copied, setCopied] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState<Record<string, boolean>>({});
  const [showReader, setShowReader] = useState(true);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [chaptersError, setChaptersError] = useState(false);
  const messageEndRef = useRef<HTMLDivElement>(null);
  const messageInputRef = useRef<HTMLTextAreaElement>(null);

  const sortedServers = useMemo(
    () => [...servers].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    [servers]
  );
  const serverMemberIds = useMemo(
    () => [...new Set(servers.flatMap((item) => item.memberIds))],
    [servers]
  );
  const serverMemberSignature = serverMemberIds.join('|');
  const server = sortedServers.find((item) => item.id === selectedServerId) || null;
  const isOwner = server?.ownerId === currentUser.uid;
  const isCoAdmin = Boolean(server?.coAdminIds.includes(currentUser.uid));
  const canManage = Boolean(isOwner || isCoAdmin);
  const canControlRemote = Boolean(
    server &&
    (isOwner ||
      isCoAdmin ||
      server.remotePolicy === 'all' ||
      (server.remotePolicy === 'assigned' && server.remoteHolderId === currentUser.uid))
  );
  const members = useMemo(
    () => (server?.memberIds || []).map((uid) => users.find((user) => user.uid === uid)).filter(Boolean) as UserProfile[],
    [server?.memberIds, users]
  );
  const activeBook = books.find((book) => book.id === server?.currentBookId);
  const pendingIncomingInvites = incomingInvites.filter((invite) => invite.status === 'pending');
  const pendingOutgoingInvites = outgoingInvites.filter((invite) => invite.status === 'pending');
  const activeReaderCount = server
    ? server.activeReaderIds.filter((uid) => onlineUsers[uid]).length
    : 0;
  const onlineCount = server
    ? server.memberIds.filter((uid) => onlineUsers[uid]).length
    : 0;
  const inviteUrl = profile?.inviteKey
    ? profile.inviteKey
    : '';
  const lastKeyRotation = Date.parse(profile?.lastKeyRotatedAt || '');
  const nextKeyRotationAt = lastKeyRotation + 14 * 24 * 60 * 60 * 1000;
  const canRotateKey = !Number.isFinite(lastKeyRotation) || Date.now() >= nextKeyRotationAt;
  const keyInput = messageText.trim();
  const keyMatch = KEY_CANDIDATE_PATTERN.test(keyInput) ? keyInput.toUpperCase() : '';
  const keyPreviewUser = keyPreview?.userId
    ? keyPreview.user || users.find((user) => user.uid === keyPreview.userId)
    : undefined;
  const redCode = !keyMatch && /^(?:[a-z]{6}|\d{6})$/i.test(keyInput)
    ? detectRedCodeInText(keyInput)
    : null;
  const bookPreview = redCode ? findBookByRedCode(redCode, books) : undefined;
  const serverFull = Boolean(server && server.memberIds.length >= server.capacity);
  const mentionMatch = messageText.match(/(?:^|\s)@([a-zA-Z0-9_.-]*)$/);
  const mentionQuery = mentionMatch?.[1] ?? null;
  const mentionSuggestions = mentionQuery === null
    ? []
    : members
        .filter((member) => member.uid !== currentUser.uid && member.username)
        .filter((member) => member.username.toLowerCase().includes(mentionQuery.toLowerCase())
          || member.displayName.toLowerCase().includes(mentionQuery.toLowerCase()))
        .slice(0, 6);

  useEffect(() => {
    if (!keyMatch) {
      setKeyPreview(null);
      return;
    }
    let cancelled = false;
    setKeyPreview({ key: keyMatch, loading: true });
    const timeout = window.setTimeout(() => {
      void resolveTogetherServerKey(keyMatch)
        .then(({ userId, requiresApprovalForAdds, user }) => {
          if (!cancelled) setKeyPreview({ key: keyMatch, userId, user, requiresApprovalForAdds, loading: false });
        })
        .catch((error) => {
          if (!cancelled) {
            setKeyPreview({
              key: keyMatch,
              loading: false,
              error: getActionErrorMessage(error, 'Could not look up this key.'),
            });
          }
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [keyMatch]);

  useEffect(() => {
    const unsubscribe = subscribeTogetherServers(currentUser.uid, (nextServers) => {
      setServers(nextServers);
      setIsLoading(false);
    });
    const unsubscribeProfile = subscribeTogetherServerProfile(currentUser.uid, setProfile);
    const unsubscribeInvites = subscribeTogetherServerInvites(currentUser.uid, setIncomingInvites);
    void ensureTogetherServerProfile(currentUser.uid, currentUser.username).catch((error) => {
      console.error('Could not prepare Together Server profile:', error);
      addToast(error instanceof Error ? error.message : 'Could not load your server key.', 'error');
    });
    return () => {
      unsubscribe();
      unsubscribeProfile();
      unsubscribeInvites();
    };
  }, [currentUser.uid, addToast]);

  useEffect(() => {
    const requestedServerId = searchParams.get('serverId');
    if (requestedServerId && servers.some((item) => item.id === requestedServerId)) {
      setSelectedServerId(requestedServerId);
    }
  }, [searchParams, servers, selectedServerId, sortedServers]);

  useEffect(() => {
    if (!server) {
      setMessages([]);
      setOutgoingInvites([]);
      return;
    }
    const unsubscribeMessages = subscribeTogetherServerMessages(server.id, setMessages);
    const unsubscribeInvites = canManage
      ? subscribeServerInvites(server.id, setOutgoingInvites)
      : () => setOutgoingInvites([]);
    return () => {
      unsubscribeMessages();
      unsubscribeInvites();
    };
  }, [server?.id, canManage]);

  useEffect(() => {
    if (!server) return;
    setSettingsName(server.name);
    setSettingsCapacity(server.capacity);
    setSettingsRemotePolicy(server.remotePolicy);
    setSettingsRemoteHolder(server.remoteHolderId || '');
  }, [server?.id, server?.name, server?.capacity, server?.remotePolicy, server?.remoteHolderId]);

  useEffect(() => {
    setOnlineUsers({});
    const unsubscribers = serverMemberIds.map((uid) =>
      subscribeUserPresence(uid, (presence: UserPresenceState) => {
        setOnlineUsers((previous) => ({ ...previous, [uid]: presence.state === 'online' }));
      })
    );
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [serverMemberSignature]);

  useEffect(() => {
    if (!server?.currentBookId) {
      setChapters([]);
      setChaptersError(false);
      return;
    }
    setChaptersError(false);
    const unsubscribe = onSnapshot(
      collection(db, 'books', server.currentBookId, 'chapters'),
      (snapshot) => {
        const nextChapters = snapshot.docs
          .map((chapterDoc) => ({
            id: chapterDoc.id,
            bookId: server.currentBookId!,
            authorId: String(chapterDoc.data().authorId || ''),
            bookStatus: (chapterDoc.data().bookStatus || 'published') as Chapter['bookStatus'],
            chapterNumber: Number(chapterDoc.data().chapterNumber || chapterDoc.data().order || 1),
            title: String(chapterDoc.data().title || 'Chapter'),
            content: String(chapterDoc.data().content || ''),
            createdAt: toIsoString(chapterDoc.data().createdAt),
            updatedAt: toIsoString(chapterDoc.data().updatedAt || chapterDoc.data().createdAt),
          }))
          .sort((a, b) => a.chapterNumber - b.chapterNumber);
        setChapters(nextChapters);
      },
      (error) => {
        console.error('Together Server book subscription failed:', error);
        setChaptersError(true);
        setChapters([]);
      }
    );
    return () => unsubscribe();
  }, [server?.currentBookId]);

  useEffect(() => {
    if (!server || !server.currentBookId || !showReader) return;
    void setTogetherServerReaderPresence(server.id, currentUser.uid, true).catch((error) => {
      console.warn('Could not mark server reading presence:', error);
    });
    return () => {
      void setTogetherServerReaderPresence(server.id, currentUser.uid, false).catch((error) => {
        console.warn('Could not clear server reading presence:', error);
      });
    };
  }, [server?.id, server?.currentBookId, currentUser.uid, showReader]);

  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, server?.id]);

  const selectServer = (serverId: string) => {
    setSelectedServerId(serverId);
    setSearchParams({ serverId }, { replace: true });
    setMembersOpen(false);
    setSettingsOpen(false);
  };

  const handleCreateServer = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busyAction || !serverName.trim()) return;
    setBusyAction('create');
    try {
      if (!profile) {
        const preparedProfile = await ensureTogetherServerProfile(currentUser.uid, currentUser.username);
        setProfile(preparedProfile);
      }
      const newServerId = await createTogetherServer(currentUser, serverName, serverCapacity);
      setServerName('');
      selectServer(newServerId);
      addToast('Together Server created.', 'success');
    } catch (error) {
      addToast(error instanceof Error ? error.message : 'Could not create the server.', 'error');
    } finally {
      setBusyAction('');
    }
  };

  const handleSend = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!server || !messageText.trim() || busyAction) return;
    const outgoingText = messageText.trim();
    if (keyMatch) {
      addToast('Review the personal key above and use its action button.', 'info');
      return;
    }
    if (bookPreview) {
      addToast('Review the book above and tap Open for this server.', 'info');
      return;
    }
    setBusyAction('send');
    try {
      const mentionedUsernames = new Set(
        Array.from(outgoingText.matchAll(/(?:^|\s)@([a-zA-Z0-9_.-]+)/g), (match) => match[1].toLowerCase())
      );
      const mentionIds = members
        .filter((member) => member.uid !== currentUser.uid && member.username)
        .filter((member) => mentionedUsernames.has(member.username.toLowerCase()))
        .map((member) => member.uid);
      await sendTogetherServerMessage(server.id, currentUser, outgoingText, mentionIds);
      setMessageText('');
      addToast('Message sent.', 'success');
    } catch (error) {
      console.error('Together Server message failed:', error);
      addToast(getActionErrorMessage(error, 'Could not send this message.'), 'error');
      setMessageText(outgoingText);
    } finally {
      setBusyAction('');
    }
  };

  const handleInviteKeyPreview = async () => {
    if (!server || !keyPreview?.userId || !canManage || busyAction) return;
    setBusyAction('invite');
    try {
      const result = await addMemberByTogetherKey(server.id, currentUser, keyPreview.key);
      addToast(
        result.outcome === 'added' ? 'Reader added to this server.' : 'Add request sent for approval.',
        'success'
      );
      setMessageText('');
    } catch (error) {
      console.error('Together Server invite failed:', error);
      addToast(getActionErrorMessage(error, 'Could not invite this user.'), 'error');
    } finally {
      setBusyAction('');
    }
  };

  const handleOpenBookPreview = async () => {
    if (!server || !bookPreview || !canControlRemote || busyAction) return;
    setBusyAction('open-book');
    try {
      await setTogetherServerBook(
        server.id,
        { id: bookPreview.id, redCode: bookPreview.redCode || redCode || '', title: bookPreview.title },
        currentUser.uid
      );
      setShowReader(true);
      setMessageText('');
      addToast(`Opened "${bookPreview.title}" for this server.`, 'success');
    } catch (error) {
      console.error('Could not open the shared book:', error);
      addToast(getActionErrorMessage(error, 'Could not open this book for the server.'), 'error');
    } finally {
      setBusyAction('');
    }
  };

  const handleMention = (member: UserProfile) => {
    setMessageText((text) => {
      const match = text.match(/(^|\s)@[a-zA-Z0-9_.-]*$/);
      if (!match || match.index === undefined) {
        return `${text}${text && !text.endsWith(' ') ? ' ' : ''}@${member.username} `;
      }
      const replacementStart = match.index + match[1].length;
      return `${text.slice(0, replacementStart)}@${member.username} `;
    });
    messageInputRef.current?.focus();
  };

  const handleRespondToInvite = async (invite: TogetherServerInvite, accept: boolean) => {
    setBusyAction(invite.id);
    try {
      await respondToTogetherServerInvite(invite.id, currentUser, accept);
      if (accept) {
        selectServer(invite.serverId);
        addToast(`Joined "${invite.serverName}".`, 'success');
      } else {
        addToast('Server request declined.', 'info');
      }
    } catch (error) {
      addToast(error instanceof Error ? error.message : 'Could not respond to that request.', 'error');
    } finally {
      setBusyAction('');
    }
  };

  const handleCopyKey = async () => {
    if (!inviteUrl || !profile) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch (error) {
      console.error('Could not copy Together Server link:', error);
      addToast('Could not copy the invite link.', 'error');
    }
  };

  const handleRotateKey = async () => {
    setBusyAction('rotate');
    try {
      await rotateTogetherServerKey(currentUser.uid, currentUser.username);
      addToast('Your personal server link has been changed.', 'success');
    } catch (error) {
      addToast(error instanceof Error ? error.message : 'Could not change your server link.', 'error');
    } finally {
      setBusyAction('');
    }
  };

  const handleSaveSettings = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!server || !canManage) return;
    setBusyAction('settings');
    try {
      await updateTogetherServerSettings(server.id, currentUser.uid, {
        ...(isOwner ? { name: settingsName.trim(), capacity: settingsCapacity } : {}),
        remotePolicy: settingsRemotePolicy,
        remoteHolderId: settingsRemoteHolder,
      });
      setSettingsOpen(false);
      addToast('Server settings saved.', 'success');
    } catch (error) {
      addToast(error instanceof Error ? error.message : 'Could not save server settings.', 'error');
    } finally {
      setBusyAction('');
    }
  };

  const currentChapter = chapters.find((chapter) => chapter.chapterNumber === server?.currentChapter)
    || chapters[0];
  const readingPosition = async (chapter: number, page: number) => {
    if (!server) return;
    try {
      await updateTogetherServerReadingPosition(server.id, currentUser.uid, chapter, page);
    } catch (error) {
      addToast(error instanceof Error ? error.message : 'Could not update the shared reading position.', 'error');
    }
  };

  return (
    <div className="flex-1 min-h-0 flex overflow-hidden bg-white dark:bg-[#16161A]">
      <aside className={`w-full lg:w-[320px] lg:max-w-[34%] shrink-0 border-r border-[#DDDDE3] dark:border-[#2C2C35] flex flex-col min-h-0 ${server ? 'hidden lg:flex' : 'flex'}`}>
        <div className="p-4 border-b border-[#DDDDE3] dark:border-[#2C2C35]">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="text-sm font-bold text-[#202020] dark:text-white">Together Servers</h2>
              <p className="text-[11px] text-[#777782]">{servers.length}/3 owned · {servers.length} joined</p>
            </div>
            <Users className="w-5 h-5 text-[#E43136]" />
          </div>

          <div className="rounded-xl border border-[#E5E5EB] dark:border-[#2C2C35] bg-[#FAFAFB] dark:bg-[#1B1B22] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold text-[#777782]">YOUR PERSONAL SERVER KEY</p>
                <p className="mt-1 truncate font-mono text-xs font-bold text-[#202020] dark:text-white">
                  {profile?.inviteKey || 'Generating link…'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyKey}
                disabled={!profile?.inviteKey}
                className="p-2 rounded-lg text-[#6E6E77] hover:text-[#E43136] hover:bg-white dark:hover:bg-[#252530] disabled:opacity-40"
                title="Copy your personal server key"
                aria-label="Copy your personal server key"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
            <button
              type="button"
              onClick={handleRotateKey}
              disabled={!profile || !canRotateKey || busyAction === 'rotate'}
              className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-[#E43136] disabled:text-[#999] disabled:cursor-not-allowed"
              title={canRotateKey ? 'Change your personal link' : 'You can change your link once every 14 days'}
            >
              {busyAction === 'rotate' ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
              Change link
              {!canRotateKey && <span>· available in {Math.ceil((nextKeyRotationAt - Date.now()) / 86400000)} days</span>}
            </button>
            <label className="flex items-start gap-2 border-t border-[#E5E5EB] dark:border-[#2C2C35] pt-2 text-[11px] text-[#555560] dark:text-[#C2C2CC]">
              <input
                type="checkbox"
                checked={profile?.requireApprovalForAdds ?? false}
                disabled={!profile}
                onChange={(event) => {
                  void setTogetherServerAddApproval(currentUser.uid, event.target.checked)
                    .then(() => addToast(event.target.checked ? 'Server additions now require your approval.' : 'Admins can add you directly.', 'info'))
                    .catch((error) => addToast(error instanceof Error ? error.message : 'Could not update server privacy.', 'error'));
                }}
                className="mt-0.5 accent-[#E43136]"
              />
              <span><strong>Add to servers</strong> requires my approval</span>
            </label>
          </div>

          {pendingIncomingInvites.length > 0 && (
            <div className="mt-3 space-y-2">
              <p className="text-[11px] font-bold text-[#E43136]">Requests to join you</p>
              {pendingIncomingInvites.map((invite) => (
                <div key={invite.id} className="rounded-xl bg-[#FFF3F4] dark:bg-[#E43136]/10 p-2.5">
                  <p className="text-xs font-semibold text-[#202020] dark:text-white">{invite.serverName}</p>
                  <p className="text-[10px] text-[#777782]">Requested by {invite.inviterName}</p>
                  <div className="mt-2 flex gap-1.5">
                    <button
                      type="button"
                      disabled={busyAction === invite.id}
                      onClick={() => void handleRespondToInvite(invite, true)}
                      className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[10px] font-semibold text-white disabled:opacity-50"
                    >Accept</button>
                    <button
                      type="button"
                      disabled={busyAction === invite.id}
                      onClick={() => void handleRespondToInvite(invite, false)}
                      className="rounded-lg border border-[#DDDDE3] px-2.5 py-1 text-[10px] font-semibold text-[#666]"
                    >Reject</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleCreateServer} className="mt-3 space-y-2">
            <input
              value={serverName}
              onChange={(event) => setServerName(event.target.value)}
              placeholder="Name your reading server"
              maxLength={60}
              className="w-full rounded-lg border border-[#DDDDE3] dark:border-[#33333E] bg-white dark:bg-[#17171D] px-2.5 py-2 text-xs outline-none focus:border-[#E43136]"
            />
            <div className="flex gap-2">
              <select
                value={serverCapacity}
                onChange={(event) => setServerCapacity(Number(event.target.value) as TogetherServerCapacity)}
                className="min-w-0 flex-1 rounded-lg border border-[#DDDDE3] dark:border-[#33333E] bg-white dark:bg-[#17171D] px-2 py-2 text-xs"
              >
                {CAPACITIES.map((capacity) => (
                  <option key={capacity} value={capacity}>{capacity} members</option>
                ))}
              </select>
              <button
                type="submit"
                disabled={!serverName.trim() || servers.filter((item) => item.ownerId === currentUser.uid).length >= 3 || busyAction === 'create'}
                className="inline-flex items-center gap-1 rounded-lg bg-[#E43136] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {busyAction === 'create' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Create
              </button>
            </div>
            {servers.filter((item) => item.ownerId === currentUser.uid).length >= 3 && (
              <p className="text-[10px] text-[#8E8E98]">You already own the maximum of 3 servers.</p>
            )}
          </form>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#F1F1F4] dark:divide-[#2B2B34]">
          {isLoading ? (
            <div className="p-8 text-center text-xs text-[#8E8E98]">Loading servers…</div>
          ) : sortedServers.length === 0 ? (
            <div className="p-6 text-center">
              <BookOpen className="mx-auto h-8 w-8 text-[#E43136]" />
              <p className="mt-2 text-xs font-semibold text-[#202020] dark:text-white">No servers yet</p>
              <p className="mt-1 text-[11px] text-[#777782]">Create one, choose its size, then paste a member’s personal link in its chat.</p>
            </div>
          ) : sortedServers.map((item) => {
            const isSelected = server?.id === item.id;
            const itemOnlineCount = item.memberIds.filter((uid) => onlineUsers[uid]).length;
            const liveReaders = item.activeReaderIds.filter((uid) => onlineUsers[uid]).length;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectServer(item.id)}
                className={`w-full px-3.5 py-3 text-left transition-colors ${isSelected ? 'bg-[#FFF3F4] dark:bg-[#E43136]/15 border-l-3 border-l-[#E43136]' : 'hover:bg-[#FAFAFB] dark:hover:bg-[#1E1E24]'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-bold text-[#202020] dark:text-white">{item.name}</span>
                  <span className="flex shrink-0 items-center gap-1 text-[10px] text-[#777782]">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />{itemOnlineCount}
                    <span className="h-2 w-2 rounded-full border border-white bg-[#BFC1C8] dark:border-[#22222A]" />{item.memberIds.length}
                  </span>
                </div>
                <p className="mt-1 truncate text-[11px] text-[#777782]">{item.lastMessage || 'No messages yet'}</p>
                {liveReaders >= 2 && (
                  <p className="mt-1 text-[10px] font-semibold text-emerald-600">● {item.name} is live</p>
                )}
              </button>
            );
          })}
        </div>
      </aside>

      <main className={`min-w-0 flex-1 flex flex-col overflow-hidden ${server ? 'flex' : 'hidden lg:flex'}`}>
        {server ? (
          <>
            <header className="h-14 shrink-0 border-b border-[#E5E5EB] dark:border-[#2C2C35] px-3 sm:px-5 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <button type="button" onClick={() => { setSelectedServerId(''); setSearchParams({}, { replace: true }); }} className="lg:hidden p-1.5 rounded-lg text-[#777782]" aria-label="Back to server list">
                  <X className="h-4 w-4" />
                </button>
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-bold text-[#202020] dark:text-white">{server.name}</h2>
                  <p className="text-[10px] text-[#777782]">{server.memberIds.length}/{server.capacity} members · {onlineCount} online{activeReaderCount ? ` · ${activeReaderCount} reading` : ''}</p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {activeBook && (
                  <button
                    type="button"
                    onClick={() => setShowReader((value) => !value)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-semibold ${showReader ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400' : 'text-[#777782] hover:bg-[#F4F4F6] dark:hover:bg-[#24242D]'}`}
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{showReader ? 'Reading' : 'Open book'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setMembersOpen(true)}
                  className="relative rounded-lg p-2 text-[#6E6E77] hover:bg-[#F4F4F6] dark:hover:bg-[#24242D]"
                  title="View server members"
                  aria-label="View server members"
                >
                  <Users className="h-4 w-4" />
                  <span className="absolute -right-1 -top-1 rounded-full bg-[#E43136] px-1 text-[9px] font-bold text-white">{server.memberIds.length}</span>
                </button>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="rounded-lg p-2 text-[#6E6E77] hover:bg-[#F4F4F6] dark:hover:bg-[#24242D]"
                    title="Server settings"
                    aria-label="Server settings"
                  >
                    <Settings className="h-4 w-4" />
                  </button>
                )}
                {!isOwner && (
                  <button
                    type="button"
                    onClick={() => {
                      void leaveTogetherServer(server.id, currentUser.uid)
                        .then(() => addToast('You left the server.', 'info'))
                        .catch((error) => addToast(error instanceof Error ? error.message : 'Could not leave this server.', 'error'));
                    }}
                    className="rounded-lg p-2 text-[#777782] hover:bg-red-50 hover:text-red-600"
                    title="Leave server"
                    aria-label="Leave server"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </header>

            {pendingOutgoingInvites.length > 0 && canManage && (
              <div className="shrink-0 border-b border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-900 dark:bg-amber-950/30">
                {pendingOutgoingInvites.map((invite) => {
                  const target = users.find((user) => user.uid === invite.inviteeId);
                  return (
                    <div key={invite.id} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate text-amber-900 dark:text-amber-200">Request sent to {target?.displayName || invite.inviteeId}</span>
                      <button
                        type="button"
                        disabled={busyAction === invite.id}
                        onClick={() => {
                          setBusyAction(invite.id);
                          void cancelTogetherServerInvite(server.id, invite.id, currentUser.uid)
                            .then(() => addToast('Server request cancelled.', 'info'))
                            .catch((error) => addToast(error instanceof Error ? error.message : 'Could not cancel this request.', 'error'))
                            .finally(() => setBusyAction(''));
                        }}
                        className="shrink-0 font-semibold text-red-600 disabled:opacity-50"
                      >Cancel</button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex-1 min-h-0 flex flex-col xl:flex-row overflow-hidden">
              {activeBook && showReader && (
                <section className="flex-1 min-h-0 flex flex-col border-b xl:border-b-0 xl:border-r border-[#E5E5EB] dark:border-[#2C2C35]">
                  <div className="h-10 shrink-0 border-b border-[#E5E5EB] dark:border-[#2C2C35] px-3 flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      <span className="truncate text-xs font-semibold text-[#202020] dark:text-white">{activeBook.title}</span>
                      <span className="text-[10px] text-[#777782]">{server.memberIds.length} members</span>
                    </div>
                    <span className="flex shrink-0 items-center gap-1 text-[10px] text-[#777782]">
                      <Radio className="h-3 w-3 text-emerald-500" />
                      Remote: {members.find((member) => member.uid === (server.remoteHolderId || server.ownerId))?.displayName || 'Admins'}
                    </span>
                  </div>
                  <div className="flex-1 min-h-0 overflow-y-auto p-2 sm:p-4">
                    {activeBook.format === 'pdf' && activeBook.fileURL ? (
                      <PdfCanvasReader
                        bookId={activeBook.id}
                        bookTitle={activeBook.title}
                        authorName={activeBook.authorName}
                        fileURL={activeBook.fileURL}
                        chapters={chapters}
                        initialPage={server.currentPage || 1}
                        readerTheme="light"
                        bookmarkedPages={[]}
                        onPageChange={(page) => {
                          if (canControlRemote && page !== server.currentPage) {
                            void readingPosition(server.currentChapter, page);
                          }
                        }}
                        onTogglePageBookmark={() => {}}
                        onSwitchToTextMode={() => {}}
                      />
                    ) : currentChapter ? (
                      <article className="mx-auto max-w-2xl py-3">
                        <div className="mb-3 flex items-center justify-between">
                          <button
                            type="button"
                            disabled={!canControlRemote || server.currentChapter <= 1}
                            onClick={() => void readingPosition(server.currentChapter - 1, 1)}
                            className="rounded-lg border border-[#DDDDE3] px-2 py-1 text-xs disabled:opacity-40"
                          >Previous</button>
                          <span className="text-[10px] text-[#777782]">{currentChapter.title}</span>
                          <button
                            type="button"
                            disabled={!canControlRemote || server.currentChapter >= chapters.length}
                            onClick={() => void readingPosition(server.currentChapter + 1, 1)}
                            className="rounded-lg border border-[#DDDDE3] px-2 py-1 text-xs disabled:opacity-40"
                          >Next</button>
                        </div>
                        <div className="whitespace-pre-wrap font-serif text-sm leading-7 text-[#292930] dark:text-[#E8E8EE]">
                          {currentChapter.content || 'This book has no readable chapter text yet.'}
                        </div>
                      </article>
                    ) : (
                      <div className="p-6 text-center text-xs text-[#777782]">
                        {chaptersError ? 'Could not load this book’s chapters.' : 'No readable chapters are available for this book.'}
                      </div>
                    )}
                  </div>
                </section>
              )}

              <section className="flex-1 min-h-0 min-w-0 flex flex-col">
                <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
                  {messages.length === 0 ? (
                    <div className="mx-auto max-w-xs py-10 text-center">
                      <MessageSquare className="mx-auto h-7 w-7 text-[#E43136]" />
                      <p className="mt-2 text-xs font-semibold text-[#202020] dark:text-white">Server chat</p>
                      <p className="mt-1 text-[11px] text-[#777782]">Type a message, paste a personal key to find a reader, enter a book code, or type @ to tag a server member.</p>
                    </div>
                  ) : messages.map((message) => {
                    const isMine = message.senderId === currentUser.uid;
                    return (
                      <div key={message.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                        <div className={`max-w-[85%] rounded-2xl px-3 py-2 ${isMine ? 'bg-[#E43136] text-white' : 'bg-[#F1F1F4] text-[#202020] dark:bg-[#23232C] dark:text-white'}`}>
                          {!isMine && <p className="mb-0.5 text-[10px] font-semibold opacity-75">{message.senderName}</p>}
                          <p className="whitespace-pre-wrap break-words text-xs">{message.text}</p>
                          <p className={`mt-1 text-right text-[9px] ${isMine ? 'text-white/70' : 'text-[#8E8E98]'}`}>
                            {new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={messageEndRef} />
                </div>
                {keyPreview && (
                  <div className="mx-2 mb-2 flex items-center gap-2 rounded-xl border border-[#E5E5EB] bg-white p-2.5 shadow-sm dark:border-[#33333E] dark:bg-[#1C1C24]">
                    {keyPreview.loading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin text-[#E43136]" />
                        <p className="min-w-0 flex-1 text-xs text-[#777782]">Looking up this personal key…</p>
                      </>
                    ) : keyPreview.error ? (
                      <>
                        <span className="min-w-0 flex-1 text-xs text-red-600">{keyPreview.error}</span>
                        <button type="button" onClick={() => setMessageText('')} className="rounded-lg p-1 text-[#777782]" aria-label="Clear key"><X className="h-4 w-4" /></button>
                      </>
                    ) : (
                      <>
                        {keyPreviewUser && <UserAvatar user={keyPreviewUser} size="sm" />}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-[#202020] dark:text-white">
                            {keyPreviewUser?.displayName || 'Redcover user'}
                            {keyPreviewUser?.username && <span className="ml-1 font-normal text-[#777782]">@{keyPreviewUser.username}</span>}
                          </p>
                          <p className="text-[10px] text-[#777782]">
                            {server.memberIds.includes(keyPreview.userId || '')
                              ? 'Already a member'
                              : server.pendingInviteeIds.includes(keyPreview.userId || '')
                                ? 'Invite already pending'
                                : serverFull
                                  ? 'This server is full.'
                                : keyPreview.requiresApprovalForAdds
                                  ? 'They will need to approve your request.'
                                  : 'They allow direct server additions.'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleInviteKeyPreview()}
                          disabled={!canManage || !keyPreview.userId || serverFull || server.memberIds.includes(keyPreview.userId) || server.pendingInviteeIds.includes(keyPreview.userId) || busyAction === 'invite'}
                          className="shrink-0 rounded-lg bg-[#E43136] px-3 py-2 text-[10px] font-semibold text-white disabled:opacity-50"
                        >
                          {busyAction === 'invite' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : keyPreview.requiresApprovalForAdds ? 'Send request' : 'Add to server'}
                        </button>
                        <button type="button" onClick={() => setMessageText('')} className="rounded-lg p-1 text-[#777782]" aria-label="Clear key"><X className="h-4 w-4" /></button>
                      </>
                    )}
                  </div>
                )}
                {bookPreview && (
                  <div className="mx-2 mb-2 flex items-center gap-2 rounded-xl border border-[#E5E5EB] bg-white p-2.5 shadow-sm dark:border-[#33333E] dark:bg-[#1C1C24]">
                    <img src={bookPreview.coverURL} alt="" className="h-12 w-9 shrink-0 rounded object-cover" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-[#202020] dark:text-white">{bookPreview.title}</p>
                      <p className="truncate text-[10px] text-[#777782]">{bookPreview.authorName} · {bookPreview.redCode || redCode}</p>
                      {!canControlRemote && <p className="text-[10px] text-amber-600">You don’t have the reading remote.</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleOpenBookPreview()}
                      disabled={!canControlRemote || busyAction === 'open-book'}
                      className="shrink-0 rounded-lg bg-[#E43136] px-3 py-2 text-[10px] font-semibold text-white disabled:opacity-50"
                    >
                      {busyAction === 'open-book' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Open for server'}
                    </button>
                    <button type="button" onClick={() => setMessageText('')} className="rounded-lg p-1 text-[#777782]" aria-label="Clear book code"><X className="h-4 w-4" /></button>
                  </div>
                )}
                {mentionQuery !== null && (
                  <div className="mx-2 mb-2 max-h-52 overflow-y-auto rounded-xl border border-[#E5E5EB] bg-white p-1.5 shadow-lg dark:border-[#33333E] dark:bg-[#1C1C24]">
                    {mentionSuggestions.length ? mentionSuggestions.map((member) => (
                      <button
                        key={member.uid}
                        type="button"
                        onClick={() => handleMention(member)}
                        className="flex w-full items-center gap-2 rounded-lg p-2 text-left hover:bg-[#F7F7F9] dark:hover:bg-[#262630]"
                      >
                        <UserAvatar user={member} size="sm" />
                        <span className="min-w-0 flex-1 truncate text-xs font-medium text-[#202020] dark:text-white">{member.displayName}</span>
                        <span className="truncate text-[10px] text-[#777782]">@{member.username}</span>
                      </button>
                    )) : (
                      <p className="px-2 py-3 text-center text-[11px] text-[#777782]">No matching server members.</p>
                    )}
                  </div>
                )}
                <form onSubmit={(event) => void handleSend(event)} className="shrink-0 border-t border-[#E5E5EB] dark:border-[#2C2C35] p-2 flex items-end gap-2">
                    <textarea
                      ref={messageInputRef}
                      value={messageText}
                      onChange={(event) => setMessageText(event.target.value)}
                      maxLength={2000}
                      rows={1}
                      placeholder="Message, @mention, book code, or personal key…"
                      className="max-h-24 min-w-0 flex-1 resize-none rounded-xl border border-[#DDDDE3] bg-[#F7F7F9] px-3 py-2 text-xs outline-none focus:border-[#E43136] dark:border-[#33333E] dark:bg-[#1C1C24]"
                    />
                    <button
                      type="submit"
                      disabled={!messageText.trim() || busyAction === 'send'}
                      className="h-9 w-9 shrink-0 rounded-full bg-[#E43136] text-white flex items-center justify-center disabled:opacity-50"
                      aria-label="Send server message"
                    >
                      {busyAction === 'send' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    </button>
                </form>
              </section>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <Users className="h-12 w-12 text-[#E43136]" />
            <h2 className="mt-3 text-sm font-bold text-[#202020] dark:text-white">{sortedServers.length ? 'Select a Together Server' : 'Create your first Together Server'}</h2>
            <p className="mt-1 max-w-sm text-xs text-[#777782]">{sortedServers.length ? 'Choose a server from the list to open its shared reading room and chat.' : 'Choose a name and a 2, 4, or 10-person limit. Then share your personal link or paste someone else’s into server chat.'}</p>
          </div>
        )}
      </main>

      {membersOpen && server && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setMembersOpen(false)}>
          <section className="w-full max-w-md max-h-[85vh] overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#16161D]" onClick={(event) => event.stopPropagation()}>
            <header className="flex items-center justify-between border-b border-[#E5E5EB] p-4 dark:border-[#2C2C35]">
              <div>
                <h3 className="text-sm font-bold text-[#202020] dark:text-white">Server members</h3>
                <p className="text-[10px] text-[#777782]"><span className="text-emerald-500">● {onlineCount} active</span> · {server.memberIds.length} total</p>
              </div>
              <button type="button" onClick={() => setMembersOpen(false)} aria-label="Close member list"><X className="h-4 w-4" /></button>
            </header>
            <div className="max-h-[65vh] overflow-y-auto p-2">
              {members.map((member) => {
                const memberIsOwner = member.uid === server.ownerId;
                const memberIsCoAdmin = server.coAdminIds.includes(member.uid);
                const isSelf = member.uid === currentUser.uid;
                return (
                  <div key={member.uid} className="flex items-center gap-2 rounded-xl p-2 hover:bg-[#F7F7F9] dark:hover:bg-[#22222B]">
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${onlineUsers[member.uid] ? 'bg-emerald-500' : 'border border-white bg-[#C7C8CF] dark:border-[#25252D]'}`} title={onlineUsers[member.uid] ? 'Online' : 'Offline'} />
                    <UserAvatar user={member} size="sm" />
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        disabled={isSelf}
                        onClick={() => handleMention(member)}
                        className="block max-w-full truncate text-left text-xs font-semibold text-[#202020] hover:text-[#E43136] disabled:cursor-default dark:text-white"
                        title={isSelf ? 'You' : `Tag ${member.displayName}`}
                      >
                        {member.displayName}{isSelf ? ' (You)' : ''}
                      </button>
                      <p className="truncate text-[10px] text-[#777782]">
                        {memberIsOwner ? 'Server admin' : memberIsCoAdmin ? 'Co-admin' : `@${member.username}`}
                        {' · '}
                        <Link to={`/profile/${member.uid}`} onClick={() => setMembersOpen(false)} className="hover:text-[#E43136]">Profile</Link>
                      </p>
                    </div>
                    {!isSelf && (
                      <div className="flex shrink-0 items-center gap-1">
                        {isOwner && !memberIsOwner && (
                          <button
                            type="button"
                            title={memberIsCoAdmin ? 'Co-admin' : 'Make co-admin'}
                            onClick={() => {
                              if (memberIsCoAdmin) return;
                              void promoteTogetherServerCoAdmin(server.id, currentUser.uid, member.uid)
                                .then(() => addToast(`${member.displayName} is now a co-admin.`, 'success'))
                                .catch((error) => addToast(error instanceof Error ? error.message : 'Could not promote this member.', 'error'));
                            }}
                            className="rounded-md p-1.5 text-amber-600 hover:bg-amber-50 disabled:opacity-50"
                          >
                            {memberIsCoAdmin ? <Shield className="h-3.5 w-3.5" /> : <Crown className="h-3.5 w-3.5" />}
                          </button>
                        )}
                        {canManage && !memberIsOwner && (isOwner || !memberIsCoAdmin) && (
                          <button
                            type="button"
                            title="Remove from server"
                            onClick={() => {
                              void removeTogetherServerMember(server.id, currentUser.uid, member.uid)
                                .then(() => addToast(`${member.displayName} was removed.`, 'info'))
                                .catch((error) => addToast(error instanceof Error ? error.message : 'Could not remove this member.', 'error'));
                            }}
                            className="rounded-md p-1.5 text-red-500 hover:bg-red-50"
                          ><X className="h-3.5 w-3.5" /></button>
                        )}
                        <button
                          type="button"
                          title="Send friend request"
                          onClick={() => {
                            void sendFriendRequest(member)
                              .then(() => addToast(`Friend request sent to ${member.displayName}.`, 'success'))
                              .catch((error) => addToast(error instanceof Error ? error.message : 'Could not send friend request.', 'error'));
                          }}
                          className="rounded-md p-1.5 text-[#E43136] hover:bg-[#FFF3F4]"
                        ><UserPlus className="h-3.5 w-3.5" /></button>
                        <button
                          type="button"
                          title={`Tag ${member.displayName}`}
                          onClick={() => handleMention(member)}
                          className="rounded-md px-2 py-1 text-[10px] font-semibold text-[#E43136] hover:bg-[#FFF3F4]"
                        >@</button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {settingsOpen && server && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setSettingsOpen(false)}>
          <form onSubmit={(event) => void handleSaveSettings(event)} className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-2xl dark:bg-[#16161D]" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#202020] dark:text-white">Server settings</h3>
                <p className="text-[10px] text-[#777782]">{isOwner ? 'Owner controls' : 'Co-admin controls'}</p>
              </div>
              <button type="button" onClick={() => setSettingsOpen(false)} aria-label="Close settings"><X className="h-4 w-4" /></button>
            </div>
            {isOwner && (
              <>
                <label className="block space-y-1 text-xs font-semibold">
                  Server name
                  <input value={settingsName} onChange={(event) => setSettingsName(event.target.value)} maxLength={60} className="w-full rounded-lg border border-[#DDDDE3] bg-white px-3 py-2 text-xs dark:border-[#33333E] dark:bg-[#1C1C24]" />
                </label>
                <label className="block space-y-1 text-xs font-semibold">
                  Maximum members
                  <select value={settingsCapacity} onChange={(event) => setSettingsCapacity(Number(event.target.value) as TogetherServerCapacity)} className="w-full rounded-lg border border-[#DDDDE3] bg-white px-3 py-2 text-xs dark:border-[#33333E] dark:bg-[#1C1C24]">
                    {CAPACITIES.map((capacity) => <option key={capacity} value={capacity}>{capacity} members</option>)}
                  </select>
                </label>
              </>
            )}
            <label className="block space-y-1 text-xs font-semibold">
              Who can control the reading remote?
              <select
                value={settingsRemotePolicy}
                onChange={(event) => {
                  const policy = event.target.value as TogetherServer['remotePolicy'];
                  setSettingsRemotePolicy(policy);
                  if (policy === 'assigned' && !settingsRemoteHolder && members.length > 0) {
                    setSettingsRemoteHolder(server.ownerId);
                  }
                }}
                className="w-full rounded-lg border border-[#DDDDE3] bg-white px-3 py-2 text-xs dark:border-[#33333E] dark:bg-[#1C1C24]"
              >
                <option value="admins">Admins only</option>
                <option value="all">All server members</option>
                <option value="assigned">Only the assigned member</option>
              </select>
            </label>
            {settingsRemotePolicy === 'assigned' && (
              <label className="block space-y-1 text-xs font-semibold">
                Assign remote to
                <select value={settingsRemoteHolder} onChange={(event) => setSettingsRemoteHolder(event.target.value)} className="w-full rounded-lg border border-[#DDDDE3] bg-white px-3 py-2 text-xs dark:border-[#33333E] dark:bg-[#1C1C24]">
                  {members.map((member) => <option key={member.uid} value={member.uid}>{member.displayName}</option>)}
                </select>
              </label>
            )}
            <button type="submit" disabled={busyAction === 'settings'} className="w-full rounded-xl bg-[#E43136] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
              {busyAction === 'settings' ? 'Saving…' : 'Save settings'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
