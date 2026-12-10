'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

const SESSION_KEY = 'wehosthere_welcome_audio_played';
const AUDIO_SRC = '/audio/welcome-wehosthere.mp3';

export default function WelcomeAudio() {
  const pathname = usePathname();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (pathname?.startsWith('/admin') || pathname?.startsWith('/webmail')) return;

    try {
      if (sessionStorage.getItem(SESSION_KEY) === '1') {
        return;
      }
    } catch {
      // ignore storage errors
    }

    const audio = new Audio(AUDIO_SRC);
    audio.preload = 'auto';
    audio.volume = 0.85;

    let played = false;
    let cleanedUp = false;

    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      window.removeEventListener('pointerdown', handleFirstInteraction, true);
      window.removeEventListener('keydown', handleFirstInteraction, true);
      window.removeEventListener('touchstart', handleFirstInteraction, true);
    };

    const markPlayed = () => {
      played = true;
      try {
        sessionStorage.setItem(SESSION_KEY, '1');
      } catch {
        // ignore storage errors
      }
      cleanup();
    };

    const tryPlay = async () => {
      if (played) return;
      try {
        await audio.play();
        markPlayed();
      } catch {
        // Autoplay bloqueado pelo navegador até à primeira interação do utilizador
      }
    };

    function handleFirstInteraction() {
      if (played) {
        cleanup();
        return;
      }
      void tryPlay();
    }

    window.addEventListener('pointerdown', handleFirstInteraction, { capture: true, passive: true });
    window.addEventListener('keydown', handleFirstInteraction, { capture: true, passive: true });
    window.addEventListener('touchstart', handleFirstInteraction, { capture: true, passive: true });

    void tryPlay();

    return () => {
      cleanup();
    };
  }, [pathname]);

  return null;
}
