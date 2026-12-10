'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';

interface FestiveSeasonEffectProps {
  /** Duração total da exibição em milissegundos (padrão: 7000ms / 7 segundos). */
  durationMs?: number;
  /** Permite forçar a exibição fora da janela sazonal para testes. */
  forceActive?: boolean;
}

interface SeasonStatus {
  isActive: boolean;
  isNewYearPeriod: boolean;
  daysLeftInYear: number;
  year: number;
}

function getFestiveSeasonStatus(now: Date = new Date()): SeasonStatus {
  const month = now.getMonth(); // 0 = Jan, 11 = Dez
  const day = now.getDate();
  const year = now.getFullYear();

  const isDecember = month === 11 && day >= 1;
  const isEarlyJanuary = month === 0 && day <= 5;
  const isActive = isDecember || isEarlyJanuary;

  let daysLeftInYear = 0;
  if (isDecember) {
    const todayStart = new Date(year, month, day);
    const endOfYear = new Date(year, 11, 31);
    daysLeftInYear = Math.max(
      0,
      Math.round((endOfYear.getTime() - todayStart.getTime()) / (1000 * 60 * 60 * 24))
    );
  }

  return {
    isActive,
    isNewYearPeriod: isEarlyJanuary,
    daysLeftInYear,
    year,
  };
}

interface Particle {
  x: number;
  y: number;
  radius: number;
  speedY: number;
  speedX: number;
  opacity: number;
  isSparkle: boolean;
  color: string;
}

const SPARKLE_COLORS = ['#38bdf8', '#fbbf24', '#ffffff', '#93c5fd'];

/**
 * Efeito sazonal independente de Natal e Fim de Ano.
 * Fica ativo automaticamente de 1 de dezembro a 5 de janeiro, exibindo
 * partículas festivas e um contador de dias para o fim do ano por alguns segundos
 * ao entrar no site.
 */
export default function FestiveSeasonEffect({
  durationMs = 7000,
  forceActive = false,
}: FestiveSeasonEffectProps) {
  const [season, setSeason] = useState<SeasonStatus | null>(null);
  const [visible, setVisible] = useState(false);
  const [entered, setEntered] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);
  const [typedTitle, setTypedTitle] = useState('');
  const [typedSubtitle, setTypedSubtitle] = useState('');
  const [typingDone, setTypingDone] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const status = getFestiveSeasonStatus();
    if (!status.isActive && !forceActive) {
      return;
    }

    setSeason(status);
    setVisible(true);

    const enterTimer = setTimeout(() => setEntered(true), 40);
    const fadeDelay = Math.max(1000, durationMs - 700);
    const fadeTimer = setTimeout(() => setFadingOut(true), fadeDelay);
    const hideTimer = setTimeout(() => setVisible(false), durationMs);

    return () => {
      clearTimeout(enterTimer);
      clearTimeout(fadeTimer);
      clearTimeout(hideTimer);
    };
  }, [durationMs, forceActive]);

  useEffect(() => {
    if (!visible) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId = 0;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const particleCount = Math.min(65, Math.max(28, Math.floor(window.innerWidth / 22)));
    const particles: Particle[] = Array.from({ length: particleCount }, () => {
      const isSparkle = Math.random() > 0.72;
      return {
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height - canvas.height * 0.2,
        radius: isSparkle ? Math.random() * 2.5 + 1.5 : Math.random() * 3 + 1.5,
        speedY: Math.random() * 1.4 + 0.7,
        speedX: (Math.random() - 0.5) * 0.8,
        opacity: Math.random() * 0.55 + 0.35,
        isSparkle,
        color: isSparkle
          ? SPARKLE_COLORS[Math.floor(Math.random() * SPARKLE_COLORS.length)]
          : '#ffffff',
      };
    });

    const render = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      for (const p of particles) {
        p.y += p.speedY;
        p.x += p.speedX + Math.sin(p.y * 0.015) * 0.35;

        if (p.y > canvas.height + 10) {
          p.y = -10;
          p.x = Math.random() * canvas.width;
        }
        if (p.x > canvas.width + 10) p.x = -10;
        if (p.x < -10) p.x = canvas.width + 10;

        ctx.save();
        ctx.globalAlpha = p.opacity;
        ctx.fillStyle = p.color;

        if (p.isSparkle) {
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 8;
        }

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      animationFrameId = window.requestAnimationFrame(render);
    };

    animationFrameId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', resize);
    };
  }, [visible]);

  const getCountdownText = (s: SeasonStatus) => {
    if (s.isNewYearPeriod) {
      return `Feliz ${s.year}! Boas Festas ✨`;
    }
    if (s.daysLeftInYear === 0) {
      return 'Último dia do ano!';
    }
    if (s.daysLeftInYear === 1) {
      return 'Falta 1 dia para o fim do ano';
    }
    return `Faltam ${s.daysLeftInYear} dias para o fim do ano`;
  };

  useEffect(() => {
    if (!visible || !season) return;

    const fullTitle = season.isNewYearPeriod ? 'Feliz Ano Novo! 🎉' : 'Boas Festas! 🎄✨';
    const fullSubtitle = getCountdownText(season);

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      setTypedTitle(fullTitle);
      setTypedSubtitle(fullSubtitle);
      setTypingDone(true);
      return;
    }

    const titleChars = Array.from(fullTitle);
    const subtitleChars = Array.from(fullSubtitle);
    let titleIdx = 0;
    let subtitleIdx = 0;
    let intervalId: ReturnType<typeof setInterval> | null = null;

    setTypedTitle('');
    setTypedSubtitle('');
    setTypingDone(false);

    const startTimer = setTimeout(() => {
      intervalId = setInterval(() => {
        if (titleIdx < titleChars.length) {
          titleIdx += 1;
          setTypedTitle(titleChars.slice(0, titleIdx).join(''));
        } else if (subtitleIdx < subtitleChars.length) {
          subtitleIdx += 1;
          setTypedSubtitle(subtitleChars.slice(0, subtitleIdx).join(''));
        } else {
          if (intervalId) clearInterval(intervalId);
          setTypingDone(true);
        }
      }, 32);
    }, 280);

    return () => {
      clearTimeout(startTimer);
      if (intervalId) clearInterval(intervalId);
    };
  }, [visible, season]);

  if (!visible || !season) {
    return null;
  }

  const handleDismiss = () => {
    setFadingOut(true);
    setTimeout(() => setVisible(false), 350);
  };

  return (
    <div
      aria-live="polite"
      className={`fixed inset-0 pointer-events-none z-50 transition-opacity duration-700 ${
        fadingOut ? 'opacity-0' : 'opacity-100'
      }`}
    >
      {/* Partículas festivas (neve e brilhos suaves) */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="w-full h-full block pointer-events-none"
      />

      {/* Cartão discreto com mensagem de Boas Festas e contador de dias */}
      <div
        className={`pointer-events-auto fixed top-1/2 -translate-y-1/2 right-3 sm:right-5 max-w-[240px] sm:max-w-[260px] bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-blue-200/80 dark:border-slate-700 shadow-lg shadow-blue-900/10 rounded-xl p-2.5 sm:p-3 flex items-center gap-2 transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          entered && !fadingOut
            ? 'opacity-100 translate-x-0 scale-100'
            : 'opacity-0 translate-x-8 scale-95'
        }`}
      >
        <div className="shrink-0 w-7 h-7 rounded-lg bg-gradient-to-br from-blue-600 to-sky-500 text-white flex items-center justify-center shadow-sm ring-2 ring-blue-500/15">
          <Sparkles className="w-3.5 h-3.5 animate-pulse" />
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-[11px] sm:text-xs font-bold text-slate-900 dark:text-white leading-tight min-h-[1rem]">
            {typedTitle}
            {!typingDone && typedSubtitle.length === 0 && (
              <span className="inline-block w-0.5 h-3 bg-blue-600 dark:bg-sky-400 ml-0.5 align-middle animate-pulse" />
            )}
          </p>
          <p className="text-[10px] sm:text-[11px] font-medium text-blue-700 dark:text-sky-300 mt-0.5 leading-tight min-h-[0.875rem]">
            {typedSubtitle}
            {!typingDone && typedSubtitle.length > 0 && (
              <span className="inline-block w-0.5 h-2.5 bg-blue-600 dark:bg-sky-400 ml-0.5 align-middle animate-pulse" />
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Fechar aviso festivo"
          className="shrink-0 p-0.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}
