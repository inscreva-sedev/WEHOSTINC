'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  MessageCircle,
  RefreshCw,
  Send,
  Settings,
  Sparkles,
  UserCheck,
  AlertTriangle,
  QrCode,
  Paperclip,
  Mic,
  Square,
  Download,
  Image as ImageIcon,
  ExternalLink,
  Search,
  Trash2,
  RotateCcw,
  Check,
  CheckCheck,
  FileText,
  Maximize2,
  Minimize2,
} from 'lucide-react';

function getInitials(name: string, phone: string): string {
  const clean = (name || '').trim();
  if (!clean || clean === 'Cliente WhatsApp' || /^\+?\d+$/.test(clean)) {
    return phone ? phone.slice(-2) : 'WA';
  }
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function formatWaTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  if (sameDay) {
    return d.toLocaleTimeString('pt-MZ', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('pt-MZ', { day: '2-digit', month: '2-digit' });
}

function formatWaClock(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('pt-MZ', { hour: '2-digit', minute: '2-digit' });
}

function getWaDateKey(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatWaDateLabel(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yesterdayKey = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
  const key = getWaDateKey(iso);
  if (key === todayKey) return 'Hoje';
  if (key === yesterdayKey) return 'Ontem';
  return d.toLocaleDateString('pt-MZ', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

const QUICK_REPLIES: Array<{ label: string; text: string }> = [
  {
    label: 'Planos',
    text: 'Temos hospedagem a partir de 550 MT/mês (Básico), 2.500 MT/mês (Profissional) e 6.200 MT/mês (Empresarial), todos com cPanel e SSD NVMe. Veja detalhes em https://www.wehosthere.com/hospedagem',
  },
  {
    label: '.co.mz',
    text: 'Para registar um domínio .co.mz ou .org.mz precisamos de: Alvará/Registo Comercial e NUIT da entidade. Ativação em 24-48h! Pesquise o seu domínio em https://www.wehosthere.com/dominios',
  },
  {
    label: 'Pagamentos',
    text: 'Aceitamos M-Pesa (Vodacom), e-Mola (Movitel), cartões Visa/Mastercard e Transferência Bancária. Nunca envie o seu PIN no chat.',
  },
  {
    label: 'Orçamento',
    text: 'Pode simular o orçamento do seu site ou loja online instantaneamente aqui: https://www.wehosthere.com/site-quote',
  },
];

interface ConversationItem {
  _id: string;
  phone: string;
  contactName: string;
  mode: 'bot' | 'human';
  status: 'open' | 'resolved' | 'archived';
  lastMessageText: string;
  lastMessageAt: string;
  unreadCount: number;
  handoffReason?: string;
}

interface MessageItem {
  _id: string;
  direction: 'inbound' | 'outbound';
  senderType: 'customer' | 'bot' | 'human' | 'system';
  messageType: string;
  text: string;
  mediaUrl?: string;
  mediaMimeType?: string;
  fileName?: string;
  status: string;
  toolCalls?: string[];
  errorMessage?: string;
  createdAt: string;
}

interface AgentConfigState {
  enabled: boolean;
  agentName: string;
  systemInstructions: string;
  extraFaq: string;
  handoffKeywords: string[];
  debounceMs: number;
  maxHistoryMessages: number;
}

interface WhatsAppAgentTabProps {
  onToast: (toast: { message: string; type: 'success' | 'error' }) => void;
}

function renderWhatsAppFormattedText(text: string) {
  const parts = String(text || '').split(/(\*[^*\n]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <strong key={i} className="font-semibold">
          {part.slice(1, -1)}
        </strong>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

export default function WhatsAppAgentTab({ onToast }: WhatsAppAgentTabProps) {
  const [subTab, setSubTab] = useState<'inbox' | 'simulator' | 'config' | 'qrcode' | 'status'>('inbox');
  const [isConfigured, setIsConfigured] = useState<boolean>(false);
  const [activeProvider, setActiveProvider] = useState<'evolution' | 'meta'>('meta');
  const [evoStatus, setEvoStatus] = useState<{
    configured: boolean;
    state: string;
    qrcode?: string;
    pairingCode?: string;
    connectedPhone?: string;
    profileName?: string;
    counts?: { contacts: number; chats: number; messages: number };
    instance?: string;
    managerUrl?: string;
    debugSteps?: string[];
    error?: string;
  } | null>(null);
  const [pairingDebug, setPairingDebug] = useState<string[]>([]);
  const [loadingQr, setLoadingQr] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [pairingPhone, setPairingPhone] = useState('258847877405');
  const [syncingChats, setSyncingChats] = useState(false);

  // Media & Audio recording state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const [isRecording, setIsRecording] = useState(false);

  // WhatsApp Status (Feed) publisher state
  const [statusType, setStatusType] = useState<'text' | 'image'>('text');
  const [statusText, setStatusText] = useState('');
  const [statusBgColor, setStatusBgColor] = useState('#171a20');
  const [statusImageBase64, setStatusImageBase64] = useState('');
  const [statusCaption, setStatusCaption] = useState('');
  const [publishingStatus, setPublishingStatus] = useState(false);

  // Inbox state
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [activeConv, setActiveConv] = useState<ConversationItem | null>(null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [loadingInbox, setLoadingInbox] = useState(true);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [inboxSearch, setInboxSearch] = useState('');
  const [inboxFilter, setInboxFilter] = useState<'all' | 'bot' | 'human' | 'unread'>('all');
  const [deletingConv, setDeletingConv] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  // Simulator state
  const [simHistory, setSimHistory] = useState<
    Array<{ role: 'user' | 'assistant'; text: string; meta?: string }>
  >([]);
  const [simInput, setSimInput] = useState('');
  const [simLoading, setSimLoading] = useState(false);

  // Config state
  const [config, setConfig] = useState<AgentConfigState | null>(null);
  const [keywordsInput, setKeywordsInput] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);

  const loadConversations = async (silent = false) => {
    if (!silent) setLoadingInbox(true);
    try {
      const res = await fetch('/api/admin/whatsapp/conversations');
      const data = await res.json();
      if (res.ok) {
        setConversations(data.conversations || []);
        setIsConfigured(Boolean(data.isConfigured));
        if (data.provider) setActiveProvider(data.provider);
      }
    } catch {
      if (!silent) {
        onToast({ message: 'Erro ao carregar conversas WhatsApp.', type: 'error' });
      }
    } finally {
      if (!silent) setLoadingInbox(false);
    }
  };

  const loadConversationDetail = async (id: string, silent = false) => {
    if (!silent) setSelectedId(id);
    try {
      const res = await fetch(`/api/admin/whatsapp/conversations?conversationId=${encodeURIComponent(id)}`);
      const data = await res.json();
      if (res.ok) {
        setActiveConv(data.conversation);
        setMessages(data.messages || []);
        setConversations((prev) =>
          prev.map((c) => (c._id === id ? { ...c, unreadCount: 0 } : c))
        );
      }
    } catch {
      if (!silent) {
        onToast({ message: 'Erro ao abrir conversa.', type: 'error' });
      }
    }
  };

  const loadConfig = async () => {
    try {
      const res = await fetch('/api/admin/whatsapp/config');
      const data = await res.json();
      if (res.ok && data.config) {
        setConfig(data.config);
        setKeywordsInput((data.config.handoffKeywords || []).join(', '));
        setIsConfigured(Boolean(data.credentials?.isConfigured));
      }
    } catch {
      // ignore
    }
  };

  const loadEvolutionStatus = async (withNumber?: string, statusOnly = false) => {
    if (!statusOnly) setLoadingQr(true);
    try {
      const params = new URLSearchParams();
      if (withNumber) params.set('number', withNumber.replace(/\D/g, ''));
      if (statusOnly) params.set('mode', 'status');
      const qs = params.toString() ? `?${params.toString()}` : '';
      const res = await fetch(`/api/admin/whatsapp/evolution${qs}`);
      const data = await res.json();
      if (res.ok) {
        setEvoStatus(data);
        if (data.provider) setActiveProvider(data.provider);
        if (withNumber) {
          setPairingDebug(Array.isArray(data.debugSteps) ? data.debugSteps : []);
          console.info('[WhatsApp Pairing Logs]', data.debugSteps, data);
        }
        if (withNumber && data.state !== 'open' && !data.pairingCode) {
          onToast({
            message:
              'A Evolution API não devolveu o código de 8 dígitos. Veja os logs abaixo do botão.',
            type: 'error',
          });
        }
      }
    } catch {
      if (!statusOnly) {
        onToast({ message: 'Erro ao consultar status do QR Code.', type: 'error' });
      }
    } finally {
      if (!statusOnly) setLoadingQr(false);
    }
  };

  const handleDisconnectEvolution = async () => {
    setDisconnecting(true);
    try {
      const res = await fetch('/api/admin/whatsapp/evolution', { method: 'DELETE' });
      const data = await res.json();
      if (res.ok) {
        onToast({ message: 'WhatsApp desconectado com sucesso.', type: 'success' });
        await loadEvolutionStatus();
      } else {
        onToast({ message: data.error || 'Erro ao desconectar.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro de rede ao desconectar.', type: 'error' });
    } finally {
      setDisconnecting(false);
    }
  };

  const handleDeleteConversation = async () => {
    if (!activeConv) return;
    if (typeof window !== 'undefined' && !window.confirm(`Apagar a conversa de "${activeConv.contactName}" e todo o histórico local?`)) {
      return;
    }
    setDeletingConv(true);
    try {
      const res = await fetch(
        `/api/admin/whatsapp/conversations?conversationId=${encodeURIComponent(activeConv._id)}`,
        { method: 'DELETE' }
      );
      if (res.ok) {
        setConversations((prev) => prev.filter((c) => c._id !== activeConv._id));
        setActiveConv(null);
        setSelectedId('');
        setMessages([]);
        onToast({ message: 'Conversa removida.', type: 'success' });
      } else {
        const data = await res.json().catch(() => ({}));
        onToast({ message: data.error || 'Erro ao apagar conversa.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro de rede ao apagar conversa.', type: 'error' });
    } finally {
      setDeletingConv(false);
    }
  };

  const handleResendMessage = async (textToResend: string) => {
    if (!activeConv || !textToResend.trim() || sendingReply) return;
    setSendingReply(true);
    try {
      const res = await fetch('/api/admin/whatsapp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId: activeConv._id, text: textToResend.trim() }),
      });
      const data = await res.json();
      if (data.message) setMessages((prev) => [...prev, data.message]);
      if (data.conversation) setActiveConv(data.conversation);
      if (res.ok) {
        onToast({ message: 'Mensagem reenviada!', type: 'success' });
      } else {
        onToast({ message: data.error || 'Falha ao reenviar.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro de rede ao reenviar.', type: 'error' });
    } finally {
      setSendingReply(false);
    }
  };

  useEffect(() => {
    void loadConversations();
    void loadConfig();
    void loadEvolutionStatus(undefined, true);
  }, []);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedId]);

  useEffect(() => {
    if (!isMaximized || subTab !== 'inbox') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMaximized(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isMaximized, subTab]);

  // Atualização em tempo real na Inbox (polling silencioso a cada 4s enquanto a aba estiver visível)
  useEffect(() => {
    if (subTab !== 'inbox') return;
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void loadConversations(true);
      if (selectedId) {
        void loadConversationDetail(selectedId, true);
      }
    }, 4000);
    return () => clearInterval(interval);
  }, [subTab, selectedId]);

  const handleToggleMode = async (mode: 'bot' | 'human') => {
    if (!activeConv) return;
    try {
      const res = await fetch('/api/admin/whatsapp/conversations', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId: activeConv._id, mode }),
      });
      const data = await res.json();
      if (res.ok && data.conversation) {
        setActiveConv(data.conversation);
        setConversations((prev) =>
          prev.map((c) => (c._id === activeConv._id ? data.conversation : c))
        );
        onToast({
          message:
            mode === 'bot'
              ? 'Conversa devolvida ao Agente IA.'
              : 'Atendimento assumido por humano.',
          type: 'success',
        });
      }
    } catch {
      onToast({ message: 'Erro ao alterar modo da conversa.', type: 'error' });
    }
  };

  const handleSendManualReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !replyText.trim()) return;
    setSendingReply(true);
    try {
      const res = await fetch('/api/admin/whatsapp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId: activeConv._id, text: replyText.trim() }),
      });
      const data = await res.json();
      if (data.message) {
        setMessages((prev) => [...prev, data.message]);
      }
      if (data.conversation) {
        setActiveConv(data.conversation);
      }
      if (res.ok) {
        setReplyText('');
        onToast({ message: 'Mensagem enviada no WhatsApp!', type: 'success' });
      } else {
        onToast({ message: data.error || 'Falha ao enviar mensagem.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro de rede ao enviar.', type: 'error' });
    } finally {
      setSendingReply(false);
    }
  };

  const handleSyncChats = async () => {
    setSyncingChats(true);
    try {
      const res = await fetch('/api/admin/whatsapp/sync', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        onToast({
          message: `Sincronizado: ${data.importedChats || 0} conversas e ${data.importedMessages || 0} mensagens!`,
          type: 'success',
        });
        await loadConversations();
      } else {
        onToast({ message: data.error || 'Erro ao sincronizar.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro de rede ao sincronizar.', type: 'error' });
    } finally {
      setSyncingChats(false);
    }
  };

  const sendMediaToActiveConv = async (payload: {
    mediatype: 'image' | 'document' | 'audio';
    mimetype: string;
    base64Data: string;
    caption?: string;
    fileName?: string;
  }) => {
    if (!activeConv) return;
    setSendingReply(true);
    try {
      const res = await fetch('/api/admin/whatsapp/send-media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId: activeConv._id, ...payload }),
      });
      const data = await res.json();
      if (data.message) setMessages((prev) => [...prev, data.message]);
      if (data.conversation) setActiveConv(data.conversation);
      if (res.ok) {
        onToast({ message: 'Mídia enviada no WhatsApp!', type: 'success' });
      } else {
        onToast({ message: data.error || 'Falha ao enviar mídia.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro de rede ao enviar mídia.', type: 'error' });
    } finally {
      setSendingReply(false);
    }
  };

  const handleFileAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeConv) return;
    if (file.size > 5 * 1024 * 1024) {
      onToast({ message: 'Arquivo muito grande (máx. 5MB).', type: 'error' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const isImage = file.type.startsWith('image/');
      void sendMediaToActiveConv({
        mediatype: isImage ? 'image' : 'document',
        mimetype: file.type || 'application/octet-stream',
        base64Data: result,
        caption: replyText.trim() || undefined,
        fileName: file.name,
      });
      setReplyText('');
    };
    reader.readAsDataURL(file);
  };

  const handleToggleAudioRecording = async () => {
    if (!activeConv) return;
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          void sendMediaToActiveConv({
            mediatype: 'audio',
            mimetype: blob.type || 'audio/webm',
            base64Data: String(reader.result || ''),
          });
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      onToast({ message: 'Permita o acesso ao microfone para gravar áudio.', type: 'error' });
    }
  };

  const handlePublishStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = statusType === 'text' ? statusText.trim() : statusImageBase64;
    if (!content) return;
    setPublishingStatus(true);
    try {
      const res = await fetch('/api/admin/whatsapp/status-post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: statusType,
          content,
          caption: statusCaption,
          backgroundColor: statusBgColor,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        onToast({ message: 'Status publicado no WhatsApp!', type: 'success' });
        setStatusText('');
        setStatusImageBase64('');
        setStatusCaption('');
      } else {
        onToast({ message: data.error || 'Erro ao publicar Status.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro de rede ao publicar Status.', type: 'error' });
    } finally {
      setPublishingStatus(false);
    }
  };

  const handleSimulateSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = simInput.trim();
    if (!text || simLoading) return;

    const historyForApi = simHistory.map((h) => ({ role: h.role, text: h.text }));
    setSimHistory((prev) => [...prev, { role: 'user', text }]);
    setSimInput('');
    setSimLoading(true);

    try {
      const res = await fetch('/api/admin/whatsapp/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, history: historyForApi }),
      });
      const data = await res.json();
      if (res.ok) {
        const toolsLabel =
          Array.isArray(data.toolCalls) && data.toolCalls.length > 0
            ? `Tools: ${data.toolCalls.join(', ')} | `
            : '';
        setSimHistory((prev) => [
          ...prev,
          {
            role: 'assistant',
            text: data.replyText || '',
            meta: `${toolsLabel}Motor: ${data.provider || 'ia'}${
              data.shouldHandoff ? ' | Handoff Humano' : ''
            }`,
          },
        ]);
      } else {
        onToast({ message: data.error || 'Erro no simulador.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro ao contactar simulador.', type: 'error' });
    } finally {
      setSimLoading(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config) return;
    setSavingConfig(true);
    try {
      const payload = {
        ...config,
        handoffKeywords: keywordsInput
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      };
      const res = await fetch('/api/admin/whatsapp/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok) {
        setConfig(data.config);
        onToast({ message: 'Configuração do agente WhatsApp guardada!', type: 'success' });
      } else {
        onToast({ message: data.error || 'Erro ao guardar configuração.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro ao guardar configuração.', type: 'error' });
    } finally {
      setSavingConfig(false);
    }
  };

  return (
    <div className="space-y-6 text-[#171a20]">
      {/* Barra de Status & Navegação estilo Tesla */}
      <div className="bg-white rounded-md border border-[#e2e3e3] p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3">
          {isConfigured ? (
            <CheckCircle2 className="w-5 h-5 text-[#3e6ae1] shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-[#5c5e62] shrink-0 mt-0.5" />
          )}
          <div>
            <p className="text-sm font-medium tracking-tight text-[#171a20]">
              {isConfigured
                ? activeProvider === 'evolution'
                  ? `WhatsApp via QR Code (Evolution API${
                      evoStatus?.state === 'open'
                        ? ` · Online${evoStatus.connectedPhone ? ` (${evoStatus.connectedPhone})` : ''}`
                        : ''
                    })`
                  : 'Meta WhatsApp Cloud API conectada'
                : 'Credenciais WhatsApp pendentes (.env)'}
            </p>
            <p className="text-xs text-[#5c5e62] mt-0.5 flex flex-wrap items-center gap-2">
              <span>
                Webhook:{' '}
                <code className="bg-[#f4f4f4] text-[#171a20] px-2 py-0.5 rounded text-[11px]">
                  {activeProvider === 'evolution'
                    ? '/api/webhooks/whatsapp-evolution'
                    : '/api/webhooks/whatsapp'}
                </code>
              </span>
              {activeProvider === 'evolution' && (
                <a
                  href={evoStatus?.managerUrl || 'https://wehosthere-evolution.onrender.com/manager'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#3e6ae1] hover:text-[#3457b2] hover:underline"
                >
                  Abrir Evolution Manager
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
              {!isConfigured &&
                ' — Configure EVOLUTION_API_URL + EVOLUTION_API_KEY ou WHATSAPP_ACCESS_TOKEN.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSubTab('inbox')}
            className={`px-4 py-2 rounded text-xs font-medium transition-colors flex items-center gap-1.5 ${
              subTab === 'inbox'
                ? 'bg-[#171a20] text-white'
                : 'bg-[#f4f4f4] text-[#393c41] hover:bg-[#e9e9ea]'
            }`}
          >
            <MessageCircle className="w-3.5 h-3.5" />
            Conversas ({conversations.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('simulator')}
            className={`px-4 py-2 rounded text-xs font-medium transition-colors flex items-center gap-1.5 ${
              subTab === 'simulator'
                ? 'bg-[#3e6ae1] text-white'
                : 'bg-[#f4f4f4] text-[#393c41] hover:bg-[#e9e9ea]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Testar Agente IA
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab('qrcode');
              void loadEvolutionStatus();
            }}
            className={`px-4 py-2 rounded text-xs font-medium transition-colors flex items-center gap-1.5 ${
              subTab === 'qrcode'
                ? 'bg-[#171a20] text-white'
                : 'bg-[#f4f4f4] text-[#393c41] hover:bg-[#e9e9ea]'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            QR Code
          </button>
          <button
            type="button"
            onClick={() => setSubTab('status')}
            className={`px-4 py-2 rounded text-xs font-medium transition-colors flex items-center gap-1.5 ${
              subTab === 'status'
                ? 'bg-[#171a20] text-white'
                : 'bg-[#f4f4f4] text-[#393c41] hover:bg-[#e9e9ea]'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            Status / Feed
          </button>
          <button
            type="button"
            onClick={() => setSubTab('config')}
            className={`px-4 py-2 rounded text-xs font-medium transition-colors flex items-center gap-1.5 ${
              subTab === 'config'
                ? 'bg-[#171a20] text-white'
                : 'bg-[#f4f4f4] text-[#393c41] hover:bg-[#e9e9ea]'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            Configurar & FAQ
          </button>
        </div>
      </div>

      {/* Cards de Resumo (Contactos / Chats / Mensagens) estilo Tesla */}
      {evoStatus?.counts && (
        <div className="grid grid-cols-3 gap-4">
          <div className="bg-white rounded-md border border-[#e2e3e3] p-4">
            <span className="text-[11px] font-medium uppercase tracking-wider text-[#5c5e62]">
              Contactos
            </span>
            <p className="text-2xl font-semibold text-[#171a20] mt-1">
              {evoStatus.counts.contacts.toLocaleString('pt-MZ')}
            </p>
          </div>
          <div className="bg-white rounded-md border border-[#e2e3e3] p-4">
            <span className="text-[11px] font-medium uppercase tracking-wider text-[#5c5e62]">
              Chats
            </span>
            <p className="text-2xl font-semibold text-[#171a20] mt-1">
              {evoStatus.counts.chats.toLocaleString('pt-MZ')}
            </p>
          </div>
          <div className="bg-white rounded-md border border-[#e2e3e3] p-4">
            <span className="text-[11px] font-medium uppercase tracking-wider text-[#5c5e62]">
              Mensagens
            </span>
            <p className="text-2xl font-semibold text-[#171a20] mt-1">
              {evoStatus.counts.messages.toLocaleString('pt-MZ')}
            </p>
          </div>
        </div>
      )}

      {/* SUB-ABA 1: INBOX DE CONVERSAS */}
      {subTab === 'inbox' && (
        <div
          className={
            isMaximized
              ? 'fixed inset-0 z-[100] grid grid-cols-1 grid-rows-[auto_1fr] lg:grid-rows-1 lg:grid-cols-[380px_1fr] gap-0 bg-white w-screen h-[100dvh] overflow-hidden'
              : 'grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-0 bg-white rounded-md border border-[#d1d7db] overflow-hidden lg:h-[640px] min-h-[540px]'
          }
        >
          {/* Lista de Conversas */}
          <div
            className={`border-r border-[#d1d7db] flex flex-col min-h-0 bg-white ${
              isMaximized ? 'max-h-[40vh] lg:max-h-none' : 'max-h-[420px] lg:max-h-none'
            }`}
          >
            <div className="px-3 py-2.5 border-b border-[#d1d7db] flex items-center justify-between bg-[#f0f2f5] shrink-0">
              <span className="text-[13px] font-semibold text-[#111b21]">
                Conversas
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleSyncChats}
                  disabled={syncingChats}
                  className="px-2.5 py-1 rounded-full hover:bg-[#dfe5e7] text-[#54656f] text-[11px] font-medium flex items-center gap-1 disabled:opacity-50"
                  title="Importar conversas recentes do WhatsApp"
                >
                  <Download className={`w-3.5 h-3.5 ${syncingChats ? 'animate-pulse' : ''}`} />
                  {syncingChats ? 'Sync...' : 'Sincronizar'}
                </button>
                <button
                  type="button"
                  onClick={() => loadConversations()}
                  className="p-1.5 rounded-full hover:bg-[#dfe5e7] text-[#54656f]"
                  title="Atualizar"
                >
                  <RefreshCw className={`w-4 h-4 ${loadingInbox ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setIsMaximized((prev) => !prev)}
                  className="p-1.5 rounded-full hover:bg-[#dfe5e7] text-[#54656f]"
                  title={isMaximized ? 'Minimizar (Esc)' : 'Maximizar tela cheia'}
                  aria-label={isMaximized ? 'Minimizar tela cheia' : 'Maximizar tela cheia'}
                >
                  {isMaximized ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
            <div className="px-3 py-2 border-b border-[#f0f2f5] space-y-2 bg-white shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#54656f] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={inboxSearch}
                  onChange={(e) => setInboxSearch(e.target.value)}
                  placeholder="Pesquisar ou buscar conversa..."
                  className="w-full pl-9 pr-3 py-1.5 text-[13px] bg-[#f0f2f5] text-[#111b21] placeholder:text-[#667781] border border-transparent focus:border-[#008069] focus:bg-white rounded-lg focus:outline-none transition-colors"
                />
              </div>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: 'all', label: 'Tudo' },
                    { id: 'unread', label: 'Não lidas' },
                    { id: 'bot', label: 'Bot IA' },
                    { id: 'human', label: 'Humano' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setInboxFilter(f.id)}
                    className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors ${
                      inboxFilter === f.id
                        ? 'bg-[#d9fdd3] text-[#008069]'
                        : 'bg-[#f0f2f5] text-[#54656f] hover:bg-[#e4e6e9]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex-1 min-h-0 divide-y divide-[#f0f2f5] overflow-y-auto bg-white">
              {(() => {
                const q = inboxSearch.trim().toLowerCase();
                const filtered = conversations.filter((c) => {
                  if (inboxFilter === 'bot' && c.mode !== 'bot') return false;
                  if (inboxFilter === 'human' && c.mode !== 'human') return false;
                  if (inboxFilter === 'unread' && !(c.unreadCount > 0)) return false;
                  if (!q) return true;
                  return (
                    (c.contactName || '').toLowerCase().includes(q) ||
                    (c.phone || '').toLowerCase().includes(q) ||
                    (c.lastMessageText || '').toLowerCase().includes(q)
                  );
                });
                if (filtered.length === 0) {
                  return (
                    <div className="p-6 text-center text-xs text-[#667781]">
                      {conversations.length === 0
                        ? 'Nenhuma conversa recebida ainda. Use a aba "Testar Agente IA" para validar as respostas antes de ligar o número.'
                        : 'Nenhuma conversa corresponde ao filtro.'}
                    </div>
                  );
                }
                return filtered.map((conv) => (
                  <button
                    key={conv._id}
                    type="button"
                    onClick={() => loadConversationDetail(conv._id)}
                    className={`w-full text-left px-3 py-2.5 flex items-center gap-3 hover:bg-[#f5f6f6] transition ${
                      selectedId === conv._id ? 'bg-[#f0f2f5]' : ''
                    }`}
                  >
                    <div
                      className={`w-11 h-11 rounded-full shrink-0 flex items-center justify-center text-xs font-semibold ${
                        conv.mode === 'bot'
                          ? 'bg-[#171a20] text-white'
                          : 'bg-[#dfe5e7] text-[#54656f]'
                      }`}
                    >
                      {getInitials(conv.contactName, conv.phone)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[14px] font-medium text-[#111b21] truncate">
                          {conv.contactName && conv.contactName !== 'Cliente WhatsApp'
                            ? conv.contactName
                            : `+${conv.phone}`}
                        </span>
                        <span
                          className={`text-[11px] shrink-0 ${
                            conv.unreadCount > 0 ? 'text-[#1fa855] font-semibold' : 'text-[#667781]'
                          }`}
                        >
                          {formatWaTime(conv.lastMessageAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-[12px] text-[#667781] truncate">
                          {conv.lastMessageText}
                        </p>
                        <div className="flex items-center gap-1 shrink-0">
                          {conv.mode === 'bot' && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-[#e7f8ef] text-[#008069] font-medium">
                              IA
                            </span>
                          )}
                          {conv.unreadCount > 0 && (
                            <span className="bg-[#25d366] text-white text-[10px] font-semibold min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center">
                              {conv.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </button>
                ));
              })()}
            </div>
          </div>

          {/* Janela de Chat (estilo WhatsApp Web) */}
          <div
            className={`flex flex-col flex-1 bg-[#efeae2] ${
              isMaximized ? 'min-h-0' : 'min-h-[480px] lg:min-h-0'
            }`}
          >
            {!activeConv ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-[#f0f2f5] border-b-[6px] border-[#25d366]">
                <MessageCircle className="w-12 h-12 text-[#8696a0] mb-3" />
                <p className="text-base font-medium text-[#41525d]">WhatsApp WEHOSTHERE</p>
                <p className="text-xs text-[#667781] mt-1 max-w-sm">
                  Selecione uma conversa à esquerda para visualizar o histórico, assumir o atendimento ou devolver ao Agente de IA.
                </p>
              </div>
            ) : (
              <>
                <div className="px-4 py-2.5 border-b border-[#d1d7db] flex flex-wrap items-center justify-between gap-2 bg-[#f0f2f5] shrink-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center text-xs font-semibold ${
                        activeConv.mode === 'bot'
                          ? 'bg-[#171a20] text-white'
                          : 'bg-[#dfe5e7] text-[#54656f]'
                      }`}
                    >
                      {getInitials(activeConv.contactName, activeConv.phone)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#111b21] truncate">
                        {activeConv.contactName && activeConv.contactName !== 'Cliente WhatsApp'
                          ? activeConv.contactName
                          : `+${activeConv.phone}`}
                      </p>
                      <p className="text-[11px] text-[#667781] truncate">
                        +{activeConv.phone}
                        {activeConv.handoffReason ? ` · ${activeConv.handoffReason}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {activeConv.mode === 'bot' ? (
                      <button
                        type="button"
                        onClick={() => handleToggleMode('human')}
                        className="px-3 py-1.5 rounded-full text-xs font-medium bg-white border border-[#d1d7db] text-[#111b21] hover:bg-[#e9edef] flex items-center gap-1.5"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        Assumir
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleToggleMode('bot')}
                        className="px-3 py-1.5 rounded-full text-xs font-medium bg-[#008069] text-white hover:bg-[#017561] flex items-center gap-1.5"
                      >
                        <Bot className="w-3.5 h-3.5" />
                        Ativar Bot IA
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsMaximized((prev) => !prev)}
                      title={isMaximized ? 'Minimizar (Esc)' : 'Maximizar tela cheia'}
                      aria-label={isMaximized ? 'Minimizar tela cheia' : 'Maximizar tela cheia'}
                      className="p-2 rounded-full hover:bg-[#dfe5e7] text-[#54656f]"
                    >
                      {isMaximized ? (
                        <Minimize2 className="w-4 h-4" />
                      ) : (
                        <Maximize2 className="w-4 h-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteConversation}
                      disabled={deletingConv}
                      title="Apagar conversa local"
                      className="p-2 rounded-full hover:bg-[#dfe5e7] text-[#54656f] hover:text-red-600 disabled:opacity-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div
                  className="flex-1 min-h-0 px-4 sm:px-8 py-4 space-y-2 overflow-y-auto"
                  style={{
                    backgroundColor: '#efeae2',
                    backgroundImage:
                      'radial-gradient(rgba(11, 20, 26, 0.045) 1px, transparent 0)',
                    backgroundSize: '20px 20px',
                  }}
                >
                  {messages.map((m, idx) => {
                    const prev = idx > 0 ? messages[idx - 1] : null;
                    const dateKey = getWaDateKey(m.createdAt);
                    const showDateDivider =
                      dateKey && dateKey !== (prev ? getWaDateKey(prev.createdAt) : '');
                    return (
                      <div key={m._id} className="space-y-2">
                        {showDateDivider && (
                          <div className="flex justify-center my-2">
                            <span className="bg-white/95 text-[#54656f] text-[11px] font-medium px-3 py-1 rounded-lg shadow-sm">
                              {formatWaDateLabel(m.createdAt)}
                            </span>
                          </div>
                        )}
                        <div
                          className={`flex ${
                            m.direction === 'outbound' ? 'justify-end' : 'justify-start'
                          }`}
                        >
                          <div
                            className={`max-w-[78%] rounded-lg px-3 py-2 text-[13px] leading-snug whitespace-pre-wrap shadow-sm ${
                              m.direction === 'outbound'
                                ? 'bg-[#d9fdd3] text-[#111b21] rounded-tr-none'
                                : 'bg-white text-[#111b21] rounded-tl-none'
                            }`}
                          >
                            {m.direction === 'outbound' && (
                              <div className="text-[10px] font-medium text-[#008069] mb-0.5">
                                {m.senderType === 'bot' ? 'Agente IA' : 'Você'}
                              </div>
                            )}
                            {m.mediaUrl && m.messageType === 'image' && (
                              <img
                                src={m.mediaUrl}
                                alt="Mídia WhatsApp"
                                className="max-w-full max-h-56 rounded mb-1.5"
                              />
                            )}
                            {m.mediaUrl && m.messageType === 'audio' && (
                              <audio controls src={m.mediaUrl} className="w-56 h-8 mb-1.5" />
                            )}
                            {m.messageType === 'document' &&
                              (m.mediaUrl ? (
                                <a
                                  href={m.mediaUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  download={m.fileName || undefined}
                                  className="flex items-center gap-2 p-2 mb-1.5 rounded bg-black/5 hover:bg-black/10 transition-colors"
                                >
                                  <FileText className="w-4 h-4 text-[#008069] shrink-0" />
                                  <span className="text-xs font-medium truncate underline">
                                    {m.fileName || 'Documento'}
                                  </span>
                                </a>
                              ) : (
                                <div className="flex items-center gap-2 p-2 mb-1.5 rounded bg-black/5">
                                  <FileText className="w-4 h-4 text-[#54656f] shrink-0" />
                                  <span className="text-xs font-medium truncate">
                                    {m.fileName || 'Documento'}
                                  </span>
                                </div>
                              ))}
                            {renderWhatsAppFormattedText(m.text)}
                            {m.toolCalls && m.toolCalls.length > 0 && (
                              <div className="mt-1 text-[10px] text-[#54656f]">
                                Tools: {m.toolCalls.join(', ')}
                              </div>
                            )}
                            <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] text-[#667781]">
                              <span>{formatWaClock(m.createdAt)}</span>
                              {m.direction === 'outbound' &&
                                (m.status === 'read' ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-[#53bdeb]" />
                                ) : m.status === 'delivered' ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-[#8696a0]" />
                                ) : m.status === 'failed' ? (
                                  <span className="text-red-600 font-medium inline-flex items-center gap-1">
                                    Falhou
                                    {m.messageType === 'text' && (
                                      <button
                                        type="button"
                                        onClick={() => handleResendMessage(m.text)}
                                        className="inline-flex items-center gap-0.5 underline font-semibold"
                                      >
                                        <RotateCcw className="w-2.5 h-2.5" />
                                        Reenviar
                                      </button>
                                    )}
                                  </span>
                                ) : (
                                  <Check className="w-3.5 h-3.5 text-[#8696a0]" />
                                ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={chatBottomRef} />
                </div>

                {/* Respostas rápidas */}
                <div className="px-3 pt-2 pb-1 bg-[#f0f2f5] border-t border-[#e2e6e9] flex flex-wrap gap-1.5 shrink-0">
                  {QUICK_REPLIES.map((qr) => (
                    <button
                      key={qr.label}
                      type="button"
                      onClick={() => setReplyText(qr.text)}
                      className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-white border border-[#d1d7db] text-[#3b4a54] hover:border-[#008069] hover:text-[#008069] transition-colors"
                    >
                      {qr.label}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={handleSendManualReply}
                  className="px-3 py-2.5 flex items-center gap-2 bg-[#f0f2f5] shrink-0"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,application/pdf,.doc,.docx"
                    onChange={handleFileAttach}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={sendingReply}
                    title="Enviar imagem ou PDF"
                    className="p-2 rounded-full hover:bg-[#dfe5e7] text-[#54656f] disabled:opacity-50"
                  >
                    <Paperclip className="w-5 h-5" />
                  </button>
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={
                      isRecording
                        ? 'A gravar áudio... clique no quadrado para enviar'
                        : 'Escrever mensagem...'
                    }
                    className="flex-1 px-4 py-2 text-sm bg-white border border-transparent rounded-full focus:outline-none focus:ring-1 focus:ring-[#008069]"
                  />
                  {replyText.trim() && !isRecording ? (
                    <button
                      type="submit"
                      disabled={sendingReply}
                      title="Enviar mensagem"
                      className="p-2.5 bg-[#008069] text-white rounded-full hover:bg-[#017561] disabled:opacity-50"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleToggleAudioRecording}
                      disabled={sendingReply}
                      title={isRecording ? 'Parar e enviar áudio' : 'Gravar nota de voz'}
                      className={`p-2.5 rounded-full transition-colors ${
                        isRecording
                          ? 'bg-red-600 text-white animate-pulse'
                          : 'bg-[#008069] text-white hover:bg-[#017561]'
                      }`}
                    >
                      {isRecording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    </button>
                  )}
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* SUB-ABA 2: SIMULADOR DE TESTES IA */}
      {subTab === 'simulator' && (
        <div className="bg-white rounded-md border border-[#d1d7db] overflow-hidden">
          <div className="px-4 py-3 bg-[#f0f2f5] border-b border-[#d1d7db] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-full bg-[#008069] text-white flex items-center justify-center shrink-0">
                <Bot className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[#111b21] truncate">
                  Simulador do Agente WhatsApp
                </h3>
                <p className="text-[11px] text-[#667781] truncate">
                  Teste perguntas sobre preços, domínios (.co.mz), hospedagem, sites e checkout em tempo real.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSimHistory([])}
              className="text-xs font-medium text-[#54656f] hover:text-[#111b21] px-3 py-1.5 rounded-full hover:bg-[#dfe5e7] shrink-0"
            >
              Limpar conversa
            </button>
          </div>

          <div
            className="px-4 sm:px-8 py-4 min-h-[340px] max-h-[440px] overflow-y-auto space-y-2"
            style={{
              backgroundColor: '#efeae2',
              backgroundImage: 'radial-gradient(rgba(11, 20, 26, 0.045) 1px, transparent 0)',
              backgroundSize: '20px 20px',
            }}
          >
            {simHistory.length === 0 ? (
              <div className="flex justify-center py-12">
                <span className="bg-white/95 text-[#54656f] text-xs px-4 py-2 rounded-lg shadow-sm text-center max-w-md">
                  Experimente perguntar: &quot;Olá, quanto custa um domínio .co.mz e hospedagem para empresa?&quot;
                </span>
              </div>
            ) : (
              simHistory.map((item, idx) => (
                <div
                  key={idx}
                  className={`flex ${item.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[78%] rounded-lg px-3 py-2 text-[13px] leading-snug whitespace-pre-wrap shadow-sm ${
                      item.role === 'user'
                        ? 'bg-[#d9fdd3] text-[#111b21] rounded-tr-none'
                        : 'bg-white text-[#111b21] rounded-tl-none'
                    }`}
                  >
                    {item.role === 'assistant' && (
                      <div className="text-[10px] font-medium text-[#008069] mb-0.5">
                        Agente IA
                      </div>
                    )}
                    {renderWhatsAppFormattedText(item.text)}
                    {item.meta && (
                      <div className="mt-1.5 pt-1 border-t border-black/10 text-[10px] text-[#667781]">
                        {item.meta}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={handleSimulateSend}
            className="px-3 py-2.5 bg-[#f0f2f5] border-t border-[#d1d7db] flex items-center gap-2"
          >
            <input
              type="text"
              value={simInput}
              onChange={(e) => setSimInput(e.target.value)}
              placeholder="Simular mensagem de cliente no WhatsApp..."
              className="flex-1 px-4 py-2 text-sm bg-white border border-transparent rounded-full focus:outline-none focus:ring-1 focus:ring-[#008069]"
            />
            <button
              type="submit"
              disabled={simLoading || !simInput.trim()}
              className="px-4 py-2 bg-[#008069] hover:bg-[#017561] text-white rounded-full text-xs font-medium disabled:opacity-50 flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              {simLoading ? 'A pensar...' : 'Testar'}
            </button>
          </form>
        </div>
      )}

      {/* SUB-ABA 4: CONEXÃO QR CODE (EVOLUTION API) */}
      {subTab === 'qrcode' && (
        <div className="bg-white rounded-md border border-[#e2e3e3] p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-medium tracking-tight text-[#171a20]">
                Conexão via QR Code (WhatsApp Business + Bot)
              </h3>
              <p className="text-xs text-[#5c5e62] mt-0.5">
                Escaneie com o seu WhatsApp Business em Aparelhos Conectados. Se responder manualmente pelo telemóvel, o bot pausa automaticamente naquela conversa.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={evoStatus?.managerUrl || 'https://wehosthere-evolution.onrender.com/manager'}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded text-xs font-medium bg-[#171a20] hover:bg-[#2a2e36] text-white flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Abrir Evolution
              </a>
              <button
                type="button"
                onClick={() => loadEvolutionStatus()}
                disabled={loadingQr}
                className="px-4 py-2 rounded text-xs font-medium bg-[#f4f4f4] hover:bg-[#e9e9ea] text-[#171a20] flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingQr ? 'animate-spin' : ''}`} />
                Atualizar
              </button>
            </div>
          </div>

          {!evoStatus?.configured ? (
            <div className="p-4 rounded bg-[#f4f4f4] border border-[#e2e3e3] text-xs text-[#393c41] space-y-1.5">
              <p className="font-semibold text-[#171a20]">Evolution API ainda não configurada no servidor.</p>
              <p>
                Adicione <code>WHATSAPP_PROVIDER=&quot;evolution&quot;</code>,{' '}
                <code>EVOLUTION_API_URL</code>, <code>EVOLUTION_API_KEY</code> e{' '}
                <code>EVOLUTION_INSTANCE_NAME</code> nas variáveis de ambiente do Render/Vercel e aponte o webhook da instância para{' '}
                <code>https://www.wehosthere.com/api/webhooks/whatsapp-evolution</code> (evento <code>MESSAGES_UPSERT</code>).
              </p>
            </div>
          ) : evoStatus.state === 'open' ? (
            <div className="p-5 rounded bg-[#f4f4f4] border border-[#e2e3e3] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-6 h-6 text-[#3e6ae1] shrink-0" />
                <div>
                  <p className="text-sm font-medium text-[#171a20]">
                    WhatsApp conectado na instância &quot;{evoStatus.instance}&quot;
                    {evoStatus.connectedPhone ? ` · ${evoStatus.connectedPhone}` : ''}
                    {evoStatus.profileName ? ` (${evoStatus.profileName})` : ''}
                  </p>
                  <p className="text-xs text-[#5c5e62]">
                    O seu telemóvel continua funcionando normalmente (Status, chamadas e chats) junto com o Agente de IA.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleDisconnectEvolution}
                disabled={disconnecting}
                className="px-4 py-2 rounded text-xs font-medium bg-white border border-[#d0d1d2] text-[#171a20] hover:bg-[#e9e9ea] disabled:opacity-50 shrink-0"
              >
                {disconnecting ? 'A desconectar...' : 'Desconectar WhatsApp'}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {evoStatus.qrcode && (
                <div className="flex flex-col items-center justify-center p-6 border border-[#e2e3e3] rounded-md bg-[#fafafa] space-y-3">
                  <img
                    src={
                      evoStatus.qrcode.startsWith('data:')
                        ? evoStatus.qrcode
                        : `data:image/png;base64,${evoStatus.qrcode}`
                    }
                    alt="QR Code WhatsApp"
                    className="w-60 h-60 rounded border border-[#e2e3e3] bg-white p-2"
                  />
                  <p className="text-xs text-[#393c41] text-center">
                    Abra o <strong>WhatsApp Business</strong> no telemóvel → <strong>Aparelhos conectados</strong> → <strong>Conectar aparelho</strong> e aponte a câmara.
                  </p>
                </div>
              )}

              {/* Conectar por Código de Número (sem precisar de câmara) */}
              <div className="p-5 border border-[#e2e3e3] rounded-md bg-[#f4f4f4] space-y-3">
                <div>
                  <p className="text-sm font-medium text-[#171a20]">
                    Ou conectar com número de telefone (sem QR Code)
                  </p>
                  <p className="text-xs text-[#5c5e62]">
                    Ideal se estiver a usar o mesmo telemóvel: gera um código de 8 dígitos para digitar em Aparelhos conectados → Conectar com número de telefone.
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={pairingPhone}
                    onChange={(e) => setPairingPhone(e.target.value)}
                    placeholder="Ex: 258847877405"
                    className="flex-1 px-3 py-2 text-sm bg-white border border-[#d0d1d2] rounded focus:outline-none focus:border-[#171a20]"
                  />
                  <button
                    type="button"
                    disabled={loadingQr || !pairingPhone.trim()}
                    onClick={() => loadEvolutionStatus(pairingPhone)}
                    className="px-4 py-2 bg-[#3e6ae1] text-white rounded text-xs font-medium hover:bg-[#3457b2] disabled:opacity-50"
                  >
                    {loadingQr ? 'A gerar código...' : 'Gerar Código'}
                  </button>
                </div>
                {evoStatus.pairingCode && (
                  <div className="p-3 bg-white border border-[#e2e3e3] rounded text-center">
                    <span className="text-xs text-[#5c5e62] block">Código de pareamento:</span>
                    <span className="text-xl font-mono font-semibold tracking-widest text-[#171a20]">
                      {evoStatus.pairingCode}
                    </span>
                  </div>
                )}
                {pairingDebug.length > 0 && !evoStatus.pairingCode && (
                  <div className="p-3 bg-white border border-[#e2e3e3] rounded text-[11px] font-mono text-[#5c5e62] space-y-1">
                    <p className="font-sans font-semibold text-[#171a20]">
                      Logs de captura (Evolution API):
                    </p>
                    {pairingDebug.map((step, i) => (
                      <div key={i}>{step}</div>
                    ))}
                    {evoStatus.error && (
                      <div className="text-red-600">erro: {evoStatus.error}</div>
                    )}
                  </div>
                )}
              </div>

              {!evoStatus.qrcode && !evoStatus.pairingCode && (
                <div className="p-4 rounded bg-[#f4f4f4] text-xs text-[#5c5e62]">
                  Estado atual: <strong>{evoStatus.state}</strong>
                  {evoStatus.error ? ` — ${evoStatus.error}` : ''}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* SUB-ABA 5: PUBLICAR STATUS / FEED */}
      {subTab === 'status' && (
        <form
          onSubmit={handlePublishStatus}
          className="bg-white rounded-md border border-[#e2e3e3] p-6 space-y-5"
        >
          <div>
            <h3 className="text-base font-medium tracking-tight text-[#171a20]">
              Publicar Status (Feed) no WhatsApp
            </h3>
            <p className="text-xs text-[#5c5e62] mt-0.5">
              Publique atualizações de texto ou imagem diretamente nos seus Status do WhatsApp a partir do painel web.
            </p>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setStatusType('text')}
              className={`px-4 py-2 rounded text-xs font-medium ${
                statusType === 'text' ? 'bg-[#171a20] text-white' : 'bg-[#f4f4f4] text-[#393c41]'
              }`}
            >
              Status de Texto
            </button>
            <button
              type="button"
              onClick={() => setStatusType('image')}
              className={`px-4 py-2 rounded text-xs font-medium ${
                statusType === 'image' ? 'bg-[#171a20] text-white' : 'bg-[#f4f4f4] text-[#393c41]'
              }`}
            >
              Status com Imagem
            </button>
          </div>

          {statusType === 'text' ? (
            <div className="space-y-3">
              <textarea
                rows={4}
                value={statusText}
                onChange={(e) => setStatusText(e.target.value)}
                placeholder="Escreva o texto do seu Status..."
                className="w-full px-3 py-2 text-sm border border-[#d0d1d2] rounded focus:outline-none focus:border-[#171a20]"
              />
              <div className="flex items-center gap-3">
                <label className="text-xs text-[#5c5e62]">Cor de fundo:</label>
                <input
                  type="color"
                  value={statusBgColor}
                  onChange={(e) => setStatusBgColor(e.target.value)}
                  className="w-8 h-8 rounded border border-[#d0d1d2] cursor-pointer"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const reader = new FileReader();
                  reader.onload = () => setStatusImageBase64(String(reader.result || ''));
                  reader.readAsDataURL(f);
                }}
                className="text-xs"
              />
              {statusImageBase64 && (
                <img
                  src={statusImageBase64}
                  alt="Prévia Status"
                  className="max-h-48 rounded border border-[#e2e3e3]"
                />
              )}
              <input
                type="text"
                value={statusCaption}
                onChange={(e) => setStatusCaption(e.target.value)}
                placeholder="Legenda opcional..."
                className="w-full px-3 py-2 text-sm border border-[#d0d1d2] rounded focus:outline-none focus:border-[#171a20]"
              />
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={
                publishingStatus ||
                (statusType === 'text' ? !statusText.trim() : !statusImageBase64)
              }
              className="px-5 py-2.5 bg-[#3e6ae1] text-white rounded text-sm font-medium hover:bg-[#3457b2] disabled:opacity-50"
            >
              {publishingStatus ? 'A publicar...' : 'Publicar Status'}
            </button>
          </div>
        </form>
      )}

      {/* SUB-ABA 3: CONFIGURAÇÃO E FAQ */}
      {subTab === 'config' && config && (
        <form
          onSubmit={handleSaveConfig}
          className="bg-white rounded-xl border border-[#e5e5e5] p-6 space-y-5"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-[#171a20]">
                Configuração do Agente WhatsApp
              </h3>
              <p className="text-xs text-[#5c5e62]">
                Ajuste o comportamento, tempo de agrupamento (debounce) e FAQ extra sem mexer no código.
              </p>
            </div>
            <label className="flex items-center gap-2 text-sm font-medium text-[#171a20] cursor-pointer">
              <input
                type="checkbox"
                checked={config.enabled}
                onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
                className="w-4 h-4"
              />
              Bot Ativo
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#393c41] mb-1">
                Nome do Assistente
              </label>
              <input
                type="text"
                value={config.agentName}
                onChange={(e) => setConfig({ ...config, agentName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#d0d1d2] rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#393c41] mb-1">
                Debounce para agrupar mensagens seguidas (ms)
              </label>
              <input
                type="number"
                min={0}
                max={15000}
                step={500}
                value={config.debounceMs}
                onChange={(e) =>
                  setConfig({ ...config, debounceMs: Number(e.target.value) || 0 })
                }
                className="w-full px-3 py-2 text-sm border border-[#d0d1d2] rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#393c41] mb-1">
              Palavras-chave para transferência imediata para humano (separadas por vírgula)
            </label>
            <input
              type="text"
              value={keywordsInput}
              onChange={(e) => setKeywordsInput(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#d0d1d2] rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#393c41] mb-1">
              Instruções de Personalidade & Tom de Voz
            </label>
            <textarea
              rows={6}
              value={config.systemInstructions}
              onChange={(e) => setConfig({ ...config, systemInstructions: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-[#d0d1d2] rounded-lg font-mono text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#393c41] mb-1">
              FAQ Extra / Promoções / Regras Temporárias
            </label>
            <textarea
              rows={4}
              value={config.extraFaq}
              onChange={(e) => setConfig({ ...config, extraFaq: e.target.value })}
              placeholder="Ex: Promoção de Natal com 15% de desconto usando cupão NATAL15..."
              className="w-full px-3 py-2 text-sm border border-[#d0d1d2] rounded-lg"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingConfig}
              className="px-5 py-2.5 bg-[#171a20] text-white rounded-lg text-sm font-medium disabled:opacity-50"
            >
              {savingConfig ? 'A guardar...' : 'Guardar Configuração'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
