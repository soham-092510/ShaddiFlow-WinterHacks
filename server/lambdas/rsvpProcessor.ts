import crypto from 'node:crypto';
import { getDb } from '../db/database.js';
import { hashInviteToken } from '../services/auth.js';

export interface RsvpSubmissionInput {
  token: string;
  members: Array<{
    guestId: string;
    rsvpStatus: 'confirmed' | 'declined' | 'late_confirmed';
    dietary?: string;
    allergies?: string;
    needsWheelchair?: boolean;
    prefersWarm?: boolean;
    prefersQuiet?: boolean;
    avoidDraught?: boolean;
    specialNotes?: string;
    eventIds?: string[];
  }>;
  eventPreferences?: Array<{
    guestId: string;
    eventId: string;
    attending: boolean;
    firstChoiceSlotId?: string | null;
    secondChoiceSlotId?: string | null;
    thirdChoiceSlotId?: string | null;
    flexibleTiming?: boolean;
    arrivalWindow?: string;
    departureWindow?: string;
    notes?: string;
  }>;
}

export async function handler(input: RsvpSubmissionInput) {
  const db = getDb();
  const inv = db.prepare('SELECT * FROM invitations WHERE token_hash = ?').get(hashInviteToken(input.token)) as Record<string, unknown> | undefined;
  if (!inv || inv.status === 'revoked') {
    return { statusCode: 403, body: JSON.stringify({ error: 'Invalid or revoked invitation link' }) };
  }
  const now = new Date().toISOString();
  const householdId = String(inv.household_id);
  const weddingId = String(inv.wedding_id);

  // Scope enforcement: only update guests belonging to THIS household
  const allowedIds = new Set(
    (db.prepare('SELECT id FROM guests WHERE household_id = ?').all(householdId) as Array<{ id: string }>).map((r) => r.id)
  );

  for (const m of input.members) {
    if (!allowedIds.has(m.guestId)) continue;
    db.prepare(`
      UPDATE guests SET
        rsvp_status = ?,
        dietary = COALESCE(?, dietary),
        allergies = COALESCE(?, allergies),
        needs_wheelchair = COALESCE(?, needs_wheelchair),
        prefers_warm = COALESCE(?, prefers_warm),
        prefers_quiet = COALESCE(?, prefers_quiet),
        avoid_draught = COALESCE(?, avoid_draught),
        special_notes = COALESCE(?, special_notes),
        event_ids_json = COALESCE(?, event_ids_json),
        updated_at = ?
      WHERE id = ? AND household_id = ?
    `).run(
      m.rsvpStatus,
      m.dietary ?? null,
      m.allergies ?? null,
      typeof m.needsWheelchair === 'boolean' ? (m.needsWheelchair ? 1 : 0) : null,
      typeof m.prefersWarm === 'boolean' ? (m.prefersWarm ? 1 : 0) : null,
      typeof m.prefersQuiet === 'boolean' ? (m.prefersQuiet ? 1 : 0) : null,
      typeof m.avoidDraught === 'boolean' ? (m.avoidDraught ? 1 : 0) : null,
      m.specialNotes ?? null,
      m.eventIds ? JSON.stringify(m.eventIds) : null,
      now,
      m.guestId,
      householdId
    );
  }

  for (const pref of input.eventPreferences ?? []) {
    if (!allowedIds.has(pref.guestId)) continue;
    db.prepare(`
      INSERT INTO guest_event_preferences (
        id, wedding_id, guest_id, household_id, event_id, attending,
        first_choice_slot_id, second_choice_slot_id, third_choice_slot_id,
        flexible_timing, arrival_window, departure_window, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(guest_id, event_id) DO UPDATE SET
        attending = excluded.attending,
        first_choice_slot_id = excluded.first_choice_slot_id,
        second_choice_slot_id = excluded.second_choice_slot_id,
        third_choice_slot_id = excluded.third_choice_slot_id,
        flexible_timing = excluded.flexible_timing,
        arrival_window = excluded.arrival_window,
        departure_window = excluded.departure_window,
        notes = excluded.notes
    `).run(
      `pref_${crypto.randomUUID().slice(0, 10)}`,
      weddingId,
      pref.guestId,
      householdId,
      pref.eventId,
      pref.attending ? 1 : 0,
      pref.firstChoiceSlotId ?? null,
      pref.secondChoiceSlotId ?? null,
      pref.thirdChoiceSlotId ?? null,
      pref.flexibleTiming ? 1 : 0,
      pref.arrivalWindow ?? '',
      pref.departureWindow ?? '',
      pref.notes ?? ''
    );
  }

  db.prepare(`UPDATE invitations SET status = 'submitted', submitted_at = ? WHERE id = ?`).run(now, String(inv.id));
  db.prepare(`INSERT INTO rsvp_submissions (id, wedding_id, household_id, invitation_id, is_late, payload_json, submitted_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
    `rsvp_${crypto.randomUUID().slice(0, 10)}`,
    weddingId,
    householdId,
    String(inv.id),
    0,
    JSON.stringify(input),
    now
  );

  return { statusCode: 200, body: JSON.stringify({ success: true, householdId, submittedAt: now }) };
}
