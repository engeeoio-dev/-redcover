import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDownToLine,
  ArrowLeft,
  AudioLines,
  Ban,
  Bell,
  BellOff,
  BookOpen,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  MessageCircle,
  ShieldAlert,
  Sparkles,
  UserRound,
  Video,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Book, ChatMessage, Follow, Friendship, UserProfile } from '../../models/types';
import { getChatAttachmentAccessUrl } from '../../services/firebase/storageAccessService';
import { parseChatMessageAttachment } from './chatMessageAttachments';
import { ReportModal } from './ReportModal';
import { UserAvatar } from '../common/UIPrimitives';
import { ProfileConnectionKind, ProfileConnectionsModal } from '../common/ProfileConnectionsModal';
import { RedBowlRoomLinkPreviews } from '../groups/RedBowlRoomInviteCard';

type ContactTab = 'gallery' | 'books' | 'audio' | 'files' | 'links';
type ContactMediaKind = 'photo' | 'video' | 'audio' | 'file' | 'book';

interface ContactMediaItem {
  message: ChatMessage;
  kind: ContactMediaKind;
  label: string;
  extra?: string;
  book?: NonNullable<ChatMessage['bookAttachment']>;
}

interface ContactLinkItem {
  messageId: string;
  url: string;
  href: string;
}

interface ChatContactDetailsProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile;
  allUsers: UserProfile[];
  follows: Follow[];
  friendships: Friendship[];
  books: Book[];
  chatId: string;
  messages: ChatMessage[];
  currentUserId: string;
  nickname: string;
  otherNickname?: string;
  presenceText: string;
  onEditNickname: () => void;
  onBlockUser: () => Promise<void>;
  isMuted: boolean;
  onToggleMute: () => Promise<void>;
  onChangeTheme: () => void;
  onSubmitUserReport: (reason: string, details: string, targetId: string) => Promise<void>;
  onDeleteChat?: () => void;
}

const TABS: { id: ContactTab; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: 'gallery', label: 'Gallery', icon: ImageIcon },
  { id: 'books', label: 'Books', icon: BookOpen },
  { id: 'audio', label: 'Audio', icon: AudioLines },
  { id: 'files', label: 'Files', icon: FileText },
  { id: 'links', label: 'Links', icon: ExternalLink },
];

const VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'webm', 'm4v', 'avi', 'mkv']);
const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus']);
const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'avif']);

function getFileKind(filename: string): ContactMediaKind {
  const extension = filename.split('.').pop()?.toLowerCase() || '';
  if (VIDEO_EXTENSIONS.has(extension)) return 'video';
  if (AUDIO_EXTENSIONS.has(extension)) return 'audio';
  if (IMAGE_EXTENSIONS.has(extension)) return 'photo';
  return 'file';
}

function getContactMedia(messages: ChatMessage[], currentUserId: string): ContactMediaItem[] {
  return [...messages]
    .filter((message) =>
      !message.isDeletedForEveryone &&
      !message.isDeleted &&
      !message.deletedForUsers?.includes(currentUserId)
    )
    .reverse()
    .flatMap((message) => {
      const attachment = parseChatMessageAttachment(message.text || '');
      const items: ContactMediaItem[] = [];

      if (message.bookAttachment) {
        items.push({
          message,
          kind: 'book',
          label: message.bookAttachment.title || 'Shared book',
          book: message.bookAttachment,
        });
      }

      if (attachment.type === 'image' && attachment.url) {
        items.push({
          message,
          kind: 'photo',
          label: attachment.label || 'Shared photo',
          extra: attachment.extra,
        });
      } else if (attachment.type === 'voice' && attachment.url) {
        items.push({
          message,
          kind: 'audio',
          label: 'Voice message',
          extra: attachment.extra,
        });
      } else if (attachment.type === 'file' && attachment.url) {
        items.push({
          message,
          kind: getFileKind(attachment.label),
          label: attachment.label || 'Shared file',
          extra: attachment.extra,
        });
      }

      return items;
    });
}

async function downloadAttachment(url: string, filename: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) throw new Error('The attachment could not be downloaded.');
  const blobUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename || 'redcover-attachment';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}

const SecureAttachment: React.FC<{
  chatId: string;
  item: ContactMediaItem;
  onPreview: (item: ContactMediaItem, url: string) => void;
}> = ({ chatId, item, onPreview }) => {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let active = true;
    setUrl('');
    setError('');
    void getChatAttachmentAccessUrl(chatId, item.message.id, 'direct')
      .then((signedUrl) => {
        if (active) setUrl(signedUrl);
      })
      .catch(() => {
        if (active) setError('This attachment is unavailable or you no longer have access.');
      });
    return () => {
      active = false;
    };
  }, [chatId, item.message.id]);

  const handleDownload = async () => {
    if (!url || downloading) return;
    setDownloading(true);
    setError('');
    try {
      await downloadAttachment(url, item.label);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'Download failed.');
    } finally {
      setDownloading(false);
    }
  };

  if (item.kind === 'photo' || item.kind === 'video') {
    return (
      <div className="group relative aspect-square overflow-hidden rounded-2xl bg-[#F1F1F4] dark:bg-[#1A1A22]">
        {url ? (
          <button
            type="button"
            onClick={() => onPreview(item, url)}
            className="h-full w-full cursor-zoom-in"
            aria-label={`View ${item.label}`}
          >
            {item.kind === 'video' ? (
              <video src={url} muted playsInline preload="metadata" className="h-full w-full object-cover" />
            ) : (
              <img src={url} alt={item.label} loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
            )}
          </button>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-3 text-center text-xs text-[#777780]">
            {error ? <ShieldAlert className="h-5 w-5 text-amber-500" /> : <ImageIcon className="h-5 w-5 animate-pulse" />}
            <span className="line-clamp-2">{error || 'Loading secure preview…'}</span>
          </div>
        )}
        {item.kind === 'video' && (
          <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-black/65 p-1.5 text-white">
            <Video className="h-3.5 w-3.5" />
          </span>
        )}
      </div>
    );
  }

  if (item.kind === 'audio') {
    return (
      <div className="rounded-2xl border border-[#E5E5EB] bg-white p-3 dark:border-[#2C2C35] dark:bg-[#16161A]">
        <div className="mb-2 flex min-w-0 items-center gap-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E43136]/10 text-[#E43136]">
            <AudioLines className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold">{item.label}</p>
            <p className="text-[10px] text-[#777780]">{item.extra || 'Audio attachment'}</p>
          </div>
          {url && (
            <button type="button" onClick={() => void handleDownload()} disabled={downloading} aria-label={`Download ${item.label}`} className="rounded-lg p-2 text-[#777780] hover:bg-black/5 hover:text-[#E43136] disabled:opacity-50">
              <ArrowDownToLine className="h-4 w-4" />
            </button>
          )}
        </div>
        {url && <audio controls preload="none" src={url} className="h-9 w-full" />}
        {error && <p role="status" className="mt-1 text-[10px] text-red-600">{error}</p>}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 items-center gap-3 rounded-2xl border border-[#E5E5EB] bg-white p-3 dark:border-[#2C2C35] dark:bg-[#16161A]">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E43136]/10 text-[#E43136]">
        <FileText className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-semibold">{item.label}</p>
        <p className="text-[10px] text-[#777780]">{item.extra || 'Shared file'}</p>
        {error && <p role="status" className="mt-1 text-[10px] text-red-600">{error}</p>}
      </div>
      {url && (
        <button type="button" onClick={() => void handleDownload()} disabled={downloading} aria-label={`Download ${item.label}`} className="shrink-0 rounded-xl bg-[#E43136]/10 p-2.5 text-[#E43136] hover:bg-[#E43136]/20 disabled:opacity-50">
          <ArrowDownToLine className="h-4 w-4" />
        </button>
      )}
    </div>
  );
};

export const ChatContactDetails: React.FC<ChatContactDetailsProps> = ({
  isOpen,
  onClose,
  user,
  allUsers,
  follows,
  friendships,
  books,
  chatId,
  messages,
  currentUserId,
  nickname,
  otherNickname,
  presenceText,
  onEditNickname,
  onBlockUser,
  isMuted,
  onToggleMute,
  onChangeTheme,
  onSubmitUserReport,
  onDeleteChat,
}) => {
  const [activeTab, setActiveTab] = useState<ContactTab>('gallery');
  const [visibleCount, setVisibleCount] = useState(12);
  const [reportOpen, setReportOpen] = useState(false);
  const [blockConfirmOpen, setBlockConfirmOpen] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const [muting, setMuting] = useState(false);
  const [actionError, setActionError] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [preview, setPreview] = useState<{ item: ContactMediaItem; url: string } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [connectionsModal, setConnectionsModal] = useState<ProfileConnectionKind | null>(null);
  const mediaItems = useMemo(() => getContactMedia(messages, currentUserId), [messages, currentUserId]);
  const followerUsers = useMemo(
    () => follows
      .filter((follow) => follow.followingId === user.uid)
      .map((follow) => allUsers.find((person) => person.uid === follow.followerId))
      .filter((person): person is UserProfile => Boolean(person)),
    [allUsers, follows, user.uid]
  );
  const followingUsers = useMemo(
    () => follows
      .filter((follow) => follow.followerId === user.uid)
      .map((follow) => allUsers.find((person) => person.uid === follow.followingId))
      .filter((person): person is UserProfile => Boolean(person)),
    [allUsers, follows, user.uid]
  );
  const friendUsers = useMemo(
    () => friendships
      .filter((friendship) =>
        friendship.status === 'accepted' &&
        (friendship.requesterId === user.uid || friendship.receiverId === user.uid)
      )
      .map((friendship) => {
        const friendId = friendship.requesterId === user.uid
          ? friendship.receiverId
          : friendship.requesterId;
        return allUsers.find((person) => person.uid === friendId);
      })
      .filter((person): person is UserProfile => Boolean(person)),
    [allUsers, friendships, user.uid]
  );
  const publishedBooks = useMemo(
    () => books.filter((book) => book.authorId === user.uid && book.status === 'published'),
    [books, user.uid]
  );
  const sharedLinks = useMemo<ContactLinkItem[]>(() => {
    const links: ContactLinkItem[] = [];
    messages
      .filter((message) =>
        !message.isDeletedForEveryone &&
        !message.isDeleted &&
        !message.deletedForUsers?.includes(currentUserId)
      )
      .forEach((message) => {
        const text = parseChatMessageAttachment(message.text || '').cleanText;
        const matches = text.match(/(?:https?:\/\/|www\.)[^\s<>"']+/gi) || [];
        matches.forEach((match) => {
          const url = match.replace(/[.,!?;:)\]}]+$/, '');
          const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
          try {
            const parsed = new URL(href);
            if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
              links.push({ messageId: message.id, url, href });
            }
          } catch {
            // Ignore malformed URLs.
          }
        });
      });
    return links.reverse();
  }, [messages, currentUserId]);
  const selectedItems = mediaItems.filter((item) =>
    activeTab === 'gallery' ? item.kind === 'photo' || item.kind === 'video'
      : activeTab === 'books' ? item.kind === 'book'
      : activeTab === 'audio' ? item.kind === 'audio'
      : item.kind === 'file'
  );

  useEffect(() => setVisibleCount(12), [activeTab]);
  useEffect(() => {
    if (!isOpen) {
      setPreview(null);
      setReportOpen(false);
      setBlockConfirmOpen(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleBlock = async () => {
    if (blocking) return;
    setBlocking(true);
    setActionError('');
    try {
      await onBlockUser();
      onClose();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not block this user. Please try again.');
    } finally {
      setBlocking(false);
    }
  };

  const handleToggleMute = async () => {
    if (muting) return;
    setMuting(true);
    setActionError('');
    try {
      await onToggleMute();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not update mute settings.');
    } finally {
      setMuting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-[#F7F7FA] text-[#202020] dark:bg-[#09090D] dark:text-[#F4F4F6]">
      <div className="mx-auto flex h-full w-full max-w-3xl flex-col border-x border-[#E5E5EB] bg-[#FAFAFB] shadow-2xl dark:border-[#22222A] dark:bg-[#0E0E12]">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-[#E5E5EB] bg-white/90 px-4 backdrop-blur-md dark:border-[#22222A] dark:bg-[#121217]/90">
          <button type="button" onClick={onClose} aria-label="Back to chat" className="rounded-xl p-2 text-[#6E6E77] hover:bg-black/5 hover:text-[#E43136] dark:hover:bg-white/5">
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold">Chat profile</p>
            <p className="truncate text-[10px] text-[#777780]">{presenceText || `@${user.username}`}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close profile details" className="rounded-xl p-2 text-[#6E6E77] hover:bg-black/5 dark:hover:bg-white/5">
            <X className="h-4 w-4" />
          </button>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <section className="relative overflow-hidden border-b border-[#E5E5EB] bg-white px-5 pb-6 pt-8 dark:border-[#22222A] dark:bg-[#121217] sm:px-10">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-br from-[#E43136]/20 via-[#FBE5E8]/60 to-violet-500/10 dark:from-[#E43136]/20 dark:via-[#2D1619] dark:to-violet-500/10" />
            {user.coverURL && (
              <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-cover bg-center opacity-30" style={{ backgroundImage: `url(${user.coverURL})` }} />
            )}
            <div className="relative flex flex-col items-center text-center">
              <div className="rounded-full bg-white p-1.5 shadow-xl ring-1 ring-black/5 dark:bg-[#1A1A22]">
                <UserAvatar user={user} size="xl" showPresence className="!h-28 !w-28 text-3xl" />
              </div>
              <h1 className="mt-3 max-w-full truncate font-display text-xl font-bold sm:text-2xl">{user.displayName}</h1>
              <p className="mt-0.5 text-xs text-[#777780] dark:text-[#A4A4AE]">@{user.username}</p>
              {user.bio && <p className="mt-3 max-w-lg text-sm leading-relaxed text-[#555560] dark:text-[#C2C2CB]">{user.bio}</p>}
              {user.bio && <RedBowlRoomLinkPreviews text={user.bio} />}
              <div className="mt-5 grid w-full max-w-xl grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  { kind: 'followers' as const, label: 'Followers', count: user.followersCount || 0 },
                  { kind: 'following' as const, label: 'Following', count: user.followingCount || 0 },
                  { kind: 'friends' as const, label: 'Friends', count: user.friendsCount ?? friendUsers.length },
                  { kind: 'books' as const, label: 'Books', count: publishedBooks.length },
                ].map((stat) => (
                  <button
                    key={stat.kind}
                    type="button"
                    onClick={() => setConnectionsModal(stat.kind)}
                    className="rounded-2xl border border-[#E8E8ED] bg-white/80 px-2 py-3 transition duration-200 hover:-translate-y-0.5 hover:border-[#E43136]/40 hover:bg-[#FFF5F5] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E43136] dark:border-[#30303A] dark:bg-[#1A1A22]/90 dark:hover:bg-[#29191C]"
                  >
                    <span className="block text-base font-bold text-[#202020] dark:text-white">{stat.count.toLocaleString()}</span>
                    <span className="text-[10px] font-medium text-[#777780] dark:text-[#A4A4AE]">{stat.label}</span>
                  </button>
                ))}
              </div>
              <Link to={`/profile/${user.uid}`} onClick={onClose} className="mt-4 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#E43136] to-[#B9272D] px-6 py-2.5 text-xs font-bold text-white shadow-lg shadow-[#E43136]/20 transition hover:-translate-y-0.5">
                <UserRound className="h-3.5 w-3.5" />
                View profile
              </Link>
            </div>

            <div className="relative mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <button type="button" onClick={onEditNickname} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#E5E5EB] bg-white px-2 py-2 text-[11px] font-semibold transition hover:border-[#E43136] hover:text-[#E43136] dark:border-[#30303A] dark:bg-[#1A1A22]">
                <MessageCircle className="h-3.5 w-3.5" /> Edit nickname
              </button>
              <button type="button" onClick={() => void handleToggleMute()} disabled={muting} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#E5E5EB] bg-white px-2 py-2 text-[11px] font-semibold transition hover:border-[#E43136] hover:text-[#E43136] disabled:opacity-50 dark:border-[#30303A] dark:bg-[#1A1A22]">
                {isMuted ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
                {muting ? 'Saving…' : isMuted ? 'Unmute' : 'Mute'}
              </button>
              <button type="button" onClick={() => setReportOpen(true)} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#E5E5EB] bg-white px-2 py-2 text-[11px] font-semibold transition hover:border-amber-500 hover:text-amber-600 dark:border-[#30303A] dark:bg-[#1A1A22]">
                <ShieldAlert className="h-3.5 w-3.5" /> Report
              </button>
              <button type="button" onClick={() => { setActionError(''); setBlockConfirmOpen(true); }} disabled={blocking} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-2 py-2 text-[11px] font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-50 dark:border-red-900/50 dark:bg-red-950/20 dark:text-red-300">
                <Ban className="h-3.5 w-3.5" /> {blocking ? 'Blocking…' : 'Block'}
              </button>
            </div>

            <div className="relative mt-3 grid gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-[#E5E5EB] bg-[#FAFAFB] px-3 py-2.5 dark:border-[#30303A] dark:bg-[#1A1A22]">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-[#8B8B95]">Your nickname for them</p>
                <p className="mt-0.5 truncate text-xs font-semibold">{nickname || 'Not set'}</p>
              </div>
              <div className="rounded-xl border border-[#E5E5EB] bg-[#FAFAFB] px-3 py-2.5 dark:border-[#30303A] dark:bg-[#1A1A22]">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-[#8B8B95]">Their nickname for you</p>
                <p className="mt-0.5 truncate text-xs font-semibold">{otherNickname || 'Not set'}</p>
              </div>
            </div>

            {actionError && <p role="alert" className="relative mt-3 text-center text-xs text-red-600">{actionError}</p>}

            <button type="button" onClick={onChangeTheme} className="relative mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-[#E43136]/20 bg-gradient-to-r from-[#FFF3F4] to-white px-4 py-3 text-xs font-bold text-[#B9272D] transition hover:border-[#E43136]/50 hover:shadow-md dark:from-[#2D1619] dark:to-[#1A1A22] dark:text-[#FF9CA1]">
              <Sparkles className="h-4 w-4" /> Change chat theme
            </button>
            {onDeleteChat && (
              <button type="button" onClick={onDeleteChat} className="mt-2 w-full rounded-xl px-3 py-2 text-[11px] font-semibold text-[#888892] transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/20">
                Delete conversation
              </button>
            )}
          </section>

          <section className="px-4 pb-8 pt-5 sm:px-8">
            <div className="mb-4 flex items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold">Shared with each other</h2>
                <p className="mt-0.5 text-[11px] text-[#777780] dark:text-[#A4A4AE]">Photos, books, voice notes and files from this chat.</p>
              </div>
            </div>

            <div role="tablist" aria-label="Shared chat media" className="mb-4 grid grid-cols-5 gap-1 rounded-2xl border border-[#E5E5EB] bg-white p-1 dark:border-[#2C2C35] dark:bg-[#121217]">
              {TABS.map(({ id, label, icon: Icon }) => {
                const count = id === 'links' ? sharedLinks.length : mediaItems.filter((item) =>
                  id === 'gallery' ? item.kind === 'photo' || item.kind === 'video'
                    : id === 'books' ? item.kind === 'book'
                    : id === 'audio' ? item.kind === 'audio'
                    : item.kind === 'file'
                ).length;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === id}
                    onClick={() => setActiveTab(id)}
                    className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-[10px] font-semibold transition sm:flex-row sm:gap-1.5 sm:text-xs ${
                      activeTab === id
                        ? 'bg-[#E43136] text-white shadow-sm'
                        : 'text-[#777780] hover:bg-[#F4F4F6] dark:hover:bg-[#1A1A22]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{label}</span>
                    <span className={`hidden rounded-full px-1.5 text-[9px] sm:inline ${activeTab === id ? 'bg-white/20' : 'bg-black/5 dark:bg-white/10'}`}>{count}</span>
                  </button>
                );
              })}
            </div>

            {activeTab === 'links' ? (
              sharedLinks.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#D8D8E0] bg-white/70 px-4 py-12 text-center dark:border-[#30303A] dark:bg-[#121217]">
                  <ExternalLink className="mx-auto mb-2 h-5 w-5 text-[#E43136]" />
                  <p className="text-sm font-semibold">No links shared yet</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {sharedLinks.slice(0, visibleCount).map((item, index) => (
                    <a
                      key={`${item.messageId}-${item.url}-${index}`}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open shared link ${item.url} in a new tab`}
                      className="flex min-w-0 items-center gap-3 rounded-2xl border border-[#E5E5EB] bg-white p-3 text-xs text-[#202020] transition hover:border-[#E43136] hover:text-[#E43136] dark:border-[#2C2C35] dark:bg-[#16161A] dark:text-[#F4F4F6]"
                    >
                      <ExternalLink className="h-4 w-4 shrink-0 text-[#E43136]" />
                      <span className="min-w-0 flex-1 truncate">{item.url}</span>
                      <span className="shrink-0 text-[10px] font-semibold text-[#E43136]">Open</span>
                    </a>
                  ))}
                </div>
              )
            ) : selectedItems.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#D8D8E0] bg-white/70 px-4 py-12 text-center dark:border-[#30303A] dark:bg-[#121217]">
                <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#E43136]/10 text-[#E43136]">
                  {activeTab === 'gallery' ? <ImageIcon className="h-5 w-5" /> : activeTab === 'books' ? <BookOpen className="h-5 w-5" /> : activeTab === 'audio' ? <AudioLines className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
                </div>
                <p className="text-sm font-semibold">Nothing shared here yet</p>
                <p className="mt-1 text-xs text-[#777780]">Items you share in this conversation will show up here.</p>
              </div>
            ) : activeTab === 'books' ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {selectedItems.slice(0, visibleCount).map((item) => {
                  const bookId = item.book?.id || item.book?.bookId;
                  const card = (
                    <div className="h-full overflow-hidden rounded-2xl border border-[#E5E5EB] bg-white p-3 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md dark:border-[#2C2C35] dark:bg-[#16161A]">
                      <div className="mb-3 aspect-[3/4] overflow-hidden rounded-xl bg-[#F1F1F4] dark:bg-[#20202A]">
                        {item.book?.coverURL ? <img src={item.book.coverURL} alt="" loading="lazy" className="h-full w-full object-cover" /> : <BookOpen className="m-auto h-8 w-8 text-[#E43136]" />}
                      </div>
                      <p className="line-clamp-2 text-xs font-bold">{item.label}</p>
                      <p className="mt-1 truncate text-[10px] text-[#777780]">{item.book?.author || item.book?.authorName || 'Shared book'}</p>
                    </div>
                  );
                  return bookId ? <Link key={item.message.id} to={`/book/${bookId}`} onClick={onClose}>{card}</Link> : <div key={item.message.id}>{card}</div>;
                })}
              </div>
            ) : activeTab === 'gallery' ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {selectedItems.slice(0, visibleCount).map((item) => (
                  <SecureAttachment key={`${item.message.id}-${item.kind}`} chatId={chatId} item={item} onPreview={(selected, url) => { setZoom(1); setPreviewError(''); setPreview({ item: selected, url }); }} />
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {selectedItems.slice(0, visibleCount).map((item) => (
                  <SecureAttachment key={`${item.message.id}-${item.kind}`} chatId={chatId} item={item} onPreview={(selected, url) => { setZoom(1); setPreviewError(''); setPreview({ item: selected, url }); }} />
                ))}
              </div>
            )}

            {(activeTab === 'links' ? sharedLinks.length : selectedItems.length) > visibleCount && (
              <button type="button" onClick={() => setVisibleCount((count) => count + 12)} className="mt-4 w-full rounded-xl border border-[#E5E5EB] bg-white px-4 py-2.5 text-xs font-semibold text-[#6E6E77] transition hover:border-[#E43136] hover:text-[#E43136] dark:border-[#2C2C35] dark:bg-[#16161A]">
                Load more ({(activeTab === 'links' ? sharedLinks.length : selectedItems.length) - visibleCount} remaining)
              </button>
            )}
          </section>
        </main>
      </div>

      {preview && (
        <div className="fixed inset-0 z-[70] flex flex-col items-center justify-center bg-black/95 p-3 text-white sm:p-6">
          <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-3 p-3 sm:p-5">
            <p className="min-w-0 flex-1 truncate text-xs font-medium">{preview.item.label}</p>
            <div className="flex shrink-0 items-center gap-1">
              {preview.item.kind === 'photo' && (
                <>
                  <button type="button" onClick={() => setZoom((value) => Math.max(1, value - 0.25))} aria-label="Zoom out" className="rounded-xl bg-white/10 p-2 hover:bg-white/20"><ZoomOut className="h-4 w-4" /></button>
                  <button type="button" onClick={() => setZoom((value) => Math.min(3, value + 0.25))} aria-label="Zoom in" className="rounded-xl bg-white/10 p-2 hover:bg-white/20"><ZoomIn className="h-4 w-4" /></button>
                </>
              )}
              <button type="button" onClick={() => void downloadAttachment(preview.url, preview.item.label).then(() => setPreviewError('')).catch((error: unknown) => setPreviewError(error instanceof Error ? error.message : 'Download failed.'))} aria-label="Download attachment" className="rounded-xl bg-white/10 p-2 hover:bg-white/20"><ArrowDownToLine className="h-4 w-4" /></button>
              <button type="button" onClick={() => setPreview(null)} aria-label="Close preview" className="rounded-xl bg-white/10 p-2 hover:bg-white/20"><X className="h-4 w-4" /></button>
            </div>
          </div>
          {preview.item.kind === 'video' ? (
            <video src={preview.url} controls autoPlay playsInline className="max-h-[85vh] max-w-full rounded-xl" />
          ) : (
            <img src={preview.url} alt={preview.item.label} className="max-h-[85vh] max-w-full rounded-xl object-contain transition-transform duration-200" style={{ transform: `scale(${zoom})` }} />
          )}
          {previewError && <p role="alert" className="absolute bottom-4 rounded-lg bg-red-950/80 px-3 py-2 text-xs text-white">{previewError}</p>}
        </div>
      )}

      {blockConfirmOpen && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setBlockConfirmOpen(false); }}>
          <section role="alertdialog" aria-modal="true" aria-labelledby="block-confirm-title" className="w-full max-w-sm rounded-t-3xl border border-[#E5E5EB] bg-white p-5 shadow-2xl dark:border-[#30303A] dark:bg-[#17171D] sm:rounded-2xl">
            <h3 id="block-confirm-title" className="text-base font-bold">Block {user.displayName}?</h3>
            <p className="mt-2 text-sm text-[#777780] dark:text-[#A4A4AE]">They won’t be able to message you. You can manage blocked users later in your settings.</p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setBlockConfirmOpen(false)} disabled={blocking} className="min-h-11 rounded-xl border border-[#E5E5EB] px-3 text-sm font-semibold dark:border-[#30303A]">Cancel</button>
              <button type="button" onClick={() => void handleBlock()} disabled={blocking} className="min-h-11 rounded-xl bg-red-600 px-3 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60">{blocking ? 'Blocking…' : 'Block user'}</button>
            </div>
            {actionError && <p role="alert" className="mt-3 text-center text-xs text-red-600">{actionError}</p>}
          </section>
        </div>
      )}
      <ReportModal
        isOpen={reportOpen}
        onClose={() => setReportOpen(false)}
        targetType="user"
        targetId={user.uid}
        targetTitle={user.displayName}
        onSubmitReport={(reason, details) => onSubmitUserReport(reason, details, user.uid)}
      />
      {connectionsModal && (
        <ProfileConnectionsModal
          kind={connectionsModal}
          profileName={user.displayName}
          people={
            connectionsModal === 'followers'
              ? followerUsers
              : connectionsModal === 'following'
              ? followingUsers
              : connectionsModal === 'friends'
              ? friendUsers
              : undefined
          }
          books={connectionsModal === 'books' ? publishedBooks : undefined}
          onClose={() => setConnectionsModal(null)}
        />
      )}
    </div>
  );
};
