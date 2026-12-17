'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import {
  ShoppingBag,
  Package,
  Radio,
  Plus,
  Pencil,
  Trash2,
  Star,
  RefreshCw,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Truck,
  X,
  ExternalLink,
  MapPin,
  Phone,
  Mail,
  Loader2,
  DollarSign,
} from 'lucide-react';
import Toast from '@/components/Toast';
import { auth } from '@/lib/auth';

interface StoreProduct {
  id: string;
  name: string;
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

interface StoreOrder {
  id: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  serviceName: string;
  amount: number;
  currency: string;
  status: 'pending' | 'in_progress' | 'completed' | 'cancelled' | 'suspended';
  paymentMethod: string;
  reference?: string;
  vpayOrderId?: string;
  paidAt?: string;
  createdAt: string;
  metadata?: {
    type?: string;
    fulfillmentStatus?: 'awaiting_payment' | 'ready_to_ship' | 'shipped' | 'delivered' | 'cancelled';
    stockDeducted?: boolean;
    items?: Array<{
      productId: string;
      name: string;
      quantity: number;
      unitPriceMzn: number;
      subtotalMzn: number;
    }>;
    shipping?: {
      city?: string;
      address?: string;
      notes?: string;
      mapsUrl?: string;
    };
  };
}

interface OrderSummary {
  totalOrders: number;
  paidCount: number;
  pendingCount: number;
  totalRevenueMzn: number;
}

const EMPTY_FORM = {
  id: '',
  name: '',
  category: 'Redes & Conectividade',
  description: '',
  priceMzn: '',
  compareAtPriceMzn: '',
  stock: '10',
  deliveryEstimate: 'Envio imediato • Entrega 24h–48h',
  specsText: '',
  isFeatured: false,
  logisticsReady: true,
};

export default function AdminLojaPage() {
  const router = useRouter();
  const { data: session, status } = useSession();
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [activeTab, setActiveTab] = useState<'orders' | 'products' | 'live'>('orders');

  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [liveConfig, setLiveConfig] = useState<LiveConfig | null>(null);
  const [orders, setOrders] = useState<StoreOrder[]>([]);
  const [summary, setSummary] = useState<OrderSummary>({
    totalOrders: 0,
    paidCount: 0,
    pendingCount: 0,
    totalRevenueMzn: 0,
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(
    null
  );

  // Modal Criar / Editar Produto
  const [showProductModal, setShowProductModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [prodForm, setProdForm] = useState(EMPTY_FORM);

  // Live form
  const [liveForm, setLiveForm] = useState({
    isLive: true,
    title: '',
    subtitle: '',
    streamUrl: '',
    logisticsStatusText: '',
  });

  useEffect(() => {
    if (status === 'loading') return;
    const sUser = session?.user as any;
    const lUser = auth.getCurrentUser();
    const role = sUser?.role || lUser?.role || '';
    if (role === 'admin' || role === 'super_admin') {
      setAuthorized(true);
    } else {
      setAuthorized(false);
    }
  }, [session, status]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [prodRes, ordRes] = await Promise.all([
        fetch('/api/loja/products', { cache: 'no-store' }),
        fetch('/api/loja/orders', { cache: 'no-store' }),
      ]);
      const prodData = await prodRes.json();
      const ordData = await ordRes.json();

      if (prodData.success) {
        setProducts(prodData.products || []);
        setLiveConfig(prodData.liveConfig || null);
        if (prodData.liveConfig) {
          setLiveForm({
            isLive: Boolean(prodData.liveConfig.isLive),
            title: prodData.liveConfig.title || '',
            subtitle: prodData.liveConfig.subtitle || '',
            streamUrl: prodData.liveConfig.streamUrl || '',
            logisticsStatusText: prodData.liveConfig.logisticsStatusText || '',
          });
        }
      }

      if (ordData.success) {
        setOrders(ordData.orders || []);
        if (ordData.summary) setSummary(ordData.summary);
      }
    } catch (err) {
      console.error('Erro ao carregar painel da loja:', err);
      setToast({ type: 'error', message: 'Erro ao carregar dados da loja.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authorized) {
      loadAll();
    }
  }, [authorized, loadAll]);

  const openCreateProduct = () => {
    setEditingId(null);
    setProdForm(EMPTY_FORM);
    setShowProductModal(true);
  };

  const openEditProduct = (p: StoreProduct) => {
    setEditingId(p.id);
    setProdForm({
      id: p.id,
      name: p.name,
      category: p.category,
      description: p.description,
      priceMzn: String(p.priceMzn),
      compareAtPriceMzn: p.compareAtPriceMzn ? String(p.compareAtPriceMzn) : '',
      stock: String(p.stock),
      deliveryEstimate: p.deliveryEstimate || 'Envio imediato • Entrega 24h–48h',
      specsText: (p.specs || []).join('\n'),
      isFeatured: p.isFeatured,
      logisticsReady: p.logisticsReady,
    });
    setShowProductModal(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const specs = prodForm.specsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      const payload = {
        ...(editingId ? { id: editingId } : {}),
        name: prodForm.name.trim(),
        category: prodForm.category.trim(),
        description: prodForm.description.trim(),
        priceMzn: Number(prodForm.priceMzn),
        compareAtPriceMzn: prodForm.compareAtPriceMzn ? Number(prodForm.compareAtPriceMzn) : undefined,
        stock: Number(prodForm.stock),
        deliveryEstimate: prodForm.deliveryEstimate.trim(),
        specs,
        isFeatured: prodForm.isFeatured,
        logisticsReady: prodForm.logisticsReady,
      };

      const res = await fetch('/api/loja/products', {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Erro ao guardar produto.');
      }

      setShowProductModal(false);
      await loadAll();
      setToast({
        type: 'success',
        message: editingId ? 'Produto atualizado com sucesso!' : 'Produto criado com sucesso!',
      });
    } catch (err: any) {
      setToast({ type: 'error', message: err?.message || 'Erro ao guardar produto.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProduct = async (p: StoreProduct) => {
    if (!confirm(`Eliminar o produto "${p.name}" permanentemente?`)) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/loja/products?id=${encodeURIComponent(p.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Erro ao eliminar produto.');
      }
      await loadAll();
      setToast({ type: 'info', message: 'Produto eliminado da Loja.' });
    } catch (err: any) {
      setToast({ type: 'error', message: err?.message || 'Erro ao eliminar produto.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSetFeatured = async (productId: string) => {
    setSaving(true);
    try {
      const res = await fetch('/api/loja/products', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ featuredProductId: productId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Erro ao destacar produto.');
      await loadAll();
      setToast({ type: 'success', message: 'Produto em destaque atualizado na Live!' });
    } catch (err: any) {
      setToast({ type: 'error', message: err?.message || 'Erro ao atualizar destaque.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveLive = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/loja/products', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(liveForm),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Erro ao guardar Live.');
      await loadAll();
      setToast({ type: 'success', message: 'Configuração da Live atualizada!' });
    } catch (err: any) {
      setToast({ type: 'error', message: err?.message || 'Erro ao guardar Live.' });
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateOrder = async (
    orderId: string,
    updates: { status?: string; fulfillmentStatus?: string }
  ) => {
    setSaving(true);
    try {
      const res = await fetch('/api/loja/orders', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, ...updates }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Erro ao atualizar encomenda.');
      await loadAll();
      setToast({ type: 'success', message: `Encomenda ${orderId} atualizada.` });
    } catch (err: any) {
      setToast({ type: 'error', message: err?.message || 'Erro ao atualizar encomenda.' });
    } finally {
      setSaving(false);
    }
  };

  if (authorized === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Loader2 className="w-6 h-6 animate-spin text-primary-600" />
      </div>
    );
  }

  if (authorized === false) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 p-6 text-center space-y-4">
        <p className="text-base font-bold text-gray-900">Acesso restrito a administradores.</p>
        <button
          type="button"
          onClick={() => router.push('/login')}
          className="px-4 py-2 rounded-xl bg-neutral-900 text-white text-sm font-bold cursor-pointer"
        >
          Iniciar Sessão
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}

      <header className="bg-white border-b border-gray-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 hover:text-gray-900 bg-gray-100 px-3 py-1.5 rounded-lg"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Admin</span>
            </Link>
            <h1 className="text-lg sm:text-xl font-black flex items-center gap-2">
              <ShoppingBag className="w-5 h-5 text-primary-600" />
              <span>Gestão da Loja & Encomendas</span>
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/loja"
              target="_blank"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs font-bold hover:bg-gray-50"
            >
              <span>Ver Loja Pública</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
            <button
              type="button"
              onClick={loadAll}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-neutral-900 text-white text-xs font-bold hover:opacity-90 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* KPIs de Pagamentos da Loja */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl border border-gray-200 p-4">
            <p className="text-xs font-semibold text-gray-500 flex items-center gap-1.5">
              <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
              Faturado (Pago)
            </p>
            <p className="text-2xl font-black mt-1 text-emerald-700">
              {summary.totalRevenueMzn.toLocaleString('pt-MZ')} MZN
            </p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-200 p-4">
            <p className="text-xs font-semibold text-gray-500 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              Encomendas Pagas
            </p>
            <p className="text-2xl font-black mt-1">{summary.paidCount}</p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-200 p-4">
            <p className="text-xs font-semibold text-gray-500 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-500" />
              Pagamentos Pendentes
            </p>
            <p className="text-2xl font-black mt-1 text-amber-600">{summary.pendingCount}</p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-200 p-4">
            <p className="text-xs font-semibold text-gray-500 flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5 text-primary-600" />
              Produtos Ativos
            </p>
            <p className="text-2xl font-black mt-1">{products.length}</p>
          </div>
        </section>

        {/* Tabs */}
        <div className="flex items-center gap-2 border-b border-gray-200 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              activeTab === 'orders'
                ? 'bg-neutral-900 text-white'
                : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-100'
            }`}
          >
            Encomendas & Pagamentos ({orders.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('products')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              activeTab === 'products'
                ? 'bg-neutral-900 text-white'
                : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-100'
            }`}
          >
            Produtos - CRUD ({products.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('live')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              activeTab === 'live'
                ? 'bg-neutral-900 text-white'
                : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-100'
            }`}
          >
            Live Commerce & Logística
          </button>
        </div>

        {/* TAB 1: ENCOMENDAS & PAGAMENTOS */}
        {activeTab === 'orders' && (
          <section className="space-y-4">
            {loading ? (
              <div className="py-12 text-center text-sm text-gray-500">A carregar encomendas...</div>
            ) : orders.length === 0 ? (
              <div className="bg-white rounded-2xl border border-gray-200 p-10 text-center text-sm text-gray-500">
                Ainda não existem encomendas na Loja. Assim que um cliente encomendar em{' '}
                <strong>/loja</strong>, o pedido e o estado do pagamento VPay aparecem aqui (e
                também na secção geral <strong>Pedidos &amp; Serviços</strong> do Admin).
              </div>
            ) : (
              orders.map((order) => {
                const shipping = order.metadata?.shipping;
                const items = order.metadata?.items || [];
                const fulfillment = order.metadata?.fulfillmentStatus || 'awaiting_payment';

                return (
                  <div
                    key={order.id}
                    className="bg-white rounded-2xl border border-gray-200 p-5 shadow-xs space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-bold bg-gray-100 px-2.5 py-1 rounded-lg">
                            {order.id}
                          </span>
                          <span
                            className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                              order.status === 'completed'
                                ? 'bg-emerald-100 text-emerald-800'
                                : order.status === 'cancelled'
                                ? 'bg-red-100 text-red-700'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {order.status === 'completed'
                              ? 'Pago (VPay)'
                              : order.status === 'cancelled'
                              ? 'Cancelado'
                              : 'Pagamento Pendente'}
                          </span>
                          {order.reference && (
                            <span className="text-[11px] text-gray-500 font-mono">
                              Ref: {order.reference}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-gray-500 mt-1">
                          Criado em {new Date(order.createdAt).toLocaleString('pt-MZ')}
                        </p>
                      </div>

                      <div className="text-right">
                        <p className="text-xl font-black text-gray-900">
                          {Number(order.amount || 0).toLocaleString('pt-MZ')} MZN
                        </p>
                        <p className="text-[11px] text-gray-500 uppercase">{order.paymentMethod}</p>
                      </div>
                    </div>

                    <div className="grid md:grid-cols-2 gap-4 pt-3 border-t border-gray-100 text-xs">
                      <div className="space-y-1">
                        <p className="font-bold text-gray-700 uppercase tracking-wider text-[11px]">
                          Dados do Cliente & Entrega
                        </p>
                        <p className="font-semibold text-sm text-gray-900">{order.clientName}</p>
                        <p className="text-gray-600 flex items-center gap-1.5">
                          <Mail className="w-3.5 h-3.5" /> {order.clientEmail}
                        </p>
                        <p className="text-gray-600 flex items-center gap-1.5">
                          <Phone className="w-3.5 h-3.5" /> {order.clientPhone || 'Não informado'}
                        </p>
                        {shipping && (
                          <div className="space-y-1 pt-1">
                            <p className="text-gray-700 flex items-start gap-1.5">
                              <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0 text-primary-600" />
                              <span>
                                <strong>{shipping.city}</strong> - {shipping.address}
                                {shipping.notes ? ` (${shipping.notes})` : ''}
                              </span>
                            </p>
                            {shipping.mapsUrl && (
                              <a
                                href={shipping.mapsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-primary-600 hover:underline ml-5"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>Abrir localização GPS no Google Maps</span>
                              </a>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="space-y-2">
                        <p className="font-bold text-gray-700 uppercase tracking-wider text-[11px]">
                          Produtos Encomendados
                        </p>
                        {items.length > 0 ? (
                          <ul className="space-y-1">
                            {items.map((it, idx) => (
                              <li key={idx} className="flex justify-between text-gray-700">
                                <span>
                                  {it.quantity}× {it.name}
                                </span>
                                <span className="font-semibold">
                                  {Number(it.subtotalMzn).toLocaleString('pt-MZ')} MZN
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-gray-600">{order.serviceName}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-gray-100">
                      <div className="flex items-center gap-2 text-xs">
                        <Truck className="w-4 h-4 text-primary-600" />
                        <span className="font-semibold text-gray-600">Logística:</span>
                        <select
                          value={fulfillment}
                          disabled={saving}
                          onChange={(e) =>
                            handleUpdateOrder(order.id, { fulfillmentStatus: e.target.value })
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold"
                        >
                          <option value="awaiting_payment">Aguardando Pagamento</option>
                          <option value="ready_to_ship">Pronto para Envio</option>
                          <option value="shipped">Enviado</option>
                          <option value="delivered">Entregue</option>
                          <option value="cancelled">Cancelado</option>
                        </select>
                      </div>

                      <div className="flex items-center gap-2">
                        {order.clientPhone && (
                          <a
                            href={`https://wa.me/${(() => {
                              const d = order.clientPhone.replace(/\D/g, '');
                              return d.startsWith('258') ? d : `258${d}`;
                            })()}?text=${encodeURIComponent(
                              `Olá ${order.clientName}! Recebemos a sua encomenda ${order.id} (${Number(order.amount || 0).toLocaleString('pt-MZ')} MZN) na Loja WEHOSTHERE. Como podemos ajudar com a entrega?`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 text-xs font-bold"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            <span>WhatsApp Cliente</span>
                          </a>
                        )}
                        {order.status !== 'completed' && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleUpdateOrder(order.id, { status: 'completed' })}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                          >
                            Marcar como Pago
                          </button>
                        )}
                        {order.status !== 'cancelled' && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() =>
                              handleUpdateOrder(order.id, {
                                status: 'cancelled',
                                fulfillmentStatus: 'cancelled',
                              })
                            }
                            className="px-3 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs font-bold cursor-pointer"
                          >
                            Cancelar
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </section>
        )}

        {/* TAB 2: PRODUTOS (CRUD COMPLETO) */}
        {activeTab === 'products' && (
          <section className="space-y-4">
            <div className="flex justify-between items-center">
              <p className="text-sm text-gray-600">
                Adicione, edite, destaque na Live ou elimine equipamentos da Loja.
              </p>
              <button
                type="button"
                onClick={openCreateProduct}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Novo Produto</span>
              </button>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {products.map((p) => (
                <div
                  key={p.id}
                  className={`bg-white rounded-2xl border p-5 flex flex-col justify-between gap-4 ${
                    p.isFeatured ? 'border-amber-400 ring-1 ring-amber-300' : 'border-gray-200'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase text-primary-600">
                        {p.category}
                      </span>
                      {p.isFeatured && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold">
                          <Star className="w-3 h-3 fill-current" /> Destaque Live
                        </span>
                      )}
                    </div>
                    <h3 className="font-bold text-base">{p.name}</h3>
                    <p className="text-xs text-gray-600 line-clamp-3">{p.description}</p>
                    <div className="flex items-baseline justify-between pt-2">
                      <span className="text-lg font-black">
                        {p.priceMzn.toLocaleString('pt-MZ')} MZN
                      </span>
                      <span className="text-xs font-semibold text-gray-500">
                        Stock: {p.stock} un.
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-3 border-t border-gray-100">
                    <button
                      type="button"
                      onClick={() => openEditProduct(p)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-gray-300 text-xs font-bold hover:bg-gray-50 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Editar</span>
                    </button>

                    {!p.isFeatured && (
                      <button
                        type="button"
                        onClick={() => handleSetFeatured(p.id)}
                        disabled={saving}
                        title="Destacar na Live"
                        className="p-2 rounded-xl border border-amber-300 text-amber-600 hover:bg-amber-50 cursor-pointer"
                      >
                        <Star className="w-4 h-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDeleteProduct(p)}
                      disabled={saving}
                      title="Eliminar produto"
                      className="p-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* TAB 3: LIVE COMMERCE */}
        {activeTab === 'live' && (
          <section className="bg-white rounded-2xl border border-gray-200 p-6 max-w-2xl">
            <form onSubmit={handleSaveLive} className="space-y-4">
              <div className="flex items-center gap-2">
                <Radio className="w-5 h-5 text-red-600" />
                <h2 className="text-base font-black">Configuração da Live & Logística</h2>
              </div>

              <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={liveForm.isLive}
                  onChange={(e) => setLiveForm({ ...liveForm, isLive: e.target.checked })}
                />
                <span>Ativar selo &ldquo;AO VIVO&rdquo; na página /loja</span>
              </label>

              <div>
                <label className="block text-xs font-bold mb-1">Título da Live</label>
                <input
                  type="text"
                  value={liveForm.title}
                  onChange={(e) => setLiveForm({ ...liveForm, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">Subtítulo / Descrição</label>
                <textarea
                  rows={2}
                  value={liveForm.subtitle}
                  onChange={(e) => setLiveForm({ ...liveForm, subtitle: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">
                  URL da Transmissão (YouTube Live / Embed - opcional)
                </label>
                <input
                  type="url"
                  value={liveForm.streamUrl}
                  onChange={(e) => setLiveForm({ ...liveForm, streamUrl: e.target.value })}
                  placeholder="https://www.youtube.com/watch?v=..."
                  className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">Texto de Logística</label>
                <input
                  type="text"
                  value={liveForm.logisticsStatusText}
                  onChange={(e) =>
                    setLiveForm({ ...liveForm, logisticsStatusText: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-xl bg-neutral-900 text-white text-xs font-bold hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'A guardar...' : 'Guardar Configurações da Live'}
              </button>
            </form>
          </section>
        )}
      </main>

      {/* Modal Criar / Editar Produto */}
      {showProductModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between">
              <h2 className="text-base font-black">
                {editingId ? 'Editar Produto' : 'Novo Produto na Loja'}
              </h2>
              <button
                type="button"
                onClick={() => setShowProductModal(false)}
                className="text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold mb-1">Nome do Produto *</label>
                <input
                  type="text"
                  required
                  value={prodForm.name}
                  onChange={(e) => setProdForm({ ...prodForm, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Categoria *</label>
                  <input
                    type="text"
                    required
                    value={prodForm.category}
                    onChange={(e) => setProdForm({ ...prodForm, category: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Stock *</label>
                  <input
                    type="number"
                    required
                    min="0"
                    value={prodForm.stock}
                    onChange={(e) => setProdForm({ ...prodForm, stock: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Preço (MZN) *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={prodForm.priceMzn}
                    onChange={(e) => setProdForm({ ...prodForm, priceMzn: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Preço Anterior (opcional)</label>
                  <input
                    type="number"
                    min="0"
                    value={prodForm.compareAtPriceMzn}
                    onChange={(e) =>
                      setProdForm({ ...prodForm, compareAtPriceMzn: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">Descrição *</label>
                <textarea
                  required
                  rows={3}
                  value={prodForm.description}
                  onChange={(e) => setProdForm({ ...prodForm, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">Estimativa de Entrega</label>
                <input
                  type="text"
                  value={prodForm.deliveryEstimate}
                  onChange={(e) => setProdForm({ ...prodForm, deliveryEstimate: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">
                  Especificações (1 por linha)
                </label>
                <textarea
                  rows={3}
                  value={prodForm.specsText}
                  onChange={(e) => setProdForm({ ...prodForm, specsText: e.target.value })}
                  placeholder="Comprimento: 10 metros&#10;Categoria: Cat6 Gigabit"
                  className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm"
                />
              </div>

              <div className="flex flex-wrap gap-4 pt-1">
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prodForm.logisticsReady}
                    onChange={(e) =>
                      setProdForm({ ...prodForm, logisticsReady: e.target.checked })
                    }
                  />
                  <span>Logística Pronta</span>
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prodForm.isFeatured}
                    onChange={(e) => setProdForm({ ...prodForm, isFeatured: e.target.checked })}
                  />
                  <span>Destacar na Live</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setShowProductModal(false)}
                  className="px-4 py-2 rounded-xl border border-gray-300 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'A guardar...' : editingId ? 'Guardar Alterações' : 'Criar Produto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
