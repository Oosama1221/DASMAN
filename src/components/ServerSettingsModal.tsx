import React, { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { X, Trash2, Copy, Shield, Plus } from 'lucide-react';
import { db, generateId, generateInviteCode } from '../lib/firebase';
import {
  Language,
  PublicUser,
  ServerDoc,
  ServerMember,
  ServerRole,
} from '../types';
import { Avatar } from './Avatar';
import { t } from '../lib/i18n';

interface ServerSettingsModalProps {
  server: ServerDoc;
  currentUser: PublicUser;
  members: ServerMember[];
  roles: ServerRole[];
  usersMap: Record<string, PublicUser>;
  language: Language;
  onClose: () => void;
  onServerDeleted: () => void;
}

export const ServerSettingsModal: React.FC<ServerSettingsModalProps> = ({
  server,
  currentUser,
  members,
  roles,
  usersMap,
  language,
  onClose,
  onServerDeleted,
}) => {
  const [tab, setTab] = useState<'overview' | 'roles' | 'members' | 'bans'>('overview');
  const [name, setName] = useState(server.name);
  const [description, setDescription] = useState(server.description || '');
  const [iconUrl, setIconUrl] = useState(server.iconUrl || '');
  const [inviteCode, setInviteCode] = useState(server.inviteCode);
  const [copied, setCopied] = useState(false);

  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleColor, setNewRoleColor] = useState('#8b5cf6');
  const [bans, setBans] = useState<Array<{ uid: string }>>([]);

  const isOwner = server.ownerId === currentUser.uid;

  useEffect(() => {
    const unsub = onSnapshot(collection(db, `servers/${server.id}/bans`), (snap) => {
      setBans(snap.docs.map((d) => ({ uid: d.id })));
    });
    return () => unsub();
  }, [server.id]);

  const handleSaveOverview = async () => {
    await updateDoc(doc(db, 'servers', server.id), {
      name: name.trim() || server.name,
      description: description.slice(0, 300),
      iconUrl: iconUrl.trim().slice(0, 1000),
      inviteCode,
      updatedAt: serverTimestamp(),
    });
    onClose();
  };

  const handleRegenerateInvite = async () => {
    const nextCode = generateInviteCode(8);
    await setDoc(doc(db, 'invites', nextCode), {
      code: nextCode,
      serverId: server.id,
      serverName: server.name,
      createdBy: currentUser.uid,
      uses: 0,
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'servers', server.id), { inviteCode: nextCode, updatedAt: serverTimestamp() });
    setInviteCode(nextCode);
  };

  const handleCreateRole = async () => {
    if (!newRoleName.trim()) return;
    const roleId = generateId(12);
    await setDoc(doc(db, `servers/${server.id}/roles`, roleId), {
      name: newRoleName.trim().slice(0, 48),
      color: newRoleColor,
      position: roles.length + 1,
      isDefault: false,
      permissions: {
        administrator: false,
        manageServer: false,
        manageChannels: false,
        manageRoles: false,
        manageMessages: false,
        kickMembers: false,
        banMembers: false,
        sendMessages: true,
        connectVoice: true,
        mentionEveryone: false,
      },
      createdAt: serverTimestamp(),
    });
    setNewRoleName('');
  };

  const handleToggleAdmin = async (m: ServerMember) => {
    if (m.isOwner) return;
    await updateDoc(doc(db, `servers/${server.id}/members`, m.uid), { isAdmin: !m.isAdmin });
  };

  const handleToggleMemberRole = async (m: ServerMember, roleId: string) => {
    const has = m.roleIds.includes(roleId);
    const next = has ? m.roleIds.filter((r) => r !== roleId) : [...m.roleIds, roleId];
    await updateDoc(doc(db, `servers/${server.id}/members`, m.uid), { roleIds: next.slice(0, 20) });
  };

  const handleKick = async (uid: string) => {
    await deleteDoc(doc(db, `servers/${server.id}/members`, uid));
  };

  const handleBan = async (uid: string) => {
    await setDoc(doc(db, `servers/${server.id}/bans`, uid), {
      blockerId: currentUser.uid,
      blockedUid: uid,
      createdAt: serverTimestamp(),
    });
    await deleteDoc(doc(db, `servers/${server.id}/members`, uid));
  };

  const handleUnban = async (uid: string) => {
    await deleteDoc(doc(db, `servers/${server.id}/bans`, uid));
  };

  const handleDeleteServer = async () => {
    if (!isOwner) return;
    await deleteDoc(doc(db, 'servers', server.id));
    onServerDeleted();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex bg-white dark:bg-[#131419] text-zinc-900 dark:text-zinc-100 animate-panel-in">
      <aside className="w-56 shrink-0 bg-zinc-100 dark:bg-[#0E0F13] border-e border-zinc-200 dark:border-zinc-800 p-4 space-y-1">
        <div className="px-3 pb-2 text-xs font-bold text-zinc-500 truncate">{server.name}</div>
        {(['overview', 'roles', 'members', 'bans'] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`w-full text-start px-3 py-2 rounded-lg text-sm font-medium ${
              tab === k ? 'bg-zinc-200 dark:bg-[#232530] text-zinc-900 dark:text-white' : 'text-zinc-500 hover:bg-zinc-200/50 dark:hover:bg-[#1A1C24]'
            }`}
          >
            {t(language, k)}
          </button>
        ))}

        {isOwner && (
          <button
            type="button"
            onClick={handleDeleteServer}
            className="mt-6 w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-rose-500 hover:bg-rose-500/10"
          >
            <Trash2 className="w-4 h-4" />
            <span>{t(language, 'deleteServer')}</span>
          </button>
        )}
      </aside>

      <main className="flex-1 overflow-y-auto p-6 sm:p-10">
        <div className="max-w-2xl mx-auto space-y-6">
          <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-4">
            <h2 className="text-xl font-bold">{t(language, tab)}</h2>
            <button type="button" onClick={onClose} className="p-2 rounded-full border border-zinc-300 dark:border-zinc-700">
              <X className="w-4 h-4" />
            </button>
          </div>

          {tab === 'overview' && (
            <div className="space-y-4">
              <div className="space-y-1">
                <label className="text-xs text-zinc-500">{t(language, 'serverName')}</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg bg-zinc-100 dark:bg-[#1C1E26] border border-zinc-300 dark:border-zinc-700 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-zinc-500">{t(language, 'serverDesc')}</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-zinc-100 dark:bg-[#1C1E26] border border-zinc-300 dark:border-zinc-700 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-zinc-500">{language === 'ar' ? 'رابط صورة السيرفر' : 'Server Icon URL'}</label>
                <input
                  dir="ltr"
                  value={iconUrl}
                  onChange={(e) => setIconUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 rounded-lg bg-zinc-100 dark:bg-[#1C1E26] border border-zinc-300 dark:border-zinc-700 text-sm"
                />
              </div>
              <div className="p-4 rounded-xl bg-zinc-100 dark:bg-[#1C1E26] border border-zinc-200 dark:border-zinc-800 space-y-2">
                <div className="text-xs text-zinc-500">{t(language, 'inviteCode')}</div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-3 py-2 rounded bg-white dark:bg-[#111218] font-mono-tabular text-sm">{inviteCode}</code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(inviteCode);
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1800);
                    }}
                    className="px-3 py-2 rounded bg-violet-600 text-white text-xs flex items-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copied ? 'Copied' : t(language, 'copyInvite')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRegenerateInvite}
                    className="px-3 py-2 rounded bg-zinc-200 dark:bg-zinc-700 text-xs"
                  >
                    {language === 'ar' ? 'تحديث الكود' : 'Regenerate'}
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSaveOverview}
                className="px-5 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold"
              >
                {t(language, 'saveChanges')}
              </button>
            </div>
          )}

          {tab === 'roles' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <input
                  value={newRoleName}
                  onChange={(e) => setNewRoleName(e.target.value)}
                  placeholder={t(language, 'createRole')}
                  className="flex-1 px-3 py-2 rounded-lg bg-zinc-100 dark:bg-[#1C1E26] border border-zinc-300 dark:border-zinc-700 text-sm"
                />
                <input
                  type="color"
                  value={newRoleColor}
                  onChange={(e) => setNewRoleColor(e.target.value)}
                  className="w-10 h-9 rounded cursor-pointer bg-transparent"
                />
                <button
                  type="button"
                  onClick={handleCreateRole}
                  className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1"
                >
                  <Plus className="w-4 h-4" />
                  <span>{t(language, 'createRole')}</span>
                </button>
              </div>
              <div className="space-y-2">
                {roles.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between px-4 py-3 rounded-xl bg-zinc-100 dark:bg-[#1C1E26] border border-zinc-200 dark:border-zinc-800"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: r.color }} />
                      <span className="font-semibold text-sm" style={{ color: r.color }}>{r.name}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteDoc(doc(db, `servers/${server.id}/roles`, r.id))}
                      className="text-zinc-400 hover:text-rose-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'members' && (
            <div className="space-y-2">
              {members.map((m) => {
                const u = usersMap[m.uid];
                return (
                  <div
                    key={m.uid}
                    className="p-3 rounded-xl bg-zinc-100 dark:bg-[#1C1E26] border border-zinc-200 dark:border-zinc-800 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <Avatar src={u?.avatarUrl} name={u?.displayName || m.uid} size={34} />
                        <div>
                          <div className="text-sm font-semibold flex items-center gap-1.5">
                            {u?.displayName || m.uid}
                            {m.isOwner && <Shield className="w-3.5 h-3.5 text-amber-400" />}
                            {!m.isOwner && m.isAdmin && <Shield className="w-3.5 h-3.5 text-violet-400" />}
                          </div>
                          <div className="text-[11px] text-zinc-500 font-mono-tabular">@{u?.username || 'member'}</div>
                        </div>
                      </div>
                      {!m.isOwner && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleToggleAdmin(m)}
                            className="px-2.5 py-1 rounded text-xs bg-violet-600/15 text-violet-400 hover:bg-violet-600 hover:text-white"
                          >
                            {m.isAdmin ? 'Revoke Admin' : 'Make Admin'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleKick(m.uid)}
                            className="px-2.5 py-1 rounded text-xs bg-zinc-200 dark:bg-zinc-700 hover:bg-amber-600 hover:text-white"
                          >
                            {t(language, 'kick')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleBan(m.uid)}
                            className="px-2.5 py-1 rounded text-xs bg-rose-500/15 text-rose-400 hover:bg-rose-600 hover:text-white"
                          >
                            {t(language, 'ban')}
                          </button>
                        </div>
                      )}
                    </div>
                    {roles.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {roles.map((r) => {
                          const assigned = m.roleIds.includes(r.id);
                          return (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => handleToggleMemberRole(m, r.id)}
                              className={`px-2 py-0.5 rounded text-[11px] border ${
                                assigned ? 'border-transparent text-white' : 'border-zinc-400/40 text-zinc-500'
                              }`}
                              style={assigned ? { backgroundColor: r.color } : undefined}
                            >
                              {r.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'bans' && (
            <div className="space-y-2">
              {bans.length === 0 ? (
                <p className="text-sm text-zinc-500">{language === 'ar' ? 'لا يوجد أعضاء محظورون.' : 'No banned users.'}</p>
              ) : (
                bans.map((b) => (
                  <div key={b.uid} className="flex items-center justify-between p-3 rounded-xl bg-zinc-100 dark:bg-[#1C1E26]">
                    <span className="text-sm font-mono-tabular">{usersMap[b.uid]?.displayName || b.uid}</span>
                    <button
                      type="button"
                      onClick={() => handleUnban(b.uid)}
                      className="px-3 py-1 rounded bg-violet-600 text-white text-xs"
                    >
                      {t(language, 'unban')}
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
