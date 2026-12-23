import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import { Moment, UserProfile, Friendship } from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';
import { CreateMomentModal } from './CreateMomentModal';
import { MomentViewerModal } from './MomentViewerModal';

interface MomentsBarProps {
  currentUserId: string;
  currentUser: UserProfile | null;
  moments: Moment[];
  friendships: Friendship[];
  allUsers: UserProfile[];
}

type MiniCard = { kind: 'photo'; url: string } | { kind: 'text'; text: string };

const buildMiniCards = (moment?: Moment | null): MiniCard[] => {
  if (!moment) return [];
  const cards: MiniCard[] = moment.photos.slice(0, 2).map((url) => ({ kind: 'photo', url }));
  const text = (moment.text || '').trim();
  if (text) cards.push({ kind: 'text', text });
  return cards.slice(0, 3);
};

const MiniMomentCards: React.FC<{ cards: MiniCard[] }> = ({ cards }) => {
  if (cards.length === 0) return null;
  let photoIndex = 0;
  return (
    <>
      {cards.map((card, i) => {
        let pos = '';
        if (card.kind === 'photo') {
          pos =
            photoIndex === 0
              ? 'w-7 h-7 -top-1 -left-1 -rotate-12'
              : 'w-7 h-7 -top-1 -right-1 rotate-12';
          photoIndex += 1;
        } else {
          pos = 'w-8 h-7 -bottom-1 -right-1 rotate-6';
        }
        return (
          <div
            key={card.kind === 'photo' ? `photo-${i}` : 'text'}
            className={`pointer-events-none absolute z-0 overflow-hidden rounded-lg border-2 border-white dark:border-[#16161A] shadow-md ${pos}`}
          >
            {card.kind === 'photo' ? (
              <img src={card.url} alt="" draggable={false} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-[#E43136] via-[#B9272D] to-[#5B1F3A] p-[3px] text-[6px] leading-[7px] font-medium text-white break-words">
                {card.text}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
};

const ScrollingName: React.FC<{ text: string }> = ({ text }) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLSpanElement | null>(null);
  const [overflow, setOverflow] = useState(false);

  useEffect(() => {
    const measure = () => {
      const wrap = wrapRef.current;
      const span = textRef.current;
      if (!wrap || !span) return;
      setOverflow(span.scrollWidth > wrap.clientWidth + 1);
    };
    measure();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && wrapRef.current) {
      ro = new ResizeObserver(measure);
      ro.observe(wrapRef.current);
    }
    return () => ro?.disconnect();
  }, [text]);

  return (
    <div ref={wrapRef} className="w-full overflow-hidden">
      {overflow ? (
        <div
          className="moment-name-track"
          style={{ animationDuration: `${Math.max(4, text.length * 0.32)}s` }}
        >
          <span ref={textRef} className="pr-4">
            {text}
          </span>
          <span className="pr-4" aria-hidden="true">
            {text}
          </span>
        </div>
      ) : (
        <span ref={textRef} className="block truncate">
          {text}
        </span>
      )}
    </div>
  );
};

function readSeenIds(userId: string): Set<string> {
  try {
    const raw = localStorage.getItem(`rc_seen_moments_${userId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

export const MomentsBar: React.FC<MomentsBarProps> = ({
  currentUserId,
  currentUser,
  moments,
  friendships,
  allUsers,
}) => {
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [selectedMoment, setSelectedMoment] = useState<Moment | null>(null);
  const [seenIds, setSeenIds] = useState<Set<string>>(() => readSeenIds(currentUserId));

  const userMap = useMemo(() => {
    const map = new Map<string, UserProfile>();
    allUsers.forEach((u) => map.set(u.uid, u));
    return map;
  }, [allUsers]);

  const myMoment = moments.find((m) => m.authorId === currentUserId);

  const sortedOtherMoments = useMemo(() => {
    const newestFirst = (a: Moment, b: Moment) => Date.parse(b.createdAt) - Date.parse(a.createdAt);
    const others = moments.filter((m) => m.authorId !== currentUserId);
    const unseen = others.filter((m) => !seenIds.has(m.id)).sort(newestFirst);
    const seen = others.filter((m) => seenIds.has(m.id)).sort(newestFirst);
    return [...unseen, ...seen];
  }, [moments, currentUserId, seenIds]);

  const markSeen = (momentId: string) => {
    setSeenIds((prev) => {
      if (prev.has(momentId)) return prev;
      const next = new Set(prev);
      next.add(momentId);
      try {
        localStorage.setItem(`rc_seen_moments_${currentUserId}`, JSON.stringify(Array.from(next)));
      } catch {}
      return next;
    });
  };

  const openMoment = (moment: Moment) => {
    markSeen(moment.id);
    setSelectedMoment(moment);
  };

  const unseenCount = sortedOtherMoments.filter((m) => !seenIds.has(m.id)).length;

  return (
    <div className="bg-white dark:bg-[#16161A] rounded-2xl border border-[#DDDDE3] dark:border-[#2C2C35] p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-xs font-bold text-[#777780] dark:text-[#9E9EA9] uppercase tracking-wider flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-[#E43136]" />
          <span>Moments (24h)</span>
          {unseenCount > 0 && (
            <span className="rounded-full bg-[#E43136] px-1.5 py-0.5 text-[10px] font-bold text-white leading-none">
              {unseenCount} new
            </span>
          )}
        </h3>
        <span className="text-[11px] text-[#8E8E98]">Tap to view</span>
      </div>

      <div className="flex items-start gap-3 overflow-x-auto no-scrollbar pt-3 pb-2 px-1 -mx-1">
        {/* Own moment / Add moment */}
        <button
          type="button"
          onClick={() => {
            if (myMoment) openMoment(myMoment);
            else setIsCreateOpen(true);
          }}
          className="flex w-[84px] shrink-0 flex-col items-center gap-1.5 cursor-pointer group"
        >
          <div className="relative w-[84px] h-[80px] flex items-center justify-center">
            <MiniMomentCards cards={buildMiniCards(myMoment)} />
            <div
              className="relative z-10 w-16 h-16 rounded-full p-[2.5px] bg-gradient-to-tr from-[#E43136] to-[#FF8A00] moment-wave transition-transform group-hover:scale-105"
              style={{ animationDelay: '0s', animationDuration: '2.6s' }}
            >
              <div className="w-full h-full rounded-full overflow-hidden bg-white dark:bg-[#121217] p-0.5">
                <UserAvatar
                  photoURL={currentUser?.photoURL}
                  name={currentUser?.displayName || 'You'}
                  size="lg"
                  className="!w-full !h-full"
                />
              </div>
              {!myMoment && (
                <div className="absolute bottom-0 right-0 w-5 h-5 rounded-full bg-[#E43136] text-white flex items-center justify-center shadow-md border-2 border-white dark:border-[#16161A]">
                  <Plus className="w-3 h-3" />
                </div>
              )}
            </div>
          </div>
          <div className="w-[80px] text-center text-[10px] font-medium text-[#202020] dark:text-[#F4F4F6]">
            <ScrollingName text={myMoment ? 'Your Story' : 'Add Moment'} />
          </div>
        </button>

        {/* Other moments: unseen first (newest first), seen ones moved to the end */}
        {sortedOtherMoments.map((moment, index) => {
          const seen = seenIds.has(moment.id);
          const author = userMap.get(moment.authorId);
          const label = author?.displayName || moment.authorName || author?.username || 'Reader';
          const avatarUrl = author?.photoURL || moment.authorAvatar || '';
          return (
            <button
              key={moment.id}
              type="button"
              onClick={() => openMoment(moment)}
              title={moment.text || label}
              className={`flex w-[84px] shrink-0 flex-col items-center gap-1.5 cursor-pointer group ${seen ? 'opacity-60' : ''}`}
            >
              <div className="relative w-[84px] h-[80px] flex items-center justify-center">
                <MiniMomentCards cards={buildMiniCards(moment)} />
                <div
                  className={`relative z-10 w-16 h-16 shrink-0 rounded-full p-[2.5px] transition-transform group-hover:scale-105 ${
                    seen
                      ? 'bg-[#C9C9D2] dark:bg-[#3A3A46]'
                      : 'bg-gradient-to-tr from-[#E43136] to-[#FF8A00] moment-wave'
                  }`}
                  style={
                    !seen
                      ? { animationDelay: `${(index % 5) * 0.22}s`, animationDuration: `${2.3 + (index % 3) * 0.25}s` }
                      : undefined
                  }
                >
                  <div className="w-full h-full rounded-full overflow-hidden bg-white dark:bg-[#121217] p-0.5">
                    <UserAvatar photoURL={avatarUrl} name={label} size="lg" className="!w-full !h-full" />
                  </div>
                  {!seen && (
                    <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#E43136] border-2 border-white dark:border-[#16161A]" />
                  )}
                </div>
              </div>
              <div className="w-[80px] text-center text-[10px] font-medium text-[#202020] dark:text-[#F4F4F6]">
                <ScrollingName text={label} />
              </div>
            </button>
          );
        })}
      </div>

      {/* Modals */}
      {isCreateOpen && (
        <CreateMomentModal
          onClose={() => setIsCreateOpen(false)}
          friendships={friendships}
          currentUserId={currentUserId}
          allUsers={allUsers}
        />
      )}

      {selectedMoment && (
        <MomentViewerModal
          moment={selectedMoment}
          onClose={() => setSelectedMoment(null)}
          currentUserId={currentUserId}
        />
      )}
    </div>
  );
};
