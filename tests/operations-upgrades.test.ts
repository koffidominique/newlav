import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyAuditAnomaly,
  countAuditAnomalies,
  filterAuditEntriesByAnomaly,
} from '../src/lib/auditAnomalies.ts';
import { buildPeriodDigestInput } from '../src/lib/internalMessaging.ts';
import { findReturningClientAndFleet } from '../src/lib/ticketLookup.ts';
import { buildWasherCommissionBreakdown } from '../src/lib/washerCommission.ts';
import type {
  AuditEntry,
  Expense,
  FleetAccount,
  FleetClient,
  PayrollEntry,
  WashTicket,
  Washer,
} from '../src/types.ts';

test('findReturningClientAndFleet detects loyalty free wash, active fleet, and ignores short plates', () => {
  const clients: FleetClient[] = [
    {
      id: 'cl_1',
      stationId: 'st_1',
      plateNumber: '4821 KY 01',
      name: 'Konan Serge',
      phone: '+2250700112233',
      washesCount: 10,
      freeWashThreshold: 10,
      freeWashesRedeemed: 0,
      totalSpent: 45000,
      lastVisit: '2026-12-20T10:00:00.000Z',
    },
  ];
  const fleetAccounts: FleetAccount[] = [
    {
      id: 'fl_active',
      stationId: 'st_1',
      ownerId: 'usr_owner',
      name: 'Trans Abidjan',
      contactName: 'Mme Diallo',
      phone: '+2250700998877',
      plateNumbers: ['4821KY01', '1234 AB 02'],
      monthlyAmount: 50000,
      billingDay: 1,
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'fl_paused',
      stationId: 'st_1',
      ownerId: 'usr_owner',
      name: 'Ancienne Flotte',
      contactName: 'M. Yao',
      phone: '+2250700000009',
      plateNumbers: ['9999 ZZ 01'],
      monthlyAmount: 30000,
      billingDay: 1,
      status: 'suspended',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ];
  const tickets: WashTicket[] = [
    {
      id: 'tkt_1',
      ticketNumber: 'T-001',
      stationId: 'st_1',
      plateNumber: '4821 KY 01',
      clientName: 'Konan Serge',
      clientPhone: '+2250700112233',
      vehicleType: 'suv',
      formulaId: 'complet',
      formulaName: 'Complet',
      price: 5000,
      paymentMethod: 'cash',
      paid: true,
      washerIds: ['w_1'],
      status: 'completed',
      estimatedMinutes: 30,
      createdAt: '2026-12-20T10:00:00.000Z',
    },
  ];

  assert.equal(
    findReturningClientAndFleet({ plateNumber: '48', stationId: 'st_1', clients, fleetAccounts, tickets }),
    null
  );
  assert.equal(
    findReturningClientAndFleet({ plateNumber: '9999 ZZ 01', stationId: 'st_1', clients, fleetAccounts, tickets }),
    null
  );

  const match = findReturningClientAndFleet({
    plateNumber: '4821ky01',
    stationId: 'st_1',
    clients,
    fleetAccounts,
    tickets,
  });
  assert.ok(match);
  assert.equal(match.freeWashReady, true);
  assert.equal(match.fleetAccount?.name, 'Trans Abidjan');
  assert.equal(match.suggestedName, 'Konan Serge');
  assert.equal(match.suggestedVehicleType, 'suv');
});

test('buildWasherCommissionBreakdown splits revenue, deducts advances and paid payroll, and sorts descending', () => {
  const washers: Washer[] = [
    {
      id: 'w_1',
      stationId: 'st_1',
      fullName: 'Ali Coulibaly',
      phone: '+2250700000001',
      specialty: 'Extérieur',
      commissionPercent: 20,
      status: 'disponible',
      washesToday: 0,
      earnedToday: 0,
      hiredAt: '2026-01-01',
    },
    {
      id: 'w_2',
      stationId: 'st_1',
      fullName: 'Koffi Mensah',
      phone: '+2250700000002',
      specialty: 'Finition',
      commissionPercent: 25,
      status: 'disponible',
      washesToday: 0,
      earnedToday: 0,
      hiredAt: '2026-01-01',
    },
  ];
  const tickets: WashTicket[] = [
    {
      id: 't_1',
      ticketNumber: 'T-1',
      stationId: 'st_1',
      plateNumber: '1111 AA 01',
      clientName: 'Client',
      clientPhone: '',
      vehicleType: 'berline',
      formulaId: 'complet',
      formulaName: 'Complet',
      price: 10000,
      paymentMethod: 'cash',
      paid: true,
      washerIds: ['w_1', 'w_2'],
      status: 'completed',
      estimatedMinutes: 30,
      createdAt: '2026-12-10T10:00:00.000Z',
    },
  ];
  const expenses: Expense[] = [
    {
      id: 'exp_1',
      stationId: 'st_1',
      category: 'washer_advance',
      label: 'Avance Koffi',
      amount: 500,
      paymentMethod: 'cash',
      expenseDate: '2026-12-12',
      washerId: 'w_2',
      createdAt: '2026-12-12T08:00:00.000Z',
    },
  ];
  const payrollEntries: PayrollEntry[] = [
    {
      id: 'pay_1',
      stationId: 'st_1',
      washerId: 'w_1',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      grossCommission: 1000,
      advanceAmount: 0,
      netPay: 400,
      paymentMethod: 'cash',
      status: 'paid',
      createdAt: '2026-12-15T10:00:00.000Z',
    },
  ];

  const rows = buildWasherCommissionBreakdown({
    washers,
    tickets,
    expenses,
    payrollEntries,
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
  });

  // w_2 earned 25% of 5000 = 1250; w_1 earned 20% of 5000 = 1000
  assert.equal(rows[0]!.washerId, 'w_2');
  assert.equal(rows[0]!.commissionEarned, 1250);
  assert.equal(rows[0]!.advances, 500);
  assert.equal(rows[0]!.estimatedNetDue, 750);

  assert.equal(rows[1]!.washerId, 'w_1');
  assert.equal(rows[1]!.commissionEarned, 1000);
  assert.equal(rows[1]!.paidOut, 400);
  assert.equal(rows[1]!.estimatedNetDue, 600);
});

test('auditAnomalies classifies, counts, and filters voids, discounts, and cash gaps', () => {
  const base: Omit<AuditEntry, 'id' | 'action' | 'label'> = {
    stationId: 'st_1',
    actorId: 'usr_1',
    actorName: 'Gérant',
    createdAt: '2026-12-27T10:00:00.000Z',
  };
  const entries: AuditEntry[] = [
    { ...base, id: 'a1', action: 'ticket_created', label: 'Ticket créé' },
    { ...base, id: 'a2', action: 'ticket_cancelled', label: 'Ticket annulé' },
    { ...base, id: 'a3', action: 'ticket_discount', label: 'Remise accordée' },
    { ...base, id: 'a4', action: 'ticket_paid', label: 'Écart de caisse signalé' },
  ];

  assert.equal(classifyAuditAnomaly(entries[0]!), null);
  assert.equal(classifyAuditAnomaly(entries[1]!), 'voids');
  assert.equal(classifyAuditAnomaly(entries[2]!), 'discounts');
  assert.equal(classifyAuditAnomaly(entries[3]!), 'cash_gaps');

  assert.deepEqual(countAuditAnomalies(entries), {
    all: 4,
    anomalies: 3,
    voids: 1,
    discounts: 1,
    cash_gaps: 1,
  });
  assert.deepEqual(filterAuditEntriesByAnomaly(entries, 'anomalies').map((e) => e.id), ['a2', 'a3', 'a4']);
  assert.deepEqual(filterAuditEntriesByAnomaly(entries, 'voids').map((e) => e.id), ['a2']);
});

test('buildPeriodDigestInput calculates delta percentage and marks negative net as urgent', () => {
  const profit = buildPeriodDigestInput({
    stationName: 'Station Cocody',
    period: 'week',
    from: '2026-12-21',
    to: '2026-12-27',
    revenue: 120000,
    operatingExpenses: 20000,
    advances: 5000,
    paidPayroll: 15000,
    net: 80000,
    tickets: 30,
    previousRevenue: 100000,
    previousNet: 65000,
  });
  assert.equal(profit.priority, 'normal');
  assert.equal(profit.category, 'caisse');
  assert.equal(profit.body.includes('+20%'), true);
  assert.equal(profit.contextRef.type, 'cash');

  const loss = buildPeriodDigestInput({
    stationName: 'Station Cocody',
    period: 'month',
    from: '2026-12-01',
    to: '2026-12-31',
    revenue: 50000,
    operatingExpenses: 70000,
    advances: 0,
    paidPayroll: 0,
    net: -20000,
    tickets: 10,
    previousRevenue: 80000,
    previousNet: 10000,
  });
  assert.equal(loss.priority, 'urgent');
  assert.equal(loss.subject.includes('mensuel'), true);
});
