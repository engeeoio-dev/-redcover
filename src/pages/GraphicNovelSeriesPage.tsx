import React, { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  Eye,
  Heart,
  Layers,
  MessageCircle,
  MessageSquare,
  Pencil,
  Users,
  X,
} from 'lucide-react';
import { useRedcover } from '../contexts/RedcoverContext';
import { BookCover, UserAvatar } from '../components/common/UIPrimitives';
import { CommentThread, LikedByBar } from '../components/social/CommentThread';
import { InviteToReadModal } from '../components/reading/InviteToReadModal';
import { getGraphicNovelSeriesKey } from '../utils/graphicNovelSeries';
import { STUDIO_ORIGIN } from '../config/studio';

export const GraphicNovelSeriesPage: React.FC = () => {
  const { bookId = '' } = useParams();
  const navigate = useNavigate();
  const {
    books,
    booksLoading,
    users,
    socialPosts,
    postLikes,
    postComments,
    likedBooks,
    savedBooks,
    follows,
    currentUser,
    firebaseUser,
    acceptedFriends,
    inviteToReadTogether,
    toggleLikeBook,
    toggleSaveBook,
    toggleFollowUser,
    startOrGetChat,
    addToast,
  } = useRedcover();

  const [showCommentsModal, setShowCommentsModal] = useState(false);
  const [showInviteReadModal, setShowInviteReadModal] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [likeAnimKey, setLikeAnimKey] = useState(0);

  useEffect(() => {
    if (!showCommentsModal) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowCommentsModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [showCommentsModal]);

  const book = useMemo(() => books.find((item) => item.id === bookId), [books, bookId]);
  const isOwner = Boolean(book && currentUser?.uid === book.authorId);

  const parts = useMemo(() => {
    if (!book || book.contentType !== 'graphic_novel') return [];
    return books
      .filter(
        (item) =>
          item.contentType === 'graphic_novel' &&
          item.authorId === book.authorId &&
          getGraphicNovelSeriesKey(item) === getGraphicNovelSeriesKey(book) &&
          (item.status === 'published' || (isOwner && item.id === book.id))
      )
      .sort(
        (a, b) =>
          (a.episodeNumber || Number.MAX_SAFE_INTEGER) -
          (b.episodeNumber || Number.MAX_SAFE_INTEGER)
      );
  }, [books, book, isOwner]);

  const authorProfile = useMemo(() => {
    if (!book) return null;
    const found = users.find((u) => u.uid === book.authorId);
    if (found) {
      return {
        ...found,
        displayName: found.displayName || book.authorName || 'Author',
        photoURL: found.photoURL || book.authorAvatar || '',
      };
    }
    const now = new Date().toISOString();
    return {
      uid: book.authorId || 'author',
      username: book.authorUsername || 'author',
      displayName: book.authorName || 'Author',
      photoURL: book.authorAvatar || '',
      coverURL: '',
      bio: '',
      followersCount: 0,
      followingCount: 0,
      booksCount: parts.length || 1,
      streakDays: 0,
      points: 0,
      isOnline: false,
      showOnlineStatus: true,
      publicActivity: true,
      role: 'author' as const,
      createdAt: book.createdAt || now,
      updatedAt: book.updatedAt || now,
    };
  }, [users, book, parts.length]);

  const authorBooksCount = useMemo(() => {
    if (!authorProfile) return 1;
    return Math.max(1, books.filter((b) => b.authorId === authorProfile.uid && b.status === 'published').length);
  }, [books, authorProfile]);

  const primaryPart = parts[0] || book;

  // Unified post keys across all parts in this series so likes & comments stay synced
  const seriesPostKeys = useMemo(() => {
    if (!primaryPart) return [];
    const keys = new Set<string>();
    const activeParts = parts.length > 0 ? parts : [primaryPart];
    activeParts.forEach((p) => {
      keys.add(`book_pub_${p.id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80));
    });
    const partIdSet = new Set(activeParts.map((p) => p.id));
    socialPosts.forEach((sp) => {
      if (sp.postType === 'story_publication' && partIdSet.has(sp.bookId)) {
        keys.add(`post_${sp.id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80));
      }
    });
    return Array.from(keys);
  }, [primaryPart, parts, socialPosts]);

  const seriesPostKeySet = useMemo(() => new Set(seriesPostKeys), [seriesPostKeys]);
  const primaryPostKey = primaryPart
    ? `book_pub_${primaryPart.id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)
    : '';

  const totalViews = useMemo(
    () => (parts.length > 0 ? parts : book ? [book] : []).reduce((sum, p) => sum + (p.views || 0), 0),
    [parts, book]
  );

  const totalSaves = useMemo(
    () => (parts.length > 0 ? parts : book ? [book] : []).reduce((sum, p) => sum + (p.saves || 0), 0),
    [parts, book]
  );

  const isLiked = useMemo(() => {
    if (!primaryPart) return false;
    return (
      likedBooks.some((l) => l.bookId === primaryPart.id) ||
      Boolean(
        firebaseUser &&
          postLikes.some((l) => seriesPostKeySet.has(l.postId) && l.userId === firebaseUser.uid)
      )
    );
  }, [primaryPart, likedBooks, postLikes, seriesPostKeySet, firebaseUser]);

  const isSaved = useMemo(
    () => Boolean(primaryPart && savedBooks.some((s) => s.bookId === primaryPart.id)),
    [primaryPart, savedBooks]
  );

  const totalLikes = useMemo(() => {
    const activeParts = parts.length > 0 ? parts : book ? [book] : [];
    const partIdSet = new Set(activeParts.map((p) => p.id));
    const uniqueLikers = new Set<string>();
    postLikes.forEach((l) => {
      if (seriesPostKeySet.has(l.postId) && l.userId) uniqueLikers.add(l.userId);
    });
    likedBooks.forEach((l) => {
      if (partIdSet.has(l.bookId) && l.userId) uniqueLikers.add(l.userId);
    });
    const maxBookLikes = activeParts.reduce((max, p) => Math.max(max, p.likes || 0), 0);
    return Math.max(maxBookLikes, uniqueLikers.size, isLiked ? 1 : 0);
  }, [parts, book, postLikes, likedBooks, seriesPostKeySet, isLiked]);

  const totalComments = useMemo(() => {
    const seen = new Set<string>();
    return postComments.filter((c) => {
      if (!seriesPostKeySet.has(c.postId) || seen.has(c.id)) return false;
      seen.add(c.id);
      return true;
    }).length;
  }, [postComments, seriesPostKeySet]);

  if (booksLoading && !book) {
    return (
      <div className="grid min-h-[50vh] place-items-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#E43136] border-t-transparent" />
      </div>
    );
  }

  if (!book) return <Navigate to="/explore" replace />;
  if (book.contentType !== 'graphic_novel') {
    return <Navigate to={`/book/${book.id}`} replace />;
  }
  if (book.status !== 'published' && !isOwner) return <Navigate to="/explore" replace />;

  const seriesTitle = book.seriesTitle?.trim() || book.title;
  const poster =
    parts.find((part) => part.seriesCoverURL)?.seriesCoverURL ||
    book.seriesCoverURL ||
    parts.find((part) => part.coverURL)?.coverURL ||
    book.coverURL;
  const posterBook = { ...book, title: seriesTitle, coverURL: poster, seriesCoverURL: poster };
  const firstPart = primaryPart || book;
  const isFollowingAuthor = Boolean(
    currentUser &&
      authorProfile &&
      follows.some((f) => f.followerId === currentUser.uid && f.followingId === authorProfile.uid)
  );

  const handleFollowAuthor = async () => {
    if (!authorProfile || followBusy) return;
    setFollowBusy(true);
    try {
      await toggleFollowUser(authorProfile);
    } finally {
      setFollowBusy(false);
    }
  };

  const handleMessageAuthor = async () => {
    if (!authorProfile) return;
    if (!currentUser) {
      navigate('/auth');
      return;
    }
    if (currentUser.uid === authorProfile.uid) {
      addToast('You are the author of this series!', 'info');
      return;
    }
    try {
      const chatId = await startOrGetChat(authorProfile);
      navigate(`/hub/chats?chatId=${chatId}`, { replace: true });
    } catch {
      navigate('/hub/chats', { replace: true });
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-3 py-5 sm:px-6 sm:py-8">
      <Link
        to="/explore"
        className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-xs font-semibold text-[#777780] transition-colors hover:bg-black/5 hover:text-[#E43136] dark:hover:bg-white/5"
      >
        <ArrowLeft className="h-4 w-4" />
        Explore Redcover
      </Link>

      <section className="overflow-hidden rounded-3xl border border-[#DDDDE3] bg-white shadow-sm dark:border-[#2C2C35] dark:bg-[#16161A]">
        <div className="grid gap-6 bg-gradient-to-br from-[#FFF3F4] via-white to-[#F7F1F1] p-4 dark:from-[#241417] dark:via-[#16161A] dark:to-[#111116] sm:gap-9 sm:p-8 lg:grid-cols-[minmax(220px,300px)_1fr] lg:items-start lg:p-10">
          {/* Left Column: Multi-layer Stacked Series Poster + Engagement Actions */}
          <div className="mx-auto flex w-48 flex-col items-center gap-3 sm:w-56 lg:w-full">
            <div className="relative w-full pt-2.5 pr-2.5">
              <div className="pointer-events-none absolute top-0 right-0 bottom-4 left-4 rounded-2xl border border-[#D4D4DC] bg-[#E8E8EE] shadow-xs dark:border-[#343440] dark:bg-[#23232E]" />
              <div className="pointer-events-none absolute top-1.5 right-1.5 bottom-2 left-2 rounded-2xl border border-[#DCDCE4] bg-[#F2F2F7] shadow-xs dark:border-[#2E2E38] dark:bg-[#1B1B24]" />
              <div className="relative overflow-hidden rounded-2xl shadow-2xl">
                <BookCover book={posterBook} size="lg" className="w-full" />
              </div>
            </div>

            {/* Bold visible Like / Comment / Save buttons */}
            <div className="grid w-full grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setLikeAnimKey((k) => k + 1);
                  void toggleLikeBook(firstPart);
                }}
                aria-pressed={isLiked}
                aria-label={isLiked ? 'Unlike series' : 'Like series'}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2.5 text-[11px] font-semibold leading-none transition-all active:scale-95 cursor-pointer ${
                  isLiked
                    ? 'bg-[#FFF3F4] dark:bg-[#2D1619] border-[#E43136] text-[#E43136]'
                    : 'border-[#DDDDE3] dark:border-[#2C2C35] bg-white dark:bg-[#181820] text-[#202020] dark:text-[#F4F4F6] hover:border-[#E43136]'
                }`}
              >
                <Heart
                  key={likeAnimKey}
                  className={`h-4 w-4 sm:h-5 sm:w-5 ${isLiked ? 'fill-[#E43136]' : ''} ${
                    likeAnimKey > 0 ? 'like-pop' : ''
                  }`}
                />
                <span>{isLiked ? 'Liked' : 'Like'}</span>
                <span className="text-xs sm:text-sm font-bold tabular-nums leading-tight">
                  {totalLikes.toLocaleString()}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowCommentsModal(true)}
                aria-label={`Open comments (${totalComments})`}
                className="flex flex-col items-center justify-center gap-1 rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] bg-white dark:bg-[#181820] px-1.5 py-2.5 text-[11px] font-semibold leading-none text-[#202020] dark:text-[#F4F4F6] transition-all hover:border-[#E43136] hover:text-[#E43136] active:scale-95 cursor-pointer"
              >
                <MessageCircle className="h-4 w-4 sm:h-5 sm:w-5 text-[#E43136]" />
                <span>Comment</span>
                <span className="text-xs sm:text-sm font-bold tabular-nums leading-tight">
                  {totalComments.toLocaleString()}
                </span>
              </button>

              <button
                type="button"
                onClick={() => toggleSaveBook(firstPart)}
                aria-pressed={isSaved}
                aria-label={isSaved ? 'Remove series from saved' : 'Save series'}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2.5 text-[11px] font-semibold leading-none transition-all active:scale-95 cursor-pointer ${
                  isSaved
                    ? 'bg-[#FFF3F4] dark:bg-[#2D1619] border-[#E43136] text-[#E43136]'
                    : 'border-[#DDDDE3] dark:border-[#2C2C35] bg-white dark:bg-[#181820] text-[#202020] dark:text-[#F4F4F6] hover:border-[#E43136]'
                }`}
              >
                <Bookmark className={`h-4 w-4 sm:h-5 sm:w-5 ${isSaved ? 'fill-[#E43136]' : ''}`} />
                <span>{isSaved ? 'Saved' : 'Save'}</span>
                <span className="text-xs sm:text-sm font-bold tabular-nums leading-tight">
                  {totalSaves.toLocaleString()}
                </span>
              </button>
            </div>
          </div>

          {/* Right Column: Title, Author Identity, Views, Description, CTA */}
          <div className="min-w-0 space-y-5">
            <div>
              <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-[#E43136]/10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-[#E43136]">
                <Layers className="h-3.5 w-3.5" />
                Graphic novel series · {parts.length} {parts.length === 1 ? 'part' : 'parts'}
              </div>
              <h1 className="font-display text-3xl font-bold leading-tight text-[#202020] dark:text-white sm:text-4xl lg:text-5xl">
                {seriesTitle}
              </h1>
            </div>

            {/* Flat Author Identity Row (no card, no bio) */}
            {authorProfile && (
              <div className="border-y border-[#EAEAEF] py-3.5 dark:border-[#262630]">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <Link to={`/profile/${authorProfile.uid}`} className="relative shrink-0">
                      <UserAvatar user={authorProfile} size="md" showPresence />
                    </Link>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <Link
                          to={`/profile/${authorProfile.uid}`}
                          className="truncate font-display text-sm font-bold text-[#202020] transition-colors hover:text-[#E43136] dark:text-[#F4F4F6]"
                        >
                          {authorProfile.displayName}
                        </Link>
                        <span className="rounded-full bg-[#E43136]/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#E43136]">
                          Author
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-[#777780] dark:text-[#9E9EA9]">
                        @{authorProfile.username} &middot; {authorBooksCount}{' '}
                        {authorBooksCount === 1 ? 'book' : 'books'} &middot;{' '}
                        {authorProfile.followersCount.toLocaleString()} followers
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    {currentUser?.uid !== authorProfile.uid && (
                      <>
                        <button
                          type="button"
                          disabled={followBusy}
                          onClick={() => void handleFollowAuthor()}
                          className={`rounded-xl px-3.5 py-2 text-[11px] font-semibold transition-all active:scale-95 disabled:opacity-60 cursor-pointer ${
                            isFollowingAuthor
                              ? 'border border-[#DDDDE3] bg-white text-[#202020] hover:border-[#E43136] dark:border-[#2C2C35] dark:bg-[#181820] dark:text-[#F4F4F6]'
                              : 'bg-[#E43136] text-white hover:bg-[#B9272D]'
                          }`}
                        >
                          {followBusy ? 'Updating...' : isFollowingAuthor ? 'Following' : '+ Follow'}
                        </button>
                        <button
                          type="button"
                          onClick={handleMessageAuthor}
                          title="Message author"
                          aria-label={`Message ${authorProfile.displayName}`}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#DDDDE3] bg-white text-[#E43136] transition-colors hover:border-[#E43136] dark:border-[#2C2C35] dark:bg-[#181820] cursor-pointer"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                    <Link
                      to={`/profile/${authorProfile.uid}`}
                      className="rounded-xl px-2.5 py-2 text-[11px] font-semibold text-[#777780] transition-colors hover:text-[#E43136] dark:text-[#9E9EA9]"
                    >
                      View profile
                    </Link>
                  </div>
                </div>
              </div>
            )}

            {/* Views & Liked By */}
            <div className="flex flex-wrap items-center gap-4 text-xs font-semibold tabular-nums text-[#60606A] dark:text-[#C5C5D0]">
              <span className="inline-flex items-center gap-1.5">
                <Eye className="h-4 w-4 text-[#E43136]" />
                {totalViews.toLocaleString()} views
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Heart className="h-4 w-4 text-[#E43136]" />
                {totalLikes.toLocaleString()} likes
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MessageCircle className="h-4 w-4 text-[#E43136]" />
                {totalComments.toLocaleString()} comments
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Bookmark className="h-4 w-4 text-[#E43136]" />
                {totalSaves.toLocaleString()} saves
              </span>
            </div>

            {/* Flat Description (no card) */}
            {(book.shortDescription || book.description) && (
              <p className="max-w-3xl whitespace-pre-line text-sm leading-relaxed text-[#45454E] dark:text-[#D2D2DA] sm:text-base">
                {book.description || book.shortDescription}
              </p>
            )}

            <div className="flex flex-wrap gap-2.5 pt-1">
              <Link
                to={`/graphic-novel/${firstPart.id}`}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#E43136] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#B9272D]"
              >
                <BookOpen className="h-4 w-4" />
                Start reading
              </Link>
              <button
                type="button"
                onClick={() => {
                  if (!currentUser) {
                    navigate('/auth');
                    return;
                  }
                  setShowInviteReadModal(true);
                }}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#E43136]/30 bg-[#FFF3F4] px-4 text-xs font-semibold text-[#E43136] transition-colors hover:bg-[#E43136] hover:text-white dark:bg-[#2D1619] cursor-pointer"
              >
                <Users className="h-4 w-4" />
                Read Together
              </button>
              {isOwner && (
                <a
                  href={`${STUDIO_ORIGIN}/upload?edit=${encodeURIComponent(book.id)}`}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#DDDDE3] px-4 text-xs font-semibold text-[#45454E] transition-colors hover:border-[#E43136] dark:border-[#3A3A45] dark:text-[#E6E6EB]"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Manage series poster
                </a>
              )}
            </div>

            <LikedByBar
              postId={primaryPostKey}
              extraPostIds={seriesPostKeys}
              baseLikesCount={totalLikes}
              bookForSync={firstPart}
            />
          </div>
        </div>

        {/* Parts & Episodes */}
        <div className="border-t border-[#EEEEF2] p-4 dark:border-[#2C2C35] sm:p-7">
          <div className="mb-4 flex items-end justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#E43136]">
                The collection
              </p>
              <h2 className="mt-1 font-display text-xl font-bold text-[#202020] dark:text-white sm:text-2xl">
                Parts & episodes
              </h2>
            </div>
            <span className="shrink-0 text-[11px] text-[#777780] dark:text-[#A4A4AE]">
              {parts.length} total
            </span>
          </div>

          <ol className="grid gap-3 lg:grid-cols-2">
            {parts.map((part, index) => (
              <li
                key={part.id}
                className="flex min-w-0 items-center gap-3 rounded-2xl border border-[#EEEEF2] bg-[#FAFAFB] p-3 dark:border-[#2C2C35] dark:bg-[#111116] sm:gap-4 sm:p-4"
              >
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#E43136]/10 font-display text-lg font-bold text-[#E43136]">
                  {part.episodeNumber || index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#E43136]">
                    Part {part.episodeNumber || index + 1}
                  </p>
                  <Link
                    to={`/book/${part.id}?part=details`}
                    className="mt-0.5 block truncate text-sm font-semibold text-[#202020] hover:text-[#E43136] dark:text-white"
                  >
                    {part.title}
                  </Link>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#777780] dark:text-[#A4A4AE]">
                    <span>{part.ageRating === '18+' ? 'Adults only · 18+' : part.ageRating || 'All ages'}</span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Eye className="h-3 w-3" /> {(part.views || 0).toLocaleString()}
                    </span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Heart className="h-3 w-3 text-[#E43136]" /> {(part.likes || 0).toLocaleString()}
                    </span>
                  </p>
                </div>
                <Link
                  to={`/graphic-novel/${part.id}`}
                  className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[#E43136] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#B9272D]"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  Read
                </Link>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Invite to Co-Reading Session Modal */}
      <InviteToReadModal
        isOpen={showInviteReadModal}
        onClose={() => setShowInviteReadModal(false)}
        book={firstPart}
        friends={acceptedFriends}
        allUsers={users.filter((u) => u.uid !== currentUser?.uid)}
        onInviteToRead={async (targetUser, personalMessage) => {
          const { sessionId } = await inviteToReadTogether(firstPart, targetUser, personalMessage);
          navigate(`/hub?tab=reading&sessionId=${encodeURIComponent(sessionId)}`);
        }}
      />

      {/* Series Comments Modal */}
      {showCommentsModal && (
        <div
          className="fixed inset-0 z-[90] flex items-end justify-center bg-black/65 backdrop-blur-sm sm:items-center sm:p-5"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShowCommentsModal(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby={`series-comments-title-${firstPart.id}`}
            className="flex h-[92dvh] w-full max-w-none flex-col overflow-hidden rounded-t-[28px] border border-[#DDDDE3] bg-white shadow-2xl dark:border-[#30303A] dark:bg-[#141418] sm:h-[min(84dvh,820px)] sm:max-w-2xl sm:rounded-[28px]"
          >
            <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-[#DDDDE3] dark:bg-[#3A3A45] sm:hidden" />
            <header className="flex shrink-0 items-center gap-3 border-b border-[#ECECF0] px-4 py-3 dark:border-[#2C2C35] sm:px-5 sm:py-4">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E43136]/10 text-[#E43136]">
                <MessageCircle className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <h2
                  id={`series-comments-title-${firstPart.id}`}
                  className="font-display text-[15px] font-bold text-[#202020] dark:text-[#F4F4F6]"
                >
                  Comments
                </h2>
                <p className="truncate text-[11px] text-[#777780] dark:text-[#A4A4AE]">
                  {totalComments.toLocaleString()} {totalComments === 1 ? 'comment' : 'comments'} on{' '}
                  {seriesTitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCommentsModal(false)}
                aria-label="Close comments"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#777780] transition hover:bg-[#F1F1F4] hover:text-[#E43136] dark:hover:bg-[#25252D] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-hidden px-3 pt-3 sm:px-5 sm:pt-4">
              <CommentThread
                postId={primaryPostKey}
                extraPostIds={seriesPostKeys}
                postAuthorId={book.authorId}
                postAuthorName={book.authorName}
                targetTitle={seriesTitle}
                postLink={`/graphic-novel-series/${firstPart.id}`}
                expanded
                stickyComposer
                emptyMessage="No comments yet. Be the first to comment on this series!"
                onToggleExpand={(expanded) => {
                  if (!expanded) setShowCommentsModal(false);
                }}
              />
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
