export type Language = 'ar' | 'en';
export type ThemeMode = 'dark' | 'light';
export type UserStatus = 'online' | 'idle' | 'dnd' | 'invisible';
export type EffectiveStatus = 'online' | 'idle' | 'dnd' | 'offline';
export type ChannelType = 'text' | 'voice' | 'announcement' | 'private' | 'staff' | 'role';

export interface PublicUser {
  uid: string;
  username: string;
  usernameLower: string;
  displayName: string;
  tagId: string;
  avatarUrl?: string;
  bannerUrl?: string;
  bannerColor?: string;
  accentColor?: string;
  bio?: string;
  status: UserStatus;
  customStatus?: string;
  badges?: string[];
  nitroActive: boolean;
  nitroClaimed: boolean;
  nitroActivatedAt?: string;
  nitroExpiresAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PrivacySettings {
  allowFriendRequests: 'everyone' | 'server_members' | 'nobody';
  allowDMs: 'everyone' | 'friends' | 'nobody';
  teenSafeFilter: boolean;
  hideOnlineStatus: boolean;
}

export interface NotificationSettings {
  desktopEnabled: boolean;
  soundEnabled: boolean;
  mentionsOnly: boolean;
  dmAlerts: boolean;
}

export interface VoiceSettings {
  inputDeviceId: string;
  outputDeviceId: string;
  inputVolume: number; // 0..200
  outputVolume: number; // 0..200
  noiseSuppression: boolean;
  echoCancellation: boolean;
  autoGainControl: boolean;
  voiceSensitivity: number; // 0..100
  pushToTalk: boolean;
  pushToTalkKey: string;
}

export interface AccessibilitySettings {
  reducedMotion: boolean;
  highContrast: boolean;
  fontScale: number; // 90..120
  compactMode: boolean;
}

export interface KeybindSettings {
  toggleMute: string;
  toggleDeafen: string;
  pushToTalk: string;
  openSearch: string;
}

export interface WindowsSettings {
  openOnStartup: boolean;
  minimizeToTray: boolean;
  hardwareAcceleration: boolean;
  startMinimized: boolean;
}

export interface PrivateUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  dob?: string;
  language: Language;
  theme: ThemeMode;
  privacy: PrivacySettings;
  notifications: NotificationSettings;
  voice: VoiceSettings;
  accessibility: AccessibilitySettings;
  keybinds: KeybindSettings;
  windows: WindowsSettings;
  updatedAt?: unknown;
}

export interface RolePermissions {
  administrator: boolean;
  manageServer: boolean;
  manageRoles: boolean;
  manageChannels: boolean;
  manageMessages: boolean;
  kickMembers: boolean;
  banMembers: boolean;
  sendMessages: boolean;
  viewChannels: boolean;
  connectVoice: boolean;
  speak: boolean;
  stream: boolean;
  muteMembers: boolean;
  createInvites: boolean;
  mentionEveryone: boolean;
}

export type PermissionKey = keyof RolePermissions;

export const DEFAULT_EVERYONE_PERMISSIONS: RolePermissions = {
  administrator: false,
  manageServer: false,
  manageRoles: false,
  manageChannels: false,
  manageMessages: false,
  kickMembers: false,
  banMembers: false,
  sendMessages: true,
  viewChannels: true,
  connectVoice: true,
  speak: true,
  stream: true,
  muteMembers: false,
  createInvites: true,
  mentionEveryone: false,
};

export const FULL_ADMIN_PERMISSIONS: RolePermissions = {
  administrator: true,
  manageServer: true,
  manageRoles: true,
  manageChannels: true,
  manageMessages: true,
  kickMembers: true,
  banMembers: true,
  sendMessages: true,
  viewChannels: true,
  connectVoice: true,
  speak: true,
  stream: true,
  muteMembers: true,
  createInvites: true,
  mentionEveryone: true,
};

export interface ServerRole {
  id: string;
  name: string;
  color: string;
  position: number;
  isDefault?: boolean;
  hoist?: boolean;
  permissions: RolePermissions;
  createdAt?: unknown;
}

export interface ServerDoc {
  id: string;
  name: string;
  description?: string;
  iconUrl?: string;
  bannerUrl?: string;
  ownerId: string;
  inviteCode: string;
  defaultPermissions?: Partial<RolePermissions>;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ServerMember {
  uid: string;
  nickname?: string;
  roleIds: string[];
  isOwner: boolean;
  isAdmin: boolean;
  highestRolePos?: number;
  perms?: Partial<RolePermissions>;
  joinedAt?: unknown;
}

export interface ServerAuditLog {
  id: string;
  actorId: string;
  actorName: string;
  action: string;
  targetType: 'server' | 'channel' | 'category' | 'role' | 'member' | 'invite' | 'ban';
  targetName: string;
  details?: string;
  createdAt?: unknown;
}

export interface ChannelCategory {
  id: string;
  name: string;
  position: number;
}

export interface ChannelDoc {
  id: string;
  name: string;
  type: ChannelType;
  categoryId?: string;
  position: number;
  topic?: string;
  isPrivate?: boolean;
  allowedRoleIds: string[];
  createdAt?: unknown;
}

export interface MessageAttachment {
  url: string;
  name: string;
  size: number;
  mimeType: string;
  kind: 'image' | 'video' | 'audio' | 'file';
}

export interface ChatMessage {
  id: string;
  channelId?: string;
  authorId: string;
  content: string;
  attachments?: MessageAttachment[];
  replyToId?: string;
  replyPreview?: string;
  replyAuthorName?: string;
  pinned: boolean;
  reactions: Record<string, string[]>;
  mentions?: string[];
  editedAt?: unknown;
  createdAt?: unknown;
}

export interface FriendRequestDoc {
  id: string;
  fromUid: string;
  toUid: string;
  participants: string[];
  status: 'pending' | 'accepted' | 'declined';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DmThreadDoc {
  id: string;
  participantIds: string[];
  isGroup: boolean;
  name?: string;
  ownerId: string;
  lastMessagePreview?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type VoiceConnectionState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'failed';

export interface VoiceParticipant {
  uid: string;
  displayName: string;
  username: string;
  avatarUrl?: string;
  nitroActive?: boolean;
  muted: boolean;
  deafened: boolean;
  serverMuted?: boolean;
  cameraOn: boolean;
  screenSharing: boolean;
  speaking: boolean;
}

export interface IncomingCall {
  fromUid: string;
  fromName: string;
  fromAvatar?: string;
  roomId: string;
}

export interface CallStatusBanner {
  type: 'calling' | 'declined' | 'ended';
  targetName: string;
}

export const DEFAULT_PRIVATE_PREFS = {
  privacy: {
    allowFriendRequests: 'everyone' as const,
    allowDMs: 'everyone' as const,
    teenSafeFilter: false,
    hideOnlineStatus: false,
  },
  notifications: {
    desktopEnabled: true,
    soundEnabled: true,
    mentionsOnly: false,
    dmAlerts: true,
  },
  voice: {
    inputDeviceId: 'default',
    outputDeviceId: 'default',
    inputVolume: 100,
    outputVolume: 100,
    noiseSuppression: true,
    echoCancellation: true,
    autoGainControl: true,
    voiceSensitivity: 32,
    pushToTalk: false,
    pushToTalkKey: 'KeyV',
  },
  accessibility: {
    reducedMotion: false,
    highContrast: false,
    fontScale: 100,
    compactMode: false,
  },
  keybinds: {
    toggleMute: 'Ctrl+Shift+M',
    toggleDeafen: 'Ctrl+Shift+D',
    pushToTalk: 'V',
    openSearch: 'Ctrl+K',
  },
  windows: {
    openOnStartup: false,
    minimizeToTray: true,
    hardwareAcceleration: true,
    startMinimized: false,
  },
};
