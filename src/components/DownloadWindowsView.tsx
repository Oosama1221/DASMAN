import React, { useEffect, useState } from 'react';
import { Download, Monitor, CheckCircle2, Terminal, AlertCircle } from 'lucide-react';
import { Language } from '../types';
import { DasmanLogo } from './DasmanLogo';
import { t } from '../lib/i18n';
import { apiUrl } from '../lib/api';

interface InstallerStatus {
  available: boolean;
  filename: string;
  version: string;
  sizeBytes: number;
  updatedAt: string | null;
  downloadUrl: string | null;
}

export const DownloadWindowsView: React.FC<{ language: Language }> = ({ language }) => {
  const [status, setStatus] = useState<InstallerStatus | null>(null);

  useEffect(() => {
    fetch(apiUrl('/api/download/windows/status'))
      .then((r) => r.json())
      .then((d) => setStatus(d as InstallerStatus))
      .catch(() => setStatus(null));
  }, []);

  const formatSize = (bytes: number) => {
    if (!bytes) return '';
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="flex-1 overflow-y-auto bg-white dark:bg-[#16171E] p-6 sm:p-10">
      <div className="max-w-5xl mx-auto space-y-10 animate-panel-in">
        <div className="grid lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-6 space-y-5">
            <div className="flex items-center gap-3">
              <DasmanLogo size={48} />
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-zinc-900 dark:text-white">
                  {t(language, 'downloadTitle')}
                </h1>
                <div className="text-xs text-zinc-500 font-mono-tabular">
                  v{status?.version || '1.0.0'} · Windows 10 / Windows 11 · 64-bit
                </div>
              </div>
            </div>

            <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
              {t(language, 'downloadSubtitle')}
            </p>

            <div className="space-y-2 text-xs text-zinc-600 dark:text-zinc-400">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-violet-500" />
                <span>{language === 'ar' ? 'مثبّت رسمي باسم DASMAN-Setup.exe' : 'Official NSIS installer: DASMAN-Setup.exe'}</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-violet-500" />
                <span>{language === 'ar' ? 'أيقونة مخصصة على سطح المكتب وشريط المهام' : 'Custom desktop & taskbar application icon'}</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-violet-500" />
                <span>{language === 'ar' ? 'تحكم كامل بالتكبير والتصغير والإغلاق مع Electron' : 'Native window minimize, maximize, and close controls'}</span>
              </div>
            </div>

            <div className="pt-2 space-y-3">
              {status?.available && status.downloadUrl ? (
                <a
                  href={status.downloadUrl}
                  download="DASMAN-Setup.exe"
                  className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-semibold text-sm transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>{t(language, 'downloadBtn')}</span>
                  {status.sizeBytes > 0 && (
                    <span className="text-violet-200 font-mono-tabular text-xs">({formatSize(status.sizeBytes)})</span>
                  )}
                </a>
              ) : (
                <div className="space-y-3">
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-xl bg-zinc-200 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 font-semibold text-sm cursor-not-allowed"
                  >
                    <Monitor className="w-4 h-4" />
                    <span>{t(language, 'downloadBtn')}</span>
                  </button>
                  <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                    <span>{t(language, 'installerNotBuilt')}</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="rounded-3xl overflow-hidden border border-zinc-200 dark:border-zinc-800 shadow-2xl bg-[#0E0F12]">
              <img
                src="/src/assets/images/dasman_desktop_preview_1797695665524.jpg"
                alt="DASMAN Desktop Interface"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover aspect-video"
              />
            </div>
          </div>
        </div>

        {/* Real Electron Builder Guide */}
        <div className="rounded-2xl bg-zinc-50 dark:bg-[#1E2028] border border-zinc-200 dark:border-zinc-800 p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-white">
            <Terminal className="w-4 h-4 text-violet-500" />
            <span>
              {language === 'ar'
                ? 'خطوات بناء ملف التثبيت الحقيقي DASMAN-Setup.exe'
                : 'Build the real DASMAN-Setup.exe installer'}
            </span>
          </div>
          <ol className="text-xs text-zinc-600 dark:text-zinc-300 space-y-2 list-decimal list-inside leading-relaxed">
            <li>
              {language === 'ar' ? 'تثبيت Electron و Electron Builder:' : 'Install Electron and Electron Builder:'}{' '}
              <code className="font-mono-tabular px-1.5 py-0.5 rounded bg-zinc-200 dark:bg-zinc-900 text-violet-600 dark:text-violet-300" dir="ltr">
                npm install -D electron electron-builder
              </code>
            </li>
            <li>
              {language === 'ar' ? 'إضافة أيقونة Windows في المسار:' : 'Place your Windows icon at:'}{' '}
              <code className="font-mono-tabular px-1.5 py-0.5 rounded bg-zinc-200 dark:bg-zinc-900 text-violet-600 dark:text-violet-300" dir="ltr">
                electron/icon.ico
              </code>
            </li>
            <li>
              {language === 'ar' ? 'تشغيل أمر البناء:' : 'Run the build command:'}{' '}
              <code className="font-mono-tabular px-1.5 py-0.5 rounded bg-zinc-200 dark:bg-zinc-900 text-violet-600 dark:text-violet-300" dir="ltr">
                npm run electron:build
              </code>
            </li>
            <li>
              {language === 'ar'
                ? 'بعد انتهاء البناء، سيُنتَج الملف داخل مجلد release/DASMAN-Setup.exe وسيعمل زر التحميل مباشرة.'
                : 'Once built, place the file at release/DASMAN-Setup.exe and the Download button will serve it directly.'}
            </li>
          </ol>
        </div>
      </div>
    </div>
  );
};
