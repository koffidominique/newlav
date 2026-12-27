import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAttendanceSummaryInput,
  buildBayDelayAlertInput,
  buildCashClosingSummaryInput,
  buildCashVarianceAlertInput,
  buildLowStockReorderAlertInput,
  buildTaskFromMessage,
  countConversationsByStatus,
  countTotalUnreadInternalMessages,
  countUnreadInConversation,
  filterConversations,
  sortConversations,
} from '../src/lib/internalMessaging.ts';
import {
  buildFleetOverdueReminderMessage,
  buildInactiveClientReminderMessage,
  buildLoyaltyRewardMessage,
  daysSinceIso,
} from '../src/utils/p1.ts';
import { isSafeImageUrl } from '../src/lib/internalChatMedia.ts';
import { detectNewIncomingMessageIds } from '../src/lib/internalMessageSound.ts';
import { expenseSchema, internalConversationSchema, internalMessageSchema } from '../src/lib/validation/schemas.ts';
import { diffDatabases } from '../src/store/databaseDiff.ts';
import { applyRealtimeChange } from '../src/store/realtime.ts';
import { INITIAL_DB } from '../src/store/seedData.ts';
import type { ERPDatabase, InternalConversation, InternalMessage } from '../src/types.ts';

function emptyDatabase(): ERPDatabase {
  return {
    ...INITIAL_DB,
    users: [],
    stations: [],
    bays: [],
    washers: [],
    tickets: [],
    inventory: [],
    clients: [],
    tasks: [],
    subscriptionRequests: [],
    supportTickets: [],
    internalConversations: [],
    cashSessions: [],
    expenses: [],
    payrollEntries: [],
    managerInvites: [],
    paymentIntents: [],
    fleetAccounts: [],
    fleetInvoices: [],
    auditEntries: [],
  };
}

function makeMessage(overrides: Partial<InternalMessage> = {}): InternalMessage {
  return {
    id: 'imsg_1',
    localId: 'imsg_1',
    conversationId: 'iconv_1',
    stationId: 'st_1',
    senderId: 'usr_manager',
    senderName: 'Touré Ibrahim',
    senderRole: 'manager',
    body: 'Bonjour patron, stock de shampoing faible.',
    priority: 'normal',
    readBy: ['usr_manager'],
    createdAt: '2026-12-27T08:00:00.000Z',
    updatedAt: '2026-12-27T08:00:00.000Z',
    ...overrides,
  };
}

function makeConversation(overrides: Partial<InternalConversation> = {}): InternalConversation {
  return {
    id: 'iconv_1',
    localId: 'iconv_1',
    stationId: 'st_1',
    ownerId: 'usr_owner',
    createdBy: 'usr_manager',
    subject: 'Réapprovisionnement shampoing',
    category: 'stock',
    priority: 'normal',
    status: 'open',
    pinned: false,
    lastMessageAt: '2026-12-27T08:00:00.000Z',
    createdAt: '2026-12-27T08:00:00.000Z',
    updatedAt: '2026-12-27T08:00:00.000Z',
    messages: [makeMessage()],
    ...overrides,
  };
}

test('unread counters ignore own messages and archived conversations', () => {
  const convOpen = makeConversation({
    id: 'iconv_open',
    status: 'open',
    messages: [
      makeMessage({ id: 'imsg_1', senderId: 'usr_manager', readBy: ['usr_manager'] }),
      makeMessage({ id: 'imsg_2', senderId: 'usr_owner', readBy: ['usr_owner'] }),
      makeMessage({ id: 'imsg_3', senderId: 'usr_manager', readBy: ['usr_manager', 'usr_owner'] }),
    ],
  });
  const convArchived = makeConversation({
    id: 'iconv_archived',
    status: 'archived',
    messages: [
      makeMessage({ id: 'imsg_4', senderId: 'usr_manager', readBy: ['usr_manager'] }),
    ],
  });

  assert.equal(countUnreadInConversation(convOpen, 'usr_owner'), 1);
  assert.equal(countUnreadInConversation(convOpen, 'usr_manager'), 1);
  assert.equal(countTotalUnreadInternalMessages([convOpen, convArchived], 'usr_owner'), 1);
  assert.equal(countTotalUnreadInternalMessages([convOpen, convArchived], ''), 0);
});

test('sortConversations places active before archived, pinned first, then newest', () => {
  const older = makeConversation({
    id: 'iconv_older',
    pinned: false,
    lastMessageAt: '2026-12-26T08:00:00.000Z',
  });
  const newer = makeConversation({
    id: 'iconv_newer',
    pinned: false,
    lastMessageAt: '2026-12-27T10:00:00.000Z',
  });
  const pinnedOld = makeConversation({
    id: 'iconv_pinned',
    pinned: true,
    lastMessageAt: '2026-12-25T08:00:00.000Z',
  });
  const archivedNew = makeConversation({
    id: 'iconv_archived',
    status: 'archived',
    pinned: true,
    lastMessageAt: '2026-12-27T12:00:00.000Z',
  });

  const sorted = sortConversations([older, archivedNew, newer, pinnedOld]);
  assert.deepEqual(
    sorted.map((c) => c.id),
    ['iconv_pinned', 'iconv_newer', 'iconv_older', 'iconv_archived']
  );
});

test('filterConversations supports query, category, and unread/resolved/archived statuses', () => {
  const stockUnread = makeConversation({
    id: 'iconv_stock',
    category: 'stock',
    status: 'open',
    subject: 'Shampoing faible',
    messages: [makeMessage({ id: 'imsg_s1', senderId: 'usr_manager', readBy: ['usr_manager'] })],
  });
  const cashResolved = makeConversation({
    id: 'iconv_cash',
    category: 'caisse',
    status: 'resolved',
    subject: 'Clôture caisse mardi',
    messages: [
      makeMessage({
        id: 'imsg_c1',
        conversationId: 'iconv_cash',
        senderId: 'usr_owner',
        body: 'Écart corrigé sur le ticket 104.',
        readBy: ['usr_owner', 'usr_manager'],
      }),
    ],
  });
  const archived = makeConversation({
    id: 'iconv_arch',
    category: 'general',
    status: 'archived',
    subject: 'Ancienne consigne',
  });

  const list = [stockUnread, cashResolved, archived];

  // 'all' hides archived conversations
  assert.deepEqual(
    filterConversations(list, { status: 'all' }).map((c) => c.id),
    ['iconv_stock', 'iconv_cash']
  );
  assert.deepEqual(
    filterConversations(list, { status: 'unread', userId: 'usr_owner' }).map((c) => c.id),
    ['iconv_stock']
  );
  assert.deepEqual(
    filterConversations(list, { status: 'read', userId: 'usr_owner' }).map((c) => c.id),
    ['iconv_cash']
  );
  assert.deepEqual(
    filterConversations(list, { status: 'resolved' }).map((c) => c.id),
    ['iconv_cash']
  );
  assert.deepEqual(
    filterConversations(list, { status: 'archived' }).map((c) => c.id),
    ['iconv_arch']
  );
  assert.deepEqual(
    filterConversations(list, { category: 'caisse', query: 'ticket 104' }).map((c) => c.id),
    ['iconv_cash']
  );
  // Accent-insensitive search
  assert.deepEqual(
    filterConversations(list, { query: 'cloture' }).map((c) => c.id),
    ['iconv_cash']
  );
  assert.deepEqual(
    filterConversations(list, { query: 'ecart corrige' }).map((c) => c.id),
    ['iconv_cash']
  );
  assert.deepEqual(countConversationsByStatus(list, 'usr_owner'), {
    all: 2,
    unread: 1,
    read: 1,
    open: 1,
    resolved: 1,
    archived: 1,
  });
});

test('applyRealtimeChange handles internal_messages INSERT idempotency, partial UPDATE, stale UPDATE, and DELETE', () => {
  const convId = '11111111-1111-4111-8111-111111111111';
  const msgId = '22222222-2222-4222-8222-222222222222';
  const stationId = '33333333-3333-4333-8333-333333333333';

  const initialDb: ERPDatabase = {
    ...emptyDatabase(),
    users: [
      {
        id: 'usr_manager',
        fullName: 'Touré Ibrahim',
        email: 'gerant@lavepro.ci',
        phone: '+2250700000001',
        city: 'Abidjan',
        role: 'manager',
        plan: 'pro',
        status: 'active',
        createdAt: '2026-12-01T00:00:00.000Z',
        trialEndsAt: '2026-12-31T00:00:00.000Z',
      },
    ],
    internalConversations: [
      makeConversation({
        id: convId,
        localId: convId,
        stationId,
        messages: [],
      }),
    ],
  };

  const insertChange = {
    table: 'internal_messages' as const,
    eventType: 'INSERT' as const,
    row: {
      id: msgId,
      local_id: 'imsg_local_1',
      conversation_id: convId,
      station_id: stationId,
      sender_id: 'usr_manager',
      sender_role: 'manager',
      body: 'Baie 2 disponible',
      priority: 'normal',
      read_by: ['usr_manager'],
      created_at: '2026-12-27T09:00:00.000Z',
      updated_at: '2026-12-27T09:00:00.000Z',
    },
  };

  const afterInsert1 = applyRealtimeChange(initialDb, insertChange, [], {});
  const afterInsert2 = applyRealtimeChange(afterInsert1, insertChange, [], {});
  assert.equal(afterInsert2.internalConversations[0]!.messages.length, 1);
  assert.equal(afterInsert2.internalConversations[0]!.messages[0]!.senderName, 'Touré Ibrahim');

  // Partial UPDATE should keep existing body and update read_by
  const afterPartialUpdate = applyRealtimeChange(
    afterInsert2,
    {
      table: 'internal_messages',
      eventType: 'UPDATE',
      row: {
        id: msgId,
        conversation_id: convId,
        read_by: ['usr_manager', 'usr_owner'],
        updated_at: '2026-12-27T09:05:00.000Z',
      },
    },
    [],
    {}
  );
  assert.equal(afterPartialUpdate.internalConversations[0]!.messages[0]!.body, 'Baie 2 disponible');
  assert.deepEqual(afterPartialUpdate.internalConversations[0]!.messages[0]!.readBy, ['usr_manager', 'usr_owner']);

  // Stale UPDATE must be ignored
  const afterStaleUpdate = applyRealtimeChange(
    afterPartialUpdate,
    {
      table: 'internal_messages',
      eventType: 'UPDATE',
      row: {
        id: msgId,
        conversation_id: convId,
        body: 'Ancien texte obsolète',
        updated_at: '2026-12-27T08:59:00.000Z',
      },
    },
    [],
    {}
  );
  assert.equal(afterStaleUpdate.internalConversations[0]!.messages[0]!.body, 'Baie 2 disponible');

  // DELETE removes the message
  const afterDelete = applyRealtimeChange(
    afterStaleUpdate,
    {
      table: 'internal_messages',
      eventType: 'DELETE',
      row: {},
      oldRow: { id: msgId, conversation_id: convId },
    },
    [],
    {}
  );
  assert.equal(afterDelete.internalConversations[0]!.messages.length, 0);
});

test('diffDatabases orders conversation before messages, cascades deletes, and blocks cash reference codes', () => {
  const prev = emptyDatabase();
  const conv = makeConversation({
    id: 'iconv_new',
    messages: [makeMessage({ id: 'imsg_new', conversationId: 'iconv_new' })],
  });
  const next: ERPDatabase = { ...prev, internalConversations: [conv] };

  const created = diffDatabases(prev, next, 'usr_owner');
  assert.deepEqual(
    created.map((item) => item.entity),
    ['internalConversation', 'internalMessage']
  );

  // Removing a conversation emits only the parent delete (cascade handles messages server-side)
  const deleted = diffDatabases(next, prev, 'usr_owner');
  assert.deepEqual(
    deleted.map((item) => ({ entity: item.entity, action: item.action })),
    [{ entity: 'internalConversation', action: 'delete' }]
  );

  // Messages containing a cash validation code are never queued for remote sync
  const withCashCode: ERPDatabase = {
    ...prev,
    internalConversations: [
      makeConversation({
        id: 'iconv_sec',
        messages: [
          makeMessage({
            id: 'imsg_sec',
            conversationId: 'iconv_sec',
            body: 'Voici le code 0123456789',
          }),
        ],
      }),
    ],
  };
  const secDiff = diffDatabases(prev, withCashCode, 'usr_owner');
  assert.equal(secDiff.some((item) => item.entity === 'internalMessage'), false);
});

test('Zod schemas validate internal conversation and message payloads', () => {
  assert.equal(
    internalConversationSchema.safeParse({
      subject: 'Point ouverture station',
      category: 'operations',
      priority: 'urgent',
      body: 'Baie 1 prête pour le premier véhicule.',
    }).success,
    true
  );

  assert.equal(
    internalConversationSchema.safeParse({
      subject: 'A',
      category: 'operations',
      priority: 'normal',
      body: '',
    }).success,
    false
  );

  assert.equal(
    internalMessageSchema.safeParse({
      body: 'Bien reçu, je valide.',
      priority: 'normal',
      contextRef: {
        type: 'ticket',
        id: 'tkt_1',
        label: 'Ticket AB-123-CD',
      },
    }).success,
    true
  );
});

test('detectNewIncomingMessageIds flags only new unread messages from counterpart in active conversations', () => {
  const existing = makeMessage({ id: 'imsg_old', senderId: 'usr_manager', readBy: ['usr_manager'] });
  const incomingNew = makeMessage({ id: 'imsg_new', senderId: 'usr_manager', readBy: ['usr_manager'] });
  const ownNew = makeMessage({ id: 'imsg_own', senderId: 'usr_owner', readBy: ['usr_owner'] });
  const alreadyRead = makeMessage({ id: 'imsg_read', senderId: 'usr_manager', readBy: ['usr_manager', 'usr_owner'] });
  const archivedNew = makeMessage({ id: 'imsg_arch', senderId: 'usr_manager', readBy: ['usr_manager'] });

  const previousIds = new Set<string>(['imsg_old']);
  const conversations = [
    makeConversation({
      id: 'iconv_active',
      status: 'open',
      messages: [existing, incomingNew, ownNew, alreadyRead],
    }),
    makeConversation({
      id: 'iconv_archived',
      status: 'archived',
      messages: [archivedNew],
    }),
  ];

  const scan = detectNewIncomingMessageIds(previousIds, conversations, 'usr_owner');
  assert.deepEqual(scan.newIncomingIds, ['imsg_new']);
  assert.equal(scan.nextIds.has('imsg_new'), true);
  assert.equal(scan.nextIds.has('imsg_arch'), true);

  // Subsequent scan with the same state emits no duplicate chime
  const repeat = detectNewIncomingMessageIds(scan.nextIds, conversations, 'usr_owner');
  assert.deepEqual(repeat.newIncomingIds, []);
});

test('buildTaskFromMessage derives concise task title and maps urgent priority', () => {
  const conv = makeConversation({ subject: 'Écart caisse', priority: 'normal' });
  const urgentMsg = makeMessage({
    body: 'Vérifier   l’écart de 5 000 FCFA sur la clôture du soir',
    priority: 'urgent',
  });
  const routineMsg = makeMessage({
    body: 'Commander des chiffons microfibres demain matin',
    priority: 'normal',
  });
  const longMsg = makeMessage({
    body: 'A'.repeat(160),
    priority: 'normal',
  });

  assert.deepEqual(buildTaskFromMessage(urgentMsg, conv), {
    title: 'Vérifier l’écart de 5 000 FCFA sur la clôture du soir',
    kind: 'urgent',
  });
  assert.deepEqual(buildTaskFromMessage(routineMsg, conv), {
    title: 'Commander des chiffons microfibres demain matin',
    kind: 'routine',
  });
  const longDraft = buildTaskFromMessage(longMsg, conv);
  assert.equal(longDraft.title.length, 118);
  assert.equal(longDraft.title.endsWith('…'), true);
});

test('isSafeImageUrl and internalMessageSchema reject unsafe image URLs and allow valid proof photos', () => {
  assert.equal(isSafeImageUrl('https://cdn.lavepro.ci/proof.jpg'), true);
  assert.equal(isSafeImageUrl('data:image/jpeg;base64,/9j/4AAQ'), true);
  assert.equal(isSafeImageUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isSafeImageUrl('javascript:alert(1)'), false);

  assert.equal(
    internalMessageSchema.safeParse({
      body: 'Preuve ticket caisse',
      attachments: [
        {
          id: 'iatt_1',
          name: 'caisse.jpg',
          mimeType: 'image/jpeg',
          url: 'data:image/jpeg;base64,/9j/4AAQ',
          sizeBytes: 12000,
        },
      ],
    }).success,
    true
  );

  assert.equal(
    internalMessageSchema.safeParse({
      body: 'Image suspecte',
      attachments: [
        {
          id: 'iatt_bad',
          name: 'bad.jpg',
          mimeType: 'image/jpeg',
          url: 'javascript:alert(1)',
        },
      ],
    }).success,
    false
  );
});

test('buildBayDelayAlertInput formats overdue delay and maintenance alerts', () => {
  const overdue = buildBayDelayAlertInput({
    bayId: 'bay_1',
    bayName: 'Baie 1',
    bayStatus: 'occupied',
    elapsedMinutes: 42,
    estimatedMinutes: 30,
    ticketNumber: 'T-104',
    plateNumber: 'AB-123-CD',
  });
  assert.equal(overdue.category, 'operations');
  assert.equal(overdue.priority, 'urgent');
  assert.equal(overdue.subject, 'Retard Baie 1 (+12 min)');
  assert.equal(overdue.body.includes('AB-123-CD'), true);
  assert.equal(overdue.body.includes('T-104'), true);
  assert.deepEqual(overdue.contextRef, {
    type: 'bay',
    id: 'bay_1',
    label: 'Baie 1 · T-104',
  });

  const maintenance = buildBayDelayAlertInput({
    bayId: 'bay_2',
    bayName: 'Baie 2',
    bayStatus: 'maintenance',
  });
  assert.equal(maintenance.category, 'operations');
  assert.equal(maintenance.priority, 'urgent');
  assert.equal(maintenance.subject, 'Maintenance · Baie 2');
  assert.equal(maintenance.body.includes('en maintenance'), true);
  assert.deepEqual(maintenance.contextRef, {
    type: 'bay',
    id: 'bay_2',
    label: 'Baie 2',
  });
});

test('buildCashClosingSummaryInput sets priority by variance and includes optional notes', () => {
  const balanced = buildCashClosingSummaryInput({
    stationName: 'Station Cocody',
    theoreticalTotal: 150000,
    expectedTotal: 130000,
    actualTotal: 130000,
    differenceTotal: 0,
    operatingExpenses: 15000,
    advances: 5000,
  });
  assert.equal(balanced.category, 'caisse');
  assert.equal(balanced.priority, 'normal');
  assert.equal(balanced.body.includes('équilibré'), true);
  assert.equal(balanced.contextRef.type, 'cash');

  const withVariance = buildCashClosingSummaryInput({
    stationName: 'Station Cocody',
    theoreticalTotal: 150000,
    expectedTotal: 130000,
    actualTotal: 125000,
    differenceTotal: -5000,
    operatingExpenses: 15000,
    advances: 5000,
    notes: 'Recompter le fond de caisse demain',
  });
  assert.equal(withVariance.priority, 'urgent');
  assert.equal(withVariance.subject.includes('avec écart'), true);
  assert.equal(withVariance.body.includes('à vérifier'), true);
  assert.equal(withVariance.body.includes('Recompter le fond de caisse demain'), true);
});

test('buildCashVarianceAlertInput distinguishes negative shortage and positive surplus', () => {
  const shortage = buildCashVarianceAlertInput({
    stationName: 'Station Marcory',
    theoreticalTotal: 80000,
    expectedTotal: 80000,
    actualTotal: 75000,
    differenceTotal: -5000,
    operatingExpenses: 0,
    advances: 0,
  });
  assert.equal(shortage.category, 'caisse');
  assert.equal(shortage.priority, 'urgent');
  assert.equal(shortage.body.includes('manquant'), true);

  const surplus = buildCashVarianceAlertInput({
    stationName: 'Station Marcory',
    theoreticalTotal: 80000,
    expectedTotal: 80000,
    actualTotal: 83000,
    differenceTotal: 3000,
    operatingExpenses: 0,
    advances: 0,
  });
  assert.equal(surplus.subject.includes('+'), true);
  assert.equal(surplus.body.includes('excédent'), true);
});

test('expenseSchema accepts compressed photo data URLs and HTTPS links while rejecting unsafe URLs', () => {
  const baseExpense = {
    label: 'Achat shampoing carrosserie',
    amount: 12000,
    expenseDate: '2026-12-27',
    category: 'products' as const,
    paymentMethod: 'cash' as const,
  };

  assert.equal(
    expenseSchema.safeParse({
      ...baseExpense,
      receiptUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    }).success,
    true
  );
  assert.equal(
    expenseSchema.safeParse({
      ...baseExpense,
      receiptUrl: 'https://cdn.lavepro.ci/receipts/facture-12.jpg',
    }).success,
    true
  );
  assert.equal(
    expenseSchema.safeParse({
      ...baseExpense,
      receiptUrl: 'javascript:alert(1)',
    }).success,
    false
  );
  assert.equal(
    expenseSchema.safeParse({
      ...baseExpense,
      receiptUrl: 'data:image/svg+xml;base64,PHN2Zz4=',
    }).success,
    false
  );
});

test('buildLowStockReorderAlertInput builds single and multi-item urgent stock requests', () => {
  const single = buildLowStockReorderAlertInput({
    stationName: 'Station Cocody',
    items: [
      {
        id: 'inv_1',
        name: 'Shampoing Carrosserie 5L',
        quantity: 1,
        minThreshold: 3,
        unit: 'bidons',
        suggestedQty: 6,
        estimatedCost: 24000,
        supplierName: 'Chimie CI',
      },
    ],
  });
  assert.equal(single.category, 'stock');
  assert.equal(single.priority, 'urgent');
  assert.equal(single.subject, 'Réappro stock · Shampoing Carrosserie 5L');
  assert.deepEqual(single.contextRef, {
    type: 'inventory',
    id: 'inv_1',
    label: 'Shampoing Carrosserie 5L',
  });
  assert.equal(single.body.includes('Chimie CI'), true);

  const multi = buildLowStockReorderAlertInput({
    stationName: 'Station Cocody',
    items: [
      { id: 'inv_1', name: 'Shampoing', quantity: 0, minThreshold: 2, unit: 'bidons', suggestedQty: 4, estimatedCost: 16000 },
      { id: 'inv_2', name: 'Cire', quantity: 1, minThreshold: 2, unit: 'flacons', suggestedQty: 3, estimatedCost: 9000 },
    ],
  });
  assert.equal(multi.subject, 'Réappro stock · 2 produits critiques');
  assert.equal(multi.contextRef.id, undefined);
  assert.equal(multi.body.includes('Total estimé'), true);
});

test('buildAttendanceSummaryInput sets priority based on absences or late arrivals', () => {
  const allPresent = buildAttendanceSummaryInput({
    stationName: 'Station Yopougon',
    date: '2026-12-27',
    totalWashers: 2,
    presentNames: ['Ali', 'Bamba'],
    lateNames: [],
    absentNames: [],
    unrecordedNames: [],
  });
  assert.equal(allPresent.category, 'equipe');
  assert.equal(allPresent.priority, 'normal');
  assert.equal(allPresent.subject.includes('Équipe au complet'), true);

  const withAbsence = buildAttendanceSummaryInput({
    stationName: 'Station Yopougon',
    date: '2026-12-27',
    totalWashers: 3,
    presentNames: ['Ali'],
    lateNames: ['Koffi'],
    absentNames: ['Bamba'],
    unrecordedNames: [],
  });
  assert.equal(withAbsence.priority, 'urgent');
  assert.equal(withAbsence.subject.includes('1 absent'), true);
  assert.equal(withAbsence.body.includes('Bamba'), true);
  assert.equal(withAbsence.body.includes('Koffi'), true);
});

test('daysSinceIso and WhatsApp reminder builders generate accurate French follow-up copy', () => {
  const nowMs = Date.parse('2026-12-27T12:00:00.000Z');
  assert.equal(daysSinceIso('2026-12-01T12:00:00.000Z', nowMs), 26);
  assert.equal(daysSinceIso('2026-12-28', nowMs), 0);
  assert.equal(daysSinceIso(undefined, nowMs), 0);

  const station = {
    id: 'st_1',
    ownerId: 'usr_owner',
    name: 'LavePro Riviera',
    commune: 'Cocody',
    address: 'Riviera 2',
    city: 'Abidjan',
    phone: '+2250700000000',
    openingHours: '07:00 - 20:00',
    managerName: 'Ibrahim',
    managerPhone: '+2250700000001',
    commissionRate: 20,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const client = {
    id: 'cl_1',
    stationId: 'st_1',
    plateNumber: '4821 KY 01',
    name: 'Konan Serge',
    phone: '+2250700112233',
    washesCount: 10,
    freeWashThreshold: 10,
    freeWashesRedeemed: 0,
    totalSpent: 50000,
    lastVisit: '2026-11-30T10:00:00.000Z',
  };

  const rewardMsg = buildLoyaltyRewardMessage(client, station);
  assert.equal(rewardMsg.includes('4821 KY 01'), true);
  assert.equal(rewardMsg.includes('lavage gratuit'), true);

  const inactiveMsg = buildInactiveClientReminderMessage({ ...client, washesCount: 7 }, station, 27);
  assert.equal(inactiveMsg.includes('27 jours'), true);
  assert.equal(inactiveMsg.includes('3 lavages'), true);

  const fleetMsg = buildFleetOverdueReminderMessage(
    {
      id: 'fl_1',
      stationId: 'st_1',
      ownerId: 'usr_owner',
      name: 'Trans Abidjan',
      contactName: 'Mme Diallo',
      phone: '+2250700998877',
      plateNumbers: ['1111 AB 01'],
      monthlyAmount: 50000,
      billingDay: 1,
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'inv_1',
      stationId: 'st_1',
      fleetAccountId: 'fl_1',
      invoiceNumber: 'FL-2026-11',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      dueDate: '2026-12-05',
      amount: 50000,
      status: 'overdue',
      ticketIds: [],
      createdAt: '2026-12-01T00:00:00.000Z',
    },
    station,
    22
  );
  assert.equal(fleetMsg.includes('FL-2026-11'), true);
  assert.equal(fleetMsg.includes('22 jours'), true);
  assert.equal(fleetMsg.includes('Trans Abidjan'), true);
});


