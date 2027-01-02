import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Send,
  Smile,
  BookMarked,
  X,
  Sparkles,
  Paperclip,
  Image as ImageIcon,
  FileText,
  Video,
  Mic,
  Trash2,
  Loader2,
  Square,
  Shield,
} from 'lucide-react';
import { ChatMessageReply, Book, ChatMessageBookAttachment } from '../../models/types';
import { detectRedCodeInText, findBookByRedCode } from '../../services/firebase/redCodeService';
import { EmojiPickerTray } from './EmojiPickerTray';
import { ChatMediaEditorModal, EditedChatMediaResult } from './ChatMediaEditorModal';
import { formatReplyDisplay } from './chatMessageAttachments';

interface ChatComposerProps {
  compact?: boolean;
  maxWords?: number;
  chatId: string;
  onSendMessage: (
    text: string,
    options?: {
      replyTo?: ChatMessageReply;
      bookAttachment?: ChatMessageBookAttachment;
      redCode?: string;
      mentionUids?: string[];
    }
  ) => Promise<void>;
  replyingTo: ChatMessageReply | null;
  onCancelReply: () => void;
  onDropReply: (reply: ChatMessageReply) => void;
  allBooks: Book[];
  disabled?: boolean;
  disabledReason?: string;
  textScale?: number;
  themeAccent?: string;
  onTypingChange?: (isTyping: boolean) => void;
  mentionCandidates?: { uid: string; username: string; displayName: string }[];
  mentionToInsert?: { uid: string; username: string; token: number } | null;
}

interface PendingMediaAttachment {
  type: 'image' | 'video' | 'file';
  name: string;
  url: string;
  size: string;
}

interface VoiceDraft {
  blob: Blob;
  durationSeconds: number;
  url: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function limitWordCount(value: string, maxWords?: number): string {
  if (!maxWords) return value;
  const words = /\S+/g;
  let match: RegExpExecArray | null;
  let count = 0;
  while ((match = words.exec(value))) {
    count += 1;
    if (count > maxWords) return value.slice(0, match.index).trimEnd();
  }
  return value;
}

export const ChatComposer: React.FC<ChatComposerProps> = ({
  compact = false,
  maxWords,
  chatId,
  onSendMessage,
  replyingTo,
  onCancelReply,
  onDropReply,
  allBooks,
  disabled = false,
  disabledReason,
  textScale = 12,
  themeAccent,
  onTypingChange,
  mentionCandidates = [],
  mentionToInsert = null,
}) => {
  const [text, setText] = useState(() => {
    try {
      return localStorage.getItem(`rc_chat_draft_${encodeURIComponent(chatId)}`) || '';
    } catch {
      return '';
    }
  });
  const [sendError, setSendError] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showBookPicker, setShowBookPicker] = useState(false);
  const [attachedBook, setAttachedBook] = useState<Book | null>(null);
  const [bookSearch, setBookSearch] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isReplyDropTarget, setIsReplyDropTarget] = useState(false);
  const [mentionUids, setMentionUids] = useState<string[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);

  // Attachment states
  const [pendingMedia, setPendingMedia] = useState<PendingMediaAttachment | null>(null);
  const [pendingBundle, setPendingBundle] = useState<
    { file: File; kind: 'image' | 'video'; previewUrl: string }[]
  >([]);
  const [editorMedia, setEditorMedia] = useState<{ files: File[]; kind: 'image' | 'video' } | null>(null);
  const [sendModeChoice, setSendModeChoice] = useState<
    { files: File[]; kind: 'image' | 'video' } | null
  >(null);
  const [isUploadingMedia, setIsUploadingMedia] = useState(false);

  // Voice recording states
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voiceDraft, setVoiceDraft] = useState<VoiceDraft | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const isComposingRef = useRef(false);
  const lastMentionToken = useRef(0);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Audio recording refs
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const discardRecordingRef = useRef(false);
  const voiceDraftUrlRef = useRef<string | null>(null);

  useEffect(() => {
    const key = `rc_chat_draft_${encodeURIComponent(chatId)}`;
    try {
      if (text) localStorage.setItem(key, text);
      else localStorage.removeItem(key);
    } catch {
      // Draft persistence is best-effort when browser storage is unavailable.
    }
  }, [chatId, text]);

  useEffect(() => {
    if (!mentionToInsert || mentionToInsert.token === lastMentionToken.current) return;
    lastMentionToken.current = mentionToInsert.token;
    const token = `@${mentionToInsert.username}`;
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const exists = new RegExp(`(^|\\s)${escaped}(?=\\s|$)`, 'i').test(text);
    if (exists) {
      setMentionUids((uids) => uids.filter((uid) => uid !== mentionToInsert.uid));
      setText(text.replace(new RegExp(`(^|\\s)${escaped}\\s?`, 'i'), '$1').trimEnd());
    } else {
      setMentionUids((uids) => uids.includes(mentionToInsert.uid) ? uids : [...uids, mentionToInsert.uid]);
      setText(`${text.trimEnd()}${text.trim() ? ' ' : ''}${token} `);
    }
    textareaRef.current?.focus();
  }, [mentionToInsert, text]);

  // Auto-expand textarea on input
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 128)}px`;
    }
  }, [text]);

  // Focus input when replyingTo changes
  useEffect(() => {
    if (replyingTo && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [replyingTo]);

  // Clean up recording on unmount
  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      discardRecordingRef.current = true;
      if (mediaRecorderRef.current?.state !== 'inactive') {
        mediaRecorderRef.current?.stop();
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (voiceDraftUrlRef.current) URL.revokeObjectURL(voiceDraftUrlRef.current);
    };
  }, []);

  // Detect 6-digit RedCode typed into composer
  const detectedCode = detectRedCodeInText(text);
  const detectedBook = detectedCode ? findBookByRedCode(detectedCode, allBooks) : undefined;

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = limitWordCount(text, maxWords).trim();
    if (
      isSubmittingRef.current ||
      (!clean && !attachedBook && !pendingMedia && pendingBundle.length === 0) ||
      disabled ||
      isUploadingMedia
    ) {
      return;
    }

    isSubmittingRef.current = true;
    setIsSending(true);
    setSendError('');
    const currentText = clean;
    const currentAttachedBook = attachedBook;
    const currentPendingMedia = pendingMedia;
    const currentBundle = pendingBundle;
    const currentReplyingTo = replyingTo;
    const currentMentionUids = mentionUids;

    // Instantly reset composer UI for lightning-fast responsiveness
    setText('');
    setMentionUids([]);
    setMentionQuery(null);
    onTypingChange?.(false);
    setAttachedBook(null);
    setPendingMedia(null);
    setPendingBundle([]);
    setShowEmojiPicker(false);
    setShowBookPicker(false);
    setShowAttachMenu(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.focus();
    }

    try {
      let bookAttachment: ChatMessageBookAttachment | undefined = undefined;
      const targetBook = currentAttachedBook || detectedBook;

      if (targetBook) {
        bookAttachment = {
          id: targetBook.id,
          title: targetBook.title,
          author: targetBook.authorName,
          coverURL: targetBook.coverURL || '',
          description: targetBook.shortDescription || '',
          redCode: targetBook.redCode,
        };
      }

      // Format payload with media attachment token if present
      let messagePayload = currentText;
      if (currentBundle.length > 0) {
        const { uploadFileToRedcoverStorage } = await import('../../services/firebase/storageService');
        const uploadedItems: { kind: 'image' | 'video'; url: string; name: string }[] = [];
        for (const item of currentBundle) {
          const url = await uploadFileToRedcoverStorage('chat_attachments', 'chat_media', item.file);
          URL.revokeObjectURL(item.previewUrl);
          uploadedItems.push({ kind: item.kind, url, name: item.file.name.replace(/[\[\]|]/g, '') });
        }
        messagePayload = `[attachment:bundle:${JSON.stringify(uploadedItems)}] ${currentText}`.trim();
      } else if (currentPendingMedia) {
        if (currentPendingMedia.type === 'image') {
          messagePayload = `[attachment:image:${currentPendingMedia.name}|${currentPendingMedia.url}] ${currentText}`.trim();
        } else if (currentPendingMedia.type === 'video') {
          messagePayload = `[attachment:video:${currentPendingMedia.name}|${currentPendingMedia.url}|${currentPendingMedia.size}] ${currentText}`.trim();
        } else if (currentPendingMedia.type === 'file') {
          messagePayload = `[attachment:file:${currentPendingMedia.name}|${currentPendingMedia.url}|${currentPendingMedia.size}] ${currentText}`.trim();
        }
      }

      await onSendMessage(messagePayload, {
        replyTo: currentReplyingTo || undefined,
        bookAttachment,
        redCode: targetBook?.redCode,
        mentionUids: currentMentionUids,
      });
      if (currentReplyingTo) onCancelReply();
    } catch (err) {
      setText(currentText);
      setAttachedBook(currentAttachedBook);
      setPendingMedia(currentPendingMedia);
      setSendError(err instanceof Error ? err.message : 'Message could not be sent. Your draft is saved—try again.');
      onTypingChange?.(Boolean(currentText));
    } finally {
      isSubmittingRef.current = false;
      setIsSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || isComposingRef.current || e.keyCode === 229) {
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const MAX_BUNDLE_FILES = 8;

  // Image File(s) Picked -> Ask "Send with: Secure | Normal"
  const handleImageSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, MAX_BUNDLE_FILES);
    e.target.value = '';
    if (files.length === 0) return;
    if (files.some((f) => f.size > 12 * 1024 * 1024)) {
      setSendError('Each image must be under 12MB.');
      return;
    }
    setSendError('');
    setShowAttachMenu(false);
    if (pendingBundle.length > 0) {
      const additions = files
        .slice(0, Math.max(0, MAX_BUNDLE_FILES - pendingBundle.length))
        .map((file) => ({
          file,
          kind: 'image' as const,
          previewUrl: URL.createObjectURL(file),
        }));
      setPendingBundle((prev) => [...prev, ...additions].slice(0, MAX_BUNDLE_FILES));
      return;
    }
    setSendModeChoice({ files, kind: 'image' });
  };

  // Video File(s) Picked -> Ask "Send with: Secure | Normal"
  const handleVideoSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, MAX_BUNDLE_FILES);
    e.target.value = '';
    if (files.length === 0) return;
    if (files.some((f) => f.size > 40 * 1024 * 1024)) {
      setSendError('Each video must be under 40MB.');
      return;
    }
    setSendError('');
    setShowAttachMenu(false);
    if (pendingBundle.length > 0) {
      const additions = files
        .slice(0, Math.max(0, MAX_BUNDLE_FILES - pendingBundle.length))
        .map((file) => ({
          file,
          kind: 'video' as const,
          previewUrl: URL.createObjectURL(file),
        }));
      setPendingBundle((prev) => [...prev, ...additions].slice(0, MAX_BUNDLE_FILES));
      return;
    }
    setSendModeChoice({ files, kind: 'video' });
  };

  const handleChooseNormalMode = async () => {
    if (!sendModeChoice) return;
    const { files, kind } = sendModeChoice;
    setSendModeChoice(null);

    if (files.length === 1) {
      setIsUploadingMedia(true);
      try {
        const { uploadFileToRedcoverStorage } = await import('../../services/firebase/storageService');
        const finalUrl = await uploadFileToRedcoverStorage('chat_attachments', 'chat_media', files[0]);
        setPendingMedia({
          type: kind,
          name: files[0].name,
          url: finalUrl,
          size: formatBytes(files[0].size),
        });
        textareaRef.current?.focus();
      } catch (err) {
        setSendError(err instanceof Error ? err.message : 'Upload failed. Try again.');
      } finally {
        setIsUploadingMedia(false);
      }
      return;
    }

    const additions = files.slice(0, MAX_BUNDLE_FILES).map((file) => ({
      file,
      kind,
      previewUrl: URL.createObjectURL(file),
    }));
    setPendingBundle(additions);
    textareaRef.current?.focus();
  };

  const handleChooseSecureMode = () => {
    if (!sendModeChoice) return;
    const { files, kind } = sendModeChoice;
    setSendModeChoice(null);
    setEditorMedia({ files, kind });
  };

  const handleEditorConfirm = async (result: EditedChatMediaResult) => {
    setEditorMedia(null);
    setIsUploadingMedia(true);
    setSendError('');
    try {
      const { uploadFileToRedcoverStorage } = await import('../../services/firebase/storageService');
      const uploadedItems: Array<{ kind: 'image' | 'video'; url: string; name?: string; filterCss?: string }> = [];

      for (const item of result.items) {
        const finalUrl = await uploadFileToRedcoverStorage('chat_attachments', 'chat_media', item.file);
        const safeFilter = (item.filterCss || 'none').replace(/\|/g, ' ');
        uploadedItems.push({
          kind: item.kind,
          url: finalUrl,
          name: item.file.name,
          filterCss: safeFilter,
        });
      }

      const caption = result.captionText || '';

      if (result.viewLimit === 1 || result.viewLimit === 2) {
        if (uploadedItems.length === 1) {
          const single = uploadedItems[0];
          const payload = `[attachment:ephemeral:${single.kind}|${result.viewLimit}|${single.url}|${single.filterCss || 'none'}] ${caption}`.trim();
          await onSendMessage(payload, {
            replyTo: replyingTo || undefined,
          });
        } else {
          const compactItems = uploadedItems.map((it) => ({
            kind: it.kind,
            url: it.url,
            filterCss: it.filterCss || 'none',
          }));
          const payload = `[attachment:ephemeral_bundle:${result.viewLimit}|${JSON.stringify(compactItems)}] ${caption}`.trim();
          await onSendMessage(payload, {
            replyTo: replyingTo || undefined,
          });
        }
        if (replyingTo) onCancelReply();
      } else {
        if (uploadedItems.length === 1) {
          const single = uploadedItems[0];
          const singleFile = result.items[0].file;
          const payload =
            single.kind === 'image'
              ? `[attachment:image:${singleFile.name}|${single.url}] ${caption}`.trim()
              : `[attachment:video:${singleFile.name}|${single.url}|${formatBytes(singleFile.size)}|${single.filterCss || 'none'}] ${caption}`.trim();
          await onSendMessage(payload, {
            replyTo: replyingTo || undefined,
          });
        } else {
          const compactItems = uploadedItems.map((it) => ({
            kind: it.kind,
            url: it.url,
            name: it.name,
          }));
          const payload = `[attachment:bundle:${JSON.stringify(compactItems)}] ${caption}`.trim();
          await onSendMessage(payload, {
            replyTo: replyingTo || undefined,
          });
        }
        if (replyingTo) onCancelReply();
      }
      textareaRef.current?.focus();
    } catch (err) {
      console.error('Edited media upload error:', err);
      setSendError(err instanceof Error ? err.message : 'Media upload failed. Try again.');
    } finally {
      setIsUploadingMedia(false);
    }
  };

  // Document File Picked
  const handleDocumentSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 25 * 1024 * 1024) {
      setSendError('Document size must be under 25MB.');
      return;
    }

    setSendError('');
    setIsUploadingMedia(true);
    setShowAttachMenu(false);
    try {
      const { uploadFileToRedcoverStorage } = await import('../../services/firebase/storageService');
      const finalUrl = await uploadFileToRedcoverStorage('chat_attachments', 'chat_media', file);

      setPendingMedia({
        type: 'file',
        name: file.name,
        url: finalUrl,
        size: formatBytes(file.size),
      });
      textareaRef.current?.focus();
    } catch (err) {
      console.error('Document attach error:', err);
      setSendError(err instanceof Error ? err.message : 'File upload failed. Check your connection and try again.');
    } finally {
      setIsUploadingMedia(false);
    }
  };

  // Start Voice Recording
  const startRecording = async () => {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        alert('Microphone recording is not supported in this browser.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      let mimeType = 'audio/webm';
      if (typeof MediaRecorder !== 'undefined' && !MediaRecorder.isTypeSupported('audio/webm')) {
        if (MediaRecorder.isTypeSupported('audio/mp4')) mimeType = 'audio/mp4';
        else if (MediaRecorder.isTypeSupported('audio/ogg')) mimeType = 'audio/ogg';
        else mimeType = '';
      }

      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      discardRecordingRef.current = false;

      recorder.ondataavailable = (e) => {
        if (!discardRecordingRef.current && e.data && e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };

      recorder.start(100);
      setIsRecording(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      console.warn('Microphone permission or start error:', err);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      alert('Please grant microphone permission to record voice messages.');
    }
  };

  // Cancel Voice Recording
  const cancelRecording = () => {
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    discardRecordingRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    mediaRecorderRef.current = null;
    setIsRecording(false);
    setRecordingSeconds(0);
    audioChunksRef.current = [];
  };

  const discardVoiceDraft = () => {
    if (voiceDraftUrlRef.current) URL.revokeObjectURL(voiceDraftUrlRef.current);
    voiceDraftUrlRef.current = null;
    setVoiceDraft(null);
  };

  // Stop recording and keep a local preview until the user sends or discards it.
  const stopRecordingForPreview = async () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || isSending) return;
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);

    const durationSeconds = Math.max(recordingSeconds, 1);
    await new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          resolve();
        }
      } else {
        resolve();
      }
    });

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    mediaRecorderRef.current = null;
    setIsRecording(false);
    setRecordingSeconds(0);

    const audioBlob = new Blob(audioChunksRef.current, {
      type: recorder.mimeType || audioChunksRef.current[0]?.type || 'audio/webm',
    });
    audioChunksRef.current = [];

    if (audioBlob.size === 0) {
      alert('No audio was recorded. Please try again.');
      return;
    }

    discardVoiceDraft();
    const url = URL.createObjectURL(audioBlob);
    voiceDraftUrlRef.current = url;
    setVoiceDraft({ blob: audioBlob, durationSeconds, url });
  };

  const sendVoiceDraft = async () => {
    if (!voiceDraft || isSending) return;
    setIsSending(true);
    try {
      const { uploadFileToRedcoverStorage } = await import('../../services/firebase/storageService');
      const extension = voiceDraft.blob.type.includes('mp4')
        ? 'm4a'
        : voiceDraft.blob.type.includes('ogg')
          ? 'ogg'
          : 'webm';
      const audioFile = new File([voiceDraft.blob], `voice_${Date.now()}.${extension}`, {
        type: voiceDraft.blob.type || 'audio/webm',
      });
      const finalAudioUrl = await uploadFileToRedcoverStorage('chat_attachments', 'chat_voice', audioFile);
      if (!finalAudioUrl) throw new Error('Voice message upload returned no file URL.');

      await onSendMessage(
        `[attachment:voice:${finalAudioUrl}|${formatTimer(voiceDraft.durationSeconds)}]`,
        { replyTo: replyingTo || undefined }
      );
      discardVoiceDraft();
      if (replyingTo) onCancelReply();
    } catch (err) {
      console.error('Failed to send voice message:', err);
      alert(err instanceof Error ? err.message : 'Voice message upload failed. Check your connection and try again.');
    } finally {
      setIsSending(false);
    }
  };

  const filteredBooks = allBooks.filter((b) => {
    const q = bookSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      b.title.toLowerCase().includes(q) ||
      b.authorName.toLowerCase().includes(q) ||
      (b.redCode && b.redCode.includes(q))
    );
  });

  if (disabled) {
    return (
      <div className="p-3 bg-[#F4F4F6] dark:bg-[#121217] border-t border-[#E5E5EB] dark:border-[#22222A] text-center text-xs text-[#8E8E98]">
        {disabledReason || 'Messaging is currently restricted.'}
      </div>
    );
  }

  const hasContentToSend = Boolean(
    text.trim() || attachedBook || pendingMedia || pendingBundle.length > 0
  );
  const accentBg = themeAccent || 'linear-gradient(135deg, #EC4899 0%, #8B5CF6 55%, #3B82F6 100%)';

  return (
    <div
      className={`chat-composer shrink-0 z-20 w-full relative border-t bg-white/75 dark:bg-[#101018]/75 backdrop-blur-2xl ${compact ? 'pb-[max(0.2rem,env(safe-area-inset-bottom))]' : 'pb-[max(0.35rem,env(safe-area-inset-bottom))]'} ${isReplyDropTarget ? 'border-[#E43136] ring-2 ring-inset ring-[#E43136]/30' : 'border-white/40 dark:border-white/10'}`}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes('application/x-redcover-message-reply')) {
          event.preventDefault();
          setIsReplyDropTarget(true);
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsReplyDropTarget(false);
      }}
      onDrop={(event) => {
        const payload = event.dataTransfer.getData('application/x-redcover-message-reply');
        if (!payload) return;
        event.preventDefault();
        setIsReplyDropTarget(false);
        try { onDropReply(JSON.parse(payload) as ChatMessageReply); } catch { /* ignore malformed drag data */ }
      }}
    >
      {/* Frosted Theme Gradient Tint Overlay */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.13] dark:opacity-[0.18]"
        style={{ background: accentBg }}
      />
      {/* Hidden File Inputs */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleImageSelected}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        multiple
        className="hidden"
        onChange={handleVideoSelected}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.doc,.docx,.txt,.epub,.zip,.csv,.ppt,.pptx,.xls,.xlsx,*/*"
        className="hidden"
        onChange={handleDocumentSelected}
      />

      {/* Quoted Reply Banner */}
      {replyingTo && (() => {
        const replyDisplay = formatReplyDisplay(replyingTo);
        return (
          <div className={`shrink-0 flex items-center justify-between gap-2 ${compact ? 'px-3 py-1.5' : 'px-4 py-2'} bg-[#FFF4F5] dark:bg-[#1C1418] border-b border-[#E43136]/30`}>
            {replyDisplay.mediaUrl && (
              <div className="relative h-8 w-8 shrink-0 overflow-hidden rounded-lg bg-black/10 border border-black/10 dark:border-white/15">
                {replyDisplay.mediaType === 'video' ? (
                  <video src={replyDisplay.mediaUrl} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                ) : (
                  <img src={replyDisplay.mediaUrl} alt="" className="h-full w-full object-cover" />
                )}
              </div>
            )}
            <div className="text-xs truncate mr-2 flex-1 min-w-0">
              <span className="font-semibold text-[#E43136] mr-1.5 shrink-0">
                Replying to {replyingTo.senderName}:
              </span>
              <span className="text-[#6E6E77] dark:text-[#C5C5D0] truncate">
                {replyDisplay.text}
              </span>
            </div>
            <button
              onClick={onCancelReply}
              disabled={isSending}
              className="p-1 rounded-md text-[#8E8E98] hover:text-[#202020] dark:hover:text-white cursor-pointer shrink-0 ml-1"
              aria-label="Cancel reply"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })()}

      {sendError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 px-4 py-2 bg-red-50 dark:bg-red-950/20 text-red-700 dark:text-red-300 text-xs border-b border-red-100 dark:border-red-900/30"
        >
          <span>Message wasn’t sent. Your draft is saved. {sendError}</span>
          <button
            type="button"
            onClick={() => setSendError('')}
            className="shrink-0 underline underline-offset-2"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Explicit Attached Book Pill */}
      {attachedBook && (
        <div className="flex items-center justify-between px-4 py-1.5 bg-[#FFF3F4] dark:bg-[#E43136]/10 border-b border-[#E43136]/20">
          <div className="flex items-center gap-2 text-xs truncate">
            <BookMarked className="w-3.5 h-3.5 text-[#E43136]" />
            <span className="font-medium text-[#202020] dark:text-white truncate">
              Attaching: {attachedBook.title}
            </span>
            {attachedBook.redCode && (
              <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-[#E43136] text-white">
                {attachedBook.redCode}
              </span>
            )}
          </div>
          <button
            onClick={() => setAttachedBook(null)}
            disabled={isSending}
            className="p-1 text-[#E43136] hover:text-red-700 cursor-pointer"
            aria-label="Remove attached book"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Pending Media Bundle Strip */}
      {pendingBundle.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto px-4 py-2 bg-[#F6F7F9] dark:bg-[#1A1A24] border-b border-[#E5E5EB] dark:border-[#262632] no-scrollbar">
          {pendingBundle.map((item, idx) => (
            <div
              key={item.previewUrl}
              className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-black/10 dark:border-white/15 bg-black"
            >
              {item.kind === 'image' ? (
                <img src={item.previewUrl} alt="Bundle item" className="h-full w-full object-cover" />
              ) : (
                <video src={item.previewUrl} muted playsInline className="h-full w-full object-cover" />
              )}
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(item.previewUrl);
                  setPendingBundle((prev) => prev.filter((_, i) => i !== idx));
                }}
                className="absolute top-0.5 right-0.5 rounded-full bg-black/75 p-0.5 text-white cursor-pointer"
                aria-label="Remove item"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
          {pendingBundle.length < 8 && (
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#C7C7D1] dark:border-white/20 text-[#777780] dark:text-white/60 hover:border-[#EC4899] cursor-pointer text-[10px] font-semibold"
            >
              + Add
            </button>
          )}
        </div>
      )}

      {/* Pending Media Attachment Chip / Banner */}
      {pendingMedia && (
        <div className="flex items-center justify-between px-4 py-2 bg-[#F6F7F9] dark:bg-[#1A1A24] border-b border-[#E5E5EB] dark:border-[#262632]">
          <div className="flex items-center gap-2.5 truncate mr-2">
            {pendingMedia.type === 'image' ? (
              <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 border border-black/10 bg-black/5">
                <img
                  src={pendingMedia.url}
                  alt={pendingMedia.name}
                  className="w-full h-full object-cover"
                />
              </div>
            ) : pendingMedia.type === 'video' ? (
              <div className="w-12 h-10 rounded-lg overflow-hidden shrink-0 border border-black/10 bg-black">
                <video
                  src={pendingMedia.url}
                  muted
                  playsInline
                  className="w-full h-full object-cover"
                />
              </div>
            ) : (
              <div className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0 bg-[#E43136]/10 text-[#E43136]">
                <FileText className="w-5 h-5" />
              </div>
            )}
            <div className="truncate text-xs">
              <p className="font-medium text-[#202020] dark:text-white truncate">
                {pendingMedia.name}
              </p>
              <p className="text-[11px] text-[#8E8E98]">
                {pendingMedia.size} • Ready to send
              </p>
            </div>
          </div>
          <button
            onClick={() => setPendingMedia(null)}
            disabled={isSending}
            className="p-1 text-[#8E8E98] hover:text-[#202020] dark:hover:text-white cursor-pointer"
            title="Remove attachment"
            aria-label="Remove attachment"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Loading Upload Indicator */}
      {isUploadingMedia && (
        <div className="flex items-center gap-2 px-4 py-2 bg-sky-50 dark:bg-sky-950/20 text-sky-700 dark:text-sky-300 text-xs border-b border-sky-100 dark:border-sky-900/30">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500" />
          <span>Processing attachment...</span>
        </div>
      )}

      {/* Auto-detected RedCode Notice */}
      {detectedBook && !attachedBook && (
        <div className="px-4 py-1 bg-amber-50 dark:bg-amber-950/20 text-amber-700 dark:text-amber-400 text-[11px] flex items-center justify-between border-b border-amber-200 dark:border-amber-900/30">
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3 h-3 text-amber-500" />
            <span>
              RedCode <strong>{detectedCode}</strong> recognized: <em>"{detectedBook.title}"</em>
            </span>
          </div>
          <span className="text-[10px] text-amber-600 dark:text-amber-500">
            Rich card will be shared
          </span>
        </div>
      )}

      {/* Professional Tabbed Emoji Picker Popover */}
      {showEmojiPicker && (
        <div className="absolute bottom-full left-3 mb-2 z-40">
          <EmojiPickerTray
            onSelectEmoji={(emoji) => {
              setText((prev) => limitWordCount(prev + emoji, maxWords));
              textareaRef.current?.focus();
            }}
            onClose={() => setShowEmojiPicker(false)}
            title="Pick an Emoji"
          />
        </div>
      )}

      {/* Attachment Menu Popover */}
      {showAttachMenu && (
        <div className="absolute bottom-full left-12 mb-2 w-48 rounded-2xl bg-white dark:bg-[#1E1E28] shadow-2xl border border-[#DDDDE3] dark:border-[#2E2E3C] py-1.5 z-40 animate-in fade-in duration-150">
          <button
            type="button"
            disabled={isSending}
            onClick={() => {
              setShowAttachMenu(false);
              imageInputRef.current?.click();
            }}
            className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-[#202020] dark:text-white hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer text-left font-medium"
          >
            <div className="w-7 h-7 rounded-full bg-blue-50 dark:bg-blue-900/30 text-blue-500 flex items-center justify-center">
              <ImageIcon className="w-4 h-4" />
            </div>
            <span>Photo / Image</span>
          </button>

          <button
            type="button"
            disabled={isSending}
            onClick={() => {
              setShowAttachMenu(false);
              videoInputRef.current?.click();
            }}
            className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-[#202020] dark:text-white hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer text-left font-medium"
          >
            <div className="w-7 h-7 rounded-full bg-pink-50 dark:bg-pink-900/30 text-pink-500 flex items-center justify-center">
              <Video className="w-4 h-4" />
            </div>
            <span>Video</span>
          </button>

          <button
            type="button"
            disabled={isSending}
            onClick={() => {
              setShowAttachMenu(false);
              fileInputRef.current?.click();
            }}
            className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-[#202020] dark:text-white hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer text-left font-medium"
          >
            <div className="w-7 h-7 rounded-full bg-purple-50 dark:bg-purple-900/30 text-purple-500 flex items-center justify-center">
              <FileText className="w-4 h-4" />
            </div>
            <span>Document</span>
          </button>

          <button
            type="button"
            disabled={isSending}
            onClick={() => {
              setShowAttachMenu(false);
              setShowBookPicker(true);
            }}
            className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-[#202020] dark:text-white hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer text-left font-medium border-t border-[#E5E5EB] dark:border-[#2A2A36] mt-1 pt-2"
          >
            <div className="w-7 h-7 rounded-full bg-rose-50 dark:bg-rose-900/30 text-[#E43136] flex items-center justify-center">
              <BookMarked className="w-4 h-4" />
            </div>
            <span>Book / RedCode</span>
          </button>
        </div>
      )}

      {/* Book Picker Popover */}
      {showBookPicker && (
        <div className="absolute bottom-full left-12 mb-2 w-80 max-h-72 rounded-2xl bg-white dark:bg-[#1E1E28] shadow-2xl border border-[#DDDDE3] dark:border-[#2E2E3C] overflow-hidden flex flex-col z-40">
          <div className="p-2.5 border-b border-[#E5E5EB] dark:border-[#2A2A36] flex items-center justify-between">
            <input
              type="text"
              value={bookSearch}
              onChange={(e) => setBookSearch(e.target.value)}
              placeholder="Search book title, author, or RedCode..."
              className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-[#F4F4F6] dark:bg-[#161620] outline-none text-[#202020] dark:text-[#F4F4F6]"
              autoFocus
            />
            <button
              onClick={() => setShowBookPicker(false)}
              className="ml-2 p-1 text-[#8E8E98] hover:text-[#202020] dark:hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="p-1 overflow-y-auto space-y-1 flex-1">
            {filteredBooks.slice(0, 15).map((b) => (
              <div
                key={b.id}
                onClick={() => {
                  setAttachedBook(b);
                  setShowBookPicker(false);
                }}
                className="flex items-center justify-between p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer text-xs"
              >
                <div className="truncate mr-2">
                  <div className="font-semibold text-[#202020] dark:text-white truncate">
                    {b.title}
                  </div>
                  <div className="text-[11px] text-[#6E6E77] dark:text-[#9E9EA8] truncate">
                    {b.authorName}
                  </div>
                </div>
                {b.redCode && (
                  <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-[#E43136] text-white">
                    {b.redCode}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Composer Bar */}
      {isRecording ? (
        /* Active Voice Recording Bar (WhatsApp / Telegram style) */
        <div className="p-2 sm:p-3 flex items-center justify-between gap-3 bg-red-50/50 dark:bg-red-950/20">
          <div className="flex items-center gap-3">
            <span className="relative flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-[#E43136]"></span>
            </span>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-[#E43136]">Recording Voice:</span>
              <span className="font-mono text-xs font-bold text-[#202020] dark:text-white">
                {formatTimer(recordingSeconds)}
              </span>
            </div>
            {/* Animated Waveform Bars */}
            <div className="hidden sm:flex items-center gap-0.5 h-4 ml-2">
              <span className="w-0.5 h-2 bg-[#E43136] animate-pulse"></span>
              <span className="w-0.5 h-4 bg-[#E43136] animate-bounce"></span>
              <span className="w-0.5 h-3 bg-[#E43136] animate-pulse"></span>
              <span className="w-0.5 h-4 bg-[#E43136] animate-bounce"></span>
              <span className="w-0.5 h-2 bg-[#E43136] animate-pulse"></span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={cancelRecording}
              className="p-2 rounded-full text-[#6E6E77] hover:text-red-600 hover:bg-red-100 dark:hover:bg-red-900/30 transition-colors cursor-pointer"
              title="Cancel recording"
            >
              <Trash2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={stopRecordingForPreview}
              className="px-3.5 py-1.5 rounded-full bg-[#E43136] text-white hover:bg-[#D92D32] transition-colors flex items-center gap-1.5 text-xs font-semibold shadow-xs cursor-pointer"
              title="Stop and preview recording"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>Stop &amp; preview</span>
            </button>
          </div>
        </div>
      ) : voiceDraft ? (
        <div className="p-2 sm:p-3 flex items-center gap-2 sm:gap-3 bg-[#F4F4F6] dark:bg-[#181820]">
          <button
            type="button"
            onClick={discardVoiceDraft}
            disabled={isSending}
            className="p-2 rounded-full text-[#6E6E77] hover:text-red-600 hover:bg-red-100 dark:hover:bg-red-900/30 transition-colors cursor-pointer disabled:opacity-40"
            title="Discard recording"
            aria-label="Discard recording"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="flex-1 min-w-0 flex items-center gap-2">
            <span className="shrink-0 text-[11px] font-semibold text-[#6E6E77] dark:text-[#B5B5BF]">
              Preview · {formatTimer(voiceDraft.durationSeconds)}
            </span>
            <audio
              controls
              preload="metadata"
              src={voiceDraft.url}
              className="h-9 min-w-0 flex-1"
              aria-label="Listen to voice recording"
            />
          </div>
          <button
            type="button"
            onClick={sendVoiceDraft}
            disabled={isSending}
            className="min-h-[36px] min-w-[36px] sm:min-h-[44px] sm:min-w-[44px] w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#E43136] text-white hover:bg-[#D92D32] transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-xs cursor-pointer shrink-0 flex items-center justify-center active:scale-95"
            title="Send voice note"
            aria-label="Send voice note"
          >
            {isSending ? (
              <Loader2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            )}
          </button>
        </div>
      ) : (
        /* Normal Message Input Bar - compact Instagram-style layout */
        <form onSubmit={handleSend} className={`relative flex items-end ${compact ? 'gap-1 p-1' : 'gap-1 px-2 py-1.5 sm:gap-1.5 sm:px-2.5 sm:py-2'}`}>
          {/* Emoji Tray Button */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setShowEmojiPicker(!showEmojiPicker);
              setShowAttachMenu(false);
              setShowBookPicker(false);
            }}
            className={`h-7 w-7 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
              showEmojiPicker
                ? 'bg-[#FFF3F4] text-[#E43136] dark:bg-[#E43136]/15'
                : 'text-[#6E6E77] dark:text-[#9E9EA8] hover:text-[#202020] dark:hover:text-white hover:bg-[#F1F1F4] dark:hover:bg-[#1C1C24]'
            }`}
            title="Emoji Picker"
            aria-label="Emoji Picker"
          >
            <Smile className="w-3.5 h-3.5" />
          </button>

          {/* Attachment Menu Button (hidden while typing/focused so input bar expands wide) */}
          {!(isInputFocused || text.trim().length > 0) && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setShowAttachMenu(!showAttachMenu);
                setShowEmojiPicker(false);
                setShowBookPicker(false);
              }}
              className={`h-7 w-7 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                showAttachMenu
                  ? 'bg-[#FFF3F4] text-[#E43136] dark:bg-[#E43136]/15'
                  : 'text-[#6E6E77] dark:text-[#9E9EA8] hover:text-[#E43136] hover:bg-[#F1F1F4] dark:hover:bg-[#1C1C24]'
              }`}
              title="Attach Media or File"
              aria-label="Attach Media or File"
            >
              <Paperclip className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Book / RedCode Quick Button (hidden while typing/focused) */}
          {!(isInputFocused || text.trim().length > 0) && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setShowBookPicker(!showBookPicker);
                setShowEmojiPicker(false);
                setShowAttachMenu(false);
              }}
              className="h-7 w-7 rounded-full text-[#6E6E77] dark:text-[#9E9EA8] hover:text-[#E43136] hover:bg-[#F1F1F4] dark:hover:bg-[#1C1C24] transition-colors cursor-pointer hidden sm:flex items-center justify-center shrink-0"
              title="Attach Book / RedCode"
              aria-label="Attach Book / RedCode"
            >
              <BookMarked className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Auto-expanding Multiline Textarea Input (kept enabled while sending so mobile keyboard stays open) */}
          <div className="relative flex-1 min-w-0 flex items-center min-h-[34px] rounded-2xl px-3 py-0.5 bg-white/80 dark:bg-black/35 backdrop-blur-md border border-black/10 dark:border-white/15 focus-within:border-[#E43136] focus-within:ring-1 focus-within:ring-[#E43136]/30 transition-all">
            <textarea
              ref={textareaRef}
              rows={1}
              value={text}
              inputMode="text"
              autoCapitalize="sentences"
              autoCorrect="on"
              spellCheck={true}
              onFocus={() => setIsInputFocused(true)}
              onBlur={() => setIsInputFocused(false)}
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={(e) => {
                isComposingRef.current = false;
                const nextText = limitWordCount(e.currentTarget.value, maxWords);
                setText(nextText);
                const cursor = e.currentTarget.selectionStart;
                const beforeCursor = nextText.slice(0, cursor);
                const trigger = beforeCursor.match(/(?:^|\s)@([\w.]*)$/);
                setMentionQuery(trigger ? trigger[1] : null);
                onTypingChange?.(Boolean(nextText.trim()));
              }}
              onChange={(e) => {
                const rawValue = e.target.value;
                const nextText = isComposingRef.current ? rawValue : limitWordCount(rawValue, maxWords);
                setText(nextText);
                const cursor = e.target.selectionStart;
                const beforeCursor = nextText.slice(0, cursor);
                const trigger = beforeCursor.match(/(?:^|\s)@([\w.]*)$/);
                setMentionQuery(trigger ? trigger[1] : null);
                onTypingChange?.(Boolean(nextText.trim()));
              }}
              onKeyDown={handleKeyDown}
              style={{ fontSize: `${textScale}px` }}
              placeholder={compact ? 'Message the room…' : 'Message or RedCode...'}
              maxLength={maxWords ? 20000 : 2000}
              className="w-full bg-transparent text-[#202020] dark:text-[#F4F4F6] outline-none resize-none leading-snug max-h-28 placeholder:text-[#9E9EA8] overflow-y-auto no-scrollbar py-1"
            />
          </div>

          {mentionQuery !== null && mentionCandidates.length > 0 && <div className="absolute bottom-full left-12 z-50 mb-2 max-h-56 w-[min(20rem,calc(100vw-5rem))] overflow-y-auto rounded-xl border border-[#DDDDE3] bg-white p-1.5 shadow-xl dark:border-[#363640] dark:bg-[#1B1B22]">
            {mentionCandidates.filter((person) => person.username.toLowerCase().includes(mentionQuery.toLowerCase()) || person.displayName.toLowerCase().includes(mentionQuery.toLowerCase())).slice(0, 8).map((person) => <button key={person.uid} type="button" className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[#F4F4F6] dark:hover:bg-[#292930]" onClick={() => {
              const input = textareaRef.current;
              if (!input) return;
              const start = input.selectionStart;
              const before = text.slice(0, start).replace(/(?:^|\s)@[\w.]*$/, (match) => `${match.startsWith(' ') ? ' ' : ''}`);
              const after = text.slice(start);
              const insert = `@${person.username} `;
              const next = limitWordCount(`${before}${insert}${after}`, maxWords);
              setText(next);
              setMentionUids((prev) => prev.includes(person.uid) ? prev : [...prev, person.uid]);
              setMentionQuery(null);
              requestAnimationFrame(() => { input.focus(); input.setSelectionRange(before.length + insert.length, before.length + insert.length); });
            }}><span className="grid h-7 w-7 place-items-center rounded-full bg-[#E43136]/10 font-bold text-[#E43136]">{Array.from(person.displayName)[0]?.toUpperCase() || '?'}</span><span className="min-w-0"><span className="block truncate font-semibold">{person.displayName}</span><span className="block truncate text-[10px] text-[#858590]">@{person.username}</span></span></button>)}
          </div>}

          {/* Right Action: Send OR Mic (Voice Recording) */}
          {hasContentToSend || isSending ? (
            <button
              type="submit"
              disabled={isSending || isUploadingMedia}
              onMouseDown={(e) => e.preventDefault()}
              onTouchStart={(e) => e.preventDefault()}
              style={{ background: accentBg }}
              className="h-7 w-7 relative rounded-full text-white hover:opacity-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed shadow-sm cursor-pointer shrink-0 flex items-center justify-center active:scale-95"
              title={isSending ? 'Sending message' : 'Send message'}
              aria-label={isSending ? 'Sending message' : 'Send message'}
            >
              {isSending ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
            </button>
          ) : (
            <button
              type="button"
              disabled={isSending}
              onClick={startRecording}
              className="h-7 w-7 rounded-full bg-[#F4F4F6] dark:bg-[#1C1C24] text-[#6E6E77] dark:text-[#9E9EA8] hover:text-[#E43136] hover:bg-[#FFF3F4] dark:hover:bg-[#E43136]/15 transition-all shadow-xs cursor-pointer shrink-0 flex items-center justify-center active:scale-95"
              title="Record voice note"
              aria-label="Record voice note"
            >
              <Mic className="w-3.5 h-3.5" />
            </button>
          )}
        </form>
      )}

      {sendModeChoice &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[105] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
            <div className="w-full max-w-xs rounded-2xl border border-white/15 bg-[#14141C] p-5 text-white shadow-2xl space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold">
                  Send with ({sendModeChoice.files.length}{' '}
                  {sendModeChoice.files.length === 1 ? sendModeChoice.kind : 'files'})
                </h3>
                <button
                  type="button"
                  onClick={() => setSendModeChoice(null)}
                  className="rounded-lg p-1 text-white/60 hover:bg-white/10 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleChooseNormalMode()}
                  className="flex flex-col items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 p-3.5 text-center hover:border-white/40 hover:bg-white/10 cursor-pointer"
                >
                  <ImageIcon className="h-5 w-5 text-sky-400" />
                  <span className="text-xs font-bold">Normal</span>
                  <span className="text-[10px] text-white/60">Zoom &amp; Download</span>
                </button>
                <button
                  type="button"
                  onClick={handleChooseSecureMode}
                  className="flex flex-col items-center gap-1.5 rounded-xl border border-[#EC4899]/50 bg-[#EC4899]/10 p-3.5 text-center hover:bg-[#EC4899]/20 cursor-pointer"
                >
                  <Shield className="h-5 w-5 text-[#EC4899]" />
                  <span className="text-xs font-bold">Secure</span>
                  <span className="text-[10px] text-white/60">Editor · 1x / 2x</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {editorMedia && (
        <ChatMediaEditorModal
          files={editorMedia.files}
          kind={editorMedia.kind}
          onCancel={() => setEditorMedia(null)}
          onConfirm={handleEditorConfirm}
        />
      )}
    </div>
  );
};
