import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Link, NavLink, useNavigate, useLocation } from 'react-router-dom';
import {
  Bell,
  Home,
  Compass,
  PlusCircle,
  Sparkles,
  User,
  LogOut,
  Settings,
  Crown,
  Shield,
  BookMarked,
  TrendingUp,
  BookOpen,
  ChevronRight,
  X,
  Info,
  Mail,
  MessageCircle,
  Smartphone,
  Download,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { useRedcover } from '../../contexts/RedcoverContext';
import { ReadingInvitation, TogetherServer } from '../../models/types';
import { ToastContainer, UserAvatar } from '../common/UIPrimitives';
import { NotificationCenter } from '../notifications/NotificationCenter';
import { PublicFooter } from './PublicFooter';
import { subscribeTogetherServers } from '../../services/firebase/togetherServerService';
import { subscribeUserPresence, UserPresenceState } from '../../services/firebase/presenceService';
import { TOGETHER_SERVERS_ENABLED } from '../../config/featureFlags';
import { isReadingInviteExpired } from '../notifications/notificationBundles';
import {
  subscribeInAppBanner,
  consumePendingPushRoute,
  InAppPushBanner,
} from '../../services/firebase/pushNotificationService';

export const AppLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    currentUser,
    firebaseUser,
    authInitialized,
    notifications,
    friendships,
    chats,
    readingInvitations,
    isAdmin,
    logout,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    updateFriendshipStatus,
    acceptGroupInvitation,
    declineGroupInvitation,
    acceptReadingInvitation,
    declineReadingInvitation,
    toasts,
    addToast,
    dismissToast,
    theme,
    setTheme,
  } = useRedcover();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [dropdownClosing, setDropdownClosing] = useState(false);
  const dropdownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeDropdown = () => {
    setDropdownClosing(true);
    if (dropdownTimer.current) clearTimeout(dropdownTimer.current);
    dropdownTimer.current = setTimeout(() => {
      setDropdownOpen(false);
      setDropdownClosing(false);
    }, 180);
  };
  const toggleDropdown = () => {
    if (dropdownOpen && !dropdownClosing) { closeDropdown(); return; }
    if (dropdownTimer.current) clearTimeout(dropdownTimer.current);
    setDropdownClosing(false);
    setDropdownOpen(true);
  };
  useEffect(() => () => { if (dropdownTimer.current) clearTimeout(dropdownTimer.current); }, []);
  useEffect(() => {
    if (!dropdownOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') closeDropdown(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dropdownOpen]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [downloadAppModalOpen, setDownloadAppModalOpen] = useState(false);
  const [activeReadingInvite, setActiveReadingInvite] = useState<ReadingInvitation | null>(null);
  const [inAppBanner, setInAppBanner] = useState<InAppPushBanner | null>(null);
  const inAppBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onHardwareBack = (event: Event) => {
      if (notifOpen) {
        event.preventDefault();
        setNotifOpen(false);
      } else if (dropdownOpen) {
        event.preventDefault();
        closeDropdown();
      } else if (activeReadingInvite) {
        event.preventDefault();
        dismissedInvitesRef.current.add(activeReadingInvite.id);
        setActiveReadingInvite(null);
      }
    };
    window.addEventListener('redcover:hardware-back', onHardwareBack);
    return () => window.removeEventListener('redcover:hardware-back', onHardwareBack);
  }, [notifOpen, dropdownOpen, activeReadingInvite]);
  const [togetherServers, setTogetherServers] = useState<TogetherServer[]>([]);
  const [serverPresence, setServerPresence] = useState<Record<string, boolean>>({});
  const dismissedInvitesRef = useRef<Set<string>>(new Set());
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    const pending = consumePendingPushRoute();
    if (pending) {
      navigate(pending);
    }
  }, [navigate]);

  useEffect(() => {
    const inChatSection =
      location.pathname.startsWith('/hub/chats') ||
      location.pathname.startsWith('/hub/groups');
    if (inChatSection && inAppBanner) {
      setInAppBanner(null);
    }
  }, [location.pathname, inAppBanner]);

  useEffect(() => {
    return subscribeInAppBanner((banner) => {
      const path = window.location.pathname || '';
      const inChatSection = path.startsWith('/hub/chats') || path.startsWith('/hub/groups');
      if (inChatSection) return;

      setInAppBanner(banner);
      if (inAppBannerTimerRef.current) clearTimeout(inAppBannerTimerRef.current);
      inAppBannerTimerRef.current = setTimeout(() => {
        setInAppBanner(null);
      }, 4500);
    });
  }, []);

  useEffect(() => () => {
    if (inAppBannerTimerRef.current) clearTimeout(inAppBannerTimerRef.current);
  }, []);
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    document.querySelector('main')?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [location.pathname]);
  const activeServerReaderIds = useMemo(
    () => [...new Set(togetherServers.flatMap((server) => server.activeReaderIds))],
    [togetherServers]
  );
  const liveTogetherServer = togetherServers.find(
    (server) => server.activeReaderIds.filter((uid) => serverPresence[uid]).length >= 2
  );

  useEffect(() => {
    if (!TOGETHER_SERVERS_ENABLED || !currentUser) {
      setTogetherServers([]);
      setServerPresence({});
      return;
    }
    setServerPresence({});
    return subscribeTogetherServers(currentUser.uid, setTogetherServers);
  }, [currentUser?.uid]);

  useEffect(() => {
    if (!TOGETHER_SERVERS_ENABLED) return;
    const subscriptions = activeServerReaderIds.map((uid) =>
      subscribeUserPresence(uid, (presence: UserPresenceState) => {
        setServerPresence((previous) => ({
          ...previous,
          [uid]: presence.state === 'online',
        }));
      })
    );
    return () => subscriptions.forEach((unsubscribe) => unsubscribe());
  }, [activeServerReaderIds]);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const recentNotifications = notifications.slice(0, 6);

  // Calculate unseen direct messages to show red dot on Hub
  const totalUnreadDirectMessages = useMemo(() => {
    if (!firebaseUser) return 0;
    const uid = firebaseUser.uid;
    return (chats || []).reduce((acc, c) => {
      const isA = c.participantA === uid;
      const unread = isA ? (c.unreadCountA || 0) : (c.unreadCountB || 0);
      return acc + (unread > 0 ? 1 : 0);
    }, 0);
  }, [chats, firebaseUser?.uid]);

  // Floating 5-second Reading Invitation Notification
  useEffect(() => {
    if (!currentUser || !readingInvitations?.length) return;
    const pending = readingInvitations.find(
      (inv) =>
        inv.inviteeId === currentUser.uid &&
        inv.status === 'pending' &&
        !isReadingInviteExpired(inv.createdAt) &&
        !dismissedInvitesRef.current.has(inv.id)
    );
    if (pending) {
      setActiveReadingInvite(pending);
      const timer = setTimeout(() => {
        dismissedInvitesRef.current.add(pending.id);
        setActiveReadingInvite((curr) => (curr?.id === pending.id ? null : curr));
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [readingInvitations, currentUser?.uid]);

  const isReaderRoute =
    location.pathname.startsWith('/read/') ||
    location.pathname.startsWith('/graphic-novel/') ||
    location.pathname.startsWith('/co-reading/');
  const isFixedWorkspaceRoute =
    location.pathname.startsWith('/hub') || location.pathname.startsWith('/create');

  const isChatOpenOnMobile =
    location.pathname.startsWith('/hub') &&
    (location.search.includes('chatId=') || location.search.includes('sessionId='));
  const isChatActivity =
    location.pathname.startsWith('/hub/chats') || location.pathname.startsWith('/hub/groups');
  const isAuthPage = location.pathname === '/auth';

  if (!authInitialized) {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#FAFAFB] dark:bg-[#09090D]">
        <img
          src="/assets/aistudio/WhatsApp_Image_2026-10-24_at_6.29.36_PM_8a2e5d20.jpeg"
          alt="Redcover"
          className="w-16 h-16 rounded-2xl object-cover shadow-lg animate-pulse"
        />
      </div>
    );
  }

  if (isReaderRoute) {
    return (
      <div className="h-[100dvh] w-full flex flex-col overflow-hidden bg-white dark:bg-black text-[#202020] dark:text-[#F5F5F7]">
        {children}
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />

      {/* Download Redcover Android App Modal (Web visitors only) */}
      {downloadAppModalOpen && !Capacitor.isNativePlatform() && (
        <div
          className="fixed inset-0 z-[130] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setDownloadAppModalOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#16161C] border border-[#DDDDE3] dark:border-[#2C2C38] p-6 text-center space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src="/assets/aistudio/WhatsApp_Image_2026-10-24_at_6.29.36_PM_8a2e5d20.jpeg"
              alt="Redcover Android App"
              className="w-16 h-16 rounded-2xl object-cover mx-auto shadow-md"
            />
            <div className="space-y-1">
              <h3 className="text-base font-bold text-[#202020] dark:text-[#F4F4F6]">
                Redcover for Android
              </h3>
              <p className="text-xs text-[#6E6E77] dark:text-[#9E9EA9] leading-relaxed">
                Get instant push notifications, smoother chats, and full-screen reading right on your phone.
              </p>
            </div>
            <a
              href="/downloads/Redcover.apk"
              download="Redcover.apk"
              onClick={() => setDownloadAppModalOpen(false)}
              className="w-full py-3 px-4 rounded-2xl bg-[#E43136] hover:bg-[#B9272D] text-white text-xs font-bold shadow-sm transition-colors inline-flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              <span>Download Redcover.apk</span>
            </a>
            <p className="text-[11px] text-[#8E8E98] leading-relaxed">
              After downloading, tap <strong>Redcover.apk</strong> and choose <strong>Install</strong>.
            </p>
            <button
              type="button"
              onClick={() => setDownloadAppModalOpen(false)}
              className="text-xs font-semibold text-[#6E6E77] dark:text-[#9E9EA9] hover:text-[#202020] dark:hover:text-white cursor-pointer"
            >
              Maybe later
            </button>
          </div>
        </div>
      )}
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-full flex flex-col overflow-hidden bg-[#FAFAFB] dark:bg-black text-[#202020] dark:text-[#F5F5F7] transition-colors duration-150">
      {/* Fixed Global Top Navigation (h-14) - hidden on mobile when viewing an active chat thread */}
      <header className={`${isChatActivity ? 'hidden' : isChatOpenOnMobile ? 'hidden md:block' : 'block'} h-14 shrink-0 z-40 bg-white/75 dark:bg-[#0A0A0D]/75 border-b border-[#DDDDE3]/70 dark:border-[#22222A]/70 backdrop-blur-xl transition-colors duration-150`}>
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-full flex items-center justify-between gap-4">
          {/* Brand Logo + Animated 2027 New Year Badge */}
          <div className="inline-flex items-center gap-2 shrink-0">
            <Link
              to="/"
              replace
              className="inline-flex items-center gap-2 font-display text-lg font-bold tracking-tight text-[#E43136] whitespace-nowrap shrink-0"
            >
              <img
                src="/assets/aistudio/WhatsApp_Image_2026-10-24_at_6.29.36_PM_8a2e5d20.jpeg"
                alt="Redcover"
                className="w-7 h-7 rounded-lg object-cover shadow-2xs"
              />
              <span>Redcover</span>
            </Link>

            <span
              title="Happy New Year 2027!"
              className="ny2027-badge inline-flex items-center gap-1 px-2 py-0.5 rounded-full select-none"
            >
              <Sparkles className="ny2027-sparkle w-3 h-3 text-[#F59E0B] shrink-0" />
              <span className="ny2027-text text-[10px] sm:text-[11px] font-extrabold tracking-wide leading-none">
                2027
              </span>
            </span>
          </div>

          {/* Primary navigation; Hub opens from the dedicated messages control. */}
          <nav aria-label="Primary navigation" className={`${isAuthPage ? 'hidden' : 'hidden md:flex'} items-center gap-1 rounded-full border border-white/35 bg-white/55 px-1.5 py-1 text-sm font-medium text-[#6E6E77] shadow-sm shadow-black/5 backdrop-blur-xl dark:border-white/10 dark:bg-white/5 dark:text-[#9E9EA8]`}>
            {[
              { to: '/', label: 'Home', end: true },
              { to: '/explore', label: 'Explore', end: false },
              { to: '/hub/for-you', label: 'For You', end: false },
              { to: '/create', label: 'Books', end: false },
            ].map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                replace
                className={({ isActive }) =>
                  `relative px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 text-xs sm:text-sm flex items-center gap-1.5 ${
                    isActive
                      ? 'text-[#E43136] font-semibold bg-white/85 shadow-sm dark:bg-white/10'
                      : 'hover:text-[#202020] dark:hover:text-white hover:bg-white/55 dark:hover:bg-white/5'
                  }`
                }
              >
                <span>{item.label}</span>
              </NavLink>
            ))}
          </nav>

          {/* Right Action Controls */}
          <div className={`${isAuthPage ? 'hidden' : 'flex'} items-center gap-1.5 sm:gap-2 shrink-0`}>
            {!Capacitor.isNativePlatform() && (
              <button
                type="button"
                onClick={() => setDownloadAppModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#FFF3F4] dark:bg-[#E43136]/15 text-[#E43136] hover:bg-[#E43136] hover:text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
                title="Download Redcover Android App"
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Get App</span>
              </button>
            )}
            <button type="button" onClick={() => navigate('/hub/chats', { replace: true })} aria-label="Messages" title="Messages" className="relative rounded-lg p-2 text-[#6E6E77] transition-colors hover:bg-[#F1F1F4] hover:text-[#202020] dark:text-[#9E9EA8] dark:hover:bg-[#121217] dark:hover:text-white">
              <MessageCircle className="h-4 w-4" />
              {totalUnreadDirectMessages > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-[#E43136] px-1 text-center text-[9px] font-bold leading-4 text-white">{totalUnreadDirectMessages > 9 ? '9+' : totalUnreadDirectMessages}</span>}
            </button>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  setDropdownOpen(false);
                }}
                aria-label="Notifications"
                title="Notifications"
                className="relative p-2 rounded-lg text-[#6E6E77] dark:text-[#9E9EA8] hover:text-[#202020] dark:hover:text-white hover:bg-[#F1F1F4] dark:hover:bg-[#121217] transition-colors cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 min-w-[15px] h-3.5 px-1 rounded-full bg-[#E43136] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              <NotificationCenter
                notifications={notifications}
                friendships={friendships}
                isOpen={notifOpen}
                onClose={() => setNotifOpen(false)}
                onMarkRead={markNotificationRead}
                onMarkAllRead={markAllNotificationsRead}
                onDeleteNotification={deleteNotification}
                onAcceptFriendRequest={async (fId) => {
                  await updateFriendshipStatus(fId, 'accepted');
                }}
                onDeclineFriendRequest={async (fId) => {
                  await updateFriendshipStatus(fId, 'rejected');
                }}
                onAcceptGroupInvite={async (invId, grpId) => {
                  await acceptGroupInvitation(invId, grpId);
                }}
                onDeclineGroupInvite={async (invId, grpId) => {
                  await declineGroupInvitation(invId, grpId);
                }}
                onAcceptReadingInvite={async (notification) => {
                  const invite = readingInvitations.find((item) => item.id === notification.targetId);
                  if (!invite) throw new Error('This reading invitation is no longer available.');
                  await acceptReadingInvitation(invite.id, invite.sessionId);
                  navigate(`/hub/reading?sessionId=${encodeURIComponent(invite.sessionId)}`, { replace: true });
                }}
                onDeclineReadingInvite={async (notification) => {
                  const invite = readingInvitations.find((item) => item.id === notification.targetId);
                  if (!invite) throw new Error('This reading invitation is no longer available.');
                  await declineReadingInvitation(invite.id);
                }}
                onActionError={(message) => addToast(message, 'error')}
              />
            </div>

            {/* User Account Menu */}
            {firebaseUser ? (
              <div className="relative">
                <button
                  type="button"
                  onClick={toggleDropdown}
                  aria-label="Account menu"
                  aria-expanded={dropdownOpen && !dropdownClosing}
                  className="flex items-center rounded-full focus:outline-none cursor-pointer"
                >
                  <UserAvatar user={currentUser || { uid: firebaseUser.uid, displayName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Redcover reader', photoURL: firebaseUser.photoURL || '', showOnlineStatus: false }} size="sm" showPresence={Boolean(currentUser)} />
                </button>

                {dropdownOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={closeDropdown}
                    />
                    <div className={`account-menu-panel ${dropdownClosing ? 'account-menu-closing' : ''} absolute right-0 mt-2 w-60 rounded-xl bg-white dark:bg-[#0A0A0D] border border-[#DDDDE3] dark:border-[#22222A] shadow-xl py-1.5 z-50`}>
                      <div className="px-4 py-2 border-b border-[#F1F1F4] dark:border-[#22222A]">
                        <p className="text-xs font-bold text-[#202020] dark:text-[#F5F5F7] truncate">
                          {currentUser?.displayName || firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Redcover reader'}
                        </p>
                        <p className="text-[11px] text-[#6E6E77] dark:text-[#9E9EA8] truncate">
                          @{currentUser?.username || firebaseUser.email?.split('@')[0] || 'reader'}
                        </p>
                      </div>

                      <Link
                        to={`/profile/${firebaseUser.uid}`}
                        onClick={closeDropdown}
                        className="flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-[#202020] dark:text-[#F5F5F7] hover:bg-[#FFF3F4] dark:hover:bg-[#121217]"
                      >
                        <User className="w-3.5 h-3.5 text-[#6E6E77] dark:text-[#9E9EA8]" />
                        Profile
                      </Link>
                      <Link
                        to="/hub/books"
                        onClick={closeDropdown}
                        className="flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-[#202020] dark:text-[#F5F5F7] hover:bg-[#FFF3F4] dark:hover:bg-[#121217]"
                      >
                        <BookMarked className="w-3.5 h-3.5 text-[#6E6E77] dark:text-[#9E9EA8]" />
                        Your Books
                      </Link>
                      <Link
                        to="/analytics"
                        onClick={closeDropdown}
                        className="flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-[#202020] dark:text-[#F5F5F7] hover:bg-[#FFF3F4] dark:hover:bg-[#121217]"
                      >
                        <TrendingUp className="w-3.5 h-3.5 text-[#E43136]" />
                        <span>Book & Account Analytics</span>
                      </Link>
                      <a
                        href="https://studio.redcover.app"
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={closeDropdown}
                        className="flex items-center gap-2.5 px-4 py-2.5 text-xs font-semibold text-[#E43136] hover:bg-[#FFF3F4] dark:hover:bg-[#121217]"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Redcover Studio ↗</span>
                      </a>
                      <Link
                        to="/about"
                        onClick={closeDropdown}
                        className="flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-[#202020] dark:text-[#F5F5F7] hover:bg-[#FFF3F4] dark:hover:bg-[#121217]"
                      >
                        <Info className="w-3.5 h-3.5 text-[#6E6E77] dark:text-[#9E9EA8]" />
                        About Redcover
                      </Link>
                      <Link
                        to="/contact"
                        onClick={closeDropdown}
                        className="flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-[#202020] dark:text-[#F5F5F7] hover:bg-[#FFF3F4] dark:hover:bg-[#121217]"
                      >
                        <Mail className="w-3.5 h-3.5 text-[#6E6E77] dark:text-[#9E9EA8]" />
                        Contact Us
                      </Link>

                      {/* Theme Switcher inside Account Dropdown */}
                      <div className="px-4 py-2.5 border-t border-[#F1F1F4] dark:border-[#22222A]">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-semibold text-[#202020] dark:text-[#F5F5F7]">
                            Themes
                          </span>
                          <span className="text-[10px] text-[#6E6E77] dark:text-[#9E9EA8]">Appearance</span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {[
                            { id: 'light', label: '☀️ Classic Light', bg: 'linear-gradient(135deg, #FFFFFF, #F4F4F8)', text: '#202020' },
                            { id: 'aurora-dark', label: '🌌 Aurora Dark', bg: 'linear-gradient(135deg, #111831, #7738A8, #28BDEB)', text: '#FFFFFF' },
                          ].map((t) => {
                            const isSelected = theme === t.id;
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => setTheme(t.id as any)}
                                className={`px-2 py-1.5 rounded-lg text-[10px] font-semibold flex items-center justify-center transition-all cursor-pointer border ${
                                  isSelected
                                    ? 'border-violet-500 ring-1 ring-violet-500'
                                    : 'border-black/10 dark:border-white/10 hover:border-black/30'
                                }`}
                                style={{ background: t.bg, color: t.text }}
                              >
                                <span>{t.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {isAdmin && (
                        <Link
                          to="/admin"
                          onClick={closeDropdown}
                          className="flex items-center gap-2.5 px-4 py-2 text-xs font-semibold text-[#E43136] hover:bg-[#FFF3F4] dark:hover:bg-[#121217]"
                        >
                          <Shield className="w-3.5 h-3.5" />
                          Admin
                        </Link>
                      )}
                      <div className="mt-1 pt-1 border-t border-[#F1F1F4] dark:border-[#22222A]">
                        <button
                          type="button"
                          onClick={() => {
                            closeDropdown();
                            void logout().then(() => navigate('/auth', { replace: true }));
                          }}
                          className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-[#D9363E] hover:bg-[#FFF3F4] dark:hover:bg-[#121217] cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          Sign Out
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            ) : authInitialized ? (
              <Link
                to="/auth"
                className="py-1.5 px-3.5 rounded-xl border border-[#DDDDE3] dark:border-[#33333F] hover:border-[#E43136] text-[#202020] dark:text-white hover:text-[#E43136] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 shadow-xs"
              >
                Sign In
              </Link>
            ) : (
              <span aria-hidden="true" className="h-8 w-16 animate-pulse rounded-xl bg-[#EEEEF2] dark:bg-[#24242D]" />
            )}
          </div>
        </div>
      </header>

      {TOGETHER_SERVERS_ENABLED && location.pathname === '/' && liveTogetherServer && (
        <Link
          to={`/hub/servers?serverId=${liveTogetherServer.id}`}
          className="h-7 shrink-0 flex items-center justify-center gap-2 border-b border-emerald-200 bg-emerald-50 text-[11px] font-semibold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
        >
          <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
          {liveTogetherServer.name} is live
        </Link>
      )}

      {/* Main Application Viewport */}
      {isFixedWorkspaceRoute ? (
        /* Frame-fit workspace for /hub and /create: never scrolls at the outer page level */
        <main className="flex-1 min-h-0 w-full overflow-hidden flex flex-col">
          {children}
        </main>
      ) : (
        /* Scrollable content viewport with PublicFooter at the bottom */
        <main className="flex-1 min-h-0 w-full overflow-y-auto flex flex-col">
          <div className="flex-1 max-w-[1360px] w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
            {children}
          </div>
          {!firebaseUser && !isAuthPage && <PublicFooter />}
        </main>
      )}

      {/* Mobile Bottom Navigation (h-13, shrink-0 so it frames cleanly without overlapping) */}
      <nav
        aria-label="Mobile bottom navigation"
        className={`${
          isChatActivity || isChatOpenOnMobile || isAuthPage ? 'hidden' : 'md:hidden'
        } h-13 shrink-0 z-40 border-t border-white/30 bg-white/65 px-1 shadow-[0_-8px_30px_rgba(20,20,35,0.10)] backdrop-blur-2xl dark:border-white/10 dark:bg-[#0A0A0D]/65 dark:shadow-[0_-8px_30px_rgba(0,0,0,0.3)] flex items-center justify-around`}
      >
        <NavLink
          to="/"
          end
          replace
          aria-label="Home"
          title="Home"
          className={({ isActive }) =>
            `flex h-11 min-w-0 flex-1 max-w-[64px] flex-col items-center justify-center rounded-xl transition-colors ${
              isActive ? 'bg-white/75 text-[#E43136] shadow-sm dark:bg-white/10' : 'text-[#6E6E77] hover:bg-white/40 dark:text-[#9E9EA8] dark:hover:bg-white/5'
            }`
          }
        >
          <Home className="h-6 w-6" />
        </NavLink>
        <NavLink
          to="/explore"
          replace
          aria-label="Explore"
          title="Explore"
          className={({ isActive }) =>
            `flex h-11 min-w-0 flex-1 max-w-[64px] flex-col items-center justify-center rounded-xl transition-colors ${
              isActive ? 'bg-white/75 text-[#E43136] shadow-sm dark:bg-white/10' : 'text-[#6E6E77] hover:bg-white/40 dark:text-[#9E9EA8] dark:hover:bg-white/5'
            }`
          }
        >
          <Compass className="h-6 w-6" />
        </NavLink>
        <NavLink
          to="/create"
          replace
          aria-label="Books"
          title="Books"
          className={({ isActive }) =>
            `flex h-11 min-w-0 flex-1 max-w-[64px] flex-col items-center justify-center rounded-xl transition-colors ${
              isActive ? 'bg-white/75 text-[#E43136] shadow-sm dark:bg-white/10' : 'text-[#6E6E77] hover:bg-white/40 dark:text-[#9E9EA8] dark:hover:bg-white/5'
            }`
          }
        >
          <BookOpen className="h-6 w-6" />
        </NavLink>
        <NavLink
          to="/hub/for-you"
          replace
          aria-label="For You"
          title="For You"
          className={({ isActive }) =>
            `flex h-11 min-w-0 flex-1 max-w-[64px] flex-col items-center justify-center rounded-xl transition-colors ${
              isActive ? 'bg-white/75 text-[#E43136] shadow-sm dark:bg-white/10' : 'text-[#6E6E77] hover:bg-white/40 dark:text-[#9E9EA8] dark:hover:bg-white/5'
            }`
          }
        >
          <Sparkles className="h-6 w-6" />
        </NavLink>
        <NavLink
          to={currentUser ? `/profile/${currentUser.uid}` : '/auth'}
          replace
          aria-label="Profile"
          title="Profile"
          className={({ isActive }) =>
            `flex h-11 min-w-0 flex-1 max-w-[64px] flex-col items-center justify-center rounded-xl transition-colors ${
              isActive ? 'bg-white/75 text-[#E43136] shadow-sm dark:bg-white/10' : 'text-[#6E6E77] hover:bg-white/40 dark:text-[#9E9EA8] dark:hover:bg-white/5'
            }`
          }
        >
          {currentUser ? (
            <UserAvatar photoURL={currentUser.photoURL} name={currentUser.displayName} size="sm" />
          ) : (
            <User className="h-6 w-6" />
          )}
        </NavLink>
      </nav>

      {/* Floating 5-Second Live Reading Invitation Banner */}
      {activeReadingInvite && (
        <div className="fixed top-4 right-4 sm:right-6 z-50 max-w-sm w-full bg-white dark:bg-[#1C1C24] border-2 border-[#E43136] shadow-2xl rounded-2xl p-3.5 flex items-start gap-3 animate-in slide-in-from-top-4 duration-200">
          <div className="w-9 h-9 rounded-full bg-[#E43136]/10 text-[#E43136] flex items-center justify-center shrink-0 mt-0.5">
            <BookOpen className="w-5 h-5" />
          </div>

          <div
            className="flex-1 min-w-0 cursor-pointer"
            onClick={() => {
              const inv = activeReadingInvite;
              dismissedInvitesRef.current.add(inv.id);
              setActiveReadingInvite(null);
              navigate('/hub/chats', { replace: true });
            }}
          >
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#202020] dark:text-white truncate">
              <span>{activeReadingInvite.inviterName}</span>
              <span className="text-[10px] font-normal text-[#8E8E98]">invited you</span>
            </div>
            <p className="text-xs text-[#6E6E77] dark:text-[#9E9EA8] truncate mt-0.5">
              Read together: <strong>"{activeReadingInvite.bookTitle}"</strong>
            </p>
            <div className="flex items-center gap-2 mt-2">
              <span className="text-[11px] font-semibold text-[#E43136] hover:underline flex items-center gap-1">
                <span>View in Chat</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (activeReadingInvite) {
                dismissedInvitesRef.current.add(activeReadingInvite.id);
              }
              setActiveReadingInvite(null);
            }}
            className="p-1 rounded-md text-[#8E8E98] hover:text-[#202020] dark:hover:text-white cursor-pointer"
            title="Dismiss"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />

      {/* Download Redcover Android App Modal (Web visitors only) */}
      {downloadAppModalOpen && !Capacitor.isNativePlatform() && (
        <div
          className="fixed inset-0 z-[130] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setDownloadAppModalOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#16161C] border border-[#DDDDE3] dark:border-[#2C2C38] p-6 text-center space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src="/assets/aistudio/WhatsApp_Image_2026-10-24_at_6.29.36_PM_8a2e5d20.jpeg"
              alt="Redcover Android App"
              className="w-16 h-16 rounded-2xl object-cover mx-auto shadow-md"
            />
            <div className="space-y-1">
              <h3 className="text-base font-bold text-[#202020] dark:text-[#F4F4F6]">
                Redcover for Android
              </h3>
              <p className="text-xs text-[#6E6E77] dark:text-[#9E9EA9] leading-relaxed">
                Get instant push notifications, smoother chats, and full-screen reading right on your phone.
              </p>
            </div>
            <a
              href="/downloads/Redcover.apk"
              download="Redcover.apk"
              onClick={() => setDownloadAppModalOpen(false)}
              className="w-full py-3 px-4 rounded-2xl bg-[#E43136] hover:bg-[#B9272D] text-white text-xs font-bold shadow-sm transition-colors inline-flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              <span>Download Redcover.apk</span>
            </a>
            <p className="text-[11px] text-[#8E8E98] leading-relaxed">
              After downloading, tap <strong>Redcover.apk</strong> and choose <strong>Install</strong>.
            </p>
            <button
              type="button"
              onClick={() => setDownloadAppModalOpen(false)}
              className="text-xs font-semibold text-[#6E6E77] dark:text-[#9E9EA9] hover:text-[#202020] dark:hover:text-white cursor-pointer"
            >
              Maybe later
            </button>
          </div>
        </div>
      )}

      {/* Instagram-style Top Sliding In-App Notification Banner (hidden inside Chat section) */}
      {inAppBanner && !location.pathname.startsWith('/hub/chats') && !location.pathname.startsWith('/hub/groups') && (
        <div
          onClick={() => {
            const target = inAppBanner.link;
            if (inAppBannerTimerRef.current) clearTimeout(inAppBannerTimerRef.current);
            setInAppBanner(null);
            if (target) navigate(target);
          }}
          className="fixed top-3 left-1/2 -translate-x-1/2 z-[120] w-[calc(100%-1.5rem)] max-w-md bg-white/95 dark:bg-[#1A1A22]/95 backdrop-blur-xl border border-[#DDDDE3] dark:border-[#2C2C38] shadow-2xl rounded-2xl px-3.5 py-2.5 flex items-center gap-3 cursor-pointer animate-in slide-in-from-top-4 duration-200"
        >
          <UserAvatar photoURL={inAppBanner.avatar} name={inAppBanner.title} size="md" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-[#202020] dark:text-[#F4F4F6] truncate">
              {inAppBanner.title}
            </p>
            <p className="text-xs text-[#6E6E77] dark:text-[#9E9EA9] truncate">
              {inAppBanner.body}
            </p>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (inAppBannerTimerRef.current) clearTimeout(inAppBannerTimerRef.current);
              setInAppBanner(null);
            }}
            aria-label="Close notification banner"
            className="p-1 text-[#8E8E98] hover:text-[#202020] dark:hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
