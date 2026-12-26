'use client';

import { useEffect, useRef } from 'react';

interface AdSenseBannerProps {
  slot?: string;
  format?: 'auto' | 'fluid' | 'rectangle' | 'horizontal' | 'vertical';
  responsive?: boolean;
  className?: string;
  wrapperClassName?: string;
  label?: string;
  style?: React.CSSProperties;
}

const DEFAULT_AD_SLOT = process.env.NEXT_PUBLIC_ADSENSE_SLOT?.trim() || '';

export default function AdSenseBanner({
  slot,
  format = 'auto',
  responsive = true,
  className = '',
  wrapperClassName = '',
  label,
  style = { display: 'block' }
}: AdSenseBannerProps) {
  const adRef = useRef<HTMLModElement | null>(null);
  const isLoadedRef = useRef(false);
  const resolvedSlot = (slot || DEFAULT_AD_SLOT).trim();

  useEffect(() => {
    if (!resolvedSlot) return;
    try {
      if (typeof window !== 'undefined' && !isLoadedRef.current) {
        // Only push once per ad element
        ((window as any).adsbygoogle = (window as any).adsbygoogle || []).push({});
        isLoadedRef.current = true;
      }
    } catch (err) {
      console.warn('[AdSense] Erro ao carregar anúncio:', err);
    }
  }, [resolvedSlot]);

  // Sem slot configurado, não renderiza bloco vazio (Auto Ads do <head> continuam ativos)
  if (!resolvedSlot) {
    return null;
  }

  return (
    <div className={wrapperClassName || `adsense-container overflow-hidden text-center my-4 ${className}`}>
      {label && (
        <span className="text-[10px] uppercase font-bold tracking-widest text-slate-400 block mb-2 select-none">
          {label}
        </span>
      )}
      <ins
        ref={adRef}
        className="adsbygoogle"
        style={style}
        data-ad-client="ca-pub-5452584470581302"
        data-ad-slot={resolvedSlot}
        data-ad-format={format}
        data-full-width-responsive={responsive ? 'true' : 'false'}
      />
    </div>
  );
}
