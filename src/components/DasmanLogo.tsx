import React from 'react';

interface DasmanLogoProps {
  size?: number;
  className?: string;
}

export const DasmanLogo: React.FC<DasmanLogoProps> = ({ size = 36, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 40 40"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-label="DASMAN Logo"
  >
    <defs>
      <linearGradient id="dasmanShield" x1="4" y1="2" x2="36" y2="38" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#9333EA" />
        <stop offset="100%" stopColor="#4C1D95" />
      </linearGradient>
      <linearGradient id="dasmanFacet" x1="12" y1="10" x2="29" y2="30" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#E9D5FF" />
        <stop offset="100%" stopColor="#A78BFA" />
      </linearGradient>
    </defs>
    <path
      d="M20 2L35 10.66V27.34L20 36L5 27.34V10.66L20 2Z"
      fill="url(#dasmanShield)"
    />
    <path
      d="M20 5.6L31.8 12.4V25.6L20 32.4L8.2 25.6V12.4L20 5.6Z"
      fill="#0F1016"
    />
    <path
      d="M14.5 12H20.8C25.2 12 28 14.9 28 19C28 23.1 25.2 26 20.8 26H14.5V12ZM18.3 15.4V22.6H20.6C22.8 22.6 24.2 21.2 24.2 19C24.2 16.8 22.8 15.4 20.6 15.4H18.3Z"
      fill="url(#dasmanFacet)"
    />
  </svg>
);

export const NitroBadge: React.FC<{ size?: number; title?: string }> = ({ size = 16, title = 'DASMAN Nitro' }) => (
  <span
    title={title}
    className="inline-flex items-center justify-center rounded bg-gradient-to-tr from-violet-700 via-purple-500 to-fuchsia-400 p-[2px] shrink-0"
    style={{ width: size + 2, height: size + 2 }}
  >
    <svg width={size - 2} height={size - 2} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2L19 7V17L12 22L5 17V7L12 2Z" fill="#0F1016" />
      <path d="M12 6L15.5 12L12 18L8.5 12L12 6Z" fill="#E9D5FF" />
    </svg>
  </span>
);
