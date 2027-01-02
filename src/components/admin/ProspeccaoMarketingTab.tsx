'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import {
  Building2,
  Upload,
  Send,
  Sparkles,
  Search,
  CheckCircle2,
  XCircle,
  Trash2,
  RefreshCw,
  Mail,
  Eye,
  ShieldCheck,
  Clock,
  AlertTriangle,
  History,
  CheckSquare,
  FileUp,
  Paperclip,
  ExternalLink,
  Download,
  MessageSquareText,
  Edit2,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  Globe,
  PauseCircle,
  PlayCircle,
  Save,
  Plus,
} from 'lucide-react';
import ConfirmModal from '@/components/ConfirmModal';
import {
  buildWhatsAppLink,
  DEFAULT_PROSPECTION_TEMPLATES,
  formatWhatsAppDisplay,
  LeadPriority,
  LeadStatus,
  parseLeadsText,
  ProspectionTemplate,
  renderMarketingTemplate,
  WHATSAPP_NUMBER,
  cleanCampaignDisplayLabel,
  getSectorOpeningHook,
} from '@/lib/marketingProspection';

interface MarketingTemplateRecord extends ProspectionTemplate {
  _id?: string;
  templateId?: string;
  adKey?: string;
  includeVisualGallery?: boolean;
  isSystem?: boolean;
}

interface MarketingLeadRecord {
  _id: string;
  companyName: string;
  email: string;
  contactName?: string;
  sector: string;
  priority: LeadPriority;
  status: LeadStatus;
  emailProvider: string;
  suggestedDomain: string;
  suggestedEmail: string;
  tags: string[];
  notes?: string;
  contactCount?: number;
  openCount?: number;
  clickCount?: number;
  mxValid?: 'unknown' | 'valid' | 'invalid';
  followUpStep?: number;
  nextFollowUpAt?: string | null;
  lastContactedAt?: string | null;
  domainAvailability?: 'unknown' | 'available' | 'taken';
  excludeFromCampaigns?: boolean;
  createdAt?: string;
}

interface MarketingCampaignRecord {
  _id: string;
  name: string;
  subject: string;
  templateId?: string;
  adKey?: string;
  variantLabel?: string;
  followUpEnabled?: boolean;
  status: string;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  sentLeadEmails?: string[];
  openCount?: number;
  uniqueOpenCount?: number;
  openedLeadEmails?: string[];
  clickCount?: number;
  uniqueClickCount?: number;
  clickedLeadEmails?: string[];
  providersUsed?: string[];
  attachments?: string[];
  failedDetails?: { email: string; error: string }[];
  sentAt?: string;
  createdAt?: string;
}

type AudienceMode = 'never_contacted' | 'not_received_ad' | 'force_resend';

interface MarketingAttachmentItem {
  filename: string;
  sizeBytes: number;
  sizeLabel: string;
  publicUrl: string;
  category: string;
  description: string;
}

interface Props {
  onToast: (toast: { message: string; type: 'success' | 'error' }) => void;
  onRefreshParent?: () => void;
}

const DEFAULT_CREATIVE_CATEGORIES = new Set([
  'Domínios & Hospedagem',
  'E-mail Corporativo',
  'Websites & Plataformas',
]);

const STATUS_LABELS: Record<LeadStatus, { label: string; className: string }> = {
  aguarda_validacao: {
    label: 'Aguarda validação',
    className: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  validado: {
    label: 'Validado',
    className: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  contactado: {
    label: 'Contactado',
    className: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  respondeu: {
    label: 'Respondeu',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  convertido: {
    label: 'Convertido',
    className: 'bg-green-100 text-green-800 border-green-300',
  },
  opt_out: {
    label: 'Opt-out',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};

const PRIORITY_LABELS: Record<LeadPriority, { label: string; className: string }> = {
  alta: { label: 'Alta', className: 'bg-rose-50 text-rose-700 border-rose-200' },
  media: { label: 'Média', className: 'bg-slate-100 text-slate-700 border-slate-200' },
  baixa: { label: 'Baixa', className: 'bg-gray-50 text-gray-500 border-gray-200' },
};

const VARIABLE_CHIPS = [
  '{{nome_empresa}}',
  '{{email_atual}}',
  '{{sector}}',
  '{{sugestao_dominio}}',
  '{{sugestao_email}}',
  '{{referencia}}',
  '{{link_portfolio}}',
  '{{link_whatsapp}}',
  '{{numero_whatsapp}}',
  '{{ano_proximo}}',
];

const BATCH_SIZE_OPTIONS = [20, 50, 100, 150, 200] as const;

export default function ProspeccaoMarketingTab({ onToast, onRefreshParent }: Props) {
  const [subView, setSubView] = useState<'leads' | 'campaign' | 'history'>('leads');
  const [loading, setLoading] = useState(true);

  const [leads, setLeads] = useState<MarketingLeadRecord[]>([]);
  const [sectors, setSectors] = useState<string[]>([]);
  const [stats, setStats] = useState({
    total: 0,
    gmail: 0,
    alta: 0,
    aguarda_validacao: 0,
    validado: 0,
    contactado: 0,
    respondeu: 0,
    convertido: 0,
    opt_out: 0,
  });
  const [campaigns, setCampaigns] = useState<MarketingCampaignRecord[]>([]);
  const [todayStats, setTodayStats] = useState<{
    totalSent: number;
    resend: number;
    migadu: number;
    mixed: number;
    unknown: number;
    campaignsToday: number;
  }>({
    totalSent: 0,
    resend: 0,
    migadu: 0,
    mixed: 0,
    unknown: 0,
    campaignsToday: 0,
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const pauseRequestedRef = useRef(false);
  const [isPauseRequested, setIsPauseRequested] = useState(false);
  const [pausedBatch, setPausedBatch] = useState<{
    campaignId?: string;
    remainingLeads: MarketingLeadRecord[];
    total: number;
    processed: number;
    sent: number;
    failed: number;
    skipped: number;
  } | null>(null);
  const [availableAttachments, setAvailableAttachments] = useState<MarketingAttachmentItem[]>([]);
  const [selectedAttachments, setSelectedAttachments] = useState<string[]>([]);
  const hasInitializedAttachmentsRef = useRef(false);

  // Filtros da tabela de leads
  const [search, setSearch] = useState('');
  const [sectorFilter, setSectorFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | LeadPriority>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | LeadStatus>('all');
  const [onlyGmail, setOnlyGmail] = useState(false);
  const [onlyFollowupReady, setOnlyFollowupReady] = useState(false);
  const [onlyAiCaptured, setOnlyAiCaptured] = useState(false);
  const [capturedDateFilter, setCapturedDateFilter] = useState('');
  const [contactCountFilter, setContactCountFilter] = useState<'all' | '0' | '1' | '2plus'>('all');
  const [minDaysSinceContact, setMinDaysSinceContact] = useState<number>(0);
  const [receivedFilterMode, setReceivedFilterMode] = useState<'all' | 'received' | 'not_received'>('all');
  const [receivedFilterTarget, setReceivedFilterTarget] = useState<string>('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [campaignBatchLimit, setCampaignBatchLimit] = useState<number | null>(null);
  const [retryingCampaignId, setRetryingCampaignId] = useState<string | null>(null);
  const [editingDomainLeadId, setEditingDomainLeadId] = useState<string | null>(null);
  const [domainDraft, setDomainDraft] = useState('');
  const [expandedCampaignIds, setExpandedCampaignIds] = useState<string[]>([]);
  const [sendProgress, setSendProgress] = useState<{
    processed: number;
    total: number;
    sent: number;
    failed: number;
  } | null>(null);

  // Importador de lista
  const [showImporter, setShowImporter] = useState(false);
  const [rawImportText, setRawImportText] = useState('');
  const [importTag, setImportTag] = useState('janeiro-2027');
  const [importInitialStatus, setImportInitialStatus] = useState<'aguarda_validacao' | 'validado'>(
    'aguarda_validacao'
  );
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    total: number;
    processed: number;
    inserted: number;
    existing: number;
    currentBatch: number;
    totalBatches: number;
    stageLabel: string;
    done: boolean;
  } | null>(null);

  // Busca de Leads com IA (Google Search Grounding + Streaming em Tempo Real)
  const [showAiDiscover, setShowAiDiscover] = useState(false);
  const [aiSector, setAiSector] = useState('Tecnologia e Serviços');
  const [aiLocation, setAiLocation] = useState('Maputo, Moçambique');
  const [aiEmailFilter, setAiEmailFilter] = useState<'all' | 'gmail' | 'corporativo' | 'gratuito'>('all');
  const [aiLimit, setAiLimit] = useState(10);
  const [aiInitialStatus, setAiInitialStatus] = useState<'aguarda_validacao' | 'validado'>('aguarda_validacao');
  const [aiTag, setAiTag] = useState('ia-prospeccao');
  const [isAiDiscovering, setIsAiDiscovering] = useState(false);
  const [aiDiscoverStatus, setAiDiscoverStatus] = useState('');
  const [aiDiscoverLogs, setAiDiscoverLogs] = useState<
    Array<{ kind: 'added' | 'skipped'; companyName: string; email: string; detail: string }>
  >([]);
  const [aiCandidates, setAiCandidates] = useState<
    Array<{
      tempId: string;
      companyName: string;
      email: string;
      contactName?: string;
      sector: string;
      priority: LeadPriority;
      status: LeadStatus;
      emailProvider: string;
      suggestedDomain: string;
      suggestedEmail: string;
      tags: string[];
      notes?: string;
      sourceUrl?: string;
      mxValid: 'valid' | 'unknown' | 'invalid';
      selected: boolean;
    }>
  >([]);
  const [isImportingAiCandidates, setIsImportingAiCandidates] = useState(false);
  const [aiDailyStats, setAiDailyStats] = useState<{ todayCount: number; goal: number }>({
    todayCount: 0,
    goal: 100,
  });
  const [aiDiscoverSummary, setAiDiscoverSummary] = useState<{
    requested: number;
    candidatesFound: number;
    created: number;
    duplicates: number;
    invalidMx: number;
    model?: string;
    groundingCount?: number;
  } | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);

  // Compositor de Campanha & Proposta Direta 1-para-1
  const [sendMode, setSendMode] = useState<'campaign' | 'direct'>('campaign');
  const [directEmail, setDirectEmail] = useState('');
  const [directCompany, setDirectCompany] = useState('');
  const [directReference, setDirectReference] = useState('');
  const [emailLayout, setEmailLayout] = useState<'marketing' | 'formal'>('marketing');
  const [emailProvider, setEmailProvider] = useState<'auto' | 'resend' | 'migadu' | 'sendgrid'>('auto');
  const [providerLimitAlert, setProviderLimitAlert] = useState<string | null>(null);
  const [lastDirectSentBanner, setLastDirectSentBanner] = useState<string | null>(null);
  const [isUploadingPdf, setIsUploadingPdf] = useState(false);
  const [isSendingDirect, setIsSendingDirect] = useState(false);
  const [campaignName, setCampaignName] = useState('Campanha Janeiro 2027 - E-mail Corporativo & Domínios');
  const [templates, setTemplates] = useState<MarketingTemplateRecord[]>(DEFAULT_PROSPECTION_TEMPLATES);
  const [selectedTemplateId, setSelectedTemplateId] = useState(DEFAULT_PROSPECTION_TEMPLATES[0].id);
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);
  const [templateModal, setTemplateModal] = useState<{
    mode: 'create' | 'edit';
    _id?: string;
    templateId?: string;
    name: string;
    badge: string;
    adKey: string;
    layout: 'marketing' | 'formal';
    includeVisualGallery: boolean;
    subject: string;
    body: string;
    isSystem?: boolean;
  } | null>(null);
  const [subject, setSubject] = useState(DEFAULT_PROSPECTION_TEMPLATES[0].subject);
  const [body, setBody] = useState(DEFAULT_PROSPECTION_TEMPLATES[0].body);
  const [fromEmail, setFromEmail] = useState('info@wehosthere.com');
  const [fromName, setFromName] = useState('WEHOSTHERE Comercial');
  const [replyTo, setReplyTo] = useState('info@wehosthere.com');
  const [whatsappNumber, setWhatsappNumber] = useState(WHATSAPP_NUMBER);
  const [savedWhatsappNumber, setSavedWhatsappNumber] = useState(WHATSAPP_NUMBER);
  const [includeWhatsAppButton, setIncludeWhatsAppButton] = useState(true);
  const [savedIncludeWhatsAppButton, setSavedIncludeWhatsAppButton] = useState(true);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [delayMs, setDelayMs] = useState(800);
  const [audienceMode, setAudienceMode] = useState<AudienceMode>('never_contacted');
  const [excludeResponded, setExcludeResponded] = useState(true);
  const [adKey, setAdKey] = useState(DEFAULT_PROSPECTION_TEMPLATES[0].id);
  const [includeVisualGallery, setIncludeVisualGallery] = useState(true);
  const [previewLeadId, setPreviewLeadId] = useState('');
  const [testEmail, setTestEmail] = useState('');
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [isSendingCampaign, setIsSendingCampaign] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [editingNoteLead, setEditingNoteLead] = useState<MarketingLeadRecord | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [isSyncingReplies, setIsSyncingReplies] = useState(false);
  const [isCheckingDomains, setIsCheckingDomains] = useState(false);
  const [isValidatingMx, setIsValidatingMx] = useState(false);
  const [isRunningFollowUps, setIsRunningFollowUps] = useState(false);
  const [variantLabel, setVariantLabel] = useState('');
  const [followUpEnabled, setFollowUpEnabled] = useState(true);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [leadsRes, campRes, attRes, settingsRes, tplRes] = await Promise.all([
        fetch('/api/admin/marketing/leads'),
        fetch('/api/admin/marketing/campaigns'),
        fetch('/api/admin/marketing/attachments'),
        fetch('/api/admin/marketing/settings'),
        fetch('/api/admin/marketing/templates'),
      ]);

      if (tplRes.ok) {
        const tData = await tplRes.json();
        if (tData.success && Array.isArray(tData.templates) && tData.templates.length > 0) {
          setTemplates(tData.templates);
        }
      }

      if (settingsRes.ok) {
        const sData = await settingsRes.json();
        if (sData.success && sData.settings) {
          const num = sData.settings.whatsappNumber || WHATSAPP_NUMBER;
          const enabled = sData.settings.whatsappButtonEnabled !== false;
          setWhatsappNumber(num);
          setSavedWhatsappNumber(num);
          setIncludeWhatsAppButton(enabled);
          setSavedIncludeWhatsAppButton(enabled);
        }
      }

      if (leadsRes.ok) {
        const data = await leadsRes.json();
        if (data.success) {
          setLeads(data.leads || []);
          setSectors(data.sectors || []);
          if (data.stats) setStats(data.stats);
          if (data.aiDailyStats) setAiDailyStats(data.aiDailyStats);
        }
      }
      if (campRes.ok) {
        const cData = await campRes.json();
        if (cData.success) {
          setCampaigns(cData.campaigns || []);
          if (cData.todayStats) setTodayStats(cData.todayStats);
        }
      }
      if (attRes.ok) {
        const aData = await attRes.json();
        if (aData.success) {
          const items: MarketingAttachmentItem[] = aData.attachments || [];
          setAvailableAttachments(items);
          setSelectedAttachments((prev) => {
            if (!hasInitializedAttachmentsRef.current) {
              hasInitializedAttachmentsRef.current = true;
              return items
                .filter((i) => DEFAULT_CREATIVE_CATEGORIES.has(i.category))
                .map((i) => i.filename);
            }
            return prev.filter((name) => items.some((i) => i.filename === name));
          });
        }
      }
    } catch (err) {
      console.error('Erro ao carregar dados de prospeção:', err);
      onToast({ message: 'Erro ao carregar leads de marketing.', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const parsedPreview = useMemo(() => {
    if (!rawImportText.trim()) return { leads: [], duplicatesRemoved: 0, skippedLines: 0 };
    return parseLeadsText(rawImportText);
  }, [rawImportText]);

  const followupReadyCount = useMemo(() => {
    const fiveDaysMs = 5 * 24 * 60 * 60 * 1000;
    const now = Date.now();
    return leads.filter(
      (l) =>
        l.status === 'contactado' &&
        l.lastContactedAt &&
        now - new Date(l.lastContactedAt).getTime() >= fiveDaysMs
    ).length;
  }, [leads]);

  const emailCampaignHistory = useMemo(() => {
    const map = new Map<
      string,
      {
        campaignId: string;
        name: string;
        subject: string;
        adKey: string;
        templateId: string;
        groupKey: string;
        sentAt: string;
      }[]
    >();

    for (const camp of campaigns) {
      if (!Array.isArray(camp.sentLeadEmails) || camp.sentLeadEmails.length === 0) continue;
      const campAdKey = (camp.adKey || '').trim().toLowerCase();
      const campTemplateId = (camp.templateId || '').trim();
      const campSubject = (camp.subject || '').trim();
      const groupKey = campAdKey || campTemplateId.toLowerCase() || campSubject.toLowerCase();
      const sentAt = camp.sentAt || camp.createdAt || '';

      for (const rawEmail of camp.sentLeadEmails) {
        const email = String(rawEmail || '').trim().toLowerCase();
        if (!email) continue;
        const list = map.get(email) || [];
        list.push({
          campaignId: camp._id,
          name: camp.name,
          subject: campSubject,
          adKey: campAdKey,
          templateId: campTemplateId,
          groupKey,
          sentAt,
        });
        map.set(email, list);
      }
    }

    map.forEach((list) => {
      list.sort((a, b) => new Date(b.sentAt || 0).getTime() - new Date(a.sentAt || 0).getTime());
    });

    return map;
  }, [campaigns]);

  const adFilterOptions = useMemo(() => {
    const groups = new Map<
      string,
      { key: string; label: string; emails: Set<string>; campaignCount: number; latestAt: string }
    >();

    for (const camp of campaigns) {
      if (!Array.isArray(camp.sentLeadEmails) || camp.sentLeadEmails.length === 0) continue;
      const campAdKey = (camp.adKey || '').trim().toLowerCase();
      const campTemplateId = (camp.templateId || '').trim();
      const campSubject = (camp.subject || '').trim();
      const key = campAdKey || campTemplateId.toLowerCase() || campSubject.toLowerCase();
      if (!key) continue;

      const label = camp.adKey
        ? camp.adKey
        : camp.templateId
        ? camp.templateId
        : camp.subject.length > 48
        ? `${camp.subject.slice(0, 48)}…`
        : camp.subject;
      const existing = groups.get(key) || {
        key,
        label,
        emails: new Set<string>(),
        campaignCount: 0,
        latestAt: camp.sentAt || camp.createdAt || '',
      };
      existing.campaignCount++;
      for (const email of camp.sentLeadEmails) {
        if (email) existing.emails.add(String(email).trim().toLowerCase());
      }
      groups.set(key, existing);
    }

    return Array.from(groups.values())
      .map((g) => ({
        key: g.key,
        label: g.label,
        uniqueRecipients: g.emails.size,
        campaignCount: g.campaignCount,
      }))
      .sort((a, b) => b.uniqueRecipients - a.uniqueRecipients);
  }, [campaigns]);

  const receivedCurrentAdEmails = useMemo(() => {
    const set = new Set<string>();
    const normalizedAdKey = adKey.trim().toLowerCase();
    const normalizedSubject = subject.trim().toLowerCase();

    for (const camp of campaigns) {
      if (!Array.isArray(camp.sentLeadEmails) || camp.sentLeadEmails.length === 0) continue;
      if (retryingCampaignId && camp._id === retryingCampaignId) continue;

      const campAdKey = (camp.adKey || '').trim().toLowerCase();
      const campTemplateId = (camp.templateId || '').trim().toLowerCase();
      const campSubject = (camp.subject || '').trim().toLowerCase();

      const matchesAd =
        (normalizedAdKey && (campAdKey === normalizedAdKey || campTemplateId === normalizedAdKey)) ||
        (normalizedSubject && campSubject === normalizedSubject);

      if (matchesAd) {
        for (const email of camp.sentLeadEmails) {
          if (email) set.add(String(email).trim().toLowerCase());
        }
      }
    }
    return set;
  }, [campaigns, adKey, subject, retryingCampaignId]);

  const hasExtraFilters =
    contactCountFilter !== 'all' ||
    minDaysSinceContact > 0 ||
    (receivedFilterMode !== 'all' && Boolean(receivedFilterTarget));

  const adPerformanceStats = useMemo(() => {
    const respondedEmails = new Set(
      leads
        .filter((l) => l.status === 'respondeu' || l.status === 'convertido')
        .map((l) => l.email.toLowerCase())
    );
    const groups = new Map<
      string,
      {
        key: string;
        label: string;
        sentEmails: Set<string>;
        openedEmails: Set<string>;
        clickedEmails: Set<string>;
        repliedEmails: Set<string>;
        campaignCount: number;
      }
    >();

    for (const camp of campaigns) {
      if (!Array.isArray(camp.sentLeadEmails) || camp.sentLeadEmails.length === 0) continue;
      const campVariant = (camp.variantLabel || '').trim();
      const campAdKey = (camp.adKey || '').trim().toLowerCase();
      const campTemplateId = (camp.templateId || '').trim();
      const campSubject = (camp.subject || '').trim();
      const baseKey = campAdKey || campTemplateId.toLowerCase() || campSubject.toLowerCase();
      const key = campVariant ? `${baseKey}::${campVariant.toLowerCase()}` : baseKey;
      if (!key) continue;

      const rawLabel = campVariant
        ? `${campVariant} - ${cleanCampaignDisplayLabel(camp.adKey || camp.subject)}`
        : cleanCampaignDisplayLabel(
            camp.adKey
              ? camp.adKey
              : camp.templateId
              ? camp.templateId
              : camp.subject
          );
      const label = rawLabel.length > 48 ? `${rawLabel.slice(0, 48)}…` : rawLabel;

      const entry = groups.get(key) || {
        key,
        label,
        sentEmails: new Set<string>(),
        openedEmails: new Set<string>(),
        clickedEmails: new Set<string>(),
        repliedEmails: new Set<string>(),
        campaignCount: 0,
      };
      entry.campaignCount++;
      for (const rawEmail of camp.sentLeadEmails) {
        const email = String(rawEmail || '').trim().toLowerCase();
        if (!email) continue;
        entry.sentEmails.add(email);
        if (respondedEmails.has(email)) entry.repliedEmails.add(email);
      }
      for (const rawOpen of camp.openedLeadEmails || []) {
        const email = String(rawOpen || '').trim().toLowerCase();
        if (email) entry.openedEmails.add(email);
      }
      for (const rawClick of camp.clickedLeadEmails || []) {
        const email = String(rawClick || '').trim().toLowerCase();
        if (email) entry.clickedEmails.add(email);
      }
      groups.set(key, entry);
    }

    return Array.from(groups.values())
      .map((g) => {
        const sent = g.sentEmails.size;
        const opens = g.openedEmails.size;
        const clicks = g.clickedEmails.size;
        const replied = g.repliedEmails.size;
        const openRate = sent > 0 ? (opens / sent) * 100 : 0;
        const clickRate = sent > 0 ? (clicks / sent) * 100 : 0;
        const rate = sent > 0 ? (replied / sent) * 100 : 0;
        return {
          key: g.key,
          label: g.label,
          campaignCount: g.campaignCount,
          sent,
          opens,
          openRate,
          clicks,
          clickRate,
          replied,
          rate,
        };
      })
      .sort((a, b) => b.sent - a.sent);
  }, [campaigns, leads]);

  const filteredLeads = useMemo(() => {
    const dayMs = 24 * 60 * 60 * 1000;
    const fiveDaysMs = 5 * dayMs;
    const now = Date.now();
    return leads.filter((lead) => {
      if (sectorFilter !== 'all' && lead.sector !== sectorFilter) return false;
      if (priorityFilter !== 'all' && lead.priority !== priorityFilter) return false;
      if (statusFilter !== 'all' && lead.status !== statusFilter) return false;
      if (onlyGmail && lead.emailProvider !== 'gmail') return false;
      if (onlyAiCaptured) {
        const hasAiTag = (lead.tags || []).some(
          (t) => t === 'ia-prospeccao' || t.startsWith('ia-cron')
        );
        if (!hasAiTag) return false;
      }
      if (capturedDateFilter) {
        const leadDay = lead.createdAt
          ? new Date(new Date(lead.createdAt).getTime() + 2 * 60 * 60 * 1000)
              .toISOString()
              .slice(0, 10)
          : '';
        const hasDayTag = (lead.tags || []).includes(`ia-cron-${capturedDateFilter}`);
        if (leadDay !== capturedDateFilter && !hasDayTag) return false;
      }
      if (onlyFollowupReady) {
        if (lead.status !== 'contactado' || !lead.lastContactedAt) return false;
        if (now - new Date(lead.lastContactedAt).getTime() < fiveDaysMs) return false;
      }
      if (contactCountFilter !== 'all') {
        const count = lead.contactCount || 0;
        if (contactCountFilter === '0' && count !== 0) return false;
        if (contactCountFilter === '1' && count !== 1) return false;
        if (contactCountFilter === '2plus' && count < 2) return false;
      }
      if (minDaysSinceContact > 0) {
        if (!lead.lastContactedAt) return false;
        if (now - new Date(lead.lastContactedAt).getTime() < minDaysSinceContact * dayMs) {
          return false;
        }
      }
      if (receivedFilterMode !== 'all' && receivedFilterTarget) {
        const history = emailCampaignHistory.get(lead.email.toLowerCase()) || [];
        const matched = receivedFilterTarget.startsWith('ad:')
          ? history.some((h) => h.groupKey === receivedFilterTarget.slice(3))
          : history.some((h) => h.campaignId === receivedFilterTarget);
        if (receivedFilterMode === 'received' && !matched) return false;
        if (receivedFilterMode === 'not_received' && matched) return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        const hit =
          lead.companyName.toLowerCase().includes(q) ||
          lead.email.toLowerCase().includes(q) ||
          (lead.sector || '').toLowerCase().includes(q) ||
          (lead.suggestedDomain || '').toLowerCase().includes(q) ||
          (lead.tags || []).some((t) => t.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [
    leads,
    sectorFilter,
    priorityFilter,
    statusFilter,
    onlyGmail,
    onlyAiCaptured,
    capturedDateFilter,
    onlyFollowupReady,
    contactCountFilter,
    minDaysSinceContact,
    receivedFilterMode,
    receivedFilterTarget,
    emailCampaignHistory,
    search,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredLeads.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const pageStartIndex = (safeCurrentPage - 1) * pageSize;
  const paginatedLeads = useMemo(
    () => filteredLeads.slice(pageStartIndex, pageStartIndex + pageSize),
    [filteredLeads, pageStartIndex, pageSize]
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [
    search,
    sectorFilter,
    priorityFilter,
    statusFilter,
    onlyGmail,
    onlyAiCaptured,
    capturedDateFilter,
    onlyFollowupReady,
    contactCountFilter,
    minDaysSinceContact,
    receivedFilterMode,
    receivedFilterTarget,
    pageSize,
  ]);

  const selectedLeads = useMemo(() => {
    const set = new Set(selectedIds);
    return leads.filter((l) => set.has(l._id));
  }, [leads, selectedIds]);

  const eligibleLeadsPool = useMemo(() => {
    const base = selectedLeads.length > 0 ? selectedLeads : filteredLeads;
    return base.filter((l) => {
      if (l.status === 'opt_out' || l.excludeFromCampaigns) return false;
      if (excludeResponded && l.status === 'respondeu') return false;
      if (
        audienceMode === 'never_contacted' &&
        (l.status === 'contactado' || l.status === 'respondeu' || l.status === 'convertido')
      ) {
        return false;
      }
      if (audienceMode === 'not_received_ad') {
        if (l.status === 'convertido') return false;
        if (receivedCurrentAdEmails.has(l.email.toLowerCase())) return false;
      }
      return true;
    });
  }, [selectedLeads, filteredLeads, audienceMode, excludeResponded, receivedCurrentAdEmails]);

  const eligibleForCampaign = useMemo(() => {
    if (campaignBatchLimit === null || campaignBatchLimit <= 0) {
      return eligibleLeadsPool;
    }
    return eligibleLeadsPool.slice(0, campaignBatchLimit);
  }, [eligibleLeadsPool, campaignBatchLimit]);

  const campaignPriorityBreakdown = useMemo(() => {
    const counts = { alta: 0, media: 0, baixa: 0 };
    for (const lead of eligibleForCampaign) {
      if (lead.priority === 'alta') counts.alta++;
      else if (lead.priority === 'baixa') counts.baixa++;
      else counts.media++;
    }
    return counts;
  }, [eligibleForCampaign]);

  const selectableFilteredLeads = useMemo(() => {
    const explicitlyTargetingContacted =
      onlyFollowupReady ||
      contactCountFilter === '1' ||
      contactCountFilter === '2plus' ||
      minDaysSinceContact > 0 ||
      (receivedFilterMode !== 'all' && Boolean(receivedFilterTarget)) ||
      statusFilter === 'contactado' ||
      statusFilter === 'respondeu' ||
      statusFilter === 'convertido';

    return filteredLeads.filter((l) => {
      if (l.status === 'opt_out' || l.excludeFromCampaigns) return false;
      if (excludeResponded && l.status === 'respondeu') return false;
      if (statusFilter !== 'convertido' && l.status === 'convertido') return false;
      if (
        !explicitlyTargetingContacted &&
        (l.status === 'contactado' || l.status === 'respondeu' || l.status === 'convertido')
      ) {
        return false;
      }
      return true;
    });
  }, [
    filteredLeads,
    onlyFollowupReady,
    contactCountFilter,
    minDaysSinceContact,
    receivedFilterMode,
    receivedFilterTarget,
    statusFilter,
    excludeResponded,
  ]);

  const skippedBecauseRespondedCount = useMemo(() => {
    const base = selectedLeads.length > 0 ? selectedLeads : filteredLeads;
    return base.filter((l) => l.status === 'respondeu' && !l.excludeFromCampaigns).length;
  }, [selectedLeads, filteredLeads]);

  const skippedBecausePausedCount = useMemo(() => {
    const base = selectedLeads.length > 0 ? selectedLeads : filteredLeads;
    return base.filter((l) => Boolean(l.excludeFromCampaigns) && l.status !== 'opt_out').length;
  }, [selectedLeads, filteredLeads]);

  const skippedBecauseAlreadyContactedCount = useMemo(() => {
    const base = selectedLeads.length > 0 ? selectedLeads : filteredLeads;
    return base.filter(
      (l) => l.status === 'contactado' || l.status === 'respondeu' || l.status === 'convertido'
    ).length;
  }, [selectedLeads, filteredLeads]);

  const skippedBecauseAlreadyReceivedAdCount = useMemo(() => {
    const base = selectedLeads.length > 0 ? selectedLeads : filteredLeads;
    return base.filter(
      (l) =>
        l.status !== 'opt_out' &&
        l.status !== 'respondeu' &&
        l.status !== 'convertido' &&
        receivedCurrentAdEmails.has(l.email.toLowerCase())
    ).length;
  }, [selectedLeads, filteredLeads, receivedCurrentAdEmails]);

  const previewLead = useMemo(() => {
    if (sendMode === 'direct') {
      const company = directCompany.trim() || 'FSDMoç';
      const email = directEmail.trim() || 'fsdmoc@fsdmoc.org.mz';
      return {
        _id: 'direct-preview',
        companyName: company,
        email,
        sector: 'Consultoria / Proposta',
        priority: 'alta' as LeadPriority,
        status: 'validado' as LeadStatus,
        emailProvider: 'corporativo',
        suggestedDomain: 'empresa.co.mz',
        suggestedEmail: 'geral@empresa.co.mz',
        reference: directReference.trim() || '01-PROC/OPS–WEBSITE/2026',
        tags: [],
      };
    }
    if (previewLeadId) {
      const found = leads.find((l) => l._id === previewLeadId);
      if (found) return found;
    }
    return (
      eligibleForCampaign[0] ||
      leads[0] || {
        _id: 'demo',
        companyName: 'ARTSOFT Tecnologia e Inovação',
        email: 'artsoftmoz@gmail.com',
        sector: 'Tecnologia',
        priority: 'alta' as LeadPriority,
        status: 'validado' as LeadStatus,
        emailProvider: 'gmail',
        suggestedDomain: 'artsoft.co.mz',
        suggestedEmail: 'geral@artsoft.co.mz',
        tags: [],
      }
    );
  }, [sendMode, directCompany, directEmail, directReference, previewLeadId, eligibleForCampaign, leads]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setRawImportText(text);
    } catch {
      onToast({ message: 'Não foi possível ler o ficheiro selecionado.', type: 'error' });
    }
  };

  const handleImportLeads = async () => {
    if (!rawImportText.trim()) {
      onToast({ message: 'Cole a lista de contactos antes de importar.', type: 'error' });
      return;
    }

    const lines = rawImportText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const BATCH_SIZE = 25;
    const chunks: string[][] = [];
    for (let i = 0; i < lines.length; i += BATCH_SIZE) {
      chunks.push(lines.slice(i, i + BATCH_SIZE));
    }

    const totalItems = Math.max(parsedPreview.leads.length, lines.length, 1);
    const totalBatches = Math.max(chunks.length, 1);

    setIsImporting(true);
    setImportProgress({
      total: totalItems,
      processed: 0,
      inserted: 0,
      existing: 0,
      currentBatch: 1,
      totalBatches,
      stageLabel: `A iniciar processamento (${totalBatches} ${totalBatches === 1 ? 'lote' : 'lotes'})...`,
      done: false,
    });

    let totalInserted = 0;
    let totalExisting = 0;
    let processedLines = 0;

    try {
      for (let idx = 0; idx < chunks.length; idx++) {
        const chunk = chunks[idx];
        setImportProgress((prev) =>
          prev
            ? {
                ...prev,
                currentBatch: idx + 1,
                stageLabel: `A processar lote ${idx + 1} de ${totalBatches}...`,
              }
            : null
        );

        const res = await fetch('/api/admin/marketing/leads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'import_text',
            rawText: chunk.join('\n'),
            tag: importTag,
            defaultStatus: importInitialStatus,
          }),
        });
        const data = await res.json();
        if (!data.success) {
          onToast({ message: data.error || 'Erro ao importar leads.', type: 'error' });
          setImportProgress(null);
          return;
        }

        const s = data.summary || { inserted: 0, existing: 0 };
        totalInserted += Number(s.inserted) || 0;
        totalExisting += Number(s.existing) || 0;
        processedLines += chunk.length;

        const approxProcessed =
          idx === chunks.length - 1
            ? totalItems
            : Math.min(totalItems, Math.round((processedLines / lines.length) * totalItems));

        setImportProgress({
          total: totalItems,
          processed: approxProcessed,
          inserted: totalInserted,
          existing: totalExisting,
          currentBatch: idx + 1,
          totalBatches,
          stageLabel:
            idx === chunks.length - 1
              ? 'A sincronizar base de dados...'
              : `Lote ${idx + 1}/${totalBatches} concluído`,
          done: false,
        });
      }

      setImportProgress({
        total: totalItems,
        processed: totalItems,
        inserted: totalInserted,
        existing: totalExisting,
        currentBatch: totalBatches,
        totalBatches,
        stageLabel: 'Importação concluída com sucesso!',
        done: true,
      });

      onToast({
        message: `Importação concluída: ${totalInserted} novos leads adicionados (${totalExisting} já existiam).`,
        type: 'success',
      });

      await loadAll();
      await new Promise((r) => setTimeout(r, 850));
      setRawImportText('');
      setShowImporter(false);
      setImportProgress(null);
    } catch {
      onToast({ message: 'Erro de comunicação ao importar leads.', type: 'error' });
      setImportProgress(null);
    } finally {
      setIsImporting(false);
    }
  };

  const handleUpdateLeadField = async (
    id: string,
    updates: Partial<
      Pick<
        MarketingLeadRecord,
        'status' | 'priority' | 'suggestedDomain' | 'suggestedEmail' | 'notes' | 'excludeFromCampaigns'
      >
    >
  ) => {
    try {
      const res = await fetch('/api/admin/marketing/leads', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...updates }),
      });
      const data = await res.json();
      if (data.success) {
        setLeads((prev) => prev.map((l) => (l._id === id ? { ...l, ...updates } : l)));
        return true;
      } else {
        onToast({ message: data.error || 'Erro ao atualizar lead.', type: 'error' });
        return false;
      }
    } catch {
      onToast({ message: 'Erro ao atualizar lead.', type: 'error' });
      return false;
    }
  };

  const handleSaveNote = async () => {
    if (!editingNoteLead) return;
    const ok = await handleUpdateLeadField(editingNoteLead._id, { notes: noteDraft.trim() });
    if (ok) {
      onToast({ message: `Observação guardada para ${editingNoteLead.companyName}.`, type: 'success' });
      setEditingNoteLead(null);
      setNoteDraft('');
    }
  };

  const handleExportCsv = async (scope: 'responses' | 'filtered') => {
    setIsExporting(true);
    try {
      const params = new URLSearchParams();
      params.set('scope', scope === 'responses' ? 'responses' : 'all');
      if (scope === 'filtered') {
        if (statusFilter !== 'all') params.set('status', statusFilter);
        if (priorityFilter !== 'all') params.set('priority', priorityFilter);
        if (sectorFilter !== 'all') params.set('sector', sectorFilter);
        if (onlyGmail) params.set('onlyGmail', 'true');
      }

      const res = await fetch(`/api/admin/marketing/export?${params.toString()}`);
      if (!res.ok) {
        onToast({ message: 'Erro ao exportar relatório CSV.', type: 'error' });
        return;
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download =
        scope === 'responses'
          ? `relatorio-respostas-prospeccao-${dateStamp}.csv`
          : `base-prospeccao-wehosthere-${dateStamp}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);

      onToast({
        message:
          scope === 'responses'
            ? 'Relatório de respostas e conversões exportado com sucesso!'
            : 'Lista filtrada exportada em CSV com sucesso!',
        type: 'success',
      });
    } catch {
      onToast({ message: 'Falha ao transferir o ficheiro CSV.', type: 'error' });
    } finally {
      setIsExporting(false);
    }
  };

  const handleSyncReplies = async () => {
    setIsSyncingReplies(true);
    try {
      const res = await fetch('/api/admin/marketing/sync-replies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (data.success) {
        if (data.matchedNewReplies > 0) {
          onToast({
            message: `${data.matchedNewReplies} nova(s) resposta(s) detetada(s) e marcada(s) como "Respondeu"!`,
            type: 'success',
          });
          await loadAll();
        } else {
          onToast({
            message: `Caixa info@wehosthere.com verificada (${data.checkedMessages} mensagens recentes): nenhuma nova resposta pendente.`,
            type: 'success',
          });
        }
      } else {
        onToast({
          message: data.error || 'Não foi possível verificar a caixa info@wehosthere.com.',
          type: 'error',
        });
      }
    } catch {
      onToast({ message: 'Erro de rede ao verificar respostas.', type: 'error' });
    } finally {
      setIsSyncingReplies(false);
    }
  };

  const handleCheckDomains = async () => {
    setIsCheckingDomains(true);
    try {
      const targetIds =
        selectedIds.length > 0
          ? selectedIds.slice(0, 15)
          : filteredLeads
              .filter((l) => !l.domainAvailability || l.domainAvailability === 'unknown')
              .slice(0, 15)
              .map((l) => l._id);

      const res = await fetch('/api/admin/marketing/check-domains', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadIds: targetIds }),
      });
      const data = await res.json();
      if (data.success) {
        onToast({
          message: `Verificados ${data.checked} domínio(s): ${data.available} disponíveis, ${data.taken} já registados.`,
          type: 'success',
        });
        await loadAll();
      } else {
        onToast({ message: data.error || 'Erro ao verificar domínios.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro de rede ao verificar domínios.', type: 'error' });
    } finally {
      setIsCheckingDomains(false);
    }
  };

  const handleValidateMx = async () => {
    setIsValidatingMx(true);
    try {
      const res = await fetch('/api/admin/marketing/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'validate_mx',
          leadIds: selectedIds.length > 0 ? selectedIds.slice(0, 50) : undefined,
        }),
      });
      const data = await res.json();
      if (data.success && data.summary) {
        const s = data.summary;
        onToast({
          message: `Validação MX concluída (${s.checked}): ${s.valid} válidos, ${s.invalid} inválidos (pausados).`,
          type: 'success',
        });
        await loadAll();
      } else {
        onToast({ message: data.error || 'Erro ao validar registos MX.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro de rede ao validar MX.', type: 'error' });
    } finally {
      setIsValidatingMx(false);
    }
  };

  const handleRunFollowUps = async () => {
    setIsRunningFollowUps(true);
    try {
      const res = await fetch('/api/admin/marketing/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'run_followups' }),
      });
      const data = await res.json();
      if (data.success && data.summary) {
        const s = data.summary;
        onToast({
          message:
            s.processed === 0
              ? 'Nenhum follow-up D+3/D+7 agendado para hoje.'
              : `Follow-ups executados: ${s.sent} enviados (${s.failed} falhas).`,
          type: 'success',
        });
        await loadAll();
      } else {
        onToast({ message: data.error || 'Erro ao executar follow-ups.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro de rede ao executar follow-ups.', type: 'error' });
    } finally {
      setIsRunningFollowUps(false);
    }
  };

  const handleCancelAiDiscover = () => {
    if (aiAbortRef.current) {
      aiAbortRef.current.abort();
      aiAbortRef.current = null;
    }
    setIsAiDiscovering(false);
    setAiDiscoverStatus('Busca cancelada pelo utilizador.');
  };

  const handleStartAiDiscover = async () => {
    if (!aiSector.trim()) {
      onToast({ message: 'Indique o sector que pretende pesquisar.', type: 'error' });
      return;
    }

    if (aiAbortRef.current) {
      aiAbortRef.current.abort();
    }
    const controller = new AbortController();
    aiAbortRef.current = controller;

    setIsAiDiscovering(true);
    setAiDiscoverStatus('A iniciar pesquisa com IA no Google...');
    setAiDiscoverLogs([]);
    setAiCandidates([]);
    setAiDiscoverSummary(null);

    try {
      const res = await fetch('/api/admin/marketing/leads/ai-discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          sector: aiSector.trim(),
          location: aiLocation.trim() || 'Maputo, Moçambique',
          emailFilter: aiEmailFilter,
          limit: aiLimit,
          initialStatus: aiInitialStatus,
          tag: aiTag.trim() || 'ia-prospeccao',
        }),
      });

      if (!res.ok || !res.body) {
        let errMsg = 'Falha ao iniciar busca com IA.';
        try {
          const errJson = await res.json();
          if (errJson?.error) errMsg = errJson.error;
        } catch {
          // ignore
        }
        onToast({ message: errMsg, type: 'error' });
        setIsAiDiscovering(false);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() || '';

        for (const chunk of chunks) {
          const line = chunk
            .split('\n')
            .find((l) => l.startsWith('data: '));
          if (!line) continue;
          let evt: any;
          try {
            evt = JSON.parse(line.slice(6));
          } catch {
            continue;
          }

          if (evt.type === 'status') {
            setAiDiscoverStatus(evt.message || '');
          } else if (evt.type === 'lead' && evt.lead) {
            const candidate = evt.lead;
            setAiCandidates((prev) => {
              if (prev.some((c) => c.email === candidate.email)) return prev;
              return [...prev, { ...candidate, selected: true }];
            });
            setAiDiscoverLogs((prev) => [
              {
                kind: 'added',
                companyName: candidate.companyName,
                email: candidate.email,
                detail: `Encontrado (${candidate.sector})`,
              },
              ...prev,
            ]);
          } else if (evt.type === 'skipped') {
            const reasonText =
              evt.reason === 'duplicate'
                ? 'Já existe na base'
                : evt.reason === 'email_filter'
                ? 'Filtrado por tipo de e-mail'
                : 'Domínio sem MX válido';
            setAiDiscoverLogs((prev) => [
              {
                kind: 'skipped',
                companyName: evt.companyName || evt.email,
                email: evt.email || '',
                detail: reasonText,
              },
              ...prev,
            ]);
          } else if (evt.type === 'done' && evt.summary) {
            setIsAiDiscovering(false);
            setAiDiscoverSummary(evt.summary);
            setAiDiscoverStatus(
              evt.summary.created > 0
                ? `Pesquisa concluída: ${evt.summary.created} lead(s) pronto(s) para revisão. Escolha quais importar ou descartar.`
                : 'Pesquisa concluída: nenhum novo lead encontrado com os filtros atuais.'
            );
          } else if (evt.type === 'error') {
            setAiDiscoverStatus(evt.error || 'Erro na busca com IA.');
            onToast({ message: evt.error || 'Erro na busca com IA.', type: 'error' });
          }
        }
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        onToast({ message: 'Erro de rede na busca com IA.', type: 'error' });
      }
    } finally {
      setIsAiDiscovering(false);
      aiAbortRef.current = null;
    }
  };

  const handleImportAiCandidates = async () => {
    const selected = aiCandidates.filter((c) => c.selected);
    if (selected.length === 0) {
      onToast({ message: 'Selecione pelo menos um lead para importar.', type: 'error' });
      return;
    }

    setIsImportingAiCandidates(true);
    try {
      const res = await fetch('/api/admin/marketing/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'import_structured',
          leads: selected,
          tag: aiTag.trim() || 'ia-prospeccao',
          defaultStatus: aiInitialStatus,
        }),
      });
      const data = await res.json();
      if (data.success) {
        onToast({
          message: `${data.inserted} lead(s) importado(s) para a base${data.existing > 0 ? ` (${data.existing} já existiam)` : ''}.`,
          type: 'success',
        });
        setAiCandidates([]);
        setAiDiscoverLogs([]);
        setAiDiscoverSummary(null);
        setAiDiscoverStatus('');
        await loadAll();
      } else {
        onToast({ message: data.error || 'Erro ao importar leads.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro de rede ao importar leads.', type: 'error' });
    } finally {
      setIsImportingAiCandidates(false);
    }
  };

  const handleDiscardAiCandidates = () => {
    setAiCandidates([]);
    setAiDiscoverLogs([]);
    setAiDiscoverSummary(null);
    setAiDiscoverStatus('');
    onToast({ message: 'Resultados da pesquisa descartados.', type: 'success' });
  };

  const handleBulkStatusUpdate = async (newStatus: LeadStatus) => {
    if (selectedIds.length === 0) return;
    try {
      const res = await fetch('/api/admin/marketing/leads', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedIds, status: newStatus }),
      });
      const data = await res.json();
      if (data.success) {
        onToast({
          message: `${selectedIds.length} empresas atualizadas para "${STATUS_LABELS[newStatus].label}".`,
          type: 'success',
        });
        await loadAll();
      }
    } catch {
      onToast({ message: 'Erro ao atualizar estado em massa.', type: 'error' });
    }
  };

  const handleDeleteLeads = async (ids: string[]) => {
    if (ids.length === 0) return;
    try {
      const res = await fetch('/api/admin/marketing/leads', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      const data = await res.json();
      if (data.success) {
        setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
        onToast({ message: `${data.deleted} lead(s) removido(s).`, type: 'success' });
        await loadAll();
      }
    } catch {
      onToast({ message: 'Erro ao remover lead(s).', type: 'error' });
    }
  };

  const toggleSelectAllFiltered = () => {
    const filteredIds = filteredLeads.map((l) => l._id);
    const allSelected = filteredIds.length > 0 && filteredIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
    } else {
      setSelectedIds(Array.from(new Set([...selectedIds, ...filteredIds])));
      setCampaignBatchLimit(null);
    }
  };

  const handleSelectBatch = (size: number | 'all') => {
    if (selectableFilteredLeads.length === 0) {
      onToast({
        message: 'Nenhum lead elegível (não contactado e sem opt-out) nos filtros atuais.',
        type: 'error',
      });
      return;
    }

    const chosen =
      size === 'all' ? selectableFilteredLeads : selectableFilteredLeads.slice(0, size);
    const ids = chosen.map((l) => l._id);
    setSelectedIds(ids);
    setCampaignBatchLimit(null);

    onToast({
      message:
        size === 'all'
          ? `${ids.length} lead(s) elegível(is) selecionado(s) (ordenados por prioridade).`
          : `Lote de ${ids.length} lead(s) elegível(is) selecionado(s) (prioridade alta primeiro).`,
      type: 'success',
    });
  };

  const handleClearSelection = () => {
    setSelectedIds([]);
    setCampaignBatchLimit(null);
  };

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) || templates[0] || null,
    [templates, selectedTemplateId]
  );

  const handleSelectTemplate = (templateId: string) => {
    setSelectedTemplateId(templateId);
    const found = templates.find((t) => t.id === templateId);
    if (found) {
      setAdKey(found.adKey || found.id);
      setSubject(found.subject);
      setBody(found.body);
      setIncludeVisualGallery(
        found.includeVisualGallery !== undefined
          ? Boolean(found.includeVisualGallery)
          : templateId === 'dezembro_completo' || templateId === 'visual_3_imagens'
      );
      setEmailLayout(found.layout === 'formal' ? 'formal' : 'marketing');
      setSendMode(found.layout === 'formal' ? 'direct' : 'campaign');
      if (templateId === 'proposta_consultor_individual') {
        setFromName('Afonso Domingos');
      } else if (found.layout !== 'formal') {
        setFromName('WEHOSTHERE Comercial');
      }
      if (templateId === 'followup_7dias' || templateId === 'janeiro_followup_2027') {
        setAudienceMode('not_received_ad');
      }
    }
  };

  const handleQuickSaveTemplate = async () => {
    if (!selectedTemplate) return;
    if (!subject.trim() || !body.trim()) {
      onToast({ message: 'Assunto e mensagem não podem estar vazios.', type: 'error' });
      return;
    }
    setIsSavingTemplate(true);
    try {
      const res = await fetch('/api/admin/marketing/templates', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          _id: selectedTemplate._id,
          templateId: selectedTemplate.id,
          adKey: adKey.trim().toLowerCase() || selectedTemplate.id,
          layout: emailLayout,
          includeVisualGallery,
          subject,
          body,
        }),
      });
      const data = await res.json();
      if (data.success && data.template) {
        setTemplates((prev) =>
          prev.map((t) => (t.id === data.template.id ? data.template : t))
        );
        onToast({
          message: `Alterações guardadas no modelo "${data.template.name}".`,
          type: 'success',
        });
      } else {
        onToast({ message: data.error || 'Erro ao guardar modelo.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro de rede ao guardar modelo.', type: 'error' });
    } finally {
      setIsSavingTemplate(false);
    }
  };

  const handleSaveTemplateModal = async () => {
    if (!templateModal) return;
    if (!templateModal.name.trim() || !templateModal.subject.trim() || !templateModal.body.trim()) {
      onToast({ message: 'Preencha nome, assunto e mensagem do modelo.', type: 'error' });
      return;
    }
    setIsSavingTemplate(true);
    try {
      const isEdit = templateModal.mode === 'edit';
      const res = await fetch('/api/admin/marketing/templates', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(isEdit ? { _id: templateModal._id, templateId: templateModal.templateId } : {}),
          name: templateModal.name.trim(),
          badge: templateModal.badge.trim() || 'Personalizado',
          adKey: templateModal.adKey.trim().toLowerCase(),
          layout: templateModal.layout,
          includeVisualGallery: templateModal.includeVisualGallery,
          subject: templateModal.subject,
          body: templateModal.body,
        }),
      });
      const data = await res.json();
      if (data.success && data.template) {
        const saved: MarketingTemplateRecord = data.template;
        if (isEdit) {
          setTemplates((prev) => prev.map((t) => (t.id === saved.id ? saved : t)));
        } else {
          setTemplates((prev) => [...prev, saved]);
          setSelectedTemplateId(saved.id);
        }
        setAdKey(saved.adKey || saved.id);
        setSubject(saved.subject);
        setBody(saved.body);
        setEmailLayout(saved.layout === 'formal' ? 'formal' : 'marketing');
        setIncludeVisualGallery(Boolean(saved.includeVisualGallery));
        setTemplateModal(null);
        onToast({
          message: isEdit
            ? `Modelo "${saved.name}" atualizado na base de dados.`
            : `Novo modelo "${saved.name}" guardado na base de dados!`,
          type: 'success',
        });
      } else {
        onToast({ message: data.error || 'Erro ao guardar modelo.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro de rede ao guardar modelo.', type: 'error' });
    } finally {
      setIsSavingTemplate(false);
    }
  };

  const handleDeleteTemplate = async (tpl: MarketingTemplateRecord) => {
    if (!tpl._id || tpl.isSystem) return;
    if (!window.confirm(`Tem a certeza de que deseja eliminar o modelo "${tpl.name}"?`)) {
      return;
    }
    setIsSavingTemplate(true);
    try {
      const res = await fetch(`/api/admin/marketing/templates?id=${encodeURIComponent(tpl._id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        const remaining = templates.filter((t) => t._id !== tpl._id);
        setTemplates(remaining);
        if (selectedTemplateId === tpl.id && remaining[0]) {
          handleSelectTemplate(remaining[0].id);
        }
        onToast({ message: `Modelo "${tpl.name}" eliminado.`, type: 'success' });
      } else {
        onToast({ message: data.error || 'Erro ao eliminar modelo.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro de rede ao eliminar modelo.', type: 'error' });
    } finally {
      setIsSavingTemplate(false);
    }
  };

  const handleUploadPdfAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsUploadingPdf(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/admin/marketing/attachments', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (data.success && data.attachment) {
        const uploaded: MarketingAttachmentItem = data.attachment;
        setAvailableAttachments((prev) => {
          const exists = prev.some((item) => item.filename === uploaded.filename);
          return exists
            ? prev.map((item) => (item.filename === uploaded.filename ? uploaded : item))
            : [...prev, uploaded];
        });
        setSelectedAttachments((prev) =>
          prev.includes(uploaded.filename) ? prev : [...prev, uploaded.filename]
        );
        onToast({ message: `Anexo "${uploaded.filename}" carregado e selecionado!`, type: 'success' });
      } else {
        onToast({ message: data.error || 'Erro ao carregar PDF.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro de rede ao carregar PDF.', type: 'error' });
    } finally {
      setIsUploadingPdf(false);
    }
  };

  const handleSaveWhatsAppSettings = async () => {
    const digits = whatsappNumber.replace(/\D+/g, '');
    if (digits.length < 9 || digits.length > 15) {
      onToast({
        message: 'Número inválido. Indique entre 9 e 15 dígitos (ex.: 258847877405).',
        type: 'error',
      });
      return;
    }
    setIsSavingSettings(true);
    try {
      const res = await fetch('/api/admin/marketing/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          whatsappNumber: digits,
          whatsappButtonEnabled: includeWhatsAppButton,
        }),
      });
      const data = await res.json();
      if (data.success && data.settings) {
        setWhatsappNumber(data.settings.whatsappNumber);
        setSavedWhatsappNumber(data.settings.whatsappNumber);
        setIncludeWhatsAppButton(data.settings.whatsappButtonEnabled);
        setSavedIncludeWhatsAppButton(data.settings.whatsappButtonEnabled);
        onToast({
          message: `WhatsApp padrão guardado: ${formatWhatsAppDisplay(data.settings.whatsappNumber)}.`,
          type: 'success',
        });
      } else {
        onToast({ message: data.error || 'Erro ao guardar número de WhatsApp.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro de rede ao guardar número de WhatsApp.', type: 'error' });
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleSendDirect = async () => {
    if (!directEmail.trim() || !directEmail.includes('@')) {
      onToast({ message: 'Informe o e-mail de destino da empresa/cliente.', type: 'error' });
      return;
    }
    if (!subject.trim() || !body.trim()) {
      onToast({ message: 'Assunto e mensagem da proposta são obrigatórios.', type: 'error' });
      return;
    }
    setIsSendingDirect(true);
    try {
      const res = await fetch('/api/admin/marketing/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send_direct',
          toEmail: directEmail.trim(),
          companyName: directCompany.trim() || directEmail.trim().split('@')[0],
          reference: directReference.trim(),
          subject,
          body,
          fromEmail,
          fromName,
          replyTo,
          attachmentFilenames: selectedAttachments,
          includeVisualGallery,
          layout: emailLayout,
          emailProvider,
          whatsappNumber,
          includeWhatsAppButton,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setProviderLimitAlert(null);
        setLastDirectSentBanner(data.message || `Proposta enviada com sucesso para ${directEmail.trim()}!`);
        setDirectEmail('');
        setDirectCompany('');
        setDirectReference('');
        onToast({ message: data.message || 'Proposta enviada com sucesso!', type: 'success' });
        await loadAll();
        onRefreshParent?.();
      } else {
        if (data.limitReached) {
          setProviderLimitAlert(
            data.error || 'Limite diário da Resend atingido. Mude o servidor de envio para Migadu SMTP.'
          );
        }
        onToast({ message: data.error || 'Falha ao enviar proposta.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro de rede ao enviar proposta.', type: 'error' });
    } finally {
      setIsSendingDirect(false);
    }
  };

  const handleOpenCampaignFromSelection = () => {
    const base = selectedLeads.length > 0 ? selectedLeads : filteredLeads;
    const hasUncontacted = base.some(
      (l) => l.status === 'aguarda_validacao' || l.status === 'validado'
    );
    const hasAlreadyContacted = base.some(
      (l) => l.status === 'contactado' || l.status === 'respondeu' || l.status === 'convertido'
    );
    if (!hasUncontacted && hasAlreadyContacted) {
      setAudienceMode('not_received_ad');
    }
    if (selectedLeads.length > 0) {
      setCampaignBatchLimit(null);
    }
    setSubView('campaign');
  };

  const handleSendTest = async () => {
    if (!testEmail.trim() || !testEmail.includes('@')) {
      onToast({ message: 'Indique o seu e-mail para receber o teste.', type: 'error' });
      return;
    }
    setIsSendingTest(true);
    try {
      const res = await fetch('/api/admin/marketing/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send_test',
          testEmail: testEmail.trim(),
          subject,
          body,
          fromEmail,
          fromName,
          replyTo,
          sampleLead: previewLead,
          attachmentFilenames: selectedAttachments,
          includeVisualGallery,
          layout: emailLayout,
          emailProvider,
          whatsappNumber,
          includeWhatsAppButton,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setProviderLimitAlert(null);
        onToast({ message: data.message || 'E-mail de teste enviado!', type: 'success' });
      } else {
        if (data.limitReached) {
          setProviderLimitAlert(
            data.error || 'Limite diário da Resend atingido. Mude o servidor de envio para Migadu SMTP.'
          );
        }
        onToast({ message: data.error || 'Falha ao enviar teste.', type: 'error' });
      }
    } catch {
      onToast({ message: 'Erro de rede ao enviar teste.', type: 'error' });
    } finally {
      setIsSendingTest(false);
    }
  };

  const handleSaveSuggestedDomain = async (lead: MarketingLeadRecord) => {
    const cleanDomain = domainDraft
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0];
    if (!cleanDomain || !cleanDomain.includes('.')) {
      onToast({ message: 'Informe um domínio válido (ex: artsoft.co.mz).', type: 'error' });
      return;
    }
    const prefix = (lead.suggestedEmail || 'geral@').split('@')[0] || 'geral';
    const newSuggestedEmail = `${prefix}@${cleanDomain}`;
    const ok = await handleUpdateLeadField(lead._id, {
      suggestedDomain: cleanDomain,
      suggestedEmail: newSuggestedEmail,
    });
    if (ok) {
      setEditingDomainLeadId(null);
      setDomainDraft('');
      onToast({ message: `Sugestão atualizada para ${newSuggestedEmail}.`, type: 'success' });
    }
  };

  const isLimitErrorText = (msg?: string) =>
    Boolean(msg && /limit|quota|exceeded|550 5\.7\.1|outgoing limits|daily/i.test(msg));

  const handleRetryFailedCampaign = (
    camp: MarketingCampaignRecord,
    overrideProvider?: 'auto' | 'migadu' | 'sendgrid'
  ) => {
    const failedEmails = new Set((camp.failedDetails || []).map((f) => f.email.toLowerCase()));
    const matchingIds = leads
      .filter((l) => failedEmails.has(l.email.toLowerCase()) && l.status !== 'opt_out')
      .map((l) => l._id);

    if (matchingIds.length === 0) {
      onToast({ message: 'Nenhum dos contactos falhados está disponível na lista.', type: 'error' });
      return;
    }

    const nextProvider =
      overrideProvider || (emailProvider === 'resend' ? 'auto' : emailProvider);
    setRetryingCampaignId(camp._id);
    setSendMode('campaign');
    setEmailProvider(nextProvider);
    setSelectedIds(matchingIds);
    setAudienceMode('force_resend');
    setCampaignName(camp.name);
    setSubView('campaign');
    onToast({
      message:
        nextProvider === 'sendgrid'
          ? `${matchingIds.length} contacto(s) falhado(s) selecionados para reenvio via SendGrid.`
          : `${matchingIds.length} contacto(s) falhado(s) selecionados para reenvio (fallback Migadu ativo).`,
      type: 'success',
    });
  };

  const handleSendCampaign = async (resume?: {
    campaignId?: string;
    remainingLeads: MarketingLeadRecord[];
    total: number;
    processed: number;
    sent: number;
    failed: number;
    skipped: number;
  }) => {
    setIsConfirmOpen(false);
    const queue = resume ? resume.remainingLeads : eligibleForCampaign;
    if (queue.length === 0) {
      onToast({ message: 'Não há leads elegíveis para esta campanha.', type: 'error' });
      return;
    }

    const BATCH_SIZE = 5;
    const total = resume ? resume.total : queue.length;
    const initialProcessed = resume ? resume.processed : 0;
    let activeCampaignId = resume?.campaignId;
    let totalSent = resume?.sent || 0;
    let totalFailed = resume?.failed || 0;
    let totalSkipped = resume?.skipped || 0;

    pauseRequestedRef.current = false;
    setIsPauseRequested(false);
    setPausedBatch(null);
    setIsSendingCampaign(true);
    setSendProgress({ processed: initialProcessed, total, sent: totalSent, failed: totalFailed });

    try {
      let pausedMidRun = false;
      let abortedWithError = false;

      for (let start = 0; start < queue.length; start += BATCH_SIZE) {
        const batch = queue.slice(start, start + BATCH_SIZE);
        const isFinalBatch = start + BATCH_SIZE >= queue.length;

        const res = await fetch('/api/admin/marketing/campaigns', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'send_campaign',
            campaignId: activeCampaignId,
            retryCampaignId: retryingCampaignId || undefined,
            totalCampaignRecipients: total,
            isFinalBatch,
            name: campaignName,
            variantLabel: variantLabel.trim() || undefined,
            followUpEnabled,
            subject,
            body,
            leadIds: batch.map((l) => l._id),
            fromEmail,
            fromName,
            replyTo,
            delayMs,
            skipAlreadyContacted: audienceMode === 'never_contacted',
            excludeResponded,
            audienceMode,
            templateId: selectedTemplateId,
            adKey: adKey.trim().toLowerCase() || selectedTemplateId,
            attachmentFilenames: selectedAttachments,
            includeVisualGallery,
            layout: emailLayout,
            emailProvider,
            whatsappNumber,
            includeWhatsAppButton,
          }),
        });
        const contentType = res.headers.get('content-type') || '';
        const data = contentType.includes('application/json')
          ? await res.json().catch(() => null)
          : null;
        if (!res.ok || !data?.success) {
          abortedWithError = true;
          const baseError =
            data?.error ||
            `Erro HTTP ${res.status} ao disparar lote da campanha.`;
          onToast({
            message:
              totalSent > 0
                ? `${baseError} (${totalSent} já enviados antes da falha.)`
                : baseError,
            type: 'error',
          });
          break;
        }

        if (data.campaign?._id) {
          activeCampaignId = data.campaign._id;
        }

        const s = data.summary || { sent: 0, failed: 0, skipped: 0 };
        totalSent += s.sent || 0;
        totalFailed += s.failed || 0;
        totalSkipped += s.skipped || 0;
        if (s.limitReached) {
          setProviderLimitAlert(
            'Limite de envio atingido nos servidores atuais. Pode mudar para SendGrid ou Migadu SMTP para continuar.'
          );
        }
        const processedNow = Math.min(initialProcessed + start + batch.length, total);

        setSendProgress({
          processed: processedNow,
          total,
          sent: totalSent,
          failed: totalFailed,
        });

        if (pauseRequestedRef.current && !isFinalBatch) {
          pausedMidRun = true;
          const remainingLeads = queue.slice(start + batch.length);
          setPausedBatch({
            campaignId: activeCampaignId,
            remainingLeads,
            total,
            processed: processedNow,
            sent: totalSent,
            failed: totalFailed,
            skipped: totalSkipped,
          });
          onToast({
            message: `Disparo pausado (${processedNow}/${total}). Pode retomar quando quiser.`,
            type: 'success',
          });
          break;
        }
      }

      if (!pausedMidRun && !abortedWithError) {
        onToast({
          message: `Campanha concluída: ${totalSent} enviados, ${totalFailed} falhas, ${totalSkipped} ignorados.`,
          type: totalFailed > 0 && totalSent === 0 ? 'error' : 'success',
        });
        setSelectedIds([]);
        setCampaignBatchLimit(null);
        setRetryingCampaignId(null);
        setPausedBatch(null);
        await loadAll();
        onRefreshParent?.();
        setSubView('history');
      } else {
        await loadAll();
      }
    } catch {
      onToast({ message: 'Erro de ligação durante o disparo da campanha.', type: 'error' });
    } finally {
      setIsSendingCampaign(false);
      setIsPauseRequested(false);
      pauseRequestedRef.current = false;
      setSendProgress(null);
    }
  };

  const handleFinishPausedCampaign = async () => {
    setPausedBatch(null);
    setSelectedIds([]);
    setCampaignBatchLimit(null);
    setRetryingCampaignId(null);
    await loadAll();
    onRefreshParent?.();
    onToast({
      message: 'Campanha encerrada com o progresso atual guardado no histórico.',
      type: 'success',
    });
    setSubView('history');
  };

  return (
    <div className="space-y-6">
      {/* Modal Criar / Editar Modelo de Prospeção */}
      {templateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-gray-200 rounded-xl max-w-2xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                  <Save className="w-4 h-4 text-[#3e6ae1]" />
                  {templateModal.mode === 'edit'
                    ? 'Editar Modelo / Anúncio'
                    : 'Guardar Novo Modelo / Anúncio'}
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Guardado diretamente no MongoDB para reutilizares em futuras campanhas.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTemplateModal(null)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-full hover:bg-gray-100 cursor-pointer"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">Nome do Modelo *</label>
                <input
                  type="text"
                  value={templateModal.name}
                  onChange={(e) =>
                    setTemplateModal((prev) => (prev ? { ...prev, name: e.target.value } : prev))
                  }
                  placeholder="ex: Campanha Janeiro - Websites Corporativos"
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-900"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Etiqueta (Badge)</label>
                <input
                  type="text"
                  value={templateModal.badge}
                  onChange={(e) =>
                    setTemplateModal((prev) => (prev ? { ...prev, badge: e.target.value } : prev))
                  }
                  placeholder="ex: Promo Jan"
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Código do Anúncio (adKey)
                </label>
                <input
                  type="text"
                  value={templateModal.adKey}
                  onChange={(e) =>
                    setTemplateModal((prev) => (prev ? { ...prev, adKey: e.target.value } : prev))
                  }
                  placeholder="ex: websites-jan2027"
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-mono text-gray-900"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Layout</label>
                <select
                  value={templateModal.layout}
                  onChange={(e) =>
                    setTemplateModal((prev) =>
                      prev
                        ? { ...prev, layout: e.target.value === 'formal' ? 'formal' : 'marketing' }
                        : prev
                    )
                  }
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold text-gray-900"
                >
                  <option value="marketing">Campanha Comercial (Banner + Opt-out)</option>
                  <option value="formal">Formal (Proposta / Consultoria)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Assunto *</label>
              <input
                type="text"
                value={templateModal.subject}
                onChange={(e) =>
                  setTemplateModal((prev) => (prev ? { ...prev, subject: e.target.value } : prev))
                }
                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-900"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Corpo da Mensagem *</label>
              <textarea
                rows={8}
                value={templateModal.body}
                onChange={(e) =>
                  setTemplateModal((prev) => (prev ? { ...prev, body: e.target.value } : prev))
                }
                className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-900 leading-relaxed"
              />
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
              <input
                type="checkbox"
                checked={templateModal.includeVisualGallery}
                onChange={(e) =>
                  setTemplateModal((prev) =>
                    prev ? { ...prev, includeVisualGallery: e.target.checked } : prev
                  )
                }
                className="rounded border-gray-300 text-[#3e6ae1]"
              />
              Incluir galeria visual (Wehosthere-1, 2 e 3) por padrão
            </label>

            <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setTemplateModal(null)}
                className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isSavingTemplate}
                onClick={handleSaveTemplateModal}
                className="px-4 py-2 rounded-md bg-[#3e6ae1] hover:bg-[#3457c0] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {isSavingTemplate
                  ? 'A guardar...'
                  : templateModal.mode === 'edit'
                  ? 'Guardar Alterações'
                  : 'Guardar Modelo'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Observação / Resposta do Lead */}
      {editingNoteLead && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-gray-200 rounded-xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                  <MessageSquareText className="w-4 h-4 text-blue-600" />
                  Nota / Resposta Comercial
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  {editingNoteLead.companyName} ({editingNoteLead.email})
                </p>
              </div>
              <button
                onClick={() => setEditingNoteLead(null)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-full hover:bg-gray-100 cursor-pointer"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <textarea
              rows={4}
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder="Ex.: Respondeu interessada em 5 contas de e-mail corporativo + domínio .co.mz. Pediu orçamento para segunda-feira."
              className="w-full bg-gray-50 border border-gray-200 rounded-2xl p-3.5 text-xs text-gray-800 focus:bg-white focus:outline-none focus:border-blue-500"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingNoteLead(null)}
                className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveNote}
                className="px-4 py-2 rounded-md bg-[#3e6ae1] hover:bg-[#3457c0] text-white text-xs font-medium cursor-pointer"
              >
                Guardar Nota
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={isConfirmOpen}
        title="Confirmar Disparo de Campanha B2B"
        message={`Vai enviar e-mails personalizados para ${eligibleForCampaign.length} empresa(s) com ${selectedAttachments.length} anexo(s) PDF e intervalo seguro de ${delayMs}ms entre cada envio.${eligibleForCampaign.length > 100 ? ' Nota: acima de 100 e-mails pode atingir o limite diário da Resend e ativar o fallback Migadu SMTP.' : ''} Leads com opt-out são ignorados automaticamente. Deseja continuar?`}
        confirmText="Sim, Iniciar Disparo"
        cancelText="Cancelar"
        onConfirm={() => handleSendCampaign()}
        onCancel={() => setIsConfirmOpen(false)}
      />

      {/* CABEÇALHO COMPACTO E MODERNO (TEMA BRANCO) */}
      <div className="relative overflow-hidden rounded-2xl bg-white text-[#171a20] px-5 py-5 sm:px-7 sm:py-6 shadow-xs border border-slate-200/90">
        <div
          className="pointer-events-none absolute -right-12 -top-12 w-64 h-64 rounded-full opacity-15 blur-2xl"
          style={{ background: 'radial-gradient(circle, rgba(62,106,225,0.45) 0%, transparent 70%)' }}
        />
        <div className="relative flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#3e6ae1]/10 border border-[#3e6ae1]/20 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-[#3e6ae1]" />
            </div>
            <div>
              <span className="inline-block text-[10px] font-bold uppercase tracking-[0.18em] text-[#3e6ae1]">
                Prospeção B2B
              </span>
              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-[#171a20] leading-tight">
                Campanhas &amp; Leads
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleOpenCampaignFromSelection}
              className="px-5 py-2.5 rounded-xl bg-[#3e6ae1] hover:bg-[#3457c0] text-white text-xs sm:text-sm font-semibold transition-all duration-150 active:scale-[0.98] cursor-pointer shadow-xs"
            >
              Compor Campanha ({eligibleForCampaign.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setSubView('leads');
                setShowAiDiscover(true);
              }}
              className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 text-[#171a20] border border-slate-200 text-xs sm:text-sm font-semibold transition-all duration-150 active:scale-[0.98] cursor-pointer flex items-center gap-1.5"
            >
              <Sparkles className="w-4 h-4 text-[#3e6ae1]" />
              Buscar com IA
            </button>
            <button
              type="button"
              onClick={() => {
                setSubView('leads');
                setShowImporter(true);
              }}
              className="px-5 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs sm:text-sm font-semibold transition-all duration-150 active:scale-[0.98] cursor-pointer"
            >
              Importar Lista
            </button>
          </div>
        </div>
      </div>

      {/* Cartões de Resumo (Compactos) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="bg-white border border-gray-200/90 rounded-xl px-4 py-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Total Leads</span>
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin text-gray-400 mt-1.5" />
          ) : (
            <p className="text-xl sm:text-2xl font-bold tabular-nums text-[#171a20] mt-0.5">{stats.total}</p>
          )}
        </div>
        <div className="bg-white border border-gray-200/90 rounded-xl px-4 py-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Usam Gmail</span>
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin text-[#3e6ae1]/60 mt-1.5" />
          ) : (
            <p className="text-xl sm:text-2xl font-bold tabular-nums text-[#3e6ae1] mt-0.5">{stats.gmail}</p>
          )}
        </div>
        <div className="bg-white border border-gray-200/90 rounded-xl px-4 py-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Prioridade Alta</span>
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin text-gray-400 mt-1.5" />
          ) : (
            <p className="text-xl sm:text-2xl font-bold tabular-nums text-[#171a20] mt-0.5">{stats.alta}</p>
          )}
        </div>
        <div className="bg-white border border-gray-200/90 rounded-xl px-4 py-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Por Contactar</span>
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin text-amber-500/60 mt-1.5" />
          ) : (
            <p className="text-xl sm:text-2xl font-bold tabular-nums text-amber-600 mt-0.5">
              {stats.aguarda_validacao + stats.validado}
            </p>
          )}
        </div>
        <div className="bg-white border border-gray-200/90 rounded-xl px-4 py-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Contactados</span>
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin text-gray-400 mt-1.5" />
          ) : (
            <p className="text-xl sm:text-2xl font-bold tabular-nums text-[#171a20] mt-0.5">{stats.contactado}</p>
          )}
        </div>
        <div className="bg-white border border-gray-200/90 rounded-xl px-4 py-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Respostas / Fechos</span>
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin text-emerald-500/60 mt-1.5" />
          ) : (
            <p className="text-xl sm:text-2xl font-bold tabular-nums text-emerald-600 mt-0.5">{stats.respondeu + stats.convertido}</p>
          )}
        </div>
      </div>

      {/* Sub-navegação Minimalista */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-gray-200 rounded-lg p-2.5">
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setSubView('leads')}
            className={`px-4 py-2 rounded-md text-xs font-medium flex items-center gap-2 transition cursor-pointer ${
              subView === 'leads'
                ? 'bg-[#171a20] text-white'
                : 'bg-transparent text-[#393c41] hover:bg-[#f4f4f4]'
            }`}
          >
            <Building2 className="w-4 h-4" />
            Base de Empresas ({leads.length})
          </button>
          <button
            onClick={handleOpenCampaignFromSelection}
            className={`px-4 py-2 rounded-md text-xs font-medium flex items-center gap-2 transition cursor-pointer ${
              subView === 'campaign'
                ? 'bg-[#171a20] text-white'
                : 'bg-transparent text-[#393c41] hover:bg-[#f4f4f4]'
            }`}
          >
            <Send className="w-4 h-4" />
            Compor &amp; Disparar ({eligibleForCampaign.length})
          </button>
          <button
            onClick={() => setSubView('history')}
            className={`px-4 py-2 rounded-md text-xs font-medium flex items-center gap-2 transition cursor-pointer ${
              subView === 'history'
                ? 'bg-[#171a20] text-white'
                : 'bg-transparent text-[#393c41] hover:bg-[#f4f4f4]'
            }`}
          >
            <History className="w-4 h-4" />
            Campanhas Enviadas ({campaigns.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={handleCheckDomains}
            disabled={isCheckingDomains}
            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 disabled:opacity-50 text-slate-700 text-xs font-medium transition-all duration-150 active:scale-[0.98] cursor-pointer"
            title="Verificar disponibilidade dos domínios sugeridos (até 15 por clique)"
          >
            {isCheckingDomains ? 'A verificar domínios...' : 'Verificar Domínios'}
          </button>
          <button
            onClick={handleValidateMx}
            disabled={isValidatingMx}
            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 disabled:opacity-50 text-slate-700 text-xs font-medium transition-all duration-150 active:scale-[0.98] cursor-pointer"
            title="Validar registos MX dos e-mails antes do envio e pausar domínios inválidos"
          >
            {isValidatingMx ? 'A validar MX...' : 'Validar MX'}
          </button>
          <button
            onClick={handleRunFollowUps}
            disabled={isRunningFollowUps}
            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 disabled:opacity-50 text-slate-700 text-xs font-medium transition-all duration-150 active:scale-[0.98] cursor-pointer"
            title="Executar cadências de follow-up D+3 e D+7 agendadas"
          >
            {isRunningFollowUps ? 'A enviar follow-ups...' : 'Follow-ups D+3/D+7'}
          </button>
          <button
            onClick={handleSyncReplies}
            disabled={isSyncingReplies}
            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 disabled:opacity-50 text-slate-700 text-xs font-medium transition-all duration-150 active:scale-[0.98] cursor-pointer"
            title="Verificar se alguma empresa já respondeu na caixa de entrada info@wehosthere.com"
          >
            {isSyncingReplies ? 'A verificar respostas...' : 'Verificar Respostas'}
          </button>
          <button
            onClick={() => handleExportCsv('responses')}
            disabled={isExporting}
            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 disabled:opacity-50 text-slate-700 text-xs font-medium transition-all duration-150 active:scale-[0.98] cursor-pointer"
            title="Exportar empresas que responderam ou converteram em CSV (Excel)"
          >
            Respostas ({stats.respondeu + stats.convertido})
          </button>
          <button
            onClick={() => handleExportCsv('filtered')}
            disabled={isExporting}
            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 disabled:opacity-50 text-slate-700 text-xs font-medium transition-all duration-150 active:scale-[0.98] cursor-pointer"
            title="Exportar lista atual com filtros aplicados em CSV"
          >
            Exportar CSV
          </button>
          <button
            onClick={() => {
              setSubView('leads');
              setShowAiDiscover((v) => !v);
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all duration-150 active:scale-[0.98] cursor-pointer ${
              showAiDiscover
                ? 'bg-[#171a20] text-white shadow-sm'
                : 'bg-[#171a20] hover:bg-slate-800 text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#8aa9ff]" />
            Buscar com IA
          </button>
          <button
            onClick={() => {
              setSubView('leads');
              setShowImporter((v) => !v);
            }}
            className="px-3.5 py-1.5 rounded-lg bg-[#3e6ae1] hover:bg-[#3457c0] text-white text-xs font-semibold transition-all duration-150 active:scale-[0.98] cursor-pointer"
          >
            Importar Lista
          </button>
          <button
            onClick={loadAll}
            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 text-slate-700 transition cursor-pointer"
            title="Recarregar leads"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* SUB-VISTA 1: BASE DE EMPRESAS */}
      {subView === 'leads' && (
        <div className="space-y-5">
          {/* Painel de Busca de Leads com IA em Tempo Real */}
          {showAiDiscover && (
            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 space-y-5 shadow-sm transition-all duration-300">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-semibold text-[#171a20] tracking-tight flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#3e6ae1]" />
                    Buscar Novos Leads com IA
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Pesquisa empresas reais na web, valida o registo MX e apresenta para revisão antes de importar.
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-3.5 py-2 text-right">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      Meta Diária IA
                    </div>
                    <div className="text-xs font-bold text-[#171a20] tabular-nums">
                      {aiDailyStats.todayCount} / {aiDailyStats.goal} empresas
                    </div>
                    <div className="w-32 h-1.5 bg-slate-200 rounded-full overflow-hidden mt-1.5">
                      <div
                        className="h-full bg-[#3e6ae1] rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.min(100, Math.round((aiDailyStats.todayCount / Math.max(1, aiDailyStats.goal)) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAiDiscover(false)}
                    className="text-xs font-medium text-slate-500 hover:text-[#171a20] px-2.5 py-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1.5">Sector / Nicho</label>
                  <input
                    type="text"
                    value={aiSector}
                    onChange={(e) => setAiSector(e.target.value)}
                    disabled={isAiDiscovering}
                    placeholder="Ex: Construção Civil, Consultoria, Turismo"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-[#171a20] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#3e6ae1]/15 focus:border-[#3e6ae1] transition"
                  />
                  <div className="flex flex-wrap gap-1 mt-2">
                    {[
                      'Tecnologia',
                      'Construção',
                      'Consultoria',
                      'Imobiliária',
                      'Turismo',
                      'Contabilidade',
                      'Saúde / Clínicas',
                      'Educação',
                      'Logística',
                      'Comércio',
                      'Restauração',
                      'Advocacia',
                    ].map((s) => (
                      <button
                        key={s}
                        type="button"
                        disabled={isAiDiscovering}
                        onClick={() => setAiSector(s)}
                        className={`text-[10px] px-2 py-0.5 rounded-full transition-all duration-150 active:scale-95 cursor-pointer ${
                          aiSector === s
                            ? 'bg-[#171a20] text-white font-semibold shadow-xs'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1.5">Cidade / Província / País</label>
                  <input
                    type="text"
                    value={aiLocation}
                    onChange={(e) => setAiLocation(e.target.value)}
                    disabled={isAiDiscovering}
                    placeholder="Ex: Maputo, Beira, Niassa, Nampula..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-[#171a20] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#3e6ae1]/15 focus:border-[#3e6ae1] transition"
                  />
                  <div className="flex flex-wrap gap-1 mt-2">
                    {[
                      'Maputo, Moçambique',
                      'Matola, Moçambique',
                      'Beira, Moçambique',
                      'Nampula, Moçambique',
                      'Niassa, Moçambique',
                      'Tete, Moçambique',
                      'Quelimane, Moçambique',
                      'Chimoio, Moçambique',
                      'Pemba, Moçambique',
                      'Inhambane, Moçambique',
                      'Moçambique',
                    ].map((loc) => (
                      <button
                        key={loc}
                        type="button"
                        disabled={isAiDiscovering}
                        onClick={() => setAiLocation(loc)}
                        className={`text-[10px] px-2 py-0.5 rounded-full transition-all duration-150 active:scale-95 cursor-pointer ${
                          aiLocation === loc
                            ? 'bg-[#171a20] text-white font-semibold shadow-xs'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                        }`}
                      >
                        {loc === 'Moçambique' ? 'Todo País' : loc.split(',')[0]}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1.5">Tipo de E-mail</label>
                  <select
                    value={aiEmailFilter}
                    onChange={(e) =>
                      setAiEmailFilter(e.target.value as 'all' | 'gmail' | 'corporativo' | 'gratuito')
                    }
                    disabled={isAiDiscovering}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-[#171a20] focus:bg-white focus:outline-none focus:border-[#3e6ae1] transition"
                  >
                    <option value="all">Todos (Gmail + Corporativo)</option>
                    <option value="gmail">Apenas Gmail (@gmail.com)</option>
                    <option value="corporativo">Apenas E-mail Corporativo</option>
                    <option value="gratuito">Apenas E-mails Gratuitos</option>
                  </select>
                  <label className="block text-[11px] font-semibold text-slate-600 mt-3 mb-1.5">Quantidade</label>
                  <select
                    value={aiLimit}
                    onChange={(e) => setAiLimit(Number(e.target.value))}
                    disabled={isAiDiscovering}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-[#171a20] focus:bg-white focus:outline-none focus:border-[#3e6ae1] transition"
                  >
                    {[5, 10, 15, 20, 25].map((n) => (
                      <option key={n} value={n}>
                        Até {n} novos leads
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1.5">Estado Inicial</label>
                  <select
                    value={aiInitialStatus}
                    onChange={(e) => setAiInitialStatus(e.target.value as 'aguarda_validacao' | 'validado')}
                    disabled={isAiDiscovering}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-[#171a20] focus:bg-white focus:outline-none focus:border-[#3e6ae1] transition"
                  >
                    <option value="aguarda_validacao">Aguarda validação (Revisar antes)</option>
                    <option value="validado">Validado (Pronto a contactar)</option>
                  </select>
                  <label className="block text-[11px] font-semibold text-slate-600 mt-3 mb-1.5">Etiqueta</label>
                  <input
                    type="text"
                    value={aiTag}
                    onChange={(e) => setAiTag(e.target.value)}
                    disabled={isAiDiscovering}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-[#171a20] focus:bg-white focus:outline-none focus:border-[#3e6ae1] transition"
                  />
                  <div className="mt-3 flex items-center gap-2">
                    {!isAiDiscovering ? (
                      <button
                        type="button"
                        onClick={handleStartAiDiscover}
                        className="w-full px-4 py-2.5 rounded-xl bg-[#3e6ae1] hover:bg-[#3457c0] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-all duration-150 active:scale-[0.98] cursor-pointer shadow-sm"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Iniciar Busca
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleCancelAiDiscover}
                        className="w-full px-4 py-2.5 rounded-xl bg-[#171a20] hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-all duration-150 active:scale-[0.98] cursor-pointer"
                      >
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Cancelar Busca
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {(aiDiscoverStatus || aiCandidates.length > 0 || aiDiscoverLogs.length > 0 || aiDiscoverSummary) && (
                <div className="relative overflow-hidden bg-slate-50/80 border border-slate-200/90 rounded-2xl p-4 space-y-3 transition-all duration-300">
                  <style>{`
                    @keyframes aiSweep {
                      0% { transform: translateX(-100%); }
                      100% { transform: translateX(200%); }
                    }
                    @keyframes aiBeam {
                      0% { background-position: 200% 0; }
                      100% { background-position: -200% 0; }
                    }
                  `}</style>

                  {/* Barra de status cinematográfica */}
                  <div className="relative overflow-hidden rounded-xl bg-white border border-slate-200/80 px-4 py-3 shadow-xs">
                    {isAiDiscovering && (
                      <>
                        <div
                          className="pointer-events-none absolute inset-y-0 left-0 w-1/2 opacity-40"
                          style={{
                            background:
                              'linear-gradient(90deg, transparent, rgba(62,106,225,0.14), rgba(138,169,255,0.22), transparent)',
                            animation: 'aiSweep 2.2s cubic-bezier(0.4, 0, 0.2, 1) infinite',
                          }}
                        />
                        <div
                          className="pointer-events-none absolute bottom-0 left-0 right-0 h-[2px]"
                          style={{
                            background:
                              'linear-gradient(90deg, transparent, #3e6ae1, #8aa9ff, #3e6ae1, transparent)',
                            backgroundSize: '200% 100%',
                            animation: 'aiBeam 1.8s linear infinite',
                          }}
                        />
                      </>
                    )}

                    <div className="relative flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3 text-xs font-medium text-[#171a20]">
                        {isAiDiscovering ? (
                          <span className="relative flex items-center justify-center w-5 h-5 shrink-0">
                            <span className="absolute inset-0 rounded-full border-2 border-[#3e6ae1]/25 border-t-[#3e6ae1] animate-spin" />
                            <span className="w-1.5 h-1.5 rounded-full bg-[#3e6ae1] animate-pulse" />
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full h-2 w-2 bg-[#3e6ae1] shrink-0" />
                        )}
                        <span className="tracking-tight">{aiDiscoverStatus}</span>
                      </div>

                      {isAiDiscovering && aiCandidates.length > 0 && (
                        <span className="px-2.5 py-0.5 rounded-full bg-[#3e6ae1]/10 text-[#3e6ae1] text-[11px] font-semibold tabular-nums animate-pulse">
                          +{aiCandidates.length} encontrado(s)
                        </span>
                      )}

                      {aiDiscoverSummary && !isAiDiscovering && (
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="px-2.5 py-0.5 rounded-full bg-[#171a20] text-white font-semibold">
                            {aiCandidates.length} para revisão
                          </span>
                          {aiDiscoverSummary.duplicates > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">
                              {aiDiscoverSummary.duplicates} duplicados
                            </span>
                          )}
                          {aiDiscoverSummary.invalidMx > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">
                              {aiDiscoverSummary.invalidMx} MX inválido
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {aiCandidates.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 bg-white border border-slate-200/80 rounded-xl">
                        {aiCandidates.map((cand) => (
                          <div
                            key={cand.tempId}
                            className={`px-3.5 py-2.5 flex items-center justify-between gap-2 text-[11px] transition-colors duration-150 ${
                              cand.selected ? 'hover:bg-slate-50' : 'bg-slate-50/70 opacity-55'
                            }`}
                          >
                            <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={cand.selected}
                                onChange={() =>
                                  setAiCandidates((prev) =>
                                    prev.map((c) =>
                                      c.tempId === cand.tempId ? { ...c, selected: !c.selected } : c
                                    )
                                  )
                                }
                                className="rounded border-slate-300 text-[#3e6ae1] focus:ring-[#3e6ae1]"
                              />
                              <div className="min-w-0 flex-1 flex items-center gap-2 flex-wrap">
                                <span className="font-semibold text-[#171a20] truncate">{cand.companyName}</span>
                                <span className="font-mono text-slate-500 truncate">{cand.email}</span>
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px]">
                                  {cand.emailProvider === 'gmail' ? 'Gmail' : cand.emailProvider}
                                </span>
                              </div>
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                setAiCandidates((prev) => prev.filter((c) => c.tempId !== cand.tempId))
                              }
                              title="Remover este lead da lista"
                              className="p-1 text-slate-400 hover:text-[#171a20] hover:bg-slate-100 rounded-md transition cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>

                      {!isAiDiscovering && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex items-center gap-2 text-[11px]">
                            <button
                              type="button"
                              onClick={() =>
                                setAiCandidates((prev) => prev.map((c) => ({ ...c, selected: true })))
                              }
                              className="text-[#3e6ae1] hover:underline font-semibold cursor-pointer"
                            >
                              Selecionar todos
                            </button>
                            <span className="text-slate-300">|</span>
                            <button
                              type="button"
                              onClick={() =>
                                setAiCandidates((prev) => prev.map((c) => ({ ...c, selected: false })))
                              }
                              className="text-slate-500 hover:underline font-medium cursor-pointer"
                            >
                              Desmarcar todos
                            </button>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={handleDiscardAiCandidates}
                              disabled={isImportingAiCandidates}
                              className="px-3.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-medium transition cursor-pointer"
                            >
                              Descartar Tudo
                            </button>
                            <button
                              type="button"
                              onClick={handleImportAiCandidates}
                              disabled={isImportingAiCandidates || aiCandidates.filter((c) => c.selected).length === 0}
                              className="px-4 py-1.5 rounded-lg bg-[#3e6ae1] hover:bg-[#3457c0] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 transition-all duration-150 active:scale-[0.98] cursor-pointer shadow-sm"
                            >
                              {isImportingAiCandidates && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              Importar Selecionados ({aiCandidates.filter((c) => c.selected).length})
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {aiDiscoverLogs.some((l) => l.kind === 'skipped') && (
                    <div className="max-h-24 overflow-y-auto divide-y divide-slate-100 bg-white border border-slate-200/80 rounded-lg">
                      {aiDiscoverLogs
                        .filter((l) => l.kind === 'skipped')
                        .map((log, idx) => (
                          <div key={`${log.email}-${idx}`} className="px-3 py-1.5 flex items-center justify-between gap-2 text-[10px]">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-semibold text-slate-700 truncate">{log.companyName}</span>
                              <span className="font-mono text-slate-400 truncate">{log.email}</span>
                            </div>
                            <span className="text-slate-500 font-medium whitespace-nowrap">{log.detail}</span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Painel de Importação */}
          {(showImporter || (!loading && leads.length === 0)) && (
            <div className="bg-white border border-gray-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-3">
                <div>
                  <h3 className="text-base font-semibold text-[#171a20] flex items-center gap-2">
                    <Upload className="w-4 h-4 text-[#3e6ae1]" />
                    Importar Lista de Empresas (Colar Tabela ou CSV)
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Suporta diretamente o formato <code className="bg-gray-100 px-1.5 py-0.5 rounded">Nº | Empresa | E-mail | Sector</code>, CSV ou um e-mail por linha. Duplicados são removidos automaticamente.
                  </p>
                </div>
                <label className="px-3 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition">
                  <FileUp className="w-3.5 h-3.5" />
                  Carregar CSV / TXT
                  <input type="file" accept=".csv,.txt,.tsv" onChange={handleFileUpload} className="hidden" />
                </label>
              </div>

              <textarea
                rows={7}
                value={rawImportText}
                onChange={(e) => setRawImportText(e.target.value)}
                placeholder={'Cole aqui a sua lista de empresas, por exemplo:\n01\tARTSOFT Tecnologia e Inovação\tartsoftmoz@gmail.com\tTecnologia\n02\tFilipe Soluções Digitais\tfliptembe@gmail.com\tTecnologia'}
                className="w-full bg-gray-50 border border-gray-200 rounded-2xl p-4 text-xs font-mono text-gray-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-gray-500 mb-1">Etiqueta da Lista</label>
                    <input
                      type="text"
                      value={importTag}
                      onChange={(e) => setImportTag(e.target.value)}
                      className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-gray-800 w-40"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-gray-500 mb-1">Estado Inicial</label>
                    <select
                      value={importInitialStatus}
                      onChange={(e) => setImportInitialStatus(e.target.value as 'aguarda_validacao' | 'validado')}
                      className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-gray-800"
                    >
                      <option value="aguarda_validacao">Aguarda validação</option>
                      <option value="validado">Já validado</option>
                    </select>
                  </div>
                  {rawImportText.trim() && (
                    <div className="text-xs bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-2 rounded-xl font-semibold">
                      Detetados: <strong>{parsedPreview.leads.length}</strong> contactos válidos
                      {parsedPreview.duplicatesRemoved > 0 && ` • ${parsedPreview.duplicatesRemoved} duplicados ignorados`}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {leads.length > 0 && (
                    <button
                      onClick={() => setShowImporter(false)}
                      disabled={isImporting}
                      className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 disabled:opacity-50 text-gray-700 text-xs font-bold cursor-pointer"
                    >
                      Fechar
                    </button>
                  )}
                  <button
                    onClick={handleImportLeads}
                    disabled={isImporting || parsedPreview.leads.length === 0}
                    className="px-5 py-2.5 rounded-md bg-[#3e6ae1] hover:bg-[#3457c0] disabled:opacity-50 text-white text-xs font-medium flex items-center gap-2 cursor-pointer transition"
                  >
                    {isImporting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4" />
                    )}
                    {isImporting
                      ? `A importar (${importProgress ? Math.round((importProgress.processed / Math.max(1, importProgress.total)) * 100) : 0}%)...`
                      : `Importar ${parsedPreview.leads.length || ''} Empresas`}
                  </button>
                </div>
              </div>

              {/* Barra de Progresso Dinâmica e Ilustrada */}
              {importProgress && (
                <div
                  className={`mt-3 rounded-2xl border p-4 transition-all duration-300 ${
                    importProgress.done
                      ? 'bg-emerald-50/70 border-emerald-200'
                      : 'bg-gradient-to-br from-slate-50 via-indigo-50/40 to-white border-indigo-200/80'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2">
                      {importProgress.done ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <Loader2 className="w-4 h-4 text-[#3e6ae1] animate-spin shrink-0" />
                      )}
                      <span className="text-xs font-bold text-gray-900">
                        {importProgress.stageLabel}
                      </span>
                      <span className="text-[11px] font-semibold text-gray-500">
                        (Lote {importProgress.currentBatch}/{importProgress.totalBatches})
                      </span>
                    </div>
                    <span
                      className={`text-sm font-extrabold tabular-nums ${
                        importProgress.done ? 'text-emerald-700' : 'text-[#3e6ae1]'
                      }`}
                    >
                      {Math.min(
                        100,
                        Math.round(
                          (importProgress.processed / Math.max(1, importProgress.total)) * 100
                        )
                      )}
                      %
                    </span>
                  </div>

                  {/* Barra com gradiente e brilho animado */}
                  <div className="w-full h-3 bg-gray-200/80 rounded-full overflow-hidden p-0.5">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ease-out relative overflow-hidden ${
                        importProgress.done
                          ? 'bg-gradient-to-r from-emerald-500 to-teal-500'
                          : 'bg-gradient-to-r from-[#3e6ae1] via-indigo-500 to-emerald-500'
                      }`}
                      style={{
                        width: `${Math.max(
                          4,
                          Math.min(
                            100,
                            Math.round(
                              (importProgress.processed / Math.max(1, importProgress.total)) * 100
                            )
                          )
                        )}%`,
                      }}
                    >
                      {!importProgress.done && (
                        <div className="absolute inset-0 bg-white/25 animate-pulse" />
                      )}
                    </div>
                  </div>

                  {/* Contadores em tempo real */}
                  <div className="flex flex-wrap items-center justify-between gap-2 mt-3 text-[11px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-gray-200 font-semibold text-gray-700">
                        Processados:{' '}
                        <strong className="text-gray-900">
                          {importProgress.processed}/{importProgress.total}
                        </strong>
                      </span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100/80 border border-emerald-200 font-semibold text-emerald-800">
                        +{importProgress.inserted} novos
                      </span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100/70 border border-amber-200 font-semibold text-amber-800">
                        {importProgress.existing} já existiam
                      </span>
                    </div>
                    <span className="text-[10px] text-gray-500 font-medium">
                      Etiqueta: <strong className="text-gray-700">{importTag || '-'}</strong>
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Barra de Filtros e Ações em Massa */}
          <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="relative lg:col-span-2">
                <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Pesquisar empresa, e-mail, sector..."
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-10 pr-3 py-2 text-xs text-gray-800 focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <select
                value={sectorFilter}
                onChange={(e) => setSectorFilter(e.target.value)}
                className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold text-gray-700"
              >
                <option value="all">Todos os Sectores</option>
                {sectors.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value as any)}
                className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold text-gray-700"
              >
                <option value="all">Todas Prioridades</option>
                <option value="alta">Prioridade Alta</option>
                <option value="media">Prioridade Média</option>
                <option value="baixa">Prioridade Baixa</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold text-gray-700"
              >
                <option value="all">Todos os Estados</option>
                <option value="aguarda_validacao">Aguarda validação</option>
                <option value="validado">Validado</option>
                <option value="contactado">Contactado</option>
                <option value="respondeu">Respondeu</option>
                <option value="convertido">Convertido</option>
                <option value="opt_out">Opt-out</option>
              </select>
            </div>

            {/* Filtros de histórico / próximo anúncio */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-gray-100">
              <select
                value={contactCountFilter}
                onChange={(e) => setContactCountFilter(e.target.value as 'all' | '0' | '1' | '2plus')}
                className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold text-gray-700"
                title="Filtrar pela quantidade de anúncios/e-mails já recebidos"
              >
                <option value="all">Envios: Todos</option>
                <option value="0">Nunca receberam (0)</option>
                <option value="1">Receberam 1 anúncio</option>
                <option value="2plus">Receberam 2+ anúncios</option>
              </select>

              <select
                value={minDaysSinceContact}
                onChange={(e) => setMinDaysSinceContact(Number(e.target.value))}
                className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold text-gray-700"
                title="Filtrar empresas cujo último contacto foi há pelo menos X dias"
              >
                <option value={0}>Último contacto: Qualquer data</option>
                <option value={3}>Último contacto: há +3 dias</option>
                <option value={5}>Último contacto: há +5 dias</option>
                <option value={7}>Último contacto: há +7 dias</option>
                <option value={14}>Último contacto: há +14 dias</option>
                <option value={30}>Último contacto: há +30 dias</option>
              </select>

              <select
                value={receivedFilterMode}
                onChange={(e) => {
                  const next = e.target.value as 'all' | 'received' | 'not_received';
                  setReceivedFilterMode(next);
                  if (next === 'all') setReceivedFilterTarget('');
                }}
                className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold text-gray-700"
                title="Filtrar empresas que já receberam ou ainda não receberam uma campanha/anúncio específico"
              >
                <option value="all">Histórico: Qualquer anúncio</option>
                <option value="received">Já recebeu o anúncio/campanha...</option>
                <option value="not_received">Ainda NÃO recebeu...</option>
              </select>

              {receivedFilterMode !== 'all' ? (
                <select
                  value={receivedFilterTarget}
                  onChange={(e) => setReceivedFilterTarget(e.target.value)}
                  className="bg-blue-50/70 border border-blue-200 rounded-xl px-3 py-2 text-xs font-semibold text-gray-800"
                >
                  <option value="">-- Escolha o anúncio ou campanha --</option>
                  {adFilterOptions.length > 0 && (
                    <optgroup label="Por Anúncio / Grupo">
                      {adFilterOptions.map((opt) => (
                        <option key={opt.key} value={`ad:${opt.key}`}>
                          {opt.label} ({opt.uniqueRecipients} empresas · {opt.campaignCount} lote{opt.campaignCount > 1 ? 's' : ''})
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {campaigns.filter((c) => (c.sentLeadEmails || []).length > 0).length > 0 && (
                    <optgroup label="Por Campanha Específica">
                      {campaigns
                        .filter((c) => (c.sentLeadEmails || []).length > 0)
                        .map((c) => (
                          <option key={c._id} value={c._id}>
                            {c.name} ({c.sentLeadEmails?.length || 0})
                          </option>
                        ))}
                    </optgroup>
                  )}
                </select>
              ) : hasExtraFilters ? (
                <button
                  type="button"
                  onClick={() => {
                    setContactCountFilter('all');
                    setMinDaysSinceContact(0);
                    setReceivedFilterMode('all');
                    setReceivedFilterTarget('');
                  }}
                  className="px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 cursor-pointer"
                >
                  Limpar filtros de histórico
                </button>
              ) : (
                <div className="hidden lg:flex items-center text-[11px] text-gray-400 px-2">
                  Ex.: 1 anúncio + há +7 dias + lote 50
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gray-100">
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlyGmail}
                    onChange={(e) => setOnlyGmail(e.target.checked)}
                    className="rounded border-gray-300 text-blue-600"
                  />
                  Apenas contas @gmail.com
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#3e6ae1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlyAiCaptured}
                    onChange={(e) => setOnlyAiCaptured(e.target.checked)}
                    className="rounded border-gray-300 text-[#3e6ae1]"
                  />
                  Apenas Agente IA
                </label>
                <div className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1">
                  <span className="text-[11px] font-semibold text-slate-600">Dia:</span>
                  <input
                    type="date"
                    value={capturedDateFilter}
                    onChange={(e) => setCapturedDateFilter(e.target.value)}
                    className="bg-transparent text-xs font-medium text-slate-800 focus:outline-none cursor-pointer"
                    title="Filtrar leads captados numa data específica"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const maputoToday = new Date(Date.now() + 2 * 60 * 60 * 1000)
                        .toISOString()
                        .slice(0, 10);
                      setCapturedDateFilter(maputoToday);
                    }}
                    className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-200/80 hover:bg-[#3e6ae1] hover:text-white text-slate-700 transition cursor-pointer"
                  >
                    Hoje
                  </button>
                  {capturedDateFilter && (
                    <button
                      type="button"
                      onClick={() => setCapturedDateFilter('')}
                      className="text-[10px] font-semibold text-slate-500 hover:text-slate-900 px-1 cursor-pointer"
                      title="Limpar filtro de data"
                    >
                      Limpar
                    </button>
                  )}
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlyFollowupReady}
                    onChange={(e) => setOnlyFollowupReady(e.target.checked)}
                    className="rounded border-gray-300 text-blue-600"
                  />
                  Prontos para Follow-up ({followupReadyCount})
                </label>
                <label
                  className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-700 cursor-pointer"
                  title="Quando ativo, empresas com estado 'Respondeu' são ignoradas na seleção por lote e no envio de campanhas."
                >
                  <input
                    type="checkbox"
                    checked={excludeResponded}
                    onChange={(e) => setExcludeResponded(e.target.checked)}
                    className="rounded border-emerald-300 text-emerald-600"
                  />
                  Evitar quem já respondeu
                </label>
                <span className="text-xs text-gray-400">
                  A mostrar <strong className="text-gray-700">{filteredLeads.length}</strong> de {leads.length} empresas
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold text-gray-500">Selecionar lote:</span>
                {BATCH_SIZE_OPTIONS.map((size) => {
                  const available = selectableFilteredLeads.length;
                  const disabled = available === 0 || size > available;
                  const isActive =
                    selectedIds.length === size &&
                    selectableFilteredLeads.slice(0, size).every((l) => selectedIds.includes(l._id));
                  return (
                    <button
                      key={size}
                      type="button"
                      disabled={disabled}
                      onClick={() => handleSelectBatch(size)}
                      title={
                        available === 0
                          ? 'Sem leads elegíveis nos filtros atuais'
                          : size > available
                          ? `Apenas ${available} lead(s) elegível(is) disponíveis`
                          : `Selecionar os primeiros ${size} leads elegíveis (prioridade alta primeiro)`
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        isActive
                          ? 'bg-[#3e6ae1] text-white border-[#3e6ae1]'
                          : 'bg-gray-50 hover:bg-blue-50 text-gray-700 hover:text-[#3e6ae1] border-gray-200 hover:border-blue-200'
                      }`}
                    >
                      {size}
                    </button>
                  );
                })}
                <button
                  type="button"
                  disabled={selectableFilteredLeads.length === 0}
                  onClick={() => handleSelectBatch('all')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    selectableFilteredLeads.length > 0 &&
                    selectedIds.length === selectableFilteredLeads.length &&
                    selectableFilteredLeads.every((l) => selectedIds.includes(l._id))
                      ? 'bg-[#171a20] text-white border-[#171a20]'
                      : 'bg-gray-50 hover:bg-gray-100 text-gray-700 border-gray-200'
                  }`}
                >
                  Todos ({selectableFilteredLeads.length})
                </button>
              </div>

              {selectedIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-lg">
                    {selectedIds.length} selecionadas
                  </span>
                  <button
                    type="button"
                    onClick={handleClearSelection}
                    className="px-2.5 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold cursor-pointer"
                  >
                    Limpar
                  </button>
                  <button
                    onClick={() => handleBulkStatusUpdate('validado')}
                    className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    Marcar Validado
                  </button>
                  <button
                    onClick={handleOpenCampaignFromSelection}
                    className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Criar Campanha
                  </button>
                  <button
                    onClick={() => handleDeleteLeads(selectedIds)}
                    className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remover
                  </button>
                </div>
              )}
            </div>

            {/* Tabela */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-gray-100 text-[11px] uppercase tracking-wider text-gray-400">
                    <th className="py-3 px-2 w-8">
                      <input
                        type="checkbox"
                        checked={
                          filteredLeads.length > 0 &&
                          filteredLeads.every((l) => selectedIds.includes(l._id))
                        }
                        onChange={toggleSelectAllFiltered}
                        className="rounded border-gray-300"
                      />
                    </th>
                    <th className="py-3 px-3">Empresa & Sector</th>
                    <th className="py-3 px-3">E-mail Atual</th>
                    <th className="py-3 px-3">Sugestão Corporativa</th>
                    <th className="py-3 px-3">Prioridade</th>
                    <th className="py-3 px-3">Estado</th>
                    <th className="py-3 px-2 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {loading && leads.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-gray-500">
                        <div className="inline-flex items-center gap-2 text-xs font-medium">
                          <Loader2 className="w-4 h-4 animate-spin text-[#3e6ae1]" />
                          A carregar empresas e estatísticas...
                        </div>
                      </td>
                    </tr>
                  ) : filteredLeads.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-gray-400">
                        Nenhuma empresa encontrada com os filtros atuais.
                      </td>
                    </tr>
                  ) : (
                    paginatedLeads.map((lead) => {
                      const isChecked = selectedIds.includes(lead._id);
                      return (
                        <tr key={lead._id} className="hover:bg-gray-50/70 transition">
                          <td className="py-3 px-2">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() =>
                                setSelectedIds((prev) =>
                                  prev.includes(lead._id)
                                    ? prev.filter((id) => id !== lead._id)
                                    : [...prev, lead._id]
                                )
                              }
                              className="rounded border-gray-300"
                            />
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-bold text-gray-900">{lead.companyName}</div>
                            <div className="text-[11px] text-gray-500">{lead.sector}</div>
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-mono text-gray-700">{lead.email}</div>
                            <div className="flex flex-wrap items-center gap-1 mt-0.5">
                              {lead.emailProvider === 'gmail' && (
                                <span className="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-50 text-rose-600 border border-rose-100">
                                  Gmail
                                </span>
                              )}
                              {lead.mxValid === 'invalid' && (
                                <span className="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-100 text-red-700 border border-red-200">
                                  MX Inválido
                                </span>
                              )}
                              {((lead.openCount || 0) >= 2 || (lead.clickCount || 0) >= 1) && (
                                <span className="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                                  🔥 Quente
                                </span>
                              )}
                              {((lead.openCount || 0) > 0 || (lead.clickCount || 0) > 0) && (
                                <span className="inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-100">
                                  👁 {lead.openCount || 0} · 🖱 {lead.clickCount || 0}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            {editingDomainLeadId === lead._id ? (
                              <div className="flex items-center gap-1">
                                <input
                                  type="text"
                                  value={domainDraft}
                                  onChange={(e) => setDomainDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleSaveSuggestedDomain(lead);
                                    if (e.key === 'Escape') setEditingDomainLeadId(null);
                                  }}
                                  className="w-36 bg-[#f4f4f4] border border-gray-300 rounded px-2 py-1 text-[11px] font-mono text-gray-900"
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  onClick={() => handleSaveSuggestedDomain(lead)}
                                  className="p-1 rounded bg-[#3e6ae1] text-white hover:bg-[#3457c0] cursor-pointer"
                                  title="Guardar domínio"
                                >
                                  <Check className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <div className="group flex items-center gap-1.5">
                                <div>
                                  <div className="font-mono text-emerald-700 font-semibold">{lead.suggestedEmail}</div>
                                  <div className="flex items-center gap-1.5 text-[11px] text-gray-400">
                                    <span>{lead.suggestedDomain}</span>
                                    {lead.domainAvailability === 'available' && (
                                      <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                        Disponível
                                      </span>
                                    )}
                                    {lead.domainAvailability === 'taken' && (
                                      <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-amber-50 text-amber-700 border border-amber-200">
                                        Registado
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingDomainLeadId(lead._id);
                                    setDomainDraft(lead.suggestedDomain || '');
                                  }}
                                  className="opacity-0 group-hover:opacity-100 p-1 rounded text-gray-400 hover:text-[#3e6ae1] hover:bg-gray-100 transition cursor-pointer"
                                  title="Editar domínio sugerido"
                                >
                                  <Edit2 className="w-3 h-3" />
                                </button>
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3">
                            <select
                              value={lead.priority}
                              onChange={(e) =>
                                handleUpdateLeadField(lead._id, {
                                  priority: e.target.value as LeadPriority,
                                })
                              }
                              className={`text-[11px] font-bold px-2 py-1 rounded-lg border cursor-pointer ${PRIORITY_LABELS[lead.priority].className}`}
                            >
                              <option value="alta">Alta</option>
                              <option value="media">Média</option>
                              <option value="baixa">Baixa</option>
                            </select>
                          </td>
                          <td className="py-3 px-3">
                            <select
                              value={lead.status}
                              onChange={(e) =>
                                handleUpdateLeadField(lead._id, {
                                  status: e.target.value as LeadStatus,
                                })
                              }
                              className={`text-[11px] font-bold px-2 py-1 rounded-lg border cursor-pointer ${STATUS_LABELS[lead.status].className}`}
                            >
                              <option value="aguarda_validacao">Aguarda validação</option>
                              <option value="validado">Validado</option>
                              <option value="contactado">Contactado</option>
                              <option value="respondeu">Respondeu</option>
                              <option value="convertido">Convertido</option>
                              <option value="opt_out">Opt-out</option>
                            </select>
                            {lead.excludeFromCampaigns && (
                              <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                                <PauseCircle className="w-3 h-3" />
                                Campanhas pausadas
                              </div>
                            )}
                            {(lead.contactCount || 0) > 0 && (() => {
                              const leadHistory = emailCampaignHistory.get(lead.email.toLowerCase()) || [];
                              const latest = leadHistory[0];
                              const tooltipLines = leadHistory
                                .map((h) => {
                                  const dt = h.sentAt
                                    ? new Date(h.sentAt).toLocaleDateString('pt-PT')
                                    : '';
                                  return `• ${h.adKey || h.templateId || h.name}${dt ? ` (${dt})` : ''}`;
                                })
                                .join('\n');
                              return (
                                <div className="mt-1 space-y-0.5">
                                  <div className="text-[10px] text-gray-400">
                                    {lead.contactCount}x enviado
                                    {lead.lastContactedAt
                                      ? ` · ${new Date(lead.lastContactedAt).toLocaleDateString('pt-PT')}`
                                      : ''}
                                  </div>
                                  {latest && (
                                    <div
                                      title={tooltipLines}
                                      className="inline-block max-w-[170px] truncate text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200"
                                    >
                                      Último: {latest.adKey || latest.templateId || latest.name}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                          <td className="py-3 px-2 text-right">
                            <div className="inline-flex items-center gap-1">
                              <a
                                href={buildWhatsAppLink(lead.companyName, whatsappNumber || WHATSAPP_NUMBER)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 transition cursor-pointer"
                                title={`Abrir WhatsApp com proposta personalizada para ${lead.companyName}`}
                              >
                                <MessageSquareText className="w-3.5 h-3.5" />
                              </a>
                              <button
                                type="button"
                                onClick={async () => {
                                  const nextVal = !lead.excludeFromCampaigns;
                                  const ok = await handleUpdateLeadField(lead._id, {
                                    excludeFromCampaigns: nextVal,
                                  });
                                  if (ok) {
                                    onToast({
                                      message: nextVal
                                        ? `Campanhas pausadas para ${lead.companyName} (estado mantido).`
                                        : `Campanhas reativadas para ${lead.companyName}.`,
                                      type: 'success',
                                    });
                                  }
                                }}
                                className={`p-1.5 rounded-lg transition cursor-pointer ${
                                  lead.excludeFromCampaigns
                                    ? 'text-amber-700 bg-amber-50 hover:bg-amber-100'
                                    : 'text-gray-400 hover:text-amber-700 hover:bg-amber-50'
                                }`}
                                title={
                                  lead.excludeFromCampaigns
                                    ? 'Reativar envio de campanhas para esta empresa'
                                    : 'Pausar futuras campanhas para esta empresa (mantém estado e métricas)'
                                }
                              >
                                {lead.excludeFromCampaigns ? (
                                  <PlayCircle className="w-4 h-4" />
                                ) : (
                                  <PauseCircle className="w-4 h-4" />
                                )}
                              </button>
                              <button
                                onClick={() => {
                                  setEditingNoteLead(lead);
                                  setNoteDraft(lead.notes || '');
                                }}
                                className={`p-1.5 rounded-lg transition cursor-pointer ${
                                  lead.notes
                                    ? 'text-blue-600 bg-blue-50 hover:bg-blue-100'
                                    : 'text-gray-400 hover:text-blue-600 hover:bg-blue-50'
                                }`}
                                title={lead.notes ? `Nota: ${lead.notes}` : 'Registar resposta / observação'}
                              >
                                <MessageSquareText className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => handleDeleteLeads([lead._id])}
                                className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                title="Remover lead"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Paginação da tabela */}
            {filteredLeads.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-gray-100 text-xs text-gray-600">
                <div className="flex items-center gap-2">
                  <span>
                    A mostrar{' '}
                    <strong className="text-gray-900">
                      {pageStartIndex + 1}–{Math.min(pageStartIndex + pageSize, filteredLeads.length)}
                    </strong>{' '}
                    de <strong className="text-gray-900">{filteredLeads.length}</strong> empresas
                  </span>
                  <select
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                    className="bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-[11px] font-semibold text-gray-700"
                  >
                    <option value={25}>25 / pág.</option>
                    <option value={50}>50 / pág.</option>
                    <option value={100}>100 / pág.</option>
                  </select>
                </div>

                {totalPages > 1 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safeCurrentPage <= 1}
                      onClick={() => setCurrentPage(1)}
                      className="px-2 py-1 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-semibold cursor-pointer"
                    >
                      «
                    </button>
                    <button
                      type="button"
                      disabled={safeCurrentPage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="px-2.5 py-1 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-semibold cursor-pointer"
                    >
                      Anterior
                    </button>
                    <span className="px-2 text-[11px] font-semibold text-gray-700 tabular-nums">
                      Página {safeCurrentPage} de {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeCurrentPage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      className="px-2.5 py-1 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-semibold cursor-pointer"
                    >
                      Seguinte
                    </button>
                    <button
                      type="button"
                      disabled={safeCurrentPage >= totalPages}
                      onClick={() => setCurrentPage(totalPages)}
                      className="px-2 py-1 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-semibold cursor-pointer"
                    >
                      »
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-VISTA 2: COMPOR & DISPARAR CAMPANHA */}
      {subView === 'campaign' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Editor */}
          <div className="lg:col-span-7 bg-white border border-gray-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-4">
              <h3 className="text-base font-semibold text-[#171a20] flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-[#3e6ae1]" />
                {sendMode === 'direct'
                  ? 'Envio Rápido de Proposta (1-para-1)'
                  : 'Configurar Campanha de Prospeção'}
              </h3>
              <div className="flex items-center gap-2 bg-gray-100 p-1 rounded-lg">
                <button
                  type="button"
                  onClick={() => setSendMode('direct')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                    sendMode === 'direct'
                      ? 'bg-white text-[#171a20] shadow-xs'
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  Envio Directo (Proposta)
                </button>
                <button
                  type="button"
                  onClick={() => setSendMode('campaign')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                    sendMode === 'campaign'
                      ? 'bg-white text-[#171a20] shadow-xs'
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  Lote ({eligibleForCampaign.length})
                </button>
              </div>
            </div>

            {/* Contador de envios hoje (Resend vs Migadu) */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs">
              <div className="flex items-center gap-2 font-semibold text-slate-800">
                <Clock className="w-3.5 h-3.5 text-[#3e6ae1]" />
                <span>Enviados hoje:</span>
                <span className="tabular-nums font-bold text-[#171a20]">{todayStats.totalSent}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold tabular-nums">
                  Resend: {todayStats.resend}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200 font-semibold tabular-nums">
                  Migadu: {todayStats.migadu}
                </span>
                {todayStats.mixed > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 font-semibold tabular-nums">
                    Misto: {todayStats.mixed}
                  </span>
                )}
                {todayStats.unknown > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 font-semibold tabular-nums">
                    S/ registo: {todayStats.unknown}
                  </span>
                )}
              </div>
            </div>

            {sendMode === 'campaign' && (
              <div className="bg-blue-50/50 border border-blue-200/80 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-gray-900">
                      Tamanho do lote de envio
                    </div>
                    <p className="text-[11px] text-gray-600 mt-0.5">
                      {selectedLeads.length > 0
                        ? `A partir de ${selectedLeads.length} lead(s) selecionado(s) manualmente · prioridade alta primeiro`
                        : audienceMode === 'not_received_ad'
                        ? `Inclui já contactados que ainda NÃO receberam "${adKey || selectedTemplateId}" · prioridade alta primeiro`
                        : audienceMode === 'force_resend'
                        ? 'Todos os leads elegíveis (inclui reenvio, exceto opt-out) · prioridade alta primeiro'
                        : 'Seleciona automaticamente os primeiros leads ainda por contactar (prioridade alta primeiro)'}
                    </p>
                  </div>
                  <div className="text-xs font-semibold text-[#3e6ae1] tabular-nums">
                    {eligibleForCampaign.length} de {eligibleLeadsPool.length} elegíveis
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {BATCH_SIZE_OPTIONS.map((size) => {
                    const available = eligibleLeadsPool.length;
                    const disabled = available === 0 || size > available;
                    const isActive = campaignBatchLimit === size && !disabled;
                    return (
                      <button
                        key={size}
                        type="button"
                        disabled={disabled}
                        onClick={() => setCampaignBatchLimit(size)}
                        title={
                          available === 0
                            ? 'Nenhum lead elegível disponível'
                            : size > available
                            ? `Apenas ${available} lead(s) elegível(is) disponíveis`
                            : `Enviar lote de ${size} leads`
                        }
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                          isActive
                            ? 'bg-[#3e6ae1] text-white border-[#3e6ae1] shadow-2xs'
                            : 'bg-white hover:bg-blue-50 text-gray-700 hover:text-[#3e6ae1] border-gray-200 hover:border-blue-300'
                        }`}
                      >
                        {size}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    disabled={eligibleLeadsPool.length === 0}
                    onClick={() => setCampaignBatchLimit(null)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      campaignBatchLimit === null
                        ? 'bg-[#171a20] text-white border-[#171a20] shadow-2xs'
                        : 'bg-white hover:bg-gray-100 text-gray-700 border-gray-200'
                    }`}
                  >
                    Todos ({eligibleLeadsPool.length})
                  </button>
                  {selectedLeads.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearSelection}
                      className="ml-auto text-[11px] font-semibold text-gray-600 hover:text-gray-900 underline cursor-pointer"
                    >
                      Limpar seleção manual
                    </button>
                  )}
                </div>

                {eligibleForCampaign.length > 0 && (
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-gray-600 pt-1 border-t border-blue-200/60">
                    <span className="font-semibold text-gray-700">Resumo do lote:</span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-rose-500" />
                      {campaignPriorityBreakdown.alta} alta
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-slate-400" />
                      {campaignPriorityBreakdown.media} média
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-gray-300" />
                      {campaignPriorityBreakdown.baixa} baixa
                    </span>
                  </div>
                )}

                {eligibleForCampaign.length > 100 && (
                  <div className="flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      <strong>Lote grande ({eligibleForCampaign.length}):</strong> acima de 100 e-mails pode atingir o limite diário da Resend (ativando fallback Migadu SMTP) e levar alguns minutos com o separador aberto. Considere usar intervalo de <strong>1.5s</strong>.
                    </span>
                  </div>
                )}
              </div>
            )}

            {sendMode === 'direct' && (
              <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-800 mb-1">
                    E-mail da Empresa *
                  </label>
                  <input
                    type="email"
                    value={directEmail}
                    onChange={(e) => {
                      setDirectEmail(e.target.value);
                      if (lastDirectSentBanner) setLastDirectSentBanner(null);
                    }}
                    placeholder="ex: fsdmoc@fsdmoc.org.mz"
                    className="w-full bg-white border border-emerald-300 rounded-xl px-3 py-2 text-xs text-gray-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-800 mb-1">
                    Nome da Empresa / Organização
                  </label>
                  <input
                    type="text"
                    value={directCompany}
                    onChange={(e) => setDirectCompany(e.target.value)}
                    placeholder="ex: FSDMoç"
                    className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-800 mb-1">
                    Referência / Concurso (Opcional)
                  </label>
                  <input
                    type="text"
                    value={directReference}
                    onChange={(e) => setDirectReference(e.target.value)}
                    placeholder="ex: 01-PROC/OPS–WEBSITE/2026"
                    className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-900"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Nome da Campanha</label>
                <input
                  type="text"
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-xs text-gray-900"
                />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={variantLabel}
                    onChange={(e) => setVariantLabel(e.target.value)}
                    placeholder="Variante A/B (opcional, ex.: Variante A)"
                    className="flex-1 min-w-[180px] bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-[11px] text-gray-800"
                  />
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-gray-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={followUpEnabled}
                      onChange={(e) => setFollowUpEnabled(e.target.checked)}
                      className="rounded border-gray-300"
                    />
                    Follow-up D+3/D+7
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const hook = getSectorOpeningHook(
                        selectedLeads[0]?.sector || sectorFilter !== 'all' ? sectorFilter : 'Geral'
                      );
                      setBody((prev) => (prev.includes(hook) ? prev : `${hook}\n\n${prev}`));
                      onToast({ message: 'Abertura personalizada por sector adicionada ao texto!', type: 'success' });
                    }}
                    className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold border border-indigo-200 cursor-pointer transition"
                  >
                    ✨ Personalizar por Sector
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Modelo de Prospeção</label>
                <select
                  value={selectedTemplateId}
                  onChange={(e) => handleSelectTemplate(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-gray-900"
                >
                  {templates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      [{tpl.badge}] {tpl.name}
                    </option>
                  ))}
                </select>
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                  <button
                    type="button"
                    disabled={isSavingTemplate || !selectedTemplate}
                    onClick={handleQuickSaveTemplate}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-blue-50 hover:bg-blue-100 text-[#3e6ae1] text-[10px] font-bold border border-blue-200 disabled:opacity-45 cursor-pointer"
                    title="Atualizar este modelo na base de dados com o assunto, texto e código atuais"
                  >
                    <Save className="w-3 h-3" />
                    Guardar alterações
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setTemplateModal({
                        mode: 'create',
                        name: '',
                        badge: 'Personalizado',
                        adKey: '',
                        layout: emailLayout,
                        includeVisualGallery,
                        subject,
                        body,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-gray-100 hover:bg-gray-200 text-gray-800 text-[10px] font-bold border border-gray-200 cursor-pointer"
                    title="Criar um novo anúncio/modelo guardado no MongoDB a partir do texto atual"
                  >
                    <Plus className="w-3 h-3" />
                    Novo modelo
                  </button>
                  {selectedTemplate && (
                    <button
                      type="button"
                      onClick={() =>
                        setTemplateModal({
                          mode: 'edit',
                          _id: selectedTemplate._id,
                          templateId: selectedTemplate.id,
                          name: selectedTemplate.name,
                          badge: selectedTemplate.badge,
                          adKey: selectedTemplate.adKey || selectedTemplate.id,
                          layout: selectedTemplate.layout === 'formal' ? 'formal' : 'marketing',
                          includeVisualGallery: Boolean(selectedTemplate.includeVisualGallery),
                          subject,
                          body,
                          isSystem: selectedTemplate.isSystem,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white hover:bg-gray-100 text-gray-600 text-[10px] font-bold border border-gray-200 cursor-pointer"
                      title="Editar nome, etiqueta e opções deste modelo"
                    >
                      <Edit2 className="w-3 h-3" />
                      Editar info
                    </button>
                  )}
                  {selectedTemplate && !selectedTemplate.isSystem && selectedTemplate._id && (
                    <button
                      type="button"
                      disabled={isSavingTemplate}
                      onClick={() => handleDeleteTemplate(selectedTemplate)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10px] font-bold border border-rose-200 disabled:opacity-45 cursor-pointer"
                      title="Eliminar este modelo personalizado"
                    >
                      <Trash2 className="w-3 h-3" />
                      Eliminar
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Código do Anúncio (Rastreio)
                </label>
                <input
                  type="text"
                  value={adKey}
                  onChange={(e) => setAdKey(e.target.value)}
                  placeholder="ex: anuncio-websites-jan2027"
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-xs font-mono text-gray-900"
                  title="Usa o mesmo código para não repetir este anúncio em vários lotes; muda para um código novo quando for um anúncio diferente."
                />
              </div>
            </div>

            {/* Remetente (3 colunas alinhadas) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1 whitespace-nowrap">
                  Nome do Remetente
                </label>
                <input
                  type="text"
                  value={fromName}
                  onChange={(e) => setFromName(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-xs text-gray-900"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1 whitespace-nowrap">
                  E-mail Remetente
                </label>
                <input
                  type="email"
                  value={fromEmail}
                  onChange={(e) => setFromEmail(e.target.value)}
                  placeholder="info@wehosthere.com"
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-xs text-gray-900"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1 whitespace-nowrap">
                  Reply-To (Responder para)
                </label>
                <input
                  type="email"
                  value={replyTo}
                  onChange={(e) => setReplyTo(e.target.value)}
                  placeholder="info@wehosthere.com"
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-xs text-gray-900"
                />
              </div>
            </div>

            {/* Servidor de Envio + Intervalo */}
            <div className="bg-slate-50/80 border border-gray-200/90 rounded-xl p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex-1 min-w-0">
                <label className="block text-xs font-bold text-gray-700 mb-2">
                  Servidor de Envio
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'auto', label: 'Automático (Resend → Migadu)' },
                    { id: 'resend', label: 'Resend' },
                    { id: 'migadu', label: 'Migadu SMTP' },
                    { id: 'sendgrid', label: 'SendGrid' },
                  ].map((opt) => {
                    const active = emailProvider === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setEmailProvider(opt.id as 'auto' | 'resend' | 'migadu' | 'sendgrid');
                          setProviderLimitAlert(null);
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                          active
                            ? opt.id === 'sendgrid'
                              ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                              : opt.id === 'migadu'
                              ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                              : 'bg-[#3e6ae1] text-white border-[#3e6ae1] shadow-xs'
                            : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="w-full lg:w-56 shrink-0">
                <label className="block text-xs font-bold text-gray-700 mb-2">
                  Intervalo entre envios
                </label>
                <select
                  value={delayMs}
                  onChange={(e) => setDelayMs(Number(e.target.value))}
                  className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold text-gray-900"
                >
                  <option value={600}>0.6s (Rápido)</option>
                  <option value={800}>0.8s (Recomendado)</option>
                  <option value={1500}>1.5s (Conservador)</option>
                </select>
              </div>
            </div>

            {/* Configuração do número do WhatsApp */}
            <div className="bg-emerald-50/50 border border-emerald-200/80 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div className="flex-1 space-y-1">
                <label className="block text-xs font-bold text-gray-800">
                  Número do WhatsApp (Botão &amp; Rodapé)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={whatsappNumber}
                    onChange={(e) => setWhatsappNumber(e.target.value)}
                    placeholder="258847877405"
                    className="w-44 bg-white border border-emerald-300 rounded-lg px-3 py-1.5 text-xs font-mono text-gray-900"
                  />
                  <span className="text-[11px] text-emerald-800 font-semibold">
                    Exibido como: {formatWhatsAppDisplay(whatsappNumber)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeWhatsAppButton}
                    onChange={(e) => setIncludeWhatsAppButton(e.target.checked)}
                    className="rounded border-emerald-300 text-emerald-600"
                  />
                  Mostrar botão
                </label>
                <button
                  type="button"
                  disabled={
                    isSavingSettings ||
                    (whatsappNumber.replace(/\D+/g, '') === savedWhatsappNumber &&
                      includeWhatsAppButton === savedIncludeWhatsAppButton)
                  }
                  onClick={handleSaveWhatsAppSettings}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer transition"
                >
                  {isSavingSettings ? 'A guardar...' : 'Guardar como padrão'}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Assunto do E-mail</label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-gray-900"
              />
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="text-xs font-bold text-gray-700">Mensagem Personalizada</label>
                <div className="flex flex-wrap gap-1">
                  {VARIABLE_CHIPS.map((chip) => (
                    <button
                      type="button"
                      key={chip}
                      onClick={() => setBody((prev) => `${prev}${prev.endsWith(' ') ? '' : ' '}${chip}`)}
                      className="text-[10px] font-mono bg-blue-50 hover:bg-blue-100 text-blue-700 px-2 py-0.5 rounded-md cursor-pointer"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={12}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="w-full bg-gray-50 border border-gray-200 rounded-2xl p-4 text-xs text-gray-800 leading-relaxed focus:bg-white focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="space-y-3">
              {sendMode === 'campaign' && (
                <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5 space-y-2">
                  <div className="text-xs font-bold text-gray-800">
                    Regra de público e proteção contra repetição:
                  </div>
                  <div className="space-y-1.5">
                    <label className="flex items-start gap-2 text-xs text-gray-700 cursor-pointer">
                      <input
                        type="radio"
                        name="audienceMode"
                        checked={audienceMode === 'never_contacted'}
                        onChange={() => setAudienceMode('never_contacted')}
                        className="mt-0.5 text-[#3e6ae1]"
                      />
                      <span>
                        <strong className="text-gray-900">Apenas nunca contactados</strong> - ideal para primeiro contacto (ignora {skippedBecauseAlreadyContactedCount} já contactada(s)).
                      </span>
                    </label>
                    <label className="flex items-start gap-2 text-xs text-gray-700 cursor-pointer">
                      <input
                        type="radio"
                        name="audienceMode"
                        checked={audienceMode === 'not_received_ad'}
                        onChange={() => setAudienceMode('not_received_ad')}
                        className="mt-0.5 text-[#3e6ae1]"
                      />
                      <span>
                        <strong className="text-gray-900">Próximo anúncio (ainda NÃO recebeu este)</strong> - inclui empresas já contactadas de outros anúncios, mas ignora quem já recebeu <code className="bg-white border border-gray-200 px-1 rounded">{adKey || selectedTemplateId}</code> ou o mesmo assunto ({skippedBecauseAlreadyReceivedAdCount} ignorada(s)).
                      </span>
                    </label>
                    <label className="flex items-start gap-2 text-xs text-gray-700 cursor-pointer">
                      <input
                        type="radio"
                        name="audienceMode"
                        checked={audienceMode === 'force_resend'}
                        onChange={() => setAudienceMode('force_resend')}
                        className="mt-0.5 text-[#3e6ae1]"
                      />
                      <span>
                        <strong className="text-gray-900">Forçar reenvio aos selecionados</strong> - ignora histórico anterior (mantém sempre proteção de opt-out{excludeResponded ? ' e de quem já respondeu' : ''}).
                      </span>
                    </label>
                  </div>
                  <div className="pt-2 border-t border-gray-200 space-y-1">
                    <label className="flex items-start gap-2 text-xs text-gray-800 font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={excludeResponded}
                        onChange={(e) => setExcludeResponded(e.target.checked)}
                        className="mt-0.5 rounded border-emerald-300 text-emerald-600"
                      />
                      <span>
                        Evitar enviar para quem já respondeu{' '}
                        <span className="font-normal text-gray-500">
                          {skippedBecauseRespondedCount > 0
                            ? excludeResponded
                              ? `(${skippedBecauseRespondedCount} protegida(s) - não vão receber)`
                              : `(${skippedBecauseRespondedCount} incluída(s) - atenção!)`
                            : '(nenhuma na seleção atual)'}
                        </span>
                      </span>
                    </label>
                    {skippedBecausePausedCount > 0 && (
                      <div className="text-[11px] text-amber-700 pl-5">
                        • {skippedBecausePausedCount} empresa(s) com campanhas pausadas individualmente também serão ignoradas.
                      </div>
                    )}
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeVisualGallery}
                  onChange={(e) => setIncludeVisualGallery(e.target.checked)}
                  className="rounded border-gray-300 text-[#3e6ae1]"
                />
                Incluir galeria visual no corpo do e-mail (Wehosthere-1, 2 e 3)
              </label>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <span className="text-xs font-bold text-gray-700">Formato do E-mail:</span>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700 cursor-pointer">
                  <input
                    type="radio"
                    name="emailLayout"
                    checked={emailLayout === 'formal'}
                    onChange={() => setEmailLayout('formal')}
                    className="text-[#3e6ae1]"
                  />
                  Formal (Proposta / Consultoria - sem rodapé de marketing)
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700 cursor-pointer">
                  <input
                    type="radio"
                    name="emailLayout"
                    checked={emailLayout === 'marketing'}
                    onChange={() => setEmailLayout('marketing')}
                    className="text-[#3e6ae1]"
                  />
                  Campanha Comercial (Banner + Cancelar subscrição)
                </label>
              </div>
            </div>

            {/* Seleção de Anexos PDF (public/anexos) */}
            <div className="bg-blue-50/40 border border-blue-200/80 rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Paperclip className="w-4 h-4 text-blue-600" />
                  <span className="text-xs font-bold text-gray-900">
                    Anexos PDF da Campanha ({selectedAttachments.length}/{availableAttachments.length} selecionados)
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-blue-300 text-[11px] font-bold text-blue-700 hover:bg-blue-50 cursor-pointer">
                    <FileUp className="w-3.5 h-3.5" />
                    {isUploadingPdf ? 'A carregar...' : 'Carregar PDF / CV'}
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      onChange={handleUploadPdfAttachment}
                      disabled={isUploadingPdf}
                      className="hidden"
                    />
                  </label>
                  {availableAttachments.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedAttachments((prev) =>
                          prev.length === availableAttachments.length
                            ? []
                            : availableAttachments.map((a) => a.filename)
                        )
                      }
                      className="text-[11px] font-bold text-blue-700 hover:underline cursor-pointer"
                    >
                      {selectedAttachments.length === availableAttachments.length
                        ? 'Desmarcar todos'
                        : 'Selecionar todos'}
                    </button>
                  )}
                </div>
              </div>

              {availableAttachments.length === 0 ? (
                <p className="text-xs text-gray-500">
                  Nenhum PDF encontrado em <code>public/anexos</code>.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {availableAttachments.map((att) => {
                    const checked = selectedAttachments.includes(att.filename);
                    return (
                      <div
                        key={att.filename}
                        onClick={() =>
                          setSelectedAttachments((prev) =>
                            prev.includes(att.filename)
                              ? prev.filter((f) => f !== att.filename)
                              : [...prev, att.filename]
                          )
                        }
                        className={`rounded-xl p-3 border transition cursor-pointer flex flex-col justify-between gap-2 ${
                          checked
                            ? 'bg-white border-blue-500 ring-2 ring-blue-500/15 shadow-2xs'
                            : 'bg-white/70 border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {}}
                            className="mt-0.5 rounded border-gray-300 text-blue-600"
                          />
                          <div className="min-w-0">
                            <span className="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 mb-1">
                              {att.category}
                            </span>
                            <div className="text-xs font-bold text-gray-900 truncate" title={att.filename}>
                              {att.filename}
                            </div>
                            <div className="text-[10px] text-gray-500 mt-0.5">{att.sizeLabel}</div>
                          </div>
                        </div>
                        <a
                          href={att.publicUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800"
                        >
                          <ExternalLink className="w-3 h-3" />
                          Ver PDF
                        </a>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Envio de Teste */}
            <div className="bg-gray-50 border border-gray-200 rounded-2xl p-4 flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
              <input
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="O seu e-mail para teste (ex: nome@wehosthere.com)"
                className="flex-1 bg-white border border-gray-200 rounded-xl px-3.5 py-2 text-xs text-gray-900"
              />
              <button
                type="button"
                onClick={handleSendTest}
                disabled={isSendingTest}
                className="px-4 py-2 rounded-md bg-[#171a20] hover:bg-black disabled:opacity-50 text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Mail className="w-3.5 h-3.5" />
                {isSendingTest ? 'A enviar teste...' : 'Enviar E-mail de Teste'}
              </button>
            </div>

            {sendProgress && (
              <div className="bg-[#f4f4f4] border border-gray-200 rounded-lg p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-[#171a20]">
                  <span>
                    A enviar lote seguro: {sendProgress.processed} de {sendProgress.total} empresas...
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums text-[#3e6ae1] font-semibold">
                      {Math.round((sendProgress.processed / Math.max(sendProgress.total, 1)) * 100)}%
                    </span>
                    <button
                      type="button"
                      disabled={isPauseRequested}
                      onClick={() => {
                        pauseRequestedRef.current = true;
                        setIsPauseRequested(true);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-gray-300 hover:bg-amber-50 hover:border-amber-300 text-[11px] font-bold text-gray-800 disabled:opacity-60 cursor-pointer"
                    >
                      <PauseCircle className="w-3.5 h-3.5 text-amber-600" />
                      {isPauseRequested ? 'A pausar...' : 'Pausar'}
                    </button>
                  </div>
                </div>
                <div className="w-full h-2 bg-gray-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#3e6ae1] transition-all duration-300"
                    style={{
                      width: `${Math.round((sendProgress.processed / Math.max(sendProgress.total, 1)) * 100)}%`,
                    }}
                  />
                </div>
                <div className="text-[11px] text-gray-500">
                  Enviados: {sendProgress.sent} · Falhas: {sendProgress.failed}
                </div>
              </div>
            )}

            {pausedBatch && !isSendingCampaign && (
              <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
                <div className="space-y-0.5">
                  <div className="font-bold flex items-center gap-1.5">
                    <PauseCircle className="w-4 h-4 text-amber-600" />
                    Campanha pausada ({pausedBatch.processed}/{pausedBatch.total})
                  </div>
                  <div className="text-amber-800">
                    Enviados: {pausedBatch.sent} · Falhas: {pausedBatch.failed} · Faltam{' '}
                    <strong>{pausedBatch.remainingLeads.length}</strong> empresa(s).
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleSendCampaign(pausedBatch)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#3e6ae1] hover:bg-[#3457c0] text-white font-bold cursor-pointer"
                  >
                    <PlayCircle className="w-4 h-4" />
                    Retomar ({pausedBatch.remainingLeads.length})
                  </button>
                  <button
                    type="button"
                    onClick={handleFinishPausedCampaign}
                    className="px-3 py-2 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 font-bold cursor-pointer"
                  >
                    Concluir agora
                  </button>
                </div>
              </div>
            )}

            {providerLimitAlert && (
              <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 text-xs text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">Limite de envio atingido</div>
                    <div className="text-amber-800 mt-0.5">{providerLimitAlert}</div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setEmailProvider('sendgrid');
                      setProviderLimitAlert(null);
                      onToast({
                        message: 'Servidor alterado para SendGrid. Pode enviar agora!',
                        type: 'success',
                      });
                    }}
                    className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shrink-0 cursor-pointer"
                  >
                    Enviar com SendGrid
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEmailProvider('migadu');
                      setProviderLimitAlert(null);
                      onToast({
                        message: 'Servidor alterado para Migadu SMTP (Directo). Pode enviar agora!',
                        type: 'success',
                      });
                    }}
                    className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 cursor-pointer"
                  >
                    Mudar para Migadu SMTP
                  </button>
                </div>
              </div>
            )}

            {lastDirectSentBanner && sendMode === 'direct' && (
              <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-3.5 flex items-center justify-between gap-3 text-xs text-emerald-900">
                <div className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{lastDirectSentBanner}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setLastDirectSentBanner(null)}
                  className="text-emerald-700 hover:underline font-semibold shrink-0 cursor-pointer"
                >
                  Fechar
                </button>
              </div>
            )}

            {sendMode === 'direct' ? (
              <button
                type="button"
                onClick={handleSendDirect}
                disabled={isSendingDirect || !directEmail.trim()}
                className="w-full py-3 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-medium text-sm flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <Send className="w-4 h-4" />
                {isSendingDirect
                  ? 'A enviar proposta...'
                  : `Enviar Proposta Agora para ${directEmail.trim() || 'o destinatário'}`}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsConfirmOpen(true)}
                disabled={isSendingCampaign || eligibleForCampaign.length === 0}
                className="w-full py-3 rounded-md bg-[#3e6ae1] hover:bg-[#3457c0] disabled:opacity-50 text-white font-medium text-sm flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <Send className="w-4 h-4" />
                {isSendingCampaign && sendProgress
                  ? `A enviar ${sendProgress.processed}/${sendProgress.total}...`
                  : isSendingCampaign
                  ? 'A preparar disparo...'
                  : `Disparar Campanha para ${eligibleForCampaign.length} Empresa(s)`}
              </button>
            )}
          </div>

          {/* Pré-visualização em Tempo Real */}
          <div className="lg:col-span-5 space-y-5">
            <div className="bg-white border border-gray-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                  <Eye className="w-4 h-4 text-emerald-600" />
                  Pré-visualização Real
                </h3>
                {leads.length > 0 && (
                  <select
                    value={previewLead._id}
                    onChange={(e) => setPreviewLeadId(e.target.value)}
                    className="bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-[11px] font-semibold text-gray-700 max-w-[200px]"
                  >
                    {leads.slice(0, 50).map((l) => (
                      <option key={l._id} value={l._id}>
                        {l.companyName}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="bg-gray-50 border border-gray-200 rounded-2xl p-4 space-y-3 text-xs">
                <div className="space-y-1 border-b border-gray-200 pb-3">
                  <div>
                    <span className="text-gray-400 font-semibold">Para:</span>{' '}
                    <span className="font-mono text-gray-800">{previewLead.email}</span>
                  </div>
                  <div>
                    <span className="text-gray-400 font-semibold">Assunto:</span>{' '}
                    <span className="font-bold text-gray-900">
                      {renderMarketingTemplate(subject, { ...previewLead, whatsappNumber })}
                    </span>
                  </div>
                </div>
                <div className="whitespace-pre-line text-gray-700 leading-relaxed max-h-[380px] overflow-y-auto">
                  {renderMarketingTemplate(body, { ...previewLead, whatsappNumber })}
                </div>
                {includeVisualGallery && (
                  <div className="pt-3 border-t border-gray-200 space-y-1.5">
                    <div className="text-[11px] font-bold text-gray-600">
                      Galeria visual no corpo do e-mail:
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { file: 'Wehosthere-1.png', label: 'Domínio & Site' },
                        { file: 'Wehosthere-2.png', label: 'E-mail Corporativo' },
                        { file: 'Wehosthere-3.png', label: 'Websites' },
                      ].map((img) => (
                        <div key={img.file} className="bg-white border border-gray-200 rounded-lg overflow-hidden text-center">
                          <img
                            src={`/anexos/${img.file}`}
                            alt={img.label}
                            className="w-full h-16 object-cover"
                          />
                          <div className="text-[10px] font-semibold text-gray-700 py-1 px-1 truncate">
                            {img.label}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {selectedAttachments.length > 0 && (
                  <div className="pt-3 border-t border-gray-200 space-y-1.5">
                    <div className="text-[11px] font-bold text-gray-600 flex items-center gap-1.5">
                      <Paperclip className="w-3.5 h-3.5 text-blue-600" />
                      Anexos incluídos ({selectedAttachments.length}):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedAttachments.map((name) => (
                        <span
                          key={name}
                          className="inline-flex items-center gap-1 text-[11px] font-medium bg-white border border-gray-200 text-gray-700 px-2 py-1 rounded-lg"
                        >
                          📄 {name}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <div className="pt-3 border-t border-gray-200 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-gray-500 font-semibold">
                      {includeWhatsAppButton ? 'Botão incluído no e-mail real:' : 'Botão WhatsApp desativado'}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-200/70 text-slate-700 font-semibold">
                      Layout: {emailLayout === 'formal' ? 'Formal' : 'Comercial'}
                    </span>
                  </div>
                  {includeWhatsAppButton && (
                    <a
                      href={buildWhatsAppLink(previewLead.companyName, whatsappNumber)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block px-4 py-2 rounded-md bg-[#16a34a] hover:bg-[#15803d] text-white text-xs font-semibold transition"
                    >
                      Falar no WhatsApp: {formatWhatsAppDisplay(whatsappNumber)}
                    </a>
                  )}
                </div>
                <div className="pt-3 border-t border-gray-200 text-[11px] text-gray-400">
                  {emailLayout === 'formal'
                    ? 'Rodapé formal incluído (sem link de cancelamento de marketing).'
                    : 'Rodapé automático incluído: link de cancelamento (Opt-out) + cabeçalho List-Unsubscribe.'}
                </div>
              </div>
            </div>

            <div className="bg-[#f4f4f4] border border-gray-200 rounded-xl p-5 space-y-2.5 text-xs text-[#393c41]">
              <div className="font-semibold text-[#171a20] flex items-center gap-2 text-sm">
                <ShieldCheck className="w-4 h-4 text-[#3e6ae1]" />
                Boas Práticas Anti-Spam Ativas
              </div>
              <ul className="space-y-1.5 list-disc pl-4">
                <li>HTML leve estilo carta B2B (evita cair na aba Promoções/Spam do Gmail).</li>
                <li>Envio cadenciado com pausa automática entre cada destinatário.</li>
                <li>Cabeçalho <code>List-Unsubscribe</code> e link de opt-out em todos os e-mails.</li>
                <li>Recomendação: valide e envie primeiro para 15–20 empresas de <strong>Prioridade Alta</strong>, avalie as respostas e depois envie o restante.</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* SUB-VISTA 3: HISTÓRICO DE CAMPANHAS */}
      {subView === 'history' && (
        <div className="bg-white border border-gray-200 rounded-xl p-6 space-y-4">
          <h3 className="text-base font-semibold text-[#171a20] flex items-center gap-2 border-b border-gray-100 pb-3">
            <History className="w-5 h-5 text-[#3e6ae1]" />
            Histórico de Campanhas de Prospeção
          </h3>

          {adPerformanceStats.length > 0 && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-900">
                  Desempenho por Anúncio (Taxa de Resposta / Fecho)
                </h4>
                <span className="text-[11px] text-slate-500">
                  Baseado em e-mails únicos enviados vs estado Respondeu / Convertido
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {adPerformanceStats.slice(0, 6).map((stat) => (
                  <div
                    key={stat.key}
                    className="bg-white border border-slate-200 rounded-lg p-3 space-y-1"
                  >
                    <div
                      className="text-xs font-mono font-bold text-slate-900 truncate"
                      title={stat.label}
                    >
                      {stat.label}
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-600 tabular-nums">
                      <span>
                        {stat.sent} enviados · {stat.campaignCount} lote{stat.campaignCount > 1 ? 's' : ''}
                      </span>
                      <span className="font-bold text-emerald-700">
                        {stat.replied} resp. ({stat.rate.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-slate-500 pt-1 border-t border-slate-100 tabular-nums">
                      <span>👁 {stat.opens} aberturas ({stat.openRate.toFixed(1)}%)</span>
                      <span>🖱 {stat.clicks} cliques ({stat.clickRate.toFixed(1)}%)</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {campaigns.length === 0 ? (
            <div className="py-12 text-center text-gray-400 text-sm">
              Ainda nenhuma campanha de prospeção foi disparada.
            </div>
          ) : (
            <div className="space-y-3">
              {campaigns.map((camp) => (
                <div
                  key={camp._id}
                  className="border border-gray-200/80 rounded-2xl p-4 hover:bg-gray-50/50 transition space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-bold text-gray-900 text-sm">{camp.name}</h4>
                        {(camp.adKey || camp.templateId) && (
                          <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                            {camp.adKey || camp.templateId}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500 mt-0.5">{camp.subject}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {camp.providersUsed && camp.providersUsed.length > 0 && (
                        <>
                          {camp.providersUsed.includes('resend') && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 font-bold border border-indigo-200">
                              Via Resend
                            </span>
                          )}
                          {camp.providersUsed.includes('migadu') && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-purple-50 text-purple-700 font-bold border border-purple-200">
                              Via Migadu SMTP
                            </span>
                          )}
                          {camp.providersUsed.includes('sendgrid') && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-50 text-sky-700 font-bold border border-sky-200">
                              Via SendGrid
                            </span>
                          )}
                        </>
                      )}
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 font-bold border border-emerald-200">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {camp.sentCount} enviados
                      </span>
                      {camp.failedCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 font-bold border border-rose-200">
                          <XCircle className="w-3.5 h-3.5" />
                          {camp.failedCount} falhas
                        </span>
                      )}
                      {camp.skippedCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-gray-100 text-gray-600 font-bold">
                          {camp.skippedCount} ignorados
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-400">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {camp.sentAt ? new Date(camp.sentAt).toLocaleString('pt-PT') : '-'}
                      </span>
                      {camp.attachments && camp.attachments.length > 0 && (
                        <span className="inline-flex items-center gap-1 text-[#3e6ae1] font-medium">
                          <Paperclip className="w-3 h-3" />
                          {camp.attachments.join(', ')}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {camp.sentLeadEmails && camp.sentLeadEmails.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedCampaignIds((prev) =>
                              prev.includes(camp._id)
                                ? prev.filter((id) => id !== camp._id)
                                : [...prev, camp._id]
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#f4f4f4] hover:bg-gray-200 text-[#171a20] font-medium cursor-pointer"
                        >
                          {expandedCampaignIds.includes(camp._id) ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                          Ver enviados ({camp.sentLeadEmails.length})
                        </button>
                      )}
                      {camp.failedDetails && camp.failedDetails.length > 0 && (
                        <>
                          {camp.failedDetails.some((f) => isLimitErrorText(f.error)) && (
                            <button
                              type="button"
                              onClick={() => handleRetryFailedCampaign(camp, 'sendgrid')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-700 text-white font-medium cursor-pointer"
                            >
                              <Send className="w-3 h-3" />
                              Reenviar com SendGrid ({camp.failedDetails.length})
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRetryFailedCampaign(camp)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#3e6ae1] hover:bg-[#3457c0] text-white font-medium cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            Reenviar falhas ({camp.failedDetails.length})
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  {expandedCampaignIds.includes(camp._id) && camp.sentLeadEmails && camp.sentLeadEmails.length > 0 && (
                    <div className="mt-2 bg-[#f4f4f4] border border-gray-200 rounded-lg p-3 text-xs text-[#393c41]">
                      <div className="font-semibold text-[#171a20] mb-1.5">
                        Destinatários enviados ({camp.sentLeadEmails.length}):
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {camp.sentLeadEmails.map((email) => (
                          <span
                            key={email}
                            className="font-mono text-[11px] bg-white border border-gray-200 px-2 py-0.5 rounded"
                          >
                            {email}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {camp.failedDetails && camp.failedDetails.length > 0 && (
                    <div className="mt-2 bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800 space-y-1">
                      <div className="font-bold flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Detalhes das falhas:
                      </div>
                      {camp.failedDetails.map((f, idx) => (
                        <div key={idx} className="font-mono text-[11px]">
                          • {f.email}: {f.error}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
