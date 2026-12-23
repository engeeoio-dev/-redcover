import React, { useMemo, useState } from 'react';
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
          className="flex w-14 shrink-0 flex-col items-center gap-1 cursor-pointer group"
        >
          <div
            className="relative w-12 h-12 rounded-full p-0.5 bg-gradient-to-tr from-[#E43136] to-[#FF8A00] moment-wave transition-transform group-hover:scale-105"
            style={{ animationDelay: '0s', animationDuration: '2.6s' }}
          >
            <div className="w-full h-full rounded-full overflow-hidden bg-white dark:bg-[#121217] p-0.5">
              {myMoment?.photos[0] ? (
                <img src={myMoment.photos[0]} alt="Your moment" className="w-full h-full rounded-full object-cover" />
              ) : (
                <UserAvatar photoURL={currentUser?.photoURL} name={currentUser?.displayName || 'You'} size="md" />
              )}
            </div>
            {!myMoment && (
              <div className="absolute bottom-0 right-0 w-4 h-4 rounded-full bg-[#E43136] text-white flex items-center justify-center shadow-md border-2 border-white dark:border-[#16161A]">
                <Plus className="w-2.5 h-2.5" />
              </div>
            )}
          </div>
          <span className="text-[10px] font-medium text-[#202020] dark:text-[#F4F4F6] max-w-[56px] truncate">
            {myMoment ? 'Your Story' : 'Add Moment'}
          </span>
        </button>

        {/* Other moments: unseen first (newest first), seen ones moved to the end */}
        {sortedOtherMoments.map((moment, index) => {
          const seen = seenIds.has(moment.id);
          const hasPhoto = moment.photos.length > 0;
          const label = moment.text.trim() || userMap.get(moment.authorId)?.displayName || moment.authorName;
          return (
            <button
              key={moment.id}
              type="button"
              onClick={() => openMoment(moment)}
              title={moment.text || moment.authorName}
              className={`flex w-14 shrink-0 flex-col items-center gap-1 cursor-pointer group ${seen ? 'opacity-60' : ''}`}
            >
              <div
                className={`relative w-12 h-12 shrink-0 rounded-full p-0.5 transition-transform group-hover:scale-105 ${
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
                  {hasPhoto ? (
                    <img
                      src={moment.photos[0]}
                      alt={moment.authorName}
                      className="w-full h-full rounded-full object-cover"
                    />
                  ) : (
                    <UserAvatar photoURL={moment.authorAvatar} name={moment.authorName} size="md" />
                  )}
                </div>
                {!seen && (
                  <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#E43136] border-2 border-white dark:border-[#16161A]" />
                )}
                {hasPhoto && moment.photos.length > 1 && (
                  <span className="absolute -bottom-0.5 -right-0.5 rounded-full bg-black/70 px-1 text-[8px] font-bold text-white leading-3">
                    {moment.photos.length}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-medium text-[#202020] dark:text-[#F4F4F6] max-w-[56px] truncate">
                {label}
              </span>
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
