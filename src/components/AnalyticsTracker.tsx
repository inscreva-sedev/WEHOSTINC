'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { auth } from '@/lib/auth';
import { apiEndpoint } from '@/lib/siteConfig';
import FacebookPixel from '@/lib/facebookPixel';
import { hasAffiliateReferralCookie, trackAffiliateEvent } from '@/lib/affiliateEventsClient';

// Gera ou reutiliza um sessionId persistido em sessionStorage
function getSessionId(): string {
  if (typeof window === 'undefined') return '';
  let sid = sessionStorage.getItem('_whsid');
  if (!sid) {
    sid = Date.now().toString(36) + Math.random().toString(36).substring(2, 10);
    sessionStorage.setItem('_whsid', sid);
  }
  return sid;
}

export default function AnalyticsTracker() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const presenceInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastPage = useRef<string>('');

  // Rastrear visitas a páginas
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (pathname === lastPage.current) return;
    lastPage.current = pathname;

    // Não rastrear rotas de API ou admin
    if (pathname.startsWith('/api') || pathname.startsWith('/admin')) return;

    // Rastrear PageView no Facebook Pixel nas navegações SPA
    FacebookPixel.trackPageView();

    const sessionId = getSessionId();
    const currentUser = auth.getCurrentUser();
    const email = currentUser?.email || session?.user?.email || '';

    fetch(apiEndpoint('/api/analytics/visits'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        page: pathname,
        sessionId,
        userEmail: email,
        referrer: document.referrer || '',
      }),
    }).catch(() => {}); // silencioso

    // Rastrear eventos de jornada de afiliado (apenas se o visitante tiver cookie de afiliado)
    if (hasAffiliateReferralCookie() && pathname && !pathname.startsWith('/admin') && !pathname.startsWith('/dashboard/affiliates')) {
      const isStorePage =
        pathname === '/loja' ||
        pathname.startsWith('/loja/') ||
        pathname.startsWith('/loja-online') ||
        pathname.startsWith('/produtos-digitais') ||
        pathname.startsWith('/plr') ||
        pathname.startsWith('/dropshipping');

      const isProductPage =
        pathname.startsWith('/hospedagem') ||
        pathname.startsWith('/hosting') ||
        pathname.startsWith('/dominios') ||
        pathname.startsWith('/dominio-co-mz') ||
        pathname.startsWith('/domains') ||
        pathname.startsWith('/vps') ||
        pathname.startsWith('/criar-site') ||
        pathname.startsWith('/ai-website-builder') ||
        pathname.startsWith('/site-quote') ||
        pathname.startsWith('/websites') ||
        pathname.startsWith('/services') ||
        pathname.startsWith('/email-corporativo') ||
        pathname.startsWith('/email-profissional') ||
        pathname.startsWith('/email') ||
        pathname.startsWith('/ssl') ||
        pathname.startsWith('/planos') ||
        pathname.startsWith('/systems') ||
        pathname.startsWith('/sistema-erp') ||
        pathname.startsWith('/academy') ||
        pathname.startsWith('/tools') ||
        pathname.startsWith('/pagamentos-online') ||
        pathname.startsWith('/vendas-online') ||
        pathname.startsWith('/scalepay') ||
        pathname.startsWith('/cashvibe');

      const isCheckoutPage = pathname.startsWith('/checkout');

      if (isCheckoutPage) {
        trackAffiliateEvent('checkout_start', {
          page: pathname,
          metadata: { source: 'navigation' },
        });
      } else if (isStorePage) {
        const storeSegment = pathname.replace(/^\/loja\/?/, '').split('/')[0];
        trackAffiliateEvent('store_visit', {
          page: pathname,
          productName: storeSegment && pathname.startsWith('/loja/') ? `Loja: ${storeSegment}` : 'Loja WEHOSTHERE',
        });
      } else if (isProductPage) {
        trackAffiliateEvent('product_view', {
          page: pathname,
          productName: pathname.replace(/^\//, '').split('/')[0] || 'servico',
        });
      } else {
        trackAffiliateEvent('page_view', {
          page: pathname,
        });
      }
    }
  }, [pathname, session]);

  // Actualizar presença do utilizador ou visitante (tempo real)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const updatePresence = () => {
      // Pausar heartbeat quando a aba estiver em segundo plano
      if (typeof document !== 'undefined' && document.hidden) return;

      // Não rastrear presença dentro de rotas de API ou no painel de administração
      if (pathname.startsWith('/api') || pathname.startsWith('/admin')) return;

      const sessionId = getSessionId();
      if (!sessionId) return;

      const currentUser = auth.getCurrentUser();
      const isAdmin = (currentUser && auth.isAdminUser(currentUser)) || (session?.user as any)?.role === 'admin';
      if (isAdmin) return; // Não incluir o administrador a navegar na lista de utilizadores online

      const email = currentUser?.email || session?.user?.email || '';
      const isGuest = !email;
      const name = currentUser?.name || session?.user?.name || email;
      const avatar = currentUser?.avatar || (session?.user as any)?.image || (session?.user as any)?.avatar || '';

      fetch(apiEndpoint('/api/analytics/presence'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userEmail: isGuest ? '' : email,
          userName: isGuest ? '' : name,
          userAvatar: isGuest ? '' : avatar,
          currentPage: pathname,
          sessionId,
          isGuest,
        }),
      }).catch(() => {}); // silencioso
    };

    // Actualizar presença imediatamente ao navegar para a página
    updatePresence();

    // Heartbeat de presença a cada 90 segundos enquanto a página estiver visível
    presenceInterval.current = setInterval(updatePresence, 90 * 1000);

    return () => {
      if (presenceInterval.current) clearInterval(presenceInterval.current);
    };
  }, [pathname, session]);

  return null; // componente invisível
}
