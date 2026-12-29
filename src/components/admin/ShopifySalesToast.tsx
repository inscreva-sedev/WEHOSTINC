'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ShoppingBag,
  CreditCard,
  ShoppingCart,
  Zap,
  X,
  ArrowRight,
  Volume2,
  VolumeX,
  Sparkles,
} from 'lucide-react';
import { useAdminNotifications } from '@/context/AdminNotificationsContext';
import { AdminNotification } from '@/lib/notifications';

interface ToastItem {
  id: string;
  notification: AdminNotification;
  kind: 'sale' | 'checkout' | 'cart';
  durationMs: number;
  createdAtMs: number;
}

const TARGET_TYPES = new Set<AdminNotification['type']>([
  'order_new',
  'payment_success',
  'order_approved',
  'cart_added',
]);

const SOUND_PREF_KEY = 'wh_admin_shopify_sound';
const MAX_VISIBLE_TOASTS = 4;
const RECENT_WINDOW_MS = 10 * 60 * 1000; // 10 minutos

function playShopifySound(kind: 'sale' | 'checkout' | 'cart') {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;

    if (kind === 'sale') {
      // Som estilo "cha-ching" de caixa registadora (duas notas ascendentes cristalinas)
      const notes = [
        { freq: 1046.5, start: 0, dur: 0.14, gain: 0.16 }, // C6
        { freq: 1318.51, start: 0.11, dur: 0.35, gain: 0.2 }, // E6
        { freq: 1567.98, start: 0.2, dur: 0.45, gain: 0.14 }, // G6
      ];
      notes.forEach(({ freq, start, dur, gain }) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + start);
        g.gain.setValueAtTime(0.0001, now + start);
        g.gain.exponentialRampToValueAtTime(gain, now + start + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now + start);
        osc.stop(now + start + dur + 0.02);
      });
    } else if (kind === 'checkout') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(1174.66, now + 0.12);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.12, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    } else {
      // Ping suave para adição ao carrinho
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(783.99, now); // G5
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.09, now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.25);
    }

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 900);
  } catch {
    // Ignorar silenciosamente se o navegador bloquear áudio automático
  }
}

function classifyToast(n: AdminNotification): { kind: ToastItem['kind']; durationMs: number } {
  if (n.type === 'order_new' || n.type === 'payment_success' || n.type === 'order_approved') {
    return { kind: 'sale', durationMs: 12000 };
  }
  if (n.metadata && n.metadata.stage === 'checkout_step2') {
    return { kind: 'checkout', durationMs: 9000 };
  }
  return { kind: 'cart', durationMs: 8000 };
}

export default function ShopifySalesToast() {
  const router = useRouter();
  const { notifications, loading, markRead } = useAdminNotifications();

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);

  const initializedRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SOUND_PREF_KEY);
      if (saved === 'false') setSoundEnabled(false);
    } catch {
      // ignore
    }
  }, []);

  const toggleSound = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SOUND_PREF_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const enqueueNotifications = useCallback(
    (items: AdminNotification[]) => {
      if (items.length === 0) return;

      const newToasts: ToastItem[] = items.map((n) => {
        const { kind, durationMs } = classifyToast(n);
        return {
          id: n.id,
          notification: n,
          kind,
          durationMs,
          createdAtMs: Date.now(),
        };
      });

      // Priorizar som de compra se houver alguma venda no lote
      const hasSale = newToasts.some((t) => t.kind === 'sale');
      const hasCheckout = newToasts.some((t) => t.kind === 'checkout');
      if (soundEnabled) {
        playShopifySound(hasSale ? 'sale' : hasCheckout ? 'checkout' : 'cart');
      }

      setToasts((prev) => {
        const existingIds = new Set(prev.map((t) => t.id));
        const filtered = newToasts.filter((t) => !existingIds.has(t.id));
        return [...prev, ...filtered].slice(-MAX_VISIBLE_TOASTS);
      });
    },
    [soundEnabled]
  );

  // Detectar novas notificações em tempo real (SSE / polling) sem disparar histórico antigo no load inicial
  useEffect(() => {
    if (loading) return;

    if (!initializedRef.current) {
      notifications.forEach((n) => seenIdsRef.current.add(n.id));
      initializedRef.current = true;
      return;
    }

    const now = Date.now();
    const fresh: AdminNotification[] = [];

    for (const n of notifications) {
      if (seenIdsRef.current.has(n.id)) continue;
      seenIdsRef.current.add(n.id);

      if (n.read) continue;
      if (!TARGET_TYPES.has(n.type)) continue;

      const createdMs = new Date(n.createdAt).getTime();
      if (Number.isFinite(createdMs) && now - createdMs > RECENT_WINDOW_MS) continue;

      fresh.push(n);
    }

    if (fresh.length > 0) {
      // Ordenar para que compras apareçam por cima/com destaque
      fresh.sort((a, b) => {
        const aSale = a.type === 'cart_added' ? 1 : 0;
        const bSale = b.type === 'cart_added' ? 1 : 0;
        return aSale - bSale;
      });
      enqueueNotifications(fresh);
    }
  }, [notifications, loading, enqueueNotifications]);

  // Permitir disparo manual de teste via evento customizado (opcional para debug/preview)
  useEffect(() => {
    const handleTest = (ev: Event) => {
      const detail = (ev as CustomEvent<Partial<AdminNotification>>)?.detail || {};
      const mockNotif: AdminNotification = {
        id: `test-${Date.now()}`,
        title: detail.title || '💰 Nova Compra Confirmada: Plano Profissional',
        message: detail.message || 'João Silva · Profissional (1 Ano) · 4.500 MT via M-Pesa (PAGO).',
        type: detail.type || 'payment_success',
        read: false,
        createdAt: new Date().toISOString(),
        link: detail.link || '/admin?tab=orders',
        userName: detail.userName || 'João Silva',
        userEmail: detail.userEmail || 'joao@exemplo.co.mz',
        metadata: detail.metadata || {},
      };
      enqueueNotifications([mockNotif]);
    };

    window.addEventListener('wh-shopify-toast-test', handleTest);
    return () => window.removeEventListener('wh-shopify-toast-test', handleTest);
  }, [enqueueNotifications]);

  // Auto-dismiss com pausa ao passar o rato
  useEffect(() => {
    if (toasts.length === 0) return;

    const timer = setInterval(() => {
      const now = Date.now();
      setToasts((prev) =>
        prev.filter((t) => {
          if (t.id === hoveredId) return true;
          return now - t.createdAtMs < t.durationMs;
        })
      );
    }, 400);

    return () => clearInterval(timer);
  }, [toasts.length, hoveredId]);

  const handleOpenToast = async (toast: ToastItem) => {
    if (!toast.id.startsWith('test-')) {
      await markRead(toast.id).catch(() => {});
    }
    dismissToast(toast.id);
    const targetUrl = toast.notification.link || '/admin?tab=orders';
    router.push(targetUrl);
  };

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Notificações de vendas em tempo real"
      className="fixed bottom-4 right-4 z-[9999] flex flex-col-reverse gap-3 w-[calc(100vw-2rem)] sm:w-[395px] pointer-events-none"
    >
      {toasts.map((toast) => {
        const { notification: n, kind } = toast;
        const isSale = kind === 'sale';
        const isCheckout = kind === 'checkout';

        const badgeLabel =
          n.type === 'payment_success' || n.type === 'order_approved'
            ? 'PAGAMENTO CONFIRMADO'
            : isSale
              ? 'NOVA COMPRA'
              : isCheckout
                ? 'NO PAGAMENTO'
                : 'CARRINHO';

        const Icon =
          n.type === 'payment_success' || n.type === 'order_approved'
            ? CreditCard
            : isSale
              ? ShoppingBag
              : isCheckout
                ? Zap
                : ShoppingCart;

        const containerTheme = isSale
          ? 'bg-gradient-to-br from-slate-950 via-emerald-950/95 to-slate-950 border-emerald-500/60 shadow-[0_20px_50px_rgba(16,185,129,0.28)]'
          : isCheckout
            ? 'bg-gradient-to-br from-slate-950 via-amber-950/90 to-slate-950 border-amber-400/60 shadow-[0_20px_45px_rgba(245,158,11,0.22)]'
            : 'bg-slate-950/95 border-amber-500/40 shadow-[0_18px_40px_rgba(0,0,0,0.45)]';

        const iconBoxTheme = isSale
          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
          : 'bg-amber-500/20 text-amber-300 border-amber-400/40';

        const badgeTheme = isSale
          ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
          : 'bg-amber-500/20 text-amber-200 border-amber-400/40';

        const dotTheme = isSale ? 'bg-emerald-400' : 'bg-amber-400';

        return (
          <div
            key={toast.id}
            onMouseEnter={() => setHoveredId(toast.id)}
            onMouseLeave={() => setHoveredId(null)}
            onClick={() => handleOpenToast(toast)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleOpenToast(toast);
              }
            }}
            className={`pointer-events-auto group relative overflow-hidden rounded-2xl border backdrop-blur-xl text-white p-4 cursor-pointer transition-all duration-300 hover:-translate-y-0.5 ${containerTheme}`}
          >
            {/* Barra lateral brilhante */}
            <div
              className={`absolute left-0 top-0 bottom-0 w-1 ${
                isSale ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />

            <div className="flex items-start gap-3 pl-1">
              {/* Ícone animado */}
              <div className="relative flex-shrink-0">
                <div
                  className={`w-11 h-11 rounded-xl border flex items-center justify-center ${iconBoxTheme}`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                {isSale && (
                  <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500 text-slate-950 shadow">
                    <Sparkles className="w-2.5 h-2.5" />
                  </span>
                )}
              </div>

              {/* Conteúdo */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wider uppercase border ${badgeTheme}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full animate-ping ${dotTheme}`} />
                    {badgeLabel}
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={toggleSound}
                      title={soundEnabled ? 'Silenciar som de alertas' : 'Ativar som de alertas'}
                      className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                    >
                      {soundEnabled ? (
                        <Volume2 className="w-3.5 h-3.5" />
                      ) : (
                        <VolumeX className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        dismissToast(toast.id);
                      }}
                      title="Fechar notificação"
                      className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <p className="text-sm font-bold text-white leading-snug line-clamp-1">
                  {n.title}
                </p>
                <p className="text-xs text-slate-300 mt-0.5 leading-relaxed line-clamp-2">
                  {n.message}
                </p>

                <div className="mt-2.5 flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Agora mesmo</span>
                  <span
                    className={`inline-flex items-center gap-1 font-semibold group-hover:translate-x-0.5 transition-transform ${
                      isSale ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {isSale ? 'Ver pedido' : 'Ver detalhes'}
                    <ArrowRight className="w-3 h-3" />
                  </span>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
