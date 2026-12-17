'use client';

import { useState, useEffect, useRef } from 'react';
import { MessageSquareHeart, X } from 'lucide-react';
import FeedbackForm from './FeedbackForm';

// 5 minutos em milissegundos
const FIVE_MINUTES_MS = 5 * 60 * 1000;
// 60 segundos antes de auto-esconder
const AUTO_HIDE_DELAY_MS = 60 * 1000;

export default function FeedbackWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const [isAssistantOpen, setIsAssistantOpen] = useState(false);
  const autoHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Iniciar timer de auto-hide
  const startAutoHideTimer = () => {
    clearAutoHideTimer();
    autoHideTimerRef.current = setTimeout(() => {
      setIsVisible(false);
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('wehost_feedback_dismissed', 'true');
      }
    }, AUTO_HIDE_DELAY_MS);
  };

  const clearAutoHideTimer = () => {
    if (autoHideTimerRef.current) {
      clearTimeout(autoHideTimerRef.current);
      autoHideTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Se o utilizador já dispensou o feedback nesta sessão, não exibir
    const dismissed = sessionStorage.getItem('wehost_feedback_dismissed');
    if (dismissed === 'true') return;

    // Recuperar ou inicializar o timestamp de início da sessão
    const storageKey = 'wehost_session_start_time';
    let startTimeStr = sessionStorage.getItem(storageKey);
    let startTime = startTimeStr ? parseInt(startTimeStr, 10) : 0;

    if (!startTime || isNaN(startTime)) {
      startTime = Date.now();
      sessionStorage.setItem(storageKey, startTime.toString());
    }

    const elapsed = Date.now() - startTime;

    if (elapsed >= FIVE_MINUTES_MS) {
      setIsVisible(true);
    } else {
      const remainingTime = FIVE_MINUTES_MS - elapsed;
      const timer = setTimeout(() => {
        if (sessionStorage.getItem('wehost_feedback_dismissed') !== 'true') {
          setIsVisible(true);
        }
      }, remainingTime);

      return () => clearTimeout(timer);
    }
  }, []);

  // Iniciar auto-hide timer quando o widget fica visível
  useEffect(() => {
    if (isVisible && !isOpen) {
      startAutoHideTimer();
    } else {
      clearAutoHideTimer();
    }

    return () => clearAutoHideTimer();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVisible, isOpen]);

  // Sincronizar com o estado do Assistente Virtual
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleAssistantState = (e: Event) => {
      const customEvent = e as CustomEvent<{ open: boolean }>;
      setIsAssistantOpen(!!customEvent.detail?.open);
    };

    window.addEventListener('wehost:assistant-state', handleAssistantState);

    return () => {
      window.removeEventListener('wehost:assistant-state', handleAssistantState);
    };
  }, []);

  const handleToggleOpen = (nextOpen: boolean) => {
    setIsOpen(nextOpen);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('wehost:feedback-state', { detail: { open: nextOpen } }));
    }
  };

  const handleDismiss = (e: React.MouseEvent) => {
    e.stopPropagation();
    clearAutoHideTimer();
    setIsVisible(false);
    sessionStorage.setItem('wehost_feedback_dismissed', 'true');
  };

  if (!isVisible || isAssistantOpen) return null;

  return (
    <>
      {/* Floating Button com posição exclusiva empilhada acima do Assistente Virtual para nunca colidir */}
      <div
        className="fixed bottom-[60px] sm:bottom-[68px] left-4 sm:left-5 z-40 animate-in fade-in slide-in-from-bottom-5 duration-500"
        onMouseEnter={clearAutoHideTimer}
        onMouseLeave={() => { if (!isOpen) startAutoHideTimer(); }}
      >
        <div className="relative group">
          <button
            type="button"
            onClick={() => handleToggleOpen(true)}
            className="flex items-center gap-2 pl-3 pr-7 py-2 bg-white hover:bg-[#f4f4f4] text-[#171a20] text-xs font-medium rounded-[4px] shadow-[0_4px_16px_rgba(0,0,0,0.08)] border border-neutral-200/90 transition-colors cursor-pointer"
            aria-label="Dar Feedback"
            title="Deixe a sua opinião ou sugestão"
          >
            <MessageSquareHeart className="h-3.5 w-3.5 text-[#3e6ae1] shrink-0" />
            <span className="hidden sm:inline text-[#171a20]">Feedback</span>
          </button>

          {/* Botão de Fechar discreto */}
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Fechar botão de feedback"
            title="Fechar por agora"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-[#5c5e62] hover:text-[#171a20] rounded-[3px] hover:bg-neutral-200/70 transition-colors cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Modal Overlay */}
      {isOpen && (
        <div 
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg">
            <FeedbackForm 
              onClose={() => {
                handleToggleOpen(false);
                sessionStorage.setItem('wehost_feedback_dismissed', 'true');
                setIsVisible(false);
              }} 
            />
          </div>
        </div>
      )}
    </>
  );
}
