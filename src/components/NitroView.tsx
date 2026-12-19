import React, { useEffect, useState } from 'react';
import confetti from 'canvas-confetti';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Check, Crown, Upload, Palette, Smile, Image as ImageIcon, ShieldCheck, Loader2 } from 'lucide-react';
import { db, formatFirestoreDate } from '../lib/firebase';
import { Language, PublicUser } from '../types';
import { NitroBadge } from './DasmanLogo';
import { t } from '../lib/i18n';
import { apiUrl } from '../lib/api';

interface NitroViewProps {
  currentUser: PublicUser;
  language: Language;
  onUserUpdated: (partial: Partial<PublicUser>) => void;
}

export const NitroView: React.FC<NitroViewProps> = ({ currentUser, language, onUserUpdated }) => {
  const [busy, setBusy] = useState(false);
  const [justActivated, setJustActivated] = useState(false);
  const [error, setError] = useState('');
  const [serverDaysLeft, setServerDaysLeft] = useState<number>(0);
  const [serverVerifiedActive, setServerVerifiedActive] = useState<boolean>(currentUser.nitroActive);

  useEffect(() => {
    fetch(apiUrl('/api/nitro/status'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresAtIso: currentUser.nitroExpiresAt || null }),
    })
      .then((r) => r.json())
      .then((data) => {
        setServerVerifiedActive(Boolean(data.active));
        setServerDaysLeft(Number(data.daysRemaining || 0));
      })
      .catch(() => {});
  }, [currentUser.nitroExpiresAt]);

  const handleActivate = async () => {
    if (currentUser.nitroClaimed) return;
    setBusy(true);
    setError('');
    try {
      const resp = await fetch(apiUrl('/api/nitro/compute-activation'), { method: 'POST' });
      const data = await resp.json();
      if (!resp.ok || !data.activatedAtIso || !data.expiresAtIso) {
        throw new Error('Could not reach server time service.');
      }

      const nextBadges = Array.from(new Set([...(currentUser.badges || []), 'nitro']));
      await updateDoc(doc(db, 'users', currentUser.uid), {
        nitroActive: true,
        nitroClaimed: true,
        nitroActivatedAt: data.activatedAtIso,
        nitroExpiresAt: data.expiresAtIso,
        badges: nextBadges,
        updatedAt: serverTimestamp(),
      });

      onUserUpdated({
        nitroActive: true,
        nitroClaimed: true,
        nitroActivatedAt: data.activatedAtIso,
        nitroExpiresAt: data.expiresAtIso,
        badges: nextBadges,
      });
      setServerVerifiedActive(true);
      setServerDaysLeft(Number(data.daysRemaining || 365));
      setJustActivated(true);

      confetti({
        particleCount: 140,
        spread: 80,
        origin: { y: 0.55 },
        colors: ['#7c3aed', '#a855f7', '#e879f9', '#38bdf8', '#ffffff'],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Activation failed.');
    } finally {
      setBusy(false);
    }
  };

  const perks = [
    {
      icon: Crown,
      title: language === 'ar' ? 'شارة Nitro المميزة' : 'Exclusive Nitro Badge',
      desc: language === 'ar' ? 'تظهر بجانب اسمك داخل السيرفرات والمحادثات والملف الشخصي.' : 'Displayed beside your name in servers, chats, and your profile.',
    },
    {
      icon: ImageIcon,
      title: language === 'ar' ? 'أفاتار GIF وبانر متحرك' : 'GIF Avatars & Animated Banners',
      desc: language === 'ar' ? 'خصص مظهرك بصور متحركة وتدرجات فاخرة.' : 'Customize your profile with animated avatars and moving banners.',
    },
    {
      icon: Palette,
      title: language === 'ar' ? 'ألوان ملف شخصي مخصصة' : 'Custom Profile Colors',
      desc: language === 'ar' ? 'اختر لونًا مميزًا لبطاقتك واسمك داخل الشات.' : 'Pick your signature accent color across profile cards and chat.',
    },
    {
      icon: Upload,
      title: language === 'ar' ? 'رفع ملفات حتى 50MB' : '50 MB File Uploads',
      desc: language === 'ar' ? 'شارك فيديوهات وملفات أكبر مقارنة بالحد القياسي 8MB.' : 'Share larger videos and files compared to the 8 MB standard limit.',
    },
    {
      icon: Smile,
      title: language === 'ar' ? 'إيموجيات مخصصة' : 'Custom Nitro Emojis',
      desc: language === 'ar' ? 'استخدم مجموعة الإيموجيات الحصرية في كل الرومات والرسائل.' : 'Use exclusive Nitro emojis across all servers and direct messages.',
    },
  ];

  return (
    <div className="flex-1 overflow-y-auto bg-white dark:bg-[#16171E] p-6 sm:p-10">
      <div className="max-w-4xl mx-auto space-y-8 animate-panel-in">
        {/* Hero Card */}
        <div className="relative rounded-3xl overflow-hidden border border-violet-500/40 bg-[#0E0F12]">
          <img
            src="/src/assets/images/dasman_nitro_banner_1797695665528.jpg"
            alt="DASMAN Nitro"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-85"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0E0F12] via-[#0E0F12]/55 to-transparent" />

          <div className="relative z-10 p-8 sm:p-12 space-y-5">
            <div className="flex items-center gap-2.5 text-violet-300 text-sm font-semibold">
              <NitroBadge size={20} />
              <span className="font-display tracking-wider">DASMAN NITRO</span>
            </div>

            <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-white tracking-tight [text-wrap:balance]">
              {t(language, 'nitroHeadline')}
            </h1>

            <p className="text-zinc-200 max-w-xl text-sm sm:text-base leading-relaxed">
              {language === 'ar'
                ? 'استمتع بجميع مميزات DASMAN Nitro مجانًا لمدة 365 يومًا كاملة بدون بطاقة بنكية أو أي معلومات دفع.'
                : 'Unlock every DASMAN Nitro perk free for 365 full days — no credit card or payment information required.'}
            </p>

            {error && (
              <p className="text-xs text-rose-300 bg-rose-500/15 border border-rose-500/30 rounded-lg px-3 py-2 inline-block">
                {error}
              </p>
            )}

            {!currentUser.nitroClaimed ? (
              <div className="pt-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleActivate}
                  className="px-7 py-3.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-white font-bold text-sm sm:text-base transition-colors inline-flex items-center gap-2 shadow-lg shadow-violet-900/50"
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{t(language, 'nitroActivateBtn')}</span>
                </button>
              </div>
            ) : (
              <div className="pt-2 flex items-center gap-2 text-emerald-300 text-sm font-semibold">
                <Check className="w-5 h-5" />
                <span>{serverVerifiedActive ? (language === 'ar' ? 'اشتراكك فعّال الآن' : 'Your Nitro subscription is active') : t(language, 'nitroAlreadyClaimed')}</span>
              </div>
            )}
          </div>
        </div>

        {/* Celebratory Activation Banner */}
        {justActivated && (
          <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-6 space-y-2 animate-panel-in">
            <h2 className="text-lg font-bold text-emerald-400">{t(language, 'nitroCongratsTitle')}</h2>
            <p className="text-sm text-zinc-800 dark:text-zinc-100 leading-relaxed">
              Congratulations! You have successfully activated DASMAN Nitro for FREE for one year. This offer is available for your first activation only.
            </p>
            <p className="text-sm text-zinc-700 dark:text-zinc-200 leading-relaxed" dir="rtl">
              مبروك! تم تفعيل اشتراك دسمان نيترو مجانًا لمدة سنة كاملة. هذا العرض متاح لأول تفعيل فقط.
            </p>
          </div>
        )}

        {/* Active Subscription Details (Verified from server clock) */}
        {currentUser.nitroClaimed && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-y border-zinc-200 dark:border-zinc-800 py-6">
            <div>
              <div className="text-xs text-zinc-500">{t(language, 'nitroActivatedDate')}</div>
              <div className="text-base font-bold text-zinc-900 dark:text-white mt-1 tabular-nums">
                {formatFirestoreDate(currentUser.nitroActivatedAt, language) || '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-zinc-500">{t(language, 'nitroExpiryDate')}</div>
              <div className="text-base font-bold text-zinc-900 dark:text-white mt-1 tabular-nums">
                {formatFirestoreDate(currentUser.nitroExpiresAt, language) || '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-zinc-500">{t(language, 'nitroDaysLeft')}</div>
              <div className="text-base font-bold text-violet-500 mt-1 tabular-nums">
                {serverDaysLeft} {language === 'ar' ? 'يوم' : 'days'}
              </div>
              <div className="text-[11px] text-zinc-500 flex items-center gap-1 mt-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                <span>{t(language, 'nitroServerVerified')}</span>
              </div>
            </div>
          </div>
        )}

        {/* Perks Grid */}
        <div className="space-y-4">
          <h2 className="text-lg font-bold text-zinc-900 dark:text-white">
            {language === 'ar' ? 'مميزات اشتراك DASMAN Nitro' : 'What you unlock with Nitro'}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {perks.map((perk, idx) => {
              const Icon = perk.icon;
              return (
                <div
                  key={idx}
                  className="p-5 rounded-2xl bg-zinc-50 dark:bg-[#1E2028] border border-zinc-200 dark:border-zinc-800/80 flex items-start gap-4"
                >
                  <div className="w-10 h-10 rounded-xl bg-violet-600/15 flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5 text-violet-500" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-white">{perk.title}</h3>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">{perk.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
