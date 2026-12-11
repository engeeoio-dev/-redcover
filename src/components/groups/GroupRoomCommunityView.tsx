import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { BookOpen, ImagePlus, Loader2, MessageCircle, MoreHorizontal, Search, Send, ThumbsUp, Users, X } from 'lucide-react';
import { db } from '../../services/firebase/firebaseConfig';
import { toIsoString } from '../../services/firebase/storageService';
import { UserProfile } from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';
import { GroupRoom, GroupRoomPost, GroupRoomPostComment, addGroupRoomPostComment, createGroupRoomPost, manageGroupRoomPost, reportGroupRoomPost, toggleGroupRoomPostLike } from '../../services/firebase/groupRoomService';

interface Props {
  currentUser: UserProfile;
  users: UserProfile[];
  rooms: GroupRoom[];
  addToast: (message: string, type?: any) => void;
}

const PostCard: React.FC<{ post: GroupRoomPost; currentUser: UserProfile; canInteract: boolean; usersById: Map<string, UserProfile>; addToast: Props['addToast']; onChanged: () => void }> = ({ post, currentUser, canInteract, usersById, addToast, onChanged }) => {
  const [liked, setLiked] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<GroupRoomPostComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(post.text);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);

  useEffect(() => onSnapshot(doc(db, 'groupRoomPosts', post.id, 'likes', currentUser.uid), (snap) => setLiked(snap.exists()), () => setLiked(false)), [post.id, currentUser.uid]);
  useEffect(() => {
    if (!commentsOpen) return;
    return onSnapshot(query(collection(db, 'groupRoomPosts', post.id, 'comments')), (snap) => {
      setComments(snap.docs.map((item) => { const authorId = String(item.data().authorId || ''); const profile = usersById.get(authorId); return { id: item.id, postId: post.id, authorId, authorName: profile?.displayName || 'Red Bowl reader', authorAvatar: profile?.photoURL || '', text: String(item.data().text || ''), createdAt: toIsoString(item.data().createdAt) }; }).sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()));
    }, () => addToast('Join this room before reading its comments.', 'error'));
  }, [commentsOpen, post.id, addToast, usersById]);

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

  const managePost = async (action: 'edit' | 'delete') => {
    if (busy) return;
    if (action === 'delete' && !window.confirm('Delete this post from the room center?')) return;
    setBusy(true);
    try { await manageGroupRoomPost(post.id, action, editText); setEditing(false); setMenuOpen(false); onChanged(); addToast(action === 'delete' ? 'Post deleted.' : 'Post updated.', 'success'); }
    catch (error) { addToast((error as { message?: string })?.message || 'Could not update this post.', 'error'); }
    finally { setBusy(false); }
  };

  const reportPost = async (reason: string) => {
    setBusy(true);
    try { await reportGroupRoomPost(post.id, reason); setReportOpen(false); addToast('Report sent to Redcover moderation.', 'success'); }
    catch (error) { addToast((error as { message?: string })?.message || 'Could not report this post.', 'error'); }
    finally { setBusy(false); }
  };

  return <article className="overflow-hidden rounded-2xl border border-[#E7E7EC] bg-white shadow-sm dark:border-[#33333D] dark:bg-[#19191F]">
    <div className="relative flex items-center gap-2.5 border-b border-[#F0F0F3] px-4 py-3 dark:border-[#2C2C35]"><UserAvatar photoURL={post.authorAvatar} name={post.authorName} size="sm" /><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-[#303039] dark:text-white">{post.authorName}</p><p className="truncate text-[10px] text-[#858590]">in {post.roomName} · {post.createdAt ? new Date(post.createdAt).toLocaleString() : ''}{post.editedAt ? ' · edited' : ''}</p></div><button type="button" aria-label="Post actions" onClick={() => setMenuOpen((open) => !open)} className="rounded-lg p-2 text-[#777782] hover:bg-[#F4F4F6] dark:hover:bg-[#292930]"><MoreHorizontal className="h-4 w-4" /></button>{menuOpen && <div className="absolute right-3 top-12 z-20 w-40 rounded-xl border border-[#E4E4EA] bg-white p-1 shadow-xl dark:border-[#363640] dark:bg-[#202027]">{post.authorId === currentUser.uid && <><button type="button" onClick={() => { setEditing(true); setMenuOpen(false); }} className="block w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-[#F5F5F7] dark:hover:bg-white/10">Edit post</button><button type="button" onClick={() => void managePost('delete')} className="block w-full rounded-lg px-3 py-2 text-left text-xs text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30">Delete post</button></>}<button type="button" onClick={() => { setReportOpen(true); setMenuOpen(false); }} className="block w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-[#F5F5F7] dark:hover:bg-white/10">Report post</button></div>}</div>
    {editing ? <div className="space-y-2 p-4"><textarea value={editText} onChange={(event) => setEditText(event.target.value)} maxLength={15000} className="min-h-24 w-full rounded-xl border border-[#DDDDE3] bg-transparent p-3 text-sm outline-none focus:border-[#E43136] dark:border-[#363640]" /><div className="flex justify-end gap-2"><button type="button" onClick={() => { setEditing(false); setEditText(post.text); }} className="rounded-lg px-3 py-2 text-xs">Cancel</button><button type="button" disabled={busy || !editText.trim() || editText.trim().split(/\s+/).length > 2000} onClick={() => void managePost('edit')} className="rounded-lg bg-[#E43136] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Save changes</button></div></div> : <p className="whitespace-pre-wrap break-words px-4 py-4 text-sm leading-relaxed text-[#33333D] dark:text-[#E4E4E9]">{post.text}</p>}
    {post.imageUrl && <img src={post.imageUrl} alt="Room community post" loading="lazy" className="max-h-[560px] w-full object-cover" />}
    <div className="flex items-center justify-between gap-3 px-4 pb-3 text-[11px]"><span className="text-[#7A7A84]">{post.roomName}</span><button type="button" onClick={() => void navigator.clipboard.writeText(`${window.location.origin}/rooms?roomId=${encodeURIComponent(post.roomId)}`).then(() => addToast('Room invite link copied.', 'success')).catch(() => addToast('Could not copy the invite link.', 'error'))} className="font-semibold text-[#E43136]">Copy room invite</button></div>
    <div className="flex flex-wrap items-center gap-4 border-t border-[#F0F0F3] px-4 py-2.5 dark:border-[#2C2C35]"><button type="button" onClick={() => void toggleLike()} disabled={busy || !canInteract} title={canInteract ? 'React to this post' : 'Join the room to react'} className={`inline-flex items-center gap-1.5 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${liked ? 'text-[#E43136]' : 'text-[#6F6F79]'}`}><ThumbsUp className="h-4 w-4" />{post.likesCount || 0}</button><button type="button" disabled={!canInteract} onClick={() => setCommentsOpen((value) => !value)} title={canInteract ? 'Read and add comments' : 'Join the room to comment'} className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#6F6F79] disabled:cursor-not-allowed disabled:opacity-50"><MessageCircle className="h-4 w-4" />{post.commentsCount || 0} comments</button>{!canInteract && <span className="text-[10px] text-[#858590]">Join {post.roomName} to react or comment.</span>}</div>
    {commentsOpen && <div className="space-y-3 border-t border-[#F0F0F3] bg-[#FCFCFD] p-4 dark:border-[#2C2C35] dark:bg-[#15151A]">{comments.map((comment) => <div key={comment.id} className="flex items-start gap-2"><UserAvatar photoURL={comment.authorAvatar} name={comment.authorName} size="sm" /><div className="min-w-0 rounded-xl bg-[#F1F1F4] px-3 py-2 dark:bg-[#23232B]"><p className="text-[10px] font-semibold text-[#42424C] dark:text-white">{comment.authorName}</p><p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-[#555560] dark:text-[#D3D3DA]">{comment.text}</p></div></div>)}<form onSubmit={submitComment} className="flex gap-2"><input value={commentText} onChange={(event) => setCommentText(event.target.value)} maxLength={1000} placeholder="Add a comment to this room post" className="min-w-0 flex-1 rounded-xl border border-[#DDDDE3] bg-white px-3 py-2 text-xs outline-none dark:border-[#363640] dark:bg-[#1B1B22]" /><button disabled={busy || !commentText.trim()} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#E43136] text-white disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}</button></form></div>}
    {reportOpen && <div className="fixed inset-0 z-[100] grid place-items-center bg-black/50 p-4" onClick={() => setReportOpen(false)}><section role="dialog" aria-modal="true" className="w-full max-w-sm rounded-2xl bg-white p-4 shadow-2xl dark:bg-[#19191F]" onClick={(event) => event.stopPropagation()}><div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-bold">Report this post</h3><button type="button" onClick={() => setReportOpen(false)} aria-label="Close report"><X className="h-4 w-4" /></button></div>{['Spam or misleading', 'Harassment or hate', 'Copyright concern', 'Other'].map((reason) => <button key={reason} type="button" disabled={busy} onClick={() => void reportPost(reason)} className="mb-1 w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-[#F5F5F7] dark:hover:bg-white/10">{reason}</button>)}</section></div>}
  </article>;
};

export const GroupRoomCommunityView: React.FC<Props> = ({ currentUser, rooms, users, addToast }) => {
  const navigate = useNavigate();
  const usersById = useMemo(() => new Map(users.map((user) => [user.uid, user])), [users]);
  const [posts, setPosts] = useState<GroupRoomPost[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState('');
  const [draft, setDraft] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [searchText, setSearchText] = useState('');
  const [postFilter, setPostFilter] = useState<'all' | 'mine'>('all');
  const [composeOpen, setComposeOpen] = useState(false);
  const [selectedReader, setSelectedReader] = useState<UserProfile | null>(null);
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
      imageUrl: String(item.data().imageUrl || ''), editedAt: toIsoString(item.data().editedAt),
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
    if (!selectedRoomId || (!draft.trim() && !imageUrl) || posting) return;
    setPosting(true);
    try { await createGroupRoomPost(selectedRoomId, draft || 'Shared a photo with the room.', { imageUrl }); setDraft(''); setImageUrl(''); setComposeOpen(false); addToast('Your room post is live.', 'success'); }
    catch (error) { console.error('Room community post failed:', error); addToast((error as { message?: string })?.message || 'Could not post. Confirm you are still a member of that room.', 'error'); }
    finally { setPosting(false); }
  };

  const visiblePosts = useMemo(() => posts.filter((post) => (postFilter !== 'mine' || post.authorId === currentUser.uid)
    && `${usersById.get(post.authorId)?.displayName || 'Red Bowl reader'} ${usersById.get(post.authorId)?.username || ''} ${post.roomName} ${post.text}`.toLowerCase().includes(searchText.trim().toLowerCase())), [posts, postFilter, currentUser.uid, searchText, usersById]);
  const suggestedReaders = users.filter((user) => user.uid !== currentUser.uid && `${user.displayName} ${user.username}`.toLowerCase().includes(searchText.trim().toLowerCase())).slice(0, 16);
  const matchingRooms = searchText.trim() ? rooms.filter((room) => `${room.name} ${room.topic}`.toLowerCase().includes(searchText.trim().toLowerCase())).slice(0, 5) : [];

  return <div className="flex min-h-0 flex-1 overflow-hidden bg-[#FAFAFB] dark:bg-[#111116]"><div className="mx-auto flex min-h-0 w-full max-w-4xl flex-col overflow-y-auto px-3 py-4 sm:px-6">
    <header className="mb-4 rounded-2xl border border-[#E7E7EC] bg-white p-4 dark:border-[#33333D] dark:bg-[#19191F]"><div className="flex items-center gap-3"><div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#E43136]/10 text-[#E43136]"><Users className="h-5 w-5" /></div><div className="min-w-0 flex-1"><h2 className="text-base font-bold text-[#303039] dark:text-white">Centers</h2><p className="mt-0.5 text-xs text-[#858590]">Discover readers, rooms, and community posts.</p></div><button type="button" onClick={() => setComposeOpen(true)} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#E43136] px-3 text-xs font-semibold text-white"><ImagePlus className="h-4 w-4" />Create Post</button></div>
      <label className="mt-4 flex h-10 items-center gap-2 rounded-xl border border-[#DDDDE3] px-3 text-[#858590] focus-within:border-[#E43136] dark:border-[#363640]"><Search className="h-4 w-4" /><input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Search people, rooms, or posts" className="min-w-0 flex-1 bg-transparent text-xs outline-none" /></label>
      {matchingRooms.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{matchingRooms.map((room) => <button key={room.id} type="button" onClick={() => navigate(`/rooms?roomId=${encodeURIComponent(room.id)}`)} className="rounded-full border border-[#E43136]/20 bg-[#E43136]/5 px-3 py-1.5 text-[10px] font-semibold text-[#B92E33] dark:text-[#FF8B90]">Room · {room.name}</button>)}</div>}
      <div className="mt-4"><div className="mb-2 flex items-center justify-between"><h3 className="text-xs font-semibold text-[#303039] dark:text-white">Readers to discover</h3><span className="text-[10px] text-[#858590]">{suggestedReaders.length} readers</span></div><div className="flex gap-3 overflow-x-auto pb-1">{suggestedReaders.map((user) => <button key={user.uid} type="button" onClick={() => setSelectedReader(user)} className="flex w-16 shrink-0 flex-col items-center gap-1.5 text-center"><UserAvatar photoURL={user.photoURL} name={user.displayName} size="md" /><span className="w-full truncate text-[10px] font-medium text-[#5D5D67] dark:text-[#D4D4DA]">{user.displayName}</span></button>)}</div></div>
      <div className="mt-3 flex gap-2 border-t border-[#F0F0F3] pt-3 dark:border-[#2C2C35]">{([['all', 'For you'], ['mine', 'My posts']] as const).map(([id, label]) => <button key={id} type="button" onClick={() => setPostFilter(id)} className={`rounded-full px-3 py-1.5 text-[11px] font-semibold ${postFilter === id ? 'bg-[#E43136] text-white' : 'bg-[#F4F4F6] text-[#70707A] dark:bg-[#26262E] dark:text-[#C2C2C9]'}`}>{label}</button>)}</div>
    </header>
    {selectedReader && <div className="fixed inset-0 z-[85] grid place-items-center bg-black/50 p-4" onClick={() => setSelectedReader(null)}><section role="dialog" aria-modal="true" aria-label="Red Bowl reader profile" className="w-full max-w-xs rounded-2xl border border-[#E7E7EC] bg-white p-5 text-center shadow-2xl dark:border-[#33333D] dark:bg-[#19191F]" onClick={(event) => event.stopPropagation()}><div className="mb-3 flex justify-end"><button type="button" onClick={() => setSelectedReader(null)} aria-label="Close profile"><X className="h-4 w-4" /></button></div><div className="mx-auto mb-3 w-fit"><UserAvatar photoURL={selectedReader.photoURL} name={selectedReader.displayName} size="lg" /></div><h3 className="text-sm font-bold text-[#303039] dark:text-white">{selectedReader.displayName}</h3><p className="mt-1 text-xs text-[#858590]">@{selectedReader.username}</p><p className="mt-3 text-[10px] text-[#858590]">Red Bowl profile · your Redcover profile is separate</p></section></div>}
    {composeOpen && <div className="fixed inset-0 z-[90] grid place-items-center overflow-y-auto bg-black/50 p-3" onClick={() => setComposeOpen(false)}><form onSubmit={submitPost} role="dialog" aria-modal="true" aria-label="Create a Center post" className="my-auto w-full max-w-lg rounded-2xl border border-[#E7E7EC] bg-white p-4 shadow-2xl dark:border-[#33333D] dark:bg-[#19191F]" onClick={(event) => event.stopPropagation()}><div className="mb-4 flex items-center justify-between"><div><h3 className="text-sm font-bold text-[#303039] dark:text-white">Create a Center post</h3><p className="mt-0.5 text-[10px] text-[#858590]">Share a thought with readers in one of your rooms.</p></div><button type="button" onClick={() => setComposeOpen(false)} aria-label="Close"><X className="h-4 w-4" /></button></div><select value={selectedRoomId} onChange={(event) => setSelectedRoomId(event.target.value)} className="mb-3 h-10 w-full rounded-xl border border-[#DDDDE3] bg-white px-3 text-xs dark:border-[#363640] dark:bg-[#1B1B22] dark:text-white"><option value="">Choose a room</option>{myRooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}</select><textarea value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={15000} placeholder="What would you like to share? (up to 2,000 words)" className="min-h-32 w-full resize-y rounded-xl border border-[#DDDDE3] bg-white p-3 text-sm outline-none focus:border-[#E43136] dark:border-[#363640] dark:bg-[#1B1B22]" />{imageUrl && <div className="relative mt-3"><img src={imageUrl} alt="Post preview" className="max-h-52 rounded-xl object-contain" /><button type="button" onClick={() => setImageUrl('')} aria-label="Remove image" className="absolute right-2 top-2 rounded-full bg-black/70 p-1 text-white"><X className="h-3.5 w-3.5" /></button></div>}<div className="mt-3 flex items-center justify-between gap-2"><label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#DDDDE3] px-3 py-2 text-[11px] font-semibold dark:border-[#363640]"><ImagePlus className="h-4 w-4 text-[#E43136]" />Add photo<input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; if (file.size > 250 * 1024) { addToast('Choose an image under 250 KB.', 'error'); return; } const reader = new FileReader(); reader.onload = () => setImageUrl(String(reader.result || '')); reader.readAsDataURL(file); }} /></label><span className="text-[10px] text-[#858590]">{draft.trim() ? draft.trim().split(/\s+/).length : 0}/2000 words</span></div><div className="mt-4 flex justify-end border-t border-[#F0F0F3] pt-3 dark:border-[#2C2C35]"><button disabled={posting || !selectedRoomId || (!draft.trim() && !imageUrl) || draft.trim().split(/\s+/).length > 2000} className="inline-flex h-9 items-center gap-2 rounded-xl bg-[#E43136] px-4 text-xs font-semibold text-white disabled:opacity-50">{posting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Post to Center</button></div></form></div>}
    {loading ? <div className="py-12 text-center text-xs text-[#858590]">Loading Centers…</div> : visiblePosts.length ? <div className="space-y-3">{visiblePosts.map((post) => { const profile = usersById.get(post.authorId); return <PostCard key={post.id} post={{ ...post, authorName: profile?.displayName || 'Red Bowl reader', authorAvatar: profile?.photoURL || '' }} currentUser={currentUser} usersById={usersById} canInteract={Boolean(myRooms.some((room) => room.id === post.roomId))} addToast={addToast} onChanged={() => {}} />; })}</div> : <div className="rounded-2xl border border-dashed border-[#DDDDE3] p-8 text-center dark:border-[#363640]"><BookOpen className="mx-auto mb-2 h-8 w-8 text-[#E43136]" /><h3 className="text-sm font-semibold text-[#303039] dark:text-white">{postFilter === 'mine' ? 'You have not posted yet' : 'No posts found'}</h3><p className="mt-1 text-xs text-[#858590]">Create a post or try a different search.</p></div>}
  </div></div>;
};
