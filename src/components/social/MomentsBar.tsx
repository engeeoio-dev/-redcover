import React, { useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import { Moment, UserProfile, Friendship } from '../../models/types';
import { useRedcover } from '../../contexts/RedcoverContext';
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
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [selectedMoment, setSelectedMoment] = useState<Moment | null>(null);

  const userMap = new Map<string, UserProfile>();
  allUsers.forEach((u) => userMap.set(u.uid, u));

  // Find current user's active moment
  const myMoment = moments.find((m) => m.authorId === currentUserId);

  // Other visible moments
  const otherMoments = moments.filter((m) => m.authorId !== currentUserId);

  return (
    <div className="bg-white dark:bg-[#16161A] rounded-2xl border border-[#DDDDE3] dark:border-[#2C2C35] p-4 mb-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-xs font-bold text-[#777780] dark:text-[#9E9EA9] uppercase tracking-wider flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-[#E43136]" />
          <span>Moments & Stories (24h)</span>
        </h3>
        <span className="text-[11px] text-[#8E8E98]">Share quick reader updates</span>
      </div>

      <div className="flex items-center gap-3 overflow-x-auto no-scrollbar pb-1">
        {/* Current User Story Item */}
        <div className="flex flex-col items-center shrink-0 cursor-pointer group">
          <div
            onClick={() => {
              if (myMoment) {
                setSelectedMoment(myMoment);
              } else {
                setIsCreateOpen(true);
              }
            }}
            className="relative w-14 h-14 rounded-full p-0.5 bg-gradient-to-tr from-[#E43136] to-[#FF8A00] flex items-center justify-center transition-transform group-hover:scale-105"
          >
            <div className="w-full h-full rounded-full overflow-hidden bg-white dark:bg-[#121217] p-0.5">
              <UserAvatar photoURL={currentUser?.photoURL} name={currentUser?.displayName || 'You'} size="lg" />
            </div>
            {!myMoment && (
              <div className="absolute bottom-0 right-0 w-5 h-5 rounded-full bg-[#E43136] text-white flex items-center justify-center shadow-md border-2 border-white dark:border-[#16161A]">
                <Plus className="w-3 h-3" />
              </div>
            )}
          </div>
          <span className="text-[11px] font-medium text-[#202020] dark:text-[#F4F4F6] mt-1 max-w-[64px] truncate">
            {myMoment ? 'Your Story' : 'Add Moment'}
          </span>
        </div>

        {/* Other Users' Moments */}
        {otherMoments.map((moment) => {
          return (
            <div
              key={moment.id}
              onClick={() => setSelectedMoment(moment)}
              className="flex flex-col items-center shrink-0 cursor-pointer group"
            >
              <div className="w-14 h-14 rounded-full p-0.5 bg-gradient-to-tr from-[#E43136] to-[#FF8A00] flex items-center justify-center transition-transform group-hover:scale-105">
                <div className="w-full h-full rounded-full overflow-hidden bg-white dark:bg-[#121217] p-0.5">
                  <UserAvatar photoURL={moment.authorAvatar} name={moment.authorName} size="lg" />
                </div>
              </div>
              <span className="text-[11px] font-medium text-[#202020] dark:text-[#F4F4F6] mt-1 max-w-[64px] truncate">
                {moment.authorName}
              </span>
            </div>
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
