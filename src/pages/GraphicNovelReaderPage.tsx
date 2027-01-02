import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Bookmark, Menu, ShieldCheck, X } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { reauthenticateWithPopup, reauthenticateWithRedirect, getRedirectResult, GoogleAuthProvider } from 'firebase/auth';
import { useRedcover } from '../contexts/RedcoverContext';
import { ComicFlipReader } from '../components/reader/ComicFlipReader';
import { auth, googleProvider } from '../services/firebase/firebaseConfig';
import { getGraphicNovelSeriesKey } from '../utils/graphicNovelSeries';
import { verifyGoogleAccountAge, VerifiedAgeBand } from '../services/firebase/ageVerificationService';
import { openUrlInChrome } from '../utils/capacitorBridge';

const ageRank: Record<VerifiedAgeBand, number> = { under12: 0, '12plus': 12, '16plus': 16, '18plus': 18 };
const ratingRank = { all: 0, '12+': 12, '16+': 16, '18+': 18 } as const;

export const GraphicNovelReaderPage: React.FC = () => {
  const { bookId = '' } = useParams();
  const navigate = useNavigate();
  const { books, booksLoading, firebaseUser, addToast, loginWithGoogle, isAdmin, incrementBookView } = useRedcover();
  const book = useMemo(() => books.find((item) => item.id === bookId), [books, bookId]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [ageBand, setAgeBand] = useState<VerifiedAgeBand | ''>('');
  const [checkingAge, setCheckingAge] = useState(false);
  const [ageError, setAgeError] = useState('');
  const [chromeHidden, setChromeHidden] = useState(false);
  const [partsMenuOpen, setPartsMenuOpen] = useState(false);
  const [guestGateOpen, setGuestGateOpen] = useState(false);

  const bookmarkKey = `rc_comic_bm_${firebaseUser?.uid || 'guest'}_${bookId}`;
  const [bookmarkedPage, setBookmarkedPage] = useState<number | null>(() => {
    try {
      const saved = Number(localStorage.getItem(bookmarkKey));
      return Number.isFinite(saved) && saved >= 1 ? saved : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(bookmarkKey));
      if (Number.isFinite(saved) && saved >= 1) {
        setBookmarkedPage(saved);
        setPage(saved);
      } else {
        setBookmarkedPage(null);
        setPage(1);
      }
    } catch {
      setBookmarkedPage(null);
    }
  }, [bookmarkKey]);

  useEffect(() => {
    if (!book || totalPages <= 0) return;
    if (page >= Math.min(3, totalPages)) {
      void incrementBookView(book);
    }
  }, [book?.id, page, totalPages, incrementBookView]);

  const toggleBookmark = () => {
    if (bookmarkedPage === page) {
      setBookmarkedPage(null);
      try {
        localStorage.removeItem(bookmarkKey);
      } catch {}
      addToast('Bookmark removed', 'info');
    } else {
      setBookmarkedPage(page);
      try {
        localStorage.setItem(bookmarkKey, String(page));
      } catch {}
      addToast(`Page ${page} bookmarked`, 'success');
    }
  };

  useEffect(() => {
    let active = true;
    if (!firebaseUser) { setAgeBand(''); return; }
    getRedirectResult(auth)
      .then(async (res) => {
        if (!res || !active) return;
        const credential = GoogleAuthProvider.credentialFromResult(res);
        if (credential?.accessToken) {
          setCheckingAge(true);
          try {
            const band = await verifyGoogleAccountAge(credential.accessToken);
            await res.user.getIdToken(true);
            if (active) setAgeBand(band);
          } catch (err) {
            if (active) setAgeError(err instanceof Error ? err.message : 'Age verification could not be completed.');
          } finally {
            if (active) setCheckingAge(false);
          }
        }
      })
      .catch(() => {});
    const refreshClaim = async (forceRefresh = false) => {
      try {
        if (forceRefresh) {
          await firebaseUser.getIdToken(true);
        }
        const { claims } = await firebaseUser.getIdTokenResult();
        if (active) {
          setAgeBand(typeof claims.redcoverAgeBand === 'string' ? claims.redcoverAgeBand as VerifiedAgeBand : '');
        }
      } catch {
        if (active) setAgeBand('');
      }
    };
    void refreshClaim(false);
    const handleResumeRefresh = () => {
      void refreshClaim(true);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshClaim(true);
      }
    };
    window.addEventListener('redcover:age-verified', handleResumeRefresh);
    window.addEventListener('redcover:app-resumed', handleResumeRefresh);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      active = false;
      window.removeEventListener('redcover:age-verified', handleResumeRefresh);
      window.removeEventListener('redcover:app-resumed', handleResumeRefresh);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [firebaseUser]);

  const verifyAge = async () => {
    if (!firebaseUser) { await loginWithGoogle(); return; }
    if (Capacitor.isNativePlatform()) {
      setAgeError('');
      await openUrlInChrome('https://redcover.app/verify-age?returnTo=app');
      return;
    }
    setCheckingAge(true); setAgeError('');
    try {
      const credentialResult = await reauthenticateWithPopup(firebaseUser, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(credentialResult);
      const band = await verifyGoogleAccountAge(credential?.accessToken || '');
      await firebaseUser.getIdToken(true);
      setAgeBand(band);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code || '';
      if (code === 'auth/popup-blocked' || code === 'auth/popup-closed-by-user') {
        try {
          await reauthenticateWithRedirect(firebaseUser, googleProvider);
          return;
        } catch (redirectErr) {
          setAgeError(redirectErr instanceof Error ? redirectErr.message : 'Age verification redirect failed.');
          setCheckingAge(false);
          return;
        }
      }
      const message = error instanceof Error ? error.message : 'Age verification could not be completed.';
      setAgeError(message);
      addToast('Age verification could not be completed. Check Google birthday permission and try again.', 'error');
    } finally { setCheckingAge(false); }
  };

  if (booksLoading && !book) return <div className="min-h-[50vh] grid place-items-center"><div className="text-center space-y-1.5"><div className="mx-auto mb-3 h-8 w-8 rounded-full border-2 border-[#E43136] border-t-transparent animate-spin"/><p className="text-sm text-[#777780]">Loading comic…</p><p className="text-xs text-[#8E8E98]">🎧 Headphones + music for best experience</p></div></div>;
  if (!book || book.contentType !== 'graphic_novel') return <div className="max-w-lg mx-auto my-16 rounded-2xl border border-[#E8E8EC] dark:border-[#292930] p-8 text-center"><h1 className="font-semibold text-xl">Comic not found</h1><button onClick={() => navigate('/explore')} className="mt-4 text-sm text-[#E43136]">Browse books</button></div>;

  const rating = book.ageRating || 'all';
  const published = book.status === 'published';
  const owner = firebaseUser?.uid === book.authorId;
  const ageAllowed = ratingRank[rating] === 0 || owner || isAdmin || (!!ageBand && ageRank[ageBand] >= ratingRank[rating]);
  const accessDenied = !published && !owner;
  if (accessDenied) return <div className="max-w-lg mx-auto my-16 rounded-2xl border border-[#E8E8EC] dark:border-[#292930] p-8 text-center"><ShieldCheck className="mx-auto text-[#E43136]"/><h1 className="mt-3 font-semibold text-xl">This comic is private</h1><p className="mt-2 text-sm text-[#777780]">Only its author can open an unpublished book.</p><button onClick={() => navigate(-1)} className="mt-4 text-sm text-[#E43136]">Go back</button></div>;

  if (!firebaseUser || !ageAllowed) return <div className="max-w-lg mx-auto my-16 rounded-2xl border border-[#E8E8EC] dark:border-[#292930] p-8 text-center"><ShieldCheck className="mx-auto text-[#E43136]"/><p className="mt-3 text-xs uppercase tracking-wider text-[#E43136]">Age rating · {rating === 'all' ? 'All ages' : rating}</p><h1 className="mt-2 font-semibold text-xl">Verify your age once</h1><p className="mt-2 text-sm text-[#777780]">Verify once for your account using your Google birthday. You won&apos;t be asked again on every book.</p><button disabled={checkingAge} onClick={() => void verifyAge()} className="mt-5 rounded-xl bg-[#E43136] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60">{checkingAge ? 'Checking…' : !firebaseUser ? 'Continue with Google' : 'Verify with Google'}</button>{ageError && <p className="mt-3 text-xs text-red-500 break-words">{ageError}</p>}</div>;

  const isBookmarked = bookmarkedPage === page;
  const progressPct = totalPages > 0 ? Math.min(100, Math.round((page / totalPages) * 100)) : 0;
  const seriesParts = books
    .filter(
      (item) =>
        item.contentType === 'graphic_novel' &&
        item.authorId === book.authorId &&
        getGraphicNovelSeriesKey(item) === getGraphicNovelSeriesKey(book) &&
        (item.status === 'published' || (owner && item.id === book.id))
    )
    .sort(
      (a, b) =>
        (a.episodeNumber || Number.MAX_SAFE_INTEGER) -
        (b.episodeNumber || Number.MAX_SAFE_INTEGER)
    );

  return (
    <div className="relative flex h-[100dvh] w-full flex-col overflow-hidden bg-[#09090D] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-white">
      {/* Ultra-minimal top bar (only Back, Title, and 1 Page Bookmark) */}
      <div
        className={`z-30 flex shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-[#0F0F14]/95 px-3 py-2.5 backdrop-blur-md transition-all duration-200 ${
          chromeHidden ? 'pointer-events-none -translate-y-full opacity-0 absolute inset-x-0 top-0' : ''
        }`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate(`/graphic-novel-series/${book.id}`, { replace: true })}
            aria-label="Back to series"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/80 hover:bg-white/10 cursor-pointer"
          >
            <ArrowLeft size={19} />
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold leading-tight">
              {book.seriesTitle || book.title}
            </h1>
            <p className="truncate text-[11px] text-white/55">
              {book.episodeNumber ? `Part ${book.episodeNumber} · ` : ''}Page {page}{totalPages ? ` / ${totalPages}` : ''}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={toggleBookmark}
            aria-pressed={isBookmarked}
            aria-label={isBookmarked ? 'Remove page bookmark' : 'Bookmark this page'}
            className={`flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
              isBookmarked
                ? 'border-[#E43136] bg-[#E43136] text-white'
                : 'border-white/15 bg-white/5 text-white/80 hover:border-white/30 hover:text-white'
            }`}
          >
            <Bookmark size={14} className={isBookmarked ? 'fill-white' : ''} />
            <span>{isBookmarked ? 'Saved' : 'Bookmark'}</span>
          </button>

          <button
            type="button"
            onClick={() => setPartsMenuOpen(true)}
            aria-label="Open series parts list"
            title="All parts in this series"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/5 text-white/85 transition-colors hover:border-white/30 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <Menu size={17} />
          </button>
        </div>
      </div>

      {/* Main 3D Folding Comic Stage */}
      <div className="min-h-0 flex-1 overflow-hidden">
        <ComicFlipReader
          key={book.id}
          bookId={book.id}
          fileURL={book.fileURL}
          initialPage={bookmarkedPage || 1}
          bookmarkedPage={bookmarkedPage}
          onPageChange={(current, total) => {
            if (!firebaseUser && current > 3) {
              setPage(3);
              setTotalPages(total);
              setGuestGateOpen(true);
              return;
            }
            setPage(current);
            setTotalPages(total);
          }}
          onToggleChrome={() => setChromeHidden((hidden) => !hidden)}
        />
      </div>

      {/* Minimal bottom progress bar */}
      <div
        className={`shrink-0 bg-[#0F0F14]/90 px-4 py-2 backdrop-blur-sm transition-all duration-200 ${
          chromeHidden ? 'pointer-events-none translate-y-full opacity-0 absolute inset-x-0 bottom-0' : ''
        }`}
      >
        <div className="mx-auto flex max-w-md items-center gap-3">
          <span className="text-[10px] font-semibold tabular-nums text-white/60">
            {page}/{totalPages || '…'}
          </span>
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full rounded-full bg-[#E43136] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          {bookmarkedPage && (
            <span className="text-[10px] font-semibold text-[#FF7A7E] tabular-nums">
              ★ p.{bookmarkedPage}
            </span>
          )}
        </div>
      </div>

      {!firebaseUser && guestGateOpen && (
        <div className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-[#16161C] border border-white/15 p-6 text-center space-y-4 shadow-2xl text-white">
            <img
              src="/assets/aistudio/WhatsApp_Image_2026-10-24_at_6.29.36_PM_8a2e5d20.jpeg"
              alt="Redcover"
              className="w-14 h-14 rounded-2xl object-cover mx-auto shadow-md"
            />
            <div className="space-y-1.5">
              <h3 className="text-base font-bold">
                Free Preview Complete (3 Pages)
              </h3>
              <p className="text-xs text-white/70 leading-relaxed">
                Sign in to continue reading from Page 4, count your view for the creator, like, and comment.
              </p>
            </div>
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  navigate('/auth', {
                    state: {
                      signInRequired: true,
                      from: `/graphic-novel/${book.id}`,
                    },
                  })
                }
                className="w-full py-2.5 px-4 rounded-xl bg-[#E43136] hover:bg-[#B9272D] text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
              >
                Sign In to Continue Reading
              </button>
              <button
                type="button"
                onClick={() => setGuestGateOpen(false)}
                className="w-full py-2 px-4 rounded-xl bg-white/10 text-white/80 text-xs font-semibold cursor-pointer"
              >
                Back to Page 3
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Series Parts Slide-Over Menu */}
      {partsMenuOpen && (
        <div
          className="absolute inset-0 z-40 flex justify-end bg-black/60 backdrop-blur-xs"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPartsMenuOpen(false);
          }}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Series parts"
            className="flex h-full w-full max-w-xs flex-col border-l border-white/10 bg-[#121218] shadow-2xl"
          >
            <header className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-4 py-3.5">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#FF5A60]">
                  Series Parts
                </p>
                <h2 className="truncate text-sm font-semibold text-white">
                  {book.seriesTitle || book.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPartsMenuOpen(false)}
                aria-label="Close parts menu"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-2">
              {seriesParts.length > 0 ? (
                seriesParts.map((part, index) => {
                  const isCurrent = part.id === book.id;
                  const partNum = part.episodeNumber || index + 1;
                  return (
                    <button
                      key={part.id}
                      type="button"
                      onClick={() => {
                        setPartsMenuOpen(false);
                        if (!isCurrent) {
                          navigate(`/graphic-novel/${part.id}`, { replace: true });
                        }
                      }}
                      className={`flex w-full items-center gap-3 rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                        isCurrent
                          ? 'border-[#E43136] bg-[#E43136]/15 text-white'
                          : 'border-white/10 bg-white/[0.03] text-white/85 hover:border-white/25 hover:bg-white/[0.07]'
                      }`}
                    >
                      <span
                        className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg text-xs font-bold ${
                          isCurrent
                            ? 'bg-[#E43136] text-white'
                            : 'bg-white/10 text-white/75'
                        }`}
                      >
                        {partNum}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold">{part.title}</p>
                        <p className="text-[10px] text-white/50">
                          Part {partNum}{isCurrent ? ' · Reading now' : ''}
                        </p>
                      </div>
                    </button>
                  );
                })
              ) : (
                <p className="py-6 text-center text-xs text-white/55">
                  No other parts yet.
                </p>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
