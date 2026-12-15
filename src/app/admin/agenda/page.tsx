'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Bell,
  BellRing,
  Calendar as CalendarIcon,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Edit,
  ExternalLink,
  List,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  Search,
  Trash2,
  User as UserIcon,
  Video,
  AlertTriangle,
  X,
  Building2,
  Loader2,
  Globe,
  Flag,
  Briefcase,
  BarChart3,
  TrendingUp,
  Award,
  CalendarClock,
} from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import PageLoader from '@/components/PageLoader';
import ConfirmModal from '@/components/ConfirmModal';
import Toast from '@/components/Toast';

type MeetingCategory = 'reuniao_empresarial' | 'alinhamento' | 'proposta' | 'suporte' | 'outro';
type MeetingType = 'online' | 'presencial' | 'telefone' | 'whatsapp';
type MeetingStatus = 'agendada' | 'confirmada' | 'concluida' | 'cancelada' | 'adiada' | 'adiantada';
type MeetingPriority = 'baixa' | 'normal' | 'alta' | 'urgente';
type ReminderStatus = 'pending' | 'processing' | 'sent' | 'skipped' | 'cancelled' | 'failed';
type MeetingOutcomeFeedback =
  | 'sucesso'
  | 'atrasou_cliente'
  | 'atrasou_admin'
  | 'nao_compareceu'
  | 'parcial';

interface MeetingReminderItem {
  id: string;
  offsetMinutes: number;
  label: string;
  scheduledFor: string;
  status: ReminderStatus;
  sentAt?: string;
  channels?: string[];
  errorMessage?: string;
}

interface ClientMeetingItem {
  id: string;
  title: string;
  meetingCategory?: MeetingCategory;
  clientName: string;
  clientNationality?: string;
  clientEmail?: string;
  clientPhone?: string;
  clientCompany?: string;
  clientWebsite?: string;
  scheduledAt: string;
  timePending?: boolean;
  timezone?: string;
  durationMinutes: number;
  meetingType: MeetingType;
  locationOrLink?: string;
  status: MeetingStatus;
  priority: MeetingPriority;
  reminderMinutesBefore: number;
  reminderSent?: boolean;
  notes?: string;
  outcomeNotes?: string;
  outcomeFeedback?: MeetingOutcomeFeedback;
  rescheduleCount?: number;
  rescheduleHistory?: Array<{
    fromDate: string;
    toDate: string;
    direction?: 'adiada' | 'adiantada';
    reason?: string;
    changedAt: string;
  }>;
  reminders?: MeetingReminderItem[];
}

interface ReportData {
  totalMeetings: number;
  completedCount: number;
  cancelledCount: number;
  postponedCount: number;
  advancedCount: number;
  overdueCount: number;
  timePendingCount: number;
  activeCount: number;
  successRate: number;
  punctualityRate: number;
  healthStatus: 'excelente' | 'bom' | 'atencao';
  headline: string;
  recommendations: string[];
  feedbackCounts: {
    sucesso: number;
    atrasou_cliente: number;
    atrasou_admin: number;
    nao_compareceu: number;
    parcial: number;
    sem_feedback: number;
  };
  overdueMeetings: Array<{
    id: string;
    title: string;
    clientName: string;
    clientCompany?: string;
    scheduledAt: string;
    minutesOverdue: number;
  }>;
  delayedFeedbackMeetings: Array<{
    id: string;
    title: string;
    clientName: string;
    clientCompany?: string;
    scheduledAt: string;
    outcomeFeedback: string;
  }>;
  reminderStats: {
    pending: number;
    sent: number;
    cancelled: number;
    skipped: number;
    failed: number;
  };
}

interface ClientSuggestion {
  name: string;
  email?: string;
  phone?: string;
  source: string;
}

interface SummaryData {
  todayCount: number;
  upcoming24hCount: number;
  overdueCount: number;
  completedCount: number;
  totalActive: number;
}

const MAPUTO_TZ = 'Africa/Maputo';

const CATEGORY_CONFIG: Record<MeetingCategory, string> = {
  reuniao_empresarial: 'Reunião Empresarial',
  alinhamento: 'Alinhamento',
  proposta: 'Apresentação de Proposta',
  suporte: 'Suporte Técnico',
  outro: 'Outro Compromisso',
};

const STATUS_CONFIG: Record<MeetingStatus, { label: string; badge: string }> = {
  agendada: { label: 'Agendada', badge: 'bg-blue-100 text-blue-800 border-blue-200' },
  confirmada: { label: 'Confirmada', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  adiada: { label: 'Adiada', badge: 'bg-amber-100 text-amber-800 border-amber-200' },
  adiantada: { label: 'Adiantada', badge: 'bg-cyan-100 text-cyan-800 border-cyan-200' },
  concluida: { label: 'Concluída', badge: 'bg-slate-100 text-slate-700 border-slate-200' },
  cancelada: { label: 'Cancelada', badge: 'bg-red-100 text-red-700 border-red-200' },
};

const PRIORITY_CONFIG: Record<MeetingPriority, { label: string; badge: string }> = {
  baixa: { label: 'Baixa', badge: 'bg-slate-100 text-slate-600' },
  normal: { label: 'Normal', badge: 'bg-indigo-50 text-indigo-700' },
  alta: { label: 'Alta', badge: 'bg-orange-100 text-orange-800' },
  urgente: { label: 'Urgente', badge: 'bg-red-100 text-red-800 font-bold' },
};

const TYPE_CONFIG: Record<MeetingType, { label: string; icon: React.ReactNode }> = {
  online: { label: 'Online (Vídeo)', icon: <Video className="h-3.5 w-3.5 text-blue-600" /> },
  presencial: { label: 'Presencial', icon: <MapPin className="h-3.5 w-3.5 text-rose-600" /> },
  telefone: { label: 'Telefone', icon: <Phone className="h-3.5 w-3.5 text-indigo-600" /> },
  whatsapp: { label: 'WhatsApp', icon: <MessageCircle className="h-3.5 w-3.5 text-emerald-600" /> },
};

const REMINDER_STATUS_BADGE: Record<ReminderStatus, { label: string; cls: string }> = {
  pending: { label: 'Programado', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  processing: { label: 'A enviar...', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  sent: { label: 'Enviado', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  skipped: { label: 'Janela passada', cls: 'bg-slate-100 text-slate-500 border-slate-200' },
  cancelled: { label: 'Cancelado', cls: 'bg-red-50 text-red-600 border-red-200' },
  failed: { label: 'Falhou', cls: 'bg-red-100 text-red-800 border-red-300' },
};

const FEEDBACK_LABELS: Record<MeetingOutcomeFeedback, { label: string; cls: string }> = {
  sucesso: { label: 'Sucesso no horário', cls: 'bg-emerald-100 text-emerald-800' },
  atrasou_cliente: { label: 'Cliente atrasou', cls: 'bg-amber-100 text-amber-800' },
  atrasou_admin: { label: 'Eu atrasei', cls: 'bg-orange-100 text-orange-800' },
  nao_compareceu: { label: 'Não compareceu', cls: 'bg-red-100 text-red-800' },
  parcial: { label: 'Realizada parcialmente', cls: 'bg-blue-100 text-blue-800' },
};

function toMaputoDateTimeInputValue(dateInput: Date | string): string {
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: MAPUTO_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

function formatDateTimePT(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleString('pt-PT', {
    timeZone: MAPUTO_TZ,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatShortTimeMaputo(dateStr: string): string {
  return new Date(dateStr).toLocaleString('pt-PT', {
    timeZone: MAPUTO_TZ,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function sanitizePhoneForWhatsApp(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('258')) return digits;
  if (digits.length === 9 && (digits.startsWith('8') || digits.startsWith('2'))) {
    return `258${digits}`;
  }
  return digits;
}

function buildGoogleCalendarUrl(meeting: ClientMeetingItem): string {
  const start = new Date(meeting.scheduledAt);
  const end = new Date(start.getTime() + (meeting.durationMinutes || 30) * 60000);
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';

  const detailsParts = [
    `Participante: ${meeting.clientName}`,
    meeting.clientNationality ? `Nacionalidade: ${meeting.clientNationality}` : '',
    meeting.clientCompany ? `Empresa: ${meeting.clientCompany}` : '',
    meeting.clientWebsite ? `Website: ${meeting.clientWebsite}` : '',
    meeting.clientPhone ? `Telefone: ${meeting.clientPhone}` : '',
    meeting.clientEmail ? `Email: ${meeting.clientEmail}` : '',
    meeting.notes ? `\nPauta:\n${meeting.notes}` : '',
  ].filter(Boolean);

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${meeting.title} - ${meeting.clientName}`,
    dates: `${fmt(start)}/${fmt(end)}`,
    details: detailsParts.join('\n'),
    location: meeting.locationOrLink || meeting.meetingType,
    ctz: MAPUTO_TZ,
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function downloadIcsFile(meeting: ClientMeetingItem) {
  const start = new Date(meeting.scheduledAt);
  const end = new Date(start.getTime() + (meeting.durationMinutes || 30) * 60000);
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';

  const desc = [
    `Participante: ${meeting.clientName}`,
    meeting.clientCompany ? `Empresa: ${meeting.clientCompany}` : '',
    meeting.clientWebsite ? `Website: ${meeting.clientWebsite}` : '',
    meeting.notes ? `Notas: ${meeting.notes}` : '',
  ]
    .filter(Boolean)
    .join('\\n');

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//WEHOSTHERE//Agenda Admin//PT',
    'BEGIN:VEVENT',
    `UID:meeting-${meeting.id}@wehosthere.com`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(start)}`,
    `DTEND:${fmt(end)}`,
    `SUMMARY:${meeting.title} (${meeting.clientName})`,
    `DESCRIPTION:${desc}`,
    `LOCATION:${meeting.locationOrLink || meeting.meetingType}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT10M',
    'ACTION:DISPLAY',
    `DESCRIPTION:Lembrete de reunião com ${meeting.clientName}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `reuniao-${meeting.clientName.toLowerCase().replace(/\s+/g, '-')}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function AdminAgendaPage() {
  const [meetings, setMeetings] = useState<ClientMeetingItem[]>([]);
  const [clients, setClients] = useState<ClientSuggestion[]>([]);
  const [summary, setSummary] = useState<SummaryData>({
    todayCount: 0,
    upcoming24hCount: 0,
    overdueCount: 0,
    completedCount: 0,
    totalActive: 0,
  });
  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [rangeFilter, setRangeFilter] = useState<'all' | 'today' | 'upcoming' | 'past'>('all');
  const [viewMode, setViewMode] = useState<'list' | 'calendar' | 'reports'>('list');
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);

  const [showModal, setShowModal] = useState(false);
  const [expandedMeetingId, setExpandedMeetingId] = useState<string | null>(null);
  const [editingMeeting, setEditingMeeting] = useState<ClientMeetingItem | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<ClientMeetingItem | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleReason, setRescheduleReason] = useState('');
  const [rescheduling, setRescheduling] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ClientMeetingItem | null>(null);
  const [toast, setToast] = useState<{ show: boolean; message: string; type: 'success' | 'error' | 'info' }>({
    show: false,
    message: '',
    type: 'success',
  });

  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>('default');
  const alertedIdsRef = useRef<Set<string>>(new Set());
  const didMountRef = useRef(false);

  const [formData, setFormData] = useState({
    title: '',
    meetingCategory: 'reuniao_empresarial' as MeetingCategory,
    clientName: '',
    clientNationality: '',
    clientEmail: '',
    clientPhone: '',
    clientCompany: '',
    clientWebsite: '',
    scheduledAt: '',
    timePending: false,
    durationMinutes: 30,
    meetingType: 'online' as MeetingType,
    locationOrLink: '',
    status: 'agendada' as MeetingStatus,
    priority: 'normal' as MeetingPriority,
    notes: '',
    outcomeNotes: '',
    outcomeFeedback: 'sucesso' as MeetingOutcomeFeedback,
  });

  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setNotifPermission(Notification.permission);
    } else {
      setNotifPermission('unsupported');
    }
  }, []);

  const loadMeetings = useCallback(async (withClients = false) => {
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (rangeFilter !== 'all') params.set('range', rangeFilter);
      if (search.trim()) params.set('search', search.trim());
      if (withClients) params.set('includeClients', 'true');

      const res = await fetch(`/api/admin/meetings?${params.toString()}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Erro ao carregar agenda');
      }
      setMeetings(data.meetings || []);
      if (data.summary) setSummary(data.summary);
      if (data.report) setReport(data.report);
      if (data.clients) setClients(data.clients);
    } catch (err: any) {
      setToast({
        show: true,
        message: err?.message || 'Erro ao carregar reuniões',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, rangeFilter, search]);

  useEffect(() => {
    loadMeetings(true);
  }, []);

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    const timer = setTimeout(() => {
      loadMeetings(false);
    }, 220);
    return () => clearTimeout(timer);
  }, [statusFilter, rangeFilter, search, loadMeetings]);

  // Verificação periódica no navegador para alertar reuniões a 10 min ou menos
  useEffect(() => {
    const checkImminent = () => {
      if (typeof window === 'undefined' || !('Notification' in window)) return;
      if (Notification.permission !== 'granted') return;

      const now = Date.now();
      for (const m of meetings) {
        if (
          m.status !== 'agendada' &&
          m.status !== 'confirmada' &&
          m.status !== 'adiada' &&
          m.status !== 'adiantada'
        )
          continue;
        if (m.timePending) continue;
        if (alertedIdsRef.current.has(m.id)) continue;

        const diffMin = (new Date(m.scheduledAt).getTime() - now) / 60000;
        if (diffMin >= -5 && diffMin <= 15) {
          alertedIdsRef.current.add(m.id);
          new Notification(`⏰ Reunião em breve: ${m.title}`, {
            body: `Participante: ${m.clientName} (${Math.max(Math.round(diffMin), 0)} min)`,
            icon: '/mascote-transparent.png',
          });
        }
      }
    };

    checkImminent();
    const interval = setInterval(checkImminent, 60000);
    return () => clearInterval(interval);
  }, [meetings]);

  const requestBrowserNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setToast({ show: true, message: 'Este navegador não suporta notificações.', type: 'info' });
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
    if (perm === 'granted') {
      setToast({ show: true, message: 'Alertas do navegador ativados!', type: 'success' });
    } else {
      setToast({ show: true, message: 'Permissão de notificação negada no navegador.', type: 'error' });
    }
  };

  const openCreateModal = (defaultDate?: Date) => {
    const baseDate = defaultDate ? new Date(defaultDate) : new Date(Date.now() + 60 * 60 * 1000);
    if (defaultDate) {
      baseDate.setHours(10, 0, 0, 0);
    } else {
      baseDate.setMinutes(0, 0, 0);
    }

    setEditingMeeting(null);
    setFormData({
      title: '',
      meetingCategory: 'reuniao_empresarial',
      clientName: '',
      clientNationality: '',
      clientEmail: '',
      clientPhone: '',
      clientCompany: '',
      clientWebsite: '',
      scheduledAt: toMaputoDateTimeInputValue(baseDate),
      timePending: false,
      durationMinutes: 30,
      meetingType: 'online',
      locationOrLink: '',
      status: 'agendada',
      priority: 'normal',
      notes: '',
      outcomeNotes: '',
      outcomeFeedback: 'sucesso',
    });
    setShowModal(true);
  };

  const openRescheduleModal = (meeting: ClientMeetingItem) => {
    setRescheduleTarget(meeting);
    setRescheduleDate(toMaputoDateTimeInputValue(meeting.scheduledAt));
    setRescheduleReason('');
  };

  const applyQuickOffset = (days: number, hours = 0) => {
    const base = rescheduleDate
      ? new Date(`${rescheduleDate.length === 16 ? `${rescheduleDate}:00` : rescheduleDate}+02:00`)
      : new Date();
    if (days !== 0) base.setDate(base.getDate() + days);
    if (hours !== 0) base.setHours(base.getHours() + hours);
    setRescheduleDate(toMaputoDateTimeInputValue(base));
  };

  const handleRescheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget || !rescheduleDate) return;

    setRescheduling(true);
    try {
      const scheduledWithTz =
        rescheduleDate.length === 16 ? `${rescheduleDate}:00+02:00` : `${rescheduleDate}+02:00`;
      const nextMs = new Date(scheduledWithTz).getTime();
      const prevMs = new Date(rescheduleTarget.scheduledAt).getTime();
      const nextStatus: MeetingStatus = nextMs < prevMs ? 'adiantada' : 'adiada';

      const res = await fetch(`/api/admin/meetings/${rescheduleTarget.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scheduledAt: scheduledWithTz,
          status: nextStatus,
          timePending: false,
          rescheduleReason: rescheduleReason.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Erro ao remarcar reunião');
      }

      setToast({
        show: true,
        message:
          nextStatus === 'adiantada'
            ? 'Reunião adiantada e 5 lembretes recalculados automaticamente!'
            : 'Reunião adiada e 5 lembretes recalculados automaticamente!',
        type: 'success',
      });
      setRescheduleTarget(null);
      await loadMeetings(false);
    } catch (err: any) {
      setToast({
        show: true,
        message: err?.message || 'Erro ao remarcar reunião',
        type: 'error',
      });
    } finally {
      setRescheduling(false);
    }
  };

  const openEditModal = (meeting: ClientMeetingItem) => {
    setEditingMeeting(meeting);
    setFormData({
      title: meeting.title,
      meetingCategory: meeting.meetingCategory || 'reuniao_empresarial',
      clientName: meeting.clientName,
      clientNationality: meeting.clientNationality || '',
      clientEmail: meeting.clientEmail || '',
      clientPhone: meeting.clientPhone || '',
      clientCompany: meeting.clientCompany || '',
      clientWebsite: meeting.clientWebsite || '',
      scheduledAt: toMaputoDateTimeInputValue(meeting.scheduledAt),
      timePending: Boolean(meeting.timePending),
      durationMinutes: meeting.durationMinutes || 30,
      meetingType: meeting.meetingType || 'online',
      locationOrLink: meeting.locationOrLink || '',
      status: meeting.status,
      priority: meeting.priority || 'normal',
      notes: meeting.notes || '',
      outcomeNotes: meeting.outcomeNotes || '',
      outcomeFeedback: meeting.outcomeFeedback || 'sucesso',
    });
    setShowModal(true);
  };

  const handleClientPick = (selectedName: string) => {
    const match = clients.find(
      (c) =>
        c.name.toLowerCase() === selectedName.toLowerCase() ||
        (c.email && c.email.toLowerCase() === selectedName.toLowerCase())
    );
    if (match) {
      setFormData((prev) => ({
        ...prev,
        clientName: match.name,
        clientEmail: match.email || prev.clientEmail,
        clientPhone: match.phone || prev.clientPhone,
      }));
    } else {
      setFormData((prev) => ({ ...prev, clientName: selectedName }));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim() || !formData.clientName.trim() || !formData.scheduledAt) {
      setToast({
        show: true,
        message: 'Preencha o título, nome do participante e data/hora.',
        type: 'error',
      });
      return;
    }

    setSaving(true);
    try {
      // Enviar com offset explícito de Africa/Maputo (+02:00)
      const scheduledWithMaputoTz =
        formData.scheduledAt.length === 16
          ? `${formData.scheduledAt}:00+02:00`
          : `${formData.scheduledAt}+02:00`;

      const payload = {
        ...formData,
        scheduledAt: scheduledWithMaputoTz,
      };

      const url = editingMeeting
        ? `/api/admin/meetings/${editingMeeting.id}`
        : '/api/admin/meetings';
      const method = editingMeeting ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Erro ao guardar compromisso');
      }

      setToast({
        show: true,
        message: editingMeeting
          ? 'Compromisso e lembretes atualizados com sucesso!'
          : 'Compromisso agendado! Lembretes automáticos (24h, 10h, 5h, 1h, 10m) programados.',
        type: 'success',
      });
      setShowModal(false);
      await loadMeetings(false);
    } catch (err: any) {
      setToast({
        show: true,
        message: err?.message || 'Erro ao guardar compromisso',
        type: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatus = async (meeting: ClientMeetingItem, newStatus: MeetingStatus) => {
    try {
      const res = await fetch(`/api/admin/meetings/${meeting.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Erro ao atualizar estado');
      }
      setToast({
        show: true,
        message: `Estado alterado para "${STATUS_CONFIG[newStatus].label}".`,
        type: 'success',
      });
      await loadMeetings(false);
    } catch (err: any) {
      setToast({
        show: true,
        message: err?.message || 'Erro ao atualizar estado',
        type: 'error',
      });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await fetch(`/api/admin/meetings/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Erro ao eliminar compromisso');
      }
      setToast({ show: true, message: 'Compromisso e lembretes removidos.', type: 'success' });
      setDeleteTarget(null);
      await loadMeetings(false);
    } catch (err: any) {
      setToast({
        show: true,
        message: err?.message || 'Erro ao eliminar compromisso',
        type: 'error',
      });
    }
  };

  // Reuniões urgentes (próximas 2 horas ou atrasadas ainda ativas)
  const urgentAlerts = useMemo(() => {
    const now = Date.now();
    const twoHours = now + 2 * 60 * 60 * 1000;
    return meetings.filter((m) => {
      if (
        m.status !== 'agendada' &&
        m.status !== 'confirmada' &&
        m.status !== 'adiada' &&
        m.status !== 'adiantada'
      )
        return false;
      if (m.timePending) return false;
      const t = new Date(m.scheduledAt).getTime();
      return t <= twoHours;
    });
  }, [meetings]);

  // Dados do calendário mensal
  const calendarDays = useMemo(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const firstDayOfMonth = new Date(year, month, 1);
    const startWeekday = firstDayOfMonth.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells: Array<{ date: Date | null; key: string; items: ClientMeetingItem[] }> = [];
    for (let i = 0; i < startWeekday; i++) {
      cells.push({ date: null, key: `empty-${i}`, items: [] });
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(year, month, day);
      const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const items = meetings.filter((m) => {
        const localStr = toMaputoDateTimeInputValue(m.scheduledAt).slice(0, 10);
        return localStr === key;
      });
      cells.push({ date: d, key, items });
    }
    return cells;
  }, [calendarMonth, meetings]);

  const visibleMeetings = useMemo(() => {
    if (viewMode === 'calendar' && selectedDayKey) {
      return meetings.filter((m) => {
        return toMaputoDateTimeInputValue(m.scheduledAt).slice(0, 10) === selectedDayKey;
      });
    }
    return meetings;
  }, [meetings, viewMode, selectedDayKey]);

  if (loading) {
    return <PageLoader message="A carregar agenda de compromissos..." />;
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Painel Admin</span>
            </Link>
            <div className="h-5 w-px bg-slate-200 hidden sm:block" />
            <div className="hidden sm:block">
              <BrandLogo logoHeightClass="h-6" />
            </div>
            <div>
              <h1 className="text-base sm:text-xl font-bold text-slate-900 flex items-center gap-2">
                <CalendarIcon className="h-5 w-5 text-blue-600" />
                Agenda &amp; Compromissos
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500">
                Lembretes automáticos (24h, 10h, 5h, 1h e 10min antes) • Fuso: Africa/Maputo
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {notifPermission !== 'granted' && notifPermission !== 'unsupported' && (
              <button
                type="button"
                onClick={requestBrowserNotifications}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition cursor-pointer"
              >
                <BellRing className="h-4 w-4" />
                <span className="hidden sm:inline">Ativar Alertas</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Novo Compromisso</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-3 sm:px-6 py-5 space-y-5">
        {/* Alerta de reuniões iminentes ou atrasadas */}
        {urgentAlerts.length > 0 && (
          <div className="bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-amber-100 text-amber-700 shrink-0">
                <Bell className="h-5 w-5 animate-pulse" />
              </div>
              <div className="flex-1 min-w-0">
                <h2 className="text-sm font-bold text-amber-950">
                  Atenção: {urgentAlerts.length} compromisso(s) próximo(s) ou pendente(s)
                </h2>
                <div className="mt-2 space-y-1.5">
                  {urgentAlerts.slice(0, 3).map((m) => {
                    const diffMin = Math.round((new Date(m.scheduledAt).getTime() - Date.now()) / 60000);
                    const isOverdue = diffMin < 0;
                    return (
                      <div
                        key={m.id}
                        className="flex flex-wrap items-center justify-between gap-2 text-xs bg-white/80 px-3 py-2 rounded-xl border border-amber-200/70"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                              isOverdue ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {isOverdue ? `Atrasada (${Math.abs(diffMin)}m)` : `Em ${diffMin} min`}
                          </span>
                          <span className="font-semibold text-slate-900 truncate">{m.title}</span>
                          <span className="text-slate-600">• {m.clientName}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleQuickStatus(m, 'concluida')}
                            className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
                          >
                            Concluir
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(m)}
                            className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                          >
                            Editar / Adiar
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Cards de resumo */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
            <p className="text-xs font-medium text-slate-500">Compromissos Hoje</p>
            <p className="text-2xl font-extrabold text-blue-600 mt-1">{summary.todayCount}</p>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
            <p className="text-xs font-medium text-slate-500">Próximas 24h</p>
            <p className="text-2xl font-extrabold text-indigo-600 mt-1">{summary.upcoming24hCount}</p>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
            <p className="text-xs font-medium text-slate-500">Atrasados / Pendentes</p>
            <p className={`text-2xl font-extrabold mt-1 ${summary.overdueCount > 0 ? 'text-red-600' : 'text-slate-700'}`}>
              {summary.overdueCount}
            </p>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
            <p className="text-xs font-medium text-slate-500">Concluídos</p>
            <p className="text-2xl font-extrabold text-emerald-600 mt-1">{summary.completedCount}</p>
          </div>
        </div>

        {/* Barra de filtros e alternância de vista */}
        <div className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 shadow-2xs space-y-3">
          <div className="flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Pesquisar por participante, empresa, website, título ou notas..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="all">Todos os estados</option>
                <option value="agendada">Agendada</option>
                <option value="confirmada">Confirmada</option>
                <option value="adiada">Adiada</option>
                <option value="adiantada">Adiantada</option>
                <option value="concluida">Concluída</option>
                <option value="cancelada">Cancelada</option>
              </select>

              <div className="inline-flex rounded-xl border border-slate-200 p-0.5 bg-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('list');
                    setSelectedDayKey(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    viewMode === 'list' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <List className="h-3.5 w-3.5" />
                  Lista
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('calendar')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    viewMode === 'calendar' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <CalendarIcon className="h-3.5 w-3.5" />
                  Calendário
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('reports')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    viewMode === 'reports' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  Relatórios
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'Todos' },
                { id: 'today', label: 'Hoje' },
                { id: 'upcoming', label: 'Próximos' },
                { id: 'past', label: 'Passados' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRangeFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  rangeFilter === tab.id
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Vista Relatórios & Feedback */}
        {viewMode === 'reports' && report && (
          <div className="space-y-4">
            {/* Diagnóstico Geral */}
            <div
              className={`rounded-2xl border p-5 shadow-2xs ${
                report.healthStatus === 'excelente'
                  ? 'bg-gradient-to-r from-emerald-50 to-teal-50 border-emerald-200'
                  : report.healthStatus === 'bom'
                  ? 'bg-gradient-to-r from-blue-50 to-indigo-50 border-blue-200'
                  : 'bg-gradient-to-r from-amber-50 to-red-50 border-amber-200'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div
                    className={`p-2.5 rounded-xl shrink-0 ${
                      report.healthStatus === 'excelente'
                        ? 'bg-emerald-100 text-emerald-700'
                        : report.healthStatus === 'bom'
                        ? 'bg-blue-100 text-blue-700'
                        : 'bg-amber-100 text-amber-700'
                    }`}
                  >
                    <Award className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Diagnóstico da Agenda
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          report.healthStatus === 'excelente'
                            ? 'bg-emerald-600 text-white'
                            : report.healthStatus === 'bom'
                            ? 'bg-blue-600 text-white'
                            : 'bg-amber-600 text-white'
                        }`}
                      >
                        {report.healthStatus === 'excelente'
                          ? 'Excelente'
                          : report.healthStatus === 'bom'
                          ? 'Bom Ritmo'
                          : 'Atenção Necessária'}
                      </span>
                    </div>
                    <h2 className="text-base sm:text-lg font-bold text-slate-900 mt-1">
                      {report.headline}
                    </h2>
                    <ul className="mt-2 space-y-1 text-xs sm:text-sm text-slate-700">
                      {report.recommendations.map((rec, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <span className="text-blue-600 font-bold">•</span>
                          <span>{rec}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const headers = [
                      'Titulo',
                      'Participante',
                      'Empresa',
                      'Data_Hora_Maputo',
                      'Estado',
                      'Feedback',
                      'Notas_Resultado',
                    ];
                    const rows = meetings.map((m) => [
                      `"${(m.title || '').replace(/"/g, '""')}"`,
                      `"${(m.clientName || '').replace(/"/g, '""')}"`,
                      `"${(m.clientCompany || '').replace(/"/g, '""')}"`,
                      `"${m.timePending ? 'Hora por marcar' : formatDateTimePT(m.scheduledAt)}"`,
                      `"${m.status}"`,
                      `"${m.outcomeFeedback ? FEEDBACK_LABELS[m.outcomeFeedback]?.label || m.outcomeFeedback : '-'}"`,
                      `"${(m.outcomeNotes || '').replace(/"/g, '""')}"`,
                    ]);
                    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
                    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `relatorio-agenda-${new Date().toISOString().slice(0, 10)}.csv`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 shadow-2xs shrink-0 cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  Exportar CSV
                </button>
              </div>
            </div>

            {/* Indicadores de Sucesso e Pontualidade */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-800 flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-emerald-600" />
                    Taxa de Sucesso (Conclusão)
                  </span>
                  <span className="text-xl font-extrabold text-emerald-600">
                    {report.successRate}%
                  </span>
                </div>
                <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full transition-all"
                    style={{ width: `${report.successRate}%` }}
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-center text-xs">
                  <div className="bg-slate-50 rounded-xl p-2">
                    <p className="text-slate-500">Concluídas</p>
                    <p className="font-bold text-emerald-700 text-sm">{report.completedCount}</p>
                  </div>
                  <div className="bg-slate-50 rounded-xl p-2">
                    <p className="text-slate-500">Adiadas</p>
                    <p className="font-bold text-amber-700 text-sm">{report.postponedCount}</p>
                  </div>
                  <div className="bg-slate-50 rounded-xl p-2">
                    <p className="text-slate-500">Adiantadas</p>
                    <p className="font-bold text-cyan-700 text-sm">{report.advancedCount ?? 0}</p>
                  </div>
                  <div className="bg-slate-50 rounded-xl p-2">
                    <p className="text-slate-500">Canceladas</p>
                    <p className="font-bold text-red-700 text-sm">{report.cancelledCount}</p>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-800 flex items-center gap-2">
                    <Clock className="h-4 w-4 text-blue-600" />
                    Índice de Pontualidade
                  </span>
                  <span className="text-xl font-extrabold text-blue-600">
                    {report.punctualityRate}%
                  </span>
                </div>
                <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-600 rounded-full transition-all"
                    style={{ width: `${report.punctualityRate}%` }}
                  />
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1 text-center text-xs">
                  <div className="bg-slate-50 rounded-xl p-2">
                    <p className="text-slate-500">Atrasadas</p>
                    <p className="font-bold text-red-700 text-sm">{report.overdueCount}</p>
                  </div>
                  <div className="bg-slate-50 rounded-xl p-2">
                    <p className="text-slate-500">Hora p/ marcar</p>
                    <p className="font-bold text-amber-700 text-sm">{report.timePendingCount}</p>
                  </div>
                  <div className="bg-slate-50 rounded-xl p-2">
                    <p className="text-slate-500">Ativas</p>
                    <p className="font-bold text-blue-700 text-sm">{report.activeCount}</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Feedback Pós-Reunião & Lembretes */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
                <h3 className="text-sm font-bold text-slate-900">
                  Feedback das Reuniões Realizadas
                </h3>
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                    <span className="text-slate-700">Sucesso no horário</span>
                    <span className="font-bold text-emerald-700">
                      {report.feedbackCounts.sucesso + report.feedbackCounts.sem_feedback}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                    <span className="text-slate-700">Cliente atrasou</span>
                    <span className="font-bold text-amber-700">
                      {report.feedbackCounts.atrasou_cliente}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                    <span className="text-slate-700">Eu atrasei</span>
                    <span className="font-bold text-orange-700">
                      {report.feedbackCounts.atrasou_admin}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                    <span className="text-slate-700">Não compareceu</span>
                    <span className="font-bold text-red-700">
                      {report.feedbackCounts.nao_compareceu}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5">
                    <span className="text-slate-700">Realizada parcialmente</span>
                    <span className="font-bold text-blue-700">
                      {report.feedbackCounts.parcial}
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
                <h3 className="text-sm font-bold text-slate-900">
                  Histórico do Sistema de Lembretes
                </h3>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="p-3 rounded-xl bg-blue-50 border border-blue-100">
                    <p className="text-blue-700 font-medium">Programados</p>
                    <p className="text-xl font-extrabold text-blue-900 mt-0.5">
                      {report.reminderStats.pending}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-100">
                    <p className="text-emerald-700 font-medium">Enviados</p>
                    <p className="text-xl font-extrabold text-emerald-900 mt-0.5">
                      {report.reminderStats.sent}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-slate-600 font-medium">Cancelados</p>
                    <p className="text-xl font-extrabold text-slate-800 mt-0.5">
                      {report.reminderStats.cancelled}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-red-50 border border-red-100">
                    <p className="text-red-700 font-medium">Falhas</p>
                    <p className="text-xl font-extrabold text-red-900 mt-0.5">
                      {report.reminderStats.failed}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Lista de atrasos sem fecho */}
            {report.overdueMeetings.length > 0 && (
              <div className="bg-white rounded-2xl border border-red-200 p-5 shadow-2xs space-y-3">
                <h3 className="text-sm font-bold text-red-800 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4" />
                  Compromissos Atrasados / Sem Fecho ({report.overdueMeetings.length})
                </h3>
                <div className="space-y-2">
                  {report.overdueMeetings.map((om) => (
                    <div
                      key={om.id}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs bg-red-50/50 border border-red-100 rounded-xl px-3 py-2"
                    >
                      <div>
                        <span className="font-bold text-slate-900">{om.title}</span>{' '}
                        <span className="text-slate-600">
                          • {om.clientName}
                          {om.clientCompany ? ` (${om.clientCompany})` : ''}
                        </span>
                        <span className="ml-2 text-red-700 font-semibold">
                          ({formatDateTimePT(om.scheduledAt)})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const found = meetings.find((m) => m.id === om.id);
                          if (found) {
                            openEditModal(found);
                          } else {
                            setStatusFilter('all');
                            setRangeFilter('all');
                            setSearch(om.title);
                            setViewMode('list');
                            setToast({
                              show: true,
                              message: 'Filtros limpos para mostrar o compromisso atrasado.',
                              type: 'info',
                            });
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white border border-red-200 text-red-700 font-semibold hover:bg-red-50 cursor-pointer"
                      >
                        Atualizar / Registar Feedback
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Vista Calendário */}
        {viewMode === 'calendar' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-slate-900 capitalize">
                {calendarMonth.toLocaleString('pt-PT', { month: 'long', year: 'numeric' })}
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setCalendarMonth(
                      new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1)
                    )
                  }
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    setCalendarMonth(new Date(now.getFullYear(), now.getMonth(), 1));
                  }}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
                >
                  Hoje
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCalendarMonth(
                      new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1)
                    )
                  }
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 cursor-pointer"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-slate-500 mb-1.5">
              {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {calendarDays.map((cell) => {
                if (!cell.date) {
                  return <div key={cell.key} className="min-h-[76px] bg-slate-50/50 rounded-xl" />;
                }
                const todayKey = toMaputoDateTimeInputValue(new Date()).slice(0, 10);
                const isToday = cell.key === todayKey;
                const isSelected = selectedDayKey === cell.key;

                return (
                  <div
                    key={cell.key}
                    onClick={() => setSelectedDayKey(isSelected ? null : cell.key)}
                    className={`group min-h-[76px] p-1.5 rounded-xl border text-left transition cursor-pointer ${
                      isSelected
                        ? 'border-blue-500 bg-blue-50/60 ring-1 ring-blue-500'
                        : isToday
                        ? 'border-blue-300 bg-blue-50/30'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-xs font-bold ${
                          isToday ? 'text-blue-600' : 'text-slate-700'
                        }`}
                      >
                        {cell.date.getDate()}
                      </span>
                      <button
                        type="button"
                        title="Agendar neste dia"
                        onClick={(e) => {
                          e.stopPropagation();
                          openCreateModal(cell.date!);
                        }}
                        className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 p-0.5 rounded bg-blue-100 text-blue-700 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                    <div className="mt-1 space-y-0.5">
                      {cell.items.slice(0, 2).map((item) => (
                        <div
                          key={item.id}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-medium truncate"
                        >
                          {toMaputoDateTimeInputValue(item.scheduledAt).slice(11, 16)}{' '}
                          {item.clientName}
                        </div>
                      ))}
                      {cell.items.length > 2 && (
                        <div className="text-[10px] text-slate-500 font-semibold px-1">
                          +{cell.items.length - 2} mais
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {selectedDayKey && (
              <div className="mt-3 flex items-center justify-between text-xs text-slate-600 bg-slate-50 px-3 py-2 rounded-xl">
                <span>
                  A mostrar compromissos de <strong>{selectedDayKey}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedDayKey(null)}
                  className="text-blue-600 font-semibold hover:underline cursor-pointer"
                >
                  Limpar seleção
                </button>
              </div>
            )}
          </div>
        )}

        {/* Lista de compromissos */}
        {viewMode !== 'reports' && visibleMeetings.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
            <CalendarIcon className="h-10 w-10 text-slate-300 mx-auto mb-3" />
            <h3 className="text-base font-bold text-slate-800">Nenhum compromisso encontrado</h3>
            <p className="text-sm text-slate-500 mt-1">
              Registe um novo compromisso para programar automaticamente os 5 lembretes (24h, 10h, 5h, 1h e 10m antes).
            </p>
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Novo Compromisso
            </button>
          </div>
        ) : viewMode !== 'reports' ? (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/90 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">Data &amp; Hora (Maputo)</th>
                    <th className="py-3 px-4">Compromisso</th>
                    <th className="py-3 px-4">Participante / Empresa</th>
                    <th className="py-3 px-4">Formato &amp; Estado</th>
                    <th className="py-3 px-4">Lembretes (24h · 10h · 5h · 1h · 10m)</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                  {visibleMeetings.map((meeting) => {
                    const statusInfo = STATUS_CONFIG[meeting.status] || STATUS_CONFIG.agendada;
                    const priorityInfo = PRIORITY_CONFIG[meeting.priority] || PRIORITY_CONFIG.normal;
                    const typeInfo = TYPE_CONFIG[meeting.meetingType] || TYPE_CONFIG.online;
                    const categoryLabel =
                      CATEGORY_CONFIG[meeting.meetingCategory || 'reuniao_empresarial'] ||
                      'Reunião Empresarial';

                    const isPast = new Date(meeting.scheduledAt).getTime() < Date.now();
                    const isActive =
                      meeting.status === 'agendada' ||
                      meeting.status === 'confirmada' ||
                      meeting.status === 'adiada' ||
                      meeting.status === 'adiantada';
                    const isOverdue = isPast && isActive && !meeting.timePending;
                    const isExpanded = expandedMeetingId === meeting.id;
                    const hasUrl =
                      meeting.locationOrLink &&
                      (meeting.locationOrLink.startsWith('http://') ||
                        meeting.locationOrLink.startsWith('https://'));

                    const shortOffset = (m: number) =>
                      m >= 60 ? `${Math.round(m / 60)}h` : `${m}m`;

                    return (
                      <React.Fragment key={meeting.id}>
                        <tr
                          onClick={() =>
                            setExpandedMeetingId(isExpanded ? null : meeting.id)
                          }
                          className={`transition cursor-pointer ${
                            isOverdue
                              ? 'bg-red-50/40 hover:bg-red-50/70'
                              : isExpanded
                              ? 'bg-blue-50/30'
                              : 'hover:bg-slate-50/80'
                          }`}
                        >
                          {/* Data & Hora */}
                          <td className="py-3.5 px-4 align-top whitespace-nowrap">
                            <div className="font-bold text-slate-900">
                              {new Date(meeting.scheduledAt).toLocaleDateString('pt-PT', {
                                timeZone: MAPUTO_TZ,
                                weekday: 'short',
                                day: '2-digit',
                                month: '2-digit',
                                year: 'numeric',
                              })}
                            </div>
                            {meeting.timePending ? (
                              <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 text-amber-800">
                                <Clock className="h-3 w-3" />
                                Hora por marcar
                              </span>
                            ) : (
                              <div className="text-xs font-semibold text-indigo-700 mt-0.5 flex items-center gap-1">
                                <Clock className="h-3 w-3" />
                                {toMaputoDateTimeInputValue(meeting.scheduledAt).slice(11, 16)}{' '}
                                <span className="text-slate-400 font-normal">
                                  ({meeting.durationMinutes}m)
                                </span>
                              </div>
                            )}
                          </td>

                          {/* Compromisso */}
                          <td className="py-3.5 px-4 align-top max-w-[260px]">
                            <div className="font-bold text-slate-900 leading-snug">
                              {meeting.title}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-purple-50 text-purple-800 border border-purple-200/70">
                                <Briefcase className="h-2.5 w-2.5" />
                                {categoryLabel}
                              </span>
                              <span
                                className={`text-[10px] px-2 py-0.5 rounded-md font-semibold ${priorityInfo.badge}`}
                              >
                                {priorityInfo.label}
                              </span>
                            </div>
                          </td>

                          {/* Participante & Empresa */}
                          <td className="py-3.5 px-4 align-top max-w-[240px]">
                            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                              <UserIcon className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                              <span className="truncate">{meeting.clientName}</span>
                            </div>
                            <div className="text-xs text-slate-600 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              {meeting.clientCompany && (
                                <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                                  <Building2 className="h-3 w-3 text-slate-400" />
                                  {meeting.clientCompany}
                                </span>
                              )}
                              {meeting.clientNationality && (
                                <span className="inline-flex items-center gap-1 text-slate-500">
                                  <Flag className="h-3 w-3 text-slate-400" />
                                  {meeting.clientNationality}
                                </span>
                              )}
                            </div>
                            {meeting.clientWebsite && (
                              <a
                                href={meeting.clientWebsite}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline mt-0.5 max-w-[220px] truncate"
                              >
                                <Globe className="h-3 w-3 shrink-0" />
                                <span className="truncate">{meeting.clientWebsite}</span>
                              </a>
                            )}
                          </td>

                          {/* Formato & Estado */}
                          <td className="py-3.5 px-4 align-top whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${statusInfo.badge}`}
                              >
                                {statusInfo.label}
                              </span>
                              {isOverdue && (
                                <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-700">
                                  <AlertTriangle className="h-3 w-3" />
                                  Atrasada
                                </span>
                              )}
                            </div>
                            <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-slate-600">
                              {typeInfo.icon}
                              <span>{typeInfo.label}</span>
                            </div>
                            {(meeting.rescheduleCount || 0) > 0 && (
                              <div className="mt-1">
                                <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                  Remarcada {meeting.rescheduleCount}x
                                </span>
                              </div>
                            )}
                          </td>

                          {/* Lembretes */}
                          <td className="py-3.5 px-4 align-top">
                            {meeting.reminders && meeting.reminders.length > 0 ? (
                              <div className="flex flex-wrap gap-1 max-w-[220px]">
                                {meeting.reminders.map((rem) => {
                                  const badge =
                                    REMINDER_STATUS_BADGE[rem.status] ||
                                    REMINDER_STATUS_BADGE.pending;
                                  return (
                                    <span
                                      key={rem.id}
                                      title={`${rem.label} • ${badge.label} (${formatShortTimeMaputo(
                                        rem.scheduledFor
                                      )})`}
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${badge.cls}`}
                                    >
                                      {shortOffset(rem.offsetMinutes)}
                                    </span>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400">—</span>
                            )}
                            {meeting.outcomeFeedback && meeting.status === 'concluida' && (
                              <div className="mt-1">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold ${
                                    FEEDBACK_LABELS[meeting.outcomeFeedback]?.cls ||
                                    'bg-slate-100 text-slate-700'
                                  }`}
                                >
                                  {FEEDBACK_LABELS[meeting.outcomeFeedback]?.label ||
                                    meeting.outcomeFeedback}
                                </span>
                              </div>
                            )}
                          </td>

                          {/* Ações */}
                          <td
                            className="py-3.5 px-4 align-top text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center justify-end gap-1">
                              {isActive && meeting.status !== 'confirmada' && (
                                <button
                                  type="button"
                                  onClick={() => handleQuickStatus(meeting, 'confirmada')}
                                  className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 cursor-pointer"
                                  title="Confirmar presença"
                                >
                                  Confirmar
                                </button>
                              )}
                              {isActive && (
                                <button
                                  type="button"
                                  onClick={() => openRescheduleModal(meeting)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 cursor-pointer"
                                  title="Adiar ou adiantar data/hora"
                                >
                                  <CalendarClock className="h-3 w-3" />
                                  Remarcar
                                </button>
                              )}
                              {isActive && (
                                <button
                                  type="button"
                                  onClick={() => handleQuickStatus(meeting, 'concluida')}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                                  title="Marcar como concluída"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  Concluir
                                </button>
                              )}
                              {meeting.clientPhone && (
                                <a
                                  href={`https://wa.me/${sanitizePhoneForWhatsApp(
                                    meeting.clientPhone
                                  )}?text=${encodeURIComponent(
                                    `Olá ${meeting.clientName}, confirmando o nosso compromisso "${meeting.title}" marcado para ${formatDateTimePT(
                                      meeting.scheduledAt
                                    )} (hora de Maputo).`
                                  )}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200"
                                  title="Enviar WhatsApp"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                </a>
                              )}
                              <a
                                href={buildGoogleCalendarUrl(meeting)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
                                title="Adicionar ao Google Calendar"
                              >
                                <CalendarPlus className="h-3.5 w-3.5" />
                              </a>
                              <button
                                type="button"
                                onClick={() => downloadIcsFile(meeting)}
                                className="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                                title="Baixar .ICS"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(meeting)}
                                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                                title="Editar"
                              >
                                <Edit className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(meeting)}
                                className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                                title="Eliminar"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>

                        {/* Linha expandida com detalhes completos */}
                        {isExpanded && (
                          <tr className="bg-slate-50/70">
                            <td colSpan={6} className="px-4 py-3 border-t border-slate-200/70">
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                                <div className="space-y-1.5">
                                  {meeting.clientPhone && (
                                    <p className="text-slate-700">
                                      <strong>Telefone:</strong> {meeting.clientPhone}
                                    </p>
                                  )}
                                  {meeting.clientEmail && (
                                    <p className="text-slate-700">
                                      <strong>Email:</strong> {meeting.clientEmail}
                                    </p>
                                  )}
                                  {meeting.locationOrLink && (
                                    <p className="text-slate-700">
                                      <strong>Link / Local:</strong>{' '}
                                      {hasUrl ? (
                                        <a
                                          href={meeting.locationOrLink}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="text-blue-600 hover:underline"
                                        >
                                          {meeting.locationOrLink}
                                        </a>
                                      ) : (
                                        meeting.locationOrLink
                                      )}
                                    </p>
                                  )}
                                  {meeting.notes && (
                                    <div className="bg-white border border-slate-200 rounded-xl p-2.5 text-slate-700 whitespace-pre-line">
                                      <strong>Pauta / Notas:</strong> {meeting.notes}
                                    </div>
                                  )}
                                  {meeting.outcomeNotes && (
                                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 text-emerald-900 whitespace-pre-line">
                                      <strong>Resultado:</strong> {meeting.outcomeNotes}
                                    </div>
                                  )}
                                  {meeting.rescheduleHistory && meeting.rescheduleHistory.length > 0 && (
                                    <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-2.5 text-amber-950 space-y-1">
                                      <p className="font-bold">
                                        Histórico de Remarcações ({meeting.rescheduleCount || meeting.rescheduleHistory.length}x):
                                      </p>
                                      {meeting.rescheduleHistory.map((rh, idx) => (
                                        <p key={idx} className="text-[11px]">
                                          • <span className="font-semibold uppercase">{rh.direction === 'adiantada' ? 'Adiantada' : 'Adiada'}:</span>{' '}
                                          {formatShortTimeMaputo(rh.fromDate)} →{' '}
                                          <strong>{formatShortTimeMaputo(rh.toDate)}</strong>
                                          {rh.reason ? ` (${rh.reason})` : ''}
                                        </p>
                                      ))}
                                    </div>
                                  )}
                                </div>

                                <div>
                                  <p className="font-bold text-slate-600 mb-1.5">
                                    Detalhe dos Lembretes (Africa/Maputo):
                                  </p>
                                  <div className="flex flex-wrap gap-1.5">
                                    {(meeting.reminders || []).map((rem) => {
                                      const badge =
                                        REMINDER_STATUS_BADGE[rem.status] ||
                                        REMINDER_STATUS_BADGE.pending;
                                      return (
                                        <span
                                          key={rem.id}
                                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border ${badge.cls}`}
                                        >
                                          {rem.label}: {badge.label} (
                                          {formatShortTimeMaputo(rem.scheduledFor)})
                                        </span>
                                      );
                                    })}
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500 flex items-center justify-between">
              <span>Clique em qualquer linha para expandir pauta, contactos e horários exatos dos lembretes.</span>
              <span>{visibleMeetings.length} compromisso(s) exibido(s)</span>
            </div>
          </div>
        ) : null}
      </main>

      {/* Modal Criar / Editar Compromisso */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-2xl max-h-[92vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b border-slate-200 px-5 py-4 flex items-center justify-between rounded-t-2xl">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {editingMeeting ? 'Editar Compromisso' : 'Agendar Novo Compromisso'}
                </h2>
                <p className="text-[11px] text-slate-500">
                  Lembretes automáticos serão programados para 24h, 10h, 5h, 1h e 10min antes (Africa/Maputo).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Título / Assunto *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                    placeholder="Ex: Reunião empresarial - Naipes Pesquisa Transparente"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Tipo de Compromisso
                  </label>
                  <select
                    value={formData.meetingCategory}
                    onChange={(e) =>
                      setFormData({ ...formData, meetingCategory: e.target.value as MeetingCategory })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="reuniao_empresarial">Reunião Empresarial</option>
                    <option value="proposta">Apresentação de Proposta</option>
                    <option value="alinhamento">Alinhamento</option>
                    <option value="suporte">Suporte Técnico</option>
                    <option value="outro">Outro Compromisso</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Participante / Cliente *
                  </label>
                  <input
                    type="text"
                    required
                    list="client-suggestions"
                    value={formData.clientName}
                    onChange={(e) => handleClientPick(e.target.value)}
                    placeholder="Nome completo..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <datalist id="client-suggestions">
                    {clients.map((c, idx) => (
                      <option key={`${c.name}-${idx}`} value={c.name}>
                        {c.email || c.phone || ''}
                      </option>
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nacionalidade (opcional)
                  </label>
                  <input
                    type="text"
                    value={formData.clientNationality}
                    onChange={(e) => setFormData({ ...formData, clientNationality: e.target.value })}
                    placeholder="Ex: Brasileiro, Moçambicano"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Empresa (opcional)
                  </label>
                  <input
                    type="text"
                    value={formData.clientCompany}
                    onChange={(e) => setFormData({ ...formData, clientCompany: e.target.value })}
                    placeholder="Nome da empresa"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Website (opcional)
                  </label>
                  <input
                    type="url"
                    value={formData.clientWebsite}
                    onChange={(e) => setFormData({ ...formData, clientWebsite: e.target.value })}
                    placeholder="https://..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Telefone / WhatsApp
                  </label>
                  <input
                    type="text"
                    value={formData.clientPhone}
                    onChange={(e) => setFormData({ ...formData, clientPhone: e.target.value })}
                    placeholder="+258 84 000 0000"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={formData.clientEmail}
                    onChange={(e) => setFormData({ ...formData, clientEmail: e.target.value })}
                    placeholder="cliente@empresa.com"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Data e Hora (Africa/Maputo) *
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={formData.scheduledAt}
                    onChange={(e) => setFormData({ ...formData, scheduledAt: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <label className="mt-1.5 inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.timePending}
                      onChange={(e) => setFormData({ ...formData, timePending: e.target.checked })}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>Hora ainda por marcar</span>
                  </label>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Duração (min)
                  </label>
                  <select
                    value={formData.durationMinutes}
                    onChange={(e) =>
                      setFormData({ ...formData, durationMinutes: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value={15}>15 min</option>
                    <option value={30}>30 min</option>
                    <option value={45}>45 min</option>
                    <option value={60}>1 hora</option>
                    <option value={90}>1h 30min</option>
                    <option value={120}>2 horas</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Formato</label>
                  <select
                    value={formData.meetingType}
                    onChange={(e) =>
                      setFormData({ ...formData, meetingType: e.target.value as MeetingType })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="online">Online (Vídeo)</option>
                    <option value="presencial">Presencial</option>
                    <option value="telefone">Telefone</option>
                    <option value="whatsapp">WhatsApp</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Prioridade</label>
                  <select
                    value={formData.priority}
                    onChange={(e) =>
                      setFormData({ ...formData, priority: e.target.value as MeetingPriority })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="baixa">Baixa</option>
                    <option value="normal">Normal</option>
                    <option value="alta">Alta</option>
                    <option value="urgente">Urgente</option>
                  </select>
                </div>

                {editingMeeting ? (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Estado</label>
                    <select
                      value={formData.status}
                      onChange={(e) =>
                        setFormData({ ...formData, status: e.target.value as MeetingStatus })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="agendada">Agendada</option>
                      <option value="confirmada">Confirmada</option>
                      <option value="adiada">Adiada</option>
                      <option value="adiantada">Adiantada</option>
                      <option value="concluida">Concluída</option>
                      <option value="cancelada">Cancelada</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Link ou Local
                    </label>
                    <input
                      type="text"
                      value={formData.locationOrLink}
                      onChange={(e) => setFormData({ ...formData, locationOrLink: e.target.value })}
                      placeholder="Meet / Zoom / Endereço"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                )}
              </div>

              {editingMeeting && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Link da Reunião ou Local
                  </label>
                  <input
                    type="text"
                    value={formData.locationOrLink}
                    onChange={(e) => setFormData({ ...formData, locationOrLink: e.target.value })}
                    placeholder="https://meet.google.com/... ou Escritório Maputo"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Pauta / Notas
                </label>
                <textarea
                  rows={3}
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="Pontos a abordar, valores, requisitos..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {editingMeeting && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Feedback de Pontualidade / Sucesso
                    </label>
                    <select
                      value={formData.outcomeFeedback}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          outcomeFeedback: e.target.value as MeetingOutcomeFeedback,
                        })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="sucesso">Sucesso no horário</option>
                      <option value="atrasou_cliente">Cliente atrasou</option>
                      <option value="atrasou_admin">Eu atrasei</option>
                      <option value="nao_compareceu">Não compareceu</option>
                      <option value="parcial">Realizada parcialmente</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Resumo Pós-Reunião / Próximos Passos
                    </label>
                    <textarea
                      rows={2}
                      value={formData.outcomeNotes}
                      onChange={(e) => setFormData({ ...formData, outcomeNotes: e.target.value })}
                      placeholder="O que ficou decidido e qual é o próximo passo..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-60 cursor-pointer"
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  {editingMeeting ? 'Guardar Alterações' : 'Agendar Compromisso'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Eliminar Compromisso"
        message={`Tem a certeza que deseja eliminar "${deleteTarget?.title || ''}" com ${deleteTarget?.clientName || ''}?`}
        confirmText="Eliminar"
        variant="danger"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Modal Rápido de Adiamento / Remarcação */}
      {rescheduleTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <CalendarClock className="h-5 w-5 text-amber-600" />
                  Remarcar (Adiar / Adiantar)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 truncate max-w-[300px]">
                  {rescheduleTarget.title} • {rescheduleTarget.clientName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleRescheduleSubmit} className="p-5 space-y-4">
              <div className="space-y-2">
                <div>
                  <label className="block text-[11px] font-bold text-cyan-800 mb-1">
                    Adiantar (para mais cedo)
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => applyQuickOffset(-1)}
                      className="px-3 py-1.5 rounded-xl text-xs font-bold bg-cyan-50 text-cyan-800 hover:bg-cyan-100 border border-cyan-200 cursor-pointer"
                    >
                      -1 Dia
                    </button>
                    <button
                      type="button"
                      onClick={() => applyQuickOffset(0, -2)}
                      className="px-3 py-1.5 rounded-xl text-xs font-bold bg-cyan-50 text-cyan-800 hover:bg-cyan-100 border border-cyan-200 cursor-pointer"
                    >
                      -2 Horas
                    </button>
                    <button
                      type="button"
                      onClick={() => applyQuickOffset(0, -1)}
                      className="px-3 py-1.5 rounded-xl text-xs font-bold bg-cyan-50 text-cyan-800 hover:bg-cyan-100 border border-cyan-200 cursor-pointer"
                    >
                      -1 Hora
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-amber-800 mb-1">
                    Adiar (para mais tarde)
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => applyQuickOffset(1)}
                      className="px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 cursor-pointer"
                    >
                      +1 Dia
                    </button>
                    <button
                      type="button"
                      onClick={() => applyQuickOffset(2)}
                      className="px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 cursor-pointer"
                    >
                      +2 Dias
                    </button>
                    <button
                      type="button"
                      onClick={() => applyQuickOffset(7)}
                      className="px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 cursor-pointer"
                    >
                      +1 Semana
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nova Data e Hora (Africa/Maputo) *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={rescheduleDate}
                  onChange={(e) => setRescheduleDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Motivo do adiamento (opcional)
                </label>
                <input
                  type="text"
                  value={rescheduleReason}
                  onChange={(e) => setRescheduleReason(e.target.value)}
                  placeholder="Ex: Pedido do cliente, conflito de agenda..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="text-[11px] text-slate-500 bg-slate-50 rounded-xl p-2.5 border border-slate-200/70">
                Ao remarcar, o sistema regista o histórico de adiamentos e recalcula automaticamente os 5 lembretes (24h, 10h, 5h, 1h e 10min antes).
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setRescheduleTarget(null)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={rescheduling}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-60 cursor-pointer"
                >
                  {rescheduling && <Loader2 className="h-4 w-4 animate-spin" />}
                  Confirmar Remarcação
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {toast.show && (
        <Toast
          type={toast.type}
          message={toast.message}
          onClose={() => setToast((prev) => ({ ...prev, show: false }))}
        />
      )}
    </div>
  );
}
