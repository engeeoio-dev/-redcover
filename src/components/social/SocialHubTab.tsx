import React, { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  UserCheck,
  UserPlus,
  Clock,
  Search,
  MessageSquare,
  UserMinus,
  Check,
  X,
  Sparkles,
  BookOpen,
  RefreshCw,
} from 'lucide-react';
import { UserProfile, Friendship, Book } from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';
import { PresenceDot } from '../common/PresenceDot';
import { generateFriendSuggestions, computeMutualFriends } from '../../services/social/discoveryService';
import { isSystemAccount } from '../../models/types';
import { useRedcover } from '../../contexts/RedcoverContext';
import { MomentsBar } from './MomentsBar';

interface SocialHubTabProps {
  section?: 'friends' | 'requests' | 'blocked';
  currentUserId: string;
  currentUser: UserProfile;
  allUsers: UserProfile[];
  friendships: Friendship[];
  groupInvitations?: { id: string; groupId: string; groupName: string; inviterName: string; status: string }[];
  onAcceptGroupInvitation?: (invitationId: string, groupId: string) => Promise<void>;
  onDeclineGroupInvitation?: (invitationId: string, groupId: string) => Promise<void>;
  allBooks: Book[];
  onSendFriendRequest: (targetUser: UserProfile) => Promise<void>;
  onAcceptFriendRequest: (friendshipId: string) => Promise<void>;
  onDeclineFriendRequest: (friendshipId: string) => Promise<void>;
  onCancelFriendRequest: (friendshipId: string) => Promise<void>;
  onRemoveFriendship: (friendshipId: string) => Promise<void>;
  onStartChat: (targetUser: UserProfile) => void;
}

export const SocialHubTab: React.FC<SocialHubTabProps> = ({
  section,
  currentUserId,
  currentUser,
  allUsers,
  friendships,
  groupInvitations = [],
  onAcceptGroupInvitation,
  onDeclineGroupInvitation,
  allBooks,
  onSendFriendRequest,
  onAcceptFriendRequest,
  onDeclineFriendRequest,
  onCancelFriendRequest,
  onRemoveFriendship,
  onStartChat,
}) => {
  const [subTab, setSubTab] = useState<'friends' | 'requests' | 'suggestions' | 'search' | 'blocked'>('friends');
  const activeSubTab = section || subTab;
  const [searchQuery, setSearchQuery] = useState('');
  const [unblockingId, setUnblockingId] = useState<string | null>(null);
  const [busyFriendshipId, setBusyFriendshipId] = useState<string | null>(null);
  const [busyGroupInviteId, setBusyGroupInviteId] = useState<string | null>(null);
  const { moments } = useRedcover();

  const userMap = useMemo(() => {
    const map = new Map<string, UserProfile>();
    allUsers.forEach((u) => map.set(u.uid, u));
    return map;
  }, [allUsers]);

  // Index accepted friendships
  const { acceptedFriends, incomingRequests, outgoingRequests } = useMemo(() => {
    const friends: { user: UserProfile; friendship: Friendship }[] = [];
    const incoming: { user: UserProfile; friendship: Friendship }[] = [];
    const outgoing: { user: UserProfile; friendship: Friendship }[] = [];

    friendships.forEach((f) => {
      if (f.status === 'accepted') {
        const otherUid = f.requesterId === currentUserId ? f.receiverId : f.requesterId;
        const u = userMap.get(otherUid);
        if (u) friends.push({ user: u, friendship: f });
      } else if (f.status === 'pending') {
        if (f.receiverId === currentUserId) {
          const u = userMap.get(f.requesterId);
          if (u) incoming.push({ user: u, friendship: f });
        } else if (f.requesterId === currentUserId) {
          const u = userMap.get(f.receiverId);
          if (u) outgoing.push({ user: u, friendship: f });
        }
      }
    });

    return {
      acceptedFriends: friends,
      incomingRequests: incoming,
      outgoingRequests: outgoing,
    };
  }, [friendships, currentUserId, userMap]);

  const blockedConnections = useMemo(() => friendships
    .filter((relationship) => relationship.status === 'blocked' &&
      (relationship.requesterId === currentUserId || relationship.receiverId === currentUserId))
    .map((relationship) => ({
      relationship,
      user: userMap.get(relationship.requesterId === currentUserId ? relationship.receiverId : relationship.requesterId),
    }))
    .filter((entry): entry is { relationship: Friendship; user: UserProfile } => Boolean(entry.user)),
  [friendships, currentUserId, userMap]);
  const pendingGroupInvitations = groupInvitations.filter((invitation) => invitation.status === 'pending');

  // Generate friend suggestions based on social graph
  const suggestions = useMemo(() => {
    return generateFriendSuggestions(
      currentUserId,
      allUsers,
      friendships,
      allBooks,
      ['Fiction', 'Self Help', 'Finance', 'Business']
    );
  }, [currentUserId, allUsers, friendships, allBooks]);

  // Public search excluding system account and self
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return allUsers.filter(
      (u) =>
        u.uid !== currentUserId &&
        !isSystemAccount(u.uid) &&
        !isSystemAccount(u.username) &&
        (u.displayName.toLowerCase().includes(q) || u.username.toLowerCase().includes(q))
    );
  }, [allUsers, searchQuery, currentUserId]);

  const getRelationshipStatus = (targetUid: string) => {
    const f = friendships.find(
      (rel) =>
        (rel.requesterId === currentUserId && rel.receiverId === targetUid) ||
        (rel.receiverId === currentUserId && rel.requesterId === targetUid)
    );
    return f?.status || 'none';
  };

  return (
    <div className="h-full flex flex-col bg-[#FAFAFB] dark:bg-[#0E0E12] overflow-y-auto">
      {/* Sub-navigation Header */}
      <div className="p-4 bg-white dark:bg-[#121217] border-b border-[#E5E5EB] dark:border-[#22222A] shrink-0">
        <div className="max-w-4xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#202020] dark:text-[#F4F4F6] flex items-center gap-2">
              <Users className="w-5 h-5 text-[#E43136]" />
              <span>{section ? section.charAt(0).toUpperCase() + section.slice(1) : 'Social Discovery & Friends'}</span>
            </h2>
            {!section && <p className="text-xs text-[#6E6E77] dark:text-[#9E9EA8]">
              Connect with fellow readers, explore mutual friendships, and read together.
            </p>}
          </div>

          {!section && <div className="flex items-center gap-1.5 overflow-x-auto">
            {[
              { id: 'friends', label: `Friends (${acceptedFriends.length})` },
              {
                id: 'requests',
                label: `Requests ${
                  incomingRequests.length + pendingGroupInvitations.length > 0
                    ? `(${incomingRequests.length + pendingGroupInvitations.length})` : ''
                }`,
              },
              { id: 'suggestions', label: 'Suggestions' },
              { id: 'search', label: 'Search Users' },
              { id: 'blocked', label: `Blocked (${blockedConnections.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setSubTab(tab.id as any)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  subTab === tab.id
                    ? 'bg-[#E43136] text-white shadow-2xs'
                    : 'bg-[#F4F4F6] dark:bg-[#1B1B22] text-[#6E6E77] dark:text-[#9E9EA8] hover:text-[#202020] dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>}
        </div>
      </div>

      {/* Main Content Area */}
      <div className="max-w-4xl mx-auto w-full p-4 sm:p-6 flex-1">
        <MomentsBar
          currentUserId={currentUserId}
          currentUser={currentUser}
          moments={moments}
          friendships={friendships}
          allUsers={allUsers}
        />
        {/* TAB 1: FRIENDS LIST */}
        {activeSubTab === 'friends' && (
          <div>
            {acceptedFriends.length === 0 ? (
              <div className="text-center py-16 bg-white dark:bg-[#121217] rounded-2xl border border-[#E5E5EB] dark:border-[#22222A] p-6">
                <UserPlus className="w-10 h-10 text-[#E43136] mx-auto mb-2 opacity-80" />
                <h3 className="font-semibold text-sm text-[#202020] dark:text-white mb-1">
                  No friends yet
                </h3>
                <p className="text-xs text-[#6E6E77] dark:text-[#9E9EA8] max-w-sm mx-auto mb-4">
                  Check out friend suggestions or search for readers to share books and start private discussions!
                </p>
                {!section && <button
                  onClick={() => setSubTab('suggestions')}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[#E43136] hover:bg-[#D92D32] transition-colors cursor-pointer"
                >
                  Explore Friend Suggestions
                </button>}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {acceptedFriends.map(({ user, friendship }) => (
                  <div
                    key={user.uid}
                    className="p-4 rounded-2xl bg-white dark:bg-[#121217] border border-[#E5E5EB] dark:border-[#22222A] flex items-center justify-between gap-3 shadow-2xs hover:shadow-xs transition-shadow"
                  >
                    <div
                      onClick={() => onStartChat(user)}
                      className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer"
                    >
                      <div className="relative">
                        <Link to={`/profile/${user.uid}`} onClick={(event) => event.stopPropagation()} aria-label={`View ${user.displayName}'s profile`} className="block rounded-full">
                          <UserAvatar photoURL={user.photoURL} name={user.displayName} size="md" />
                        </Link>
                        <PresenceDot
                          uid={user.uid}
                          showOnlineStatus={user.showOnlineStatus}
                          className="absolute bottom-0 right-0 w-3 h-3"
                        />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-xs sm:text-sm font-semibold text-[#202020] dark:text-[#F4F4F6] truncate hover:text-[#E43136]">
                          <Link to={`/profile/${user.uid}`} onClick={(event) => event.stopPropagation()}>{user.displayName}</Link>
                        </h4>
                        <p className="text-[11px] text-[#6E6E77] dark:text-[#9E9EA8] truncate">
                          @{user.username}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => onStartChat(user)}
                        className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#FFF3F4] text-[#E43136] dark:bg-[#E43136]/15 hover:bg-[#E43136] hover:text-white transition-colors cursor-pointer inline-flex items-center gap-1"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Chat</span>
                      </button>

                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveFriendship(friendship.id);
                        }}
                        className="p-2 rounded-xl text-[#8E8E98] hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors cursor-pointer"
                        title="Remove Friend"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: REQUESTS (INCOMING & OUTGOING) */}
        {activeSubTab === 'requests' && (
          <div className="space-y-6">
            {/* Incoming Requests */}
            <div>
              <h3 className="text-xs font-bold text-[#6E6E77] dark:text-[#9E9EA8] uppercase tracking-wider mb-3">
                Received Requests ({incomingRequests.length})
              </h3>
              {incomingRequests.length === 0 ? (
                <div className="p-6 text-center bg-white dark:bg-[#121217] rounded-2xl border border-[#E5E5EB] dark:border-[#22222A] text-xs text-[#8E8E98]">
                  No pending received requests.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {incomingRequests.map(({ user, friendship }) => (
                    <div
                      key={friendship.id}
                      className="p-4 rounded-2xl bg-white dark:bg-[#121217] border border-[#E5E5EB] dark:border-[#22222A] flex items-center justify-between gap-3 shadow-2xs"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar photoURL={user.photoURL} name={user.displayName} size="md" />
                        <div className="min-w-0">
                          <h4 className="truncate text-xs font-semibold text-[#202020] dark:text-white sm:text-sm">
                            <Link to={`/profile/${user.uid}`}>{user.displayName}</Link>
                          </h4>
                          <p className="text-[11px] text-[#8E8E98] truncate">
                            @{user.username}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={Boolean(busyFriendshipId)}
                          onClick={async () => {
                            setBusyFriendshipId(friendship.id);
                            try { await onAcceptFriendRequest(friendship.id); }
                            finally { setBusyFriendshipId(null); }
                          }}
                          className="px-3 py-1.5 rounded-xl text-xs font-semibold text-white bg-[#E43136] hover:bg-[#D92D32] transition-colors cursor-pointer inline-flex items-center gap-1 shadow-2xs disabled:opacity-60"
                        >
                          {busyFriendshipId === friendship.id ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                          <span>{busyFriendshipId === friendship.id ? 'Updating…' : 'Accept'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(busyFriendshipId)}
                          onClick={async () => {
                            setBusyFriendshipId(friendship.id);
                            try { await onDeclineFriendRequest(friendship.id); }
                            finally { setBusyFriendshipId(null); }
                          }}
                          className="p-2 rounded-xl text-[#8E8E98] hover:text-[#202020] dark:hover:text-white hover:bg-[#F4F4F6] dark:hover:bg-[#1C1C24] transition-colors cursor-pointer disabled:opacity-50"
                          title="Decline Request"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Outgoing Requests */}
            {!section && pendingGroupInvitations.length > 0 && (
              <div className="mb-6">
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-[#6E6E77] dark:text-[#9E9EA8]">
                  Group invitations ({pendingGroupInvitations.length})
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {pendingGroupInvitations.map((invitation) => (
                    <div key={invitation.id} className="flex items-center gap-3 rounded-2xl border border-[#E5E5EB] bg-white p-3 dark:border-[#22222A] dark:bg-[#121217]">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-[#202020] dark:text-white">{invitation.groupName}</p>
                        <p className="truncate text-[10px] text-[#8E8E98]">Invited by {invitation.inviterName}</p>
                      </div>
                      <button type="button" disabled={Boolean(busyGroupInviteId)} onClick={async () => {
                        if (!onAcceptGroupInvitation) return;
                        setBusyGroupInviteId(invitation.id);
                        try { await onAcceptGroupInvitation(invitation.id, invitation.groupId); }
                        finally { setBusyGroupInviteId(null); }
                      }} className="rounded-lg bg-[#198754] px-3 py-2 text-[11px] font-semibold text-white disabled:opacity-50">
                        {busyGroupInviteId === invitation.id ? 'Joining…' : 'Accept'}
                      </button>
                      <button type="button" disabled={Boolean(busyGroupInviteId)} onClick={async () => {
                        if (!onDeclineGroupInvitation) return;
                        setBusyGroupInviteId(invitation.id);
                        try { await onDeclineGroupInvitation(invitation.id, invitation.groupId); }
                        finally { setBusyGroupInviteId(null); }
                      }} className="rounded-lg border border-[#DDDDE3] px-3 py-2 text-[11px] font-semibold dark:border-[#33333D] disabled:opacity-50">
                        {busyGroupInviteId === invitation.id ? 'Working…' : 'Decline'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {/* Outgoing Requests */}
            <div>
              <h3 className="text-xs font-bold text-[#6E6E77] dark:text-[#9E9EA8] uppercase tracking-wider mb-3">
                Sent Requests ({outgoingRequests.length})
              </h3>
              {outgoingRequests.length === 0 ? (
                <div className="p-6 text-center bg-white dark:bg-[#121217] rounded-2xl border border-[#E5E5EB] dark:border-[#22222A] text-xs text-[#8E8E98]">
                  No pending sent requests.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {outgoingRequests.map(({ user, friendship }) => (
                    <div
                      key={friendship.id}
                      className="p-4 rounded-2xl bg-white dark:bg-[#121217] border border-[#E5E5EB] dark:border-[#22222A] flex items-center justify-between gap-3 shadow-2xs"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar photoURL={user.photoURL} name={user.displayName} size="md" />
                        <div className="min-w-0">
                          <h4 className="truncate text-xs font-semibold text-[#202020] dark:text-white sm:text-sm">
                            <Link to={`/profile/${user.uid}`}>{user.displayName}</Link>
                          </h4>
                          <p className="text-[11px] text-[#8E8E98] truncate">
                            Pending confirmation...
                          </p>
                        </div>
                      </div>

                      <button
                        onClick={() => onCancelFriendRequest(friendship.id)}
                        className="px-3 py-1.5 rounded-xl text-xs font-medium text-[#8E8E98] hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeSubTab === 'blocked' && (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-[#202020] dark:text-white">Blocked accounts</h3>
            {blockedConnections.length === 0 ? (
              <div className="rounded-2xl border border-[#E5E5EB] dark:border-[#22222A] bg-white dark:bg-[#121217] p-8 text-center text-xs text-[#8E8E98]">
                You have no blocked accounts.
              </div>
            ) : blockedConnections.map(({ relationship, user }) => (
              <div key={relationship.id} className="flex items-center gap-3 rounded-xl border border-[#E5E5EB] dark:border-[#22222A] bg-white dark:bg-[#121217] p-3">
                <UserAvatar photoURL={user.photoURL} name={user.displayName} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-[#202020] dark:text-white">
                    <Link to={`/profile/${user.uid}`}>{user.displayName}</Link>
                  </p>
                  <p className="truncate text-[10px] text-[#8E8E98]">@{user.username}</p>
                </div>
                <button
                  type="button"
                  disabled={unblockingId === relationship.id}
                  onClick={async () => {
                    if (!window.confirm(`Unblock ${user.displayName}?`)) return;
                    setUnblockingId(relationship.id);
                    try {
                      await onRemoveFriendship(relationship.id);
                    } finally {
                      setUnblockingId(null);
                    }
                  }}
                  className="rounded-lg border border-[#DDDDE3] dark:border-[#33333D] px-3 py-2 text-[11px] font-semibold disabled:opacity-50"
                >
                  {unblockingId === relationship.id ? 'Unblocking…' : 'Unblock'}
                </button>
              </div>
            ))}
          </div>
        )}

        {/* TAB 3: SUGGESTED USERS & MUTUAL FRIENDS */}
        {activeSubTab === 'suggestions' && (
          <div>
            <div className="mb-4">
              <h3 className="text-xs font-bold text-[#6E6E77] dark:text-[#9E9EA8] uppercase tracking-wider">
                People You May Know
              </h3>
              <p className="text-xs text-[#8E8E98]">
                Recommended based on mutual friends, reading tastes, and active literary discussions.
              </p>
            </div>

            {suggestions.length === 0 ? (
              <div className="text-center py-16 bg-white dark:bg-[#121217] rounded-2xl border border-[#E5E5EB] dark:border-[#22222A] text-xs text-[#8E8E98]">
                No new suggestions at this time.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {suggestions.map((item) => (
                  <div
                    key={item.user.uid}
                    className="p-4 rounded-2xl bg-white dark:bg-[#121217] border border-[#E5E5EB] dark:border-[#22222A] flex items-center justify-between gap-3 shadow-2xs hover:border-[#E43136]/50 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <UserAvatar photoURL={item.user.photoURL} name={item.user.displayName} size="md" />
                      <div className="min-w-0">
                        <h4 className="truncate text-xs font-semibold text-[#202020] dark:text-white sm:text-sm">
                          <Link to={`/profile/${item.user.uid}`}>{item.user.displayName}</Link>
                        </h4>
                        <div className="flex items-center gap-1.5 text-[11px] text-[#E43136] font-medium">
                          <Sparkles className="w-3 h-3" />
                          <span>{item.reason}</span>
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={() => onSendFriendRequest(item.user)}
                      className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white bg-[#E43136] hover:bg-[#D92D32] transition-colors cursor-pointer inline-flex items-center gap-1 shadow-2xs shrink-0"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Add Friend</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: SEARCH USERS */}
        {activeSubTab === 'search' && (
          <div className="space-y-4">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9E9EA8]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search readers by name or @username..."
                className="w-full pl-10 pr-4 py-2.5 text-xs sm:text-sm rounded-2xl bg-white dark:bg-[#161620] border border-[#DDDDE3] dark:border-[#2A2A38] text-[#202020] dark:text-[#F4F4F6] focus:ring-2 focus:ring-[#E43136] outline-none shadow-2xs"
                autoFocus
              />
            </div>

            {searchQuery.trim() === '' ? (
              <div className="text-center py-12 text-xs text-[#8E8E98]">
                Type in the search bar above to discover readers and authors.
              </div>
            ) : searchResults.length === 0 ? (
              <div className="text-center py-12 text-xs text-[#8E8E98]">
                No users found matching "{searchQuery}".
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {searchResults.map((user) => {
                  const status = getRelationshipStatus(user.uid);
                  const { count: mutualCount } = computeMutualFriends(
                    currentUserId,
                    user.uid,
                    friendships,
                    allUsers
                  );

                  return (
                    <div
                      key={user.uid}
                      className="p-4 rounded-2xl bg-white dark:bg-[#121217] border border-[#E5E5EB] dark:border-[#22222A] flex items-center justify-between gap-3 shadow-2xs"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar photoURL={user.photoURL} name={user.displayName} size="md" />
                        <div className="min-w-0">
                          <h4 className="truncate text-xs font-semibold text-[#202020] dark:text-white sm:text-sm">
                            <Link to={`/profile/${user.uid}`}>{user.displayName}</Link>
                          </h4>
                          <p className="text-[11px] text-[#8E8E98] truncate">
                            @{user.username}
                          </p>
                          {mutualCount > 0 && (
                            <p className="text-[10px] text-[#E43136] font-medium">
                              {mutualCount} mutual friend{mutualCount > 1 ? 's' : ''}
                            </p>
                          )}
                        </div>
                      </div>

                      <div>
                        {status === 'accepted' ? (
                          <button
                            onClick={() => onStartChat(user)}
                            className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#FFF3F4] text-[#E43136] dark:bg-[#E43136]/15 hover:bg-[#E43136] hover:text-white transition-colors cursor-pointer inline-flex items-center gap-1"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>Chat</span>
                          </button>
                        ) : status === 'pending' ? (
                          <span className="text-xs text-[#8E8E98] font-medium px-2 py-1 bg-black/5 dark:bg-white/5 rounded-lg">
                            Request Pending
                          </span>
                        ) : (
                          <button
                            onClick={() => onSendFriendRequest(user)}
                            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white bg-[#E43136] hover:bg-[#D92D32] transition-colors cursor-pointer inline-flex items-center gap-1 shadow-2xs"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            <span>Add Friend</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
