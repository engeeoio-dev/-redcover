import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  Heart,
  MessageSquare,
  UserPlus,
  UserCheck,
  BookOpen,
  Users,
  Sparkles,
  ShieldAlert,
  Check,
  X,
  Trash2,
  ExternalLink,
  Trash,
  Settings,
} from 'lucide-react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../../services/firebase/firebaseConfig';
import { Friendship, NotificationItem } from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';
import {
  bundleNotifications,
  BundledNotification,
  isReadingInviteExpired,
} from './notificationBundles';

interface NotificationCenterProps {
  notifications: NotificationItem[];
  friendships: Friendship[];
  isOpen: boolean;
  onClose: () => void;
  onMarkRead: (notificationId: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onDeleteNotification: (notificationId: string) => Promise<void>;
  onAcceptFriendRequest?: (friendshipId: string) => Promise<void>;
  onDeclineFriendRequest?: (friendshipId: string) => Promise<void>;
  onAcceptGroupInvite?: (invitationId: string, groupId: string) => Promise<void>;
  onDeclineGroupInvite?: (invitationId: string, groupId: string) => Promise<void>;
  onAcceptReadingInvite?: (notification: NotificationItem) => Promise<void>;
  onDeclineReadingInvite?: (notification: NotificationItem) => Promise<void>;
  onActionError?: (message: string) => void;
}

export const NotificationCenter: React.FC<NotificationCenterProps> = ({
  notifications,
  friendships,
  isOpen,
  onClose,
  onMarkRead,
  onMarkAllRead,
  onDeleteNotification,
  onAcceptFriendRequest,
  onDeclineFriendRequest,
  onAcceptGroupInvite,
  onDeclineGroupInvite,
  onAcceptReadingInvite,
  onDeclineReadingInvite,
  onActionError,
}) => {
  const navigate = useNavigate();
  const [section, setSection] = useState<'all' | 'requests' | 'comments' | 'system'>('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [busyNotificationId, setBusyNotificationId] = useState('');
  const [clearingAll, setClearingAll] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notifPrefs, setNotifPrefs] = useState({
    likes: true,
    comments: true,
    newBooks: true,
    chats: true,
    requests: true,
    follows: true,
  });
  const [savingPrefKey, setSavingPrefKey] = useState<string | null>(null);
  const [shakeNotificationIds, setShakeNotificationIds] = useState<string[]>([]);

  useEffect(() => {
    if (!isOpen || !settingsOpen) return;
    let cancelled = false;
    const loadPrefs = async () => {
      try {
        const cached = localStorage.getItem('rc_push_prefs');
        if (cached) {
          setNotifPrefs((prev) => ({ ...prev, ...JSON.parse(cached) }));
        }
      } catch {}
      try {
        const getFn = httpsCallable(functions, 'getNotificationPreferences');
        const res = await getFn();
        if (!cancelled && res.data && typeof res.data === 'object') {
          setNotifPrefs((prev) => ({ ...prev, ...(res.data as Record<string, boolean>) }));
        }
      } catch {}
    };
    void loadPrefs();
    return () => { cancelled = true; };
  }, [isOpen, settingsOpen]);

  const handleTogglePref = async (key: keyof typeof notifPrefs) => {
    const next = { ...notifPrefs, [key]: !notifPrefs[key] };
    setNotifPrefs(next);
    setSavingPrefKey(key);
    try {
      localStorage.setItem('rc_push_prefs', JSON.stringify(next));
    } catch {}
    try {
      const updateFn = httpsCallable(functions, 'updateNotificationPreferences');
      await updateFn({ prefs: next });
    } catch {
      onActionError?.('Could not sync notification preference.');
    } finally {
      setSavingPrefKey(null);
    }
  };
  const [swiping, setSwiping] = useState<{ id: string; deltaX: number; settling?: boolean } | null>(null);
  const wasOpenRef = useRef(false);
  const swipeStartRef = useRef<{ id: string; x: number; y: number; deltaX: number; horizontal: boolean } | null>(null);
  const suppressClickUntilRef = useRef(0);
  const notificationsRef = useRef(notifications);
  const markAllReadRef = useRef(onMarkAllRead);
  notificationsRef.current = notifications;
  markAllReadRef.current = onMarkAllRead;

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      setShakeNotificationIds([]);
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    const unreadIds = notificationsRef.current.filter((notification) => !notification.read).map((notification) => notification.id);
    if (!unreadIds.length) return;
    setShakeNotificationIds(unreadIds);
    const timer = window.setTimeout(() => setShakeNotificationIds([]), 950);
    void markAllReadRef.current().catch((error) => {
      console.warn('Could not mark notifications as read:', error);
    });
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const getSection = (n: NotificationItem) => {
    if (n.category === 'system' || n.type === 'system_announcement') return 'system';
    if (n.type === 'book_comment' || n.type === 'comment_reply') return 'comments';
    if (
      n.type === 'friend_request' || n.type === 'group_invite' ||
      n.type === 'reading_invite' || n.type === 'together_server_invite' ||
      n.actionState === 'pending'
    ) return 'requests';
    return 'all';
  };
  const sectionNotifications = section === 'all'
    ? notifications
    : notifications.filter((n) => getSection(n) === section);
  const filtered = unreadOnly ? sectionNotifications.filter((n) => !n.read) : sectionNotifications;
  const bundled = bundleNotifications(filtered);
  const unreadCount = notifications.filter((n) => !n.read).length;
  const sectionUnreadCount = (key: typeof section) => key === 'all'
    ? unreadCount
    : notifications.filter((n) => getSection(n) === key && !n.read).length;

  const getFriendRequest = (notification: NotificationItem) => friendships.find(
    (friendship) =>
      friendship.id === notification.targetId &&
      friendship.requesterId === notification.actorId &&
      friendship.receiverId === notification.recipientId
  ) || friendships.find(
    (friendship) =>
      friendship.requesterId === notification.actorId &&
      friendship.receiverId === notification.recipientId
  );

  const runNotificationAction = async (id: string, action: () => Promise<void>) => {
    if (busyNotificationId) return;
    setBusyNotificationId(id);
    try {
      await action();
    } catch (error) {
      console.error('Notification action failed:', error);
      onActionError?.(error instanceof Error ? error.message : 'Could not complete this notification action.');
    } finally {
      setBusyNotificationId('');
    }
  };

  const getNotificationIcon = (category: string, type?: string) => {
    switch (type || category) {
      case 'book_like':
        return <Heart className="w-4 h-4 text-rose-500" />;
      case 'book_comment':
      case 'comment_reply':
        return <MessageSquare className="w-4 h-4 text-blue-500" />;
      case 'friend_request':
        return <UserPlus className="w-4 h-4 text-[#E43136]" />;
      case 'friend_accept':
        return <UserCheck className="w-4 h-4 text-emerald-500" />;
      case 'follow':
        return <UserCheck className="w-4 h-4 text-purple-500" />;
      case 'reading_invite':
        return <BookOpen className="w-4 h-4 text-amber-500" />;
      case 'group_invite':
        return <Users className="w-4 h-4 text-indigo-500" />;
      case 'friend_suggestion':
        return <Sparkles className="w-4 h-4 text-amber-500" />;
      case 'system_announcement':
      case 'system':
        return <ShieldAlert className="w-4 h-4 text-[#E43136]" />;
      default:
        return <Bell className="w-4 h-4 text-[#E43136]" />;
    }
  };

  const handleNotificationClick = async (bundle: BundledNotification) => {
    if (Date.now() < suppressClickUntilRef.current) return;
    if (bundle.destination) {
      onClose();
      navigate(bundle.destination);
    }
    const unreadItems = bundle.items.filter((i) => !i.read);
    if (unreadItems.length > 0) {
      void Promise.allSettled(unreadItems.map((i) => onMarkRead(i.id))).catch((error) => {
        console.warn('Could not mark notification as read:', error);
      });
    }
  };

  const handleSwipeStart = (event: React.PointerEvent<HTMLDivElement>, bundleKey: string) => {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
    if ((event.target as HTMLElement).closest('button, a, input, textarea, select')) return;
    swipeStartRef.current = {
      id: bundleKey,
      x: event.clientX,
      y: event.clientY,
      deltaX: 0,
      horizontal: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleSwipeMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.horizontal && Math.abs(dx) < 9 && Math.abs(dy) < 9) return;
    if (!start.horizontal && Math.abs(dy) > Math.abs(dx)) {
      swipeStartRef.current = null;
      return;
    }
    start.horizontal = true;
    start.deltaX = Math.max(-132, Math.min(132, dx));
    setSwiping({ id: start.id, deltaX: start.deltaX });
  };

  const handleSwipeEnd = (bundleItems?: NotificationItem[]) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start?.horizontal) return;
    suppressClickUntilRef.current = Date.now() + 500;
    if (Math.abs(start.deltaX) >= 100) {
      setSwiping({ id: start.id, deltaX: Math.sign(start.deltaX) * Math.max(window.innerWidth, 520), settling: true });
      const idsToDelete = bundleItems ? bundleItems.map((i) => i.id) : [start.id];
      window.setTimeout(() => {
        void Promise.allSettled(idsToDelete.map((id) => onDeleteNotification(id))).catch((error) => {
          console.warn('Could not dismiss notification:', error);
        }).finally(() => setSwiping(null));
      }, 180);
      return;
    }
    setSwiping({ id: start.id, deltaX: 0, settling: true });
    window.setTimeout(() => setSwiping((current) => current?.id === start.id ? null : current), 230);
  };

  const formatRelativeTime = (iso: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    const diff = Math.floor((Date.now() - d.getTime()) / 1000);
    if (diff < 60) return 'Just now';
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return `${Math.floor(diff / 86400)}d ago`;
  };

  const handleClearAll = async () => {
    if (clearingAll || notifications.length === 0) return;
    setClearingAll(true);
    try {
      await Promise.allSettled(notifications.map((n) => onDeleteNotification(n.id)));
    } finally {
      setClearingAll(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-end sm:p-4 pt-14 bg-black/45 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md h-[calc(100dvh-3.5rem)] sm:h-[650px] bg-white dark:bg-[#121217] sm:rounded-2xl shadow-2xl border border-[#E5E5EB] dark:border-[#22222A] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-[#E5E5EB] dark:border-[#22222A] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-[#E43136]" />
            <h3 className="font-bold text-base text-[#202020] dark:text-[#F4F4F6]">
              Notifications
            </h3>
            {unreadCount > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E43136] text-white">
                {unreadCount} new
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="text-xs font-semibold text-[#E43136] hover:underline cursor-pointer"
              >
                Mark all read
              </button>
            )}
            {notifications.length > 0 && (
              <button
                type="button"
                disabled={clearingAll}
                onClick={() => void handleClearAll()}
                className="text-xs font-medium text-[#777780] hover:text-[#E43136] transition-colors cursor-pointer disabled:opacity-50"
                title="Clear all notifications"
              >
                {clearingAll ? 'Clearing…' : 'Clear all'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              aria-label="Notification settings"
              title="Push Notification Settings"
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                settingsOpen
                  ? 'bg-[#FFF3F4] text-[#E43136] dark:bg-[#E43136]/15'
                  : 'text-[#8E8E98] hover:text-[#202020] dark:hover:text-white'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              className="p-1 rounded-lg text-[#8E8E98] hover:text-[#202020] dark:hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Push Notification Settings Panel */}
        {settingsOpen && (
          <div className="p-4 border-b border-[#E5E5EB] dark:border-[#22222A] bg-[#FAFAFB] dark:bg-[#16161C] space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-xs font-bold text-[#202020] dark:text-[#F4F4F6]">
                  Push Notification Settings
                </h4>
                <p className="text-[11px] text-[#777780] dark:text-[#9E9EA9]">
                  Choose which alerts appear outside the app
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="text-[11px] font-semibold text-[#E43136] hover:underline cursor-pointer"
              >
                Done
              </button>
            </div>
            <div className="space-y-2">
              {([
                { key: 'likes', label: 'Likes', desc: 'When someone likes your book or moment' },
                { key: 'comments', label: 'Comments & Replies', desc: 'When someone comments on your story' },
                { key: 'newBooks', label: 'New Books (Following & Friends)', desc: 'When authors you follow publish a book' },
                { key: 'chats', label: 'Chat & Group Messages', desc: 'Direct messages and group chats' },
                { key: 'requests', label: 'Friend & Co-Read Requests', desc: 'Friend requests, group & reading invites' },
                { key: 'follows', label: 'New Followers', desc: 'When someone starts following you' },
              ] as const).map((item) => {
                const enabled = notifPrefs[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    disabled={savingPrefKey === item.key}
                    onClick={() => void handleTogglePref(item.key)}
                    className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-white dark:bg-[#1E1E26] border border-[#E5E5EB] dark:border-[#2C2C36] text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#202020] dark:text-[#F4F4F6]">
                        {item.label}
                      </p>
                      <p className="text-[10px] text-[#777780] dark:text-[#9E9EA9] truncate">
                        {item.desc}
                      </p>
                    </div>
                    <span
                      className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                        enabled ? 'bg-[#E43136] justify-end' : 'bg-[#D4D4D8] dark:bg-[#3A3A44] justify-start'
                      }`}
                    >
                      <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Filter Tabs */}
        <div className="px-3 py-2 bg-[#FAFAFB] dark:bg-[#0E0E12] border-b border-[#E5E5EB] dark:border-[#22222A] flex items-center gap-1.5 overflow-x-auto">
          {([
            ['all', 'All'],
            ['requests', 'Requests'],
            ['comments', 'Comments'],
            ['system', 'System'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSection(key)}
              className={`shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                section === key
                  ? 'bg-[#E43136] text-white'
                  : 'text-[#6E6E77] hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              {label}{sectionUnreadCount(key) > 0 ? ` · ${sectionUnreadCount(key)}` : ''}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={unreadOnly}
            onClick={() => setUnreadOnly((value) => !value)}
            className={`ml-auto shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
              unreadOnly ? 'bg-[#202027] text-white dark:bg-white dark:text-[#15151A]' : 'text-[#6E6E77] hover:bg-black/5 dark:hover:bg-white/5'
            }`}
          >
            Unread
          </button>
        </div>

        {/* Notifications Stream */}
        <div className="flex-1 overflow-y-auto divide-y divide-[#E5E5EB]/60 dark:divide-[#22222A]/60">
          {bundled.length === 0 ? (
            <div className="text-center py-20 text-xs text-[#8E8E98]">
              <Bell className="w-8 h-8 text-[#CCC] dark:text-[#444] mx-auto mb-2" />
              <p>No notifications to display.</p>
            </div>
          ) : (
            bundled.map((bundle) => {
              const notif = bundle.primary;
              const inviteExpired = notif.type === 'reading_invite' && isReadingInviteExpired(notif.createdAt);
              return (
              <div key={bundle.key} className="relative overflow-hidden">
                {swiping?.id === bundle.key && Math.abs(swiping.deltaX) > 14 && (
                  <div className="absolute inset-0 flex items-center bg-rose-600 px-5 text-white">
                    <div className={`flex w-full items-center ${swiping.deltaX > 0 ? 'justify-start' : 'justify-end'}`}>
                      <Trash className="h-5 w-5" />
                    </div>
                  </div>
                )}
                <div
                  onClick={() => handleNotificationClick(bundle)}
                  onPointerDown={(event) => handleSwipeStart(event, bundle.key)}
                  onPointerMove={handleSwipeMove}
                  onPointerUp={() => handleSwipeEnd(bundle.items)}
                  onPointerCancel={() => handleSwipeEnd(bundle.items)}
                  style={{
                    transform: swiping?.id === bundle.key ? `translateX(${swiping.deltaX}px)` : undefined,
                    transition: swiping?.id === bundle.key && !swiping.settling ? 'none' : 'transform 180ms cubic-bezier(.2,.8,.2,1)',
                    touchAction: 'pan-y',
                  }}
                  className={`group relative p-3.5 flex gap-3 cursor-grab active:cursor-grabbing ${
                    bundle.items.some((i) => shakeNotificationIds.includes(i.id)) ? 'notification-spring-shake' : ''
                  } ${
                    bundle.unread
                      ? 'bg-[#FFF9F9] dark:bg-[#E43136]/5 hover:bg-[#FFF2F2] dark:hover:bg-[#E43136]/10'
                      : 'bg-white dark:bg-[#121217] hover:bg-[#FAFAFB] dark:hover:bg-[#181820]'
                  }`}
                >
                <div className="shrink-0 mt-0.5">
                  {notif.actorName && notif.type !== 'system_announcement' ? (
                    <div className="relative">
                      <UserAvatar photoURL={notif.actorAvatar} name={notif.actorName} size="sm" />
                      <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-white dark:bg-[#1A1A22] border border-[#E5E5EB] dark:border-[#2A2A38] shadow-xs">
                        {getNotificationIcon(notif.category, notif.type)}
                      </span>
                    </div>
                  ) : (
                    <div className="w-9 h-9 rounded-xl bg-white dark:bg-[#1A1A22] border border-[#E5E5EB] dark:border-[#2A2A38] flex items-center justify-center shadow-2xs">
                      {getNotificationIcon(notif.category, notif.type)}
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-1 mb-0.5">
                    <h4 className="text-xs font-semibold text-[#202020] dark:text-[#F4F4F6]">
                      {bundle.displayTitle}
                    </h4>
                    <span className="text-[10px] text-[#8E8E98] shrink-0">
                      {formatRelativeTime(notif.createdAt)}
                    </span>
                  </div>

                  <p className="text-xs text-[#555] dark:text-[#AAA] leading-relaxed line-clamp-2">
                    {bundle.displayBody}
                  </p>

                  {/* Inline Action Buttons for Interactive Invitations */}
                  {notif.type === 'friend_request' && getFriendRequest(notif)?.status === 'pending' && getFriendRequest(notif)?.receiverId === notif.recipientId && onAcceptFriendRequest && onDeclineFriendRequest && (
                    <div
                      className="mt-2.5 flex items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={busyNotificationId === notif.id}
                        onClick={() => runNotificationAction(notif.id, async () => {
                          const request = getFriendRequest(notif);
                          if (request) await onAcceptFriendRequest(request.id);
                        })}
                        className="px-3 py-1 rounded-lg text-xs font-semibold text-white bg-[#E43136] hover:bg-[#D92D32] transition-colors cursor-pointer inline-flex items-center gap-1 shadow-2xs"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Accept</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyNotificationId === notif.id}
                        onClick={() => runNotificationAction(notif.id, async () => {
                          const request = getFriendRequest(notif);
                          if (request) await onDeclineFriendRequest(request.id);
                        })}
                        className="px-2.5 py-1 rounded-lg text-xs font-medium text-[#6E6E77] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                      >
                        Decline
                      </button>
                    </div>
                  )}

                  {notif.type === 'friend_request' && getFriendRequest(notif)?.status !== 'pending' && (
                    <span className="mt-2 inline-flex rounded-md bg-black/5 px-2 py-1 text-[10px] font-medium text-[#777780] dark:bg-white/5 dark:text-[#AAA]">
                      {getFriendRequest(notif)?.status === 'accepted' ? 'Already friends' : getFriendRequest(notif)?.status === 'rejected' ? 'Request declined' : getFriendRequest(notif)?.status === 'blocked' ? 'Blocked' : 'Request no longer available'}
                    </span>
                  )}

                  {notif.type === 'group_invite' && onAcceptGroupInvite && onDeclineGroupInvite && (
                    <div
                      className="mt-2.5 flex items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={busyNotificationId === notif.id}
                        onClick={() => runNotificationAction(notif.id, async () => {
                          if (notif.targetId) {
                            let groupId = '';
                            try {
                              groupId = new URL(notif.link, window.location.origin).searchParams.get('groupId') || '';
                            } catch {}
                            await onAcceptGroupInvite(notif.targetId, groupId || notif.targetId);
                          }
                          await onDeleteNotification(notif.id);
                          if (notif.link) navigate(notif.link);
                          onClose();
                        })}
                        className="px-3 py-1 rounded-lg text-xs font-semibold text-white bg-[#E43136] hover:bg-[#D92D32] transition-colors cursor-pointer inline-flex items-center gap-1 shadow-2xs"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Join Group</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyNotificationId === notif.id}
                        onClick={() => runNotificationAction(notif.id, async () => {
                          if (notif.targetId) {
                            let groupId = '';
                            try {
                              groupId = new URL(notif.link, window.location.origin).searchParams.get('groupId') || '';
                            } catch {}
                            await onDeclineGroupInvite(notif.targetId, groupId || notif.targetId);
                          }
                          await onDeleteNotification(notif.id);
                        })}
                        className="px-2.5 py-1 rounded-lg text-xs font-medium text-[#6E6E77] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                      >
                        Decline
                      </button>
                    </div>
                  )}

                  {notif.type === 'reading_invite' && !inviteExpired && onAcceptReadingInvite && onDeclineReadingInvite && (
                    <div
                      className="mt-2.5 flex items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={busyNotificationId === notif.id}
                        onClick={() => runNotificationAction(notif.id, async () => {
                          await onAcceptReadingInvite(notif);
                          await onDeleteNotification(notif.id);
                          onClose();
                        })}
                        className="px-3 py-1 rounded-lg text-xs font-semibold text-white bg-[#E43136] hover:bg-[#D92D32] transition-colors cursor-pointer inline-flex items-center gap-1 shadow-2xs"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>Join Reading</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyNotificationId === notif.id}
                        onClick={() => runNotificationAction(notif.id, async () => {
                          await onDeclineReadingInvite(notif);
                          await onDeleteNotification(notif.id);
                        })}
                        className="px-2.5 py-1 rounded-lg text-xs font-medium text-[#6E6E77] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                      >
                        Decline
                      </button>
                    </div>
                  )}
                  {notif.type === 'reading_invite' && inviteExpired && (
                    <span className="mt-2 inline-flex rounded-md bg-black/5 px-2 py-1 text-[10px] font-medium text-[#777780] dark:bg-white/5 dark:text-[#AAA]">
                      Invitation expired (3h limit)
                    </span>
                  )}
                </div>

                <div className="shrink-0 flex flex-col items-center justify-between">
                  {bundle.unread && (
                    <span className="w-2 h-2 rounded-full bg-[#E43136]" />
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void Promise.allSettled(bundle.items.map((i) => onDeleteNotification(i.id)));
                    }}
                    className="p-1 rounded-md text-[#8E8E98] hover:text-red-500 opacity-60 sm:opacity-0 sm:group-hover:opacity-100 hover:opacity-100 transition-opacity cursor-pointer"
                    title="Delete"
                    aria-label="Delete notification"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                </div>
              </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
