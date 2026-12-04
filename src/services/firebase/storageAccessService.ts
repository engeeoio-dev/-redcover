import { httpsCallable } from 'firebase/functions';
import { auth, functions } from './firebaseConfig';

type SignedReadResult = { url: string; expiresAt: string };

export async function getBookPdfAccessUrl(bookId: string): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in to open this PDF.');
  await user.getIdToken();

  const getAccess = httpsCallable<{ bookId: string }, SignedReadResult>(functions, 'getBookPdfAccess');
  try {
    const result = await getAccess({ bookId });
    return result.data.url;
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    if (code !== 'functions/unauthenticated' || auth.currentUser?.uid !== user.uid) throw error;
    await user.getIdToken(true);
    try {
      const retry = await getAccess({ bookId });
      return retry.data.url;
    } catch (retryError) {
      const retryCode =
        retryError && typeof retryError === 'object' && 'code' in retryError
          ? String(retryError.code)
          : '';
      if (retryCode === 'functions/unauthenticated' && import.meta.env.DEV) {
        throw new Error(
          'Firebase rejected the localhost PDF request. Register the App Check debug token printed in the browser console for this app, then reload.'
        );
      }
      throw retryError;
    }
  }
}

export async function getChatAttachmentAccessUrl(
  conversationId: string,
  messageId: string,
  conversationType: 'direct' | 'group'
): Promise<string> {
  const result = await httpsCallable<{
    conversationId: string;
    messageId: string;
    conversationType: 'direct' | 'group';
  }, SignedReadResult>(functions, 'getChatAttachmentAccess')({ conversationId, messageId, conversationType });
  return result.data.url;
}
