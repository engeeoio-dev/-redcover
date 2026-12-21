import React, { useEffect, useRef, useState } from 'react';
import { BellOff, Pin, Pencil, Trash2, X } from 'lucide-react';
import { UserProfile } from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';

interface Props {
  id: string; user?: UserProfile; name: string; username: string; unread: number;
  preview: string; time: string; pinned: boolean; muted: boolean;
  onOpen: () => void; onPin: () => void; onMute: (hours: number | null) => void;
  onUnmute: () => void; onNickname: () => void; onDelete: () => void;
}

export const ChatActivityCard: React.FC<Props> = ({ id, user, name, username, unread, preview, time, pinned, muted, onOpen, onPin, onMute, onUnmute, onNickname, onDelete }) => {
  const [menu, setMenu] = useState(false);
  const [closing, setClosing] = useState(false);
  const [muteOptions, setMuteOptions] = useState(false);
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
  return <>
    <div role="button" tabIndex={0} aria-label={`Open chat with ${name}`} aria-haspopup="menu"
      onPointerDown={(e) => { if (e.button !== 0) return; held.current = false; start.current = { x: e.clientX, y: e.clientY }; cancel(); hold.current = setTimeout(openMenu, 480); }}
      onPointerMove={(e) => { if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) cancel(); }}
      onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel}
      onContextMenu={(e) => { e.preventDefault(); cancel(); openMenu(); }}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); openMenu(); } }}
      onClick={() => { if (held.current) { held.current = false; return; } onOpen(); }}
      className={`chat-activity-card relative flex aspect-[4/5] max-h-[250px] min-w-0 cursor-pointer select-none flex-col overflow-hidden rounded-[1.15rem] border text-left shadow-sm ${unread ? 'chat-activity-card-unread border-[#E43136]/45' : 'border-[#DDDDE5] dark:border-[#34343E]'}`}>
      <div className="chat-activity-card-top relative flex min-h-0 flex-[2] flex-col p-2.5 sm:p-3">
        {pinned && <Pin aria-label="Pinned" className="absolute right-2 top-2 h-3.5 w-3.5 fill-[#E43136] text-[#E43136]" />}
        <div className="flex min-w-0 items-start gap-1.5 pr-2 sm:gap-2">
          <div className="chat-activity-avatar relative shrink-0 rounded-full p-[2px]">
            <UserAvatar user={user} name={name} size="sm" />
            {user?.isOnline && user.showOnlineStatus !== false && <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#1D1D25]" />}
          </div>
          <div className="min-w-0 pt-0.5"><p className="line-clamp-2 text-[12px] font-extrabold leading-[1.15] sm:text-sm">{name}</p><p className="mt-1 truncate text-[10px] font-medium text-[#777782] dark:text-[#A5A5B2]">@{username}</p></div>
        </div>
      </div>
      {muted && <BellOff aria-label="Muted" title="Muted" className="absolute bottom-2 left-2 z-10 h-3.5 w-3.5 text-[#777782] dark:text-[#B8B8C2]" />}
      <div className={`chat-activity-card-bottom flex min-h-0 flex-1 flex-col justify-center border-t border-black/5 px-2 py-1.5 dark:border-white/10 sm:px-3 ${muted ? 'pl-7' : ''}`}>
        <p className={`truncate text-[11px] ${unread ? 'font-bold text-[#D82D39] dark:text-[#FF727B]' : 'text-[#555560] dark:text-[#C1C1CA]'}`}>{preview || 'No messages yet'}</p>
        <p className="truncate text-[10px] text-[#777782] dark:text-[#A5A5B2]">{time}{unread > 0 ? ` · ${unread} unread` : ''}</p>
      </div>
    </div>
    {menu && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/25 p-4" onClick={close}>
      <div role="menu" onClick={(e) => e.stopPropagation()} className={`chat-action-menu w-56 rounded-2xl border border-[#DDDDE5] bg-white p-2 text-sm shadow-2xl dark:border-[#34343E] dark:bg-[#202028] ${closing ? 'chat-action-menu-closing' : ''}`}>
        <div className="flex items-center justify-between px-2 py-1 font-semibold">{name}<button aria-label="Close" onClick={close}><X className="h-4 w-4" /></button></div>
        {!muteOptions ? <>
          <button role="menuitem" className="chat-card-action" onClick={() => action(onPin)}><Pin className="h-4 w-4" />{pinned ? 'Unpin chat' : 'Pin chat'}</button>
          <button role="menuitem" className="chat-card-action" onClick={() => muted ? action(onUnmute) : setMuteOptions(true)}><BellOff className="h-4 w-4" />{muted ? 'Unmute' : 'Mute'}</button>
          <button role="menuitem" className="chat-card-action" onClick={() => action(onNickname)}><Pencil className="h-4 w-4" />Edit nickname</button>
          <button role="menuitem" className="chat-card-action text-red-600" onClick={() => action(onDelete)}><Trash2 className="h-4 w-4" />Delete chat</button>
        </> : <>{[1, 6, 24].map((hours) => <button key={hours} role="menuitem" className="chat-card-action" onClick={() => action(() => onMute(hours))}>{hours} hour{hours > 1 ? 's' : ''}</button>)}<button role="menuitem" className="chat-card-action" onClick={() => action(() => onMute(null))}>Until I unmute</button></>}
      </div>
    </div>}
  </>;
};
