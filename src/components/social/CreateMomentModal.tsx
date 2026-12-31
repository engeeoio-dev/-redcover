import React, { useEffect, useRef, useState } from 'react';
import { X, Sparkles, Send, ImagePlus, Trash2, Users, Lock, AlertCircle } from 'lucide-react';
import { useRedcover } from '../../contexts/RedcoverContext';
import { Friendship, UserProfile } from '../../models/types';
import { MAX_MOMENT_LENGTH, MAX_MOMENT_PHOTOS } from '../../services/firebase/momentsService';
import {
  encodeMomentTextStyle,
  MOMENT_BACKGROUNDS,
  MOMENT_FONTS,
  MOMENT_TEXT_COLORS,
  MomentFontId,
} from './momentStyles';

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
  const { createMoment, addToast } = useRedcover();
  const [text, setText] = useState('');
  const [fontId, setFontId] = useState<MomentFontId>('modern');
  const [textColor, setTextColor] = useState('#FFFFFF');
  const [bgId, setBgId] = useState('midnight');
  const [photoFiles, setPhotoFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [audience, setAudience] = useState<'friends' | 'only_me'>('friends');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const friendUids = friendships
    .filter(
      (f) =>
        f.status === 'accepted' &&
        (f.requesterId === currentUserId || f.receiverId === currentUserId)
    )
    .map((f) => (f.requesterId === currentUserId ? f.receiverId : f.requesterId));

  useEffect(() => {
    const urls = photoFiles.map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [photoFiles]);

  const handleAddPhotos = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    e.target.value = '';
    if (selected.length === 0) return;

    const valid: File[] = [];
    for (const file of selected) {
      if (!file.type.startsWith('image/')) {
        setError('Please select image files only.');
        continue;
      }
      if (file.size > 8 * 1024 * 1024) {
        setError('Each photo must be under 8MB.');
        continue;
      }
      valid.push(file);
    }

    const remaining = MAX_MOMENT_PHOTOS - photoFiles.length;
    if (valid.length > remaining) {
      setError(`You can attach up to ${MAX_MOMENT_PHOTOS} photos per moment.`);
    } else if (valid.length > 0) {
      setError('');
    }
    setPhotoFiles((prev) => [...prev, ...valid.slice(0, Math.max(0, remaining))]);
  };

  const handleRemovePhoto = (index: number) => {
    setPhotoFiles((prev) => prev.filter((_, i) => i !== index));
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanText = text.trim();
    if ((!cleanText && photoFiles.length === 0) || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const targetAudience = audience === 'only_me' ? [] : friendUids;
      const encodedText = encodeMomentTextStyle(cleanText, fontId, textColor, bgId);
      await createMoment(targetAudience, encodedText, photoFiles);
      addToast('Moment shared! Visible for 24 hours.', 'success');
      onClose();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Could not share your moment. Please try again.';
      setError(msg);
      addToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const canSubmit = Boolean((text.trim() || photoFiles.length > 0) && !submitting);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="w-full max-w-lg bg-white dark:bg-[#16161A] rounded-2xl border border-[#DDDDE3] dark:border-[#2C2C35] shadow-xl overflow-hidden flex flex-col">
        <div className="flex items-center justify-between p-4 border-b border-[#DDDDE3] dark:border-[#2C2C35]">
          <h3 className="text-sm font-bold text-[#202020] dark:text-[#F4F4F6] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#E43136]" />
            <span>Create Moment · 24h</span>
          </h3>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-[#777780] hover:text-[#202020] dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-4 space-y-3.5 max-h-[82vh] overflow-y-auto">
          {/* Styled Text Card Input */}
          <div>
            {(() => {
              const activeFont = MOMENT_FONTS.find((f) => f.id === fontId) || MOMENT_FONTS[0];
              const activeBg = MOMENT_BACKGROUNDS.find((b) => b.id === bgId) || MOMENT_BACKGROUNDS[0];
              return (
                <div
                  className="rounded-2xl p-4 border border-[#DDDDE3] dark:border-[#2C2C35] transition-all"
                  style={{ background: activeBg.css }}
                >
                  <textarea
                    autoFocus
                    rows={4}
                    maxLength={MAX_MOMENT_LENGTH - 60}
                    value={text}
                    onChange={(e) => {
                      setText(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="Share what you're reading or feeling right now..."
                    className={`w-full bg-transparent text-center text-base sm:text-lg focus:outline-none resize-none placeholder:opacity-55 ${activeFont.className}`}
                    style={{ color: textColor, fontFamily: activeFont.fontFamily }}
                  />
                </div>
              );
            })()}
            <div className="flex justify-between items-center mt-1.5 text-[11px] text-[#8E8E98]">
              <span>
                {audience === 'only_me'
                  ? 'Visible only to you'
                  : `Visible to ${friendUids.length} ${friendUids.length === 1 ? 'friend' : 'friends'}`}
              </span>
              <span className="tabular-nums">
                {text.length}/{MAX_MOMENT_LENGTH - 60}
              </span>
            </div>
          </div>

          {/* Font, Text Color & Card Background Pickers */}
          <div className="space-y-2.5 rounded-xl border border-[#EFEFF3] dark:border-[#262630] bg-[#FAFAFB] dark:bg-[#111116] p-3">
            {/* Font Picker */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#8E8E98] shrink-0 mr-1">
                Font
              </span>
              {MOMENT_FONTS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFontId(f.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs shrink-0 cursor-pointer transition-colors ${f.className} ${
                    fontId === f.id
                      ? 'bg-[#E43136] text-white'
                      : 'bg-white dark:bg-[#1C1C24] text-[#202020] dark:text-[#D0D0DC] border border-[#E5E5EB] dark:border-[#2C2C36]'
                  }`}
                  style={{ fontFamily: f.fontFamily }}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {/* Text Color Picker */}
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#8E8E98] shrink-0">
                Text
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {MOMENT_TEXT_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setTextColor(c.hex)}
                    title={c.label}
                    aria-label={`Text color ${c.label}`}
                    className={`w-5 h-5 rounded-full border cursor-pointer transition-transform ${
                      textColor === c.hex
                        ? 'scale-115 ring-2 ring-[#E43136] ring-offset-1 dark:ring-offset-[#111116]'
                        : 'border-black/20 dark:border-white/25'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>
            </div>

            {/* Card Background / Gradient Picker */}
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#8E8E98] shrink-0">
                Card
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {MOMENT_BACKGROUNDS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      setBgId(b.id);
                      setTextColor(b.defaultTextColor);
                    }}
                    title={b.label}
                    aria-label={`Card style ${b.label}`}
                    className={`w-6 h-6 rounded-lg border cursor-pointer transition-transform ${
                      bgId === b.id
                        ? 'scale-110 ring-2 ring-[#E43136] ring-offset-1 dark:ring-offset-[#111116]'
                        : 'border-black/15 dark:border-white/20'
                    }`}
                    style={{ background: b.css }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Photo Previews */}
          {previews.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {previews.map((url, idx) => (
                <div
                  key={url}
                  className="relative aspect-square rounded-xl overflow-hidden border border-[#DDDDE3] dark:border-[#2C2C35] bg-black"
                >
                  <img src={url} alt={`Attachment ${idx + 1}`} className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => handleRemovePhoto(idx)}
                    aria-label={`Remove photo ${idx + 1}`}
                    className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/70 text-white hover:bg-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Audience & Add Photo Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] p-0.5 bg-[#FAFAFB] dark:bg-[#0F0F12]">
              <button
                type="button"
                onClick={() => setAudience('friends')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  audience === 'friends'
                    ? 'bg-[#E43136] text-white'
                    : 'text-[#777780] hover:text-[#202020] dark:hover:text-white'
                }`}
              >
                <Users className="w-3 h-3" /> Friends
              </button>
              <button
                type="button"
                onClick={() => setAudience('only_me')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  audience === 'only_me'
                    ? 'bg-[#E43136] text-white'
                    : 'text-[#777780] hover:text-[#202020] dark:hover:text-white'
                }`}
              >
                <Lock className="w-3 h-3" /> Only Me
              </button>
            </div>

            {photoFiles.length < MAX_MOMENT_PHOTOS && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleAddPhotos}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDDDE3] dark:border-[#2C2C35] px-3 py-1.5 text-[11px] font-semibold text-[#202020] dark:text-[#F4F4F6] hover:border-[#E43136] transition-colors cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-[#E43136]" />
                  <span>
                    Photo ({photoFiles.length}/{MAX_MOMENT_PHOTOS})
                  </span>
                </button>
              </>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-300"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#DDDDE3] dark:border-[#2C2C35]">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium text-[#777780] hover:text-[#202020] dark:hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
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
