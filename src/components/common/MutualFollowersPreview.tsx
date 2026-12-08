import React, { useState } from 'react';
import { Users } from 'lucide-react';
import { UserProfile } from '../../models/types';
import { UserAvatar } from './UIPrimitives';
import { ProfileConnectionsModal } from './ProfileConnectionsModal';

interface MutualFollowersPreviewProps {
  targetName: string;
  people: UserProfile[];
}

/** Compact social proof: current viewer's accepted friends who follow this person. */
export const MutualFollowersPreview: React.FC<MutualFollowersPreviewProps> = ({
  targetName,
  people,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  if (!people.length) return null;

  const names = people.slice(0, 2).map((person) => person.displayName.split(' ')[0]);
  const summary = people.length === 1
    ? `${names[0]} follows ${targetName}`
    : people.length === 2
      ? `${names[0]} and ${names[1]} follow ${targetName}`
      : `${names[0]}, ${names[1]} and ${people.length - 2} more follow ${targetName}`;

  return (
    <>
      <div className="mt-2 flex min-w-0 items-center gap-2 text-[11px] text-[#777780] dark:text-[#A4A4AE]">
        <span className="flex shrink-0 items-center -space-x-2" aria-hidden="true">
          {people.slice(0, 4).map((person) => (
            <span key={person.uid} className="rounded-full ring-2 ring-white dark:ring-[#16161A]">
              <UserAvatar user={person} size="xs" />
            </span>
          ))}
          {people.length > 4 && (
            <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-[#F1F1F4] px-1 text-[9px] font-bold text-[#555560] ring-2 ring-white dark:bg-[#292932] dark:text-[#E8E8EC] dark:ring-[#16161A]">
              +{people.length - 4}
            </span>
          )}
        </span>
        <Users className="h-3 w-3 shrink-0 text-[#E43136]" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{summary}</span>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="shrink-0 font-semibold text-[#E43136] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E43136] rounded"
          aria-label={`See all ${people.length} friends who follow ${targetName}`}
        >
          See all
        </button>
      </div>
      {modalOpen && (
        <ProfileConnectionsModal
          kind="mutual"
          profileName={targetName}
          people={people}
          onClose={() => setModalOpen(false)}
        />
      )}
    </>
  );
};
