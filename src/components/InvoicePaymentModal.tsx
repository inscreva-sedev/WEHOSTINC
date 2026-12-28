'use client';

import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import {
  X, Smartphone, Landmark, CheckCircle2,
  ShieldCheck, Copy, Check, ArrowRight, Upload,
  Loader2, AlertCircle, MessageCircle, ExternalLink, Wifi, Lock
} from 'lucide-react';
import { apiEndpoint } from '@/lib/siteConfig';

export interface InvoicePaymentTarget {
  id: string;
  invoiceNumber: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  total: number;
  currency?: string;
  serviceName?: string;
  dueDate?: string;
}

interface InvoicePaymentModalProps {
  invoice: InvoicePaymentTarget | null;
  onClose: () => void;
  onPaymentSuccess?: () => void;
}

type PaymentTab = 'mpesa' | 'emola' | 'bank' | 'vpay' | 'card';

function formatPhonePreview(raw: string): string {
  const digits = raw.replace(/\D/g, '').replace(/^258/, '');
  if (!digits) return '+258  ••  •••  ••••';
  const a = digits.slice(0, 2).padEnd(2, '•');
  const b = digits.slice(2, 5).padEnd(3, '•');
  const c = digits.slice(5, 9).padEnd(4, '•');
  return `+258  ${a}  ${b}  ${c}`;
}

function formatDueBadge(dueDate?: string): string {
  if (!dueDate) return 'HOJE';
  const parsed = new Date(dueDate);
  if (Number.isNaN(parsed.getTime())) return 'HOJE';
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const yy = String(parsed.getFullYear()).slice(-2);
  return `${mm}/${yy}`;
}

export default function InvoicePaymentModal({
  invoice,
  onClose,
  onPaymentSuccess
}: InvoicePaymentModalProps) {
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<PaymentTab>('mpesa');
  const [enabledMethods, setEnabledMethods] = useState<{
    mpesa: boolean;
    emola: boolean;
    card: boolean;
    bank_transfer: boolean;
    vpay: boolean;
  }>({
    mpesa: true,
    emola: false,
    card: true,
    bank_transfer: true,
    vpay: true,
  });

  // M-Pesa / eMola State
  const [phone, setPhone] = useState(invoice?.customerPhone?.replace(/\D/g, '') || '');
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [stkSent, setStkSent] = useState(false);

  // Copied states
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Bank Transfer Proof
  const [uploadingProof, setUploadingProof] = useState(false);
  const [proofUploaded, setProofUploaded] = useState(false);

  useEffect(() => {
    setMounted(true);
    let active = true;
    fetch(apiEndpoint('/api/payments/methods'), { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.methods) {
          setEnabledMethods(data.methods);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const tabToKey: Record<PaymentTab, keyof typeof enabledMethods> = {
      mpesa: 'mpesa',
      emola: 'emola',
      bank: 'bank_transfer',
      vpay: 'vpay',
      card: 'card',
    };
    if (enabledMethods[tabToKey[activeTab]]) return;
    const order: PaymentTab[] = ['mpesa', 'vpay', 'card', 'bank', 'emola'];
    const fallback = order.find((t) => enabledMethods[tabToKey[t]]);
    if (fallback) {
      setActiveTab(fallback);
    }
  }, [enabledMethods, activeTab]);

  // Bloqueia scroll da página enquanto o modal está aberto
  useEffect(() => {
    if (!invoice) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [invoice, onClose]);

  useEffect(() => {
    setStkSent(false);
    setStatusMessage(null);
    setProofUploaded(false);
    setPhone(invoice?.customerPhone ? invoice.customerPhone.replace(/\D/g, '') : '');
  }, [invoice]);

  if (!invoice || !mounted) return null;

  const invoiceRef = invoice.invoiceNumber || invoice.id;
  const formattedAmount = (invoice.total || 0).toLocaleString('pt-MZ');
  const currency = invoice.currency || 'MT';
  const bimNib = '433372004293948';
  const checkoutCardHref = `/checkout?continuePayment=${encodeURIComponent(invoice.id)}&invoice=${encodeURIComponent(invoiceRef)}&amount=${invoice.total}`;

  const switchTab = (tab: PaymentTab) => {
    setActiveTab(tab);
    setStatusMessage(null);
    setStkSent(false);
  };

  const handleCopy = (text: string, fieldName: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(null), 2500);
  };

  const handleMpesaPay = async () => {
    setStatusMessage(null);
    const cleanPhone = phone.replace(/\D/g, '');

    if (!cleanPhone || cleanPhone.length < 9) {
      setStatusMessage({ type: 'error', text: 'Insere um número M-Pesa válido (9 dígitos, ex: 84XXXXXXX).' });
      return;
    }

    if (!cleanPhone.startsWith('84') && !cleanPhone.startsWith('85') && !cleanPhone.startsWith('25884') && !cleanPhone.startsWith('25885')) {
      setStatusMessage({ type: 'error', text: 'O número M-Pesa deve iniciar com 84 ou 85.' });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/payments/mpesa/c2b', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          msisdn: cleanPhone,
          amount: invoice.total,
          reference: invoiceRef,
          thirdPartyReference: invoiceRef,
          clientName: invoice.customerName,
          clientEmail: invoice.customerEmail,
          serviceName: invoice.serviceName || `Fatura ${invoiceRef}`
        })
      });

      const data = await res.json();
      if (res.ok && (data.success || data.status === 'success' || data.id || data.reference)) {
        setStkSent(true);
        setStatusMessage({
          type: 'success',
          text: `Pedido enviado para ${cleanPhone}! Desbloqueia o telemóvel e digita o PIN do M-Pesa.`
        });
        if (onPaymentSuccess) onPaymentSuccess();
      } else {
        setStatusMessage({
          type: 'error',
          text: data.error || data.message || 'Falha ao solicitar pagamento M-Pesa. Verifica o saldo ou tenta novamente.'
        });
      }
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Erro de comunicação com a rede M-Pesa. Tenta novamente ou usa transferência.'
      });
    } finally {
      setLoading(false);
    }
  };

  const handleEmolaPay = async () => {
    setStatusMessage(null);
    const cleanPhone = phone.replace(/\D/g, '');

    if (!cleanPhone || cleanPhone.length < 9) {
      setStatusMessage({ type: 'error', text: 'Insere um número eMola válido (9 dígitos, ex: 86XXXXXXX).' });
      return;
    }

    if (!cleanPhone.startsWith('86') && !cleanPhone.startsWith('87') && !cleanPhone.startsWith('25886') && !cleanPhone.startsWith('25887')) {
      setStatusMessage({ type: 'error', text: 'O número eMola deve iniciar com 86 ou 87.' });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/payments/emola/c2b', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          msisdn: cleanPhone,
          amount: invoice.total,
          reference: invoiceRef,
          thirdPartyReference: invoiceRef,
          clientName: invoice.customerName,
          clientEmail: invoice.customerEmail,
          serviceName: invoice.serviceName || `Fatura ${invoiceRef}`
        })
      });

      const data = await res.json();
      if (res.ok && (data.success || data.status === 'success' || data.id)) {
        setStkSent(true);
        setStatusMessage({
          type: 'success',
          text: `Pedido eMola enviado para ${cleanPhone}! Confirma no teu telemóvel com o PIN.`
        });
        if (onPaymentSuccess) onPaymentSuccess();
      } else {
        setStatusMessage({
          type: 'error',
          text: data.error || data.message || 'Falha ao solicitar pagamento eMola. Tenta novamente.'
        });
      }
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Erro de comunicação com a rede eMola. Tenta novamente.'
      });
    } finally {
      setLoading(false);
    }
  };

  const handleVpayPay = async () => {
    setStatusMessage(null);
    setLoading(true);
    try {
      const res = await fetch(apiEndpoint('/api/payments/vpay/checkout'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          continueOrderId: invoice.id,
          customer: {
            name: invoice.customerName || 'Cliente',
            email: invoice.customerEmail,
            ...(invoice.customerPhone ? { phone: invoice.customerPhone } : {}),
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.checkoutUrl) {
        setStatusMessage({
          type: 'error',
          text: data?.error || 'Não foi possível iniciar o checkout seguro VPay.',
        });
        setLoading(false);
        return;
      }
      window.location.href = data.checkoutUrl;
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Erro de comunicação ao iniciar pagamento via VPay. Tenta novamente.',
      });
      setLoading(false);
    }
  };

  const handleUploadProof = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingProof(true);
    setStatusMessage(null);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('reference', invoiceRef);
      formData.append('customerEmail', invoice.customerEmail);

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData
      });

      const data = await res.json();
      if (res.ok && (data.success || data.url)) {
        setProofUploaded(true);
        setStatusMessage({
          type: 'success',
          text: 'Comprovativo enviado! A equipa financeira irá validar a fatura em breve.'
        });
      } else {
        setStatusMessage({
          type: 'error',
          text: data.error || 'Falha no envio. Podes enviar diretamente pelo WhatsApp.'
        });
      }
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Erro ao carregar ficheiro. Envia pelo WhatsApp do suporte.'
      });
    } finally {
      setUploadingProof(false);
    }
  };

  const whatsappUrl = `https://wa.me/258847877405?text=${encodeURIComponent(
    `Olá WEHOSTHERE! Acabei de efetuar o pagamento da Fatura ${invoiceRef} no valor de ${formattedAmount} ${currency}. Segue o comprovativo para confirmação.`
  )}`;

  const cardThemeMap: Record<PaymentTab, {
    gradient: string;
    shadow: string;
    badge: string;
    primaryBtn: string;
    mainLine: string;
    subLabel: string;
  }> = {
    mpesa: {
      gradient: 'from-rose-600 via-red-600 to-red-700',
      shadow: 'shadow-[0_18px_36px_-10px_rgba(225,29,72,0.45)]',
      badge: 'M-PESA',
      primaryBtn: 'bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 shadow-red-600/25',
      mainLine: formatPhonePreview(phone),
      subLabel: 'Vodacom Push STK',
    },
    emola: {
      gradient: 'from-orange-500 via-orange-600 to-amber-600',
      shadow: 'shadow-[0_18px_36px_-10px_rgba(234,88,12,0.45)]',
      badge: 'eMOLA',
      primaryBtn: 'bg-gradient-to-r from-orange-500 to-amber-600 hover:from-orange-400 hover:to-amber-500 shadow-orange-500/25',
      mainLine: formatPhonePreview(phone),
      subLabel: 'Movitel Push STK',
    },
    bank: {
      gradient: 'from-slate-800 via-slate-900 to-blue-950',
      shadow: 'shadow-[0_18px_36px_-10px_rgba(15,23,42,0.45)]',
      badge: 'BIM BANK',
      primaryBtn: 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 shadow-emerald-600/25',
      mainLine: '4333  7200  4293  948',
      subLabel: 'Millennium BIM • NIB',
    },
    vpay: {
      gradient: 'from-blue-600 via-blue-500 to-sky-500',
      shadow: 'shadow-[0_18px_36px_-10px_rgba(37,99,235,0.45)]',
      badge: 'VPAY MZN',
      primaryBtn: 'bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 shadow-sky-500/25',
      mainLine: invoiceRef,
      subLabel: 'Checkout Seguro Moçambique',
    },
    card: {
      gradient: 'from-sky-500 via-blue-600 to-indigo-600',
      shadow: 'shadow-[0_18px_36px_-10px_rgba(37,99,235,0.45)]',
      badge: 'BANK CARD',
      primaryBtn: 'bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 shadow-blue-600/25',
      mainLine: '••••  ••••  ••••  ••••',
      subLabel: 'Visa / Mastercard Checkout',
    },
  };

  const theme = cardThemeMap[activeTab];

  const allTabs: { id: PaymentTab; key: keyof typeof enabledMethods; label: string; logoSrc?: string }[] = [
    { id: 'mpesa', key: 'mpesa', label: 'M-Pesa', logoSrc: '/pagamentos/Mpesa.jpg' },
    { id: 'emola', key: 'emola', label: 'eMola', logoSrc: '/pagamentos/Emola.png' },
    { id: 'bank', key: 'bank_transfer', label: 'BIM' },
    { id: 'vpay', key: 'vpay', label: 'VPay' },
    { id: 'card', key: 'card', label: 'Cartão', logoSrc: '/pagamentos/Cartao.jpg' },
  ];
  const tabs = allTabs.filter((t) => enabledMethods[t.key]);
  const tabsGridColsClass =
    tabs.length <= 1
      ? 'grid-cols-1'
      : tabs.length === 2
      ? 'grid-cols-2'
      : tabs.length === 3
      ? 'grid-cols-3'
      : tabs.length === 4
      ? 'grid-cols-4'
      : 'grid-cols-5';

  const modalContent = (
    <div
      className="fixed inset-0 z-[99999] bg-slate-950/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 overflow-y-auto select-none animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[440px] bg-white rounded-[28px] shadow-[0_25px_70px_-15px_rgba(15,23,42,0.45)] border border-slate-100 overflow-hidden flex flex-col animate-in zoom-in-95 duration-200 select-text my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Minimal Top Header */}
        <div className="px-6 pt-5 pb-2 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-sky-600 bg-sky-50 border border-sky-100 px-2 py-0.5 rounded-full">
                Pagar Fatura
              </span>
              <span className="font-mono text-[11px] font-semibold text-slate-400 truncate">
                {invoiceRef}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 transition flex items-center justify-center cursor-pointer shrink-0"
            title="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 pb-6 pt-2 space-y-4">
          {/* Interactive Elevated Payment Card Visual (Reference Hero) */}
          <div
            className={`relative rounded-2xl p-5 text-white bg-gradient-to-br ${theme.gradient} ${theme.shadow} transition-all duration-300 overflow-hidden`}
          >
            {/* Ambient specular sheen */}
            <div className="pointer-events-none absolute -top-12 -right-10 w-40 h-40 rounded-full bg-white/15 blur-xl" />
            <div className="pointer-events-none absolute -bottom-14 -left-8 w-36 h-36 rounded-full bg-black/15 blur-xl" />

            <div className="relative z-10 flex flex-col justify-between gap-4">
              {/* Row 1: Brand + Contactless */}
              <div className="flex items-center justify-between">
                {/* Gold EMV Chip SVG */}
                <div className="w-10 h-7 rounded-md bg-gradient-to-br from-amber-200 via-yellow-400 to-amber-500 border border-amber-200/60 shadow-inner flex items-center justify-center overflow-hidden">
                  <div className="w-full h-full grid grid-cols-3 grid-rows-3 opacity-45">
                    <span className="border-r border-b border-amber-900/60" />
                    <span className="border-r border-b border-amber-900/60" />
                    <span className="border-b border-amber-900/60" />
                    <span className="border-r border-b border-amber-900/60" />
                    <span className="border-r border-b border-amber-900/60" />
                    <span className="border-b border-amber-900/60" />
                    <span className="border-r border-amber-900/60" />
                    <span className="border-r border-amber-900/60" />
                    <span />
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Wifi className="w-4 h-4 text-white/80 rotate-90" />
                  {activeTab === 'mpesa' && (
                    <div className="h-7 px-1.5 rounded-lg bg-white/95 shadow-sm flex items-center gap-1.5">
                      <Image src="/pagamentos/Mpesa.jpg" alt="M-Pesa" width={20} height={20} className="w-5 h-5 rounded object-cover" />
                      <span className="text-[10px] font-black text-red-600 tracking-wider pr-0.5">M-PESA</span>
                    </div>
                  )}
                  {activeTab === 'emola' && (
                    <div className="h-7 px-1.5 rounded-lg bg-white/95 shadow-sm flex items-center gap-1.5">
                      <Image src="/pagamentos/Emola.png" alt="eMola" width={20} height={20} className="w-5 h-5 rounded object-cover" />
                      <span className="text-[10px] font-black text-orange-600 tracking-wider pr-0.5">eMOLA</span>
                    </div>
                  )}
                  {activeTab === 'card' && (
                    <div className="h-7 px-1 rounded-lg bg-white shadow-sm flex items-center justify-center overflow-hidden">
                      <Image src="/pagamentos/Cartao.jpg" alt="Cartão Bancário" width={36} height={22} className="h-5 w-auto object-contain" />
                    </div>
                  )}
                  {(activeTab === 'bank' || activeTab === 'vpay') && (
                    <span className="text-xs font-black tracking-widest uppercase drop-shadow-xs flex items-center gap-1.5">
                      {activeTab === 'bank' ? <Landmark className="w-4 h-4 text-emerald-300" /> : <ShieldCheck className="w-4 h-4 text-white" />}
                      {theme.badge}
                    </span>
                  )}
                </div>
              </div>

              {/* Row 2: Live Formatted Identifier / Card Number */}
              <div className="py-1">
                <p className="text-[10px] uppercase tracking-widest text-white/70 mb-0.5">
                  {theme.subLabel}
                </p>
                <p className="font-mono text-base sm:text-lg font-bold tracking-[0.12em] text-white drop-shadow-xs truncate">
                  {theme.mainLine}
                </p>
              </div>

              {/* Row 3: Holder + Due + Total */}
              <div className="flex items-end justify-between gap-3 pt-1 border-t border-white/15">
                <div className="min-w-0">
                  <span className="block text-[9px] uppercase tracking-widest text-white/65">
                    Titular • {invoice.serviceName || 'Hospedagem Web'}
                  </span>
                  <span className="block text-xs font-bold tracking-wider uppercase truncate">
                    {invoice.customerName || 'CLIENTE WEHOSTHERE'}
                  </span>
                </div>
                <div className="flex items-end gap-3 shrink-0 text-right">
                  <div>
                    <span className="block text-[9px] uppercase tracking-widest text-white/65">Venc.</span>
                    <span className="font-mono text-xs font-bold">{formatDueBadge(invoice.dueDate)}</span>
                  </div>
                  <div>
                    <span className="block text-[9px] uppercase tracking-widest text-white/65">Total</span>
                    <span className="text-base sm:text-lg font-black leading-none tabular-nums">
                      {formattedAmount} <span className="text-xs font-bold">{currency}</span>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Sleek Single-Row Method Switcher */}
          <div className={`grid ${tabsGridColsClass} gap-1 bg-slate-100 p-1 rounded-2xl`}>
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => switchTab(tab.id)}
                  className={`py-1.5 px-1 rounded-xl text-[10px] sm:text-[11px] font-bold transition-all flex flex-col items-center justify-center gap-1 cursor-pointer ${
                    isActive
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800 opacity-85 hover:opacity-100'
                  }`}
                >
                  {tab.logoSrc ? (
                    <span className="w-6 h-5 rounded-md overflow-hidden bg-white border border-slate-200/80 flex items-center justify-center shrink-0">
                      <Image
                        src={tab.logoSrc}
                        alt={tab.label}
                        width={24}
                        height={20}
                        className="w-full h-full object-cover"
                      />
                    </span>
                  ) : tab.id === 'bank' ? (
                    <span className="w-6 h-5 rounded-md bg-slate-900 text-emerald-400 flex items-center justify-center shrink-0">
                      <Landmark className="w-3.5 h-3.5" />
                    </span>
                  ) : (
                    <span className="w-6 h-5 rounded-md bg-sky-600 text-white flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-3.5 h-3.5" />
                    </span>
                  )}
                  <span className="truncate leading-none">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Status Message Alert */}
          {statusMessage && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 animate-in fade-in ${
                statusMessage.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : statusMessage.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-sky-50 border-sky-200 text-sky-800'
              }`}
            >
              {statusMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              )}
              <div className="flex-1 leading-relaxed font-medium">{statusMessage.text}</div>
            </div>
          )}

          {/* Method Form Area (Clean Reference-Style Inputs) */}
          {(activeTab === 'mpesa' || activeTab === 'emola') && (
            <div className="space-y-3">
              {/* Primary Phone Input */}
              <div className="relative flex items-center bg-white border border-slate-200 rounded-xl focus-within:border-sky-500 focus-within:ring-2 focus-within:ring-sky-500/20 transition">
                <span className="pl-3.5 pr-2 text-xs font-bold text-slate-400 select-none border-r border-slate-100 py-3">
                  +258
                </span>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder={activeTab === 'mpesa' ? '84 123 4567' : '86 123 4567'}
                  disabled={loading || stkSent}
                  className="w-full px-3 py-2.5 text-sm font-semibold text-slate-900 placeholder:text-slate-400 bg-transparent focus:outline-none"
                />
                <div className="mr-2 flex items-center gap-1.5 shrink-0">
                  <Image
                    src={activeTab === 'mpesa' ? '/pagamentos/Mpesa.jpg' : '/pagamentos/Emola.png'}
                    alt={activeTab === 'mpesa' ? 'M-Pesa' : 'eMola'}
                    width={22}
                    height={22}
                    className="w-5 h-5 rounded-md object-cover shadow-2xs"
                  />
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-black tracking-wide uppercase ${
                      activeTab === 'mpesa'
                        ? 'bg-red-50 text-red-600 border border-red-100'
                        : 'bg-orange-50 text-orange-600 border border-orange-100'
                    }`}
                  >
                    {activeTab === 'mpesa' ? '84 / 85' : '86 / 87'}
                  </span>
                </div>
              </div>

              {/* Crisp 3-Field Read-Only Row (Inspired by MM / YY / CVV grid) */}
              <div className="grid grid-cols-3 gap-2">
                <div className="bg-slate-50/70 border border-slate-200 rounded-xl px-3 py-2 min-w-0">
                  <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                    Fatura
                  </span>
                  <span className="block font-mono text-[11px] font-bold text-slate-700 truncate">
                    {invoiceRef}
                  </span>
                </div>
                <div className="bg-slate-50/70 border border-slate-200 rounded-xl px-3 py-2 min-w-0">
                  <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                    Titular
                  </span>
                  <span className="block text-[11px] font-bold text-slate-700 truncate">
                    {invoice.customerName?.split(' ')[0] || 'Cliente'}
                  </span>
                </div>
                <div className="bg-slate-50/70 border border-slate-200 rounded-xl px-3 py-2 min-w-0">
                  <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                    Montante
                  </span>
                  <span className="block text-[11px] font-black text-slate-900 truncate">
                    {formattedAmount} {currency}
                  </span>
                </div>
              </div>

              {stkSent ? (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-center space-y-1.5">
                  <Smartphone className="w-6 h-6 text-emerald-600 mx-auto animate-bounce" />
                  <p className="text-xs font-bold text-emerald-900">
                    Confirma com o teu PIN {activeTab === 'mpesa' ? 'M-Pesa' : 'eMola'} no telemóvel!
                  </p>
                  <button
                    type="button"
                    onClick={() => setStkSent(false)}
                    className="text-[11px] font-bold text-emerald-700 underline cursor-pointer"
                  >
                    Alterar número ou reenviar pedido
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={activeTab === 'mpesa' ? handleMpesaPay : handleEmolaPay}
                    disabled={loading}
                    className={`flex-1 py-3 px-4 rounded-xl text-white font-bold text-xs sm:text-sm shadow-md transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 ${theme.primaryBtn}`}
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>A enviar...</span>
                      </>
                    ) : (
                      <>
                        <span>Pagar Agora ({formattedAmount} MT)</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-3 rounded-xl border border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50 text-slate-600 font-bold text-xs sm:text-sm transition cursor-pointer shrink-0"
                  >
                    Cancelar
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB: TRANSFERÊNCIA BANCÁRIA / BIM */}
          {activeTab === 'bank' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="px-3 py-2.5 bg-white border border-slate-200 rounded-xl flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[9px] text-slate-400 uppercase font-bold block">
                      Millennium BIM • NIB
                    </span>
                    <span className="font-mono text-xs font-bold text-slate-900 select-all">
                      {bimNib}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(bimNib, 'nib')}
                    className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer shrink-0"
                    title="Copiar NIB"
                  >
                    {copiedField === 'nib' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>

                <div className="px-3 py-2.5 bg-white border border-slate-200 rounded-xl flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[9px] text-slate-400 uppercase font-bold block">
                      Referência
                    </span>
                    <span className="font-mono text-xs font-bold text-emerald-700 select-all truncate block">
                      {invoiceRef}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(invoiceRef, 'ref')}
                    className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer shrink-0"
                    title="Copiar Referência"
                  >
                    {copiedField === 'ref' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <label className="w-full py-2.5 px-3 rounded-xl bg-slate-50 hover:bg-slate-100 border border-dashed border-slate-300 text-slate-700 font-semibold text-xs transition flex items-center justify-center gap-2 cursor-pointer">
                {uploadingProof ? (
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                ) : proofUploaded ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Upload className="w-4 h-4 text-slate-500" />
                )}
                <span>{proofUploaded ? 'Comprovativo Enviado com Sucesso' : 'Anexar Comprovativo (PDF ou Imagem)'}</span>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={handleUploadProof}
                  disabled={uploadingProof}
                  className="hidden"
                />
              </label>

              <div className="flex items-center gap-2.5 pt-1">
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`flex-1 py-3 px-4 rounded-xl text-white font-bold text-xs sm:text-sm shadow-md transition flex items-center justify-center gap-2 ${theme.primaryBtn}`}
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Enviar no WhatsApp</span>
                </a>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-3 rounded-xl border border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50 text-slate-600 font-bold text-xs sm:text-sm transition cursor-pointer shrink-0"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {/* TAB: VPAY MOÇAMBIQUE */}
          {activeTab === 'vpay' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-white border border-slate-200 rounded-xl px-3 py-2.5">
                  <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                    Gateway Oficial
                  </span>
                  <span className="block text-xs font-bold text-slate-800">
                    VPay Moçambique
                  </span>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl px-3 py-2.5">
                  <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                    Total a Pagar
                  </span>
                  <span className="block text-xs font-black text-blue-600">
                    {formattedAmount} MZN
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Serás redirecionado para o ambiente seguro da VPay para concluir a fatura <strong>{invoiceRef}</strong> com validação automática no servidor.
              </p>
              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleVpayPay}
                  disabled={loading}
                  className={`flex-1 py-3 px-4 rounded-xl text-white font-bold text-xs sm:text-sm shadow-md transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 ${theme.primaryBtn}`}
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>A abrir VPay...</span>
                    </>
                  ) : (
                    <>
                      <span>Pagar com VPay</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-3 rounded-xl border border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50 text-slate-600 font-bold text-xs sm:text-sm transition cursor-pointer shrink-0"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {/* TAB: CARTÃO / CHECKOUT */}
          {activeTab === 'card' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-white border border-slate-200 rounded-xl px-3 py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                      Cartões Aceites
                    </span>
                    <span className="block text-xs font-bold text-slate-800">
                      Visa / Mastercard
                    </span>
                  </div>
                  <Image
                    src="/pagamentos/Cartao.jpg"
                    alt="Visa / Cartão"
                    width={40}
                    height={26}
                    className="h-6 w-auto rounded object-contain shrink-0"
                  />
                </div>
                <div className="bg-white border border-slate-200 rounded-xl px-3 py-2.5">
                  <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                    Total
                  </span>
                  <span className="block text-xs font-black text-slate-900">
                    {formattedAmount} {currency}
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Prossegue para o checkout encriptado da WEHOSTHERE para concluir a fatura <strong>{invoiceRef}</strong> com cartão bancário.
              </p>
              <div className="flex items-center gap-2.5 pt-1">
                <a
                  href={checkoutCardHref}
                  className={`flex-1 py-3 px-4 rounded-xl text-white font-bold text-xs sm:text-sm shadow-md transition flex items-center justify-center gap-2 ${theme.primaryBtn}`}
                >
                  <span>Pagar com Cartão</span>
                  <ExternalLink className="w-4 h-4" />
                </a>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-3 rounded-xl border border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50 text-slate-600 font-bold text-xs sm:text-sm transition cursor-pointer shrink-0"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {/* Clean SSL Footer */}
          <div className="flex items-center justify-center gap-1.5 pt-1 text-[11px] text-slate-400">
            <Lock className="w-3 h-3 text-emerald-500" />
            <span>Pagamento 100% Seguro SSL • WEHOSTHERE</span>
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
