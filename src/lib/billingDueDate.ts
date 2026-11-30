export type BillingCycle = 'monthly' | 'quarterly' | 'semiannual' | 'annual';

export interface BillingTruth {
  statusLabel: string;
  nextBillingDate: string | null;
  dueDay: number | null;
  daysRemaining: number | null;
  isOverdue: boolean;
  isPendingActivation: boolean;
  billingCycle: BillingCycle;
  source: 'invoice' | 'order' | 'monthly_payment' | 'site' | 'custom_due_date' | 'none';
}

function clampDate(year: number, monthIndex: number, day: number): Date {
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  return new Date(year, monthIndex, Math.min(Math.max(1, day), lastDay), 12, 0, 0, 0);
}

export function addBillingCycle(
  baseDate: Date,
  cycle: BillingCycle = 'monthly',
  explicitMonths?: number
): Date {
  const monthsToAdd =
    explicitMonths && explicitMonths > 0
      ? explicitMonths
      : cycle === 'annual'
      ? 12
      : cycle === 'semiannual'
      ? 6
      : cycle === 'quarterly'
      ? 3
      : 1;

  const targetMonthTotal = baseDate.getMonth() + monthsToAdd;
  const targetYear = baseDate.getFullYear() + Math.floor(targetMonthTotal / 12);
  const targetMonth = ((targetMonthTotal % 12) + 12) % 12;
  return clampDate(targetYear, targetMonth, baseDate.getDate());
}

export function inferBillingCycleFromOrder(order: any): {
  cycle: BillingCycle;
  durationMonths: number;
} {
  const rawCycle = String(
    order?.billingCycle || order?.metadata?.billingCycle || ''
  )
    .trim()
    .toLowerCase();
  const rawMonths = Number(
    order?.durationMonths || order?.metadata?.durationMonths || 0
  );
  const serviceName = String(order?.serviceName || '').toLowerCase();

  if (
    rawMonths === 12 ||
    rawCycle === 'annual' ||
    rawCycle === 'yearly' ||
    serviceName.includes('anual') ||
    serviceName.includes('annual') ||
    serviceName.includes('1 ano') ||
    serviceName.includes('12 meses')
  ) {
    return { cycle: 'annual', durationMonths: 12 };
  }
  if (rawMonths === 6 || rawCycle === 'semiannual' || serviceName.includes('6 meses') || serviceName.includes('semestral')) {
    return { cycle: 'semiannual', durationMonths: 6 };
  }
  if (rawMonths === 3 || rawCycle === 'quarterly' || serviceName.includes('3 meses') || serviceName.includes('trimestral')) {
    return { cycle: 'quarterly', durationMonths: 3 };
  }
  if (rawMonths > 1) {
    return { cycle: 'monthly', durationMonths: rawMonths };
  }
  return { cycle: 'monthly', durationMonths: 1 };
}

export function formatShortPtDate(dateOrIso?: string | Date | null): string {
  if (!dateOrIso) return '';
  const d = typeof dateOrIso === 'string' ? new Date(dateOrIso) : dateOrIso;
  if (isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function getNextDueDateForDay(dueDay: number, referenceDate: Date = new Date(), skipCurrentMonth: boolean = false): Date {
  const startOfRef = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  if (!skipCurrentMonth && startOfRef.getDate() <= dueDay) {
    return clampDate(startOfRef.getFullYear(), startOfRef.getMonth(), dueDay);
  }
  return clampDate(startOfRef.getFullYear(), startOfRef.getMonth() + 1, dueDay);
}

function calcDaysDiff(target: Date, today: Date): number {
  const startTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate());
  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((startTarget.getTime() - startToday.getTime()) / (1000 * 60 * 60 * 24));
}

function isHostingPlanOrder(order: any): boolean {
  const serviceName = String(order?.serviceName || '').toLowerCase();
  const planId = String(order?.metadata?.planId || '').toLowerCase();
  if (planId === 'basic' || planId === 'pro' || planId === 'enterprise') return true;
  if (serviceName.includes('curso:')) return false;
  return (
    serviceName.includes('plano') ||
    serviceName.includes('hospedagem') ||
    serviceName.includes('básico') ||
    serviceName.includes('basico') ||
    serviceName.includes('profissional') ||
    serviceName.includes('empresarial') ||
    serviceName.includes('hosting')
  );
}

export function computeUserBillingTruth(params: {
  user: any;
  orders?: any[];
  invoices?: any[];
  monthlyPayments?: any[];
  sites?: any[];
  now?: Date;
}): BillingTruth {
  const { user, orders = [], invoices = [], monthlyPayments = [], sites = [], now = new Date() } = params;
  if (!user) {
    return {
      statusLabel: 'Sem plano ativo',
      nextBillingDate: null,
      dueDay: null,
      daysRemaining: null,
      isOverdue: false,
      isPendingActivation: false,
      billingCycle: 'monthly',
      source: 'none',
    };
  }

  const paidOrders = orders
    .filter((o) => {
      const st = String(o?.status || '').toLowerCase();
      return st === 'completed' || st === 'approved' || st === 'active';
    })
    .sort((a, b) => {
      const ta = new Date(a?.paidAt || a?.updatedAt || a?.createdAt || 0).getTime();
      const tb = new Date(b?.paidAt || b?.updatedAt || b?.createdAt || 0).getTime();
      return tb - ta;
    });

  const paidPlanOrders = paidOrders.filter(isHostingPlanOrder);
  const relevantPaidOrders = paidPlanOrders.length > 0 ? paidPlanOrders : paidOrders;

  const openInvoices = invoices
    .filter((inv) => {
      const st = String(inv?.status || '').toLowerCase();
      return (st === 'pending' || st === 'overdue') && Boolean(inv?.dueDate);
    })
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());

  const paidInvoices = invoices
    .filter((inv) => String(inv?.status || '').toLowerCase() === 'paid')
    .sort((a, b) => {
      const ta = new Date(a?.servicePeriodEnd || a?.paidAt || a?.issuedAt || 0).getTime();
      const tb = new Date(b?.servicePeriodEnd || b?.paidAt || b?.issuedAt || 0).getTime();
      return tb - ta;
    });

  const paidMonthlyPayments = monthlyPayments
    .filter((p) => String(p?.status || '').toLowerCase() === 'paid')
    .sort((a, b) => {
      if (b.year !== a.year) return b.year - a.year;
      return b.month - a.month;
    });

  const userPlan = String(user.plan || 'none').toLowerCase();
  const userStatus = String(user.status || 'pending').toLowerCase();

  // Caso 1: Sem plano contratado
  if (userPlan === 'none' && relevantPaidOrders.length === 0 && paidInvoices.length === 0 && openInvoices.length === 0) {
    return {
      statusLabel: 'Sem plano ativo',
      nextBillingDate: null,
      dueDay: null,
      daysRemaining: null,
      isOverdue: false,
      isPendingActivation: false,
      billingCycle: 'monthly',
      source: 'none',
    };
  }

  // Caso 2: Conta/plano pendente de ativação ou pagamento (nunca inventar "Vence dia 29")
  if (userStatus !== 'active' && relevantPaidOrders.length === 0 && paidInvoices.length === 0) {
    if (openInvoices.length > 0) {
      const invDate = new Date(openInvoices[0].dueDate);
      if (!isNaN(invDate.getTime())) {
        const diff = calcDaysDiff(invDate, now);
        return {
          statusLabel: diff < 0 ? `Vencido em ${formatShortPtDate(invDate)}` : `Vence ${formatShortPtDate(invDate)}`,
          nextBillingDate: invDate.toISOString(),
          dueDay: invDate.getDate(),
          daysRemaining: diff,
          isOverdue: diff < 0,
          isPendingActivation: true,
          billingCycle: 'monthly',
          source: 'invoice',
        };
      }
    }

    return {
      statusLabel: userStatus === 'suspended' ? 'Conta suspensa' : 'Ativação pendente',
      nextBillingDate: null,
      dueDay: null,
      daysRemaining: null,
      isOverdue: false,
      isPendingActivation: true,
      billingCycle: 'monthly',
      source: 'none',
    };
  }

  // Caso 3: Há uma fatura aberta (pendente ou vencida) com data definida
  if (openInvoices.length > 0) {
    const invDate = new Date(openInvoices[0].dueDate);
    if (!isNaN(invDate.getTime())) {
      const diff = calcDaysDiff(invDate, now);
      return {
        statusLabel: diff < 0 ? `Vencido ${formatShortPtDate(invDate)}` : `Vence ${formatShortPtDate(invDate)}`,
        nextBillingDate: invDate.toISOString(),
        dueDay: invDate.getDate(),
        daysRemaining: diff,
        isOverdue: diff < 0,
        isPendingActivation: false,
        billingCycle: 'monthly',
        source: 'invoice',
      };
    }
  }

  const currentYear = now.getFullYear();
  const currentMonth1Based = now.getMonth() + 1;
  const hasPaidCurrentMonth = paidMonthlyPayments.some(
    (p) => Number(p.year) === currentYear && Number(p.month) === currentMonth1Based
  );

  // Caso 4: Admin personalizou explicitamente o dia ou o sistema já gravou nextBillingDate
  if (user.dueDateCustomized && typeof user.dueDate === 'number' && user.dueDate >= 1 && user.dueDate <= 31) {
    const nextDate = getNextDueDateForDay(user.dueDate, now, hasPaidCurrentMonth);
    const diff = calcDaysDiff(nextDate, now);
    const cycle: BillingCycle = user.billingCycle || 'monthly';
    return {
      statusLabel: `Vence ${formatShortPtDate(nextDate)}`,
      nextBillingDate: nextDate.toISOString(),
      dueDay: user.dueDate,
      daysRemaining: diff,
      isOverdue: diff < 0,
      isPendingActivation: false,
      billingCycle: cycle,
      source: 'custom_due_date',
    };
  }

  // Caso 5: Fatura paga recente com servicePeriodEnd explícito
  if (paidInvoices.length > 0 && paidInvoices[0].servicePeriodEnd) {
    const endDate = new Date(paidInvoices[0].servicePeriodEnd);
    if (!isNaN(endDate.getTime())) {
      const diff = calcDaysDiff(endDate, now);
      return {
        statusLabel: diff < 0 ? `Venceu ${formatShortPtDate(endDate)}` : `Vence ${formatShortPtDate(endDate)}`,
        nextBillingDate: endDate.toISOString(),
        dueDay: endDate.getDate(),
        daysRemaining: diff,
        isOverdue: diff < 0,
        isPendingActivation: false,
        billingCycle: user.billingCycle || 'monthly',
        source: 'invoice',
      };
    }
  }

  // Caso 6: Último pedido de plano pago (calcula ciclo mensal/trimestral/semestral/anual real)
  if (relevantPaidOrders.length > 0) {
    const latestOrder = relevantPaidOrders[0];
    const paidRef = new Date(latestOrder.paidAt || latestOrder.updatedAt || latestOrder.createdAt || now);
    if (!isNaN(paidRef.getTime())) {
      const { cycle, durationMonths } = inferBillingCycleFromOrder(latestOrder);
      let nextDate = addBillingCycle(paidRef, cycle, durationMonths);

      // Se houve pagamento mensal posterior registado em MonthlyPaymentModel, avançar ciclo
      if (cycle === 'monthly' && paidMonthlyPayments.length > 0) {
        const latestMonthly = paidMonthlyPayments[0];
        const dueDay = paidRef.getDate();
        const monthlyCoveredNext = clampDate(
          latestMonthly.month === 12 ? latestMonthly.year + 1 : latestMonthly.year,
          latestMonthly.month === 12 ? 0 : latestMonthly.month,
          dueDay
        );
        if (monthlyCoveredNext.getTime() > nextDate.getTime()) {
          nextDate = monthlyCoveredNext;
        }
      }

      const diff = calcDaysDiff(nextDate, now);
      return {
        statusLabel: diff < 0 ? `Vencido ${formatShortPtDate(nextDate)}` : `Vence ${formatShortPtDate(nextDate)}`,
        nextBillingDate: nextDate.toISOString(),
        dueDay: nextDate.getDate(),
        daysRemaining: diff,
        isOverdue: diff < 0,
        isPendingActivation: false,
        billingCycle: cycle,
        source: 'order',
      };
    }
  }

  // Caso 7: Cliente ativo com nextBillingDate salvo no perfil
  if (user.nextBillingDate) {
    const savedNext = new Date(user.nextBillingDate);
    if (!isNaN(savedNext.getTime())) {
      const diff = calcDaysDiff(savedNext, now);
      return {
        statusLabel: diff < 0 ? `Vencido ${formatShortPtDate(savedNext)}` : `Vence ${formatShortPtDate(savedNext)}`,
        nextBillingDate: savedNext.toISOString(),
        dueDay: savedNext.getDate(),
        daysRemaining: diff,
        isOverdue: diff < 0,
        isPendingActivation: false,
        billingCycle: user.billingCycle || 'monthly',
        source: 'custom_due_date',
      };
    }
  }

  // Caso 8: Fallback realista — Pagamento Mensal / Site ativo / Dia de criação (sem assumir 29 falso)
  if (paidMonthlyPayments.length > 0) {
    const latestMonthly = paidMonthlyPayments[0];
    const payDate = latestMonthly.paymentDate ? new Date(latestMonthly.paymentDate) : null;
    const dueDay =
      (payDate && !isNaN(payDate.getTime()) ? payDate.getDate() : null) ||
      (typeof user.dueDate === 'number' && user.dueDate !== 29 ? user.dueDate : null) ||
      (user.createdAt ? new Date(user.createdAt).getDate() : now.getDate());
    const nextDate = clampDate(
      latestMonthly.month === 12 ? latestMonthly.year + 1 : latestMonthly.year,
      latestMonthly.month === 12 ? 0 : latestMonthly.month,
      dueDay
    );
    const diff = calcDaysDiff(nextDate, now);
    return {
      statusLabel: diff < 0 ? `Vencido ${formatShortPtDate(nextDate)}` : `Vence ${formatShortPtDate(nextDate)}`,
      nextBillingDate: nextDate.toISOString(),
      dueDay,
      daysRemaining: diff,
      isOverdue: diff < 0,
      isPendingActivation: false,
      billingCycle: 'monthly',
      source: 'monthly_payment',
    };
  }

  const activeSite = sites.find((s) => s?.status === 'active' || s?.status === 'pending') || sites[0];
  if (activeSite?.createdAt) {
    const siteDate = new Date(activeSite.createdAt);
    if (!isNaN(siteDate.getTime())) {
      const dueDay = siteDate.getDate();
      const createdThisMonth =
        siteDate.getFullYear() === currentYear && siteDate.getMonth() === now.getMonth();
      const nextDate = getNextDueDateForDay(dueDay, now, hasPaidCurrentMonth || createdThisMonth);
      const diff = calcDaysDiff(nextDate, now);
      return {
        statusLabel: `Vence ${formatShortPtDate(nextDate)}`,
        nextBillingDate: nextDate.toISOString(),
        dueDay,
        daysRemaining: diff,
        isOverdue: diff < 0,
        isPendingActivation: false,
        billingCycle: 'monthly',
        source: 'site',
      };
    }
  }

  // Fallback final para contas ativas criadas manualmente pelo Admin sem pedidos/sites
  const hasRealDueDay = typeof user.dueDate === 'number' && user.dueDate >= 1 && user.dueDate <= 31 && user.dueDate !== 29;
  const fallbackDay = hasRealDueDay
    ? user.dueDate
    : user.createdAt && !isNaN(new Date(user.createdAt).getTime())
    ? new Date(user.createdAt).getDate()
    : null;

  if (!fallbackDay) {
    return {
      statusLabel: 'Plano ativo',
      nextBillingDate: null,
      dueDay: null,
      daysRemaining: null,
      isOverdue: false,
      isPendingActivation: false,
      billingCycle: user.billingCycle || 'monthly',
      source: 'none',
    };
  }

  const createdDate = user.createdAt ? new Date(user.createdAt) : null;
  const createdThisMonth = Boolean(
    createdDate &&
      !isNaN(createdDate.getTime()) &&
      createdDate.getFullYear() === currentYear &&
      createdDate.getMonth() === now.getMonth()
  );
  const nextDate = getNextDueDateForDay(fallbackDay, now, hasPaidCurrentMonth || createdThisMonth);
  const diff = calcDaysDiff(nextDate, now);
  return {
    statusLabel: `Vence ${formatShortPtDate(nextDate)}`,
    nextBillingDate: nextDate.toISOString(),
    dueDay: fallbackDay,
    daysRemaining: diff,
    isOverdue: diff < 0,
    isPendingActivation: false,
    billingCycle: user.billingCycle || 'monthly',
    source: 'custom_due_date',
  };
}
