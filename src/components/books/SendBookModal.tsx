import React, { useEffect, useMemo, useState } from 'react';
import { X, Search, Send, Check, Users } from 'lucide-react';
import { Book, UserProfile } from '../../models/types';
import { BookCover, UserAvatar } from '../common/UIPrimitives';

interface SendBookModalProps {
  isOpen: boolean;
  onClose: () => void;
  book: Book;
  friends: UserProfile[];
  onSendToFriends: (recipientUids: string[]) => Promise<void>;
  onRequireAuth?: () => void;
  isSignedIn?: boolean;
}

export const SendBookModal: React.FC<SendBookModalProps> = ({
  isOpen,
  onClose,
  book,
  friends,
  onSendToFriends,
  onRequireAuth,
  isSignedIn = true,
}) => {
  const [search, setSearch] = useState('');
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [sentUids, setSentUids] = useState<string[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    setSearch('');
    setSelectedUids([]);
    setSentUids([]);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  const filteredFriends = useMemo(() => {
    const q = search.trim().replace(/^@/, '').toLowerCase();
    if (!q) return friends;
    return friends.filter(
      (f) =>
        f.displayName.toLowerCase().includes(q) ||
        f.username.toLowerCase().includes(q)
    );
  }, [friends, search]);

  if (!isOpen) return null;

  const toggleSelect = (uid: string) => {
    setSelectedUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleSend = async () => {
    if (!isSignedIn) {
      onClose();
      onRequireAuth?.();
      return;
    }
    if (selectedUids.length === 0 || isSending) return;
    setIsSending(true);
    try {
      await onSendToFriends(selectedUids);
      setSentUids((prev) => Array.from(new Set([...prev, ...selectedUids])));
      setSelectedUids([]);
      setSearch('');
    } catch (err) {
      console.error('Failed to send book:', err);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSending) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Send ${book.title}`}
        className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[24px] border border-[#E5E5EB] bg-white shadow-2xl dark:border-[#22222A] dark:bg-[#121217] sm:rounded-2xl"
      >
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-[#DDDDE3] dark:bg-[#3A3A45] sm:hidden" />

        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E5E5EB] px-5 py-4 dark:border-[#22222A]">
          <div className="flex items-center gap-2">
            <Send className="h-4 w-4 text-[#E43136]" />
            <h3 className="font-display text-base font-bold text-[#202020] dark:text-[#F4F4F6]">
              Send to
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSending}
            aria-label="Close send dialog"
            className="rounded-lg p-1.5 text-[#6E6E77] transition-colors hover:bg-[#F1F1F4] hover:text-[#202020] disabled:opacity-50 dark:hover:bg-[#1E1E26] dark:hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Book preview */}
        <div className="flex items-center gap-3 border-b border-[#E5E5EB] bg-[#FAFAFB] px-5 py-3 dark:border-[#22222A] dark:bg-[#0E0E12]">
          <div className="h-16 w-12 shrink-0 overflow-hidden rounded-md shadow-xs">
            <BookCover book={book} className="h-full w-full object-cover" />
          </div>
          <div className="min-w-0 flex-1">
            <h4 className="truncate text-xs font-semibold text-[#202020] dark:text-[#F4F4F6]">
              {book.title}
            </h4>
            <p className="truncate text-[11px] text-[#777780] dark:text-[#9E9EA8]">
              by {book.authorName}
            </p>
          </div>
        </div>

        {/* Search */}
        <div className="border-b border-[#E5E5EB] px-4 py-3 dark:border-[#22222A]">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9E9EA8]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search people..."
              className="w-full rounded-xl bg-[#F4F4F6] py-2 pl-9 pr-3 text-xs text-[#202020] outline-none focus:ring-2 focus:ring-[#E43136] dark:bg-[#1B1B22] dark:text-[#F4F4F6]"
            />
          </div>
        </div>

        {/* Selected chips */}
        {selectedUids.length > 0 && (
          <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto border-b border-[#E5E5EB] px-4 py-2 dark:border-[#22222A]">
            {selectedUids.map((uid) => {
              const friend = friends.find((f) => f.uid === uid);
              if (!friend) return null;
              return (
                <span
                  key={uid}
                  className="inline-flex items-center gap-1 rounded-full border border-[#E43136]/30 bg-[#FFF3F4] px-2.5 py-1 text-xs font-medium text-[#E43136] dark:bg-[#E43136]/15"
                >
                  {friend.displayName}
                  <button
                    type="button"
                    onClick={() => toggleSelect(uid)}
                    className="hover:text-red-700 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              );
            })}
          </div>
        )}

        {/* People list */}
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {!isSignedIn ? (
            <div className="px-4 py-10 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#FFF3F4] dark:bg-[#2D1619]">
                <Send className="h-5 w-5 text-[#E43136]" />
              </div>
              <p className="text-sm font-semibold text-[#202020] dark:text-[#F4F4F6]">
                Sign in to send
              </p>
              <p className="mt-1 text-xs text-[#777780] dark:text-[#9E9EA8]">
                Log in to share this book in your friends' DMs.
              </p>
            </div>
          ) : filteredFriends.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#F4F4F6] dark:bg-[#1B1B22]">
                <Users className="h-5 w-5 text-[#9E9EA8]" />
              </div>
              <p className="text-sm font-semibold text-[#202020] dark:text-[#F4F4F6]">
                {friends.length === 0 ? 'No friends yet' : 'No people found'}
              </p>
              <p className="mt-1 text-xs text-[#777780] dark:text-[#9E9EA8]">
                {friends.length === 0
                  ? 'Add friends to send books directly to their DMs.'
                  : 'Try a different name or username.'}
              </p>
            </div>
          ) : (
            <div className="space-y-0.5">
              {filteredFriends.map((friend) => {
                const isSelected = selectedUids.includes(friend.uid);
                const isSent = sentUids.includes(friend.uid);
                return (
                  <button
                    key={friend.uid}
                    type="button"
                    onClick={() => toggleSelect(friend.uid)}
                    className={`flex w-full items-center justify-between rounded-xl p-2.5 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#FFF3F4] dark:bg-[#E43136]/10'
                        : 'hover:bg-[#F4F4F6] dark:hover:bg-[#181820]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <UserAvatar user={friend} size="sm" />
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-semibold text-[#202020] dark:text-[#F4F4F6]">
                          {friend.displayName}
                        </span>
                        <span className="block truncate text-[11px] text-[#777780] dark:text-[#9E9EA8]">
                          @{friend.username}
                          {isSent ? ' · Sent' : ''}
                        </span>
                      </span>
                    </span>
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                        isSelected
                          ? 'border-[#E43136] bg-[#E43136] text-white'
                          : 'border-[#DDDDE3] dark:border-[#33333F]'
                      }`}
                    >
                      {isSelected && <Check className="h-3.5 w-3.5" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#E5E5EB] bg-[#FAFAFB] px-4 py-3 dark:border-[#22222A] dark:bg-[#0E0E12]">
          <span className="text-xs text-[#6E6E77] dark:text-[#9E9EA8]">
            {selectedUids.length > 0
              ? `${selectedUids.length} selected`
              : 'Select people to send'}
          </span>
          <button
            type="button"
            onClick={() => void handleSend()}
            disabled={isSignedIn && (selectedUids.length === 0 || isSending)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#E43136] px-5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#D92D32] disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{isSending ? 'Sending...' : isSignedIn ? 'Send' : 'Sign in'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
