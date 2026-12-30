import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { Friendship, Moment, UserProfile } from '../../models/types';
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

const UNREAD_RING_CLASS = 'bg-gradient-to-tr from-[#E43136] via-[#D946EF] to-[#F59E0B]';
const VIEWED_RING_CLASS = 'bg-[#D4D4D8] dark:bg-[#3A3A44]';

function getViewedStorageKey(userId: string): string {
  return `redcover_viewed_moments_${userId}`;
}

function readViewedIds(userId: string): Set<string> {
  try {
    const raw = localStorage.getItem(getViewedStorageKey(userId));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((id): id is string => typeof id === 'string'))
      : new Set();
  } catch {
    return new Set();
  }
}

const MomentUserName: React.FC<{ name: string; className: string }> = ({ name, className }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const check = () => {
      if (!containerRef.current || !measureRef.current) return;
      setOverflows(measureRef.current.scrollWidth > containerRef.current.clientWidth + 1);
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, [name]);

  const durationSec = Math.max(6, Math.round(name.length * 0.35));

  return (
    <div ref={containerRef} className={`relative w-full overflow-hidden text-[11px] font-medium ${className}`}>
      <span ref={measureRef} className="pointer-events-none invisible absolute whitespace-nowrap">
        {name}
      </span>
      {overflows ? (
        <div className="moment-name-track" style={{ animationDuration: `${durationSec}s` }}>
          <span className="pr-4 whitespace-nowrap">{name}</span>
          <span className="pr-4 whitespace-nowrap" aria-hidden="true">
            {name}
          </span>
        </div>
      ) : (
        <span className="block truncate text-center">{name}</span>
      )}
    </div>
  );
};

export const MomentsBar: React.FC<MomentsBarProps> = ({
  currentUserId,
  currentUser,
  moments,
  friendships,
  allUsers,
}) => {
  const [showCreate, setShowCreate] = useState(false);
  const [viewerQueue, setViewerQueue] = useState<{ list: Moment[]; index: number } | null>(null);
  const [viewedIds, setViewedIds] = useState<Set<string>>(() => readViewedIds(currentUserId));

  useEffect(() => {
    setViewedIds(readViewedIds(currentUserId));
  }, [currentUserId]);

  const markMomentViewed = useCallback(
    (momentId: string) => {
      if (!momentId) return;
      setViewedIds((prev) => {
        if (prev.has(momentId)) return prev;
        const next = new Set(prev);
        next.add(momentId);
        // Keep storage bounded to the most recent 500 viewed IDs
        const trimmed = Array.from(next).slice(-500);
        try {
          localStorage.setItem(getViewedStorageKey(currentUserId), JSON.stringify(trimmed));
        } catch {}
        return new Set(trimmed);
      });
    },
    [currentUserId]
  );

  // Group moments per user; sort unread users first and viewed users to the end
  const { myMoments, myHasUnread, otherGroups } = useMemo(() => {
    const mine = moments
      .filter((m) => m.authorId === currentUserId)
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

    const map = new Map<string, Moment[]>();
    moments
      .filter((m) => m.authorId !== currentUserId)
      .forEach((m) => {
        const list = map.get(m.authorId) || [];
        list.push(m);
        map.set(m.authorId, list);
      });

    const groups = Array.from(map.entries())
      .map(([authorId, rawList]) => {
        const list = rawList.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
        const hasUnread = list.some((m) => !viewedIds.has(m.id));
        const latestAt = Date.parse(list[list.length - 1]?.createdAt || '') || 0;
        return { authorId, list, hasUnread, latestAt };
      })
      .sort((a, b) => {
        if (a.hasUnread !== b.hasUnread) return a.hasUnread ? -1 : 1;
        return b.latestAt - a.latestAt;
      });

    return {
      myMoments: mine,
      myHasUnread: mine.some((m) => !viewedIds.has(m.id)),
      otherGroups: groups,
    };
  }, [moments, currentUserId, viewedIds]);

  const myLatest = myMoments[myMoments.length - 1] || null;

  const openQueue = (list: Moment[]) => {
    const firstUnread = list.findIndex((m) => !viewedIds.has(m.id));
    setViewerQueue({ list, index: firstUnread >= 0 ? firstUnread : 0 });
  };

  return (
    <div className="flex items-center gap-3 overflow-x-auto pb-2 no-scrollbar">
      {/* Create / My Moments Button */}
      <div className="relative flex w-[68px] shrink-0 flex-col items-center gap-1.5">
        <button
          type="button"
          onClick={() => (myMoments.length > 0 ? openQueue(myMoments) : setShowCreate(true))}
          className="relative h-[64px] w-[64px] cursor-pointer group"
          aria-label={myLatest ? `View your ${myMoments.length} moment(s)` : 'Add Moment'}
        >
          <div
            className={`h-full w-full rounded-full p-[2.5px] transition-colors ${
              myLatest ? (myHasUnread ? UNREAD_RING_CLASS : VIEWED_RING_CLASS) : VIEWED_RING_CLASS
            }`}
          >
            <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full border-2 border-white bg-white dark:border-[#16161A] dark:bg-[#202028]">
              <UserAvatar
                photoURL={currentUser?.photoURL}
                name={currentUser?.displayName}
                size="lg"
                className="!w-full !h-full"
              />
            </div>
          </div>
          {myMoments.length > 1 && (
            <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#202020] px-1 text-[9px] font-bold text-white ring-2 ring-white dark:bg-white dark:text-[#202020] dark:ring-[#16161A]">
              {myMoments.length}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          title="Add Moment"
          aria-label="Add Moment"
          className="absolute bottom-[20px] right-0 flex h-5 w-5 items-center justify-center rounded-full bg-[#E43136] text-white shadow-md ring-2 ring-white dark:ring-[#16161A] cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <span className="w-full truncate text-center text-[11px] font-medium text-[#4E4E59] dark:text-[#C9C9D2]">
          {myLatest ? 'Your Story' : 'Add Moment'}
        </span>
      </div>

      {/* Friends' Moments (grouped per author; unread first with gradient ring, viewed at end with normal ring) */}
      {otherGroups.map(({ authorId, list, hasUnread }) => {
        const latest = list[list.length - 1];
        const author = allUsers.find((u) => u.uid === authorId);
        const label = author?.displayName || latest.authorName || 'Reader';
        const avatarUrl = author?.photoURL || latest.authorAvatar || '';

        return (
          <button
            key={authorId}
            type="button"
            onClick={() => openQueue(list)}
            className="relative flex w-[68px] shrink-0 flex-col items-center gap-1.5 cursor-pointer group"
          >
            <div className="relative h-[64px] w-[64px]">
              <div
                className={`h-full w-full rounded-full p-[2.5px] transition-colors ${
                  hasUnread ? UNREAD_RING_CLASS : VIEWED_RING_CLASS
                }`}
              >
                <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full border-2 border-white bg-white dark:border-[#16161A] dark:bg-[#202028]">
                  <UserAvatar photoURL={avatarUrl} name={label} size="lg" className="!w-full !h-full" />
                </div>
              </div>
              {list.length > 1 && (
                <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#202020] px-1 text-[9px] font-bold text-white ring-2 ring-white dark:bg-white dark:text-[#202020] dark:ring-[#16161A]">
                  {list.length}
                </span>
              )}
            </div>
            <MomentUserName
              name={label}
              className={
                hasUnread
                  ? 'text-[#202020] dark:text-white'
                  : 'text-[#8E8E98] dark:text-[#888894]'
              }
            />
          </button>
        );
      })}

      {showCreate && (
        <CreateMomentModal
          onClose={() => setShowCreate(false)}
          friendships={friendships}
          currentUserId={currentUserId}
          allUsers={allUsers}
        />
      )}

      {viewerQueue && viewerQueue.list[viewerQueue.index] && (
        <MomentViewerModal
          moment={viewerQueue.list[viewerQueue.index]}
          momentsQueue={viewerQueue.list}
          initialQueueIndex={viewerQueue.index}
          onClose={() => setViewerQueue(null)}
          currentUserId={currentUserId}
          onMarkViewed={markMomentViewed}
        />
      )}
    </div>
  );
};
