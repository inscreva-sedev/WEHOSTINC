'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface CopyButtonProps {
  value: string;
  label?: string;
  className?: string;
}

export default function CopyButton({ value, label, className = '' }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard errors in restricted contexts
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={`Copiar: ${value}`}
      aria-label={`Copiar ${label || value}`}
      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800/80 text-gray-600 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-700 hover:text-gray-900 dark:hover:text-white transition cursor-pointer shrink-0 ${className}`}
    >
      {copied ? (
        <>
          <Check className="w-3 h-3 text-emerald-500" />
          <span className="text-emerald-600 dark:text-emerald-400">Copiado</span>
        </>
      ) : (
        <>
          <Copy className="w-3 h-3" />
          {label ? <span>{label}</span> : null}
        </>
      )}
    </button>
  );
}
