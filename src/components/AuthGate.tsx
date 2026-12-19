import React, { useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  sendPasswordResetEmail,
  signOut,
  User as FirebaseUser,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  XCircle,
  Loader2,
  Mail,
  Lock,
  User,
  Calendar,
  ArrowLeft,
  ArrowRight,
  AlertCircle,
  Globe,
  ShieldCheck,
} from 'lucide-react';
import { auth, db, googleProvider } from '../lib/firebase';
import { apiUrl, isElectronApp } from '../lib/api';
import { DasmanLogo } from './DasmanLogo';
import { DEFAULT_PRIVATE_PREFS, Language, ThemeMode } from '../types';
import { t } from '../lib/i18n';

interface AuthGateProps {
  firebaseUser: FirebaseUser | null;
  needsOnboarding: boolean;
  needsEmailVerification: boolean;
  pendingEmail?: string;
  language: Language;
  theme: ThemeMode;
  onToggleLanguage: () => void;
  onProfileCompleted: () => void;
}

type AuthMode = 'login' | 'register' | 'forgot' | 'verify-email' | 'google-onboarding';

const USERNAME_REGEX = /^[a-zA-Z0-9_]{4,32}$/;

export const AuthGate: React.FC<AuthGateProps> = ({
  firebaseUser,
  needsOnboarding,
  needsEmailVerification,
  pendingEmail,
  language,
  onToggleLanguage,
  onProfileCompleted,
}) => {
  const [mode, setMode] = useState<AuthMode>(() => {
    if (firebaseUser && needsOnboarding) return 'google-onboarding';
    if (firebaseUser && needsEmailVerification) return 'verify-email';
    return 'login';
  });

  const [email, setEmail] = useState(pendingEmail || firebaseUser?.email || '');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState(firebaseUser?.displayName || '');
  const [dob, setDob] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');

  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [otpExpirySec, setOtpExpirySec] = useState(300);
  const [emailProviderConfigured, setEmailProviderConfigured] = useState<boolean | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [pendingRegData, setPendingRegData] = useState<{
    email: string;
    password: string;
    username: string;
    displayName: string;
    dob: string;
  } | null>(null);

  useEffect(() => {
    if (firebaseUser && needsOnboarding) {
      setMode('google-onboarding');
      setEmail(firebaseUser.email || '');
      if (!displayName && firebaseUser.displayName) setDisplayName(firebaseUser.displayName);
    } else if (firebaseUser && needsEmailVerification) {
      setMode('verify-email');
      setEmail(firebaseUser.email || pendingEmail || '');
    }
  }, [firebaseUser, needsOnboarding, needsEmailVerification, pendingEmail, displayName]);

  const [serverConfigOpen, setServerConfigOpen] = useState(false);
  const [desktopServerUrl, setDesktopServerUrl] = useState(() => window.dasmanDesktop?.getServerUrl?.() || '');
  const [desktopServerSaved, setDesktopServerSaved] = useState('');

  const checkEmailProvider = () => {
    fetch(apiUrl('/api/auth/email-config-status'))
      .then((r) => r.json())
      .then((data) => setEmailProviderConfigured(Boolean(data.configured)))
      .catch(() => setEmailProviderConfigured(false));
  };

  useEffect(() => {
    checkEmailProvider();
  }, []);

  const formatAuthError = (err: unknown): string => {
    const code = (err as { code?: string })?.code || '';
    const rawMsg = err instanceof Error ? err.message : String(err || '');
    if (code === 'auth/invalid-action-code' || rawMsg.includes('The requested action is invalid')) {
      return language === 'ar'
        ? 'انتهت صلاحية رابط التحقق أو أن تطبيق سطح المكتب يحتاج الاتصال عبر http://localhost. تأكد من تحديث التطبيق وإضافة localhost في Firebase Authorized Domains، ثم أعد المحاولة.'
        : 'The auth action is invalid or expired. Ensure you are running the latest DASMAN desktop build (served via http://localhost) and that localhost is listed in Firebase Authorized Domains.';
    }
    if (code === 'auth/unauthorized-domain') {
      return language === 'ar'
        ? 'النطاق غير مصرح به في Firebase Console → Authentication → Settings → Authorized domains. أضف localhost ثم أعد المحاولة.'
        : 'This domain is not authorized in Firebase Console → Authentication → Settings → Authorized domains. Add localhost and retry.';
    }
    if (code === 'auth/operation-not-supported-in-this-environment') {
      return language === 'ar'
        ? 'بيئة التشغيل الحالية لا تدعم هذه الطريقة. تأكد من تشغيل أحدث نسخة من DASMAN Desktop.'
        : 'This environment does not support this sign-in method. Please run the updated DASMAN Desktop build.';
    }
    if (code === 'auth/popup-blocked') {
      return language === 'ar'
        ? 'تم حظر نافذة تسجيل الدخول. اسمح بفتح النوافذ المنبثقة ثم أعد المحاولة.'
        : 'Sign-in popup was blocked. Please allow popups and try again.';
    }
    if (code === 'auth/operation-not-allowed') {
      return language === 'ar'
        ? 'مزوّد البريد وكلمة المرور غير مفعل بعد في Firebase Console. استخدم Google Sign-In أو فعّل Email/Password من Firebase Auth.'
        : 'Email/Password sign-in is not enabled yet in Firebase Console. Use Google Sign-In or enable Email/Password in Firebase Auth.';
    }
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      return language === 'ar' ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' : 'Invalid email or password.';
    }
    if (code === 'auth/email-already-in-use') {
      return language === 'ar' ? 'هذا البريد الإلكتروني مسجل مسبقًا.' : 'This email is already registered.';
    }
    if (code === 'auth/network-request-failed' || rawMsg.includes('Failed to fetch')) {
      return language === 'ar'
        ? 'تعذر الاتصال بخادم DASMAN. تحقق من اتصال الإنترنت أو اضبط رابط الخادم من زر إعدادات الخادم أسفل الشاشة.'
        : 'Unable to reach the DASMAN server. Check your internet connection or verify the Server URL below.';
    }
    return rawMsg || (language === 'ar' ? 'حدث خطأ غير متوقع.' : 'Unexpected authentication error.');
  };

  // Real-time username validation against Firestore reservation index
  useEffect(() => {
    if (mode !== 'register' && mode !== 'google-onboarding') return;
    const trimmed = username.trim();
    if (!trimmed) {
      setUsernameStatus('idle');
      return;
    }
    if (!USERNAME_REGEX.test(trimmed)) {
      setUsernameStatus('invalid');
      return;
    }
    setUsernameStatus('checking');
    const timer = window.setTimeout(async () => {
      try {
        const snap = await getDoc(doc(db, 'usernames', trimmed.toLowerCase()));
        setUsernameStatus(snap.exists() ? 'taken' : 'available');
      } catch {
        // Fallback when not signed in yet: still allow proceed and verify strictly on create
        setUsernameStatus('available');
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [username, mode]);

  // OTP countdown timers
  useEffect(() => {
    if (mode !== 'verify-email') return;
    const interval = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
      setOtpExpirySec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [mode]);

  const sendRealVerificationCode = async (targetEmail: string): Promise<boolean> => {
    setError('');
    const resp = await fetch(apiUrl('/api/auth/send-verification'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: targetEmail }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      if (data.error === 'EMAIL_PROVIDER_NOT_CONFIGURED') {
        setEmailProviderConfigured(false);
        setError(t(language, 'emailProviderNotice'));
      } else if (data.error === 'RESEND_COOLDOWN') {
        setResendCooldown(Number(data.retryAfterSec || 60));
        setError(data.message || 'Please wait before resending.');
      } else if (data.error === 'BACKEND_UNREACHABLE' || data.error === 'SERVER_URL_NOT_CONFIGURED') {
        setError(
          language === 'ar'
            ? 'تعذر الوصول إلى خادم إرسال رموز التحقق. تأكد من رابط الخادم في إعدادات نسخة الكمبيوتر وأن الخادم يعمل.'
            : data.message || 'Could not reach DASMAN verification server. Check the desktop Server URL.'
        );
      } else {
        setError(data.message || 'Failed to send verification email.');
      }
      return false;
    }
    setEmailProviderConfigured(true);
    setResendCooldown(Number(data.resendCooldownSec || 60));
    setOtpExpirySec(Number(data.expiresInSec || 300));
    setOtpDigits(['', '', '', '', '', '']);
    return true;
  };

  const createUserDocuments = async (params: {
    user: FirebaseUser;
    username: string;
    displayName: string;
    dob: string;
    emailVerified: boolean;
  }) => {
    const cleanUser = params.username.trim();
    const lower = cleanUser.toLowerCase();
    const tagId = String(Math.floor(1000 + Math.random() * 9000));

    // Check uniqueness right before creation (skip rewrite if already reserved by this uid)
    const existingUsername = await getDoc(doc(db, 'usernames', lower));
    if (existingUsername.exists() && existingUsername.data()?.uid !== params.user.uid) {
      throw new Error(language === 'ar' ? 'اسم المستخدم مستخدم بالفعل' : 'Username is already taken.');
    }

    if (!existingUsername.exists()) {
      await setDoc(doc(db, 'usernames', lower), {
        uid: params.user.uid,
        username: cleanUser,
        createdAt: serverTimestamp(),
      });
    }

    await setDoc(doc(db, 'users', params.user.uid), {
      uid: params.user.uid,
      username: cleanUser,
      usernameLower: lower,
      displayName: params.displayName.trim() || cleanUser,
      tagId,
      avatarUrl: params.user.photoURL || '',
      bannerUrl: '',
      bannerColor: '#4c1d95',
      accentColor: '#7c3aed',
      bio: '',
      status: 'online',
      customStatus: '',
      badges: ['early_supporter'],
      nitroActive: false,
      nitroClaimed: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'users_private', params.user.uid), {
      uid: params.user.uid,
      email: (params.user.email || email).toLowerCase(),
      emailVerified: params.emailVerified,
      dob: params.dob || '',
      language,
      theme: 'dark',
      ...DEFAULT_PRIVATE_PREFS,
      updatedAt: serverTimestamp(),
    });
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      onProfileCompleted();
    } catch (err: unknown) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    const cleanEmail = email.trim().toLowerCase();
    const cleanUser = username.trim();

    if (!USERNAME_REGEX.test(cleanUser)) {
      setError(t(language, 'usernameInvalid'));
      return;
    }
    if (usernameStatus === 'taken') {
      setError(t(language, 'usernameTaken'));
      return;
    }
    if (password.length < 6) {
      setError(language === 'ar' ? 'يجب أن تكون كلمة المرور 6 أحرف على الأقل.' : 'Password must be at least 6 characters.');
      return;
    }
    if (!dob) {
      setError(language === 'ar' ? 'يرجى إدخال تاريخ الميلاد الحقيقي.' : 'Please enter your real date of birth.');
      return;
    }

    setBusy(true);
    try {
      const sent = await sendRealVerificationCode(cleanEmail);
      if (!sent) {
        setBusy(false);
        return;
      }
      setPendingRegData({
        email: cleanEmail,
        password,
        username: cleanUser,
        displayName: displayName.trim() || cleanUser,
        dob,
      });
      setMode('verify-email');
      setSuccess(
        language === 'ar'
          ? 'تم إرسال رمز التحقق المكون من 6 أرقام إلى بريدك الإلكتروني.'
          : 'A 6-digit verification code has been sent to your email.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration error.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const code = otpDigits.join('');
    if (!/^\d{6}$/.test(code)) {
      setError(language === 'ar' ? 'يرجى إدخال رمز مكون من 6 أرقام.' : 'Please enter all 6 digits.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const targetEmail = (pendingRegData?.email || email).trim().toLowerCase();
      const resp = await fetch(apiUrl('/api/auth/verify-code'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: targetEmail, code }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.verified) {
        setError(data.message || (language === 'ar' ? 'رمز التحقق غير صحيح.' : 'Incorrect verification code.'));
        setBusy(false);
        return;
      }

      // Create real Firebase account if starting from registration
      if (pendingRegData) {
        const cred = await createUserWithEmailAndPassword(auth, pendingRegData.email, pendingRegData.password);
        await createUserDocuments({
          user: cred.user,
          username: pendingRegData.username,
          displayName: pendingRegData.displayName,
          dob: pendingRegData.dob,
          emailVerified: true,
        });
      } else if (firebaseUser) {
        await setDoc(
          doc(db, 'users_private', firebaseUser.uid),
          { emailVerified: true, updatedAt: serverTimestamp() },
          { merge: true }
        );
      }

      setSuccess(t(language, 'verifySuccess'));
      window.setTimeout(() => {
        onProfileCompleted();
      }, 900);
    } catch (err: unknown) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const userSnap = await getDoc(doc(db, 'users', cred.user.uid));
      if (!userSnap.exists()) {
        setEmail(cred.user.email || '');
        setDisplayName(cred.user.displayName || '');
        const suggested = (cred.user.email?.split('@')[0] || 'dasman_user').replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 20);
        setUsername(suggested.length >= 4 ? suggested : `${suggested}_user`);
        setMode('google-onboarding');
      } else {
        onProfileCompleted();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err || '');
      if (!msg.includes('popup-closed-by-user')) {
        setError(formatAuthError(err));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleOnboarding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setError('');
    const cleanUser = username.trim();
    if (!USERNAME_REGEX.test(cleanUser)) {
      setError(t(language, 'usernameInvalid'));
      return;
    }
    if (usernameStatus === 'taken') {
      setError(t(language, 'usernameTaken'));
      return;
    }
    if (!dob) {
      setError(language === 'ar' ? 'يرجى إدخال تاريخ الميلاد.' : 'Please enter your date of birth.');
      return;
    }
    setBusy(true);
    try {
      await createUserDocuments({
        user: firebaseUser,
        username: cleanUser,
        displayName: displayName.trim() || firebaseUser.displayName || cleanUser,
        dob,
        emailVerified: true,
      });
      onProfileCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete profile setup.');
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setSuccess(
        language === 'ar'
          ? 'تم إرسال رابط استعادة كلمة المرور إلى بريدك الإلكتروني.'
          : 'Password reset link has been sent to your email.'
      );
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleOtpChange = (index: number, value: string) => {
    const clean = value.replace(/\D/g, '');
    if (!clean) {
      const next = [...otpDigits];
      next[index] = '';
      setOtpDigits(next);
      return;
    }
    if (clean.length > 1) {
      const chars = clean.slice(0, 6).split('');
      const next = ['', '', '', '', '', ''];
      chars.forEach((ch, idx) => {
        next[idx] = ch;
      });
      setOtpDigits(next);
      const focusIdx = Math.min(chars.length, 5);
      otpRefs.current[focusIdx]?.focus();
      return;
    }
    const next = [...otpDigits];
    next[index] = clean;
    setOtpDigits(next);
    if (index < 5) otpRefs.current[index + 1]?.focus();
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const BackIcon = language === 'ar' ? ArrowRight : ArrowLeft;

  return (
    <div className="min-h-screen w-full bg-[#0E0F12] text-zinc-100 grid lg:grid-cols-12 relative overflow-hidden">
      {/* Atmospheric Hero Artwork Panel (Desktop) */}
      <div className="hidden lg:flex lg:col-span-6 relative flex-col justify-between p-12 overflow-hidden border-e border-zinc-800/80">
        <img
          src="/src/assets/images/dasman_hero_auth_1797695665052.jpg"
          alt="DASMAN Architecture"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-80"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0E0F12] via-[#0E0F12]/45 to-violet-950/35" />

        <div className="relative z-10 flex items-center gap-3">
          <DasmanLogo size={44} />
          <span className="font-display text-2xl font-extrabold tracking-[0.14em] text-white">DASMAN</span>
        </div>

        <div className="relative z-10 max-w-lg space-y-5">
          <h1 className="font-display text-4xl font-bold leading-tight text-white [text-wrap:balance]">
            {language === 'ar'
              ? 'مساحتك الصوتية والاجتماعية المتكاملة بدون قيود'
              : 'Your unified space for voice, teams, and real-time chat'}
          </h1>
          <p className="text-zinc-300 text-base leading-relaxed">
            {language === 'ar'
              ? 'سيرفرات مخصصة، رومات صوتية فورية عبر WebRTC، رسائل مشفرة، ومزايا DASMAN Nitro المجانية لمدة سنة كاملة.'
              : 'Custom servers, WebRTC voice rooms, live screen sharing, friends, and one full free year of DASMAN Nitro.'}
          </p>
          <div className="flex items-center gap-4 pt-2 text-xs text-zinc-400">
            <span>WebRTC Voice</span>
            <span aria-hidden="true">·</span>
            <span>Real-time Firestore</span>
            <span aria-hidden="true">·</span>
            <span>Windows & Web</span>
          </div>
        </div>
      </div>

      {/* Form Panel */}
      <div className="lg:col-span-6 flex flex-col justify-center items-center p-6 sm:p-10 relative">
        <div className="absolute top-6 end-6 flex items-center gap-2">
          {isElectronApp() && (
            <button
              type="button"
              onClick={() => setServerConfigOpen((v) => !v)}
              className="px-3 py-1.5 rounded-lg bg-[#1A1B22] hover:bg-[#242631] border border-zinc-800 text-xs font-medium text-zinc-300 transition-colors whitespace-nowrap"
            >
              {language === 'ar' ? 'إعداد الخادم' : 'Server URL'}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleLanguage}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1A1B22] hover:bg-[#242631] border border-zinc-800 text-xs font-medium text-zinc-300 transition-colors whitespace-nowrap"
          >
            <Globe className="w-3.5 h-3.5 text-violet-400" />
            <span>{language === 'ar' ? 'English' : 'العربية'}</span>
          </button>
        </div>

        {isElectronApp() && serverConfigOpen && (
          <div className="w-full max-w-md mb-4 p-4 rounded-xl bg-[#16171E] border border-zinc-800 space-y-2.5 text-xs">
            <div className="font-semibold text-zinc-200">
              {language === 'ar' ? 'رابط خادم DASMAN الخلفي (لإرسال رموز التحقق والصوت)' : 'DASMAN Backend Server URL'}
            </div>
            <div className="flex gap-2">
              <input
                type="url"
                dir="ltr"
                value={desktopServerUrl}
                onChange={(e) => setDesktopServerUrl(e.target.value)}
                placeholder="https://your-dasman-server.example.com"
                className="flex-1 px-3 py-2 rounded-lg bg-[#0E0F12] border border-zinc-700 text-white font-mono-tabular focus:outline-none focus:border-violet-500"
              />
              <button
                type="button"
                onClick={async () => {
                  const res = await window.dasmanDesktop?.setServerUrl?.(desktopServerUrl);
                  if (res?.ok) {
                    setDesktopServerSaved(language === 'ar' ? 'تم الحفظ!' : 'Saved!');
                    checkEmailProvider();
                    window.setTimeout(() => setDesktopServerSaved(''), 2000);
                  } else {
                    setError(res?.error || 'Invalid URL');
                  }
                }}
                className="px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-medium whitespace-nowrap"
              >
                {language === 'ar' ? 'حفظ' : 'Save'}
              </button>
            </div>
            {desktopServerSaved && <div className="text-emerald-400">{desktopServerSaved}</div>}
          </div>
        )}

        <div className="w-full max-w-md space-y-6 animate-panel-in">
          <div className="flex lg:hidden items-center gap-3 justify-center mb-2">
            <DasmanLogo size={40} />
            <span className="font-display text-2xl font-extrabold tracking-[0.14em] text-white">DASMAN</span>
          </div>

          <div className="space-y-1.5 text-center">
            <h2 className="font-display text-2xl font-bold text-white">
              {mode === 'login' && t(language, 'loginTitle')}
              {mode === 'register' && t(language, 'registerTitle')}
              {mode === 'forgot' && t(language, 'forgotTitle')}
              {mode === 'verify-email' && t(language, 'verifyTitle')}
              {mode === 'google-onboarding' && (language === 'ar' ? 'إكمال إعداد حسابك' : 'Finish setting up your profile')}
            </h2>
            <p className="text-sm text-zinc-400">
              {mode === 'login' && t(language, 'loginSubtitle')}
              {mode === 'register' && t(language, 'registerSubtitle')}
              {mode === 'forgot' && t(language, 'forgotSubtitle')}
              {mode === 'verify-email' && (
                <>
                  {t(language, 'verifySubtitle')}{' '}
                  <span className="text-violet-300 font-mono-tabular">{pendingRegData?.email || email}</span>
                </>
              )}
              {mode === 'google-onboarding' &&
                (language === 'ar' ? 'اختر اسم مستخدم فريد وتاريخ ميلادك للدخول' : 'Choose your unique username and date of birth')}
            </p>
          </div>

          {error && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs leading-relaxed">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              <span>{success}</span>
            </div>
          )}

          {/* LOGIN */}
          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-zinc-300">{t(language, 'email')}</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-zinc-500 absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@gmail.com"
                    className="w-full ps-10 pe-3 py-2.5 rounded-lg bg-[#16171E] border border-zinc-800 focus:border-violet-500 focus:outline-none text-sm text-white placeholder-zinc-500"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-zinc-300">{t(language, 'password')}</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-500 absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full ps-10 pe-3 py-2.5 rounded-lg bg-[#16171E] border border-zinc-800 focus:border-violet-500 focus:outline-none text-sm text-white placeholder-zinc-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setSuccess('');
                    setMode('forgot');
                  }}
                  className="text-xs text-violet-400 hover:text-violet-300 pt-1"
                >
                  {t(language, 'forgotPasswordLink')}
                </button>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{t(language, 'loginBtn')}</span>
              </button>

              <div className="relative py-2">
                <div className="border-t border-zinc-800" />
                <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-[#0E0F12] px-3 text-xs text-zinc-500">
                  {language === 'ar' ? 'أو' : 'OR'}
                </span>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleSignIn}
                className="w-full py-2.5 rounded-lg bg-[#1B1D25] hover:bg-[#232530] border border-zinc-700/80 text-white font-medium text-sm transition-colors flex items-center justify-center gap-2.5"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <path fill="#EA4335" d="M12 5c1.6 0 3 .6 4.1 1.7l3.1-3.1C17.3 1.7 14.8 1 12 1 7.4 1 3.5 3.6 1.6 7.4l3.7 2.8C6.2 7.2 8.9 5 12 5z" />
                  <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6l3.7 2.9c2.2-2 3.7-5 3.7-8.7z" />
                  <path fill="#FBBC05" d="M5.3 14.8c-.2-.7-.4-1.5-.4-2.3s.1-1.6.4-2.3L1.6 7.4C.6 9.3 0 11.4 0 12.5s.6 3.2 1.6 5.1l3.7-2.8z" />
                  <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3.1 0-5.8-2.1-6.7-5l-3.7 2.8C3.5 21 7.4 24 12 24z" />
                </svg>
                <span>{t(language, 'googleBtn')}</span>
              </button>

              <p className="text-center text-xs text-zinc-400 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setSuccess('');
                    setMode('register');
                  }}
                  className="text-violet-400 hover:text-violet-300 font-medium"
                >
                  {t(language, 'needAccount')}
                </button>
              </p>
            </form>
          )}

          {/* REGISTER */}
          {mode === 'register' && (
            <form onSubmit={handleRegisterStart} className="space-y-3.5">
              {emailProviderConfigured === false && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs leading-relaxed">
                  {t(language, 'emailProviderNotice')}
                </div>
              )}

              <div className="space-y-1">
                <label className="block text-xs font-medium text-zinc-300">{t(language, 'email')}</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-zinc-500 absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@gmail.com"
                    className="w-full ps-10 pe-3 py-2.5 rounded-lg bg-[#16171E] border border-zinc-800 focus:border-violet-500 focus:outline-none text-sm text-white"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-zinc-300">{t(language, 'username')}</label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-500 absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    dir="ltr"
                    minLength={4}
                    maxLength={32}
                    value={username}
                    onChange={(e) => setUsername(e.target.value.replace(/\s+/g, ''))}
                    placeholder="dasman_player"
                    className={`w-full ps-10 pe-9 py-2.5 rounded-lg bg-[#16171E] border focus:outline-none text-sm text-white font-mono-tabular ${
                      usernameStatus === 'available'
                        ? 'border-emerald-500/70'
                        : usernameStatus === 'taken' || usernameStatus === 'invalid'
                          ? 'border-rose-500/70'
                          : 'border-zinc-800 focus:border-violet-500'
                    }`}
                  />
                  <div className="absolute end-3 top-1/2 -translate-y-1/2">
                    {usernameStatus === 'checking' && <Loader2 className="w-4 h-4 text-zinc-400 animate-spin" />}
                    {usernameStatus === 'available' && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                    {(usernameStatus === 'taken' || usernameStatus === 'invalid') && <XCircle className="w-4 h-4 text-rose-400" />}
                  </div>
                </div>
                {usernameStatus === 'available' && (
                  <p className="text-[11px] text-emerald-400">{t(language, 'usernameAvailable')}</p>
                )}
                {usernameStatus === 'taken' && (
                  <p className="text-[11px] text-rose-400">{t(language, 'usernameTaken')}</p>
                )}
                {usernameStatus === 'invalid' && (
                  <p className="text-[11px] text-rose-400">{t(language, 'usernameInvalid')}</p>
                )}
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-zinc-300">{t(language, 'displayName')}</label>
                <input
                  type="text"
                  required
                  maxLength={64}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={language === 'ar' ? 'الاسم الذي سيظهر للآخرين' : 'How others see you'}
                  className="w-full px-3 py-2.5 rounded-lg bg-[#16171E] border border-zinc-800 focus:border-violet-500 focus:outline-none text-sm text-white"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-zinc-300">{t(language, 'password')}</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-500 absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full ps-10 pe-3 py-2.5 rounded-lg bg-[#16171E] border border-zinc-800 focus:border-violet-500 focus:outline-none text-sm text-white"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-zinc-300">{t(language, 'dob')}</label>
                <div className="relative">
                  <Calendar className="w-4 h-4 text-zinc-500 absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="date"
                    required
                    value={dob}
                    max={new Date().toISOString().split('T')[0]}
                    onChange={(e) => setDob(e.target.value)}
                    className="w-full ps-10 pe-3 py-2.5 rounded-lg bg-[#16171E] border border-zinc-800 focus:border-violet-500 focus:outline-none text-sm text-white"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || usernameStatus === 'taken' || usernameStatus === 'invalid'}
                className="w-full py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{t(language, 'continueBtn')}</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleSignIn}
                className="w-full py-2.5 rounded-lg bg-[#1B1D25] hover:bg-[#232530] border border-zinc-700/80 text-white font-medium text-sm transition-colors"
              >
                {t(language, 'googleBtn')}
              </button>

              <p className="text-center text-xs text-zinc-400">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setSuccess('');
                    setMode('login');
                  }}
                  className="text-violet-400 hover:text-violet-300 font-medium"
                >
                  {t(language, 'alreadyHaveAccount')}
                </button>
              </p>
            </form>
          )}

          {/* EMAIL OTP VERIFICATION */}
          {mode === 'verify-email' && (
            <form onSubmit={handleVerifyOtp} className="space-y-5">
              <div className="flex justify-center">
                <div className="w-14 h-14 rounded-2xl bg-violet-600/20 border border-violet-500/40 flex items-center justify-center">
                  <ShieldCheck className="w-7 h-7 text-violet-400" />
                </div>
              </div>

              <div className="flex justify-center gap-2.5" dir="ltr">
                {otpDigits.map((digit, idx) => (
                  <input
                    key={idx}
                    ref={(el) => {
                      otpRefs.current[idx] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={digit}
                    onChange={(e) => handleOtpChange(idx, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                    className="w-12 h-14 text-center text-2xl font-bold font-mono-tabular rounded-xl bg-[#16171E] border border-zinc-700 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/25 focus:outline-none text-white"
                  />
                ))}
              </div>

              <div className="text-center text-xs text-zinc-400 font-mono-tabular">
                {otpExpirySec > 0
                  ? `${language === 'ar' ? 'تنتهي صلاحية الرمز خلال' : 'Code expires in'} ${formatTimer(otpExpirySec)}`
                  : language === 'ar'
                    ? 'انتهت صلاحية الرمز. أعد الإرسال.'
                    : 'Code expired. Please resend.'}
              </div>

              <button
                type="submit"
                disabled={busy || otpExpirySec <= 0}
                className="w-full py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{t(language, 'verifyEmailBtn')}</span>
              </button>

              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  disabled={resendCooldown > 0 || busy}
                  onClick={() => sendRealVerificationCode((pendingRegData?.email || email).trim().toLowerCase())}
                  className="text-violet-400 hover:text-violet-300 disabled:text-zinc-500 font-medium"
                >
                  {resendCooldown > 0
                    ? `${t(language, 'resendIn')} ${resendCooldown}s`
                    : t(language, 'resendCode')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setSuccess('');
                    setMode('register');
                  }}
                  className="text-zinc-400 hover:text-zinc-200"
                >
                  {t(language, 'editEmail')}
                </button>
              </div>
            </form>
          )}

          {/* GOOGLE FIRST-TIME ONBOARDING */}
          {mode === 'google-onboarding' && (
            <form onSubmit={handleGoogleOnboarding} className="space-y-4">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-zinc-300">{t(language, 'username')}</label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-500 absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    dir="ltr"
                    minLength={4}
                    maxLength={32}
                    value={username}
                    onChange={(e) => setUsername(e.target.value.replace(/\s+/g, ''))}
                    className={`w-full ps-10 pe-9 py-2.5 rounded-lg bg-[#16171E] border focus:outline-none text-sm text-white font-mono-tabular ${
                      usernameStatus === 'available'
                        ? 'border-emerald-500/70'
                        : usernameStatus === 'taken' || usernameStatus === 'invalid'
                          ? 'border-rose-500/70'
                          : 'border-zinc-800 focus:border-violet-500'
                    }`}
                  />
                  <div className="absolute end-3 top-1/2 -translate-y-1/2">
                    {usernameStatus === 'checking' && <Loader2 className="w-4 h-4 text-zinc-400 animate-spin" />}
                    {usernameStatus === 'available' && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                    {(usernameStatus === 'taken' || usernameStatus === 'invalid') && <XCircle className="w-4 h-4 text-rose-400" />}
                  </div>
                </div>
                {usernameStatus === 'available' && <p className="text-[11px] text-emerald-400">{t(language, 'usernameAvailable')}</p>}
                {usernameStatus === 'taken' && <p className="text-[11px] text-rose-400">{t(language, 'usernameTaken')}</p>}
                {usernameStatus === 'invalid' && <p className="text-[11px] text-rose-400">{t(language, 'usernameInvalid')}</p>}
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-zinc-300">{t(language, 'displayName')}</label>
                <input
                  type="text"
                  required
                  maxLength={64}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg bg-[#16171E] border border-zinc-800 focus:border-violet-500 focus:outline-none text-sm text-white"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-zinc-300">{t(language, 'dob')}</label>
                <input
                  type="date"
                  required
                  value={dob}
                  max={new Date().toISOString().split('T')[0]}
                  onChange={(e) => setDob(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg bg-[#16171E] border border-zinc-800 focus:border-violet-500 focus:outline-none text-sm text-white"
                />
              </div>

              <button
                type="submit"
                disabled={busy || usernameStatus === 'taken' || usernameStatus === 'invalid'}
                className="w-full py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-semibold text-sm transition-colors"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : language === 'ar' ? 'دخول إلى DASMAN' : 'Enter DASMAN'}
              </button>

              <button
                type="button"
                onClick={() => signOut(auth)}
                className="w-full text-xs text-zinc-400 hover:text-zinc-200 pt-1"
              >
                {t(language, 'logOut')}
              </button>
            </form>
          )}

          {/* FORGOT PASSWORD */}
          {mode === 'forgot' && (
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-zinc-300">{t(language, 'email')}</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@gmail.com"
                  className="w-full px-3 py-2.5 rounded-lg bg-[#16171E] border border-zinc-800 focus:border-violet-500 focus:outline-none text-sm text-white"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-semibold text-sm transition-colors"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : t(language, 'sendResetBtn')}
              </button>

              <button
                type="button"
                onClick={() => {
                  setError('');
                  setSuccess('');
                  setMode('login');
                }}
                className="flex items-center justify-center gap-1.5 w-full text-xs text-zinc-400 hover:text-zinc-200"
              >
                <BackIcon className="w-3.5 h-3.5" />
                <span>{t(language, 'backToLogin')}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
