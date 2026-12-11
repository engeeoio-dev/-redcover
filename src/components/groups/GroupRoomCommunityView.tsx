import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { BookOpen, ExternalLink, ImagePlus, Loader2, MessageCircle, MoreHorizontal, Search, Send, ThumbsUp, Users, X } from 'lucide-react';
import { db } from '../../services/firebase/firebaseConfig';
import { toIsoString } from '../../services/firebase/storageService';
import { UserProfile } from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';
import { GroupRoom, GroupRoomPost, GroupRoomPostComment, RedBowlRoomPreview, addGroupRoomPostComment, createGroupRoomPost, joinGroupRoom, manageGroupRoomPost, previewRedBowlRoomLink, reportGroupRoomPost, toggleGroupRoomPostLike } from '../../services/firebase/groupRoomService';

interface Props { currentUser: UserProfile; users: UserProfile[]; rooms: GroupRoom[]; addToast: (message: string, type?: any) => void; }

const PostCard: React.FC<{ post: GroupRoomPost; currentUser: UserProfile; usersById: Map<string, UserProfile>; addToast: Props['addToast'] }> = ({ post, currentUser, usersById, addToast }) => {
  const navigate = useNavigate();
  const [liked, setLiked] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<GroupRoomPostComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [busy, setBusy] = useState(false);
  const [joining, setJoining] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(post.text);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const author = usersById.get(post.authorId);

  useEffect(() => onSnapshot(doc(db, 'groupRoomPosts', post.id, 'likes', currentUser.uid), (snap) => setLiked(snap.exists()), () => setLiked(false)), [post.id, currentUser.uid]);
  useEffect(() => {
    if (!commentsOpen) return;
    return onSnapshot(query(collection(db, 'groupRoomPosts', post.id, 'comments')), (snap) => {
      setComments(snap.docs.map((item) => { const authorId = String(item.data().authorId || ''); const profile = usersById.get(authorId); return { id: item.id, postId: post.id, authorId, authorName: profile?.displayName || 'Red Bowl reader', authorAvatar: profile?.photoURL || '', text: String(item.data().text || ''), createdAt: toIsoString(item.data().createdAt) }; }).sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()));
    }, () => addToast('Comments could not be loaded. Refresh and try again.', 'error'));
  }, [commentsOpen, post.id, addToast, usersById]);

  const toggleLike = async () => {
    if (busy) return;
    setBusy(true);
    try { await toggleGroupRoomPostLike(post.id); }
    catch (error) { addToast((error as { message?: string })?.message || 'Could not update your reaction.', 'error'); }
    finally { setBusy(false); }
  };
  const submitComment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!commentText.trim() || busy) return;
    setBusy(true);
    try { await addGroupRoomPostComment(post.id, commentText); setCommentText(''); }
    catch (error) { addToast((error as { message?: string })?.message || 'Could not post your comment.', 'error'); }
    finally { setBusy(false); }
  };
  const managePost = async (action: 'edit' | 'delete') => {
    if (busy) return;
    if (action === 'delete' && !window.confirm('Delete this Center post?')) return;
    setBusy(true);
    try { await manageGroupRoomPost(post.id, action, editText); setEditing(false); setMenuOpen(false); addToast(action === 'delete' ? 'Post deleted.' : 'Post updated.', 'success'); }
    catch (error) { addToast((error as { message?: string })?.message || 'Could not update this post.', 'error'); }
    finally { setBusy(false); }
  };
  const reportPost = async (reason: string) => {
    setBusy(true);
    try { await reportGroupRoomPost(post.id, reason); setReportOpen(false); addToast('Report sent to moderation.', 'success'); }
    catch (error) { addToast((error as { message?: string })?.message || 'Could not report this post.', 'error'); }
    finally { setBusy(false); }
  };
  const joinPromotion = async () => {
    if (!post.promotionRoom || joining) return;
    setJoining(true);
    try {
      const status = await joinGroupRoom(post.promotionRoom.id);
      if (status === 'joined') navigate(`/rooms?roomId=${encodeURIComponent(post.promotionRoom.id)}`);
      else addToast('Join request sent to the room moderators.', 'success');
    } catch (error) { addToast((error as { message?: string })?.message || 'Could not join this room.', 'error'); }
    finally { setJoining(false); }
  };

  return <article className="overflow-hidden rounded-2xl border border-[#E7E7EC] bg-white shadow-sm dark:border-[#33333D] dark:bg-[#19191F]">
    <div className="relative flex items-center gap-2.5 border-b border-[#F0F0F3] px-4 py-3 dark:border-[#2C2C35]"><UserAvatar photoURL={author?.photoURL || ''} name={author?.displayName || 'Red Bowl reader'} size="sm" /><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-[#303039] dark:text-white">{author?.displayName || 'Red Bowl reader'} <span className="font-normal text-[#858590]">@{author?.username || 'reader'}</span></p><p className="truncate text-[10px] text-[#858590]">{post.roomId ? `in ${post.roomName}` : 'Red Bowl Centers'} · {post.createdAt ? new Date(post.createdAt).toLocaleString() : ''}{post.editedAt ? ' · edited' : ''}</p></div><button type="button" aria-label="Post actions" onClick={() => setMenuOpen((open) => !open)} className="rounded-lg p-2 text-[#777782] hover:bg-[#F4F4F6] dark:hover:bg-[#292930]"><MoreHorizontal className="h-4 w-4" /></button>{menuOpen && <div className="absolute right-3 top-12 z-20 w-40 rounded-xl border border-[#E4E4EA] bg-white p-1 shadow-xl dark:border-[#363640] dark:bg-[#202027]">{post.authorId === currentUser.uid && <><button type="button" onClick={() => { setEditing(true); setMenuOpen(false); }} className="block w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-[#F5F5F7] dark:hover:bg-white/10">Edit post</button><button type="button" onClick={() => void managePost('delete')} className="block w-full rounded-lg px-3 py-2 text-left text-xs text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30">Delete post</button></>}<button type="button" onClick={() => { setReportOpen(true); setMenuOpen(false); }} className="block w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-[#F5F5F7] dark:hover:bg-white/10">Report post</button></div>}</div>
    {post.promotionRoom && <section className="mx-4 mt-4 overflow-hidden rounded-2xl border border-[#F1D8DA] bg-gradient-to-br from-[#FFF7F7] to-white dark:border-[#51282E] dark:from-[#2A1A1E] dark:to-[#19191F]"><div className="flex items-start gap-3 p-3.5"><div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-[#E43136]/10 text-lg font-bold text-[#E43136]">{post.promotionRoom.logoDataUrl ? <img src={post.promotionRoom.logoDataUrl} alt="" className="h-full w-full object-cover" /> : post.promotionRoom.name.slice(0, 2).toUpperCase()}</div><div className="min-w-0 flex-1"><p className="text-[9px] font-bold uppercase tracking-[.15em] text-[#E43136]">Room promotion</p><h3 className="mt-0.5 truncate text-sm font-bold text-[#282831] dark:text-white">{post.promotionRoom.name}</h3><p className="mt-0.5 line-clamp-2 whitespace-pre-wrap text-[11px] leading-relaxed text-[#70707A] dark:text-[#C9C9D0]">{post.promotionRoom.description || 'A Red Bowl reading room.'}</p><div className="mt-2 flex flex-wrap items-center gap-2 text-[9px] text-[#858590]"><span>{post.promotionRoom.memberCount} readers</span><span>·</span><span className="capitalize">{post.promotionRoom.category.replaceAll('-', ' ')}</span><span>·</span><span>{post.promotionRoom.joinPolicy === 'approval' ? 'Request to join' : 'Open room'}</span></div></div><button type="button" disabled={joining} onClick={() => void joinPromotion()} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#E43136] px-3 text-[10px] font-semibold text-white disabled:opacity-50">{joining ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}{post.promotionRoom.joinPolicy === 'approval' ? 'Join' : 'Join room'}</button></div></section>}
    {editing ? <div className="space-y-2 p-4"><textarea value={editText} onChange={(event) => setEditText(event.target.value)} maxLength={15000} className="min-h-24 w-full rounded-xl border border-[#DDDDE3] bg-transparent p-3 text-sm outline-none focus:border-[#E43136] dark:border-[#363640]" /><div className="flex justify-end gap-2"><button type="button" onClick={() => { setEditing(false); setEditText(post.text); }} className="rounded-lg px-3 py-2 text-xs">Cancel</button><button type="button" disabled={busy || editText.trim().split(/\s+/).filter(Boolean).length > 2000} onClick={() => void managePost('edit')} className="rounded-lg bg-[#E43136] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Save changes</button></div></div> : post.text && <p className="whitespace-pre-wrap break-words px-4 py-4 text-sm leading-relaxed text-[#33333D] dark:text-[#E4E4E9]">{post.text}</p>}
    {post.imageUrl && <img src={post.imageUrl} alt="Post attachment" loading="lazy" className="max-h-[560px] w-full object-cover" />}
    {post.roomId && <div className="flex justify-end px-4 pb-3 text-[11px]"><button type="button" onClick={() => void navigator.clipboard.writeText(`${window.location.origin}/rooms?roomId=${encodeURIComponent(post.roomId)}`).then(() => addToast('Room link copied.', 'success')).catch(() => addToast('Could not copy the room link.', 'error'))} className="font-semibold text-[#E43136]">Copy source room link</button></div>}
    <div className="flex flex-wrap items-center gap-4 border-t border-[#F0F0F3] px-4 py-2.5 dark:border-[#2C2C35]"><button type="button" onClick={() => void toggleLike()} disabled={busy} className={`inline-flex items-center gap-1.5 text-[11px] font-semibold disabled:opacity-50 ${liked ? 'text-[#E43136]' : 'text-[#6F6F79]'}`}><ThumbsUp className="h-4 w-4" />{post.likesCount || 0}</button><button type="button" onClick={() => setCommentsOpen((value) => !value)} className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#6F6F79]"><MessageCircle className="h-4 w-4" />{post.commentsCount || 0} comments</button></div>
    {commentsOpen && <div className="space-y-3 border-t border-[#F0F0F3] bg-[#FCFCFD] p-4 dark:border-[#2C2C35] dark:bg-[#15151A]">{comments.map((comment) => <div key={comment.id} className="flex items-start gap-2"><UserAvatar photoURL={comment.authorAvatar} name={comment.authorName} size="sm" /><div className="min-w-0 rounded-xl bg-[#F1F1F4] px-3 py-2 dark:bg-[#23232B]"><p className="text-[10px] font-semibold text-[#42424C] dark:text-white">{comment.authorName}</p><p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-[#555560] dark:text-[#D3D3DA]">{comment.text}</p></div></div>)}<form onSubmit={submitComment} className="flex gap-2"><input value={commentText} onChange={(event) => setCommentText(event.target.value)} maxLength={1000} placeholder="Add a comment" className="min-w-0 flex-1 rounded-xl border border-[#DDDDE3] bg-white px-3 py-2 text-xs outline-none dark:border-[#363640] dark:bg-[#1B1B22]" /><button disabled={busy || !commentText.trim()} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#E43136] text-white disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}</button></form></div>}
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
  const [promotionLink, setPromotionLink] = useState('');
  const [promotionRoom, setPromotionRoom] = useState<RedBowlRoomPreview | null>(null);
  const [promotionError, setPromotionError] = useState('');
  const [promotionLoading, setPromotionLoading] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [postFilter, setPostFilter] = useState<'all' | 'mine'>('all');
  const [composeOpen, setComposeOpen] = useState(false);
  const [selectedReader, setSelectedReader] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [posting, setPosting] = useState(false);
  const myRooms = rooms.filter((room) => room.memberIds.includes(currentUser.uid) && !room.isArchived);

  useEffect(() => onSnapshot(query(collection(db, 'groupRoomPosts'), where('isPublic', '==', true)), (snap) => {
    const next = snap.docs.map((item) => ({
      id: item.id, roomId: String(item.data().roomId || ''), roomName: String(item.data().roomName || 'Red Bowl Centers'),
      isPublic: item.data().isPublic === true, authorId: String(item.data().authorId || ''),
      authorName: String(item.data().authorName || 'Reader'), authorAvatar: String(item.data().authorAvatar || ''),
      text: String(item.data().text || ''), likesCount: Number(item.data().likesCount || 0),
      commentsCount: Number(item.data().commentsCount || 0), isDeleted: item.data().isDeleted === true,
      imageUrl: String(item.data().imageUrl || ''), promotionRoom: item.data().promotionRoom as RedBowlRoomPreview | undefined,
      editedAt: toIsoString(item.data().editedAt), createdAt: toIsoString(item.data().createdAt),
    } satisfies GroupRoomPost)).filter((post) => !post.isDeleted).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    setPosts(next); setLoading(false);
  }, (error) => { console.warn('Room community feed failed:', error); setLoading(false); addToast('Could not load Center posts. Please refresh and try again.', 'error'); }), [addToast]);

  const resolvePromotion = async () => {
    if (!promotionLink.trim()) { setPromotionRoom(null); setPromotionError(''); return; }
    setPromotionLoading(true); setPromotionError('');
    try { const resolved = await previewRedBowlRoomLink(promotionLink); setPromotionRoom(resolved); }
    catch (error) { setPromotionRoom(null); setPromotionError((error as { message?: string })?.message || 'Could not resolve this room link.'); }
    finally { setPromotionLoading(false); }
  };
  const submitPost = async (event: React.FormEvent) => {
    event.preventDefault();
    if ((!draft.trim() && !imageUrl && !promotionRoom) || (promotionLink.trim() && !promotionRoom) || posting) return;
    setPosting(true);
    try { await createGroupRoomPost(selectedRoomId || null, draft, { imageUrl: imageUrl || undefined, promotionRoomId: promotionRoom?.id }); setDraft(''); setImageUrl(''); setPromotionLink(''); setPromotionRoom(null); setComposeOpen(false); addToast('Your Center post is live.', 'success'); }
    catch (error) { console.error('Center post failed:', error); addToast((error as { message?: string })?.message || 'Could not publish this post.', 'error'); }
    finally { setPosting(false); }
  };

  const visiblePosts = useMemo(() => posts.filter((post) => (postFilter !== 'mine' || post.authorId === currentUser.uid)
    && `${usersById.get(post.authorId)?.displayName || 'Red Bowl reader'} ${usersById.get(post.authorId)?.username || ''} ${post.roomName} ${post.text} ${post.promotionRoom?.name || ''}`.toLowerCase().includes(searchText.trim().toLowerCase())), [posts, postFilter, currentUser.uid, searchText, usersById]);
  const suggestedReaders = users.filter((user) => user.uid !== currentUser.uid && `${user.displayName} ${user.username}`.toLowerCase().includes(searchText.trim().toLowerCase())).slice(0, 16);
  const matchingRooms = searchText.trim() ? rooms.filter((room) => `${room.name} ${room.topic}`.toLowerCase().includes(searchText.trim().toLowerCase())).slice(0, 5) : [];

  return <div className="flex min-h-0 flex-1 overflow-hidden bg-[#FAFAFB] dark:bg-[#111116]"><div className="mx-auto flex min-h-0 w-full max-w-5xl flex-col overflow-y-auto px-3 py-4 sm:px-6">
    <header className="mb-4 rounded-2xl border border-[#E7E7EC] bg-white p-4 dark:border-[#33333D] dark:bg-[#19191F]"><div className="flex items-center gap-3"><div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#E43136]/10 text-[#E43136]"><Users className="h-5 w-5" /></div><div className="min-w-0 flex-1"><h2 className="text-base font-bold text-[#303039] dark:text-white">Centers</h2><p className="mt-0.5 text-xs text-[#858590]">Find readers and share public Red Bowl rooms.</p></div><button type="button" onClick={() => setComposeOpen(true)} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#E43136] px-3 text-xs font-semibold text-white"><ImagePlus className="h-4 w-4" />Create Post</button></div>
      <label className="mt-4 flex h-10 items-center gap-2 rounded-xl border border-[#DDDDE3] px-3 text-[#858590] focus-within:border-[#E43136] dark:border-[#363640]"><Search className="h-4 w-4" /><input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Search real users, rooms, or posts" className="min-w-0 flex-1 bg-transparent text-xs outline-none" /></label>
      {matchingRooms.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{matchingRooms.map((room) => <button key={room.id} type="button" onClick={() => navigate(`/rooms?roomId=${encodeURIComponent(room.id)}`)} className="rounded-full border border-[#E43136]/20 bg-[#E43136]/5 px-3 py-1.5 text-[10px] font-semibold text-[#B92E33] dark:text-[#FF8B90]">Room · {room.name}</button>)}</div>}
      <div className="mt-4"><div className="mb-2 flex items-center justify-between"><h3 className="text-xs font-semibold text-[#303039] dark:text-white">Readers to discover</h3><span className="text-[10px] text-[#858590]">{suggestedReaders.length} real users</span></div><div className="flex gap-3 overflow-x-auto pb-1">{suggestedReaders.map((user) => <button key={user.uid} type="button" onClick={() => setSelectedReader(user)} className="flex w-16 shrink-0 flex-col items-center gap-1.5 text-center"><UserAvatar photoURL={user.photoURL} name={user.displayName} size="md" /><span className="w-full truncate text-[10px] font-medium text-[#5D5D67] dark:text-[#D4D4DA]">{user.displayName}</span></button>)}</div></div>
      <div className="mt-3 flex gap-2 border-t border-[#F0F0F3] pt-3 dark:border-[#2C2C35]">{([['all', 'For you'], ['mine', 'My posts']] as const).map(([id, label]) => <button key={id} type="button" onClick={() => setPostFilter(id)} className={`rounded-full px-3 py-1.5 text-[11px] font-semibold ${postFilter === id ? 'bg-[#E43136] text-white' : 'bg-[#F4F4F6] text-[#70707A] dark:bg-[#26262E] dark:text-[#C2C2C9]'}`}>{label}</button>)}</div>
    </header>
    {selectedReader && <div className="fixed inset-0 z-[85] grid place-items-center bg-black/50 p-4" onClick={() => setSelectedReader(null)}><section role="dialog" aria-modal="true" aria-label="Red Bowl reader profile" className="w-full max-w-xs rounded-2xl border border-[#E7E7EC] bg-white p-5 text-center shadow-2xl dark:border-[#33333D] dark:bg-[#19191F]" onClick={(event) => event.stopPropagation()}><div className="mb-3 flex justify-end"><button type="button" onClick={() => setSelectedReader(null)} aria-label="Close profile"><X className="h-4 w-4" /></button></div><div className="mx-auto mb-3 w-fit"><UserAvatar photoURL={selectedReader.photoURL} name={selectedReader.displayName} size="lg" /></div><h3 className="text-sm font-bold text-[#303039] dark:text-white">{selectedReader.displayName}</h3><p className="mt-1 text-xs text-[#858590]">@{selectedReader.username}</p><p className="mt-3 text-[10px] text-[#858590]">Red Bowl profile · separate from Redcover</p></section></div>}
    {composeOpen && <div className="fixed inset-0 z-[90] grid place-items-center overflow-y-auto bg-black/50 p-3" onClick={() => setComposeOpen(false)}><form onSubmit={submitPost} role="dialog" aria-modal="true" aria-label="Create a Center post" className="my-auto w-full max-w-lg rounded-2xl border border-[#E7E7EC] bg-white p-4 shadow-2xl dark:border-[#33333D] dark:bg-[#19191F]" onClick={(event) => event.stopPropagation()}>
      <div className="mb-4 flex items-center justify-between"><div><h3 className="text-sm font-bold text-[#303039] dark:text-white">Create a Center post</h3><p className="mt-0.5 text-[10px] text-[#858590]">Promote any public room with its share link.</p></div><button type="button" onClick={() => setComposeOpen(false)} aria-label="Close"><X className="h-4 w-4" /></button></div>
      <label className="mb-3 block text-[10px] font-semibold text-[#73737E]">Post to one of your rooms (optional)<select value={selectedRoomId} onChange={(event) => setSelectedRoomId(event.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-[#DDDDE3] bg-white px-3 text-xs dark:border-[#363640] dark:bg-[#1B1B22] dark:text-white"><option value="">Post directly to Centers</option>{myRooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}</select></label>
      <label className="mb-3 block text-[10px] font-semibold text-[#73737E]">Public room link<input value={promotionLink} onChange={(event) => { setPromotionLink(event.target.value); setPromotionRoom(null); setPromotionError(''); }} onBlur={() => void resolvePromotion()} placeholder="Paste any Red Bowl room link" className="mt-1.5 h-10 w-full rounded-xl border border-[#DDDDE3] bg-transparent px-3 text-xs font-normal outline-none focus:border-[#E43136] dark:border-[#363640]" /></label>
      {promotionLoading && <p className="mb-3 flex items-center gap-2 text-[10px] text-[#858590]"><Loader2 className="h-3.5 w-3.5 animate-spin" />Checking room link…</p>}
      {promotionError && <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[10px] text-red-700 dark:border-red-900/50 dark:bg-red-950/20 dark:text-red-300">{promotionError}</p>}
      {promotionRoom && <div className="mb-3 flex items-center gap-3 rounded-xl border border-[#F1D8DA] bg-[#FFF7F7] p-3 dark:border-[#51282E] dark:bg-[#2A1A1E]"><div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-[#E43136]/10 font-bold text-[#E43136]">{promotionRoom.logoDataUrl ? <img src={promotionRoom.logoDataUrl} alt="" className="h-full w-full object-cover" /> : promotionRoom.name.slice(0, 2).toUpperCase()}</div><div className="min-w-0 flex-1"><p className="truncate text-xs font-bold">{promotionRoom.name}</p><p className="line-clamp-2 text-[10px] text-[#858590]">{promotionRoom.description || 'No room description yet.'}</p><p className="mt-1 text-[9px] text-[#858590]">{promotionRoom.memberCount} readers · {promotionRoom.joinPolicy === 'approval' ? 'approval required' : 'open join'}</p></div><button type="button" onClick={() => { setPromotionLink(''); setPromotionRoom(null); }} aria-label="Remove room promotion"><X className="h-4 w-4" /></button></div>}
      <label className="block text-[10px] font-semibold text-[#73737E]">Your promotion text<textarea value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={15000} placeholder="Tell readers why they might enjoy this room (up to 2,000 words)" className="mt-1.5 min-h-28 w-full resize-y rounded-xl border border-[#DDDDE3] bg-transparent p-3 text-sm font-normal outline-none focus:border-[#E43136] dark:border-[#363640]" /></label>
      {imageUrl && <div className="relative mt-3"><img src={imageUrl} alt="Post preview" className="max-h-52 rounded-xl object-contain" /><button type="button" onClick={() => setImageUrl('')} aria-label="Remove image" className="absolute right-2 top-2 rounded-full bg-black/70 p-1 text-white"><X className="h-3.5 w-3.5" /></button></div>}
      <div className="mt-3 flex items-center justify-between gap-2"><label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#DDDDE3] px-3 py-2 text-[11px] font-semibold dark:border-[#363640]"><ImagePlus className="h-4 w-4 text-[#E43136]" />Add photo<input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; if (file.size > 250 * 1024) { addToast('Choose an image under 250 KB.', 'error'); return; } const reader = new FileReader(); reader.onload = () => setImageUrl(String(reader.result || '')); reader.readAsDataURL(file); }} /></label><span className="text-[10px] text-[#858590]">{draft.trim() ? draft.trim().split(/\s+/).filter(Boolean).length : 0}/2000 words</span></div>
      <div className="mt-4 flex justify-end border-t border-[#F0F0F3] pt-3 dark:border-[#2C2C35]"><button disabled={posting || (!draft.trim() && !imageUrl && !promotionRoom) || Boolean(promotionLink.trim() && !promotionRoom) || draft.trim().split(/\s+/).filter(Boolean).length > 2000} className="inline-flex h-9 items-center gap-2 rounded-xl bg-[#E43136] px-4 text-xs font-semibold text-white disabled:opacity-50">{posting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Post to Center</button></div>
    </form></div>}
    {loading ? <div className="py-12 text-center text-xs text-[#858590]">Loading Center posts…</div> : visiblePosts.length ? <div className="space-y-3">{visiblePosts.map((post) => { const profile = usersById.get(post.authorId); return <PostCard key={post.id} post={{ ...post, authorName: profile?.displayName || 'Red Bowl reader', authorAvatar: profile?.photoURL || '' }} currentUser={currentUser} usersById={usersById} addToast={addToast} />; })}</div> : <div className="rounded-2xl border border-dashed border-[#DDDDE3] p-8 text-center dark:border-[#363640]"><BookOpen className="mx-auto mb-2 h-8 w-8 text-[#E43136]" /><h3 className="text-sm font-semibold text-[#303039] dark:text-white">{postFilter === 'mine' ? 'You have not posted yet' : 'No Center posts found'}</h3><p className="mt-1 text-xs text-[#858590]">Share a public room or a thought to start the feed.</p></div>}
  </div></div>;
};
