import React, { useState } from 'react';
import { X, Image as ImageIcon, Sparkles, Send, Trash2 } from 'lucide-react';
import { useRedcover } from '../../contexts/RedcoverContext';
import { Friendship, UserProfile } from '../../models/types';
import { MAX_MOMENT_PHOTOS, MAX_MOMENT_LENGTH } from '../../services/firebase/momentsService';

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
  allUsers,
}) => {
  const { createMoment } = useRedcover();
  const [text, setText] = useState('');
  const [photoFiles, setPhotoFiles] = useState<File[]>([]);
  const [photoPreviews, setPhotoPreviews] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Get accepted friends' UIDs as default audience
  const friendUids = friendships
    .filter((f) => f.status === 'accepted' && (f.requesterId === currentUserId || f.receiverId === currentUserId))
    .map((f) => (f.requesterId === currentUserId ? f.receiverId : f.requesterId));

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    const filesArray = Array.from(e.target.files);
    const totalPhotos = photoFiles.length + filesArray.length;
    if (totalPhotos > MAX_MOMENT_PHOTOS) {
      alert(`You can upload a maximum of ${MAX_MOMENT_PHOTOS} photos per moment.`);
      return;
    }

    const newFiles = [...photoFiles, ...filesArray];
    setPhotoFiles(newFiles);

    const newPreviews = filesArray.map((file) => URL.createObjectURL(file));
    setPhotoPreviews([...photoPreviews, ...newPreviews]);
  };

  const removePhoto = (index: number) => {
    const updatedFiles = photoFiles.filter((_, i) => i !== index);
    const updatedPreviews = photoPreviews.filter((_, i) => i !== index);
    setPhotoFiles(updatedFiles);
    setPhotoPreviews(updatedPreviews);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() && photoFiles.length === 0) {
      alert('Please add text or at least one photo.');
      return;
    }

    setSubmitting(true);
    try {
      await createMoment(friendUids, text.trim(), photoFiles);
      onClose();
    } catch (err: any) {
      console.error("Create Moment Error:", err);
      alert("MOMENT ERROR: " + (err?.message || JSON.stringify(err)));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg bg-white dark:bg-[#16161A] rounded-2xl border border-[#DDDDE3] dark:border-[#2C2C35] shadow-xl overflow-hidden flex flex-col">
        {/* Header */}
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

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          <div>
            <textarea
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

          {/* Photo Previews */}
          {photoPreviews.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {photoPreviews.map((preview, index) => (
                <div key={index} className="relative aspect-square rounded-xl overflow-hidden bg-black/10 border border-[#DDDDE3] dark:border-[#2C2C35]">
                  <img src={preview} alt="Upload preview" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => removePhoto(index)}
                    className="absolute top-1.5 right-1.5 p-1 rounded-lg bg-black/60 text-white hover:bg-red-600 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Upload Button */}
          {photoFiles.length < MAX_MOMENT_PHOTOS && (
            <div>
              <label className="flex items-center justify-center gap-2 p-3 rounded-xl border border-dashed border-[#DDDDE3] dark:border-[#2C2C35] hover:border-[#E43136] text-xs font-semibold text-[#777780] dark:text-[#9E9EA9] cursor-pointer transition-colors bg-[#FAFAFB] dark:bg-[#0F0F12]">
                <ImageIcon className="w-4 h-4 text-[#E43136]" />
                <span>Add Photos (Up to {MAX_MOMENT_PHOTOS})</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleFilesSelected}
                  className="hidden"
                />
              </label>
            </div>
          )}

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
              disabled={submitting || (!text.trim() && photoFiles.length === 0)}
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
