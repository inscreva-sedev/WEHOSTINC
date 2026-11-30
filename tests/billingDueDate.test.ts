import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addBillingCycle,
  computeUserBillingTruth,
  formatShortPtDate,
  inferBillingCycleFromOrder,
} from '../src/lib/billingDueDate';

test('1. Utilizador com plano pendente e dueDate falso 29 não inventa vencimento dia 29', () => {
  const truth = computeUserBillingTruth({
    user: {
      id: 'u1',
      email: 'amvibe258@gmail.com',
      plan: 'pro',
      status: 'pending',
      dueDate: 29,
      createdAt: '2026-11-30T10:00:00.000Z',
    },
    now: new Date(2026, 10, 30, 12, 0, 0),
  });

  assert.equal(truth.isPendingActivation, true);
  assert.equal(truth.nextBillingDate, null);
  assert.equal(truth.dueDay, null);
  assert.equal(truth.statusLabel, 'Ativação pendente');
});

test('2. Utilizador sem plano contratado mostra Sem plano ativo e sem vencimento', () => {
  const truth = computeUserBillingTruth({
    user: { id: 'u2', email: 'novo@test.mz', plan: 'none', status: 'active', dueDate: 29 },
    now: new Date(2026, 10, 30, 12, 0, 0),
  });

  assert.equal(truth.nextBillingDate, null);
  assert.equal(truth.statusLabel, 'Sem plano ativo');
});

test('3. Pedido mensal pago hoje (30/11/2026) calcula próximo vencimento em 30/12/2026 (30 dias)', () => {
  const truth = computeUserBillingTruth({
    user: { id: 'u3', email: 'pro@test.mz', plan: 'pro', status: 'active', dueDate: 29 },
    orders: [
      {
        id: 'ORD-1',
        serviceName: 'Plano Profissional - Mensal',
        status: 'completed',
        paidAt: '2026-11-30T12:00:00.000Z',
      },
    ],
    now: new Date(2026, 10, 30, 12, 0, 0),
  });

  assert.equal(truth.source, 'order');
  assert.equal(truth.dueDay, 30);
  assert.equal(truth.daysRemaining, 30);
  assert.equal(truth.statusLabel, 'Vence 30/12/2026');
});

test('4. Pedido anual pago em 15/06/2026 vence apenas em 15/06/2027', () => {
  const order = {
    id: 'ORD-ANNUAL',
    serviceName: 'Plano Empresarial (Anual)',
    status: 'completed',
    paidAt: '2026-06-15T12:00:00.000Z',
    metadata: { billingCycle: 'annual', durationMonths: 12 },
  };
  const { cycle, durationMonths } = inferBillingCycleFromOrder(order);
  assert.equal(cycle, 'annual');
  assert.equal(durationMonths, 12);

  const truth = computeUserBillingTruth({
    user: { id: 'u4', email: 'annual@test.mz', plan: 'enterprise', status: 'active', dueDate: 29 },
    orders: [order],
    now: new Date(2026, 10, 30, 12, 0, 0),
  });

  assert.equal(truth.billingCycle, 'annual');
  assert.equal(formatShortPtDate(truth.nextBillingDate), '15/06/2027');
  assert.equal(truth.statusLabel, 'Vence 15/06/2027');
});

test('5. addBillingCycle ajusta dia 31 de Janeiro corretamente para Fevereiro (28/29)', () => {
  const jan31 = new Date(2026, 0, 31, 12, 0, 0);
  const next = addBillingCycle(jan31, 'monthly', 1);
  assert.equal(formatShortPtDate(next), '28/02/2026');
});

test('6. Pagamento mensal registado para o mês atual avança o vencimento para o próximo mês', () => {
  const truth = computeUserBillingTruth({
    user: { id: 'u5', email: 'mensal@test.mz', plan: 'basic', status: 'active', dueDate: 10, dueDateCustomized: true },
    monthlyPayments: [
      { id: 'pay1', year: 2026, month: 11, status: 'paid', paymentDate: '2026-11-10T10:00:00.000Z' },
    ],
    now: new Date(2026, 10, 5, 12, 0, 0),
  });

  assert.equal(truth.dueDay, 10);
  assert.equal(formatShortPtDate(truth.nextBillingDate), '10/12/2026');
});

test('7. Fatura em aberto ou vencida tem prioridade sobre estimativa', () => {
  const truth = computeUserBillingTruth({
    user: { id: 'u6', email: 'inv@test.mz', plan: 'pro', status: 'pending', dueDate: 29 },
    invoices: [
      { id: 'INV-1', status: 'overdue', dueDate: '2026-11-25T12:00:00.000Z' },
    ],
    now: new Date(2026, 10, 30, 12, 0, 0),
  });

  assert.equal(truth.source, 'invoice');
  assert.equal(truth.isOverdue, true);
  assert.equal(truth.daysRemaining, -5);
});
