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

  if (!visible || !season) {
    return null;
  }

  const handleDismiss = () => {
    setFadingOut(true);
    setTimeout(() => setVisible(false), 350);
  };

  const getCountdownText = () => {
    if (season.isNewYearPeriod) {
      return `Feliz ${season.year}! Boas Festas ✨`;
    }
    if (season.daysLeftInYear === 0) {
      return 'Último dia do ano!';
    }
    if (season.daysLeftInYear === 1) {
      return 'Falta 1 dia para o fim do ano';
    }
    return `Faltam ${season.daysLeftInYear} dias para o fim do ano`;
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
        className={`pointer-events-auto fixed bottom-20 sm:bottom-24 left-1/2 -translate-x-1/2 w-[calc(100vw-2rem)] sm:w-auto sm:min-w-[280px] max-w-sm bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-blue-200/80 dark:border-slate-700 shadow-xl shadow-blue-900/10 rounded-2xl p-3.5 sm:p-4 flex items-start gap-3 transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          entered && !fadingOut
            ? 'opacity-100 translate-y-0 scale-100'
            : 'opacity-0 translate-y-8 scale-95'
        }`}
      >
        <div className="shrink-0 w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-sky-500 text-white flex items-center justify-center shadow-sm ring-4 ring-blue-500/15">
          <Sparkles className="w-4 h-4 animate-pulse" />
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-snug">
            {season.isNewYearPeriod ? 'Feliz Ano Novo! 🎉' : 'Boas Festas! 🎄✨'}
          </p>
          <p className="text-xs font-medium text-blue-700 dark:text-sky-300 mt-0.5">
            {getCountdownText()}
          </p>
        </div>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Fechar aviso festivo"
          className="shrink-0 p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
