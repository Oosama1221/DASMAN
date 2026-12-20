import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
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
  Pencil,
  Video,
  MonitorUp,
  WifiOff,
  MessageSquare,
  Ban,
  Flag,
  UserX,
  GripVertical,
  Signal,
} from 'lucide-react';
import { auth, db, generateId, generateInviteCode, testConnection } from './lib/firebase';
import { apiUrl } from './lib/api';
import {
  ChannelCategory,
  ChannelDoc,
  ChannelType,
  DEFAULT_EVERYONE_PERMISSIONS,
  DEFAULT_PRIVATE_PREFS,
  DmThreadDoc,
  FULL_ADMIN_PERMISSIONS,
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
import {
  canManageTargetMember,
  computeMemberPermissions,
  hasPermission,
  writeServerAuditLog,
} from './lib/permissions';
import { DasmanLogo, NitroBadge } from './components/DasmanLogo';
import { Avatar } from './components/Avatar';
import { AuthGate } from './components/AuthGate';
import { ChatView } from './components/ChatView';
import { VoiceRoomView } from './components/VoiceRoomView';
import { FriendsView } from './components/FriendsView';
import { NitroView } from './components/NitroView';
import { DownloadWindowsView } from './components/DownloadWindowsView';
import { SettingsModal, SettingsTab } from './components/SettingsModal';
import { ServerSettingsModal, SettingsTabKey } from './components/ServerSettingsModal';
import { ProfilePopover } from './components/ProfilePopover';
import { ContextMenu, ContextMenuItem } from './components/ContextMenu';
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
  const [serverSettingsTab, setServerSettingsTab] = useState<SettingsTabKey | undefined>(undefined);
  const [profilePopoverUser, setProfilePopoverUser] = useState<PublicUser | null>(null);
  const [createServerModal, setCreateServerModal] = useState(false);
  const [joinServerModal, setJoinServerModal] = useState(false);
  const [createChannelModal, setCreateChannelModal] = useState(false);
  const [createCategoryModal, setCreateCategoryModal] = useState(false);
  const [editingChannel, setEditingChannel] = useState<ChannelDoc | null>(null);
  const [editingCategory, setEditingCategory] = useState<ChannelCategory | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Modal Form States
  const [newServerName, setNewServerName] = useState('');
  const [newServerIcon, setNewServerIcon] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelType, setNewChannelType] = useState<ChannelType>('text');
  const [newChannelCategoryId, setNewChannelCategoryId] = useState('');
  const [newChannelTopic, setNewChannelTopic] = useState('');
  const [newChannelPrivate, setNewChannelPrivate] = useState(false);
  const [newChannelAllowedRoles, setNewChannelAllowedRoles] = useState<string[]>([]);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [dragChannelId, setDragChannelId] = useState<string | null>(null);
  const [dragOverChannelId, setDragOverChannelId] = useState<string | null>(null);
  const [dragOverCategoryId, setDragOverCategoryId] = useState<string | null>(null);
  const [modalBusy, setModalBusy] = useState(false);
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
    soundEnabled: privateUser?.notifications.soundEnabled ?? true,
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

    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(150)),
      (snap) => {
        const map: Record<string, PublicUser> = {};
        snap.docs.forEach((d) => {
          map[d.id] = d.data() as PublicUser;
        });
        setUsersMap(map);
      },
      (err) => console.warn('Users listener error:', err.message)
    );

    const unsubServers = onSnapshot(
      query(collection(db, 'servers'), limit(50)),
      async (snap) => {
        const allServers: ServerDoc[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ServerDoc, 'id'>),
        }));
        setServers(allServers);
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
      },
      (err) => console.warn('Servers listener error:', err.message)
    );

    const unsubFriends = onSnapshot(
      query(collection(db, 'friend_requests'), where('participants', 'array-contains', uid), limit(100)),
      (snap) => {
        setFriendRequests(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FriendRequestDoc, 'id'>) }))
        );
      },
      (err) => console.warn('Friends listener error:', err.message)
    );

    const unsubDms = onSnapshot(
      query(collection(db, 'dm_threads'), where('participantIds', 'array-contains', uid), limit(50)),
      (snap) => {
        setDmThreads(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DmThreadDoc, 'id'>) })));
      },
      (err) => console.warn('DMs listener error:', err.message)
    );

    const unsubBlocks = onSnapshot(
      query(collection(db, 'blocks'), where('blockerId', '==', uid), limit(100)),
      (snap) => {
        setBlockedUids(snap.docs.map((d) => String(d.data()?.blockedUid || '')).filter(Boolean));
      },
      (err) => console.warn('Blocks listener error:', err.message)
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
    const u1 = onSnapshot(
      collection(db, `servers/${sid}/members`),
      (snap) => {
        setServerMembers(snap.docs.map((d) => ({ ...(d.data() as ServerMember), uid: d.id })));
      },
      (err) => console.warn('Members listener error:', err.message)
    );
    const u2 = onSnapshot(
      collection(db, `servers/${sid}/roles`),
      (snap) => {
        setServerRoles(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<ServerRole, 'id'>) }))
            .sort((a, b) => b.position - a.position)
        );
      },
      (err) => console.warn('Roles listener error:', err.message)
    );
    const u3 = onSnapshot(
      collection(db, `servers/${sid}/categories`),
      (snap) => {
        setServerCategories(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<ChannelCategory, 'id'>) }))
            .sort((a, b) => a.position - b.position)
        );
      },
      (err) => console.warn('Categories listener error:', err.message)
    );
    const u4 = onSnapshot(
      collection(db, `servers/${sid}/channels`),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ChannelDoc, 'id'>) }))
          .sort((a, b) => a.position - b.position);
        setServerChannels(list);
        setSelectedChannelId((cur) => (cur && list.some((c) => c.id === cur) ? cur : list[0]?.id || null));
      },
      (err) => {
        console.warn('Channels listener error:', err.message);
        showToast(err.message);
      }
    );
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, [activeServer?.id, publicUser?.uid, showToast]);

  const activeChannel = useMemo(
    () => serverChannels.find((c) => c.id === selectedChannelId) || null,
    [serverChannels, selectedChannelId]
  );

  const myMemberRecord = useMemo(
    () => serverMembers.find((m) => m.uid === publicUser?.uid) || null,
    [serverMembers, publicUser?.uid]
  );

  const myStats = useMemo(
    () => computeMemberPermissions(myMemberRecord, activeServer, serverRoles),
    [myMemberRecord, activeServer, serverRoles]
  );

  const isServerAdminOrOwner = myStats.isOwner || myStats.isAdmin;
  const canManageServer = hasPermission(myStats.perms, 'manageServer');
  const canManageRoles = hasPermission(myStats.perms, 'manageRoles');
  const canManageChannels = hasPermission(myStats.perms, 'manageChannels');
  const canManageMessages = hasPermission(myStats.perms, 'manageMessages');
  const canKickMembers = hasPermission(myStats.perms, 'kickMembers');
  const canBanMembers = hasPermission(myStats.perms, 'banMembers');
  const canCreateInvites = hasPermission(myStats.perms, 'createInvites');
  const canConnectVoice = hasPermission(myStats.perms, 'connectVoice');
  const canStream = hasPermission(myStats.perms, 'stream');
  const canMuteMembers = hasPermission(myStats.perms, 'muteMembers');
  const canOpenServerSettings =
    myStats.isOwner || canManageServer || canManageRoles || canBanMembers || canCreateInvites || canKickMembers;

  // Map member UID -> highest role color for ChatView & Members list
  const memberRoleColorMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const m of serverMembers) {
      const top = serverRoles.find((r) => (m.roleIds || []).includes(r.id));
      if (top?.color) map[m.uid] = top.color;
    }
    return map;
  }, [serverMembers, serverRoles]);

  // Filter channels according to type, isPrivate & role permissions
  const visibleChannels = useMemo(() => {
    return serverChannels.filter((ch) => {
      if (isServerAdminOrOwner || canManageChannels) return true;
      if (!hasPermission(myStats.perms, 'viewChannels')) return false;
      if (ch.type === 'staff') return false;
      if (ch.type === 'private' || ch.isPrivate || (ch.type === 'role' && ch.allowedRoleIds.length > 0)) {
        if (!ch.allowedRoleIds || ch.allowedRoleIds.length === 0) return false;
        return ch.allowedRoleIds.some((rid) => myMemberRecord?.roleIds.includes(rid));
      }
      return true;
    });
  }, [serverChannels, isServerAdminOrOwner, canManageChannels, myStats.perms, myMemberRecord]);

  const canPostInActiveChannel = useMemo(() => {
    if (!activeChannel) return true;
    if (activeChannel.type === 'announcement') return isServerAdminOrOwner || canManageMessages;
    return hasPermission(myStats.perms, 'sendMessages');
  }, [activeChannel, isServerAdminOrOwner, canManageMessages, myStats.perms]);

  const activeDm = useMemo(
    () => dmThreads.find((d) => d.id === selectedDmId) || null,
    [dmThreads, selectedDmId]
  );

  // Group server members like Discord (Hoisted Roles -> Online -> Offline)
  const groupedMembers = useMemo(() => {
    const getEff = (uid: string): 'online' | 'idle' | 'dnd' | 'offline' => {
      const p = voice.presenceMap[uid];
      if (p === 'online' || p === 'idle' || p === 'dnd') return p;
      return 'offline';
    };

    const groups: Array<{ id: string; label: string; color?: string; members: ServerMember[] }> = [];
    const hoistedRoles = serverRoles.filter((r) => r.hoist);
    const assignedOnline = new Set<string>();
    const offline: ServerMember[] = [];
    const unhoistedOnline: ServerMember[] = [];

    const sortedAll = [...serverMembers].sort((a, b) => {
      const na = (a.nickname || usersMap[a.uid]?.displayName || a.uid).toLowerCase();
      const nb = (b.nickname || usersMap[b.uid]?.displayName || b.uid).toLowerCase();
      return na.localeCompare(nb);
    });

    for (const r of hoistedRoles) {
      const list = sortedAll.filter(
        (m) => getEff(m.uid) !== 'offline' && !assignedOnline.has(m.uid) && (m.roleIds || []).includes(r.id)
      );
      if (list.length > 0) {
        list.forEach((m) => assignedOnline.add(m.uid));
        groups.push({ id: `role_${r.id}`, label: r.name.toUpperCase(), color: r.color, members: list });
      }
    }

    for (const m of sortedAll) {
      if (getEff(m.uid) === 'offline') {
        offline.push(m);
      } else if (!assignedOnline.has(m.uid)) {
        unhoistedOnline.push(m);
      }
    }

    if (unhoistedOnline.length > 0) {
      groups.push({
        id: 'online',
        label: language === 'ar' ? 'متصلون' : 'ONLINE',
        members: unhoistedOnline,
      });
    }
    if (offline.length > 0) {
      groups.push({
        id: 'offline',
        label: language === 'ar' ? 'غير متصلين' : 'OFFLINE',
        members: offline,
      });
    }
    return groups;
  }, [serverMembers, serverRoles, voice.presenceMap, usersMap, language]);

  // Actions: Create Server, Join Server, Create Category, Create Channel
  const handleCreateServer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicUser || !newServerName.trim()) return;
    setModalError('');
    setModalBusy(true);
    try {
      const serverId = generateId(16);
      const inviteCode = generateInviteCode(8);
      await setDoc(doc(db, 'servers', serverId), {
        name: newServerName.trim().slice(0, 80),
        description: '',
        iconUrl: newServerIcon.trim().slice(0, 1000),
        ownerId: publicUser.uid,
        inviteCode,
        defaultPermissions: DEFAULT_EVERYONE_PERMISSIONS,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, `servers/${serverId}/members`, publicUser.uid), {
        uid: publicUser.uid,
        nickname: '',
        roleIds: [],
        isOwner: true,
        isAdmin: true,
        highestRolePos: 9999,
        perms: FULL_ADMIN_PERMISSIONS,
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
        isPrivate: false,
        createdAt: serverTimestamp(),
      });
      await setDoc(doc(db, `servers/${serverId}/channels`, generateId(10)), {
        name: 'announcements',
        type: 'announcement',
        categoryId: catText,
        position: 1,
        topic: '',
        allowedRoleIds: [],
        isPrivate: false,
        createdAt: serverTimestamp(),
      });
      await setDoc(doc(db, `servers/${serverId}/channels`, generateId(10)), {
        name: 'General Voice',
        type: 'voice',
        categoryId: catVoice,
        position: 0,
        topic: '',
        allowedRoleIds: [],
        isPrivate: false,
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
    } finally {
      setModalBusy(false);
    }
  };

  const handleJoinServer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicUser) return;
    setModalError('');
    const raw = joinCodeInput.trim();
    const extractedCode = raw.split('/').pop()?.trim().toUpperCase() || '';
    if (!extractedCode) return;

    setModalBusy(true);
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
        highestRolePos: 0,
        perms: DEFAULT_EVERYONE_PERMISSIONS,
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
    } finally {
      setModalBusy(false);
    }
  };

  const handleLeaveServer = async (srvId?: string) => {
    const targetSrvId = srvId || activeServer?.id;
    const srv = servers.find((s) => s.id === targetSrvId);
    if (!srv || !publicUser || srv.ownerId === publicUser.uid) return;
    try {
      await deleteDoc(doc(db, `servers/${srv.id}/members`, publicUser.uid));
      setMemberServerIds((prev) => prev.filter((id) => id !== srv.id));
      if (selectedServerId === srv.id) {
        setSelectedServerId(null);
        setActiveArea('home');
      }
      showToast(language === 'ar' ? 'غادرت السيرفر.' : 'Left server.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to leave server.');
    }
  };

  const openCreateChannelModal = (categoryId = '') => {
    setModalError('');
    setNewChannelName('');
    setNewChannelType('text');
    setNewChannelCategoryId(categoryId);
    setNewChannelTopic('');
    setNewChannelPrivate(false);
    setNewChannelAllowedRoles([]);
    setCreateChannelModal(true);
  };

  const openEditChannelModal = (ch: ChannelDoc) => {
    setModalError('');
    setEditingChannel(ch);
    setNewChannelName(ch.name);
    setNewChannelType(ch.type);
    setNewChannelCategoryId(ch.categoryId || '');
    setNewChannelTopic(ch.topic || '');
    setNewChannelPrivate(Boolean(ch.isPrivate));
    setNewChannelAllowedRoles(ch.allowedRoleIds || []);
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeServer || !publicUser) return;
    if (!canManageChannels) {
      setModalError(t(language, 'noPermission'));
      return;
    }
    const cleaned = newChannelName.trim();
    if (!cleaned) {
      setModalError(language === 'ar' ? 'أدخل اسم الروم.' : 'Enter a channel name.');
      return;
    }
    setModalError('');
    setModalBusy(true);
    try {
      const chId = generateId(12);
      const formattedName =
        newChannelType === 'voice'
          ? cleaned.slice(0, 64)
          : cleaned.toLowerCase().replace(/\s+/g, '-').slice(0, 64);
      await setDoc(doc(db, `servers/${activeServer.id}/channels`, chId), {
        name: formattedName,
        type: newChannelType,
        categoryId: newChannelCategoryId || '',
        position: serverChannels.length,
        topic: newChannelTopic.trim().slice(0, 300),
        allowedRoleIds: newChannelAllowedRoles.slice(0, 20),
        isPrivate: newChannelPrivate || newChannelType === 'private',
        createdAt: serverTimestamp(),
      });
      await writeServerAuditLog({
        serverId: activeServer.id,
        actorId: publicUser.uid,
        actorName: publicUser.displayName,
        action: language === 'ar' ? 'إنشاء روم' : 'Created channel',
        targetType: 'channel',
        targetName: formattedName,
      });
      setSelectedChannelId(chId);
      setNewChannelName('');
      setNewChannelTopic('');
      setNewChannelAllowedRoles([]);
      setNewChannelPrivate(false);
      setCreateChannelModal(false);
      showToast(language === 'ar' ? `تم إنشاء الروم "${formattedName}"` : `Created #${formattedName}`);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Failed to create channel.');
    } finally {
      setModalBusy(false);
    }
  };

  const handleSaveEditChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeServer || !publicUser || !editingChannel) return;
    if (!canManageChannels) {
      setModalError(t(language, 'noPermission'));
      return;
    }
    const cleaned = newChannelName.trim();
    if (!cleaned) return;
    setModalError('');
    setModalBusy(true);
    try {
      const formattedName =
        newChannelType === 'voice'
          ? cleaned.slice(0, 64)
          : cleaned.toLowerCase().replace(/\s+/g, '-').slice(0, 64);
      await updateDoc(doc(db, `servers/${activeServer.id}/channels`, editingChannel.id), {
        name: formattedName,
        type: newChannelType,
        categoryId: newChannelCategoryId || '',
        topic: newChannelTopic.trim().slice(0, 300),
        allowedRoleIds: newChannelAllowedRoles.slice(0, 20),
        isPrivate: newChannelPrivate || newChannelType === 'private',
      });
      await writeServerAuditLog({
        serverId: activeServer.id,
        actorId: publicUser.uid,
        actorName: publicUser.displayName,
        action: language === 'ar' ? 'تعديل روم' : 'Edited channel',
        targetType: 'channel',
        targetName: formattedName,
      });
      setEditingChannel(null);
      showToast(language === 'ar' ? 'تم حفظ تعديلات الروم.' : 'Channel updated.');
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Failed to update channel.');
    } finally {
      setModalBusy(false);
    }
  };

  const handleDeleteChannel = async (ch: ChannelDoc) => {
    if (!activeServer || !publicUser || !canManageChannels) return;
    try {
      await deleteDoc(doc(db, `servers/${activeServer.id}/channels`, ch.id));
      await writeServerAuditLog({
        serverId: activeServer.id,
        actorId: publicUser.uid,
        actorName: publicUser.displayName,
        action: language === 'ar' ? 'حذف روم' : 'Deleted channel',
        targetType: 'channel',
        targetName: ch.name,
      });
      showToast(language === 'ar' ? 'تم حذف الروم.' : 'Channel deleted.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete channel.');
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeServer || !publicUser || !newCategoryName.trim()) return;
    if (!canManageChannels) {
      setModalError(t(language, 'noPermission'));
      return;
    }
    setModalError('');
    setModalBusy(true);
    try {
      const catName = newCategoryName.trim().slice(0, 60);
      await setDoc(doc(db, `servers/${activeServer.id}/categories`, generateId(10)), {
        name: catName,
        position: serverCategories.length,
      });
      await writeServerAuditLog({
        serverId: activeServer.id,
        actorId: publicUser.uid,
        actorName: publicUser.displayName,
        action: language === 'ar' ? 'إنشاء تصنيف' : 'Created category',
        targetType: 'category',
        targetName: catName,
      });
      setNewCategoryName('');
      setCreateCategoryModal(false);
      showToast(language === 'ar' ? 'تم إنشاء التصنيف.' : 'Category created.');
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Failed to create category.');
    } finally {
      setModalBusy(false);
    }
  };

  const handleSaveEditCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeServer || !publicUser || !editingCategory || !newCategoryName.trim()) return;
    setModalError('');
    setModalBusy(true);
    try {
      const catName = newCategoryName.trim().slice(0, 60);
      await updateDoc(doc(db, `servers/${activeServer.id}/categories`, editingCategory.id), {
        name: catName,
      });
      setEditingCategory(null);
      setNewCategoryName('');
      showToast(language === 'ar' ? 'تم تحديث اسم التصنيف.' : 'Category renamed.');
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Failed to update category.');
    } finally {
      setModalBusy(false);
    }
  };

  const handleDeleteCategory = async (cat: ChannelCategory) => {
    if (!activeServer || !publicUser || !canManageChannels || !cat.id) return;
    try {
      const batch = writeBatch(db);
      for (const ch of serverChannels) {
        if (ch.categoryId === cat.id) {
          batch.update(doc(db, `servers/${activeServer.id}/channels`, ch.id), { categoryId: '' });
        }
      }
      batch.delete(doc(db, `servers/${activeServer.id}/categories`, cat.id));
      await batch.commit();
      showToast(language === 'ar' ? 'تم حذف التصنيف.' : 'Category deleted.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete category.');
    }
  };

  const handleDropChannel = async (targetCategoryId: string, beforeChannelId?: string) => {
    if (!activeServer || !dragChannelId || !canManageChannels) return;
    const dragged = serverChannels.find((c) => c.id === dragChannelId);
    setDragChannelId(null);
    setDragOverChannelId(null);
    setDragOverCategoryId(null);
    if (!dragged || dragged.id === beforeChannelId) return;

    const rest = serverChannels.filter((c) => c.id !== dragged.id);
    const updatedDragged = { ...dragged, categoryId: targetCategoryId };
    let insertIdx = rest.length;
    if (beforeChannelId) {
      const found = rest.findIndex((c) => c.id === beforeChannelId);
      if (found >= 0) insertIdx = found;
    } else {
      const lastInCat = rest
        .map((c, idx) => ((c.categoryId || '') === targetCategoryId ? idx : -1))
        .filter((idx) => idx >= 0)
        .pop();
      if (lastInCat !== undefined) insertIdx = lastInCat + 1;
    }
    const nextOrder = [...rest.slice(0, insertIdx), updatedDragged, ...rest.slice(insertIdx)];
    try {
      const batch = writeBatch(db);
      nextOrder.forEach((ch, idx) => {
        if (ch.position !== idx || ch.id === dragged.id) {
          batch.update(doc(db, `servers/${activeServer.id}/channels`, ch.id), {
            position: idx,
            categoryId: ch.categoryId || '',
          });
        }
      });
      await batch.commit();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not reorder channels.');
    }
  };

  const handleMemberModeration = async (action: 'kick' | 'ban' | 'block' | 'report', m: ServerMember) => {
    if (!activeServer || !publicUser) return;
    const targetUser = usersMap[m.uid];
    try {
      if (action === 'kick') {
        await deleteDoc(doc(db, `servers/${activeServer.id}/members`, m.uid));
        await writeServerAuditLog({
          serverId: activeServer.id,
          actorId: publicUser.uid,
          actorName: publicUser.displayName,
          action: language === 'ar' ? 'طرد عضو' : 'Kicked member',
          targetType: 'member',
          targetName: targetUser?.displayName || m.uid,
        });
        showToast(language === 'ar' ? 'تم طرد العضو.' : 'Member kicked.');
      } else if (action === 'ban') {
        await setDoc(doc(db, `servers/${activeServer.id}/bans`, m.uid), {
          blockerId: publicUser.uid,
          blockedUid: m.uid,
          createdAt: serverTimestamp(),
        });
        await deleteDoc(doc(db, `servers/${activeServer.id}/members`, m.uid));
        await writeServerAuditLog({
          serverId: activeServer.id,
          actorId: publicUser.uid,
          actorName: publicUser.displayName,
          action: language === 'ar' ? 'حظر عضو' : 'Banned member',
          targetType: 'ban',
          targetName: targetUser?.displayName || m.uid,
        });
        showToast(language === 'ar' ? 'تم حظر العضو.' : 'Member banned.');
      } else if (action === 'block') {
        await setDoc(doc(db, 'blocks', `${publicUser.uid}_${m.uid}`), {
          blockerId: publicUser.uid,
          blockedUid: m.uid,
          createdAt: serverTimestamp(),
        });
        showToast(language === 'ar' ? 'تم حظر المستخدم.' : 'User blocked.');
      } else if (action === 'report') {
        await addDoc(collection(db, 'reports'), {
          reporterId: publicUser.uid,
          targetType: 'user',
          targetId: `${m.uid}_${generateId(6)}`.slice(0, 128),
          reason: `Reported from server ${activeServer.name}`,
          createdAt: serverTimestamp(),
        });
        showToast(language === 'ar' ? 'تم إرسال البلاغ.' : 'Report submitted.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed.');
    }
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
    setActiveArea('home');
    setSelectedDmId(null);
    voice.setCallStatus({
      type: 'calling',
      targetName: usersMap[targetUid]?.displayName || 'Friend',
    });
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

  const activeVoiceLabel = useMemo(() => {
    if (!voice.activeRoomId) return '';
    if (voice.activeRoomId.startsWith('srv:')) {
      const [, srvId, chId] = voice.activeRoomId.split(':');
      const srv = servers.find((s) => s.id === srvId);
      const ch = serverChannels.find((c) => c.id === chId);
      if (ch && srv) return `${ch.name} / ${srv.name}`;
      if (srv) return srv.name;
    }
    return language === 'ar' ? 'مكالمة خاصة' : 'Direct Call';
  }, [voice.activeRoomId, servers, serverChannels, language]);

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

  const isRtl = language === 'ar';

  return (
    <div
      dir="ltr"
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

      {/* 1. Server Rail (ALWAYS Far Left like Discord!) */}
      <nav
        className={`${
          mobileSidebarOpen ? 'flex' : 'hidden md:flex'
        } fixed md:static inset-y-0 left-0 z-40 w-[72px] shrink-0 bg-[#E3E5EA] dark:bg-[#0B0C0F] border-r border-zinc-300/60 dark:border-zinc-900 flex-col items-center py-3 gap-2 overflow-y-auto`}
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
              onContextMenu={(e) => {
                e.preventDefault();
                const items: ContextMenuItem[] = [
                  {
                    label: t(language, 'copyInvite'),
                    icon: <Copy className="w-3.5 h-3.5" />,
                    onClick: () => {
                      navigator.clipboard?.writeText(srv.inviteCode).catch(() => {});
                      showToast(`${t(language, 'inviteCopied')}: ${srv.inviteCode}`);
                    },
                  },
                ];
                if (srv.ownerId === publicUser.uid || (selectedServerId === srv.id && canOpenServerSettings)) {
                  items.push({
                    label: t(language, 'serverSettings'),
                    icon: <Settings className="w-3.5 h-3.5" />,
                    onClick: () => {
                      setSelectedServerId(srv.id);
                      setActiveArea('server');
                      setServerSettingsTab(undefined);
                      setServerSettingsOpen(true);
                    },
                  });
                }
                if (srv.ownerId !== publicUser.uid) {
                  items.push({
                    label: t(language, 'leaveServer'),
                    icon: <LogOut className="w-3.5 h-3.5" />,
                    danger: true,
                    dividerBefore: true,
                    onClick: () => handleLeaveServer(srv.id),
                  });
                }
                setContextMenu({ x: e.clientX, y: e.clientY, items });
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

      {/* 2. Channel / DM Sidebar + Voice Card + Bottom-Left User Panel */}
      <aside
        dir={isRtl ? 'rtl' : 'ltr'}
        className={`${
          mobileSidebarOpen ? 'flex' : 'hidden md:flex'
        } fixed md:static inset-y-0 left-[72px] md:left-auto z-40 w-64 shrink-0 bg-[#F0F1F5] dark:bg-[#131419] border-r border-zinc-300/60 dark:border-zinc-800/80 flex-col`}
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
                {canCreateInvites && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(activeServer.inviteCode).catch(() => {});
                      showToast(`${t(language, 'inviteCopied')}: ${activeServer.inviteCode}`);
                    }}
                    title={t(language, 'copyInvite')}
                    className="p-1.5 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-500"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                )}
                {canOpenServerSettings ? (
                  <button
                    type="button"
                    onClick={() => {
                      setServerSettingsTab(undefined);
                      setServerSettingsOpen(true);
                    }}
                    title={t(language, 'serverSettings')}
                    className="p-1.5 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-500"
                  >
                    <Settings className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleLeaveServer()}
                    title={t(language, 'leaveServer')}
                    className="p-1.5 rounded hover:bg-rose-500/15 text-zinc-500 hover:text-rose-400"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </header>

            <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
              {canManageChannels && (
                <div className="flex items-center gap-1 px-1">
                  <button
                    type="button"
                    onClick={() => openCreateChannelModal('')}
                    className="flex-1 py-1.5 rounded-md bg-violet-600/15 hover:bg-violet-600 text-violet-500 hover:text-white text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{t(language, 'createChannel')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setModalError('');
                      setNewCategoryName('');
                      setCreateCategoryModal(true);
                    }}
                    title={t(language, 'createCategory')}
                    className="p-1.5 rounded-md bg-zinc-200 dark:bg-[#232530] text-zinc-500 hover:text-white"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Grouped Channels with Drag & Drop + Nested Voice Participants (Screenshot 4) */}
              {[...serverCategories, { id: '', name: language === 'ar' ? 'عام' : 'OTHER', position: 999 }].map((cat) => {
                const channelsInCat = visibleChannels.filter((c) => (c.categoryId || '') === cat.id);
                if (channelsInCat.length === 0 && cat.id === '') return null;
                const isCatDrop = dragOverCategoryId === (cat.id || '__uncat');
                return (
                  <div
                    key={cat.id || 'uncat'}
                    onDragOver={(e) => {
                      if (!canManageChannels || !dragChannelId) return;
                      e.preventDefault();
                      setDragOverCategoryId(cat.id || '__uncat');
                    }}
                    onDragLeave={() => setDragOverCategoryId(null)}
                    onDrop={(e) => {
                      if (!canManageChannels || !dragChannelId) return;
                      e.preventDefault();
                      handleDropChannel(cat.id);
                    }}
                    className={`space-y-0.5 rounded-lg transition-colors ${isCatDrop ? 'bg-violet-500/10 ring-1 ring-violet-500/40 p-1' : ''}`}
                  >
                    <div
                      onContextMenu={(e) => {
                        if (!canManageChannels || !cat.id) return;
                        e.preventDefault();
                        setContextMenu({
                          x: e.clientX,
                          y: e.clientY,
                          items: [
                            {
                              label: t(language, 'createChannel'),
                              icon: <Plus className="w-3.5 h-3.5" />,
                              onClick: () => openCreateChannelModal(cat.id),
                            },
                            {
                              label: t(language, 'editCategory'),
                              icon: <Pencil className="w-3.5 h-3.5" />,
                              onClick: () => {
                                setModalError('');
                                setEditingCategory(cat);
                                setNewCategoryName(cat.name);
                              },
                            },
                            {
                              label: t(language, 'delete'),
                              icon: <Trash2 className="w-3.5 h-3.5" />,
                              danger: true,
                              dividerBefore: true,
                              onClick: () => handleDeleteCategory(cat),
                            },
                          ],
                        });
                      }}
                      className="px-2 pb-1 text-[11px] font-bold tracking-wide text-zinc-500 flex items-center justify-between group"
                    >
                      <span className="truncate">{cat.name}</span>
                      {canManageChannels && cat.id && (
                        <button
                          type="button"
                          onClick={() => openCreateChannelModal(cat.id)}
                          title={t(language, 'createChannel')}
                          className="opacity-0 group-hover:opacity-100 hover:text-white transition-opacity"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    {channelsInCat.map((ch) => {
                      const active = selectedChannelId === ch.id;
                      const roomKey = `srv:${activeServer.id}:${ch.id}`;
                      const liveInVoice = voice.voiceRoomsSummary[roomKey] || [];
                      const isDropTarget = dragOverChannelId === ch.id;
                      return (
                        <div key={ch.id} className="space-y-0.5">
                          <div
                            draggable={canManageChannels}
                            onDragStart={() => setDragChannelId(ch.id)}
                            onDragEnd={() => {
                              setDragChannelId(null);
                              setDragOverChannelId(null);
                              setDragOverCategoryId(null);
                            }}
                            onDragOver={(e) => {
                              if (!canManageChannels || !dragChannelId || dragChannelId === ch.id) return;
                              e.preventDefault();
                              e.stopPropagation();
                              setDragOverChannelId(ch.id);
                            }}
                            onDrop={(e) => {
                              if (!canManageChannels || !dragChannelId) return;
                              e.preventDefault();
                              e.stopPropagation();
                              handleDropChannel(cat.id, ch.id);
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              const items: ContextMenuItem[] = [
                                {
                                  label: ch.type === 'voice' ? (language === 'ar' ? 'انضمام للصوت' : 'Join Voice') : (language === 'ar' ? 'فتح الروم' : 'Open Channel'),
                                  icon: getChannelIcon(ch.type),
                                  onClick: () => {
                                    setSelectedChannelId(ch.id);
                                    if (ch.type === 'voice' && canConnectVoice) voice.joinVoice(roomKey);
                                  },
                                },
                              ];
                              if (canManageChannels) {
                                items.push({
                                  label: t(language, 'editChannel'),
                                  icon: <Pencil className="w-3.5 h-3.5" />,
                                  onClick: () => openEditChannelModal(ch),
                                });
                                items.push({
                                  label: t(language, 'delete'),
                                  icon: <Trash2 className="w-3.5 h-3.5" />,
                                  danger: true,
                                  dividerBefore: true,
                                  onClick: () => handleDeleteChannel(ch),
                                });
                              }
                              setContextMenu({ x: e.clientX, y: e.clientY, items });
                            }}
                            className={`group flex items-center gap-0.5 rounded-lg ${isDropTarget ? 'border-t-2 border-violet-500' : ''}`}
                          >
                            {canManageChannels && (
                              <GripVertical className="w-3 h-3 text-zinc-600 opacity-0 group-hover:opacity-100 cursor-grab shrink-0" />
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedChannelId(ch.id);
                                setMobileSidebarOpen(false);
                                if (ch.type === 'voice') {
                                  if (!canConnectVoice) {
                                    showToast(t(language, 'noPermission'));
                                    return;
                                  }
                                  voice.joinVoice(roomKey);
                                }
                              }}
                              className={`flex-1 flex items-center gap-2 px-2 py-1.5 rounded-lg text-sm transition-colors min-w-0 ${
                                active
                                  ? 'bg-zinc-200 dark:bg-[#232530] text-zinc-900 dark:text-white font-semibold'
                                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-[#1B1D26]'
                              }`}
                            >
                              {getChannelIcon(ch.type)}
                              <span className="truncate">{ch.name}</span>
                              {ch.isPrivate && ch.type !== 'private' && (
                                <Lock className="w-3 h-3 text-zinc-500 ms-auto shrink-0" />
                              )}
                            </button>
                            {canManageChannels && (
                              <button
                                type="button"
                                onClick={() => openEditChannelModal(ch)}
                                className="hidden group-hover:block p-1 text-zinc-400 hover:text-violet-400"
                                title={t(language, 'editChannel')}
                              >
                                <Settings className="w-3 h-3" />
                              </button>
                            )}
                          </div>

                          {/* Nested Voice Channel Participants (Screenshot 4!) */}
                          {ch.type === 'voice' && liveInVoice.length > 0 && (
                            <div className="ps-7 pe-1 space-y-1 py-1">
                              {liveInVoice.map((vp) => {
                                const isSelf = vp.uid === publicUser.uid;
                                const isSpeaking = isSelf ? voice.localSpeaking : vp.speaking;
                                const isMuted = isSelf ? voice.muted || voice.serverMuted : vp.muted || vp.serverMuted;
                                const isDeaf = isSelf ? voice.deafened : vp.deafened;
                                return (
                                  <div
                                    key={vp.uid}
                                    onContextMenu={(e) => {
                                      e.preventDefault();
                                      const u = usersMap[vp.uid];
                                      const items: ContextMenuItem[] = [];
                                      if (u) {
                                        items.push({
                                          label: t(language, 'viewProfile'),
                                          icon: <Users className="w-3.5 h-3.5" />,
                                          onClick: () => setProfilePopoverUser(u),
                                        });
                                      }
                                      if (!isSelf && canMuteMembers) {
                                        items.push({
                                          label: vp.serverMuted ? t(language, 'serverUnmute') : t(language, 'serverMute'),
                                          icon: vp.serverMuted ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />,
                                          onClick: () => voice.adminMuteUser(vp.uid, !vp.serverMuted, roomKey),
                                        });
                                        items.push({
                                          label: t(language, 'disconnectVoice'),
                                          icon: <PhoneOff className="w-3.5 h-3.5" />,
                                          danger: true,
                                          onClick: () => voice.adminDisconnectUser(vp.uid, roomKey),
                                        });
                                      }
                                      if (items.length > 0) {
                                        setContextMenu({ x: e.clientX, y: e.clientY, items });
                                      }
                                    }}
                                    className="flex items-center justify-between gap-2 px-1.5 py-1 rounded-md hover:bg-zinc-200/40 dark:hover:bg-[#1D1F28] text-xs"
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <Avatar
                                        src={vp.avatarUrl}
                                        name={vp.displayName}
                                        size={22}
                                        speaking={isSpeaking && !isMuted}
                                      />
                                      <span
                                        className={`truncate font-medium ${
                                          isSpeaking && !isMuted
                                            ? 'text-zinc-900 dark:text-white'
                                            : 'text-zinc-500 dark:text-zinc-300'
                                        }`}
                                      >
                                        {vp.displayName}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      {vp.screenSharing && (
                                        <span className="px-1 py-0.2 rounded bg-rose-600 text-[9px] font-bold text-white">
                                          LIVE
                                        </span>
                                      )}
                                      {vp.serverMuted ? (
                                        <MicOff className="w-3 h-3 text-rose-500" />
                                      ) : isMuted ? (
                                        <MicOff className="w-3 h-3 text-zinc-500" />
                                      ) : null}
                                      {isDeaf && <VolumeX className="w-3 h-3 text-rose-400" />}
                                    </div>
                                  </div>
                                );
                              })}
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

        {/* Voice Connected Floating Card (Screenshot 2!) */}
        {voice.activeRoomId && (
          <div className="mx-2 mb-2 p-2.5 rounded-xl bg-[#181A22] dark:bg-[#181A22] border border-zinc-800 shadow-lg space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div
                  className={`text-xs font-bold flex items-center gap-1.5 ${
                    voice.connectionState === 'connected'
                      ? 'text-emerald-400'
                      : voice.connectionState === 'reconnecting' || voice.connectionState === 'connecting'
                        ? 'text-amber-400'
                        : 'text-rose-400'
                  }`}
                >
                  {voice.connectionState === 'connected' ? (
                    <Signal className="w-3.5 h-3.5 shrink-0" />
                  ) : voice.connectionState === 'connecting' || voice.connectionState === 'reconnecting' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <WifiOff className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="truncate">
                    {voice.connectionState === 'connected' && t(language, 'voiceConnected')}
                    {voice.connectionState === 'connecting' && (language === 'ar' ? 'جاري الاتصال...' : 'Connecting...')}
                    {voice.connectionState === 'reconnecting' && (language === 'ar' ? 'إعادة الاتصال...' : 'Reconnecting...')}
                    {(voice.connectionState === 'failed' || voice.connectionState === 'disconnected') &&
                      (language === 'ar' ? 'انقطع الاتصال' : 'Disconnected')}
                  </span>
                </div>
                <div className="text-[11px] text-zinc-400 truncate mt-0.5">{activeVoiceLabel}</div>
              </div>
              <button
                type="button"
                onClick={voice.leaveVoice}
                title={t(language, 'disconnect')}
                className="p-1.5 rounded-lg bg-zinc-800 hover:bg-rose-600 text-zinc-300 hover:text-white transition-colors shrink-0"
              >
                <PhoneOff className="w-3.5 h-3.5" />
              </button>
            </div>

            {voice.audioBlocked && (
              <button
                type="button"
                onClick={voice.unlockAudio}
                className="w-full py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-[11px] font-semibold"
              >
                {language === 'ar' ? 'اضغط لتشغيل صوت المكالمة' : 'Click to enable voice audio'}
              </button>
            )}

            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={voice.toggleCamera}
                disabled={!canStream && activeArea === 'server'}
                title={voice.cameraOn ? t(language, 'cameraOff') : t(language, 'cameraOn')}
                className={`py-1.5 rounded-lg flex items-center justify-center transition-colors disabled:opacity-40 ${
                  voice.cameraOn ? 'bg-violet-600 text-white' : 'bg-[#262833] text-zinc-300 hover:bg-zinc-700'
                }`}
              >
                <Video className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={voice.toggleScreenShare}
                disabled={!canStream && activeArea === 'server'}
                title={voice.screenSharing ? t(language, 'stopScreenShare') : t(language, 'shareScreen')}
                className={`py-1.5 rounded-lg flex items-center justify-center transition-colors disabled:opacity-40 ${
                  voice.screenSharing ? 'bg-emerald-600 text-white' : 'bg-[#262833] text-zinc-300 hover:bg-zinc-700'
                }`}
              >
                <MonitorUp className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={voice.toggleMute}
                title={voice.muted ? t(language, 'unmute') : t(language, 'mute')}
                className={`py-1.5 rounded-lg flex items-center justify-center transition-colors ${
                  voice.muted || voice.serverMuted
                    ? 'bg-rose-600/20 text-rose-400'
                    : 'bg-[#262833] text-zinc-300 hover:bg-zinc-700'
                }`}
              >
                {voice.muted || voice.serverMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            </div>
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
      <div dir={isRtl ? 'rtl' : 'ltr'} className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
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

        <div dir="ltr" className="flex-1 flex min-h-0 overflow-hidden">
          {isViewingActiveVoiceRoom ? (
            <div dir={isRtl ? 'rtl' : 'ltr'} className="flex-1 flex min-w-0 min-h-0">
              <VoiceRoomView
                roomTitle={activeChannel?.name || (language === 'ar' ? 'مكالمة صوتية' : 'DASMAN Voice Call')}
                currentUser={publicUser}
                participants={voice.participants}
                remoteStreams={voice.remoteStreams}
                localVideoStream={voice.localVideoStream}
                localScreenStream={voice.localScreenStream}
                connectionState={voice.connectionState}
                peerStates={voice.peerStates}
                wsConnected={voice.wsConnected}
                turnConfigured={voice.turnConfigured}
                audioBlocked={voice.audioBlocked}
                muted={voice.muted}
                deafened={voice.deafened}
                serverMuted={voice.serverMuted}
                cameraOn={voice.cameraOn}
                screenSharing={voice.screenSharing}
                localSpeaking={voice.localSpeaking}
                peerVolumes={voice.peerVolumes}
                canMuteMembers={canMuteMembers}
                canStream={activeArea !== 'server' || canStream}
                language={language}
                voiceError={voice.voiceError}
                onUnlockAudio={voice.unlockAudio}
                onToggleMute={voice.toggleMute}
                onToggleDeafen={voice.toggleDeafen}
                onToggleCamera={voice.toggleCamera}
                onToggleScreenShare={voice.toggleScreenShare}
                onOpenSettings={() => setSettingsOpen('voice')}
                onAdminMute={(targetUid, nextMuted) => voice.adminMuteUser(targetUid, nextMuted)}
                onAdminDisconnect={(targetUid) => voice.adminDisconnectUser(targetUid)}
                onLeave={voice.leaveVoice}
                onSetUserVolume={voice.setUserVolume}
              />
            </div>
          ) : activeArea === 'nitro' ? (
            <div dir={isRtl ? 'rtl' : 'ltr'} className="flex-1 flex min-w-0 min-h-0">
              <NitroView
                currentUser={publicUser}
                language={language}
                onUserUpdated={(patch) => setPublicUser((prev) => (prev ? { ...prev, ...patch } : prev))}
              />
            </div>
          ) : activeArea === 'download' ? (
            <div dir={isRtl ? 'rtl' : 'ltr'} className="flex-1 flex min-w-0 min-h-0">
              <DownloadWindowsView language={language} />
            </div>
          ) : activeArea === 'server' && activeServer && activeChannel ? (
            <>
              <div dir={isRtl ? 'rtl' : 'ltr'} className="flex-1 flex min-w-0 min-h-0">
                <ChatView
                  mode="server"
                  serverId={activeServer.id}
                  channel={activeChannel}
                  currentUser={publicUser}
                  usersMap={usersMap}
                  roles={serverRoles}
                  memberRoleColorMap={memberRoleColorMap}
                  isAdminOrOwner={isServerAdminOrOwner}
                  canManageMessages={canManageMessages}
                  canPost={canPostInActiveChannel}
                  language={language}
                  typingUsers={voice.typingMap[`srv:${activeServer.id}:${activeChannel.id}`] || {}}
                  onEmitTyping={voice.emitTyping}
                  onToggleMembers={() => setShowMembers((v) => !v)}
                  showMembersToggle
                  onOpenUserProfile={(u) => setProfilePopoverUser(u)}
                />
              </div>

              {/* 4. Server Members List (ALWAYS Far Right like Discord!) */}
              {showMembers && (
                <aside
                  dir={isRtl ? 'rtl' : 'ltr'}
                  className="hidden lg:flex w-60 shrink-0 flex-col bg-[#F0F1F5] dark:bg-[#131419] border-l border-zinc-200 dark:border-zinc-800/80 p-3 overflow-y-auto space-y-4"
                >
                  {groupedMembers.map((grp) => (
                    <div key={grp.id} className="space-y-1">
                      <div
                        className="px-2 text-[10px] font-bold tracking-wider truncate"
                        style={{ color: grp.color || '#71717a' }}
                      >
                        {grp.label} — {grp.members.length}
                      </div>
                      {grp.members.map((m) => {
                        const u = usersMap[m.uid];
                        if (!u) return null;
                        const eff =
                          voice.presenceMap[m.uid] === 'online' ||
                          voice.presenceMap[m.uid] === 'idle' ||
                          voice.presenceMap[m.uid] === 'dnd'
                            ? (voice.presenceMap[m.uid] as 'online' | 'idle' | 'dnd')
                            : 'offline';
                        const topRole = serverRoles.find((r) => (m.roleIds || []).includes(r.id));
                        const isSelf = m.uid === publicUser.uid;
                        const canAct = canManageTargetMember(
                          { isOwner: myStats.isOwner, highestRolePos: myStats.highestRolePos, uid: publicUser.uid },
                          m,
                          serverRoles,
                          activeServer
                        );
                        return (
                          <button
                            key={m.uid}
                            type="button"
                            onClick={() => setProfilePopoverUser(u)}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              const items: ContextMenuItem[] = [
                                {
                                  label: t(language, 'viewProfile'),
                                  icon: <Users className="w-3.5 h-3.5" />,
                                  onClick: () => setProfilePopoverUser(u),
                                },
                              ];
                              if (!isSelf) {
                                items.push({
                                  label: t(language, 'messageUser'),
                                  icon: <MessageSquare className="w-3.5 h-3.5" />,
                                  onClick: () => handleOpenOrCreateDm(m.uid),
                                });
                                items.push({
                                  label: t(language, 'startCall'),
                                  icon: <Phone className="w-3.5 h-3.5" />,
                                  onClick: () => handleCallFriend(m.uid),
                                });
                                if (canKickMembers && canAct) {
                                  items.push({
                                    label: t(language, 'kick'),
                                    icon: <UserX className="w-3.5 h-3.5" />,
                                    danger: true,
                                    dividerBefore: true,
                                    onClick: () => handleMemberModeration('kick', m),
                                  });
                                }
                                if (canBanMembers && canAct) {
                                  items.push({
                                    label: t(language, 'ban'),
                                    icon: <Ban className="w-3.5 h-3.5" />,
                                    danger: true,
                                    onClick: () => handleMemberModeration('ban', m),
                                  });
                                }
                                items.push({
                                  label: t(language, 'blockUser'),
                                  icon: <Ban className="w-3.5 h-3.5" />,
                                  dividerBefore: !(canKickMembers || canBanMembers),
                                  onClick: () => handleMemberModeration('block', m),
                                });
                                items.push({
                                  label: t(language, 'reportUser'),
                                  icon: <Flag className="w-3.5 h-3.5" />,
                                  danger: true,
                                  onClick: () => handleMemberModeration('report', m),
                                });
                              }
                              setContextMenu({ x: e.clientX, y: e.clientY, items });
                            }}
                            className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-zinc-200/60 dark:hover:bg-[#1D1F28] text-start transition-colors ${
                              eff === 'offline' ? 'opacity-55 hover:opacity-100' : ''
                            }`}
                          >
                            <Avatar src={u.avatarUrl} name={u.displayName} size={32} status={eff} />
                            <div className="min-w-0">
                              <div
                                className="text-xs font-semibold truncate flex items-center gap-1"
                                style={{ color: topRole?.color }}
                              >
                                <span className="truncate">{m.nickname || u.displayName}</span>
                                {u.nitroActive && <NitroBadge size={11} />}
                                {(m.isOwner || m.uid === activeServer.ownerId) && (
                                  <Crown className="w-3 h-3 text-amber-400 shrink-0" />
                                )}
                              </div>
                              {u.customStatus ? (
                                <div className="text-[10px] text-zinc-500 truncate">{u.customStatus}</div>
                              ) : topRole ? (
                                <div className="text-[10px] text-zinc-500 truncate">{topRole.name}</div>
                              ) : null}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ))}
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
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className="fixed bottom-5 right-5 z-50 w-72 rounded-2xl bg-[#14151B] border border-violet-500/60 shadow-2xl p-5 space-y-4 animate-panel-in"
        >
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
                const call = voice.incomingCall!;
                setActiveArea('home');
                setSelectedDmId(null);
                await voice.acceptIncomingCall(call);
              }}
              className="flex-1 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-1"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>{t(language, 'accept')}</span>
            </button>
            <button
              type="button"
              onClick={() => voice.declineIncomingCall(voice.incomingCall!)}
              className="flex-1 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center justify-center gap-1"
            >
              <PhoneOff className="w-3.5 h-3.5" />
              <span>{t(language, 'decline')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Outgoing Call Status Banner */}
      {voice.callStatus && (
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className="fixed top-14 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-[#161820] border border-violet-500/50 text-white text-xs font-medium shadow-xl flex items-center gap-3"
        >
          <span>
            {voice.callStatus.type === 'calling' &&
              (language === 'ar'
                ? `جاري الاتصال بـ ${voice.callStatus.targetName}...`
                : `Calling ${voice.callStatus.targetName}...`)}
            {voice.callStatus.type === 'declined' &&
              (language === 'ar'
                ? `تم رفض المكالمة من ${voice.callStatus.targetName}`
                : `${voice.callStatus.targetName} declined the call`)}
            {voice.callStatus.type === 'ended' &&
              (language === 'ar' ? 'انتهت المكالمة' : 'Call ended')}
          </span>
          <button
            type="button"
            onClick={() => voice.setCallStatus(null)}
            className="text-zinc-400 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Toast Notice */}
      {toast && (
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-zinc-900 border border-violet-500/50 text-white text-xs font-medium shadow-xl"
        >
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
          initialTab={serverSettingsTab}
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

      {/* Global Context Menu */}
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          rtl={isRtl}
          onClose={() => setContextMenu(null)}
        />
      )}

      {/* Create Server Modal */}
      {createServerModal && (
        <div dir={isRtl ? 'rtl' : 'ltr'} className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateServer} className="w-full max-w-md bg-white dark:bg-[#181920] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold">{t(language, 'createServer')}</h3>
              <button type="button" onClick={() => setCreateServerModal(false)}><X className="w-4 h-4" /></button>
            </div>
            {modalError && <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2.5">{modalError}</p>}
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
              <button type="submit" disabled={modalBusy} className="px-5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5">
                {modalBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{t(language, 'createServer')}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Join Server Modal */}
      {joinServerModal && (
        <div dir={isRtl ? 'rtl' : 'ltr'} className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleJoinServer} className="w-full max-w-md bg-white dark:bg-[#181920] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold">{t(language, 'joinServer')}</h3>
              <button type="button" onClick={() => setJoinServerModal(false)}><X className="w-4 h-4" /></button>
            </div>
            {modalError && <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2.5">{modalError}</p>}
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
              <button type="submit" disabled={modalBusy} className="px-5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5">
                {modalBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{t(language, 'joinServer')}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create / Edit Channel Modal */}
      {(createChannelModal || editingChannel) && (
        <div dir={isRtl ? 'rtl' : 'ltr'} className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={editingChannel ? handleSaveEditChannel : handleCreateChannel}
            className="w-full max-w-md bg-white dark:bg-[#181920] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold">
                {editingChannel ? t(language, 'editChannel') : t(language, 'createChannel')}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setCreateChannelModal(false);
                  setEditingChannel(null);
                  setModalError('');
                }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalError && (
              <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2.5">
                {modalError}
              </p>
            )}

            <div className="space-y-1">
              <label className="text-xs font-semibold text-zinc-500">{t(language, 'channelName')}</label>
              <input
                required
                value={newChannelName}
                onChange={(e) => setNewChannelName(e.target.value)}
                placeholder={t(language, 'channelName')}
                className="w-full px-3 py-2.5 rounded-lg bg-zinc-100 dark:bg-[#111218] border border-zinc-300 dark:border-zinc-700 text-sm"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-zinc-500">{t(language, 'channelType')}</label>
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
            </div>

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

            <input
              value={newChannelTopic}
              onChange={(e) => setNewChannelTopic(e.target.value)}
              placeholder={t(language, 'channelTopic')}
              className="w-full px-3 py-2 rounded-lg bg-zinc-100 dark:bg-[#111218] border border-zinc-300 dark:border-zinc-700 text-sm"
            />

            <label className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
              <input
                type="checkbox"
                checked={newChannelPrivate || newChannelType === 'private'}
                disabled={newChannelType === 'private'}
                onChange={(e) => setNewChannelPrivate(e.target.checked)}
                className="accent-violet-600"
              />
              <span>{t(language, 'privateHidden')}</span>
            </label>

            {(newChannelPrivate || newChannelType === 'private' || newChannelType === 'role') && serverRoles.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-zinc-400">{t(language, 'allowedRoles')}</div>
                <div className="flex flex-wrap gap-1.5">
                  {serverRoles.map((r) => {
                    const checked = newChannelAllowedRoles.includes(r.id);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() =>
                          setNewChannelAllowedRoles((prev) =>
                            prev.includes(r.id) ? prev.filter((id) => id !== r.id) : [...prev, r.id]
                          )
                        }
                        className={`px-2.5 py-1 rounded-md text-[11px] border ${
                          checked ? 'border-transparent text-white' : 'border-zinc-600 text-zinc-400'
                        }`}
                        style={checked ? { backgroundColor: r.color } : undefined}
                      >
                        {r.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <div>
                {editingChannel && canManageChannels && (
                  <button
                    type="button"
                    onClick={() => {
                      handleDeleteChannel(editingChannel);
                      setEditingChannel(null);
                    }}
                    className="px-3 py-2 rounded-lg text-xs text-rose-400 hover:bg-rose-500/15"
                  >
                    {t(language, 'delete')}
                  </button>
                )}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCreateChannelModal(false);
                    setEditingChannel(null);
                    setModalError('');
                  }}
                  className="px-4 py-2 text-xs text-zinc-500"
                >
                  {t(language, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={modalBusy}
                  className="px-5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  {modalBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {modalBusy
                      ? t(language, 'pleaseWait')
                      : editingChannel
                        ? t(language, 'saveChanges')
                        : t(language, 'createChannel')}
                  </span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Create / Edit Category Modal */}
      {(createCategoryModal || editingCategory) && (
        <div dir={isRtl ? 'rtl' : 'ltr'} className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={editingCategory ? handleSaveEditCategory : handleCreateCategory}
            className="w-full max-w-md bg-white dark:bg-[#181920] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4"
          >
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold">
                {editingCategory ? t(language, 'editCategory') : t(language, 'createCategory')}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setCreateCategoryModal(false);
                  setEditingCategory(null);
                  setModalError('');
                }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {modalError && (
              <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2.5">
                {modalError}
              </p>
            )}
            <input
              required
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder={t(language, 'createCategory')}
              className="w-full px-3 py-2.5 rounded-lg bg-zinc-100 dark:bg-[#111218] border border-zinc-300 dark:border-zinc-700 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setCreateCategoryModal(false);
                  setEditingCategory(null);
                  setModalError('');
                }}
                className="px-4 py-2 text-xs text-zinc-500"
              >
                {t(language, 'cancel')}
              </button>
              <button
                type="submit"
                disabled={modalBusy}
                className="px-5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {modalBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {editingCategory ? t(language, 'saveChanges') : t(language, 'createCategory')}
                </span>
              </button>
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
