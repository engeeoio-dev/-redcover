import React, { useEffect, useMemo, useState } from 'react';
import { Check, MessageCircle, Plus, Send, X } from 'lucide-react';
import { ChatNote, ChatNoteReply, Friendship, Follow, UserProfile } from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';
import { useRedcover } from '../../contexts/RedcoverContext';
import {
  countChatNoteWords,
  CHAT_NOTE_COLORS,
  MAX_CHAT_NOTE_LENGTH,
  MAX_CHAT_NOTE_WORDS,
  saveChatNote,
  sendChatNoteReply,
  subscribeOwnChatNoteReplies,
  subscribeVisibleChatNotes,
} from '../../services/firebase/chatNotesService';

interface ChatNotesProps {
  currentUser: UserProfile;
  users: UserProfile[];
  follows: Follow[];
  friendships: Friendship[];
}

const REPLY_MAX_LENGTH = 280;
const NOTE_COLOR_STYLES: Record<string, { card: string; text: string; border: string; dot: string }> = {
  rose: { card: 'linear-gradient(145deg,#FFF0F3,#F9D8E4)', text: '#7C243F', border: '#F0A9BF', dot: '#E94F78' },
  peach: { card: 'linear-gradient(145deg,#FFF3E8,#FFD9C2)', text: '#784326', border: '#F2B98F', dot: '#F28B54' },
  amber: { card: 'linear-gradient(145deg,#FFF8DA,#FCE89A)', text: '#675016', border: '#E9D06C', dot: '#D5A91D' },
  mint: { card: 'linear-gradient(145deg,#E9FBF4,#C9F1E0)', text: '#185744', border: '#8BD8B8', dot: '#39B784' },
  sky: { card: 'linear-gradient(145deg,#EAF7FF,#CDEBFF)', text: '#164C70', border: '#8CCDF1', dot: '#399ED7' },
  lilac: { card: 'linear-gradient(145deg,#F4EEFF,#E4D5FF)', text: '#4D3675', border: '#BDA5EC', dot: '#9570DC' },
};

function isPermissionDenied(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'permission-denied';
}

function formatReplyTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export const ChatNotes: React.FC<ChatNotesProps> = ({
  currentUser,
  users,
  follows,
  friendships,
}) => {
  const { addToast } = useRedcover();
  const [notes, setNotes] = useState<ChatNote[]>([]);
  const [ownReplies, setOwnReplies] = useState<ChatNoteReply[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [replyLoadError, setReplyLoadError] = useState(false);
  const [composerMode, setComposerMode] = useState<'note' | 'reply' | null>(null);
  const [replyTarget, setReplyTarget] = useState<ChatNote | null>(null);
  const [showReplies, setShowReplies] = useState(false);
  const [draft, setDraft] = useState('');
  const [noteColor, setNoteColor] = useState<string>('rose');
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const visibleNotes = useMemo(
    () => notes.filter((note) => Date.parse(note.expiresAt) > now),
    [notes, now]
  );
  const ownNote = visibleNotes.find((note) => note.authorId === currentUser.uid);
  const friendNotes = visibleNotes.filter((note) => note.authorId !== currentUser.uid);
  const userById = useMemo(() => new Map(users.map((user) => [user.uid, user])), [users]);

  const audienceUids = useMemo(() => {
    const ids = new Set<string>([currentUser.uid]);
    const blockedUids = new Set(
      friendships
        .filter((friendship) => friendship.status === 'blocked')
        .flatMap((friendship) => [friendship.requesterId, friendship.receiverId])
    );
    follows.forEach((follow) => {
      if (follow.followerId === currentUser.uid && !blockedUids.has(follow.followingId)) ids.add(follow.followingId);
      if (follow.followingId === currentUser.uid && !blockedUids.has(follow.followerId)) ids.add(follow.followerId);
    });
    friendships.forEach((friendship) => {
      if (friendship.status !== 'accepted') return;
      if (friendship.requesterId === currentUser.uid) ids.add(friendship.receiverId);
      if (friendship.receiverId === currentUser.uid) ids.add(friendship.requesterId);
    });
    return Array.from(ids);
  }, [currentUser.uid, follows, friendships]);

  useEffect(() => {
    setLoading(true);
    setLoadError('');
    return subscribeVisibleChatNotes(
      currentUser.uid,
      (nextNotes) => {
        setNotes(nextNotes);
        setLoading(false);
      },
      (error) => {
        console.error('Could not load chat notes:', error);
        setLoadError(
          isPermissionDenied(error)
            ? 'Notes access is blocked by Firestore rules. Deploy the updated rules to enable notes.'
            : 'Could not load notes. Check your connection and try again.'
        );
        setLoading(false);
      }
    );
  }, [currentUser.uid]);

  useEffect(() => {
    if (!ownNote) {
      setOwnReplies([]);
      setReplyLoadError(false);
      return;
    }

    setReplyLoadError(false);
    return subscribeOwnChatNoteReplies(
      currentUser.uid,
      setOwnReplies,
      (error) => {
        console.error('Could not load note replies:', error);
        setReplyLoadError(true);
      }
    );
  }, [currentUser.uid, ownNote?.id]);

  useEffect(() => {
    const nextExpiry = visibleNotes.reduce(
      (nearest, note) => Math.min(nearest, Date.parse(note.expiresAt)),
      Number.POSITIVE_INFINITY
    );
    if (!Number.isFinite(nextExpiry)) return;
    const timer = window.setTimeout(
      () => setNow(Date.now()),
      Math.max(0, nextExpiry - Date.now() + 100)
    );
    return () => window.clearTimeout(timer);
  }, [visibleNotes]);

  const openNoteComposer = (note?: ChatNote) => {
    setReplyTarget(null);
    setSubmitError('');
    setDraft(note?.text || '');
    setNoteColor(note?.color || 'rose');
    setComposerMode('note');
  };

  const openReplyComposer = (note: ChatNote) => {
    setReplyTarget(note);
    setSubmitError('');
    setDraft('');
    setComposerMode('reply');
  };

  const submitDraft = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft.trim()) return;
    if (composerMode === 'note' && countChatNoteWords(draft) > MAX_CHAT_NOTE_WORDS) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      if (composerMode === 'note') {
        await saveChatNote(currentUser, audienceUids, draft, noteColor);
        addToast('Your note is shared for 24 hours.', 'success');
      } else if (replyTarget) {
        await sendChatNoteReply(replyTarget.authorId, currentUser, draft);
        addToast(`Reply sent to ${replyTarget.authorName}.`, 'success');
      }
      setComposerMode(null);
      setReplyTarget(null);
      setDraft('');
    } catch (error) {
      setSubmitError(
        isPermissionDenied(error)
          ? 'Firestore rules must be deployed before notes can be shared.'
          : error instanceof Error ? error.message : 'Could not save your note.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const renderNote = (note: ChatNote) => {
    const profile = userById.get(note.authorId);
    const name = profile?.displayName || note.authorName;
    const colors = NOTE_COLOR_STYLES[note.color || 'rose'] || NOTE_COLOR_STYLES.rose;
    return (
      <div key={note.id} className="w-[104px] shrink-0 text-center">
        <button
          type="button"
          onClick={() => openReplyComposer(note)}
          aria-label={`Reply to ${name}'s note`}
          className="flex w-full flex-col items-center gap-1.5 rounded-2xl p-1 transition hover:bg-[#F7F7FA] dark:hover:bg-white/5"
        >
          <span className="relative flex h-[116px] w-full items-end justify-center">
            <span style={{ background: colors.card, color: colors.text, borderColor: colors.border }} className="absolute inset-x-0 top-0 line-clamp-4 min-h-[58px] rounded-2xl border px-2 py-2 text-[11px] leading-snug shadow-sm">
              {note.text}
            </span>
            <span className="relative z-10 rounded-full bg-white p-1 ring-1 ring-[#E5E5EB] dark:bg-[#16161A] dark:ring-[#3B3B46]">
              <UserAvatar
                user={{
                  uid: note.authorId,
                  displayName: profile?.displayName || note.authorName,
                  photoURL: profile?.photoURL || note.authorAvatar,
                }}
                size="lg"
              />
            </span>
          </span>
          <span className="max-w-full truncate text-[11px] font-semibold text-[#646470] dark:text-[#B7B7C2]">
            {name}
          </span>
        </button>
      </div>
    );
  };

  return (
    <section aria-label="Notes" className="shrink-0 border-b border-[#E9E9EF] bg-white px-3 py-3 dark:border-[#2C2C35] dark:bg-[#16161A]">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-bold text-[#292932] dark:text-[#F4F4F6]">Notes</h2>
        <span className="text-[10px] text-[#858590]">Friends & followings · 24h</span>
      </div>
      <div className="flex items-start gap-2 overflow-x-auto pb-1">
        <div className="w-[104px] shrink-0 text-center">
          <button
            type="button"
            onClick={() => openNoteComposer(ownNote)}
            aria-label={ownNote ? 'Edit your note' : 'Add a note'}
            className="flex w-full flex-col items-center gap-1.5 rounded-2xl p-1 transition hover:bg-[#F7F7FA] dark:hover:bg-white/5"
          >
            <span className="relative flex h-[116px] w-full items-end justify-center">
              <span style={ownNote ? { background: (NOTE_COLOR_STYLES[ownNote.color || 'rose'] || NOTE_COLOR_STYLES.rose).card, color: (NOTE_COLOR_STYLES[ownNote.color || 'rose'] || NOTE_COLOR_STYLES.rose).text, borderColor: (NOTE_COLOR_STYLES[ownNote.color || 'rose'] || NOTE_COLOR_STYLES.rose).border } : undefined} className={`absolute inset-x-0 top-0 line-clamp-4 min-h-[58px] rounded-2xl border border-dashed border-[#C7C7D2] bg-[#FAFAFC] px-2 py-2 text-[11px] leading-snug text-[#777782] shadow-sm dark:border-[#484854] dark:bg-[#202028] dark:text-[#B7B7C2] ${ownNote ? '' : 'chat-note-float'}`}>
                {ownNote?.text || 'Share a thought…'}
              </span>
              <span className="relative z-10 rounded-full bg-white p-1 ring-1 ring-[#E5E5EB] dark:bg-[#16161A] dark:ring-[#3B3B46]">
                <UserAvatar user={currentUser} size="lg" />
                {!ownNote && <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#E43136] text-white ring-2 ring-white dark:ring-[#16161A]"><Plus className="h-3.5 w-3.5" /></span>}
              </span>
            </span>
            <span className="max-w-full truncate text-[11px] font-semibold text-[#646470] dark:text-[#B7B7C2]">Your note</span>
          </button>
          {ownNote && (
            <button
              type="button"
              onClick={() => setShowReplies(true)}
              className="mt-0.5 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-semibold text-[#777782] hover:bg-[#F1F1F4] dark:text-[#B7B7C2] dark:hover:bg-white/10"
            >
              <MessageCircle className="h-3 w-3" />
              {ownReplies.length}
            </button>
          )}
        </div>
        {friendNotes.map((note) => renderNote(note))}
        {loading && <p className="self-center text-[11px] text-[#858590]">Loading notes…</p>}
        {loadError && <p role="status" className="max-w-[170px] self-center text-[11px] leading-snug text-[#C8282D]">{loadError}</p>}
        {!loading && !loadError && friendNotes.length === 0 && !ownNote && (
          <p className="self-center text-[11px] text-[#858590]">Notes from friends and followings appear here.</p>
        )}
      </div>

      {composerMode && (
        <div className="fixed inset-0 z-[120] grid place-items-center bg-black/45 p-4 backdrop-blur-sm" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !submitting) setComposerMode(null);
        }}>
          <form onSubmit={submitDraft} role="dialog" aria-modal="true" aria-labelledby="chat-note-dialog-title" className="w-full max-w-md rounded-3xl border border-[#E5E5EB] bg-white p-5 shadow-2xl dark:border-[#363640] dark:bg-[#1B1B22] sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 id="chat-note-dialog-title" className="text-lg font-bold text-[#202020] dark:text-white">
                {composerMode === 'note' ? ownNote ? 'Update your note' : 'Add a note' : `Reply to ${replyTarget?.authorName}'s note`}
              </h3>
              <button type="button" onClick={() => setComposerMode(null)} aria-label="Close" disabled={submitting} className="rounded-lg p-1.5 text-[#777782] hover:bg-[#F1F1F4] dark:hover:bg-white/10">
                <X className="h-5 w-5" />
              </button>
            </div>
            {composerMode === 'reply' && replyTarget && (
              <p className="mb-3 rounded-xl bg-[#F6F6F8] p-3 text-xs text-[#555560] dark:bg-[#25252D] dark:text-[#D0D0D8]">{replyTarget.text}</p>
            )}
            {composerMode === 'note' && <div className="mb-3">
              <p className="mb-2 text-xs font-semibold text-[#555560] dark:text-[#D0D0D8]">Choose note color</p>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Note color">
                {CHAT_NOTE_COLORS.map((color) => {
                  const style = NOTE_COLOR_STYLES[color];
                  const selected = noteColor === color;
                  return <button key={color} type="button" aria-label={`${color} note color`} aria-pressed={selected} onClick={() => setNoteColor(color)} className="flex h-9 w-9 items-center justify-center rounded-full border-2 transition hover:scale-110" style={{ background: style.card, borderColor: selected ? style.dot : style.border, boxShadow: selected ? `0 0 0 2px ${style.dot}33` : undefined }}>{selected && <Check className="h-4 w-4" style={{ color: style.text }} />}</button>;
                })}
              </div>
            </div>}
            <textarea
              autoFocus
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={composerMode === 'note' ? MAX_CHAT_NOTE_LENGTH : REPLY_MAX_LENGTH}
              rows={composerMode === 'note' ? 5 : 4}
              placeholder={composerMode === 'note' ? 'Share a thought with friends and followings…' : 'Write a reply…'}
              className="min-h-36 w-full resize-none rounded-2xl border border-[#DDDDE5] bg-[#FAFAFC] p-4 text-base leading-relaxed text-[#202020] outline-none focus:border-[#E43136] dark:border-[#3A3A45] dark:bg-[#141419] dark:text-white"
            />
            <div className="mt-2 flex items-center justify-between gap-3 text-xs text-[#858590]">
              <span>{composerMode === 'note' ? 'Visible for 24 hours' : 'Only the note author can see your reply'}</span>
              <span className={composerMode === 'note' && countChatNoteWords(draft) > MAX_CHAT_NOTE_WORDS ? 'font-semibold text-[#C8282D]' : ''}>
                {composerMode === 'note' ? `${countChatNoteWords(draft)} / ${MAX_CHAT_NOTE_WORDS} words` : `${draft.length} / ${REPLY_MAX_LENGTH}`}
              </span>
            </div>
            {composerMode === 'note' && countChatNoteWords(draft) > MAX_CHAT_NOTE_WORDS && <p className="mt-2 text-xs text-[#C8282D]">A note can have up to 80 words.</p>}
            {submitError && <p role="alert" className="mt-2 text-xs text-[#C8282D]">{submitError}</p>}
            <button type="submit" disabled={!draft.trim() || submitting || (composerMode === 'note' && countChatNoteWords(draft) > MAX_CHAT_NOTE_WORDS)} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#E43136] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#C8282D] disabled:cursor-not-allowed disabled:opacity-50">
              <Send className="h-4 w-4" />
              {submitting ? 'Sending…' : composerMode === 'note' ? 'Share note' : 'Send reply'}
            </button>
          </form>
        </div>
      )}

      {showReplies && (
        <div className="fixed inset-0 z-[120] grid place-items-center bg-black/45 p-4 backdrop-blur-sm" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setShowReplies(false);
        }}>
          <div role="dialog" aria-modal="true" aria-labelledby="note-replies-title" className="w-full max-w-sm rounded-2xl border border-[#E5E5EB] bg-white p-4 shadow-2xl dark:border-[#363640] dark:bg-[#1B1B22]">
            <div className="mb-3 flex items-center justify-between">
              <h3 id="note-replies-title" className="text-sm font-bold text-[#202020] dark:text-white">Replies to your note</h3>
              <button type="button" onClick={() => setShowReplies(false)} aria-label="Close replies" className="rounded-lg p-1.5 text-[#777782] hover:bg-[#F1F1F4] dark:hover:bg-white/10"><X className="h-4 w-4" /></button>
            </div>
            <div className="max-h-80 space-y-3 overflow-y-auto">
              {replyLoadError && <p role="alert" className="text-xs text-[#C8282D]">Could not load replies.</p>}
              {!replyLoadError && ownReplies.length === 0 && <p className="py-6 text-center text-xs text-[#858590]">No replies yet.</p>}
              {ownReplies.map((reply) => {
                const profile = userById.get(reply.senderId);
                return (
                  <div key={reply.id} className="flex items-start gap-2.5">
                    <UserAvatar user={{ uid: reply.senderId, displayName: profile?.displayName || reply.senderName, photoURL: profile?.photoURL || reply.senderAvatar }} size="sm" />
                    <div className="min-w-0 flex-1 rounded-xl bg-[#F6F6F8] px-3 py-2 dark:bg-[#25252D]">
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="truncate text-[11px] font-semibold text-[#33333D] dark:text-[#E5E5EA]">{profile?.displayName || reply.senderName}</span>
                        <span className="shrink-0 text-[9px] text-[#858590]">{formatReplyTime(reply.createdAt)}</span>
                      </div>
                      <p className="break-words text-xs text-[#555560] dark:text-[#D0D0D8]">{reply.text}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
