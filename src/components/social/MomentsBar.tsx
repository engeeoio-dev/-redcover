import React, { useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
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

export const MomentsBar: React.FC<MomentsBarProps> = ({
  currentUserId,
  currentUser,
  moments,
  friendships,
  allUsers,
}) => {
  const [showCreate, setShowCreate] = useState(false);
  const [selectedMoment, setSelectedMoment] = useState<Moment | null>(null);

  const myMoment = moments.find((m) => m.authorId === currentUserId);
  const others = moments.filter((m) => m.authorId !== currentUserId);

  return (
    <div className="flex items-center gap-3 overflow-x-auto pb-2 no-scrollbar">
      {/* Create / My Moment Button */}
      <div className="relative flex w-[68px] shrink-0 flex-col items-center gap-1.5">
        <button
          type="button"
          onClick={() => (myMoment ? setSelectedMoment(myMoment) : setShowCreate(true))}
          className="relative h-[64px] w-[64px] cursor-pointer group"
          aria-label={myMoment ? 'View your moment' : 'Add Moment'}
        >
          <div className="h-full w-full rounded-full bg-gradient-to-tr from-[#E43136] via-[#F06A5A] to-[#F5B14C] p-[2px]">
            <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full border-2 border-white bg-white dark:border-[#16161A] dark:bg-[#202028]">
              {myMoment ? (
                myMoment.photos[0] ? (
                  <img src={myMoment.photos[0]} alt="My moment" className="h-full w-full object-cover" />
                ) : (
                  <span className="line-clamp-3 break-words px-2 text-center text-[9px] font-medium leading-tight text-[#202020] dark:text-white">
                    {myMoment.text || 'Moment'}
                  </span>
                )
              ) : (
                <UserAvatar photoURL={currentUser?.photoURL} name={currentUser?.displayName} size="lg" className="!w-full !h-full" />
              )}
            </div>
          </div>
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
          {myMoment ? 'Your Story' : 'Add Moment'}
        </span>
      </div>

      {/* Friends' Moments */}
      {others.map((moment) => {
        const author = allUsers.find((u) => u.uid === moment.authorId);
        const label = author?.displayName || moment.authorName || 'Reader';
        const avatarUrl = author?.photoURL || moment.authorAvatar || '';

        return (
          <button
            key={moment.id}
            type="button"
            onClick={() => setSelectedMoment(moment)}
            className="flex w-[68px] shrink-0 flex-col items-center gap-1.5 cursor-pointer group"
          >
            <div className="h-[64px] w-[64px] rounded-full bg-gradient-to-tr from-[#E43136] via-[#F06A5A] to-[#F5B14C] p-[2px]">
              <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full border-2 border-white bg-white dark:border-[#16161A] dark:bg-[#202028]">
                {moment.photos[0] ? (
                  <img src={moment.photos[0]} alt={`${label}'s moment`} className="h-full w-full object-cover" />
                ) : moment.text ? (
                  <span className="line-clamp-3 break-words px-2 text-center text-[9px] font-medium leading-tight text-[#202020] dark:text-white">
                    {moment.text}
                  </span>
                ) : (
                  <UserAvatar photoURL={avatarUrl} name={label} size="lg" className="!w-full !h-full" />
                )}
              </div>
            </div>
            <span className="w-full truncate text-center text-[11px] font-medium text-[#4E4E59] dark:text-[#C9C9D2]">
              {label.split(' ')[0]}
            </span>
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
