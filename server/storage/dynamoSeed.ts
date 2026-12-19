import { initDatabase } from '../db/database.js';
import { DEMO_EVENTS, DEMO_WEDDING_ID, seedDemoDatabase } from '../db/seed.js';
import { SqliteStore } from '../storage/sqliteAdapter.js';
import type { ShaadiFlowStore } from '../storage/types.js';

export interface SeedStoreResult {
  seeded: boolean;
  guestCount: number;
  households: number;
  tables: number;
  weddingId: string;
}

/**
 * Idempotent 400-guest demo bootstrapper for Amazon DynamoDB (or any `ShaadiFlowStore`).
 * Generates the exact canonical Sharma & Kapoor Winter Wedding dataset (with Approved v1
 * baseline and 6 locked VIP seats) using the existing deterministic SQLite seed in memory,
 * then writes all entities cleanly through `ShaadiFlowStore`.
 *
 * Safe to invoke multiple times: returns `{ seeded: false }` if already populated unless `force: true`.
 */
export async function seedStoreFromDemo(
  target: ShaadiFlowStore,
  options: { force?: boolean } = {}
): Promise<SeedStoreResult> {
  const existingWedding = await target.getWedding(DEMO_WEDDING_ID);
  if (existingWedding && !options.force) {
    const existingGuests = await target.listGuests(DEMO_WEDDING_ID);
    const existingHh = await target.listHouseholds(DEMO_WEDDING_ID);
    const existingEl = await target.listVenueElements(DEMO_WEDDING_ID);
    return {
      seeded: false,
      guestCount: existingGuests.length,
      households: existingHh.length,
      tables: existingEl.filter((e) => e.kind === 'table').length,
      weddingId: DEMO_WEDDING_ID,
    };
  }

  // Generate canonical deterministic 400-guest dataset in-memory
  const { db } = initDatabase(':memory:');
  seedDemoDatabase(db, true);
  const src = new SqliteStore(db);

  const wedding = await src.getWedding(DEMO_WEDDING_ID);
  if (!wedding) throw new Error('Failed to build canonical demo wedding in memory.');
  await target.saveWedding(wedding);

  const [events, slots, elements, constraints, households, guests, prefs, invitations, versions, notifs, audits] =
    await Promise.all([
      src.listEvents(DEMO_WEDDING_ID),
      src.listSlots(DEMO_WEDDING_ID),
      src.listVenueElements(DEMO_WEDDING_ID),
      src.listConstraints(DEMO_WEDDING_ID),
      src.listHouseholds(DEMO_WEDDING_ID),
      src.listGuests(DEMO_WEDDING_ID),
      src.listPreferences(DEMO_WEDDING_ID),
      src.listInvitations(DEMO_WEDDING_ID),
      src.listPlanVersions(DEMO_WEDDING_ID, DEMO_EVENTS.lunch),
      src.listNotifications(DEMO_WEDDING_ID),
      src.listAuditLogs(DEMO_WEDDING_ID),
    ]);

  for (const e of events) await target.saveEvent(e);
  for (const s of slots) await target.saveSlot(s);
  await target.replaceVenueElements(DEMO_WEDDING_ID, elements);
  for (const c of constraints) await target.saveConstraint(c);
  for (const h of households) await target.saveHousehold({ ...h, isLateRsvp: Boolean(h.isLateRsvp) });
  for (const g of guests) await target.saveGuest(g);
  for (const p of prefs) await target.upsertEventPreference(p);
  for (const inv of invitations) await target.saveInvitation(inv);

  for (const v of versions) {
    const [seats, slotAssigns] = await Promise.all([
      src.listSeatAssignments(DEMO_WEDDING_ID, v.id),
      src.listSlotAssignments(DEMO_WEDDING_ID, v.id),
    ]);
    await target.savePlanVersion(v, seats, slotAssigns);
  }

  for (const n of notifs) await target.saveNotification(n);
  for (const a of audits) await target.saveAuditLog(a);

  return {
    seeded: true,
    guestCount: guests.length,
    households: households.length,
    tables: elements.filter((e) => e.kind === 'table').length,
    weddingId: DEMO_WEDDING_ID,
  };
}
