import React, { useEffect, useState } from 'react';
import type { CompanyAccent } from '../types/logistics';
import { COMPANY_ACCENT_STYLES } from '../lib/companyAccents';

interface ClientLogoBadgeProps {
  name: string;
  code?: string;
  logoUrl?: string;
  accentColor?: CompanyAccent;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', { box: string; text: string }> = {
  sm: { box: 'w-8 h-8 rounded-lg', text: 'text-[10px]' },
  md: { box: 'w-11 h-11 rounded-xl', text: 'text-xs' },
  lg: { box: 'w-14 h-14 rounded-2xl', text: 'text-sm' },
};

function deriveMonogram(name: string, code?: string): string {
  const cleanCode = (code ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (cleanCode.length >= 2 && cleanCode.length <= 4) return cleanCode;
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0 && !['de', 'del', 'la', 'el', 'y'].includes(w.toLowerCase()));
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return name.trim().slice(0, 3).toUpperCase() || 'CL';
}

export const ClientLogoBadge: React.FC<ClientLogoBadgeProps> = ({
  name,
  code,
  logoUrl,
  accentColor = 'slate',
  size = 'md',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [logoUrl]);

  const dims = SIZE_CLASSES[size];
  const accent = COMPANY_ACCENT_STYLES[accentColor] ?? COMPANY_ACCENT_STYLES.slate;
  const trimmedLogo = logoUrl?.trim();

  if (trimmedLogo && !imgFailed) {
    return (
      <div
        className={`${dims.box} bg-white border border-slate-200 p-1 flex items-center justify-center overflow-hidden shrink-0`}
        title={name}
      >
        <img
          src={trimmedLogo}
          alt={`Logo ${name}`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-contain"
        />
      </div>
    );
  }

  return (
    <div
      className={`${dims.box} ${accent.iconBg} text-white font-bold font-mono tracking-tight flex items-center justify-center shrink-0 select-none ${dims.text}`}
      title={name}
      aria-label={`Monograma ${name}`}
    >
      {deriveMonogram(name, code)}
    </div>
  );
};
