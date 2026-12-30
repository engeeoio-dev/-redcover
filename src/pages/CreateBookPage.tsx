/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import {
  BookOpen,
  FileText,
  Upload,
  Plus,
  Trash2,
  Save,
  Send,
  AlertCircle,
  CheckCircle2,
  Image as ImageIcon,
  Eye,
  Edit3,
  Sparkles,
  Users,
  Globe,
  Search,
  Copy,
  Download,
  X,
  Headphones,
  Heart,
  Bookmark,
  History,
  Calendar,
  Star,
  Shield,
  Layers,
} from 'lucide-react';
import { useRedcover } from '../contexts/RedcoverContext';
import { Book, BookAgeRating, BookContentType, BookFormat, BookReadingMode, REDCOVER_CATEGORIES } from '../models/types';
import { uploadFileToRedcoverStorage } from '../services/firebase/storageService';
import { extractPdfTextAndCoverFromFile } from '../services/pdf/pdfExtractor';
import { ImageCropModal } from '../components/common/ImageCropModal';
import { BookCover, BookCard, EmptyState, UserAvatar } from '../components/common/UIPrimitives';
import { getStudioHref, STUDIO_ORIGIN } from '../config/studio';
import { collapseGraphicNovelSeries, getGraphicNovelSeriesKey, getGraphicNovelSeriesPath } from '../utils/graphicNovelSeries';
import { db, defaultDb } from '../services/firebase/firebaseConfig';
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';

type DashboardTab = 'all' | 'drafts' | 'published' | 'new' | 'upload';
type BooksTabSection = 'my_books' | 'liked' | 'saved' | 'history';

const STUDIO_CATEGORIES = REDCOVER_CATEGORIES.filter((c) => c !== 'All');

interface CreateBookPageProps {
  initialTab?: DashboardTab;
  embedded?: boolean;
  prefillPdf?: { file: File; title?: string; description?: string } | null;
  onPrefillPdfConsumed?: () => void;
}

export const CreateBookPage: React.FC<CreateBookPageProps> = ({
  initialTab = 'all',
  embedded = false,
  prefillPdf = null,
  onPrefillPdfConsumed,
}) => {
  const uploadFirst = initialTab === 'upload';
  const [searchParams, setSearchParams] = useSearchParams();
  const editBookIdFromUrl = searchParams.get('edit') || undefined;
  const navigate = useNavigate();
  const {
    firebaseUser,
    currentUser,
    books,
    likedBooks,
    savedBooks,
    readingProgress,
    publishOrSaveBook,
    deleteBook,
    toggleSaveBook,
    toggleLikeBook,
    addToast,
    theme,
  } = useRedcover();

  // If NOT embedded (meaning main app Books tab at /create), render the streamlined Books Tab view
  const [booksSectionTab, setBooksSectionTab] = useState<BooksTabSection>('my_books');
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [editDescription, setEditDescription] = useState('');
  const [editCoverURL, setEditCoverURL] = useState('');
  const [editCategory, setEditCategory] = useState<string>(STUDIO_CATEGORIES[0] || 'Fiction');
  const [editAgeRating, setEditAgeRating] = useState<BookAgeRating>('all');
  const [uploadingEditCover, setUploadingEditCover] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editCoverCropFile, setEditCoverCropFile] = useState<File | null>(null);

  // Studio Creator Form State (when embedded === true)
  type StudioDraftChapter = { chapterNumber: number; title: string; content: string };
  type StudioBookViewType = 'comic' | 'audio' | 'text' | 'original';
  interface StudioDraftPayload {
    title: string;
    description: string;
    category: string;
    ageRating: BookAgeRating;
    contentType: BookContentType;
    bookViewType?: StudioBookViewType;
    seriesId?: string;
    seriesTitle?: string;
    seriesCoverURL?: string;
    episodeNumber?: number;
    coverURL: string;
    fileURL: string;
    fileName: string;
    chapters: StudioDraftChapter[];
    savedAt: string;
  }

  const studioDraftOwnerId = firebaseUser?.uid || currentUser?.uid || 'anon';
  const studioDraftStorageKey = `rc_studio_draft_v1_${studioDraftOwnerId}_${uploadFirst ? 'upload' : 'new'}`;

  const [studioTitle, setStudioTitle] = useState(prefillPdf?.title || '');
  const [studioDescription, setStudioDescription] = useState(prefillPdf?.description || '');
  const [studioCategory, setStudioCategory] = useState<string>(STUDIO_CATEGORIES[0] || 'Fiction');
  const [studioAgeRating, setStudioAgeRating] = useState<BookAgeRating>('all');
  const [studioCoverURL, setStudioCoverURL] = useState('');
  const [studioFileURL, setStudioFileURL] = useState('');
  const [studioFileName, setStudioFileName] = useState('');
  const [studioChapters, setStudioChapters] = useState<StudioDraftChapter[]>([]);
  const [studioContentType, setStudioContentType] = useState<BookContentType>('standard');
  const [studioBookViewType, setStudioBookViewType] = useState<StudioBookViewType>(uploadFirst ? 'original' : 'text');
  const [studioSeriesId, setStudioSeriesId] = useState('');
  const [studioSeriesTitle, setStudioSeriesTitle] = useState('');
  const [studioSeriesCoverURL, setStudioSeriesCoverURL] = useState('');
  const [studioEpisodeNumber, setStudioEpisodeNumber] = useState(1);
  const [uploadingStudioCover, setUploadingStudioCover] = useState(false);
  const [uploadingSeriesPoster, setUploadingSeriesPoster] = useState(false);
  const [seriesPosterCropFile, setSeriesPosterCropFile] = useState<File | null>(null);
  const [uploadingStudioPdf, setUploadingStudioPdf] = useState(false);
  const [studioCoverCropFile, setStudioCoverCropFile] = useState<File | null>(null);
  const [extractingPdf, setExtractingPdf] = useState(false);
  const [publishingStudio, setPublishingStudio] = useState(false);
  const [studioProgressPct, setStudioProgressPct] = useState(0);
  const [studioProgressStage, setStudioProgressStage] = useState('');
  const [studioUploadError, setStudioUploadError] = useState('');
  const [studioIsDragging, setStudioIsDragging] = useState(false);
  const [draftRestoredAt, setDraftRestoredAt] = useState<string | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const lastHydratedKeyRef = useRef<string | null>(null);
  const studioPdfInputRef = useRef<HTMLInputElement | null>(null);

  const clearStudioDraft = () => {
    try {
      localStorage.removeItem(studioDraftStorageKey);
    } catch {}
    setDraftRestoredAt(null);
    setDraftSavedAt(null);
  };

  const resetStudioForm = () => {
    setStudioTitle('');
    setStudioDescription('');
    setStudioCategory(STUDIO_CATEGORIES[0] || 'Fiction');
    setStudioAgeRating('all');
    setStudioCoverURL('');
    setStudioFileURL('');
    setStudioFileName('');
    setStudioChapters([]);
    setStudioContentType('standard');
    setStudioBookViewType(uploadFirst ? 'original' : 'text');
    setStudioSeriesId('');
    setStudioSeriesTitle('');
    setStudioSeriesCoverURL('');
    setStudioEpisodeNumber(1);
    setStudioProgressPct(0);
    setStudioProgressStage('');
    setStudioUploadError('');
    if (studioPdfInputRef.current) studioPdfInputRef.current.value = '';
    clearStudioDraft();
  };

  // Load existing book/draft when opened via ?edit=<bookId> in Redcover Studio
  const loadedEditIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!embedded || !editBookIdFromUrl || loadedEditIdRef.current === editBookIdFromUrl) return;
    const existing = books.find((b) => b.id === editBookIdFromUrl);
    if (!existing) return;
    loadedEditIdRef.current = editBookIdFromUrl;
    lastHydratedKeyRef.current = studioDraftStorageKey;
    setStudioTitle(existing.title || '');
    setStudioDescription(existing.description || existing.shortDescription || '');
    setStudioCategory(existing.category || STUDIO_CATEGORIES[0] || 'Fiction');
    setStudioAgeRating((existing.ageRating === ('13+' as BookAgeRating) ? '12+' : existing.ageRating) || 'all');
    setStudioContentType(existing.contentType || 'standard');
    if (existing.contentType === 'graphic_novel') {
      setStudioBookViewType('comic');
      setStudioSeriesId(existing.seriesId || '');
      setStudioSeriesTitle(existing.seriesTitle || existing.title || '');
      setStudioSeriesCoverURL(existing.seriesCoverURL || '');
      setStudioEpisodeNumber(existing.episodeNumber || 1);
    } else if (existing.availableModes?.length === 1) {
      const only = existing.availableModes[0];
      setStudioBookViewType(only === 'audio' ? 'audio' : only === 'text' ? 'text' : 'original');
    } else {
      setStudioBookViewType(existing.format === 'pdf' ? 'original' : 'text');
    }
    setStudioCoverURL(existing.coverURL || '');
    setStudioFileURL(existing.fileURL || '');
    setStudioFileName(existing.fileURL ? `${existing.title || 'Manuscript'}.pdf` : '');
  }, [embedded, editBookIdFromUrl, books, studioDraftStorageKey]);

  // Restore saved Studio draft automatically after refresh or crash (re-runs when user UID resolves)
  useEffect(() => {
    if (!embedded || editBookIdFromUrl || lastHydratedKeyRef.current === studioDraftStorageKey) return;
    lastHydratedKeyRef.current = studioDraftStorageKey;
    if (prefillPdf?.file) return;
    try {
      const raw = localStorage.getItem(studioDraftStorageKey);
      if (!raw) return;
      const saved = JSON.parse(raw) as Partial<StudioDraftPayload>;
      const hasContent = Boolean(
        saved.title?.trim() ||
        saved.description?.trim() ||
        saved.coverURL ||
        saved.fileURL ||
        (Array.isArray(saved.chapters) && saved.chapters.length > 0)
      );
      if (!hasContent) return;
      if (typeof saved.title === 'string') setStudioTitle(saved.title);
      if (typeof saved.description === 'string') setStudioDescription(saved.description);
      if (typeof saved.category === 'string' && saved.category) setStudioCategory(saved.category);
      if (saved.ageRating) setStudioAgeRating(saved.ageRating === ('13+' as BookAgeRating) ? '12+' : saved.ageRating);
      if (saved.contentType) setStudioContentType(saved.contentType);
      if (saved.bookViewType) setStudioBookViewType(saved.bookViewType);
      if (typeof saved.seriesId === 'string') setStudioSeriesId(saved.seriesId);
      if (typeof saved.seriesTitle === 'string') setStudioSeriesTitle(saved.seriesTitle);
      if (typeof saved.seriesCoverURL === 'string') setStudioSeriesCoverURL(saved.seriesCoverURL);
      if (typeof saved.episodeNumber === 'number' && saved.episodeNumber >= 1) setStudioEpisodeNumber(saved.episodeNumber);
      if (typeof saved.coverURL === 'string') setStudioCoverURL(saved.coverURL);
      if (typeof saved.fileURL === 'string') setStudioFileURL(saved.fileURL);
      if (typeof saved.fileName === 'string') setStudioFileName(saved.fileName);
      if (Array.isArray(saved.chapters)) setStudioChapters(saved.chapters);
      if (typeof saved.savedAt === 'string') {
        setDraftRestoredAt(saved.savedAt);
        setDraftSavedAt(saved.savedAt);
      }
    } catch {
      // Ignore corrupt local draft
    }
  }, [embedded, editBookIdFromUrl, prefillPdf?.file, studioDraftStorageKey]);

  // Persist Studio draft continuously to localStorage so crashes/refreshes never lose work
  useEffect(() => {
    if (!embedded || editBookIdFromUrl || lastHydratedKeyRef.current !== studioDraftStorageKey) return;
    const hasContent = Boolean(
      studioTitle.trim() ||
      studioDescription.trim() ||
      studioCoverURL ||
      studioFileURL ||
      studioChapters.length > 0
    );
    if (!hasContent) return;
    const timer = window.setTimeout(() => {
      const nowIso = new Date().toISOString();
      const payload: StudioDraftPayload = {
        title: studioTitle,
        description: studioDescription,
        category: studioCategory,
        ageRating: studioAgeRating,
        contentType: studioContentType,
        bookViewType: studioBookViewType,
        seriesId: studioSeriesId,
        seriesTitle: studioSeriesTitle,
        seriesCoverURL: studioSeriesCoverURL,
        episodeNumber: studioEpisodeNumber,
        coverURL: studioCoverURL,
        fileURL: studioFileURL,
        fileName: studioFileName,
        chapters: studioChapters.slice(0, 80),
        savedAt: nowIso,
      };
      try {
        localStorage.setItem(studioDraftStorageKey, JSON.stringify(payload));
        setDraftSavedAt(nowIso);
      } catch {
        // If extracted chapters exceed localStorage quota, keep metadata + URLs safely
        try {
          localStorage.setItem(
            studioDraftStorageKey,
            JSON.stringify({ ...payload, chapters: [] })
          );
          setDraftSavedAt(nowIso);
        } catch {}
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [
    embedded,
    studioTitle,
    studioDescription,
    studioCategory,
    studioAgeRating,
    studioContentType,
    studioBookViewType,
    studioSeriesId,
    studioSeriesTitle,
    studioSeriesCoverURL,
    studioEpisodeNumber,
    studioCoverURL,
    studioFileURL,
    studioFileName,
    studioChapters,
    studioDraftStorageKey,
  ]);

  // Warn before accidental tab close while uploading/processing
  useEffect(() => {
    if (!embedded || (!uploadingStudioPdf && !extractingPdf && !publishingStudio)) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [embedded, uploadingStudioPdf, extractingPdf, publishingStudio]);

  useEffect(() => {
    if (prefillPdf?.file) {
      void handleStudioPdfFile(prefillPdf.file);
      if (prefillPdf.title) setStudioTitle(prefillPdf.title);
      if (prefillPdf.description) setStudioDescription(prefillPdf.description);
      onPrefillPdfConsumed?.();
    }
  }, [prefillPdf]);

  const handleStudioPdfFile = async (file: File) => {
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (!isPdf) {
      setStudioUploadError('Please select a valid .pdf file.');
      addToast('Please select a valid .pdf file.', 'error');
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setStudioUploadError('PDF file size must be under 25MB.');
      addToast('PDF file size must be under 25MB', 'error');
      return;
    }

    const fallbackTitle = file.name
      .replace(/\.pdf$/i, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    setStudioUploadError('');
    setStudioFileName(file.name);
    if (!studioTitle.trim() && fallbackTitle) {
      setStudioTitle(fallbackTitle);
    }

    setUploadingStudioPdf(true);
    setStudioProgressPct(5);
    setStudioProgressStage('Uploading PDF manuscript...');

    try {
      // 1. Upload the original PDF with live progress % & automatic retry
      const pdfUrl = await uploadFileToRedcoverStorage(
        'book_pdfs',
        currentUser?.uid || 'anon',
        file,
        (pct) => {
          setStudioProgressPct(Math.max(5, Math.min(55, Math.round(pct * 0.55))));
          setStudioProgressStage(`Uploading PDF manuscript... ${pct}%`);
        }
      );
      setStudioFileURL(pdfUrl);

      // Save PDF URL right away so even a crash during extraction keeps the uploaded file!
      const nowIso = new Date().toISOString();
      try {
        localStorage.setItem(
          studioDraftStorageKey,
          JSON.stringify({
            title: studioTitle.trim() || fallbackTitle,
            description: studioDescription,
            category: studioCategory,
            ageRating: studioAgeRating,
            contentType: studioContentType,
            coverURL: studioCoverURL,
            fileURL: pdfUrl,
            fileName: file.name,
            chapters: studioChapters.slice(0, 80),
            savedAt: nowIso,
          })
        );
        setDraftSavedAt(nowIso);
      } catch {}

      // 2. Extract chapters & Page 1 cover (never fails the uploaded PDF if extraction hits a low-memory quirk)
      setExtractingPdf(true);
      try {
        const extracted = await extractPdfTextAndCoverFromFile(file, (stage, pct) => {
          setStudioProgressStage(stage);
          setStudioProgressPct(Math.max(55, Math.min(98, 55 + Math.round(pct * 0.43))));
        });

        if (extracted.title && !studioTitle.trim()) setStudioTitle(extracted.title);
        if (extracted.summaryPreview && !studioDescription.trim()) {
          setStudioDescription(extracted.summaryPreview);
        }
        if (Array.isArray(extracted.chapters) && extracted.chapters.length > 0) {
          setStudioChapters(
            extracted.chapters.map((ch) => ({
              chapterNumber: ch.chapterNumber,
              title: ch.title,
              content: ch.content,
            }))
          );
        }

        if ((extracted.coverBlob || extracted.coverDataUrl) && !studioCoverURL) {
          try {
            let coverFile: File | null = null;
            if (extracted.coverBlob) {
              coverFile = new File([extracted.coverBlob], 'extracted_cover.jpg', { type: 'image/jpeg' });
            } else if (extracted.coverDataUrl) {
              const res = await fetch(extracted.coverDataUrl);
              const blob = await res.blob();
              coverFile = new File([blob], 'extracted_cover.jpg', { type: 'image/jpeg' });
            }
            if (coverFile) {
              const coverUrl = await uploadFileToRedcoverStorage(
                'book_covers',
                currentUser?.uid || 'anon',
                coverFile
              );
              setStudioCoverURL(coverUrl);
            } else if (extracted.coverDataUrl) {
              setStudioCoverURL(extracted.coverDataUrl);
            }
          } catch (coverErr) {
            console.warn('Cover auto-upload fallback:', coverErr);
            if (extracted.coverDataUrl) {
              setStudioCoverURL(extracted.coverDataUrl);
            }
          }
        }
      } catch (extractErr) {
        console.warn('PDF text extraction warning (PDF remains safely attached):', extractErr);
        addToast(
          'PDF uploaded! Auto-extraction was skipped on this device, you can still publish directly.',
          'info'
        );
      }

      setStudioProgressPct(100);
      setStudioProgressStage('Ready to publish');
      addToast('PDF uploaded and saved to draft!', 'success');
    } catch (err: any) {
      const msg = err?.message || 'Failed to upload PDF file. Please try again.';
      setStudioUploadError(msg);
      addToast(msg, 'error');
    } finally {
      setExtractingPdf(false);
      setUploadingStudioPdf(false);
      if (studioPdfInputRef.current) studioPdfInputRef.current.value = '';
    }
  };

  const handleStudioPublish = async (status: 'draft' | 'published') => {
    const cleanTitle = studioTitle.trim();
    if (!cleanTitle) {
      addToast('Please enter a book title', 'error');
      return;
    }
    if (uploadingStudioPdf || extractingPdf) {
      addToast('Please wait for PDF processing to finish.', 'info');
      return;
    }
    setPublishingStudio(true);
    try {
      const isComic = studioBookViewType === 'comic';
      const resolvedContentType: BookContentType = isComic ? 'graphic_novel' : 'standard';
      const resolvedModes: BookReadingMode[] =
        studioBookViewType === 'comic'
          ? ['pdf']
          : studioBookViewType === 'audio'
          ? ['audio']
          : studioBookViewType === 'text'
          ? ['text']
          : ['pdf'];
      const cleanSeriesTitle = (studioSeriesTitle.trim() || cleanTitle).slice(0, 200);
      const cleanSeriesId = isComic
        ? (studioSeriesId.trim() || cleanSeriesTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || `series-${Date.now()}`)
        : '';
      const chaptersToSave =
        !isComic && studioChapters.length > 0
          ? studioChapters
          : [
              {
                chapterNumber: 1,
                title: cleanTitle || 'Chapter 1',
                content: studioDescription.trim() || 'Book content...',
              },
            ];
      await publishOrSaveBook(
        {
          ...(editBookIdFromUrl ? { id: editBookIdFromUrl } : {}),
          title: cleanTitle,
          shortDescription: studioDescription.trim().slice(0, 200),
          description: studioDescription.trim(),
          category: studioCategory,
          format: studioFileURL || isComic || studioBookViewType === 'original' ? 'pdf' : 'story',
          contentType: resolvedContentType,
          ...(isComic
            ? {
                seriesId: cleanSeriesId,
                seriesTitle: cleanSeriesTitle,
                seriesCoverURL: studioSeriesCoverURL.trim() || studioCoverURL.trim(),
                episodeNumber: Math.max(1, Math.min(9999, Math.round(Number(studioEpisodeNumber) || 1))),
              }
            : {}),
          ageRating: studioAgeRating === ('13+' as BookAgeRating) ? '12+' : studioAgeRating,
          coverURL: studioCoverURL.trim(),
          fileURL: studioFileURL.trim(),
          availableModes: resolvedModes,
          language: 'English',
          status,
          featured: false,
          chaptersCount: chaptersToSave.length,
        },
        chaptersToSave
      );
      clearStudioDraft();
      navigate(`${getStudioHref('/content')}`);
    } catch (err: any) {
      addToast(err?.message || 'Failed to save book. Your draft is still preserved locally.', 'error');
    } finally {
      setPublishingStudio(false);
    }
  };

  // Filter current user's books & compute existing comic series for optional selector
  const myBooks = useMemo(() => {
    if (!currentUser) return [];
    return books
      .filter((b) => b.authorId === currentUser.uid)
      .sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));
  }, [books, currentUser]);

  const myGroupedBooks = useMemo(() => collapseGraphicNovelSeries(myBooks), [myBooks]);

  const existingComicSeries = useMemo(() => {
    const map = new Map<string, { seriesId: string; seriesTitle: string; seriesCoverURL: string; maxEpisode: number; count: number }>();
    myBooks
      .filter((b) => b.contentType === 'graphic_novel')
      .forEach((b) => {
        const key = getGraphicNovelSeriesKey(b);
        const title = b.seriesTitle?.trim() || b.title;
        const sid = b.seriesId?.trim() || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
        const poster = b.seriesCoverURL || '';
        const prev = map.get(key);
        const ep = Math.max(1, Number(b.episodeNumber) || 1);
        if (!prev) {
          map.set(key, { seriesId: sid, seriesTitle: title, seriesCoverURL: poster, maxEpisode: ep, count: 1 });
        } else {
          map.set(key, {
            ...prev,
            seriesCoverURL: prev.seriesCoverURL || poster,
            maxEpisode: Math.max(prev.maxEpisode, ep),
            count: prev.count + 1,
          });
        }
      });
    return Array.from(map.values());
  }, [myBooks]);

  const publishedMyBooksCount = myBooks.filter((b) => b.status === 'published').length;

  // Resolve Liked Books items
  const resolvedLikedBooks = useMemo(() => {
    const map = new Map(books.map((b) => [b.id, b]));
    return likedBooks
      .map((l) => map.get(l.bookId))
      .filter((b): b is Book => Boolean(b));
  }, [books, likedBooks]);

  // Resolve Saved Books items
  const resolvedSavedBooks = useMemo(() => {
    const map = new Map(books.map((b) => [b.id, b]));
    return savedBooks
      .map((s) => map.get(s.bookId))
      .filter((b): b is Book => Boolean(b));
  }, [books, savedBooks]);

  // Resolve Reading History items
  const resolvedHistoryBooks = useMemo(() => {
    const map = new Map(books.map((b) => [b.id, b]));
    return readingProgress
      .map((p) => ({
        progress: p,
        book: map.get(p.bookId),
      }))
      .filter((item): item is { progress: (typeof readingProgress)[number]; book: Book } => Boolean(item.book))
      .sort((a, b) => (b.progress.updatedAt || '').localeCompare(a.progress.updatedAt || ''));
  }, [books, readingProgress]);

  const startEditingBook = (book: Book) => {
    setEditingBook(book);
    setEditDescription(book.description || book.shortDescription || '');
    setEditCoverURL(book.coverURL || '');
    setEditCategory(book.category || STUDIO_CATEGORIES[0] || 'Fiction');
    setEditAgeRating(book.ageRating || 'all');
  };

  const handleSaveBookEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBook) return;
    setSavingEdit(true);
    try {
      const payload = {
        description: editDescription.trim(),
        coverURL: editCoverURL.trim(),
        category: editCategory,
        ageRating: editAgeRating,
        updatedAt: serverTimestamp(),
      };
      await updateDoc(doc(db, 'books', editingBook.id), payload);
      try {
        await updateDoc(doc(defaultDb, 'books', editingBook.id), payload);
      } catch {}

      addToast('Book details updated successfully!', 'success');
      setEditingBook(null);
    } catch (err: any) {
      addToast(err?.message || 'Failed to update book details', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleEditCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      addToast('Cover image must be under 15MB', 'error');
      return;
    }
    setEditCoverCropFile(file);
    e.target.value = '';
  };

  const handleCroppedEditCoverUpload = async (croppedFile: File) => {
    setUploadingEditCover(true);
    try {
      const url = await uploadFileToRedcoverStorage(
        'book_covers',
        currentUser?.uid || 'anon',
        croppedFile
      );
      setEditCoverURL(url);
      addToast('Cover uploaded successfully', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to upload cover image', 'error');
    } finally {
      setUploadingEditCover(false);
      setEditCoverCropFile(null);
    }
  };

  if (!embedded) {
    return (
      <div className="h-full min-h-[100dvh] w-full overflow-y-auto bg-[#FAFAFB] dark:bg-[#0D0D11] pb-28">
        <div className="max-w-[1200px] mx-auto px-3 sm:px-6 pt-4 sm:pt-8 space-y-5 sm:space-y-6">
          {/* Header & Redcover Studio Banner */}
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 rounded-3xl border border-[#E7E7EC] bg-white p-6 shadow-sm dark:border-[#22222A] dark:bg-[#16161C]">
            <div className="space-y-1.5 max-w-xl">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[#E43136]/10 px-3 py-1 text-[11px] font-bold text-[#E43136]">
                <Sparkles className="h-3.5 w-3.5" /> Redcover Studio Integration
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#25252E] dark:text-white">Books & Library</h1>
              <p className="text-xs sm:text-sm text-[#777782] dark:text-[#A4A4AE]">
                All book authoring, chapter creation, manuscript writing, and PDF publishing take place in Redcover Studio.
              </p>
            </div>
            <a
              href={STUDIO_ORIGIN}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#E43136] px-5 py-3 text-xs sm:text-sm font-semibold text-white shadow-lg shadow-[#E43136]/25 transition-all hover:bg-[#C92B31] cursor-pointer"
            >
              <Upload className="h-4 w-4" /> Upload / Create a Book
            </a>
          </div>

          {/* Simple Counts Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            <div className="rounded-2xl border border-[#E7E7EC] bg-white p-4 shadow-sm dark:border-[#22222A] dark:bg-[#16161C]">
              <div className="text-[11px] font-medium text-[#777782]">My Books</div>
              <div className="mt-1 font-display text-2xl font-bold text-[#25252E] dark:text-white">{myBooks.length}</div>
            </div>
            <div className="rounded-2xl border border-[#E7E7EC] bg-white p-4 shadow-sm dark:border-[#22222A] dark:bg-[#16161C]">
              <div className="text-[11px] font-medium text-[#777782]">Published</div>
              <div className="mt-1 font-display text-2xl font-bold text-emerald-600 dark:text-emerald-400">{publishedMyBooksCount}</div>
            </div>
            <div className="rounded-2xl border border-[#E7E7EC] bg-white p-4 shadow-sm dark:border-[#22222A] dark:bg-[#16161C]">
              <div className="text-[11px] font-medium text-[#777782]">Liked Books</div>
              <div className="mt-1 font-display text-2xl font-bold text-[#E43136]">{resolvedLikedBooks.length}</div>
            </div>
            <div className="rounded-2xl border border-[#E7E7EC] bg-white p-4 shadow-sm dark:border-[#22222A] dark:bg-[#16161C]">
              <div className="text-[11px] font-medium text-[#777782]">Saved Books</div>
              <div className="mt-1 font-display text-2xl font-bold text-[#9A64E8]">{resolvedSavedBooks.length}</div>
            </div>
          </div>

          {/* Sub-tabs for Books Section */}
          <div className="flex items-center gap-2 overflow-x-auto whitespace-nowrap border-b border-[#E7E7EC] dark:border-[#22222A] pb-3 no-scrollbar">
            {[
              { id: 'my_books', label: `My Books (${myBooks.length})`, icon: BookOpen },
              { id: 'liked', label: `Liked (${resolvedLikedBooks.length})`, icon: Heart },
              { id: 'saved', label: `Saved (${resolvedSavedBooks.length})`, icon: Bookmark },
              { id: 'history', label: `Reading History (${resolvedHistoryBooks.length})`, icon: History },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = booksSectionTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setBooksSectionTab(tab.id as BooksTabSection)}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#E43136] text-white shadow-sm'
                      : 'bg-white text-[#777782] hover:bg-[#F0F0F3] dark:bg-[#16161C] dark:text-[#A4A4AE] dark:hover:bg-[#22222A]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Section Content */}
          {booksSectionTab === 'my_books' && (
            <div className="space-y-4">
              {myGroupedBooks.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {myGroupedBooks.map((book) => {
                    const isSeries = book.contentType === 'graphic_novel';
                    const partCount = Math.max(1, book.seriesPartsCount || 1);
                    return (
                    <div
                      key={book.id}
                      className="flex flex-col justify-between rounded-2xl border border-[#E7E7EC] bg-white p-4 shadow-sm transition-all hover:shadow-md dark:border-[#22222A] dark:bg-[#16161C]"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start gap-3">
                          <Link
                            to={getGraphicNovelSeriesPath(book)}
                            className={`relative shrink-0 ${isSeries ? 'pt-1.5 pr-1.5' : ''}`}
                          >
                            {isSeries && (
                              <>
                                <div className="pointer-events-none absolute top-0 right-0 bottom-2 left-2 rounded-xl border border-[#D4D4DC] bg-[#EAEAEF] dark:border-[#343440] dark:bg-[#22222C]" />
                                <div className="pointer-events-none absolute top-[3px] right-[3px] bottom-1 left-1 rounded-xl border border-[#DCDCE4] bg-[#F3F3F7] dark:border-[#2E2E38] dark:bg-[#1B1B24]" />
                              </>
                            )}
                            <div className="relative w-16 h-24 overflow-hidden rounded-xl bg-[#F0F0F3] dark:bg-[#22222A] shadow-inner">
                              <BookCover coverURL={book.coverURL} title={book.title} className="w-full h-full object-cover" />
                              {isSeries && (
                                <span className="absolute top-1 left-1 rounded bg-[#E43136] px-1 py-0.5 text-[7px] font-bold uppercase text-white">
                                  {partCount > 1 ? `${partCount} pts` : 'Series'}
                                </span>
                              )}
                            </div>
                          </Link>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${book.status === 'published' ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'}`}>
                                {isSeries ? `${partCount} ${partCount === 1 ? 'part' : 'parts'}` : book.status}
                              </span>
                              <span className="text-[10px] text-[#858590] capitalize">{book.category}</span>
                            </div>
                            <Link to={getGraphicNovelSeriesPath(book)} className="block font-display text-sm font-bold text-[#25252E] dark:text-white truncate hover:text-[#E43136]">
                              {book.title}
                            </Link>
                            <p className="text-xs text-[#777782] dark:text-[#A4A4AE] line-clamp-2">{book.description || book.shortDescription || 'No description provided.'}</p>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#FAFAFB] p-2 text-center dark:bg-[#1E1E26]">
                          <div>
                            <div className="text-[9px] text-[#858590]">Views</div>
                            <div className="text-xs font-bold text-[#25252E] dark:text-white">{book.views || 0}</div>
                          </div>
                          <div>
                            <div className="text-[9px] text-[#858590]">Likes</div>
                            <div className="text-xs font-bold text-[#25252E] dark:text-white">{book.likes || 0}</div>
                          </div>
                          <div>
                            <div className="text-[9px] text-[#858590]">Saves</div>
                            <div className="text-xs font-bold text-[#25252E] dark:text-white">{book.saves || 0}</div>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 mt-4 pt-3 border-t border-[#E7E7EC] dark:border-[#22222A]">
                        <Link
                          to={getGraphicNovelSeriesPath(book)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#FAFAFB] px-3 py-2 text-xs font-semibold text-[#303039] hover:bg-[#EFEFF3] dark:bg-[#22222A] dark:text-white dark:hover:bg-[#2C2C35] transition-colors"
                        >
                          <Eye className="h-3.5 w-3.5" /> {isSeries && partCount > 1 ? 'View Series' : 'View'}
                        </Link>
                        <button
                          type="button"
                          onClick={() => startEditingBook(book)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#E43136]/10 px-3 py-2 text-xs font-semibold text-[#E43136] hover:bg-[#E43136]/20 transition-colors cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (!window.confirm(`Delete "${book.title}"? This cannot be undone.`)) return;
                            try {
                              await deleteBook(book.id);
                            } catch (err) {
                              console.error('Failed to delete book:', err);
                            }
                          }}
                          title="Delete book"
                          aria-label={`Delete ${book.title}`}
                          className="inline-flex items-center justify-center rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-100 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-400 dark:hover:bg-red-950/50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                  })}
                </div>
              ) : (
                <EmptyState
                  title="No books created yet"
                  description="Upload your first book manuscript or write a story in Redcover Studio."
                  actionLabel="Open Studio & Create Book"
                  actionTo={STUDIO_ORIGIN}
                />
              )}
            </div>
          )}

          {booksSectionTab === 'liked' && (
            <div>
              {resolvedLikedBooks.length > 0 ? (
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 sm:gap-4">
                  {resolvedLikedBooks.map((b) => (
                    <BookCard
                      key={b.id}
                      book={b}
                      isSaved={savedBooks.some((s) => s.bookId === b.id)}
                      isLiked={likedBooks.some((l) => l.bookId === b.id)}
                      onToggleSave={toggleSaveBook}
                      onToggleLike={toggleLikeBook}
                      compact={true}
                    />
                  ))}
                </div>
              ) : (
                <EmptyState title="No liked books" description="Books you like will appear here." />
              )}
            </div>
          )}

          {booksSectionTab === 'saved' && (
            <div>
              {resolvedSavedBooks.length > 0 ? (
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 sm:gap-4">
                  {resolvedSavedBooks.map((b) => (
                    <BookCard
                      key={b.id}
                      book={b}
                      isSaved={true}
                      isLiked={likedBooks.some((l) => l.bookId === b.id)}
                      onToggleSave={toggleSaveBook}
                      onToggleLike={toggleLikeBook}
                      compact={true}
                    />
                  ))}
                </div>
              ) : (
                <EmptyState title="No saved books" description="Books saved to your library will appear here." />
              )}
            </div>
          )}

          {booksSectionTab === 'history' && (
            <div className="space-y-3">
              {resolvedHistoryBooks.length > 0 ? (
                resolvedHistoryBooks.map(({ progress, book }) => (
                  <div
                    key={book.id}
                    className="flex items-center justify-between gap-4 rounded-2xl border border-[#E7E7EC] bg-white p-4 shadow-sm dark:border-[#22222A] dark:bg-[#16161C]"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-12 h-16 shrink-0 overflow-hidden rounded-lg bg-[#F0F0F3] dark:bg-[#22222A]">
                        <BookCover coverURL={book.coverURL} title={book.title} className="w-full h-full object-cover" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <h3 className="font-display text-sm font-bold text-[#25252E] dark:text-white truncate">{book.title}</h3>
                        <p className="text-xs text-[#777782] dark:text-[#A4A4AE]">By {book.authorName}</p>
                        <div className="flex items-center gap-2 text-[11px] font-semibold text-[#E43136]">
                          <span>{Math.round(progress.percentage || 0)}% completed</span>
                          {progress.currentChapter && <span>&middot; Ch. {progress.currentChapter}</span>}
                        </div>
                      </div>
                    </div>
                    <Link
                      to={`/read/${book.id}`}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#E43136] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C92B31] shrink-0"
                    >
                      Continue Reading →
                    </Link>
                  </div>
                ))
              ) : (
                <EmptyState title="No reading history" description="Books you start reading will show up here." />
              )}
            </div>
          )}
        </div>

        {/* Edit Book Modal (Restricted to description, cover, category, age rating, genre; PDF non-editable) */}
        {editingBook && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
            <div className="w-full max-w-lg rounded-3xl border border-[#E7E7EC] bg-white p-6 shadow-2xl dark:border-[#22222A] dark:bg-[#16161C] max-h-[90dvh] overflow-y-auto">
              <div className="flex items-center justify-between pb-4 border-b border-[#E7E7EC] dark:border-[#22222A]">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#25252E] dark:text-white">Edit Book Details</h2>
                  <p className="text-xs text-[#777782] dark:text-[#A4A4AE]">Update description, cover, category, and age rating.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingBook(null)}
                  className="rounded-full p-2 text-[#777782] hover:bg-[#F0F0F3] dark:hover:bg-[#22222A]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <form onSubmit={handleSaveBookEdit} className="space-y-4 pt-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#25252E] dark:text-white">Title (Read-only)</label>
                  <input
                    type="text"
                    disabled
                    value={editingBook.title}
                    className="w-full rounded-xl border border-[#E7E7EC] bg-[#FAFAFB] px-3.5 py-2.5 text-xs text-[#777782] dark:border-[#22222A] dark:bg-[#111116] dark:text-[#A4A4AE]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#25252E] dark:text-white">Cover Image</label>
                  <div className="flex items-center gap-4">
                    <div className="w-16 h-24 rounded-xl overflow-hidden bg-[#F0F0F3] dark:bg-[#22222A] shrink-0 border border-[#E7E7EC] dark:border-[#22222A]">
                      <BookCover coverURL={editCoverURL} title={editingBook.title} className="w-full h-full object-cover" />
                    </div>
                    <div className="flex-1 space-y-2">
                      <label className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7E7EC] bg-white px-3.5 py-2 text-xs font-semibold text-[#25252E] hover:bg-[#FAFAFB] dark:border-[#33333D] dark:bg-[#1E1E26] dark:text-white cursor-pointer">
                        <Upload className="h-3.5 w-3.5" />
                        <span>{uploadingEditCover ? 'Uploading...' : 'Upload New Cover'}</span>
                        <input type="file" accept="image/*" onChange={handleEditCoverUpload} className="hidden" />
                      </label>
                      <p className="text-[10px] text-[#858590]">Recommended 600x900px JPG/PNG.</p>
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#25252E] dark:text-white">Description</label>
                  <textarea
                    rows={4}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    placeholder="Enter book description..."
                    className="w-full rounded-xl border border-[#E7E7EC] bg-white px-3.5 py-2.5 text-xs text-[#25252E] outline-none focus:border-[#E43136] dark:border-[#33333D] dark:bg-[#111116] dark:text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#25252E] dark:text-white">Category / Genre</label>
                    <select
                      value={editCategory}
                      onChange={(e) => setEditCategory(e.target.value)}
                      className="w-full rounded-xl border border-[#E7E7EC] bg-white px-3.5 py-2.5 text-xs text-[#25252E] outline-none focus:border-[#E43136] dark:border-[#33333D] dark:bg-[#111116] dark:text-white"
                    >
                      {STUDIO_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#25252E] dark:text-white">Age Restriction</label>
                    <select
                      value={editAgeRating}
                      onChange={(e) => setEditAgeRating(e.target.value as BookAgeRating)}
                      className="w-full rounded-xl border border-[#E7E7EC] bg-white px-3.5 py-2.5 text-xs text-[#25252E] outline-none focus:border-[#E43136] dark:border-[#33333D] dark:bg-[#111116] dark:text-white"
                    >
                      <option value="all">All Ages</option>
                      <option value="12+">12+ Teen</option>
                      <option value="16+">16+ Mature</option>
                      <option value="18+">18+ Adult</option>
                    </select>
                  </div>
                </div>

                <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-400">
                  <strong>Notice:</strong> PDF manuscript file cannot be changed after publication.
                </div>

                <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#E7E7EC] dark:border-[#22222A]">
                  <button
                    type="button"
                    onClick={() => setEditingBook(null)}
                    className="rounded-xl px-4 py-2 text-xs font-semibold text-[#777782] hover:bg-[#F0F0F3] dark:hover:bg-[#22222A]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#E43136] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#C92B31] disabled:opacity-50"
                  >
                    {savingEdit ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Cover Crop Modal */}
        {editCoverCropFile && (
          <ImageCropModal
            file={editCoverCropFile}
            kind="book-cover"
            onCancel={() => setEditCoverCropFile(null)}
            onSave={handleCroppedEditCoverUpload}
          />
        )}
      </div>
    );
  }

  // If embedded (when used inside Redcover Studio), render the full Creator & PDF Uploader form
  return (
    <div className="h-full min-h-[100dvh] w-full overflow-y-auto bg-[#121216] text-[#F5F5F7] p-4 sm:p-8 pb-32">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-center justify-between pb-4 border-b border-[#2C2C35]">
          <div>
            <h1 className="font-display text-2xl font-bold">
              {uploadFirst ? 'Upload PDF Book Manuscript' : 'Create Original Book'}
            </h1>
            <p className="text-xs text-[#9E9EA9] mt-1">
              {uploadFirst
                ? 'Upload your .pdf manuscript. Redcover Studio extracts text and page 1 cover automatically.'
                : 'Publish your original story or book directly to Redcover.'}
            </p>
          </div>
        </div>

        <div className="space-y-5 bg-[#18181F] rounded-2xl border border-[#2C2C35] p-5 sm:p-6">
          {(draftRestoredAt || draftSavedAt) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-amber-400" />
                <span className="truncate">
                  {draftRestoredAt
                    ? `Draft restored from ${new Date(draftRestoredAt).toLocaleString()}.`
                    : `Auto-saved as draft at ${new Date(draftSavedAt!).toLocaleTimeString()}.`}
                </span>
              </div>
              <button
                type="button"
                onClick={resetStudioForm}
                className="rounded-lg border border-amber-400/30 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20 shrink-0 cursor-pointer"
              >
                Discard Draft
              </button>
            </div>
          )}

          {/* PDF Uploader section if upload mode */}
          {uploadFirst && (
            <div className="space-y-3">
              <label className="text-xs font-semibold text-white">Upload PDF Manuscript (.pdf)</label>
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setStudioIsDragging(true);
                }}
                onDragLeave={() => setStudioIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setStudioIsDragging(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleStudioPdfFile(f);
                }}
                className={`flex flex-col items-center justify-center border-2 border-dashed rounded-2xl p-6 bg-[#121216] transition-all cursor-pointer relative overflow-hidden ${
                  studioIsDragging
                    ? 'border-[#E43136] bg-[#E43136]/10'
                    : 'border-[#383844] hover:border-[#E43136]'
                }`}
              >
                <Upload className="w-8 h-8 text-[#E43136] mb-2" />
                <span className="text-xs font-semibold text-white text-center">
                  {uploadingStudioPdf || extractingPdf
                    ? studioProgressStage || 'Processing PDF...'
                    : studioFileURL
                    ? `${studioFileName || 'PDF Attached'} (Click or drop to replace)`
                    : 'Click to select or drop .pdf file'}
                </span>
                <span className="text-[10px] text-[#9E9EA9] mt-1">Up to 25MB. Auto-saves draft, extracts chapters & page 1 cover.</span>
                {(uploadingStudioPdf || extractingPdf) && (
                  <div className="w-full max-w-xs mt-3 space-y-1">
                    <div className="w-full bg-[#2C2C35] rounded-full h-2 overflow-hidden">
                      <div
                        className="bg-[#E43136] h-full rounded-full transition-all duration-300"
                        style={{ width: `${Math.max(5, Math.min(100, studioProgressPct))}%` }}
                      />
                    </div>
                    <p className="text-center text-[10px] font-semibold text-[#F5F5F7] tabular-nums">
                      {studioProgressPct}%
                    </p>
                  </div>
                )}
                <input
                  ref={studioPdfInputRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  disabled={uploadingStudioPdf || extractingPdf}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleStudioPdfFile(f);
                  }}
                  className="hidden"
                />
              </label>

              {studioUploadError && (
                <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
                  <span>{studioUploadError}</span>
                </div>
              )}

              {studioFileURL && !uploadingStudioPdf && !extractingPdf && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-400">
                  <div className="flex items-center gap-2 truncate">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      {studioFileName ? `Attached: ${studioFileName}` : 'PDF manuscript successfully attached'}
                      {studioChapters.length > 0 ? ` · ${studioChapters.length} sections ready` : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setStudioFileURL('');
                      setStudioFileName('');
                      setStudioChapters([]);
                      setStudioProgressPct(0);
                      setStudioProgressStage('');
                      addToast('PDF removed', 'info');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-red-500/20 px-2.5 py-1 text-[11px] font-semibold text-red-400 hover:bg-red-500/30 shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Book Type / Reader View Selector */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-white">Book Format &amp; Reader View *</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {([
                {
                  id: 'comic' as const,
                  label: 'Comic / Graphic Novel',
                  desc: 'Dedicated comic view. Hides text & audio.',
                  icon: Layers,
                },
                {
                  id: 'audio' as const,
                  label: 'Audio Book',
                  desc: 'Only Audio view shown.',
                  icon: Headphones,
                },
                {
                  id: 'text' as const,
                  label: 'Text Book',
                  desc: 'Only clean Text view shown.',
                  icon: FileText,
                },
                {
                  id: 'original' as const,
                  label: 'Original PDF',
                  desc: 'Only Original PDF pages.',
                  icon: BookOpen,
                },
              ]).map((opt) => {
                const Icon = opt.icon;
                const active = studioBookViewType === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setStudioBookViewType(opt.id);
                      setStudioContentType(opt.id === 'comic' ? 'graphic_novel' : 'standard');
                    }}
                    className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                      active
                        ? 'border-[#E43136] bg-[#E43136]/15 text-white ring-1 ring-[#E43136]'
                        : 'border-[#383844] bg-[#121216] text-[#B8B8C4] hover:border-[#555566]'
                    }`}
                  >
                    <Icon className={`h-4 w-4 mb-1.5 ${active ? 'text-[#FF5B60]' : 'text-[#9E9EA9]'}`} />
                    <div className="text-[11px] font-bold leading-snug">{opt.label}</div>
                    <div className="mt-0.5 text-[10px] leading-tight text-[#9E9EA9]">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
            {studioBookViewType === 'comic' && (
              <div className="space-y-3 rounded-xl border border-[#E43136]/30 bg-[#E43136]/5 p-3 mt-2">
                {existingComicSeries.length > 0 && (
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-white">Add to Existing Series (optional)</label>
                    <select
                      value={studioSeriesId}
                      onChange={(e) => {
                        const chosenId = e.target.value;
                        if (!chosenId) {
                          setStudioSeriesId('');
                          setStudioSeriesTitle('');
                          setStudioSeriesCoverURL('');
                          setStudioEpisodeNumber(1);
                          return;
                        }
                        const match = existingComicSeries.find((s) => s.seriesId === chosenId);
                        if (match) {
                          setStudioSeriesId(match.seriesId);
                          setStudioSeriesTitle(match.seriesTitle);
                          setStudioSeriesCoverURL(match.seriesCoverURL || '');
                          setStudioEpisodeNumber(match.maxEpisode + 1);
                        }
                      }}
                      className="w-full rounded-lg border border-[#383844] bg-[#121216] px-3 py-2 text-xs text-white outline-none focus:border-[#E43136]"
                    >
                      <option value="" className="bg-[#18181F] text-white">+ Create new series</option>
                      {existingComicSeries.map((s) => (
                        <option key={s.seriesId} value={s.seriesId} className="bg-[#18181F] text-white">
                          {s.seriesTitle} ({s.count} {s.count === 1 ? 'part' : 'parts'})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2 space-y-1">
                    <label className="text-[11px] font-semibold text-white">Series Name (optional)</label>
                    <input
                      type="text"
                      value={studioSeriesTitle}
                      onChange={(e) => {
                        setStudioSeriesTitle(e.target.value);
                        if (!existingComicSeries.some((s) => s.seriesTitle === e.target.value)) {
                          setStudioSeriesId('');
                        }
                      }}
                      placeholder={studioTitle || 'Same as book title if blank'}
                      className="w-full rounded-lg border border-[#383844] bg-[#121216] px-3 py-2 text-xs text-white outline-none focus:border-[#E43136]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-white">Episode / Part #</label>
                    <input
                      type="number"
                      min={1}
                      max={9999}
                      value={studioEpisodeNumber}
                      onChange={(e) => setStudioEpisodeNumber(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full rounded-lg border border-[#383844] bg-[#121216] px-3 py-2 text-xs text-white outline-none focus:border-[#E43136]"
                    />
                  </div>
                </div>

                {/* Dedicated Series Poster Upload */}
                <div className="space-y-1.5 border-t border-[#E43136]/20 pt-3">
                  <label className="text-[11px] font-semibold text-white">Series Poster (optional)</label>
                  <div className="flex items-center gap-3">
                    <div className="relative h-20 w-14 shrink-0 overflow-hidden rounded-lg border border-[#383844] bg-[#121216]">
                      <BookCover
                        coverURL={studioSeriesCoverURL || studioCoverURL}
                        title={studioSeriesTitle || studioTitle || 'Series Poster'}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#383844] bg-[#1E1E26] px-3 py-2 text-[11px] font-semibold text-white hover:bg-[#25252F] cursor-pointer">
                          <Upload className="h-3.5 w-3.5 text-[#E43136]" />
                          <span>{uploadingSeriesPoster ? 'Uploading...' : studioSeriesCoverURL ? 'Change Series Poster' : 'Upload Series Poster'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) setSeriesPosterCropFile(f);
                              e.target.value = '';
                            }}
                            className="hidden"
                          />
                        </label>
                        {studioSeriesCoverURL && (
                          <button
                            type="button"
                            onClick={() => setStudioSeriesCoverURL('')}
                            className="inline-flex items-center gap-1 rounded-lg bg-red-500/20 px-2.5 py-2 text-[11px] font-semibold text-red-400 hover:bg-red-500/30 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" /> Remove
                          </button>
                        )}
                      </div>
                      <p className="text-[10px] text-[#9E9EA9]">
                        Shown on the main stacked series card. If blank, this part&apos;s cover image is used.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Title */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-white">Book Title *</label>
            <input
              type="text"
              value={studioTitle}
              onChange={(e) => setStudioTitle(e.target.value)}
              placeholder="Enter book title..."
              className="w-full rounded-xl border border-[#383844] bg-[#121216] px-3.5 py-2.5 text-xs text-white outline-none focus:border-[#E43136]"
            />
          </div>

          {/* Cover Image Upload */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-white">Cover Image</label>
            <div className="flex items-center gap-4">
              <div className="w-20 h-28 rounded-xl overflow-hidden bg-[#121216] shrink-0 border border-[#383844]">
                <BookCover coverURL={studioCoverURL} title={studioTitle || 'Cover'} className="w-full h-full object-cover" />
              </div>
              <div className="flex-1 space-y-2">
                <label className="inline-flex items-center gap-1.5 rounded-xl border border-[#383844] bg-[#1E1E26] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#25252F] cursor-pointer">
                  <Upload className="w-4 h-4 text-[#E43136]" />
                  <span>{uploadingStudioCover ? 'Uploading...' : 'Upload Cover Image'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) setStudioCoverCropFile(f);
                    }}
                    className="hidden"
                  />
                </label>
                <p className="text-[10px] text-[#9E9EA9]">Recommended 600x900px portrait ratio.</p>
              </div>
            </div>
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-white">Description / Summary</label>
            <textarea
              rows={5}
              value={studioDescription}
              onChange={(e) => setStudioDescription(e.target.value)}
              placeholder="Enter book description or summary..."
              className="w-full rounded-xl border border-[#383844] bg-[#121216] px-3.5 py-2.5 text-xs text-white outline-none focus:border-[#E43136]"
            />
          </div>

          {/* Category & Age Rating */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-white">Category / Genre</label>
              <select
                value={studioCategory}
                onChange={(e) => setStudioCategory(e.target.value)}
                className="w-full rounded-xl border border-[#383844] bg-[#121216] px-3.5 py-2.5 text-xs text-white outline-none focus:border-[#E43136]"
              >
                {STUDIO_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat} className="bg-[#18181F] text-white">
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-white">Age Restriction</label>
              <select
                value={studioAgeRating}
                onChange={(e) => setStudioAgeRating(e.target.value as BookAgeRating)}
                className="w-full rounded-xl border border-[#383844] bg-[#121216] px-3.5 py-2.5 text-xs text-white outline-none focus:border-[#E43136]"
              >
                <option value="all" className="bg-[#18181F] text-white">All Ages</option>
                <option value="12+" className="bg-[#18181F] text-white">12+ Teen</option>
                <option value="16+" className="bg-[#18181F] text-white">16+ Mature</option>
                <option value="18+" className="bg-[#18181F] text-white">18+ Adult</option>
              </select>
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#2C2C35]">
            <button
              type="button"
              disabled={publishingStudio}
              onClick={() => handleStudioPublish('draft')}
              className="rounded-xl px-4 py-2.5 text-xs font-semibold border border-[#383844] hover:bg-[#25252F] text-white"
            >
              Save as Draft
            </button>
            <button
              type="button"
              disabled={publishingStudio}
              onClick={() => handleStudioPublish('published')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#E43136] px-6 py-2.5 text-xs font-semibold text-white hover:bg-[#C92B31] shadow-lg shadow-[#E43136]/30 disabled:opacity-50"
            >
              {publishingStudio ? 'Publishing...' : 'Publish Book Now'}
            </button>
          </div>
        </div>
      </div>

      {/* Cover Crop Modal */}
      {studioCoverCropFile && (
        <ImageCropModal
          file={studioCoverCropFile}
          kind="book-cover"
          onCancel={() => setStudioCoverCropFile(null)}
          onSave={async (croppedFile) => {
            setUploadingStudioCover(true);
            try {
              const url = await uploadFileToRedcoverStorage(
                'book_covers',
                currentUser?.uid || 'anon',
                croppedFile
              );
              setStudioCoverURL(url);
              addToast('Cover uploaded successfully', 'success');
            } catch (err: any) {
              addToast(err?.message || 'Failed to upload cover', 'error');
            } finally {
              setUploadingStudioCover(false);
              setStudioCoverCropFile(null);
            }
          }}
        />
      )}

      {/* Series Poster Crop Modal */}
      {seriesPosterCropFile && (
        <ImageCropModal
          file={seriesPosterCropFile}
          kind="book-cover"
          onCancel={() => setSeriesPosterCropFile(null)}
          onSave={async (croppedFile) => {
            setUploadingSeriesPoster(true);
            try {
              const url = await uploadFileToRedcoverStorage(
                'book_covers',
                currentUser?.uid || 'anon',
                croppedFile
              );
              setStudioSeriesCoverURL(url);
              addToast('Series poster uploaded successfully', 'success');
            } catch (err: any) {
              addToast(err?.message || 'Failed to upload series poster', 'error');
            } finally {
              setUploadingSeriesPoster(false);
              setSeriesPosterCropFile(null);
            }
          }}
        />
      )}
    </div>
  );
};
