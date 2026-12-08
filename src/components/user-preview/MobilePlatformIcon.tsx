import React, { useEffect, useState } from 'react';
import { SWATCH_BG_CLASSES } from './types';

interface MobilePlatformIconProps {
  name: string;
  iconUrl: string | null;
  accentColor?: string;
  size?: 'sm' | 'md' | 'lg';
  borderClass?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', { box: string; img: string; text: string }> = {
  sm: { box: 'w-9 h-9 rounded-lg', img: 'w-5 h-5', text: 'text-sm' },
  md: { box: 'w-11 h-11 rounded-xl', img: 'w-6 h-6', text: 'text-base' },
  lg: { box: 'w-12 h-12 rounded-xl', img: 'w-7 h-7', text: 'text-lg' },
};

export function MobilePlatformIcon({
  name,
  iconUrl,
  accentColor = '#18181B',
  size = 'md',
  borderClass = 'border-zinc-800',
}: MobilePlatformIconProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [iconUrl]);

  const initial = (name.trim().charAt(0) || 'P').toUpperCase();
  const swatchClass = SWATCH_BG_CLASSES[accentColor] ?? 'bg-[#18181B] text-zinc-50';
  const dim = SIZE_CLASSES[size];

  return (
    <div
      className={`shrink-0 flex items-center justify-center overflow-hidden border ${dim.box} ${borderClass} ${swatchClass}`}
    >
      {iconUrl && !failed ? (
        <img
          src={iconUrl}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`object-contain ${dim.img}`}
        />
      ) : (
        <span className={`font-bold select-none leading-none ${dim.text}`}>{initial}</span>
      )}
    </div>
  );
}
