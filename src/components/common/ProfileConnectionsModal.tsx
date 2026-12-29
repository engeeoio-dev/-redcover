import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, ChevronRight, UserMinus, Users, X } from 'lucide-react';
import { Book, UserProfile } from '../../models/types';
import { UserAvatar } from './UIPrimitives';

export type ProfileConnectionKind = 'followers' | 'following' | 'friends' | 'mutual' | 'books';

interface ProfileConnectionsModalProps {
  kind: ProfileConnectionKind;
  profileName: string;
  people?: UserProfile[];
  expectedCount?: number;
  isSelf?: boolean;
  books?: Book[];
  canRemovePeople?: boolean;
  onRemovePerson?: (person: UserProfile) => Promise<void>;
  onClose: () => void;
}

const TITLES: Record<ProfileConnectionKind, string> = {
  followers: 'Followers',
  following: 'Following',
  friends: 'Friends',
  mutual: 'Followed by your friends',
  books: 'Published books',
};

export const ProfileConnectionsModal: React.FC<ProfileConnectionsModalProps> = ({
  kind,
  profileName,
  people = [],
  expectedCount,
  isSelf = false,
  books = [],
  canRemovePeople = false,
  onRemovePerson,
  onClose,
}) => {
  const [confirmUid, setConfirmUid] = useState<string | null>(null);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const isBookList = kind === 'books';
  const isEmpty = isBookList ? books.length === 0 : people.length === 0;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-connections-title"
        className="flex max-h-[min(80vh,680px)] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-white/70 bg-white shadow-2xl motion-safe:animate-in motion-safe:zoom-in-95 motion-safe:duration-200 dark:border-[#30303A] dark:bg-[#15151B]"
      >
        <header className="flex items-center gap-3 border-b border-[#ECECF0] px-5 py-4 dark:border-[#2C2C35]">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#E43136]/10 text-[#E43136]">
            {isBookList ? <BookOpen className="h-5 w-5" /> : <Users className="h-5 w-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="profile-connections-title" className="truncate font-display text-base font-bold">
              {TITLES[kind]}
            </h2>
            <p className="truncate text-[11px] text-[#777780] dark:text-[#A4A4AE]">
              {profileName}&apos;s community
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-xl p-2 text-[#777780] transition hover:bg-black/5 hover:text-[#E43136] dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
          {!isBookList && !isSelf && typeof expectedCount === 'number' && expectedCount > people.length && (
            <p className="mb-3 rounded-xl border border-amber-500/25 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:bg-amber-950/20 dark:text-amber-200">
              Showing {people.length} shared {people.length === 1 ? 'connection' : 'connections'} out of {expectedCount.toLocaleString()} total. Other users&apos; full lists are private.
            </p>
          )}
          {isEmpty ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#DDDEE5] px-5 py-12 text-center dark:border-[#34343E]">
              {isBookList ? <BookOpen className="mb-3 h-7 w-7 text-[#E43136]" /> : <Users className="mb-3 h-7 w-7 text-[#E43136]" />}
              <p className="text-sm font-semibold">Nothing to show yet</p>
              <p className="mt-1 text-xs text-[#777780] dark:text-[#A4A4AE]">
                {isBookList ? 'Published books will appear here.' : `${TITLES[kind]} will appear here as the community grows.`}
              </p>
            </div>
          ) : isBookList ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {books.map((book) => (
                <Link
                  key={book.id}
                  to={`/book/${book.id}`}
                  onClick={onClose}
                  className="group min-w-0 overflow-hidden rounded-2xl border border-[#E8E8ED] bg-[#FAFAFB] p-2.5 transition duration-200 hover:-translate-y-0.5 hover:border-[#E43136]/40 hover:shadow-lg dark:border-[#30303A] dark:bg-[#1B1B22]"
                >
                  <div className="aspect-[3/4] overflow-hidden rounded-xl bg-[#EFEFF3] dark:bg-[#262630]">
                    {book.coverURL ? (
                      <img src={book.coverURL} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                    ) : (
                      <div className="flex h-full items-center justify-center text-[#E43136]">
                        <BookOpen className="h-8 w-8" />
                      </div>
                    )}
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs font-bold">{book.title}</p>
                  <p className="mt-1 truncate text-[10px] text-[#777780] dark:text-[#A4A4AE]">{book.authorName}</p>
                </Link>
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {people.map((person) => {
                const canRemove = canRemovePeople && Boolean(onRemovePerson) && ['followers', 'following', 'friends'].includes(kind);
                const actionLabel = kind === 'following' ? 'Unfollow' : kind === 'friends' ? 'Remove' : 'Remove';
                return <div key={person.uid} className="rounded-2xl border border-transparent bg-[#FAFAFB] p-2.5 transition hover:border-[#E43136]/20 dark:bg-[#1B1B22] dark:hover:border-[#E43136]/20">
                  <div className="flex items-center gap-2.5">
                    <Link to={`/profile/${person.uid}`} onClick={onClose} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1 hover:bg-[#FFF4F4] dark:hover:bg-[#29191C]">
                      <UserAvatar user={person} size="md" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{person.displayName}</span>
                        <span className="block truncate text-xs text-[#777780] dark:text-[#A4A4AE]">@{person.username}</span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-[#9A9AA3]" />
                    </Link>
                    {canRemove && <button type="button" disabled={busyUid === person.uid} onClick={() => { setActionError(''); setConfirmUid((current) => current === person.uid ? null : person.uid); }} className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#DDDDE5] px-2.5 py-2 text-[11px] font-semibold text-[#555560] transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-60 dark:border-[#393944] dark:text-[#D0D0D8] dark:hover:bg-rose-950/20">
                      <UserMinus className="h-3.5 w-3.5" />{actionLabel}
                    </button>}
                  </div>
                  {confirmUid === person.uid && <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-rose-50 px-3 py-2 dark:bg-rose-950/20">
                    <span className="text-[11px] text-[#555560] dark:text-[#D0D0D8]">{kind === 'following' ? `Unfollow ${person.displayName}?` : kind === 'friends' ? `Remove ${person.displayName} as a friend?` : `Remove ${person.displayName} from your followers?`}</span>
                    <div className="flex items-center gap-1.5">
                      <button type="button" onClick={() => setConfirmUid(null)} disabled={busyUid === person.uid} className="rounded-lg px-2 py-1 text-[10px] font-semibold text-[#777780] hover:bg-black/5">Cancel</button>
                      <button type="button" disabled={busyUid === person.uid} onClick={async () => {
                        if (!onRemovePerson) return;
                        setBusyUid(person.uid);
                        setActionError('');
                        try { await onRemovePerson(person); setConfirmUid(null); }
                        catch { setActionError('Could not update this connection. Try again.'); }
                        finally { setBusyUid(null); }
                      }} className="rounded-lg bg-rose-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-rose-700 disabled:opacity-60">{busyUid === person.uid ? 'Updating…' : 'Confirm'}</button>
                    </div>
                  </div>}
                  {confirmUid === person.uid && actionError && <p role="alert" className="mt-1.5 px-1 text-[10px] text-rose-600">{actionError}</p>}
                </div>;
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
