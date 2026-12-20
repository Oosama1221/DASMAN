import React, { useEffect, useRef } from 'react';

export interface ContextMenuItem {
  label: string;
  icon?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  onClick: () => void;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
  rtl?: boolean;
}

export const ContextMenu: React.FC<ContextMenuProps> = ({ x, y, items, onClose, rtl = false }) => {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onScroll = () => onClose();
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [onClose]);

  const maxX = typeof window !== 'undefined' ? window.innerWidth - 220 : x;
  const maxY = typeof window !== 'undefined' ? window.innerHeight - Math.max(items.length * 36 + 24, 160) : y;
  const left = Math.max(8, Math.min(x, maxX));
  const top = Math.max(8, Math.min(y, maxY));

  return (
    <div
      ref={ref}
      dir={rtl ? 'rtl' : 'ltr'}
      className="fixed z-[100] w-52 rounded-xl bg-[#111214] dark:bg-[#111214] border border-zinc-800 shadow-2xl p-1.5 space-y-0.5 text-xs animate-panel-in"
      style={{ left, top }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item, idx) => (
        <React.Fragment key={idx}>
          {item.dividerBefore && <div className="my-1 border-t border-zinc-800" />}
          <button
            type="button"
            disabled={item.disabled}
            onClick={() => {
              if (item.disabled) return;
              item.onClick();
              onClose();
            }}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-start transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              item.danger
                ? 'text-rose-400 hover:bg-rose-600 hover:text-white'
                : 'text-zinc-200 hover:bg-violet-600 hover:text-white'
            }`}
          >
            {item.icon && <span className="w-4 h-4 flex items-center justify-center shrink-0">{item.icon}</span>}
            <span className="truncate font-medium">{item.label}</span>
          </button>
        </React.Fragment>
      ))}
    </div>
  );
};
