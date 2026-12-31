import React, { useEffect, useRef, useState } from 'react';
import { BellOff, Pin, Pencil, Trash2, X } from 'lucide-react';
import { UserProfile } from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';
import { formatPresenceStatus, subscribeUserPresence, UserPresenceState } from '../../services/firebase/presenceService';
import { CHAT_CARD_PRESETS, parseChatCardStyle } from './chatCardStyles';

interface Props {
  id: string; user?: UserProfile; name: string; username: string; unread: number;
  preview: string; time: string; pinned: boolean; muted: boolean;
  onOpen: (origin?: DOMRect) => void; onPin: () => void; onMute: (hours: number | null) => void;
  onUnmute: () => void; onNickname: () => void; onDelete: () => void;
}

const CardIdentityText: React.FC<{ name: string; username: string }> = ({ name, username }) => {
  const nameBox = useRef<HTMLDivElement>(null);
  const userBox = useRef<HTMLDivElement>(null);
  const nameText = useRef<HTMLSpanElement>(null);
  const userText = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let animations: Animation[] = [];
    let frame = 0;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        animations.forEach((animation) => animation.cancel());
        animations = [];
        if (reducedMotion.matches || !nameBox.current || !userBox.current || !nameText.current || !userText.current) return;
        const distance = (box: HTMLDivElement, text: HTMLSpanElement) => Math.max(0, text.scrollWidth - box.clientWidth);
        const nameDistance = distance(nameBox.current, nameText.current);
        const userDistance = distance(userBox.current, userText.current);
        if (!nameDistance && !userDistance) return;
        const travel = (pixels: number) => pixels ? Math.max(900, pixels / 28 * 1000) : 0;
        const slot = (pixels: number) => pixels ? 2000 + travel(pixels) * 2 + 1200 : 0;
        const nameSlot = slot(nameDistance);
        const userSlot = slot(userDistance);
        const duration = nameSlot + userSlot;
        const animate = (element: HTMLSpanElement, pixels: number, start: number) => {
          if (!pixels) return;
          const move = travel(pixels);
          const rawPoints = [
            0,
            start + 2000,
            start + 2000 + move,
            start + 3200 + move,
            start + 3200 + move * 2,
            duration,
          ];
          const points: [number, number][] = [
            [rawPoints[0], 0],
            [rawPoints[1], 0],
            [rawPoints[2], -pixels],
            [rawPoints[3], -pixels],
            [rawPoints[4], 0],
            [rawPoints[5], 0],
          ].map(([t, x]) => [Math.min(duration, Math.max(0, t)), x]);

          points.sort((a, b) => a[0] - b[0]);

          animations.push(element.animate(points.map(([t, x]) => ({ offset: duration > 0 ? Math.min(1, Math.max(0, t / duration)) : 0, transform: `translateX(${x}px)` })), { duration: Math.max(1000, duration), iterations: Infinity, easing: 'linear' }));
        };
        animate(nameText.current, nameDistance, 0);
        animate(userText.current, userDistance, nameSlot);
      });
    };
    const observer = new ResizeObserver(update);
    if (nameBox.current) observer.observe(nameBox.current);
    if (userBox.current) observer.observe(userBox.current);
    reducedMotion.addEventListener('change', update);
    update();
    return () => {
      observer.disconnect();
      reducedMotion.removeEventListener('change', update);
      cancelAnimationFrame(frame);
      animations.forEach((animation) => animation.cancel());
    };
  }, [name, username]);

  return <div className="min-w-0 flex-1 pt-0.5">
    <div ref={nameBox} className="overflow-hidden"><span ref={nameText} title={name} className="inline-block whitespace-nowrap text-[12px] font-extrabold leading-[1.15] sm:text-sm">{name}</span></div>
    <div ref={userBox} className="mt-1 overflow-hidden"><span ref={userText} title={`@${username}`} className="inline-block whitespace-nowrap text-[10px] font-medium opacity-75">@{username}</span></div>
  </div>;
};

export const ChatActivityCard: React.FC<Props> = ({ id, user, name, username, unread, preview, time, pinned, muted, onOpen, onPin, onMute, onUnmute, onNickname, onDelete }) => {
  const [menu, setMenu] = useState(false);
  const [closing, setClosing] = useState(false);
  const [muteOptions, setMuteOptions] = useState(false);
  const [presence, setPresence] = useState<UserPresenceState | null>(null);
  const [, setPresenceClock] = useState(Date.now());
  const cardRef = useRef<HTMLDivElement | null>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const start = useRef({ x: 0, y: 0 });
  const cancel = () => { if (hold.current) clearTimeout(hold.current); };
  const openMenu = () => { held.current = true; setClosing(false); setMuteOptions(false); setMenu(true); };
  const close = () => {
    setClosing(true);
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => { setMenu(false); setClosing(false); }, 170);
  };
  useEffect(() => () => { cancel(); if (closeTimer.current) clearTimeout(closeTimer.current); }, []);
  useEffect(() => {
    if (!menu) return;
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [menu]);
  const action = (fn: () => void) => { close(); fn(); };
  useEffect(() => {
    if (!user?.uid) return;
    return subscribeUserPresence(user.uid, setPresence);
  }, [user?.uid]);
  useEffect(() => {
    const timer = window.setInterval(() => setPresenceClock(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!menu) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !cardRef.current?.contains(event.target)) close();
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [menu]);
  const presenceStatus = formatPresenceStatus(presence, user?.isOnline, user?.showOnlineStatus !== false);
  const activityLabel = user?.showOnlineStatus === false ? '' : presenceStatus.isOnline ? 'Active now' : presenceStatus.text || 'Activity unavailable';
  const cardStyle = parseChatCardStyle(user?.chatCardStyle);
  const cardPreset = cardStyle?.presetId ? CHAT_CARD_PRESETS.find((preset) => preset.id === cardStyle.presetId) : undefined;
  const hasCustomTopBg = Boolean(cardStyle?.backgroundUrl || cardPreset);
  return <>
    <div ref={cardRef} role="button" tabIndex={0} aria-label={`Open chat with ${name}`} aria-haspopup="menu"
      onPointerDown={(e) => { if (e.button !== 0) return; held.current = false; start.current = { x: e.clientX, y: e.clientY }; cancel(); hold.current = setTimeout(openMenu, 480); }}
      onPointerMove={(e) => { if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) cancel(); }}
      onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel}
      onContextMenu={(e) => { e.preventDefault(); cancel(); openMenu(); }}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); openMenu(); } }}
      onClick={(event) => { if (held.current) { held.current = false; return; } onOpen(event.currentTarget.getBoundingClientRect()); }}
      className={`chat-activity-card relative flex h-auto w-[150px] aspect-[20/23] min-w-0 cursor-pointer select-none flex-col overflow-hidden rounded-[1.15rem] border text-left shadow-sm transition-[border-color,border-width,box-shadow] duration-200 ${unread ? 'chat-activity-card-unread border-2 border-[#E43136] shadow-[0_0_0_1px_rgba(228,49,54,0.12)]' : 'border-[#E2E2EC] dark:border-[#34343E]'}`}>
      <div className="chat-activity-card-top relative flex min-h-0 flex-[2] flex-col p-2.5 sm:p-3">
        {cardStyle?.backgroundUrl && <div aria-hidden="true" className="absolute inset-0" style={{ backgroundImage: `linear-gradient(135deg,rgba(9,12,24,.32),rgba(25,12,35,.44)),url("${cardStyle.backgroundUrl}")`, backgroundSize: 'cover', backgroundPosition: 'center' }} />}
        {!cardStyle?.backgroundUrl && cardPreset && <div aria-hidden="true" className="absolute inset-0" style={{ background: cardPreset.background }} />}
        {cardStyle?.emoji && <span aria-hidden="true" className="pointer-events-none absolute bottom-2 right-3 z-[1] text-3xl drop-shadow-lg">{cardStyle.emoji}</span>}
        {pinned && <Pin aria-label="Pinned" className={`absolute right-2 top-2 z-[2] h-3.5 w-3.5 drop-shadow ${hasCustomTopBg ? 'fill-white text-white' : 'fill-[#E43136] text-[#E43136] dark:fill-white dark:text-white'}`} />}
        <div className={`relative z-[1] flex min-w-0 items-start gap-1.5 rounded-2xl border p-2 pr-7 shadow-xs backdrop-blur-[2px] sm:gap-2 sm:p-2.5 sm:pr-7 ${
          hasCustomTopBg
            ? 'border-white/20 bg-black/25 text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.8)]'
            : 'border-[#E6E6F0] bg-white/80 text-[#202020] dark:border-white/15 dark:bg-black/25 dark:text-white dark:[text-shadow:0_1px_3px_rgba(0,0,0,0.8)]'
        }`}>
          <div className="chat-activity-avatar relative shrink-0 rounded-full p-[2px]">
            <UserAvatar user={user} name={name} size="sm" showPresence={false} />
            {presenceStatus.isOnline && <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#1D1D25]" />}
          </div>
          <CardIdentityText name={name} username={username} />
        </div>
      </div>
      {muted && <span title="Muted" aria-label="Muted" className="absolute bottom-2 left-2 z-10 inline-flex"><BellOff className="h-3.5 w-3.5 text-[#777782] dark:text-[#B8B8C6]" /></span>}
      <div className={`chat-activity-card-bottom flex min-h-0 flex-1 flex-col justify-center border-t border-black/5 px-2 py-1.5 dark:border-white/10 sm:px-3 ${muted ? 'pl-7' : ''}`}>
        <div className="flex min-w-0 items-center gap-1.5">
          <p className={`min-w-0 flex-1 truncate text-[11px] ${unread ? 'font-bold text-[#E43136] dark:text-yellow-400' : 'text-[#4A4A55] dark:text-[#D4D4DF]'}`}>{preview || 'No messages yet'}</p>
          {unread > 0 && <span aria-label={`${unread} unread message${unread === 1 ? '' : 's'}`} className="shrink-0 rounded-full bg-yellow-400 px-1.5 py-0.5 text-[9px] font-extrabold leading-none text-[#1A1A1F] shadow-sm">{unread > 4 ? '4+' : unread} unread</span>}
        </div>
        <div className="mt-1 flex min-w-0 items-center justify-between gap-1">
          <span className={`min-w-0 truncate text-[9px] font-semibold ${presenceStatus.isOnline ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#777782] dark:text-[#9E9EAE]'}`}>
            {activityLabel}
          </span>
          <span className="shrink-0 text-[9px] text-[#777782] dark:text-[#9E9EAE]">{time}</span>
        </div>
      </div>
      {menu && <div role="menu" onClick={(event) => event.stopPropagation()} className={`chat-card-inline-menu ${closing ? 'chat-card-inline-menu-closing' : ''}`}>
        <div className="mb-1 flex items-center justify-between gap-1 border-b border-white/10 px-1 pb-1 text-[10px] font-bold text-white"><span className="truncate">{name}</span><button type="button" aria-label="Close options" onClick={close} className="rounded p-1 hover:bg-white/10"><X className="h-3 w-3" /></button></div>
        {!muteOptions ? <>
          <button type="button" role="menuitem" className="chat-card-inline-action" onClick={() => action(onPin)}><Pin className="h-3 w-3" />{pinned ? 'Unpin' : 'Pin chat'}</button>
          <button type="button" role="menuitem" className="chat-card-inline-action" onClick={() => muted ? action(onUnmute) : setMuteOptions(true)}><BellOff className="h-3 w-3" />{muted ? 'Unmute' : 'Mute'}</button>
          <button type="button" role="menuitem" className="chat-card-inline-action" onClick={() => action(onNickname)}><Pencil className="h-3 w-3" />Nickname</button>
          <button type="button" role="menuitem" className="chat-card-inline-action text-rose-200" onClick={() => action(onDelete)}><Trash2 className="h-3 w-3" />Delete</button>
        </> : <>
          {[1, 6, 24].map((hours) => <button key={hours} type="button" role="menuitem" className="chat-card-inline-action" onClick={() => action(() => onMute(hours))}>{hours} hour{hours > 1 ? 's' : ''}</button>)}
          <button type="button" role="menuitem" className="chat-card-inline-action" onClick={() => action(() => onMute(null))}>Until unmuted</button>
        </>}
      </div>}
    </div>
  </>;
};
