import React, { useState } from 'react';
import { X, Sparkles, Send } from 'lucide-react';
import { useRedcover } from '../../contexts/RedcoverContext';
import { Friendship, UserProfile } from '../../models/types';
import { MAX_MOMENT_LENGTH } from '../../services/firebase/momentsService';

interface CreateMomentModalProps {
  onClose: () => void;
  friendships: Friendship[];
  currentUserId: string;
  allUsers: UserProfile[];
}

export const CreateMomentModal: React.FC<CreateMomentModalProps> = ({
  onClose,
  friendships,
  currentUserId,
}) => {
  const { createMoment } = useRedcover();
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const friendUids = friendships
    .filter((f) => f.status === 'accepted' && (f.requesterId === currentUserId || f.receiverId === currentUserId))
    .map((f) => (f.requesterId === currentUserId ? f.receiverId : f.requesterId));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanText = text.trim();
    if (!cleanText || submitting) return;
    setSubmitting(true);
    try {
      await createMoment(friendUids, cleanText, []);
    } catch {
      // Handled silently
    } finally {
      setSubmitting(false);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg bg-white dark:bg-[#16161A] rounded-2xl border border-[#DDDDE3] dark:border-[#2C2C35] shadow-xl overflow-hidden flex flex-col">
        <div className="flex items-center justify-between p-4 border-b border-[#DDDDE3] dark:border-[#2C2C35]">
          <h3 className="text-sm font-bold text-[#202020] dark:text-[#F4F4F6] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#E43136]" />
            <span>Create Moment (Expires in 24h)</span>
          </h3>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#777780] hover:text-[#202020] dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          <div>
            <textarea
              autoFocus
              rows={4}
              maxLength={MAX_MOMENT_LENGTH}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Share what you're reading or experiencing right now..."
              className="w-full p-3.5 rounded-xl bg-[#FAFAFB] dark:bg-[#0F0F12] border border-[#DDDDE3] dark:border-[#2C2C35] text-sm text-[#202020] dark:text-[#F4F4F6] focus:border-[#E43136] focus:outline-none resize-none"
            />
            <div className="flex justify-between items-center mt-1 text-[11px] text-[#8E8E98]">
              <span>Visible to your {friendUids.length} friends</span>
              <span>{text.length}/{MAX_MOMENT_LENGTH}</span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#DDDDE3] dark:border-[#2C2C35]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium text-[#777780] hover:text-[#202020] dark:hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !text.trim()}
              className="px-5 py-2 rounded-xl bg-[#E43136] hover:bg-[#B9272D] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer shadow-sm"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submitting ? 'Sharing...' : 'Share Moment'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
