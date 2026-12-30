'use client';

import React from 'react';
import { Globe } from 'lucide-react';
import { hasFlag } from 'country-flag-icons';
import * as FlagIcons from 'country-flag-icons/react/3x2';

const LEGACY_NAME_TO_CODE: Record<string, string> = {
  MOZAMBIQUE: 'MZ',
  'MOÇAMBIQUE': 'MZ',
  PORTUGAL: 'PT',
  BRAZIL: 'BR',
  BRASIL: 'BR',
  ANGOLA: 'AO',
  'SOUTH AFRICA': 'ZA',
  'ÁFRICA DO SUL': 'ZA',
  'UNITED STATES': 'US',
  'ESTADOS UNIDOS': 'US',
  'UNITED KINGDOM': 'GB',
  'REINO UNIDO': 'GB',
  AUSTRALIA: 'AU',
  'AUSTRÁLIA': 'AU',
  SWEDEN: 'SE',
  'SUÉCIA': 'SE',
  GERMANY: 'DE',
  FRANCE: 'FR',
  SPAIN: 'ES',
  ITALY: 'IT',
  CANADA: 'CA',
};

let ptRegionNames: Intl.DisplayNames | null = null;
function getRegionDisplayNames(): Intl.DisplayNames | null {
  if (ptRegionNames) return ptRegionNames;
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      ptRegionNames = new Intl.DisplayNames(['pt'], { type: 'region' });
    }
  } catch {
    ptRegionNames = null;
  }
  return ptRegionNames;
}

export function resolveCountryCode(raw?: string | null): string {
  if (!raw) return 'XX';
  const upper = raw.trim().toUpperCase();
  if (!upper || upper === 'XX' || upper === 'T1' || upper === 'UNKNOWN' || upper === 'LOCAL') {
    return 'XX';
  }
  if (/^[A-Z]{2}$/.test(upper)) return upper;
  return LEGACY_NAME_TO_CODE[upper] || 'XX';
}

export function getCountryNamePt(rawCode?: string | null): string {
  const code = resolveCountryCode(rawCode);
  if (code === 'XX') return 'Desconhecido / Local';
  try {
    const dn = getRegionDisplayNames();
    const label = dn?.of(code);
    if (label && label.toUpperCase() !== code) return label;
  } catch {
    // fallback abaixo
  }
  return code;
}

interface CountryFlagProps {
  code?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
  title?: string;
}

const SIZE_CLASSES: Record<NonNullable<CountryFlagProps['size']>, string> = {
  xs: 'w-3.5 h-2.5',
  sm: 'w-4 h-3',
  md: 'w-6 h-4',
  lg: 'w-8 h-6',
};

export default function CountryFlag({
  code,
  size = 'md',
  className = '',
  title,
}: CountryFlagProps) {
  const iso = resolveCountryCode(code);
  const label = title || getCountryNamePt(iso);
  const sizeClass = SIZE_CLASSES[size];

  if (iso !== 'XX' && hasFlag(iso)) {
    const FlagComponent = (FlagIcons as Record<string, React.ComponentType<React.SVGAttributes<SVGElement>>>)[iso];
    if (FlagComponent) {
      return (
        <span
          className={`inline-flex items-center justify-center shrink-0 overflow-hidden rounded-[3px] border border-black/10 shadow-xs bg-gray-50 ${sizeClass} ${className}`}
          title={label}
          aria-label={label}
        >
          <FlagComponent className="w-full h-full object-cover" />
        </span>
      );
    }
  }

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 rounded-[3px] border border-gray-200 bg-gray-100 text-gray-500 ${sizeClass} ${className}`}
      title={label}
      aria-label={label}
    >
      <Globe className="w-3/4 h-3/4" />
    </span>
  );
}
