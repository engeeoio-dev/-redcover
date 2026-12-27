import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  Bookmark,
  CheckCircle2,
  ChevronRight,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  Heart,
  Images,
  LayoutGrid,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Search,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  TrendingUp,
  Upload,
  User,
  X,
} from 'lucide-react';
import { useRedcover } from '../contexts/RedcoverContext';
import { Book, BookStatus } from '../models/types';
import { BookCover, ToastContainer, UserAvatar } from '../components/common/UIPrimitives';
import {
  getPublicSiteHref,
  getStudioBasePath,
  getStudioHref,
  getStudioSection,
  isStudioHost,
  PUBLIC_SITE_ORIGIN,
} from '../config/studio';

const CreateBookPage = React.lazy(() =>
  import('./CreateBookPage').then((m) => ({ default: m.CreateBookPage }))
);
const AuthPage = React.lazy(() =>
  import('./AccountAndAdminPages').then((m) => ({ default: m.AuthPage }))
);
const StudioBookAnalytics = React.lazy(() =>
  import('./StudioBookAnalytics').then((m) => ({ default: m.default }))
);
const StudioPhotoToPdf = React.lazy(() =>
  import('./StudioPhotoToPdf').then((m) => ({ default: m.default }))
);
const StudioAuthPage = React.lazy(() =>
  import('./StudioAuthPage').then((m) => ({ default: m.StudioAuthPage }))
);

const STATUS_META: Record<BookStatus, { label: string; badge: string }> = {
  published: {
    label: 'Published',
    badge: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  },
  draft: {
    label: 'Draft',
    badge: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  },
  pending: {
    label: 'Pending review',
    badge: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
  },
  removed: {
    label: 'Removed',
    badge: 'bg-red-500/10 text-red-600 dark:text-red-400',
  },
};

const PUBLIC_REDIRECT_PREFIXES = [
  'explore',
  'search',
  'about',
  'contact',
  'privacy',
  'terms',
  'community-guidelines',
  'copyright',
  'book',
  'read',
  'graphic-novel',
  'profile',
  'hub',
  'rooms',
  'create',
];

const pageTitles: Record<string, string> = {
  '': 'Dashboard',
  content: 'Content',
  analytics: 'Analytics',
  new: 'Create book',
  upload: 'Upload book',
  'photos-to-pdf': 'Photos to PDF',
  settings: 'Settings',
};

function getPageTitle(section: string): string {
  if (section.startsWith('analytics/')) return 'Book analytics';
  return pageTitles[section] || 'Studio';
}

function formatDate(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatNumber(value?: number): string {
  return (value || 0).toLocaleString();
}

function getPublicRedirectPath(pathname: string, search: string): string | null {
  if (!isStudioHost()) return null;
  const section = getStudioSection(pathname);
  const first = section.split('/')[0];
  if (!PUBLIC_REDIRECT_PREFIXES.includes(first)) return null;
  return `${pathname}${search}`;
}

const StudioLoading: React.FC = () => (
  <div className="flex h-[100dvh] w-full items-center justify-center bg-[#F9F9FB] dark:bg-[#0D0D11]">
    <div className="flex items-center gap-2 text-sm font-medium text-[#777782]">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#E43136] border-t-transparent" />
      <span>Loading Redcover Studio...</span>
    </div>
  </div>
);

const StatusBadge: React.FC<{ status: BookStatus }> = ({ status }) => {
  const meta = STATUS_META[status] || STATUS_META.draft;
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${meta.badge}`}>
      {meta.label}
    </span>
  );
};

const SiteLink: React.FC<{
  to: string;
  className?: string;
  title?: string;
  children: React.ReactNode;
}> = ({ to, className, title, children }) => {
  const href = getPublicSiteHref(to);
  if (isStudioHost()) {
    return (
      <a href={href} className={className} title={title}>
        {children}
      </a>
    );
  }
  return (
    <Link to={href} className={className} title={title}>
      {children}
    </Link>
  );
};

interface StudioNavProps {
  section: string;
  base: string;
  open: boolean;
  onClose: () => void;
  onLogout: () => void;
}

const StudioSidebar: React.FC<StudioNavProps> = ({ section, base, open, onClose, onLogout }) => {
  const { currentUser } = useRedcover();
  const navItems = [
    { section: '', label: 'Dashboard', icon: LayoutGrid, href: `${base}/` },
    { section: 'content', label: 'Content', icon: BookOpen, href: `${base}/content` },
    { section: 'analytics', label: 'Analytics', icon: BarChart3, href: `${base}/analytics` },
  ];
  const createItems = [
    { section: 'new', label: 'Create book', icon: Edit3, href: `${base}/new` },
    { section: 'upload', label: 'Upload book', icon: Upload, href: `${base}/upload` },
    { section: 'photos-to-pdf', label: 'Photos to PDF', icon: Images, href: `${base}/photos-to-pdf` },
  ];

  const renderLink = (item: { section: string; label: string; icon: React.ElementType; href: string }) => {
    const active =
      section === item.section || (item.section === 'analytics' && section.startsWith('analytics/'));
    const Icon = item.icon;
    return (
      <Link
        key={item.section || 'dashboard'}
        to={item.href}
        onClick={onClose}
        className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
          active
            ? 'bg-[#FFF0F1] text-[#E43136] dark:bg-[#2A1518] dark:text-[#FF777B]'
            : 'text-[#60606A] hover:bg-[#F5F5F7] hover:text-[#202020] dark:text-[#A4A4AE] dark:hover:bg-[#1D1D24] dark:hover:text-white'
        }`}
      >
        <Icon className="h-[18px] w-[18px] shrink-0" />
        <span className="truncate">{item.label}</span>
      </Link>
    );
  };

  return (
    <>
      {open && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={onClose}
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm md:hidden"
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 shrink-0 flex-col border-r border-[#E5E5EA] bg-white transition-transform duration-200 dark:border-[#25252E] dark:bg-[#121216] md:static md:z-auto md:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-[#EEEEF2] px-5 dark:border-[#25252E]">
          <Link to={`${base}/`} onClick={onClose} className="flex min-w-0 items-center gap-2.5">
            <img
              src="/assets/aistudio/WhatsApp_Image_2026-10-24_at_6.29.36_PM_8a2e5d20.jpeg"
              alt="Redcover Studio"
              className="h-9 w-9 shrink-0 rounded-xl object-cover shadow-sm"
            />
            <div className="min-w-0">
              <p className="truncate font-display text-base font-bold leading-tight text-[#202020] dark:text-white">
                Redcover
              </p>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#E43136]">Studio</p>
            </div>
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="rounded-lg p-1.5 text-[#777782] hover:bg-[#F5F5F7] dark:hover:bg-[#1D1D24] md:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
          <div className="space-y-1">
            <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#92929D]">Channel</p>
            {navItems.map(renderLink)}
          </div>
          <div className="space-y-1">
            <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#92929D]">Create</p>
            {createItems.map(renderLink)}
          </div>
          <div className="space-y-1 border-t border-[#EEEEF2] pt-5 dark:border-[#25252E]">
            {renderLink({ section: 'settings', label: 'Settings', icon: Settings, href: `${base}/settings` })}
          </div>
        </nav>

        <div className="border-t border-[#EEEEF2] p-3 dark:border-[#25252E]">
          <div className="flex items-center gap-2.5 rounded-xl p-2">
            <UserAvatar user={currentUser} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-[#202020] dark:text-white">
                {currentUser?.displayName || 'Creator'}
              </p>
              <p className="truncate text-[11px] text-[#777782]">
                @{currentUser?.username || 'creator'}
              </p>
            </div>
          </div>
          <SiteLink
            to="/"
            className="mt-1 flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[#60606A] transition-colors hover:bg-[#F5F5F7] hover:text-[#202020] dark:text-[#A4A4AE] dark:hover:bg-[#1D1D24] dark:hover:text-white"
          >
            <ExternalLink className="h-4 w-4" />
            <span>View Redcover</span>
          </SiteLink>
          <button
            type="button"
            onClick={onLogout}
            className="mt-1 flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[#60606A] transition-colors hover:bg-red-50 hover:text-red-600 dark:text-[#A4A4AE] dark:hover:bg-red-950/30 dark:hover:text-red-400"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>
    </>
  );
};

const StudioShell: React.FC<{
  section: string;
  children: React.ReactNode;
}> = ({ section, children }) => {
  const { currentUser, theme, setTheme, logout } = useRedcover();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const base = getStudioBasePath();
  const isDark = theme === 'dark' || theme === 'aurora' || theme === 'aurora-dark';
  const title = getPageTitle(section);
  const isImmersive = section === 'upload' || section === 'new';

  useEffect(() => {
    setMobileNavOpen(false);
  }, [section]);

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-[#F9F9FB] text-[#202020] dark:bg-[#0D0D11] dark:text-[#F4F4F6]">
      <StudioSidebar
        section={section}
        base={base}
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        onLogout={() => void logout()}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[#E5E5EA] bg-white/90 px-3 backdrop-blur-xl dark:border-[#25252E] dark:bg-[#121216]/90 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="rounded-lg p-2 text-[#60606A] hover:bg-[#F5F5F7] dark:hover:bg-[#1D1D24] md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-display text-lg font-bold sm:text-xl">{title}</h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void setTheme(isDark ? 'light' : 'dark')}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="rounded-full p-2 text-[#60606A] transition-colors hover:bg-[#F5F5F7] dark:text-[#A4A4AE] dark:hover:bg-[#1D1D24]"
            >
              {isDark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
            </button>
            <Link
              to={`${base}/upload`}
              className="inline-flex items-center gap-2 rounded-full bg-[#E43136] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#C9272D] sm:px-4"
            >
              <Upload className="h-4 w-4" />
              <span className="hidden sm:inline">Upload books</span>
            </Link>
            <div className="hidden sm:block">
              <UserAvatar user={currentUser} size="sm" />
            </div>
          </div>
        </header>

        <main
          className={
            isImmersive
              ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
              : 'min-h-0 flex-1 overflow-y-auto'
          }
        >
          {children}
        </main>
      </div>
    </div>
  );
};

interface StudioPageProps {
  books: Book[];
  base: string;
  loading: boolean;
  onDelete: (book: Book) => Promise<void>;
}

const StudioDashboard: React.FC<StudioPageProps> = ({ books, base, loading }) => {
  const { currentUser } = useRedcover();
  const published = books.filter((book) => book.status === 'published');
  const drafts = books.filter((book) => book.status === 'draft');
  const totalViews = books.reduce((sum, book) => sum + (book.views || 0), 0);
  const totalLikes = books.reduce((sum, book) => sum + (book.likes || 0), 0);
  const totalSaves = books.reduce((sum, book) => sum + (book.saves || 0), 0);
  const recentBooks = books.slice(0, 6);
  const topBooks = [...books].sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 5);
  const maxViews = Math.max(1, ...topBooks.map((book) => book.views || 0));

  const stats = [
    {
      label: 'Total views',
      value: formatNumber(totalViews),
      hint: 'Across all your books',
      icon: Eye,
      color: 'text-[#E43136] bg-[#FFF0F1] dark:bg-[#2A1518]',
    },
    {
      label: 'Total likes',
      value: formatNumber(totalLikes),
      hint: `${formatNumber(totalSaves)} saves`,
      icon: Heart,
      color: 'text-rose-500 bg-rose-500/10',
    },
    {
      label: 'Published',
      value: formatNumber(published.length),
      hint: 'Live on Redcover',
      icon: CheckCircle2,
      color: 'text-emerald-600 bg-emerald-500/10',
    },
    {
      label: 'Drafts',
      value: formatNumber(drafts.length),
      hint: `${formatNumber(books.length)} total books`,
      icon: FileText,
      color: 'text-amber-600 bg-amber-500/10',
    },
  ];

  return (
    <div className="mx-auto max-w-[1400px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <section className="relative overflow-hidden rounded-2xl border border-[#E5E5EA] bg-white p-5 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-6">
        <div className="pointer-events-none absolute -right-10 -top-14 h-44 w-44 rounded-full bg-[#E43136]/10 blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#E43136]">
              Creator dashboard
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold sm:text-3xl">
              Welcome back{currentUser?.displayName ? `, ${currentUser.displayName.split(' ')[0]}` : ''}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#70707B] dark:text-[#A4A4AE]">
              Upload a PDF manuscript, extract readable chapters and covers automatically, then publish your book to Redcover readers.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to={`${base}/upload`}
              className="inline-flex items-center gap-2 rounded-xl bg-[#E43136] px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#C9272D]"
            >
              <Upload className="h-4 w-4" />
              Upload a book
            </Link>
            <Link
              to={`${base}/new`}
              className="inline-flex items-center gap-2 rounded-xl border border-[#DDDDE3] bg-white px-4 py-2.5 text-xs font-semibold text-[#202020] transition-colors hover:border-[#E43136] dark:border-[#30303A] dark:bg-[#1A1A20] dark:text-white"
            >
              <Edit3 className="h-4 w-4 text-[#E43136]" />
              Write new book
            </Link>
            <Link
              to={`${base}/photos-to-pdf`}
              className="inline-flex items-center gap-2 rounded-xl border border-[#DDDDE3] bg-white px-4 py-2.5 text-xs font-semibold text-[#202020] transition-colors hover:border-[#E43136] dark:border-[#30303A] dark:bg-[#1A1A20] dark:text-white"
            >
              <Images className="h-4 w-4 text-[#E43136]" />
              Photos to PDF
            </Link>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div
              key={stat.label}
              className="rounded-2xl border border-[#E5E5EA] bg-white p-4 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#70707B] dark:text-[#A4A4AE]">{stat.label}</span>
                <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${stat.color}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2 font-mono text-2xl font-bold tracking-tight sm:text-3xl">{stat.value}</p>
              <p className="mt-1 text-[11px] text-[#8A8A95] dark:text-[#858590]">{stat.hint}</p>
            </div>
          );
        })}
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="overflow-hidden rounded-2xl border border-[#E5E5EA] bg-white shadow-xs dark:border-[#25252E] dark:bg-[#15151A] xl:col-span-2">
          <div className="flex items-center justify-between gap-3 border-b border-[#EEEEF2] px-5 py-4 dark:border-[#25252E]">
            <div>
              <h3 className="text-sm font-bold">Your books</h3>
              <p className="text-[11px] text-[#8A8A95]">Recently updated titles and performance</p>
            </div>
            <Link to={`${base}/content`} className="inline-flex items-center gap-1 text-xs font-semibold text-[#E43136] hover:underline">
              <span>View all</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {loading && books.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-16 text-xs text-[#8A8A95]">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#E43136] border-t-transparent" />
              Loading your books...
            </div>
          ) : recentBooks.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFF0F1] text-[#E43136] dark:bg-[#2A1518]">
                <Sparkles className="h-6 w-6" />
              </div>
              <h4 className="mt-3 text-sm font-bold">Publish your first book</h4>
              <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-[#777782] dark:text-[#A4A4AE]">
                Upload a PDF and Redcover will prepare the cover, text chapters, and reading formats for you.
              </p>
              <Link
                to={`${base}/upload`}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#E43136] px-4 py-2.5 text-xs font-semibold text-white"
              >
                <Upload className="h-4 w-4" />
                Upload a book
              </Link>
            </div>
          ) : (
            <div className="divide-y divide-[#F1F1F4] dark:divide-[#25252E]">
              {recentBooks.map((book) => (
                <div key={book.id} className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-5">
                  <div className="h-14 w-10 shrink-0 overflow-hidden rounded-md border border-[#E5E5EA] dark:border-[#30303A]">
                    <BookCover book={book} size="sm" className="h-full w-full" />
                  </div>
                  <div className="min-w-0 flex-1 basis-48">
                    <div className="flex items-center gap-2">
                      <StatusBadge status={book.status} />
                      <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-[#8A8A95]">
                        {book.category}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-sm font-semibold">{book.title || 'Untitled book'}</p>
                    <p className="mt-0.5 text-[11px] text-[#8A8A95]">
                      {book.format === 'pdf' ? 'PDF edition' : `${book.chaptersCount || 1} chapters`} · Updated {formatDate(book.updatedAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-[#60606A] dark:text-[#A4A4AE]" title="Views">
                      <Eye className="h-3.5 w-3.5" />
                      {formatNumber(book.views)}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[#60606A] dark:text-[#A4A4AE]" title="Likes">
                      <Heart className="h-3.5 w-3.5" />
                      {formatNumber(book.likes)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Link
                      to={`${base}/analytics/${book.id}`}
                      title={`Open deep analytics for ${book.title || 'this book'}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDDDE3] px-2.5 py-1.5 text-[11px] font-semibold transition-colors hover:border-[#E43136] dark:border-[#30303A]"
                    >
                      <BarChart3 className="h-3.5 w-3.5" />
                      Analytics
                    </Link>
                    <Link
                      to={`${base}/upload?edit=${book.id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDDDE3] px-2.5 py-1.5 text-[11px] font-semibold transition-colors hover:border-[#E43136] dark:border-[#30303A]"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit
                    </Link>
                    <SiteLink
                      to={`/book/${book.id}`}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-[#60606A] transition-colors hover:bg-[#F5F5F7] hover:text-[#202020] dark:text-[#A4A4AE] dark:hover:bg-[#1D1D24]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      View
                    </SiteLink>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-5">
          <div className="rounded-2xl border border-[#E5E5EA] bg-white p-5 shadow-xs dark:border-[#25252E] dark:bg-[#15151A]">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold">Top performing</h3>
                <p className="text-[11px] text-[#8A8A95]">Books ranked by total views</p>
              </div>
              <TrendingUp className="h-4 w-4 text-[#E43136]" />
            </div>
            {topBooks.length === 0 ? (
              <p className="mt-4 text-xs text-[#8A8A95]">Performance will appear after your first book gets readers.</p>
            ) : (
              <div className="mt-4 space-y-3.5">
                {topBooks.map((book, index) => (
                  <div key={book.id}>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <Link
                        to={`${base}/analytics/${book.id}`}
                        title={`Open deep analytics for ${book.title || 'this book'}`}
                        className="min-w-0 flex-1 truncate font-medium transition-colors hover:text-[#E43136]"
                      >
                        <span className="mr-1.5 text-[#A0A0AA]">{index + 1}.</span>
                        {book.title || 'Untitled book'}
                      </Link>
                      <span className="shrink-0 font-mono text-[11px] font-semibold">{formatNumber(book.views)}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#F0F0F4] dark:bg-[#25252E]">
                      <div
                        className="h-full rounded-full bg-[#E43136]"
                        style={{ width: `${Math.max(4, Math.round(((book.views || 0) / maxViews) * 100))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-[#E43136]/20 bg-[#FFF7F7] p-5 dark:bg-[#1B1113]">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E43136]/10 text-[#E43136]">
                <Sparkles className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-sm font-bold">Fast PDF publishing</h3>
                <p className="mt-1 text-xs leading-relaxed text-[#70707B] dark:text-[#B0B0BA]">
                  Select a PDF and choose reader formats. Text chapters, an automatic page-1 cover, and multi-voice audio options are prepared in one flow.
                </p>
                <Link to={`${base}/upload`} className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-[#E43136] hover:underline">
                  Start uploading
                  <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

const StudioContent: React.FC<StudioPageProps> = ({ books, base, loading, onDelete }) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | BookStatus>('all');

  const counts = useMemo(() => {
    const result: Record<'all' | BookStatus, number> = {
      all: books.length,
      published: 0,
      draft: 0,
      pending: 0,
      removed: 0,
    };
    books.forEach((book) => {
      result[book.status] += 1;
    });
    return result;
  }, [books]);

  const filteredBooks = useMemo(() => {
    const term = search.trim().toLowerCase();
    return books.filter((book) => {
      if (statusFilter !== 'all' && book.status !== statusFilter) return false;
      if (!term) return true;
      return [book.title, book.category, book.redCode, book.seriesTitle]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
    });
  }, [books, search, statusFilter]);

  const tabs: { id: 'all' | BookStatus; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'published', label: 'Published' },
    { id: 'draft', label: 'Drafts' },
    { id: 'pending', label: 'Pending' },
    { id: 'removed', label: 'Removed' },
  ];

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold sm:text-2xl">Channel content</h2>
          <p className="mt-1 text-xs text-[#777782] dark:text-[#A4A4AE]">
            Manage every book in your Redcover library, or start something new.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={`${base}/new`}
            className="inline-flex items-center gap-2 rounded-xl border border-[#DDDDE3] bg-white px-4 py-2.5 text-xs font-semibold transition-colors hover:border-[#E43136] dark:border-[#30303A] dark:bg-[#1A1A20]"
          >
            <Edit3 className="h-4 w-4 text-[#E43136]" />
            Write book
          </Link>
          <Link
            to={`${base}/upload`}
            className="inline-flex items-center gap-2 rounded-xl bg-[#E43136] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#C9272D]"
          >
            <Upload className="h-4 w-4" />
            Upload book
          </Link>
        </div>
      </div>

      <div className="rounded-2xl border border-[#E5E5EA] bg-white shadow-xs dark:border-[#25252E] dark:bg-[#15151A]">
        <div className="flex flex-col gap-3 border-b border-[#EEEEF2] p-4 dark:border-[#25252E] lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  statusFilter === tab.id
                    ? 'bg-[#202020] text-white dark:bg-white dark:text-black'
                    : 'text-[#70707B] hover:bg-[#F5F5F7] dark:text-[#A4A4AE] dark:hover:bg-[#1D1D24]'
                }`}
              >
                {tab.label} ({counts[tab.id]})
              </button>
            ))}
          </div>
          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#92929D]" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search your books..."
              className="w-full rounded-xl border border-[#DDDDE3] bg-[#FAFAFB] py-2.5 pl-9 pr-3 text-xs outline-none transition-colors focus:border-[#E43136] dark:border-[#30303A] dark:bg-[#0F0F13]"
            />
          </div>
        </div>

        {loading && books.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-20 text-xs text-[#8A8A95]">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#E43136] border-t-transparent" />
            Loading your content...
          </div>
        ) : filteredBooks.length === 0 ? (
          <div className="px-5 py-16 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFF0F1] text-[#E43136] dark:bg-[#2A1518]">
              <FileText className="h-6 w-6" />
            </div>
            <h3 className="mt-3 text-sm font-bold">
              {books.length === 0 ? 'No books yet' : 'No books match your filters'}
            </h3>
            <p className="mx-auto mt-1 max-w-sm text-xs text-[#777782] dark:text-[#A4A4AE]">
              {books.length === 0
                ? 'Upload your first PDF or write an original story to see it here.'
                : 'Try a different search term or status filter.'}
            </p>
            {books.length === 0 && (
              <Link
                to={`${base}/upload`}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#E43136] px-4 py-2.5 text-xs font-semibold text-white"
              >
                <Upload className="h-4 w-4" />
                Upload your first book
              </Link>
            )}
          </div>
        ) : (
          <>
            <div className="hidden grid-cols-[minmax(0,1fr)_110px_110px_78px_78px_168px] gap-3 border-b border-[#EEEEF2] bg-[#FAFAFB] px-5 py-2.5 text-[10px] font-bold uppercase tracking-wide text-[#8A8A95] dark:border-[#25252E] dark:bg-[#18181D] lg:grid">
              <span>Book</span>
              <span>Status</span>
              <span>Updated</span>
              <span>Views</span>
              <span>Likes</span>
              <span className="text-right">Actions</span>
            </div>
            <div className="divide-y divide-[#F1F1F4] dark:divide-[#25252E]">
              {filteredBooks.map((book) => (
                <div
                  key={book.id}
                  className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-[#FAFAFB] dark:hover:bg-[#191920] sm:px-5 lg:grid lg:grid-cols-[minmax(0,1fr)_110px_110px_78px_78px_168px] lg:items-center lg:gap-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="h-14 w-10 shrink-0 overflow-hidden rounded-md border border-[#E5E5EA] dark:border-[#30303A]">
                      <BookCover book={book} size="sm" className="h-full w-full" />
                    </div>
                    <div className="min-w-0">
                      <Link
                        to={`${base}/analytics/${book.id}`}
                        title={`Open deep analytics for ${book.title || 'this book'}`}
                        className="group inline-flex max-w-full items-center gap-1.5"
                      >
                        <span className="truncate text-sm font-semibold transition-colors group-hover:text-[#E43136]">
                          {book.title || 'Untitled book'}
                        </span>
                        <BarChart3 className="h-3.5 w-3.5 shrink-0 text-[#B0B0BA] transition-colors group-hover:text-[#E43136]" />
                      </Link>
                      <p className="mt-0.5 truncate text-[11px] text-[#8A8A95]">
                        {book.category} · {book.format === 'pdf' ? 'PDF edition' : `${book.chaptersCount || 1} chapters`}
                        {book.redCode ? ` · ${book.redCode}` : ''}
                      </p>
                      <div className="mt-1.5 flex items-center gap-3 text-[11px] text-[#8A8A95] lg:hidden">
                        <StatusBadge status={book.status} />
                        <span className="inline-flex items-center gap-1"><Eye className="h-3 w-3" />{formatNumber(book.views)}</span>
                        <span className="inline-flex items-center gap-1"><Heart className="h-3 w-3" />{formatNumber(book.likes)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="hidden lg:block">
                    <StatusBadge status={book.status} />
                  </div>
                  <div className="hidden text-xs text-[#777782] dark:text-[#A4A4AE] lg:block">
                    {formatDate(book.updatedAt)}
                  </div>
                  <div className="hidden font-mono text-xs lg:block">{formatNumber(book.views)}</div>
                  <div className="hidden font-mono text-xs lg:block">{formatNumber(book.likes)}</div>

                  <div className="flex items-center gap-1.5 lg:justify-end">
                    <Link
                      to={`${base}/upload?edit=${book.id}`}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#DDDDE3] px-3 py-2 text-[11px] font-semibold transition-colors hover:border-[#E43136] lg:flex-none lg:px-2.5 lg:py-1.5 dark:border-[#30303A]"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit
                    </Link>
                    <SiteLink
                      to={`/book/${book.id}`}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg px-3 py-2 text-[11px] font-semibold text-[#60606A] transition-colors hover:bg-[#F5F5F7] hover:text-[#202020] lg:flex-none lg:px-2 lg:py-1.5 dark:text-[#A4A4AE] dark:hover:bg-[#1D1D24]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      View
                    </SiteLink>
                    <button
                      type="button"
                      onClick={() => void onDelete(book)}
                      title="Delete book"
                      aria-label={`Delete ${book.title}`}
                      className="rounded-lg p-2 text-[#8A8A95] transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

const StudioAnalytics: React.FC<{ books: Book[]; base: string }> = ({ books, base }) => {
  const totalViews = books.reduce((sum, book) => sum + (book.views || 0), 0);
  const totalLikes = books.reduce((sum, book) => sum + (book.likes || 0), 0);
  const totalSaves = books.reduce((sum, book) => sum + (book.saves || 0), 0);
  const totalReviews = books.reduce((sum, book) => sum + (book.reviewsCount || 0), 0);
  const averageRating = books.length
    ? books.reduce((sum, book) => sum + (book.rating || 0), 0) / books.length
    : 0;
  const ranked = [...books].sort((a, b) => (b.views || 0) - (a.views || 0));
  const chartBooks = ranked.slice(0, 7);
  const maxViews = Math.max(1, ...chartBooks.map((book) => book.views || 0));

  const metrics = [
    { label: 'Total views', value: formatNumber(totalViews), icon: Eye, color: 'text-[#E43136]' },
    { label: 'Likes', value: formatNumber(totalLikes), icon: Heart, color: 'text-rose-500' },
    { label: 'Saves', value: formatNumber(totalSaves), icon: Bookmark, color: 'text-amber-500' },
    { label: 'Reviews', value: formatNumber(totalReviews), icon: MessageSquare, color: 'text-sky-500' },
  ];

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <div>
        <h2 className="font-display text-xl font-bold sm:text-2xl">Channel analytics</h2>
        <p className="mt-1 text-xs text-[#777782] dark:text-[#A4A4AE]">
          Real-time performance for your Redcover books. Average rating: {averageRating ? averageRating.toFixed(1) : '—'}.
          Select any book to open its deep analytics.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {metrics.map((metric) => {
          const Icon = metric.icon;
          return (
            <div key={metric.label} className="rounded-2xl border border-[#E5E5EA] bg-white p-4 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#70707B] dark:text-[#A4A4AE]">{metric.label}</span>
                <Icon className={`h-4 w-4 ${metric.color}`} />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold sm:text-3xl">{metric.value}</p>
            </div>
          );
        })}
      </div>

      {books.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#DDDDE3] bg-white px-5 py-16 text-center dark:border-[#30303A] dark:bg-[#15151A]">
          <BarChart3 className="mx-auto h-8 w-8 text-[#E43136]" />
          <h3 className="mt-3 text-sm font-bold">No analytics yet</h3>
          <p className="mt-1 text-xs text-[#777782] dark:text-[#A4A4AE]">
            Publish a book to start tracking views, likes, saves, and reviews.
          </p>
          <Link to={`${base}/upload`} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#E43136] px-4 py-2.5 text-xs font-semibold text-white">
            <Upload className="h-4 w-4" />
            Upload a book
          </Link>
        </div>
      ) : (
        <>
          <div className="rounded-2xl border border-[#E5E5EA] bg-white p-5 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold">Views by book</h3>
                <p className="text-[11px] text-[#8A8A95]">Your highest-viewed titles</p>
              </div>
              <Eye className="h-4 w-4 text-[#E43136]" />
            </div>
            {chartBooks.length > 0 ? (
              <div className="mt-6 flex h-64 items-end gap-3 border-b border-[#EEEEF2] pb-2 dark:border-[#25252E] sm:gap-6">
                {chartBooks.map((book) => {
                  const height = Math.max(4, Math.round(((book.views || 0) / maxViews) * 100));
                  return (
                    <Link
                      key={book.id}
                      to={`${base}/analytics/${book.id}`}
                      title={`Open deep analytics for ${book.title || 'this book'}`}
                      className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2"
                    >
                      <div
                        style={{ height: `${height}%` }}
                        className="w-full max-w-[52px] rounded-t-lg bg-gradient-to-t from-[#E43136] to-[#FF777B] transition-all group-hover:brightness-110"
                      />
                      <span className="w-full truncate text-center text-[10px] font-medium text-[#777782] transition-colors group-hover:text-[#E43136] dark:text-[#A4A4AE]">
                        {book.title || 'Untitled'}
                      </span>
                    </Link>
                  );
                })}
              </div>
            ) : null}
          </div>

          <div className="overflow-hidden rounded-2xl border border-[#E5E5EA] bg-white shadow-xs dark:border-[#25252E] dark:bg-[#15151A]">
            <div className="border-b border-[#EEEEF2] px-5 py-4 dark:border-[#25252E]">
              <h3 className="text-sm font-bold">Per-book performance</h3>
              <p className="text-[11px] text-[#8A8A95]">Views, likes, saves, and reviews for each title. Select a book for deep analytics.</p>
            </div>
            <div className="hidden grid-cols-[minmax(0,1fr)_90px_90px_90px_90px_85px] gap-3 border-b border-[#EEEEF2] bg-[#FAFAFB] px-5 py-2.5 text-[10px] font-bold uppercase tracking-wide text-[#8A8A95] dark:border-[#25252E] dark:bg-[#18181D] md:grid">
              <span>Book</span>
              <span>Views</span>
              <span>Likes</span>
              <span>Saves</span>
              <span>Reviews</span>
              <span>Rating</span>
            </div>
            <div className="divide-y divide-[#F1F1F4] dark:divide-[#25252E]">
              {ranked.map((book) => (
                <div
                  key={book.id}
                  className="flex flex-wrap items-center gap-4 px-4 py-3.5 sm:px-5 md:grid md:grid-cols-[minmax(0,1fr)_90px_90px_90px_90px_85px] md:gap-3"
                >
                  <Link
                    to={`${base}/analytics/${book.id}`}
                    title={`Open deep analytics for ${book.title || 'this book'}`}
                    className="group flex min-w-0 flex-1 basis-56 items-center gap-3"
                  >
                    <div className="h-12 w-9 shrink-0 overflow-hidden rounded-md border border-[#E5E5EA] dark:border-[#30303A]">
                      <BookCover book={book} size="sm" className="h-full w-full" />
                    </div>
                    <div className="min-w-0">
                      <p className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
                        <span className="truncate transition-colors group-hover:text-[#E43136]">
                          {book.title || 'Untitled book'}
                        </span>
                        <BarChart3 className="h-3.5 w-3.5 shrink-0 text-[#B0B0BA] transition-colors group-hover:text-[#E43136]" />
                      </p>
                      <p className="truncate text-[11px] text-[#8A8A95]">{book.category}</p>
                    </div>
                  </Link>
                  <div className="flex flex-wrap items-center gap-4 font-mono text-xs md:contents">
                    <span className="md:block"><span className="mr-1 text-[10px] text-[#8A8A95] md:hidden">Views</span>{formatNumber(book.views)}</span>
                    <span className="md:block"><span className="mr-1 text-[10px] text-[#8A8A95] md:hidden">Likes</span>{formatNumber(book.likes)}</span>
                    <span className="md:block"><span className="mr-1 text-[10px] text-[#8A8A95] md:hidden">Saves</span>{formatNumber(book.saves)}</span>
                    <span className="md:block"><span className="mr-1 text-[10px] text-[#8A8A95] md:hidden">Reviews</span>{formatNumber(book.reviewsCount)}</span>
                    <span className="md:block">{book.rating ? book.rating.toFixed(1) : '—'}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

const StudioSettings: React.FC = () => {
  const { currentUser, firebaseUser, theme, setTheme, logout } = useRedcover();
  const isDark = theme === 'dark' || theme === 'aurora' || theme === 'aurora-dark';
  const themes = [
    { id: 'light' as const, label: 'Light', icon: Sun },
    { id: 'dark' as const, label: 'Dark', icon: Moon },
    { id: 'sepia' as const, label: 'Sepia', icon: BookOpen },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <div>
        <h2 className="font-display text-xl font-bold sm:text-2xl">Studio settings</h2>
        <p className="mt-1 text-xs text-[#777782] dark:text-[#A4A4AE]">
          Manage your creator account and studio appearance.
        </p>
      </div>

      <section className="rounded-2xl border border-[#E5E5EA] bg-white p-5 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <UserAvatar user={currentUser} size="lg" />
            <div className="min-w-0">
              <h3 className="truncate font-display text-lg font-bold">
                {currentUser?.displayName || firebaseUser?.displayName || 'Creator'}
              </h3>
              <p className="truncate text-xs text-[#777782] dark:text-[#A4A4AE]">
                @{currentUser?.username || 'creator'} · {firebaseUser?.email || 'Signed in'}
              </p>
              {currentUser?.bio && (
                <p className="mt-1 line-clamp-2 text-xs text-[#777782] dark:text-[#A4A4AE]">{currentUser.bio}</p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {currentUser && (
              <SiteLink
                to={`/profile/${currentUser.uid}`}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDDDE3] px-3.5 py-2 text-xs font-semibold transition-colors hover:border-[#E43136] dark:border-[#30303A]"
              >
                <User className="h-4 w-4" />
                Public profile
              </SiteLink>
            )}
            <SiteLink
              to="/settings"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDDDE3] px-3.5 py-2 text-xs font-semibold transition-colors hover:border-[#E43136] dark:border-[#30303A]"
            >
              <Settings className="h-4 w-4" />
              Account settings
            </SiteLink>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-[#E5E5EA] bg-white p-5 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-6">
        <h3 className="text-sm font-bold">Appearance</h3>
        <p className="mt-1 text-xs text-[#777782] dark:text-[#A4A4AE]">Choose how Redcover Studio looks on this device.</p>
        <div className="mt-4 grid grid-cols-3 gap-2.5">
          {themes.map((item) => {
            const Icon = item.icon;
            const active =
              item.id === 'dark'
                ? isDark
                : item.id === 'light'
                  ? theme === 'light' || theme === 'aurora-light'
                  : theme === 'sepia';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => void setTheme(item.id)}
                className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-[#E43136] bg-[#FFF0F1] text-[#E43136] dark:bg-[#2A1518]'
                    : 'border-[#DDDDE3] hover:border-[#E43136] dark:border-[#30303A]'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-[#E5E5EA] bg-white p-5 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-6">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FFF0F1] text-[#E43136] dark:bg-[#2A1518]">
            <AlertCircle className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-bold">Uploading to Redcover</h3>
            <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-[#70707B] dark:text-[#B0B0BA]">
              <li>• PDF source files up to 25 MB are supported.</li>
              <li>• Keep the original PDF, extract readable text chapters, offer browser audio, or combine formats.</li>
              <li>• Page 1 of the PDF is captured as the cover when you do not upload a separate image.</li>
              <li>• Use <span className="font-semibold text-[#202020] dark:text-white">Save</span> to keep a draft or <span className="font-semibold text-[#202020] dark:text-white">Publish</span> to make the book live.</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-[#E5E5EA] bg-white p-5 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold">Session</h3>
            <p className="mt-1 text-xs text-[#777782] dark:text-[#A4A4AE]">Sign out of Redcover Studio on this device.</p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-2 rounded-xl border border-red-200 px-4 py-2.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 dark:border-red-900/60 dark:hover:bg-red-950/30"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>
      </section>
    </div>
  );
};

export const StudioPage: React.FC = () => {
  const {
    authInitialized,
    firebaseUser,
    currentUser,
    books,
    booksLoading,
    deleteBook,
    addToast,
    toasts,
    dismissToast,
  } = useRedcover();
  const location = useLocation();
  const navigate = useNavigate();
  const section = getStudioSection(location.pathname);
  const base = getStudioBasePath();
  const publicRedirect = getPublicRedirectPath(location.pathname, location.search);
  const [pendingUploadPdf, setPendingUploadPdf] = useState<{
    file: File;
    title: string;
    description: string;
  } | null>(null);

  useEffect(() => {
    const title = getPageTitle(section);
    document.title = `${title} · Redcover Studio`;
  }, [section]);

  useEffect(() => {
    if (publicRedirect) {
      window.location.replace(`${PUBLIC_SITE_ORIGIN}${publicRedirect}`);
    }
  }, [publicRedirect]);

  const myBooks = useMemo(() => {
    const uid = currentUser?.uid || firebaseUser?.uid;
    if (!uid) return [];
    return books
      .filter((book) => book.authorId === uid)
      .sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));
  }, [books, currentUser?.uid, firebaseUser?.uid]);

  const handleDelete = async (book: Book) => {
    if (!window.confirm(`Delete "${book.title}"? This cannot be undone.`)) return;
    try {
      await deleteBook(book.id);
      addToast(`Deleted "${book.title}".`, 'success');
    } catch (error) {
      console.error('Failed to delete book:', error);
      addToast('Could not delete that book.', 'error');
    }
  };

  if (publicRedirect) {
    return <StudioLoading />;
  }

  if (!authInitialized) {
    return <StudioLoading />;
  }

  if (!firebaseUser) {
    if (isStudioHost()) {
      return (
        <Suspense fallback={<StudioLoading />}>
          <StudioAuthPage />
        </Suspense>
      );
    }
    return (
      <Navigate
        to="/auth"
        replace
        state={{ signInRequired: true, from: `${location.pathname}${location.search}` }}
      />
    );
  }

  if (section === 'auth') {
    return (
      <Suspense fallback={<StudioLoading />}>
        <StudioAuthPage />
      </Suspense>
    );
  }

  const bookAnalyticsId = section.startsWith('analytics/')
    ? section.slice('analytics/'.length)
    : '';
  const isBookAnalyticsRoute = Boolean(bookAnalyticsId) && !bookAnalyticsId.includes('/');
  const validSections = ['', 'content', 'analytics', 'new', 'upload', 'photos-to-pdf', 'settings'];
  if (!validSections.includes(section) && !isBookAnalyticsRoute) {
    return <Navigate to={getStudioHref('/')} replace />;
  }

  const sharedProps: StudioPageProps = {
    books: myBooks,
    base,
    loading: booksLoading,
    onDelete: handleDelete,
  };

  let content: React.ReactNode;
  if (section === 'photos-to-pdf') {
    content = (
      <Suspense fallback={<StudioLoading />}>
        <StudioPhotoToPdf
          base={base}
          onUploadToBook={(file, title, description) => {
            setPendingUploadPdf({ file, title, description });
            navigate(`${base}/upload`);
          }}
        />
      </Suspense>
    );
  } else if (section === 'upload') {
    content = (
      <Suspense fallback={<StudioLoading />}>
        <CreateBookPage
          initialTab="upload"
          embedded
          prefillPdf={pendingUploadPdf}
          onPrefillPdfConsumed={() => setPendingUploadPdf(null)}
        />
      </Suspense>
    );
  } else if (section === 'new') {
    content = (
      <Suspense fallback={<StudioLoading />}>
        <CreateBookPage initialTab="new" embedded />
      </Suspense>
    );
  } else if (section === 'content') {
    content = <StudioContent {...sharedProps} />;
  } else if (isBookAnalyticsRoute) {
    const book = myBooks.find((item) => item.id === bookAnalyticsId);
    if (book) {
      content = (
        <Suspense fallback={<StudioLoading />}>
          <StudioBookAnalytics key={book.id} book={book} books={myBooks} base={base} />
        </Suspense>
      );
    } else if (booksLoading) {
      content = (
        <div className="flex min-h-[320px] items-center justify-center gap-2 text-xs text-[#8A8A95]">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#E43136] border-t-transparent" />
          Loading book analytics...
        </div>
      );
    } else {
      content = (
        <div className="mx-auto max-w-lg px-4 py-16 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFF0F1] text-[#E43136] dark:bg-[#2A1518]">
            <BarChart3 className="h-6 w-6" />
          </div>
          <h2 className="mt-3 text-sm font-bold">Book not found</h2>
          <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-[#777782] dark:text-[#A4A4AE]">
            This book is not in your catalog, or you do not have permission to view its analytics.
          </p>
          <Link
            to={`${base}/analytics`}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#E43136] px-4 py-2.5 text-xs font-semibold text-white"
          >
            Back to channel analytics
          </Link>
        </div>
      );
    }
  } else if (section === 'analytics') {
    content = <StudioAnalytics books={myBooks} base={base} />;
  } else if (section === 'settings') {
    content = <StudioSettings />;
  } else {
    content = <StudioDashboard {...sharedProps} />;
  }

  return (
    <>
      <StudioShell section={section}>{content}</StudioShell>
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
};

