import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  X,
  Trash2,
  Copy,
  Shield,
  Plus,
  Search,
  Pencil,
  ArrowUp,
  ArrowDown,
  Crown,
  Link2,
  Users,
  Ban,
  ScrollText,
  Settings,
  AlertTriangle,
  Loader2,
  Check,
  ChevronRight,
  Lock,
} from 'lucide-react';
import { db, formatFirestoreTime, generateId, generateInviteCode } from '../lib/firebase';
import {
  DEFAULT_EVERYONE_PERMISSIONS,
  FULL_ADMIN_PERMISSIONS,
  Language,
  PermissionKey,
  PublicUser,
  RolePermissions,
  ServerAuditLog,
  ServerDoc,
  ServerMember,
  ServerRole,
} from '../types';
import {
  PERMISSION_KEYS,
  PERMISSION_LABELS,
  canManageRole,
  canManageTargetMember,
  computeMemberPermissions,
  hasPermission,
  normalizePermissions,
  writeServerAuditLog,
} from '../lib/permissions';
import { Avatar } from './Avatar';
import { NitroBadge } from './DasmanLogo';
import { t } from '../lib/i18n';

interface ServerSettingsModalProps {
  server: ServerDoc;
  currentUser: PublicUser;
  members: ServerMember[];
  roles: ServerRole[];
  usersMap: Record<string, PublicUser>;
  language: Language;
  initialTab?: SettingsTabKey;
  onClose: () => void;
  onServerDeleted: () => void;
}

export type SettingsTabKey = 'overview' | 'members' | 'roles' | 'invites' | 'bans' | 'audit_logs';

interface InviteRecord {
  code: string;
  serverId: string;
  serverName: string;
  createdBy: string;
  uses: number;
  createdAt?: unknown;
}

const PRESET_COLORS = [
  '#7C3AED',
  '#8B5CF6',
  '#EC4899',
  '#EF4444',
  '#F59E0B',
  '#10B981',
  '#06B6D4',
  '#3B82F6',
  '#A855F7',
  '#94A3B8',
];

export const ServerSettingsModal: React.FC<ServerSettingsModalProps> = ({
  server,
  currentUser,
  members,
  roles,
  usersMap,
  language,
  initialTab,
  onClose,
  onServerDeleted,
}) => {
  const isRtl = language === 'ar';
  const myMember = useMemo(
    () => members.find((m) => m.uid === currentUser.uid) || null,
    [members, currentUser.uid]
  );
  const myStats = useMemo(
    () => computeMemberPermissions(myMember, server, roles),
    [myMember, server, roles]
  );
  const isOwner = myStats.isOwner;
  const canManageServer = hasPermission(myStats.perms, 'manageServer');
  const canManageRoles = hasPermission(myStats.perms, 'manageRoles');
  const canKick = hasPermission(myStats.perms, 'kickMembers');
  const canBan = hasPermission(myStats.perms, 'banMembers');
  const canCreateInvites = hasPermission(myStats.perms, 'createInvites');
  const canViewAudit = canManageServer || canBan || canKick || canManageRoles;

  const defaultTab: SettingsTabKey =
    initialTab ||
    (canManageServer
      ? 'overview'
      : canManageRoles
        ? 'roles'
        : canCreateInvites
          ? 'invites'
          : canBan
            ? 'bans'
            : 'members');

  const [tab, setTab] = useState<SettingsTabKey>(defaultTab);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Overview state
  const [name, setName] = useState(server.name);
  const [description, setDescription] = useState(server.description || '');
  const [iconUrl, setIconUrl] = useState(server.iconUrl || '');
  const [inviteCode, setInviteCode] = useState(server.inviteCode);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Roles state (Screenshot 1 layout + full editor)
  const [roleSearch, setRoleSearch] = useState('');
  const [editingRoleId, setEditingRoleId] = useState<string | 'everyone' | null>(null);
  const [roleEditorTab, setRoleEditorTab] = useState<'display' | 'permissions'>('display');
  const [draftRoleName, setDraftRoleName] = useState('');
  const [draftRoleColor, setDraftRoleColor] = useState('#7C3AED');
  const [draftRoleHoist, setDraftRoleHoist] = useState(false);
  const [draftRolePerms, setDraftRolePerms] = useState<RolePermissions>({ ...DEFAULT_EVERYONE_PERMISSIONS });
  const [draftEveryonePerms, setDraftEveryonePerms] = useState<RolePermissions>(
    normalizePermissions(server.defaultPermissions)
  );

  // Invites, Bans, Audit Logs
  const [invites, setInvites] = useState<InviteRecord[]>([]);
  const [bans, setBans] = useState<Array<{ uid: string; blockerId?: string; createdAt?: unknown }>>([]);
  const [auditLogs, setAuditLogs] = useState<ServerAuditLog[]>([]);

  // Confirmations
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [transferTarget, setTransferTarget] = useState<ServerMember | null>(null);
  const [memberSearch, setMemberSearch] = useState('');

  useEffect(() => {
    setName(server.name);
    setDescription(server.description || '');
    setIconUrl(server.iconUrl || '');
    setInviteCode(server.inviteCode);
    setDraftEveryonePerms(normalizePermissions(server.defaultPermissions));
  }, [server]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const unsubBans = onSnapshot(
      collection(db, `servers/${server.id}/bans`),
      (snap) => {
        setBans(
          snap.docs.map((d) => ({
            uid: d.id,
            blockerId: d.data()?.blockerId,
            createdAt: d.data()?.createdAt,
          }))
        );
      },
      (err) => {
        console.warn('Bans listener:', err.message);
      }
    );

    const unsubInvites = onSnapshot(
      query(collection(db, 'invites'), where('serverId', '==', server.id), limit(50)),
      (snap) => {
        setInvites(
          snap.docs.map((d) => ({
            code: d.id,
            ...(d.data() as Omit<InviteRecord, 'code'>),
          }))
        );
      },
      (err) => {
        console.warn('Invites listener:', err.message);
      }
    );

    let unsubAudit = () => {};
    if (canViewAudit) {
      unsubAudit = onSnapshot(
        query(collection(db, `servers/${server.id}/audit_logs`), orderBy('createdAt', 'desc'), limit(50)),
        (snap) => {
          setAuditLogs(
            snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<ServerAuditLog, 'id'>),
            }))
          );
        },
        (err) => {
          console.warn('Audit logs listener:', err.message);
        }
      );
    }

    return () => {
      unsubBans();
      unsubInvites();
      unsubAudit();
    };
  }, [server.id, canViewAudit]);

  const showNotice = (msg: string) => {
    setError('');
    setNotice(msg);
    window.setTimeout(() => setNotice((c) => (c === msg ? '' : c)), 3000);
  };

  const showError = (err: unknown, fallback: string) => {
    setNotice('');
    const msg = err instanceof Error ? err.message : String(err || fallback);
    setError(msg || fallback);
  };

  const syncAffectedMembers = async (nextRoles: ServerRole[], nextDefaultPerms?: RolePermissions) => {
    const serverSnapshot: ServerDoc = {
      ...server,
      defaultPermissions: nextDefaultPerms ?? server.defaultPermissions,
    };
    const batch = writeBatch(db);
    let count = 0;
    for (const m of members) {
      if (m.uid === server.ownerId || m.isOwner) continue;
      const computed = computeMemberPermissions(m, serverSnapshot, nextRoles);
      batch.update(doc(db, `servers/${server.id}/members`, m.uid), {
        perms: computed.perms,
        highestRolePos: computed.highestRolePos,
        isAdmin: computed.isAdmin,
      });
      count++;
      if (count >= 450) break;
    }
    if (count > 0) await batch.commit();
  };

  const sortedRoles = useMemo(
    () => [...roles].sort((a, b) => b.position - a.position),
    [roles]
  );

  const filteredRoles = useMemo(() => {
    const q = roleSearch.trim().toLowerCase();
    if (!q) return sortedRoles;
    return sortedRoles.filter((r) => r.name.toLowerCase().includes(q));
  }, [sortedRoles, roleSearch]);

  const roleMemberCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const m of members) {
      for (const rid of m.roleIds || []) {
        counts[rid] = (counts[rid] || 0) + 1;
      }
    }
    return counts;
  }, [members]);

  const sortedMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return [...members]
      .filter((m) => {
        if (!q) return true;
        const u = usersMap[m.uid];
        return (
          (u?.displayName || '').toLowerCase().includes(q) ||
          (u?.username || '').toLowerCase().includes(q) ||
          (m.nickname || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const sa = computeMemberPermissions(a, server, roles);
        const sb = computeMemberPermissions(b, server, roles);
        if (sa.isOwner !== sb.isOwner) return sa.isOwner ? -1 : 1;
        if (sb.highestRolePos !== sa.highestRolePos) return sb.highestRolePos - sa.highestRolePos;
        const na = (a.nickname || usersMap[a.uid]?.displayName || a.uid).toLowerCase();
        const nb = (b.nickname || usersMap[b.uid]?.displayName || b.uid).toLowerCase();
        return na.localeCompare(nb);
      });
  }, [members, memberSearch, usersMap, server, roles]);

  const copyText = (val: string, label: string) => {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedCode(val);
    showNotice(`${t(language, 'inviteCopied')}: ${label}`);
    window.setTimeout(() => setCopiedCode((c) => (c === val ? null : c)), 1800);
  };

  // --- Handlers ---
  const handleSaveOverview = async () => {
    if (!canManageServer) {
      setError(t(language, 'noPermission'));
      return;
    }
    const cleanName = name.trim();
    if (!cleanName) return;
    setBusy(true);
    setError('');
    try {
      await updateDoc(doc(db, 'servers', server.id), {
        name: cleanName.slice(0, 80),
        description: description.slice(0, 300),
        iconUrl: iconUrl.trim().slice(0, 1000),
        updatedAt: serverTimestamp(),
      });
      await writeServerAuditLog({
        serverId: server.id,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        action: language === 'ar' ? 'تحديث إعدادات السيرفر' : 'Updated server overview',
        targetType: 'server',
        targetName: cleanName,
      });
      showNotice(language === 'ar' ? 'تم حفظ إعدادات السيرفر.' : 'Server settings saved.');
    } catch (err) {
      showError(err, 'Failed to save server settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateInvite = async () => {
    if (!canCreateInvites) {
      setError(t(language, 'noPermission'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const nextCode = generateInviteCode(8);
      await setDoc(doc(db, 'invites', nextCode), {
        code: nextCode,
        serverId: server.id,
        serverName: server.name,
        createdBy: currentUser.uid,
        uses: 0,
        createdAt: serverTimestamp(),
      });
      if (canManageServer) {
        await updateDoc(doc(db, 'servers', server.id), {
          inviteCode: nextCode,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        setInviteCode(nextCode);
      }
      await writeServerAuditLog({
        serverId: server.id,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        action: language === 'ar' ? 'إنشاء رابط دعوة' : 'Created invite',
        targetType: 'invite',
        targetName: nextCode,
      });
      showNotice(language === 'ar' ? `تم إنشاء كود الدعوة: ${nextCode}` : `Invite created: ${nextCode}`);
    } catch (err) {
      showError(err, 'Failed to create invite.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeInvite = async (code: string) => {
    if (!canManageServer && !canCreateInvites) return;
    setBusy(true);
    setError('');
    try {
      await deleteDoc(doc(db, 'invites', code));
      await writeServerAuditLog({
        serverId: server.id,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        action: language === 'ar' ? 'إلغاء رابط دعوة' : 'Revoked invite',
        targetType: 'invite',
        targetName: code,
      });
      showNotice(language === 'ar' ? 'تم إلغاء الدعوة.' : 'Invite revoked.');
    } catch (err) {
      showError(err, 'Failed to revoke invite.');
    } finally {
      setBusy(false);
    }
  };

  const openRoleEditor = (role: ServerRole) => {
    setError('');
    setEditingRoleId(role.id);
    setRoleEditorTab('display');
    setDraftRoleName(role.name);
    setDraftRoleColor(role.color || '#7C3AED');
    setDraftRoleHoist(Boolean(role.hoist));
    setDraftRolePerms(normalizePermissions(role.permissions));
  };

  const openEveryoneEditor = () => {
    setError('');
    setEditingRoleId('everyone');
    setRoleEditorTab('permissions');
    setDraftEveryonePerms(normalizePermissions(server.defaultPermissions));
  };

  const handleCreateRole = async () => {
    if (!canManageRoles) {
      setError(t(language, 'noPermission'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const roleId = generateId(12);
      const maxPos = sortedRoles.reduce((m, r) => Math.max(m, r.position || 0), 0);
      const safePos = isOwner ? maxPos + 1 : Math.max(1, Math.min(maxPos + 1, myStats.highestRolePos - 1));
      const newRoleName = language === 'ar' ? 'رتبة جديدة' : 'new role';
      const perms = { ...DEFAULT_EVERYONE_PERMISSIONS };
      await setDoc(doc(db, `servers/${server.id}/roles`, roleId), {
        name: newRoleName,
        color: PRESET_COLORS[sortedRoles.length % PRESET_COLORS.length],
        position: safePos,
        hoist: false,
        isDefault: false,
        permissions: perms,
        createdAt: serverTimestamp(),
      });
      await writeServerAuditLog({
        serverId: server.id,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        action: language === 'ar' ? 'إنشاء رتبة' : 'Created role',
        targetType: 'role',
        targetName: newRoleName,
      });
      setEditingRoleId(roleId);
      setRoleEditorTab('display');
      setDraftRoleName(newRoleName);
      setDraftRoleColor(PRESET_COLORS[sortedRoles.length % PRESET_COLORS.length]);
      setDraftRoleHoist(false);
      setDraftRolePerms(perms);
      showNotice(language === 'ar' ? 'تم إنشاء الرتبة الجديدة.' : 'Role created.');
    } catch (err) {
      showError(err, 'Failed to create role.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRole = async () => {
    if (!editingRoleId) return;
    setBusy(true);
    setError('');
    try {
      if (editingRoleId === 'everyone') {
        if (!canManageRoles && !canManageServer) {
          setError(t(language, 'noPermission'));
          setBusy(false);
          return;
        }
        await updateDoc(doc(db, 'servers', server.id), {
          defaultPermissions: draftEveryonePerms,
          updatedAt: serverTimestamp(),
        });
        await syncAffectedMembers(roles, draftEveryonePerms);
        await writeServerAuditLog({
          serverId: server.id,
          actorId: currentUser.uid,
          actorName: currentUser.displayName,
          action: language === 'ar' ? 'تعديل صلاحيات @everyone' : 'Updated @everyone permissions',
          targetType: 'role',
          targetName: '@everyone',
        });
        showNotice(language === 'ar' ? 'تم حفظ صلاحيات @everyone.' : 'Saved @everyone permissions.');
      } else {
        const target = roles.find((r) => r.id === editingRoleId);
        if (!target) {
          setBusy(false);
          return;
        }
        if (!canManageRole({ isOwner, highestRolePos: myStats.highestRolePos, perms: myStats.perms }, target)) {
          setError(language === 'ar' ? 'لا يمكنك تعديل رتبة مساوية أو أعلى من رتبتك.' : 'Cannot edit a role equal to or higher than yours.');
          setBusy(false);
          return;
        }
        const safePerms = { ...draftRolePerms };
        if (!isOwner && safePerms.administrator && !myStats.perms.administrator) {
          safePerms.administrator = false;
        }
        const cleanName = draftRoleName.trim().slice(0, 48) || target.name;
        await updateDoc(doc(db, `servers/${server.id}/roles`, target.id), {
          name: cleanName,
          color: draftRoleColor,
          hoist: draftRoleHoist,
          permissions: safePerms,
        });
        const updatedRoles = roles.map((r) =>
          r.id === target.id
            ? { ...r, name: cleanName, color: draftRoleColor, hoist: draftRoleHoist, permissions: safePerms }
            : r
        );
        await syncAffectedMembers(updatedRoles);
        await writeServerAuditLog({
          serverId: server.id,
          actorId: currentUser.uid,
          actorName: currentUser.displayName,
          action: language === 'ar' ? 'تعديل رتبة' : 'Updated role',
          targetType: 'role',
          targetName: cleanName,
        });
        showNotice(language === 'ar' ? 'تم حفظ الرتبة والصلاحيات.' : 'Role saved.');
      }
    } catch (err) {
      showError(err, 'Failed to save role.');
    } finally {
      setBusy(false);
    }
  };

  const handleMoveRole = async (role: ServerRole, direction: 'up' | 'down') => {
    const idx = sortedRoles.findIndex((r) => r.id === role.id);
    if (idx === -1) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= sortedRoles.length) return;
    const other = sortedRoles[swapIdx];
    const actor = { isOwner, highestRolePos: myStats.highestRolePos, perms: myStats.perms };
    if (!canManageRole(actor, role) || !canManageRole(actor, other)) {
      setError(language === 'ar' ? 'لا يمكنك تحريك رتبة أعلى أو مساوية لرتبتك.' : 'Cannot reorder roles above or equal to yours.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const reordered = [...sortedRoles];
      [reordered[idx], reordered[swapIdx]] = [reordered[swapIdx], reordered[idx]];
      const batch = writeBatch(db);
      const nextRoles: ServerRole[] = [];
      reordered.forEach((r, i) => {
        const nextPos = reordered.length - i;
        batch.update(doc(db, `servers/${server.id}/roles`, r.id), { position: nextPos });
        nextRoles.push({ ...r, position: nextPos });
      });
      await batch.commit();
      await syncAffectedMembers(nextRoles);
      showNotice(language === 'ar' ? 'تم تحديث ترتيب الرتب.' : 'Role order updated.');
    } catch (err) {
      showError(err, 'Failed to reorder roles.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRole = async (role: ServerRole) => {
    const actor = { isOwner, highestRolePos: myStats.highestRolePos, perms: myStats.perms };
    if (!canManageRole(actor, role)) {
      setError(language === 'ar' ? 'لا يمكنك حذف رتبة أعلى أو مساوية لرتبتك.' : 'Cannot delete a role higher than or equal to yours.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await deleteDoc(doc(db, `servers/${server.id}/roles`, role.id));
      const remaining = roles.filter((r) => r.id !== role.id);
      const batch = writeBatch(db);
      for (const m of members) {
        if (m.roleIds?.includes(role.id)) {
          const nextIds = m.roleIds.filter((id) => id !== role.id);
          const computed = computeMemberPermissions({ ...m, roleIds: nextIds }, server, remaining);
          batch.update(doc(db, `servers/${server.id}/members`, m.uid), {
            roleIds: nextIds,
            perms: computed.perms,
            highestRolePos: computed.highestRolePos,
            isAdmin: m.uid === server.ownerId ? true : computed.isAdmin,
          });
        }
      }
      await batch.commit();
      if (editingRoleId === role.id) setEditingRoleId(null);
      await writeServerAuditLog({
        serverId: server.id,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        action: language === 'ar' ? 'حذف رتبة' : 'Deleted role',
        targetType: 'role',
        targetName: role.name,
      });
      showNotice(language === 'ar' ? 'تم حذف الرتبة.' : 'Role deleted.');
    } catch (err) {
      showError(err, 'Failed to delete role.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAdmin = async (m: ServerMember) => {
    if (!isOwner || m.isOwner || m.uid === server.ownerId) return;
    setBusy(true);
    setError('');
    try {
      const nextAdmin = !m.isAdmin;
      const computed = computeMemberPermissions({ ...m, isAdmin: nextAdmin }, server, roles);
      await updateDoc(doc(db, `servers/${server.id}/members`, m.uid), {
        isAdmin: nextAdmin,
        perms: nextAdmin ? FULL_ADMIN_PERMISSIONS : computed.perms,
        highestRolePos: nextAdmin ? Math.max(computed.highestRolePos, 9000) : computed.highestRolePos,
      });
      await writeServerAuditLog({
        serverId: server.id,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        action: nextAdmin
          ? language === 'ar'
            ? 'منح صلاحية مسؤول'
            : 'Granted Admin'
          : language === 'ar'
            ? 'سحب صلاحية مسؤول'
            : 'Revoked Admin',
        targetType: 'member',
        targetName: usersMap[m.uid]?.displayName || m.uid,
      });
      showNotice(language === 'ar' ? 'تم تحديث صلاحية العضو.' : 'Member admin status updated.');
    } catch (err) {
      showError(err, 'Failed to update admin status.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleMemberRole = async (m: ServerMember, role: ServerRole) => {
    const actor = { isOwner, highestRolePos: myStats.highestRolePos, perms: myStats.perms };
    if (!canManageRole(actor, role)) {
      setError(language === 'ar' ? 'لا يمكنك تعديل رتبة أعلى أو مساوية لرتبتك.' : 'Cannot assign or remove a role >= yours.');
      return;
    }
    if (!isOwner && m.uid !== currentUser.uid && !canManageTargetMember({ isOwner, highestRolePos: myStats.highestRolePos, uid: currentUser.uid }, m, roles, server)) {
      setError(language === 'ar' ? 'لا يمكنك تعديل رتب عضو رتبته أعلى أو مساوية لرتبتك.' : 'Cannot modify roles of a higher-ranked member.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const has = m.roleIds.includes(role.id);
      const nextIds = has ? m.roleIds.filter((r) => r !== role.id) : [...m.roleIds, role.id].slice(0, 20);
      const computed = computeMemberPermissions({ ...m, roleIds: nextIds }, server, roles);
      await updateDoc(doc(db, `servers/${server.id}/members`, m.uid), {
        roleIds: nextIds,
        perms: computed.perms,
        highestRolePos: computed.highestRolePos,
        isAdmin: m.isOwner ? true : computed.isAdmin,
      });
      await writeServerAuditLog({
        serverId: server.id,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        action: has
          ? language === 'ar'
            ? `إزالة رتبة ${role.name}`
            : `Removed role ${role.name}`
          : language === 'ar'
            ? `منح رتبة ${role.name}`
            : `Assigned role ${role.name}`,
        targetType: 'member',
        targetName: usersMap[m.uid]?.displayName || m.uid,
      });
    } catch (err) {
      showError(err, 'Failed to update member roles.');
    } finally {
      setBusy(false);
    }
  };

  const handleKick = async (m: ServerMember) => {
    if (!canKick || !canManageTargetMember({ isOwner, highestRolePos: myStats.highestRolePos, uid: currentUser.uid }, m, roles, server)) return;
    setBusy(true);
    setError('');
    try {
      await deleteDoc(doc(db, `servers/${server.id}/members`, m.uid));
      await writeServerAuditLog({
        serverId: server.id,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        action: language === 'ar' ? 'طرد عضو' : 'Kicked member',
        targetType: 'member',
        targetName: usersMap[m.uid]?.displayName || m.uid,
      });
      showNotice(language === 'ar' ? 'تم طرد العضو.' : 'Member kicked.');
    } catch (err) {
      showError(err, 'Failed to kick member.');
    } finally {
      setBusy(false);
    }
  };

  const handleBan = async (m: ServerMember) => {
    if (!canBan || !canManageTargetMember({ isOwner, highestRolePos: myStats.highestRolePos, uid: currentUser.uid }, m, roles, server)) return;
    setBusy(true);
    setError('');
    try {
      await setDoc(doc(db, `servers/${server.id}/bans`, m.uid), {
        blockerId: currentUser.uid,
        blockedUid: m.uid,
        createdAt: serverTimestamp(),
      });
      await deleteDoc(doc(db, `servers/${server.id}/members`, m.uid));
      await writeServerAuditLog({
        serverId: server.id,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        action: language === 'ar' ? 'حظر عضو' : 'Banned member',
        targetType: 'ban',
        targetName: usersMap[m.uid]?.displayName || m.uid,
      });
      showNotice(language === 'ar' ? 'تم حظر العضو.' : 'Member banned.');
    } catch (err) {
      showError(err, 'Failed to ban member.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnban = async (uid: string) => {
    if (!canBan) return;
    setBusy(true);
    setError('');
    try {
      await deleteDoc(doc(db, `servers/${server.id}/bans`, uid));
      await writeServerAuditLog({
        serverId: server.id,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        action: language === 'ar' ? 'رفع حظر' : 'Unbanned user',
        targetType: 'ban',
        targetName: usersMap[uid]?.displayName || uid,
      });
      showNotice(language === 'ar' ? 'تم رفع الحظر.' : 'User unbanned.');
    } catch (err) {
      showError(err, 'Failed to unban user.');
    } finally {
      setBusy(false);
    }
  };

  const handleTransferOwnership = async () => {
    if (!isOwner || !transferTarget) return;
    setBusy(true);
    setError('');
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'servers', server.id), {
        ownerId: transferTarget.uid,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, `servers/${server.id}/members`, transferTarget.uid), {
        isOwner: true,
        isAdmin: true,
        highestRolePos: 9999,
        perms: FULL_ADMIN_PERMISSIONS,
      });
      batch.update(doc(db, `servers/${server.id}/members`, currentUser.uid), {
        isOwner: false,
        isAdmin: true,
        highestRolePos: 9000,
        perms: FULL_ADMIN_PERMISSIONS,
      });
      await batch.commit();
      await writeServerAuditLog({
        serverId: server.id,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        action: language === 'ar' ? 'نقل ملكية السيرفر' : 'Transferred ownership',
        targetType: 'server',
        targetName: usersMap[transferTarget.uid]?.displayName || transferTarget.uid,
      });
      setTransferTarget(null);
      showNotice(language === 'ar' ? 'تم نقل ملكية السيرفر بنجاح.' : 'Ownership transferred.');
      onClose();
    } catch (err) {
      showError(err, 'Failed to transfer ownership.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteServer = async () => {
    if (!isOwner) return;
    if (deleteConfirmName.trim() !== server.name.trim()) {
      setError(
        language === 'ar'
          ? 'اكتب اسم السيرفر بدقة لتأكيد الحذف.'
          : 'Type the exact server name to confirm deletion.'
      );
      return;
    }
    setBusy(true);
    setError('');
    try {
      await deleteDoc(doc(db, 'servers', server.id));
      onServerDeleted();
      onClose();
    } catch (err) {
      showError(err, 'Failed to delete server.');
    } finally {
      setBusy(false);
    }
  };

  const editingRole =
    editingRoleId && editingRoleId !== 'everyone'
      ? roles.find((r) => r.id === editingRoleId) || null
      : null;

  const canEditSelectedRole =
    editingRoleId === 'everyone'
      ? canManageRoles || canManageServer
      : editingRole
        ? canManageRole({ isOwner, highestRolePos: myStats.highestRolePos, perms: myStats.perms }, editingRole)
        : false;

  const navGroups: Array<{
    title: string;
    items: Array<{ key: SettingsTabKey; label: string; icon: React.ReactNode; show: boolean }>;
  }> = [
    {
      title: server.name.toUpperCase(),
      items: [
        { key: 'overview', label: t(language, 'overview'), icon: <Settings className="w-4 h-4" />, show: canManageServer },
      ],
    },
    {
      title: language === 'ar' ? 'الأعضاء والصلاحيات' : 'PEOPLE',
      items: [
        { key: 'members', label: t(language, 'members'), icon: <Users className="w-4 h-4" />, show: true },
        { key: 'roles', label: t(language, 'roles'), icon: <Shield className="w-4 h-4" />, show: canManageRoles || true },
        { key: 'invites', label: t(language, 'invites'), icon: <Link2 className="w-4 h-4" />, show: canCreateInvites || canManageServer },
      ],
    },
    {
      title: language === 'ar' ? 'الإشراف والأمان' : 'MODERATION',
      items: [
        { key: 'bans', label: t(language, 'bans'), icon: <Ban className="w-4 h-4" />, show: canBan },
        { key: 'audit_logs', label: t(language, 'auditLog'), icon: <ScrollText className="w-4 h-4" />, show: canViewAudit },
      ],
    },
  ];

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 flex bg-[#1A1B22] dark:bg-[#1A1B22] text-zinc-100 animate-panel-in"
    >
      {/* Left Navigation Sidebar (Screenshot 1) */}
      <aside className="w-56 md:w-60 shrink-0 bg-[#111216] border-e border-zinc-800/90 p-3 flex flex-col overflow-y-auto">
        <div className="flex-1 space-y-5 pt-2">
          {navGroups.map((group) => {
            const visible = group.items.filter((i) => i.show);
            if (!visible.length) return null;
            return (
              <div key={group.title} className="space-y-1">
                <div className="px-3 pb-1 text-[10px] font-bold tracking-wider text-zinc-500 truncate">
                  {group.title}
                </div>
                {visible.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setTab(item.key);
                      setError('');
                      setEditingRoleId(null);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                      tab === item.key
                        ? 'bg-[#2B2D3A] text-white'
                        : 'text-zinc-400 hover:bg-[#1C1E26] hover:text-zinc-200'
                    }`}
                  >
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </button>
                ))}
              </div>
            );
          })}
        </div>

        {isOwner && (
          <div className="pt-4 border-t border-zinc-800/80 space-y-1">
            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(true)}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-rose-400 hover:bg-rose-500/15 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              <span>{t(language, 'deleteServer')}</span>
            </button>
          </div>
        )}
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto bg-[#1B1D24] relative">
        <div className="max-w-4xl mx-auto p-6 sm:p-10 space-y-6">
          {/* Header with ESC close circle (Screenshot 1) */}
          <div className="flex items-start justify-between gap-4 border-b border-zinc-800/90 pb-4">
            <div>
              <h2 className="text-xl font-bold text-white">
                {tab === 'overview' && t(language, 'overview')}
                {tab === 'members' && t(language, 'members')}
                {tab === 'roles' && t(language, 'roles')}
                {tab === 'invites' && t(language, 'invites')}
                {tab === 'bans' && t(language, 'bans')}
                {tab === 'audit_logs' && t(language, 'auditLog')}
              </h2>
              <p className="text-xs text-zinc-400 mt-1">
                {tab === 'roles'
                  ? language === 'ar'
                    ? 'استخدم الرتب لتنظيم الأعضاء ومنح الصلاحيات وتلوين الأسماء.'
                    : 'Use roles to group your server members and assign permissions.'
                  : server.name}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex flex-col items-center gap-1 text-zinc-400 hover:text-white shrink-0"
              title="ESC"
            >
              <span className="w-9 h-9 rounded-full border border-zinc-600 hover:border-zinc-300 flex items-center justify-center transition-colors">
                <X className="w-4 h-4" />
              </span>
              <span className="text-[10px] font-bold tracking-wider">ESC</span>
            </button>
          </div>

          {/* Alerts */}
          {error && (
            <div className="px-4 py-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {error}
              </span>
              <button type="button" onClick={() => setError('')}>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {notice && (
            <div className="px-4 py-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-300 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              {notice}
            </div>
          )}

          {/* OVERVIEW */}
          {tab === 'overview' && (
            <div className="space-y-5 max-w-2xl">
              <div className="flex items-center gap-4">
                <div className="w-20 h-20 rounded-2xl bg-[#111216] border border-zinc-800 overflow-hidden flex items-center justify-center shrink-0">
                  {iconUrl ? (
                    <img src={iconUrl} alt={name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-xl font-extrabold text-violet-400">
                      {(name || 'S').slice(0, 2).toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="flex-1 space-y-1">
                  <label className="text-xs font-semibold text-zinc-400">
                    {language === 'ar' ? 'رابط صورة السيرفر' : 'Server Icon URL'}
                  </label>
                  <input
                    dir="ltr"
                    value={iconUrl}
                    onChange={(e) => setIconUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full px-3 py-2.5 rounded-lg bg-[#111216] border border-zinc-700 text-sm text-white focus:border-violet-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-zinc-400">{t(language, 'serverName')}</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg bg-[#111216] border border-zinc-700 text-sm text-white focus:border-violet-500 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-zinc-400">{t(language, 'serverDesc')}</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg bg-[#111216] border border-zinc-700 text-sm text-white focus:border-violet-500 focus:outline-none"
                />
              </div>

              <div className="p-4 rounded-xl bg-[#111216] border border-zinc-800 space-y-2.5">
                <div className="text-xs font-semibold text-zinc-400">{t(language, 'inviteCode')}</div>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="flex-1 min-w-[140px] px-3 py-2 rounded-lg bg-[#1B1D24] border border-zinc-800 font-mono-tabular text-sm text-violet-300">
                    {inviteCode}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText(inviteCode, inviteCode)}
                    className="px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedCode === inviteCode ? 'Copied' : t(language, 'copyInvite')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleCreateInvite}
                    className="px-3 py-2 rounded-lg bg-zinc-700 hover:bg-zinc-600 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {language === 'ar' ? 'تجديد الكود' : 'Regenerate'}
                  </button>
                </div>
              </div>

              <button
                type="button"
                disabled={busy || !canManageServer}
                onClick={handleSaveOverview}
                className="px-6 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{t(language, 'saveChanges')}</span>
              </button>
            </div>
          )}

          {/* ROLES (Matching Screenshot 1!) */}
          {tab === 'roles' && !editingRoleId && (
            <div className="space-y-5">
              {/* Default Permissions Card */}
              <button
                type="button"
                onClick={openEveryoneEditor}
                className="w-full p-4 rounded-xl bg-[#252731] hover:bg-[#2C2E3A] border border-zinc-700/60 flex items-center justify-between gap-3 text-start transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-zinc-700/60 flex items-center justify-center text-zinc-200">
                    <Users className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-white">{t(language, 'defaultPermissions')}</div>
                    <div className="text-xs text-zinc-400">
                      {language === 'ar'
                        ? '@everyone · تُطبق على جميع أعضاء السيرفر'
                        : '@everyone · applies to all server members'}
                    </div>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 text-zinc-400 ${isRtl ? 'rotate-180' : ''}`} />
              </button>

              {/* Search + Purple Create Role Button */}
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex-1 min-w-[200px] relative">
                  <Search className="w-4 h-4 text-zinc-400 absolute top-1/2 -translate-y-1/2 start-3" />
                  <input
                    value={roleSearch}
                    onChange={(e) => setRoleSearch(e.target.value)}
                    placeholder={t(language, 'searchRoles')}
                    className="w-full ps-9 pe-3 py-2.5 rounded-lg bg-[#111216] border border-zinc-700/80 text-sm text-white placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
                  />
                </div>
                {canManageRoles && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleCreateRole}
                    className="px-4 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-1.5"
                  >
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                    <span>{t(language, 'createRole')}</span>
                  </button>
                )}
              </div>

              <p className="text-xs text-zinc-400">
                {language === 'ar'
                  ? 'يستخدم الأعضاء لون أعلى رتبة لديهم في القائمة. لا يمكن تعديل أو حذف رتبة أعلى أو مساوية لرتبتك.'
                  : 'Members use the color of the highest role they have on this list. You cannot edit roles above or equal to yours.'}
              </p>

              {/* Role Table */}
              <div className="space-y-1">
                <div className="flex items-center justify-between px-4 pb-2 text-[11px] font-bold tracking-wider text-zinc-500 border-b border-zinc-800/80">
                  <span>
                    {language === 'ar' ? `الرتب — ${filteredRoles.length}` : `ROLES — ${filteredRoles.length}`}
                  </span>
                  <span className="pe-24">{language === 'ar' ? 'الأعضاء' : 'MEMBERS'}</span>
                </div>

                {filteredRoles.length === 0 ? (
                  <div className="py-10 text-center text-xs text-zinc-500">
                    {language === 'ar' ? 'لا توجد رتب بعد. أنشئ رتبتك الأولى!' : 'No custom roles yet.'}
                  </div>
                ) : (
                  filteredRoles.map((r, idx) => {
                    const editable = canManageRole(
                      { isOwner, highestRolePos: myStats.highestRolePos, perms: myStats.perms },
                      r
                    );
                    const count = roleMemberCounts[r.id] || 0;
                    return (
                      <div
                        key={r.id}
                        className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg hover:bg-[#252731] border-b border-zinc-800/60 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                            style={{ backgroundColor: `${r.color}28`, color: r.color }}
                          >
                            <Shield className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold truncate flex items-center gap-1.5" style={{ color: r.color }}>
                              {r.name}
                              {!editable && !isOwner && <Lock className="w-3 h-3 text-zinc-500" />}
                            </div>
                            {r.permissions?.administrator && (
                              <span className="text-[10px] text-amber-400">Administrator</span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <span className="text-xs text-zinc-400 font-mono-tabular flex items-center gap-1 min-w-[44px] justify-end">
                            <span>{count}</span>
                            <Users className="w-3.5 h-3.5" />
                          </span>

                          <div className="flex items-center gap-1">
                            {editable && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy || idx === 0}
                                  onClick={() => handleMoveRole(r, 'up')}
                                  title={t(language, 'moveUp')}
                                  className="p-1.5 rounded-full bg-[#111216] hover:bg-zinc-700 text-zinc-400 hover:text-white disabled:opacity-30"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={busy || idx === filteredRoles.length - 1}
                                  onClick={() => handleMoveRole(r, 'down')}
                                  title={t(language, 'moveDown')}
                                  className="p-1.5 rounded-full bg-[#111216] hover:bg-zinc-700 text-zinc-400 hover:text-white disabled:opacity-30"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => openRoleEditor(r)}
                              title={t(language, 'edit')}
                              className="p-2 rounded-full bg-[#111216] hover:bg-violet-600 text-zinc-300 hover:text-white transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {editable && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDeleteRole(r)}
                                title={t(language, 'delete')}
                                className="p-2 rounded-full bg-[#111216] hover:bg-rose-600 text-zinc-400 hover:text-white transition-colors disabled:opacity-40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* ROLE EDITOR (@everyone OR SPECIFIC ROLE) */}
          {tab === 'roles' && editingRoleId && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setEditingRoleId(null)}
                  className="text-xs font-semibold text-violet-400 hover:underline"
                >
                  {language === 'ar' ? '← العودة لقائمة الرتب' : '← Back to Roles'}
                </button>
                <div className="flex items-center gap-2">
                  {editingRole && canEditSelectedRole && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDeleteRole(editingRole)}
                      className="px-3 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white text-xs font-semibold"
                    >
                      {t(language, 'delete')}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy || !canEditSelectedRole}
                    onClick={handleSaveRole}
                    className="px-4 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{t(language, 'saveChanges')}</span>
                  </button>
                </div>
              </div>

              {editingRoleId !== 'everyone' && (
                <div className="flex gap-2 border-b border-zinc-800 pb-2">
                  <button
                    type="button"
                    onClick={() => setRoleEditorTab('display')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      roleEditorTab === 'display' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:bg-zinc-800'
                    }`}
                  >
                    {t(language, 'display')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRoleEditorTab('permissions')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      roleEditorTab === 'permissions' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:bg-zinc-800'
                    }`}
                  >
                    {t(language, 'permissions')}
                  </button>
                </div>
              )}

              {!canEditSelectedRole && (
                <div className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5" />
                  <span>
                    {language === 'ar'
                      ? 'وضع القراءة فقط — هذه الرتبة أعلى أو مساوية لرتبتك.'
                      : 'Read-only — this role is equal to or higher than your highest role.'}
                  </span>
                </div>
              )}

              {editingRoleId !== 'everyone' && roleEditorTab === 'display' && (
                <div className="space-y-4 max-w-xl">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-zinc-400">
                      {language === 'ar' ? 'اسم الرتبة' : 'Role Name'}
                    </label>
                    <input
                      disabled={!canEditSelectedRole}
                      value={draftRoleName}
                      onChange={(e) => setDraftRoleName(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg bg-[#111216] border border-zinc-700 text-sm text-white disabled:opacity-50"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-zinc-400">
                      {language === 'ar' ? 'لون الرتبة' : 'Role Color'}
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      {PRESET_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          disabled={!canEditSelectedRole}
                          onClick={() => setDraftRoleColor(c)}
                          className={`w-7 h-7 rounded-lg transition-transform ${
                            draftRoleColor.toLowerCase() === c.toLowerCase() ? 'ring-2 ring-white scale-110' : ''
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                      <input
                        type="color"
                        disabled={!canEditSelectedRole}
                        value={draftRoleColor}
                        onChange={(e) => setDraftRoleColor(e.target.value)}
                        className="w-8 h-8 rounded bg-transparent cursor-pointer"
                      />
                    </div>
                  </div>

                  <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#111216] border border-zinc-800 cursor-pointer">
                    <div>
                      <div className="text-sm font-semibold text-white">{t(language, 'hoistRole')}</div>
                      <div className="text-xs text-zinc-400">
                        {language === 'ar'
                          ? 'إظهار الأعضاء تحت عنوان هذه الرتبة في القائمة اليمنى.'
                          : 'Group online members under this role header in the members list.'}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      disabled={!canEditSelectedRole}
                      checked={draftRoleHoist}
                      onChange={(e) => setDraftRoleHoist(e.target.checked)}
                      className="w-4 h-4 accent-violet-600"
                    />
                  </label>
                </div>
              )}

              {(editingRoleId === 'everyone' || roleEditorTab === 'permissions') && (
                <div className="divide-y divide-zinc-800/80 rounded-xl bg-[#111216] border border-zinc-800 overflow-hidden">
                  {PERMISSION_KEYS.map((permKey: PermissionKey) => {
                    const meta = PERMISSION_LABELS[permKey];
                    const currentMap = editingRoleId === 'everyone' ? draftEveryonePerms : draftRolePerms;
                    const checked = Boolean(currentMap[permKey]);
                    const lockedAdmin =
                      permKey === 'administrator' && !isOwner && !myStats.perms.administrator;
                    const disabled = !canEditSelectedRole || lockedAdmin;
                    return (
                      <div
                        key={permKey}
                        className="flex items-center justify-between gap-4 px-4 py-3.5 hover:bg-[#191B22]"
                      >
                        <div className="min-w-0">
                          <div className={`text-sm font-semibold ${meta.danger ? 'text-rose-400' : 'text-white'}`}>
                            {language === 'ar' ? meta.ar : meta.en}
                          </div>
                          <div className="text-xs text-zinc-400">
                            {language === 'ar' ? meta.descAr : meta.descEn}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => {
                            if (editingRoleId === 'everyone') {
                              setDraftEveryonePerms((prev) => ({ ...prev, [permKey]: !prev[permKey] }));
                            } else {
                              setDraftRolePerms((prev) => ({ ...prev, [permKey]: !prev[permKey] }));
                            }
                          }}
                          className={`w-11 h-6 rounded-full transition-colors relative shrink-0 disabled:opacity-40 ${
                            checked ? 'bg-violet-600' : 'bg-zinc-700'
                          }`}
                        >
                          <span
                            className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${
                              checked ? 'start-[22px]' : 'start-0.5'
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* MEMBERS */}
          {tab === 'members' && (
            <div className="space-y-4">
              <div className="relative">
                <Search className="w-4 h-4 text-zinc-400 absolute top-1/2 -translate-y-1/2 start-3" />
                <input
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder={language === 'ar' ? 'بحث في الأعضاء...' : 'Search members...'}
                  className="w-full ps-9 pe-3 py-2.5 rounded-lg bg-[#111216] border border-zinc-700 text-sm text-white"
                />
              </div>

              <div className="space-y-2">
                {sortedMembers.map((m) => {
                  const u = usersMap[m.uid];
                  const topRole = sortedRoles.find((r) => m.roleIds?.includes(r.id));
                  const canActOnMember = canManageTargetMember(
                    { isOwner, highestRolePos: myStats.highestRolePos, uid: currentUser.uid },
                    m,
                    roles,
                    server
                  );
                  return (
                    <div
                      key={m.uid}
                      className="p-3.5 rounded-xl bg-[#111216] border border-zinc-800 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar src={u?.avatarUrl} name={u?.displayName || m.uid} size={36} />
                          <div className="min-w-0">
                            <div
                              className="text-sm font-bold flex items-center gap-1.5 truncate"
                              style={{ color: topRole?.color }}
                            >
                              <span className="truncate">{m.nickname || u?.displayName || m.uid}</span>
                              {u?.nitroActive && <NitroBadge size={12} />}
                              {(m.isOwner || m.uid === server.ownerId) && (
                                <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                              )}
                              {!(m.isOwner || m.uid === server.ownerId) && m.isAdmin && (
                                <Shield className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                              )}
                            </div>
                            <div className="text-[11px] text-zinc-500 font-mono-tabular">
                              @{u?.username || 'member'}
                            </div>
                          </div>
                        </div>

                        {!(m.isOwner || m.uid === server.ownerId) && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {isOwner && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleToggleAdmin(m)}
                                  className="px-2.5 py-1 rounded-md text-xs bg-violet-600/20 text-violet-300 hover:bg-violet-600 hover:text-white"
                                >
                                  {m.isAdmin
                                    ? language === 'ar'
                                      ? 'سحب Admin'
                                      : 'Revoke Admin'
                                    : language === 'ar'
                                      ? 'تعيين Admin'
                                      : 'Make Admin'}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setTransferTarget(m)}
                                  className="px-2.5 py-1 rounded-md text-xs bg-amber-500/15 text-amber-300 hover:bg-amber-600 hover:text-white"
                                >
                                  {t(language, 'transferOwnership')}
                                </button>
                              </>
                            )}
                            {canKick && canActOnMember && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleKick(m)}
                                className="px-2.5 py-1 rounded-md text-xs bg-zinc-700 hover:bg-amber-600 text-zinc-200 hover:text-white"
                              >
                                {t(language, 'kick')}
                              </button>
                            )}
                            {canBan && canActOnMember && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleBan(m)}
                                className="px-2.5 py-1 rounded-md text-xs bg-rose-500/15 text-rose-400 hover:bg-rose-600 hover:text-white"
                              >
                                {t(language, 'ban')}
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {sortedRoles.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {sortedRoles.map((r) => {
                            const assigned = (m.roleIds || []).includes(r.id);
                            const canToggle = canManageRole(
                              { isOwner, highestRolePos: myStats.highestRolePos, perms: myStats.perms },
                              r
                            );
                            return (
                              <button
                                key={r.id}
                                type="button"
                                disabled={busy || !canToggle}
                                onClick={() => handleToggleMemberRole(m, r)}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-medium border flex items-center gap-1.5 transition-colors disabled:opacity-45 ${
                                  assigned
                                    ? 'border-transparent text-white'
                                    : 'border-zinc-700 text-zinc-400 hover:border-zinc-500'
                                }`}
                                style={assigned ? { backgroundColor: r.color } : undefined}
                              >
                                <span
                                  className="w-2 h-2 rounded-full"
                                  style={{ backgroundColor: assigned ? '#fff' : r.color }}
                                />
                                <span>{r.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* INVITES */}
          {tab === 'invites' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-zinc-400">
                  {language === 'ar'
                    ? 'أنشئ روابط وأكواد دعوة للانضمام المباشر إلى السيرفر.'
                    : 'Create and revoke active invite codes for this server.'}
                </p>
                {canCreateInvites && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleCreateInvite}
                    className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t(language, 'createInvite')}</span>
                  </button>
                )}
              </div>

              {invites.length === 0 ? (
                <p className="text-xs text-zinc-500 py-6 text-center">
                  {language === 'ar' ? 'لا توجد دعوات نشطة.' : 'No active invites.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {invites.map((inv) => {
                    const shareUrl = `${window.location.origin}/invite/${inv.code}`;
                    return (
                      <div
                        key={inv.code}
                        className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#111216] border border-zinc-800"
                      >
                        <div className="min-w-0">
                          <div className="font-mono-tabular text-sm font-bold text-violet-400">{inv.code}</div>
                          <div className="text-[11px] text-zinc-500">
                            {t(language, 'uses')}: {inv.uses || 0} ·{' '}
                            {usersMap[inv.createdBy]?.displayName || inv.createdBy}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => copyText(inv.code, inv.code)}
                            className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-violet-600 text-xs text-zinc-200 hover:text-white flex items-center gap-1"
                          >
                            <Copy className="w-3 h-3" />
                            <span>{t(language, 'copyInvite')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => copyText(shareUrl, shareUrl)}
                            className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-violet-600 text-xs text-zinc-200 hover:text-white flex items-center gap-1"
                          >
                            <Link2 className="w-3 h-3" />
                            <span>{t(language, 'copyLink')}</span>
                          </button>
                          {(canManageServer || inv.createdBy === currentUser.uid) && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleRevokeInvite(inv.code)}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-600 text-rose-400 hover:text-white text-xs"
                            >
                              {t(language, 'revoke')}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* BANS */}
          {tab === 'bans' && (
            <div className="space-y-2">
              {bans.length === 0 ? (
                <p className="text-sm text-zinc-500 py-8 text-center">
                  {language === 'ar' ? 'لا يوجد أعضاء محظورون.' : 'No banned users.'}
                </p>
              ) : (
                bans.map((b) => (
                  <div
                    key={b.uid}
                    className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#111216] border border-zinc-800"
                  >
                    <div className="flex items-center gap-2.5">
                      <Avatar src={usersMap[b.uid]?.avatarUrl} name={usersMap[b.uid]?.displayName || b.uid} size={34} />
                      <div>
                        <div className="text-sm font-semibold text-white">
                          {usersMap[b.uid]?.displayName || b.uid}
                        </div>
                        <div className="text-[11px] text-zinc-500 font-mono-tabular">
                          @{usersMap[b.uid]?.username || b.uid}
                        </div>
                      </div>
                    </div>
                    {canBan && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleUnban(b.uid)}
                        className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold disabled:opacity-50"
                      >
                        {t(language, 'unban')}
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {/* AUDIT LOGS */}
          {tab === 'audit_logs' && (
            <div className="space-y-2">
              {auditLogs.length === 0 ? (
                <p className="text-sm text-zinc-500 py-8 text-center">{t(language, 'noAuditLogs')}</p>
              ) : (
                auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-[#111216] border border-zinc-800"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white">
                        <span className="text-violet-400">{log.actorName}</span> · {log.action}{' '}
                        <span className="text-zinc-300 font-mono-tabular">({log.targetName})</span>
                      </div>
                      {log.details && <div className="text-[11px] text-zinc-500 mt-0.5">{log.details}</div>}
                    </div>
                    <span className="text-[10px] text-zinc-500 font-mono-tabular shrink-0">
                      {formatFirestoreTime(log.createdAt)}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </main>

      {/* Delete Server Confirmation Modal */}
      {confirmDeleteOpen && (
        <div className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#15161C] border border-rose-500/40 p-6 space-y-4 shadow-2xl">
            <h3 className="text-lg font-bold text-rose-400">{t(language, 'deleteServer')}</h3>
            <p className="text-xs text-zinc-300 leading-relaxed">{t(language, 'confirmDeleteServer')}</p>
            <div className="text-xs text-zinc-400">
              {language === 'ar' ? `اكتب "${server.name}" للتأكيد:` : `Type "${server.name}" to confirm:`}
            </div>
            <input
              value={deleteConfirmName}
              onChange={(e) => setDeleteConfirmName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0D0E12] border border-zinc-700 text-sm text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteOpen(false);
                  setDeleteConfirmName('');
                }}
                className="px-4 py-2 rounded-lg text-xs text-zinc-400 hover:bg-zinc-800"
              >
                {t(language, 'cancel')}
              </button>
              <button
                type="button"
                disabled={busy || deleteConfirmName.trim() !== server.name.trim()}
                onClick={handleDeleteServer}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-xs font-semibold"
              >
                {t(language, 'deleteServer')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Transfer Ownership Confirmation Modal */}
      {transferTarget && (
        <div className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#15161C] border border-amber-500/40 p-6 space-y-4 shadow-2xl">
            <h3 className="text-lg font-bold text-amber-400">{t(language, 'transferOwnership')}</h3>
            <p className="text-xs text-zinc-300 leading-relaxed">{t(language, 'confirmTransfer')}</p>
            <div className="flex items-center gap-3 p-3 rounded-xl bg-[#0D0E12] border border-zinc-800">
              <Avatar
                src={usersMap[transferTarget.uid]?.avatarUrl}
                name={usersMap[transferTarget.uid]?.displayName || transferTarget.uid}
                size={36}
              />
              <div>
                <div className="text-sm font-bold text-white">
                  {usersMap[transferTarget.uid]?.displayName || transferTarget.uid}
                </div>
                <div className="text-xs text-zinc-500 font-mono-tabular">
                  @{usersMap[transferTarget.uid]?.username || 'member'}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTransferTarget(null)}
                className="px-4 py-2 rounded-lg text-xs text-zinc-400 hover:bg-zinc-800"
              >
                {t(language, 'cancel')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleTransferOwnership}
                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white text-xs font-semibold"
              >
                {t(language, 'transferOwnership')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
