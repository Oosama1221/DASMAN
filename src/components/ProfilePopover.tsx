import React from 'react';
import { X, Pencil, Shield } from 'lucide-react';
import { formatFirestoreDate } from '../lib/firebase';
import { Language, PublicUser, UserStatus } from '../types';
import { Avatar } from './Avatar';
import { NitroBadge } from './DasmanLogo';
import { t } from '../lib/i18n';

interface ProfilePopoverProps {
  user: PublicUser;
  isSelf: boolean;
  language: Language;
  onClose: () => void;
  onChangeStatus?: (next: UserStatus) => void;
  onOpenEditProfile?: () => void;
}

export const ProfilePopover: React.FC<ProfilePopoverProps> = ({
  user,
  isSelf,
  language,
  onClose,
  onChangeStatus,
  onOpenEditProfile,
}) => {
  const statusOptions: Array<{ value: UserStatus; label: string; color: string }> = [
    { value: 'online', label: t(language, 'statusOnline'), color: 'bg-emerald-500' },
    { value: 'idle', label: t(language, 'statusIdle'), color: 'bg-amber-400' },
    { value: 'dnd', label: t(language, 'statusDnd'), color: 'bg-rose-500' },
    { value: 'invisible', label: t(language, 'statusInvisible'), color: 'bg-zinc-500' },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl overflow-hidden bg-white dark:bg-[#14151B] border border-zinc-200 dark:border-zinc-800 shadow-2xl animate-panel-in"
      >
        <div
          className={`h-24 relative ${user.nitroActive && !user.bannerUrl ? 'nitro-animated-bg' : ''}`}
          style={!user.bannerUrl ? { backgroundColor: user.bannerColor || '#4c1d95' } : undefined}
        >
          {user.bannerUrl && (
            <img
              src={user.bannerUrl}
              alt="Profile Banner"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          )}
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 end-3 p-1.5 rounded-full bg-black/50 text-white hover:bg-black/70"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pb-5">
          <div className="-mt-11 flex items-end justify-between">
            <div className="p-1 rounded-full bg-white dark:bg-[#14151B]">
              <Avatar
                src={user.avatarUrl}
                name={user.displayName}
                size={76}
                status={user.status}
                accentColor={user.accentColor || '#7C3AED'}
              />
            </div>
            {isSelf && onOpenEditProfile && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenEditProfile();
                }}
                className="px-3 py-1.5 rounded-lg bg-zinc-200 dark:bg-zinc-800 hover:bg-violet-600 hover:text-white text-xs font-medium flex items-center gap-1.5"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>{t(language, 'edit')}</span>
              </button>
            )}
          </div>

          <div className="mt-3 space-y-1">
            <div className="flex items-center gap-1.5">
              <h3 className="text-lg font-bold text-zinc-900 dark:text-white">{user.displayName}</h3>
              {user.nitroActive && <NitroBadge size={16} />}
            </div>
            <div className="text-xs text-zinc-500 font-mono-tabular">
              @{user.username}#{user.tagId}
            </div>
            {user.customStatus && (
              <p className="text-xs text-zinc-600 dark:text-zinc-300 pt-1">{user.customStatus}</p>
            )}
          </div>

          <div className="mt-4 pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-3 text-xs">
            {user.bio && (
              <div>
                <div className="font-semibold text-zinc-500 mb-1">{t(language, 'bio')}</div>
                <p className="text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap leading-relaxed">{user.bio}</p>
              </div>
            )}

            <div>
              <div className="font-semibold text-zinc-500 mb-1">{t(language, 'badges')}</div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 text-violet-400">
                  <Shield className="w-3.5 h-3.5" /> Early Member
                </span>
                {user.nitroActive && (
                  <span className="inline-flex items-center gap-1 text-fuchsia-400">
                    <NitroBadge size={13} /> DASMAN Nitro
                  </span>
                )}
              </div>
            </div>

            <div>
              <div className="font-semibold text-zinc-500 mb-1">{t(language, 'accountCreated')}</div>
              <span className="text-zinc-700 dark:text-zinc-300 tabular-nums">
                {formatFirestoreDate(user.createdAt, language) || '—'}
              </span>
            </div>

            {isSelf && onChangeStatus && (
              <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-1">
                {statusOptions.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onChangeStatus(opt.value)}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-start transition-colors ${
                      user.status === opt.value
                        ? 'bg-violet-600/15 text-violet-500 dark:text-violet-300 font-semibold'
                        : 'hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full ${opt.color}`} />
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
