import React, { useState } from 'react';
import { X, ChevronLeft, ChevronRight, Bookmark, Trash2, Clock } from 'lucide-react';
import { Moment } from '../../models/types';
import { useRedcover } from '../../contexts/RedcoverContext';
import { UserAvatar } from '../common/UIPrimitives';
import { deleteExpiredMoment } from '../../services/firebase/momentsService';

interface MomentViewerModalProps {
  moment: Moment;
  onClose: () => void;
  currentUserId: string;
}

export const MomentViewerModal: React.FC<MomentViewerModalProps> = ({
  moment,
  onClose,
  currentUserId,
}) => {
  const { saveMomentToForYou, removeSavedMoment, addToast } = useRedcover();
  const [photoIndex, setPhotoIndex] = useState(0);
  const [deleting, setDeleting] = useState(false);

  const isAuthor = moment.authorId === currentUserId;
  const isSaved = moment.savedBy.includes(currentUserId);

  const handleToggleSave = async () => {
    if (isSaved) {
      await removeSavedMoment(moment.id);
    } else {
      await saveMomentToForYou(moment.id);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('Delete this moment?')) return;
    setDeleting(true);
    try {
      await deleteExpiredMoment(moment.id, moment.photos);
      addToast('Moment deleted.', 'info');
      onClose();
    } catch (err) {
      addToast('Failed to delete moment.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  // Calculate remaining time
  const expiresAtMs = Date.parse(moment.expiresAt);
  const hoursLeft = Math.max(0, Math.round((expiresAtMs - Date.now()) / (1000 * 60 * 60)));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="relative w-full max-w-md bg-[#121217] rounded-3xl border border-[#2C2C35] overflow-hidden flex flex-col shadow-2xl">
        {/* Top Header Bar */}
        <div className="absolute top-0 inset-x-0 z-20 flex items-center justify-between p-4 bg-gradient-to-b from-black/80 to-transparent">
          <div className="flex items-center gap-3">
            <UserAvatar photoURL={moment.authorAvatar} name={moment.authorName} size="sm" />
            <div>
              <h4 className="text-xs font-semibold text-white truncate">{moment.authorName}</h4>
              <p className="text-[10px] text-white/70 flex items-center gap-1">
                <Clock className="w-3 h-3" />
                <span>{hoursLeft}h left</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleToggleSave}
              className={`p-2 rounded-xl backdrop-blur-md transition-colors cursor-pointer ${
                isSaved
                  ? 'bg-[#E43136] text-white'
                  : 'bg-black/40 text-white hover:bg-black/60'
              }`}
              title={isSaved ? 'Saved to For You' : 'Save to For You'}
            >
              <Bookmark className="w-4 h-4" />
            </button>

            {isAuthor && (
              <button
                onClick={handleDelete}
                disabled={deleting}
                className="p-2 rounded-xl bg-black/40 text-white hover:bg-red-600 backdrop-blur-md transition-colors cursor-pointer"
                title="Delete Moment"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

            <button
              onClick={onClose}
              className="p-2 rounded-xl bg-black/40 text-white hover:bg-black/60 backdrop-blur-md transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Photos / Content Area */}
        <div className="relative w-full aspect-[4/5] bg-black flex items-center justify-center p-3 pt-16">
          {moment.photos.length > 0 ? (
            <>
              <div className="relative w-full h-full rounded-2xl overflow-hidden bg-[#0A0A0D] shadow-2xl ring-1 ring-white/10">
                <img
                  src={moment.photos[photoIndex]}
                  alt="Moment photo"
                  className="w-full h-full object-cover"
                />
              </div>

              {moment.photos.length > 1 && (
                <>
                  {photoIndex > 0 && (
                    <button
                      onClick={() => setPhotoIndex(photoIndex - 1)}
                      className="absolute left-5 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/50 text-white hover:bg-black/80 transition-colors cursor-pointer"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                  )}
                  {photoIndex < moment.photos.length - 1 && (
                    <button
                      onClick={() => setPhotoIndex(photoIndex + 1)}
                      className="absolute right-5 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/50 text-white hover:bg-black/80 transition-colors cursor-pointer"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  )}

                  <div className="absolute top-16 inset-x-4 flex justify-center gap-1.5">
                    {moment.photos.map((_, i) => (
                      <div
                        key={i}
                        className={`h-1 flex-1 rounded-full transition-colors ${
                          i === photoIndex ? 'bg-white' : 'bg-white/40'
                        }`}
                      />
                    ))}
                  </div>
                </>
              )}
            </>
          ) : (
            <div className="p-8 text-center text-white/90 text-base font-medium leading-relaxed whitespace-pre-wrap">
              {moment.text}
            </div>
          )}
        </div>

        {/* Text Caption Footer (if photos present) */}
        {moment.photos.length > 0 && moment.text && (
          <div className="p-4 bg-[#16161A] border-t border-[#2C2C35]">
            <p className="text-sm leading-relaxed text-[#F4F4F6] whitespace-pre-wrap">{moment.text}</p>
          </div>
        )}
      </div>
    </div>
  );
};
