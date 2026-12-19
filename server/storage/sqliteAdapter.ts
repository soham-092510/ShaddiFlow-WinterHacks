import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  EventSlot,
  Guest,
  GuestEventPreference,
  Household,
  SeatAssignment,
  SeatingConstraint,
  SlotAssignment,
  VenueElement,
  WeddingEvent,
} from '../../shared/types.js';
import { safeJsonParse } from '../db/database.js';
import type {
  AuditLogRecord,
  ExportRecord,
  GuestPatch,
  InvitationRecord,
  NewHouseholdInput,
  NotificationRecord,
  RsvpSubmissionRecord,
  ShaadiFlowStore,
  StoredPlanVersion,
  UpsertPreferenceInput,
  WeddingRecord,
} from './types.js';

const mapWedding = (r: Record<string, unknown>): WeddingRecord => ({
  id: String(r.id),
  name: String(r.name),
  coupleNames: String(r.couple_names),
  date: String(r.date),
  venueName: String(r.venue_name),
  venueCity: String(r.venue_city),
  dressCode: String(r.dress_code ?? ''),
  ownerId: String(r.owner_id),
  notes: String(r.notes ?? ''),
  createdAt: String(r.created_at),
});

const mapInv = (r: Record<string, unknown>): InvitationRecord => ({
  id: String(r.id),
  weddingId: String(r.wedding_id),
  householdId: String(r.household_id),
  tokenHash: String(r.token_hash),
  previewTokenHint: String(r.preview_token_hint),
  status: r.status as InvitationRecord['status'],
  allowPlusOne: Boolean(r.allow_plus_one),
  customMessage: String(r.custom_message ?? ''),
  expiresAt: String(r.expires_at),
  openedAt: r.opened_at ? String(r.opened_at) : null,
  submittedAt: r.submitted_at ? String(r.submitted_at) : null,
  deliveryChannel: String(r.delivery_channel ?? 'link_only'),
  deliveryStatus: String(r.delivery_status ?? 'not_sent'),
  createdAt: String(r.created_at),
});

const mapHousehold = (r: Record<string, unknown>): Household => ({
  id: String(r.id),
  weddingId: String(r.wedding_id),
  name: String(r.name),
  familyGroup: String(r.family_group),
  side: r.side as Household['side'],
  city: String(r.city),
  primaryContactName: String(r.primary_contact_name),
  primaryContactPhone: String(r.primary_contact_phone),
  primaryContactEmail: String(r.primary_contact_email),
  notes: String(r.notes ?? ''),
  isLateRsvp: Boolean(r.is_late_rsvp),
  createdAt: String(r.created_at),
});

const mapGuest = (r: Record<string, unknown>): Guest => ({
  id: String(r.id),
  weddingId: String(r.wedding_id),
  householdId: String(r.household_id),
  firstName: String(r.first_name),
  lastName: String(r.last_name),
  fullName: String(r.full_name),
  relationship: String(r.relationship),
  side: r.side as Guest['side'],
  ageGroup: r.age_group as Guest['ageGroup'],
  age: Number(r.age ?? 30),
  email: String(r.email ?? ''),
  phone: String(r.phone ?? ''),
  rsvpStatus: r.rsvp_status as Guest['rsvpStatus'],
  isPlusOne: Boolean(r.is_plus_one),
  dietary: r.dietary as Guest['dietary'],
  allergies: String(r.allergies ?? ''),
  needsWheelchair: Boolean(r.needs_wheelchair),
  mobilityNotes: String(r.mobility_notes ?? ''),
  prefersWarm: Boolean(r.prefers_warm),
  prefersQuiet: Boolean(r.prefers_quiet),
  avoidDraught: Boolean(r.avoid_draught),
  preferredTableType: (r.preferred_table_type as Guest['preferredTableType']) || 'any',
  preferredLanguage: String(r.preferred_language ?? 'English'),
  specialNotes: String(r.special_notes ?? ''),
  eventIds: safeJsonParse<string[]>(r.event_ids_json as string, []),
  checkInStatus: r.check_in_status as Guest['checkInStatus'],
  checkedInAt: (r.checked_in_at as string) || null,
  updatedAt: String(r.updated_at),
});

const mapEvent = (r: Record<string, unknown>): WeddingEvent => ({
  id: String(r.id),
  weddingId: String(r.wedding_id),
  name: String(r.name),
  slug: String(r.slug),
  description: String(r.description ?? ''),
  date: String(r.date),
  startTime: String(r.start_time),
  endTime: String(r.end_time),
  venueArea: String(r.venue_area),
  hasSlots: Boolean(r.has_slots),
  sortOrder: Number(r.sort_order ?? 0),
});

const mapSlot = (r: Record<string, unknown>): EventSlot => ({
  id: String(r.id),
  eventId: String(r.event_id),
  weddingId: String(r.wedding_id),
  label: String(r.label),
  startTime: String(r.start_time),
  endTime: String(r.end_time),
  capacity: Number(r.capacity),
  isLocked: Boolean(r.is_locked),
});

const mapPref = (r: Record<string, unknown>): GuestEventPreference => ({
  id: String(r.id),
  weddingId: String(r.wedding_id),
  guestId: String(r.guest_id),
  householdId: String(r.household_id),
  eventId: String(r.event_id),
  attending: Boolean(r.attending),
  firstChoiceSlotId: (r.first_choice_slot_id as string) || null,
  secondChoiceSlotId: (r.second_choice_slot_id as string) || null,
  thirdChoiceSlotId: (r.third_choice_slot_id as string) || null,
  flexibleTiming: Boolean(r.flexible_timing),
  arrivalWindow: String(r.arrival_window ?? ''),
  departureWindow: String(r.departure_window ?? ''),
  notes: String(r.notes ?? ''),
});

const mapVenueEl = (r: Record<string, unknown>): VenueElement => ({
  id: String(r.id),
  weddingId: String(r.wedding_id),
  eventId: (r.event_id as string) || null,
  kind: r.kind as VenueElement['kind'],
  name: String(r.name),
  shape: r.shape as VenueElement['shape'],
  x: Number(r.x),
  y: Number(r.y),
  width: Number(r.width),
  height: Number(r.height),
  rotation: Number(r.rotation ?? 0),
  capacity: Number(r.capacity ?? 0),
  zoneType: r.zone_type as VenueElement['zoneType'],
  isWheelchairAccessible: Boolean(r.is_wheelchair_accessible),
  isWarmZone: Boolean(r.is_warm_zone),
  isDraughtZone: Boolean(r.is_draught_zone),
  isQuietZone: Boolean(r.is_quiet_zone),
  hasAccessiblePath: Boolean(r.has_accessible_path),
  isLocked: Boolean(r.is_locked),
  colorTag: (r.color_tag as string) || undefined,
});

const mapConstraint = (r: Record<string, unknown>): SeatingConstraint => ({
  id: String(r.id),
  weddingId: String(r.wedding_id),
  type: r.type as SeatingConstraint['type'],
  guestAId: String(r.guest_a_id),
  guestBId: (r.guest_b_id as string) || null,
  targetTableId: (r.target_table_id as string) || null,
  severity: r.severity as SeatingConstraint['severity'],
  reason: String(r.reason),
  active: Boolean(r.active),
});

export class SqliteStore implements ShaadiFlowStore {
  readonly mode = 'sqlite' as const;
  constructor(private readonly db: DatabaseSync) {}

  async getWedding(weddingId: string): Promise<WeddingRecord | null> {
    const r = this.db.prepare('SELECT * FROM weddings WHERE id = ?').get(weddingId) as Record<string, unknown> | undefined;
    return r ? mapWedding(r) : null;
  }

  async saveWedding(w: WeddingRecord): Promise<void> {
    this.db.prepare(`
      INSERT OR REPLACE INTO weddings (id, name, couple_names, date, venue_name, venue_city, dress_code, owner_id, notes, settings_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?)
    `).run(w.id, w.name, w.coupleNames, w.date, w.venueName, w.venueCity, w.dressCode, w.ownerId, w.notes, w.createdAt);
  }

  async getInvitationByTokenHash(tokenHash: string): Promise<InvitationRecord | null> {
    const row = this.db.prepare('SELECT * FROM invitations WHERE token_hash = ?').get(tokenHash) as Record<string, unknown> | undefined;
    return row ? mapInv(row) : null;
  }

  async listInvitations(weddingId: string): Promise<InvitationRecord[]> {
    return (this.db.prepare('SELECT * FROM invitations WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapInv);
  }

  async markInvitationOpened(invitationId: string, _weddingId: string, openedAt: string): Promise<void> {
    this.db.prepare(`UPDATE invitations SET status = 'opened', opened_at = COALESCE(opened_at, ?) WHERE id = ?`).run(openedAt, invitationId);
  }

  async markInvitationSubmitted(invitationId: string, _weddingId: string, submittedAt: string): Promise<void> {
    this.db.prepare(`UPDATE invitations SET status = 'submitted', submitted_at = ? WHERE id = ?`).run(submittedAt, invitationId);
  }

  async updateInvitation(weddingId: string, invitationId: string, patch: Partial<InvitationRecord>): Promise<boolean> {
    const res = this.db.prepare(`
      UPDATE invitations SET
        token_hash = COALESCE(?, token_hash),
        preview_token_hint = COALESCE(?, preview_token_hint),
        status = COALESCE(?, status),
        expires_at = COALESCE(?, expires_at),
        delivery_status = COALESCE(?, delivery_status)
      WHERE id = ? AND wedding_id = ?
    `).run(
      patch.tokenHash ?? null,
      patch.previewTokenHint ?? null,
      patch.status ?? null,
      patch.expiresAt ?? null,
      patch.deliveryStatus ?? null,
      invitationId,
      weddingId
    );
    return Number(res.changes) > 0;
  }

  async saveInvitation(record: InvitationRecord): Promise<void> {
    this.db.prepare(`
      INSERT INTO invitations (
        id, wedding_id, household_id, token_hash, preview_token_hint, demo_plain_token,
        status, allow_plus_one, custom_message, expires_at, opened_at, submitted_at,
        delivery_channel, delivery_status, created_at
      ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      record.id, record.weddingId, record.householdId, record.tokenHash, record.previewTokenHint,
      record.status, record.allowPlusOne ? 1 : 0, record.customMessage, record.expiresAt,
      record.openedAt, record.submittedAt, record.deliveryChannel, record.deliveryStatus, record.createdAt
    );
  }

  async getHousehold(weddingId: string, householdId: string): Promise<Household | null> {
    const row = this.db.prepare('SELECT * FROM households WHERE wedding_id = ? AND id = ?').get(weddingId, householdId) as Record<string, unknown> | undefined;
    return row ? mapHousehold(row) : null;
  }

  async listHouseholds(weddingId: string): Promise<Household[]> {
    return (this.db.prepare('SELECT * FROM households WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapHousehold);
  }

  async saveHousehold(input: NewHouseholdInput): Promise<Household> {
    this.db.prepare(`
      INSERT INTO households (
        id, wedding_id, name, family_group, side, city, primary_contact_name,
        primary_contact_phone, primary_contact_email, notes, is_late_rsvp, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      input.id, input.weddingId, input.name, input.familyGroup, input.side, input.city,
      input.primaryContactName, input.primaryContactPhone, input.primaryContactEmail,
      input.notes, input.isLateRsvp ? 1 : 0, input.createdAt
    );
    return { ...input };
  }

  async getGuest(weddingId: string, guestId: string): Promise<Guest | null> {
    const row = this.db.prepare('SELECT * FROM guests WHERE wedding_id = ? AND id = ?').get(weddingId, guestId) as Record<string, unknown> | undefined;
    return row ? mapGuest(row) : null;
  }

  async listGuestsByHousehold(weddingId: string, householdId: string): Promise<Guest[]> {
    return (this.db.prepare('SELECT * FROM guests WHERE wedding_id = ? AND household_id = ?').all(weddingId, householdId) as Array<Record<string, unknown>>).map(mapGuest);
  }

  async listGuests(weddingId: string): Promise<Guest[]> {
    return (this.db.prepare('SELECT * FROM guests WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapGuest);
  }

  async saveGuest(g: Guest): Promise<void> {
    this.db.prepare(`
      INSERT INTO guests (
        id, wedding_id, household_id, first_name, last_name, full_name, relationship, side,
        age_group, age, email, phone, rsvp_status, is_plus_one, dietary, allergies,
        needs_wheelchair, mobility_notes, prefers_warm, prefers_quiet, avoid_draught,
        preferred_table_type, preferred_language, special_notes, event_ids_json,
        check_in_status, checked_in_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      g.id, g.weddingId, g.householdId, g.firstName, g.lastName, g.fullName, g.relationship, g.side,
      g.ageGroup, g.age, g.email, g.phone, g.rsvpStatus, g.isPlusOne ? 1 : 0, g.dietary, g.allergies,
      g.needsWheelchair ? 1 : 0, g.mobilityNotes, g.prefersWarm ? 1 : 0, g.prefersQuiet ? 1 : 0,
      g.avoidDraught ? 1 : 0, g.preferredTableType, g.preferredLanguage, g.specialNotes,
      JSON.stringify(g.eventIds), g.checkInStatus, g.checkedInAt ?? null, g.updatedAt
    );
  }

  async deleteGuest(weddingId: string, guestId: string): Promise<boolean> {
    const res = this.db.prepare('DELETE FROM guests WHERE id = ? AND wedding_id = ?').run(guestId, weddingId);
    return Number(res.changes) > 0;
  }

  async updateGuestFields(
    weddingId: string,
    householdId: string,
    guestId: string,
    patch: GuestPatch,
    updatedAt: string
  ): Promise<boolean> {
    const sql = householdId
      ? `UPDATE guests SET
          rsvp_status = COALESCE(?, rsvp_status), dietary = COALESCE(?, dietary),
          allergies = COALESCE(?, allergies), needs_wheelchair = COALESCE(?, needs_wheelchair),
          prefers_warm = COALESCE(?, prefers_warm), prefers_quiet = COALESCE(?, prefers_quiet),
          avoid_draught = COALESCE(?, avoid_draught), special_notes = COALESCE(?, special_notes),
          event_ids_json = COALESCE(?, event_ids_json), check_in_status = COALESCE(?, check_in_status),
          checked_in_at = COALESCE(?, checked_in_at), updated_at = ?
        WHERE id = ? AND wedding_id = ? AND household_id = ?`
      : `UPDATE guests SET
          rsvp_status = COALESCE(?, rsvp_status), dietary = COALESCE(?, dietary),
          allergies = COALESCE(?, allergies), needs_wheelchair = COALESCE(?, needs_wheelchair),
          prefers_warm = COALESCE(?, prefers_warm), prefers_quiet = COALESCE(?, prefers_quiet),
          avoid_draught = COALESCE(?, avoid_draught), special_notes = COALESCE(?, special_notes),
          event_ids_json = COALESCE(?, event_ids_json), check_in_status = COALESCE(?, check_in_status),
          checked_in_at = COALESCE(?, checked_in_at), updated_at = ?
        WHERE id = ? AND wedding_id = ?`;

    const args = [
      patch.rsvpStatus ?? null, patch.dietary ?? null, patch.allergies ?? null,
      typeof patch.needsWheelchair === 'boolean' ? (patch.needsWheelchair ? 1 : 0) : null,
      typeof patch.prefersWarm === 'boolean' ? (patch.prefersWarm ? 1 : 0) : null,
      typeof patch.prefersQuiet === 'boolean' ? (patch.prefersQuiet ? 1 : 0) : null,
      typeof patch.avoidDraught === 'boolean' ? (patch.avoidDraught ? 1 : 0) : null,
      patch.specialNotes ?? null, patch.eventIds ? JSON.stringify(patch.eventIds) : null,
      patch.checkInStatus ?? null, patch.checkedInAt ?? null, updatedAt, guestId, weddingId,
    ];
    if (householdId) args.push(householdId);
    const res = this.db.prepare(sql).run(...args);
    return Number(res.changes) > 0;
  }

  async listEvents(weddingId: string): Promise<WeddingEvent[]> {
    return (this.db.prepare('SELECT * FROM events WHERE wedding_id = ? ORDER BY sort_order').all(weddingId) as Array<Record<string, unknown>>).map(mapEvent);
  }

  async listEventIds(weddingId: string): Promise<string[]> {
    return (await this.listEvents(weddingId)).map((e) => e.id);
  }

  async saveEvent(e: WeddingEvent): Promise<void> {
    this.db.prepare(`INSERT OR REPLACE INTO events (id, wedding_id, name, slug, description, date, start_time, end_time, venue_area, has_slots, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      e.id, e.weddingId, e.name, e.slug, e.description, e.date, e.startTime, e.endTime, e.venueArea, e.hasSlots ? 1 : 0, e.sortOrder
    );
  }

  async listSlots(weddingId: string, eventId?: string): Promise<EventSlot[]> {
    if (eventId) {
      return (this.db.prepare('SELECT * FROM event_slots WHERE wedding_id = ? AND event_id = ? ORDER BY start_time').all(weddingId, eventId) as Array<Record<string, unknown>>).map(mapSlot);
    }
    return (this.db.prepare('SELECT * FROM event_slots WHERE wedding_id = ? ORDER BY start_time').all(weddingId) as Array<Record<string, unknown>>).map(mapSlot);
  }

  async saveSlot(s: EventSlot): Promise<void> {
    this.db.prepare(`INSERT OR REPLACE INTO event_slots (id, event_id, wedding_id, label, start_time, end_time, capacity, is_locked) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
      s.id, s.eventId, s.weddingId, s.label, s.startTime, s.endTime, s.capacity, s.isLocked ? 1 : 0
    );
  }

  async updateSlotCapacity(weddingId: string, _eventId: string, slotId: string, capacity: number): Promise<boolean> {
    const res = this.db.prepare('UPDATE event_slots SET capacity = ? WHERE id = ? AND wedding_id = ?').run(capacity, slotId, weddingId);
    return Number(res.changes) > 0;
  }

  async upsertEventPreference(input: UpsertPreferenceInput): Promise<void> {
    this.db.prepare(`
      INSERT INTO guest_event_preferences (
        id, wedding_id, guest_id, household_id, event_id, attending,
        first_choice_slot_id, second_choice_slot_id, third_choice_slot_id,
        flexible_timing, arrival_window, departure_window, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(guest_id, event_id) DO UPDATE SET
        attending = excluded.attending, first_choice_slot_id = excluded.first_choice_slot_id,
        second_choice_slot_id = excluded.second_choice_slot_id, third_choice_slot_id = excluded.third_choice_slot_id,
        flexible_timing = excluded.flexible_timing, arrival_window = excluded.arrival_window,
        departure_window = excluded.departure_window, notes = excluded.notes
    `).run(
      `pref_${crypto.randomUUID().slice(0, 10)}`, input.weddingId, input.guestId, input.householdId,
      input.eventId, input.attending ? 1 : 0, input.firstChoiceSlotId, input.secondChoiceSlotId,
      input.thirdChoiceSlotId, input.flexibleTiming ? 1 : 0, input.arrivalWindow, input.departureWindow, input.notes
    );
  }

  async listPreferences(weddingId: string, eventId?: string): Promise<GuestEventPreference[]> {
    if (eventId) {
      return (this.db.prepare('SELECT * FROM guest_event_preferences WHERE wedding_id = ? AND event_id = ?').all(weddingId, eventId) as Array<Record<string, unknown>>).map(mapPref);
    }
    return (this.db.prepare('SELECT * FROM guest_event_preferences WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapPref);
  }

  async listVenueElements(weddingId: string): Promise<VenueElement[]> {
    return (this.db.prepare('SELECT * FROM venue_elements WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapVenueEl);
  }

  async saveVenueElement(el: VenueElement): Promise<void> {
    this.db.prepare(`
      INSERT OR REPLACE INTO venue_elements (
        id, wedding_id, event_id, kind, name, shape, x, y, width, height, rotation, capacity,
        zone_type, is_wheelchair_accessible, is_warm_zone, is_draught_zone, is_quiet_zone,
        has_accessible_path, is_locked, color_tag
      ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      el.id, el.weddingId, el.kind, el.name, el.shape, el.x, el.y, el.width, el.height,
      el.rotation, el.capacity, el.zoneType, el.isWheelchairAccessible ? 1 : 0,
      el.isWarmZone ? 1 : 0, el.isDraughtZone ? 1 : 0, el.isQuietZone ? 1 : 0,
      el.hasAccessiblePath ? 1 : 0, el.isLocked ? 1 : 0, el.colorTag ?? null
    );
  }

  async replaceVenueElements(weddingId: string, elements: VenueElement[]): Promise<void> {
    this.db.exec('BEGIN TRANSACTION;');
    try {
      this.db.prepare('DELETE FROM venue_elements WHERE wedding_id = ?').run(weddingId);
      for (const el of elements) await this.saveVenueElement({ ...el, weddingId });
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  async listConstraints(weddingId: string): Promise<SeatingConstraint[]> {
    return (this.db.prepare('SELECT * FROM seating_constraints WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapConstraint);
  }

  async saveConstraint(c: SeatingConstraint): Promise<void> {
    this.db.prepare(`INSERT OR REPLACE INTO seating_constraints (id, wedding_id, type, guest_a_id, guest_b_id, target_table_id, severity, reason, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      c.id, c.weddingId, c.type, c.guestAId, c.guestBId, c.targetTableId ?? null, c.severity, c.reason, c.active ? 1 : 0
    );
  }

  async saveRsvpSubmission(r: RsvpSubmissionRecord): Promise<void> {
    this.db.prepare(`INSERT INTO rsvp_submissions (id, wedding_id, household_id, invitation_id, is_late, payload_json, submitted_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
      r.id, r.weddingId, r.householdId, r.invitationId, r.isLate ? 1 : 0, JSON.stringify(r.payload), r.submittedAt
    );
  }

  async listRsvpSubmissions(weddingId: string): Promise<RsvpSubmissionRecord[]> {
    return (this.db.prepare('SELECT * FROM rsvp_submissions WHERE wedding_id = ? ORDER BY submitted_at DESC').all(weddingId) as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id), weddingId: String(r.wedding_id), householdId: String(r.household_id),
      invitationId: r.invitation_id ? String(r.invitation_id) : null, isLate: Boolean(r.is_late),
      payload: safeJsonParse(r.payload_json as string, {}), submittedAt: String(r.submitted_at),
    }));
  }

  async saveNotification(r: NotificationRecord): Promise<void> {
    this.db.prepare(`INSERT INTO notifications (id, wedding_id, type, title, message, severity, is_read, link_path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      r.id, r.weddingId, r.type, r.title, r.message, r.severity, r.isRead ? 1 : 0, r.linkPath, r.createdAt
    );
  }

  async listNotifications(weddingId: string): Promise<NotificationRecord[]> {
    return (this.db.prepare('SELECT * FROM notifications WHERE wedding_id = ? ORDER BY created_at DESC').all(weddingId) as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id), weddingId: String(r.wedding_id), type: String(r.type), title: String(r.title),
      message: String(r.message), severity: String(r.severity), isRead: Boolean(r.is_read),
      linkPath: r.link_path ? String(r.link_path) : null, createdAt: String(r.created_at),
    }));
  }

  async saveAuditLog(r: AuditLogRecord): Promise<void> {
    this.db.prepare(`INSERT INTO audit_logs (id, wedding_id, actor_name, actor_role, action, entity_type, entity_id, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      r.id, r.weddingId, r.actorName, r.actorRole, r.action, r.entityType, r.entityId, JSON.stringify(r.details), r.createdAt
    );
  }

  async listAuditLogs(weddingId: string): Promise<AuditLogRecord[]> {
    return (this.db.prepare('SELECT * FROM audit_logs WHERE wedding_id = ? ORDER BY created_at DESC LIMIT 30').all(weddingId) as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id), weddingId: String(r.wedding_id), actorName: String(r.actor_name),
      actorRole: String(r.actor_role), action: String(r.action), entityType: String(r.entity_type),
      entityId: String(r.entity_id), details: safeJsonParse<Record<string, unknown>>(r.details_json as string, {}),
      createdAt: String(r.created_at),
    }));
  }

  async saveExportRecord(r: ExportRecord): Promise<void> {
    this.db.prepare(`INSERT INTO export_records (id, wedding_id, report_type, format, file_name, row_count, generated_by, storage_mode, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      r.id, r.weddingId, r.reportType, r.format, r.fileName, r.rowCount, r.generatedBy, r.storageMode, r.createdAt
    );
  }

  async listExportRecords(weddingId: string): Promise<ExportRecord[]> {
    return (this.db.prepare('SELECT * FROM export_records WHERE wedding_id = ? ORDER BY created_at DESC LIMIT 20').all(weddingId) as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id), weddingId: String(r.wedding_id), reportType: String(r.report_type),
      format: String(r.format), fileName: String(r.file_name), rowCount: Number(r.row_count),
      generatedBy: String(r.generated_by), storageMode: String(r.storage_mode), createdAt: String(r.created_at),
    }));
  }

  async savePlanVersion(version: StoredPlanVersion, seats: SeatAssignment[], slots: SlotAssignment[]): Promise<void> {
    this.db.prepare(`
      INSERT INTO plan_versions (
        id, wedding_id, event_id, version_number, label, status, trigger_type,
        summary_json, feasibility_json, violations_json, table_explanations_json, diff_json,
        notes, created_by, created_at, approved_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      version.id, version.weddingId, version.eventId, version.versionNumber, version.label, version.status,
      version.triggerType, JSON.stringify(version.summary), JSON.stringify(version.feasibilityNotes ?? []),
      JSON.stringify(version.violations ?? []), JSON.stringify(version.tableExplanations ?? []),
      JSON.stringify(version.diff ?? []), version.notes, version.createdBy, version.createdAt, version.approvedAt ?? null
    );
    const insSeat = this.db.prepare(`INSERT INTO seat_assignments (version_id, event_id, guest_id, household_id, table_id, seat_index, is_locked, changed_from_previous, reasons_json, score_contribution) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const s of seats) insSeat.run(version.id, s.eventId, s.guestId, s.householdId, s.tableId, s.seatIndex, s.isLocked ? 1 : 0, s.changedFromPrevious ? 1 : 0, JSON.stringify(s.reasons), s.scoreContribution);
    const insSlot = this.db.prepare(`INSERT INTO slot_assignments (version_id, event_id, guest_id, household_id, slot_id, rank_received, is_locked, changed_from_previous, explanation) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const sl of slots) insSlot.run(version.id, sl.eventId, sl.guestId, sl.householdId, sl.slotId, sl.rankReceived, sl.isLocked ? 1 : 0, sl.changedFromPrevious ? 1 : 0, sl.explanation);
  }

  async listPlanVersions(weddingId: string, eventId: string): Promise<StoredPlanVersion[]> {
    return (this.db.prepare('SELECT * FROM plan_versions WHERE wedding_id = ? AND event_id = ? ORDER BY version_number DESC').all(weddingId, eventId) as Array<Record<string, unknown>>).map((v) => ({
      id: String(v.id), weddingId: String(v.wedding_id), eventId: String(v.event_id),
      versionNumber: Number(v.version_number), label: String(v.label),
      status: v.status as StoredPlanVersion['status'], triggerType: v.trigger_type as StoredPlanVersion['triggerType'],
      summary: safeJsonParse(v.summary_json as string, {} as StoredPlanVersion['summary']),
      feasibilityNotes: safeJsonParse<string[]>(v.feasibility_json as string, []),
      violations: safeJsonParse<unknown[]>(v.violations_json as string, []),
      tableExplanations: safeJsonParse<unknown[]>(v.table_explanations_json as string, []),
      diff: safeJsonParse<unknown[]>(v.diff_json as string, []),
      notes: String(v.notes ?? ''), createdBy: String(v.created_by), createdAt: String(v.created_at),
      approvedAt: v.approved_at ? String(v.approved_at) : null,
    }));
  }

  async listSeatAssignments(_weddingId: string, versionId: string): Promise<SeatAssignment[]> {
    return (this.db.prepare('SELECT * FROM seat_assignments WHERE version_id = ?').all(versionId) as Array<Record<string, unknown>>).map((r) => ({
      guestId: String(r.guest_id), householdId: String(r.household_id), eventId: String(r.event_id),
      tableId: String(r.table_id), seatIndex: Number(r.seat_index), isLocked: Boolean(r.is_locked),
      changedFromPrevious: Boolean(r.changed_from_previous), reasons: safeJsonParse<string[]>(r.reasons_json as string, []),
      scoreContribution: Number(r.score_contribution),
    }));
  }

  async listSlotAssignments(_weddingId: string, versionId: string): Promise<SlotAssignment[]> {
    return (this.db.prepare('SELECT * FROM slot_assignments WHERE version_id = ?').all(versionId) as Array<Record<string, unknown>>).map((r) => ({
      guestId: String(r.guest_id), householdId: String(r.household_id), eventId: String(r.event_id),
      slotId: String(r.slot_id), rankReceived: Number(r.rank_received) as 1 | 2 | 3 | 0,
      isLocked: Boolean(r.is_locked), changedFromPrevious: Boolean(r.changed_from_previous),
      explanation: String(r.explanation),
    }));
  }

  async approvePlanVersion(weddingId: string, eventId: string, versionId: string, approvedAt: string): Promise<boolean> {
    const exists = this.db.prepare('SELECT id FROM plan_versions WHERE id = ? AND wedding_id = ? AND event_id = ?').get(versionId, weddingId, eventId);
    if (!exists) return false;
    this.db.prepare(`UPDATE plan_versions SET status = 'archived' WHERE wedding_id = ? AND event_id = ? AND status = 'approved'`).run(weddingId, eventId);
    this.db.prepare(`UPDATE plan_versions SET status = 'approved', approved_at = ? WHERE id = ?`).run(approvedAt, versionId);
    return true;
  }

  async setSeatLock(_weddingId: string, versionId: string, guestId: string, locked: boolean): Promise<boolean> {
    const res = this.db.prepare('UPDATE seat_assignments SET is_locked = ? WHERE version_id = ? AND guest_id = ?').run(locked ? 1 : 0, versionId, guestId);
    return Number(res.changes) > 0;
  }
}
