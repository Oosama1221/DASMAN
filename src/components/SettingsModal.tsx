import React, { useEffect, useRef, useState } from 'react';
import { sendPasswordResetEmail, signOut } from 'firebase/auth';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { X, Mic, Volume2, Sun, Moon, LogOut, Check, ShieldCheck } from 'lucide-react';
import { auth, db, formatFirestoreDate } from '../lib/firebase';
import {
  Language,
  PrivateUser,
  PublicUser,
  ThemeMode,
  UserStatus,
} from '../types';
import { Avatar } from './Avatar';
import { NitroBadge } from './DasmanLogo';
import { t } from '../lib/i18n';

export type SettingsTab =
  | 'account'
  | 'profiles'
  | 'privacy'
  | 'friends'
  | 'voice'
  | 'appearance'
  | 'accessibility'
  | 'notifications'
  | 'keybinds'
  | 'language'
  | 'windows'
  | 'nitro';

interface SettingsModalProps {
  initialTab?: SettingsTab;
  currentUser: PublicUser;
  privateUser: PrivateUser;
  language: Language;
  theme: ThemeMode;
  onClose: () => void;
  onChangeLanguage: (lang: Language) => void;
  onChangeTheme: (theme: ThemeMode) => void;
  onPublicUpdated: (partial: Partial<PublicUser>) => void;
  onPrivateUpdated: (partial: Partial<PrivateUser>) => void;
  onJumpToNitro: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  initialTab = 'account',
  currentUser,
  privateUser,
  language,
  theme,
  onClose,
  onChangeLanguage,
  onChangeTheme,
  onPublicUpdated,
  onPrivateUpdated,
  onJumpToNitro,
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [showEmail, setShowEmail] = useState(false);

  // Profile fields
  const [displayName, setDisplayName] = useState(currentUser.displayName);
  const [bio, setBio] = useState(currentUser.bio || '');
  const [avatarUrl, setAvatarUrl] = useState(currentUser.avatarUrl || '');
  const [bannerUrl, setBannerUrl] = useState(currentUser.bannerUrl || '');
  const [bannerColor, setBannerColor] = useState(currentUser.bannerColor || '#4c1d95');
  const [accentColor, setAccentColor] = useState(currentUser.accentColor || '#7c3aed');
  const [status, setStatus] = useState<UserStatus>(currentUser.status);
  const [customStatus, setCustomStatus] = useState(currentUser.customStatus || '');

  // Audio devices & live Mic test
  const [inputDevices, setInputDevices] = useState<MediaDeviceInfo[]>([]);
  const [outputDevices, setOutputDevices] = useState<MediaDeviceInfo[]>([]);
  const [testingMic, setTestingMic] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const testStreamRef = useRef<MediaStream | null>(null);
  const testCtxRef = useRef<AudioContext | null>(null);
  const testTimerRef = useRef<number | null>(null);

  useEffect(() => {
    navigator.mediaDevices
      ?.enumerateDevices()
      .then((devices) => {
        setInputDevices(devices.filter((d) => d.kind === 'audioinput'));
        setOutputDevices(devices.filter((d) => d.kind === 'audiooutput'));
      })
      .catch(() => {});
    return () => stopMicTest();
  }, []);

  const flashSaved = (msg?: string) => {
    setSavedNotice(msg || (language === 'ar' ? 'تم الحفظ' : 'Saved'));
    window.setTimeout(() => setSavedNotice(''), 2200);
  };

  const stopMicTest = () => {
    if (testTimerRef.current) {
      window.clearInterval(testTimerRef.current);
      testTimerRef.current = null;
    }
    testStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    testStreamRef.current = null;
    testCtxRef.current?.close().catch(() => {});
    testCtxRef.current = null;
    setTestingMic(false);
    setMicLevel(0);
  };

  const startMicTest = async () => {
    if (testingMic) {
      stopMicTest();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: privateUser.voice.inputDeviceId !== 'default' ? { exact: privateUser.voice.inputDeviceId } : undefined,
          noiseSuppression: privateUser.voice.noiseSuppression,
          echoCancellation: privateUser.voice.echoCancellation,
        },
      });
      testStreamRef.current = stream;
      const ctx = new AudioContext();
      testCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      setTestingMic(true);
      testTimerRef.current = window.setInterval(() => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        setMicLevel(Math.min(100, Math.round(avg * 1.6)));
      }, 60);
    } catch {
      flashSaved(language === 'ar' ? 'تعذر الوصول للمايكروفون' : 'Microphone permission denied');
    }
  };

  const saveProfile = async () => {
    setSaving(true);
    try {
      const patch: Partial<PublicUser> = {
        displayName: displayName.trim() || currentUser.displayName,
        bio: bio.slice(0, 300),
        avatarUrl: avatarUrl.trim().slice(0, 1000),
        bannerUrl: bannerUrl.trim().slice(0, 1000),
        bannerColor,
        accentColor,
        status,
        customStatus: customStatus.slice(0, 120),
      };
      await updateDoc(doc(db, 'users', currentUser.uid), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
      onPublicUpdated(patch);
      flashSaved();
    } finally {
      setSaving(false);
    }
  };

  const updatePrivateField = async (patch: Partial<PrivateUser>) => {
    setSaving(true);
    try {
      await updateDoc(doc(db, 'users_private', currentUser.uid), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
      onPrivateUpdated(patch);
      flashSaved();
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordReset = async () => {
    try {
      await sendPasswordResetEmail(auth, privateUser.email);
      flashSaved(language === 'ar' ? 'تم إرسال رابط إعادة التعيين' : 'Reset link sent');
    } catch {
      flashSaved(language === 'ar' ? 'تعذر الإرسال' : 'Could not send reset email');
    }
  };

  const navItems: Array<{ id: SettingsTab; label: string }> = [
    { id: 'account', label: t(language, 'myAccount') },
    { id: 'profiles', label: t(language, 'profiles') },
    { id: 'privacy', label: t(language, 'privacySafety') },
    { id: 'friends', label: t(language, 'friends') },
    { id: 'voice', label: t(language, 'voiceVideo') },
    { id: 'appearance', label: t(language, 'appearance') },
    { id: 'accessibility', label: t(language, 'accessibility') },
    { id: 'notifications', label: t(language, 'notifications') },
    { id: 'keybinds', label: t(language, 'keybinds') },
    { id: 'language', label: t(language, 'language') },
    { id: 'windows', label: t(language, 'windowsSettings') },
    { id: 'nitro', label: t(language, 'nitro') },
  ];

  const maskedEmail = privateUser.email.replace(/(.{2})(.*)(@.*)/, '$1••••$3');

  return (
    <div className="fixed inset-0 z-50 flex bg-white dark:bg-[#131419] text-zinc-900 dark:text-zinc-100 animate-panel-in">
      {/* Sidebar */}
      <aside className="w-60 shrink-0 bg-zinc-100 dark:bg-[#0E0F13] border-e border-zinc-200 dark:border-zinc-800 p-4 overflow-y-auto flex flex-col justify-between">
        <div className="space-y-1">
          <div className="px-3 pb-2 text-xs font-semibold text-zinc-500">{t(language, 'settings')}</div>
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`w-full text-start px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                tab === item.id
                  ? item.id === 'nitro'
                    ? 'bg-violet-600/20 text-violet-400'
                    : 'bg-zinc-200 dark:bg-[#232530] text-zinc-900 dark:text-white'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-[#1A1C24]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => signOut(auth)}
          className="mt-4 w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-rose-500 hover:bg-rose-500/10 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span>{t(language, 'logOut')}</span>
        </button>
      </aside>

      {/* Content */}
      <main className="flex-1 overflow-y-auto p-6 sm:p-10 relative">
        <div className="max-w-2xl mx-auto space-y-6">
          <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-4">
            <h2 className="text-xl font-bold font-display">
              {navItems.find((i) => i.id === tab)?.label}
            </h2>
            <div className="flex items-center gap-3">
              {savedNotice && (
                <span className="text-xs text-emerald-500 flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" />
                  {savedNotice}
                </span>
              )}
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-full border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors"
                aria-label={t(language, 'close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {tab === 'account' && (
            <div className="space-y-6">
              <div className="rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#1A1B22]">
                <div className="h-24" style={{ backgroundColor: currentUser.bannerColor || '#4c1d95' }} />
                <div className="px-6 pb-6">
                  <div className="-mt-10 flex items-end justify-between gap-4">
                    <Avatar src={currentUser.avatarUrl} name={currentUser.displayName} size={76} status={currentUser.status} />
                    <button
                      type="button"
                      onClick={() => setTab('profiles')}
                      className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold"
                    >
                      {t(language, 'profiles')}
                    </button>
                  </div>
                  <div className="mt-4 space-y-3 divide-y divide-zinc-200 dark:divide-zinc-800 text-sm">
                    <div className="flex justify-between pt-2">
                      <span className="text-zinc-500">{t(language, 'displayName')}</span>
                      <span className="font-semibold flex items-center gap-1.5">
                        {currentUser.displayName}
                        {currentUser.nitroActive && <NitroBadge size={14} />}
                      </span>
                    </div>
                    <div className="flex justify-between pt-3">
                      <span className="text-zinc-500">{t(language, 'username')}</span>
                      <span className="font-mono-tabular">@{currentUser.username}#{currentUser.tagId}</span>
                    </div>
                    <div className="flex justify-between items-center pt-3">
                      <span className="text-zinc-500">{t(language, 'email')}</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono-tabular">{showEmail ? privateUser.email : maskedEmail}</span>
                        <button
                          type="button"
                          onClick={() => setShowEmail((v) => !v)}
                          className="text-xs text-violet-400 hover:underline"
                        >
                          {showEmail ? (language === 'ar' ? 'إخفاء' : 'Hide') : language === 'ar' ? 'إظهار' : 'Reveal'}
                        </button>
                      </div>
                    </div>
                    <div className="flex justify-between pt-3">
                      <span className="text-zinc-500">{t(language, 'accountCreated')}</span>
                      <span className="tabular-nums">{formatFirestoreDate(currentUser.createdAt, language) || '—'}</span>
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handlePasswordReset}
                className="px-4 py-2 rounded-lg bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-xs font-semibold"
              >
                {t(language, 'sendResetBtn')}
              </button>
            </div>
          )}

          {tab === 'profiles' && (
            <div className="space-y-4">
              <div className="space-y-1">
                <label className="text-xs text-zinc-500">{t(language, 'displayName')}</label>
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg bg-zinc-100 dark:bg-[#1C1E26] border border-zinc-300 dark:border-zinc-700 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-zinc-500">{t(language, 'bio')}</label>
                <textarea
                  rows={3}
                  maxLength={300}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-zinc-100 dark:bg-[#1C1E26] border border-zinc-300 dark:border-zinc-700 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-zinc-500">{t(language, 'avatarUrl')}</label>
                <input
                  dir="ltr"
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 rounded-lg bg-zinc-100 dark:bg-[#1C1E26] border border-zinc-300 dark:border-zinc-700 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-zinc-500">{t(language, 'bannerUrl')}</label>
                <input
                  dir="ltr"
                  value={bannerUrl}
                  onChange={(e) => setBannerUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 rounded-lg bg-zinc-100 dark:bg-[#1C1E26] border border-zinc-300 dark:border-zinc-700 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs text-zinc-500">{t(language, 'profileColor')}</label>
                  <input type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} className="h-10 w-full rounded cursor-pointer bg-transparent" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-zinc-500">{language === 'ar' ? 'لون البانر' : 'Banner Color'}</label>
                  <input type="color" value={bannerColor} onChange={(e) => setBannerColor(e.target.value)} className="h-10 w-full rounded cursor-pointer bg-transparent" />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs text-zinc-500">{language === 'ar' ? 'الحالة' : 'Status'}</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as UserStatus)}
                  className="w-full px-3 py-2.5 rounded-lg bg-zinc-100 dark:bg-[#1C1E26] border border-zinc-300 dark:border-zinc-700 text-sm"
                >
                  <option value="online">{t(language, 'statusOnline')}</option>
                  <option value="idle">{t(language, 'statusIdle')}</option>
                  <option value="dnd">{t(language, 'statusDnd')}</option>
                  <option value="invisible">{t(language, 'statusInvisible')}</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs text-zinc-500">{language === 'ar' ? 'رسالة الحالة المخصصة' : 'Custom Status'}</label>
                <input
                  maxLength={120}
                  value={customStatus}
                  onChange={(e) => setCustomStatus(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-zinc-100 dark:bg-[#1C1E26] border border-zinc-300 dark:border-zinc-700 text-sm"
                />
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={saveProfile}
                className="px-5 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold"
              >
                {t(language, 'saveChanges')}
              </button>
            </div>
          )}

          {(tab === 'privacy' || tab === 'friends') && (
            <div className="space-y-5">
              <SelectRow
                label={language === 'ar' ? 'من يستطيع إرسال طلب صداقة؟' : 'Who can send friend requests?'}
                value={privateUser.privacy.allowFriendRequests}
                options={[
                  { value: 'everyone', label: language === 'ar' ? 'الجميع' : 'Everyone' },
                  { value: 'server_members', label: language === 'ar' ? 'أعضاء السيرفرات المشتركة' : 'Server Members' },
                  { value: 'nobody', label: language === 'ar' ? 'لا أحد' : 'Nobody' },
                ]}
                onChange={(v) =>
                  updatePrivateField({ privacy: { ...privateUser.privacy, allowFriendRequests: v as 'everyone' | 'server_members' | 'nobody' } })
                }
              />
              <SelectRow
                label={language === 'ar' ? 'من يستطيع إرسال رسائل خاصة؟' : 'Who can send direct messages?'}
                value={privateUser.privacy.allowDMs}
                options={[
                  { value: 'everyone', label: language === 'ar' ? 'الجميع' : 'Everyone' },
                  { value: 'friends', label: language === 'ar' ? 'الأصدقاء فقط' : 'Friends Only' },
                  { value: 'nobody', label: language === 'ar' ? 'لا أحد' : 'Nobody' },
                ]}
                onChange={(v) =>
                  updatePrivateField({ privacy: { ...privateUser.privacy, allowDMs: v as 'everyone' | 'friends' | 'nobody' } })
                }
              />
              <ToggleRow
                label={language === 'ar' ? 'تفعيل حماية الأعمار الصغيرة (فلترة المحتوى)' : 'Safe Messaging Filter (Young Users Protection)'}
                checked={privateUser.privacy.teenSafeFilter}
                onChange={(checked) => updatePrivateField({ privacy: { ...privateUser.privacy, teenSafeFilter: checked } })}
              />
              <ToggleRow
                label={language === 'ar' ? 'إخفاء حالة الاتصال عن الآخرين' : 'Hide online status from others'}
                checked={privateUser.privacy.hideOnlineStatus}
                onChange={(checked) => updatePrivateField({ privacy: { ...privateUser.privacy, hideOnlineStatus: checked } })}
              />
            </div>
          )}

          {tab === 'voice' && (
            <div className="space-y-5">
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs text-zinc-500 flex items-center gap-1">
                    <Mic className="w-3.5 h-3.5" /> {t(language, 'inputDevice')}
                  </label>
                  <select
                    value={privateUser.voice.inputDeviceId}
                    onChange={(e) => updatePrivateField({ voice: { ...privateUser.voice, inputDeviceId: e.target.value } })}
                    className="w-full px-3 py-2 rounded-lg bg-zinc-100 dark:bg-[#1C1E26] border border-zinc-300 dark:border-zinc-700 text-xs"
                  >
                    <option value="default">Default Microphone</option>
                    {inputDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>{d.label || `Mic ${d.deviceId.slice(0, 6)}`}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-zinc-500 flex items-center gap-1">
                    <Volume2 className="w-3.5 h-3.5" /> {t(language, 'outputDevice')}
                  </label>
                  <select
                    value={privateUser.voice.outputDeviceId}
                    onChange={(e) => updatePrivateField({ voice: { ...privateUser.voice, outputDeviceId: e.target.value } })}
                    className="w-full px-3 py-2 rounded-lg bg-zinc-100 dark:bg-[#1C1E26] border border-zinc-300 dark:border-zinc-700 text-xs"
                  >
                    <option value="default">Default Speaker</option>
                    {outputDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>{d.label || `Speaker ${d.deviceId.slice(0, 6)}`}</option>
                    ))}
                  </select>
                </div>
              </div>

              <SliderRow
                label={t(language, 'inputVolume')}
                value={privateUser.voice.inputVolume}
                min={0}
                max={200}
                suffix="%"
                onChange={(v) => updatePrivateField({ voice: { ...privateUser.voice, inputVolume: v } })}
              />
              <SliderRow
                label={t(language, 'outputVolume')}
                value={privateUser.voice.outputVolume}
                min={0}
                max={200}
                suffix="%"
                onChange={(v) => updatePrivateField({ voice: { ...privateUser.voice, outputVolume: v } })}
              />
              <SliderRow
                label={t(language, 'voiceSensitivity')}
                value={privateUser.voice.voiceSensitivity}
                min={0}
                max={100}
                suffix="%"
                onChange={(v) => updatePrivateField({ voice: { ...privateUser.voice, voiceSensitivity: v } })}
              />

              {/* Live Mic Test */}
              <div className="p-4 rounded-xl bg-zinc-100 dark:bg-[#1C1E26] border border-zinc-200 dark:border-zinc-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">{t(language, 'micTest')}</span>
                  <button
                    type="button"
                    onClick={startMicTest}
                    className={`px-4 py-1.5 rounded-lg text-xs font-semibold text-white ${
                      testingMic ? 'bg-rose-600 hover:bg-rose-500' : 'bg-violet-600 hover:bg-violet-500'
                    }`}
                  >
                    {testingMic ? t(language, 'stopMicTest') : t(language, 'micTest')}
                  </button>
                </div>
                <div className="h-3 rounded-full bg-zinc-300 dark:bg-zinc-900 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-emerald-500 to-violet-500 transition-all duration-75"
                    style={{ width: `${micLevel}%` }}
                  />
                </div>
              </div>

              <ToggleRow
                label={t(language, 'noiseSuppression')}
                checked={privateUser.voice.noiseSuppression}
                onChange={(v) => updatePrivateField({ voice: { ...privateUser.voice, noiseSuppression: v } })}
              />
              <ToggleRow
                label={t(language, 'echoCancellation')}
                checked={privateUser.voice.echoCancellation}
                onChange={(v) => updatePrivateField({ voice: { ...privateUser.voice, echoCancellation: v } })}
              />
              <ToggleRow
                label={t(language, 'pushToTalk')}
                checked={privateUser.voice.pushToTalk}
                onChange={(v) => updatePrivateField({ voice: { ...privateUser.voice, pushToTalk: v } })}
              />
            </div>
          )}

          {tab === 'appearance' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    onChangeTheme('dark');
                    updatePrivateField({ theme: 'dark' });
                  }}
                  className={`p-4 rounded-xl border flex items-center gap-3 transition-colors ${
                    theme === 'dark' ? 'border-violet-500 bg-violet-600/10' : 'border-zinc-300 dark:border-zinc-700'
                  }`}
                >
                  <Moon className="w-5 h-5 text-violet-400" />
                  <span className="text-sm font-medium">{t(language, 'darkMode')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChangeTheme('light');
                    updatePrivateField({ theme: 'light' });
                  }}
                  className={`p-4 rounded-xl border flex items-center gap-3 transition-colors ${
                    theme === 'light' ? 'border-violet-500 bg-violet-600/10' : 'border-zinc-300 dark:border-zinc-700'
                  }`}
                >
                  <Sun className="w-5 h-5 text-amber-400" />
                  <span className="text-sm font-medium">{t(language, 'lightMode')}</span>
                </button>
              </div>
              <ToggleRow
                label={language === 'ar' ? 'الوضع المضغوط للرسائل' : 'Compact Message Display'}
                checked={privateUser.accessibility.compactMode}
                onChange={(v) => updatePrivateField({ accessibility: { ...privateUser.accessibility, compactMode: v } })}
              />
            </div>
          )}

          {tab === 'accessibility' && (
            <div className="space-y-5">
              <ToggleRow
                label={language === 'ar' ? 'تقليل الحركات الانتقالية' : 'Reduce Motion'}
                checked={privateUser.accessibility.reducedMotion}
                onChange={(v) => updatePrivateField({ accessibility: { ...privateUser.accessibility, reducedMotion: v } })}
              />
              <ToggleRow
                label={language === 'ar' ? 'تباين عالٍ' : 'High Contrast'}
                checked={privateUser.accessibility.highContrast}
                onChange={(v) => updatePrivateField({ accessibility: { ...privateUser.accessibility, highContrast: v } })}
              />
              <SliderRow
                label={language === 'ar' ? 'حجم الخط' : 'Font Scale'}
                value={privateUser.accessibility.fontScale}
                min={90}
                max={120}
                suffix="%"
                onChange={(v) => updatePrivateField({ accessibility: { ...privateUser.accessibility, fontScale: v } })}
              />
            </div>
          )}

          {tab === 'notifications' && (
            <div className="space-y-4">
              <ToggleRow
                label={language === 'ar' ? 'تفعيل إشعارات سطح المكتب' : 'Enable Desktop Notifications'}
                checked={privateUser.notifications.desktopEnabled}
                onChange={(v) => {
                  if (v && 'Notification' in window && Notification.permission === 'default') {
                    Notification.requestPermission().catch(() => {});
                  }
                  updatePrivateField({ notifications: { ...privateUser.notifications, desktopEnabled: v } });
                }}
              />
              <ToggleRow
                label={language === 'ar' ? 'تشغيل أصوات الإشعارات' : 'Notification Sounds'}
                checked={privateUser.notifications.soundEnabled}
                onChange={(v) => updatePrivateField({ notifications: { ...privateUser.notifications, soundEnabled: v } })}
              />
              <ToggleRow
                label={language === 'ar' ? 'تنبيه عند المنشن فقط' : 'Mentions Only'}
                checked={privateUser.notifications.mentionsOnly}
                onChange={(v) => updatePrivateField({ notifications: { ...privateUser.notifications, mentionsOnly: v } })}
              />
              <ToggleRow
                label={language === 'ar' ? 'تنبيهات الرسائل الخاصة' : 'Direct Message Alerts'}
                checked={privateUser.notifications.dmAlerts}
                onChange={(v) => updatePrivateField({ notifications: { ...privateUser.notifications, dmAlerts: v } })}
              />
            </div>
          )}

          {tab === 'keybinds' && (
            <div className="space-y-3 text-sm">
              {[
                { key: 'toggleMute' as const, label: t(language, 'mute') },
                { key: 'toggleDeafen' as const, label: t(language, 'deafen') },
                { key: 'pushToTalk' as const, label: t(language, 'pushToTalk') },
                { key: 'openSearch' as const, label: t(language, 'searchMessages') },
              ].map((kb) => (
                <div key={kb.key} className="flex items-center justify-between py-2.5 border-b border-zinc-200 dark:border-zinc-800">
                  <span>{kb.label}</span>
                  <input
                    dir="ltr"
                    value={privateUser.keybinds[kb.key]}
                    onChange={(e) => updatePrivateField({ keybinds: { ...privateUser.keybinds, [kb.key]: e.target.value } })}
                    className="w-36 text-center font-mono-tabular text-xs px-2.5 py-1.5 rounded bg-zinc-100 dark:bg-[#1C1E26] border border-zinc-300 dark:border-zinc-700"
                  />
                </div>
              ))}
            </div>
          )}

          {tab === 'language' && (
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  onChangeLanguage('ar');
                  updatePrivateField({ language: 'ar' });
                }}
                className={`p-4 rounded-xl border text-center transition-colors ${
                  language === 'ar' ? 'border-violet-500 bg-violet-600/10 font-bold' : 'border-zinc-300 dark:border-zinc-700'
                }`}
              >
                العربية (RTL)
              </button>
              <button
                type="button"
                onClick={() => {
                  onChangeLanguage('en');
                  updatePrivateField({ language: 'en' });
                }}
                className={`p-4 rounded-xl border text-center transition-colors ${
                  language === 'en' ? 'border-violet-500 bg-violet-600/10 font-bold' : 'border-zinc-300 dark:border-zinc-700'
                }`}
              >
                English (LTR)
              </button>
            </div>
          )}

          {tab === 'windows' && (
            <div className="space-y-4">
              <ToggleRow
                label={language === 'ar' ? 'تشغيل DASMAN عند بدء النظام' : 'Open DASMAN on Windows Startup'}
                checked={privateUser.windows.openOnStartup}
                onChange={(v) => updatePrivateField({ windows: { ...privateUser.windows, openOnStartup: v } })}
              />
              <ToggleRow
                label={language === 'ar' ? 'تصغير التطبيق إلى شريط النظام' : 'Minimize to System Tray'}
                checked={privateUser.windows.minimizeToTray}
                onChange={(v) => updatePrivateField({ windows: { ...privateUser.windows, minimizeToTray: v } })}
              />
              <ToggleRow
                label={language === 'ar' ? 'تسريع الرسوميات (Hardware Acceleration)' : 'Hardware Acceleration'}
                checked={privateUser.windows.hardwareAcceleration}
                onChange={(v) => updatePrivateField({ windows: { ...privateUser.windows, hardwareAcceleration: v } })}
              />
              <ToggleRow
                label={language === 'ar' ? 'البدء مصغّرًا' : 'Start Minimized'}
                checked={privateUser.windows.startMinimized}
                onChange={(v) => updatePrivateField({ windows: { ...privateUser.windows, startMinimized: v } })}
              />
            </div>
          )}

          {tab === 'nitro' && (
            <div className="p-6 rounded-2xl bg-gradient-to-br from-violet-950/60 to-[#1A1B22] border border-violet-500/40 space-y-4">
              <div className="flex items-center gap-2">
                <NitroBadge size={20} />
                <h3 className="font-bold text-white">DASMAN Nitro</h3>
              </div>
              <p className="text-sm text-zinc-300">
                {currentUser.nitroActive
                  ? language === 'ar'
                    ? 'اشتراكك فعّال الآن! يمكنك عرض الأيام المتبقية والمزايا.'
                    : 'Your Nitro subscription is active! View your expiry date and perks.'
                  : t(language, 'nitroHeadline')}
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onJumpToNitro();
                }}
                className="px-5 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold flex items-center gap-2"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{language === 'ar' ? 'فتح صفحة Nitro' : 'Open Nitro Page'}</span>
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

const ToggleRow: React.FC<{ label: string; checked: boolean; onChange: (v: boolean) => void }> = ({
  label,
  checked,
  onChange,
}) => (
  <label className="flex items-center justify-between gap-4 py-2.5 border-b border-zinc-200/70 dark:border-zinc-800/70 cursor-pointer">
    <span className="text-sm">{label}</span>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ${
        checked ? 'bg-violet-600' : 'bg-zinc-400 dark:bg-zinc-700'
      }`}
    >
      <span
        className={`w-4 h-4 rounded-full bg-white absolute top-1 transition-transform ${
          checked ? 'start-6' : 'start-1'
        }`}
      />
    </button>
  </label>
);

const SliderRow: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  suffix?: string;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, suffix = '', onChange }) => (
  <div className="space-y-1.5">
    <div className="flex justify-between text-xs text-zinc-500">
      <span>{label}</span>
      <span className="tabular-nums font-mono-tabular">
        {value}
        {suffix}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full accent-violet-600"
    />
  </div>
);

const SelectRow: React.FC<{
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (v: string) => void;
}> = ({ label, value, options, onChange }) => (
  <div className="flex items-center justify-between gap-4 py-2 border-b border-zinc-200/70 dark:border-zinc-800/70">
    <span className="text-sm">{label}</span>
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-[#1C1E26] border border-zinc-300 dark:border-zinc-700 text-xs"
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  </div>
);
