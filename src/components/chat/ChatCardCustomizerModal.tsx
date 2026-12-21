import React, { useRef, useState } from 'react';
import { Check, ImagePlus, Loader2, Palette, X } from 'lucide-react';
import { ImageCropModal } from '../common/ImageCropModal';
import { UserProfile } from '../../models/types';
import { uploadFileToRedcoverStorage } from '../../services/firebase/storageService';
import { CHAT_CARD_PRESETS, ChatCardStyle } from './chatCardStyles';
import { UserAvatar } from '../common/UIPrimitives';

interface Props {
  user: UserProfile;
  style: ChatCardStyle | null;
  onClose: () => void;
  onSave: (style: ChatCardStyle | null) => Promise<void>;
}

export const ChatCardCustomizerModal: React.FC<Props> = ({ user, style: initialStyle, onClose, onSave }) => {
  const [style, setStyle] = useState<ChatCardStyle | null>(initialStyle);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const preset = style?.presetId ? CHAT_CARD_PRESETS.find((item) => item.id === style.presetId) : undefined;
  const save = async () => {
    setSaving(true);
    setError('');
    try { await onSave(style); onClose(); }
    catch (saveError) { setError(saveError instanceof Error ? saveError.message : 'Could not save your card.'); }
    finally { setSaving(false); }
  };
  return <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/65 p-3 sm:p-5" onClick={onClose}>
    <section role="dialog" aria-modal="true" aria-labelledby="chat-card-customizer-title" onClick={(event) => event.stopPropagation()} className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-[#E4DDF4] bg-white p-4 shadow-2xl dark:border-[#373044] dark:bg-[#17151E] sm:p-6">
      <header className="mb-4 flex items-start justify-between gap-3"><div><p className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[.18em] text-fuchsia-600"><Palette className="h-3.5 w-3.5" /> Your chat card</p><h2 id="chat-card-customizer-title" className="mt-1 text-xl font-black text-[#202027] dark:text-white">Make it unmistakably yours</h2><p className="mt-1 text-xs text-[#777782] dark:text-[#AEABB8]">Everyone sees this design on your conversation card. The message strip stays clear and readable.</p></div><button type="button" onClick={onClose} aria-label="Close" className="rounded-xl p-2 hover:bg-black/5 dark:hover:bg-white/10"><X className="h-4 w-4" /></button></header>
      <div className="grid gap-4 md:grid-cols-[1.1fr_.9fr]">
        <div>
          <h3 className="mb-2 text-xs font-bold">Choose a ready-made card</h3>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{CHAT_CARD_PRESETS.map((item) => <button key={item.id} type="button" onClick={() => setStyle({ presetId: item.id, emoji: item.emoji })} className={`relative h-[74px] overflow-hidden rounded-2xl border p-2 text-left text-white transition ${style?.presetId === item.id && !style.backgroundUrl ? 'border-white ring-2 ring-fuchsia-500 ring-offset-2 dark:ring-offset-[#17151E]' : 'border-white/30 hover:scale-[1.02]'}`} style={{ background: item.background }}><span className="text-xl">{item.emoji}</span><span className="absolute bottom-2 left-2 right-2 truncate text-[10px] font-bold drop-shadow">{item.name}</span>{style?.presetId === item.id && !style.backgroundUrl && <Check className="absolute right-2 top-2 h-4 w-4 drop-shadow" />}</button>)}</div>
          <div className="mt-3 flex items-center gap-2"><label className="text-xs font-semibold" htmlFor="card-sticker-emoji">Sticker</label><input id="card-sticker-emoji" value={style?.emoji || ''} onChange={(event) => setStyle((prev) => ({ ...(prev || {}), emoji: event.target.value.slice(0, 8) }))} maxLength={8} placeholder="✨ 📚 🌙" className="min-w-0 flex-1 rounded-xl border border-[#E2E0E8] bg-white px-3 py-2 text-sm outline-none focus:border-fuchsia-400 dark:border-[#393541] dark:bg-[#211E29]" /><button type="button" onClick={() => fileRef.current?.click()} className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-pink-500 px-3 py-2 text-[11px] font-bold text-white"><ImagePlus className="h-4 w-4" /> My photo</button><input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) setCropFile(file); event.currentTarget.value = ''; }} /></div>
          {style?.backgroundUrl && <button type="button" onClick={() => setStyle((prev) => ({ ...(prev || {}), backgroundUrl: undefined }))} className="mt-2 text-[10px] font-semibold text-rose-600 hover:underline">Remove my photo and use the selected preset</button>}
          {style && <button type="button" onClick={() => setStyle(null)} className="mt-2 block text-[10px] font-semibold text-[#777782] hover:text-rose-600">Clear my card design</button>}
          <p className="mt-2 text-[10px] leading-relaxed text-[#858590]">Pick one of 10 styles, or use a gallery image. Crop and drag it to fit the upper profile area. Emoji stickers can be changed any time.</p>
        </div>
        <div><h3 className="mb-2 text-xs font-bold">Live preview</h3><div className="mx-auto w-full max-w-[210px] overflow-hidden rounded-[1.35rem] border border-[#E8E3EF] bg-white shadow-xl dark:border-[#383340] dark:bg-[#22202A]">
          <div className="relative flex aspect-[20/13] flex-col justify-start overflow-hidden p-3" style={style?.backgroundUrl ? { backgroundImage: `linear-gradient(135deg,rgba(9,12,24,.3),rgba(25,12,35,.42)),url("${style.backgroundUrl}")`, backgroundSize: 'cover', backgroundPosition: 'center' } : preset ? { background: preset.background } : undefined}>
            {style?.emoji && <span className="absolute bottom-2 right-3 text-3xl drop-shadow-lg">{style.emoji}</span>}
            <div className="relative z-[1] flex min-w-0 items-center gap-2 rounded-2xl border border-white/25 bg-black/35 p-2.5 text-white shadow-lg backdrop-blur-md"><UserAvatar user={user} name={user.displayName} size="sm" /><span className="min-w-0"><span className="block truncate text-xs font-extrabold">{user.displayName}</span><span className="mt-0.5 block truncate text-[9px] text-white/80">@{user.username}</span></span></div>
          </div><div className="border-t border-black/5 bg-white px-3 py-2.5 dark:border-white/10 dark:bg-[#24222B]"><p className="truncate text-[10px] font-semibold text-[#53515D] dark:text-[#D8D5DE]">Reader: Your latest message appears here</p><p className="mt-1 text-[9px] text-[#8A8792]">Active now · Just now</p></div>
        </div><p className="mt-2 text-center text-[10px] text-[#858590]">Only the top profile area gets the image.</p></div>
      </div>
      {error && <p role="alert" className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p>}
      <footer className="mt-5 flex justify-end gap-2 border-t border-[#EEEEF2] pt-4 dark:border-[#302D37]"><button type="button" onClick={onClose} disabled={saving || uploading} className="rounded-xl px-4 py-2 text-xs font-semibold text-[#696875] hover:bg-black/5 dark:hover:bg-white/5">Cancel</button><button type="button" disabled={saving || uploading} onClick={() => void save()} className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-pink-500 px-4 py-2 text-xs font-bold text-white disabled:opacity-60">{saving || uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{saving || uploading ? 'Saving…' : 'Save my card'}</button></footer>
      {cropFile && <ImageCropModal file={cropFile} kind="chat-card" onCancel={() => setCropFile(null)} onSave={async (croppedFile) => { setUploading(true); try { const backgroundUrl = await uploadFileToRedcoverStorage('profile_media', `${user.uid}_chat_card`, croppedFile); setStyle((prev) => ({ ...(prev || {}), backgroundUrl })); setCropFile(null); } catch (uploadError) { setError(uploadError instanceof Error ? uploadError.message : 'Could not upload that image.'); } finally { setUploading(false); } }} />}
    </section>
  </div>;
};
