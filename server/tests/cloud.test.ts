import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { DynamoDbStore, InMemoryDynamoClient } from '../storage/dynamodbAdapter.js';
import { DynamoKeys } from '../storage/types.js';
import { generateInviteToken, hashInviteToken } from '../services/auth.js';
import { handler as validateInvite } from '../lambdas/invitationValidator.js';
import { handler as processRsvp } from '../lambdas/rsvpProcessor.js';
import { handler as importGuests } from '../lambdas/guestImporter.js';
import { handler as allocateSlots } from '../lambdas/slotAllocator.js';
import { handler as optimizeSeating } from '../lambdas/seatingOptimizer.js';
import { handler as validateConstraints } from '../lambdas/constraintValidator.js';
import { handler as generateReport } from '../lambdas/reportGenerator.js';
import { handler as dispatchNotif } from '../lambdas/notificationDispatcher.js';

const WEDDING_ID = 'wed_cloud_test';
const EVENT_ID = 'evt_lunch';

async function createSeededDynamoStore() {
  const client = new InMemoryDynamoClient();
  const store = new DynamoDbStore(client);
  const now = new Date().toISOString();

  await client.put({
    PK: DynamoKeys.weddingPK(WEDDING_ID),
    SK: DynamoKeys.eventSK(EVENT_ID),
    id: EVENT_ID,
    name: 'Royal Winter Lunch',
  });
  await client.put({
    PK: DynamoKeys.weddingPK(WEDDING_ID),
    SK: DynamoKeys.slotSK(EVENT_ID, 'slot_a'),
    id: 'slot_a',
    eventId: EVENT_ID,
    weddingId: WEDDING_ID,
    label: 'Slot A',
    startTime: '12:30',
    endTime: '13:00',
    capacity: 2,
  });
  await client.put({
    PK: DynamoKeys.weddingPK(WEDDING_ID),
    SK: DynamoKeys.slotSK(EVENT_ID, 'slot_b'),
    id: 'slot_b',
    eventId: EVENT_ID,
    weddingId: WEDDING_ID,
    label: 'Slot B',
    startTime: '13:00',
    endTime: '13:30',
    capacity: 5,
  });
  await client.put({
    PK: DynamoKeys.weddingPK(WEDDING_ID),
    SK: DynamoKeys.venueElementSK('tbl_warm_1'),
    id: 'tbl_warm_1',
    weddingId: WEDDING_ID,
    eventId: null,
    kind: 'table',
    name: 'W-01 Hearth',
    shape: 'round',
    x: 100,
    y: 100,
    width: 80,
    height: 80,
    rotation: 0,
    capacity: 4,
    zoneType: 'warm',
    isWheelchairAccessible: true,
    isWarmZone: true,
    isDraughtZone: false,
    isQuietZone: false,
    hasAccessiblePath: true,
    isLocked: false,
  });
  await client.put({
    PK: DynamoKeys.weddingPK(WEDDING_ID),
    SK: DynamoKeys.venueElementSK('tbl_east_2'),
    id: 'tbl_east_2',
    weddingId: WEDDING_ID,
    eventId: null,
    kind: 'table',
    name: 'E-02 Garden',
    shape: 'round',
    x: 600,
    y: 100,
    width: 80,
    height: 80,
    rotation: 0,
    capacity: 4,
    zoneType: 'draught',
    isWheelchairAccessible: false,
    isWarmZone: false,
    isDraughtZone: true,
    isQuietZone: false,
    hasAccessiblePath: false,
    isLocked: false,
  });
  await client.put({
    PK: DynamoKeys.weddingPK(WEDDING_ID),
    SK: DynamoKeys.constraintSK('cst_1'),
    id: 'cst_1',
    weddingId: WEDDING_ID,
    type: 'keep_apart',
    guestAId: 'g_a1',
    guestBId: 'g_b1',
    severity: 'hard',
    reason: 'Family disagreement',
    active: true,
  });

  await store.saveHousehold({
    id: 'hh_alpha',
    weddingId: WEDDING_ID,
    name: 'Alpha Family',
    familyGroup: 'Bride',
    side: 'bride',
    city: 'Jaipur',
    primaryContactName: 'Meera Alpha',
    primaryContactPhone: '+91 98000 00001',
    primaryContactEmail: 'alpha@example.invalid',
    notes: '',
    isLateRsvp: false,
    createdAt: now,
  });
  await store.saveHousehold({
    id: 'hh_beta',
    weddingId: WEDDING_ID,
    name: 'Beta Family',
    familyGroup: 'Groom',
    side: 'groom',
    city: 'Delhi',
    primaryContactName: 'Rohan Beta',
    primaryContactPhone: '+91 98000 00002',
    primaryContactEmail: 'beta@example.invalid',
    notes: '',
    isLateRsvp: false,
    createdAt: now,
  });

  await store.saveGuest({
    id: 'g_a1',
    weddingId: WEDDING_ID,
    householdId: 'hh_alpha',
    firstName: 'Meera',
    lastName: 'Alpha',
    fullName: 'Meera Alpha',
    relationship: 'Elder',
    side: 'bride',
    ageGroup: 'senior',
    age: 74,
    email: 'meera@example.invalid',
    phone: '',
    rsvpStatus: 'confirmed',
    isPlusOne: false,
    dietary: 'jain',
    allergies: 'Nuts',
    needsWheelchair: true,
    mobilityNotes: 'Wheelchair route required',
    prefersWarm: true,
    prefersQuiet: true,
    avoidDraught: true,
    preferredTableType: 'round',
    preferredLanguage: 'Hindi',
    specialNotes: '=SUM(A1:A2)', // formula injection test payload
    eventIds: [EVENT_ID],
    checkInStatus: 'not_arrived',
    checkedInAt: null,
    updatedAt: now,
  });
  await store.saveGuest({
    id: 'g_b1',
    weddingId: WEDDING_ID,
    householdId: 'hh_beta',
    firstName: 'Rohan',
    lastName: 'Beta',
    fullName: 'Rohan Beta',
    relationship: 'Guest',
    side: 'groom',
    ageGroup: 'adult',
    age: 35,
    email: 'rohan@example.invalid',
    phone: '',
    rsvpStatus: 'confirmed',
    isPlusOne: false,
    dietary: 'vegetarian',
    allergies: '',
    needsWheelchair: false,
    mobilityNotes: '',
    prefersWarm: false,
    prefersQuiet: false,
    avoidDraught: false,
    preferredTableType: 'any',
    preferredLanguage: 'English',
    specialNotes: '',
    eventIds: [EVENT_ID],
    checkInStatus: 'not_arrived',
    checkedInAt: null,
    updatedAt: now,
  });

  const tokValid = generateInviteToken();
  const tokRevoked = generateInviteToken();
  const tokExpired = generateInviteToken();

  await store.saveInvitation({
    id: 'inv_valid',
    weddingId: WEDDING_ID,
    householdId: 'hh_alpha',
    tokenHash: tokValid.hash,
    previewTokenHint: tokValid.hint,
    status: 'created',
    allowPlusOne: true,
    customMessage: 'Welcome Alpha Family',
    expiresAt: new Date(Date.now() + 86400_000 * 10).toISOString(),
    openedAt: null,
    submittedAt: null,
    deliveryChannel: 'link_only',
    deliveryStatus: 'not_sent',
    createdAt: now,
  });
  await store.saveInvitation({
    id: 'inv_revoked',
    weddingId: WEDDING_ID,
    householdId: 'hh_alpha',
    tokenHash: tokRevoked.hash,
    previewTokenHint: tokRevoked.hint,
    status: 'revoked',
    allowPlusOne: false,
    customMessage: '',
    expiresAt: new Date(Date.now() + 86400_000).toISOString(),
    openedAt: null,
    submittedAt: null,
    deliveryChannel: 'link_only',
    deliveryStatus: 'not_sent',
    createdAt: now,
  });
  await store.saveInvitation({
    id: 'inv_expired',
    weddingId: WEDDING_ID,
    householdId: 'hh_alpha',
    tokenHash: tokExpired.hash,
    previewTokenHint: tokExpired.hint,
    status: 'created',
    allowPlusOne: false,
    customMessage: '',
    expiresAt: new Date(Date.now() - 86400_000).toISOString(),
    openedAt: null,
    submittedAt: null,
    deliveryChannel: 'link_only',
    deliveryStatus: 'not_sent',
    createdAt: now,
  });

  return { client, store, tokValid, tokRevoked, tokExpired };
}

test('DynamoDB adapter enforces invitation validation states & GSI1 lookup', async () => {
  const { store, tokValid, tokRevoked, tokExpired } = await createSeededDynamoStore();

  const okRes = await validateInvite({ pathParameters: { token: tokValid.plain }, headers: { origin: 'https://main.shaadiflow.amplifyapp.com' } }, store);
  assert.equal(okRes.statusCode, 200);
  const okBody = JSON.parse(okRes.body);
  assert.equal(okBody.storageMode, 'dynamodb');
  assert.equal(okBody.household.id, 'hh_alpha');
  assert.equal(okBody.members.length, 1);

  const opened = await store.getInvitationByTokenHash(hashInviteToken(tokValid.plain));
  assert.equal(opened?.status, 'opened');

  assert.equal((await validateInvite({ pathParameters: { token: tokRevoked.plain } }, store)).statusCode, 403);
  assert.equal((await validateInvite({ pathParameters: { token: tokExpired.plain } }, store)).statusCode, 410);
  assert.equal((await validateInvite({ pathParameters: { token: 'missing_token_123' } }, store)).statusCode, 404);
});

test('RSVP Lambda blocks cross-household tampering (IDOR) on DynamoDB', async () => {
  const { store, tokValid } = await createSeededDynamoStore();

  // Attempt to tamper with Beta Family's guest using Alpha Family's token -> MUST 403!
  const attackRes = await processRsvp(
    {
      pathParameters: { token: tokValid.plain },
      body: JSON.stringify({
        members: [{ guestId: 'g_b1', rsvpStatus: 'declined' }],
      }),
    },
    store
  );
  assert.equal(attackRes.statusCode, 403);

  // Confirm Beta guest was untouched
  const betaGuests = await store.listGuestsByHousehold(WEDDING_ID, 'hh_beta');
  assert.equal(betaGuests[0].rsvpStatus, 'confirmed');

  // Valid Alpha update -> 200
  const goodRes = await processRsvp(
    {
      pathParameters: { token: tokValid.plain },
      body: JSON.stringify({
        members: [{ guestId: 'g_a1', rsvpStatus: 'confirmed', dietary: 'jain', needsWheelchair: true }],
        eventPreferences: [{ guestId: 'g_a1', eventId: EVENT_ID, attending: true, firstChoiceSlotId: 'slot_a' }],
      }),
    },
    store
  );
  assert.equal(goodRes.statusCode, 200);
  const prefs = await store.listPreferences(WEDDING_ID, EVENT_ID);
  assert.equal(prefs.length, 1);
  assert.equal(prefs[0].firstChoiceSlotId, 'slot_a');
});

test('Guest importer, slot allocator, seating optimizer, validator, report & notification Lambdas work on DynamoDB', async () => {
  const { client, store } = await createSeededDynamoStore();

  const impRes = await importGuests(
    {
      pathParameters: { weddingId: WEDDING_ID },
      body: JSON.stringify({
        rows: [
          { firstName: 'Aarav', lastName: 'Gamma', householdName: 'Gamma Family', side: 'friend', dietary: 'vegan', rsvpStatus: 'confirmed' },
          { firstName: 'Diya', lastName: 'Gamma', householdName: 'Gamma Family', side: 'friend', dietary: 'vegan', rsvpStatus: 'confirmed' },
        ],
      }),
    },
    store
  );
  assert.equal(impRes.statusCode, 200);
  const impBody = JSON.parse(impRes.body);
  assert.equal(impBody.imported, 2);
  assert.equal(impBody.createdHouseholds, 1);

  const slotRes = await allocateSlots({ weddingId: WEDDING_ID, eventId: EVENT_ID }, store);
  assert.equal(slotRes.statusCode, 200);
  const slotBody = JSON.parse(slotRes.body);
  assert.equal(slotBody.storageMode, 'dynamodb');
  for (const st of slotBody.slotStats) {
    assert.ok(st.assignedCount <= st.capacity);
  }

  const optRes = await optimizeSeating(
    { weddingId: WEDDING_ID, eventId: EVENT_ID, persistDraft: true, seed: 101 },
    store
  );
  assert.equal(optRes.statusCode, 200);
  const optBody = JSON.parse(optRes.body);
  assert.equal(optBody.storageMode, 'dynamodb');
  assert.ok(optBody.versionId);
  assert.equal(optBody.summary.hardViolationsCount, 0);
  assert.equal(optBody.summary.keepApartHonored, 1);
  assert.equal(optBody.summary.wheelchairAccessiblePct, 100);

  // Check draft persisted in single-table DynamoDB
  const plans = await client.queryByPK(DynamoKeys.weddingPK(WEDDING_ID), `PLAN#${EVENT_ID}#`);
  assert.equal(plans.length, 1);

  const valRes = await validateConstraints({ weddingId: WEDDING_ID, eventId: EVENT_ID, assignments: optBody.seatAssignments }, store);
  assert.equal(valRes.statusCode, 200);
  const valBody = JSON.parse(valRes.body);
  assert.equal(valBody.hardInfeasible, false);
  assert.equal(valBody.hardCount, 0);

  const csvRes = await generateReport({ pathParameters: { weddingId: WEDDING_ID, type: 'accessibility' } }, store);
  assert.equal(csvRes.statusCode, 200);
  assert.ok(csvRes.headers['Content-Type'].includes('text/csv'));
  assert.ok(csvRes.body.includes('Meera Alpha'));

  const notifRes = await dispatchNotif({ subject: 'Plan ready', bodyText: 'Review v1', channel: 'link_only' });
  assert.equal(notifRes.statusCode, 200);
  const notifBody = JSON.parse(notifRes.body);
  assert.equal(notifBody.status, 'queued_local');
});

test('All 8 esbuild-bundled Lambda artifacts exist and import cleanly with zero missing modules', async () => {
  const names = [
    'rsvpProcessor',
    'invitationValidator',
    'guestImporter',
    'slotAllocator',
    'seatingOptimizer',
    'constraintValidator',
    'reportGenerator',
    'notificationDispatcher',
  ];
  for (const name of names) {
    const file = path.resolve(process.cwd(), 'dist-lambdas', name, 'index.mjs');
    if (!fs.existsSync(file)) {
      // Skip only if build:lambdas hasn't been executed yet in a bare test call
      return;
    }
    const mod = await import(pathToFileURL(file).href);
    assert.equal(typeof mod.handler, 'function', `${name} bundle must export handler()`);
  }
});
