'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import {
  ShoppingBag,
  ShoppingCart,
  Radio,
  Truck,
  Sparkles,
  CheckCircle2,
  Plus,
  Minus,
  Trash2,
  Search,
  Package,
  CreditCard,
  Loader2,
  ShieldCheck,
  MapPin,
  Phone,
  Mail,
  User as UserIcon,
  SlidersHorizontal,
  X,
  Star,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import Toast from '@/components/Toast';
import { auth } from '@/lib/auth';

interface StoreProduct {
  id: string;
  name: string;
  slug: string;
  category: string;
  description: string;
  priceMzn: number;
  compareAtPriceMzn?: number;
  stock: number;
  imageUrl?: string;
  isFeatured: boolean;
  logisticsReady: boolean;
  deliveryEstimate: string;
  specs: string[];
}

interface LiveConfig {
  isLive: boolean;
  title: string;
  subtitle: string;
  streamUrl: string;
  logisticsStatusText: string;
  featuredProductId: string;
}

interface CartItem {
  product: StoreProduct;
  quantity: number;
}

function getEmbedUrl(rawUrl: string): string | null {
  const url = rawUrl.trim();
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.hostname.includes('youtube.com')) {
      const v = u.searchParams.get('v');
      if (v) return `https://www.youtube.com/embed/${v}?autoplay=0&rel=0`;
      if (u.pathname.includes('/live/')) {
        const id = u.pathname.split('/live/')[1]?.split('/')[0];
        if (id) return `https://www.youtube.com/embed/${id}?autoplay=0&rel=0`;
      }
      if (u.pathname.includes('/embed/')) return url;
    }
    if (u.hostname === 'youtu.be') {
      const id = u.pathname.replace('/', '');
      if (id) return `https://www.youtube.com/embed/${id}?autoplay=0&rel=0`;
    }
    return url;
  } catch {
    return null;
  }
}

const SHOWCASE_SLIDES = [
  { src: '/images/loja/cabo-rede.jpg', label: 'Cabo de Rede Cat6 10m' },
  { src: '/images/loja/disco-duro.jpg', label: 'Disco Duro & SSD Portátil' },
  { src: '/images/loja/laptop.jpg', label: 'Laptops Profissionais' },
  { src: '/images/loja/mouse.jpg', label: 'Mouse Gamer Sem Fio' },
  { src: '/images/loja/teclado.jpg', label: 'Teclados Mecânicos' },
  { src: '/images/loja/monitor-gamer.jpg', label: 'Monitores Gamer' },
  { src: '/images/loja/router-wifi6.jpg', label: 'Router Wi-Fi 6 Dual-Band' },
  { src: '/images/loja/headset.jpg', label: 'Headset Gamer & Estúdio' },
  { src: '/images/loja/microfone-podcast.jpg', label: 'Microfone Podcast USB' },
  { src: '/images/loja/hub-usbc.jpg', label: 'Hub USB-C 7-em-1' },
  { src: '/images/loja/webcam-4k.jpg', label: 'Webcam 4K Streaming' },
];

const MOZAMBIQUE_PROVINCES = [
  'Maputo Cidade',
  'Maputo Província',
  'Gaza',
  'Inhambane',
  'Sofala',
  'Manica',
  'Tete',
  'Zambézia',
  'Nampula',
  'Cabo Delgado',
  'Niassa',
];

export default function LojaPage() {
  const { data: session } = useSession();
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [liveConfig, setLiveConfig] = useState<LiveConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeSlide, setActiveSlide] = useState(0);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Todas');

  // Carrinho & Checkout
  const [cart, setCart] = useState<CartItem[]>([]);
  const [showCheckoutModal, setShowCheckoutModal] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState<1 | 2 | 3 | 4>(1);
  const [stepError, setStepError] = useState('');
  const [addedPromptProduct, setAddedPromptProduct] = useState<StoreProduct | null>(null);
  const cartPromptTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderFeedback, setOrderFeedback] = useState<{
    orderId: string;
    amount: number;
    pendingPaymentNotice?: string;
    whatsappUrl?: string;
  } | null>(null);

  // Dados do cliente na encomenda
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [animatedPhonePlaceholder, setAnimatedPhonePlaceholder] = useState('');
  const [customerCity, setCustomerCity] = useState('Maputo Cidade');
  const [customerAddress, setCustomerAddress] = useState('');
  const [animatedAddressPlaceholder, setAnimatedAddressPlaceholder] = useState('');
  const [locationCoords, setLocationCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);
  const [customerNotes, setCustomerNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<
    'vpay' | 'card' | 'mpesa' | 'emola' | 'bank_transfer' | 'cash_on_delivery'
  >('mpesa');
  const [mpesaNumber, setMpesaNumber] = useState('');

  // Modal Acompanhar Encomenda
  const [showTrackModal, setShowTrackModal] = useState(false);
  const [trackOrderId, setTrackOrderId] = useState('');
  const [trackContact, setTrackContact] = useState('');
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackError, setTrackError] = useState('');
  const [trackedOrder, setTrackedOrder] = useState<{
    id: string;
    clientName: string;
    amount: number;
    currency: string;
    status: string;
    paymentMethod: string;
    fulfillmentStatus: string;
    city: string;
    items: Array<{ name: string; quantity: number; subtotalMzn: number }>;
    whatsappUrl?: string;
    createdAt: string;
    paidAt?: string | null;
  } | null>(null);

  // Painel Admin rápido
  const [isAdmin, setIsAdmin] = useState(false);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [adminStreamUrl, setAdminStreamUrl] = useState('');
  const [adminIsLive, setAdminIsLive] = useState(true);
  const [newProdName, setNewProdName] = useState('');
  const [newProdCategory, setNewProdCategory] = useState('Redes & Conectividade');
  const [newProdPrice, setNewProdPrice] = useState('');
  const [newProdStock, setNewProdStock] = useState('10');
  const [newProdDesc, setNewProdDesc] = useState('');
  const [newProdFeatured, setNewProdFeatured] = useState(true);

  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(
    null
  );

  useEffect(() => {
    const sessionUser = session?.user as any;
    const localUser = auth.getCurrentUser();
    const activeUser = sessionUser || localUser;

    if (activeUser) {
      if (activeUser.name && !customerName) setCustomerName(activeUser.name);
      if (activeUser.email && !customerEmail) setCustomerEmail(activeUser.email);
      const role = activeUser.role || '';
      setIsAdmin(role === 'admin' || role === 'super_admin');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  const loadStore = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/loja/products', { cache: 'no-store' });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      if (data.success && Array.isArray(data.products) && data.products.length > 0) {
        setProducts(data.products);
        setLiveConfig(data.liveConfig || null);
        if (data.liveConfig) {
          setAdminStreamUrl(data.liveConfig.streamUrl || '');
          setAdminIsLive(Boolean(data.liveConfig.isLive));
        }
        return;
      }
      throw new Error('Catálogo vazio');
    } catch (err) {
      console.warn('Fallback local da loja ativado:', err);
      setProducts([
        {
          id: 'prod-cabo-rede-10m',
          name: 'Cabo de Rede Cat6 10 Metros (Alta Velocidade)',
          slug: 'cabo-de-rede-cat6-10m',
          category: 'Redes & Conectividade',
          description:
            'Cabo de rede Ethernet RJ45 Cat6 de 10 metros, blindado e testado para estúdio, podcast, escritório e gaming sem perdas de sinal até 1 Gbps.',
          priceMzn: 1000,
          compareAtPriceMzn: 1250,
          stock: 35,
          imageUrl: '/images/loja/cabo-rede.jpg',
          isFeatured: true,
          logisticsReady: true,
          deliveryEstimate: 'Envio imediato • Entrega 24h em Maputo/Matola',
          specs: ['Comprimento: 10 metros', 'Categoria: Cat6 Gigabit', 'Conectores RJ45 reforçados'],
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!showCheckoutModal || checkoutStep !== 2 || customerPhone) return;
    const phoneExamples = [
      '+258 84 123 4567',
      '+258 85 987 6543',
      '+258 86 234 5678',
      '+258 87 345 6789',
    ];
    let idx = 0;
    let charIdx = 0;
    let deleting = false;
    let timer: ReturnType<typeof setTimeout>;

    const tick = () => {
      const current = phoneExamples[idx];
      if (!deleting) {
        charIdx++;
        setAnimatedPhonePlaceholder(current.slice(0, charIdx));
        if (charIdx === current.length) {
          deleting = true;
          timer = setTimeout(tick, 1600);
          return;
        }
        timer = setTimeout(tick, 65);
      } else {
        charIdx--;
        setAnimatedPhonePlaceholder(current.slice(0, charIdx));
        if (charIdx === 0) {
          deleting = false;
          idx = (idx + 1) % phoneExamples.length;
          timer = setTimeout(tick, 320);
          return;
        }
        timer = setTimeout(tick, 35);
      }
    };

    timer = setTimeout(tick, 220);
    return () => clearTimeout(timer);
  }, [showCheckoutModal, checkoutStep, customerPhone]);

  useEffect(() => {
    if (!showCheckoutModal || checkoutStep !== 3 || customerAddress) return;
    const examples = [
      'Bairro Central, Av. Eduardo Mondlane, nº 450',
      'Matola C, próximo ao Shoprite',
      'Polana Cimento, Av. Julius Nyerere, prédio 12',
      'Maxaquene B, perto da paragem principal',
      'Beira, Ponta Gêa, Rua da Praia',
    ];
    let idx = 0;
    let charIdx = 0;
    let deleting = false;
    let timer: ReturnType<typeof setTimeout>;

    const tick = () => {
      const current = examples[idx];
      if (!deleting) {
        charIdx++;
        setAnimatedAddressPlaceholder(current.slice(0, charIdx));
        if (charIdx === current.length) {
          deleting = true;
          timer = setTimeout(tick, 1800);
          return;
        }
        timer = setTimeout(tick, 55);
      } else {
        charIdx--;
        setAnimatedAddressPlaceholder(current.slice(0, charIdx));
        if (charIdx === 0) {
          deleting = false;
          idx = (idx + 1) % examples.length;
          timer = setTimeout(tick, 350);
          return;
        }
        timer = setTimeout(tick, 28);
      }
    };

    timer = setTimeout(tick, 250);
    return () => clearTimeout(timer);
  }, [showCheckoutModal, checkoutStep, customerAddress]);

  useEffect(() => {
    const timer = setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % SHOWCASE_SLIDES.length);
    }, 3200);
    return () => {
      clearInterval(timer);
      if (cartPromptTimerRef.current) clearTimeout(cartPromptTimerRef.current);
    };
  }, []);

  useEffect(() => {
    loadStore();
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const stripeStatus = params.get('stripe_status');
      const orderRef = params.get('order');
      if (stripeStatus === 'success') {
        setToast({
          type: 'success',
          message: orderRef
            ? `Pagamento Stripe confirmado para a encomenda ${orderRef}!`
            : 'Pagamento com cartão confirmado com sucesso!',
        });
      } else if (stripeStatus === 'cancelled') {
        setToast({
          type: 'info',
          message: 'Pagamento com cartão cancelado. Pode tentar novamente quando quiser.',
        });
      }
    }
  }, []);

  const categories = useMemo(() => {
    const cats = Array.from(new Set(products.map((p) => p.category).filter(Boolean)));
    return ['Todas', ...cats];
  }, [products]);

  const featuredProduct = useMemo(() => {
    if (liveConfig?.featuredProductId) {
      const byId = products.find((p) => p.id === liveConfig.featuredProductId);
      if (byId) return byId;
    }
    return products.find((p) => p.isFeatured) || products[0] || null;
  }, [products, liveConfig]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const matchesCat = selectedCategory === 'Todas' || p.category === selectedCategory;
      const q = searchTerm.trim().toLowerCase();
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [products, selectedCategory, searchTerm]);

  const cartCount = useMemo(() => cart.reduce((acc, item) => acc + item.quantity, 0), [cart]);
  const cartTotal = useMemo(
    () => cart.reduce((acc, item) => acc + item.product.priceMzn * item.quantity, 0),
    [cart]
  );

  const addToCart = (product: StoreProduct, openCheckout = false) => {
    if (product.stock <= 0) {
      setToast({ type: 'error', message: 'Produto temporariamente sem stock.' });
      return;
    }
    setCart((prev) => {
      const existing = prev.find((i) => i.product.id === product.id);
      if (existing) {
        const nextQty = Math.min(product.stock, existing.quantity + 1);
        return prev.map((i) =>
          i.product.id === product.id ? { ...i, quantity: nextQty } : i
        );
      }
      return [...prev, { product, quantity: 1 }];
    });
    if (cartPromptTimerRef.current) {
      clearTimeout(cartPromptTimerRef.current);
      cartPromptTimerRef.current = null;
    }

    if (openCheckout) {
      setOrderFeedback(null);
      setAddedPromptProduct(null);
      setStepError('');
      setCheckoutStep(1);
      setShowCheckoutModal(true);
    } else {
      setAddedPromptProduct(null);
      cartPromptTimerRef.current = setTimeout(() => {
        setAddedPromptProduct(product);
      }, 3000);
    }
  };

  const updateCartQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.product.id !== productId) return item;
          const next = item.quantity + delta;
          if (next <= 0) return null;
          return { ...item, quantity: Math.min(item.product.stock, next) };
        })
        .filter((x): x is CartItem => x !== null)
    );
  };

  const removeFromCart = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const handleUseCurrentLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setStepError('O seu navegador não suporta geolocalização.');
      return;
    }
    setStepError('');
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setLocationCoords({ lat, lng });

        try {
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&accept-language=pt`
          );
          if (res.ok) {
            const geo = await res.json();
            const addr = geo?.address || {};
            const parts = [
              addr.road || addr.pedestrian || addr.residential,
              addr.suburb || addr.neighbourhood || addr.quarter,
              addr.city || addr.town || addr.village || addr.county,
            ].filter(Boolean);

            if (parts.length > 0) {
              setCustomerAddress(parts.join(', '));
            } else if (geo?.display_name) {
              setCustomerAddress(String(geo.display_name).split(',').slice(0, 3).join(', '));
            }

            // Tentar selecionar a província automaticamente
            const stateRaw = String(addr.state || addr.city || '').toLowerCase();
            const matchedProv = MOZAMBIQUE_PROVINCES.find((p) => {
              const pLow = p.toLowerCase();
              if (pLow.includes('maputo cidade') && stateRaw.includes('cidade de maputo')) return true;
              if (pLow.includes('maputo província') && stateRaw.includes('maputo')) return true;
              return stateRaw.includes(pLow.replace(' província', '').replace(' cidade', ''));
            });
            if (matchedProv) {
              setCustomerCity(matchedProv);
            }
          }
        } catch {
          if (!customerAddress.trim()) {
            setCustomerAddress(`Localização GPS (${lat}, ${lng})`);
          }
        } finally {
          setLocatingGps(false);
        }
      },
      (err) => {
        setLocatingGps(false);
        if (err.code === 1) {
          setStepError('Permissão de localização recusada. Ative o GPS ou escreva o endereço manualmente.');
        } else {
          setStepError('Não foi possível obter a sua localização agora. Escreva o endereço manualmente.');
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) {
      setToast({ type: 'error', message: 'O seu carrinho está vazio.' });
      return;
    }
    if (!customerName.trim() || !customerEmail.trim() || !customerPhone.trim() || !customerAddress.trim()) {
      setToast({ type: 'error', message: 'Preencha todos os dados obrigatórios de entrega.' });
      return;
    }

    if (paymentMethod === 'mpesa') {
      const phoneClean = (mpesaNumber || customerPhone).replace(/\D/g, '');
      if (phoneClean.length < 9) {
        setToast({
          type: 'error',
          message: 'Informe um número M-Pesa válido (84/85) para receber o pedido de confirmação.',
        });
        return;
      }
    }

    setSubmittingOrder(true);
    setOrderFeedback(null);

    try {
      // 1. Registar encomenda no servidor com dados do cliente + validação de preços/stock
      const orderRes = await fetch('/api/loja/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentMethod,
          customer: {
            name: customerName.trim(),
            email: customerEmail.trim(),
            phone: customerPhone.trim(),
            city: customerCity.trim(),
            address: customerAddress.trim(),
            notes: customerNotes.trim(),
            ...(locationCoords
              ? {
                  coords: locationCoords,
                  mapsUrl: `https://www.google.com/maps?q=${locationCoords.lat},${locationCoords.lng}`,
                }
              : {}),
          },
          items: cart.map((i) => ({
            productId: i.product.id,
            quantity: i.quantity,
          })),
        }),
      });

      const orderData = await orderRes.json();
      if (!orderRes.ok || !orderData.success) {
        throw new Error(orderData.error || 'Erro ao registar encomenda.');
      }

      // 2A. VPay (M-Pesa / e-Mola / Cartão)
      if (paymentMethod === 'vpay') {
        const payRes = await fetch('/api/payments/vpay/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            continueOrderId: orderData.orderId,
            customer: {
              name: customerName.trim(),
              email: customerEmail.trim(),
              phone: customerPhone.trim(),
            },
          }),
        });

        const payData = await payRes.json();
        if (payRes.ok && payData.success && payData.checkoutUrl) {
          setCart([]);
          window.location.href = payData.checkoutUrl;
          return;
        }

        setCart([]);
        setOrderFeedback({
          orderId: orderData.orderId,
          amount: orderData.amount,
          whatsappUrl: orderData.whatsappUrl,
          pendingPaymentNotice:
            payData?.error ||
            'Encomenda registada. Envie os dados no WhatsApp da WeHostHere para concluir o atendimento imediato.',
        });
        return;
      }

      // 2B. Stripe (Cartão Visa / Mastercard)
      if (paymentMethod === 'card') {
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        const stripeRes = await fetch('/api/payments/stripe/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            amountMzn: orderData.amount,
            serviceName: orderData.serviceName,
            customerEmail: customerEmail.trim(),
            orderReference: orderData.orderId,
            successUrl: `${origin}/loja?stripe_status=success&order=${encodeURIComponent(orderData.orderId)}&session_id={CHECKOUT_SESSION_ID}`,
            cancelUrl: `${origin}/loja?stripe_status=cancelled&order=${encodeURIComponent(orderData.orderId)}`,
            metadata: {
              orderId: orderData.orderId,
              type: 'store_order',
            },
          }),
        });

        const stripeData = await stripeRes.json();
        if (stripeRes.ok && stripeData.success && stripeData.url) {
          setCart([]);
          window.location.href = stripeData.url;
          return;
        }

        setCart([]);
        setOrderFeedback({
          orderId: orderData.orderId,
          amount: orderData.amount,
          whatsappUrl: orderData.whatsappUrl,
          pendingPaymentNotice:
            stripeData?.error ||
            'Encomenda registada, mas o gateway Stripe não pôde ser iniciado agora.',
        });
        return;
      }

      // 2C. M-Pesa Direto (Push USSD via Kivora C2B)
      if (paymentMethod === 'mpesa') {
        const msisdn = (mpesaNumber || customerPhone).trim();
        const mpesaRes = await fetch('/api/payments/mpesa/c2b', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            msisdn,
            amount: orderData.amount,
            reference: orderData.orderId,
            thirdPartyReference: orderData.orderId,
            clientName: customerName.trim(),
            clientEmail: customerEmail.trim(),
            serviceName: orderData.serviceName,
          }),
        });

        const mpesaData = await mpesaRes.json();
        setCart([]);
        if (mpesaRes.ok && !mpesaData.error) {
          setOrderFeedback({
            orderId: orderData.orderId,
            amount: orderData.amount,
            whatsappUrl: orderData.whatsappUrl,
            pendingPaymentNotice:
              'Pedido M-Pesa enviado para o seu telemóvel! Introduza o seu PIN M-Pesa e, se quiser agilizar a entrega, clique abaixo para enviar no nosso WhatsApp.',
          });
        } else {
          setOrderFeedback({
            orderId: orderData.orderId,
            amount: orderData.amount,
            whatsappUrl: orderData.whatsappUrl,
            pendingPaymentNotice:
              mpesaData?.error ||
              'Encomenda registada! Envie os detalhes no nosso WhatsApp abaixo para concluir rapidamente.',
          });
        }
        return;
      }

      // 2D. e-Mola, Transferência Bancária ou Pagamento na Entrega -> abre WhatsApp da WeHostHere com todos os dados
      setCart([]);
      if (orderData.whatsappUrl && typeof window !== 'undefined') {
        window.open(orderData.whatsappUrl, '_blank', 'noopener,noreferrer');
      }
      setOrderFeedback({
        orderId: orderData.orderId,
        amount: orderData.amount,
        whatsappUrl: orderData.whatsappUrl,
        pendingPaymentNotice:
          paymentMethod === 'cash_on_delivery'
            ? `Encomenda registada com Pagamento na Entrega! A nossa logística recebeu o pedido e pode clicar abaixo para confirmar diretamente no WhatsApp da WeHostHere (+258 84 833 5618).`
            : paymentMethod === 'emola'
            ? `Encomenda registada para pagamento via e-Mola! Clique no botão abaixo para enviar todos os dados no WhatsApp da WeHostHere (+258 84 833 5618).`
            : `Encomenda registada para Transferência Bancária! Clique no botão abaixo para enviar todos os dados e comprovativo no WhatsApp da WeHostHere (+258 84 833 5618).`,
      });
    } catch (err: any) {
      setToast({
        type: 'error',
        message: err?.message || 'Não foi possível finalizar a encomenda.',
      });
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleTrackOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setTrackError('');
    setTrackedOrder(null);
    setTrackingLoading(true);
    try {
      const qs = new URLSearchParams({
        orderId: trackOrderId.trim(),
        contact: trackContact.trim(),
      });
      const res = await fetch(`/api/loja/orders/track?${qs.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setTrackError(data.error || 'Não foi possível encontrar a encomenda.');
        return;
      }
      setTrackedOrder(data.order);
    } catch {
      setTrackError('Erro de ligação ao consultar a encomenda.');
    } finally {
      setTrackingLoading(false);
    }
  };

  const handleSetFeatured = async (productId: string) => {
    setSavingAdmin(true);
    try {
      const res = await fetch('/api/loja/products', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ featuredProductId: productId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Erro ao atualizar destaque');
      setProducts(data.products || []);
      setLiveConfig(data.liveConfig || null);
      setToast({ type: 'success', message: 'Produto em destaque atualizado na Live!' });
    } catch (err: any) {
      setToast({ type: 'error', message: err?.message || 'Erro ao atualizar destaque.' });
    } finally {
      setSavingAdmin(false);
    }
  };

  const handleSaveLiveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAdmin(true);
    try {
      const res = await fetch('/api/loja/products', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          isLive: adminIsLive,
          streamUrl: adminStreamUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Erro ao atualizar Live');
      setLiveConfig(data.liveConfig || null);
      setToast({ type: 'success', message: 'Configuração da Live guardada!' });
    } catch (err: any) {
      setToast({ type: 'error', message: err?.message || 'Erro ao guardar Live.' });
    } finally {
      setSavingAdmin(false);
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAdmin(true);
    try {
      const res = await fetch('/api/loja/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newProdName,
          category: newProdCategory,
          priceMzn: Number(newProdPrice),
          stock: Number(newProdStock || 10),
          description: newProdDesc,
          isFeatured: newProdFeatured,
          logisticsReady: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Erro ao criar produto');
      setNewProdName('');
      setNewProdPrice('');
      setNewProdDesc('');
      await loadStore();
      setToast({ type: 'success', message: 'Produto adicionado à Loja!' });
    } catch (err: any) {
      setToast({ type: 'error', message: err?.message || 'Erro ao criar produto.' });
    } finally {
      setSavingAdmin(false);
    }
  };

  const embedUrl = liveConfig?.streamUrl ? getEmbedUrl(liveConfig.streamUrl) : null;

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-neutral-950 text-gray-900 dark:text-gray-100">
      <Navbar />

      {toast && (
        <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />
      )}

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {/* Topo da Loja + Botão Carrinho + Controlo Admin */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight flex items-center gap-2.5">
              <ShoppingBag className="w-7 h-7 text-primary-600" />
              <span>Loja</span>
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setTrackError('');
                setShowTrackModal(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-gray-300 dark:border-white/15 bg-white dark:bg-neutral-900 text-xs font-bold hover:bg-gray-100 dark:hover:bg-neutral-800 transition cursor-pointer"
            >
              <Truck className="w-4 h-4 text-primary-600" />
              <span>Acompanhar Encomenda</span>
            </button>

            {isAdmin && (
              <>
                <Link
                  href="/admin/loja"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-primary-300 dark:border-primary-700 bg-primary-50 dark:bg-primary-950/40 text-primary-700 dark:text-primary-300 text-xs font-bold hover:opacity-90 transition"
                >
                  <Package className="w-4 h-4" />
                  <span>Gerir Encomendas &amp; CRUD</span>
                </Link>
                <button
                  type="button"
                  onClick={() => setShowAdminPanel((v) => !v)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-gray-300 dark:border-white/15 bg-white dark:bg-neutral-900 text-xs font-bold hover:bg-gray-100 dark:hover:bg-neutral-800 transition cursor-pointer"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  <span>Live Rápida</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setOrderFeedback(null);
                setStepError('');
                setCheckoutStep(1);
                setShowCheckoutModal(true);
              }}
              className="relative inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-sm font-bold shadow-sm hover:opacity-90 transition cursor-pointer"
            >
              <ShoppingCart className="w-4 h-4" />
              <span>Carrinho</span>
              {cartCount > 0 && (
                <span className="ml-1 px-2 py-0.5 text-xs rounded-full bg-primary-600 text-white font-extrabold">
                  {cartCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Painel Admin para Gerir Live & Produto em Destaque */}
        {isAdmin && showAdminPanel && (
          <section className="bg-white dark:bg-neutral-900 border border-primary-200 dark:border-primary-800/60 rounded-2xl p-5 space-y-5 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-primary-600" />
                <span>Gestão Rápida da Live e Produtos</span>
              </h2>
              <button
                type="button"
                onClick={() => setShowAdminPanel(false)}
                className="text-gray-400 hover:text-gray-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid md:grid-cols-2 gap-6">
              <form onSubmit={handleSaveLiveSettings} className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                  Transmissão ao Vivo
                </h3>
                <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={adminIsLive}
                    onChange={(e) => setAdminIsLive(e.target.checked)}
                    className="rounded"
                  />
                  <span>Mostrar selo &ldquo;AO VIVO&rdquo; na Loja</span>
                </label>
                <input
                  type="url"
                  value={adminStreamUrl}
                  onChange={(e) => setAdminStreamUrl(e.target.value)}
                  placeholder="URL do YouTube Live / Embed (opcional)"
                  className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-white/15 bg-gray-50 dark:bg-neutral-950 text-sm"
                />
                <button
                  type="submit"
                  disabled={savingAdmin}
                  className="px-4 py-2 rounded-lg bg-primary-600 text-white text-xs font-bold hover:bg-primary-700 disabled:opacity-50 cursor-pointer"
                >
                  {savingAdmin ? 'A guardar...' : 'Guardar Live'}
                </button>
              </form>

              <form onSubmit={handleCreateProduct} className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                  Adicionar Equipamento
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={newProdName}
                    onChange={(e) => setNewProdName(e.target.value)}
                    placeholder="Nome do produto"
                    className="col-span-2 px-3 py-2 rounded-lg border border-gray-300 dark:border-white/15 bg-gray-50 dark:bg-neutral-950 text-sm"
                  />
                  <input
                    type="text"
                    value={newProdCategory}
                    onChange={(e) => setNewProdCategory(e.target.value)}
                    placeholder="Categoria"
                    className="px-3 py-2 rounded-lg border border-gray-300 dark:border-white/15 bg-gray-50 dark:bg-neutral-950 text-sm"
                  />
                  <div className="flex gap-2">
                    <input
                      type="number"
                      required
                      min="1"
                      value={newProdPrice}
                      onChange={(e) => setNewProdPrice(e.target.value)}
                      placeholder="Preço (MZN)"
                      className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-white/15 bg-gray-50 dark:bg-neutral-950 text-sm"
                    />
                    <input
                      type="number"
                      min="0"
                      value={newProdStock}
                      onChange={(e) => setNewProdStock(e.target.value)}
                      placeholder="Stock"
                      className="w-20 px-2 py-2 rounded-lg border border-gray-300 dark:border-white/15 bg-gray-50 dark:bg-neutral-950 text-sm"
                    />
                  </div>
                </div>
                <textarea
                  required
                  rows={2}
                  value={newProdDesc}
                  onChange={(e) => setNewProdDesc(e.target.value)}
                  placeholder="Descrição curta do equipamento..."
                  className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-white/15 bg-gray-50 dark:bg-neutral-950 text-sm"
                />
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newProdFeatured}
                      onChange={(e) => setNewProdFeatured(e.target.checked)}
                    />
                    <span>Colocar logo em destaque na Live</span>
                  </label>
                  <button
                    type="submit"
                    disabled={savingAdmin}
                    className="px-4 py-2 rounded-lg bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-bold cursor-pointer"
                  >
                    Adicionar Produto
                  </button>
                </div>
              </form>
            </div>
          </section>
        )}

        {/* Secção Live Commerce + Produto em Destaque */}
        <section className="grid lg:grid-cols-12 gap-4 items-stretch">
          {/* Player / Vitrine Rotativa de Equipamentos em Fundo Branco */}
          <div className="lg:col-span-7 bg-white rounded-2xl overflow-hidden border border-gray-200 dark:border-white/15 shadow-sm flex flex-col">
            <div className="px-4 py-2.5 bg-neutral-950 text-white border-b border-white/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                {liveConfig?.isLive ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-black uppercase tracking-wide animate-pulse shrink-0">
                    <Radio className="w-2.5 h-2.5" />
                    Ao Vivo
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 text-gray-200 text-[10px] font-bold uppercase shrink-0">
                    Live Tech
                  </span>
                )}
                <span className="text-xs sm:text-sm font-bold truncate">
                  {liveConfig?.title || 'Live Tech WeHost - Equipamentos em Direto'}
                </span>
              </div>
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-emerald-400 font-semibold shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Logística Pronta
              </span>
            </div>

            {embedUrl ? (
              <div className="aspect-video max-h-[280px] w-full bg-black">
                <iframe
                  src={embedUrl}
                  title="Transmissão Live Loja WEHOSTHERE"
                  className="w-full h-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            ) : (
              <div className="relative flex-1 min-h-[210px] sm:min-h-[235px] bg-white flex flex-col items-center justify-center p-4">
                <div className="relative w-full h-[150px] sm:h-[180px] flex items-center justify-center overflow-hidden">
                  {SHOWCASE_SLIDES.map((slide, idx) => (
                    <img
                      key={slide.src}
                      src={slide.src}
                      alt={slide.label}
                      className={`absolute inset-0 w-full h-full object-contain transition-all duration-700 ${
                        idx === activeSlide
                          ? 'opacity-100 scale-100'
                          : 'opacity-0 scale-95 pointer-events-none'
                      }`}
                    />
                  ))}
                </div>

                <div className="mt-2.5 flex flex-col items-center gap-2">
                  <span className="px-3 py-0.5 rounded-full bg-gray-100 text-gray-800 text-[11px] font-bold tracking-tight">
                    {SHOWCASE_SLIDES[activeSlide].label}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {SHOWCASE_SLIDES.map((slide, idx) => (
                      <button
                        key={slide.src}
                        type="button"
                        aria-label={`Ver ${slide.label}`}
                        onClick={() => setActiveSlide(idx)}
                        className={`h-1.5 rounded-full transition-all cursor-pointer ${
                          idx === activeSlide
                            ? 'w-5 bg-primary-600'
                            : 'w-1.5 bg-gray-300 hover:bg-gray-400'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Produto em Destaque na Live (Minimalista) */}
          <div className="lg:col-span-5 bg-white dark:bg-neutral-900 rounded-2xl border-2 border-primary-500/80 shadow-sm p-5 flex flex-col justify-between">
            {featuredProduct ? (
              <>
                <div className="space-y-3">
                  <div>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-extrabold uppercase">
                      <Star className="w-3 h-3 fill-current" />
                      Em Destaque
                    </span>
                  </div>

                  {featuredProduct.imageUrl && (
                    <div className="w-full h-36 bg-white rounded-xl flex items-center justify-center p-2 overflow-hidden">
                      <img
                        src={featuredProduct.imageUrl}
                        alt={featuredProduct.name}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                  )}
                </div>

                <div className="pt-3 mt-3 border-t border-gray-100 dark:border-white/10 space-y-3">
                  <div className="flex items-baseline justify-center gap-2 whitespace-nowrap">
                    <span className="text-2xl font-black text-gray-900 dark:text-white">
                      {featuredProduct.priceMzn.toLocaleString('pt-MZ')} MZN
                    </span>
                    {featuredProduct.compareAtPriceMzn &&
                      featuredProduct.compareAtPriceMzn > featuredProduct.priceMzn && (
                        <span className="text-xs text-gray-400 line-through">
                          {featuredProduct.compareAtPriceMzn.toLocaleString('pt-MZ')} MZN
                        </span>
                      )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => addToCart(featuredProduct, true)}
                      disabled={featuredProduct.stock <= 0}
                      className="px-3 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                    >
                      Encomendar Agora
                    </button>
                    <button
                      type="button"
                      onClick={() => addToCart(featuredProduct, false)}
                      disabled={featuredProduct.stock <= 0}
                      className="px-3 py-2.5 rounded-xl border border-gray-300 dark:border-white/15 hover:bg-gray-100 dark:hover:bg-neutral-800 text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                    >
                      + Carrinho
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex items-center justify-center h-full text-sm text-gray-500">
                {loading ? 'A carregar destaque...' : 'Nenhum produto em destaque.'}
              </div>
            )}
          </div>
        </section>

        {/* Catálogo de Equipamentos */}
        <section className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-col sm:flex-row gap-3 w-full sm:items-center sm:justify-between">
              <div className="relative">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Procurar equipamento..."
                  className="pl-9 pr-3 py-2 rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-neutral-900 text-sm w-full sm:w-64"
                />
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                      selectedCategory === cat
                        ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'
                        : 'bg-white dark:bg-neutral-900 border border-gray-200 dark:border-white/10 text-gray-600 dark:text-gray-300 hover:bg-gray-100'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-16 text-gray-500 gap-2">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span className="text-sm font-medium">A carregar equipamentos da loja...</span>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-gray-200 dark:border-white/10 p-10 text-center text-sm text-gray-500">
              Nenhum equipamento encontrado para a sua pesquisa.
            </div>
          ) : (
            <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-5">
              {filteredProducts.map((product) => (
                <article
                  key={product.id}
                  className="bg-white dark:bg-neutral-900 rounded-2xl border border-gray-200/90 dark:border-white/10 p-3 sm:p-5 flex flex-col justify-between shadow-sm hover:shadow-md transition"
                >
                  <div className="space-y-2 sm:space-y-3">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-[9px] sm:text-[11px] font-bold uppercase tracking-wider text-primary-600 truncate">
                        {product.category}
                      </span>
                      {product.isFeatured ? (
                        <span className="px-1.5 sm:px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[9px] sm:text-[10px] font-extrabold shrink-0">
                          Destaque
                        </span>
                      ) : product.logisticsReady ? (
                        <span className="px-1.5 sm:px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[9px] sm:text-[10px] font-bold shrink-0">
                          Pronto
                        </span>
                      ) : null}
                    </div>

                    {product.imageUrl && (
                      <div className="w-full h-24 sm:h-36 bg-white rounded-xl border border-gray-100 flex items-center justify-center p-1.5 sm:p-2 overflow-hidden">
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                    )}

                    <h3 className="text-xs sm:text-base font-bold leading-snug line-clamp-2">{product.name}</h3>
                  </div>

                  <div className="pt-3 mt-3 sm:pt-4 sm:mt-4 border-t border-gray-100 dark:border-white/10 space-y-2.5 sm:space-y-3">
                    <div className="flex items-baseline justify-between gap-1">
                      <span className="text-sm sm:text-lg font-black whitespace-nowrap">
                        {product.priceMzn.toLocaleString('pt-MZ')} MZN
                      </span>
                      <span className="hidden sm:inline text-[11px] text-gray-500">
                        {product.stock > 0 ? `${product.stock} em stock` : 'Sem stock'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-2">
                      {(() => {
                        const inCart = cart.find((i) => i.product.id === product.id);
                        return (
                          <button
                            type="button"
                            onClick={() => addToCart(product, false)}
                            disabled={product.stock <= 0}
                            className={`flex-1 px-2 sm:px-3 py-2 rounded-xl text-[11px] sm:text-xs font-bold hover:opacity-90 disabled:opacity-50 transition cursor-pointer ${
                              inCart
                                ? 'bg-emerald-600 text-white'
                                : 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'
                            }`}
                          >
                            {inCart
                              ? `No Carrinho (${inCart.quantity})`
                              : 'Adicionar'}
                          </button>
                        );
                      })()}

                      {isAdmin && !product.isFeatured && (
                        <button
                          type="button"
                          onClick={() => handleSetFeatured(product.id)}
                          disabled={savingAdmin}
                          title="Colocar este produto em destaque na Live"
                          className="p-2 rounded-xl border border-amber-300 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                        >
                          <Star className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Card Flutuante Estilo Tesla (aparece 3s após adicionar ao carrinho) */}
      {addedPromptProduct && !showCheckoutModal && (
        <div
          role="dialog"
          aria-label="Produto adicionado ao carrinho"
          className="fixed bottom-5 right-20 sm:right-24 z-50 w-[330px] max-w-[calc(100vw-6rem)] bg-white text-neutral-900 border border-neutral-200/90 rounded-2xl shadow-[0_16px_48px_-12px_rgba(0,0,0,0.16)] p-4 space-y-3.5 animate-in fade-in slide-in-from-bottom-4 duration-300"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {addedPromptProduct.imageUrl && (
                <div className="w-11 h-11 bg-white rounded-lg border border-neutral-200/80 flex items-center justify-center p-1 shrink-0">
                  <img
                    src={addedPromptProduct.imageUrl}
                    alt={addedPromptProduct.name}
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
              )}
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                  No Carrinho ({cartCount})
                </p>
                <p className="text-xs font-bold text-neutral-900 truncate">
                  {addedPromptProduct.name}
                </p>
                <p className="text-xs font-semibold text-neutral-600">
                  Total: {cartTotal.toLocaleString('pt-MZ')} MZN
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAddedPromptProduct(null)}
              aria-label="Fechar"
              className="p-1 text-neutral-400 hover:text-neutral-800 rounded-lg transition cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setAddedPromptProduct(null)}
              className="px-3 py-2 rounded-lg bg-white border border-neutral-300 hover:border-neutral-900 text-neutral-900 text-xs font-semibold transition cursor-pointer"
            >
              Continuar
            </button>
            <button
              type="button"
              onClick={() => {
                setAddedPromptProduct(null);
                setOrderFeedback(null);
                setStepError('');
                setCheckoutStep(1);
                setShowCheckoutModal(true);
              }}
              className="px-3 py-2 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold transition cursor-pointer"
            >
              Ir ao Carrinho
            </button>
          </div>
        </div>
      )}

      {/* Modal de Carrinho + Dados do Cliente + Pagamento VPay */}
      {showCheckoutModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-neutral-900 border border-gray-200 dark:border-white/15 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto">
            <div className="sticky top-0 bg-white dark:bg-neutral-900 px-6 py-4 border-b border-gray-200 dark:border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingCart className="w-5 h-5 text-primary-600" />
                <h2 className="text-lg font-black">Finalizar Encomenda</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowCheckoutModal(false)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              {orderFeedback ? (
                <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl p-5 space-y-3">
                  <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-bold">
                    <CheckCircle2 className="w-5 h-5" />
                    <span>Encomenda {orderFeedback.orderId} registada!</span>
                  </div>
                  <p className="text-sm text-gray-700 dark:text-gray-300">
                    Total: <strong>{orderFeedback.amount.toLocaleString('pt-MZ')} MZN</strong>
                  </p>
                  {orderFeedback.pendingPaymentNotice && (
                    <p className="text-xs text-gray-600 dark:text-gray-400">
                      {orderFeedback.pendingPaymentNotice}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2.5 pt-2">
                    {orderFeedback.whatsappUrl && (
                      <a
                        href={orderFeedback.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition"
                      >
                        <Phone className="w-4 h-4" />
                        <span>Enviar Encomenda no WhatsApp WeHostHere</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowCheckoutModal(false)}
                      className="px-4 py-2.5 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-bold cursor-pointer"
                    >
                      Voltar à Loja
                    </button>
                  </div>
                </div>
              ) : cart.length === 0 ? (
                <div className="text-center py-8 space-y-2">
                  <ShoppingBag className="w-10 h-10 text-gray-300 mx-auto" />
                  <p className="text-sm font-medium text-gray-500">
                    O seu carrinho ainda está vazio.
                  </p>
                </div>
              ) : (
                <form onSubmit={handlePlaceOrder} className="space-y-5">
                  {/* Indicador de Passos */}
                  <div className="space-y-2">
                    <div className="grid grid-cols-4 gap-2">
                      {[
                        { num: 1, label: 'Carrinho' },
                        { num: 2, label: 'Dados' },
                        { num: 3, label: 'Entrega' },
                        { num: 4, label: 'Pagamento' },
                      ].map((s) => {
                        const active = checkoutStep === s.num;
                        const done = checkoutStep > s.num;
                        return (
                          <button
                            key={s.num}
                            type="button"
                            onClick={() => {
                              if (s.num < checkoutStep) {
                                setStepError('');
                                setCheckoutStep(s.num as 1 | 2 | 3 | 4);
                              }
                            }}
                            className={`text-left space-y-1.5 ${
                              s.num < checkoutStep ? 'cursor-pointer' : 'cursor-default'
                            }`}
                          >
                            <div
                              className={`h-1.5 rounded-full transition-all ${
                                active || done
                                  ? 'bg-neutral-900 dark:bg-white'
                                  : 'bg-gray-200 dark:bg-white/10'
                              }`}
                            />
                            <p
                              className={`text-[11px] font-bold ${
                                active
                                  ? 'text-neutral-900 dark:text-white'
                                  : done
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-gray-400'
                              }`}
                            >
                              {s.num}. {s.label}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {stepError && (
                    <p className="text-xs font-semibold text-red-600 bg-red-50 dark:bg-red-950/30 px-3 py-2 rounded-xl">
                      {stepError}
                    </p>
                  )}

                  {/* PASSO 1: CARRINHO */}
                  {checkoutStep === 1 && (
                    <div className="space-y-4 animate-in fade-in duration-200">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                        Produtos Selecionados
                      </h3>
                      <div className="divide-y divide-gray-100 dark:divide-white/10 border border-gray-200 dark:border-white/10 rounded-xl overflow-hidden">
                        {cart.map(({ product, quantity }) => (
                          <div
                            key={product.id}
                            className="p-3.5 flex items-center justify-between gap-3 bg-gray-50/50 dark:bg-neutral-950/40"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-bold truncate">{product.name}</p>
                              <p className="text-xs text-gray-500">
                                {product.priceMzn.toLocaleString('pt-MZ')} MZN / un.
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => updateCartQty(product.id, -1)}
                                className="p-1 rounded-lg border border-gray-300 dark:border-white/15 cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="text-sm font-bold w-6 text-center">{quantity}</span>
                              <button
                                type="button"
                                onClick={() => updateCartQty(product.id, 1)}
                                className="p-1 rounded-lg border border-gray-300 dark:border-white/15 cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeFromCart(product.id)}
                                className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg cursor-pointer ml-1"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-sm font-bold text-gray-600 dark:text-gray-400">
                          Total da Encomenda
                        </span>
                        <span className="text-xl font-black">
                          {cartTotal.toLocaleString('pt-MZ')} MZN
                        </span>
                      </div>
                      <div className="flex justify-end pt-2 border-t border-gray-100 dark:border-white/10">
                        <button
                          type="button"
                          onClick={() => {
                            setStepError('');
                            setCheckoutStep(2);
                          }}
                          className="px-6 py-2.5 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-bold hover:opacity-90 transition cursor-pointer"
                        >
                          Continuar
                        </button>
                      </div>
                    </div>
                  )}

                  {/* PASSO 2: DADOS DO CLIENTE */}
                  {checkoutStep === 2 && (
                    <div className="space-y-4 animate-in fade-in duration-200">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                        Os Seus Dados de Contacto
                      </h3>

                      <div className="space-y-3.5">
                        <div>
                          <label className="block text-xs font-semibold mb-1">
                            Nome Completo *
                          </label>
                          <div className="relative">
                            <UserIcon className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              required
                              value={customerName}
                              onChange={(e) => setCustomerName(e.target.value)}
                              placeholder="Seu nome completo"
                              className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-gray-300 dark:border-white/15 bg-white dark:bg-neutral-950 text-sm"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold mb-1">E-mail *</label>
                          <div className="relative">
                            <Mail className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="email"
                              required
                              value={customerEmail}
                              onChange={(e) => setCustomerEmail(e.target.value)}
                              placeholder="email@exemplo.com"
                              className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-gray-300 dark:border-white/15 bg-white dark:bg-neutral-950 text-sm"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold mb-1">
                            Telefone / WhatsApp *
                          </label>
                          <div className="relative">
                            <Phone className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="tel"
                              required
                              value={customerPhone}
                              onChange={(e) => setCustomerPhone(e.target.value)}
                              placeholder={
                                animatedPhonePlaceholder
                                  ? `${animatedPhonePlaceholder}|`
                                  : '+258 84 000 0000'
                              }
                              className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-gray-300 dark:border-white/15 bg-white dark:bg-neutral-950 text-sm"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-gray-100 dark:border-white/10">
                        <button
                          type="button"
                          onClick={() => {
                            setStepError('');
                            setCheckoutStep(1);
                          }}
                          className="px-4 py-2.5 rounded-xl border border-gray-300 dark:border-white/15 text-xs font-bold hover:bg-gray-50 dark:hover:bg-neutral-800 cursor-pointer"
                        >
                          Voltar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!customerName.trim() || customerName.trim().length < 2) {
                              setStepError('Informe o seu nome completo.');
                              return;
                            }
                            if (!customerEmail.trim() || !customerEmail.includes('@')) {
                              setStepError('Informe um e-mail válido.');
                              return;
                            }
                            if (!customerPhone.trim() || customerPhone.replace(/\D/g, '').length < 7) {
                              setStepError('Informe um número de telefone/WhatsApp válido.');
                              return;
                            }
                            setStepError('');
                            setCheckoutStep(3);
                          }}
                          className="px-6 py-2.5 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-bold hover:opacity-90 transition cursor-pointer"
                        >
                          Continuar
                        </button>
                      </div>
                    </div>
                  )}

                  {/* PASSO 3: PROVÍNCIA E ENTREGA */}
                  {checkoutStep === 3 && (
                    <div className="space-y-4 animate-in fade-in duration-200">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                        Local de Entrega
                      </h3>

                      <div>
                        <label className="block text-xs font-semibold mb-1.5 flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-primary-600" />
                          <span>Província *</span>
                          <span className="text-[11px] font-normal text-gray-500">
                            (deslize e selecione)
                          </span>
                        </label>
                        <div className="flex items-center gap-2 overflow-x-auto pb-2 -mx-1 px-1">
                          {MOZAMBIQUE_PROVINCES.map((prov) => {
                            const selected = customerCity === prov;
                            return (
                              <button
                                key={prov}
                                type="button"
                                onClick={() => setCustomerCity(prov)}
                                className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 border transition cursor-pointer ${
                                  selected
                                    ? 'bg-primary-600 text-white border-primary-600 shadow-xs'
                                    : 'bg-white dark:bg-neutral-950 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-white/15 hover:bg-gray-100 dark:hover:bg-neutral-800'
                                }`}
                              >
                                {prov}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label className="block text-xs font-semibold">
                            Endereço Completo de Entrega *
                          </label>
                          <button
                            type="button"
                            onClick={handleUseCurrentLocation}
                            disabled={locatingGps}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary-50 dark:bg-primary-950/50 text-primary-700 dark:text-primary-300 border border-primary-200 dark:border-primary-800 text-[11px] font-bold hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
                          >
                            {locatingGps ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <MapPin className="w-3 h-3" />
                            )}
                            <span>
                              {locatingGps ? 'A localizar...' : 'Usar localização atual'}
                            </span>
                          </button>
                        </div>
                        <input
                          type="text"
                          required
                          value={customerAddress}
                          onChange={(e) => setCustomerAddress(e.target.value)}
                          placeholder={
                            animatedAddressPlaceholder
                              ? `${animatedAddressPlaceholder}|`
                              : 'Bairro, Avenida/Rua, número da casa ou ponto de referência'
                          }
                          className="w-full px-3 py-2.5 rounded-xl border border-gray-300 dark:border-white/15 bg-white dark:bg-neutral-950 text-sm"
                        />

                        {locationCoords && (
                          <div className="mt-2.5 rounded-xl overflow-hidden border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/40 dark:bg-emerald-950/20">
                            <div className="px-3 py-1.5 flex items-center justify-between text-[11px]">
                              <span className="font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Localização GPS marcada ({locationCoords.lat}, {locationCoords.lng})
                              </span>
                              <button
                                type="button"
                                onClick={() => setLocationCoords(null)}
                                className="text-gray-400 hover:text-red-500 font-semibold cursor-pointer"
                              >
                                Remover
                              </button>
                            </div>
                            <iframe
                              title="Mapa da localização de entrega"
                              className="w-full h-40 border-0"
                              loading="lazy"
                              referrerPolicy="no-referrer-when-downgrade"
                              src={`https://maps.google.com/maps?q=${locationCoords.lat},${locationCoords.lng}&z=16&output=embed`}
                            />
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-semibold mb-1">
                          Observações da Encomenda (opcional)
                        </label>
                        <textarea
                          rows={2}
                          value={customerNotes}
                          onChange={(e) => setCustomerNotes(e.target.value)}
                          placeholder="Horário preferido para entrega ou instruções adicionais..."
                          className="w-full px-3 py-2 rounded-xl border border-gray-300 dark:border-white/15 bg-white dark:bg-neutral-950 text-sm"
                        />
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-gray-100 dark:border-white/10">
                        <button
                          type="button"
                          onClick={() => {
                            setStepError('');
                            setCheckoutStep(2);
                          }}
                          className="px-4 py-2.5 rounded-xl border border-gray-300 dark:border-white/15 text-xs font-bold hover:bg-gray-50 dark:hover:bg-neutral-800 cursor-pointer"
                        >
                          Voltar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!customerCity.trim() || !customerAddress.trim()) {
                              setStepError('Selecione a província e preencha o endereço de entrega.');
                              return;
                            }
                            setStepError('');
                            setCheckoutStep(4);
                          }}
                          className="px-6 py-2.5 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-bold hover:opacity-90 transition cursor-pointer"
                        >
                          Continuar
                        </button>
                      </div>
                    </div>
                  )}

                  {/* PASSO 4: PAGAMENTO */}
                  {checkoutStep === 4 && (
                    <div className="space-y-4 animate-in fade-in duration-200">
                      <div className="p-3 rounded-xl bg-gray-50 dark:bg-neutral-950/60 border border-gray-200/80 dark:border-white/10 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold truncate">{customerName}</p>
                          <p className="text-gray-500 truncate">
                            {customerCity} - {customerAddress}
                          </p>
                        </div>
                        <span className="font-black text-base shrink-0">
                          {cartTotal.toLocaleString('pt-MZ')} MZN
                        </span>
                      </div>

                      <div className="space-y-2.5">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                          Forma de Pagamento
                        </h3>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {[
                            { id: 'mpesa', label: 'M-Pesa Direto', sub: 'Push USSD (84/85)' },
                            { id: 'emola', label: 'e-Mola', sub: 'Transferência / Ref.' },
                            { id: 'card', label: 'Stripe', sub: 'Visa / Mastercard' },
                            { id: 'vpay', label: 'VPay', sub: 'M-Pesa / e-Mola / Cartão' },
                            { id: 'bank_transfer', label: 'Transferência', sub: 'Banco / Comprovativo' },
                            { id: 'cash_on_delivery', label: 'Na Entrega', sub: 'Maputo / Matola' },
                          ].map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() =>
                                setPaymentMethod(
                                  m.id as
                                    | 'vpay'
                                    | 'card'
                                    | 'mpesa'
                                    | 'emola'
                                    | 'bank_transfer'
                                    | 'cash_on_delivery'
                                )
                              }
                              className={`text-left p-2.5 rounded-xl border transition cursor-pointer ${
                                paymentMethod === m.id
                                  ? 'border-primary-600 bg-primary-50/70 dark:bg-primary-950/40 ring-1 ring-primary-500'
                                  : 'border-gray-200 dark:border-white/15 hover:bg-gray-50 dark:hover:bg-neutral-800'
                              }`}
                            >
                              <p className="text-xs font-extrabold">{m.label}</p>
                              <p className="text-[10px] text-gray-500 dark:text-gray-400">{m.sub}</p>
                            </button>
                          ))}
                        </div>

                        {paymentMethod === 'mpesa' && (
                          <div>
                            <label className="block text-xs font-semibold mb-1">
                              Número M-Pesa (84 / 85) *
                            </label>
                            <input
                              type="tel"
                              required
                              value={mpesaNumber || customerPhone}
                              onChange={(e) => setMpesaNumber(e.target.value)}
                              placeholder="84 000 0000"
                              className="w-full px-3 py-2 rounded-xl border border-gray-300 dark:border-white/15 bg-white dark:bg-neutral-950 text-sm"
                            />
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gray-100 dark:border-white/10">
                        <button
                          type="button"
                          onClick={() => {
                            setStepError('');
                            setCheckoutStep(3);
                          }}
                          className="px-4 py-2.5 rounded-xl border border-gray-300 dark:border-white/15 text-xs font-bold hover:bg-gray-50 dark:hover:bg-neutral-800 cursor-pointer"
                        >
                          Voltar
                        </button>

                        <button
                          type="submit"
                          disabled={submittingOrder}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs sm:text-sm font-bold shadow-sm disabled:opacity-50 transition cursor-pointer"
                        >
                          {submittingOrder ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>A processar...</span>
                            </>
                          ) : paymentMethod === 'cash_on_delivery' ||
                            paymentMethod === 'emola' ||
                            paymentMethod === 'bank_transfer' ? (
                            <>
                              <CheckCircle2 className="w-4 h-4" />
                              <span>Confirmar Encomenda • {cartTotal.toLocaleString('pt-MZ')} MZN</span>
                            </>
                          ) : (
                            <>
                              <CreditCard className="w-4 h-4" />
                              <span>Encomendar e Pagar • {cartTotal.toLocaleString('pt-MZ')} MZN</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Acompanhar Encomenda */}
      {showTrackModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-neutral-900 border border-gray-200 dark:border-white/15 rounded-2xl shadow-2xl w-full max-w-lg">
            <div className="px-6 py-4 border-b border-gray-200 dark:border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Truck className="w-5 h-5 text-primary-600" />
                <h2 className="text-base font-black">Acompanhar Encomenda</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowTrackModal(false)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              <form onSubmit={handleTrackOrder} className="space-y-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Código da Encomenda *</label>
                  <input
                    type="text"
                    required
                    value={trackOrderId}
                    onChange={(e) => setTrackOrderId(e.target.value)}
                    placeholder="Ex.: ORD-LOJA-123456AB"
                    className="w-full px-3 py-2.5 rounded-xl border border-gray-300 dark:border-white/15 bg-white dark:bg-neutral-950 text-sm font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    E-mail ou Telefone usado na encomenda *
                  </label>
                  <input
                    type="text"
                    required
                    value={trackContact}
                    onChange={(e) => setTrackContact(e.target.value)}
                    placeholder="email@exemplo.com ou 84 000 0000"
                    className="w-full px-3 py-2.5 rounded-xl border border-gray-300 dark:border-white/15 bg-white dark:bg-neutral-950 text-sm"
                  />
                </div>
                {trackError && (
                  <p className="text-xs font-semibold text-red-600 bg-red-50 dark:bg-red-950/30 px-3 py-2 rounded-lg">
                    {trackError}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={trackingLoading}
                  className="w-full py-2.5 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-bold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {trackingLoading ? 'A consultar...' : 'Consultar Estado'}
                </button>
              </form>

              {trackedOrder && (() => {
                const steps = [
                  { key: 'received', label: 'Recebida' },
                  { key: 'paid', label: 'Paga' },
                  { key: 'ready_to_ship', label: 'Pronta p/ Envio' },
                  { key: 'shipped', label: 'Enviada' },
                  { key: 'delivered', label: 'Entregue' },
                ];
                const f = trackedOrder.fulfillmentStatus;
                const isCancelled = trackedOrder.status === 'cancelled' || f === 'cancelled';
                const currentIdx = isCancelled
                  ? -1
                  : f === 'delivered'
                  ? 4
                  : f === 'shipped'
                  ? 3
                  : f === 'ready_to_ship'
                  ? 2
                  : trackedOrder.status === 'completed'
                  ? 1
                  : 0;

                return (
                  <div className="border-t border-gray-200 dark:border-white/10 pt-4 space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs font-mono font-bold text-primary-600">
                          {trackedOrder.id}
                        </p>
                        <p className="text-xs text-gray-500">
                          {trackedOrder.clientName} • {trackedOrder.city}
                        </p>
                      </div>
                      <span className="text-base font-black">
                        {trackedOrder.amount.toLocaleString('pt-MZ')} MZN
                      </span>
                    </div>

                    {isCancelled ? (
                      <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-xs font-bold">
                        Esta encomenda foi cancelada.
                      </div>
                    ) : (
                      <div className="grid grid-cols-5 gap-1.5 text-center">
                        {steps.map((st, idx) => {
                          const done = idx <= currentIdx;
                          return (
                            <div key={st.key} className="space-y-1">
                              <div
                                className={`h-2 rounded-full ${
                                  done
                                    ? 'bg-emerald-500'
                                    : 'bg-gray-200 dark:bg-white/10'
                                }`}
                              />
                              <p
                                className={`text-[10px] font-bold leading-tight ${
                                  done ? 'text-emerald-700 dark:text-emerald-400' : 'text-gray-400'
                                }`}
                              >
                                {st.label}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {trackedOrder.items.length > 0 && (
                      <ul className="text-xs space-y-1 bg-gray-50 dark:bg-neutral-950/50 rounded-xl p-3">
                        {trackedOrder.items.map((it, idx) => (
                          <li key={idx} className="flex justify-between">
                            <span>
                              {it.quantity}× {it.name}
                            </span>
                            <span className="font-bold">
                              {Number(it.subtotalMzn).toLocaleString('pt-MZ')} MZN
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {trackedOrder.whatsappUrl && (
                      <a
                        href={trackedOrder.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                      >
                        <Phone className="w-4 h-4" />
                        <span>Falar sobre esta encomenda no WhatsApp</span>
                      </a>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
