import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bookmark,
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  Heart,
  Highlighter,
  MessageSquare,
  Minus,
  RefreshCw,
  Share2,
  Sparkles,
  Star,
  StickyNote,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import { Book } from '../models/types';
import { BookCover } from '../components/common/UIPrimitives';
import { getPublicSiteHref } from '../config/studio';
import {
  AuthorBookAnalytics,
  BookAnalyticsActivity,
  BookAnalyticsRange,
  getAuthorBookAnalytics,
} from '../services/firebase/bookAnalyticsService';

interface StudioBookAnalyticsProps {
  book: Book;
  books: Book[];
  base: string;
}

type ChartMetric = 'views' | 'starts' | 'completions' | 'likes' | 'saves' | 'reviews';

const RANGE_OPTIONS: { value: BookAnalyticsRange; label: string }[] = [
  { value: 7, label: '7D' },
  { value: 30, label: '30D' },
  { value: 90, label: '90D' },
];

const CHART_METRICS: { key: ChartMetric; label: string; bar: string; accent: string }[] = [
  { key: 'views', label: 'Views', bar: 'bg-[#E43136]', accent: 'text-[#E43136]' },
  { key: 'starts', label: 'Readers', bar: 'bg-amber-500', accent: 'text-amber-600' },
  { key: 'completions', label: 'Finishes', bar: 'bg-emerald-500', accent: 'text-emerald-600' },
  { key: 'likes', label: 'Likes', bar: 'bg-rose-500', accent: 'text-rose-500' },
  { key: 'saves', label: 'Saves', bar: 'bg-sky-500', accent: 'text-sky-600' },
  { key: 'reviews', label: 'Reviews', bar: 'bg-violet-500', accent: 'text-violet-600' },
];

const STATUS_STYLES: Record<string, string> = {
  published: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  draft: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  pending: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
  removed: 'bg-red-500/10 text-red-600 dark:text-red-400',
};

function formatNumber(value?: number): string {
  return Math.round(value || 0).toLocaleString();
}

function formatDate(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatShortDate(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatDateTime(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatRelativeTime(value?: string): string {
  if (!value) return '—';
  const ts = new Date(value).getTime();
  if (Number.isNaN(ts)) return '—';
  const seconds = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatDate(value);
}

function formatDuration(totalSeconds?: number): string {
  const secs = Math.max(0, Math.round(totalSeconds || 0));
  if (secs === 0) return '0m';
  const hours = Math.floor(secs / 3600);
  const minutes = Math.floor((secs % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m`;
  return `${secs}s`;
}

function clampWidth(percent: number): number {
  if (!Number.isFinite(percent) || percent <= 0) return 0;
  return Math.min(100, Math.max(2, percent));
}

const DeltaBadge: React.FC<{ current: number; previous: number; rangeDays: number }> = ({
  current,
  previous,
  rangeDays,
}) => {
  if (previous === 0 && current === 0) {
    return (
      <span
        title={`No change vs previous ${rangeDays} days`}
        className="inline-flex items-center gap-1 rounded-full bg-[#F2F2F5] px-2 py-0.5 text-[10px] font-semibold text-[#777782] dark:bg-[#24242D] dark:text-[#A4A4AE]"
      >
        <Minus className="h-2.5 w-2.5" />
        0%
      </span>
    );
  }
  if (previous === 0) {
    return (
      <span
        title={`No activity in previous ${rangeDays} days`}
        className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400"
      >
        <TrendingUp className="h-2.5 w-2.5" />
        New
      </span>
    );
  }
  const rawDelta = ((current - previous) / previous) * 100;
  const rounded = Math.round(rawDelta);
  if (rounded === 0) {
    return (
      <span
        title={`0% vs previous ${rangeDays} days`}
        className="inline-flex items-center gap-1 rounded-full bg-[#F2F2F5] px-2 py-0.5 text-[10px] font-semibold text-[#777782] dark:bg-[#24242D] dark:text-[#A4A4AE]"
      >
        <Minus className="h-2.5 w-2.5" />
        0%
      </span>
    );
  }
  const isUp = rounded > 0;
  const Icon = isUp ? TrendingUp : TrendingDown;
  return (
    <span
      title={`${isUp ? '+' : '-'}${Math.abs(rounded)}% vs previous ${rangeDays} days`}
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
        isUp
          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
          : 'bg-red-500/10 text-red-600 dark:text-red-400'
      }`}
    >
      <Icon className="h-2.5 w-2.5" />
      {Math.abs(rounded)}%
    </span>
  );
};

function activityIcon(type: string): { icon: React.ElementType; className: string } {
  switch (type) {
    case 'like':
      return { icon: Heart, className: 'bg-rose-500/10 text-rose-500' };
    case 'save':
      return { icon: Bookmark, className: 'bg-sky-500/10 text-sky-500' };
    case 'review':
      return { icon: MessageSquare, className: 'bg-violet-500/10 text-violet-500' };
    case 'start':
      return { icon: BookOpen, className: 'bg-amber-500/10 text-amber-600' };
    case 'complete':
      return { icon: CheckCircle2, className: 'bg-emerald-500/10 text-emerald-600' };
    case 'session':
      return { icon: Share2, className: 'bg-indigo-500/10 text-indigo-500' };
    default:
      return { icon: Eye, className: 'bg-[#FFF0F1] text-[#E43136] dark:bg-[#2A1518]' };
  }
}

const StudioBookAnalytics: React.FC<StudioBookAnalyticsProps> = ({ book, books, base }) => {
  const [rangeDays, setRangeDays] = useState<BookAnalyticsRange>(30);
  const [chartMetric, setChartMetric] = useState<ChartMetric>('views');
  const [data, setData] = useState<AuthorBookAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    if (data) setRefreshing(true);
    else setLoading(true);
    getAuthorBookAnalytics(book.id, rangeDays)
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((err) => {
        if (cancelled) return;
        setData(null);
        setError(err?.message || 'Could not load deep analytics for this book.');
      })
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
        setRefreshing(false);
      });
    return () => {
      cancelled = true;
    };
    // Intentionally reload when the range or refresh key changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id, rangeDays, reloadKey]);

  const activeRange = data?.rangeDays || rangeDays;
  const activeChartMetric = CHART_METRICS.find((item) => item.key === chartMetric) || CHART_METRICS[0];

  const channelViews = useMemo(() => books.reduce((sum, item) => sum + (item.views || 0), 0), [books]);
  const channelShare = useMemo(() => {
    if (!data || channelViews <= 0) return null;
    return (data.lifetime.views / channelViews) * 100;
  }, [channelViews, data]);
  const catalogRank = useMemo(() => {
    if (!data) return null;
    return books.filter((item) => (item.views || 0) > data.lifetime.views).length + 1;
  }, [books, data]);

  const chartStats = useMemo(() => {
    if (!data) return { peak: null as AuthorBookAnalytics['series'][number] | null, total: 0, max: 0 };
    let max = 0;
    let total = 0;
    let peak: AuthorBookAnalytics['series'][number] | null = null;
    data.series.forEach((point) => {
      const value = point[chartMetric];
      total += value;
      if (value > max) {
        max = value;
        peak = point;
      }
    });
    return { peak, total, max };
  }, [chartMetric, data]);

  const chartDates = useMemo(() => {
    if (!data || data.series.length === 0) return { first: '', middle: '', last: '' };
    const first = data.series[0].date;
    const last = data.series[data.series.length - 1].date;
    const middle = data.series[Math.floor(data.series.length / 2)].date;
    return { first, middle, last };
  }, [data]);

  const activeDays = useMemo(() => {
    if (!data) return 0;
    return data.series.filter((point) => point.views > 0 || point.starts > 0 || point.likes > 0 || point.saves > 0).length;
  }, [data]);

  const handleExport = () => {
    if (!data) return;
    const rows: (string | number)[][] = [
      ['Metric', 'Value'],
      ['Book', data.book.title],
      ['Book ID', data.book.id],
      ['Range days', data.rangeDays],
      ['Generated at', data.generatedAt],
      ['Lifetime qualified views', data.lifetime.views],
      ['Lifetime tracked views', data.lifetime.trackedViews],
      ['Lifetime likes', data.lifetime.likes],
      ['Lifetime saves', data.lifetime.saves],
      ['Lifetime reviews', data.lifetime.reviews],
      ['Average rating', data.lifetime.rating],
      ['Readers started', data.lifetime.startedReaders],
      ['Readers completed', data.lifetime.completedReaders],
      ['Average completion %', data.lifetime.avgCompletion],
      ['Total reading seconds', data.lifetime.readingSeconds],
      ['Average reading seconds', data.lifetime.averageReadingSeconds],
      ['Bookmarks', data.lifetime.bookmarks],
      ['Highlights', data.lifetime.highlights],
      ['Reviewer notes', data.lifetime.notes],
      ['View to start %', data.rates.viewToStart],
      ['Start to complete %', data.rates.startToComplete],
      ['Like rate %', data.rates.likeRate],
      ['Save rate %', data.rates.saveRate],
      ['Review rate %', data.rates.reviewRate],
      ['Engaged completion %', data.rates.engagedCompletionRate],
      ['Period views', data.period.views],
      ['Period new readers', data.period.starts],
      ['Period finishes', data.period.completions],
      ['Period likes', data.period.likes],
      ['Period saves', data.period.saves],
      ['Period reviews', data.period.reviews],
      [],
      ['Date', 'Views', 'New readers', 'Finishes', 'Likes', 'Saves', 'Reviews'],
      ...data.series.map((point) => [
        point.date,
        point.views,
        point.starts,
        point.completions,
        point.likes,
        point.saves,
        point.reviews,
      ]),
    ];
    const csv = rows
      .map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `redcover-analytics-${data.book.id}-${data.rangeDays}d.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  if (loading && !data) {
    return (
      <div className="mx-auto max-w-[1400px] space-y-5 px-4 py-6 sm:px-6 lg:px-8">
        <div className="flex items-center gap-2 text-xs text-[#777782]">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#E43136] border-t-transparent" />
          Building deep analytics for {book.title || 'this book'}...
        </div>
        <div className="h-36 animate-pulse rounded-2xl border border-[#E5E5EA] bg-white dark:border-[#25252E] dark:bg-[#15151A]" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, index) => (
            <div
              key={index}
              className="h-28 animate-pulse rounded-2xl border border-[#E5E5EA] bg-white dark:border-[#25252E] dark:bg-[#15151A]"
            />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-2xl border border-[#E5E5EA] bg-white dark:border-[#25252E] dark:bg-[#15151A]" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8">
        <Link
          to={`${base}/analytics`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#60606A] hover:text-[#E43136] dark:text-[#A4A4AE]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Channel analytics
        </Link>
        <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-6 text-center dark:border-red-900/40 dark:bg-red-950/20">
          <AlertTriangle className="mx-auto h-8 w-8 text-red-500" />
          <h2 className="mt-3 text-sm font-bold">Could not load book analytics</h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#777782] dark:text-[#A4A4AE]">{error}</p>
          <button
            type="button"
            onClick={() => setReloadKey((key) => key + 1)}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#E43136] px-4 py-2.5 text-xs font-semibold text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const periodTiles = [
    {
      label: 'Views',
      value: data.period.views,
      previous: data.previousPeriod.views,
      icon: Eye,
      accent: 'text-[#E43136]',
      hint: 'Qualified views',
    },
    {
      label: 'New readers',
      value: data.period.starts,
      previous: data.previousPeriod.starts,
      icon: Users,
      accent: 'text-amber-600',
      hint: `${formatNumber(data.period.activeReaders)} active`,
    },
    {
      label: 'Finishes',
      value: data.period.completions,
      previous: data.previousPeriod.completions,
      icon: CheckCircle2,
      accent: 'text-emerald-600',
      hint: 'Reached 98%+',
    },
    {
      label: 'Likes',
      value: data.period.likes,
      previous: data.previousPeriod.likes,
      icon: Heart,
      accent: 'text-rose-500',
      hint: 'Reader hearts',
    },
    {
      label: 'Saves',
      value: data.period.saves,
      previous: data.previousPeriod.saves,
      icon: Bookmark,
      accent: 'text-sky-600',
      hint: 'Added to library',
    },
    {
      label: 'Reviews',
      value: data.period.reviews,
      previous: data.previousPeriod.reviews,
      icon: MessageSquare,
      accent: 'text-violet-600',
      hint: 'Public reviews',
    },
  ];

  const lifetimeCards = [
    {
      label: 'Qualified views',
      value: formatNumber(data.lifetime.views),
      hint: `${formatNumber(data.lifetime.trackedViews)} tracked · ${
        channelShare == null ? '—' : `${channelShare.toFixed(1)}% of channel`
      }`,
      icon: Eye,
      accent: 'bg-[#FFF0F1] text-[#E43136] dark:bg-[#2A1518]',
    },
    {
      label: 'Readers started',
      value: formatNumber(data.lifetime.startedReaders),
      hint: `${formatNumber(data.lifetime.completedReaders)} finished · ${formatNumber(data.lifetime.avgCompletion)}% avg completion`,
      icon: Users,
      accent: 'bg-amber-500/10 text-amber-600',
    },
    {
      label: 'Completion rate',
      value: `${data.rates.startToComplete}%`,
      hint: `${formatNumber(data.lifetime.completedReaders)} of ${formatNumber(data.lifetime.startedReaders)} readers`,
      icon: CheckCircle2,
      accent: 'bg-emerald-500/10 text-emerald-600',
    },
    {
      label: 'Average rating',
      value: data.lifetime.rating ? data.lifetime.rating.toFixed(1) : '—',
      hint: `${formatNumber(data.lifetime.reviews)} reviews · ${data.rates.reviewRate}% review rate`,
      icon: Star,
      accent: 'bg-violet-500/10 text-violet-600',
    },
  ];

  const funnelFirst = Math.max(data.lifetime.views, data.lifetime.startedReaders, data.lifetime.completedReaders, 1);
  const funnelSteps = [
    {
      label: 'Qualified views',
      value: data.lifetime.views,
      rate: 100,
      icon: Eye,
      color: 'bg-[#E43136]',
    },
    {
      label: 'Started reading',
      value: data.lifetime.startedReaders,
      rate: data.rates.viewToStart,
      icon: BookOpen,
      color: 'bg-amber-500',
    },
    {
      label: 'Finished book',
      value: data.lifetime.completedReaders,
      rate: data.rates.startToComplete,
      icon: CheckCircle2,
      color: 'bg-emerald-500',
    },
  ];

  const engagementRates = [
    { label: 'Like rate', value: data.rates.likeRate, count: data.lifetime.likes, icon: Heart },
    { label: 'Save rate', value: data.rates.saveRate, count: data.lifetime.saves, icon: Bookmark },
    { label: 'Review rate', value: data.rates.reviewRate, count: data.lifetime.reviews, icon: MessageSquare },
  ];

  const startedReadersMax = Math.max(1, data.lifetime.startedReaders);
  const ratingTotal = data.ratingDistribution.reduce((sum, bucket) => sum + bucket.count, 0);
  const ratingsForDisplay = data.lifetime.reviews > ratingTotal ? data.lifetime.reviews : ratingTotal;
  const chartPeakLabel = chartStats.peak
    ? `${formatShortDate(chartStats.peak.date)} · ${formatNumber(chartStats.peak[chartMetric])}`
    : 'No activity';
  const chapterMax = Math.max(1, ...data.chapterCompletions.map((item) => item.count));
  const showChapterSection = book.chaptersCount > 1 || data.chapterCompletions.length > 0;
  const hasTruncated = Object.values(data.truncated).some(Boolean);

  const bestViewDay = (() => {
    let best: AuthorBookAnalytics['series'][number] | null = null;
    data.series.forEach((point) => {
      if (point.views > (best?.views || 0)) best = point;
    });
    return best as AuthorBookAnalytics['series'][number] | null;
  })();

  const insights = [
    {
      icon: CheckCircle2,
      accent: 'text-emerald-600 bg-emerald-500/10',
      title: `${data.rates.startToComplete}% of started readers finish this book`,
      detail: data.lifetime.startedReaders > 0
        ? `${formatNumber(data.lifetime.completedReaders)} of ${formatNumber(data.lifetime.startedReaders)} readers reached 98%+. Engaged readers finish at ${data.rates.engagedCompletionRate}%.`
        : 'Completion insights will appear once readers start this book.',
    },
    {
      icon: Users,
      accent: 'text-amber-600 bg-amber-500/10',
      title: `${data.rates.viewToStart}% of qualified views start reading`,
      detail: `${formatNumber(data.lifetime.startedReaders)} readers started from ${formatNumber(data.lifetime.views)} qualified views, with a ${data.rates.likeRate}% like rate and ${data.rates.saveRate}% save rate.`,
    },
    {
      icon: Clock,
      accent: 'text-sky-600 bg-sky-500/10',
      title: `Average reader reaches ${data.lifetime.avgCompletion}%`,
      detail: `${formatDuration(data.lifetime.averageReadingSeconds)} average reading time per reader · ${formatNumber(
        data.lifetime.bookmarks + data.lifetime.highlights
      )} bookmarks & highlights saved.${
        bestViewDay ? ` Best views day: ${formatShortDate(bestViewDay.date)} (${formatNumber(bestViewDay.views)}).` : ''
      }`,
    },
  ];

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={`${base}/analytics`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#60606A] transition-colors hover:text-[#E43136] dark:text-[#A4A4AE] dark:hover:text-[#FF777B]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Channel analytics
        </Link>
        <span className="text-[11px] text-[#8A8A95]">Updated {formatDateTime(data.generatedAt)}</span>
      </div>

      <section className="relative overflow-hidden rounded-2xl border border-[#E5E5EA] bg-white p-5 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[#E43136]/10 blur-3xl" />
        <div className="relative flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <div className="h-28 w-20 shrink-0 overflow-hidden rounded-xl border border-[#E5E5EA] shadow-sm dark:border-[#30303A]">
              <BookCover book={book} size="sm" className="h-full w-full" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                    STATUS_STYLES[book.status] || STATUS_STYLES.draft
                  }`}
                >
                  {book.status}
                </span>
                {book.redCode ? (
                  <span className="rounded bg-[#E43136] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                    {book.redCode}
                  </span>
                ) : null}
                <span className="text-[10px] font-semibold uppercase tracking-wide text-[#8A8A95]">
                  {book.category || 'Uncategorized'}
                </span>
              </div>
              <h2 className="mt-1.5 font-display text-2xl font-bold sm:text-3xl">
                {book.title || 'Untitled book'}
              </h2>
              <p className="mt-1 text-xs text-[#777782] dark:text-[#A4A4AE]">
                Deep analytics · {book.format === 'pdf' ? 'PDF edition' : `${book.chaptersCount || 1} chapters`}
                {catalogRank ? ` · #${catalogRank} in your catalog` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-[#DDDDE3] bg-[#FAFAFB] p-1 dark:border-[#30303A] dark:bg-[#0F0F13]">
              {RANGE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setRangeDays(option.value)}
                  className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                    rangeDays === option.value
                      ? 'bg-white text-[#202020] shadow-xs dark:bg-[#24242D] dark:text-white'
                      : 'text-[#777782] hover:text-[#202020] dark:text-[#A4A4AE] dark:hover:text-white'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setReloadKey((key) => key + 1)}
              disabled={refreshing}
              title="Refresh analytics"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDDDE3] bg-white px-3 py-2 text-[11px] font-semibold transition-colors hover:border-[#E43136] disabled:opacity-60 dark:border-[#30303A] dark:bg-[#1A1A20]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDDDE3] bg-white px-3 py-2 text-[11px] font-semibold transition-colors hover:border-[#E43136] dark:border-[#30303A] dark:bg-[#1A1A20]"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
            <a
              href={getPublicSiteHref(`/book/${book.id}`)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#E43136] px-3 py-2 text-[11px] font-semibold text-white transition-colors hover:bg-[#C9272D]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              View book
            </a>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {lifetimeCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-2xl border border-[#E5E5EA] bg-white p-4 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#70707B] dark:text-[#A4A4AE]">{card.label}</span>
                <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${card.accent}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2 font-mono text-2xl font-bold tracking-tight sm:text-3xl">{card.value}</p>
              <p className="mt-1 text-[11px] text-[#8A8A95] dark:text-[#858590]">{card.hint}</p>
            </div>
          );
        })}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold">Last {activeRange} days</h3>
            <p className="text-[11px] text-[#8A8A95]">
              Compared with the previous {activeRange} days · {activeDays} active days in this period
            </p>
          </div>
          <span className="rounded-full border border-[#E5E5EA] px-2.5 py-1 text-[10px] font-semibold text-[#70707B] dark:border-[#30303A] dark:text-[#A4A4AE]">
            {formatNumber(data.period.activeReaders)} active readers
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {periodTiles.map((tile) => {
            const Icon = tile.icon;
            return (
              <div
                key={tile.label}
                className="rounded-2xl border border-[#E5E5EA] bg-white p-4 shadow-xs dark:border-[#25252E] dark:bg-[#15151A]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#70707B] dark:text-[#A4A4AE]">{tile.label}</span>
                  <Icon className={`h-4 w-4 ${tile.accent}`} />
                </div>
                <p className="mt-2 font-mono text-2xl font-bold">{formatNumber(tile.value)}</p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                  <DeltaBadge current={tile.value} previous={tile.previous} rangeDays={activeRange} />
                  <span className="text-[10px] text-[#8A8A95]">{tile.hint}</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-[#E5E5EA] bg-white p-5 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold">
              <BarChart3 className="h-4 w-4 text-[#E43136]" />
              Daily activity
            </h3>
            <p className="mt-1 text-[11px] text-[#8A8A95]">
              {activeChartMetric.label} · {formatNumber(chartStats.total)} total · Peak {chartPeakLabel}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {CHART_METRICS.map((metric) => (
              <button
                key={metric.key}
                type="button"
                onClick={() => setChartMetric(metric.key)}
                className={`rounded-lg px-2.5 py-1.5 text-[10px] font-semibold transition-colors ${
                  chartMetric === metric.key
                    ? 'bg-[#202020] text-white dark:bg-white dark:text-[#141418]'
                    : 'bg-[#F5F5F7] text-[#70707B] hover:text-[#202020] dark:bg-[#1D1D24] dark:text-[#A4A4AE] dark:hover:text-white'
                }`}
              >
                {metric.label}
              </button>
            ))}
          </div>
        </div>

        {chartStats.max === 0 ? (
          <div className="mt-6 flex h-52 flex-col items-center justify-center rounded-xl border border-dashed border-[#DDDDE3] text-center dark:border-[#30303A]">
            <BarChart3 className="h-7 w-7 text-[#C6C6CF]" />
            <p className="mt-2 text-xs font-semibold">No {activeChartMetric.label.toLowerCase()} in this period</p>
            <p className="mt-1 text-[11px] text-[#8A8A95]">Switch range or check back after readers engage.</p>
          </div>
        ) : (
          <div className="mt-5">
            <div className="relative h-56">
              <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
                {[100, 75, 50, 25, 0].map((tick) => (
                  <div key={tick} className="flex items-center gap-2">
                    <span className="w-6 shrink-0 text-right font-mono text-[9px] text-[#A0A0AA]">
                      {Math.round((chartStats.max * tick) / 100)}
                    </span>
                    <div className="h-px flex-1 bg-[#F1F1F4] dark:bg-[#25252E]" />
                  </div>
                ))}
              </div>
              <div className="relative ml-8 flex h-full items-end gap-[2px] border-b border-[#E5E5EA] pb-0 dark:border-[#30303A] sm:gap-1">
                {data.series.map((point) => {
                  const value = point[chartMetric];
                  const height = chartStats.max > 0 ? (value / chartStats.max) * 100 : 0;
                  return (
                    <div
                      key={point.date}
                      title={`${formatShortDate(point.date)} · ${formatNumber(value)} ${activeChartMetric.label.toLowerCase()}`}
                      className="group relative flex h-full min-w-0 flex-1 items-end"
                    >
                      <div
                        style={{ height: `${value > 0 ? Math.max(3, height) : 0}%` }}
                        className={`w-full rounded-t-[3px] transition-all group-hover:brightness-110 ${
                          value > 0 ? activeChartMetric.bar : 'bg-transparent'
                        } ${value > 0 ? 'opacity-85 group-hover:opacity-100' : ''}`}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="ml-8 mt-2 flex justify-between text-[10px] text-[#8A8A95]">
              <span>{formatShortDate(chartDates.first)}</span>
              <span>{formatShortDate(chartDates.middle)}</span>
              <span>{formatShortDate(chartDates.last)}</span>
            </div>
          </div>
        )}
      </section>

      <section className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {insights.map((insight) => {
          const Icon = insight.icon;
          return (
            <div
              key={insight.title}
              className="rounded-2xl border border-[#E5E5EA] bg-white p-4 shadow-xs dark:border-[#25252E] dark:bg-[#15151A]"
            >
              <div className="flex items-start gap-3">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${insight.accent}`}>
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold leading-snug">{insight.title}</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#777782] dark:text-[#A4A4AE]">
                    {insight.detail}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <div className="rounded-2xl border border-[#E5E5EA] bg-white p-5 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold">
                <Sparkles className="h-4 w-4 text-[#E43136]" />
                Audience funnel
              </h3>
              <p className="mt-1 text-[11px] text-[#8A8A95]">From qualified view to completed book</p>
            </div>
            <span className="text-[10px] font-semibold text-[#8A8A95]">
              {data.rates.viewToStart}% view → start
            </span>
          </div>
          <div className="mt-5 space-y-5">
            {funnelSteps.map((step, index) => {
              const Icon = step.icon;
              const width = clampWidth((step.value / funnelFirst) * 100);
              return (
                <div key={step.label}>
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2 text-xs font-semibold">
                      <Icon className="h-3.5 w-3.5 text-[#8A8A95]" />
                      {step.label}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold">{formatNumber(step.value)}</span>
                      {index > 0 ? (
                        <span className="rounded-full bg-[#F5F5F7] px-2 py-0.5 text-[10px] font-semibold text-[#70707B] dark:bg-[#24242D] dark:text-[#A4A4AE]">
                          {step.rate}% step conversion
                        </span>
                      ) : null}
                    </span>
                  </div>
                  <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-[#F1F1F4] dark:bg-[#25252E]">
                    <div className={`h-full rounded-full ${step.color}`} style={{ width: `${width}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3 rounded-xl bg-[#FAFAFB] p-3 dark:bg-[#18181D]">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#8A8A95]">Start → finish</p>
              <p className="mt-0.5 font-mono text-lg font-bold">{data.rates.startToComplete}%</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#8A8A95]">Engaged readers</p>
              <p className="mt-0.5 font-mono text-lg font-bold">{formatNumber(data.engagement.engagedReaders)}</p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-[#E5E5EA] bg-white p-5 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold">
                <Heart className="h-4 w-4 text-rose-500" />
                Engagement quality
              </h3>
              <p className="mt-1 text-[11px] text-[#8A8A95]">How readers react after discovering this book</p>
            </div>
          </div>

          <div className="mt-5 space-y-4">
            {engagementRates.map((rate) => {
              const Icon = rate.icon;
              return (
                <div key={rate.label}>
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="flex items-center gap-2 font-medium">
                      <Icon className="h-3.5 w-3.5 text-[#8A8A95]" />
                      {rate.label}
                    </span>
                    <span className="font-mono text-xs font-bold">
                      {rate.value}% <span className="font-sans font-normal text-[#8A8A95]">({formatNumber(rate.count)})</span>
                    </span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#F1F1F4] dark:bg-[#25252E]">
                    <div
                      className="h-full rounded-full bg-[#E43136]"
                      style={{ width: `${clampWidth(rate.value)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-[#EEEEF2] bg-[#FAFAFB] p-3 dark:border-[#25252E] dark:bg-[#18181D]">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#8A8A95]">Engaged completion</p>
              <p className="mt-1 font-mono text-xl font-bold">{data.rates.engagedCompletionRate}%</p>
              <p className="mt-1 text-[10px] leading-relaxed text-[#8A8A95]">
                {formatNumber(data.engagement.engagedCompletedReaders)} of {formatNumber(
                  data.engagement.engagedWithProgress
                )} readers with progress · avg {data.engagement.engagedAvgProgress}%
              </p>
            </div>
            <div className="rounded-xl border border-[#EEEEF2] bg-[#FAFAFB] p-3 dark:border-[#25252E] dark:bg-[#18181D]">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-[#8A8A95]">
                <Share2 className="h-3 w-3" />
                Shared reading
              </p>
              <p className="mt-1 font-mono text-xl font-bold">{formatNumber(data.shared.total)}</p>
              <p className="mt-1 text-[10px] leading-relaxed text-[#8A8A95]">
                {formatNumber(data.shared.active)} active · {formatNumber(data.shared.ended)} ended · {formatNumber(
                  data.shared.waiting
                )} waiting
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <div className="rounded-2xl border border-[#E5E5EA] bg-white p-5 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-6">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold">
              <BookOpen className="h-4 w-4 text-amber-600" />
              Reading depth
            </h3>
            <p className="mt-1 text-[11px] text-[#8A8A95]">Where readers stop, how long they stay, and what they annotate</p>
          </div>

          <div className="mt-5 space-y-3.5">
            {data.progressBuckets.map((bucket, index) => {
              const colors = ['bg-sky-500', 'bg-blue-500', 'bg-indigo-500', 'bg-amber-500', 'bg-emerald-500'];
              const percent = data.lifetime.startedReaders
                ? (bucket.count / startedReadersMax) * 100
                : 0;
              return (
                <div key={bucket.label}>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium">{bucket.label}</span>
                    <span className="font-mono text-[11px] font-semibold">
                      {formatNumber(bucket.count)}
                      <span className="ml-1 font-sans font-normal text-[#8A8A95]">({Math.round(percent)}%)</span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#F1F1F4] dark:bg-[#25252E]">
                    <div
                      className={`h-full rounded-full ${colors[index] || colors[0]}`}
                      style={{ width: `${bucket.count ? clampWidth(percent) : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-5 grid grid-cols-3 gap-3 border-t border-[#EEEEF2] pt-4 dark:border-[#25252E]">
            <div>
              <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-[#8A8A95]">
                <Clock className="h-3 w-3" />
                Avg time
              </p>
              <p className="mt-1 font-mono text-base font-bold">{formatDuration(data.lifetime.averageReadingSeconds)}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#8A8A95]">Total time</p>
              <p className="mt-1 font-mono text-base font-bold">{formatDuration(data.lifetime.readingSeconds)}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#8A8A95]">Avg progress</p>
              <p className="mt-1 font-mono text-base font-bold">{data.lifetime.avgCompletion}%</p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-3">
            <div className="flex items-center gap-2 rounded-xl border border-[#EEEEF2] px-3 py-2.5 dark:border-[#25252E]">
              <Bookmark className="h-3.5 w-3.5 text-sky-500" />
              <div>
                <p className="font-mono text-xs font-bold">{formatNumber(data.lifetime.bookmarks)}</p>
                <p className="text-[9px] text-[#8A8A95]">Bookmarks</p>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-[#EEEEF2] px-3 py-2.5 dark:border-[#25252E]">
              <Highlighter className="h-3.5 w-3.5 text-amber-500" />
              <div>
                <p className="font-mono text-xs font-bold">{formatNumber(data.lifetime.highlights)}</p>
                <p className="text-[9px] text-[#8A8A95]">Highlights</p>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-[#EEEEF2] px-3 py-2.5 dark:border-[#25252E]">
              <StickyNote className="h-3.5 w-3.5 text-violet-500" />
              <div>
                <p className="font-mono text-xs font-bold">{formatNumber(data.lifetime.notes)}</p>
                <p className="text-[9px] text-[#8A8A95]">Reader notes</p>
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-[#E5E5EA] bg-white p-5 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold">
                <Star className="h-4 w-4 text-amber-500" />
                Ratings & reviews
              </h3>
              <p className="mt-1 text-[11px] text-[#8A8A95]">Reader sentiment and recent public feedback</p>
            </div>
            <div className="text-right">
              <p className="font-mono text-2xl font-bold">{data.lifetime.rating ? data.lifetime.rating.toFixed(1) : '—'}</p>
              <div className="mt-0.5 flex justify-end gap-0.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    className={`h-3 w-3 ${
                      data.lifetime.rating >= star
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-[#D5D5DC]'
                    }`}
                  />
                ))}
              </div>
              <p className="mt-1 text-[10px] text-[#8A8A95]">
                {formatNumber(ratingsForDisplay)} {ratingsForDisplay === 1 ? 'review' : 'reviews'}
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-2.5">
            {data.ratingDistribution.map((bucket) => {
              const width = ratingTotal > 0 ? (bucket.count / ratingTotal) * 100 : 0;
              return (
                <div key={bucket.stars} className="flex items-center gap-2">
                  <span className="flex w-7 shrink-0 items-center gap-0.5 text-[10px] font-semibold text-[#70707B]">
                    {bucket.stars} <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
                  </span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#F1F1F4] dark:bg-[#25252E]">
                    <div
                      className="h-full rounded-full bg-amber-400"
                      style={{ width: `${bucket.count ? clampWidth(width) : 0}%` }}
                    />
                  </div>
                  <span className="w-7 shrink-0 text-right font-mono text-[10px] text-[#70707B]">
                    {formatNumber(bucket.count)}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="mt-5 border-t border-[#EEEEF2] pt-4 dark:border-[#25252E]">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold">Recent reviews</h4>
              <Link
                to={`${base}/analytics`}
                className="text-[10px] font-semibold text-[#E43136] hover:underline"
              >
                Channel overview
              </Link>
            </div>
            {data.recentReviews.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-[#DDDDE3] px-3 py-5 text-center text-[11px] text-[#8A8A95] dark:border-[#30303A]">
                No public reviews yet. Reader feedback will appear here.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                {data.recentReviews.map((review) => (
                  <div key={review.id} className="rounded-xl border border-[#EEEEF2] p-3 dark:border-[#25252E]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold">{review.userName}</span>
                      <span className="shrink-0 text-[10px] text-[#8A8A95]" title={formatDateTime(review.createdAt)}>
                        {formatRelativeTime(review.createdAt)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-0.5">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Star
                          key={star}
                          className={`h-2.5 w-2.5 ${
                            review.rating >= star
                              ? 'fill-amber-400 text-amber-400'
                              : 'text-[#D5D5DC]'
                          }`}
                        />
                      ))}
                    </div>
                    <p
                      title={review.text}
                      className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-[#60606A] dark:text-[#B0B0BA]"
                    >
                      {review.text}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <section className={`grid grid-cols-1 gap-5 ${showChapterSection ? 'xl:grid-cols-2' : ''}`}>
        {showChapterSection ? (
          <div className="rounded-2xl border border-[#E5E5EA] bg-white p-5 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-6">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Chapter completion
                </h3>
                <p className="mt-1 text-[11px] text-[#8A8A95]">
                  Readers who completed each chapter, based on saved reading progress
                </p>
              </div>
            </div>
            {data.chapterCompletions.length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed border-[#DDDDE3] px-4 py-8 text-center text-[11px] text-[#8A8A95] dark:border-[#30303A]">
                Chapter-level completions will appear when readers finish chapters in the reader.
              </p>
            ) : (
              <>
                <div className="mt-5 space-y-3">
                  {data.chapterCompletions.slice(0, 12).map((item) => (
                    <div key={item.chapter} className="flex items-center gap-3">
                      <span className="w-16 shrink-0 text-[10px] font-semibold text-[#70707B]">
                        Chapter {item.chapter}
                      </span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#F1F1F4] dark:bg-[#25252E]">
                        <div
                          className="h-full rounded-full bg-emerald-500"
                          style={{ width: `${clampWidth((item.count / chapterMax) * 100)}%` }}
                        />
                      </div>
                      <span className="w-12 shrink-0 text-right font-mono text-[10px] text-[#70707B]">
                        {formatNumber(item.count)}
                      </span>
                    </div>
                  ))}
                </div>
                {data.chapterCompletions.length > 12 ? (
                  <p className="mt-3 text-[10px] text-[#8A8A95]">
                    Showing first 12 of {data.chapterCompletions.length} chapters with completion data.
                  </p>
                ) : null}
              </>
            )}
          </div>
        ) : null}

        <div className="rounded-2xl border border-[#E5E5EA] bg-white p-5 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-6">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold">
              <Activity className="h-4 w-4 text-[#E43136]" />
              Recent reader activity
            </h3>
            <p className="mt-1 text-[11px] text-[#8A8A95]">Latest views, engagement, reading progress, and shared sessions</p>
          </div>
          {data.activity.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-[#DDDDE3] px-4 py-8 text-center text-[11px] text-[#8A8A95] dark:border-[#30303A]">
              No tracked activity in the last 90 days.
            </p>
          ) : (
            <div className="mt-4 divide-y divide-[#F1F1F4] dark:divide-[#25252E]">
              {data.activity.map((item: BookAnalyticsActivity) => {
                const meta = activityIcon(item.type);
                const Icon = meta.icon;
                return (
                  <div key={item.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${meta.className}`}>
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold">{item.title}</p>
                      <p className="mt-0.5 truncate text-[11px] text-[#8A8A95]">{item.detail}</p>
                    </div>
                    <span
                      className="shrink-0 text-[10px] text-[#8A8A95]"
                      title={formatDateTime(item.at)}
                    >
                      {formatRelativeTime(item.at)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {hasTruncated ? (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[11px] text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Some event-based metrics are capped per data source (5,000 views/likes/saves/progress records, 1,000 reviews/sessions).
            Lifetime totals still use the book counters.
          </span>
        </div>
      ) : null}

      <p className="pb-2 text-[10px] leading-relaxed text-[#8A8A95]">
        Qualified views count unique signed-in readers who reach page three. Reading progress and annotations are aggregated
        without exposing private reader identities. Last synced {formatDateTime(data.generatedAt)}.
      </p>
    </div>
  );
};

export default StudioBookAnalytics;
