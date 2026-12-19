import React, { useState } from 'react';
import { EffectiveStatus, UserStatus } from '../types';

interface AvatarProps {
  src?: string;
  name: string;
  size?: number;
  status?: EffectiveStatus | UserStatus | null;
  speaking?: boolean;
  accentColor?: string;
  className?: string;
  rounded?: 'full' | 'xl';
}

const STATUS_COLORS: Record<string, string> = {
  online: 'bg-emerald-500',
  idle: 'bg-amber-400',
  dnd: 'bg-rose-500',
  offline: 'bg-zinc-500',
  invisible: 'bg-zinc-500',
};

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  size = 36,
  status = null,
  speaking = false,
  accentColor = '#7C3AED',
  className = '',
  rounded = 'full',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const initials = (name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || '?';

  const radiusClass = rounded === 'full' ? 'rounded-full' : 'rounded-xl';
  const dotSize = Math.max(10, Math.round(size * 0.3));

  return (
    <div
      className={`relative inline-flex shrink-0 select-none ${speaking ? 'ring-speaking' : ''} ${radiusClass} ${className}`}
      style={{ width: size, height: size }}
    >
      {src && !imgFailed ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`w-full h-full object-cover ${radiusClass}`}
        />
      ) : (
        <div
          className={`w-full h-full flex items-center justify-center font-semibold text-white ${radiusClass}`}
          style={{
            background: `linear-gradient(135deg, ${accentColor}, #1e1b4b)`,
            fontSize: Math.max(11, Math.round(size * 0.38)),
          }}
        >
          {initials}
        </div>
      )}

      {status && (
        <span
          aria-label={status}
          className={`absolute bottom-0 end-0 rounded-full border-2 border-[#131419] dark:border-[#131419] ${
            STATUS_COLORS[status] || STATUS_COLORS.offline
          }`}
          style={{ width: dotSize, height: dotSize }}
        />
      )}
    </div>
  );
};
