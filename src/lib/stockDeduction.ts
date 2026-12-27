import type { InventoryItem, VehicleType, WashTicket } from '../types';
import { isStockAtOrBelowThreshold } from './stockReorder';

export interface StockDeductionConfig {
  enabled: boolean;
  /** Optional explicit consumption per wash keyed by inventory item ID. */
  perWashByItemId: Record<string, number>;
}

export interface StockDeductionLine {
  itemId: string;
  itemName: string;
  unit: string;
  amount: number;
  previousQty: number;
  nextQty: number;
  crossedThreshold: boolean;
}

export interface StockDeductionResult {
  nextInventory: InventoryItem[];
  deductions: StockDeductionLine[];
  newlyLowItems: InventoryItem[];
}

const DEFAULT_CONFIG: StockDeductionConfig = {
  enabled: true,
  perWashByItemId: {},
};

const VEHICLE_MULTIPLIERS: Record<string, number> = {
  moto: 0.5,
  berline: 1,
  suv: 1.2,
  pickup: 1.2,
  minibus: 1.5,
  truck: 1.8,
};

const STORAGE_CONFIG_PREFIX = 'lavepro_stock_deduction_cfg_';
const STORAGE_DEDUCTED_PREFIX = 'lavepro_stock_deducted_tickets_';

function roundStock(value: number): number {
  return Math.max(0, Math.round(value * 100) / 100);
}

function getVehicleMultiplier(vehicleType: VehicleType): number {
  return VEHICLE_MULTIPLIERS[vehicleType] ?? 1;
}

function ticketTextBlob(ticket: WashTicket): string {
  const parts = [
    ticket.formulaId,
    ticket.formulaName,
    ticket.packageName ?? '',
    ticket.packageTier ?? '',
    ...(ticket.serviceItems ?? []).map((item) => `${item.name} ${item.category}`),
  ];
  return parts.join(' ').toLocaleLowerCase('fr-FR');
}

export function getDefaultPerWashConsumption(item: InventoryItem): number {
  if (item.category === 'materiel') return 0;
  const unit = item.unit.trim().toLocaleLowerCase('fr-FR');
  if (unit === 'ml' || unit === 'millilitre' || unit === 'millilitres') {
    return item.category === 'shampoing' ? 120 : 50;
  }
  if (unit === 'l' || unit === 'litre' || unit === 'litres') {
    return item.category === 'shampoing' ? 0.12 : 0.05;
  }
  // Bulk containers (bidons, flacons, cartons, etc.): small fraction per wash
  return item.category === 'shampoing' ? 0.05 : 0.04;
}

export function shouldConsumeItemForTicket(item: InventoryItem, ticket: WashTicket): boolean {
  if (item.category === 'materiel') return false;
  if (item.category === 'shampoing') return true;
  const blob = ticketTextBlob(ticket);
  if (item.category === 'cire') {
    return (
      ticket.packageTier === 'premium' ||
      ticket.packageTier === 'prestige' ||
      /cire|lustre|polish|premium|prestige|complet|brillance|ceram/.test(blob)
    );
  }
  if (item.category === 'interieur') {
    return (
      ticket.packageTier === 'premium' ||
      ticket.packageTier === 'prestige' ||
      /interieur|intérieur|complet|siege|siège|habitacle|aspir|tapis|cuir|parfum|premium|prestige/.test(blob)
    );
  }
  return false;
}

export function computeTicketStockDeduction(
  inventory: InventoryItem[],
  ticket: WashTicket,
  nowIso: string,
  config: StockDeductionConfig = DEFAULT_CONFIG
): StockDeductionResult {
  if (!config.enabled) {
    return { nextInventory: inventory, deductions: [], newlyLowItems: [] };
  }

  const multiplier = getVehicleMultiplier(ticket.vehicleType);
  const deductions: StockDeductionLine[] = [];
  const newlyLowItems: InventoryItem[] = [];

  const nextInventory = inventory.map((item) => {
    if (item.stationId !== ticket.stationId) return item;
    if (item.quantity <= 0) return item;
    const explicit = config.perWashByItemId[item.id];
    const hasExplicit = typeof explicit === 'number' && Number.isFinite(explicit);
    if (hasExplicit && explicit <= 0) return item;
    if (!hasExplicit && !shouldConsumeItemForTicket(item, ticket)) return item;

    const baseRate = hasExplicit ? explicit : getDefaultPerWashConsumption(item);
    const amount = roundStock(baseRate * multiplier);
    if (amount <= 0) return item;

    const previousQty = item.quantity;
    const nextQty = roundStock(Math.max(0, previousQty - amount));
    if (nextQty === previousQty) return item;

    const wasLow = isStockAtOrBelowThreshold(item);
    const updatedItem: InventoryItem = {
      ...item,
      quantity: nextQty,
      updatedAt: nowIso,
    };
    const isNowLow = isStockAtOrBelowThreshold(updatedItem);
    const crossedThreshold = !wasLow && isNowLow;

    deductions.push({
      itemId: item.id,
      itemName: item.name,
      unit: item.unit,
      amount: roundStock(previousQty - nextQty),
      previousQty,
      nextQty,
      crossedThreshold,
    });
    if (crossedThreshold) {
      newlyLowItems.push(updatedItem);
    }
    return updatedItem;
  });

  return { nextInventory, deductions, newlyLowItems };
}

export function loadStockDeductionConfig(stationId: string): StockDeductionConfig {
  try {
    if (typeof window === 'undefined') return DEFAULT_CONFIG;
    const raw = window.localStorage.getItem(`${STORAGE_CONFIG_PREFIX}${stationId}`);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<StockDeductionConfig>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      perWashByItemId:
        parsed.perWashByItemId && typeof parsed.perWashByItemId === 'object'
          ? parsed.perWashByItemId
          : {},
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export function saveStockDeductionConfig(stationId: string, config: StockDeductionConfig): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(`${STORAGE_CONFIG_PREFIX}${stationId}`, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors in restricted browsers.
  }
}

export function isTicketStockDeducted(stationId: string, ticketId: string): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const raw = window.localStorage.getItem(`${STORAGE_DEDUCTED_PREFIX}${stationId}`);
    if (!raw) return false;
    const ids = JSON.parse(raw) as string[];
    return Array.isArray(ids) && ids.includes(ticketId);
  } catch {
    return false;
  }
}

export function markTicketStockDeducted(stationId: string, ticketId: string): void {
  try {
    if (typeof window === 'undefined') return;
    const raw = window.localStorage.getItem(`${STORAGE_DEDUCTED_PREFIX}${stationId}`);
    const ids = raw ? (JSON.parse(raw) as string[]) : [];
    const set = new Set(Array.isArray(ids) ? ids : []);
    set.add(ticketId);
    const trimmed = [...set].slice(-500);
    window.localStorage.setItem(`${STORAGE_DEDUCTED_PREFIX}${stationId}`, JSON.stringify(trimmed));
  } catch {
    // Ignore storage errors.
  }
}

export function unmarkTicketStockDeducted(stationId: string, ticketId: string): void {
  try {
    if (typeof window === 'undefined') return;
    const raw = window.localStorage.getItem(`${STORAGE_DEDUCTED_PREFIX}${stationId}`);
    if (!raw) return;
    const ids = JSON.parse(raw) as string[];
    if (!Array.isArray(ids)) return;
    const next = ids.filter((id) => id !== ticketId);
    window.localStorage.setItem(`${STORAGE_DEDUCTED_PREFIX}${stationId}`, JSON.stringify(next));
  } catch {
    // Ignore storage errors.
  }
}
