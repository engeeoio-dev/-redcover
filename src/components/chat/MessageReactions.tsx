import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { UserProfile } from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';

const REACTION_CHOICES = ['❤️', '👍', '😂', '😮', '😢', '🙏', '🔥', '👏', '🥰', '💯'];

interface MessageReactionsProps {
  reactions?: Record<string, string[]>;
  currentUserId: string;
  allUsers: UserProfile[];
  onReact: (emoji: string) => void | Promise<void>;
  align?: 'left' | 'right';
}

export const MessageReactions: React.FC<MessageReactionsProps> = ({
  reactions = {}, currentUserId, allUsers, onReact, align = 'left',
}) => {
  const [open, setOpen] = useState(false);
  const entries = Object.entries(reactions).filter(([, ids]) => Array.isArray(ids) && ids.length > 0);
  const react = async (emoji: string) => {
    await onReact(emoji);
  };

  return <>
    <div className={`relative flex flex-wrap items-center gap-1 ${align === 'right' ? 'justify-end' : 'justify-start'}`}>
      {entries.map(([emoji, ids], index) => <button
        key={`${emoji}-${ids.length}`}
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`${emoji}, ${ids.length} reactions. Open reaction details.`}
        className={`message-reaction-chip inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs shadow-sm transition-colors ${ids.includes(currentUserId) ? 'border-[#E43136]/45 bg-[#FFF1F2] text-[#D92D35] dark:bg-[#3A171B] dark:text-[#FF8B91]' : 'border-[#E4E4EA] bg-white text-[#35353D] dark:border-[#303039] dark:bg-[#1C1C22] dark:text-[#F2F2F4]'}`}
        style={{ animationDelay: `${index * 35}ms` }}
      ><span className="text-sm leading-none">{emoji}</span><span className="min-w-3 text-[10px] font-semibold">{ids.length}</span></button>)}
      <button type="button" onClick={() => setOpen(true)} aria-label="Add a reaction" title="Add reaction" className="grid h-7 w-7 place-items-center rounded-full border border-dashed border-[#C9C9D1] text-[#777780] transition-colors hover:border-[#E43136] hover:text-[#E43136] dark:border-[#45454E]"><Plus size={13}/></button>
    </div>
    {open && <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/45 p-0 backdrop-blur-[2px] animate-in fade-in duration-150 sm:items-center sm:p-4" onClick={() => setOpen(false)}>
      <section role="dialog" aria-modal="true" aria-label="Message reactions" onClick={(event) => event.stopPropagation()} className="w-full max-w-md overflow-hidden rounded-t-3xl border border-[#E5E5EA] bg-white shadow-2xl dark:border-[#303039] dark:bg-[#17171D] sm:rounded-2xl animate-in slide-in-from-bottom-4 duration-200">
        <header className="flex items-center justify-between border-b border-[#EFEFF2] px-4 py-3 dark:border-[#2B2B33]">
          <div><h3 className="text-sm font-bold">Reactions</h3><p className="text-[11px] text-[#777780]">{entries.reduce((sum, [, ids]) => sum + ids.length, 0)} people reacted</p></div>
          <button type="button" aria-label="Close reactions" onClick={() => setOpen(false)} className="rounded-full p-2 text-[#777780] hover:bg-black/5 dark:hover:bg-white/10"><X size={17}/></button>
        </header>
        <div className="flex gap-1 overflow-x-auto border-b border-[#EFEFF2] px-3 py-2 dark:border-[#2B2B33]">
          {REACTION_CHOICES.map((emoji) => <button key={emoji} type="button" onClick={() => void react(emoji)} aria-label={`React with ${emoji}`} className="reaction-choice h-9 min-w-9 rounded-xl text-lg hover:bg-[#FFF1F2] active:scale-90 dark:hover:bg-[#341619]">{emoji}</button>)}
        </div>
        <div className="max-h-[55vh] overflow-y-auto p-2">
          {entries.flatMap(([emoji, ids]) => ids.map((uid) => {
            const profile = allUsers.find((user) => user.uid === uid);
            const isMe = uid === currentUserId;
            return <div key={`${emoji}-${uid}`} className="flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-[#F7F7F9] dark:hover:bg-[#222229]">
              {profile ? <UserAvatar user={profile} size="sm" /> : <div className="grid h-9 w-9 place-items-center rounded-full bg-[#F1F1F4] text-xs font-bold text-[#777780] dark:bg-[#292930]">{isMe ? 'Y' : '?'}</div>}
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{isMe ? 'You' : profile?.displayName || profile?.username || 'Redcover reader'}</p>{profile?.username && !isMe && <p className="truncate text-[11px] text-[#85858E]">@{profile.username}</p>}</div>
              <span className="text-xl">{emoji}</span>
              {isMe && <button type="button" onClick={() => void react(emoji)} className="rounded-lg border border-[#E43136]/25 px-2.5 py-1.5 text-[11px] font-semibold text-[#E43136] hover:bg-[#FFF1F2] dark:hover:bg-[#341619]">Remove</button>}
            </div>;
          }))}
          {!entries.length && <p className="py-7 text-center text-xs text-[#85858E]">No reactions yet. Pick one above.</p>}
        </div>
        <footer className="border-t border-[#EFEFF2] px-4 py-3 text-center text-[10px] text-[#8A8A93] dark:border-[#2B2B33]">Choose a reaction to add it or replace yours</footer>
      </section>
    </div>}
  </>;
};
