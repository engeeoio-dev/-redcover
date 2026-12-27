import { httpsCallable } from 'firebase/functions';
import { functions } from './firebaseConfig';

export type BookAnalyticsRange = 7 | 30 | 90;

export interface BookAnalyticsSeriesPoint {
  date: string;
  views: number;
  likes: number;
  saves: number;
  starts: number;
  completions: number;
  reviews: number;
}

export interface BookAnalyticsWindow {
  views: number;
  likes: number;
  saves: number;
  starts: number;
  completions: number;
  reviews: number;
  activeReaders: number;
}

export interface BookAnalyticsActivity {
  id: string;
  type: string;
  at: string;
  title: string;
  detail: string;
}

export interface BookAnalyticsReview {
  id: string;
  userName: string;
  rating: number;
  text: string;
  createdAt: string;
}

export interface BookAnalyticsBucket {
  label: string;
  count: number;
}

export interface BookAnalyticsRatingBucket {
  stars: number;
  count: number;
}

export interface BookAnalyticsChapterBucket {
  chapter: number;
  count: number;
}

export interface AuthorBookAnalytics {
  generatedAt: string;
  rangeDays: BookAnalyticsRange;
  book: {
    id: string;
    title: string;
    status: string;
    format: string;
    contentType: string;
    category: string;
    language: string;
    chaptersCount: number;
    createdAt: string;
    updatedAt: string;
  };
  lifetime: {
    views: number;
    trackedViews: number;
    likes: number;
    saves: number;
    reviews: number;
    rating: number;
    startedReaders: number;
    completedReaders: number;
    avgCompletion: number;
    readingSeconds: number;
    averageReadingSeconds: number;
    bookmarks: number;
    highlights: number;
    notes: number;
  };
  rates: {
    viewToStart: number;
    startToComplete: number;
    likeRate: number;
    saveRate: number;
    reviewRate: number;
    engagedCompletionRate: number;
  };
  engagement: {
    engagedReaders: number;
    engagedWithProgress: number;
    engagedCompletedReaders: number;
    engagedAvgProgress: number;
  };
  shared: {
    total: number;
    waiting: number;
    active: number;
    ended: number;
  };
  period: BookAnalyticsWindow;
  previousPeriod: BookAnalyticsWindow;
  series: BookAnalyticsSeriesPoint[];
  progressBuckets: BookAnalyticsBucket[];
  ratingDistribution: BookAnalyticsRatingBucket[];
  chapterCompletions: BookAnalyticsChapterBucket[];
  recentReviews: BookAnalyticsReview[];
  activity: BookAnalyticsActivity[];
  truncated: {
    views: boolean;
    likes: boolean;
    saves: boolean;
    progress: boolean;
    reviews: boolean;
    sessions: boolean;
  };
}

export async function getAuthorBookAnalytics(
  bookId: string,
  rangeDays: BookAnalyticsRange
): Promise<AuthorBookAnalytics> {
  const callable = httpsCallable<
    { bookId: string; rangeDays: BookAnalyticsRange },
    AuthorBookAnalytics
  >(functions, 'getAuthorBookAnalytics');
  const response = await callable({ bookId, rangeDays });
  return response.data;
}
