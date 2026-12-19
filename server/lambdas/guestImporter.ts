import crypto from 'node:crypto';
import { getDb } from '../db/database.js';

export interface GuestImportRow {
  firstName: string;
  lastName: string;
  householdName: string;
  side?: string;
  ageGroup?: string;
  dietary?: string;
  rsvpStatus?: string;
  needsWheelchair?: boolean;
  prefersWarm?: boolean;
  email?: string;
  phone?: string;
}

export async function handler(event: { weddingId: string; rows: GuestImportRow[] }) {
  const db = getDb();
  const now = new Date().toISOString();
  const eventIds = (db.prepare('SELECT id FROM events WHERE wedding_id = ?').all(event.weddingId) as Array<{ id: string }>).map((r) => r.id);
  const hhCache = new Map<string, string>();
  const existing = db.prepare('SELECT id, name FROM households WHERE wedding_id = ?').all(event.weddingId) as Array<{ id: string; name: string }>;
  for (const h of existing) hhCache.set(h.name.toLowerCase(), h.id);

  let imported = 0;
  for (const row of event.rows) {
    if (!row.firstName?.trim()) continue;
    const hhKey = (row.householdName || `${row.lastName || row.firstName} Family`).trim();
    let hhId = hhCache.get(hhKey.toLowerCase());
    if (!hhId) {
      hhId = `hh_${crypto.randomUUID().slice(0, 10)}`;
      db.prepare(`
        INSERT INTO households (id, wedding_id, name, family_group, side, city, primary_contact_name, primary_contact_phone, primary_contact_email, notes, is_late_rsvp, created_at)
        VALUES (?, ?, ?, ?, ?, 'Imported', ?, ?, ?, 'Imported via CSV', 0, ?)
      `).run(hhId, event.weddingId, hhKey, row.side || 'friend', row.side || 'friend', `${row.firstName} ${row.lastName}`, row.phone || '', row.email || '', now);
      hhCache.set(hhKey.toLowerCase(), hhId);
    }
    const gId = `g_${crypto.randomUUID().slice(0, 10)}`;
    const fullName = `${row.firstName.trim()} ${row.lastName?.trim() || ''}`.trim();
    db.prepare(`
      INSERT INTO guests (
        id, wedding_id, household_id, first_name, last_name, full_name, relationship, side,
        age_group, age, email, phone, rsvp_status, is_plus_one, dietary, allergies,
        needs_wheelchair, mobility_notes, prefers_warm, prefers_quiet, avoid_draught,
        preferred_table_type, preferred_language, special_notes, event_ids_json,
        check_in_status, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'Guest', ?, ?, ?, ?, ?, ?, 0, ?, '', ?, '', ?, 0, ?, 'any', 'English', '', ?, 'not_arrived', ?)
    `).run(
      gId,
      event.weddingId,
      hhId,
      row.firstName.trim(),
      row.lastName?.trim() || '',
      fullName,
      row.side || 'friend',
      row.ageGroup || 'adult',
      row.ageGroup === 'senior' ? 69 : row.ageGroup === 'child' ? 9 : 34,
      row.email || '',
      row.phone || '',
      row.rsvpStatus || 'pending',
      row.dietary || 'vegetarian',
      row.needsWheelchair ? 1 : 0,
      row.prefersWarm ? 1 : 0,
      row.ageGroup === 'senior' ? 1 : 0,
      JSON.stringify(eventIds),
      now
    );
    imported++;
  }
  return { statusCode: 200, body: JSON.stringify({ imported }) };
}
