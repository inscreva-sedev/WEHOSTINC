'use client';

import React, { useState, useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { X } from 'lucide-react';

const WHATSAPP_HIDDEN_KEY = 'wehost_whatsapp_tab_hidden';
const SHOW_DELAY_MS = 10_000; // Aparece após 10 segundos
const VISIBLE_DURATION_MS = 30_000; // Fica visível por 30 segundos e some

const HIDDEN_ROUTE_PREFIXES = [
  '/webmail',
  '/admin',
  '/dashboard',
  '/checkout',
  '/test-payment',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/confirm-email',
  '/ai-website-builder',
  '/academy',
  '/revista',
];

export default function WhatsAppSideTab() {
  const pathname = usePathname();
  const [isHidden, setIsHidden] = useState(false);
  const [isCycleVisible, setIsCycleVisible] = useState(false);
  const isHoveredRef = useRef(false);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(WHATSAPP_HIDDEN_KEY) === 'true') {
        setIsHidden(true);
      }
    } catch {}
  }, []);

  const isExcludedRoute = HIDDEN_ROUTE_PREFIXES.some((prefix) =>
    pathname?.startsWith(prefix)
  );

  // Ciclo sucessivo: espera 10s escondido -> mostra por 30s -> esconde e repete
  useEffect(() => {
    if (isExcludedRoute || isHidden) {
      setIsCycleVisible(false);
      return;
    }

    let timerId: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const scheduleShow = () => {
      timerId = setTimeout(() => {
        if (cancelled) return;
        setIsCycleVisible(true);
        scheduleHide();
      }, SHOW_DELAY_MS);
    };

    const scheduleHide = () => {
      timerId = setTimeout(() => {
        if (cancelled) return;
        if (isHoveredRef.current) {
          // Se o utilizador estiver com o rato em cima, aguarda mais um pouco
          timerId = setTimeout(() => {
            if (cancelled) return;
            setIsCycleVisible(false);
            scheduleShow();
          }, 5_000);
          return;
        }
        setIsCycleVisible(false);
        scheduleShow();
      }, VISIBLE_DURATION_MS);
    };

    scheduleShow();

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [isExcludedRoute, isHidden]);

  if (isExcludedRoute || isHidden) return null;

  const handleHide = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsHidden(true);
    setIsCycleVisible(false);
    try {
      sessionStorage.setItem(WHATSAPP_HIDDEN_KEY, 'true');
    } catch {}
  };

  const whatsappUrl = 'https://wa.me/258848335618?text=Ol%C3%A1%2C%20gostaria%20de%20saber%20mais%20sobre%20os%20servi%C3%A7os%20WEHOSTHERE';

  return (
    <aside
      aria-label="Contacto WhatsApp"
      aria-hidden={!isCycleVisible}
      onMouseEnter={() => {
        isHoveredRef.current = true;
      }}
      onMouseLeave={() => {
        isHoveredRef.current = false;
      }}
      className={`fixed left-0 top-[62%] lg:top-1/2 -translate-y-1/2 z-40 group/tab transition-all duration-500 ease-out ${
        isCycleVisible
          ? 'translate-x-0 opacity-100 pointer-events-auto'
          : '-translate-x-full opacity-0 pointer-events-none'
      }`}
    >
      {/* Botão discreto para esconder a aba de WhatsApp */}
      <button
        type="button"
        onClick={handleHide}
        aria-label="Esconder botão do WhatsApp"
        title="Esconder WhatsApp"
        className="absolute -top-1.5 -right-1.5 z-10 w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center justify-center opacity-85 hover:opacity-100 transition-all duration-200 cursor-pointer active:scale-90"
      >
        <X className="w-2 h-2 sm:w-2.5 sm:h-2.5" />
      </button>

      <a
        href={whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Falar connosco pelo WhatsApp (+258 84 833 5618)"
        title="Falar connosco pelo WhatsApp (+258 84 833 5618)"
        className="group flex flex-col items-center bg-white/95 hover:bg-white dark:bg-slate-900/95 dark:hover:bg-slate-900 text-slate-800 dark:text-slate-100 py-1.5 px-1 sm:py-1.5 sm:px-1 md:py-2 md:px-1.5 rounded-r-md sm:rounded-r-lg border-y border-r border-slate-200 dark:border-slate-700 shadow-[0_4px_16px_-4px_rgba(0,0,0,0.1)] hover:border-primary-300 dark:hover:border-primary-500 transition-all duration-300 hover:translate-x-0.5 active:scale-95 cursor-pointer backdrop-blur-md"
      >
        {/* Indicador de Status Online Pulsante em Azul do Sistema */}
        <span className="w-1 h-1 rounded-full bg-[#0284c7] mb-1 shadow-[0_0_6px_rgba(2,132,199,0.7)] animate-pulse" />

        {/* Texto Vertical "WhatsApp" */}
        <span
          className="text-[6.5px] sm:text-[7.5px] md:text-[8.5px] font-bold uppercase text-slate-800 dark:text-slate-100 group-hover:text-primary-600 dark:group-hover:text-primary-400 transition-colors select-none mb-1 font-sans"
          style={{
            writingMode: 'vertical-rl',
            letterSpacing: '0.06em',
          }}
        >
          WhatsApp
        </span>

        {/* Ícone Redondo Oficial do WhatsApp com Fundo em Azul do Sistema */}
        <div className="w-3.5 h-3.5 sm:w-4 sm:h-4 md:w-5 md:h-5 rounded-full bg-gradient-to-br from-[#0ea5e9] to-[#0284c7] group-hover:from-[#0284c7] group-hover:to-[#0369a1] text-white flex items-center justify-center transition-all duration-300 group-hover:scale-105 shadow-2xs">
          <svg
            className="w-2.5 h-2.5 md:w-3 md:h-3 fill-white"
            viewBox="0 0 24 24"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path d="M12.031 6.172c-3.181 0-5.767 2.586-5.768 5.766-.001 1.298.38 2.27 1.019 3.287l-.582 2.128 2.182-.573c.978.58 1.911.928 3.145.929 3.178 0 5.767-2.587 5.768-5.766.001-3.187-2.575-5.77-5.764-5.771zm3.392 8.244c-.144.405-.837.774-1.17.824-.299.045-.677.063-1.092-.069-.252-.08-.575-.187-.988-.365-1.739-.751-2.874-2.502-2.961-2.617-.087-.116-.708-.94-.708-1.793s.448-1.273.607-1.446c.159-.173.346-.217.462-.217l.332.006c.106.005.249-.04.39.298.144.347.491 1.2.534 1.287.043.087.072.188.014.304-.058.116-.087.188-.173.289l-.26.304c-.087.086-.177.18-.076.354.101.174.449.741.964 1.201.662.591 1.221.774 1.394.86s.275.072.376-.043c.101-.116.433-.506.549-.68.116-.173.231-.145.39-.087s1.011.477 1.184.564.289.13.332.202c.043.073.043.419-.101.824z"/>
          </svg>
        </div>
      </a>
    </aside>
  );
}

