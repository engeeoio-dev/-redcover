import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Link, Navigate, useLocation, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { collection, doc, getDoc, onSnapshot, query, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { Book, Follow, Friendship, Moment, PinnedMomentsVisibility, ActivityVisibility, ProfileVisibility, OnlineStatusVisibility, UserProfile } from '../models/types';
import {
  Edit3,
  UserPlus,
  UserCheck,
  MessageSquare,
  Ban,
  Flame,
  Award,
  Bell,
  Bookmark,
  Eye,
  Pin,
  Plus,
  Settings2,
  CheckCheck,
  Check,
  Shield,
  Database,
  RefreshCw,
  LogOut,
  Upload,
  Sparkles,
  AlertTriangle,
  Trash2,
  ChevronRight,
  User,
  X,
  Menu,
} from 'lucide-react';
import { useRedcover } from '../contexts/RedcoverContext';
import { defaultDb, db, FIREBASE_PROJECT_INFO, functions } from '../services/firebase/firebaseConfig';
import { normalizeUserDoc, uploadFileToRedcoverStorage } from '../services/firebase/storageService';
import { ImageCropModal } from '../components/common/ImageCropModal';
import { BookCard, BookCover, EmptyState, UserAvatar } from '../components/common/UIPrimitives';
import { ProfileConnectionKind, ProfileConnectionsModal } from '../components/common/ProfileConnectionsModal';
import { MutualFollowersPreview } from '../components/common/MutualFollowersPreview';
import { collapseGraphicNovelSeries } from '../utils/graphicNovelSeries';
import { formatPresenceStatus, subscribeUserPresence, UserPresenceState } from '../services/firebase/presenceService';
import {
  createPinnedMoment,
  MAX_MOMENT_PHOTOS,
  subscribeProfileHighlights,
} from '../services/firebase/momentsService';
import { MomentViewerModal } from '../components/social/MomentViewerModal';
import { bundleNotifications } from '../components/notifications/notificationBundles';
import { MOMENT_BACKGROUNDS, MOMENT_FONTS, parseMomentTextStyle } from '../components/social/momentStyles';

export const ProfilePage: React.FC = () => {
  const { userId } = useParams<{ userId: string }>();
  const navigate = useNavigate();
  const {
    currentUser,
    users,
    books,
    reviews,
    readingProgress,
    follows,
    friendships,
    savedBooks,
    savedMoments,
    likedBooks,
    toggleFollowUser,
    removeFollowerUser,
    sendFriendRequest,
    updateFriendshipStatus,
    removeFriendship,
    blockUser,
    startOrGetChat,
    updateUserProfile,
    toggleSaveBook,
    toggleLikeBook,
    toggleMomentHighlight,
    deleteBook,
    addToast,
  } = useRedcover();
  const [searchParams] = useSearchParams();

  const [liveProfileRecord, setLiveProfileRecord] = useState<ReturnType<typeof normalizeUserDoc> | null>(null);
  const [verifiedConnectionCounts, setVerifiedConnectionCounts] = useState<{
    uid: string; followersCount: number; followingCount: number; friendsCount: number;
  } | null>(null);
  const [profileLookupReady, setProfileLookupReady] = useState(false);
  useEffect(() => {
    setLiveProfileRecord(null);
    setProfileLookupReady(!userId);
    if (!userId) return;
    let appletReady = false;
    let defaultReady = false;
    let active = true;
    const finishIfReady = () => { if (active && appletReady && defaultReady) setProfileLookupReady(true); };
    const unsubApplet = onSnapshot(doc(db, 'users', userId), (snapshot) => {
      appletReady = true;
      if (snapshot.exists() && active) setLiveProfileRecord(normalizeUserDoc(snapshot.id, snapshot.data()));
      finishIfReady();
    }, () => { appletReady = true; finishIfReady(); });
    const unsubDefault = onSnapshot(doc(defaultDb, 'users', userId), (snapshot) => {
      defaultReady = true;
      if (snapshot.exists() && active) setLiveProfileRecord((previous) => previous || normalizeUserDoc(snapshot.id, snapshot.data()));
      finishIfReady();
    }, () => { defaultReady = true; finishIfReady(); });
    return () => { active = false; unsubApplet(); unsubDefault(); };
  }, [userId]);

  const targetUid = userId || currentUser?.uid;
  const profileUser = useMemo(
    () => {
      if (!targetUid) return null;
      const record = liveProfileRecord || users.find((u) => u.uid === targetUid) || (currentUser?.uid === targetUid ? currentUser : null);
      if (record) return record;
      const authoredBooks = books.filter((book) => book.authorId === targetUid);
      const authorBook = authoredBooks[0];
      if (!authorBook) return null;
      return {
        uid: targetUid,
        username: authorBook.authorUsername || `reader_${targetUid.slice(0, 6)}`,
        displayName: authorBook.authorName || 'Independent Author',
        photoURL: authorBook.authorAvatar || '', coverURL: '', bio: '',
        followersCount: 0, followingCount: 0, booksCount: authoredBooks.length,
        streakDays: 0, points: 0, isOnline: false,
        showOnlineStatus: true, publicActivity: true, role: 'author' as const,
        createdAt: authorBook.createdAt, updatedAt: authorBook.updatedAt,
      };
    },
    [users, targetUid, currentUser, liveProfileRecord, books]
  );

  useEffect(() => {
    if (!targetUid || !currentUser) {
      setVerifiedConnectionCounts(null);
      return;
    }
    let active = true;
    setVerifiedConnectionCounts(null);
    const getCounts = httpsCallable<{ userId: string }, { followersCount: number; followingCount: number; friendsCount: number }>(functions, 'getPublicProfileConnectionCounts');
    void getCounts({ userId: targetUid }).then(({ data }) => {
      if (active) setVerifiedConnectionCounts({ uid: targetUid, ...data });
    }).catch((error) => console.warn('Could not refresh public reader connection counts:', error));
    return () => { active = false; };
  }, [targetUid, currentUser?.uid, profileUser?.updatedAt]);

  const [activeTab, setActiveTab] = useState<
    'overview' | 'books' | 'reviews' | 'activity' | 'about' | 'followers' | 'following' | 'friends' | 'saved-moments'
  >('overview');
  const [profileHighlights, setProfileHighlights] = useState<Moment[]>([]);
  const [momentViewerQueue, setMomentViewerQueue] = useState<{ list: Moment[]; index: number; mode: 'pinned' | 'saved' } | null>(null);
  const [showPinPicker, setShowPinPicker] = useState(false);
  const [pinPickerTab, setPinPickerTab] = useState<'saved' | 'upload'>('saved');
  const [newPinText, setNewPinText] = useState('');
  const [newPinPhotos, setNewPinPhotos] = useState<File[]>([]);
  const [newPinPreviews, setNewPinPreviews] = useState<string[]>([]);
  const [uploadingPin, setUploadingPin] = useState(false);
  const [showPinSettings, setShowPinSettings] = useState(false);
  const [pinBusyId, setPinBusyId] = useState('');
  const [pinVisibilitySaving, setPinVisibilitySaving] = useState(false);

  useEffect(() => {
    const urls = newPinPhotos.map((file) => URL.createObjectURL(file));
    setNewPinPreviews(urls);
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [newPinPhotos]);

  useEffect(() => {
    if (!targetUid) {
      setProfileHighlights([]);
      return;
    }
    return subscribeProfileHighlights(
      targetUid,
      (list) => setProfileHighlights(list.filter((m) => m.authorId === targetUid)),
      () => setProfileHighlights([])
    );
  }, [targetUid]);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [usernameInput, setUsernameInput] = useState('');
  const [bioInput, setBioInput] = useState('');
  const [photoURLInput, setPhotoURLInput] = useState('');
  const [coverURLInput, setCoverURLInput] = useState('');
  const [cropTarget, setCropTarget] = useState<{ file: File; field: 'avatar' | 'cover' } | null>(null);
  const [relationshipBusy, setRelationshipBusy] = useState<'follow' | 'friend' | ''>('');
  const [connectionsModal, setConnectionsModal] = useState<ProfileConnectionKind | null>(null);
  const [profilePhotoPreviewOpen, setProfilePhotoPreviewOpen] = useState(false);
  const [fetchedConnectionProfiles, setFetchedConnectionProfiles] = useState<Record<string, UserProfile>>({});
  const [profileFollows, setProfileFollows] = useState<Follow[]>([]);
  const [profileFriendships, setProfileFriendships] = useState<Friendship[]>([]);
  const avatarFileInputRef = useRef<HTMLInputElement>(null);
  const [livePresence, setLivePresence] = useState<UserPresenceState | null>(null);
  const [, setPresenceClock] = useState(0);

  useEffect(() => {
    if (!targetUid) {
      setLivePresence(null);
      return;
    }
    setLivePresence(null);
    return subscribeUserPresence(targetUid, setLivePresence);
  }, [targetUid]);

  useEffect(() => {
    const timer = window.setInterval(() => setPresenceClock((value) => value + 1), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const profilePresence = formatPresenceStatus(
    livePresence,
    undefined,
    profileUser?.showOnlineStatus ?? true
  );

  const displayedConnectionCounts = verifiedConnectionCounts && verifiedConnectionCounts.uid === profileUser?.uid
    ? verifiedConnectionCounts
    : {
        uid: profileUser?.uid || '',
        followersCount: profileUser?.followersCount || 0,
        followingCount: profileUser?.followingCount || 0,
        friendsCount: profileUser?.friendsCount || 0,
      };

  // Load public followers/following/friends directly for the viewed profile
  useEffect(() => {
    setProfileFollows([]);
    setProfileFriendships([]);
    if (!targetUid || !currentUser) return;
    let followersDocs: Follow[] = [];
    let followingDocs: Follow[] = [];
    let reqFriendsDocs: Friendship[] = [];
    let recFriendsDocs: Friendship[] = [];

    const syncFollows = () => {
      const map = new Map<string, Follow>();
      [...followersDocs, ...followingDocs].forEach((f) => map.set(f.id, f));
      setProfileFollows(Array.from(map.values()));
    };
    const syncFriends = () => {
      const map = new Map<string, Friendship>();
      [...reqFriendsDocs, ...recFriendsDocs].forEach((fr) => map.set(fr.id, fr));
      setProfileFriendships(Array.from(map.values()));
    };
    const mapFollow = (id: string, data: Record<string, any>): Follow => ({
      id,
      followerId: String(data.followerId || ''),
      followingId: String(data.followingId || ''),
      followerName: String(data.followerName || ''),
      followingName: String(data.followingName || ''),
      createdAt: typeof data.createdAt?.toDate === 'function' ? data.createdAt.toDate().toISOString() : String(data.createdAt || ''),
    });
    const mapFriendship = (id: string, data: Record<string, any>): Friendship => ({
      id,
      requesterId: String(data.requesterId || ''),
      receiverId: String(data.receiverId || ''),
      requesterName: String(data.requesterName || ''),
      receiverName: String(data.receiverName || ''),
      requesterAvatar: String(data.requesterAvatar || ''),
      receiverAvatar: String(data.receiverAvatar || ''),
      status: data.status || 'accepted',
      createdAt: typeof data.createdAt?.toDate === 'function' ? data.createdAt.toDate().toISOString() : String(data.createdAt || ''),
      updatedAt: typeof data.updatedAt?.toDate === 'function' ? data.updatedAt.toDate().toISOString() : String(data.updatedAt || ''),
    });

    const unsubIn = onSnapshot(
      query(collection(db, 'follows'), where('followingId', '==', targetUid)),
      (snap) => {
        followersDocs = snap.docs.map((d) => mapFollow(d.id, d.data()));
        syncFollows();
      },
      (err) => console.warn('Could not list profile followers:', err)
    );
    const unsubOut = onSnapshot(
      query(collection(db, 'follows'), where('followerId', '==', targetUid)),
      (snap) => {
        followingDocs = snap.docs.map((d) => mapFollow(d.id, d.data()));
        syncFollows();
      },
      (err) => console.warn('Could not list profile following:', err)
    );
    const unsubFrReq = onSnapshot(
      query(collection(db, 'friendships'), where('requesterId', '==', targetUid), where('status', '==', 'accepted')),
      (snap) => {
        reqFriendsDocs = snap.docs.map((d) => mapFriendship(d.id, d.data()));
        syncFriends();
      },
      (err) => console.warn('Could not list profile friendships (req):', err)
    );
    const unsubFrRec = onSnapshot(
      query(collection(db, 'friendships'), where('receiverId', '==', targetUid), where('status', '==', 'accepted')),
      (snap) => {
        recFriendsDocs = snap.docs.map((d) => mapFriendship(d.id, d.data()));
        syncFriends();
      },
      (err) => console.warn('Could not list profile friendships (rec):', err)
    );
    return () => {
      unsubIn();
      unsubOut();
      unsubFrReq();
      unsubFrRec();
    };
  }, [targetUid, currentUser?.uid]);

  const combinedFollows = useMemo(() => {
    const map = new Map<string, Follow>();
    [...follows, ...profileFollows].forEach((f) => map.set(f.id, f));
    return Array.from(map.values());
  }, [follows, profileFollows]);

  const combinedFriendships = useMemo(() => {
    const map = new Map<string, Friendship>();
    [...friendships, ...profileFriendships].forEach((fr) => map.set(fr.id, fr));
    return Array.from(map.values());
  }, [friendships, profileFriendships]);

  // Resolve real user profiles for followers/following/friends missing from the directory listener
  useEffect(() => {
    if (!profileUser) return;
    const knownUids = new Set(users.map((u) => u.uid));
    const missing = new Set<string>();
    combinedFollows.forEach((f) => {
      if (f.followingId === profileUser.uid && !knownUids.has(f.followerId) && !fetchedConnectionProfiles[f.followerId]) {
        missing.add(f.followerId);
      }
      if (f.followerId === profileUser.uid && !knownUids.has(f.followingId) && !fetchedConnectionProfiles[f.followingId]) {
        missing.add(f.followingId);
      }
    });
    combinedFriendships.forEach((fr) => {
      if (fr.status === 'accepted' && (fr.requesterId === profileUser.uid || fr.receiverId === profileUser.uid)) {
        const fid = fr.requesterId === profileUser.uid ? fr.receiverId : fr.requesterId;
        if (!knownUids.has(fid) && !fetchedConnectionProfiles[fid]) {
          missing.add(fid);
        }
      }
    });
    if (missing.size === 0) return;
    let active = true;
    const ids = Array.from(missing).slice(0, 30);
    void Promise.all(
      ids.map(async (uid) => {
        try {
          const snap = await getDoc(doc(db, 'users', uid));
          if (snap.exists()) return normalizeUserDoc(snap.id, snap.data());
          const defSnap = await getDoc(doc(defaultDb, 'users', uid));
          if (defSnap.exists()) return normalizeUserDoc(defSnap.id, defSnap.data());
        } catch {}
        return null;
      })
    ).then((results) => {
      if (!active) return;
      const found: Record<string, UserProfile> = {};
      results.forEach((profile) => {
        if (profile) found[profile.uid] = profile;
      });
      if (Object.keys(found).length > 0) {
        setFetchedConnectionProfiles((prev) => ({ ...prev, ...found }));
      }
    });
    return () => { active = false; };
  }, [profileUser?.uid, combinedFollows, combinedFriendships, users, fetchedConnectionProfiles]);

  if (!profileUser) {
    if (!profileLookupReady) return <div className="mx-auto mt-12 max-w-lg rounded-2xl border border-[#333345] bg-[#121729] p-8 text-center text-sm text-[#BFC9E5]">Loading reader profile…</div>;
    return (
      <EmptyState
        title="Profile Not Found"
        description="This reader or author profile could not be found."
        actionLabel="Explore Community"
        actionTo="/search"
      />
    );
  }

  const isSelf = currentUser?.uid === profileUser.uid;
  const isFollowing = follows.some(
    (f) => f.followerId === currentUser?.uid && f.followingId === profileUser.uid
  );
  const profileFriendship = friendships.find(
    (friendship) =>
      (friendship.requesterId === currentUser?.uid && friendship.receiverId === profileUser.uid) ||
      (friendship.requesterId === profileUser.uid && friendship.receiverId === currentUser?.uid)
  );
  const friendActionLabel = !profileFriendship
    ? 'Add Friend'
    : profileFriendship.status === 'accepted'
    ? 'Friends'
    : profileFriendship.status === 'blocked'
    ? 'Blocked'
    : profileFriendship.status === 'rejected'
    ? 'Add Friend'
    : profileFriendship.requesterId === currentUser?.uid
    ? 'Request sent'
    : 'Accept request';
  const resolveConnectionUser = (uid: string, fallbackName?: string, fallbackAvatar?: string): UserProfile => {
    const existing = users.find((user) => user.uid === uid) || fetchedConnectionProfiles[uid];
    if (existing) return existing;
    const now = new Date().toISOString();
    return {
      uid,
      displayName: fallbackName || 'Reader',
      username: `user_${uid.slice(-6)}`,
      photoURL: fallbackAvatar || '',
      coverURL: '',
      bio: '',
      followersCount: 0,
      followingCount: 0,
      booksCount: 0,
      streakDays: 0,
      points: 0,
      isOnline: false,
      showOnlineStatus: true,
      publicActivity: true,
      role: 'user',
      createdAt: now,
      updatedAt: now,
    };
  };
  const followerUsers: UserProfile[] = combinedFollows
    .filter((follow) => follow.followingId === profileUser.uid)
    .map((follow) => resolveConnectionUser(follow.followerId, follow.followerName));
  const followingUsers: UserProfile[] = combinedFollows
    .filter((follow) => follow.followerId === profileUser.uid)
    .map((follow) => resolveConnectionUser(follow.followingId, follow.followingName));
  const friendUsers: UserProfile[] = combinedFriendships
    .filter(
      (friendship) =>
        friendship.status === 'accepted' &&
        (friendship.requesterId === profileUser.uid || friendship.receiverId === profileUser.uid)
    )
    .map((friendship) => {
      const isRequester = friendship.requesterId === profileUser.uid;
      const friendId = isRequester ? friendship.receiverId : friendship.requesterId;
      const friendName = isRequester ? friendship.receiverName : friendship.requesterName;
      const friendAvatar = isRequester ? friendship.receiverAvatar : friendship.requesterAvatar;
      return resolveConnectionUser(friendId, friendName, friendAvatar);
    });
  const currentViewerFriendIds = new Set(
    friendships
      .filter(
        (friendship) =>
          friendship.status === 'accepted' &&
          (friendship.requesterId === currentUser?.uid || friendship.receiverId === currentUser?.uid)
      )
      .map((friendship) =>
        friendship.requesterId === currentUser?.uid ? friendship.receiverId : friendship.requesterId
      )
  );
  const targetFollowerIds = new Set(
    combinedFollows.filter((follow) => follow.followingId === profileUser.uid).map((follow) => follow.followerId)
  );
  const mutualFollowers = !isSelf && currentUser
    ? users.filter((user) => currentViewerFriendIds.has(user.uid) && targetFollowerIds.has(user.uid))
    : [];
  const userPublishedBooks = collapseGraphicNovelSeries(
    books.filter((b) => b.authorId === profileUser.uid && b.status === 'published')
  );
  const userReviews = reviews.filter((r) => r.userId === profileUser.uid);
  const userActivity = isSelf ? readingProgress : [];
  const savedSet = new Set(savedBooks.map((s) => s.bookId));
  const likedSet = new Set(likedBooks.map((l) => l.bookId));
  const profilePeople =
    activeTab === 'followers'
      ? followerUsers
      : activeTab === 'following'
      ? followingUsers
      : friendUsers;

  const openEditModal = () => {
    setDisplayNameInput(profileUser.displayName);
    setUsernameInput(profileUser.username);
    setBioInput(profileUser.bio);
    setPhotoURLInput(profileUser.photoURL);
    setCoverURLInput(profileUser.coverURL);
    setEditModalOpen(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateUserProfile({
      displayName: displayNameInput,
      username: usernameInput,
      bio: bioInput,
      photoURL: photoURLInput,
      coverURL: coverURLInput,
    });
    setEditModalOpen(false);
  };

  const handleProfileImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'avatar' | 'cover'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (field === 'avatar') setProfilePhotoPreviewOpen(false);
    setCropTarget({ file, field });
  };

  const handleSaveCroppedImage = async (file: File) => {
    if (!cropTarget) return;
    const field = cropTarget.field;
    try {
      const url = await uploadFileToRedcoverStorage('profile_media', profileUser.uid, file);
      if (field === 'avatar') {
        setPhotoURLInput(url);
        await updateUserProfile({ photoURL: url });
      } else {
        setCoverURLInput(url);
        await updateUserProfile({ coverURL: url });
      }
      setCropTarget(null);
    } catch {
      addToast('Could not upload image.', 'error');
      throw new Error('Could not upload image. Check your connection and try again.');
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-0 sm:space-y-8">
      {/* 12.1 Profile Header */}
      <div className="bg-white dark:bg-[#16161A] rounded-2xl border border-[#DDDDE3] dark:border-[#2C2C35] overflow-hidden">
        <div
          style={
            profileUser.coverURL
              ? { backgroundImage: `url(${profileUser.coverURL})`, backgroundSize: 'cover', backgroundPosition: 'center' }
              : undefined
          }
          className="relative h-36 sm:h-48 bg-gradient-to-r from-[#FBE5E8] via-[#FFF3F4] to-[#FBE5E8] dark:from-[#2D1619] dark:to-[#16161A]"
        >
          {isSelf && (
            <Link
              to="/settings"
              aria-label="Settings"
              title="Settings"
              className="absolute top-3 right-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-md border border-white/20 hover:bg-black/55 transition-colors"
            >
              <Menu className="w-5 h-5" />
            </Link>
          )}
        </div>

        <div className="px-4 sm:px-8 pb-5 sm:pb-6 -mt-10 flex flex-col justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex items-end gap-4 sm:gap-5">
              <button type="button" onClick={() => setProfilePhotoPreviewOpen(true)} aria-label="View profile photo" className="relative w-fit rounded-full ring-4 ring-white transition hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-violet-500 dark:ring-[#16161A]">
                <UserAvatar user={profileUser} size="xl" showPresence />
                {isSelf && <span className="absolute bottom-0 right-0 grid h-7 w-7 place-items-center rounded-full border-2 border-white bg-[#E43136] text-white dark:border-[#16161A]"><Edit3 className="h-3.5 w-3.5" /></span>}
              </button>
              <div className="flex items-end gap-3 pb-1 sm:gap-5 sm:pb-1">
                {[
                  { kind: 'followers' as const, label: 'Followers', count: displayedConnectionCounts.followersCount },
                  { kind: 'following' as const, label: 'Following', count: displayedConnectionCounts.followingCount },
                  { kind: 'friends' as const, label: 'Friends', count: displayedConnectionCounts.friendsCount },
                ].map((stat) => (
                  <button
                    key={stat.kind}
                    type="button"
                    onClick={() => setConnectionsModal(stat.kind)}
                    aria-label={`View ${stat.count} ${stat.label.toLowerCase()}`}
                    className="group flex min-w-[54px] flex-col items-center rounded-xl px-1.5 py-1 text-center transition hover:bg-[#F0EDFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:hover:bg-white/10"
                  >
                    <span className="text-base font-extrabold leading-tight text-[#211D3A] group-hover:text-violet-600 dark:text-white dark:group-hover:text-cyan-300">{stat.count.toLocaleString()}</span>
                    <span className="text-[10px] font-medium text-[#777782] group-hover:text-violet-600 dark:text-[#A4A4AE] dark:group-hover:text-cyan-300">{stat.label}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="min-w-0 pt-1">
              <div className="flex items-center gap-2.5">
                <h1 className="font-display text-xl sm:text-2xl font-bold text-[#202020] dark:text-[#F4F4F6]">
                  {profileUser.displayName}
                </h1>
              </div>
              <p className="text-xs text-[#777780] dark:text-[#9E9EA9]">@{profileUser.username}</p>
              <p className="mt-0.5 text-[11px] font-semibold text-[#6E6E77] dark:text-[#A4A4AE]">
                Book · {userPublishedBooks.length}
              </p>
              {(() => {
                if (profileUser.showOnlineStatus === false) return null;
                const viewerUid = currentUser?.uid || '';
                let onlineVis: OnlineStatusVisibility = profileUser.onlineStatusVisibility || 'everyone';
                try {
                  const raw = localStorage.getItem(`rc_privacy_prefs_${profileUser.uid}`);
                  const parsed = raw ? JSON.parse(raw) : null;
                  if (parsed?.onlineStatusVisibility) onlineVis = parsed.onlineStatusVisibility;
                } catch {}
                const isAcceptedFriend = profileFriendship?.status === 'accepted';
                const ownerFollowsViewer =
                  Boolean(viewerUid) &&
                  follows.some((f) => f.followerId === profileUser.uid && f.followingId === viewerUid);
                const canSeeOnline =
                  isSelf ||
                  onlineVis === 'everyone' ||
                  (onlineVis === 'following_friends' && (ownerFollowsViewer || isAcceptedFriend)) ||
                  (onlineVis === 'friends' && isAcceptedFriend);
                if (!canSeeOnline) return null;
                return (
                  <p className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-[#777780] dark:text-[#A4A4AE]" aria-live="polite">
                    <span className={`h-2 w-2 rounded-full ${profilePresence.isOnline ? 'bg-emerald-500' : 'bg-[#A4A4AE]'}`} />
                    {profilePresence.text}
                  </p>
                );
              })()}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSelf ? (
              <button
                type="button"
                onClick={openEditModal}
                className="py-2 px-4 rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] hover:border-[#E43136] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit Profile
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={relationshipBusy !== ''}
                  onClick={async () => {
                    if (relationshipBusy) return;
                    setRelationshipBusy('follow');
                    try {
                      await toggleFollowUser(profileUser);
                    } finally {
                      setRelationshipBusy('');
                    }
                  }}
                  className={`py-2 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                    isFollowing
                      ? 'bg-[#F1F1F4] dark:bg-[#1F1F26] text-[#202020] dark:text-[#F4F4F6]'
                      : 'bg-[#E43136] text-white hover:bg-[#B9272D]'
                  }`}
                >
                  {relationshipBusy === 'follow' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : isFollowing ? <UserCheck className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                  {relationshipBusy === 'follow' ? 'Updating…' : isFollowing ? 'Following' : 'Follow'}
                </button>
                <button
                  type="button"
                  disabled={relationshipBusy !== '' || ['accepted', 'blocked'].includes(profileFriendship?.status || '') || (profileFriendship?.status === 'pending' && profileFriendship.requesterId === currentUser?.uid)}
                  onClick={async () => {
                    if (!currentUser) {
                      navigate('/auth');
                      return;
                    }
                    if (relationshipBusy) return;
                    setRelationshipBusy('friend');
                    try {
                      if (!profileFriendship || profileFriendship.status === 'rejected') {
                        await sendFriendRequest(profileUser);
                      } else if (profileFriendship.status !== 'pending' || profileFriendship.requesterId === currentUser.uid) {
                        return;
                      } else {
                        await updateFriendshipStatus(profileFriendship.id, 'accepted');
                      }
                    } finally {
                      setRelationshipBusy('');
                    }
                  }}
                  className="py-2 px-4 rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] hover:border-[#E43136] text-xs font-semibold cursor-pointer disabled:cursor-default disabled:opacity-60"
                >
                  {relationshipBusy === 'friend' ? 'Updating…' : friendActionLabel}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const cid = await startOrGetChat(profileUser);
                      navigate(`/hub/chats?chatId=${cid}`, { replace: true });
                    } catch {
                      navigate('/auth');
                    }
                  }}
                  className="py-2 px-4 rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] hover:border-[#E43136] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Message
                </button>
                <button
                  type="button"
                  onClick={() => blockUser(profileUser)}
                  aria-label="Block user"
                  className="p-2 rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] text-[#777780] hover:text-[#D9363E] cursor-pointer"
                >
                  <Ban className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>

        <div className="px-4 sm:px-8 pb-5 sm:pb-6 space-y-5">
          <p className="text-sm text-[#202020] dark:text-[#F4F4F6] max-w-2xl">{profileUser.bio}</p>
          <MutualFollowersPreview targetName={profileUser.displayName} people={mutualFollowers} />
        </div>
      </div>

      {(() => {
        const viewerUid = currentUser?.uid || '';
        let profileVis: ProfileVisibility = profileUser.profileVisibility || 'public';
        try {
          const raw = localStorage.getItem(`rc_privacy_prefs_${profileUser.uid}`);
          const parsed = raw ? JSON.parse(raw) : null;
          if (parsed?.profileVisibility) profileVis = parsed.profileVisibility;
        } catch {}
        const isAcceptedFriend = profileFriendship?.status === 'accepted';
        const ownerFollowsViewer =
          Boolean(viewerUid) &&
          follows.some((f) => f.followerId === profileUser.uid && f.followingId === viewerUid);
        const isLockedPrivateProfile =
          !isSelf && profileVis === 'private' && !ownerFollowsViewer && !isAcceptedFriend;
        if (isLockedPrivateProfile) {
          return (
            <div className="rounded-2xl border border-[#DDDDE3] dark:border-[#2C2C35] bg-white dark:bg-[#16161A] p-8 text-center space-y-2">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#E43136]/10 text-[#E43136]">
                <Ban className="h-5 w-5" />
              </div>
              <h3 className="text-sm font-bold text-[#202020] dark:text-white">This Account is Private</h3>
              <p className="text-xs text-[#777780] dark:text-[#9E9EA9] max-w-sm mx-auto">
                Only people {profileUser.displayName} follows and accepted friends can view their books, pinned moments, and activity.
              </p>
            </div>
          );
        }
        return null;
      })()}

      {/* Public Pinned Moments (+ Add & Visibility Settings for owner) */}
      {(() => {
        const viewerUid = currentUser?.uid || '';
        const mergedPinnedMap = new Map<string, Moment>();
        profileHighlights.forEach((m) => mergedPinnedMap.set(m.id, m));
        if (isSelf && viewerUid) {
          savedMoments
            .filter((m) => m.authorId === viewerUid && (m.highlightedBy || []).includes(viewerUid))
            .forEach((m) => mergedPinnedMap.set(m.id, m));
        }
        const displayedPinnedMoments = Array.from(mergedPinnedMap.values()).sort(
          (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
        );

        const visibility: PinnedMomentsVisibility = profileUser.pinnedMomentsVisibility || 'everyone';
        const isAcceptedFriend = profileFriendship?.status === 'accepted';
        const viewerFollowsOwner = isFollowing;
        const ownerFollowsViewer =
          Boolean(viewerUid) &&
          follows.some((f) => f.followerId === profileUser.uid && f.followingId === viewerUid);

        const canViewPinned =
          isSelf ||
          visibility === 'everyone' ||
          (visibility === 'network' && (viewerFollowsOwner || ownerFollowsViewer || isAcceptedFriend)) ||
          (visibility === 'following_friends' && (ownerFollowsViewer || isAcceptedFriend)) ||
          (visibility === 'friends' && isAcceptedFriend);

        if (!isSelf && (!canViewPinned || displayedPinnedMoments.length === 0)) return null;

        const visibilityOptions: { value: PinnedMomentsVisibility; label: string; desc: string }[] = [
          { value: 'everyone', label: 'Everyone', desc: 'Visible to all users on your profile' },
          { value: 'network', label: 'Followers, Following & Friends', desc: 'Anyone connected with you' },
          { value: 'following_friends', label: 'Following & Friends', desc: 'People you follow and friends' },
          { value: 'friends', label: 'Friends only', desc: 'Only accepted friends' },
        ];

        const activeVisLabel =
          visibilityOptions.find((o) => o.value === visibility)?.label || 'Everyone';

        const handleVisibilityChange = async (next: PinnedMomentsVisibility) => {
          setPinVisibilitySaving(true);
          try {
            await updateUserProfile({ pinnedMomentsVisibility: next });
            setShowPinSettings(false);
            addToast(`Pinned Moments visibility: ${visibilityOptions.find((o) => o.value === next)?.label}`, 'success');
          } catch {
            addToast('Could not update visibility setting.', 'error');
          } finally {
            setPinVisibilitySaving(false);
          }
        };

        return (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <Pin className="h-4 w-4 shrink-0 text-[#E43136]" />
                <h2 className="font-display text-sm font-semibold text-[#202020] dark:text-[#F4F4F6] truncate">
                  Pinned Moments{displayedPinnedMoments.length > 0 ? ` (${displayedPinnedMoments.length})` : ''}
                </h2>
              </div>
              {isSelf && (
                <div className="relative flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowPinSettings((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#DDDDE3] dark:border-[#2C2C35] px-2.5 py-1 text-[11px] font-medium text-[#4E4E59] dark:text-[#C9C9D2] hover:border-[#E43136] cursor-pointer"
                    title="Who can see your Pinned Moments"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{activeVisLabel}</span>
                  </button>
                  {showPinSettings && (
                    <div className="absolute right-0 top-full z-30 mt-1.5 w-64 rounded-xl border border-[#DDDDE3] bg-white p-1.5 shadow-xl dark:border-[#2C2C35] dark:bg-[#16161A]">
                      <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#777780] dark:text-[#9E9EA9]">
                        Who can see Pinned Moments
                      </p>
                      {visibilityOptions.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={pinVisibilitySaving}
                          onClick={() => void handleVisibilityChange(opt.value)}
                          className={`flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer disabled:opacity-50 ${
                            visibility === opt.value
                              ? 'bg-[#E43136]/10 text-[#E43136]'
                              : 'hover:bg-[#F4F4F6] dark:hover:bg-[#23232B] text-[#202020] dark:text-[#F4F4F6]'
                          }`}
                        >
                          <span className="min-w-0">
                            <span className="block text-xs font-semibold">{opt.label}</span>
                            <span className="block text-[10px] text-[#777780] dark:text-[#9E9EA9]">{opt.desc}</span>
                          </span>
                          {visibility === opt.value && <Check className="h-3.5 w-3.5 shrink-0 mt-0.5" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-3 overflow-x-auto pb-1 no-scrollbar">
              {isSelf && (
                <button
                  type="button"
                  onClick={() => {
                    setPinPickerTab('saved');
                    setShowPinPicker(true);
                  }}
                  className="flex w-[72px] shrink-0 flex-col items-center gap-1.5 cursor-pointer group"
                >
                  <div className="flex h-[64px] w-[64px] items-center justify-center rounded-full border-2 border-dashed border-[#C7C7D1] bg-[#F8F8FA] text-[#4E4E59] transition-colors group-hover:border-[#E43136] group-hover:text-[#E43136] dark:border-[#3A3A44] dark:bg-[#1C1C23] dark:text-[#C9C9D2]">
                    <Plus className="h-6 w-6" />
                  </div>
                  <span className="w-full truncate text-center text-[10px] font-medium text-[#4E4E59] dark:text-[#C9C9D2]">
                    Add Pin
                  </span>
                </button>
              )}
              {displayedPinnedMoments.map((m, idx) => {
                const styled = parseMomentTextStyle(m.text);
                const bgObj = MOMENT_BACKGROUNDS.find((b) => b.id === styled.bgId) || MOMENT_BACKGROUNDS[0];
                const fontObj = MOMENT_FONTS.find((f) => f.id === styled.fontId) || MOMENT_FONTS[0];
                return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMomentViewerQueue({ list: displayedPinnedMoments, index: idx, mode: 'pinned' })}
                  className="flex w-[72px] shrink-0 flex-col items-center gap-1.5 cursor-pointer group"
                >
                  <div className="h-[64px] w-[64px] rounded-full bg-gradient-to-tr from-[#E43136] via-[#F06A5A] to-[#F5B14C] p-[2px]">
                    <div
                      className="flex h-full w-full items-center justify-center overflow-hidden rounded-full border-2 border-white dark:border-[#16161A]"
                      style={!m.photos[0] ? { background: bgObj.css } : { backgroundColor: '#140E12' }}
                    >
                      {m.photos[0] ? (
                        <img src={m.photos[0]} alt="Pinned moment" className="h-full w-full object-cover" />
                      ) : (
                        <span
                          className={`line-clamp-2 px-1.5 text-center text-[9px] leading-tight ${fontObj.className}`}
                          style={{ color: styled.textColor, fontFamily: fontObj.fontFamily }}
                        >
                          {styled.cleanText || 'Pinned'}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="w-full truncate text-center text-[10px] font-medium text-[#4E4E59] dark:text-[#C9C9D2]">
                    {new Date(m.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                  </span>
                </button>
                );
              })}
            </div>
          </section>
        );
      })()}

      {/* 12.3 Profile Tabs */}
      <div className="flex items-center gap-2 border-b border-[#DDDDE3] dark:border-[#2C2C35] pb-3 overflow-x-auto no-scrollbar">
        {(
          [
            { id: 'overview', label: 'Overview' },
            ...(isSelf
              ? [{
                  id: 'saved-moments' as const,
                  label: `Saved Moments (${
                    savedMoments.filter(
                      (m) =>
                        m.authorId === currentUser?.uid &&
                        !(m.highlightedBy || []).includes(currentUser?.uid || '')
                    ).length
                  })`,
                }]
              : []),
            { id: 'reviews', label: `Reviews (${userReviews.length})` },
            ...(isSelf || (() => {
              let actVis: ActivityVisibility = profileUser.activityVisibility || (profileUser.publicActivity ? 'public' : 'private');
              try {
                const raw = localStorage.getItem(`rc_privacy_prefs_${profileUser.uid}`);
                const parsed = raw ? JSON.parse(raw) : null;
                if (parsed?.activityVisibility) actVis = parsed.activityVisibility;
              } catch {}
              const viewerIsFriend = friendships.some(
                (f) => f.status === 'accepted' && ((f.requesterId === currentUser?.uid && f.receiverId === profileUser.uid) || (f.requesterId === profileUser.uid && f.receiverId === currentUser?.uid))
              );
              const viewerFollows = follows.some(
                (f) => f.followerId === currentUser?.uid && f.followingId === profileUser.uid
              );
              if (actVis === 'public') return true;
              if (actVis === 'friends_followers') return viewerIsFriend || viewerFollows;
              if (actVis === 'friends') return viewerIsFriend;
              return false;
            })()
              ? [{ id: 'activity' as const, label: 'Reading Activity' }]
              : []),
            { id: 'followers', label: `Followers (${displayedConnectionCounts.followersCount})` },
            { id: 'following', label: `Following (${displayedConnectionCounts.followingCount})` },
            { id: 'friends', label: `Friends (${displayedConnectionCounts.friendsCount})` },
            { id: 'about', label: 'About' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`py-2 px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === tab.id
                ? 'bg-[#E43136] text-white'
                : 'text-[#777780] hover:text-[#202020] dark:hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'saved-moments' && isSelf && (() => {
        const mySavedMoments = savedMoments.filter(
          (m) =>
            m.authorId === currentUser?.uid &&
            !(m.highlightedBy || []).includes(currentUser?.uid || '')
        );
        return (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold inline-flex items-center gap-2">
                <Bookmark className="w-4 h-4 text-[#E43136]" />
                Saved Moments
              </h2>
              <span className="text-xs text-[#777780] dark:text-[#A4A4AE]">Only visible to you</span>
            </div>
            {mySavedMoments.length > 0 ? (
              <div className="grid grid-cols-3 gap-2 sm:gap-3 max-w-xl">
                {mySavedMoments.map((m, idx) => {
                  const styled = parseMomentTextStyle(m.text);
                  const bgObj = MOMENT_BACKGROUNDS.find((b) => b.id === styled.bgId) || MOMENT_BACKGROUNDS[0];
                  const fontObj = MOMENT_FONTS.find((f) => f.id === styled.fontId) || MOMENT_FONTS[0];
                  return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMomentViewerQueue({ list: mySavedMoments, index: idx, mode: 'saved' })}
                    className="group relative aspect-[3/4] overflow-hidden rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] text-left cursor-pointer"
                    style={!m.photos[0] ? { background: bgObj.css } : { backgroundColor: '#0A0A0D' }}
                  >
                    {m.photos[0] ? (
                      <img
                        src={m.photos[0]}
                        alt="Saved moment"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center p-3 text-center">
                        <p
                          className={`line-clamp-5 text-xs ${fontObj.className}`}
                          style={{ color: styled.textColor, fontFamily: fontObj.fontFamily }}
                        >
                          {styled.cleanText || 'Moment'}
                        </p>
                      </div>
                    )}
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-2">
                      <p className="truncate text-[10px] font-medium text-white/85">
                        {new Date(m.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                  </button>
                  );
                })}
              </div>
            ) : (
              <EmptyState
                title="No Saved Moments Yet"
                description="Unpinned saved moments appear here. Pinning a moment moves it to your Pinned Moments row."
              />
            )}
          </section>
        );
      })()}

      {(activeTab === 'followers' || activeTab === 'following' || activeTab === 'friends') && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-semibold capitalize">{activeTab}</h2>
          {profilePeople.length > 0 ? (
            <div className="divide-y divide-[#F1F1F4] rounded-xl border border-[#DDDDE3] bg-white dark:divide-[#2C2C35] dark:border-[#2C2C35] dark:bg-[#16161A]">
              {profilePeople.map((person) => (
                <Link
                  key={person.uid}
                  to={`/profile/${person.uid}`}
                  className="flex items-center gap-3 p-3 hover:bg-[#FAFAFB] dark:hover:bg-[#1E1E24]"
                >
                  <UserAvatar user={person} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-[#202020] dark:text-[#F4F4F6]">
                      {person.displayName}
                    </span>
                    <span className="block truncate text-xs text-[#777780] dark:text-[#9E9EA9]">
                      @{person.username}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#9E9EA9]" />
                </Link>
              ))}
            </div>
          ) : (
            <EmptyState title={`No ${activeTab} yet`} description="People will appear here as your community grows." />
          )}
        </section>
      )}

      {(activeTab === 'overview' || activeTab === 'books') && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-semibold">Published Books</h2>
            {isSelf && (
              <Link
                to="/create"
                className="text-xs font-semibold text-[#E43136] hover:underline"
              >
                Manage My Books
              </Link>
            )}
          </div>
          {userPublishedBooks.length > 0 ? (
            <div className="grid grid-cols-3 gap-2 sm:gap-3 max-w-xl">
              {userPublishedBooks.map((b) => {
                const seriesMeta = b as Book & { _seriesCount?: number; _seriesViews?: number };
                const isSeries = (seriesMeta._seriesCount || 0) > 1 && Boolean(b.seriesId);
                const targetHref = isSeries
                  ? `/series/${encodeURIComponent(b.seriesId || '')}`
                  : `/book/${b.id}`;
                const displayTitle = isSeries ? (b.seriesTitle || b.title) : b.title;
                const displayCover = isSeries ? (b.seriesCoverURL || b.coverURL) : b.coverURL;
                const displayViews = isSeries ? (seriesMeta._seriesViews ?? b.views ?? 0) : (b.views ?? 0);

                return (
                  <div key={b.id} className="relative group/book min-w-0">
                    <Link to={targetHref} className="block min-w-0 space-y-1">
                      <div className="relative aspect-[2/3] w-full">
                        {isSeries && (
                          <>
                            <div className="pointer-events-none absolute inset-x-2 -top-1 bottom-1 rounded-md border border-[#DDDDE3] bg-white/70 dark:border-[#3A3A44] dark:bg-[#23232B]" />
                            <div className="pointer-events-none absolute inset-x-1 -top-0.5 bottom-0.5 rounded-md border border-[#DDDDE3] bg-white/90 dark:border-[#3A3A44] dark:bg-[#1C1C23]" />
                          </>
                        )}
                        <div className="relative h-full w-full overflow-hidden rounded-lg border border-[#DDDDE3] dark:border-[#2C2C35] bg-[#16161A]">
                          <BookCover
                            book={{ ...b, coverURL: displayCover, title: displayTitle }}
                            className="h-full w-full object-cover"
                          />
                          {isSeries && (
                            <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                              {seriesMeta._seriesCount} parts
                            </span>
                          )}
                        </div>
                      </div>
                      <p className="truncate text-[11px] sm:text-xs font-medium leading-tight text-[#202020] dark:text-[#F4F4F6]">
                        {displayTitle}
                      </p>
                      <div className="flex items-center gap-1 text-[10px] text-[#777780] dark:text-[#9E9EA9]">
                        <Eye className="h-3 w-3 shrink-0" />
                        <span className="truncate">{displayViews.toLocaleString()}</span>
                      </div>
                    </Link>
                    {isSelf && deleteBook && (
                      <button
                        type="button"
                        onClick={async (e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (window.confirm(`Delete ${b.contentType === 'graphic_novel' ? 'series' : 'book'} "${b.title}"? This cannot be undone.`)) {
                            try {
                              await deleteBook(b.id, { deleteWholeSeries: b.contentType === 'graphic_novel' });
                            } catch (err) {
                              console.error('Failed to delete book:', err);
                            }
                          }
                        }}
                        title="Delete book"
                        aria-label={`Delete ${b.title}`}
                        className="absolute top-1.5 left-1.5 z-10 p-1 rounded-md bg-red-600/90 text-white shadow hover:bg-red-700 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState
              title="No Published Books Yet"
              description={`${profileUser.displayName} hasn't published any books yet.`}
            />
          )}
        </section>
      )}

      {activeTab === 'reviews' && (
        <section className="space-y-3">
          {userReviews.length > 0 ? (
            userReviews.map((rev) => (
              <div
                key={rev.id}
                className="bg-white dark:bg-[#16161A] rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] p-4"
              >
                <Link to={`/book/${rev.bookId}`} className="text-sm font-semibold hover:text-[#E43136]">
                  {rev.bookTitle}
                </Link>
                <p className="text-xs text-[#777780] mt-1">{rev.text}</p>
              </div>
            ))
          ) : (
            <EmptyState title="No Reviews" description="No public reviews posted yet." />
          )}
        </section>
      )}

      {activeTab === 'activity' && (
        <section className="space-y-3">
          {userActivity.length > 0 ? (
            userActivity.map((act) => (
              <div
                key={act.id}
                className="bg-white dark:bg-[#16161A] rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] p-4 flex items-center justify-between"
              >
                <div>
                  <Link to={`/book/${act.bookId}`} className="text-sm font-semibold hover:text-[#E43136]">
                    {act.bookTitle}
                  </Link>
                  <p className="text-xs text-[#777780]">
                    Chapter {act.currentChapter} of {act.totalChapters} ({act.percentage}% completed)
                  </p>
                </div>
                <Link to={`/read/${act.bookId}`} className="text-xs font-semibold text-[#E43136]">
                  Open Book →
                </Link>
              </div>
            ))
          ) : (
            <EmptyState title="No Public Activity" description="Reading activity will appear here." />
          )}
        </section>
      )}

      {activeTab === 'about' && (
        <div className="bg-white dark:bg-[#16161A] rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] p-6 space-y-2 text-sm">
          <p>
            <strong>Display Name:</strong> {profileUser.displayName}
          </p>
          <p>
            <strong>Username:</strong> @{profileUser.username}
          </p>
          <p>
            <strong>Bio:</strong> {profileUser.bio}
          </p>
          <p>
            <strong>Joined Redcover:</strong> {new Date(profileUser.createdAt).toLocaleDateString()}
          </p>
        </div>
      )}

      {/* 12.4 Edit Profile Modal */}
      {editModalOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center bg-black/65 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-profile-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setEditModalOpen(false);
          }}
        >
          <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-[2rem] border border-white/10 bg-white shadow-2xl dark:bg-[#111116] sm:max-w-2xl sm:rounded-[2rem]">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#ECECF0] bg-white/95 px-5 py-4 backdrop-blur-xl dark:border-[#292932] dark:bg-[#111116]/95 sm:px-6">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#E43136]">Profile settings</p>
                <h3 id="edit-profile-title" className="mt-0.5 font-display text-lg font-bold">Edit profile</h3>
              </div>
              <button type="button" onClick={() => setEditModalOpen(false)} className="flex h-10 w-10 items-center justify-center rounded-full border border-[#E5E5EB] text-[#777780] hover:border-[#E43136] hover:text-[#E43136] dark:border-[#34343F]" aria-label="Close edit profile">
                ×
              </button>
            </div>

            <form onSubmit={handleSaveProfile}>
              <div className="relative h-28 overflow-hidden bg-gradient-to-r from-[#17171D] via-[#2A181B] to-[#17171D] sm:h-36">
                {coverURLInput && <img src={coverURLInput} alt="Profile cover preview" className="h-full w-full object-cover" />}
                <div className="absolute inset-0 bg-gradient-to-t from-black/35 to-transparent" />
                <label className="absolute bottom-3 right-3 inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-white/20 bg-black/55 px-3 text-xs font-semibold text-white backdrop-blur-xl">
                  <Upload className="h-3.5 w-3.5" />
                  Change cover
                  <input type="file" accept="image/*" onChange={(e) => handleProfileImageUpload(e, 'cover')} className="hidden" />
                </label>
              </div>

              <div className="-mt-10 px-5 sm:px-6">
                <div className="relative w-fit rounded-full border-4 border-white bg-white dark:border-[#111116] dark:bg-[#111116]">
                  <UserAvatar user={{ ...profileUser, photoURL: photoURLInput }} size="lg" showPresence={false} />
                  <label className="absolute bottom-0 right-0 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border-2 border-white bg-[#E43136] text-white shadow-lg dark:border-[#111116]" aria-label="Change profile avatar">
                    <Upload className="h-3.5 w-3.5" />
                    <input type="file" accept="image/*" onChange={(e) => handleProfileImageUpload(e, 'avatar')} className="hidden" />
                  </label>
                </div>
              </div>

              <div className="space-y-5 px-5 pb-5 pt-4 sm:px-6 sm:pb-6">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold mb-1">Display Name</label>
                  <input
                    type="text"
                    required
                    value={displayNameInput}
                    onChange={(e) => setDisplayNameInput(e.target.value)}
                    className="w-full py-2 px-3 rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] bg-transparent text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Username</label>
                  <input
                    type="text"
                    required
                    value={usernameInput}
                    onChange={(e) => setUsernameInput(e.target.value)}
                    className="w-full py-2 px-3 rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] bg-transparent text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Bio</label>
                <textarea
                  rows={3}
                  value={bioInput}
                  onChange={(e) => setBioInput(e.target.value)}
                  className="w-full py-2 px-3 rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] bg-transparent text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#ECECF0] pt-4 dark:border-[#292932]">
                <button
                  type="button"
                  onClick={() => setEditModalOpen(false)}
                  className="min-h-11 rounded-xl border border-[#E5E5EB] px-4 text-xs font-semibold text-[#777780] cursor-pointer dark:border-[#34343F]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-11 rounded-xl bg-[#E43136] px-5 text-xs font-semibold text-white cursor-pointer shadow-lg shadow-[#E43136]/20"
                >
                  Save Changes
                </button>
              </div>
              </div>
            </form>
          </div>
        </div>
      )}
      {profilePhotoPreviewOpen && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-in fade-in duration-150" onMouseDown={(event) => { if (event.target === event.currentTarget) setProfilePhotoPreviewOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-label="Profile photo preview" className="relative w-full max-w-md rounded-3xl border border-white/15 bg-[#15151B] p-4 text-white shadow-2xl animate-in zoom-in-95 duration-200">
            <button type="button" onClick={() => setProfilePhotoPreviewOpen(false)} aria-label="Close profile photo" className="absolute right-3 top-3 z-10 rounded-full bg-black/50 p-2 text-white/80 hover:bg-black/70"><X className="h-4 w-4" /></button>
            {profileUser.photoURL ? (
              <img src={profileUser.photoURL} alt={`${profileUser.displayName}'s profile photo`} className="mx-auto aspect-square max-h-[min(68vh,440px)] w-full rounded-2xl object-cover" />
            ) : (
              <div className="mx-auto grid aspect-square max-h-[min(68vh,440px)] w-full place-items-center rounded-2xl bg-gradient-to-br from-cyan-500 via-violet-500 to-pink-500 text-7xl font-bold">{profileUser.displayName.slice(0, 1).toUpperCase()}</div>
            )}
            <div className="mt-4 flex items-center justify-between gap-3">
              <div className="min-w-0"><p className="truncate text-sm font-bold">{profileUser.displayName}</p><p className="truncate text-xs text-white/60">@{profileUser.username}</p></div>
              {isSelf && <button type="button" onClick={() => avatarFileInputRef.current?.click()} className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl bg-[#E43136] px-4 text-xs font-semibold text-white hover:bg-[#C92B31]"><Upload className="h-4 w-4" />Change photo</button>}
            </div>
            {isSelf && <input ref={avatarFileInputRef} type="file" accept="image/*" className="sr-only" onChange={(event) => void handleProfileImageUpload(event, 'avatar')} />}
          </section>
        </div>
      )}
      {cropTarget && (
        <ImageCropModal
          file={cropTarget.file}
          kind={cropTarget.field}
          onCancel={() => setCropTarget(null)}
          onSave={handleSaveCroppedImage}
        />
      )}
      {connectionsModal && (
        <ProfileConnectionsModal
          kind={connectionsModal}
          profileName={profileUser.displayName}
          canRemovePeople={isSelf}
          onRemovePerson={async (person) => {
            if (connectionsModal === 'followers') {
              await removeFollowerUser(person.uid);
            } else if (connectionsModal === 'following') {
              await toggleFollowUser(person);
            } else if (connectionsModal === 'friends') {
              const friendship = friendships.find((item) => item.status === 'accepted' && (
                (item.requesterId === profileUser.uid && item.receiverId === person.uid) ||
                (item.receiverId === profileUser.uid && item.requesterId === person.uid)
              ));
              if (friendship) await removeFriendship(friendship.id);
            }
          }}
          people={
            connectionsModal === 'followers'
              ? followerUsers
              : connectionsModal === 'following'
              ? followingUsers
              : connectionsModal === 'friends'
              ? friendUsers
              : undefined
          }
          books={connectionsModal === 'books' ? userPublishedBooks : undefined}
          onClose={() => setConnectionsModal(null)}
        />
      )}

      {showPinPicker && isSelf && currentUser && (() => {
        const unpinnedSaved = savedMoments.filter(
          (m) =>
            m.authorId === currentUser.uid &&
            !(m.highlightedBy || []).includes(currentUser.uid)
        );
        const handleUploadNewPin = async (e: React.FormEvent) => {
          e.preventDefault();
          if (uploadingPin || (!newPinText.trim() && newPinPhotos.length === 0)) return;
          setUploadingPin(true);
          try {
            const created = await createPinnedMoment(currentUser, newPinText, newPinPhotos);
            setProfileHighlights((prev) => [created, ...prev.filter((m) => m.id !== created.id)]);
            setNewPinText('');
            setNewPinPhotos([]);
            setShowPinPicker(false);
            addToast('New moment pinned to your profile!', 'success');
          } catch (err) {
            addToast(err instanceof Error ? err.message : 'Failed to pin moment.', 'error');
          } finally {
            setUploadingPin(false);
          }
        };
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
            <div className="w-full max-w-md rounded-2xl border border-[#DDDDE3] bg-white p-5 shadow-2xl dark:border-[#2C2C35] dark:bg-[#16161A]">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Pin className="h-4 w-4 text-[#E43136]" />
                  <h3 className="font-display text-base font-bold text-[#202020] dark:text-[#F4F4F6]">
                    Add Pinned Moment
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPinPicker(false)}
                  className="rounded-lg p-1.5 text-[#777780] hover:bg-[#F4F4F6] dark:hover:bg-[#23232B] cursor-pointer"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-xl bg-[#F4F4F6] p-1 dark:bg-[#23232B]">
                <button
                  type="button"
                  onClick={() => setPinPickerTab('saved')}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    pinPickerTab === 'saved'
                      ? 'bg-white text-[#202020] shadow-sm dark:bg-[#16161A] dark:text-white'
                      : 'text-[#777780] dark:text-[#A4A4AE]'
                  }`}
                >
                  From Saved ({unpinnedSaved.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPinPickerTab('upload')}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    pinPickerTab === 'upload'
                      ? 'bg-white text-[#202020] shadow-sm dark:bg-[#16161A] dark:text-white'
                      : 'text-[#777780] dark:text-[#A4A4AE]'
                  }`}
                >
                  Upload New
                </button>
              </div>

              {pinPickerTab === 'saved' ? (
                unpinnedSaved.length > 0 ? (
                  <div className="grid max-h-[55vh] grid-cols-3 gap-2 overflow-y-auto pr-1">
                    {unpinnedSaved.map((m) => {
                      const busy = pinBusyId === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setPinBusyId(m.id);
                            try {
                              await toggleMomentHighlight(m.id, true);
                              setShowPinPicker(false);
                            } finally {
                              setPinBusyId('');
                            }
                          }}
                          className="relative aspect-[3/4] overflow-hidden rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] text-left transition-all hover:border-[#E43136] cursor-pointer disabled:opacity-60"
                        >
                          {m.photos[0] ? (
                            <img src={m.photos[0]} alt="Saved moment" className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#140E12] via-[#0A0A0D] to-[#0D111A] p-2 text-center">
                              <p className="line-clamp-4 text-[10px] text-white/90">{m.text || 'Moment'}</p>
                            </div>
                          )}
                          <span className="absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/65 text-white shadow">
                            <Plus className="h-3 w-3" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="py-8 text-center">
                    <p className="text-sm font-medium text-[#202020] dark:text-[#F4F4F6]">No unpinned saved moments</p>
                    <p className="mt-1 text-xs text-[#777780] dark:text-[#9E9EA9]">
                      Use “Upload New” to add photos directly to Pinned Moments.
                    </p>
                  </div>
                )
              ) : (
                <form onSubmit={(e) => void handleUploadNewPin(e)} className="space-y-3">
                  <textarea
                    value={newPinText}
                    onChange={(e) => setNewPinText(e.target.value)}
                    placeholder="Write a caption (optional if adding photos)..."
                    rows={3}
                    maxLength={1000}
                    className="w-full resize-none rounded-xl border border-[#DDDDE3] bg-[#F8F8FA] p-3 text-xs text-[#202020] focus:border-[#E43136] focus:outline-none dark:border-[#2C2C35] dark:bg-[#1C1C23] dark:text-white"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    {newPinPreviews.map((url, idx) => (
                      <div key={url} className="relative h-16 w-16 overflow-hidden rounded-lg border border-[#DDDDE3] dark:border-[#2C2C35]">
                        <img src={url} alt="Preview" className="h-full w-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setNewPinPhotos((prev) => prev.filter((_, i) => i !== idx))}
                          className="absolute top-0.5 right-0.5 rounded-full bg-black/75 p-0.5 text-white cursor-pointer"
                          aria-label="Remove photo"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                    {newPinPhotos.length < MAX_MOMENT_PHOTOS && (
                      <label className="flex h-16 w-16 flex-col items-center justify-center rounded-lg border-2 border-dashed border-[#C7C7D1] text-[#777780] hover:border-[#E43136] hover:text-[#E43136] dark:border-[#3A3A44] cursor-pointer">
                        <Upload className="h-4 w-4" />
                        <span className="mt-0.5 text-[9px] font-medium">Photo</span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={(e) => {
                            const files = Array.from(e.target.files || []);
                            if (files.length === 0) return;
                            setNewPinPhotos((prev) => [...prev, ...files].slice(0, MAX_MOMENT_PHOTOS));
                            e.target.value = '';
                          }}
                        />
                      </label>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={uploadingPin || (!newPinText.trim() && newPinPhotos.length === 0)}
                    className="w-full rounded-xl bg-[#E43136] py-2.5 text-xs font-semibold text-white hover:bg-[#B9272D] disabled:opacity-50 cursor-pointer"
                  >
                    {uploadingPin ? 'Uploading & Pinning...' : 'Pin to Profile'}
                  </button>
                </form>
              )}
            </div>
          </div>
        );
      })()}

      {momentViewerQueue && momentViewerQueue.list[momentViewerQueue.index] && (
        <MomentViewerModal
          moment={momentViewerQueue.list[momentViewerQueue.index]}
          momentsQueue={momentViewerQueue.list}
          initialQueueIndex={momentViewerQueue.index}
          viewerMode={momentViewerQueue.mode}
          onClose={() => setMomentViewerQueue(null)}
          currentUserId={currentUser?.uid || ''}
        />
      )}
    </div>
  );
};

export const NotificationsPage: React.FC = () => {
  const {
    notifications,
    friendships,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    updateFriendshipStatus,
    acceptGroupInvitation,
    declineGroupInvitation,
    addToast,
  } = useRedcover();
  const navigate = useNavigate();
  const [section, setSection] = useState<'all' | 'requests' | 'comments' | 'books' | 'system'>('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [clearingAll, setClearingAll] = useState(false);

  const getSection = (n: (typeof notifications)[number]) => {
    if (n.category === 'system' || n.type === 'system_announcement') return 'system';
    if (n.type === 'book_comment' || n.type === 'comment_reply') return 'comments';
    if (n.category === 'books' || n.type === 'book_like' || n.type === 'reading_invite') return 'books';
    if (n.type === 'friend_request' || n.type === 'group_invite' || n.actionState === 'pending') return 'requests';
    return 'all';
  };

  const filtered = useMemo(() => {
    const bySection = section === 'all' ? notifications : notifications.filter((n) => getSection(n) === section);
    return unreadOnly ? bySection.filter((n) => !n.read) : bySection;
  }, [notifications, section, unreadOnly]);

  const bundled = useMemo(() => bundleNotifications(filtered), [filtered]);

  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  const handleClearAll = async () => {
    if (clearingAll || notifications.length === 0) return;
    setClearingAll(true);
    try {
      await Promise.allSettled(notifications.map((n) => deleteNotification(n.id)));
      addToast('All notifications cleared.', 'info');
    } finally {
      setClearingAll(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <span>Notifications</span>
            {unreadCount > 0 && (
              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-[#E43136] text-white">
                {unreadCount} new
              </span>
            )}
          </h1>
          <p className="text-xs text-[#777780]">Real-time updates from your Redcover community</p>
        </div>
        <div className="flex items-center gap-2">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={markAllRead => void markAllNotificationsRead()}
              className="py-2 px-3 rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] text-xs font-semibold inline-flex items-center gap-1.5 hover:border-[#E43136] cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5 text-[#E43136]" />
              Mark all read
            </button>
          )}
          {notifications.length > 0 && (
            <button
              type="button"
              disabled={clearingAll}
              onClick={() => void handleClearAll()}
              className="py-2 px-3 rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] text-xs font-semibold text-[#777780] hover:text-[#E43136] hover:border-[#E43136] cursor-pointer disabled:opacity-50"
            >
              {clearingAll ? 'Clearing…' : 'Clear all'}
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
        {(['all', 'requests', 'comments', 'books', 'system'] as const).map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSection(cat)}
            className={`py-2 px-3.5 rounded-lg text-xs font-semibold capitalize shrink-0 cursor-pointer transition-colors ${
              section === cat
                ? 'bg-[#E43136] text-white'
                : 'bg-white dark:bg-[#16161A] border border-[#DDDDE3] dark:border-[#2C2C35] hover:border-[#E43136]'
            }`}
          >
            {cat}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setUnreadOnly((v) => !v)}
          className={`ml-auto py-2 px-3.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
            unreadOnly
              ? 'bg-[#202027] text-white dark:bg-white dark:text-[#15151A]'
              : 'bg-white dark:bg-[#16161A] border border-[#DDDDE3] dark:border-[#2C2C35]'
          }`}
        >
          Unread
        </button>
      </div>

      {bundled.length > 0 ? (
        <div className="space-y-2.5">
          {bundled.map((bundle) => {
            const n = bundle.primary;
            const pendingFriendReq =
              n.type === 'friend_request'
                ? friendships.find(
                    (f) =>
                      f.status === 'pending' &&
                      f.receiverId === n.recipientId &&
                      (f.id === n.targetId || f.requesterId === n.actorId)
                  )
                : undefined;

            return (
              <div
                key={bundle.key}
                onClick={() => {
                  const unreadItems = bundle.items.filter((i) => !i.read);
                  if (unreadItems.length > 0) {
                    void Promise.allSettled(unreadItems.map((i) => markNotificationRead(i.id)));
                  }
                  if (bundle.destination) navigate(bundle.destination);
                }}
                className={`p-4 rounded-xl border flex items-start justify-between gap-3 transition-colors cursor-pointer ${
                  !bundle.unread
                    ? 'bg-white dark:bg-[#16161A] border-[#DDDDE3] dark:border-[#2C2C35] hover:border-[#E43136]/40'
                    : 'bg-[#FFF3F4] dark:bg-[#2D1619] border-[#E43136]/40'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  {n.actorName && n.type !== 'system_announcement' ? (
                    <UserAvatar photoURL={n.actorAvatar} name={n.actorName} size="sm" />
                  ) : (
                    <div className="w-8 h-8 rounded-lg bg-[#E43136]/10 text-[#E43136] flex items-center justify-center shrink-0">
                      <Bell className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold">{bundle.displayTitle}</h3>
                    <p className="text-xs text-[#777780] dark:text-[#9E9EA9] mt-0.5">{bundle.displayBody}</p>
                    <span className="text-[11px] text-[#777780] mt-1 block">
                      {new Date(n.createdAt).toLocaleString()}
                    </span>

                    {pendingFriendReq && (
                      <div className="mt-2.5 flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          disabled={busyId === n.id}
                          onClick={async () => {
                            setBusyId(n.id);
                            try {
                              await updateFriendshipStatus(pendingFriendReq.id, 'accepted');
                            } finally {
                              setBusyId('');
                            }
                          }}
                          className="px-3 py-1 rounded-lg text-xs font-semibold bg-[#E43136] text-white inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Accept
                        </button>
                        <button
                          type="button"
                          disabled={busyId === n.id}
                          onClick={async () => {
                            setBusyId(n.id);
                            try {
                              await updateFriendshipStatus(pendingFriendReq.id, 'rejected');
                            } finally {
                              setBusyId('');
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg text-xs font-medium text-[#777780] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                        >
                          Decline
                        </button>
                      </div>
                    )}

                    {n.type === 'group_invite' && n.targetId && (
                      <div className="mt-2.5 flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          disabled={busyId === n.id}
                          onClick={async () => {
                            setBusyId(n.id);
                            try {
                              let groupId = '';
                              try {
                                groupId = new URL(n.link, window.location.origin).searchParams.get('groupId') || '';
                              } catch {}
                              await acceptGroupInvitation(n.targetId!, groupId || n.targetId!);
                              await deleteNotification(n.id);
                              if (n.link) navigate(n.link);
                            } finally {
                              setBusyId('');
                            }
                          }}
                          className="px-3 py-1 rounded-lg text-xs font-semibold bg-[#E43136] text-white inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Join Group
                        </button>
                        <button
                          type="button"
                          disabled={busyId === n.id}
                          onClick={async () => {
                            setBusyId(n.id);
                            try {
                              let groupId = '';
                              try {
                                groupId = new URL(n.link, window.location.origin).searchParams.get('groupId') || '';
                              } catch {}
                              await declineGroupInvitation(n.targetId!, groupId || n.targetId!);
                              await deleteNotification(n.id);
                            } finally {
                              setBusyId('');
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg text-xs font-medium text-[#777780] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                        >
                          Decline
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {bundle.unread && <span className="w-2 h-2 rounded-full bg-[#E43136]" />}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void Promise.allSettled(bundle.items.map((i) => deleteNotification(i.id)));
                    }}
                    className="p-1.5 rounded-lg text-[#8E8E98] hover:text-red-500 cursor-pointer"
                    title="Delete notification"
                    aria-label="Delete notification"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title="You're All Caught Up"
          description="New follower alerts, book reviews, and direct messages will appear here in real time."
        />
      )}
    </div>
  );
};

export const SettingsPage: React.FC = () => {
  const {
    currentUser,
    privateInfo,
    theme,
    isAdmin,
    books,
    users,
    friendships,
    removeFriendship,
    realtimeSyncCount,
    lastSyncedAt,
    defaultDbCount,
    setTheme,
    updateUserProfile,
    updatePrivateSettings,
    addToast,
    logout,
  } = useRedcover();

  const [privacyPrefs, setPrivacyPrefs] = useState<{
    activityVisibility: ActivityVisibility;
    profileVisibility: ProfileVisibility;
    onlineStatusVisibility: OnlineStatusVisibility;
  }>(() => {
    const fallbackAct: ActivityVisibility =
      currentUser?.activityVisibility || (currentUser?.publicActivity === false ? 'private' : 'public');
    const fallbackProf: ProfileVisibility = currentUser?.profileVisibility || 'public';
    const fallbackOnline: OnlineStatusVisibility =
      currentUser?.onlineStatusVisibility || (currentUser?.showOnlineStatus === false ? 'nobody' : 'everyone');
    if (!currentUser) {
      return { activityVisibility: fallbackAct, profileVisibility: fallbackProf, onlineStatusVisibility: fallbackOnline };
    }
    try {
      const raw = localStorage.getItem(`rc_privacy_prefs_${currentUser.uid}`);
      const parsed = raw ? JSON.parse(raw) : null;
      return {
        activityVisibility: parsed?.activityVisibility || fallbackAct,
        profileVisibility: parsed?.profileVisibility || fallbackProf,
        onlineStatusVisibility: parsed?.onlineStatusVisibility || fallbackOnline,
      };
    } catch {
      return { activityVisibility: fallbackAct, profileVisibility: fallbackProf, onlineStatusVisibility: fallbackOnline };
    }
  });

  const blockedFriendships = useMemo(() => {
    if (!currentUser) return [];
    return friendships.filter(
      (f) =>
        f.status === 'blocked' &&
        (f.requesterId === currentUser.uid || f.receiverId === currentUser.uid)
    );
  }, [friendships, currentUser]);

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-8">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold">Settings</h1>
        <p className="text-sm text-[#777780]">
          Manage your profile privacy, activity visibility, notifications, and appearance.
        </p>
      </div>

      {/* 1. Account & Activity Shortcuts */}
      {currentUser && (
        <div className="bg-white dark:bg-[#16161A] rounded-2xl border border-[#DDDDE3] dark:border-[#2C2C35] p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <UserAvatar user={currentUser} size="md" showPresence={false} />
              <div className="min-w-0">
                <p className="text-sm font-bold truncate">{currentUser.displayName}</p>
                <p className="text-xs text-[#777780] truncate">
                  @{currentUser.username} {privateInfo?.email ? `· ${privateInfo.email}` : ''}
                </p>
              </div>
            </div>
            <Link
              to={`/profile/${currentUser.uid}`}
              className="shrink-0 px-3 py-1.5 rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] hover:border-[#E43136] text-xs font-semibold"
            >
              View Profile
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-[#F1F1F4] dark:border-[#2C2C35]">
            <Link
              to="/hub/books"
              className="p-3 rounded-xl bg-[#FAFAFB] dark:bg-[#0F0F12] border border-[#EFEFF3] dark:border-[#252530] hover:border-[#E43136] transition-colors"
            >
              <Bookmark className="w-4 h-4 text-[#E43136] mb-1.5" />
              <p className="text-xs font-semibold">Saved Books</p>
              <p className="text-[10px] text-[#777780]">Your library</p>
            </Link>
            <Link
              to={`/profile/${currentUser.uid}`}
              className="p-3 rounded-xl bg-[#FAFAFB] dark:bg-[#0F0F12] border border-[#EFEFF3] dark:border-[#252530] hover:border-[#E43136] transition-colors"
            >
              <Sparkles className="w-4 h-4 text-[#E43136] mb-1.5" />
              <p className="text-xs font-semibold">Saved Moments</p>
              <p className="text-[10px] text-[#777780]">Pins & archive</p>
            </Link>
            <Link
              to="/explore"
              className="p-3 rounded-xl bg-[#FAFAFB] dark:bg-[#0F0F12] border border-[#EFEFF3] dark:border-[#252530] hover:border-[#E43136] transition-colors"
            >
              <Award className="w-4 h-4 text-[#E43136] mb-1.5" />
              <p className="text-xs font-semibold">Discover</p>
              <p className="text-[10px] text-[#777780]">Browse books</p>
            </Link>
            <Link
              to="/hub/history"
              className="p-3 rounded-xl bg-[#FAFAFB] dark:bg-[#0F0F12] border border-[#EFEFF3] dark:border-[#252530] hover:border-[#E43136] transition-colors"
            >
              <Eye className="w-4 h-4 text-[#E43136] mb-1.5" />
              <p className="text-xs font-semibold">History</p>
              <p className="text-[10px] text-[#777780]">Recent reads</p>
            </Link>
          </div>
        </div>
      )}

      {/* Developer / Admin-Only Firebase Diagnostics Card */}
      {isAdmin && (
        <div className="bg-white dark:bg-[#16161A] rounded-2xl border border-[#DDDDE3] dark:border-[#2C2C35] p-6 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <Database className="w-5 h-5 text-[#E43136]" />
              <h2 className="text-base font-semibold">Admin Diagnostics: Firebase (`red-cover`)</h2>
            </div>
            <span className="text-xs font-semibold text-[#268B62]">Connected & Live</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-[#777780] dark:text-[#9E9EA9] font-mono-tabular bg-[#FAFAFB] dark:bg-[#0F0F12] p-4 rounded-xl border border-[#F1F1F4] dark:border-[#2C2C35]">
            <div>Project ID: {FIREBASE_PROJECT_INFO.projectId}</div>
            <div>Storage Bucket: {FIREBASE_PROJECT_INFO.storageBucket}</div>
            <div>Auth Domain: {FIREBASE_PROJECT_INFO.authDomain}</div>
            <div>Live Sync Events: {realtimeSyncCount}</div>
            <div>Total Books Loaded: {books.length}</div>
            <div>Total Users Loaded: {users.length}</div>
            {defaultDbCount > 0 && <div>Default DB Records Bridged: {defaultDbCount}</div>}
            <div>Last Synced: {new Date(lastSyncedAt).toLocaleTimeString()}</div>
          </div>

          <p className="text-xs text-[#777780]">Read-only Firebase connection diagnostics.</p>
        </div>
      )}

      {/* 2. Appearance */}
      <div className="bg-white dark:bg-[#16161A] rounded-2xl border border-[#DDDDE3] dark:border-[#2C2C35] p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold">Appearance</h2>
          <p className="text-xs text-[#777780]">Choose the theme that feels right for Redcover.</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {[
            { id: 'light', label: 'Classic Light', icon: '☀️', desc: 'Clean crisp paper white' },
            { id: 'aurora-dark', label: 'Aurora Dark', icon: '🌌', desc: 'Bright aurora ribbons over deep midnight glass' },
          ].map((t) => {
            const isSelected = theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTheme(t.id as any)}
                className={`p-3 rounded-2xl text-left border transition-all cursor-pointer ${
                  isSelected
                    ? 'border-[#E43136] bg-[#E43136]/10 ring-2 ring-[#E43136]'
                    : 'border-[#DDDDE3] dark:border-[#2C2C35] hover:border-black/30'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-bold flex items-center gap-1.5">
                    <span>{t.icon}</span>
                    <span>{t.label}</span>
                  </span>
                  {isSelected && <span className="w-2 h-2 rounded-full bg-[#E43136]" />}
                </div>
                <p className="text-xs text-[#777780]">{t.desc}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Privacy & Visibility Controls */}
      {currentUser && (
        <div className="bg-white dark:bg-[#16161A] rounded-2xl border border-[#DDDDE3] dark:border-[#2C2C35] p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold">Privacy & Visibility</h2>
            <p className="text-xs text-[#777780]">Control who can view your profile, reading activity, and pinned moments.</p>
          </div>

          {/* Profile Privacy: Public vs Private */}
          <div className="py-2 border-b border-[#F1F1F4] dark:border-[#2C2C35] space-y-2.5">
            <div>
              <p className="text-sm font-medium">Profile Privacy</p>
              <p className="text-xs text-[#777780]">
                Private profiles only show content to people you follow & accepted friends.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'public', label: 'Public Profile', desc: 'Anyone can view' },
                  { id: 'private', label: 'Private Profile', desc: 'Following & friends only' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPrivacyPrefs((p) => ({ ...p, profileVisibility: opt.id }));
                    void updateUserProfile({ profileVisibility: opt.id });
                    addToast(`Profile set to ${opt.label}`, 'success');
                  }}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    privacyPrefs.profileVisibility === opt.id
                      ? 'border-[#E43136] bg-[#E43136]/10'
                      : 'border-[#DDDDE3] dark:border-[#2C2C35] hover:border-black/25'
                  }`}
                >
                  <p className="text-xs font-semibold">{opt.label}</p>
                  <p className="text-[10px] text-[#777780]">{opt.desc}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Activity Visibility */}
          <div className="py-2 border-b border-[#F1F1F4] dark:border-[#2C2C35] space-y-2.5">
            <div>
              <p className="text-sm font-medium">Reading Activity Visibility</p>
              <p className="text-xs text-[#777780]">Choose who can see your Reading Activity tab.</p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  { id: 'public', label: 'Public' },
                  { id: 'friends_followers', label: 'Friends & Followers' },
                  { id: 'friends', label: 'Friends Only' },
                  { id: 'private', label: 'Only Me' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPrivacyPrefs((p) => ({ ...p, activityVisibility: opt.id }));
                    void updateUserProfile({
                      activityVisibility: opt.id,
                      publicActivity: opt.id !== 'private',
                    });
                    addToast(`Reading activity: ${opt.label}`, 'success');
                  }}
                  className={`py-2 px-2.5 rounded-xl border text-xs font-semibold text-center transition-all cursor-pointer ${
                    privacyPrefs.activityVisibility === opt.id
                      ? 'border-[#E43136] bg-[#E43136] text-white'
                      : 'border-[#DDDDE3] dark:border-[#2C2C35] hover:border-black/25'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Pinned Moments Visibility */}
          <div className="py-2 border-b border-[#F1F1F4] dark:border-[#2C2C35] space-y-2.5">
            <div>
              <p className="text-sm font-medium">Pinned Moments Visibility</p>
              <p className="text-xs text-[#777780]">Choose who can see your Pinned Moments on your profile.</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'everyone', label: 'Everyone' },
                  { id: 'network', label: 'Followers, Following & Friends' },
                  { id: 'following_friends', label: 'Following & Friends' },
                  { id: 'friends', label: 'Friends Only' },
                ] as const
              ).map((opt) => {
                const active = (currentUser.pinnedMomentsVisibility || 'everyone') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      void updateUserProfile({ pinnedMomentsVisibility: opt.id });
                      addToast(`Pinned moments: ${opt.label}`, 'success');
                    }}
                    className={`py-2 px-3 rounded-xl border text-xs font-semibold text-left transition-all cursor-pointer ${
                      active
                        ? 'border-[#E43136] bg-[#E43136]/10 text-[#E43136]'
                        : 'border-[#DDDDE3] dark:border-[#2C2C35] hover:border-black/25'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Who can see Online Status */}
          <div className="py-2 space-y-2.5">
            <div>
              <p className="text-sm font-medium">Who Can See Online Status</p>
              <p className="text-xs text-[#777780]">Choose who can see when you are active on Redcover.</p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  { id: 'everyone', label: 'Everyone' },
                  { id: 'following_friends', label: 'Following & Friends' },
                  { id: 'friends', label: 'Friends Only' },
                  { id: 'nobody', label: 'Nobody' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPrivacyPrefs((p) => ({ ...p, onlineStatusVisibility: opt.id }));
                    void updateUserProfile({
                      onlineStatusVisibility: opt.id,
                      showOnlineStatus: opt.id !== 'nobody',
                    });
                    addToast(`Online status: ${opt.label}`, 'success');
                  }}
                  className={`py-2 px-2.5 rounded-xl border text-xs font-semibold text-center transition-all cursor-pointer ${
                    privacyPrefs.onlineStatusVisibility === opt.id
                      ? 'border-[#E43136] bg-[#E43136] text-white'
                      : 'border-[#DDDDE3] dark:border-[#2C2C35] hover:border-black/25'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 4. Notifications & Reminders */}
      {currentUser && (
        <div className="bg-white dark:bg-[#16161A] rounded-2xl border border-[#DDDDE3] dark:border-[#2C2C35] p-5 sm:p-6 space-y-4">
          <h2 className="text-base font-semibold">Notifications & Reminders</h2>

          <div className="py-2 border-b border-[#F1F1F4] dark:border-[#2C2C35] space-y-2.5">
            <p className="text-sm font-medium">Notification Level</p>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'important', label: 'Important' },
                  { id: 'none', label: 'Muted' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    void updatePrivateSettings({ notificationSettings: opt.id });
                    addToast(`Notifications: ${opt.label}`, 'success');
                  }}
                  className={`py-2 px-3 rounded-xl border text-xs font-semibold cursor-pointer transition-all ${
                    (privateInfo?.notificationSettings || 'all') === opt.id
                      ? 'border-[#E43136] bg-[#E43136] text-white'
                      : 'border-[#DDDDE3] dark:border-[#2C2C35] hover:border-black/25'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between py-1">
            <div>
              <p className="text-sm font-medium">Daily Reading Reminders</p>
              <p className="text-xs text-[#777780]">Receive gentle daily reading reminders</p>
            </div>
            <input
              type="checkbox"
              checked={privateInfo?.readingReminders ?? true}
              onChange={(e) => updatePrivateSettings({ readingReminders: e.target.checked })}
              className="w-4 h-4 accent-[#E43136] cursor-pointer"
            />
          </div>
        </div>
      )}

      {/* 5. Blocked Users */}
      {currentUser && (
        <div className="bg-white dark:bg-[#16161A] rounded-2xl border border-[#DDDDE3] dark:border-[#2C2C35] p-5 sm:p-6 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Ban className="w-4 h-4 text-[#E43136]" />
              <h2 className="text-base font-semibold">Blocked Accounts ({blockedFriendships.length})</h2>
            </div>
          </div>
          {blockedFriendships.length === 0 ? (
            <p className="text-xs text-[#777780]">You haven't blocked anyone.</p>
          ) : (
            <div className="divide-y divide-[#F1F1F4] dark:divide-[#2C2C35]">
              {blockedFriendships.map((f) => {
                const otherUid = f.requesterId === currentUser.uid ? f.receiverId : f.requesterId;
                const blockedUser = users.find((u) => u.uid === otherUid);
                return (
                  <div key={f.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <UserAvatar user={blockedUser} name={blockedUser?.displayName || 'User'} size="sm" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{blockedUser?.displayName || 'Reader'}</p>
                        <p className="text-[10px] text-[#777780] truncate">@{blockedUser?.username || otherUid}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await removeFriendship(f.id);
                        addToast('User unblocked.', 'info');
                      }}
                      className="px-3 py-1 rounded-lg border border-[#DDDDE3] dark:border-[#2C2C35] text-xs font-semibold hover:border-[#E43136] hover:text-[#E43136] cursor-pointer"
                    >
                      Unblock
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 6. About, Support & Sign Out */}
      <div className="bg-white dark:bg-[#16161A] rounded-2xl border border-[#DDDDE3] dark:border-[#2C2C35] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to="/about"
            className="py-2 px-3.5 rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] hover:border-[#E43136] text-xs font-semibold"
          >
            About Redcover
          </Link>
          <Link
            to="/contact"
            className="py-2 px-3.5 rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] hover:border-[#E43136] text-xs font-semibold"
          >
            Contact Support
          </Link>
          {isAdmin && (
            <Link
              to="/admin"
              className="py-2 px-4 rounded-xl bg-[#FFF3F4] dark:bg-[#2D1619] text-[#E43136] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Shield className="w-4 h-4" />
              Admin Control Center
            </Link>
          )}
        </div>

        {currentUser && (
          <button
            type="button"
            onClick={logout}
            className="py-2 px-4 rounded-xl bg-[#D9363E] hover:bg-[#B9272D] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        )}
      </div>
    </div>
  );
};

export const AdminPage: React.FC = () => {
  const { isAdmin, users, books, reports, updateBookStatusAdmin, resolveReportAdmin, deleteBook } =
    useRedcover();
  const [adminTab, setAdminTab] = useState<'books' | 'users' | 'reports'>('books');

  if (!isAdmin) {
    return (
      <EmptyState
        title="Administrator Access Required"
        description="The Admin Control Center is restricted to verified Redcover platform administrators."
        actionLabel="Return Home"
        actionTo="/"
      />
    );
  }

  const publishedCount = books.filter((b) => b.status === 'published').length;
  const pendingOrDraftCount = books.filter((b) => b.status !== 'published').length;
  const openReportsCount = reports.filter((r) => r.status === 'open').length;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold">Admin Control Center</h1>
        <p className="text-sm text-[#777780]">
          Real-time platform moderation, catalog governance, and community analytics for `red-cover`.
        </p>
      </div>

      {/* 17.1 Real Backend KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 tabular-nums">
        {[
          { label: 'Registered Users', val: users.length },
          { label: 'Total Books', val: books.length },
          { label: 'Published Books', val: publishedCount },
          { label: 'Draft / Pending', val: pendingOrDraftCount },
          { label: 'Open Reports', val: openReportsCount },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="bg-white dark:bg-[#16161A] rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] p-4"
          >
            <span className="block text-2xl font-bold text-[#202020] dark:text-[#F4F4F6]">
              {kpi.val}
            </span>
            <span className="text-xs text-[#777780]">{kpi.label}</span>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2 border-b border-[#DDDDE3] dark:border-[#2C2C35] pb-3">
        {(
          [
            { id: 'books', label: `Book Management (${books.length})` },
            { id: 'users', label: `User Management (${users.length})` },
            { id: 'reports', label: `Moderation Reports (${reports.length})` },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setAdminTab(t.id)}
            className={`py-2 px-4 rounded-lg text-xs font-semibold cursor-pointer ${
              adminTab === t.id ? 'bg-[#E43136] text-white' : 'text-[#777780]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {adminTab === 'books' && (
        <div className="bg-white dark:bg-[#16161A] rounded-2xl border border-[#DDDDE3] dark:border-[#2C2C35] divide-y divide-[#F1F1F4] dark:divide-[#2C2C35]">
          {books.map((b) => (
            <div key={b.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <Link to={`/book/${b.id}`} className="text-sm font-semibold hover:text-[#E43136]">
                  {b.title}
                </Link>
                <p className="text-xs text-[#777780]">
                  by {b.authorName} · Category: {b.category} · Status:{' '}
                  <strong className="uppercase">{b.status}</strong>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => updateBookStatusAdmin(b.id, 'published')}
                  className="py-1.5 px-3 rounded-lg bg-[#268B62] text-white text-xs font-semibold cursor-pointer"
                >
                  Approve / Publish
                </button>
                <button
                  type="button"
                  onClick={() => updateBookStatusAdmin(b.id, 'removed')}
                  className="py-1.5 px-3 rounded-lg border border-[#DDDDE3] text-xs font-semibold text-[#E6A02C] cursor-pointer"
                >
                  Unpublish
                </button>
                <button
                  type="button"
                  onClick={() => deleteBook(b.id)}
                  className="py-1.5 px-3 rounded-lg bg-[#D9363E] text-white text-xs font-semibold cursor-pointer"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {adminTab === 'users' && (
        <div className="bg-white dark:bg-[#16161A] rounded-2xl border border-[#DDDDE3] dark:border-[#2C2C35] divide-y divide-[#F1F1F4] dark:divide-[#2C2C35]">
          {users.map((u) => (
            <div key={u.uid} className="p-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <UserAvatar user={u} size="sm" />
                <div>
                  <Link to={`/profile/${u.uid}`} className="text-sm font-semibold hover:text-[#E43136]">
                    {u.displayName}
                  </Link>
                  <p className="text-xs text-[#777780]">
                    @{u.username} · Role: {u.role}
                  </p>
                </div>
              </div>
              <Link
                to={`/profile/${u.uid}`}
                className="py-1.5 px-3 rounded-lg border border-[#DDDDE3] text-xs font-semibold"
              >
                Inspect Profile
              </Link>
            </div>
          ))}
        </div>
      )}

      {adminTab === 'reports' &&
        (reports.length > 0 ? (
          <div className="space-y-3">
            {reports.map((rep) => (
              <div
                key={rep.id}
                className="bg-white dark:bg-[#16161A] rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] p-4 flex items-center justify-between gap-4"
              >
                <div>
                  <p className="text-sm font-semibold">
                    [{rep.targetType.toUpperCase()}] {rep.targetTitle}
                  </p>
                  <p className="text-xs text-[#777780]">Reason: {rep.reason}</p>
                  <span className="text-[11px] uppercase font-semibold text-[#E43136]">
                    Status: {rep.status}
                  </span>
                </div>
                {rep.status === 'open' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => resolveReportAdmin(rep.id, 'resolved')}
                      className="py-1.5 px-3 rounded-lg bg-[#268B62] text-white text-xs font-semibold cursor-pointer"
                    >
                      Resolve
                    </button>
                    <button
                      type="button"
                      onClick={() => resolveReportAdmin(rep.id, 'dismissed')}
                      className="py-1.5 px-3 rounded-lg border border-[#DDDDE3] text-xs font-semibold cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title="Zero Open Reports" description="No community reports require moderation." />
        ))}
    </div>
  );
};

export const AuthPage: React.FC = () => {
  const { firebaseUser, authInitialized, loginWithGoogle, theme } = useRedcover();
  const isLight = theme === 'light' || theme === 'aurora-light';
  const navigate = useNavigate();
  const location = useLocation();
  const authState = location.state as { signInRequired?: boolean; from?: string } | null;
  const signInRequired = Boolean(authState?.signInRequired);
  const loginRedirect = authState?.from && !authState.from.startsWith('/auth') && !authState.from.startsWith('/studio/auth') ? authState.from : '/';
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  if (!authInitialized) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center" role="status" aria-live="polite">
        <div
          className={`flex min-w-[280px] flex-col items-center rounded-3xl border px-8 py-8 ${
            isLight
              ? 'border-[#DDDDE3] bg-white text-[#1A1A1F] shadow-xl'
              : 'border-white/15 bg-white/[0.06] text-white/90 shadow-[0_24px_90px_rgba(0,0,0,0.5)] backdrop-blur-3xl'
          }`}
        >
          <span className="mb-4 h-11 w-11 animate-spin rounded-full border-[3px] border-[#E43136]/20 border-t-[#E43136]" />
          <span className="font-semibold text-sm tracking-wide">Preparing Redcover…</span>
        </div>
      </div>
    );
  }
  if (firebaseUser) return <Navigate to={loginRedirect} replace />;

  const handleGoogle = async () => {
    setFormError(null);
    setSubmitting(true);
    try {
      await loginWithGoogle();
      navigate(loginRedirect, { replace: true });
    } catch (error) {
      const raw = error instanceof Error ? error.message : '';
      if (raw.includes('popup-closed-by-user') || raw.includes('cancelled-popup-request')) {
        setFormError('Sign-in popup was closed. Tap "Continue with Google" to try again.');
      } else if (raw.includes('network-request-failed')) {
        setFormError('Network error while connecting to Google. Check your connection and try again.');
      } else {
        setFormError(raw || 'Could not sign in with Google. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={`relative flex min-h-full w-full items-start justify-center overflow-y-auto ${isLight ? 'bg-white text-[#1A1A1F]' : 'bg-[#07070B] text-white'} sm:items-center`}>
      {/* Immersive background artwork & glowing ambient gradients */}
      <img src="/assets/redcover-signin-worlds.png" alt="Readers exploring stories and sharing books on Redcover" className="absolute inset-0 h-full w-full object-cover object-center opacity-40 scale-105 transition-transform duration-1000" fetchPriority="high" />
      <div className={`absolute inset-0 bg-gradient-to-tr ${isLight ? 'from-white via-white/70 to-transparent' : 'from-[#07070B] via-[#07070B]/80 to-transparent'}`} />
      <div className={`absolute -top-32 -left-32 h-72 w-72 sm:h-96 sm:w-96 rounded-full ${isLight ? 'bg-rose-600/10' : 'bg-rose-600/20'} blur-[120px] pointer-events-none`} />
      <div className={`absolute -bottom-32 -right-32 h-72 w-72 sm:h-96 sm:w-96 rounded-full ${isLight ? 'bg-amber-500/10' : 'bg-amber-500/15'} blur-[120px] pointer-events-none`} />

      <main className="relative z-10 mx-auto grid w-full max-w-7xl items-center gap-8 px-4 py-6 sm:gap-10 sm:px-8 sm:py-10 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16 lg:px-14 lg:py-12">
        {/* Left Feature Showcase (moves below the auth card on mobile) */}
        <section className="order-2 max-w-2xl space-y-5 sm:space-y-8 lg:order-1">
          <div className={`inline-flex items-center gap-2.5 sm:gap-3 rounded-full ${isLight ? 'border border-[#DDDDE3] bg-[#F1F1F4]' : 'border border-white/20 bg-white/10'} px-3 sm:px-4 py-1.5 sm:py-2 backdrop-blur-2xl shadow-lg`}>
            <img src="/assets/aistudio/WhatsApp_Image_2026-10-24_at_6.29.36_PM_8a2e5d20.jpeg" alt="" className="h-7 w-7 sm:h-8 sm:w-8 rounded-xl object-cover shadow-inner" />
            <span className={`font-display text-base sm:text-lg font-bold tracking-wide ${isLight ? 'text-[#1A1A1F]' : 'text-white'}`}>Redcover</span>
          </div>

          <div className="space-y-3 sm:space-y-5">
            <div className={`inline-flex items-center gap-2 text-[10px] sm:text-xs font-bold tracking-[0.25em] sm:tracking-[0.3em] ${isLight ? 'text-[#E43136]' : 'text-[#FF777B]'} uppercase`}>
              <Sparkles className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              <span>Read · Write · Connect · Chats</span>
            </div>
            <h1 className={`font-display text-3xl sm:text-5xl lg:text-7xl font-extrabold tracking-tight leading-[1.08] ${isLight ? 'text-[#1A1A1F]' : 'text-white'}`}>
              Where stories come alive.
            </h1>
            <p className={`max-w-xl text-sm sm:text-lg ${isLight ? 'text-[#6E6E77]' : 'text-white/70'} leading-relaxed font-normal`}>
              Immerse yourself in book discovery, independent publishing, direct reader chats, and vibrant reader communities.
            </p>
          </div>

          {/* Interactive Feature Cards */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-4 pt-1 sm:pt-2">
            {[
              { title: 'Read & Explore', desc: 'Discover books across genres' },
              { title: 'Direct Reader Chats', desc: 'Instant DMs, moments & reviews' },
              { title: 'Indie Publishing', desc: 'Publish original books effortlessly' },
              { title: 'Reader Groups', desc: 'Join communities & discussions' },
            ].map((feature, i) => (
              <div key={i} className={`rounded-xl sm:rounded-2xl ${isLight ? 'border-[#DDDDE3] bg-[#F8FAFC]' : 'border-white/10 bg-white/[0.04]'} p-3 sm:p-4 backdrop-blur-xl transition ${isLight ? 'hover:border-[#E43136]/40 hover:bg-[#F1F1F4]' : 'hover:border-white/25 hover:bg-white/[0.08]'}`}>
                <h3 className={`font-display text-xs sm:text-sm font-bold mb-1 ${isLight ? 'text-[#1A1A1F]' : 'text-white'}`}>{feature.title}</h3>
                <p className={`text-[11px] sm:text-xs leading-snug ${isLight ? 'text-[#6E6E77]' : 'text-white/60'}`}>{feature.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Right Authentication Card (shown first on mobile) */}
        <section className={`order-1 mx-auto w-full max-w-md rounded-3xl sm:rounded-[2.5rem] ${isLight ? 'border-[#DDDDE3] bg-white shadow-[0_20px_60px_rgba(0,0,0,0.08)]' : 'border-white/20 bg-[#121217]/85 shadow-[0_30px_120px_rgba(0,0,0,0.7)] backdrop-blur-3xl'} p-5 sm:p-8 lg:order-2 lg:p-9 relative overflow-hidden`}>
          <div className={`absolute top-0 right-0 h-24 w-24 sm:h-32 sm:w-32 ${isLight ? 'bg-gradient-to-bl from-rose-500/10 to-transparent' : 'bg-gradient-to-bl from-rose-500/20 to-transparent'} rounded-bl-full pointer-events-none`} />

          <div className="mb-4 sm:mb-6 flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500/15 to-amber-500/15 border border-[#DDDDE3]/40 text-[#E43136] shadow-inner">
            <User className="h-6 w-6 sm:h-7 sm:w-7" />
          </div>

          <div className="space-y-1.5">
            <p className={`text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.22em] ${isLight ? 'text-[#E43136]' : 'text-[#FF777B]'}`}>Welcome back</p>
            <h2 className={`font-display text-2xl sm:text-3xl font-bold tracking-tight ${isLight ? 'text-[#1A1A1F]' : 'text-white'}`}>Sign in to Redcover</h2>
            <p className={`text-xs sm:text-sm leading-relaxed pt-1 ${isLight ? 'text-[#6E6E77]' : 'text-white/65'}`}>Open your personal library, explore books, and chat with friends instantly.</p>
          </div>

          {signInRequired && !formError && (
            <div
              role="status"
              className={`mt-4 sm:mt-6 rounded-2xl border px-3 sm:px-4 py-2.5 sm:py-3 text-xs leading-relaxed ${
                isLight
                  ? 'border-amber-500/40 bg-amber-50 text-amber-800'
                  : 'border-amber-400/30 bg-amber-400/10 text-amber-200'
              }`}
            >
              <strong className="font-bold">Sign in required.</strong> Please sign in to continue to Redcover.
            </div>
          )}

          {formError && <div role="alert" className={`mt-4 sm:mt-6 rounded-2xl border border-red-500/30 bg-red-500/10 px-3 sm:px-4 py-2.5 sm:py-3 text-xs leading-relaxed ${isLight ? 'text-red-700' : 'text-red-200'}`}>{formError}</div>}

          <button
            type="button"
            onClick={() => void handleGoogle()}
            disabled={submitting}
            className={`group mt-5 sm:mt-7 inline-flex min-h-[3rem] sm:min-h-[3.25rem] w-full items-center justify-center gap-3 sm:gap-3.5 rounded-2xl bg-white px-4 sm:px-5 py-3 sm:py-3.5 text-xs sm:text-sm font-bold text-[#1A1A1F] transition-all duration-200 hover:bg-gray-100 active:scale-[0.98] disabled:cursor-wait disabled:opacity-60 cursor-pointer ${
              isLight ? 'border border-[#D8D8E2] shadow-md hover:shadow-lg' : 'shadow-xl hover:shadow-2xl'
            }`}
          >
            {submitting ? (
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-[#E43136] border-t-transparent" />
            ) : (
              <svg className="h-5 w-5 shrink-0 transition-transform group-hover:scale-110" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18A11 11 0 0 0 1 12c0 1.78.43 3.45 1.18 4.94l2.85-2.22z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84C6.71 7.3 9.14 5.38 12 5.38z" />
              </svg>
            )}
            <span className="tracking-tight">{submitting ? 'Connecting with Google…' : 'Continue with Google'}</span>
          </button>

          <p className={`mt-3.5 sm:mt-5 text-center text-[11px] leading-relaxed ${isLight ? 'text-[#6E6E77]/70' : 'text-white/50'}`}>
            New to Redcover? Your Google sign-in creates your account instantly and securely.
          </p>

          <div className={`mt-4 sm:mt-7 border-t ${isLight ? 'border-[#DDDDE3]' : 'border-white/10'} pt-3.5 sm:pt-5 text-center text-[11px] leading-relaxed ${isLight ? 'text-[#6E6E77]/60' : 'text-white/45'}`}>
            By continuing, you agree to Redcover’s{' '}
            <Link to="/terms" className={`font-medium underline underline-offset-4 transition-colors ${isLight ? 'text-[#E43136] hover:text-[#E43136]' : 'text-white/80 hover:text-white'}`}>Terms of Service</Link>{' '}
            and{' '}
            <Link to="/privacy" className={`font-medium underline underline-offset-4 transition-colors ${isLight ? 'text-[#E43136] hover:text-[#E43136]' : 'text-white/80 hover:text-white'}`}>Privacy Policy</Link>.
          </div>
        </section>
      </main>
    </div>
  );
};
