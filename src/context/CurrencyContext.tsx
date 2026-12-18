'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

export type Currency = 'MZN' | 'USD' | 'EUR';

export const MZN_PER_USD = 63.9;
export const MZN_PER_EUR = 69.5;
const STORAGE_KEY = 'wehosthere_currency';
const GEO_SESSION_KEY = 'wehosthere_geo_v1';

interface FormatPriceOptions {
  /** Include currency suffix/symbol (default: true). When false, returns just the formatted number. */
  withSymbol?: boolean;
  /** Force specific decimal places for MZN (default: 0 if integer, else 2). USD/EUR always use 2 decimals unless specified. */
  decimals?: number;
  /** Suffix in MZN mode, e.g. 'MT' or 'MZN' (default: 'MT'). */
  mznLabel?: 'MT' | 'MZN';
}

interface CurrencyContextType {
  currency: Currency;
  setCurrency: (currency: Currency) => void;
  toggleCurrency: () => void;
  convertMznToUsd: (amountMzn: number) => number;
  convertMznToEur: (amountMzn: number) => number;
  formatPrice: (amountMzn: number, opts?: FormatPriceOptions) => string;
  exchangeRate: number;
  eurExchangeRate: number;
  visitorCountry: string;
  isInternational: boolean;
  suggestedDdi: string;
}

const CurrencyContext = createContext<CurrencyContextType | undefined>(undefined);

export function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const [currency, setCurrencyState] = useState<Currency>('MZN');
  const [visitorCountry, setVisitorCountry] = useState<string>('MZ');
  const [suggestedDdi, setSuggestedDdi] = useState<string>('+258');

  useEffect(() => {
    let hasManualChoice = false;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'MZN' || saved === 'USD' || saved === 'EUR') {
        setCurrencyState(saved);
        hasManualChoice = true;
      }
    } catch {
      // Ignore storage errors in restricted environments
    }

    const applyGeo = (geo: { country?: string; suggestedCurrency?: Currency; suggestedDdi?: string }) => {
      if (geo.country) setVisitorCountry(geo.country);
      if (geo.suggestedDdi) setSuggestedDdi(geo.suggestedDdi);
      if (!hasManualChoice && (geo.suggestedCurrency === 'MZN' || geo.suggestedCurrency === 'USD' || geo.suggestedCurrency === 'EUR')) {
        setCurrencyState(geo.suggestedCurrency);
      }
    };

    try {
      const cachedGeo = sessionStorage.getItem(GEO_SESSION_KEY);
      if (cachedGeo) {
        applyGeo(JSON.parse(cachedGeo));
        return;
      }
    } catch {}

    fetch('/api/geo', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((geo) => {
        if (!geo) return;
        applyGeo(geo);
        try {
          sessionStorage.setItem(GEO_SESSION_KEY, JSON.stringify(geo));
        } catch {}
      })
      .catch(() => {});
  }, []);

  const setCurrency = useCallback((next: Currency) => {
    setCurrencyState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleCurrency = useCallback(() => {
    const next: Currency = currency === 'MZN' ? 'USD' : currency === 'USD' ? 'EUR' : 'MZN';
    setCurrency(next);
  }, [currency, setCurrency]);

  const convertMznToUsd = useCallback((amountMzn: number) => {
    if (!Number.isFinite(amountMzn)) return 0;
    return Number((amountMzn / MZN_PER_USD).toFixed(2));
  }, []);

  const convertMznToEur = useCallback((amountMzn: number) => {
    if (!Number.isFinite(amountMzn)) return 0;
    return Number((amountMzn / MZN_PER_EUR).toFixed(2));
  }, []);

  const formatPrice = useCallback(
    (amountMzn: number, opts?: FormatPriceOptions): string => {
      const safeAmount = Number.isFinite(amountMzn) ? amountMzn : 0;
      const withSymbol = opts?.withSymbol ?? true;
      const mznLabel = opts?.mznLabel ?? 'MT';

      if (currency === 'USD') {
        const usd = safeAmount / MZN_PER_USD;
        const decimals = opts?.decimals ?? 2;
        const formatted = usd.toLocaleString('en-US', {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        });
        return withSymbol ? `$${formatted}` : formatted;
      }

      if (currency === 'EUR') {
        const eur = safeAmount / MZN_PER_EUR;
        const decimals = opts?.decimals ?? 2;
        const formatted = eur.toLocaleString('pt-PT', {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        });
        return withSymbol ? `€${formatted}` : formatted;
      }

      const isWhole = Math.abs(safeAmount - Math.round(safeAmount)) < 0.005;
      const decimals = opts?.decimals ?? (isWhole ? 0 : 2);
      const formatted = safeAmount.toLocaleString('pt-PT', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
      return withSymbol ? `${formatted} ${mznLabel}` : formatted;
    },
    [currency]
  );

  return (
    <CurrencyContext.Provider
      value={{
        currency,
        setCurrency,
        toggleCurrency,
        convertMznToUsd,
        convertMznToEur,
        formatPrice,
        exchangeRate: MZN_PER_USD,
        eurExchangeRate: MZN_PER_EUR,
        visitorCountry,
        isInternational: visitorCountry !== 'MZ',
        suggestedDdi,
      }}
    >
      {children}
    </CurrencyContext.Provider>
  );
}

export function useCurrency(): CurrencyContextType {
  const ctx = useContext(CurrencyContext);
  if (!ctx) {
    throw new Error('useCurrency must be used within a CurrencyProvider');
  }
  return ctx;
}
