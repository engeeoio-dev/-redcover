import { NotificationItem } from '../../models/types';

export const READING_INVITE_EXPIRY_MS = 3 * 60 * 60 * 1000;

export function isReadingInviteExpired(createdAt?: string): boolean {
  if (!createdAt) return true;
  const ts = Date.parse(createdAt);
  if (!Number.isFinite(ts)) return true;
  return Date.now() - ts > READING_INVITE_EXPIRY_MS;
}

export function getNotificationDestination(notif: NotificationItem): string {
  const link = (notif.link || '').trim();
  if (!link) return '';
  if (
    (notif.type === 'book_comment' || notif.type === 'comment_reply') &&
    link.startsWith('/book/') &&
    !link.includes('openComments=')
  ) {
    return link.includes('?') ? `${link}&openComments=1` : `${link}?openComments=1`;
  }
  return link;
}

export interface BundledNotification {
  key: string;
  primary: NotificationItem;
  items: NotificationItem[];
  count: number;
  unread: boolean;
  displayTitle: string;
  displayBody: string;
  destination: string;
}

function getBundleKey(n: NotificationItem): string | null {
  const isLike = n.type === 'book_like';
  const isSave = n.category === 'books' && n.title?.toLowerCase().includes('saved');
  const isComment = n.type === 'book_comment' || n.type === 'comment_reply';
  if (!isLike && !isSave && !isComment) return null;

  const kind = isLike ? 'like' : isSave ? 'save' : 'comment';
  const cleanLink = (n.link || '').split('?')[0];
  if (cleanLink && cleanLink !== '/') {
    return `${kind}:${cleanLink}`;
  }
  if (n.targetId) {
    return `${kind}:target:${n.targetId}`;
  }
  const quotedTitle = n.body?.match(/"([^"]+)"/)?.[1];
  if (quotedTitle) {
    return `${kind}:title:${quotedTitle.toLowerCase()}`;
  }
  return null;
}

export function bundleNotifications(list: NotificationItem[]): BundledNotification[] {
  const result: BundledNotification[] = [];
  const bundleIndexByKey = new Map<string, number>();

  for (const item of list) {
    const bKey = getBundleKey(item);
    if (!bKey) {
      result.push({
        key: item.id,
        primary: item,
        items: [item],
        count: 1,
        unread: !item.read,
        displayTitle: item.title,
        displayBody: item.body,
        destination: getNotificationDestination(item),
      });
      continue;
    }

    const existingIdx = bundleIndexByKey.get(bKey);
    if (existingIdx === undefined) {
      bundleIndexByKey.set(bKey, result.length);
      result.push({
        key: bKey,
        primary: item,
        items: [item],
        count: 1,
        unread: !item.read,
        displayTitle: item.title,
        displayBody: item.body,
        destination: getNotificationDestination(item),
      });
    } else {
      const bundle = result[existingIdx];
      bundle.items.push(item);
      bundle.count = bundle.items.length;
      if (!item.read) bundle.unread = true;

      const others = bundle.count - 1;
      const othersLabel = `${others} ${others === 1 ? 'other' : 'others'}`;
      const actor = bundle.primary.actorName || 'Someone';
      if (bKey.startsWith('like:')) {
        bundle.displayTitle = `+1 like by ${actor} · ${othersLabel}`;
      } else if (bKey.startsWith('save:')) {
        bundle.displayTitle = `+1 save by ${actor} · ${othersLabel}`;
      } else {
        bundle.displayTitle = `+1 comment by ${actor} · ${othersLabel}`;
      }
    }
  }

  return result;
}
