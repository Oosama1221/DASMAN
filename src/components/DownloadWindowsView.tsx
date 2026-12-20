import React from 'react';
import { Download, CheckCircle2 } from 'lucide-react';
import { Language } from '../types';
import { DasmanLogo } from './DasmanLogo';
import { t } from '../lib/i18n';

const WINDOWS_DOWNLOAD_URL =
  'https://github.com/Oosama1221/DASMAN/releases/latest/download/DASMAN-Setup.exe';

export const DownloadWindowsView: React.FC<{ language: Language }> = ({ language }) => {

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
                  {language === 'ar'
                    ? 'أحدث إصدار · Windows 10 / Windows 11 · 64-bit'
                    : 'Latest Release · Windows 10 / Windows 11 · 64-bit'}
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

            <div className="pt-2 space-y-2.5">
              <a
                href={WINDOWS_DOWNLOAD_URL}
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-semibold text-sm transition-colors shadow-lg shadow-violet-900/30"
              >
                <Download className="w-4 h-4" />
                <span>{t(language, 'downloadBtn')}</span>
              </a>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {language === 'ar'
                  ? 'يتم تحميل أحدث إصدار مباشرة من GitHub Releases.'
                  : 'Downloads the latest release directly from GitHub Releases.'}
              </p>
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
      </div>
    </div>
  );
};
