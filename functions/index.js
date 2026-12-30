const { initializeApp } = require('firebase-admin/app');
const crypto = require('crypto');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldPath, FieldValue, Timestamp } = require('firebase-admin/firestore');
const { getDatabase } = require('firebase-admin/database');
const { getStorage } = require('firebase-admin/storage');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { onDocumentCreated, onDocumentUpdated, onDocumentWritten } = require('firebase-functions/v2/firestore');
const { beforeUserCreated } = require('firebase-functions/v2/identity');
const { setGlobalOptions } = require('firebase-functions/v2');
const { defineSecret } = require('firebase-functions/params');

const CF_TURN_KEY_ID = defineSecret('CF_TURN_KEY_ID');
const CF_TURN_API_TOKEN = defineSecret('CF_TURN_API_TOKEN');

initializeApp();
setGlobalOptions({ region: 'us-central1', maxInstances: 10 });

const PROJECT_ID = process.env.GCLOUD_PROJECT || 'red-cover';
const DATABASE_ID = process.env.FIRESTORE_DATABASE_ID || 'ai-studio-redcover-ec164fd1-8554-4ddc-a224-0e1a0561d823';
const STORAGE_BUCKET = process.env.FIREBASE_STORAGE_BUCKET || 'red-cover.firebasestorage.app';
const OWNER_EMAIL = 'pangoworld01@gmail.com';
const auth = getAuth();
const db = getFirestore(undefined, DATABASE_ID);
const defaultDb = getFirestore();
const PERMISSIONS = {
  administrator: ['hq:overview', 'users:view', 'content:books', 'moderation:reports', 'health:read', 'audit:read', 'analytics:read', 'membership:read', 'support:read'],
  moderator: ['hq:overview', 'moderation:reports'],
  content_manager: ['hq:overview', 'content:books'],
  community_manager: ['hq:overview', 'community:manage', 'moderation:reports'],
  support_staff: ['hq:overview', 'support:read'],
};
const MAX_EVENT_MESSAGE = 400;
// Long enough for PDF.js range requests while remaining short-lived.
const SIGNED_READ_TTL_MS = 15 * 60 * 1000;

async function aggregateCount(query) {
  const result = await query.count().get();
  return Number(result.data().count || 0);
}

exports.recordQualifiedBookView = onCall({ region: 'us-central1' }, async (request) => {
  const uid = request.auth?.uid;
  const bookId = safeId(request.data?.bookId);
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in to record a view.');
  if (!bookId) throw new HttpsError('invalid-argument', 'Invalid book ID.');
  const bookRef = db.collection('books').doc(bookId);
  const viewRef = db.collection('bookViews').doc(`${uid}_${bookId}`);
  return db.runTransaction(async (tx) => {
    const [book, view] = await Promise.all([tx.get(bookRef), tx.get(viewRef)]);
    if (!book.exists || book.get('status') !== 'published') throw new HttpsError('not-found', 'Published book not found.');
    if (view.exists) return { counted: false };
    tx.create(viewRef, { id: viewRef.id, userId: uid, bookId, authorId: book.get('authorId'), createdAt: FieldValue.serverTimestamp() });
    tx.update(bookRef, { views: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() });
    return { counted: true };
  });
});

exports.getAuthorBookAnalytics = onCall({ region: 'us-central1', timeoutSeconds: 60 }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in to view book analytics.');
  const bookId = safeId(request.data?.bookId);
  if (!bookId) throw new HttpsError('invalid-argument', 'Invalid book ID.');
  const requestedRange = Number(request.data?.rangeDays);
  const rangeDays = [7, 30, 90].includes(requestedRange) ? requestedRange : 30;

  const bookSnap = await db.collection('books').doc(bookId).get();
  if (!bookSnap.exists) throw new HttpsError('not-found', 'Book not found.');
  const canRead = bookSnap.get('authorId') === uid
    || request.auth.token?.hqRole === 'owner'
    || request.auth.token?.email === OWNER_EMAIL;
  if (!canRead) throw new HttpsError('permission-denied', 'Only this book author can view its analytics.');

  const DOC_LIMIT = 5000;
  const [viewsSnap, likesSnap, savesSnap, progressSnap, reviewsSnap, sessionsSnap] = await Promise.all([
    db.collection('bookViews').where('bookId', '==', bookId).limit(DOC_LIMIT).get(),
    db.collection('likes').where('bookId', '==', bookId).limit(DOC_LIMIT).get(),
    db.collection('saves').where('bookId', '==', bookId).limit(DOC_LIMIT).get(),
    db.collection('readingProgress').where('bookId', '==', bookId).limit(DOC_LIMIT).get(),
    db.collection('reviews').where('bookId', '==', bookId).limit(1000).get(),
    db.collection('readingSessions').where('bookId', '==', bookId).limit(1000).get(),
  ]);

  const viewDocs = viewsSnap.docs;
  const likeDocs = likesSnap.docs;
  const saveDocs = savesSnap.docs;
  const progressDocs = progressSnap.docs;
  const reviewDocs = reviewsSnap.docs;
  const sessionDocs = sessionsSnap.docs;
  const publicReviewDocs = reviewDocs.filter((doc) => doc.get('visibility') !== 'hidden');

  const toMillis = (value) => {
    if (!value) return null;
    if (typeof value.toMillis === 'function') return value.toMillis();
    if (value instanceof Date) return value.getTime();
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    const parsed = Date.parse(String(value));
    return Number.isFinite(parsed) ? parsed : null;
  };
  const docMillis = (doc, field = 'createdAt') => toMillis(doc.get(field));
  const asIso = (value) => {
    const ms = toMillis(value);
    return ms == null ? '' : new Date(ms).toISOString();
  };
  const safeNumber = (value) => Math.max(0, Math.round(Number(value) || 0));
  const round1 = (value) => Math.round((Number(value) || 0) * 10) / 10;
  const average = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);

  const now = Date.now();
  const DAY = 86400000;
  const nowDate = new Date(now);
  const todayStart = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate());
  const seriesStart = todayStart - (rangeDays - 1) * DAY;
  const previousStart = seriesStart - rangeDays * DAY;

  const seriesDates = Array.from({ length: rangeDays }, (_, index) =>
    new Date(seriesStart + index * DAY).toISOString().slice(0, 10)
  );
  const seriesMap = new Map(seriesDates.map((date) => [date, {
    date, views: 0, likes: 0, saves: 0, starts: 0, completions: 0, reviews: 0,
  }]));
  const emptyWindow = () => ({ views: 0, likes: 0, saves: 0, starts: 0, completions: 0, reviews: 0, activeReaders: 0 });
  const period = emptyWindow();
  const previousPeriod = emptyWindow();
  const activity = [];

  const trackEvent = (ts, key) => {
    if (ts == null) return;
    if (ts >= seriesStart) {
      const row = seriesMap.get(new Date(ts).toISOString().slice(0, 10));
      if (row && key in row) row[key] += 1;
      period[key] += 1;
    } else if (ts >= previousStart && ts < seriesStart) {
      previousPeriod[key] += 1;
    }
  };
  const pushActivity = (type, ts, title, detail, docId) => {
    if (ts == null || ts < now - 90 * DAY) return;
    activity.push({
      id: `${type}_${docId || ts}`,
      type,
      at: new Date(ts).toISOString(),
      title: safeText(title, 140),
      detail: safeText(detail, 220),
    });
  };

  const viewUsers = new Set();
  const likeUsers = new Set();
  const saveUsers = new Set();
  viewDocs.forEach((doc) => {
    const userId = safeId(doc.get('userId'));
    if (userId) viewUsers.add(userId);
    const ts = docMillis(doc);
    trackEvent(ts, 'views');
    pushActivity('view', ts, 'Qualified view', 'A signed-in reader reached page three', doc.id);
  });
  likeDocs.forEach((doc) => {
    const userId = safeId(doc.get('userId'));
    if (userId) likeUsers.add(userId);
    const ts = docMillis(doc);
    trackEvent(ts, 'likes');
    pushActivity('like', ts, 'New like', 'A reader liked this book', doc.id);
  });
  saveDocs.forEach((doc) => {
    const userId = safeId(doc.get('userId'));
    if (userId) saveUsers.add(userId);
    const ts = docMillis(doc);
    trackEvent(ts, 'saves');
    pushActivity('save', ts, 'Saved to library', 'A reader added this book to their library', doc.id);
  });

  let ratingSum = 0;
  const ratingCounts = [0, 0, 0, 0, 0];
  publicReviewDocs.forEach((doc) => {
    const rating = Math.min(5, Math.max(1, Math.round(Number(doc.get('rating')) || 1)));
    ratingSum += rating;
    ratingCounts[rating - 1] += 1;
    const ts = docMillis(doc);
    trackEvent(ts, 'reviews');
    const reviewer = safeText(doc.get('userName') || 'Reader', 60);
    pushActivity('review', ts, `${rating}★ review`, reviewer, doc.id);
  });

  const progressByUser = new Map();
  const progressBuckets = [0, 0, 0, 0, 0];
  const chapterCompletionCounts = new Map();
  let completionSum = 0;
  let totalReadingSeconds = 0;
  let totalBookmarks = 0;
  let totalHighlights = 0;
  let readersWithNotes = 0;

  progressDocs.forEach((doc) => {
    const data = doc.data();
    const percentage = Math.min(100, Math.max(0, Number(data.percentage) || 0));
    const userId = safeId(data.userId) || doc.id;
    completionSum += percentage;
    if (percentage >= 98) progressBuckets[4] += 1;
    else if (percentage > 75) progressBuckets[3] += 1;
    else if (percentage > 50) progressBuckets[2] += 1;
    else if (percentage > 25) progressBuckets[1] += 1;
    else progressBuckets[0] += 1;

    let parsedNote = null;
    if (typeof data.bookmarkNote === 'string' && data.bookmarkNote.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(data.bookmarkNote);
        if (parsed && typeof parsed === 'object') parsedNote = parsed;
      } catch {}
    }
    let readerSeconds = 0;
    if (parsedNote) {
      const seconds = Number(parsedNote.readingSeconds);
      if (Number.isFinite(seconds) && seconds > 0) readerSeconds = Math.min(10 * 86400, seconds);
      totalReadingSeconds += readerSeconds;
      if (Array.isArray(parsedNote.bookmarks)) totalBookmarks += parsedNote.bookmarks.length;
      if (Array.isArray(parsedNote.highlights)) totalHighlights += parsedNote.highlights.length;
      if (typeof parsedNote.note === 'string' && parsedNote.note.trim()) readersWithNotes += 1;
      if (Array.isArray(parsedNote.completedChapters)) {
        const uniqueChapters = new Set();
        parsedNote.completedChapters.forEach((chapterValue) => {
          const chapter = Math.round(Number(chapterValue));
          if (Number.isInteger(chapter) && chapter >= 1 && chapter <= 10000) uniqueChapters.add(chapter);
        });
        uniqueChapters.forEach((chapter) => {
          chapterCompletionCounts.set(chapter, (chapterCompletionCounts.get(chapter) || 0) + 1);
        });
      }
    }
    progressByUser.set(userId, { percentage, readerSeconds });

    const createdTs = docMillis(doc, 'createdAt');
    const updatedTs = docMillis(doc, 'updatedAt');
    trackEvent(createdTs, 'starts');
    pushActivity('start', createdTs, 'Reader started', 'New reading progress record', doc.id);
    if (updatedTs != null) {
      if (updatedTs >= seriesStart) period.activeReaders += 1;
      else if (updatedTs >= previousStart && updatedTs < seriesStart) previousPeriod.activeReaders += 1;
    }
    if (percentage >= 98) {
      trackEvent(updatedTs, 'completions');
      pushActivity('complete', updatedTs, 'Book finished', 'A reader reached 98% or more', doc.id);
    }
  });

  const sessionStatus = { waiting: 0, active: 0, ended: 0 };
  sessionDocs.forEach((doc) => {
    const status = String(doc.get('status') || '');
    if (status in sessionStatus) sessionStatus[status] += 1;
    const ts = docMillis(doc);
    pushActivity('session', ts, 'Co-reading session', `${status || 'session'} · shared reading`, doc.id);
  });

  const startedReaders = progressDocs.length;
  const completedReaders = progressBuckets[4];
  const avgCompletion = startedReaders ? round1(completionSum / startedReaders) : 0;
  const averageReadingSeconds = startedReaders ? Math.round(totalReadingSeconds / startedReaders) : 0;

  const engagedUsers = new Set([...likeUsers, ...saveUsers]);
  const engagedProgress = [];
  engagedUsers.forEach((userId) => {
    const progress = progressByUser.get(userId);
    if (progress) engagedProgress.push(progress.percentage);
  });
  const engagedCompletedReaders = engagedProgress.filter((value) => value >= 98).length;
  const engagedAvgProgress = engagedProgress.length ? round1(average(engagedProgress)) : 0;

  const lifetimeViews = Math.max(safeNumber(bookSnap.get('views')), viewDocs.length);
  const lifetimeLikes = Math.max(safeNumber(bookSnap.get('likes')), likeDocs.length);
  const lifetimeSaves = Math.max(safeNumber(bookSnap.get('saves')), saveDocs.length);
  const lifetimeReviews = Math.max(safeNumber(bookSnap.get('reviewsCount')), publicReviewDocs.length);
  const computedRating = publicReviewDocs.length ? ratingSum / publicReviewDocs.length : 0;
  const storedRating = Number(bookSnap.get('rating'));
  const rating = Number.isFinite(storedRating) && storedRating > 0 ? storedRating : computedRating;

  const rates = {
    viewToStart: lifetimeViews ? round1((startedReaders / lifetimeViews) * 100) : 0,
    startToComplete: startedReaders ? round1((completedReaders / startedReaders) * 100) : 0,
    likeRate: lifetimeViews ? round1((lifetimeLikes / lifetimeViews) * 100) : 0,
    saveRate: lifetimeViews ? round1((lifetimeSaves / lifetimeViews) * 100) : 0,
    reviewRate: lifetimeViews ? round1((lifetimeReviews / lifetimeViews) * 100) : 0,
    engagedCompletionRate: engagedProgress.length
      ? round1((engagedCompletedReaders / engagedProgress.length) * 100)
      : 0,
  };

  const recentReviews = [...publicReviewDocs]
    .sort((a, b) => (docMillis(b) || 0) - (docMillis(a) || 0))
    .slice(0, 5)
    .map((doc) => ({
      id: doc.id,
      userName: safeText(doc.get('userName') || 'Reader', 80),
      rating: Math.min(5, Math.max(1, Math.round(Number(doc.get('rating')) || 1))),
      text: safeUserContent(doc.get('text'), 600),
      createdAt: asIso(doc.get('createdAt')),
    }));

  activity.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  return {
    generatedAt: new Date(now).toISOString(),
    rangeDays,
    book: {
      id: bookId,
      title: safeText(bookSnap.get('title') || 'Untitled book', 200),
      status: safeText(bookSnap.get('status') || 'draft', 30),
      format: safeText(bookSnap.get('format') || 'story', 30),
      contentType: safeText(bookSnap.get('contentType') || 'standard', 30),
      category: safeText(bookSnap.get('category') || '', 80),
      language: safeText(bookSnap.get('language') || '', 60),
      chaptersCount: safeNumber(bookSnap.get('chaptersCount')),
      createdAt: asIso(bookSnap.get('createdAt')),
      updatedAt: asIso(bookSnap.get('updatedAt')),
    },
    lifetime: {
      views: lifetimeViews,
      trackedViews: viewDocs.length,
      likes: lifetimeLikes,
      saves: lifetimeSaves,
      reviews: lifetimeReviews,
      rating: round1(rating),
      startedReaders,
      completedReaders,
      avgCompletion,
      readingSeconds: totalReadingSeconds,
      averageReadingSeconds,
      bookmarks: totalBookmarks,
      highlights: totalHighlights,
      notes: readersWithNotes,
    },
    rates,
    engagement: {
      engagedReaders: engagedUsers.size,
      engagedWithProgress: engagedProgress.length,
      engagedCompletedReaders,
      engagedAvgProgress,
    },
    shared: {
      total: sessionDocs.length,
      waiting: sessionStatus.waiting,
      active: sessionStatus.active,
      ended: sessionStatus.ended,
    },
    period,
    previousPeriod,
    series: seriesDates.map((date) => seriesMap.get(date)),
    progressBuckets: [
      { label: '0–25%', count: progressBuckets[0] },
      { label: '26–50%', count: progressBuckets[1] },
      { label: '51–75%', count: progressBuckets[2] },
      { label: '76–97%', count: progressBuckets[3] },
      { label: 'Finished', count: progressBuckets[4] },
    ],
    ratingDistribution: [5, 4, 3, 2, 1].map((stars) => ({
      stars,
      count: ratingCounts[stars - 1],
    })),
    chapterCompletions: [...chapterCompletionCounts.entries()]
      .sort((a, b) => a[0] - b[0])
      .slice(0, 40)
      .map(([chapter, count]) => ({ chapter, count })),
    recentReviews,
    activity: activity.slice(0, 15),
    truncated: {
      views: viewDocs.length >= DOC_LIMIT,
      likes: likeDocs.length >= DOC_LIMIT,
      saves: saveDocs.length >= DOC_LIMIT,
      progress: progressDocs.length >= DOC_LIMIT,
      reviews: reviewDocs.length >= 1000,
      sessions: sessionDocs.length >= 1000,
    },
  };
});

async function refreshProfileSocialCounts(uid) {
  const safeUid = safeId(uid);
  if (!safeUid) return null;
  const [followersCount, followingCount, requestedFriends, receivedFriends] = await Promise.all([
    aggregateCount(db.collection('follows').where('followingId', '==', safeUid)),
    aggregateCount(db.collection('follows').where('followerId', '==', safeUid)),
    aggregateCount(db.collection('friendships').where('requesterId', '==', safeUid).where('status', '==', 'accepted')),
    aggregateCount(db.collection('friendships').where('receiverId', '==', safeUid).where('status', '==', 'accepted')),
  ]);
  const counts = { followersCount, followingCount, friendsCount: requestedFriends + receivedFriends };
  const profileRef = db.collection('users').doc(safeUid);
  const profile = await profileRef.get();
  if (profile.exists && Object.entries(counts).some(([key, value]) => profile.get(key) !== value)) {
    await profileRef.update({ ...counts, updatedAt: FieldValue.serverTimestamp() });
  }
  return counts;
}

function changedRelationshipUids(event) {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  return new Set([before?.followerId, before?.followingId, before?.requesterId, before?.receiverId,
    after?.followerId, after?.followingId, after?.requesterId, after?.receiverId].filter(Boolean).map(safeId));
}

exports.syncFollowProfileCounts = onDocumentWritten({ document: 'follows/{followId}', database: DATABASE_ID }, async (event) => {
  await Promise.all(Array.from(changedRelationshipUids(event), refreshProfileSocialCounts));
});

exports.syncFriendProfileCounts = onDocumentWritten({ document: 'friendships/{friendshipId}', database: DATABASE_ID }, async (event) => {
  await Promise.all(Array.from(changedRelationshipUids(event), refreshProfileSocialCounts));
});

exports.getPublicProfileConnectionCounts = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in to view reader connection counts.');
  const uid = safeId(request.data?.userId);
  if (!uid || uid.length > 128) fail('invalid-argument', 'A valid reader ID is required.');
  const profile = await db.collection('users').doc(uid).get();
  if (!profile.exists) fail('not-found', 'Reader profile not found.');
  const [followersCount, followingCount, requested, received] = await Promise.all([
    aggregateCount(db.collection('follows').where('followingId', '==', uid)),
    aggregateCount(db.collection('follows').where('followerId', '==', uid)),
    aggregateCount(db.collection('friendships').where('requesterId', '==', uid).where('status', '==', 'accepted')),
    aggregateCount(db.collection('friendships').where('receiverId', '==', uid).where('status', '==', 'accepted')),
  ]);
  return { followersCount, followingCount, friendsCount: requested + received };
});

function fail(code, message) {
  throw new HttpsError(code, message);
}

async function principal(request, requiredPermission) {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in with the authorized Google account first.');
  const user = await auth.getUser(request.auth.uid);
  if (user.disabled) fail('permission-denied', 'This account is disabled.');
  const claims = user.customClaims || {};
  const role = claims.hqRole || null;
  const permissions = Array.isArray(claims.hqPermissions) ? claims.hqPermissions : [];
  const isOwner = role === 'owner';
  if (!isOwner && (!requiredPermission || !permissions.includes(requiredPermission))) {
    await db.collection('hqSecurityEvents').add({
      uid: user.uid, attemptedPermission: safeText(requiredPermission, 60), role: role || 'none',
      createdAt: FieldValue.serverTimestamp(), outcome: 'denied',
    }).catch(() => {});
    fail('permission-denied', 'Your Headquarters role does not allow this action.');
  }
  return { uid: user.uid, email: user.email || '', displayName: user.displayName || '', role: role || 'staff', permissions, isOwner };
}

function safeText(value, max = MAX_EVENT_MESSAGE) {
  return String(value || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/https?:\/\/\S+/gi, '[url]')
    .replace(/(token|authorization|password|secret|api[_-]?key)[=: ]+\S+/gi, '$1=[redacted]')
    .trim().slice(0, max);
}

// Preserve intentional room links in user-authored bios and messages while
// keeping the same control-character and secret-value filtering.
function safeUserContent(value, max = MAX_EVENT_MESSAGE) {
  return String(value || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001f\u007f]/g, ' ')
    .replace(/(token|authorization|password|secret|api[_-]?key)[=: ]+\S+/gi, '$1=[redacted]')
    .trim().slice(0, max);
}

function safeId(value) {
  return safeText(value, 128).replace(/[^a-zA-Z0-9_\-]/g, '');
}

async function writeSystemNotification(recipientUid, notificationId, title, body, link = '/') {
  const recipientId = safeId(recipientUid);
  const id = safeId(notificationId);
  if (!recipientId || !id) return;
  try {
    await db.collection('notifications').doc(id).create({
      id,
      recipientId,
      actorId: 'redcover-system',
      actorName: 'Redcover System',
      category: 'system',
      type: 'system_announcement',
      title: safeText(title, 200),
      body: safeText(body, 600),
      link: safeText(link, 300),
      read: false,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  } catch (error) {
    if (error.code !== 6 && error.code !== 'already-exists') {
      logger.error('Could not create a system notification.', { notificationId: id, code: error.code || 'unknown' });
    }
  }
}

exports.notifyBookViewMilestones = onDocumentUpdated({ document: 'books/{bookId}', database: DATABASE_ID }, async (event) => {
  const before = event.data?.before?.data();
  const after = event.data?.after?.data();
  if (!before || !after || after.status !== 'published') return;
  const previousViews = Math.max(0, Number(before.views) || 0);
  const currentViews = Math.max(0, Number(after.views) || 0);
  const authorId = safeId(after.authorId || after.ownerId);
  if (!authorId || currentViews <= previousViews) return;

  const title = safeText(after.title || 'your book', 140);
  for (const milestone of [100, 250, 500, 1000, 5000, 10000]) {
    if (previousViews < milestone && currentViews >= milestone) {
      await writeSystemNotification(
        authorId,
        `system_book_views_${event.params.bookId}_${milestone}`,
        'Reading milestone reached 🎉',
        `Congratulations! “${title}” has reached ${milestone.toLocaleString()} views.`,
        `/book/${safeId(event.params.bookId)}`
      );
    }
  }
});

exports.notifyReportLifecycle = onDocumentCreated({ document: 'reports/{reportId}', database: DATABASE_ID }, async (event) => {
  const report = event.data?.data();
  if (!report?.reporterId) return;
  const tasks = [writeSystemNotification(
    report.reporterId,
    `system_report_${event.params.reportId}_received`,
    'Report received',
    'Redcover Trust & Safety received your report. We will review it.',
    '/settings'
  )];
  const recipients = new Set();
  try {
    const admins = await db.collection('users').where('role', '==', 'admin').limit(20).get();
    admins.docs.forEach((doc) => recipients.add(doc.id));
  } catch (error) {
    logger.error('Could not find moderation notification recipients.', { code: error.code || 'unknown' });
  }
  try {
    const owner = await auth.getUserByEmail(OWNER_EMAIL);
    recipients.add(owner.uid);
  } catch (error) {
    logger.error('Could not resolve the owner for a report notification.', { code: error.code || 'unknown' });
  }
  for (const recipientUid of recipients) {
    if (recipientUid === report.reporterId) continue;
    tasks.push(writeSystemNotification(
      recipientUid,
      `system_report_${event.params.reportId}_moderation_${recipientUid}`,
      'New report to review',
      `A reader submitted a ${safeText(report.targetType || 'content', 40)} report. Open Headquarters to review it.`,
      '/admin'
    ));
  }
  await Promise.all(tasks);
});

exports.notifyReportResolution = onDocumentUpdated({ document: 'reports/{reportId}', database: DATABASE_ID }, async (event) => {
  const before = event.data?.before?.data();
  const after = event.data?.after?.data();
  if (!before || !after || before.status === after.status || !['resolved', 'dismissed'].includes(after.status)) return;
  if (!after.reporterId) return;
  await writeSystemNotification(
    after.reporterId,
    `system_report_${event.params.reportId}_${after.status}`,
    'Report reviewed',
    after.status === 'resolved'
      ? 'The Redcover Trust & Safety team reviewed your report and completed its review.'
      : 'The Redcover Trust & Safety team reviewed your report and closed it.',
    '/settings'
  );
});

function storageObjectPathFromRecord(value, allowedFolders) {
  if (typeof value !== 'string' || !value.trim() || value.length > 6000) return '';
  const bucket = getStorage().bucket(STORAGE_BUCKET);
  let path = '';
  if (value.startsWith('gs://')) {
    const match = value.match(/^gs:\/\/([^/]+)\/(.+)$/);
    if (!match || match[1] !== bucket.name) return '';
    path = match[2];
  } else if (/^https?:\/\//i.test(value)) {
    let url;
    try { url = new URL(value); } catch { return ''; }
    if (url.hostname === 'firebasestorage.googleapis.com') {
      const match = url.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
      if (!match || match[1] !== bucket.name) return '';
      try { path = decodeURIComponent(match[2]); } catch { return ''; }
    } else if (url.hostname === 'storage.googleapis.com') {
      const match = url.pathname.match(/^\/([^/]+)\/(.+)$/);
      if (!match || match[1] !== bucket.name) return '';
      try { path = decodeURIComponent(match[2]); } catch { return ''; }
    } else {
      return '';
    }
  } else {
    path = value.replace(/^\/+/, '').split(/[?#]/, 1)[0];
  }
  if (!path || path.includes('..') || path.includes('\\') || path.includes('//')) return '';
  const folder = path.split('/')[0];
  return allowedFolders.includes(folder) ? path : '';
}

async function createShortLivedReadUrl(objectPath) {
  const bucket = getStorage().bucket(STORAGE_BUCKET);
  const file = bucket.file(objectPath);
  const [exists] = await file.exists();
  if (!exists) fail('not-found', 'The stored file is unavailable.');
  const [metadata] = await file.getMetadata();
  const expiresAtMs = Date.now() + SIGNED_READ_TTL_MS;
  const [url] = await file.getSignedUrl({
    version: 'v4', action: 'read', expires: expiresAtMs,
    responseDisposition: metadata.contentType === 'application/pdf' ? 'inline' : undefined,
  });
  return { url, expiresAt: new Date(expiresAtMs).toISOString() };
}

function redactStorageTokens(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const safe = { ...value };
  for (const key of ['fileURL', 'pdfURL', 'downloadURL', 'coverURL', 'photoURL']) {
    if (typeof safe[key] === 'string' && /[?&]token=/i.test(safe[key])) safe[key] = '[private storage reference]';
  }
  return safe;
}

function safeBrandAssetUrl(value) {
  if (typeof value !== 'string' || value.length > 3000) return '';
  try {
    const url = new URL(value);
    const match = url.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
    if (url.protocol !== 'https:' || url.hostname !== 'firebasestorage.googleapis.com'
      || !match || match[1] !== STORAGE_BUCKET || !url.searchParams.has('token')) return '';
    const path = decodeURIComponent(match[2]);
    if (!path.startsWith('headquarters/branding/')) return '';
    return url.toString();
  } catch {
    return '';
  }
}

exports.getBookPdfAccess = onCall({ region: 'us-central1' }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) fail('unauthenticated', 'Sign in to read this book.');
  if (request.auth.token.email_verified !== true) fail('permission-denied', 'Verify your account before reading.');
  const user = await auth.getUser(uid);
  if (user.disabled) fail('permission-denied', 'This account is disabled.');
  const bookId = safeId(request.data?.bookId);
  if (!bookId) fail('invalid-argument', 'A valid book ID is required.');
  let bookSnap;
  for (const [database, collectionName] of [
    [db, 'books'], [defaultDb, 'books'], [defaultDb, 'Books'],
    [defaultDb, 'stories'], [defaultDb, 'Stories'], [defaultDb, 'pdf_books'], [defaultDb, 'ebooks'],
  ]) {
    bookSnap = await database.collection(collectionName).doc(bookId).get();
    if (bookSnap.exists) break;
  }
  if (!bookSnap.exists) fail('not-found', 'Book not found.');
  const book = bookSnap.data();
  const ownerId = book.authorId || book.userId || book.uploaderId || book.writerId;
  const owner = ownerId === uid;
  const claims = user.customClaims || {};
  const rating = ['all', '12+', '16+', '18+'].includes(book.ageRating) ? book.ageRating : 'all';
  const ageBand = claims.redcoverAgeBand;
  const ageRank = { under12: 0, '12plus': 12, '16plus': 16, '18plus': 18 };
  const requiredAge = { all: 0, '12+': 12, '16+': 16, '18+': 18 }[rating];
  const permissions = Array.isArray(claims.hqPermissions) ? claims.hqPermissions : [];
  const admin = claims.hqRole === 'owner' || permissions.includes('*') || permissions.includes('content:books');
  if (requiredAge > 0 && !owner && !admin && (!ageBand || (ageRank[ageBand] || 0) < requiredAge)) {
    fail('permission-denied', 'Verify your Google account age to read this graphic novel.');
  }
  const accountControl = await db.collection('hqAccountControls').doc(uid).get();
  if (accountControl.get('suspended') === true) fail('permission-denied', 'This account is suspended.');
  // Legacy Firestore rules treat status-less catalog records as published.
  const isPublished = !Object.prototype.hasOwnProperty.call(book, 'status') || book.status === 'published';
  if (!isPublished && !owner && !admin) fail('permission-denied', 'This book is not published.');
  if (book.status === 'removed' && !admin) fail('permission-denied', 'This book is unavailable.');
  const objectPath = storageObjectPathFromRecord(book.fileURL, ['book_pdfs', 'book_content', 'pdfs', 'books', 'users']);
  if (!objectPath) fail('failed-precondition', 'This book does not reference a supported Redcover PDF object.');
  return createShortLivedReadUrl(objectPath);
});

exports.verifyGoogleAccountAge = onCall({ region: 'us-central1' }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) fail('unauthenticated', 'Sign in with Google to verify your age.');
  const accessToken = String(request.data?.accessToken || '');
  if (accessToken.length < 20 || accessToken.length > 5000) fail('invalid-argument', 'Google age permission is missing.');

  const googleIdentityResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!googleIdentityResponse.ok) fail('permission-denied', 'Google age permission expired. Sign in again and allow birthday access.');
  const googleIdentity = await googleIdentityResponse.json();
  const googleIds = request.auth.token.firebase?.identities?.['google.com'] || [];
  if (!googleIdentity.sub || !googleIds.includes(googleIdentity.sub)) fail('permission-denied', 'The Google account does not match this Redcover account.');

  const birthdayResponse = await fetch('https://people.googleapis.com/v1/people/me?personFields=birthdays', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!birthdayResponse.ok) fail('failed-precondition', 'Google did not return a complete birthday for this account.');
  const profile = await birthdayResponse.json();
  const birthday = (profile.birthdays || []).map((entry) => entry.date).find((date) =>
    Number.isInteger(date?.year) && date.year > 0 && Number.isInteger(date?.month) && date.month > 0 && Number.isInteger(date?.day) && date.day > 0
  );
  if (!birthday) fail('failed-precondition', 'Add a complete date of birth to your Google account, then verify again.');

  const today = new Date();
  let age = today.getUTCFullYear() - birthday.year;
  const birthdayHasPassed = today.getUTCMonth() + 1 > birthday.month ||
    (today.getUTCMonth() + 1 === birthday.month && today.getUTCDate() >= birthday.day);
  if (!birthdayHasPassed) age -= 1;
  if (age < 0 || age > 120) fail('failed-precondition', 'Google returned an invalid birthday.');

  const ageBand = age >= 18 ? '18plus' : age >= 16 ? '16plus' : age >= 12 ? '12plus' : 'under12';
  const user = await auth.getUser(uid);
  await auth.setCustomUserClaims(uid, { ...(user.customClaims || {}), redcoverAgeBand: ageBand });
  return { ageBand };
});

exports.getChatAttachmentAccess = onCall({ region: 'us-central1' }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) fail('unauthenticated', 'Sign in to view this attachment.');
  const conversationId = safeId(request.data?.conversationId);
  const messageId = safeId(request.data?.messageId);
  const type = request.data?.conversationType === 'group' ? 'group' : 'direct';
  if (!conversationId || !messageId) fail('invalid-argument', 'A valid conversation and message are required.');
  let messageRef;
  if (type === 'group') {
    const group = await db.collection('groups').doc(conversationId).get();
    if (!group.exists || !Array.isArray(group.get('members')) || !group.get('members').includes(uid)) fail('permission-denied', 'Only current group members can access attachments.');
    messageRef = db.collection('groups').doc(conversationId).collection('messages').doc(messageId);
  } else {
    const chat = await db.collection('chats').doc(conversationId).get();
    if (!chat.exists || ![chat.get('participantA'), chat.get('participantB')].includes(uid)) fail('permission-denied', 'Only conversation participants can access attachments.');
    messageRef = db.collection('chats').doc(conversationId).collection('messages').doc(messageId);
  }
  const message = await messageRef.get();
  if (!message.exists) fail('not-found', 'Message not found.');
  const senderId = message.get('senderId');
  const match = String(message.get('text') || '').match(/^\[attachment:(?:image|file|voice):([^\]]+)\]/s);
  if (!match) fail('failed-precondition', 'This message has no supported file attachment.');
  const parts = match[1].split('|');
  const source = /^\[attachment:voice:/.test(String(message.get('text') || '')) ? parts[0] : (parts[1] || parts[0]);
  const objectPath = storageObjectPathFromRecord(source, ['chat_attachments', 'chat_media', 'chat_voice', 'chat_files', 'users']);
  if (!objectPath) fail('failed-precondition', 'This message does not reference a supported Redcover attachment.');
  // Legacy locations are accepted only when their path encodes the sender UID.
  // This prevents a participant from using a message as a proxy for another user's file.
  const pathParts = objectPath.split('/');
  const folder = pathParts[0];
  const ownerSegment = pathParts[1] || '';
  const ownerMatches = folder === 'users'
    ? ownerSegment === senderId
    : ownerSegment.startsWith(`${senderId}_`) || ownerSegment === senderId;
  if (!ownerMatches) {
    fail('permission-denied', 'The attachment owner does not match its sender.');
  }
  return createShortLivedReadUrl(objectPath);
});

async function writeAudit(actor, action, targetType, targetId, previousValue, newValue, result = 'success') {
  await db.collection('hqAuditLogs').add({
    actorUid: actor.uid,
    actorRole: actor.role,
    action: safeText(action, 80),
    targetType: safeText(targetType, 40),
    targetId: safeId(targetId),
    previousValue: previousValue ?? null,
    newValue: newValue ?? null,
    result,
    createdAt: FieldValue.serverTimestamp(),
  });
}

async function count(query) {
  const snap = await query.count().get();
  return snap.data().count;
}

function serviceHealth(status, details, checkedAt = new Date().toISOString()) {
  return { status, details, checkedAt };
}

exports.hqGetOverview = onCall({ region: 'us-central1' }, async (request) => {
  try {
  const actor = await principal(request, 'hq:overview');
  const now = Timestamp.now();
  const rangeDays = Math.min(90, Math.max(1, Number(request.data?.rangeDays) || 7));
  const requestedStart = safeText(request.data?.startDate, 10);
  const requestedEnd = safeText(request.data?.endDate, 10);
  const parsedStart = /^\d{4}-\d{2}-\d{2}$/.test(requestedStart) ? Date.parse(`${requestedStart}T00:00:00.000Z`) : NaN;
  const parsedEnd = /^\d{4}-\d{2}-\d{2}$/.test(requestedEnd) ? Date.parse(`${requestedEnd}T23:59:59.999Z`) : NaN;
  const from = Number.isFinite(parsedStart) && Number.isFinite(parsedEnd) && parsedStart <= parsedEnd
    ? Timestamp.fromMillis(parsedStart)
    : Timestamp.fromMillis(now.toMillis() - rangeDays * 86400000);
  const to = Number.isFinite(parsedStart) && Number.isFinite(parsedEnd) && parsedStart <= parsedEnd ? Timestamp.fromMillis(parsedEnd) : now;
  const collections = {
    users: db.collection('users'), books: db.collection('books'), posts: db.collection('posts'),
    comments: db.collection('postComments'), likes: db.collection('postLikes'), follows: db.collection('follows'),
    sessions: db.collection('readingSessions'), reports: db.collection('reports'), events: db.collection('hqEvents'),
  };
  const checked = {};
  const metric = async (key, query) => {
    try { const value = await count(query); checked[key] = serviceHealth('healthy', 'Live count query succeeded.'); return { available: true, value }; }
    catch (error) {
      const reason = safeText(error.code || error.message, 120) || 'Unknown Firestore count error';
      checked[key] = serviceHealth('warning', reason);
      return { available: false, value: null, reason };
    }
  };
  const [registered, books, published, drafts, posts, comments, likes, follows, sessions, reports, openReports, premium, newUsersPeriod] = await Promise.all([
    metric('firestore', collections.users), metric('firestoreBooks', collections.books), metric('firestorePublished', collections.books.where('status', '==', 'published')),
    metric('firestoreDrafts', collections.books.where('status', '==', 'draft')), metric('firestorePosts', collections.posts), metric('firestoreComments', collections.comments),
    metric('firestoreLikes', collections.likes), metric('firestoreFollows', collections.follows), metric('firestoreSessions', collections.sessions),
    metric('firestoreReports', collections.reports), metric('firestoreOpenReports', collections.reports.where('status', 'in', ['open', 'investigating'])),
    metric('firestoreMemberships', collections.users.where('membershipPlan', '==', 'premium')),
    metric('firestoreNewUsersPeriod', collections.users.where('createdAt', '>=', from).where('createdAt', '<=', to)),
  ]);

  let authHealth = serviceHealth('unknown', 'Not checked.');
  let storageHealth = serviceHealth('unknown', 'Not checked.');
  let rtdbHealth = serviceHealth('unknown', 'Not checked.');
  try { await auth.getUser(actor.uid); authHealth = serviceHealth('healthy', 'Authorized identity lookup succeeded.'); }
  catch (error) { authHealth = serviceHealth('critical', safeText(error.code || error.message)); }
  try { await getStorage().bucket(STORAGE_BUCKET).getMetadata(); storageHealth = serviceHealth('healthy', 'Bucket metadata request succeeded.'); }
  catch (error) { storageHealth = serviceHealth('warning', safeText(error.code || error.message)); }
  try { await getDatabase().ref('/status').limitToFirst(1).once('value'); rtdbHealth = serviceHealth('healthy', 'Realtime Database read probe succeeded.'); }
  catch (error) { rtdbHealth = serviceHealth('warning', safeText(error.code || error.message)); }
  checked.auth = authHealth;
  checked.storage = storageHealth;
  checked.realtimeDatabase = rtdbHealth;
  checked.functions = serviceHealth('healthy', 'This authenticated health-check function responded.');
  checked.appCheck = serviceHealth('unknown', 'App Check enforcement is disabled for Cloud Functions. Authentication and function-level permissions remain enforced.');
  const scheduled = await db.collection('hqHealthChecks').doc('current').get().catch(() => null);
  checked.scheduledChecks = scheduled?.exists
    ? serviceHealth('healthy', `Last scheduled probes completed at ${scheduled.get('checkedAt')?.toDate?.().toISOString() || 'unknown time'}.`)
    : serviceHealth('unknown', 'Scheduled health checks have not run yet. Requires the Cloud Scheduler API.');

  const failures24h = await count(collections.events.where('severity', 'in', ['warning', 'critical']).where('createdAt', '>=', Timestamp.fromMillis(now.toMillis() - 86400000))).catch(() => null);
  return {
    generatedAt: new Date().toISOString(),
    metrics: {
      userProfiles: registered, books, publishedBooks: published, drafts, posts, comments, likes, followers: follows,
      readingSessions: sessions, reports, pendingModeration: openReports, premiumMemberships: premium,
      newUsersPeriod: newUsersPeriod,
      failedOperations24h: { available: failures24h !== null, value: failures24h, ...(failures24h === null ? { reason: 'Could not read recent operation events.' } : {}) },
    },
    services: checked,
    ownerEmail: actor.isOwner ? OWNER_EMAIL : undefined,
    projectId: PROJECT_ID,
  };
  } catch (error) {
    const referenceId = require('crypto').randomUUID();
    logger.error('Headquarters overview request failed', {
      referenceId,
      errorCode: safeText(error?.code, 80),
      errorMessage: safeText(error?.message, 300),
    });
    if (error instanceof HttpsError) throw error;
    throw new HttpsError('internal', 'The Headquarters overview could not load.', { referenceId });
  }
});

exports.hqListUsers = onCall({ region: 'us-central1' }, async (request) => {
  await principal(request, 'users:view');
  const search = safeText(request.data?.search, 100).toLowerCase();
  const statusFilter = ['active', 'suspended'].includes(request.data?.status) ? request.data.status : '';
  const roleFilter = safeText(request.data?.role, 40);
  const membershipFilter = ['free', 'premium'].includes(request.data?.membershipPlan) ? request.data.membershipPlan : '';
  const createdFromText = safeText(request.data?.createdFrom, 30);
  const createdToText = safeText(request.data?.createdTo, 30);
  const createdFrom = /^\d{4}-\d{2}-\d{2}$/.test(createdFromText) ? Date.parse(`${createdFromText}T00:00:00.000Z`) : 0;
  const createdTo = /^\d{4}-\d{2}-\d{2}$/.test(createdToText) ? Date.parse(`${createdToText}T23:59:59.999Z`) : Infinity;
  const pageToken = safeText(request.data?.pageToken, 2048) || undefined;
  const pageSize = Math.min(50, Math.max(1, Number(request.data?.pageSize) || 25));
  let authUsers = [];
  let nextPageToken;
  if (search) {
    try {
      if (search.includes('@')) authUsers = [await auth.getUserByEmail(search)];
      else if (/^[a-zA-Z0-9_-]{10,128}$/.test(search)) authUsers = [await auth.getUser(search)];
      else {
        const profiles = await Promise.all([
          db.collection('users').orderBy('username').startAt(search).endAt(`${search}\uf8ff`).limit(pageSize).get(),
          db.collection('users').orderBy('displayName').startAt(search).endAt(`${search}\uf8ff`).limit(pageSize).get(),
        ]);
        const ids = [...new Set(profiles.flatMap((snap) => snap.docs.map((d) => d.id)))];
        authUsers = await Promise.all(ids.map((uid) => auth.getUser(uid).catch(() => null)));
        authUsers = authUsers.filter(Boolean);
      }
    } catch (error) {
      if (error.code !== 'auth/user-not-found') throw new HttpsError('internal', 'User search failed.');
    }
  } else {
    const page = await auth.listUsers(pageSize, pageToken);
    authUsers = page.users;
    nextPageToken = page.pageToken;
  }
  const refs = authUsers.map((u) => db.collection('users').doc(u.uid));
  const profiles = refs.length ? await db.getAll(...refs) : [];
  const matchedUsers = authUsers.map((user, i) => {
      const profile = profiles[i]?.exists ? profiles[i].data() : {};
      return {
        uid: user.uid, email: user.email || '', displayName: profile.displayName || user.displayName || 'Redcover Reader',
        username: profile.username || '', photoURL: redactStorageTokens({ photoURL: profile.photoURL || user.photoURL || '' }).photoURL,
        createdAt: user.metadata.creationTime || '', lastSignInAt: user.metadata.lastSignInTime || '',
        disabled: Boolean(user.disabled), membershipPlan: profile.membershipPlan || 'free',
        hqRole: user.customClaims?.hqRole || null, booksCount: Number(profile.booksCount || 0),
      };
    }).filter((user) => (!statusFilter || (statusFilter === 'suspended') === user.disabled)
      && (!roleFilter || (roleFilter === 'staff' ? Boolean(user.hqRole) : user.hqRole === roleFilter))
      && (!membershipFilter || user.membershipPlan === membershipFilter)
      && (!createdFrom || Date.parse(user.createdAt) >= createdFrom)
      && (!Number.isFinite(createdTo) || Date.parse(user.createdAt) <= createdTo));
  return { users: matchedUsers, nextPageToken: nextPageToken || null };
});

exports.hqGetUserDetails = onCall({ region: 'us-central1' }, async (request) => {
  await principal(request, 'users:view');
  const uid = safeId(request.data?.uid);
  if (!uid) fail('invalid-argument', 'Choose a valid user.');
  const user = await auth.getUser(uid);
  const [profileSnap, booksSnap, postsSnap, reportedBy, targets, audit] = await Promise.all([
    db.collection('users').doc(uid).get(),
    db.collection('books').where('authorId', '==', uid).orderBy('createdAt', 'desc').limit(20).get().catch(() => null),
    db.collection('posts').where('authorId', '==', uid).orderBy('createdAt', 'desc').limit(20).get().catch(() => null),
    db.collection('reports').where('reporterId', '==', uid).orderBy('createdAt', 'desc').limit(20).get().catch(() => null),
    db.collection('reports').where('targetType', '==', 'user').where('targetId', '==', uid).orderBy('createdAt', 'desc').limit(20).get().catch(() => null),
    db.collection('hqAuditLogs').where('targetId', '==', uid).orderBy('createdAt', 'desc').limit(20).get().catch(() => null),
  ]);
  const profile = profileSnap.exists ? profileSnap.data() : {};
  const asIso = (doc) => doc.get('createdAt')?.toDate?.().toISOString() || '';
  return {
    user: { uid, email: user.email || '', displayName: profile.displayName || user.displayName || '', username: profile.username || '', photoURL: redactStorageTokens({ photoURL: profile.photoURL || user.photoURL || '' }).photoURL, createdAt: user.metadata.creationTime || '', lastSignInAt: user.metadata.lastSignInTime || '', disabled: Boolean(user.disabled), membershipPlan: profile.membershipPlan || 'free', hqRole: user.customClaims?.hqRole || null, restrictions: (await db.collection('hqAccountControls').doc(uid).get()).get('restrictions') || [] },
    books: (booksSnap?.docs || []).map((doc) => ({ id: doc.id, title: safeText(doc.get('title'), 200), status: safeText(doc.get('status'), 30), createdAt: asIso(doc) })),
    posts: (postsSnap?.docs || []).map((doc) => ({ id: doc.id, text: safeText(doc.get('text'), 300), visibility: safeText(doc.get('visibility'), 30), createdAt: asIso(doc) })),
    reports: [...(reportedBy?.docs || []), ...(targets?.docs || [])].slice(0, 20).map((doc) => ({ id: doc.id, targetTitle: safeText(doc.get('targetTitle'), 200), reason: safeText(doc.get('reason'), 120), status: safeText(doc.get('status'), 30), createdAt: asIso(doc) })),
    activity: (audit?.docs || []).map((doc) => ({ id: doc.id, action: safeText(doc.get('action'), 100), result: safeText(doc.get('result'), 30), createdAt: asIso(doc) })),
  };
});

exports.hqListStaff = onCall({ region: 'us-central1' }, async (request) => {
  await principal(request, 'staff:manage');
  const snap = await db.collection('hqStaff').orderBy('updatedAt', 'desc').limit(100).get();
  return { staff: snap.docs.map((doc) => redactStorageTokens(doc.data())) };
});

exports.hqSetStaffRole = onCall({ region: 'us-central1' }, async (request) => {
  const actor = await principal(request, 'staff:manage');
  const uid = safeId(request.data?.uid);
  const role = request.data?.role === null ? null : safeText(request.data?.role, 40);
  if (!uid) fail('invalid-argument', 'Choose a valid user.');
  const target = await auth.getUser(uid);
  if (target.customClaims?.hqRole === 'owner' || target.email?.toLowerCase() === OWNER_EMAIL) fail('failed-precondition', 'The owner role cannot be changed from Staff Management.');
  if (role && !Object.hasOwn(PERMISSIONS, role)) fail('invalid-argument', 'Choose a supported staff role.');
  const claims = { ...(target.customClaims || {}) };
  if (role) { claims.hqRole = role; claims.hqPermissions = PERMISSIONS[role]; }
  else { delete claims.hqRole; delete claims.hqPermissions; }
  await auth.setCustomUserClaims(uid, claims);
  const ref = db.collection('hqStaff').doc(uid);
  if (!role) {
    await ref.delete();
    await db.collection('hqStaffProfiles').doc(uid).delete();
  } else {
    const staffRecord = {
      uid, email: target.email || '', displayName: target.displayName || 'Redcover Staff', role,
      permissions: PERMISSIONS[role], photoURL: target.photoURL || '', active: true,
      updatedAt: FieldValue.serverTimestamp(), createdBy: actor.uid,
    };
    const existing = await ref.get();
    if (!existing.exists) staffRecord.createdAt = FieldValue.serverTimestamp();
    await ref.set(staffRecord, { merge: true });
    await db.collection('hqStaffProfiles').doc(uid).set({ uid, displayName: staffRecord.displayName, role, photoURL: staffRecord.photoURL, verifiedStaff: true, updatedAt: FieldValue.serverTimestamp() });
  }
  await writeAudit(actor, role ? 'staff.role_changed' : 'staff.access_revoked', 'staff', uid, target.customClaims?.hqRole || null, role);
  return { ok: true, uid, role, permissions: role ? PERMISSIONS[role] : [] };
});

exports.hqSetAccountStatus = onCall({ region: 'us-central1' }, async (request) => {
  const actor = await principal(request, 'users:manage');
  const uid = safeId(request.data?.uid);
  const suspended = request.data?.suspended === true;
  if (!uid || uid === actor.uid) fail('invalid-argument', 'Choose another valid account.');
  const target = await auth.getUser(uid);
  if (target.customClaims?.hqRole === 'owner' || target.email?.toLowerCase() === OWNER_EMAIL) fail('failed-precondition', 'Owner account cannot be suspended here.');
  await auth.updateUser(uid, { disabled: suspended });
  await auth.revokeRefreshTokens(uid);
  await db.collection('hqAccountControls').doc(uid).set({ suspended, updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid });
  await writeAudit(actor, suspended ? 'user.suspended' : 'user.restored', 'user', uid, { disabled: Boolean(target.disabled) }, { disabled: suspended });
  return { ok: true, uid, suspended };
});

exports.hqSetUserRestrictions = onCall({ region: 'us-central1' }, async (request) => {
  const actor = await principal(request, 'users:manage');
  const uid = safeId(request.data?.uid);
  const restrictions = request.data?.restrictions;
  if (!actor.isOwner) fail('permission-denied', 'Only the owner can change account restrictions.');
  if (!uid || !Array.isArray(restrictions) || restrictions.some((item) => !['publish', 'community', 'chat'].includes(item))) fail('invalid-argument', 'Choose valid account restrictions.');
  const target = await auth.getUser(uid);
  if (target.customClaims?.hqRole === 'owner' || target.email?.toLowerCase() === OWNER_EMAIL) fail('failed-precondition', 'Owner account restrictions cannot be changed here.');
  const ref = db.collection('hqAccountControls').doc(uid);
  const before = await ref.get();
  await ref.set({ restrictions: [...new Set(restrictions)], updatedBy: actor.uid, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  await writeAudit(actor, 'user.restrictions_changed', 'user', uid, before.get('restrictions') || [], [...new Set(restrictions)]);
  return { ok: true, restrictions: [...new Set(restrictions)] };
});

exports.hqPrepareUserDeletion = onCall({ region: 'us-central1' }, async (request) => {
  const actor = await principal(request, 'users:manage');
  if (!actor.isOwner) fail('permission-denied', 'Only the owner can prepare account deletion.');
  const uid = safeId(request.data?.uid);
  if (!uid || uid === actor.uid) fail('invalid-argument', 'Choose another valid account.');
  const target = await auth.getUser(uid);
  if (target.customClaims?.hqRole === 'owner' || target.email?.toLowerCase() === OWNER_EMAIL) fail('failed-precondition', 'The owner account cannot be deleted here.');
  const [books, posts] = await Promise.all([count(db.collection('books').where('authorId', '==', uid)), count(db.collection('posts').where('authorId', '==', uid))]);
  const token = require('crypto').randomBytes(32).toString('hex');
  await db.collection('hqDeletionRequests').doc(uid).set({ tokenHash: require('crypto').createHash('sha256').update(token).digest('hex'), actorUid: actor.uid, expiresAt: Date.now() + 300000, consumed: false, createdAt: FieldValue.serverTimestamp() });
  return { token, preview: { books, posts, email: target.email || '' }, expiresInSeconds: 300 };
});

exports.hqDeleteUserAccount = onCall({ region: 'us-central1' }, async (request) => {
  const actor = await principal(request, 'users:manage');
  if (!actor.isOwner) fail('permission-denied', 'Only the owner can delete an account.');
  const uid = safeId(request.data?.uid);
  const token = safeText(request.data?.token, 100);
  if (!uid || !token || uid === actor.uid) fail('invalid-argument', 'Deletion confirmation is invalid.');
  const requestRef = db.collection('hqDeletionRequests').doc(uid);
  const tokenHash = require('crypto').createHash('sha256').update(token).digest('hex');
  const deletionPhase = await db.runTransaction(async (tx) => {
    const snap = await tx.get(requestRef);
    if (!snap.exists || snap.get('expiresAt') < Date.now() || snap.get('tokenHash') !== tokenHash || snap.get('actorUid') !== actor.uid) fail('failed-precondition', 'Deletion confirmation expired. Prepare it again.');
    if (snap.get('phase') === 'complete') return 'complete';
    if (snap.get('consumed') !== true) tx.update(requestRef, { consumed: true, phase: 'in_progress', consumedAt: FieldValue.serverTimestamp() });
    return 'in_progress';
  });
  if (deletionPhase === 'complete') return { ok: true, authoredContentPreserved: true };
  const target = await auth.getUser(uid).catch((error) => error.code === 'auth/user-not-found' ? null : Promise.reject(error));
  if (target && (target.customClaims?.hqRole === 'owner' || target.email?.toLowerCase() === OWNER_EMAIL)) fail('failed-precondition', 'The owner account cannot be deleted here.');
  if (target) await auth.deleteUser(uid);
  await db.collection('users').doc(uid).collection('private').doc('info').delete().catch(() => {});
  await db.collection('users').doc(uid).delete();
  await db.collection('hqStaff').doc(uid).delete().catch(() => {});
  await db.collection('hqStaffProfiles').doc(uid).delete().catch(() => {});
  // Keep a suspended tombstone so an already-issued client token cannot recreate or mutate the profile.
  await db.collection('hqAccountControls').doc(uid).set({ suspended: true, deleted: true, restrictions: [], updatedBy: actor.uid, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  await requestRef.set({ phase: 'complete', completedAt: FieldValue.serverTimestamp() }, { merge: true });
  await writeAudit(actor, 'user.account_deleted_content_preserved', 'user', uid, { email: target?.email || '' }, { authAccount: 'deleted', profile: 'deleted', authoredContent: 'preserved' });
  return { ok: true, authoredContentPreserved: true };
});

exports.hqListReports = onCall({ region: 'us-central1' }, async (request) => {
  await principal(request, 'moderation:reports');
  const status = ['open', 'resolved', 'dismissed'].includes(request.data?.status) ? request.data.status : 'open';
  let query = db.collection('reports').where('status', '==', status);
  if (status === 'open') query = db.collection('reports').where('status', 'in', ['open', 'investigating']);
  const snap = await query.orderBy('createdAt', 'desc').limit(100).get();
  return { reports: snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: d.get('createdAt')?.toDate?.().toISOString() || '' })) };
});

exports.hqListBooks = onCall({ region: 'us-central1' }, async (request) => {
  await principal(request, 'content:books');
  const status = safeText(request.data?.status, 20);
  const search = safeText(request.data?.search, 120).toLowerCase();
  const pageToken = safeText(request.data?.pageToken, 128);
  const pageSize = Math.min(50, Math.max(1, Number(request.data?.pageSize) || 25));
  if (search && /^[a-zA-Z0-9_\-]{4,128}$/.test(search)) {
    const exact = await db.collection('books').doc(search).get();
    if (exact.exists && (!['draft', 'published', 'pending', 'removed'].includes(status) || exact.get('status') === status)) {
      return { books: [{ id: exact.id, ...redactStorageTokens(exact.data()), createdAt: exact.get('createdAt')?.toDate?.().toISOString() || '' }], nextPageToken: null };
    }
  }
  if (search) {
    const [byTitle, byAuthor] = await Promise.all([
      db.collection('books').orderBy('title').startAt(search).endAt(`${search}\uf8ff`).limit(pageSize).get(),
      db.collection('books').orderBy('authorName').startAt(search).endAt(`${search}\uf8ff`).limit(pageSize).get(),
    ]);
    const merged = new Map();
    [...byTitle.docs, ...byAuthor.docs].forEach((d) => {
      if (!status || !['draft', 'published', 'pending', 'removed'].includes(status) || d.get('status') === status) merged.set(d.id, d);
    });
    const docs = Array.from(merged.values()).slice(0, pageSize);
    return { books: docs.map((d) => ({ id: d.id, ...redactStorageTokens(d.data()), createdAt: d.get('createdAt')?.toDate?.().toISOString() || '' })), nextPageToken: null };
  }
  let query = db.collection('books').orderBy('createdAt', 'desc');
  if (['draft', 'published', 'pending', 'removed'].includes(status)) query = db.collection('books').where('status', '==', status).orderBy('createdAt', 'desc');
  if (pageToken) {
    const cursor = await db.collection('books').doc(pageToken).get();
    if (cursor.exists) query = query.startAfter(cursor);
  }
  const snap = await query.limit(pageSize).get();
  return { books: snap.docs.map((d) => ({ id: d.id, ...redactStorageTokens(d.data()), createdAt: d.get('createdAt')?.toDate?.().toISOString() || '' })), nextPageToken: snap.size === pageSize ? snap.docs[snap.size - 1].id : null };
});

exports.hqUpdateBookStatus = onCall({ region: 'us-central1' }, async (request) => {
  const actor = await principal(request, 'content:books');
  const id = safeId(request.data?.id);
  const status = ['draft', 'published', 'pending', 'removed'].includes(request.data?.status) ? request.data.status : null;
  if (!id || !status) fail('invalid-argument', 'Choose a book and a valid status.');
  const ref = db.collection('books').doc(id);
  const snap = await ref.get();
  if (!snap.exists) fail('not-found', 'Book not found.');
  const book = snap.data();
  if (status === 'published' && !actor.isOwner) {
    const platform = await db.collection('hqConfig').doc('platform').get();
    if (platform.get('allowBookPublishing') === false) fail('failed-precondition', 'Book publishing is paused by the owner.');
  }
  if (status === 'published') {
    if (!String(book.title || '').trim() || !String(book.description || '').trim()) fail('failed-precondition', 'A title and synopsis are required before publishing.');
    const modes = Array.isArray(book.availableModes) ? book.availableModes : [];
    if (modes.includes('pdf') && !String(book.fileURL || '').trim()) fail('failed-precondition', 'This book is set to PDF mode but has no PDF file.');
  }
  await ref.update({ status, updatedAt: FieldValue.serverTimestamp() });
  await writeAudit(actor, 'content.book_status_changed', 'book', id, { status: book.status }, { status });
  return { ok: true, id, status };
});

exports.hqListModerationContent = onCall({ region: 'us-central1' }, async (request) => {
  await principal(request, 'content:books');
  const kind = ['posts', 'reviews', 'comments'].includes(request.data?.kind) ? request.data.kind : null;
  if (!kind) fail('invalid-argument', 'Choose a supported content type.');
  const collection = kind === 'posts' ? 'posts' : kind === 'reviews' ? 'reviews' : 'postComments';
  const snap = await db.collection(collection).orderBy('createdAt', 'desc').limit(100).get();
  const items = snap.docs.map((doc) => ({
    id: doc.id, kind,
    ownerId: safeId(doc.get(kind === 'posts' ? 'authorId' : 'userId')),
    authorName: safeText(doc.get(kind === 'posts' ? 'authorName' : 'userName'), 100),
    title: safeText(doc.get(kind === 'reviews' ? 'bookTitle' : ''), 200),
    text: safeText(doc.get('text'), 600),
    status: kind === 'comments' ? (doc.get('moderationHidden') === true ? 'hidden' : 'visible') : safeText(doc.get('visibility') || 'public', 30),
    createdAt: doc.get('createdAt')?.toDate?.().toISOString() || '',
  }));
  return { items };
});

exports.hqSetModerationContentStatus = onCall({ region: 'us-central1' }, async (request) => {
  const actor = await principal(request, 'content:books');
  const id = safeId(request.data?.id);
  const kind = ['posts', 'reviews', 'comments'].includes(request.data?.kind) ? request.data.kind : null;
  const status = ['hidden', 'public'].includes(request.data?.status) ? request.data.status : null;
  if (!id || !kind || !status) fail('invalid-argument', 'Choose valid content and a status.');
  const collection = kind === 'posts' ? 'posts' : kind === 'reviews' ? 'reviews' : 'postComments';
  const ref = db.collection(collection).doc(id);
  const old = await ref.get();
  if (!old.exists) fail('not-found', 'Content was not found.');
  const previous = kind === 'comments' ? (old.get('moderationHidden') === true ? 'hidden' : 'public') : (old.get('visibility') || 'public');
  await ref.update(kind === 'comments' ? { moderationHidden: status === 'hidden' } : { visibility: status, updatedAt: FieldValue.serverTimestamp() });
  await writeAudit(actor, 'content.moderation_status_changed', kind, id, { status: previous }, { status });
  if (status === 'hidden' && previous !== 'hidden') {
    const contentOwnerId = old.get('authorId') || old.get('userId') || old.get('ownerId');
    if (contentOwnerId) {
      await writeSystemNotification(
        contentOwnerId,
        `system_moderation_${kind}_${id}_hidden`,
        'Content visibility warning',
        `A ${kind.slice(0, -1)} you shared was hidden after a moderation review. Please review the Community Guidelines.`,
        '/community-guidelines'
      );
    }
  }
  return { ok: true, status };
});

exports.hqResolveReport = onCall({ region: 'us-central1' }, async (request) => {
  const actor = await principal(request, 'moderation:reports');
  const id = safeId(request.data?.id);
  const status = ['resolved', 'dismissed', 'investigating'].includes(request.data?.status) ? request.data.status : null;
  if (!id || !status) fail('invalid-argument', 'Choose a report and resolution status.');
  const ref = db.collection('reports').doc(id);
  const old = await ref.get();
  if (!old.exists) fail('not-found', 'Report not found.');
  await ref.update({ status, assignedModerator: actor.uid, resolutionNotes: safeText(request.data?.notes, 1000), updatedAt: FieldValue.serverTimestamp() });
  await writeAudit(actor, 'moderation.report_updated', 'report', id, { status: old.get('status') }, { status });
  return { ok: true };
});

exports.hqListEvents = onCall({ region: 'us-central1' }, async (request) => {
  await principal(request, 'health:read');
  const status = safeText(request.data?.status, 20);
  let query = db.collection('hqEvents').orderBy('createdAt', 'desc');
  if (['new', 'investigating', 'resolved', 'ignored'].includes(status)) query = db.collection('hqEvents').where('status', '==', status).orderBy('createdAt', 'desc');
  const snap = await query.limit(100).get();
  return { events: snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: d.get('createdAt')?.toDate?.().toISOString() || '' })) };
});

exports.hqUpdateEvent = onCall({ region: 'us-central1' }, async (request) => {
  const actor = await principal(request, 'health:read');
  const id = safeId(request.data?.id);
  const status = ['investigating', 'resolved', 'ignored'].includes(request.data?.status) ? request.data.status : null;
  if (!id || !status) fail('invalid-argument', 'Choose an issue and a valid status.');
  const ref = db.collection('hqEvents').doc(id);
  const event = await ref.get();
  if (!event.exists) fail('not-found', 'Issue not found.');
  await ref.update({ status, resolutionNotes: safeText(request.data?.notes, 1000), updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid });
  await writeAudit(actor, 'health.event_updated', 'hqEvent', id, { status: event.get('status') }, { status });
  return { ok: true };
});

exports.hqGetAuditLogs = onCall({ region: 'us-central1' }, async (request) => {
  await principal(request, 'audit:read');
  const snap = await db.collection('hqAuditLogs').orderBy('createdAt', 'desc').limit(100).get();
  return { entries: snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: d.get('createdAt')?.toDate?.().toISOString() || '' })) };
});

exports.hqReportClientEvent = onCall({ region: 'us-central1' }, async (request) => {
  const uid = request.auth?.uid || '';
  const severity = ['info', 'warning', 'critical'].includes(request.data?.severity) ? request.data.severity : 'warning';
  const service = ['auth', 'firestore', 'storage', 'realtimeDatabase', 'functions', 'network'].includes(request.data?.service) ? request.data.service : 'network';
  const category = safeText(request.data?.category, 50);
  const operation = safeText(request.data?.operation, 50);
  const anonymousRuntime = !uid && service === 'functions' && category === 'frontend_runtime'
    && ['uncaught_exception', 'unhandled_rejection'].includes(operation);
  if (!uid && !anonymousRuntime) fail('unauthenticated', 'Sign in to report this operation.');
  const now = Date.now();
  const ip = request.rawRequest?.ip || 'unknown';
  const anonymousKey = require('crypto').createHash('sha256').update(ip).digest('hex').slice(0, 32);
  const rateRef = db.collection('hqRateLimits').doc(uid || `runtime_${anonymousKey}`);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(rateRef);
    const old = snap.exists ? snap.data() : {};
    const count = old.windowStart > now - 60000 ? Number(old.count || 0) + 1 : 1;
    if (count > (anonymousRuntime ? 5 : 40)) fail('resource-exhausted', 'Too many diagnostic events.');
    tx.set(rateRef, { windowStart: count === 1 ? now : old.windowStart, count, updatedAt: FieldValue.serverTimestamp() });
  });
  const errorCode = safeText(request.data?.errorCode, 100);
  const message = anonymousRuntime ? 'An uncaught browser runtime error occurred.' : safeText(request.data?.message, MAX_EVENT_MESSAGE);
  if (!category || !operation) fail('invalid-argument', 'Diagnostic category and operation are required.');
  // Allocate IDs server-side so a client cannot overwrite or spoof an existing event.
  const eventRef = db.collection('hqEvents').doc();
  const id = eventRef.id;
  await eventRef.create({
    id, service, category, operation, severity, errorCode, message,
    actorUid: uid || 'anonymous', relatedId: anonymousRuntime ? '' : safeId(request.data?.relatedId), fileCategory: anonymousRuntime ? '' : safeText(request.data?.fileCategory, 40),
    fileName: anonymousRuntime ? '' : safeText(request.data?.fileName, 100), storagePath: anonymousRuntime ? '' : safeText(request.data?.storagePath, 200),
    retryStatus: operation === 'retry' ? 'attempted' : operation === 'completed' ? 'succeeded' : operation === 'failed' ? 'failed' : 'not_attempted',
    status: 'new', createdAt: FieldValue.serverTimestamp(),
  });
  return { ok: true, eventId: id };
});

exports.hqScheduledHealthCheck = onSchedule({ schedule: 'every 15 minutes', region: 'us-central1', timeoutSeconds: 120 }, async () => {
  const probes = await Promise.all([
    (async () => { try { await auth.listUsers(1); return ['auth', serviceHealth('healthy', 'Auth listUsers probe succeeded.')]; } catch (error) { return ['auth', serviceHealth('critical', safeText(error.code || error.message))]; } })(),
    (async () => { try { await count(db.collection('users')); return ['firestore', serviceHealth('healthy', 'Authorized user collection count succeeded.')]; } catch (error) { return ['firestore', serviceHealth('critical', safeText(error.code || error.message))]; } })(),
    (async () => { try { await getStorage().bucket(STORAGE_BUCKET).getMetadata(); return ['storage', serviceHealth('healthy', 'Storage bucket metadata probe succeeded.')]; } catch (error) { return ['storage', serviceHealth('warning', safeText(error.code || error.message))]; } })(),
    (async () => { try { await getDatabase().ref('/status').limitToFirst(1).once('value'); return ['realtimeDatabase', serviceHealth('healthy', 'Realtime Database read probe succeeded.')]; } catch (error) { return ['realtimeDatabase', serviceHealth('warning', safeText(error.code || error.message))]; } })(),
  ]);
  const services = Object.fromEntries(probes);
  const currentRef = db.collection('hqHealthChecks').doc('current');
  const previous = await currentRef.get().catch(() => null);
  const previousServices = previous?.exists ? previous.get('services') || {} : {};
  const now = new Date();
  const batch = db.batch();
  batch.set(currentRef, { services, checkedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  for (const [name, health] of probes) {
    if (health.status !== 'healthy' && previousServices[name]?.status !== health.status) {
      const ref = db.collection('hqEvents').doc();
      batch.create(ref, { id: ref.id, service: name, category: 'scheduled_health_check', operation: 'probe_failed', severity: health.status === 'critical' ? 'critical' : 'warning', errorCode: safeText(health.details, 100), message: `Scheduled ${name} health probe failed.`, actorUid: 'system', relatedId: '', fileCategory: '', fileName: '', storagePath: '', retryStatus: 'not_attempted', status: 'new', createdAt: Timestamp.fromDate(now) });
    }
  }
  await batch.commit();
});

// Owner-managed platform configuration. Client writes are denied by Firestore rules.
exports.hqGetPlatformConfig = onCall({ region: 'us-central1' }, async (request) => {
  await principal(request, 'hq:overview');
  const [platform, campaignSnap] = await Promise.all([
    db.collection('hqConfig').doc('platform').get(),
    db.collection('hqBrandCampaigns').orderBy('priority', 'desc').limit(50).get(),
  ]);
  const campaigns = campaignSnap.docs.map((doc) => ({ id: doc.id, name: safeText(doc.get('name'), 80), startAt: doc.get('startAt'), endAt: doc.get('endAt'), priority: Number(doc.get('priority') || 0), logoUrl: safeBrandAssetUrl(doc.get('logoUrl')) }));
  const now = Date.now();
  const active = campaigns.filter((item) => Date.parse(item.startAt) <= now && Date.parse(item.endAt) > now).sort((a, b) => b.priority - a.priority)[0];
  return {
    platform: platform.exists ? { registrationEnabled: true, maintenanceMode: false, allowBookPublishing: true, communityEnabled: true, announcement: '', featureFlags: {}, ...platform.data() } : { registrationEnabled: true, maintenanceMode: false, allowBookPublishing: true, communityEnabled: true, announcement: '', featureFlags: {} },
    branding: { campaigns, activeCampaignId: active?.id || '' },
  };
});

exports.hqUpdatePlatformConfig = onCall({ region: 'us-central1' }, async (request) => {
  const actor = await principal(request, 'platform:manage');
  if (!actor.isOwner) fail('permission-denied', 'Only the owner can change global settings.');
  const input = request.data || {};
  const allowed = ['maintenanceMode', 'registrationEnabled', 'allowBookPublishing', 'communityEnabled'];
  const patch = {};
  for (const key of allowed) if (typeof input[key] === 'boolean') patch[key] = input[key];
  if (input.announcement !== undefined) patch.announcement = safeText(input.announcement, 500);
  if (input.featureFlags !== undefined) {
    if (!input.featureFlags || typeof input.featureFlags !== 'object' || Array.isArray(input.featureFlags)) fail('invalid-argument', 'Feature flags must be a settings object.');
    const flags = {};
    for (const [key, value] of Object.entries(input.featureFlags)) {
      if (!/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(key) || typeof value !== 'boolean') fail('invalid-argument', 'Feature flags must have valid names and boolean values.');
      flags[key] = value;
    }
    patch.featureFlags = flags;
  }
  if (!Object.keys(patch).length) fail('invalid-argument', 'No valid setting changes were provided.');
  const ref = db.collection('hqConfig').doc('platform');
  const old = await ref.get();
  await ref.set({ ...patch, updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid }, { merge: true });
  await writeAudit(actor, 'platform.settings_changed', 'platform', 'platform', old.exists ? old.data() : {}, patch);
  return { ok: true };
});

exports.redcoverRegistrationGate = beforeUserCreated({ region: 'us-central1' }, async () => {
  const config = await db.collection('hqConfig').doc('platform').get();
  if (config.exists && config.get('registrationEnabled') === false) {
    throw new HttpsError('permission-denied', 'Redcover registration is temporarily closed.');
  }
  return {};
});

exports.hqUpdateBranding = onCall({ region: 'us-central1' }, async (request) => {
  const actor = await principal(request, 'brand:manage');
  if (!actor.isOwner) fail('permission-denied', 'Only the owner can manage branding.');
  const input = request.data || {};
  const id = safeId(input.id) || db.collection('hqBrandCampaigns').doc().id;
  const action = input.action === 'delete' ? 'delete' : 'save';
  const ref = db.collection('hqBrandCampaigns').doc(id);
  const previous = await ref.get();
  if (action === 'delete') {
    if (previous.exists && previous.get('protectedDefault')) fail('failed-precondition', 'The original Redcover branding cannot be deleted.');
    if (previous.exists) await ref.delete();
    await writeAudit(actor, 'brand.campaign_deleted', 'brandCampaign', id, previous.exists ? previous.data() : null, null);
    return { ok: true, id };
  }
  const name = safeText(input.name, 80);
  const startAt = safeText(input.startAt, 30);
  const endAt = safeText(input.endAt, 30);
  const priority = Math.max(0, Math.min(100, Number(input.priority) || 0));
  const logoUrl = safeBrandAssetUrl(input.logoUrl);
  if (!name || !Number.isFinite(Date.parse(startAt)) || !Number.isFinite(Date.parse(endAt)) || Date.parse(endAt) <= Date.parse(startAt)) fail('invalid-argument', 'Enter a name and valid campaign start/end dates.');
  if (input.logoUrl && !logoUrl) fail('invalid-argument', 'Choose a valid Redcover Headquarters brand asset.');
  const data = { id, name, startAt, endAt, priority, logoUrl, updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid, createdAt: previous.exists ? previous.get('createdAt') : FieldValue.serverTimestamp() };
  await ref.set(data, { merge: true });
  await writeAudit(actor, 'brand.campaign_saved', 'brandCampaign', id, previous.exists ? previous.data() : null, { name, startAt, endAt, priority, logoUrl: Boolean(logoUrl) });
  return { ok: true, id };
});

exports.hqUploadBrandAsset = onCall({ region: 'us-central1', memory: '512MiB', timeoutSeconds: 60 }, async (request) => {
  const actor = await principal(request, 'brand:manage');
  if (!actor.isOwner) fail('permission-denied', 'Only the owner can upload brand assets.');
  const { base64, contentType, campaignId } = request.data || {};
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(contentType)) fail('invalid-argument', 'Choose a PNG, JPEG or WebP image.');
  if (typeof base64 !== 'string' || base64.length > 2_900_000) fail('invalid-argument', 'Brand images must be smaller than 2 MB.');
  const buffer = Buffer.from(base64, 'base64');
  if (!buffer.length || buffer.length > 2 * 1024 * 1024) fail('invalid-argument', 'Brand images must be smaller than 2 MB.');
  const validImage = contentType === 'image/png'
    ? buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    : contentType === 'image/jpeg'
      ? buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
      : buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  if (!validImage) fail('invalid-argument', 'Image bytes do not match the selected file type.');
  const id = safeId(campaignId) || 'campaign';
  const ext = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' })[contentType];
  const path = `headquarters/branding/${id}/${Date.now()}_${Math.random().toString(36).slice(2, 10)}.${ext}`;
  const token = require('crypto').randomUUID();
  const file = getStorage().bucket(STORAGE_BUCKET).file(path);
  await file.save(buffer, { resumable: false, metadata: { contentType, cacheControl: 'public,max-age=31536000', metadata: { firebaseStorageDownloadTokens: token } } });
  const url = `https://firebasestorage.googleapis.com/v0/b/${file.bucket.name}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
  await writeAudit(actor, 'brand.asset_uploaded', 'brandAsset', path, null, { contentType, size: buffer.length });
  return { ok: true, url, path };
});

exports.hqGetAnalytics = onCall({ region: 'us-central1' }, async (request) => {
  await principal(request, 'analytics:read');
  const days = Math.min(90, Math.max(7, Number(request.data?.rangeDays) || 30));
  const to = Date.now();
  const from = to - days * 86400000;
  const groups = { users: 'users', books: 'books', posts: 'posts', comments: 'postComments', reports: 'reports', readingSessions: 'readingSessions' };
  const series = Object.fromEntries([...Object.keys(groups), 'errors'].map((key) => [key, {}]));
  const completeness = {};
  await Promise.all(Object.entries(groups).map(async ([key, collection]) => {
    try {
      const snap = await db.collection(collection).where('createdAt', '>=', Timestamp.fromMillis(from)).where('createdAt', '<=', Timestamp.fromMillis(to)).orderBy('createdAt', 'asc').limit(1000).get();
      completeness[key] = snap.size < 1000;
      for (const doc of snap.docs) {
        const date = doc.get('createdAt')?.toDate?.().toISOString().slice(0, 10);
        if (date) series[key][date] = (series[key][date] || 0) + 1;
      }
    } catch { completeness[key] = false; }
  }));
  try {
    const events = await db.collection('hqEvents').where('severity', 'in', ['warning', 'critical']).where('createdAt', '>=', Timestamp.fromMillis(from)).where('createdAt', '<=', Timestamp.fromMillis(to)).orderBy('createdAt', 'asc').limit(1000).get();
    completeness.errors = events.size < 1000;
    for (const doc of events.docs) {
      const date = doc.get('createdAt')?.toDate?.().toISOString().slice(0, 10);
      if (date) series.errors[date] = (series.errors[date] || 0) + 1;
    }
  } catch { completeness.errors = false; }
  const membershipSnap = await db.collection('users').where('membershipPlan', '==', 'premium').limit(1000).get().catch(() => null);
  return { rangeDays: days, from: new Date(from).toISOString(), to: new Date(to).toISOString(), series, completeness, membershipProfiles: membershipSnap ? membershipSnap.size : null, membershipSampleComplete: Boolean(membershipSnap && membershipSnap.size < 1000), billing: { available: false, reason: 'Google Cloud Billing export/API is not configured.' }, cloudflare: { available: false, reason: 'Cloudflare Analytics credentials are not configured.' } };
});

exports.hqListMemberships = onCall({ region: 'us-central1' }, async (request) => {
  await principal(request, 'membership:read');
  const snap = await db.collection('users').where('membershipPlan', '==', 'premium').limit(100).get();
  const docs = snap.docs;
  return { entries: docs.map((doc) => ({ uid: doc.id, displayName: safeText(doc.get('displayName'), 100), username: safeText(doc.get('username'), 50), plan: 'premium', createdAt: doc.get('createdAt')?.toDate?.().toISOString() || '', expiry: '' })), truncated: docs.length === 100, billing: { available: false, reason: 'Payment provider and billing records are not configured.' } };
});

exports.hqListSupportTickets = onCall({ region: 'us-central1' }, async (request) => {
  await principal(request, 'support:read');
  const status = ['open', 'in_progress', 'resolved'].includes(request.data?.status) ? request.data.status : '';
  let query = db.collection('contactMessages').orderBy('createdAt', 'desc');
  if (status === 'open') query = db.collection('contactMessages').where('status', 'in', ['pending', 'open']).orderBy('createdAt', 'desc');
  else if (status) query = db.collection('contactMessages').where('status', '==', status).orderBy('createdAt', 'desc');
  const snap = await query.limit(100).get();
  return { tickets: snap.docs.map((d) => ({
    id: d.id, subject: safeText(d.get('subject'), 200), message: safeText(d.get('message'), 4000),
    requesterName: safeText(d.get('name'), 100), requesterEmail: safeText(d.get('email'), 150),
    userId: safeId(d.get('userId')), status: d.get('status') || 'open',
    assignedTo: safeId(d.get('assignedTo')), internalNote: safeText(d.get('internalNote'), 1000),
    createdAt: d.get('createdAt')?.toDate?.().toISOString() || '',
  })) };
});

exports.submitContactMessage = onCall({ region: 'us-central1' }, async (request) => {
  const input = request.data || {};
  const name = safeText(input.name, 100);
  const email = safeText(input.email, 150).toLowerCase();
  const subject = safeText(input.subject, 200);
  const message = safeText(input.message, 4000);
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || subject.length < 3 || message.length < 10) fail('invalid-argument', 'Enter your name, a valid email address, subject and message.');
  const ip = request.rawRequest?.ip || 'unknown';
  const key = require('crypto').createHash('sha256').update(ip).digest('hex').slice(0, 40);
  const rateRef = db.collection('hqRateLimits').doc(`contact_${key}`);
  const now = Date.now();
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(rateRef);
    const data = snap.exists ? snap.data() : {};
    const count = data.windowStart > now - 3600000 ? Number(data.count || 0) + 1 : 1;
    if (count > 5) fail('resource-exhausted', 'Please wait before sending another contact request.');
    tx.set(rateRef, { windowStart: count === 1 ? now : data.windowStart, count, updatedAt: FieldValue.serverTimestamp() });
  });
  const ref = db.collection('contactMessages').doc();
  await ref.create({ referenceId: `MSG-${ref.id.slice(0, 8).toUpperCase()}`, name, email, subject, message, status: 'pending', platform: 'web', createdAt: FieldValue.serverTimestamp() });
  return { ok: true, referenceId: `MSG-${ref.id.slice(0, 8).toUpperCase()}` };
});

exports.hqUpdateSupportTicket = onCall({ region: 'us-central1' }, async (request) => {
  const actor = await principal(request, 'support:read');
  const id = safeId(request.data?.id);
  const status = ['open', 'in_progress', 'resolved'].includes(request.data?.status) ? request.data.status : null;
  if (!id || !status) fail('invalid-argument', 'Choose a ticket and a valid status.');
  const ref = db.collection('contactMessages').doc(id);
  const old = await ref.get();
  if (!old.exists) fail('not-found', 'Support request not found.');
  const internalNote = safeText(request.data?.internalNote, 1000);
  await ref.update({ status, assignedTo: safeId(request.data?.assignedTo) || actor.uid, internalNote, updatedAt: FieldValue.serverTimestamp() });
  await writeAudit(actor, 'support.ticket_updated', 'supportTicket', id, { status: old.get('status') }, { status });
  return { ok: true };
});

exports.hqListSecurityEvents = onCall({ region: 'us-central1' }, async (request) => {
  await principal(request, 'security:read');
  const snap = await db.collection('hqSecurityEvents').orderBy('createdAt', 'desc').limit(100).get();
  const denied = await db.collection('hqSecurityEvents').count().get().catch(() => null);
  return { events: snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: d.get('createdAt')?.toDate?.().toISOString() || '' })), total: denied?.data().count ?? null };
});

const OFFICIAL_GROUP_ROOMS = [
  { id: 'rc_official_book_club', name: 'Redcover Book Club', topic: 'Read together, share your current book, and meet fellow readers.', category: 'book-club', order: 1 },
  { id: 'rc_official_new_releases', name: 'Redcover New Releases', topic: 'Discover and discuss newly published books on Redcover.', category: 'new-releases', order: 2 },
  { id: 'rc_official_fantasy_scifi', name: 'Redcover Fantasy & Sci-Fi', topic: 'Worlds, quests, mysteries, and ideas beyond our own.', category: 'fantasy-sci-fi', order: 3 },
  { id: 'rc_official_graphic_novels', name: 'Redcover Graphic Novel Lounge', topic: 'Talk visual storytelling, graphic novels, and series.', category: 'graphic-novels', order: 4 },
];
const OFFICIAL_GROUP_ROOM_OWNER_EMAIL = 'fabusakhan@gmail.com';

async function assertGroupRoomAccount(uid) {
  const [user, accountControl, platform] = await Promise.all([
    auth.getUser(uid),
    db.collection('hqAccountControls').doc(uid).get(),
    db.collection('hqConfig').doc('platform').get(),
  ]);
  const isOwner = user.customClaims?.hqRole === 'owner';
  if (user.disabled || user.emailVerified !== true || accountControl.get('suspended') === true
    || (!isOwner && platform.get('maintenanceMode') === true)) {
    fail('permission-denied', 'This account is not currently allowed to use group rooms.');
  }
  return user;
}

async function getOrCreateRedBowlProfile(uid) {
  const ref = db.collection('redBowlProfiles').doc(uid);
  const snap = await ref.get();
  if (snap.exists) return snap.data();
  const profile = {
    uid,
    displayName: `Reader ${uid.slice(-4)}`,
    username: `rb_${uid.slice(0, 10).toLowerCase()}`,
    usernameLower: `rb_${uid.slice(0, 10).toLowerCase()}`,
    avatarDataUrl: '',
    bio: '', country: '', gender: '', allowMessagesFromAnyone: true,
    allowFriendRequestsFromAnyone: true, usernameChangeTimes: [],
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };
  await ref.create(profile).catch(async (error) => {
    if (error.code !== 6 && error.code !== 'already-exists') throw error;
  });
  return (await ref.get()).data() || profile;
}

exports.saveRedBowlProfile = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in to edit your Red Bowl profile.');
  const uid = request.auth.uid;
  await assertGroupRoomAccount(uid);
  const displayName = safeText(request.data?.displayName, 36);
  const username = String(request.data?.username || '').trim().replace(/^@/, '');
  const usernameLower = username.toLowerCase();
  const avatarDataUrl = String(request.data?.avatarDataUrl || '');
  const bio = safeUserContent(request.data?.bio, 500);
  const country = safeText(request.data?.country, 64);
  const gender = ['Woman', 'Man', 'Non-binary', 'Prefer not to say', ''].includes(request.data?.gender) ? request.data.gender : '';
  const allowMessagesFromAnyone = request.data?.allowMessagesFromAnyone !== false;
  const allowFriendRequestsFromAnyone = request.data?.allowFriendRequestsFromAnyone !== false;
  if (!displayName || !/^(?=.{4,20}$)(?=.*[A-Za-z])[A-Za-z0-9]+(?:[._][A-Za-z0-9]+)*$/.test(username)) fail('invalid-argument', 'Choose a 4–20 character username with letters and optional numbers, dots, or underscores.');
  if (avatarDataUrl && (avatarDataUrl.length > 360000 || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(avatarDataUrl))) fail('invalid-argument', 'Choose a PNG, JPG, or WebP avatar under 250 KB.');
  const profileRef = db.collection('redBowlProfiles').doc(uid);
  const publicProfileRef = db.collection('redBowlPublicProfiles').doc(uid);
  const usernameRef = db.collection('redBowlUsernames').doc(usernameLower);
  await db.runTransaction(async (tx) => {
    const [profileSnap, usernameSnap] = await Promise.all([tx.get(profileRef), tx.get(usernameRef)]);
    if (usernameSnap.exists && usernameSnap.get('uid') !== uid) fail('already-exists', 'That Red Bowl username is already taken.');
    const oldUsername = profileSnap.exists ? String(profileSnap.get('usernameLower') || '') : '';
    const previous = profileSnap.exists ? profileSnap.data() : {};
    const recentChanges = (Array.isArray(previous.usernameChangeTimes) ? previous.usernameChangeTimes : []).map(Number).filter((time) => Number.isFinite(time) && time > Date.now() - 14 * 24 * 60 * 60 * 1000);
    if (oldUsername && oldUsername !== usernameLower && recentChanges.length >= 3) fail('resource-exhausted', 'Username changes are limited to three in each 14-day period.');
    const nextChangeTimes = oldUsername && oldUsername !== usernameLower ? [...recentChanges, Date.now()] : recentChanges;
    if (oldUsername && oldUsername !== usernameLower) {
      const oldRef = db.collection('redBowlUsernames').doc(oldUsername);
      const oldSnap = await tx.get(oldRef);
      if (oldSnap.exists && oldSnap.get('uid') === uid) tx.delete(oldRef);
    }
    tx.set(usernameRef, { uid, usernameLower, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    tx.set(profileRef, { uid, displayName, username, usernameLower, avatarDataUrl, bio, country, gender, allowMessagesFromAnyone, allowFriendRequestsFromAnyone, usernameChangeTimes: nextChangeTimes, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    tx.set(publicProfileRef, { uid, displayName, username, avatarDataUrl, bio, country, gender, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
  return { ok: true, uid, displayName, username, avatarDataUrl: avatarDataUrl || '', bio, country, gender, allowMessagesFromAnyone, allowFriendRequestsFromAnyone };
});

exports.getRedBowlProfiles = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in to view Red Bowl profiles.');
  await assertGroupRoomAccount(request.auth.uid);
  const uids = [...new Set((Array.isArray(request.data?.uids) ? request.data.uids : [])
    .filter((uid) => typeof uid === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(uid)))].slice(0, 99);
  if (!uids.includes(request.auth.uid)) uids.push(request.auth.uid);
  const [snapshots, publicSnapshots] = await Promise.all([
    db.getAll(...uids.map((uid) => db.collection('redBowlProfiles').doc(uid))),
    db.getAll(...uids.map((uid) => db.collection('redBowlPublicProfiles').doc(uid))),
  ]);
  const profiles = snapshots.map((snap, index) => {
    const uid = uids[index];
    const profile = snap.exists ? snap.data() : {};
    return { uid, displayName: safeText(profile.displayName || `Reader ${uid.slice(-4)}`, 36),
      username: safeText(profile.username || `rb_${uid.slice(0, 10).toLowerCase()}`, 20),
      avatarDataUrl: safeText(profile.avatarDataUrl || '', 360000), bio: safeUserContent(profile.bio || '', 500),
      country: safeText(profile.country || '', 64), gender: safeText(profile.gender || '', 32),
      allowMessagesFromAnyone: profile.allowMessagesFromAnyone !== false,
      allowFriendRequestsFromAnyone: profile.allowFriendRequestsFromAnyone !== false,
      activeSeconds: Math.max(0, Number(profile.activeSeconds) || 0),
      level: Math.max(0, Number(profile.level) || 0),
      visitorsLabel: Number(profile.profileViewsCount || 0) >= 100 ? '100+' : Number(profile.profileViewsCount || 0) >= 50 ? '50+' : Number(profile.profileViewsCount || 0) >= 10 ? '10+' : Number(profile.profileViewsCount || 0) > 0 ? '1–9' : '0' };
  });
  const publicBatch = db.batch();
  let publicWrites = 0;
  profiles.forEach((profile, index) => {
    const current = publicSnapshots[index];
    const changed = !current.exists || current.get('displayName') !== profile.displayName || current.get('username') !== profile.username
      || current.get('avatarDataUrl') !== profile.avatarDataUrl || current.get('bio') !== (profile.bio || '')
      || current.get('country') !== (profile.country || '') || current.get('gender') !== (profile.gender || '');
    if (changed) {
      publicBatch.set(db.collection('redBowlPublicProfiles').doc(profile.uid), {
        uid: profile.uid, displayName: profile.displayName, username: profile.username, avatarDataUrl: profile.avatarDataUrl,
        bio: profile.bio || '', country: profile.country || '', gender: profile.gender || '', updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      publicWrites += 1;
    }
  });
  if (publicWrites) await publicBatch.commit();
  return { profiles };
});

exports.recordRedBowlActiveTime = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in to record Red Bowl activity.');
  const uid = request.auth.uid;
  await assertGroupRoomAccount(uid);
  const seconds = Math.floor(Number(request.data?.seconds) || 0);
  if (seconds < 1 || seconds > 90) fail('invalid-argument', 'Activity updates must contain between 1 and 90 seconds.');
  const profileRef = db.collection('redBowlProfiles').doc(uid);
  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(profileRef);
    const activeSeconds = Math.max(0, Number(snap.get('activeSeconds')) || 0) + seconds;
    const milestones = [2, 4, 8, 10, 12, 16, 20, 24, 30, 36].map((hours) => hours * 3600);
    let level = 0;
    for (let index = 0; index < milestones.length; index += 1) {
      if (activeSeconds >= milestones[index]) level = index + 1;
      else break;
    }
    if (activeSeconds >= milestones[milestones.length - 1]) {
      level = 10 + Math.floor((activeSeconds - milestones[milestones.length - 1]) / (36 * 3600));
    }
    tx.set(profileRef, { uid, activeSeconds, level, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return { activeSeconds, level };
  });
  return result;
});

exports.recordRedBowlProfileView = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in to view a Red Bowl profile.');
  const viewerUid = request.auth.uid;
  await assertGroupRoomAccount(viewerUid);
  const targetUid = safeId(request.data?.targetUid);
  if (!targetUid || targetUid === viewerUid) return { ok: true, visitorsLabel: '' };
  const profileRef = db.collection('redBowlProfiles').doc(targetUid);
  const visitRef = profileRef.collection('profileVisitors').doc(viewerUid);
  const result = await db.runTransaction(async (tx) => {
    const [profileSnap, visitSnap] = await Promise.all([tx.get(profileRef), tx.get(visitRef)]);
    const count = Number(profileSnap.get('profileViewsCount') || 0) + (visitSnap.exists ? 0 : 1);
    if (!visitSnap.exists) {
      tx.create(visitRef, { viewerUid, createdAt: FieldValue.serverTimestamp() });
      tx.set(profileRef, { profileViewsCount: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    }
    return count >= 100 ? '100+' : count >= 50 ? '50+' : count >= 10 ? '10+' : count > 0 ? '1–9' : '0';
  });
  return { ok: true, visitorsLabel: result };
});

exports.openRedBowlDM = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in before starting a Red Bowl message.');
  const uid = request.auth.uid;
  await assertGroupRoomAccount(uid);
  const otherUid = safeId(request.data?.otherUid);
  if (!otherUid || uid === otherUid) fail('invalid-argument', 'Choose another reader.');
  await assertGroupRoomAccount(otherUid);
  const [ownProfile, peerProfile] = await Promise.all([
    getOrCreateRedBowlProfile(uid), getOrCreateRedBowlProfile(otherUid),
  ]);
  const friendshipIds = [safeId(`${uid}_${otherUid}`), safeId(`${otherUid}_${uid}`)];
  const friendshipSnaps = await Promise.all(friendshipIds.map((id) => db.collection('redBowlFriendships').doc(id).get()));
  const acceptedFriend = friendshipSnaps.some((snap) => snap.exists && snap.get('status') === 'accepted');
  const blocked = friendshipSnaps.some((snap) => snap.exists && snap.get('status') === 'blocked');
  if (blocked) fail('permission-denied', 'This reader is unavailable for messages.');
  if (peerProfile.allowMessagesFromAnyone === false && !acceptedFriend) {
    fail('failed-precondition', 'This reader allows messages from friends only. Send a friend request first.');
  }
  const participantIds = [uid, otherUid].sort();
  const id = crypto.createHash('sha256').update(`red-bowl:${participantIds.join(':')}`).digest('hex');
  const ref = db.collection('redBowlDMs').doc(id);
  await db.runTransaction(async (tx) => {
    const existing = await tx.get(ref);
    if (existing.exists) {
      if (JSON.stringify(existing.get('participantIds')) !== JSON.stringify(participantIds)) fail('permission-denied', 'This conversation could not be verified.');
      return;
    }
    tx.create(ref, {
      id, participantIds, lastMessage: '', lastSenderId: '',
      createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    });
  });
  return { id };
});

exports.sendRedBowlFriendRequest = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in before sending a Red Bowl friend request.');
  const uid = request.auth.uid;
  await assertGroupRoomAccount(uid);
  const targetUid = safeId(request.data?.targetUid);
  if (!targetUid || targetUid === uid) fail('invalid-argument', 'Choose another Red Bowl reader.');
  await assertGroupRoomAccount(targetUid);
  const [sender, recipient] = await Promise.all([getOrCreateRedBowlProfile(uid), getOrCreateRedBowlProfile(targetUid)]);
  if (recipient.allowFriendRequestsFromAnyone === false) fail('failed-precondition', 'This reader is not accepting friend requests.');
  const id = safeId(`${uid}_${targetUid}`);
  const reverseId = safeId(`${targetUid}_${uid}`);
  const ref = db.collection('redBowlFriendships').doc(id);
  const reverseRef = db.collection('redBowlFriendships').doc(reverseId);
  const [ownSnap, reverseSnap] = await Promise.all([ref.get(), reverseRef.get()]);
  const previous = ownSnap.exists ? ownSnap : reverseSnap;
  if (previous.exists) {
    if (previous.get('status') === 'accepted') fail('already-exists', 'You are already Red Bowl friends.');
    if (previous.get('status') === 'blocked') fail('permission-denied', 'This connection is blocked.');
    if (previous.get('status') === 'pending') fail('already-exists', previous.get('requesterId') === uid ? 'Your request is already pending.' : 'This reader has already requested you.');
  }
  await ref.set({ id, requesterId: uid, receiverId: targetUid, requesterName: safeText(sender.displayName, 36), receiverName: safeText(recipient.displayName, 36), status: 'pending', createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  return { id, status: 'pending' };
});

exports.manageRedBowlFriendship = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in to manage Red Bowl connections.');
  const uid = request.auth.uid;
  await assertGroupRoomAccount(uid);
  const action = safeId(request.data?.action);
  const targetUid = safeId(request.data?.targetUid);
  const id = safeId(request.data?.friendshipId || (action === 'block' && targetUid ? `${uid}_${targetUid}` : ''));
  if (!id || !['accept', 'reject', 'cancel', 'block', 'unblock', 'remove'].includes(action)) fail('invalid-argument', 'Invalid Red Bowl connection action.');
  if (action === 'block' && targetUid) await assertGroupRoomAccount(targetUid);
  const blockProfiles = action === 'block' && targetUid
    ? await Promise.all([getOrCreateRedBowlProfile(uid), getOrCreateRedBowlProfile(targetUid)])
    : null;
  const ref = db.collection('redBowlFriendships').doc(id);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists && action === 'block' && targetUid && targetUid !== uid) {
      const [own, peer] = blockProfiles;
      tx.create(ref, { id, requesterId: uid, receiverId: targetUid, requesterName: safeText(own.displayName, 36), receiverName: safeText(peer.displayName, 36), blockerId: uid, status: 'blocked', createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      return;
    }
    if (!snap.exists) fail('not-found', 'Red Bowl connection not found.');
    const data = snap.data();
    if (![data.requesterId, data.receiverId].includes(uid)) fail('permission-denied', 'This connection does not belong to you.');
    if (action === 'accept' || action === 'reject') {
      if (uid !== data.receiverId || data.status !== 'pending') fail('permission-denied', 'Only the recipient can respond to a pending request.');
      tx.update(ref, { status: action === 'accept' ? 'accepted' : 'rejected', updatedAt: FieldValue.serverTimestamp() });
    } else if (action === 'cancel') {
      if (uid !== data.requesterId || data.status !== 'pending') fail('permission-denied', 'Only the sender can cancel a pending request.');
      tx.delete(ref);
    } else if (action === 'block') {
      tx.set(ref, { ...data, blockerId: uid, status: 'blocked', updatedAt: FieldValue.serverTimestamp() });
    } else if (action === 'unblock') {
      if (data.status !== 'blocked' || data.blockerId !== uid) fail('permission-denied', 'Only the person who blocked this reader can unblock them.');
      tx.delete(ref);
    } else {
      if (data.status === 'blocked') fail('failed-precondition', 'Unblock this reader first.');
      tx.delete(ref);
    }
  });
  return { ok: true };
});

exports.sendRedBowlDM = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in before sending a Red Bowl message.');
  const uid = request.auth.uid;
  await assertGroupRoomAccount(uid);
  const threadId = safeId(request.data?.threadId);
  const text = safeUserContent(request.data?.text, 3000);
  if (!threadId || !text) fail('invalid-argument', 'Write a message first.');
  if (text.trim().split(/\s+/).filter(Boolean).length > 400) fail('invalid-argument', 'Direct messages are limited to 400 words.');
  const ownProfile = await getOrCreateRedBowlProfile(uid);
  const threadRef = db.collection('redBowlDMs').doc(threadId);
  const messageRef = threadRef.collection('messages').doc();
  await db.runTransaction(async (tx) => {
    const threadSnap = await tx.get(threadRef);
    const participants = threadSnap.exists ? threadSnap.get('participantIds') || [] : [];
    if (!threadSnap.exists || !participants.includes(uid) || participants.length !== 2) fail('permission-denied', 'You are not part of this conversation.');
    const otherUid = participants.find((id) => id !== uid);
    const peerProfileRef = db.collection('redBowlProfiles').doc(otherUid);
    const peerProfileSnap = await tx.get(peerProfileRef);
    const friendshipRefs = [safeId(`${uid}_${otherUid}`), safeId(`${otherUid}_${uid}`)].map((id) => db.collection('redBowlFriendships').doc(id));
    const friendshipSnaps = await Promise.all(friendshipRefs.map((ref) => tx.get(ref)));
    const acceptedFriend = friendshipSnaps.some((snap) => snap.exists && snap.get('status') === 'accepted');
    const blocked = friendshipSnaps.some((snap) => snap.exists && snap.get('status') === 'blocked');
    if (blocked || (peerProfileSnap.exists && peerProfileSnap.get('allowMessagesFromAnyone') === false && !acceptedFriend)) fail('failed-precondition', 'This reader now allows messages from friends only.');
    const requestedReplyId = safeId(request.data?.replyTo?.id);
    let replyTo = null;
    if (requestedReplyId) {
      const repliedMessage = await tx.get(threadRef.collection('messages').doc(requestedReplyId));
      if (repliedMessage.exists) {
        const replied = repliedMessage.data();
        replyTo = { id: repliedMessage.id, senderName: safeText(replied.senderName || 'Reader', 36), text: safeUserContent(replied.text || (replied.isDeletedForEveryone ? 'Deleted message' : ''), 180) };
      }
    }
    tx.create(messageRef, {
      id: messageRef.id, threadId, senderId: uid,
      senderName: safeText(ownProfile.displayName || `Reader ${uid.slice(-4)}`, 36),
      senderAvatar: safeText(ownProfile.avatarDataUrl || '', 360000), text,
      ...(replyTo?.id ? { replyTo } : {}),
      createdAt: FieldValue.serverTimestamp(),
    });
    tx.update(threadRef, { lastMessage: text.slice(0, 180), lastSenderId: uid, updatedAt: FieldValue.serverTimestamp() });
  });
  return { ok: true, id: messageRef.id };
});

exports.markRedBowlDMRead = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in to update message status.');
  const uid = request.auth.uid;
  await assertGroupRoomAccount(uid);
  const threadId = safeId(request.data?.threadId);
  if (!threadId) fail('invalid-argument', 'Choose a conversation first.');
  const ref = db.collection('redBowlDMs').doc(threadId);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || !(snap.get('participantIds') || []).includes(uid)) fail('permission-denied', 'You are not part of this conversation.');
    tx.update(ref, new FieldPath('readBy', uid), FieldValue.serverTimestamp());
  });
  return { ok: true };
});

exports.manageRedBowlDMMessage = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in to manage this message.');
  const uid = request.auth.uid;
  await assertGroupRoomAccount(uid);
  const threadId = safeId(request.data?.threadId);
  const messageId = safeId(request.data?.messageId);
  const action = safeId(request.data?.action);
  const threadRef = db.collection('redBowlDMs').doc(threadId);
  const messageRef = threadRef.collection('messages').doc(messageId);
  if (!threadId || !messageId || !['edit', 'delete', 'report'].includes(action)) fail('invalid-argument', 'Invalid message action.');
  const result = await db.runTransaction(async (tx) => {
    const [threadSnap, messageSnap] = await Promise.all([tx.get(threadRef), tx.get(messageRef)]);
    if (!threadSnap.exists || !messageSnap.exists) fail('not-found', 'This message is no longer available.');
    const participants = threadSnap.get('participantIds') || [];
    const message = messageSnap.data();
    if (!participants.includes(uid) || participants.length !== 2) fail('permission-denied', 'You are not part of this conversation.');
    if (action === 'report') {
      if (message.senderId === uid) fail('failed-precondition', 'You cannot report your own message.');
      return { senderId: String(message.senderId || ''), text: String(message.text || '').slice(0, 180), threadId };
    }
    if (message.senderId !== uid) fail('permission-denied', 'You can only edit or delete your own message.');
    if (message.isDeletedForEveryone === true) fail('failed-precondition', 'This message was already deleted.');
    if (action === 'edit') {
      const text = safeUserContent(request.data?.text, 3000);
      if (!text || text.trim().split(/\s+/).filter(Boolean).length > 400) fail('invalid-argument', 'Edited messages must contain 1–400 words.');
      tx.update(messageRef, { text, editedAt: FieldValue.serverTimestamp() });
      if (threadSnap.get('lastSenderId') === uid && threadSnap.get('lastMessage') === String(message.text || '').slice(0, 180)) tx.update(threadRef, { lastMessage: text.slice(0, 180), updatedAt: FieldValue.serverTimestamp() });
      return { ok: true };
    }
    tx.update(messageRef, { text: '', isDeletedForEveryone: true, deletedAt: FieldValue.serverTimestamp() });
    if (threadSnap.get('lastSenderId') === uid && threadSnap.get('lastMessage') === String(message.text || '').slice(0, 180)) tx.update(threadRef, { lastMessage: 'Message deleted', updatedAt: FieldValue.serverTimestamp() });
    return { ok: true };
  });
  if (action === 'report') {
    const reportRef = db.collection('redBowlDMReports').doc();
    await reportRef.create({ id: reportRef.id, reporterId: uid, reportedUserId: result.senderId, threadId, messageId, messagePreview: result.text, reason: safeText(request.data?.reason || 'Other', 80), createdAt: FieldValue.serverTimestamp(), status: 'open' });
    return { ok: true };
  }
  return result;
});

exports.previewRedBowlRoomLink = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in to preview a room link.');
  await assertGroupRoomAccount(request.auth.uid);
  const raw = String(request.data?.roomLink || '').trim();
  if (!raw || raw.length > 2048) fail('invalid-argument', 'Paste a Red Bowl room link.');
  let roomId = '';
  try {
    const url = new URL(raw.startsWith('/') ? `https://redcover.app${raw}` : raw);
    if (!['redcover.app', 'www.redcover.app', 'redbowl.redcover.app'].includes(url.hostname.toLowerCase())) fail('invalid-argument', 'Paste a Red Bowl room link from Redcover.');
    roomId = safeId(url.searchParams.get('roomId') || url.pathname.match(/^\/rooms\/([^/]+)/)?.[1] || '');
  } catch (error) {
    if (error?.code) throw error;
    roomId = safeId(raw);
  }
  if (!roomId) fail('invalid-argument', 'The pasted link does not contain a Red Bowl room ID.');
  const snap = await db.collection('groupRooms').doc(roomId).get();
  if (!snap.exists || snap.get('isPublic') !== true || snap.get('isArchived') === true) fail('not-found', 'This public room could not be found.');
  const data = snap.data();
  const ownerProfile = await getOrCreateRedBowlProfile(String(data.creatorId || ''));
  const memberIds = Array.isArray(data.memberIds) ? data.memberIds : [];
  return { id: roomId, name: safeText(data.name || 'Reading room', 60), description: safeText(data.topic || '', 500), logoDataUrl: safeText(data.logoDataUrl || '', 250000), memberCount: memberIds.length, category: safeText(data.category || 'general', 40), ownerUsername: safeText(ownerProfile.username || 'room-owner', 24), ownerUid: String(data.creatorId || ''), visibility: data.visibility === 'password' ? 'password' : 'public', joinPolicy: data.joinPolicy === 'approval' ? 'approval' : 'open', isMember: memberIds.includes(request.auth.uid), inviteUrl: `https://redcover.app/rooms?roomId=${encodeURIComponent(roomId)}` };
});

// Idempotent: creates the curated Redcover rooms once and never overwrites an
// existing room or its messages/settings.
exports.seedOfficialGroupRooms = onCall({ region: 'us-central1' }, async (request) => {
  const actor = await principal(request, 'rooms:seed');
  if (!actor.isOwner) fail('permission-denied', 'Only the Redcover owner can initialize official rooms.');
  const officialOwner = await auth.getUserByEmail(OFFICIAL_GROUP_ROOM_OWNER_EMAIL)
    .catch(() => fail('failed-precondition', `Create/verify ${OFFICIAL_GROUP_ROOM_OWNER_EMAIL} as a Redcover account before seeding official rooms.`));
  if (officialOwner.disabled) fail('failed-precondition', 'The official room owner account is disabled.');
  const created = [];
  const existing = [];
  for (const room of OFFICIAL_GROUP_ROOMS) {
    const ref = db.collection('groupRooms').doc(room.id);
    const snap = await ref.get();
    if (snap.exists) {
      if (snap.get('isOfficial') !== true) fail('already-exists', `Room ID ${room.id} is already used by a non-official room.`);
      if (snap.get('creatorId') !== officialOwner.uid) {
        const memberIds = Array.isArray(snap.get('memberIds')) ? snap.get('memberIds') : [];
        const adminIds = Array.isArray(snap.get('adminIds')) ? snap.get('adminIds') : [];
        const coAdminIds = Array.isArray(snap.get('coAdminIds')) ? snap.get('coAdminIds') : [];
        const staffIds = Array.isArray(snap.get('staffIds')) ? snap.get('staffIds') : [];
        await ref.update({
          creatorId: officialOwner.uid,
          creatorName: 'Redcover Official',
          memberIds: [...new Set([...memberIds.filter((id) => id !== snap.get('creatorId')), officialOwner.uid])],
          adminIds: [...new Set([...adminIds.filter((id) => id !== snap.get('creatorId')), officialOwner.uid])],
          coAdminIds: coAdminIds.filter((id) => id !== snap.get('creatorId') && id !== officialOwner.uid),
          staffIds: staffIds.filter((id) => id !== snap.get('creatorId') && id !== officialOwner.uid),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      existing.push(room.id);
      continue;
    }
    await ref.create({
      id: room.id,
      name: room.name,
      topic: room.topic,
      category: room.category,
      creatorId: officialOwner.uid,
      creatorName: 'Redcover Official',
      memberIds: [officialOwner.uid],
      adminIds: [officialOwner.uid],
      coAdminIds: [],
      staffIds: [],
      moderatorIds: [],
      pendingUserIds: [],
      bannedUserIds: [],
      isPublic: true,
      isOfficial: true,
      officialOrder: room.order,
      joinPolicy: 'open',
      allowBookSharing: true,
      lastMessage: 'Welcome to the room! Keep it kind and share books you love.',
      lastSenderId: officialOwner.uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    created.push(room.id);
  }
  await writeAudit(actor, 'group_rooms.official_seeded', 'groupRooms', 'redcover-official', null, { created, existing });
  return { created, existing };
});

exports.manageGroupRoom = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in before managing a room.');
  const uid = request.auth.uid;
  const roomId = safeId(request.data?.roomId);
  // Room actions are namespaced (for example, `member.join`). Do not pass
  // these through safeId(), which intentionally strips periods from document IDs.
  const action = safeText(request.data?.action, 64).trim().toLowerCase();
  if (!/^[a-z]+(?:\.[a-z]+)+$/.test(action)) {
    fail('invalid-argument', 'A valid room management action is required.');
  }
  if (!roomId) fail('invalid-argument', 'A room ID is required.');
  const roomRef = db.collection('groupRooms').doc(roomId);
  const actorProfile = await assertGroupRoomAccount(uid);
  const actorClaims = actorProfile.customClaims || {};
  const isGlobalOwner = actorClaims.hqRole === 'owner';
  const payload = request.data?.payload && typeof request.data.payload === 'object' ? request.data.payload : {};

  return db.runTransaction(async (tx) => {
    const roomSnap = await tx.get(roomRef);
    if (!roomSnap.exists) fail('not-found', 'Room not found.');
    const room = roomSnap.data();
    const isCreator = room.creatorId === uid;
    const adminIds = Array.isArray(room.adminIds) ? room.adminIds : [];
    const coAdminIds = Array.isArray(room.coAdminIds) ? room.coAdminIds : [];
    const staffIds = Array.isArray(room.staffIds) ? room.staffIds : [];
    const moderatorIds = Array.isArray(room.moderatorIds) ? room.moderatorIds : [];
    const isRoomAdmin = isGlobalOwner || isCreator || adminIds.includes(uid);
    const isCoAdmin = coAdminIds.includes(uid);
    const isStaff = staffIds.includes(uid);
    const isRoomModerator = isRoomAdmin || isCoAdmin || isStaff || moderatorIds.includes(uid);
    const targetId = safeId(payload.uid || payload.userId);
    const messageId = safeId(payload.messageId);
    const reason = safeText(payload.reason || '', 240);
    const now = FieldValue.serverTimestamp();
    let auditTarget = targetId || messageId || roomId;
    let changes = {};
    let auditDetails = {};

    if (action === 'member.join') {
      if (room.isArchived === true || (room.visibility === 'private' && room.creatorId !== uid && !(room.memberIds || []).includes(uid))) fail('failed-precondition', 'This is a private room. Ask its owner for an invitation.');
      if ((room.memberIds || []).includes(uid)) return { ok: true, status: 'joined' };
      if ((room.bannedUserIds || []).includes(uid)) fail('permission-denied', 'You are banned from this room.');
      if (room.visibility === 'password') {
        const secretSnap = await tx.get(db.collection('groupRoomSecrets').doc(roomId));
        const password = typeof payload.password === 'string' ? payload.password : '';
        const salt = secretSnap.exists ? String(secretSnap.get('salt') || '') : '';
        const expected = secretSnap.exists ? String(secretSnap.get('passwordHash') || '') : '';
        if (!password || !salt || !expected) fail('permission-denied', 'This room requires its password.');
        const actual = crypto.scryptSync(password, salt, 64).toString('hex');
        if (actual.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(expected, 'hex'))) fail('permission-denied', 'That room password is incorrect.');
      }
      if ((room.joinPolicy || 'open') === 'approval') {
        tx.update(roomRef, { pendingUserIds: FieldValue.arrayUnion(uid), updatedAt: now });
        tx.set(roomRef.collection('joinRequests').doc(uid), { userId: uid, status: 'pending', createdAt: now, updatedAt: now }, { merge: true });
        return { ok: true, status: 'requested' };
      }
      tx.update(roomRef, { memberIds: FieldValue.arrayUnion(uid), updatedAt: now });
      tx.set(roomRef.collection('roomMembers').doc(uid), { userId: uid, status: 'active', joinedAt: now, updatedAt: now }, { merge: true });
      return { ok: true, status: 'joined' };
    } else if (action === 'member.add') {
      if (!isRoomAdmin && !isCoAdmin) fail('permission-denied', 'Only the owner, admins, or co-admins can invite readers directly.');
      if (!targetId || (room.bannedUserIds || []).includes(targetId)) fail('failed-precondition', 'Choose a valid reader who is not banned from this room.');
      await auth.getUser(targetId).catch(() => fail('not-found', 'That Redcover account was not found.'));
      if ((room.memberIds || []).includes(targetId)) return { ok: true, status: 'already-member' };
      tx.update(roomRef, { memberIds: FieldValue.arrayUnion(targetId), pendingUserIds: FieldValue.arrayRemove(targetId), updatedAt: now });
      tx.set(roomRef.collection('roomMembers').doc(targetId), { userId: targetId, status: 'active', invitedBy: uid, joinedAt: now, updatedAt: now }, { merge: true });
      return { ok: true, status: 'joined' };
    } else if (action === 'member.leave') {
      if (uid === room.creatorId) fail('failed-precondition', 'The room owner cannot leave. Transfer ownership or archive the room.');
      if (!(room.memberIds || []).includes(uid)) fail('failed-precondition', 'You are not a member of this room.');
      tx.update(roomRef, {
        memberIds: FieldValue.arrayRemove(uid), adminIds: FieldValue.arrayRemove(uid),
        coAdminIds: FieldValue.arrayRemove(uid), staffIds: FieldValue.arrayRemove(uid),
        moderatorIds: FieldValue.arrayRemove(uid), pendingUserIds: FieldValue.arrayRemove(uid), updatedAt: now,
      });
      tx.set(roomRef.collection('roomMembers').doc(uid), { userId: uid, status: 'left', leftAt: now, updatedAt: now }, { merge: true });
      return { ok: true, status: 'left' };
    } else if (action === 'settings.update') {
      if (!isRoomAdmin) fail('permission-denied', 'Only room admins can change room settings.');
      const category = safeId(payload.category || room.category || 'general');
      const joinPolicy = payload.joinPolicy || room.joinPolicy || 'open';
      const slowModeSeconds = Number(payload.slowModeSeconds ?? room.slowModeSeconds ?? 0);
      const logoDataUrl = payload.logoDataUrl ?? room.logoDataUrl ?? '';
      const allowedCategories = ['general', 'book-club', 'new-releases', 'fantasy-sci-fi', 'graphic-novels', 'writers', 'language', 'other'];
      if (!allowedCategories.includes(category) || !['open', 'approval'].includes(joinPolicy)
        || ![0, 5, 10, 30, 60].includes(slowModeSeconds)
        || typeof logoDataUrl !== 'string' || logoDataUrl.length > 360000
        || (logoDataUrl && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(logoDataUrl))) {
        fail('invalid-argument', 'One or more room settings are invalid.');
      }
      changes = {
        name: safeText(payload.name ?? room.name, 60),
        logoDataUrl,
        topic: safeText(payload.topic ?? room.topic, 180),
        category,
        joinPolicy,
        allowBookSharing: payload.allowBookSharing === true,
        slowModeSeconds,
        updatedAt: now,
      };
      if (!changes.name) fail('invalid-argument', 'Room name cannot be empty.');
    } else if (action === 'admin.add' || action === 'admin.remove') {
      if (!isGlobalOwner && !isCreator) fail('permission-denied', 'Only the room creator can assign room admins.');
      if (!targetId || targetId === room.creatorId) fail('invalid-argument', 'Choose a different valid account.');
      if (action === 'admin.add' && (coAdminIds.includes(targetId) || staffIds.includes(targetId) || moderatorIds.includes(targetId))) fail('failed-precondition', 'Remove the reader’s current room role before promoting them to admin.');
      if (action === 'admin.add' && !(room.memberIds || []).includes(targetId)) fail('failed-precondition', 'The reader must join this room before becoming an admin.');
      await auth.getUser(targetId).catch(() => fail('not-found', 'That Redcover account was not found.'));
      changes = { adminIds: action === 'admin.add' ? FieldValue.arrayUnion(targetId) : FieldValue.arrayRemove(targetId),
        moderatorIds: FieldValue.arrayRemove(targetId), updatedAt: now };
      auditDetails = { role: action === 'admin.add' ? 'admin' : 'admin_removed' };
    } else if (action === 'coadmin.add' || action === 'coadmin.remove') {
      if (!isRoomAdmin) fail('permission-denied', 'Only the room owner or an admin can manage co-admins.');
      if (!targetId || targetId === room.creatorId || adminIds.includes(targetId) || staffIds.includes(targetId) || moderatorIds.includes(targetId)) fail('invalid-argument', 'Choose a regular room member.');
      if (action === 'coadmin.add' && !(room.memberIds || []).includes(targetId)) fail('failed-precondition', 'The reader must join this room first.');
      await auth.getUser(targetId).catch(() => fail('not-found', 'That Redcover account was not found.'));
      changes = { coAdminIds: action === 'coadmin.add' ? FieldValue.arrayUnion(targetId) : FieldValue.arrayRemove(targetId), updatedAt: now };
      auditDetails = { role: action === 'coadmin.add' ? 'co-admin' : 'co-admin_removed' };
    } else if (action === 'staff.add' || action === 'staff.remove') {
      if (!isRoomAdmin && !isCoAdmin) fail('permission-denied', 'Only admins and co-admins can manage staff.');
      if (!targetId || targetId === room.creatorId || adminIds.includes(targetId) || coAdminIds.includes(targetId) || moderatorIds.includes(targetId)) fail('invalid-argument', 'Choose a regular room member.');
      if (action === 'staff.add' && !(room.memberIds || []).includes(targetId)) fail('failed-precondition', 'The reader must join this room first.');
      await auth.getUser(targetId).catch(() => fail('not-found', 'That Redcover account was not found.'));
      changes = { staffIds: action === 'staff.add' ? FieldValue.arrayUnion(targetId) : FieldValue.arrayRemove(targetId), updatedAt: now };
      auditDetails = { role: action === 'staff.add' ? 'staff' : 'staff_removed' };
    } else if (action === 'moderator.add' || action === 'moderator.remove') {
      if (!isRoomAdmin && !isCoAdmin) fail('permission-denied', 'Only admins and co-admins can manage moderators.');
      if (!targetId || targetId === room.creatorId || adminIds.includes(targetId) || coAdminIds.includes(targetId) || staffIds.includes(targetId)) fail('invalid-argument', 'Choose a regular room member.');
      if (action === 'moderator.add' && !(room.memberIds || []).includes(targetId)) fail('failed-precondition', 'Moderators must first join the room.');
      await auth.getUser(targetId).catch(() => fail('not-found', 'That Redcover account was not found.'));
      changes = { moderatorIds: action === 'moderator.add' ? FieldValue.arrayUnion(targetId) : FieldValue.arrayRemove(targetId), updatedAt: now };
      auditDetails = { role: action === 'moderator.add' ? 'moderator' : 'moderator_removed' };
    } else if (action === 'join.approve') {
      if (!isRoomModerator) fail('permission-denied', 'Only room moderators can approve join requests.');
      if (!targetId || !(room.pendingUserIds || []).includes(targetId)) fail('not-found', 'Join request not found.');
      changes = { memberIds: FieldValue.arrayUnion(targetId), pendingUserIds: FieldValue.arrayRemove(targetId), updatedAt: now };
      tx.set(roomRef.collection('roomMembers').doc(targetId), { userId: targetId, status: 'active', joinedAt: now, updatedAt: now }, { merge: true });
      tx.set(roomRef.collection('joinRequests').doc(targetId), { userId: targetId, status: 'approved', reviewedBy: uid, reviewedAt: now, updatedAt: now }, { merge: true });
    } else if (action === 'join.reject') {
      if (!isRoomModerator) fail('permission-denied', 'Only room moderators can reject join requests.');
      if (!targetId || !(room.pendingUserIds || []).includes(targetId)) fail('not-found', 'Join request not found.');
      const reviewReason = safeText(payload.reason || '', 240);
      changes = { pendingUserIds: FieldValue.arrayRemove(targetId), updatedAt: now };
      tx.set(roomRef.collection('joinRequests').doc(targetId), { userId: targetId, status: 'rejected', reviewedBy: uid, reviewedAt: now, reason: reviewReason, updatedAt: now }, { merge: true });
    } else if (action === 'member.ban' || action === 'member.unban' || action === 'member.kick') {
      if (!isRoomModerator) fail('permission-denied', 'Only room moderators can manage members.');
      if (!targetId || targetId === room.creatorId || adminIds.includes(targetId)
        || (!isRoomAdmin && (coAdminIds.includes(targetId) || staffIds.includes(targetId) || moderatorIds.includes(targetId)))) fail('permission-denied', 'This member has higher room permissions.');
      if (action === 'member.ban') {
        if (!reason) fail('invalid-argument', 'Add a reason so room staff can review why this reader was banned.');
        changes = {
          memberIds: FieldValue.arrayRemove(targetId), pendingUserIds: FieldValue.arrayRemove(targetId),
          moderatorIds: FieldValue.arrayRemove(targetId), staffIds: FieldValue.arrayRemove(targetId),
          coAdminIds: FieldValue.arrayRemove(targetId), bannedUserIds: FieldValue.arrayUnion(targetId), updatedAt: now,
        };
        tx.set(roomRef.collection('bans').doc(targetId), {
          userId: targetId, active: true, reason, bannedBy: uid,
          createdAt: now, updatedAt: now,
        }, { merge: true });
        tx.set(roomRef.collection('roomMembers').doc(targetId), { userId: targetId, status: 'banned', updatedAt: now }, { merge: true });
      }
      if (action === 'member.unban') {
        changes = { bannedUserIds: FieldValue.arrayRemove(targetId), updatedAt: now };
        tx.set(roomRef.collection('bans').doc(targetId), {
          userId: targetId, active: false, unbannedBy: uid, updatedAt: now,
        }, { merge: true });
      }
      if (action === 'member.kick') changes = {
        memberIds: FieldValue.arrayRemove(targetId), pendingUserIds: FieldValue.arrayRemove(targetId),
        moderatorIds: FieldValue.arrayRemove(targetId), staffIds: FieldValue.arrayRemove(targetId),
        coAdminIds: FieldValue.arrayRemove(targetId), updatedAt: now,
      };
      if (action === 'member.kick') tx.set(roomRef.collection('roomMembers').doc(targetId), { userId: targetId, status: 'kicked', updatedAt: now }, { merge: true });
    } else if (action === 'message.delete') {
      if (!messageId) fail('invalid-argument', 'A message ID is required.');
      const messageRef = roomRef.collection('messages').doc(messageId);
      const messageSnap = await tx.get(messageRef);
      if (!messageSnap.exists) fail('not-found', 'Message not found.');
      if (!isRoomModerator && messageSnap.get('senderId') !== uid) fail('permission-denied', 'You can remove only your own message.');
      tx.update(messageRef, {
        text: '', bookAttachment: FieldValue.delete(), roomAttachment: FieldValue.delete(),
        replyTo: FieldValue.delete(), mentions: FieldValue.delete(), imageUrl: FieldValue.delete(),
        audioUrl: FieldValue.delete(), fileUrl: FieldValue.delete(), attachments: FieldValue.delete(),
        mediaAttachments: FieldValue.delete(), isDeletedForEveryone: true, deletedAt: now,
        deletedBy: uid,
      });
      tx.delete(roomRef.collection('pinnedMessages').doc(messageId));
      const removedText = String(messageSnap.get('text') || '');
      auditDetails = {
        senderId: messageSnap.get('senderId') || '',
        removedRoomInvite: Boolean(messageSnap.get('roomAttachment') || /(?:https?:\/\/[^\s]+)?\/rooms\?[^\s]*roomId=/i.test(removedText)),
        removedBook: Boolean(messageSnap.get('bookAttachment')),
        removedMedia: /^\[attachment:(?:image|file|voice):/i.test(removedText),
      };
      changes = room.pinnedMessageId === messageId
        ? { pinnedMessageId: FieldValue.delete(), pinnedMessageText: FieldValue.delete(), pinnedBy: FieldValue.delete(), updatedAt: now }
        : { updatedAt: now };
    } else if (action === 'message.mention.remove') {
      if (!messageId) fail('invalid-argument', 'A message ID is required.');
      const messageRef = roomRef.collection('messages').doc(messageId);
      const messageSnap = await tx.get(messageRef);
      if (!messageSnap.exists || messageSnap.get('senderId') !== uid) fail('permission-denied', 'Only the message author can edit its mentions.');
      if (messageSnap.get('replyTo')) fail('failed-precondition', 'A mention attached to a reply cannot be removed.');
      const mentionUid = targetId;
      const keptMentions = (Array.isArray(messageSnap.get('mentions')) ? messageSnap.get('mentions') : []).filter((mention) => mention.uid !== mentionUid);
      tx.update(messageRef, { mentions: keptMentions });
      auditDetails = { mentionUid };
      changes = { updatedAt: now };
    } else if (action === 'message.pin') {
      if (!isRoomModerator || !messageId) fail('permission-denied', 'Only room moderators can pin messages.');
      const messageRef = roomRef.collection('messages').doc(messageId);
      const messageSnap = await tx.get(messageRef);
      if (!messageSnap.exists) fail('not-found', 'Message not found.');
      const message = messageSnap.data();
      auditDetails = { messagePreview: safeText(message.text || '', 300) };
      const pinRef = roomRef.collection('pinnedMessages').doc(messageId);
      tx.set(pinRef, { id: messageId, messageId, roomId, text: safeText(message.text || `Shared ${message.bookAttachment?.title || 'a book'}`, 300), senderId: message.senderId || '', senderName: safeText(message.senderName || 'Reader', 80), pinnedBy: uid, pinnedAt: now }, { merge: true });
      changes = { pinnedMessageId: messageId, pinnedMessageText: safeText(message.text || `Shared ${message.bookAttachment?.title || 'a book'}`, 300), pinnedBy: uid, updatedAt: now };
    } else if (action === 'message.unpin') {
      if (!isRoomModerator) fail('permission-denied', 'Only room moderators can unpin messages.');
      if (!messageId) fail('invalid-argument', 'Choose the pinned message to remove.');
      tx.delete(roomRef.collection('pinnedMessages').doc(messageId));
      if (room.pinnedMessageId === messageId) changes = { pinnedMessageId: FieldValue.delete(), pinnedMessageText: FieldValue.delete(), pinnedBy: FieldValue.delete(), updatedAt: now };
      else changes = { updatedAt: now };
    } else if (action === 'room.archive') {
      if (!isRoomAdmin) fail('permission-denied', 'Only room admins can archive a room.');
      changes = { isArchived: true, updatedAt: now };
    } else if (action === 'room.restore') {
      if (!isRoomAdmin) fail('permission-denied', 'Only room admins can restore a room.');
      changes = { isArchived: false, updatedAt: now };
    } else {
      fail('invalid-argument', 'Unsupported room management action.');
    }

    tx.update(roomRef, changes);
    const logRef = roomRef.collection('moderationLog').doc();
    tx.create(logRef, {
      id: logRef.id, action, actorId: uid, targetId: auditTarget,
      ...(reason ? { reason } : {}),
      ...(Object.keys(auditDetails).length ? { details: auditDetails } : {}),
      createdAt: now,
    });
    return { ok: true, action };
  });
});

exports.createRedBowlRoom = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in before creating a room.');
  const uid = request.auth.uid;
  const profile = await assertGroupRoomAccount(uid);
  const name = safeText(request.data?.name, 60).trim();
  const topic = safeText(request.data?.topic || '', 180).trim();
  const rules = safeText(request.data?.rules || '', 1200).trim();
  const category = safeId(request.data?.category || 'general');
  const visibility = request.data?.visibility;
  const joinPolicy = request.data?.joinPolicy || 'open';
  const password = typeof request.data?.password === 'string' ? request.data.password : '';
  const allowedCategories = ['general', 'book-club', 'new-releases', 'fantasy-sci-fi', 'graphic-novels', 'writers', 'language', 'other'];
  if (!name) fail('invalid-argument', 'Enter a room name first.');
  if (!['public', 'private', 'password'].includes(visibility)) fail('invalid-argument', 'Choose whether this room is public, private, or password protected.');
  if (!['open', 'approval'].includes(joinPolicy)) fail('invalid-argument', 'Choose a valid join policy.');
  if (!allowedCategories.includes(category)) fail('invalid-argument', 'Choose a valid room category.');
  if (visibility === 'password' && (password.length < 6 || password.length > 64)) fail('invalid-argument', 'Room passwords must be 6–64 characters.');
  const roomRef = db.collection('groupRooms').doc();
  const now = FieldValue.serverTimestamp();
  const isPublic = visibility !== 'private';
  const room = {
    id: roomRef.id, name, logoDataUrl: '', topic, rules, category, visibility,
    creatorId: uid, creatorName: safeText(profile.displayName || request.auth.token.name || 'Reader', 100),
    memberIds: [uid], adminIds: [uid], coAdminIds: [], staffIds: [], moderatorIds: [],
    pendingUserIds: [], bannedUserIds: [], isPublic, isOfficial: false,
    joinPolicy: visibility === 'private' ? 'approval' : joinPolicy, allowBookSharing: true, slowModeSeconds: 0,
    lastMessage: 'Room created', lastSenderId: uid, createdAt: now, updatedAt: now,
  };
  const batch = db.batch();
  batch.set(roomRef, room);
  if (visibility === 'password') {
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = crypto.scryptSync(password, salt, 64).toString('hex');
    batch.set(db.collection('groupRoomSecrets').doc(roomRef.id), { salt, passwordHash, createdAt: now });
  }
  batch.set(roomRef.collection('roomMembers').doc(uid), { userId: uid, status: 'active', joinedAt: now, updatedAt: now });
  await batch.commit();
  return { id: roomRef.id };
});

exports.sendGroupRoomMessage = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in before sending a room message.');
  const uid = request.auth.uid;
  const user = await assertGroupRoomAccount(uid);
  const roomId = safeId(request.data?.roomId);
  const text = safeUserContent(request.data?.text, 3000);
  const options = request.data?.options && typeof request.data.options === 'object' ? request.data.options : {};
  if (!roomId || (!text && !options.bookAttachment)) fail('invalid-argument', 'Write a message or attach a book.');
  const roomRef = db.collection('groupRooms').doc(roomId);
  const roomSnap = await roomRef.get();
  if (!roomSnap.exists) fail('not-found', 'Room not found.');
  const room = roomSnap.data();
  if (room.isArchived === true) fail('failed-precondition', 'This room is archived.');
  if (!(room.memberIds || []).includes(uid) || (room.bannedUserIds || []).includes(uid)) {
    fail('permission-denied', 'Join this room before sending messages.');
  }
  let bookAttachment;
  if (options.bookAttachment) {
    if (room.allowBookSharing === false) fail('failed-precondition', 'Book sharing is disabled in this room.');
    const bookId = safeId(options.bookAttachment.id || options.bookAttachment.bookId);
    if (!bookId) fail('invalid-argument', 'Choose a valid published book.');
    let bookSnap = await db.collection('books').doc(bookId).get();
    if (!bookSnap.exists) bookSnap = await defaultDb.collection('books').doc(bookId).get();
    if (!bookSnap.exists || bookSnap.get('status') !== 'published') fail('permission-denied', 'Only published books can be shared in rooms.');
    const book = bookSnap.data();
    bookAttachment = {
      id: bookId,
      title: safeText(book.title || 'Book', 200),
      author: safeText(book.authorName || book.author || 'Author', 120),
      coverURL: safeText(book.coverURL || '', 5000),
      description: safeText(book.shortDescription || book.description || '', 300),
      redCode: safeText(book.redCode || '', 12),
    };
  }
  let roomAttachment;
  const roomLinkText = text.match(/https?:\/\/[^\s<>"']+/i)?.[0]?.replace(/[),.;!?]+$/, '');
  if (roomLinkText) {
    try {
      const url = new URL(roomLinkText);
      if (['redcover.app', 'www.redcover.app', 'redbowl.redcover.app'].includes(url.hostname.toLowerCase())) {
        const linkedRoomId = safeId(url.searchParams.get('roomId') || url.pathname.match(/^\/rooms\/([^/]+)/)?.[1] || '');
        if (linkedRoomId) {
          const linkedRoomSnap = await db.collection('groupRooms').doc(linkedRoomId).get();
          if (linkedRoomSnap.exists && linkedRoomSnap.get('isPublic') === true && linkedRoomSnap.get('isArchived') !== true) {
            const linkedRoom = linkedRoomSnap.data();
            roomAttachment = {
              id: linkedRoomId,
              name: safeText(linkedRoom.name || 'Reading room', 60),
              description: safeText(linkedRoom.topic || '', 500),
              logoDataUrl: safeText(linkedRoom.logoDataUrl || '', 250000),
              memberCount: Array.isArray(linkedRoom.memberIds) ? linkedRoom.memberIds.length : 0,
              category: safeText(linkedRoom.category || 'general', 40),
              ownerUsername: safeText((await getOrCreateRedBowlProfile(String(linkedRoom.creatorId || ''))).username || 'room-owner', 24),
              ownerUid: String(linkedRoom.creatorId || ''),
              visibility: linkedRoom.visibility === 'password' ? 'password' : 'public',
              joinPolicy: linkedRoom.joinPolicy === 'approval' ? 'approval' : 'open',
              inviteUrl: `https://redcover.app/rooms?roomId=${encodeURIComponent(linkedRoomId)}`,
            };
          }
        }
      }
    } catch { /* Keep ordinary or malformed links as plain chat text. */ }
  }
  const bowlProfile = await getOrCreateRedBowlProfile(uid);
  const senderName = safeText(bowlProfile.displayName || `Reader ${uid.slice(-4)}`, 36);
  const senderAvatar = safeText(bowlProfile.avatarDataUrl || '', 360000);
  const requestedMentionUids = [...new Set(Array.isArray(options.mentionUids) ? options.mentionUids.map((id) => safeId(id)).filter((id) => id && id !== uid) : [])].slice(0, 10);
  const mentionRecords = [];
  for (const mentionUid of requestedMentionUids) {
    if (!(room.memberIds || []).includes(mentionUid) || (room.bannedUserIds || []).includes(mentionUid)) continue;
    const mentionedProfile = await getOrCreateRedBowlProfile(mentionUid);
    mentionRecords.push({ uid: mentionUid, username: safeText(mentionedProfile.username || `rb_${mentionUid.slice(0, 8)}`, 24) });
  }
  const reply = options.replyTo && typeof options.replyTo === 'object' ? {
    id: safeId(options.replyTo.id),
    text: safeText(options.replyTo.text || 'Message', 500),
    senderName: safeText(options.replyTo.senderName || 'Reader', 100),
    senderId: safeId(options.replyTo.senderId),
  } : null;
  const messageRef = roomRef.collection('messages').doc();
  const rateRef = roomRef.collection('rateLimits').doc(uid);
  const preview = bookAttachment ? `📚 Shared book: ${bookAttachment.title}` : roomAttachment ? `🏠 Shared room: ${roomAttachment.name}` : text;
  const nowMs = Date.now();
  await db.runTransaction(async (tx) => {
    const [latestRoom, rateSnap] = await Promise.all([tx.get(roomRef), tx.get(rateRef)]);
    if (!latestRoom.exists || latestRoom.get('isArchived') === true) fail('failed-precondition', 'This room is no longer available.');
    const currentRoom = latestRoom.data();
    if (!(currentRoom.memberIds || []).includes(uid) || (currentRoom.bannedUserIds || []).includes(uid)) {
      fail('permission-denied', 'You do not have permission to post in this room.');
    }
    const slowModeSeconds = Number(currentRoom.slowModeSeconds || 0);
    const lastAt = Number(rateSnap.get('lastMessageAtMs') || 0);
    const remainingMs = slowModeSeconds * 1000 - (nowMs - lastAt);
    if (remainingMs > 0) fail('resource-exhausted', `Slow mode is on. Wait ${Math.ceil(remainingMs / 1000)} seconds.`);
    const message = {
      id: messageRef.id, roomId, senderId: uid, senderName, senderAvatar,
      text, createdAt: FieldValue.serverTimestamp(),
      ...(reply?.id ? { replyTo: reply } : {}),
      ...(mentionRecords.length ? { mentions: mentionRecords } : {}),
      ...(bookAttachment ? { bookAttachment } : {}),
      ...(roomAttachment ? { roomAttachment } : {}),
    };
    tx.create(messageRef, message);
    tx.set(rateRef, { userId: uid, lastMessageAtMs: nowMs }, { merge: true });
    tx.update(roomRef, {
      lastMessage: preview.slice(0, 200), lastSenderId: uid,
      lastMessageAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    });
  });
  if (mentionRecords.length) {
    const batch = db.batch();
    for (const mention of mentionRecords) {
      const notificationRef = db.collection('notifications').doc(`rbm_${messageRef.id}_${mention.uid}`);
      batch.set(notificationRef, {
        id: notificationRef.id, recipientId: mention.uid, actorId: uid, actorName: senderName,
        type: 'red_bowl_mention', category: 'messages', title: `${senderName} mentioned you in ${safeText(room.name || 'a room', 60)}`,
        body: text.slice(0, 180), roomId, roomName: safeText(room.name || 'Reading room', 60),
        roomDescription: safeText(room.topic || '', 180),
        actorUsername: safeText(bowlProfile.username || `rb_${uid.slice(0, 8)}`, 24),
        messageId: messageRef.id, targetId: messageRef.id, link: `/rooms?roomId=${encodeURIComponent(roomId)}&messageId=${encodeURIComponent(messageRef.id)}`,
        read: false, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    }
    await batch.commit();
  }
  return { ok: true, id: messageRef.id };
});

exports.openGroupRoomDM = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in before opening a room DM.');
  const uid = request.auth.uid;
  await assertGroupRoomAccount(uid);
  const roomId = safeId(request.data?.roomId);
  const otherUid = safeId(request.data?.otherUid);
  if (!roomId || !otherUid || uid === otherUid) fail('invalid-argument', 'Choose another member of this room.');
  const roomSnap = await db.collection('groupRooms').doc(roomId).get();
  if (!roomSnap.exists) fail('not-found', 'Room not found.');
  const room = roomSnap.data();
  if (room.isArchived === true || !(room.memberIds || []).includes(uid) || !(room.memberIds || []).includes(otherUid)
    || (room.bannedUserIds || []).includes(uid) || (room.bannedUserIds || []).includes(otherUid)) {
    fail('permission-denied', 'Both readers must be active members of this room to start a DM.');
  }
  const participantIds = [uid, otherUid].sort();
  const id = crypto.createHash('sha256').update(`${roomId}:${participantIds.join(':')}`).digest('hex');
  const ref = db.collection('groupRoomDMs').doc(id);
  await db.runTransaction(async (tx) => {
    const existing = await tx.get(ref);
    if (existing.exists) {
      if (existing.get('roomId') !== roomId || JSON.stringify(existing.get('participantIds')) !== JSON.stringify(participantIds)) fail('permission-denied', 'The DM record does not match this room.');
      return;
    }
    tx.create(ref, {
      id, roomId, roomName: safeText(room.name || 'Room', 60), participantIds,
      lastMessage: '', lastSenderId: '', createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    });
  });
  return { id };
});

exports.sendGroupRoomDM = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in before sending a room DM.');
  const uid = request.auth.uid;
  await assertGroupRoomAccount(uid);
  const bowlProfile = await getOrCreateRedBowlProfile(uid);
  const threadId = safeId(request.data?.threadId);
  const text = safeUserContent(request.data?.text, 3000);
  if (!threadId || !text) fail('invalid-argument', 'Write a message first.');
  if (text.trim().split(/\s+/).filter(Boolean).length > 400) fail('invalid-argument', 'Room DMs are limited to 400 words.');
  const threadRef = db.collection('groupRoomDMs').doc(threadId);
  const messageRef = threadRef.collection('messages').doc();
  await db.runTransaction(async (tx) => {
    const threadSnap = await tx.get(threadRef);
    if (!threadSnap.exists || !(threadSnap.get('participantIds') || []).includes(uid)) fail('permission-denied', 'You are not part of this room DM.');
    const roomRef = db.collection('groupRooms').doc(threadSnap.get('roomId'));
    const roomSnap = await tx.get(roomRef);
    if (!roomSnap.exists || roomSnap.get('isArchived') === true) fail('failed-precondition', 'This room is closed.');
    const members = roomSnap.get('memberIds') || [];
    const banned = roomSnap.get('bannedUserIds') || [];
    if (!(threadSnap.get('participantIds') || []).every((id) => members.includes(id) && !banned.includes(id))) fail('permission-denied', 'Both readers must remain active members of this room.');
    tx.create(messageRef, {
      id: messageRef.id, threadId, senderId: uid,
      senderName: safeText(bowlProfile.displayName || `Reader ${uid.slice(-4)}`, 36),
      senderAvatar: safeText(bowlProfile.avatarDataUrl || '', 360000),
      text, createdAt: FieldValue.serverTimestamp(),
    });
    tx.update(threadRef, { lastMessage: text.slice(0, 180), lastSenderId: uid, updatedAt: FieldValue.serverTimestamp() });
  });
  return { ok: true, id: messageRef.id };
});

exports.createGroupRoomPost = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in before posting.');
  const uid = request.auth.uid;
  await assertGroupRoomAccount(uid);
  const roomId = safeId(request.data?.roomId);
  const promotionRoomId = safeId(request.data?.promotionRoomId || '');
  const text = String(request.data?.text || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, 15000);
  if (text.split(/\s+/).filter(Boolean).length > 2000) fail('invalid-argument', 'A post can contain up to 2,000 words.');
  const imageUrl = String(request.data?.imageUrl || '');
  if (imageUrl && (imageUrl.length > 360000 || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(imageUrl))) fail('invalid-argument', 'Use a PNG, JPG, or WebP image under 250 KB.');
  if ((!roomId && !promotionRoomId && !imageUrl) || (!text && !promotionRoomId && !imageUrl)) fail('invalid-argument', 'Add post text, a photo, or a public room promotion.');
  let roomSnap = null;
  if (roomId) {
    roomSnap = await db.collection('groupRooms').doc(roomId).get();
    if (!roomSnap.exists || roomSnap.get('isArchived') === true || !(roomSnap.get('memberIds') || []).includes(uid)
      || (roomSnap.get('bannedUserIds') || []).includes(uid)) fail('permission-denied', 'Join an active room before posting there.');
  }
  const bowlProfile = await getOrCreateRedBowlProfile(uid);
  let promotionRoom = null;
  if (promotionRoomId) {
    const promotionSnap = await db.collection('groupRooms').doc(promotionRoomId).get();
    if (!promotionSnap.exists || promotionSnap.get('isPublic') !== true || promotionSnap.get('isArchived') === true) fail('not-found', 'The promoted room must be an active public Red Bowl room.');
    const promoted = promotionSnap.data();
    const promotionOwner = await getOrCreateRedBowlProfile(String(promoted.creatorId || ''));
    promotionRoom = {
      id: promotionRoomId,
      name: safeText(promoted.name || 'Reading room', 60),
      description: safeText(promoted.topic || '', 500),
      logoDataUrl: safeText(promoted.logoDataUrl || '', 300000),
      memberCount: Array.isArray(promoted.memberIds) ? promoted.memberIds.length : 0,
      category: safeText(promoted.category || 'general', 40),
      ownerUsername: safeText(promotionOwner.username || 'room-owner', 24),
      ownerUid: String(promoted.creatorId || ''),
      visibility: promoted.visibility === 'password' ? 'password' : 'public',
      joinPolicy: promoted.joinPolicy === 'approval' ? 'approval' : 'open',
      inviteUrl: `https://redcover.app/rooms?roomId=${encodeURIComponent(promotionRoomId)}`,
    };
  }
  const ref = db.collection('groupRoomPosts').doc();
  const rateRef = db.collection('redBowlCenterPostRateLimits').doc(uid);
  await db.runTransaction(async (tx) => {
    const rateSnap = await tx.get(rateRef);
    const nowMs = Date.now();
    const recent = (Array.isArray(rateSnap.get('timestamps')) ? rateSnap.get('timestamps') : []).filter((time) => Number(time) > nowMs - 60_000);
    if (recent.length >= 5) fail('resource-exhausted', 'You have shared several posts recently. Wait a minute and try again.');
    tx.create(ref, {
    id: ref.id, roomId: roomId || '', roomName: roomSnap ? safeText(roomSnap.get('name') || 'Room', 60) : 'Red Bowl Centers',
    isPublic: true, authorId: uid,
    authorName: safeText(bowlProfile.displayName || `Reader ${uid.slice(-4)}`, 36),
    authorAvatar: safeText(bowlProfile.avatarDataUrl || '', 360000),
    text, ...(imageUrl ? { imageUrl } : {}), ...(promotionRoom ? { promotionRoom } : {}), likesCount: 0, commentsCount: 0, isDeleted: false,
    createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    });
    tx.set(rateRef, { timestamps: [...recent, nowMs], updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
  return { id: ref.id };
});

exports.manageGroupRoomPost = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in before editing a post.');
  const uid = request.auth.uid;
  await assertGroupRoomAccount(uid);
  const postId = safeId(request.data?.postId);
  const action = safeId(request.data?.action);
  if (!postId || !['edit', 'delete'].includes(action)) fail('invalid-argument', 'Choose a valid post action.');
  const postRef = db.collection('groupRoomPosts').doc(postId);
  const postSnap = await postRef.get();
  if (!postSnap.exists || postSnap.get('isDeleted') === true) fail('not-found', 'This post is no longer available.');
  const roomRef = db.collection('groupRooms').doc(postSnap.get('roomId'));
  const roomSnap = await roomRef.get();
  if (!roomSnap.exists || !(roomSnap.get('memberIds') || []).includes(uid)) fail('permission-denied', 'You must remain a member of this room.');
  const isAuthor = postSnap.get('authorId') === uid;
  const isModerator = [roomSnap.get('creatorId'), ...(roomSnap.get('adminIds') || []), ...(roomSnap.get('coAdminIds') || []), ...(roomSnap.get('staffIds') || []), ...(roomSnap.get('moderatorIds') || [])].includes(uid);
  if (action === 'edit') {
    if (!isAuthor) fail('permission-denied', 'Only the post author can edit it.');
    const text = String(request.data?.text || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, 15000);
    if (text.split(/\s+/).filter(Boolean).length > 2000) fail('invalid-argument', 'A post can contain up to 2,000 words.');
    if (!text) fail('invalid-argument', 'A post cannot be empty.');
    await postRef.update({ text, updatedAt: FieldValue.serverTimestamp(), editedAt: FieldValue.serverTimestamp() });
  } else {
    if (!isAuthor && !isModerator) fail('permission-denied', 'Only the author or room staff can remove this post.');
    await postRef.update({ isDeleted: true, deletedAt: FieldValue.serverTimestamp(), deletedBy: uid, updatedAt: FieldValue.serverTimestamp() });
  }
  return { ok: true };
});

exports.reportGroupRoomPost = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in before reporting a post.');
  const uid = request.auth.uid;
  await assertGroupRoomAccount(uid);
  const postId = safeId(request.data?.postId);
  const reason = safeText(request.data?.reason, 240);
  if (!postId || !reason) fail('invalid-argument', 'Choose a reason for this report.');
  const postSnap = await db.collection('groupRoomPosts').doc(postId).get();
  if (!postSnap.exists || postSnap.get('isDeleted') === true) fail('not-found', 'This post is no longer available.');
  const reportId = `group_room_post_${postId}_${uid}`;
  await db.collection('reports').doc(reportId).create({
    reporterId: uid, targetType: 'groupRoomPost', targetId: postId,
    roomId: safeId(postSnap.get('roomId')), reason, status: 'open',
    createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
  }).catch((error) => {
    if (error.code === 6 || error.code === 'already-exists') fail('already-exists', 'You have already reported this post.');
    throw error;
  });
  return { ok: true };
});

exports.toggleGroupRoomPostLike = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in before reacting.');
  const uid = request.auth.uid;
  await assertGroupRoomAccount(uid);
  const postId = safeId(request.data?.postId);
  if (!postId) fail('invalid-argument', 'A post ID is required.');
  const postRef = db.collection('groupRoomPosts').doc(postId);
  const likeRef = postRef.collection('likes').doc(uid);
  return db.runTransaction(async (tx) => {
    const postSnap = await tx.get(postRef);
    if (!postSnap.exists || postSnap.get('isDeleted') === true) fail('not-found', 'This post is no longer available.');
    const roomId = safeId(postSnap.get('roomId') || '');
    if (roomId) {
      const roomSnap = await tx.get(db.collection('groupRooms').doc(roomId));
      if (!roomSnap.exists || postSnap.get('isPublic') !== true || (roomSnap.get('bannedUserIds') || []).includes(uid)) fail('permission-denied', 'This room post is unavailable to your account.');
    } else if (postSnap.get('isPublic') !== true) fail('permission-denied', 'This post is private.');
    const existing = await tx.get(likeRef);
    if (existing.exists) {
      tx.delete(likeRef);
      tx.update(postRef, { likesCount: Math.max(0, Number(postSnap.get('likesCount') || 0) - 1), updatedAt: FieldValue.serverTimestamp() });
      return { liked: false };
    }
    tx.create(likeRef, { userId: uid, createdAt: FieldValue.serverTimestamp() });
    tx.update(postRef, { likesCount: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() });
    return { liked: true };
  });
});

exports.addGroupRoomPostComment = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth?.uid) fail('unauthenticated', 'Sign in before commenting.');
  const uid = request.auth.uid;
  await assertGroupRoomAccount(uid);
  const postId = safeId(request.data?.postId);
  const text = safeText(request.data?.text, 1000);
  if (!postId || !text) fail('invalid-argument', 'Write a comment first.');
  const postRef = db.collection('groupRoomPosts').doc(postId);
  const postSnap = await postRef.get();
  if (!postSnap.exists || postSnap.get('isDeleted') === true) fail('not-found', 'This post is no longer available.');
  const postRoomId = safeId(postSnap.get('roomId') || '');
  if (postRoomId) {
    const roomSnap = await db.collection('groupRooms').doc(postRoomId).get();
    if (!roomSnap.exists || postSnap.get('isPublic') !== true || (roomSnap.get('bannedUserIds') || []).includes(uid)) fail('permission-denied', 'This room post is unavailable to your account.');
  } else if (postSnap.get('isPublic') !== true) fail('permission-denied', 'This post is private.');
  const bowlProfile = await getOrCreateRedBowlProfile(uid);
  const commentRef = postRef.collection('comments').doc();
  await db.runTransaction(async (tx) => {
    const [latestPost, latestRoom] = await Promise.all([
      tx.get(postRef),
      ...(postRoomId ? [tx.get(db.collection('groupRooms').doc(postRoomId))] : []),
    ]);
    if (!latestPost.exists || latestPost.get('isDeleted') === true) fail('not-found', 'This post is no longer available.');
    if (postRoomId && (!latestRoom?.exists || latestPost.get('isPublic') !== true || (latestRoom.get('bannedUserIds') || []).includes(uid))) fail('permission-denied', 'This room post is unavailable to your account.');
    tx.create(commentRef, { id: commentRef.id, postId, authorId: uid, authorName: safeText(bowlProfile.displayName || `Reader ${uid.slice(-4)}`, 36), authorAvatar: safeText(bowlProfile.avatarDataUrl || '', 360000), text, createdAt: FieldValue.serverTimestamp() });
    tx.update(postRef, { commentsCount: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() });
  });
  return { id: commentRef.id };
});

/**
 * Generates short-lived (1 hour) Cloudflare Calls TURN credentials for authenticated
 * participants of an active Co-Reading server. Secrets never leave the backend.
 */
exports.getCoReadingTurnCredentials = onCall(
  { region: 'us-central1', invoker: 'public', secrets: [CF_TURN_KEY_ID, CF_TURN_API_TOKEN] },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'Sign in to start a voice call.');

    const sessionId = safeId(request.data?.sessionId);
    const chatId = safeId(request.data?.chatId);
    if (!sessionId && !chatId) {
      throw new HttpsError('invalid-argument', 'Invalid session or chat ID.');
    }

    if (sessionId) {
      const sessionSnap = await db.collection('readingSessions').doc(sessionId).get();
      if (!sessionSnap.exists) throw new HttpsError('not-found', 'Co-reading server not found.');
      const session = sessionSnap.data() || {};
      if (session.hostId !== uid && session.participantId !== uid) {
        throw new HttpsError('permission-denied', 'Only members of this server can request call credentials.');
      }
    } else if (chatId) {
      const chatSnap = await db.collection('chats').doc(chatId).get();
      if (!chatSnap.exists) throw new HttpsError('not-found', 'Chat not found.');
      const chat = chatSnap.data() || {};
      if (chat.participantA !== uid && chat.participantB !== uid) {
        throw new HttpsError('permission-denied', 'Only participants of this chat can request call credentials.');
      }
    }

    const keyId = (CF_TURN_KEY_ID.value() || '').trim();
    const apiToken = (CF_TURN_API_TOKEN.value() || '').trim();
    if (!keyId || !apiToken) {
      logger.warn('TURN relay credentials are not configured, falling back to STUN.');
      return { iceServers: [] };
    }

    const response = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ttl: 3600 }),
      }
    );

    if (!response.ok) {
      logger.warn('Cloudflare TURN credential request failed, falling back to STUN', { status: response.status });
      return { iceServers: [] };
    }

    const payload = await response.json();
    const iceServers = Array.isArray(payload?.iceServers)
      ? payload.iceServers
      : payload?.iceServers
      ? [payload.iceServers]
      : [];

    return { iceServers };
  }
);
