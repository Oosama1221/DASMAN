import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Plus,
  Compass,
  Hash,
  Volume2,
  Megaphone,
  Lock,
  Shield,
  Users,
  Settings,
  Mic,
  MicOff,
  Headphones,
  VolumeX,
  PhoneOff,
  Phone,
  Monitor,
  Crown,
  Copy,
  LogOut,
  Menu,
  X,
  FolderPlus,
  Sun,
  Moon,
  Globe,
  Loader2,
  Trash2,
} from 'lucide-react';
import { auth, db, generateId, generateInviteCode, testConnection } from './lib/firebase';
import { apiUrl } from './lib/api';
import {
  ChannelCategory,
  ChannelDoc,
  ChannelType,
  DEFAULT_PRIVATE_PREFS,
  DmThreadDoc,
  FriendRequestDoc,
  Language,
  PrivateUser,
  PublicUser,
  ServerDoc,
  ServerMember,
  ServerRole,
  ThemeMode,
  UserStatus,
} from './types';
import { DasmanLogo, NitroBadge } from './components/DasmanLogo';
import { Avatar } from './components/Avatar';
import { AuthGate } from './components/AuthGate';
import { ChatView } from './components/ChatView';
import { VoiceRoomView } from './components/VoiceRoomView';
import { FriendsView } from './components/FriendsView';
import { NitroView } from './components/NitroView';
import { DownloadWindowsView } from './components/DownloadWindowsView';
import { SettingsModal, SettingsTab } from './components/SettingsModal';
import { ServerSettingsModal } from './components/ServerSettingsModal';
import { ProfilePopover } from './components/ProfilePopover';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useRealtimeVoice } from './hooks/useRealtimeVoice';
import { t } from './lib/i18n';

type ActiveArea = 'home' | 'nitro' | 'download' | 'server';

function DasmanApp() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [publicUser, setPublicUser] = useState<PublicUser | null>(null);
  const [privateUser, setPrivateUser] = useState<PrivateUser | null>(null);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [needsEmailVerification, setNeedsEmailVerification] = useState(false);
  const [profileLoadTick, setProfileLoadTick] = useState(0);

  const [language, setLanguage] = useState<Language>('ar');
  const [theme, setTheme] = useState<ThemeMode>('dark');

  // Navigation
  const [activeArea, setActiveArea] = useState<ActiveArea>('home');
  const [selectedServerId, setSelectedServerId] = useState<string | null>(null);
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [selectedDmId, setSelectedDmId] = useState<string | null>(null);
  const [showMembers, setShowMembers] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Synced Data
  const [usersMap, setUsersMap] = useState<Record<string, PublicUser>>({});
  const [servers, setServers] = useState<ServerDoc[]>([]);
  const [memberServerIds, setMemberServerIds] = useState<string[]>([]);
  const [serverMembers, setServerMembers] = useState<ServerMember[]>([]);
  const [serverRoles, setServerRoles] = useState<ServerRole[]>([]);
  const [serverCategories, setServerCategories] = useState<ChannelCategory[]>([]);
  const [serverChannels, setServerChannels] = useState<ChannelDoc[]>([]);
  const [friendRequests, setFriendRequests] = useState<FriendRequestDoc[]>([]);
  const [dmThreads, setDmThreads] = useState<DmThreadDoc[]>([]);
  const [blockedUids, setBlockedUids] = useState<string[]>([]);

  // Modals & Toasts
  const [settingsOpen, setSettingsOpen] = useState<SettingsTab | null>(null);
  const [serverSettingsOpen, setServerSettingsOpen] = useState(false);
  const [profilePopoverUser, setProfilePopoverUser] = useState<PublicUser | null>(null);
  const [createServerModal, setCreateServerModal] = useState(false);
  const [joinServerModal, setJoinServerModal] = useState(false);
  const [createChannelModal, setCreateChannelModal] = useState(false);
  const [createCategoryModal, setCreateCategoryModal] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Modal Form States
  const [newServerName, setNewServerName] = useState('');
  const [newServerIcon, setNewServerIcon] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelType, setNewChannelType] = useState<ChannelType>('text');
  const [newChannelCategoryId, setNewChannelCategoryId] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [modalError, setModalError] = useState('');

  const showToast = useCallback((text: string) => {
    setToast(text);
    window.setTimeout(() => setToast((cur) => (cur === text ? null : cur)), 3200);
  }, []);

  // Apply RTL/LTR & Dark/Light theme cleanly on <html>
  useEffect(() => {
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  useEffect(() => {
    testConnection();
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setPublicUser(null);
        setPrivateUser(null);
        setNeedsOnboarding(false);
        setNeedsEmailVerification(false);
      }
    });
    return () => unsub();
  }, []);

  // Load user's public & private docs + check server clock for Nitro expiration
  useEffect(() => {
    if (!firebaseUser) return;
    let cancelled = false;
    (async () => {
      try {
        const pubSnap = await getDoc(doc(db, 'users', firebaseUser.uid));
        if (cancelled) return;
        if (!pubSnap.exists()) {
          setNeedsOnboarding(true);
          setPublicUser(null);
          return;
        }
        const pub = pubSnap.data() as PublicUser;
        setNeedsOnboarding(false);

        const privSnap = await getDoc(doc(db, 'users_private', firebaseUser.uid));
        if (cancelled) return;
        const priv: PrivateUser = privSnap.exists()
          ? ({
              ...DEFAULT_PRIVATE_PREFS,
              ...(privSnap.data() as PrivateUser),
            } as PrivateUser)
          : {
              uid: firebaseUser.uid,
              email: firebaseUser.email || '',
              emailVerified: firebaseUser.emailVerified,
              language: 'ar',
              theme: 'dark',
              ...DEFAULT_PRIVATE_PREFS,
            };

        setPrivateUser(priv);
        setLanguage(priv.language || 'ar');
        setTheme(priv.theme || 'dark');

        // Verify email gate for non-Google password accounts if marked unverified
        const isGoogle = firebaseUser.providerData.some((p) => p.providerId === 'google.com');
        if (!isGoogle && !priv.emailVerified) {
          setNeedsEmailVerification(true);
        } else {
          setNeedsEmailVerification(false);
        }

        // Verify Nitro expiry strictly via server clock
        if (pub.nitroActive && pub.nitroExpiresAt) {
          try {
            const resp = await fetch(apiUrl('/api/nitro/status'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ expiresAtIso: pub.nitroExpiresAt }),
            });
            const statusData = await resp.json();
            if (statusData.expired && pub.nitroActive) {
              pub.nitroActive = false;
              updateDoc(doc(db, 'users', firebaseUser.uid), { nitroActive: false }).catch(() => {});
            }
          } catch {
            // keep last known state on transient network failure
          }
        }

        setPublicUser(pub);
      } catch (err) {
        console.error('Failed loading user profile:', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [firebaseUser, profileLoadTick]);

  // Real-time WebSocket & WebRTC hook
  const voice = useRealtimeVoice({
    uid: publicUser?.uid || '',
    displayName: publicUser?.displayName || '',
    username: publicUser?.username || '',
    avatarUrl: publicUser?.avatarUrl || '',
    status: publicUser?.status || 'online',
    nitroActive: Boolean(publicUser?.nitroActive),
    voiceSettings: privateUser?.voice || DEFAULT_PRIVATE_PREFS.voice,
    onMessagePing: (payload) => {
      showToast(`${payload.fromName}: ${payload.preview}`);
      if (
        privateUser?.notifications.desktopEnabled &&
        'Notification' in window &&
        Notification.permission === 'granted' &&
        document.hidden
      ) {
        new Notification(payload.fromName, { body: payload.preview });
      }
    },
  });

  // Subscribe to directory of public users, servers, friend requests, DMs, blocks
  useEffect(() => {
    if (!publicUser) return;
    const uid = publicUser.uid;

    const unsubUsers = onSnapshot(query(collection(db, 'users'), limit(150)), (snap) => {
      const map: Record<string, PublicUser> = {};
      snap.docs.forEach((d) => {
        map[d.id] = d.data() as PublicUser;
      });
      setUsersMap(map);
    });

    const unsubServers = onSnapshot(query(collection(db, 'servers'), limit(50)), async (snap) => {
      const allServers: ServerDoc[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ServerDoc, 'id'>),
      }));
      setServers(allServers);
      // Verify which servers the user belongs to
      const checks = await Promise.all(
        allServers.map(async (s) => {
          if (s.ownerId === uid) return s.id;
          try {
            const ms = await getDoc(doc(db, `servers/${s.id}/members`, uid));
            return ms.exists() ? s.id : null;
          } catch {
            return null;
          }
        })
      );
      setMemberServerIds(checks.filter((x): x is string => Boolean(x)));
    });

    const unsubFriends = onSnapshot(
      query(collection(db, 'friend_requests'), where('participants', 'array-contains', uid), limit(100)),
      (snap) => {
        setFriendRequests(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FriendRequestDoc, 'id'>) }))
        );
      }
    );

    const unsubDms = onSnapshot(
      query(collection(db, 'dm_threads'), where('participantIds', 'array-contains', uid), limit(50)),
      (snap) => {
        setDmThreads(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DmThreadDoc, 'id'>) })));
      }
    );

    const unsubBlocks = onSnapshot(
      query(collection(db, 'blocks'), where('blockerId', '==', uid), limit(100)),
      (snap) => {
        setBlockedUids(snap.docs.map((d) => String(d.data()?.blockedUid || '')).filter(Boolean));
      }
    );

    return () => {
      unsubUsers();
      unsubServers();
      unsubFriends();
      unsubDms();
      unsubBlocks();
    };
  }, [publicUser?.uid]);

  const myServers = useMemo(
    () => servers.filter((s) => memberServerIds.includes(s.id) || s.ownerId === publicUser?.uid),
    [servers, memberServerIds, publicUser?.uid]
  );

  const activeServer = useMemo(
    () => myServers.find((s) => s.id === selectedServerId) || null,
    [myServers, selectedServerId]
  );

  // Subscribe to active server subcollections (members, roles, categories, channels)
  useEffect(() => {
    if (!activeServer || !publicUser) {
      setServerMembers([]);
      setServerRoles([]);
      setServerCategories([]);
      setServerChannels([]);
      return;
    }
    const sid = activeServer.id;
    const u1 = onSnapshot(collection(db, `servers/${sid}/members`), (snap) => {
      setServerMembers(snap.docs.map((d) => ({ ...(d.data() as ServerMember), uid: d.id })));
    });
    const u2 = onSnapshot(collection(db, `servers/${sid}/roles`), (snap) => {
      setServerRoles(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ServerRole, 'id'>) }))
          .sort((a, b) => b.position - a.position)
      );
    });
    const u3 = onSnapshot(collection(db, `servers/${sid}/categories`), (snap) => {
      setServerCategories(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ChannelCategory, 'id'>) }))
          .sort((a, b) => a.position - b.position)
      );
    });
    const u4 = onSnapshot(collection(db, `servers/${sid}/channels`), (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<ChannelDoc, 'id'>) }))
        .sort((a, b) => a.position - b.position);
      setServerChannels(list);
      setSelectedChannelId((cur) => (cur && list.some((c) => c.id === cur) ? cur : list[0]?.id || null));
    });
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, [activeServer?.id, publicUser?.uid]);

  const activeChannel = useMemo(
    () => serverChannels.find((c) => c.id === selectedChannelId) || null,
    [serverChannels, selectedChannelId]
  );

  const myMemberRecord = useMemo(
    () => serverMembers.find((m) => m.uid === publicUser?.uid) || null,
    [serverMembers, publicUser?.uid]
  );

  const isServerAdminOrOwner = Boolean(
    activeServer && publicUser && (activeServer.ownerId === publicUser.uid || myMemberRecord?.isAdmin)
  );

  // Filter channels according to type & role permissions
  const visibleChannels = useMemo(() => {
    return serverChannels.filter((ch) => {
      if (isServerAdminOrOwner) return true;
      if (ch.type === 'staff' || ch.type === 'private') return false;
      if (ch.type === 'role' && ch.allowedRoleIds.length > 0) {
        return ch.allowedRoleIds.some((rid) => myMemberRecord?.roleIds.includes(rid));
      }
      return true;
    });
  }, [serverChannels, isServerAdminOrOwner, myMemberRecord]);

  const canPostInActiveChannel = useMemo(() => {
    if (!activeChannel) return true;
    if (activeChannel.type === 'announcement') return isServerAdminOrOwner;
    return true;
  }, [activeChannel, isServerAdminOrOwner]);

  const activeDm = useMemo(
    () => dmThreads.find((d) => d.id === selectedDmId) || null,
    [dmThreads, selectedDmId]
  );

  // Actions: Create Server, Join Server, Create Category, Create Channel
  const handleCreateServer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicUser || !newServerName.trim()) return;
    setModalError('');
    try {
      const serverId = generateId(16);
      const inviteCode = generateInviteCode(8);
      await setDoc(doc(db, 'servers', serverId), {
        name: newServerName.trim().slice(0, 80),
        description: '',
        iconUrl: newServerIcon.trim().slice(0, 1000),
        ownerId: publicUser.uid,
        inviteCode,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, `servers/${serverId}/members`, publicUser.uid), {
        uid: publicUser.uid,
        nickname: '',
        roleIds: [],
        isOwner: true,
        isAdmin: true,
        joinedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'invites', inviteCode), {
        code: inviteCode,
        serverId,
        serverName: newServerName.trim().slice(0, 80),
        createdBy: publicUser.uid,
        uses: 0,
        createdAt: serverTimestamp(),
      });
      const catText = generateId(10);
      const catVoice = generateId(10);
      await setDoc(doc(db, `servers/${serverId}/categories`, catText), {
        name: language === 'ar' ? 'الرومات الكتابية' : 'TEXT CHANNELS',
        position: 0,
      });
      await setDoc(doc(db, `servers/${serverId}/categories`, catVoice), {
        name: language === 'ar' ? 'الرومات الصوتية' : 'VOICE CHANNELS',
        position: 1,
      });
      const chGeneral = generateId(10);
      await setDoc(doc(db, `servers/${serverId}/channels`, chGeneral), {
        name: 'general',
        type: 'text',
        categoryId: catText,
        position: 0,
        topic: language === 'ar' ? 'أهلاً بكم في السيرفر!' : 'Welcome to the server!',
        allowedRoleIds: [],
        createdAt: serverTimestamp(),
      });
      await setDoc(doc(db, `servers/${serverId}/channels`, generateId(10)), {
        name: 'announcements',
        type: 'announcement',
        categoryId: catText,
        position: 1,
        topic: '',
        allowedRoleIds: [],
        createdAt: serverTimestamp(),
      });
      await setDoc(doc(db, `servers/${serverId}/channels`, generateId(10)), {
        name: 'General Voice',
        type: 'voice',
        categoryId: catVoice,
        position: 0,
        topic: '',
        allowedRoleIds: [],
        createdAt: serverTimestamp(),
      });
      setMemberServerIds((prev) => Array.from(new Set([...prev, serverId])));
      setSelectedServerId(serverId);
      setSelectedChannelId(chGeneral);
      setActiveArea('server');
      setCreateServerModal(false);
      setNewServerName('');
      setNewServerIcon('');
      showToast(language === 'ar' ? 'تم إنشاء السيرفر بنجاح!' : 'Server created!');
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Could not create server.');
    }
  };

  const handleJoinServer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicUser) return;
    setModalError('');
    const raw = joinCodeInput.trim();
    const extractedCode = raw.split('/').pop()?.trim().toUpperCase() || '';
    if (!extractedCode) return;

    try {
      const invSnap = await getDoc(doc(db, 'invites', extractedCode));
      if (!invSnap.exists()) {
        setModalError(language === 'ar' ? 'كود الدعوة غير صالح.' : 'Invalid invite code.');
        return;
      }
      const serverId = String(invSnap.data()?.serverId || '');
      const banSnap = await getDoc(doc(db, `servers/${serverId}/bans`, publicUser.uid));
      if (banSnap.exists()) {
        setModalError(language === 'ar' ? 'تم حظرك من هذا السيرفر.' : 'You are banned from this server.');
        return;
      }
      await setDoc(doc(db, `servers/${serverId}/members`, publicUser.uid), {
        uid: publicUser.uid,
        nickname: '',
        roleIds: [],
        isOwner: false,
        isAdmin: false,
        joinedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'invites', extractedCode), { uses: increment(1) }).catch(() => {});
      setMemberServerIds((prev) => Array.from(new Set([...prev, serverId])));
      setSelectedServerId(serverId);
      setActiveArea('server');
      setJoinServerModal(false);
      setJoinCodeInput('');
      showToast(language === 'ar' ? 'انضممت إلى السيرفر بنجاح!' : 'Joined server!');
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Could not join server.');
    }
  };

  const handleLeaveServer = async () => {
    if (!activeServer || !publicUser || activeServer.ownerId === publicUser.uid) return;
    try {
      await deleteDoc(doc(db, `servers/${activeServer.id}/members`, publicUser.uid));
      setMemberServerIds((prev) => prev.filter((id) => id !== activeServer.id));
      setSelectedServerId(null);
      setActiveArea('home');
      showToast(language === 'ar' ? 'غادرت السيرفر.' : 'Left server.');
    } catch (err) {
      console.error(err);
    }
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeServer || !newChannelName.trim()) return;
    const chId = generateId(12);
    await setDoc(doc(db, `servers/${activeServer.id}/channels`, chId), {
      name: newChannelName.trim().toLowerCase().replace(/\s+/g, '-').slice(0, 64),
      type: newChannelType,
      categoryId: newChannelCategoryId || '',
      position: serverChannels.length,
      topic: '',
      allowedRoleIds: [],
      createdAt: serverTimestamp(),
    });
    setNewChannelName('');
    setCreateChannelModal(false);
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeServer || !newCategoryName.trim()) return;
    await setDoc(doc(db, `servers/${activeServer.id}/categories`, generateId(10)), {
      name: newCategoryName.trim().slice(0, 60),
      position: serverCategories.length,
    });
    setNewCategoryName('');
    setCreateCategoryModal(false);
  };

  const handleOpenOrCreateDm = async (targetUid: string) => {
    if (!publicUser) return;
    const existing = dmThreads.find(
      (d) => !d.isGroup && d.participantIds.length === 2 && d.participantIds.includes(targetUid)
    );
    if (existing) {
      setSelectedDmId(existing.id);
      setActiveArea('home');
      setMobileSidebarOpen(false);
      return;
    }
    const threadId = [publicUser.uid, targetUid].sort().join('_dm_');
    await setDoc(doc(db, 'dm_threads', threadId), {
      participantIds: [publicUser.uid, targetUid],
      isGroup: false,
      name: '',
      ownerId: publicUser.uid,
      lastMessagePreview: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    setSelectedDmId(threadId);
    setActiveArea('home');
    setMobileSidebarOpen(false);
  };

  const handleCreateGroupDm = async (name: string, memberUids: string[]) => {
    if (!publicUser) return;
    const threadId = `grp_${generateId(12)}`;
    const participantIds = Array.from(new Set([publicUser.uid, ...memberUids])).slice(0, 20);
    await setDoc(doc(db, 'dm_threads', threadId), {
      participantIds,
      isGroup: true,
      name: name.slice(0, 80),
      ownerId: publicUser.uid,
      lastMessagePreview: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    setSelectedDmId(threadId);
    setActiveArea('home');
  };

  const handleCallFriend = async (targetUid: string) => {
    if (!publicUser) return;
    const roomId = `dmcall:${[publicUser.uid, targetUid].sort().join('_')}`;
    await voice.joinVoice(roomId);
    voice.ringUser(targetUid, roomId);
  };

  const handleStatusChange = async (next: UserStatus) => {
    if (!publicUser) return;
    await updateDoc(doc(db, 'users', publicUser.uid), { status: next, updatedAt: serverTimestamp() });
    setPublicUser({ ...publicUser, status: next });
  };

  const getDmTitle = (dm: DmThreadDoc) => {
    if (dm.isGroup) return dm.name || 'Group Chat';
    const otherUid = dm.participantIds.find((id) => id !== publicUser?.uid) || '';
    return usersMap[otherUid]?.displayName || 'User';
  };

  const getDmAvatar = (dm: DmThreadDoc) => {
    if (dm.isGroup) return undefined;
    const otherUid = dm.participantIds.find((id) => id !== publicUser?.uid) || '';
    return usersMap[otherUid]?.avatarUrl;
  };

  const getChannelIcon = (type: ChannelType) => {
    if (type === 'voice') return <Volume2 className="w-4 h-4 text-zinc-400 shrink-0" />;
    if (type === 'announcement') return <Megaphone className="w-4 h-4 text-amber-400 shrink-0" />;
    if (type === 'private') return <Lock className="w-4 h-4 text-rose-400 shrink-0" />;
    if (type === 'staff') return <Shield className="w-4 h-4 text-violet-400 shrink-0" />;
    return <Hash className="w-4 h-4 text-zinc-400 shrink-0" />;
  };

  // Loading gate
  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0E0F12] text-zinc-100">
        <div className="flex flex-col items-center gap-4">
          <DasmanLogo size={56} />
          <Loader2 className="w-5 h-5 animate-spin text-violet-500" />
        </div>
      </div>
    );
  }

  // Mandatory Authentication & Email Verification Gate
  if (!firebaseUser || needsOnboarding || needsEmailVerification || !publicUser || !privateUser) {
    return (
      <AuthGate
        firebaseUser={firebaseUser}
        needsOnboarding={needsOnboarding}
        needsEmailVerification={needsEmailVerification}
        pendingEmail={firebaseUser?.email || undefined}
        language={language}
        theme={theme}
        onToggleLanguage={() => setLanguage((l) => (l === 'ar' ? 'en' : 'ar'))}
        onProfileCompleted={() => setProfileLoadTick((n) => n + 1)}
      />
    );
  }

  const isViewingActiveVoiceRoom =
    Boolean(voice.activeRoomId) &&
    ((activeArea === 'server' && activeChannel?.type === 'voice' && voice.activeRoomId === `srv:${activeServer?.id}:${activeChannel.id}`) ||
      (voice.activeRoomId?.startsWith('dmcall:') && activeArea === 'home' && !selectedDmId));

  const accessibilityClasses = [
    privateUser.accessibility.highContrast ? 'high-contrast-mode' : '',
    privateUser.accessibility.compactMode ? 'compact-messages' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={`h-screen w-screen flex overflow-hidden bg-[#F4F5F8] dark:bg-[#0E0F12] text-zinc-900 dark:text-zinc-100 ${accessibilityClasses}`}
      style={{ fontSize: `${privateUser.accessibility.fontScale || 100}%` }}
    >
      {/* Mobile Sidebar Backdrop */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-30 md:hidden"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      {/* 1. Server Rail (Left/Start) */}
      <nav
        className={`${
          mobileSidebarOpen ? 'flex' : 'hidden md:flex'
        } fixed md:static inset-y-0 start-0 z-40 w-[72px] shrink-0 bg-[#E3E5EA] dark:bg-[#0B0C0F] border-e border-zinc-300/60 dark:border-zinc-900 flex-col items-center py-3 gap-2 overflow-y-auto`}
      >
        <button
          type="button"
          onClick={() => {
            setActiveArea('home');
            setSelectedDmId(null);
            setMobileSidebarOpen(false);
          }}
          title={t(language, 'home')}
          className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-all ${
            activeArea === 'home' ? 'bg-violet-600 rounded-xl shadow-lg shadow-violet-900/40' : 'bg-white dark:bg-[#191A22] hover:rounded-xl hover:bg-violet-600/20'
          }`}
        >
          <DasmanLogo size={28} />
        </button>

        <div className="w-8 h-[1px] bg-zinc-400/40 dark:bg-zinc-800 my-1" />

        {myServers.map((srv) => {
          const isActive = activeArea === 'server' && selectedServerId === srv.id;
          return (
            <button
              key={srv.id}
              type="button"
              onClick={() => {
                setSelectedServerId(srv.id);
                setActiveArea('server');
                setMobileSidebarOpen(false);
              }}
              title={srv.name}
              className={`relative w-12 h-12 overflow-hidden flex items-center justify-center transition-all shrink-0 ${
                isActive ? 'rounded-xl ring-2 ring-violet-500' : 'rounded-2xl hover:rounded-xl bg-white dark:bg-[#1A1C24]'
              }`}
            >
              {srv.iconUrl ? (
                <img src={srv.iconUrl} alt={srv.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              ) : (
                <span className="font-bold text-sm text-zinc-900 dark:text-zinc-100">
                  {srv.name.slice(0, 2).toUpperCase()}
                </span>
              )}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => {
            setModalError('');
            setCreateServerModal(true);
          }}
          title={t(language, 'createServer')}
          className="w-12 h-12 rounded-2xl hover:rounded-xl bg-white dark:bg-[#191A22] hover:bg-emerald-600 text-emerald-500 hover:text-white flex items-center justify-center transition-all shrink-0"
        >
          <Plus className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => {
            setModalError('');
            setJoinServerModal(true);
          }}
          title={t(language, 'joinServer')}
          className="w-12 h-12 rounded-2xl hover:rounded-xl bg-white dark:bg-[#191A22] hover:bg-violet-600 text-violet-500 hover:text-white flex items-center justify-center transition-all shrink-0"
        >
          <Compass className="w-5 h-5" />
        </button>

        <div className="mt-auto pt-2 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => {
              setActiveArea('download');
              setMobileSidebarOpen(false);
            }}
            title={t(language, 'downloadWindows')}
            className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-all ${
              activeArea === 'download'
                ? 'bg-violet-600 text-white rounded-xl'
                : 'bg-white dark:bg-[#191A22] text-zinc-500 hover:text-violet-400 hover:rounded-xl'
            }`}
          >
            <Monitor className="w-5 h-5" />
          </button>
        </div>
      </nav>

      {/* 2. Channel / DM Sidebar + Bottom-Left User Panel */}
      <aside
        className={`${
          mobileSidebarOpen ? 'flex' : 'hidden md:flex'
        } fixed md:static inset-y-0 start-[72px] md:start-auto z-40 w-60 shrink-0 bg-[#F0F1F5] dark:bg-[#131419] border-e border-zinc-300/60 dark:border-zinc-800/80 flex-col`}
      >
        {activeArea !== 'server' || !activeServer ? (
          <>
            <div className="h-12 shrink-0 px-4 border-b border-zinc-300/60 dark:border-zinc-800/80 flex items-center justify-between">
              <span className="font-display font-extrabold text-sm tracking-wider text-zinc-900 dark:text-white">
                DASMAN
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTheme((cur) => (cur === 'dark' ? 'light' : 'dark'))}
                  className="p-1.5 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-500"
                  title={theme === 'dark' ? t(language, 'lightMode') : t(language, 'darkMode')}
                >
                  {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => setLanguage((cur) => (cur === 'ar' ? 'en' : 'ar'))}
                  className="p-1.5 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-500"
                  title={t(language, 'language')}
                >
                  <Globe className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
              <button
                type="button"
                onClick={() => {
                  setActiveArea('home');
                  setSelectedDmId(null);
                  setMobileSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  activeArea === 'home' && !selectedDmId
                    ? 'bg-zinc-200 dark:bg-[#232530] text-zinc-900 dark:text-white'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-[#1B1D26]'
                }`}
              >
                <Users className="w-4 h-4 shrink-0" />
                <span>{t(language, 'friends')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveArea('nitro');
                  setMobileSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  activeArea === 'nitro'
                    ? 'bg-gradient-to-r from-violet-600 to-purple-600 text-white'
                    : 'text-violet-600 dark:text-violet-400 hover:bg-violet-500/10'
                }`}
              >
                <Crown className="w-4 h-4 shrink-0" />
                <span>Nitro</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveArea('download');
                  setMobileSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  activeArea === 'download'
                    ? 'bg-zinc-200 dark:bg-[#232530] text-zinc-900 dark:text-white'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-[#1B1D26]'
                }`}
              >
                <Monitor className="w-4 h-4 shrink-0" />
                <span className="truncate">{t(language, 'downloadWindows')}</span>
              </button>

              <div className="pt-4 pb-1 px-2 text-[11px] font-semibold text-zinc-500 flex items-center justify-between">
                <span>{t(language, 'directMessages')}</span>
              </div>

              {dmThreads.map((dm) => {
                const isActive = activeArea === 'home' && selectedDmId === dm.id;
                const dmTitle = getDmTitle(dm);
                return (
                  <button
                    key={dm.id}
                    type="button"
                    onClick={() => {
                      setActiveArea('home');
                      setSelectedDmId(dm.id);
                      setMobileSidebarOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm transition-colors ${
                      isActive
                        ? 'bg-zinc-200 dark:bg-[#232530] text-zinc-900 dark:text-white font-medium'
                        : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-[#1B1D26]'
                    }`}
                  >
                    <Avatar src={getDmAvatar(dm)} name={dmTitle} size={28} />
                    <span className="truncate">{dmTitle}</span>
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <>
            <header className="h-12 shrink-0 px-4 border-b border-zinc-300/60 dark:border-zinc-800/80 flex items-center justify-between gap-2">
              <span className="font-bold text-sm truncate text-zinc-900 dark:text-white">{activeServer.name}</span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(activeServer.inviteCode);
                    showToast(`${t(language, 'inviteCopied')}: ${activeServer.inviteCode}`);
                  }}
                  title={t(language, 'copyInvite')}
                  className="p-1.5 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-500"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                {isServerAdminOrOwner ? (
                  <button
                    type="button"
                    onClick={() => setServerSettingsOpen(true)}
                    title={t(language, 'serverSettings')}
                    className="p-1.5 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-500"
                  >
                    <Settings className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleLeaveServer}
                    title={t(language, 'leaveServer')}
                    className="p-1.5 rounded hover:bg-rose-500/15 text-zinc-500 hover:text-rose-400"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </header>

            <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
              {isServerAdminOrOwner && (
                <div className="flex items-center gap-1 px-1">
                  <button
                    type="button"
                    onClick={() => setCreateChannelModal(true)}
                    className="flex-1 py-1.5 rounded-md bg-violet-600/15 hover:bg-violet-600 text-violet-500 hover:text-white text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{t(language, 'createChannel')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateCategoryModal(true)}
                    title={t(language, 'createCategory')}
                    className="p-1.5 rounded-md bg-zinc-200 dark:bg-[#232530] text-zinc-500 hover:text-white"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Grouped Channels */}
              {[...serverCategories, { id: '', name: language === 'ar' ? 'عام' : 'OTHER', position: 999 }].map((cat) => {
                const channelsInCat = visibleChannels.filter((c) => (c.categoryId || '') === cat.id);
                if (channelsInCat.length === 0 && cat.id === '') return null;
                return (
                  <div key={cat.id || 'uncat'} className="space-y-0.5">
                    <div className="px-2 pb-1 text-[11px] font-semibold text-zinc-500 flex items-center justify-between">
                      <span className="truncate">{cat.name}</span>
                    </div>
                    {channelsInCat.map((ch) => {
                      const active = selectedChannelId === ch.id;
                      const roomKey = `srv:${activeServer.id}:${ch.id}`;
                      const liveInVoice = voice.voiceRoomsSummary[roomKey] || [];
                      return (
                        <div key={ch.id} className="space-y-0.5">
                          <div className="group flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedChannelId(ch.id);
                                setMobileSidebarOpen(false);
                                if (ch.type === 'voice') {
                                  voice.joinVoice(roomKey);
                                }
                              }}
                              className={`flex-1 flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-sm transition-colors min-w-0 ${
                                active
                                  ? 'bg-zinc-200 dark:bg-[#232530] text-zinc-900 dark:text-white font-medium'
                                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-[#1B1D26]'
                              }`}
                            >
                              {getChannelIcon(ch.type)}
                              <span className="truncate">{ch.name}</span>
                            </button>
                            {isServerAdminOrOwner && (
                              <button
                                type="button"
                                onClick={() => deleteDoc(doc(db, `servers/${activeServer.id}/channels`, ch.id))}
                                className="hidden group-hover:block p-1 text-zinc-400 hover:text-rose-400"
                                title={t(language, 'delete')}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                          {ch.type === 'voice' && liveInVoice.length > 0 && (
                            <div className="ps-7 space-y-1 py-0.5">
                              {liveInVoice.map((vp) => (
                                <div key={vp.uid} className="flex items-center gap-2 text-xs text-zinc-400">
                                  <Avatar src={vp.avatarUrl} name={vp.displayName} size={20} speaking={vp.speaking} />
                                  <span className="truncate">{vp.displayName}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* Active Voice Connection Bar */}
        {voice.activeRoomId && (
          <div className="px-3 py-2 bg-emerald-500/10 border-t border-emerald-500/20 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-emerald-500">{t(language, 'voiceConnected')}</div>
              <div className="text-[10px] text-zinc-500 truncate">{voice.participants.length || 1} active</div>
            </div>
            <button
              type="button"
              onClick={voice.leaveVoice}
              title={t(language, 'disconnect')}
              className="p-1.5 rounded-lg bg-rose-600/20 text-rose-400 hover:bg-rose-600 hover:text-white"
            >
              <PhoneOff className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Bottom-Left User Profile Panel */}
        <div className="h-14 shrink-0 px-2.5 bg-[#E6E8ED] dark:bg-[#0E0F13] border-t border-zinc-300/60 dark:border-zinc-800/80 flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={() => setProfilePopoverUser(publicUser)}
            className="flex items-center gap-2 min-w-0 flex-1 p-1 rounded-lg hover:bg-zinc-300/50 dark:hover:bg-[#1C1E26] text-start transition-colors"
          >
            <Avatar
              src={publicUser.avatarUrl}
              name={publicUser.displayName}
              size={34}
              status={publicUser.status}
              speaking={voice.localSpeaking}
              accentColor={publicUser.accentColor || '#7C3AED'}
            />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-zinc-900 dark:text-white truncate flex items-center gap-1">
                <span className="truncate">{publicUser.displayName}</span>
                {publicUser.nitroActive && <NitroBadge size={12} />}
              </div>
              <div className="text-[10px] text-zinc-500 truncate font-mono-tabular">
                {publicUser.customStatus || `@${publicUser.username}`}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={voice.toggleMute}
              title={voice.muted ? t(language, 'unmute') : t(language, 'mute')}
              className={`p-1.5 rounded-lg transition-colors ${
                voice.muted ? 'text-rose-500 bg-rose-500/10' : 'text-zinc-500 hover:bg-zinc-300/60 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              {voice.muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={voice.toggleDeafen}
              title={voice.deafened ? t(language, 'undeafen') : t(language, 'deafen')}
              className={`p-1.5 rounded-lg transition-colors ${
                voice.deafened ? 'text-rose-500 bg-rose-500/10' : 'text-zinc-500 hover:bg-zinc-300/60 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              {voice.deafened ? <VolumeX className="w-4 h-4" /> : <Headphones className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen('account')}
              title={t(language, 'settings')}
              className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-300/60 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-white transition-colors"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* 3. Main Viewport */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Mobile Header Trigger */}
        <div className="md:hidden h-11 shrink-0 px-3 bg-white dark:bg-[#131419] border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <button type="button" onClick={() => setMobileSidebarOpen(true)} className="p-1.5 rounded-lg hover:bg-zinc-200 dark:hover:bg-zinc-800">
            <Menu className="w-5 h-5" />
          </button>
          <span className="font-display font-bold text-sm tracking-wider">DASMAN</span>
          <button type="button" onClick={() => setActiveArea('nitro')} className="text-violet-400">
            <Crown className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 flex min-h-0 overflow-hidden">
          {isViewingActiveVoiceRoom ? (
            <VoiceRoomView
              roomTitle={activeChannel?.name || 'DASMAN Voice Call'}
              currentUser={publicUser}
              participants={voice.participants}
              remoteStreams={voice.remoteStreams}
              localVideoStream={voice.localVideoStream}
              localScreenStream={voice.localScreenStream}
              muted={voice.muted}
              deafened={voice.deafened}
              cameraOn={voice.cameraOn}
              screenSharing={voice.screenSharing}
              localSpeaking={voice.localSpeaking}
              peerVolumes={voice.peerVolumes}
              language={language}
              voiceError={voice.voiceError}
              onToggleMute={voice.toggleMute}
              onToggleDeafen={voice.toggleDeafen}
              onToggleCamera={voice.toggleCamera}
              onToggleScreenShare={voice.toggleScreenShare}
              onLeave={voice.leaveVoice}
              onSetUserVolume={voice.setUserVolume}
            />
          ) : activeArea === 'nitro' ? (
            <NitroView
              currentUser={publicUser}
              language={language}
              onUserUpdated={(patch) => setPublicUser((prev) => (prev ? { ...prev, ...patch } : prev))}
            />
          ) : activeArea === 'download' ? (
            <DownloadWindowsView language={language} />
          ) : activeArea === 'server' && activeServer && activeChannel ? (
            <>
              <ChatView
                mode="server"
                serverId={activeServer.id}
                channel={activeChannel}
                currentUser={publicUser}
                usersMap={usersMap}
                roles={serverRoles}
                isAdminOrOwner={isServerAdminOrOwner}
                canPost={canPostInActiveChannel}
                language={language}
                typingUsers={voice.typingMap[`srv:${activeServer.id}:${activeChannel.id}`] || {}}
                onEmitTyping={voice.emitTyping}
                onToggleMembers={() => setShowMembers((v) => !v)}
                showMembersToggle
                onOpenUserProfile={(u) => setProfilePopoverUser(u)}
              />

              {/* 4. Server Members List */}
              {showMembers && (
                <aside className="hidden lg:flex w-60 shrink-0 flex-col bg-[#F0F1F5] dark:bg-[#131419] border-s border-zinc-200 dark:border-zinc-800/80 p-3 overflow-y-auto space-y-2">
                  <div className="px-2 text-[11px] font-semibold text-zinc-500">
                    {t(language, 'members')} — {serverMembers.length}
                  </div>
                  {serverMembers.map((m) => {
                    const u = usersMap[m.uid];
                    if (!u) return null;
                    const eff =
                      voice.presenceMap[m.uid] === 'online' ||
                      voice.presenceMap[m.uid] === 'idle' ||
                      voice.presenceMap[m.uid] === 'dnd'
                        ? (voice.presenceMap[m.uid] as 'online' | 'idle' | 'dnd')
                        : 'offline';
                    const topRole = serverRoles.find((r) => m.roleIds.includes(r.id));
                    return (
                      <button
                        key={m.uid}
                        type="button"
                        onClick={() => setProfilePopoverUser(u)}
                        className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-zinc-200/60 dark:hover:bg-[#1D1F28] text-start transition-colors"
                      >
                        <Avatar src={u.avatarUrl} name={u.displayName} size={32} status={eff} />
                        <div className="min-w-0">
                          <div
                            className="text-xs font-semibold truncate flex items-center gap-1"
                            style={{ color: topRole?.color }}
                          >
                            <span className="truncate">{m.nickname || u.displayName}</span>
                            {u.nitroActive && <NitroBadge size={11} />}
                            {m.isOwner && <Shield className="w-3 h-3 text-amber-400 shrink-0" />}
                          </div>
                          {topRole && (
                            <div className="text-[10px] text-zinc-500 truncate">{topRole.name}</div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </aside>
              )}
            </>
          ) : activeArea === 'home' && activeDm ? (
            <ChatView
              mode="dm"
              dmThreadId={activeDm.id}
              dmTitle={getDmTitle(activeDm)}
              currentUser={publicUser}
              usersMap={usersMap}
              language={language}
              typingUsers={voice.typingMap[`dm:${activeDm.id}`] || {}}
              onEmitTyping={voice.emitTyping}
              onNotifyDm={(preview) => {
                activeDm.participantIds
                  .filter((id) => id !== publicUser.uid)
                  .forEach((targetId) => voice.notifyMessage(targetId, activeDm.id, preview));
              }}
              onStartDmCall={() => {
                const other = activeDm.participantIds.find((id) => id !== publicUser.uid);
                if (other) handleCallFriend(other);
              }}
              onOpenUserProfile={(u) => setProfilePopoverUser(u)}
            />
          ) : (
            <FriendsView
              currentUser={publicUser}
              usersMap={usersMap}
              friendRequests={friendRequests}
              blockedUids={blockedUids}
              presenceMap={voice.presenceMap}
              language={language}
              onOpenDm={handleOpenOrCreateDm}
              onCallFriend={handleCallFriend}
              onCreateGroup={handleCreateGroupDm}
            />
          )}
        </div>
      </div>

      {/* Incoming Call Modal */}
      {voice.incomingCall && (
        <div className="fixed bottom-5 end-5 z-50 w-72 rounded-2xl bg-[#14151B] border border-violet-500/60 shadow-2xl p-5 space-y-4 animate-panel-in">
          <div className="flex items-center gap-3">
            <Avatar src={voice.incomingCall.fromAvatar} name={voice.incomingCall.fromName} size={44} speaking />
            <div className="min-w-0">
              <div className="font-bold text-sm text-white truncate">{voice.incomingCall.fromName}</div>
              <div className="text-xs text-emerald-400">{language === 'ar' ? 'يتصل بك صوتيًا...' : 'Incoming voice call...'}</div>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={async () => {
                const rId = voice.incomingCall!.roomId;
                voice.setIncomingCall(null);
                setActiveArea('home');
                setSelectedDmId(null);
                await voice.joinVoice(rId);
              }}
              className="flex-1 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-1"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>{t(language, 'accept')}</span>
            </button>
            <button
              type="button"
              onClick={() => voice.setIncomingCall(null)}
              className="flex-1 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center justify-center gap-1"
            >
              <PhoneOff className="w-3.5 h-3.5" />
              <span>{t(language, 'decline')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Toast Notice */}
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-zinc-900 border border-violet-500/50 text-white text-xs font-medium shadow-xl">
          {toast}
        </div>
      )}

      {/* Modals */}
      {settingsOpen && (
        <SettingsModal
          initialTab={settingsOpen}
          currentUser={publicUser}
          privateUser={privateUser}
          language={language}
          theme={theme}
          onClose={() => setSettingsOpen(null)}
          onChangeLanguage={setLanguage}
          onChangeTheme={setTheme}
          onPublicUpdated={(patch) => setPublicUser((prev) => (prev ? { ...prev, ...patch } : prev))}
          onPrivateUpdated={(patch) => setPrivateUser((prev) => (prev ? { ...prev, ...patch } : prev))}
          onJumpToNitro={() => setActiveArea('nitro')}
        />
      )}

      {serverSettingsOpen && activeServer && (
        <ServerSettingsModal
          server={activeServer}
          currentUser={publicUser}
          members={serverMembers}
          roles={serverRoles}
          usersMap={usersMap}
          language={language}
          onClose={() => setServerSettingsOpen(false)}
          onServerDeleted={() => {
            setSelectedServerId(null);
            setActiveArea('home');
          }}
        />
      )}

      {profilePopoverUser && (
        <ProfilePopover
          user={profilePopoverUser}
          isSelf={profilePopoverUser.uid === publicUser.uid}
          language={language}
          onClose={() => setProfilePopoverUser(null)}
          onChangeStatus={handleStatusChange}
          onOpenEditProfile={() => setSettingsOpen('profiles')}
        />
      )}

      {/* Create Server Modal */}
      {createServerModal && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateServer} className="w-full max-w-md bg-white dark:bg-[#181920] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold">{t(language, 'createServer')}</h3>
              <button type="button" onClick={() => setCreateServerModal(false)}><X className="w-4 h-4" /></button>
            </div>
            {modalError && <p className="text-xs text-rose-400">{modalError}</p>}
            <input
              required
              value={newServerName}
              onChange={(e) => setNewServerName(e.target.value)}
              placeholder={t(language, 'serverName')}
              className="w-full px-3 py-2.5 rounded-lg bg-zinc-100 dark:bg-[#111218] border border-zinc-300 dark:border-zinc-700 text-sm"
            />
            <input
              dir="ltr"
              value={newServerIcon}
              onChange={(e) => setNewServerIcon(e.target.value)}
              placeholder={language === 'ar' ? 'رابط صورة السيرفر (اختياري)' : 'Server Icon URL (optional)'}
              className="w-full px-3 py-2.5 rounded-lg bg-zinc-100 dark:bg-[#111218] border border-zinc-300 dark:border-zinc-700 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreateServerModal(false)} className="px-4 py-2 text-xs text-zinc-500">{t(language, 'cancel')}</button>
              <button type="submit" className="px-5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold">{t(language, 'createServer')}</button>
            </div>
          </form>
        </div>
      )}

      {/* Join Server Modal */}
      {joinServerModal && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleJoinServer} className="w-full max-w-md bg-white dark:bg-[#181920] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold">{t(language, 'joinServer')}</h3>
              <button type="button" onClick={() => setJoinServerModal(false)}><X className="w-4 h-4" /></button>
            </div>
            {modalError && <p className="text-xs text-rose-400">{modalError}</p>}
            <input
              required
              dir="ltr"
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value)}
              placeholder="AB12CD34"
              className="w-full px-3 py-2.5 rounded-lg bg-zinc-100 dark:bg-[#111218] border border-zinc-300 dark:border-zinc-700 text-sm font-mono-tabular"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setJoinServerModal(false)} className="px-4 py-2 text-xs text-zinc-500">{t(language, 'cancel')}</button>
              <button type="submit" className="px-5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold">{t(language, 'joinServer')}</button>
            </div>
          </form>
        </div>
      )}

      {/* Create Channel Modal */}
      {createChannelModal && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateChannel} className="w-full max-w-md bg-white dark:bg-[#181920] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold">{t(language, 'createChannel')}</h3>
              <button type="button" onClick={() => setCreateChannelModal(false)}><X className="w-4 h-4" /></button>
            </div>
            <input
              required
              value={newChannelName}
              onChange={(e) => setNewChannelName(e.target.value)}
              placeholder={t(language, 'channelName')}
              className="w-full px-3 py-2.5 rounded-lg bg-zinc-100 dark:bg-[#111218] border border-zinc-300 dark:border-zinc-700 text-sm"
            />
            <select
              value={newChannelType}
              onChange={(e) => setNewChannelType(e.target.value as ChannelType)}
              className="w-full px-3 py-2.5 rounded-lg bg-zinc-100 dark:bg-[#111218] border border-zinc-300 dark:border-zinc-700 text-sm"
            >
              <option value="text">{t(language, 'textChannel')}</option>
              <option value="voice">{t(language, 'voiceChannel')}</option>
              <option value="announcement">{t(language, 'announcementChannel')}</option>
              <option value="private">{t(language, 'privateChannel')}</option>
              <option value="staff">{t(language, 'staffChannel')}</option>
              <option value="role">{t(language, 'roleChannel')}</option>
            </select>
            <select
              value={newChannelCategoryId}
              onChange={(e) => setNewChannelCategoryId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-zinc-100 dark:bg-[#111218] border border-zinc-300 dark:border-zinc-700 text-sm"
            >
              <option value="">{language === 'ar' ? 'بدون تصنيف' : 'No Category'}</option>
              {serverCategories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreateChannelModal(false)} className="px-4 py-2 text-xs text-zinc-500">{t(language, 'cancel')}</button>
              <button type="submit" className="px-5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold">{t(language, 'createChannel')}</button>
            </div>
          </form>
        </div>
      )}

      {/* Create Category Modal */}
      {createCategoryModal && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateCategory} className="w-full max-w-md bg-white dark:bg-[#181920] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold">{t(language, 'createCategory')}</h3>
              <button type="button" onClick={() => setCreateCategoryModal(false)}><X className="w-4 h-4" /></button>
            </div>
            <input
              required
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder={t(language, 'createCategory')}
              className="w-full px-3 py-2.5 rounded-lg bg-zinc-100 dark:bg-[#111218] border border-zinc-300 dark:border-zinc-700 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreateCategoryModal(false)} className="px-4 py-2 text-xs text-zinc-500">{t(language, 'cancel')}</button>
              <button type="submit" className="px-5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold">{t(language, 'createCategory')}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <DasmanApp />
    </ErrorBoundary>
  );
}
