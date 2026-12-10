'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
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
  isNewYearsEve: boolean;
  daysLeftInYear: number;
  year: number;
}

function getFestiveSeasonStatus(now: Date = new Date()): SeasonStatus {
  const month = now.getMonth(); // 0 = Jan, 11 = Dez
  const day = now.getDate();
  const year = now.getFullYear();

  const isDecember = month === 11 && day >= 1;
  const isEarlyJanuary = month === 0 && day <= 5;
  const isNewYearsEve = month === 11 && day === 31;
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
    isNewYearsEve,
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

interface FireworkRocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetY: number;
  color: string;
}

interface FireworkSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  decay: number;
  radius: number;
  color: string;
}

const SPARKLE_COLORS = ['#38bdf8', '#fbbf24', '#ffffff', '#93c5fd'];
const FIREWORK_COLORS = ['#fbbf24', '#38bdf8', '#f472b6', '#34d399', '#a78bfa', '#ffffff'];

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
    if (!visible || !season) return;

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

    // No dia 31 de dezembro: efeito de fogos de artifício
    if (season.isNewYearsEve) {
      const rockets: FireworkRocket[] = [];
      const sparks: FireworkSpark[] = [];

      const launchRocket = () => {
        const startX = canvas.width * (0.15 + Math.random() * 0.7);
        const color = FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)];
        rockets.push({
          x: startX,
          y: canvas.height + 10,
          vx: (Math.random() - 0.5) * 2.2,
          vy: -(8.5 + Math.random() * 4.5),
          targetY: canvas.height * (0.16 + Math.random() * 0.34),
          color,
        });
      };

      const burstRocket = (rocket: FireworkRocket) => {
        const count = 32 + Math.floor(Math.random() * 14);
        for (let i = 0; i < count; i++) {
          const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
          const speed = 1.8 + Math.random() * 4.8;
          sparks.push({
            x: rocket.x,
            y: rocket.y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            alpha: 1,
            decay: 0.013 + Math.random() * 0.014,
            radius: 1.8 + Math.random() * 2,
            color:
              Math.random() > 0.25
                ? rocket.color
                : FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)],
          });
        }
      };

      launchRocket();
      setTimeout(launchRocket, 240);
      const launcherInterval = setInterval(launchRocket, 550);

      const renderFireworks = () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        for (let i = rockets.length - 1; i >= 0; i--) {
          const r = rockets[i];
          r.x += r.vx;
          r.y += r.vy;
          r.vy += 0.08;

          ctx.save();
          ctx.fillStyle = r.color;
          ctx.shadowColor = r.color;
          ctx.shadowBlur = 10;
          ctx.beginPath();
          ctx.arc(r.x, r.y, 2.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          if (r.y <= r.targetY || r.vy >= -0.5) {
            burstRocket(r);
            rockets.splice(i, 1);
          }
        }

        for (let i = sparks.length - 1; i >= 0; i--) {
          const s = sparks[i];
          s.vx *= 0.97;
          s.vy *= 0.97;
          s.vy += 0.045;
          s.x += s.vx;
          s.y += s.vy;
          s.alpha -= s.decay;

          if (s.alpha <= 0) {
            sparks.splice(i, 1);
            continue;
          }

          ctx.save();
          ctx.globalAlpha = s.alpha;
          ctx.fillStyle = s.color;
          ctx.shadowColor = s.color;
          ctx.shadowBlur = 8;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        animationFrameId = window.requestAnimationFrame(renderFireworks);
      };

      animationFrameId = window.requestAnimationFrame(renderFireworks);

      return () => {
        clearInterval(launcherInterval);
        window.cancelAnimationFrame(animationFrameId);
        window.removeEventListener('resize', resize);
      };
    }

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
  }, [visible, season]);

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

    const fullTitle = season.isNewYearsEve
      ? 'Feliz Virada de Ano! 🎆✨'
      : season.isNewYearPeriod
      ? 'Feliz Ano Novo! 🎉'
      : 'Boas Festas! 🎄✨';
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
        className={`pointer-events-auto fixed top-1/2 -translate-y-1/2 right-3 sm:right-5 max-w-[290px] sm:max-w-[320px] bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-blue-200/80 dark:border-slate-700 shadow-lg shadow-blue-900/10 rounded-xl p-2.5 sm:p-3 flex items-center gap-2 transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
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
          <p className="text-[10px] sm:text-[11px] font-medium text-blue-700 dark:text-sky-300 mt-0.5 leading-tight min-h-[0.875rem] whitespace-nowrap">
            {typedSubtitle}
            {!typingDone && typedSubtitle.length > 0 && (
              <span className="inline-block w-0.5 h-2.5 bg-blue-600 dark:bg-sky-400 ml-0.5 align-middle animate-pulse" />
            )}
          </p>
          <Link
            href="/#planos"
            onClick={() => setVisible(false)}
            className="inline-block mt-1 text-[10px] font-bold text-blue-600 hover:text-blue-800 dark:text-sky-400 dark:hover:text-sky-300 transition-colors"
          >
            Ver planos de fim de ano →
          </Link>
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
