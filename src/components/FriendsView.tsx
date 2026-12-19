import React, { useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  UserPlus,
  MessageSquare,
  Phone,
  Check,
  X,
  UserMinus,
  Ban,
  Flag,
  Users,
  Loader2,
} from 'lucide-react';
import { db, generateId } from '../lib/firebase';
import {
  EffectiveStatus,
  FriendRequestDoc,
  Language,
  PublicUser,
} from '../types';
import { Avatar } from './Avatar';
import { NitroBadge } from './DasmanLogo';
import { t } from '../lib/i18n';

interface FriendsViewProps {
  currentUser: PublicUser;
  usersMap: Record<string, PublicUser>;
  friendRequests: FriendRequestDoc[];
  blockedUids: string[];
  presenceMap: Record<string, string>;
  language: Language;
  onOpenDm: (targetUid: string) => void;
  onCallFriend: (targetUid: string) => void;
  onCreateGroup: (name: string, memberUids: string[]) => void;
}

type FriendsTab = 'online' | 'all' | 'pending' | 'blocked' | 'add';

export const FriendsView: React.FC<FriendsViewProps> = ({
  currentUser,
  usersMap,
  friendRequests,
  blockedUids,
  presenceMap,
  language,
  onOpenDm,
  onCallFriend,
  onCreateGroup,
}) => {
  const [tab, setTab] = useState<FriendsTab>('online');
  const [usernameInput, setUsernameInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [selectedForGroup, setSelectedForGroup] = useState<string[]>([]);

  const acceptedFriends = useMemo(() => {
    return friendRequests
      .filter((r) => r.status === 'accepted')
      .map((r) => {
        const friendUid = r.fromUid === currentUser.uid ? r.toUid : r.fromUid;
        return { requestId: r.id, uid: friendUid, user: usersMap[friendUid] };
      })
      .filter((item) => item.user && !blockedUids.includes(item.uid));
  }, [friendRequests, currentUser.uid, usersMap, blockedUids]);

  const onlineFriends = useMemo(() => {
    return acceptedFriends.filter((item) => {
      const live = presenceMap[item.uid];
      return live && live !== 'offline' && live !== 'invisible';
    });
  }, [acceptedFriends, presenceMap]);

  const pendingRequests = useMemo(() => {
    return friendRequests.filter((r) => r.status === 'pending');
  }, [friendRequests]);

  const getEffectiveStatus = (uid: string): EffectiveStatus => {
    const live = presenceMap[uid];
    if (live === 'online' || live === 'idle' || live === 'dnd') return live;
    return 'offline';
  };

  const handleSendRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = usernameInput.trim().toLowerCase();
    if (!cleaned) return;
    setFeedback(null);
    setBusy(true);
    try {
      const resSnap = await getDoc(doc(db, 'usernames', cleaned));
      if (!resSnap.exists()) {
        setFeedback({
          type: 'err',
          text: language === 'ar' ? 'لم يتم العثور على مستخدم بهذا الاسم.' : 'No user found with that username.',
        });
        setBusy(false);
        return;
      }
      const targetUid = String(resSnap.data()?.uid || '');
      if (targetUid === currentUser.uid) {
        setFeedback({
          type: 'err',
          text: language === 'ar' ? 'لا يمكنك إضافة نفسك!' : 'You cannot add yourself.',
        });
        setBusy(false);
        return;
      }
      const existing = friendRequests.find(
        (r) => r.participants.includes(targetUid) && r.participants.includes(currentUser.uid)
      );
      if (existing) {
        setFeedback({
          type: 'err',
          text:
            existing.status === 'accepted'
              ? language === 'ar'
                ? 'أنتما أصدقاء بالفعل.'
                : 'You are already friends.'
              : language === 'ar'
                ? 'يوجد طلب صداقة معلق بالفعل.'
                : 'A friend request already exists.',
        });
        setBusy(false);
        return;
      }

      const reqId = [currentUser.uid, targetUid].sort().join('_');
      await setDoc(doc(db, 'friend_requests', reqId), {
        fromUid: currentUser.uid,
        toUid: targetUid,
        participants: [currentUser.uid, targetUid],
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setUsernameInput('');
      setFeedback({
        type: 'ok',
        text: language === 'ar' ? 'تم إرسال طلب الصداقة بنجاح!' : 'Friend request sent!',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to send request.' });
    } finally {
      setBusy(false);
    }
  };

  const handleRespond = async (requestId: string, status: 'accepted' | 'declined') => {
    try {
      if (status === 'declined') {
        await deleteDoc(doc(db, 'friend_requests', requestId));
      } else {
        await updateDoc(doc(db, 'friend_requests', requestId), {
          status: 'accepted',
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleBlock = async (targetUid: string) => {
    const blockId = `${currentUser.uid}_${targetUid}`;
    try {
      await setDoc(doc(db, 'blocks', blockId), {
        blockerId: currentUser.uid,
        blockedUid: targetUid,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      console.error(err);
    }
  };

  const handleUnblock = async (targetUid: string) => {
    const blockId = `${currentUser.uid}_${targetUid}`;
    try {
      await deleteDoc(doc(db, 'blocks', blockId));
    } catch (err) {
      console.error(err);
    }
  };

  const handleReportUser = async (targetUid: string) => {
    try {
      await addDoc(collection(db, 'reports'), {
        reporterId: currentUser.uid,
        targetType: 'user',
        targetId: `${targetUid}_${generateId(6)}`.slice(0, 128),
        reason: 'Reported from Friends list',
        createdAt: serverTimestamp(),
      });
      setFeedback({ type: 'ok', text: language === 'ar' ? 'تم إرسال البلاغ بنجاح.' : 'Report submitted.' });
    } catch (err) {
      console.error(err);
    }
  };

  const renderFriendRow = (item: { requestId: string; uid: string; user: PublicUser }) => {
    const eff = getEffectiveStatus(item.uid);
    return (
      <div
        key={item.requestId}
        className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl hover:bg-zinc-100 dark:hover:bg-[#232530] border-b border-zinc-200/70 dark:border-zinc-800/60 transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <Avatar src={item.user.avatarUrl} name={item.user.displayName} size={40} status={eff} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-sm text-zinc-900 dark:text-white truncate">{item.user.displayName}</span>
              {item.user.nitroActive && <NitroBadge size={14} />}
            </div>
            <div className="text-xs text-zinc-500 font-mono-tabular">
              @{item.user.username} · {eff}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onOpenDm(item.uid)}
            title={t(language, 'messageUser')}
            className="p-2 rounded-lg bg-zinc-200/70 dark:bg-[#14151B] hover:bg-violet-600 hover:text-white text-zinc-600 dark:text-zinc-300 transition-colors"
          >
            <MessageSquare className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onCallFriend(item.uid)}
            title={t(language, 'startCall')}
            className="p-2 rounded-lg bg-zinc-200/70 dark:bg-[#14151B] hover:bg-emerald-600 hover:text-white text-zinc-600 dark:text-zinc-300 transition-colors"
          >
            <Phone className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleRespond(item.requestId, 'declined')}
            title={t(language, 'removeFriend')}
            className="p-2 rounded-lg bg-zinc-200/70 dark:bg-[#14151B] hover:bg-rose-600 hover:text-white text-zinc-600 dark:text-zinc-300 transition-colors"
          >
            <UserMinus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleBlock(item.uid)}
            title={t(language, 'blockUser')}
            className="p-2 rounded-lg bg-zinc-200/70 dark:bg-[#14151B] hover:bg-rose-700 hover:text-white text-zinc-600 dark:text-zinc-300 transition-colors"
          >
            <Ban className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleReportUser(item.uid)}
            title={t(language, 'reportUser')}
            className="p-2 rounded-lg bg-zinc-200/70 dark:bg-[#14151B] hover:bg-amber-600 hover:text-white text-zinc-600 dark:text-zinc-300 transition-colors"
          >
            <Flag className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col bg-white dark:bg-[#1A1B22] h-full overflow-hidden">
      {/* Top Toolbar */}
      <header className="h-12 shrink-0 px-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2 overflow-x-auto">
        <div className="flex items-center gap-2 shrink-0">
          <Users className="w-5 h-5 text-violet-500" />
          <span className="font-semibold text-sm text-zinc-900 dark:text-white whitespace-nowrap">{t(language, 'friends')}</span>
          <span className="text-zinc-300 dark:text-zinc-700 mx-1">|</span>
          {(['online', 'all', 'pending', 'blocked'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setTab(k);
                setFeedback(null);
              }}
              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                tab === k
                  ? 'bg-zinc-200 dark:bg-zinc-700/80 text-zinc-900 dark:text-white'
                  : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              {k === 'online' && t(language, 'online')}
              {k === 'all' && t(language, 'allFriends')}
              {k === 'pending' && `${t(language, 'pending')}${pendingRequests.length ? ` (${pendingRequests.length})` : ''}`}
              {k === 'blocked' && t(language, 'blocked')}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setTab('add');
              setFeedback(null);
            }}
            className={`px-3 py-1 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${
              tab === 'add'
                ? 'bg-emerald-600/20 text-emerald-500'
                : 'bg-violet-600 hover:bg-violet-500 text-white'
            }`}
          >
            {t(language, 'addFriend')}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setGroupModalOpen(true)}
          className="px-3 py-1 rounded-md text-xs font-medium bg-zinc-100 dark:bg-[#262833] hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 whitespace-nowrap shrink-0"
        >
          {t(language, 'createGroup')}
        </button>
      </header>

      <div className="flex-1 overflow-y-auto p-6 max-w-4xl w-full mx-auto space-y-4">
        {feedback && (
          <div
            className={`p-3 rounded-xl text-xs border ${
              feedback.type === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {tab === 'add' && (
          <div className="space-y-4 py-4">
            <h2 className="text-lg font-bold text-zinc-900 dark:text-white">{t(language, 'addFriend')}</h2>
            <p className="text-xs text-zinc-500">
              {language === 'ar'
                ? 'أدخل اسم المستخدم (Username) الخاص بصديقك لإرسال طلب صداقة فوري.'
                : 'Enter your friend’s exact DASMAN username to send a friend request.'}
            </p>
            <form onSubmit={handleSendRequest} className="flex gap-2">
              <input
                type="text"
                dir="ltr"
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value.replace(/\s+/g, ''))}
                placeholder="example_user"
                className="flex-1 px-4 py-3 rounded-xl bg-zinc-100 dark:bg-[#131419] border border-zinc-200 dark:border-zinc-700 focus:border-violet-500 focus:outline-none text-sm font-mono-tabular"
              />
              <button
                type="submit"
                disabled={busy || !usernameInput.trim()}
                className="px-5 py-3 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-semibold text-sm flex items-center gap-2 whitespace-nowrap"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                <span>{t(language, 'sendFriendRequest')}</span>
              </button>
            </form>
          </div>
        )}

        {tab === 'online' &&
          (onlineFriends.length === 0 ? (
            <EmptyState
              title={language === 'ar' ? 'لا يوجد أصدقاء متصلون حاليًا' : 'No friends online right now'}
              desc={t(language, 'noFriendsDesc')}
            />
          ) : (
            onlineFriends.map(renderFriendRow)
          ))}

        {tab === 'all' &&
          (acceptedFriends.length === 0 ? (
            <EmptyState title={t(language, 'noFriendsYet')} desc={t(language, 'noFriendsDesc')} />
          ) : (
            acceptedFriends.map(renderFriendRow)
          ))}

        {tab === 'pending' &&
          (pendingRequests.length === 0 ? (
            <EmptyState
              title={language === 'ar' ? 'لا توجد طلبات صداقة معلقة' : 'No pending requests'}
              desc={language === 'ar' ? 'ستظهر الطلبات الواردة والصادرة هنا.' : 'Incoming and outgoing requests appear here.'}
            />
          ) : (
            pendingRequests.map((req) => {
              const incoming = req.toUid === currentUser.uid;
              const otherUid = incoming ? req.fromUid : req.toUid;
              const other = usersMap[otherUid];
              if (!other) return null;
              return (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border-b border-zinc-200 dark:border-zinc-800"
                >
                  <div className="flex items-center gap-3">
                    <Avatar src={other.avatarUrl} name={other.displayName} size={40} />
                    <div>
                      <div className="font-semibold text-sm text-zinc-900 dark:text-white">{other.displayName}</div>
                      <div className="text-xs text-zinc-500">
                        {incoming
                          ? language === 'ar'
                            ? 'طلب صداقة وارد'
                            : 'Incoming Friend Request'
                          : language === 'ar'
                            ? 'طلب صداقة مرسل'
                            : 'Outgoing Friend Request'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {incoming && (
                      <button
                        type="button"
                        onClick={() => handleRespond(req.id, 'accepted')}
                        className="p-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white"
                        title={t(language, 'accept')}
                      >
                        <Check className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRespond(req.id, 'declined')}
                      className="p-2 rounded-lg bg-zinc-200 dark:bg-zinc-800 hover:bg-rose-600 hover:text-white"
                      title={t(language, 'decline')}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          ))}

        {tab === 'blocked' &&
          (blockedUids.length === 0 ? (
            <EmptyState
              title={language === 'ar' ? 'قائمة الحظر فارغة' : 'No blocked users'}
              desc={language === 'ar' ? 'المستخدمون الذين تحظرهم سيظهرون هنا.' : 'Users you block will appear here.'}
            />
          ) : (
            blockedUids.map((bUid) => {
              const u = usersMap[bUid];
              return (
                <div
                  key={bUid}
                  className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border-b border-zinc-200 dark:border-zinc-800"
                >
                  <div className="flex items-center gap-3">
                    <Avatar src={u?.avatarUrl} name={u?.displayName || bUid} size={38} />
                    <span className="font-semibold text-sm">{u?.displayName || bUid}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleUnblock(bUid)}
                    className="px-3 py-1.5 rounded-lg bg-zinc-200 dark:bg-zinc-800 hover:bg-violet-600 hover:text-white text-xs font-medium"
                  >
                    {t(language, 'unblockUser')}
                  </button>
                </div>
              );
            })
          ))}
      </div>

      {/* Create Group DM Modal */}
      {groupModalOpen && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
          <div className="w-full max-w-md bg-white dark:bg-[#181920] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-bold text-zinc-900 dark:text-white">{t(language, 'createGroup')}</h3>
            <input
              type="text"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder={language === 'ar' ? 'اسم المحادثة الجماعية' : 'Group Chat Name'}
              className="w-full px-3 py-2.5 rounded-lg bg-zinc-100 dark:bg-[#111218] border border-zinc-300 dark:border-zinc-700 text-sm"
            />
            <div className="max-h-48 overflow-y-auto space-y-1">
              {acceptedFriends.map((f) => {
                const checked = selectedForGroup.includes(f.uid);
                return (
                  <label
                    key={f.uid}
                    className="flex items-center justify-between px-3 py-2 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <Avatar src={f.user.avatarUrl} name={f.user.displayName} size={28} />
                      <span className="text-sm">{f.user.displayName}</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedForGroup((prev) =>
                          prev.includes(f.uid) ? prev.filter((id) => id !== f.uid) : [...prev, f.uid]
                        )
                      }
                      className="accent-violet-600"
                    />
                  </label>
                );
              })}
              {acceptedFriends.length === 0 && (
                <p className="text-xs text-zinc-500 text-center py-4">{t(language, 'noFriendsYet')}</p>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setGroupModalOpen(false)}
                className="px-4 py-2 rounded-lg text-xs text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                {t(language, 'cancel')}
              </button>
              <button
                type="button"
                disabled={selectedForGroup.length === 0}
                onClick={() => {
                  onCreateGroup(groupName.trim() || 'DASMAN Group', selectedForGroup);
                  setGroupModalOpen(false);
                  setGroupName('');
                  setSelectedForGroup([]);
                }}
                className="px-4 py-2 rounded-lg text-xs bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-semibold"
              >
                {t(language, 'createGroup')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const EmptyState: React.FC<{ title: string; desc: string }> = ({ title, desc }) => (
  <div className="py-16 text-center space-y-2">
    <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">{title}</h3>
    <p className="text-xs text-zinc-500 max-w-sm mx-auto">{desc}</p>
  </div>
);
