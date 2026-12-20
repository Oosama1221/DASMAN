import {
  DEFAULT_EVERYONE_PERMISSIONS,
  FULL_ADMIN_PERMISSIONS,
  PermissionKey,
  RolePermissions,
  ServerDoc,
  ServerMember,
  ServerRole,
} from '../types';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';

export const PERMISSION_KEYS: PermissionKey[] = [
  'administrator',
  'manageServer',
  'manageRoles',
  'manageChannels',
  'manageMessages',
  'kickMembers',
  'banMembers',
  'viewChannels',
  'sendMessages',
  'connectVoice',
  'speak',
  'stream',
  'muteMembers',
  'createInvites',
  'mentionEveryone',
];

export const PERMISSION_LABELS: Record<PermissionKey, { ar: string; en: string; descAr: string; descEn: string; danger?: boolean }> = {
  administrator: {
    ar: 'مسؤول (Administrator)',
    en: 'Administrator',
    descAr: 'يمنح جميع الصلاحيات بالكامل ويتجاوز قيود الرومات.',
    descEn: 'Grants every permission and bypasses channel restrictions.',
    danger: true,
  },
  manageServer: {
    ar: 'إدارة السيرفر',
    en: 'Manage Server',
    descAr: 'تعديل اسم السيرفر وصورته ووصفه والإعدادات العامة.',
    descEn: 'Edit server name, icon, description, and settings.',
  },
  manageRoles: {
    ar: 'إدارة الرتب',
    en: 'Manage Roles',
    descAr: 'إنشاء وتعديل وحذف الرتب الأدنى من رتبة العضو.',
    descEn: 'Create, edit, and delete roles lower than the member’s highest role.',
  },
  manageChannels: {
    ar: 'إدارة الرومات',
    en: 'Manage Channels',
    descAr: 'إنشاء وتعديل وترتيب وحذف الرومات والتصنيفات.',
    descEn: 'Create, edit, reorder, and delete channels and categories.',
  },
  manageMessages: {
    ar: 'إدارة الرسائل',
    en: 'Manage Messages',
    descAr: 'حذف رسائل الأعضاء وتثبيت الرسائل.',
    descEn: 'Delete other members’ messages and pin messages.',
  },
  kickMembers: {
    ar: 'طرد الأعضاء',
    en: 'Kick Members',
    descAr: 'طرد الأعضاء ذوي الرتب الأدنى من السيرفر.',
    descEn: 'Remove members with lower roles from the server.',
  },
  banMembers: {
    ar: 'حظر الأعضاء',
    en: 'Ban Members',
    descAr: 'حظر الأعضاء بشكل دائم وإدارة قائمة الحظر.',
    descEn: 'Permanently ban members and manage the ban list.',
    danger: true,
  },
  viewChannels: {
    ar: 'مشاهدة الرومات',
    en: 'View Channels',
    descAr: 'عرض الرومات العامة والكتابة فيها حسب الصلاحية.',
    descEn: 'View public channels in this server.',
  },
  sendMessages: {
    ar: 'إرسال الرسائل',
    en: 'Send Messages',
    descAr: 'إرسال الرسائل والصور والملفات في الرومات الكتابية.',
    descEn: 'Post messages and attachments in text channels.',
  },
  connectVoice: {
    ar: 'الاتصال بالرومات الصوتية',
    en: 'Connect Voice',
    descAr: 'الدخول إلى الرومات الصوتية.',
    descEn: 'Join voice channels.',
  },
  speak: {
    ar: 'التحدث',
    en: 'Speak',
    descAr: 'استخدام المايكروفون داخل الرومات الصوتية.',
    descEn: 'Use microphone inside voice channels.',
  },
  stream: {
    ar: 'مشاركة الشاشة والكاميرا',
    en: 'Video & Screen Share',
    descAr: 'تشغيل الكاميرا ومشاركة الشاشة في المكالمات.',
    descEn: 'Use camera and share screen in voice channels.',
  },
  muteMembers: {
    ar: 'كتم الأعضاء وفصلهم',
    en: 'Mute & Disconnect Members',
    descAr: 'كتم مايك الأعضاء أو فصلهم من الرومات الصوتية.',
    descEn: 'Server-mute or disconnect members from voice rooms.',
  },
  createInvites: {
    ar: 'إنشاء الدعوات',
    en: 'Create Invites',
    descAr: 'إنشاء روابط وأكواد دعوة جديدة للسيرفر.',
    descEn: 'Create new server invite links and codes.',
  },
  mentionEveryone: {
    ar: 'منشن الجميع',
    en: 'Mention Everyone',
    descAr: 'استخدام @everyone لتنبيه جميع أعضاء السيرفر.',
    descEn: 'Use @everyone to notify all members.',
  },
};

export function normalizePermissions(raw?: Partial<RolePermissions>): RolePermissions {
  const out = { ...DEFAULT_EVERYONE_PERMISSIONS };
  if (!raw) return out;
  for (const key of PERMISSION_KEYS) {
    if (typeof raw[key] === 'boolean') {
      out[key] = raw[key] as boolean;
    }
  }
  return out;
}

export function computeMemberPermissions(
  member: ServerMember | null | undefined,
  server: ServerDoc | null | undefined,
  roles: ServerRole[]
): { perms: RolePermissions; highestRolePos: number; isOwner: boolean; isAdmin: boolean } {
  if (!server || !member) {
    return {
      perms: { ...DEFAULT_EVERYONE_PERMISSIONS },
      highestRolePos: 0,
      isOwner: false,
      isAdmin: false,
    };
  }
  if (server.ownerId === member.uid || member.isOwner) {
    return {
      perms: { ...FULL_ADMIN_PERMISSIONS },
      highestRolePos: 9999,
      isOwner: true,
      isAdmin: true,
    };
  }

  const base = normalizePermissions(server.defaultPermissions);
  const memberRoles = roles.filter((r) => member.roleIds.includes(r.id));
  let highestRolePos = 0;

  for (const role of memberRoles) {
    if (role.position > highestRolePos) highestRolePos = role.position;
    if (role.permissions?.administrator) {
      return {
        perms: { ...FULL_ADMIN_PERMISSIONS },
        highestRolePos,
        isOwner: false,
        isAdmin: true,
      };
    }
    for (const key of PERMISSION_KEYS) {
      if (role.permissions?.[key]) {
        base[key] = true;
      }
    }
  }

  if (member.isAdmin) {
    return {
      perms: { ...FULL_ADMIN_PERMISSIONS },
      highestRolePos: Math.max(highestRolePos, 9000),
      isOwner: false,
      isAdmin: true,
    };
  }

  return {
    perms: base,
    highestRolePos,
    isOwner: false,
    isAdmin: base.administrator,
  };
}

export function hasPermission(perms: RolePermissions, key: PermissionKey): boolean {
  return Boolean(perms.administrator || perms[key]);
}

export function canManageRole(
  actor: { isOwner: boolean; highestRolePos: number; perms: RolePermissions },
  targetRole: ServerRole
): boolean {
  if (actor.isOwner) return true;
  if (!hasPermission(actor.perms, 'manageRoles')) return false;
  return targetRole.position < actor.highestRolePos;
}

export function canManageTargetMember(
  actor: { isOwner: boolean; highestRolePos: number; uid: string },
  target: ServerMember,
  roles: ServerRole[],
  server: ServerDoc
): boolean {
  if (actor.uid === target.uid) return false;
  if (target.isOwner || target.uid === server.ownerId) return false;
  if (actor.isOwner) return true;
  const targetStats = computeMemberPermissions(target, server, roles);
  return targetStats.highestRolePos < actor.highestRolePos;
}

export async function writeServerAuditLog(params: {
  serverId: string;
  actorId: string;
  actorName: string;
  action: string;
  targetType: 'server' | 'channel' | 'category' | 'role' | 'member' | 'invite' | 'ban';
  targetName: string;
  details?: string;
}): Promise<void> {
  try {
    await addDoc(collection(db, `servers/${params.serverId}/audit_logs`), {
      actorId: params.actorId,
      actorName: params.actorName.slice(0, 64),
      action: params.action.slice(0, 80),
      targetType: params.targetType,
      targetName: params.targetName.slice(0, 80),
      details: (params.details || '').slice(0, 240),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Audit log write skipped:', err);
  }
}
