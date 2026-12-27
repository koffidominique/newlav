import assert from 'node:assert/strict';
import test from 'node:test';
import type { FleetAccount, FleetInvoice, InventoryItem, WashTicket } from '../src/types.ts';
import {
  computeTicketStockDeduction,
  getDefaultPerWashConsumption,
  shouldConsumeItemForTicket,
} from '../src/lib/stockDeduction.ts';
import { computeFleetCreditStatus, defaultFleetCreditLimit } from '../src/lib/fleetCredit.ts';
import { computeDailyRevenueTargetProgress } from '../src/lib/revenueTarget.ts';

function makeTicket(overrides: Partial<WashTicket> = {}): WashTicket {
  return {
    id: 't1',
    ticketNumber: 'T-001',
    stationId: 'st1',
    plateNumber: '4821 KY 01',
    clientName: 'Client Test',
    clientPhone: '+225 07 00 00 00 00',
    vehicleType: 'berline',
    formulaId: 'complet',
    formulaName: 'Lavage complet',
    price: 5000,
    paymentMethod: 'cash',
    paid: true,
    status: 'completed',
    washerIds: ['w1'],
    createdAt: '2026-12-27T09:00:00.000Z',
    estimatedMinutes: 30,
    ...overrides,
  };
}

function makeItem(overrides: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: 'inv1',
    stationId: 'st1',
    name: 'Shampoing auto',
    category: 'shampoing',
    quantity: 10,
    unit: 'L',
    minThreshold: 2,
    unitCost: 1500,
    updatedAt: '2026-12-27T08:00:00.000Z',
    ...overrides,
  };
}

function makeFleetAccount(overrides: Partial<FleetAccount> = {}): FleetAccount {
  return {
    id: 'fl1',
    stationId: 'st1',
    ownerId: 'ow1',
    name: 'Trans Abidjan',
    contactName: 'Kouassi',
    phone: '+225 07 11 22 33 44',
    plateNumbers: ['4821 KY 01'],
    monthlyAmount: 50_000,
    billingDay: 1,
    status: 'active',
    createdAt: '2026-12-01T08:00:00.000Z',
    ...overrides,
  };
}

function makeFleetInvoice(overrides: Partial<FleetInvoice> = {}): FleetInvoice {
  return {
    id: 'inv_f1',
    invoiceNumber: 'FLT-202612-0001',
    fleetAccountId: 'fl1',
    stationId: 'st1',
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    dueDate: '2026-12-31',
    amount: 40_000,
    status: 'issued',
    ticketIds: [],
    createdAt: '2026-12-01T08:00:00.000Z',
    ...overrides,
  };
}

test('stockDeduction computes default consumption by category and unit', () => {
  assert.equal(getDefaultPerWashConsumption(makeItem({ category: 'shampoing', unit: 'L' })), 0.12);
  assert.equal(getDefaultPerWashConsumption(makeItem({ category: 'shampoing', unit: 'ml' })), 120);
  assert.equal(getDefaultPerWashConsumption(makeItem({ category: 'cire', unit: 'bidons' })), 0.04);
  assert.equal(getDefaultPerWashConsumption(makeItem({ category: 'materiel', unit: 'pièces' })), 0);
});

test('stockDeduction matches consumables to wash type and scales by vehicle size', () => {
  const shampoo = makeItem({ id: 's', category: 'shampoing', quantity: 5, unit: 'L' });
  const wax = makeItem({ id: 'c', name: 'Cire brillante', category: 'cire', quantity: 2, unit: 'L' });
  const tool = makeItem({ id: 'm', name: 'Raclette', category: 'materiel', quantity: 3, unit: 'pièces' });

  const exteriorMoto = makeTicket({ vehicleType: 'moto', formulaId: 'exterieur', formulaName: 'Extérieur simple' });
  assert.equal(shouldConsumeItemForTicket(shampoo, exteriorMoto), true);
  assert.equal(shouldConsumeItemForTicket(wax, exteriorMoto), false);
  assert.equal(shouldConsumeItemForTicket(tool, exteriorMoto), false);

  const suvPremium = makeTicket({ vehicleType: 'suv', formulaId: 'premium', formulaName: 'Premium Cire', packageTier: 'premium' });
  const res = computeTicketStockDeduction([shampoo, wax, tool], suvPremium, '2026-12-27T10:00:00.000Z');
  assert.equal(res.deductions.length, 2);
  assert.equal(res.nextInventory[0]!.quantity, 4.86); // 5 - round(0.12 * 1.2) = 5 - 0.14
  assert.equal(res.nextInventory[1]!.quantity, 1.94); // 2 - round(0.05 * 1.2) = 2 - 0.06
  assert.equal(res.nextInventory[2]!.quantity, 3);
});

test('stockDeduction flags items crossing below minThreshold and respects disabled flag', () => {
  const shampoo = makeItem({ id: 's', quantity: 2.05, minThreshold: 2, unit: 'L' });
  const res = computeTicketStockDeduction([shampoo], makeTicket(), '2026-12-27T10:00:00.000Z');
  assert.equal(res.newlyLowItems.length, 1);
  assert.equal(res.deductions[0]!.crossedThreshold, true);

  const disabledRes = computeTicketStockDeduction([makeItem({ quantity: 5 })], makeTicket(), '2026-12-27T10:00:00.000Z', {
    enabled: false,
    perWashByItemId: {},
  });
  assert.deepEqual(disabledRes.deductions, []);
  assert.equal(disabledRes.nextInventory[0]!.quantity, 5);
});

test('fleetCredit computes default limit and ok/warning/exceeded levels', () => {
  assert.equal(defaultFleetCreditLimit(makeFleetAccount({ monthlyAmount: 50_000 })), 100_000);
  assert.equal(defaultFleetCreditLimit(makeFleetAccount({ monthlyAmount: 10_000 })), 50_000);

  const account = makeFleetAccount({ monthlyAmount: 50_000 });
  const ok = computeFleetCreditStatus(account, [makeFleetInvoice({ amount: 40_000, status: 'issued' })]);
  assert.equal(ok.level, 'ok');
  assert.equal(ok.percent, 40);
  assert.equal(ok.remaining, 60_000);

  const warn = computeFleetCreditStatus(account, [makeFleetInvoice({ amount: 80_000, status: 'issued' })]);
  assert.equal(warn.level, 'warning');
  assert.equal(warn.percent, 80);

  const over = computeFleetCreditStatus(account, [
    makeFleetInvoice({ id: 'a', amount: 70_000, status: 'overdue' }),
    makeFleetInvoice({ id: 'b', amount: 45_000, status: 'issued' }),
    makeFleetInvoice({ id: 'c', amount: 99_000, status: 'paid' }),
  ]);
  assert.equal(over.level, 'exceeded');
  assert.equal(over.outstanding, 115_000);
  assert.equal(over.overrun, 15_000);
});

test('revenueTarget computes remaining and surplus accurately', () => {
  const inProgress = computeDailyRevenueTargetProgress(30_000, 50_000);
  assert.equal(inProgress.percent, 60);
  assert.equal(inProgress.remaining, 20_000);
  assert.equal(inProgress.achieved, false);

  const hit = computeDailyRevenueTargetProgress(65_000, 50_000);
  assert.equal(hit.percent, 130);
  assert.equal(hit.remaining, 0);
  assert.equal(hit.surplus, 15_000);
  assert.equal(hit.achieved, true);
});
