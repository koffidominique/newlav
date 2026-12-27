import type { FleetAccount, FleetClient, VehicleType, WashTicket } from '../types';

export interface ReturningPlateMatch {
  normalizedPlate: string;
  loyaltyClient: FleetClient | null;
  fleetAccount: FleetAccount | null;
  lastTicket: WashTicket | null;
  suggestedName: string;
  suggestedPhone: string;
  suggestedVehicleType?: VehicleType;
  freeWashReady: boolean;
  remainingForFreeWash: number;
}

export function normalizePlateKey(value: string): string {
  return value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

/**
 * Matches a typed plate number against station loyalty cards, active fleet
 * accounts, and recent wash tickets so cashiers can intake returning vehicles
 * in one tap.
 */
export function findReturningClientAndFleet(params: {
  plateNumber: string;
  stationId: string;
  clients: FleetClient[];
  fleetAccounts: FleetAccount[];
  tickets: WashTicket[];
}): ReturningPlateMatch | null {
  const key = normalizePlateKey(params.plateNumber);
  if (key.length < 4) return null;

  const loyaltyClient =
    params.clients.find(
      (client) =>
        (!params.stationId || client.stationId === params.stationId) &&
        normalizePlateKey(client.plateNumber) === key
    ) ?? null;

  const fleetAccount =
    params.fleetAccounts.find(
      (account) =>
        account.status === 'active' &&
        (!params.stationId || account.stationId === params.stationId) &&
        account.plateNumbers.some((plate) => normalizePlateKey(plate) === key)
    ) ?? null;

  const matchingTickets = params.tickets
    .filter(
      (ticket) =>
        ticket.status !== 'cancelled' &&
        (!params.stationId || ticket.stationId === params.stationId) &&
        normalizePlateKey(ticket.plateNumber) === key
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const lastTicket = matchingTickets[0] ?? null;

  if (!loyaltyClient && !fleetAccount && !lastTicket) return null;

  const threshold = loyaltyClient?.freeWashThreshold || 10;
  const washesCount = loyaltyClient?.washesCount ?? 0;
  const freeWashReady = Boolean(loyaltyClient && washesCount >= threshold);
  const remainingForFreeWash = loyaltyClient ? Math.max(0, threshold - washesCount) : threshold;

  const suggestedName =
    loyaltyClient?.name?.trim() ||
    (lastTicket?.clientName && lastTicket.clientName !== 'Client comptoir'
      ? lastTicket.clientName.trim()
      : '') ||
    fleetAccount?.contactName?.trim() ||
    fleetAccount?.name?.trim() ||
    '';

  const suggestedPhone =
    loyaltyClient?.phone?.trim() ||
    lastTicket?.clientPhone?.trim() ||
    fleetAccount?.phone?.trim() ||
    '';

  return {
    normalizedPlate: key,
    loyaltyClient,
    fleetAccount,
    lastTicket,
    suggestedName,
    suggestedPhone,
    suggestedVehicleType: lastTicket?.vehicleType,
    freeWashReady,
    remainingForFreeWash,
  };
}
