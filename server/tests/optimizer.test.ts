import assert from 'node:assert/strict';
import test from 'node:test';
import { initDatabase } from '../db/database.js';
import { DEMO_EVENTS, DEMO_WEDDING_ID, seedDemoDatabase } from '../db/seed.js';
import { executeOptimizationPipeline, mapConstraintRow, mapElementRow, mapGuestRow, mapHouseholdRow, mapPrefRow, mapSlotRow } from '../lambdas/pipeline.js';
import { runSeatingOptimization } from '../../shared/optimizer/seatingOptimizer.js';
import { optimizeEventSlots } from '../../shared/optimizer/slotOptimizer.js';

test('400-guest winter wedding seed creates exact counts and valid baseline', () => {
  const { db } = initDatabase(':memory:');
  const seed = seedDemoDatabase(db, true);
  assert.equal(seed.guestCount, 400);

  const confirmed = db.prepare(`SELECT COUNT(*) AS cnt FROM guests WHERE wedding_id = ? AND rsvp_status = 'confirmed'`).get(DEMO_WEDDING_ID) as { cnt: number };
  assert.equal(Number(confirmed.cnt), 380);

  const ver = db.prepare(`SELECT * FROM plan_versions WHERE wedding_id = ? AND status = 'approved'`).get(DEMO_WEDDING_ID) as Record<string, unknown>;
  assert.ok(ver, 'Approved baseline version must exist');
  const summary = JSON.parse(String(ver.summary_json));
  assert.equal(summary.assignedSeats, 380, 'All 380 confirmed guests must be seated');
  assert.equal(summary.hardViolationsCount, 0, 'Baseline must have zero hard constraint violations');
  assert.equal(summary.wheelchairAccessiblePct, 100, 'All wheelchair users must have barrier-free accessible seats');
  assert.equal(summary.keepApartHonored, summary.totalKeepApart, 'All keep-apart conflict pairs must be honored');
});

test('Optimizer is 100% deterministic for identical seed and inputs', () => {
  const { db } = initDatabase(':memory:');
  seedDemoDatabase(db, true);

  const guests = (db.prepare('SELECT * FROM guests WHERE wedding_id = ?').all(DEMO_WEDDING_ID) as Array<Record<string, unknown>>).map(mapGuestRow);
  const households = (db.prepare('SELECT * FROM households WHERE wedding_id = ?').all(DEMO_WEDDING_ID) as Array<Record<string, unknown>>).map(mapHouseholdRow);
  const elements = (db.prepare('SELECT * FROM venue_elements WHERE wedding_id = ?').all(DEMO_WEDDING_ID) as Array<Record<string, unknown>>).map(mapElementRow);
  const constraints = (db.prepare('SELECT * FROM seating_constraints WHERE wedding_id = ?').all(DEMO_WEDDING_ID) as Array<Record<string, unknown>>).map(mapConstraintRow);

  const run1 = runSeatingOptimization({ eventId: DEMO_EVENTS.lunch, guests, households, elements, constraints, seed: 4242 });
  const run2 = runSeatingOptimization({ eventId: DEMO_EVENTS.lunch, guests, households, elements, constraints, seed: 4242 });

  assert.equal(run1.summary.score, run2.summary.score);
  assert.deepEqual(
    run1.seatAssignments.map((a) => `${a.guestId}:${a.tableId}`),
    run2.seatAssignments.map((a) => `${a.guestId}:${a.tableId}`)
  );
});

test('Multi-event slot optimizer strictly respects capacities and explains fallbacks', () => {
  const { db } = initDatabase(':memory:');
  seedDemoDatabase(db, true);

  const guests = (db.prepare('SELECT * FROM guests WHERE wedding_id = ?').all(DEMO_WEDDING_ID) as Array<Record<string, unknown>>).map(mapGuestRow);
  const households = (db.prepare('SELECT * FROM households WHERE wedding_id = ?').all(DEMO_WEDDING_ID) as Array<Record<string, unknown>>).map(mapHouseholdRow);
  const slots = (db.prepare('SELECT * FROM event_slots WHERE event_id = ?').all(DEMO_EVENTS.lunch) as Array<Record<string, unknown>>).map(mapSlotRow);
  const preferences = (db.prepare('SELECT * FROM guest_event_preferences WHERE event_id = ?').all(DEMO_EVENTS.lunch) as Array<Record<string, unknown>>).map(mapPrefRow);

  const out = optimizeEventSlots({ eventId: DEMO_EVENTS.lunch, guests, households, slots, preferences });
  for (const stat of out.slotStats) {
    assert.ok(stat.assignedCount <= stat.capacity, `Slot ${stat.label} overbooked (${stat.assignedCount}/${stat.capacity})`);
  }
  assert.equal(out.violations.filter((v) => v.severity === 'hard').length, 0);
});

test('Late RSVP minimal-disruption pipeline preserves locked assignments and leaves approved plan intact', () => {
  const { db } = initDatabase(':memory:');
  seedDemoDatabase(db, true);

  const baseline = db.prepare(`SELECT id FROM plan_versions WHERE status = 'approved'`).get() as { id: string };
  const lockedBefore = db.prepare(`SELECT guest_id, table_id FROM seat_assignments WHERE version_id = ? AND is_locked = 1`).all(baseline.id) as Array<{ guest_id: string; table_id: string }>;
  assert.ok(lockedBefore.length >= 4);

  // Inject late family of 4
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO households (id, wedding_id, name, family_group, side, city, primary_contact_name, primary_contact_phone, primary_contact_email, notes, is_late_rsvp, created_at) VALUES ('hh_t_late', ?, 'Test Late', 'VIP', 'groom', 'Delhi', 'Test', '000', 't@example.invalid', '', 1, ?)`).run(DEMO_WEDDING_ID, now);
  for (let i = 1; i <= 4; i++) {
    db.prepare(`INSERT INTO guests (id, wedding_id, household_id, first_name, last_name, full_name, relationship, side, age_group, age, email, phone, rsvp_status, is_plus_one, dietary, allergies, needs_wheelchair, mobility_notes, prefers_warm, prefers_quiet, avoid_draught, preferred_table_type, preferred_language, special_notes, event_ids_json, check_in_status, updated_at) VALUES (?, ?, 'hh_t_late', ?, 'Late', ?, 'Member', 'groom', ?, ?, '', '', 'late_confirmed', 0, 'jain', '', ?, '', 1, 0, 1, 'round', 'Hindi', '', ?, 'not_arrived', ?)`).run(
      `g_t_late_${i}`,
      DEMO_WEDDING_ID,
      `Member${i}`,
      `Member${i} Late`,
      i === 1 ? 'senior' : 'adult',
      i === 1 ? 77 : 40,
      i === 1 ? 1 : 0,
      JSON.stringify([DEMO_EVENTS.lunch]),
      now
    );
  }

  const pipe = executeOptimizationPipeline({
    db,
    weddingId: DEMO_WEDDING_ID,
    eventId: DEMO_EVENTS.lunch,
    triggerType: 'late_rsvp',
    actorName: 'Test Runner',
    preservePreviousMode: true,
    autoApprove: false,
  });

  assert.equal(pipe.status, 'succeeded');
  assert.equal(pipe.steps.length, 10, 'All 10 Step Functions states must execute');
  assert.equal(pipe.result.summary.hardViolationsCount, 0, 'Zero hard violations after late RSVP repair');
  assert.equal(pipe.result.summary.assignedSeats, 384, 'All 384 confirmed guests including late 4 must be seated');

  // Verify ALL locked seats stayed on the exact same table!
  for (const lk of lockedBefore) {
    const after = pipe.result.seatAssignments.find((a) => a.guestId === lk.guest_id);
    assert.ok(after, `Locked guest ${lk.guest_id} missing`);
    assert.equal(after!.tableId, lk.table_id, `Locked guest ${lk.guest_id} moved unexpectedly!`);
  }

  // Verify original approved baseline stayed 'approved' (never silently replaced!)
  const stillApproved = db.prepare(`SELECT status FROM plan_versions WHERE id = ?`).get(baseline.id) as { status: string };
  assert.equal(stillApproved.status, 'approved');
});
