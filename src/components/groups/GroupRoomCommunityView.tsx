import React, { useEffect, useState } from 'react';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { BookOpen, Loader2, MessageCircle, Send, ThumbsUp, Users } from 'lucide-react';
import { db } from '../../services/firebase/firebaseConfig';
import { toIsoString } from '../../services/firebase/storageService';
import { UserProfile } from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';
import { GroupRoom, GroupRoomPost, GroupRoomPostComment, addGroupRoomPostComment, createGroupRoomPost, toggleGroupRoomPostLike } from '../../services/firebase/groupRoomService';

interface Props {
  currentUser: UserProfile;
  rooms: GroupRoom[];
  addToast: (message: string, type?: any) => void;
}

const PostCard: React.FC<{ post: GroupRoomPost; currentUser: UserProfile; canInteract: boolean; addToast: Props['addToast'] }> = ({ post, currentUser, canInteract, addToast }) => {
  const [liked, setLiked] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<GroupRoomPostComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => onSnapshot(doc(db, 'groupRoomPosts', post.id, 'likes', currentUser.uid), (snap) => setLiked(snap.exists()), () => setLiked(false)), [post.id, currentUser.uid]);
  useEffect(() => {
    if (!commentsOpen) return;
    return onSnapshot(query(collection(db, 'groupRoomPosts', post.id, 'comments')), (snap) => {
      setComments(snap.docs.map((item) => ({ id: item.id, postId: post.id, authorId: String(item.data().authorId || ''), authorName: String(item.data().authorName || 'Reader'), authorAvatar: String(item.data().authorAvatar || ''), text: String(item.data().text || ''), createdAt: toIsoString(item.data().createdAt) })).sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()));
    }, () => addToast('Join this room before reading its comments.', 'error'));
  }, [commentsOpen, post.id, addToast]);

  const toggleLike = async () => {
    if (busy || !canInteract) return;
    setBusy(true);
    try { await toggleGroupRoomPostLike(post.id); }
    catch { addToast('Could not update this reaction. Make sure you are still a room member.', 'error'); }
    finally { setBusy(false); }
  };

  const submitComment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canInteract || !commentText.trim() || busy) return;
    setBusy(true);
    try { await addGroupRoomPostComment(post.id, commentText); setCommentText(''); }
    catch { addToast('Could not post your comment. Join the room and retry.', 'error'); }
    finally { setBusy(false); }
  };

  return <article className="overflow-hidden rounded-2xl border border-[#E7E7EC] bg-white shadow-sm dark:border-[#33333D] dark:bg-[#19191F]">
    <div className="flex items-center gap-2.5 border-b border-[#F0F0F3] px-4 py-3 dark:border-[#2C2C35]"><UserAvatar photoURL={post.authorAvatar} name={post.authorName} size="sm" /><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-[#303039] dark:text-white">{post.authorName}</p><p className="truncate text-[10px] text-[#858590]">in {post.roomName} · {post.createdAt ? new Date(post.createdAt).toLocaleString() : ''}</p></div><BookOpen className="h-4 w-4 text-[#E43136]" /></div>
    <p className="whitespace-pre-wrap break-words px-4 py-4 text-sm leading-relaxed text-[#33333D] dark:text-[#E4E4E9]">{post.text}</p>
    <div className="flex flex-wrap items-center gap-4 border-t border-[#F0F0F3] px-4 py-2.5 dark:border-[#2C2C35]"><button type="button" onClick={() => void toggleLike()} disabled={busy || !canInteract} title={canInteract ? 'React to this post' : 'Join the room to react'} className={`inline-flex items-center gap-1.5 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${liked ? 'text-[#E43136]' : 'text-[#6F6F79]'}`}><ThumbsUp className="h-4 w-4" />{post.likesCount || 0}</button><button type="button" disabled={!canInteract} onClick={() => setCommentsOpen((value) => !value)} title={canInteract ? 'Read and add comments' : 'Join the room to comment'} className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#6F6F79] disabled:cursor-not-allowed disabled:opacity-50"><MessageCircle className="h-4 w-4" />{post.commentsCount || 0} comments</button>{!canInteract && <span className="text-[10px] text-[#858590]">Join {post.roomName} to react or comment.</span>}</div>
    {commentsOpen && <div className="space-y-3 border-t border-[#F0F0F3] bg-[#FCFCFD] p-4 dark:border-[#2C2C35] dark:bg-[#15151A]">{comments.map((comment) => <div key={comment.id} className="flex items-start gap-2"><UserAvatar photoURL={comment.authorAvatar} name={comment.authorName} size="sm" /><div className="min-w-0 rounded-xl bg-[#F1F1F4] px-3 py-2 dark:bg-[#23232B]"><p className="text-[10px] font-semibold text-[#42424C] dark:text-white">{comment.authorName}</p><p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-[#555560] dark:text-[#D3D3DA]">{comment.text}</p></div></div>)}<form onSubmit={submitComment} className="flex gap-2"><input value={commentText} onChange={(event) => setCommentText(event.target.value)} maxLength={1000} placeholder="Add a comment to this room post" className="min-w-0 flex-1 rounded-xl border border-[#DDDDE3] bg-white px-3 py-2 text-xs outline-none dark:border-[#363640] dark:bg-[#1B1B22]" /><button disabled={busy || !commentText.trim()} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#E43136] text-white disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}</button></form></div>}
  </article>;
};

export const GroupRoomCommunityView: React.FC<Props> = ({ currentUser, rooms, addToast }) => {
  const [posts, setPosts] = useState<GroupRoomPost[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState('');
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [posting, setPosting] = useState(false);
  const myRooms = rooms.filter((room) => room.memberIds.includes(currentUser.uid) && !room.isArchived);

  useEffect(() => onSnapshot(query(collection(db, 'groupRoomPosts'), where('isPublic', '==', true)), (snap) => {
    const next = snap.docs.map((item) => ({
      id: item.id, roomId: String(item.data().roomId || ''), roomName: String(item.data().roomName || 'Room'),
      isPublic: item.data().isPublic === true, authorId: String(item.data().authorId || ''),
      authorName: String(item.data().authorName || 'Reader'), authorAvatar: String(item.data().authorAvatar || ''),
      text: String(item.data().text || ''), likesCount: Number(item.data().likesCount || 0),
      commentsCount: Number(item.data().commentsCount || 0), isDeleted: item.data().isDeleted === true,
      createdAt: toIsoString(item.data().createdAt),
    } satisfies GroupRoomPost)).filter((post) => !post.isDeleted).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    setPosts(next);
    setLoading(false);
  }, (error) => {
    console.warn('Room community feed failed:', error);
    setLoading(false);
    addToast('Could not load room community posts. Check Firestore rules deployment.', 'error');
  }), [addToast]);

  const submitPost = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedRoomId || !draft.trim() || posting) return;
    setPosting(true);
    try { await createGroupRoomPost(selectedRoomId, draft); setDraft(''); addToast('Your room post is live.', 'success'); }
    catch (error) { console.error('Room community post failed:', error); addToast('Could not post. Confirm you are still a member of that room.', 'error'); }
    finally { setPosting(false); }
  };

  return <div className="flex min-h-0 flex-1 overflow-hidden bg-[#FAFAFB] dark:bg-[#111116]"><div className="mx-auto flex min-h-0 w-full max-w-3xl flex-col overflow-y-auto px-3 py-4 sm:px-6">
    <header className="mb-4 rounded-2xl border border-[#E7E7EC] bg-white p-4 dark:border-[#33333D] dark:bg-[#19191F]"><div className="flex items-start gap-3"><div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#E43136]/10 text-[#E43136]"><Users className="h-5 w-5" /></div><div><h2 className="text-base font-bold text-[#303039] dark:text-white">Room Community</h2><p className="mt-0.5 text-xs text-[#858590]">Share updates and discuss books in rooms you joined. Room posts stay separate from your main social feed.</p></div></div>
      <form onSubmit={submitPost} className="mt-4 space-y-2"><select value={selectedRoomId} onChange={(event) => setSelectedRoomId(event.target.value)} className="h-9 w-full rounded-xl border border-[#DDDDE3] bg-white px-3 text-xs text-[#45454F] dark:border-[#363640] dark:bg-[#1B1B22] dark:text-white"><option value="">Choose one of your rooms</option>{myRooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}</select><textarea value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={2000} placeholder="Share a thought with your room communities…" className="min-h-20 w-full resize-y rounded-xl border border-[#DDDDE3] bg-white p-3 text-xs outline-none focus:border-[#E43136] dark:border-[#363640] dark:bg-[#1B1B22]" /><div className="flex items-center justify-between gap-2"><span className="text-[10px] text-[#90909A]">{draft.length}/2000 · Visible in the room community feed</span><button disabled={posting || !selectedRoomId || !draft.trim()} className="inline-flex h-9 items-center gap-2 rounded-xl bg-[#E43136] px-3 text-xs font-semibold text-white disabled:opacity-50">{posting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Post</button></div></form>
    </header>
    {loading ? <div className="py-12 text-center text-xs text-[#858590]">Loading the community feed…</div> : posts.length ? <div className="space-y-3">{posts.map((post) => <PostCard key={post.id} post={post} currentUser={currentUser} canInteract={Boolean(myRooms.some((room) => room.id === post.roomId))} addToast={addToast} />)}</div> : <div className="rounded-2xl border border-dashed border-[#DDDDE3] p-8 text-center dark:border-[#363640]"><BookOpen className="mx-auto mb-2 h-8 w-8 text-[#E43136]" /><h3 className="text-sm font-semibold text-[#303039] dark:text-white">No room posts yet</h3><p className="mt-1 text-xs text-[#858590]">Choose one of your rooms above and start the first discussion.</p></div>}
  </div></div>;
};
