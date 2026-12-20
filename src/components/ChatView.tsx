import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { apiUrl } from '../lib/api';
import {
  Hash,
  Megaphone,
  Lock,
  Shield,
  Users,
  Pin,
  Search,
  Send,
  Paperclip,
  Smile,
  Reply,
  Pencil,
  Trash2,
  X,
  Flag,
  FileText,
  Download,
  Phone,
  Loader2,
  AtSign,
  Copy,
} from 'lucide-react';
import { db, formatFirestoreTime, generateId, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ChannelDoc,
  ChatMessage,
  Language,
  MessageAttachment,
  PublicUser,
  ServerRole,
} from '../types';
import { Avatar } from './Avatar';
import { NitroBadge } from './DasmanLogo';
import { ContextMenu, ContextMenuItem } from './ContextMenu';
import { t } from '../lib/i18n';

interface ChatViewProps {
  mode: 'server' | 'dm';
  serverId?: string;
  channel?: ChannelDoc;
  dmThreadId?: string;
  dmTitle?: string;
  currentUser: PublicUser;
  usersMap: Record<string, PublicUser>;
  roles?: ServerRole[];
  memberRoleColorMap?: Record<string, string>;
  isAdminOrOwner?: boolean;
  canManageMessages?: boolean;
  canPost?: boolean;
  language: Language;
  typingUsers: Record<string, string>;
  onEmitTyping: (channelKey: string, isTyping: boolean) => void;
  onNotifyDm?: (preview: string) => void;
  onStartDmCall?: () => void;
  onToggleMembers?: () => void;
  showMembersToggle?: boolean;
  onOpenUserProfile?: (user: PublicUser) => void;
}

const STANDARD_EMOJIS = ['👍', '❤️', '😂', '🔥', '🎉', '😮', '😢', '🙏', '✅', '🚀', '🎮', '💯'];
const NITRO_EMOJIS = ['💎', '👑', '⚡', '🌌', '🟣', '🐉', '🛸', '🏆'];

export const ChatView: React.FC<ChatViewProps> = ({
  mode,
  serverId,
  channel,
  dmThreadId,
  dmTitle,
  currentUser,
  usersMap,
  roles = [],
  memberRoleColorMap,
  isAdminOrOwner = false,
  canManageMessages,
  canPost = true,
  language,
  typingUsers,
  onEmitTyping,
  onNotifyDm,
  onStartDmCall,
  onToggleMembers,
  showMembersToggle = false,
  onOpenUserProfile,
}) => {
  const canModerateMessages = Boolean(canManageMessages ?? isAdminOrOwner);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<MessageAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [pinsOpen, setPinsOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [reactionTargetId, setReactionTargetId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState('');
  const [reportTarget, setReportTarget] = useState<ChatMessage | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [msgContextMenu, setMsgContextMenu] = useState<{ x: number; y: number; msg: ChatMessage } | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const fallbackUnsubRef = useRef<(() => void) | null>(null);

  const channelKey = mode === 'server' && serverId && channel ? `srv:${serverId}:${channel.id}` : `dm:${dmThreadId}`;
  const messagesCollectionPath =
    mode === 'server' && serverId
      ? `servers/${serverId}/messages`
      : `dm_threads/${dmThreadId}/messages`;

  useEffect(() => {
    if (mode === 'server' && (!serverId || !channel)) return;
    if (mode === 'dm' && !dmThreadId) return;

    setLoading(true);
    setMessages([]);
    const q =
      mode === 'server' && channel
        ? query(
            collection(db, messagesCollectionPath),
            where('channelId', '==', channel.id),
            orderBy('createdAt', 'asc'),
            limit(120)
          )
        : query(collection(db, messagesCollectionPath), orderBy('createdAt', 'asc'), limit(120));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: ChatMessage[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ChatMessage, 'id'>),
        }));
        setMessages(list);
        setLoading(false);
        window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      },
      (err) => {
        setLoading(false);
        // If composite index is missing for where+orderBy, fallback cleanly
        if (mode === 'server' && channel && err.message.includes('index')) {
          const fallbackQ = query(
            collection(db, messagesCollectionPath),
            where('channelId', '==', channel.id),
            limit(120)
          );
          fallbackUnsubRef.current?.();
          fallbackUnsubRef.current = onSnapshot(
            fallbackQ,
            (snap) => {
              const list: ChatMessage[] = snap.docs
                .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }))
                .sort((a, b) => {
                  const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() || 0;
                  const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() || 0;
                  return ta - tb;
                });
              setMessages(list);
              setLoading(false);
            },
            (fallbackErr) => handleFirestoreError(fallbackErr, OperationType.LIST, messagesCollectionPath)
          );
          return;
        }
        handleFirestoreError(err, OperationType.LIST, messagesCollectionPath);
      }
    );

    return () => {
      unsub();
      fallbackUnsubRef.current?.();
      fallbackUnsubRef.current = null;
    };
  }, [mode, serverId, channel?.id, dmThreadId, messagesCollectionPath]);

  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        m.content.toLowerCase().includes(q) ||
        (usersMap[m.authorId]?.displayName || '').toLowerCase().includes(q)
    );
  }, [messages, searchQuery, usersMap]);

  const pinnedMessages = useMemo(() => messages.filter((m) => m.pinned), [messages]);

  const activeTypingNames = useMemo(() => {
    return Object.entries(typingUsers)
      .filter(([uid]) => uid !== currentUser.uid)
      .map(([, name]) => name)
      .filter(Boolean);
  }, [typingUsers, currentUser.uid]);

  const handleTextChange = (val: string) => {
    setText(val);
    setMentionOpen(val.endsWith('@'));
    onEmitTyping(channelKey, val.trim().length > 0);
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => onEmitTyping(channelKey, false), 2200);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setUploading(true);
    setErrorBanner('');
    try {
      const uploaded: MessageAttachment[] = [];
      for (const file of files.slice(0, 4)) {
        const resp = await fetch(apiUrl('/api/upload'), {
          method: 'POST',
          headers: {
            'Content-Type': file.type || 'application/octet-stream',
            'X-File-Type': file.type || 'application/octet-stream',
            'X-File-Name': encodeURIComponent(file.name),
            'X-Nitro-Active': currentUser.nitroActive ? 'true' : 'false',
          },
          body: await file.arrayBuffer(),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          setErrorBanner(data.message || 'Upload failed.');
          continue;
        }
        uploaded.push(data as MessageAttachment);
      }
      setAttachments((prev) => [...prev, ...uploaded].slice(0, 6));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!canPost) return;
    const content = text.trim();
    if (!content && attachments.length === 0) return;

    setErrorBanner('');
    onEmitTyping(channelKey, false);

    const mentions: string[] = [];
    for (const u of Object.values(usersMap)) {
      if (content.includes(`@${u.username}`)) mentions.push(u.uid);
    }

    const payload: Record<string, unknown> = {
      authorId: currentUser.uid,
      content: content.slice(0, 4000),
      attachments,
      pinned: false,
      reactions: {},
      mentions: mentions.slice(0, 20),
      createdAt: serverTimestamp(),
    };
    if (mode === 'server' && channel) payload.channelId = channel.id;
    if (replyTo) {
      payload.replyToId = replyTo.id;
      payload.replyPreview = replyTo.content.slice(0, 200);
      payload.replyAuthorName = usersMap[replyTo.authorId]?.displayName || 'User';
    }

    setText('');
    setAttachments([]);
    setReplyTo(null);
    setEmojiOpen(false);
    setMentionOpen(false);

    try {
      await addDoc(collection(db, messagesCollectionPath), payload);
      if (mode === 'dm' && dmThreadId) {
        await updateDoc(doc(db, 'dm_threads', dmThreadId), {
          lastMessagePreview: (content || (attachments[0]?.name ?? 'Attachment')).slice(0, 140),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        onNotifyDm?.(content || 'Sent an attachment');
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to send message.');
    }
  };

  const handleSaveEdit = async (msgId: string) => {
    const trimmed = editDraft.trim();
    if (!trimmed) return;
    try {
      await updateDoc(doc(db, messagesCollectionPath, msgId), {
        content: trimmed.slice(0, 4000),
        editedAt: serverTimestamp(),
      });
      setEditingMsgId(null);
      setEditDraft('');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not edit message.');
    }
  };

  const handleDelete = async (msgId: string) => {
    try {
      await deleteDoc(doc(db, messagesCollectionPath, msgId));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not delete message.');
    }
  };

  const handleTogglePin = async (msg: ChatMessage) => {
    try {
      await updateDoc(doc(db, messagesCollectionPath, msg.id), { pinned: !msg.pinned });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not update pin state.');
    }
  };

  const handleToggleReaction = async (msg: ChatMessage, emoji: string) => {
    const current = { ...(msg.reactions || {}) };
    const list = new Set<string>(current[emoji] || []);
    if (list.has(currentUser.uid)) {
      list.delete(currentUser.uid);
    } else {
      list.add(currentUser.uid);
    }
    if (list.size === 0) {
      delete current[emoji];
    } else {
      current[emoji] = Array.from(list).slice(0, 50);
    }
    setReactionTargetId(null);
    try {
      await updateDoc(doc(db, messagesCollectionPath, msg.id), { reactions: current });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not update reaction.');
    }
  };

  const handleSubmitReport = async () => {
    if (!reportTarget || !reportReason.trim()) return;
    try {
      await addDoc(collection(db, 'reports'), {
        reporterId: currentUser.uid,
        targetType: 'message',
        targetId: `${mode === 'server' ? serverId : dmThreadId}_${reportTarget.id}_${generateId(6)}`.slice(0, 128),
        reason: reportReason.trim().slice(0, 500),
        createdAt: serverTimestamp(),
      });
      setReportTarget(null);
      setReportReason('');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not submit report.');
    }
  };

  const ChannelIcon = () => {
    if (mode === 'dm') return <AtSign className="w-5 h-5 text-violet-400 shrink-0" />;
    if (!channel) return <Hash className="w-5 h-5 text-zinc-400 shrink-0" />;
    if (channel.type === 'announcement') return <Megaphone className="w-5 h-5 text-amber-400 shrink-0" />;
    if (channel.type === 'private') return <Lock className="w-5 h-5 text-rose-400 shrink-0" />;
    if (channel.type === 'staff') return <Shield className="w-5 h-5 text-violet-400 shrink-0" />;
    return <Hash className="w-5 h-5 text-zinc-400 shrink-0" />;
  };

  const headerName = mode === 'dm' ? dmTitle || 'Direct Message' : channel?.name || '';

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full bg-white dark:bg-[#1A1B22]">
      {/* Channel Header */}
      <header className="h-12 shrink-0 px-4 border-b border-zinc-200 dark:border-zinc-800/80 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <ChannelIcon />
          <h2 className="font-semibold text-sm text-zinc-900 dark:text-zinc-100 truncate">{headerName}</h2>
          {channel?.topic && (
            <>
              <span className="hidden md:inline text-zinc-400 dark:text-zinc-600">·</span>
              <span className="hidden md:inline text-xs text-zinc-500 dark:text-zinc-400 truncate max-w-xs">
                {channel.topic}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {mode === 'dm' && onStartDmCall && (
            <button
              type="button"
              onClick={onStartDmCall}
              title={t(language, 'startCall')}
              className="p-2 rounded-lg text-zinc-500 hover:text-emerald-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <Phone className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setPinsOpen((v) => !v)}
            title={t(language, 'pinnedMessages')}
            className={`p-2 rounded-lg transition-colors ${
              pinsOpen
                ? 'text-violet-400 bg-violet-500/10'
                : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            <Pin className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            title={t(language, 'searchMessages')}
            className={`p-2 rounded-lg transition-colors ${
              searchOpen
                ? 'text-violet-400 bg-violet-500/10'
                : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            <Search className="w-4 h-4" />
          </button>
          {showMembersToggle && onToggleMembers && (
            <button
              type="button"
              onClick={onToggleMembers}
              title={t(language, 'members')}
              className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <Users className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Search Bar */}
      {searchOpen && (
        <div className="px-4 py-2 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#16171E] flex items-center gap-2">
          <Search className="w-4 h-4 text-zinc-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t(language, 'searchMessages')}
            className="flex-1 bg-transparent text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none"
          />
          {searchQuery && (
            <button type="button" onClick={() => setSearchQuery('')} className="text-zinc-400 hover:text-zinc-200">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Pinned Messages Panel */}
      {pinsOpen && (
        <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-violet-50/70 dark:bg-violet-950/20 max-h-48 overflow-y-auto space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-violet-600 dark:text-violet-300">
            <span className="flex items-center gap-1.5">
              <Pin className="w-3.5 h-3.5" />
              {t(language, 'pinnedMessages')} ({pinnedMessages.length})
            </span>
            <button type="button" onClick={() => setPinsOpen(false)}>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {pinnedMessages.length === 0 ? (
            <p className="text-xs text-zinc-500">{language === 'ar' ? 'لا توجد رسائل مثبتة بعد.' : 'No pinned messages yet.'}</p>
          ) : (
            pinnedMessages.map((pm) => (
              <div key={pm.id} className="text-xs bg-white/80 dark:bg-[#1E2028] rounded-lg px-3 py-2 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 me-2">
                    {usersMap[pm.authorId]?.displayName || 'User'}
                  </span>
                  <span className="text-zinc-600 dark:text-zinc-300 break-words">{pm.content}</span>
                </div>
                {(canModerateMessages || mode === 'dm') && (
                  <button
                    type="button"
                    onClick={() => handleTogglePin(pm)}
                    className="text-zinc-400 hover:text-rose-400 shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {errorBanner && (
        <div className="mx-4 mt-2 px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400 flex items-center justify-between gap-2">
          <span>{errorBanner}</span>
          <button type="button" onClick={() => setErrorBanner('')}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-2">
        {loading ? (
          <div className="h-full flex items-center justify-center text-zinc-500 text-sm gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>{language === 'ar' ? 'جاري تحميل الرسائل...' : 'Loading messages...'}</span>
          </div>
        ) : filteredMessages.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-violet-500/10 flex items-center justify-center">
              <ChannelIcon />
            </div>
            <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
              {language === 'ar' ? `بداية المحادثة في ${headerName}` : `Welcome to ${headerName}`}
            </h3>
            <p className="text-xs text-zinc-500">
              {language === 'ar' ? 'أرسل أول رسالة لبدء المحادثة الفورية.' : 'Send the first message to start the conversation.'}
            </p>
          </div>
        ) : (
          filteredMessages.map((msg) => {
            const author = usersMap[msg.authorId];
            const authorName = author?.displayName || 'DASMAN User';
            const isOwn = msg.authorId === currentUser.uid;
            const timeStr = formatFirestoreTime(msg.createdAt);
            const reactionEntries = Object.entries(msg.reactions || {}).filter(([, uids]) => uids.length > 0);

            return (
              <div
                key={msg.id}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMsgContextMenu({ x: e.clientX, y: e.clientY, msg });
                }}
                className="msg-item group relative flex gap-3 px-2 py-1.5 rounded-lg hover:bg-zinc-100/80 dark:hover:bg-[#22242D]/80 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => author && onOpenUserProfile?.(author)}
                  className="shrink-0 mt-0.5 focus:outline-none"
                >
                  <Avatar
                    src={author?.avatarUrl}
                    name={authorName}
                    size={38}
                    accentColor={author?.accentColor || '#7C3AED'}
                  />
                </button>

                <div className="min-w-0 flex-1 space-y-1">
                  {msg.replyPreview && (
                    <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                      <Reply className="w-3 h-3 shrink-0" />
                      <span className="font-semibold text-zinc-600 dark:text-zinc-300">{msg.replyAuthorName}</span>
                      <span className="truncate max-w-md">{msg.replyPreview}</span>
                    </div>
                  )}

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => author && onOpenUserProfile?.(author)}
                      className="text-sm font-semibold hover:underline"
                      style={{ color: memberRoleColorMap?.[msg.authorId] || author?.accentColor || undefined }}
                    >
                      {authorName}
                    </button>
                    {author?.nitroActive && <NitroBadge size={14} />}
                    {timeStr && (
                      <span className="text-[11px] text-zinc-400 dark:text-zinc-500 font-mono-tabular">
                        {timeStr}
                      </span>
                    )}
                    {msg.editedAt ? (
                      <span className="text-[10px] text-zinc-400">
                        ({language === 'ar' ? 'معدّلة' : 'edited'})
                      </span>
                    ) : null}
                    {msg.pinned && (
                      <Pin className="w-3 h-3 text-violet-400" />
                    )}
                  </div>

                  {editingMsgId === msg.id ? (
                    <div className="space-y-2 pt-1">
                      <input
                        type="text"
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveEdit(msg.id);
                          if (e.key === 'Escape') setEditingMsgId(null);
                        }}
                        className="w-full px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-[#131419] border border-violet-500 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none"
                      />
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(msg.id)}
                          className="px-3 py-1 rounded bg-violet-600 text-white"
                        >
                          {t(language, 'saveChanges')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingMsgId(null)}
                          className="px-3 py-1 rounded bg-zinc-200 dark:bg-zinc-700 text-zinc-800 dark:text-zinc-200"
                        >
                          {t(language, 'cancel')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    msg.content && (
                      <p className="text-sm text-zinc-800 dark:text-zinc-200 whitespace-pre-wrap break-words leading-relaxed">
                        {msg.content}
                      </p>
                    )
                  )}

                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {msg.attachments.map((att, idx) => {
                        if (att.kind === 'image') {
                          return (
                            <a key={idx} href={att.url} target="_blank" rel="noreferrer" className="block max-w-sm rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-700">
                              <img
                                src={att.url}
                                alt={att.name}
                                referrerPolicy="no-referrer"
                                className="max-h-64 w-auto object-contain bg-black/20"
                              />
                            </a>
                          );
                        }
                        if (att.kind === 'video') {
                          return (
                            <video
                              key={idx}
                              src={att.url}
                              controls
                              className="max-w-sm max-h-64 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-black"
                            />
                          );
                        }
                        if (att.kind === 'audio') {
                          return <audio key={idx} src={att.url} controls className="max-w-xs" />;
                        }
                        return (
                          <a
                            key={idx}
                            href={att.url}
                            download={att.name}
                            className="flex items-center gap-2 px-3 py-2 rounded-lg bg-zinc-100 dark:bg-[#14151B] border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-700 dark:text-zinc-200 hover:border-violet-500 transition-colors"
                          >
                            <FileText className="w-4 h-4 text-violet-400" />
                            <span className="truncate max-w-[180px]">{att.name}</span>
                            <Download className="w-3.5 h-3.5 text-zinc-400" />
                          </a>
                        );
                      })}
                    </div>
                  )}

                  {reactionEntries.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {reactionEntries.map(([emoji, uids]) => {
                        const mine = uids.includes(currentUser.uid);
                        return (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => handleToggleReaction(msg, emoji)}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs border transition-colors ${
                              mine
                                ? 'bg-violet-600/20 border-violet-500/60 text-violet-200'
                                : 'bg-zinc-100 dark:bg-[#262833] border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
                            }`}
                          >
                            <span>{emoji}</span>
                            <span className="tabular-nums font-medium">{uids.length}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Hover Message Actions */}
                <div className="hidden group-hover:flex items-center gap-0.5 absolute -top-3 end-3 bg-white dark:bg-[#14151B] border border-zinc-200 dark:border-zinc-700 rounded-lg shadow-md p-0.5 z-10">
                  <button
                    type="button"
                    onClick={() => setReactionTargetId(reactionTargetId === msg.id ? null : msg.id)}
                    title={t(language, 'emojis')}
                    className="p-1.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 hover:text-zinc-100"
                  >
                    <Smile className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setReplyTo(msg)}
                    title={t(language, 'reply')}
                    className="p-1.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 hover:text-zinc-100"
                  >
                    <Reply className="w-3.5 h-3.5" />
                  </button>
                  {(canModerateMessages || mode === 'dm') && (
                    <button
                      type="button"
                      onClick={() => handleTogglePin(msg)}
                      title={msg.pinned ? t(language, 'unpin') : t(language, 'pin')}
                      className="p-1.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 hover:text-violet-400"
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {isOwn && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMsgId(msg.id);
                        setEditDraft(msg.content);
                      }}
                      title={t(language, 'edit')}
                      className="p-1.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 hover:text-zinc-100"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {(isOwn || canModerateMessages) && (
                    <button
                      type="button"
                      onClick={() => handleDelete(msg.id)}
                      title={t(language, 'delete')}
                      className="p-1.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {!isOwn && (
                    <button
                      type="button"
                      onClick={() => setReportTarget(msg)}
                      title={t(language, 'reportUser')}
                      className="p-1.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 hover:text-amber-400"
                    >
                      <Flag className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Quick Reaction Popover */}
                {reactionTargetId === msg.id && (
                  <div className="absolute top-6 end-3 bg-white dark:bg-[#14151B] border border-zinc-200 dark:border-zinc-700 rounded-xl shadow-xl p-2 flex flex-wrap gap-1 z-20 max-w-[230px]">
                    {[...STANDARD_EMOJIS, ...(currentUser.nitroActive ? NITRO_EMOJIS : [])].map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => handleToggleReaction(msg, em)}
                        className="w-7 h-7 flex items-center justify-center rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-base"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <div className="px-4 pb-4 pt-1 shrink-0 relative">
        {activeTypingNames.length > 0 && (
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 pb-1.5 px-1">
            {activeTypingNames.join(', ')} {t(language, 'typingNow')}
          </div>
        )}

        {replyTo && (
          <div className="mb-1.5 px-3 py-1.5 rounded-t-xl bg-zinc-100 dark:bg-[#22242D] border border-b-0 border-zinc-200 dark:border-zinc-700 flex items-center justify-between text-xs text-zinc-600 dark:text-zinc-300">
            <span className="truncate">
              <Reply className="w-3 h-3 inline me-1.5 text-violet-400" />
              {t(language, 'reply')} {usersMap[replyTo.authorId]?.displayName || 'User'}: {replyTo.content.slice(0, 80)}
            </span>
            <button type="button" onClick={() => setReplyTo(null)}>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {attachments.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {attachments.map((att, idx) => (
              <div
                key={idx}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-100 dark:bg-[#242631] border border-zinc-200 dark:border-zinc-700 text-xs"
              >
                <span className="truncate max-w-[140px]">{att.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-zinc-400 hover:text-rose-400"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {mentionOpen && (
          <div className="absolute bottom-20 start-4 bg-white dark:bg-[#14151B] border border-zinc-200 dark:border-zinc-700 rounded-xl shadow-xl p-2 z-20 w-60 max-h-48 overflow-y-auto space-y-0.5">
            {roles.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  setText((prev) => `${prev}${r.name} `);
                  setMentionOpen(false);
                }}
                className="w-full text-start px-2.5 py-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium"
                style={{ color: r.color }}
              >
                @{r.name}
              </button>
            ))}
            {Object.values(usersMap).slice(0, 12).map((u) => (
              <button
                key={u.uid}
                type="button"
                onClick={() => {
                  setText((prev) => `${prev}${u.username} `);
                  setMentionOpen(false);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs text-zinc-800 dark:text-zinc-200"
              >
                <Avatar src={u.avatarUrl} name={u.displayName} size={18} />
                <span className="truncate">{u.displayName}</span>
                <span className="text-zinc-400 font-mono-tabular text-[10px]">@{u.username}</span>
              </button>
            ))}
          </div>
        )}

        {emojiOpen && (
          <div className="absolute bottom-20 end-4 bg-white dark:bg-[#14151B] border border-zinc-200 dark:border-zinc-700 rounded-xl shadow-xl p-3 z-20 w-64 space-y-2">
            <div className="text-[11px] font-semibold text-zinc-500">{t(language, 'emojis')}</div>
            <div className="grid grid-cols-6 gap-1">
              {STANDARD_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setText((prev) => `${prev}${em}`)}
                  className="h-8 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-lg"
                >
                  {em}
                </button>
              ))}
            </div>
            <div className="text-[11px] font-semibold text-violet-400 flex items-center gap-1 pt-1 border-t border-zinc-200 dark:border-zinc-800">
              <NitroBadge size={12} />
              <span>Nitro Emojis</span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {NITRO_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  disabled={!currentUser.nitroActive}
                  onClick={() => setText((prev) => `${prev}${em}`)}
                  className="h-8 rounded hover:bg-violet-500/20 disabled:opacity-35 text-lg"
                  title={currentUser.nitroActive ? 'Nitro Emoji' : 'Activate Free Nitro to unlock'}
                >
                  {em}
                </button>
              ))}
            </div>
          </div>
        )}

        <form
          onSubmit={handleSend}
          className={`flex items-center gap-2 px-3 py-2 bg-zinc-100 dark:bg-[#262833] border border-zinc-200 dark:border-zinc-700/70 ${
            replyTo ? 'rounded-b-xl' : 'rounded-xl'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,video/*,audio/*,.pdf,.txt,.zip"
            onChange={handleFileUpload}
            className="hidden"
          />
          <button
            type="button"
            disabled={!canPost || uploading}
            onClick={() => fileInputRef.current?.click()}
            title={t(language, 'uploadFile')}
            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white disabled:opacity-40"
          >
            {uploading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Paperclip className="w-5 h-5" />}
          </button>

          <input
            type="text"
            disabled={!canPost}
            value={text}
            onChange={(e) => handleTextChange(e.target.value)}
            placeholder={
              canPost
                ? `${t(language, 'typeMessage')} ${headerName}`
                : language === 'ar'
                  ? 'لا تملك صلاحية الكتابة هنا'
                  : 'You do not have permission to post here'
            }
            className="flex-1 bg-transparent text-sm text-zinc-900 dark:text-zinc-100 placeholder-zinc-500 focus:outline-none min-w-0"
          />

          <button
            type="button"
            onClick={() => setEmojiOpen((v) => !v)}
            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
            title={t(language, 'emojis')}
          >
            <Smile className="w-5 h-5" />
          </button>

          <button
            type="submit"
            disabled={!canPost || (!text.trim() && attachments.length === 0)}
            className="p-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white transition-colors shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>

      {/* Report Modal */}
      {reportTarget && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
          <div className="w-full max-w-md bg-white dark:bg-[#181920] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-bold text-zinc-900 dark:text-white">
              {language === 'ar' ? 'الإبلاغ عن رسالة مخالفة' : 'Report Message'}
            </h3>
            <p className="text-xs text-zinc-500 bg-zinc-100 dark:bg-[#111218] p-2.5 rounded-lg truncate">
              {reportTarget.content}
            </p>
            <textarea
              rows={3}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder={language === 'ar' ? 'اذكر سبب الإبلاغ...' : 'Describe the issue...'}
              className="w-full px-3 py-2 rounded-lg bg-zinc-100 dark:bg-[#111218] border border-zinc-300 dark:border-zinc-700 text-sm focus:outline-none focus:border-violet-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="px-4 py-2 rounded-lg text-xs text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                {t(language, 'cancel')}
              </button>
              <button
                type="button"
                onClick={handleSubmitReport}
                className="px-4 py-2 rounded-lg text-xs bg-rose-600 hover:bg-rose-500 text-white font-medium"
              >
                {t(language, 'reportUser')}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Message Right-Click Context Menu */}
      {msgContextMenu && (() => {
        const m = msgContextMenu.msg;
        const isOwnMsg = m.authorId === currentUser.uid;
        const menuItems: ContextMenuItem[] = [
          {
            label: t(language, 'reply'),
            icon: <Reply className="w-3.5 h-3.5" />,
            onClick: () => setReplyTo(m),
          },
          {
            label: t(language, 'copyText'),
            icon: <Copy className="w-3.5 h-3.5" />,
            disabled: !m.content,
            onClick: () => navigator.clipboard?.writeText(m.content || '').catch(() => {}),
          },
        ];
        if (canModerateMessages || mode === 'dm') {
          menuItems.push({
            label: m.pinned ? t(language, 'unpin') : t(language, 'pin'),
            icon: <Pin className="w-3.5 h-3.5" />,
            onClick: () => handleTogglePin(m),
          });
        }
        if (isOwnMsg) {
          menuItems.push({
            label: t(language, 'edit'),
            icon: <Pencil className="w-3.5 h-3.5" />,
            onClick: () => {
              setEditingMsgId(m.id);
              setEditDraft(m.content);
            },
          });
        }
        if (isOwnMsg || canModerateMessages) {
          menuItems.push({
            label: t(language, 'delete'),
            icon: <Trash2 className="w-3.5 h-3.5" />,
            danger: true,
            dividerBefore: true,
            onClick: () => handleDelete(m.id),
          });
        }
        if (!isOwnMsg) {
          menuItems.push({
            label: t(language, 'reportUser'),
            icon: <Flag className="w-3.5 h-3.5" />,
            danger: true,
            dividerBefore: !(isOwnMsg || canModerateMessages),
            onClick: () => setReportTarget(m),
          });
        }
        return (
          <ContextMenu
            x={msgContextMenu.x}
            y={msgContextMenu.y}
            items={menuItems}
            rtl={language === 'ar'}
            onClose={() => setMsgContextMenu(null)}
          />
        );
      })()}
    </div>
  );
};
