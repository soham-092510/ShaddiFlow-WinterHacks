import crypto from 'node:crypto';
import express, { type Router } from 'express';
import { z } from 'zod';
import { getDb, safeJsonParse } from '../db/database.js';
import { DEMO_EVENTS, DEMO_WEDDING_ID, seedDemoDatabase } from '../db/seed.js';
import {
  generateInviteToken,
  hashInviteToken,
  requireAuth,
  requireRole,
  signSessionToken,
  verifyPassword,
  type AuthedRequest,
} from '../services/auth.js';
import { csvEscape, dispatchNotification, getAwsRuntimeStatus } from '../services/awsAdapters.js';
import {
  executeOptimizationPipeline,
  mapConstraintRow,
  mapElementRow,
  mapGuestRow,
  mapHouseholdRow,
  mapPrefRow,
  mapSlotRow,
} from '../lambdas/pipeline.js';
import { validateSeatingPlan } from '../../shared/optimizer/seatingOptimizer.js';
import { optimizeEventSlots } from '../../shared/optimizer/slotOptimizer.js';
import type {
  ConstraintViolation,
  OptimizationSummary,
  PipelineStepLog,
  PlanDiffItem,
  SeatAssignment,
  TableExplanation,
} from '../../shared/types.js';

export function createApiRouter(): Router {
  const router = express.Router();

  const logAudit = (
    weddingId: string,
    actorName: string,
    actorRole: string,
    action: string,
    entityType: string,
    entityId: string,
    details: Record<string, unknown> = {}
  ) => {
    const db = getDb();
    db.prepare(`
      INSERT INTO audit_logs (id, wedding_id, actor_name, actor_role, action, entity_type, entity_id, details_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      `aud_${crypto.randomUUID().slice(0, 10)}`,
      weddingId,
      actorName,
      actorRole,
      action,
      entityType,
      entityId,
      JSON.stringify(details),
      new Date().toISOString()
    );
  };

  // =========================================================================
  // HEALTH & PUBLIC AWS INFO
  // =========================================================================
  router.get('/health', (_req, res) => {
    const db = getDb();
    const gCnt = db.prepare('SELECT COUNT(*) AS cnt FROM guests').get() as { cnt: number };
    res.json({
      ok: true,
      service: 'shaadiflow-api',
      timestamp: new Date().toISOString(),
      totalGuests: Number(gCnt.cnt),
      awsMode: getAwsRuntimeStatus().mode,
    });
  });

  router.get('/public/aws-status', (_req, res) => {
    res.json(getAwsRuntimeStatus());
  });

  // =========================================================================
  // AUTHENTICATION
  // =========================================================================
  const loginSchema = z.object({
    email: z.string().email(),
    password: z.string().min(4),
  });

  router.post('/auth/login', (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid email and password.' });
      return;
    }
    const db = getDb();
    const user = db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(parsed.data.email) as Record<string, unknown> | undefined;
    if (!user || !verifyPassword(parsed.data.password, String(user.password_hash))) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const token = signSessionToken({
      userId: String(user.id),
      email: String(user.email),
      name: String(user.name),
      role: user.role as 'organizer' | 'coordinator',
    });
    res.json({
      token,
      user: {
        id: String(user.id),
        email: String(user.email),
        name: String(user.name),
        role: String(user.role),
      },
    });
  });

  router.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  });

  // Convenience demo session endpoint (issues a real signed token for the demo organizer/coordinator)
  router.post('/auth/demo-session', (req, res) => {
    const role = req.body?.role === 'coordinator' ? 'coordinator' : 'organizer';
    const email = role === 'coordinator' ? 'coordinator@shaadiflow.example' : 'organizer@shaadiflow.example';
    const db = getDb();
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as Record<string, unknown> | undefined;
    if (!user) {
      res.status(404).json({ error: 'Demo user not seeded.' });
      return;
    }
    const token = signSessionToken({
      userId: String(user.id),
      email: String(user.email),
      name: String(user.name),
      role: user.role as 'organizer' | 'coordinator',
    });
    res.json({
      token,
      user: {
        id: String(user.id),
        email: String(user.email),
        name: String(user.name),
        role: String(user.role),
      },
    });
  });

  // Public preview invitation links for the landing/demo experience (strictly exposes demo tokens ONLY)
  router.get('/public/demo-invites', (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare(`
        SELECT i.demo_plain_token, i.status, h.name AS household_name, h.side, h.city,
               (SELECT COUNT(*) FROM guests g WHERE g.household_id = h.id) AS member_count
        FROM invitations i
        JOIN households h ON h.id = i.household_id
        WHERE i.wedding_id = ? AND i.status != 'revoked' AND i.demo_plain_token IS NOT NULL
        ORDER BY h.is_late_rsvp DESC, i.created_at ASC
        LIMIT 4
      `)
      .all(DEMO_WEDDING_ID) as Array<Record<string, unknown>>;
    res.json({ invites: rows });
  });

  // =========================================================================
  // PUBLIC GUEST INVITATION & RSVP FLOW (strictly token-scoped!)
  // =========================================================================
  router.get('/public/invitations/:token', (req, res) => {
    const db = getDb();
    const inv = db
      .prepare('SELECT * FROM invitations WHERE token_hash = ?')
      .get(hashInviteToken(req.params.token)) as Record<string, unknown> | undefined;
    if (!inv) {
      res.status(404).json({ error: 'This invitation link is invalid or could not be found.' });
      return;
    }
    if (inv.status === 'revoked') {
      res.status(403).json({ error: 'This invitation link has been revoked by the wedding organizer.' });
      return;
    }
    if (new Date(String(inv.expires_at)).getTime() < Date.now()) {
      res.status(410).json({ error: 'This invitation link has expired. Please contact the wedding host.' });
      return;
    }

    // Record first open
    if (inv.status === 'created' || inv.status === 'sent') {
      db.prepare(`UPDATE invitations SET status = 'opened', opened_at = COALESCE(opened_at, ?) WHERE id = ?`).run(
        new Date().toISOString(),
        String(inv.id)
      );
    }

    const wedding = db.prepare('SELECT id, name, couple_names, date, venue_name, venue_city, dress_code FROM weddings WHERE id = ?').get(String(inv.wedding_id)) as Record<string, unknown>;
    const household = db.prepare('SELECT * FROM households WHERE id = ?').get(String(inv.household_id)) as Record<string, unknown>;
    // ONLY this household's guests & preferences are returned — strict isolation!
    const members = (
      db.prepare('SELECT * FROM guests WHERE household_id = ? ORDER BY age DESC').all(String(inv.household_id)) as Array<Record<string, unknown>>
    ).map((r) => {
      const g = mapGuestRow(r);
      return {
        id: g.id,
        firstName: g.firstName,
        lastName: g.lastName,
        fullName: g.fullName,
        relationship: g.relationship,
        ageGroup: g.ageGroup,
        rsvpStatus: g.rsvpStatus,
        dietary: g.dietary,
        allergies: g.allergies,
        needsWheelchair: g.needsWheelchair,
        prefersWarm: g.prefersWarm,
        prefersQuiet: g.prefersQuiet,
        avoidDraught: g.avoidDraught,
        specialNotes: g.specialNotes,
        eventIds: g.eventIds,
      };
    });
    const events = db
      .prepare('SELECT id, name, description, date, start_time, end_time, venue_area, has_slots FROM events WHERE wedding_id = ? ORDER BY sort_order')
      .all(String(inv.wedding_id));
    const slots = (
      db.prepare('SELECT * FROM event_slots WHERE wedding_id = ? ORDER BY start_time').all(String(inv.wedding_id)) as Array<Record<string, unknown>>
    ).map(mapSlotRow);
    const prefs = (
      db.prepare('SELECT * FROM guest_event_preferences WHERE household_id = ?').all(String(inv.household_id)) as Array<Record<string, unknown>>
    ).map(mapPrefRow);

    res.json({
      invitation: {
        id: String(inv.id),
        status: String(inv.status),
        allowPlusOne: Boolean(inv.allow_plus_one),
        customMessage: String(inv.custom_message),
        expiresAt: String(inv.expires_at),
        submittedAt: inv.submitted_at ? String(inv.submitted_at) : null,
      },
      wedding,
      household: mapHouseholdRow(household),
      members,
      events,
      slots,
      preferences: prefs,
    });
  });

  const publicRsvpSchema = z.object({
    members: z.array(
      z.object({
        guestId: z.string(),
        rsvpStatus: z.enum(['confirmed', 'declined', 'late_confirmed']),
        dietary: z.enum(['vegetarian', 'jain', 'vegan', 'non_veg', 'eggetarian', 'kids']).optional(),
        allergies: z.string().max(240).optional(),
        needsWheelchair: z.boolean().optional(),
        prefersWarm: z.boolean().optional(),
        prefersQuiet: z.boolean().optional(),
        avoidDraught: z.boolean().optional(),
        specialNotes: z.string().max(400).optional(),
        eventIds: z.array(z.string()).optional(),
      })
    ),
    plusOne: z
      .object({
        firstName: z.string().min(1).max(80),
        lastName: z.string().max(80).default(''),
        dietary: z.enum(['vegetarian', 'jain', 'vegan', 'non_veg', 'eggetarian', 'kids']).default('vegetarian'),
        needsWheelchair: z.boolean().default(false),
      })
      .optional(),
    eventPreferences: z
      .array(
        z.object({
          guestId: z.string(),
          eventId: z.string(),
          attending: z.boolean(),
          firstChoiceSlotId: z.string().nullable().optional(),
          secondChoiceSlotId: z.string().nullable().optional(),
          thirdChoiceSlotId: z.string().nullable().optional(),
          flexibleTiming: z.boolean().optional(),
          arrivalWindow: z.string().max(60).optional(),
          departureWindow: z.string().max(60).optional(),
          notes: z.string().max(240).optional(),
        })
      )
      .optional(),
  });

  router.post('/public/invitations/:token/rsvp', (req, res) => {
    const parsed = publicRsvpSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please check your RSVP fields and try again.', details: parsed.error.flatten() });
      return;
    }
    const db = getDb();
    const inv = db
      .prepare('SELECT * FROM invitations WHERE token_hash = ?')
      .get(hashInviteToken(req.params.token)) as Record<string, unknown> | undefined;
    if (!inv || inv.status === 'revoked') {
      res.status(403).json({ error: 'This invitation link is invalid or revoked.' });
      return;
    }
    const householdId = String(inv.household_id);
    const weddingId = String(inv.wedding_id);
    const now = new Date().toISOString();

    const allowedIds = new Set(
      (db.prepare('SELECT id FROM guests WHERE household_id = ?').all(householdId) as Array<{ id: string }>).map((r) => r.id)
    );

    // Reject any attempt to tamper with another household's guest IDs
    for (const m of parsed.data.members) {
      if (!allowedIds.has(m.guestId)) {
        res.status(403).json({ error: 'Unauthorized guest modification attempt detected.' });
        return;
      }
    }

    const updateGuest = db.prepare(`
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
    `);

    for (const m of parsed.data.members) {
      updateGuest.run(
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

    if (parsed.data.plusOne && inv.allow_plus_one) {
      const eventIds = (db.prepare('SELECT id FROM events WHERE wedding_id = ?').all(weddingId) as Array<{ id: string }>).map((r) => r.id);
      const poId = `g_po_${crypto.randomUUID().slice(0, 8)}`;
      const fullName = `${parsed.data.plusOne.firstName} ${parsed.data.plusOne.lastName}`.trim();
      db.prepare(`
        INSERT INTO guests (
          id, wedding_id, household_id, first_name, last_name, full_name, relationship, side,
          age_group, age, email, phone, rsvp_status, is_plus_one, dietary, allergies,
          needs_wheelchair, mobility_notes, prefers_warm, prefers_quiet, avoid_draught,
          preferred_table_type, preferred_language, special_notes, event_ids_json,
          check_in_status, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'Plus One', 'friend', 'adult', 30, '', '', 'confirmed', 1, ?, '', ?, '', 0, 0, 0, 'any', 'English', 'Added via RSVP link', ?, 'not_arrived', ?)
      `).run(
        poId,
        weddingId,
        householdId,
        parsed.data.plusOne.firstName,
        parsed.data.plusOne.lastName,
        fullName,
        parsed.data.plusOne.dietary,
        parsed.data.plusOne.needsWheelchair ? 1 : 0,
        JSON.stringify(eventIds),
        now
      );
    }

    for (const p of parsed.data.eventPreferences ?? []) {
      if (!allowedIds.has(p.guestId)) continue;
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
        p.guestId,
        householdId,
        p.eventId,
        p.attending ? 1 : 0,
        p.firstChoiceSlotId ?? null,
        p.secondChoiceSlotId ?? null,
        p.thirdChoiceSlotId ?? null,
        p.flexibleTiming ? 1 : 0,
        p.arrivalWindow ?? '',
        p.departureWindow ?? '',
        p.notes ?? ''
      );
    }

    db.prepare(`UPDATE invitations SET status = 'submitted', submitted_at = ? WHERE id = ?`).run(now, String(inv.id));
    const hh = db.prepare('SELECT name FROM households WHERE id = ?').get(householdId) as { name: string };
    db.prepare(`INSERT INTO rsvp_submissions (id, wedding_id, household_id, invitation_id, is_late, payload_json, submitted_at) VALUES (?, ?, ?, ?, 0, ?, ?)`).run(
      `rsvp_${crypto.randomUUID().slice(0, 10)}`,
      weddingId,
      householdId,
      String(inv.id),
      JSON.stringify(parsed.data),
      now
    );
    db.prepare(`INSERT INTO notifications (id, wedding_id, type, title, message, severity, is_read, link_path, created_at) VALUES (?, ?, 'rsvp', ?, ?, 'info', 0, '/app/rsvps', ?)`).run(
      `notif_${crypto.randomUUID().slice(0, 10)}`,
      weddingId,
      `RSVP updated by ${hh.name}`,
      `${parsed.data.members.length} household member(s) submitted preferences via secure invite link.`,
      now
    );
    logAudit(weddingId, hh.name, 'guest_invite', 'RSVP_SUBMITTED', 'household', householdId, { members: parsed.data.members.length });

    res.json({ success: true, submittedAt: now, householdName: hh.name });
  });

  // =========================================================================
  // PROTECTED ROUTES (Organizer & Coordinator)
  // =========================================================================
  router.use(requireAuth);

  // Dashboard Overview Stats & Charts (100% computed from live SQLite!)
  router.get('/weddings/:weddingId/overview', (req: AuthedRequest, res) => {
    const db = getDb();
    const weddingId = req.params.weddingId;
    const wedding = db.prepare('SELECT * FROM weddings WHERE id = ?').get(weddingId) as Record<string, unknown> | undefined;
    if (!wedding) {
      res.status(404).json({ error: 'Wedding not found.' });
      return;
    }

    const guests = (db.prepare('SELECT * FROM guests WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapGuestRow);
    const households = (db.prepare('SELECT * FROM households WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapHouseholdRow);
    const events = db.prepare('SELECT * FROM events WHERE wedding_id = ? ORDER BY sort_order').all(weddingId) as Array<Record<string, unknown>>;
    const tables = (db.prepare(`SELECT * FROM venue_elements WHERE wedding_id = ? AND kind = 'table'`).all(weddingId) as Array<Record<string, unknown>>).map(mapElementRow);
    const constraints = (db.prepare('SELECT * FROM seating_constraints WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapConstraintRow);
    const notifications = db.prepare('SELECT * FROM notifications WHERE wedding_id = ? ORDER BY created_at DESC LIMIT 8').all(weddingId);
    const latestRun = db.prepare('SELECT * FROM optimization_runs WHERE wedding_id = ? ORDER BY started_at DESC LIMIT 1').get(weddingId) as Record<string, unknown> | undefined;

    const latestApprovedLunch = db
      .prepare(`SELECT * FROM plan_versions WHERE wedding_id = ? AND event_id = ? AND status = 'approved' ORDER BY version_number DESC LIMIT 1`)
      .get(weddingId, DEMO_EVENTS.lunch) as Record<string, unknown> | undefined;

    const pendingDraft = db
      .prepare(`SELECT id, version_number, label, created_at, summary_json FROM plan_versions WHERE wedding_id = ? AND status = 'draft' ORDER BY version_number DESC LIMIT 1`)
      .get(weddingId) as Record<string, unknown> | undefined;

    const confirmed = guests.filter((g) => g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed');
    const pending = guests.filter((g) => g.rsvpStatus === 'pending');
    const declined = guests.filter((g) => g.rsvpStatus === 'declined');
    const lateConfirmed = guests.filter((g) => g.rsvpStatus === 'late_confirmed');
    const totalCapacity = tables.reduce((s, t) => s + t.capacity, 0);

    let assignedCount = 0;
    let hardViolations = 0;
    if (latestApprovedLunch) {
      const s = safeJsonParse<OptimizationSummary>(latestApprovedLunch.summary_json as string, {} as OptimizationSummary);
      assignedCount = s.assignedSeats ?? 0;
      hardViolations = s.hardViolationsCount ?? 0;
    }

    // Charts
    const rsvpChart = [
      { name: 'Confirmed', value: confirmed.length - lateConfirmed.length, color: '#0E4D3A' },
      { name: 'Late RSVP', value: lateConfirmed.length, color: '#B0893E' },
      { name: 'Pending', value: pending.length, color: '#D6CFC2' },
      { name: 'Declined', value: declined.length, color: '#C2737A' },
    ];

    const attendanceByEvent = events.map((e) => {
      const eid = String(e.id);
      const attending = confirmed.filter((g) => g.eventIds.includes(eid)).length;
      const pend = pending.filter((g) => g.eventIds.includes(eid)).length;
      return { name: String(e.name).split(' ').slice(0, 2).join(' '), fullName: String(e.name), confirmed: attending, pending: pend };
    });

    const mealMap = new Map<string, number>();
    for (const g of confirmed) {
      mealMap.set(g.dietary, (mealMap.get(g.dietary) ?? 0) + 1);
    }
    const mealChart = [...mealMap.entries()].map(([name, value]) => ({
      name: name.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      value,
    }));

    const sideMap = new Map<string, number>();
    for (const g of guests) {
      sideMap.set(g.side, (sideMap.get(g.side) ?? 0) + 1);
    }
    const familyChart = [...sideMap.entries()].map(([name, value]) => ({
      name: name.replace(/\b\w/g, (c) => c.toUpperCase()),
      value,
    }));

    // Slot distribution for Royal Lunch
    const lunchSlots = (db.prepare('SELECT * FROM event_slots WHERE wedding_id = ? AND event_id = ? ORDER BY start_time').all(weddingId, DEMO_EVENTS.lunch) as Array<Record<string, unknown>>).map(mapSlotRow);
    const slotAssigns = latestApprovedLunch
      ? (db.prepare('SELECT slot_id, COUNT(*) AS cnt FROM slot_assignments WHERE version_id = ? GROUP BY slot_id').all(String(latestApprovedLunch.id)) as Array<{ slot_id: string; cnt: number }>)
      : [];
    const slotCntMap = new Map(slotAssigns.map((s) => [s.slot_id, Number(s.cnt)]));
    const arrivalChart = lunchSlots.map((s) => ({
      name: s.label.split(' · ')[0],
      fullLabel: s.label,
      assigned: slotCntMap.get(s.id) ?? 0,
      capacity: s.capacity,
    }));

    const seatingAllocation = [
      { name: 'Seated', value: assignedCount, color: '#0E4D3A' },
      { name: 'Unassigned', value: Math.max(0, confirmed.length - assignedCount), color: '#C2737A' },
      { name: 'Open Seats', value: Math.max(0, totalCapacity - assignedCount), color: '#E8E0D2' },
    ];

    const recentUpdates = guests
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 6)
      .map((g) => ({
        id: g.id,
        fullName: g.fullName,
        rsvpStatus: g.rsvpStatus,
        dietary: g.dietary,
        needsWheelchair: g.needsWheelchair,
        updatedAt: g.updatedAt,
      }));

    res.json({
      wedding: {
        id: String(wedding.id),
        name: String(wedding.name),
        coupleNames: String(wedding.couple_names),
        date: String(wedding.date),
        venueName: String(wedding.venue_name),
        venueCity: String(wedding.venue_city),
        dressCode: String(wedding.dress_code),
      },
      metrics: {
        totalInvited: guests.length,
        confirmedGuests: confirmed.length,
        lateConfirmedGuests: lateConfirmed.length,
        pendingRsvps: pending.length,
        declinedGuests: declined.length,
        totalHouseholds: households.length,
        totalEvents: events.length,
        seatingCapacity: totalCapacity,
        assignedSeats: assignedCount,
        unassignedGuests: Math.max(0, confirmed.length - assignedCount),
        wheelchairNeeds: confirmed.filter((g) => g.needsWheelchair).length,
        elderlyGuests: confirmed.filter((g) => g.ageGroup === 'senior').length,
        dietarySpecialCount: confirmed.filter((g) => g.dietary !== 'vegetarian' || g.allergies).length,
        keepApartPairs: constraints.filter((c) => c.active && c.type === 'keep_apart').length,
        hardViolations,
      },
      charts: {
        rsvpChart,
        attendanceByEvent,
        arrivalChart,
        mealChart,
        seatingAllocation,
        familyChart,
      },
      latestRun: latestRun
        ? {
            id: String(latestRun.id),
            status: String(latestRun.status),
            executionMode: String(latestRun.execution_mode),
            triggerType: String(latestRun.trigger_type),
            finishedAt: latestRun.finished_at ? String(latestRun.finished_at) : null,
            steps: safeJsonParse<PipelineStepLog[]>(latestRun.steps_json as string, []),
          }
        : null,
      pendingDraft: pendingDraft
        ? {
            id: String(pendingDraft.id),
            versionNumber: Number(pendingDraft.version_number),
            label: String(pendingDraft.label),
            createdAt: String(pendingDraft.created_at),
            summary: safeJsonParse<OptimizationSummary>(pendingDraft.summary_json as string, {} as OptimizationSummary),
          }
        : null,
      notifications,
      recentUpdates,
    });
  });

  // =========================================================================
  // GUESTS & HOUSEHOLDS CRUD + CSV IMPORT/EXPORT
  // =========================================================================
  router.get('/weddings/:weddingId/guests', (req, res) => {
    const db = getDb();
    const weddingId = req.params.weddingId;
    const search = String(req.query.search ?? '').toLowerCase().trim();
    const side = String(req.query.side ?? '');
    const status = String(req.query.status ?? '');
    const filter = String(req.query.filter ?? '');

    let guests = (db.prepare('SELECT * FROM guests WHERE wedding_id = ? ORDER BY full_name ASC').all(weddingId) as Array<Record<string, unknown>>).map(mapGuestRow);
    const households = (db.prepare('SELECT * FROM households WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapHouseholdRow);
    const hhMap = new Map(households.map((h) => [h.id, h]));

    // Attach latest approved seat assignment table name for convenience
    const latestVer = db
      .prepare(`SELECT id FROM plan_versions WHERE wedding_id = ? AND event_id = ? AND status = 'approved' ORDER BY version_number DESC LIMIT 1`)
      .get(weddingId, DEMO_EVENTS.lunch) as { id: string } | undefined;
    const tableLookup = new Map<string, string>();
    const seatByGuest = new Map<string, { tableId: string; tableName: string; isLocked: boolean }>();
    if (latestVer) {
      for (const t of db.prepare(`SELECT id, name FROM venue_elements WHERE wedding_id = ? AND kind = 'table'`).all(weddingId) as Array<{ id: string; name: string }>) {
        tableLookup.set(t.id, t.name);
      }
      for (const a of db.prepare(`SELECT guest_id, table_id, is_locked FROM seat_assignments WHERE version_id = ?`).all(latestVer.id) as Array<{ guest_id: string; table_id: string; is_locked: number }>) {
        seatByGuest.set(a.guest_id, { tableId: a.table_id, tableName: tableLookup.get(a.table_id) ?? a.table_id, isLocked: Boolean(a.is_locked) });
      }
    }

    if (search) {
      guests = guests.filter(
        (g) =>
          g.fullName.toLowerCase().includes(search) ||
          g.email.toLowerCase().includes(search) ||
          (hhMap.get(g.householdId)?.name.toLowerCase().includes(search) ?? false) ||
          (seatByGuest.get(g.id)?.tableName.toLowerCase().includes(search) ?? false)
      );
    }
    if (side && side !== 'all') guests = guests.filter((g) => g.side === side);
    if (status && status !== 'all') guests = guests.filter((g) => g.rsvpStatus === status);
    if (filter === 'wheelchair') guests = guests.filter((g) => g.needsWheelchair);
    if (filter === 'senior') guests = guests.filter((g) => g.ageGroup === 'senior');
    if (filter === 'warm') guests = guests.filter((g) => g.prefersWarm);
    if (filter === 'unassigned') guests = guests.filter((g) => (g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed') && !seatByGuest.has(g.id));
    if (filter === 'allergy') guests = guests.filter((g) => Boolean(g.allergies));

    const enriched = guests.map((g) => ({
      ...g,
      householdName: hhMap.get(g.householdId)?.name ?? '',
      familyGroup: hhMap.get(g.householdId)?.familyGroup ?? '',
      assignedTable: seatByGuest.get(g.id) ?? null,
    }));

    res.json({ guests: enriched, households, total: enriched.length });
  });

  const createGuestSchema = z.object({
    firstName: z.string().min(1).max(80),
    lastName: z.string().max(80).default(''),
    householdId: z.string().optional(),
    householdName: z.string().optional(),
    side: z.enum(['bride', 'groom', 'both', 'friend', 'colleague']).default('friend'),
    relationship: z.string().default('Guest'),
    ageGroup: z.enum(['child', 'adult', 'senior']).default('adult'),
    age: z.number().int().min(0).max(115).default(32),
    email: z.string().optional().default(''),
    phone: z.string().optional().default(''),
    rsvpStatus: z.enum(['pending', 'confirmed', 'declined', 'late_confirmed']).default('confirmed'),
    dietary: z.enum(['vegetarian', 'jain', 'vegan', 'non_veg', 'eggetarian', 'kids']).default('vegetarian'),
    allergies: z.string().optional().default(''),
    needsWheelchair: z.boolean().default(false),
    prefersWarm: z.boolean().default(false),
    prefersQuiet: z.boolean().default(false),
    avoidDraught: z.boolean().default(false),
    specialNotes: z.string().optional().default(''),
    eventIds: z.array(z.string()).optional(),
  });

  router.post('/weddings/:weddingId/guests', requireRole('organizer'), (req: AuthedRequest, res) => {
    const parsed = createGuestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid guest details.', details: parsed.error.flatten() });
      return;
    }
    const db = getDb();
    const weddingId = req.params.weddingId;
    const d = parsed.data;
    const now = new Date().toISOString();
    let hhId = d.householdId;
    if (!hhId) {
      hhId = `hh_${crypto.randomUUID().slice(0, 10)}`;
      const hhName = d.householdName?.trim() || `${d.lastName || d.firstName} Family`;
      db.prepare(`
        INSERT INTO households (id, wedding_id, name, family_group, side, city, primary_contact_name, primary_contact_phone, primary_contact_email, notes, is_late_rsvp, created_at)
        VALUES (?, ?, ?, ?, ?, 'Jaipur', ?, ?, ?, '', ?, ?)
      `).run(hhId, weddingId, hhName, d.side, d.side, `${d.firstName} ${d.lastName}`.trim(), d.phone, d.email, d.rsvpStatus === 'late_confirmed' ? 1 : 0, now);
    }
    const allEvents = (db.prepare('SELECT id FROM events WHERE wedding_id = ?').all(weddingId) as Array<{ id: string }>).map((r) => r.id);
    const id = `g_${crypto.randomUUID().slice(0, 10)}`;
    const fullName = `${d.firstName.trim()} ${d.lastName.trim()}`.trim();
    db.prepare(`
      INSERT INTO guests (
        id, wedding_id, household_id, first_name, last_name, full_name, relationship, side,
        age_group, age, email, phone, rsvp_status, is_plus_one, dietary, allergies,
        needs_wheelchair, mobility_notes, prefers_warm, prefers_quiet, avoid_draught,
        preferred_table_type, preferred_language, special_notes, event_ids_json,
        check_in_status, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, '', ?, ?, ?, 'any', 'English', ?, ?, 'not_arrived', ?)
    `).run(
      id,
      weddingId,
      hhId,
      d.firstName.trim(),
      d.lastName.trim(),
      fullName,
      d.relationship,
      d.side,
      d.ageGroup,
      d.age,
      d.email,
      d.phone,
      d.rsvpStatus,
      d.dietary,
      d.allergies,
      d.needsWheelchair ? 1 : 0,
      d.prefersWarm ? 1 : 0,
      d.prefersQuiet ? 1 : 0,
      d.avoidDraught ? 1 : 0,
      d.specialNotes,
      JSON.stringify(d.eventIds?.length ? d.eventIds : allEvents),
      now
    );
    logAudit(weddingId, req.user!.name, req.user!.role, 'ADD_GUEST', 'guest', id, { fullName });
    const row = db.prepare('SELECT * FROM guests WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({ guest: mapGuestRow(row) });
  });

  router.patch('/weddings/:weddingId/guests/:guestId', (req: AuthedRequest, res) => {
    const db = getDb();
    const { weddingId, guestId } = req.params;
    const existing = db.prepare('SELECT * FROM guests WHERE id = ? AND wedding_id = ?').get(guestId, weddingId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Guest not found.' });
      return;
    }

    // Coordinators may only update check-in status!
    if (req.user!.role === 'coordinator') {
      const checkInStatus = req.body.checkInStatus;
      if (!['not_arrived', 'arrived', 'seated', 'checked_out'].includes(checkInStatus)) {
        res.status(403).json({ error: 'Coordinators can only update guest check-in status.' });
        return;
      }
      const now = new Date().toISOString();
      db.prepare(`UPDATE guests SET check_in_status = ?, checked_in_at = ?, updated_at = ? WHERE id = ?`).run(
        checkInStatus,
        checkInStatus === 'arrived' || checkInStatus === 'seated' ? now : (existing.checked_in_at as string | null),
        now,
        guestId
      );
      const updated = db.prepare('SELECT * FROM guests WHERE id = ?').get(guestId) as Record<string, unknown>;
      res.json({ guest: mapGuestRow(updated) });
      return;
    }

    const b = req.body;
    const firstName = b.firstName ?? String(existing.first_name);
    const lastName = b.lastName ?? String(existing.last_name);
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE guests SET
        first_name = ?, last_name = ?, full_name = ?, side = ?, age_group = ?, age = ?,
        email = ?, phone = ?, rsvp_status = ?, dietary = ?, allergies = ?,
        needs_wheelchair = ?, prefers_warm = ?, prefers_quiet = ?, avoid_draught = ?,
        special_notes = ?, check_in_status = ?, updated_at = ?
      WHERE id = ? AND wedding_id = ?
    `).run(
      firstName,
      lastName,
      `${firstName} ${lastName}`.trim(),
      String(b.side ?? existing.side),
      String(b.ageGroup ?? existing.age_group),
      Number(b.age ?? existing.age),
      String(b.email ?? existing.email),
      String(b.phone ?? existing.phone),
      String(b.rsvpStatus ?? existing.rsvp_status),
      String(b.dietary ?? existing.dietary),
      String(b.allergies ?? existing.allergies),
      typeof b.needsWheelchair === 'boolean' ? (b.needsWheelchair ? 1 : 0) : Number(existing.needs_wheelchair),
      typeof b.prefersWarm === 'boolean' ? (b.prefersWarm ? 1 : 0) : Number(existing.prefers_warm),
      typeof b.prefersQuiet === 'boolean' ? (b.prefersQuiet ? 1 : 0) : Number(existing.prefers_quiet),
      typeof b.avoidDraught === 'boolean' ? (b.avoidDraught ? 1 : 0) : Number(existing.avoid_draught),
      String(b.specialNotes ?? existing.special_notes),
      String(b.checkInStatus ?? existing.check_in_status),
      now,
      guestId,
      weddingId
    );
    const updated = db.prepare('SELECT * FROM guests WHERE id = ?').get(guestId) as Record<string, unknown>;
    res.json({ guest: mapGuestRow(updated) });
  });

  router.delete('/weddings/:weddingId/guests/:guestId', requireRole('organizer'), (req: AuthedRequest, res) => {
    const db = getDb();
    db.prepare('DELETE FROM guests WHERE id = ? AND wedding_id = ?').run(req.params.guestId, req.params.weddingId);
    logAudit(req.params.weddingId, req.user!.name, req.user!.role, 'DELETE_GUEST', 'guest', req.params.guestId);
    res.json({ deleted: true });
  });

  router.post('/weddings/:weddingId/guests/import-csv', requireRole('organizer'), async (req: AuthedRequest, res) => {
    const { rows } = req.body as { rows?: Array<Record<string, unknown>> };
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'No CSV rows supplied.' });
      return;
    }
    const { handler } = await import('../lambdas/guestImporter.js');
    const result = await handler({ weddingId: req.params.weddingId, rows: rows as never[] });
    logAudit(req.params.weddingId, req.user!.name, req.user!.role, 'CSV_IMPORT', 'guest', 'bulk', { count: rows.length });
    res.json(JSON.parse(result.body));
  });

  // =========================================================================
  // INVITATIONS MANAGEMENT
  // =========================================================================
  router.get('/weddings/:weddingId/invitations', requireRole('organizer'), (req, res) => {
    const db = getDb();
    const rows = db
      .prepare(`
        SELECT i.*, h.name AS household_name, h.side, h.city, h.primary_contact_name,
               h.primary_contact_email, h.primary_contact_phone, h.is_late_rsvp,
               (SELECT COUNT(*) FROM guests g WHERE g.household_id = h.id) AS member_count,
               (SELECT COUNT(*) FROM guests g WHERE g.household_id = h.id AND g.rsvp_status IN ('confirmed','late_confirmed')) AS confirmed_count
        FROM invitations i
        JOIN households h ON h.id = i.household_id
        WHERE i.wedding_id = ?
        ORDER BY h.is_late_rsvp DESC, i.created_at DESC
      `)
      .all(req.params.weddingId) as Array<Record<string, unknown>>;
    res.json({
      invitations: rows.map((r) => ({
        id: String(r.id),
        householdId: String(r.household_id),
        householdName: String(r.household_name),
        side: String(r.side),
        city: String(r.city),
        primaryContactName: String(r.primary_contact_name),
        primaryContactEmail: String(r.primary_contact_email),
        memberCount: Number(r.member_count),
        confirmedCount: Number(r.confirmed_count),
        isLateRsvp: Boolean(r.is_late_rsvp),
        status: String(r.status),
        tokenHint: String(r.preview_token_hint),
        demoPlainToken: r.demo_plain_token ? String(r.demo_plain_token) : null,
        allowPlusOne: Boolean(r.allow_plus_one),
        customMessage: String(r.custom_message),
        expiresAt: String(r.expires_at),
        openedAt: r.opened_at ? String(r.opened_at) : null,
        submittedAt: r.submitted_at ? String(r.submitted_at) : null,
        deliveryStatus: String(r.delivery_status),
      })),
    });
  });

  router.post('/weddings/:weddingId/invitations/:invId/regenerate', requireRole('organizer'), (req: AuthedRequest, res) => {
    const db = getDb();
    const tok = generateInviteToken();
    const expiresAt = new Date(Date.now() + 45 * 86400_000).toISOString();
    db.prepare(`UPDATE invitations SET token_hash = ?, preview_token_hint = ?, demo_plain_token = ?, status = 'created', expires_at = ? WHERE id = ? AND wedding_id = ?`).run(
      tok.hash,
      tok.hint,
      tok.plain,
      expiresAt,
      req.params.invId,
      req.params.weddingId
    );
    logAudit(req.params.weddingId, req.user!.name, req.user!.role, 'REGENERATE_INVITE', 'invitation', req.params.invId);
    res.json({ token: tok.plain, tokenHint: tok.hint, expiresAt, status: 'created' });
  });

  router.post('/weddings/:weddingId/invitations/:invId/revoke', requireRole('organizer'), (req: AuthedRequest, res) => {
    const db = getDb();
    db.prepare(`UPDATE invitations SET status = 'revoked', demo_plain_token = NULL WHERE id = ? AND wedding_id = ?`).run(
      req.params.invId,
      req.params.weddingId
    );
    logAudit(req.params.weddingId, req.user!.name, req.user!.role, 'REVOKE_INVITE', 'invitation', req.params.invId);
    res.json({ status: 'revoked' });
  });

  router.post('/weddings/:weddingId/invitations/:invId/dispatch', requireRole('organizer'), (req, res) => {
    const db = getDb();
    const inv = db.prepare(`SELECT i.*, h.primary_contact_email, h.name FROM invitations i JOIN households h ON h.id = i.household_id WHERE i.id = ?`).get(req.params.invId) as Record<string, unknown> | undefined;
    if (!inv) {
      res.status(404).json({ error: 'Invitation not found.' });
      return;
    }
    const result = dispatchNotification({
      recipientEmail: String(inv.primary_contact_email),
      subject: `You're invited to The Sharma & Kapoor Winter Wedding`,
      body: String(inv.custom_message),
      channel: req.body?.channel === 'email' ? 'email' : 'link_only',
    });
    db.prepare(`UPDATE invitations SET delivery_status = ? WHERE id = ?`).run(result.status, req.params.invId);
    res.json(result);
  });

  // =========================================================================
  // RSVPs FEED
  // =========================================================================
  router.get('/weddings/:weddingId/rsvps', (req, res) => {
    const db = getDb();
    const weddingId = req.params.weddingId;
    const submissions = db
      .prepare(`
        SELECT r.*, h.name AS household_name, h.side, h.city
        FROM rsvp_submissions r
        JOIN households h ON h.id = r.household_id
        WHERE r.wedding_id = ?
        ORDER BY r.submitted_at DESC
      `)
      .all(weddingId) as Array<Record<string, unknown>>;
    const pendingHouseholds = db
      .prepare(`
        SELECT h.id, h.name, h.side, h.city, h.primary_contact_name, i.demo_plain_token, i.status AS invite_status,
               (SELECT COUNT(*) FROM guests g WHERE g.household_id = h.id) AS member_count
        FROM households h
        LEFT JOIN invitations i ON i.household_id = h.id
        WHERE h.wedding_id = ? AND EXISTS (
          SELECT 1 FROM guests g WHERE g.household_id = h.id AND g.rsvp_status = 'pending'
        )
      `)
      .all(weddingId);
    res.json({
      submissions: submissions.map((s) => ({
        id: String(s.id),
        householdId: String(s.household_id),
        householdName: String(s.household_name),
        side: String(s.side),
        city: String(s.city),
        isLate: Boolean(s.is_late),
        submittedAt: String(s.submitted_at),
        payload: safeJsonParse(s.payload_json as string, {}),
      })),
      pendingHouseholds,
    });
  });

  // =========================================================================
  // EVENTS & SLOTS
  // =========================================================================
  router.get('/weddings/:weddingId/events', (req, res) => {
    const db = getDb();
    const weddingId = req.params.weddingId;
    const events = db.prepare('SELECT * FROM events WHERE wedding_id = ? ORDER BY sort_order').all(weddingId) as Array<Record<string, unknown>>;
    const slots = (db.prepare('SELECT * FROM event_slots WHERE wedding_id = ? ORDER BY start_time').all(weddingId) as Array<Record<string, unknown>>).map(mapSlotRow);
    const guests = (db.prepare('SELECT * FROM guests WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapGuestRow);
    const households = (db.prepare('SELECT * FROM households WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapHouseholdRow);
    const prefs = (db.prepare('SELECT * FROM guest_event_preferences WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapPrefRow);

    const enriched = events.map((e) => {
      const eid = String(e.id);
      const eventSlots = slots.filter((s) => s.eventId === eid);
      const eventPrefs = prefs.filter((p) => p.eventId === eid);
      const confirmed = guests.filter((g) => (g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed') && g.eventIds.includes(eid));
      const pending = guests.filter((g) => g.rsvpStatus === 'pending' && g.eventIds.includes(eid));

      const slotOutput = eventSlots.length
        ? optimizeEventSlots({ eventId: eid, guests, households, slots: eventSlots, preferences: eventPrefs })
        : null;

      return {
        id: eid,
        name: String(e.name),
        slug: String(e.slug),
        description: String(e.description),
        date: String(e.date),
        startTime: String(e.start_time),
        endTime: String(e.end_time),
        venueArea: String(e.venue_area),
        hasSlots: Boolean(e.has_slots),
        confirmedCount: confirmed.length,
        pendingCount: pending.length,
        slots: eventSlots,
        slotStats: slotOutput?.slotStats ?? [],
        slotAssignments: slotOutput?.assignments ?? [],
        slotFirstChoicePct: slotOutput?.firstChoicePct ?? 100,
        slotSecondChoicePct: slotOutput?.secondChoicePct ?? 0,
        slotViolations: slotOutput?.violations ?? [],
      };
    });

    res.json({ events: enriched });
  });

  router.patch('/weddings/:weddingId/slots/:slotId', requireRole('organizer'), (req, res) => {
    const capacity = Number(req.body?.capacity);
    if (!Number.isFinite(capacity) || capacity < 10 || capacity > 500) {
      res.status(400).json({ error: 'Slot capacity must be between 10 and 500.' });
      return;
    }
    const db = getDb();
    db.prepare('UPDATE event_slots SET capacity = ? WHERE id = ? AND wedding_id = ?').run(capacity, req.params.slotId, req.params.weddingId);
    res.json({ updated: true, capacity });
  });

  // =========================================================================
  // VENUE ELEMENTS & FLOOR PLAN DESIGNER
  // =========================================================================
  router.get('/weddings/:weddingId/venue', (req, res) => {
    const db = getDb();
    const elements = (db.prepare('SELECT * FROM venue_elements WHERE wedding_id = ?').all(req.params.weddingId) as Array<Record<string, unknown>>).map(mapElementRow);
    res.json({ elements });
  });

  router.put('/weddings/:weddingId/venue', requireRole('organizer'), (req: AuthedRequest, res) => {
    const { elements } = req.body as { elements?: Array<Record<string, unknown>> };
    if (!Array.isArray(elements)) {
      res.status(400).json({ error: 'elements array is required.' });
      return;
    }
    const db = getDb();
    const weddingId = req.params.weddingId;
    db.exec('BEGIN TRANSACTION;');
    try {
      db.prepare('DELETE FROM venue_elements WHERE wedding_id = ?').run(weddingId);
      const ins = db.prepare(`
        INSERT INTO venue_elements (
          id, wedding_id, event_id, kind, name, shape, x, y, width, height, rotation, capacity,
          zone_type, is_wheelchair_accessible, is_warm_zone, is_draught_zone, is_quiet_zone,
          has_accessible_path, is_locked, color_tag
        ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const el of elements) {
        ins.run(
          String(el.id || `el_${crypto.randomUUID().slice(0, 8)}`),
          weddingId,
          String(el.kind || 'table'),
          String(el.name || 'Table'),
          String(el.shape || 'round'),
          Number(el.x ?? 100),
          Number(el.y ?? 100),
          Number(el.width ?? 80),
          Number(el.height ?? 80),
          Number(el.rotation ?? 0),
          Number(el.capacity ?? 0),
          String(el.zoneType || 'general'),
          el.isWheelchairAccessible ? 1 : 0,
          el.isWarmZone ? 1 : 0,
          el.isDraughtZone ? 1 : 0,
          el.isQuietZone ? 1 : 0,
          el.hasAccessiblePath === false ? 0 : 1,
          el.isLocked ? 1 : 0,
          el.colorTag ? String(el.colorTag) : null
        );
      }
      db.exec('COMMIT;');
      logAudit(weddingId, req.user!.name, req.user!.role, 'SAVE_VENUE_LAYOUT', 'venue', weddingId, { elements: elements.length });
      res.json({ saved: true, count: elements.length });
    } catch (err) {
      db.exec('ROLLBACK;');
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save venue layout.' });
    }
  });

  // =========================================================================
  // CONSTRAINTS (KEEP-APART / KEEP-TOGETHER)
  // =========================================================================
  router.get('/weddings/:weddingId/constraints', (req, res) => {
    const db = getDb();
    const constraints = (db.prepare('SELECT * FROM seating_constraints WHERE wedding_id = ?').all(req.params.weddingId) as Array<Record<string, unknown>>).map(mapConstraintRow);
    res.json({ constraints });
  });

  router.post('/weddings/:weddingId/constraints', requireRole('organizer'), (req, res) => {
    const { guestAId, guestBId, type = 'keep_apart', severity = 'hard', reason } = req.body;
    if (!guestAId || !guestBId || guestAId === guestBId) {
      res.status(400).json({ error: 'Select two distinct guests for a seating rule.' });
      return;
    }
    const db = getDb();
    const id = `cst_${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(`INSERT INTO seating_constraints (id, wedding_id, type, guest_a_id, guest_b_id, severity, reason, active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)`).run(
      id,
      req.params.weddingId,
      type,
      guestAId,
      guestBId,
      severity,
      reason || 'Added by organizer'
    );
    res.status(201).json({ id });
  });

  router.delete('/weddings/:weddingId/constraints/:constraintId', requireRole('organizer'), (req, res) => {
    const db = getDb();
    db.prepare('DELETE FROM seating_constraints WHERE id = ? AND wedding_id = ?').run(req.params.constraintId, req.params.weddingId);
    res.json({ deleted: true });
  });

  // =========================================================================
  // SMART SEATING, STEP FUNCTIONS PIPELINE, VERSIONING & MANUAL OVERRIDES
  // =========================================================================
  router.get('/weddings/:weddingId/seating/:eventId', (req, res) => {
    const db = getDb();
    const { weddingId, eventId } = req.params;
    const requestedVersionId = req.query.versionId ? String(req.query.versionId) : null;

    const versions = db
      .prepare('SELECT * FROM plan_versions WHERE wedding_id = ? AND event_id = ? ORDER BY version_number DESC')
      .all(weddingId, eventId) as Array<Record<string, unknown>>;

    const activeVersion = requestedVersionId
      ? versions.find((v) => String(v.id) === requestedVersionId)
      : versions.find((v) => v.status === 'draft') ?? versions.find((v) => v.status === 'approved') ?? versions[0];

    const elements = (db.prepare('SELECT * FROM venue_elements WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapElementRow);
    const guests = (db.prepare('SELECT * FROM guests WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapGuestRow);
    const households = (db.prepare('SELECT * FROM households WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapHouseholdRow);
    const constraints = (db.prepare('SELECT * FROM seating_constraints WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapConstraintRow);
    const runs = db
      .prepare('SELECT * FROM optimization_runs WHERE wedding_id = ? AND event_id = ? ORDER BY started_at DESC LIMIT 6')
      .all(weddingId, eventId) as Array<Record<string, unknown>>;

    let seatAssignments: SeatAssignment[] = [];
    if (activeVersion) {
      seatAssignments = (db.prepare('SELECT * FROM seat_assignments WHERE version_id = ?').all(String(activeVersion.id)) as Array<Record<string, unknown>>).map((r) => ({
        guestId: String(r.guest_id),
        householdId: String(r.household_id),
        eventId: String(r.event_id),
        tableId: String(r.table_id),
        seatIndex: Number(r.seat_index),
        isLocked: Boolean(r.is_locked),
        changedFromPrevious: Boolean(r.changed_from_previous),
        reasons: safeJsonParse<string[]>(r.reasons_json as string, []),
        scoreContribution: Number(r.score_contribution),
      }));
    }

    res.json({
      elements,
      guests,
      households,
      constraints,
      versions: versions.map((v) => ({
        id: String(v.id),
        versionNumber: Number(v.version_number),
        label: String(v.label),
        status: String(v.status),
        triggerType: String(v.trigger_type),
        summary: safeJsonParse<OptimizationSummary>(v.summary_json as string, {} as OptimizationSummary),
        feasibilityNotes: safeJsonParse<string[]>(v.feasibility_json as string, []),
        violations: safeJsonParse<ConstraintViolation[]>(v.violations_json as string, []),
        tableExplanations: safeJsonParse<TableExplanation[]>(v.table_explanations_json as string, []),
        diff: safeJsonParse<PlanDiffItem[]>(v.diff_json as string, []),
        notes: String(v.notes),
        createdBy: String(v.created_by),
        createdAt: String(v.created_at),
        approvedAt: v.approved_at ? String(v.approved_at) : null,
      })),
      activeVersionId: activeVersion ? String(activeVersion.id) : null,
      seatAssignments,
      runs: runs.map((r) => ({
        id: String(r.id),
        versionId: r.version_id ? String(r.version_id) : null,
        stateMachineArn: String(r.state_machine_arn),
        executionMode: String(r.execution_mode),
        status: String(r.status),
        triggerType: String(r.trigger_type),
        seed: Number(r.seed),
        steps: safeJsonParse<PipelineStepLog[]>(r.steps_json as string, []),
        startedAt: String(r.started_at),
        finishedAt: r.finished_at ? String(r.finished_at) : null,
      })),
    });
  });

  // Trigger real Step Functions optimization workflow
  router.post('/weddings/:weddingId/optimize/:eventId', requireRole('organizer'), (req: AuthedRequest, res) => {
    const db = getDb();
    const { weddingId, eventId } = req.params;
    const { weights, seed, preservePreviousMode, label } = req.body ?? {};
    const out = executeOptimizationPipeline({
      db,
      weddingId,
      eventId,
      triggerType: preservePreviousMode ? 'late_rsvp' : 'manual',
      actorName: req.user!.name,
      weights,
      seed: Number.isFinite(Number(seed)) ? Number(seed) : 20261220,
      preservePreviousMode: Boolean(preservePreviousMode),
      label,
      autoApprove: false,
    });
    logAudit(weddingId, req.user!.name, req.user!.role, 'RUN_OPTIMIZATION_PIPELINE', 'plan_version', out.versionId, {
      eventId,
      versionNumber: out.versionNumber,
      hardViolations: out.result.summary.hardViolationsCount,
    });
    res.json(out);
  });

  // Manual drag-and-drop move with strict server-side hard-constraint validation!
  router.post('/weddings/:weddingId/seating/versions/:versionId/move', requireRole('organizer'), (req: AuthedRequest, res) => {
    const { guestId, targetTableId, forceOverride } = req.body as { guestId: string; targetTableId: string; forceOverride?: boolean };
    const db = getDb();
    const { weddingId, versionId } = req.params;
    const ver = db.prepare('SELECT * FROM plan_versions WHERE id = ? AND wedding_id = ?').get(versionId, weddingId) as Record<string, unknown> | undefined;
    if (!ver) {
      res.status(404).json({ error: 'Plan version not found.' });
      return;
    }
    const eventId = String(ver.event_id);
    const tables = (db.prepare(`SELECT * FROM venue_elements WHERE wedding_id = ? AND kind = 'table'`).all(weddingId) as Array<Record<string, unknown>>).map(mapElementRow);
    const guests = (db.prepare('SELECT * FROM guests WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapGuestRow);
    const households = (db.prepare('SELECT * FROM households WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapHouseholdRow);
    const constraints = (db.prepare('SELECT * FROM seating_constraints WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapConstraintRow);

    const assignments = (db.prepare('SELECT * FROM seat_assignments WHERE version_id = ?').all(versionId) as Array<Record<string, unknown>>).map((r) => ({
      guestId: String(r.guest_id),
      householdId: String(r.household_id),
      eventId: String(r.event_id),
      tableId: String(r.table_id),
      seatIndex: Number(r.seat_index),
      isLocked: Boolean(r.is_locked),
      changedFromPrevious: Boolean(r.changed_from_previous),
      reasons: safeJsonParse<string[]>(r.reasons_json as string, []),
      scoreContribution: Number(r.score_contribution),
    }));

    const existing = assignments.find((a) => a.guestId === guestId);
    const guest = guests.find((g) => g.id === guestId);
    if (!guest) {
      res.status(404).json({ error: 'Guest not found.' });
      return;
    }
    if (existing?.isLocked && !forceOverride) {
      res.status(409).json({ error: `${guest.fullName} is locked. Unlock this seat before moving.` });
      return;
    }

    const proposed = assignments.filter((a) => a.guestId !== guestId);
    proposed.push({
      guestId,
      householdId: guest.householdId,
      eventId,
      tableId: targetTableId,
      seatIndex: proposed.filter((a) => a.tableId === targetTableId).length,
      isLocked: false,
      changedFromPrevious: true,
      reasons: ['Manually assigned by organizer.'],
      scoreContribution: 0,
    });

    const validation = validateSeatingPlan(eventId, guests, households, tables, constraints, proposed);
    if (validation.hardCount > 0 && !forceOverride) {
      res.status(422).json({
        error: 'Hard constraint violation prevented this move.',
        violations: validation.violations.filter((v) => v.severity === 'hard'),
      });
      return;
    }

    const seatIndex = proposed.filter((a) => a.tableId === targetTableId).length - 1;
    db.prepare(`
      INSERT INTO seat_assignments (version_id, event_id, guest_id, household_id, table_id, seat_index, is_locked, changed_from_previous, reasons_json, score_contribution)
      VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?, 0)
      ON CONFLICT(version_id, guest_id) DO UPDATE SET
        table_id = excluded.table_id,
        seat_index = excluded.seat_index,
        changed_from_previous = 1,
        reasons_json = excluded.reasons_json
    `).run(versionId, eventId, guestId, guest.householdId, targetTableId, seatIndex, JSON.stringify(['Manually assigned by organizer.']));

    db.prepare(`UPDATE plan_versions SET violations_json = ? WHERE id = ?`).run(JSON.stringify(validation.violations), versionId);
    logAudit(weddingId, req.user!.name, req.user!.role, 'MANUAL_MOVE_SEAT', 'guest', guestId, { targetTableId, hardViolations: validation.hardCount });
    res.json({ moved: true, violations: validation.violations });
  });

  // Toggle lock on a guest assignment
  router.post('/weddings/:weddingId/seating/versions/:versionId/lock', requireRole('organizer'), (req, res) => {
    const { guestId, locked } = req.body as { guestId: string; locked: boolean };
    const db = getDb();
    db.prepare(`UPDATE seat_assignments SET is_locked = ? WHERE version_id = ? AND guest_id = ?`).run(
      locked ? 1 : 0,
      req.params.versionId,
      guestId
    );
    res.json({ updated: true, guestId, locked });
  });

  // Approve & publish a draft version
  router.post('/weddings/:weddingId/seating/versions/:versionId/approve', requireRole('organizer'), (req: AuthedRequest, res) => {
    const db = getDb();
    const { weddingId, versionId } = req.params;
    const ver = db.prepare('SELECT * FROM plan_versions WHERE id = ? AND wedding_id = ?').get(versionId, weddingId) as Record<string, unknown> | undefined;
    if (!ver) {
      res.status(404).json({ error: 'Version not found.' });
      return;
    }
    const eventId = String(ver.event_id);
    const now = new Date().toISOString();
    db.prepare(`UPDATE plan_versions SET status = 'archived' WHERE wedding_id = ? AND event_id = ? AND status = 'approved'`).run(weddingId, eventId);
    db.prepare(`UPDATE plan_versions SET status = 'approved', approved_at = ? WHERE id = ?`).run(now, versionId);
    db.prepare(`INSERT INTO notifications (id, wedding_id, type, title, message, severity, is_read, link_path, created_at) VALUES (?, ?, 'plan_approved', ?, ?, 'info', 0, '/app/seating', ?)`).run(
      `notif_${crypto.randomUUID().slice(0, 10)}`,
      weddingId,
      `Plan v${String(ver.version_number)} approved & published`,
      `Coordinators now see the updated seating and slot plan for ${String(ver.label)}.`,
      now
    );
    logAudit(weddingId, req.user!.name, req.user!.role, 'APPROVE_PLAN', 'plan_version', versionId, { versionNumber: ver.version_number });
    res.json({ approved: true, versionId, approvedAt: now });
  });

  // Reject / discard a draft version
  router.delete('/weddings/:weddingId/seating/versions/:versionId', requireRole('organizer'), (req, res) => {
    const db = getDb();
    const ver = db.prepare('SELECT status FROM plan_versions WHERE id = ? AND wedding_id = ?').get(req.params.versionId, req.params.weddingId) as { status: string } | undefined;
    if (!ver || ver.status === 'approved') {
      res.status(400).json({ error: 'Only draft versions can be discarded.' });
      return;
    }
    db.prepare('DELETE FROM plan_versions WHERE id = ?').run(req.params.versionId);
    res.json({ deleted: true });
  });

  // =========================================================================
  // SIGNATURE DEMO: ONE-CLICK LATE RSVP (BHATIA FAMILY OF 4) + REOPTIMIZATION
  // =========================================================================
  router.post('/weddings/:weddingId/demo/late-rsvp', requireRole('organizer'), (req: AuthedRequest, res) => {
    const db = getDb();
    const weddingId = req.params.weddingId;
    const now = new Date().toISOString();
    const hhId = 'hh_late_bhatia';

    // Remove previous run of the demo family if re-running cleanly
    db.prepare('DELETE FROM households WHERE id = ?').run(hhId);

    db.prepare(`
      INSERT INTO households (id, wedding_id, name, family_group, side, city, primary_contact_name, primary_contact_phone, primary_contact_email, notes, is_late_rsvp, created_at)
      VALUES (?, ?, 'Bhatia Family (Late RSVP)', 'Groom Family VIP', 'groom', 'Chandigarh', 'Harpreet Bhatia', '+91 98000 99412', 'bhatia.late@example.invalid', 'Late RSVP confirming 4 guests including wheelchair-using grandmother requesting warm seating & Slot A lunch.', 1, ?)
    `).run(hhId, weddingId, now);

    const tok = generateInviteToken();
    db.prepare(`
      INSERT INTO invitations (id, wedding_id, household_id, token_hash, preview_token_hint, demo_plain_token, status, allow_plus_one, custom_message, expires_at, opened_at, submitted_at, delivery_channel, delivery_status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'submitted', 0, 'Urgent late RSVP link for the Bhatia Family.', ?, ?, ?, 'link_only', 'not_sent', ?)
    `).run(`inv_late_${crypto.randomUUID().slice(0, 6)}`, weddingId, hhId, tok.hash, tok.hint, tok.plain, new Date(Date.now() + 30 * 86400_000).toISOString(), now, now, now);

    const members = [
      { id: 'g_late_1', first: 'Savitri', last: 'Bhatia', rel: 'Grandmother', ageGroup: 'senior', age: 78, dietary: 'jain', wc: 1, warm: 1, quiet: 1, draught: 1, allergy: '' },
      { id: 'g_late_2', first: 'Harpreet', last: 'Bhatia', rel: 'Father', ageGroup: 'adult', age: 51, dietary: 'vegetarian', wc: 0, warm: 1, quiet: 0, draught: 0, allergy: '' },
      { id: 'g_late_3', first: 'Gurpreet', last: 'Bhatia', rel: 'Mother', ageGroup: 'adult', age: 47, dietary: 'jain', wc: 0, warm: 1, quiet: 0, draught: 0, allergy: 'Tree nuts' },
      { id: 'g_late_4', first: 'Kabir', last: 'Bhatia', rel: 'Son', ageGroup: 'child', age: 12, dietary: 'kids', wc: 0, warm: 0, quiet: 0, draught: 0, allergy: '' },
    ];

    const allEvents = [DEMO_EVENTS.ceremony, DEMO_EVENTS.lunch, DEMO_EVENTS.reception];
    for (const m of members) {
      db.prepare(`
        INSERT INTO guests (
          id, wedding_id, household_id, first_name, last_name, full_name, relationship, side,
          age_group, age, email, phone, rsvp_status, is_plus_one, dietary, allergies,
          needs_wheelchair, mobility_notes, prefers_warm, prefers_quiet, avoid_draught,
          preferred_table_type, preferred_language, special_notes, event_ids_json,
          check_in_status, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'groom', ?, ?, ?, '+91 98000 99412', 'late_confirmed', 0, ?, ?, ?, ?, ?, ?, ?, 'round', 'Punjabi', 'Late RSVP family — keep together near heater with wheelchair route.', ?, 'not_arrived', ?)
      `).run(
        m.id,
        weddingId,
        hhId,
        m.first,
        m.last,
        `${m.first} ${m.last}`,
        m.rel,
        m.ageGroup,
        m.age,
        `${m.first.toLowerCase()}.bhatia@example.invalid`,
        m.dietary,
        m.allergy,
        m.wc,
        m.wc ? 'Requires wheelchair access away from garden doors.' : '',
        m.warm,
        m.quiet,
        m.draught,
        JSON.stringify(allEvents),
        now
      );

      db.prepare(`
        INSERT INTO guest_event_preferences (
          id, wedding_id, guest_id, household_id, event_id, attending,
          first_choice_slot_id, second_choice_slot_id, third_choice_slot_id,
          flexible_timing, arrival_window, departure_window, notes
        ) VALUES (?, ?, ?, ?, ?, 1, 'slot_lunch_a', 'slot_lunch_b', 'slot_lunch_c', 0, '12:20–12:45', '14:30', 'Requested warm seating & early lunch for grandmother')
      `).run(`pref_late_${m.id}`, weddingId, m.id, hhId, DEMO_EVENTS.lunch);
    }

    db.prepare(`
      INSERT INTO rsvp_submissions (id, wedding_id, household_id, invitation_id, is_late, payload_json, submitted_at)
      VALUES (?, ?, ?, NULL, 1, ?, ?)
    `).run(`rsvp_late_${crypto.randomUUID().slice(0, 6)}`, weddingId, hhId, JSON.stringify({ household: 'Bhatia Family', members: members.length, requestedSlot: 'Slot A' }), now);

    // Run REAL Step Functions optimization pipeline in minimal-disruption repair mode!
    const pipelineOut = executeOptimizationPipeline({
      db,
      weddingId,
      eventId: DEMO_EVENTS.lunch,
      triggerType: 'late_rsvp',
      actorName: req.user!.name,
      seed: 20261220,
      preservePreviousMode: true,
      label: 'Late RSVP Proposal — Bhatia Family (+4 Guests)',
      autoApprove: false,
    });

    logAudit(weddingId, req.user!.name, req.user!.role, 'TRIGGER_LATE_RSVP_DEMO', 'household', hhId, {
      addedGuests: 4,
      proposedVersion: pipelineOut.versionNumber,
      movedExisting: pipelineOut.result.summary.movedGuestsCount,
    });

    res.json({
      householdName: 'Bhatia Family (Late RSVP)',
      addedGuests: members,
      inviteToken: tok.plain,
      pipeline: pipelineOut,
    });
  });

  // =========================================================================
  // CATERING SUMMARY
  // =========================================================================
  router.get('/weddings/:weddingId/catering', (req, res) => {
    const db = getDb();
    const weddingId = req.params.weddingId;
    const guests = (db.prepare('SELECT * FROM guests WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapGuestRow);
    const confirmed = guests.filter((g) => g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed');
    const tables = (db.prepare(`SELECT * FROM venue_elements WHERE wedding_id = ? AND kind = 'table'`).all(weddingId) as Array<Record<string, unknown>>).map(mapElementRow);
    const slots = (db.prepare('SELECT * FROM event_slots WHERE wedding_id = ? AND event_id = ? ORDER BY start_time').all(weddingId, DEMO_EVENTS.lunch) as Array<Record<string, unknown>>).map(mapSlotRow);
    const approvedLunch = db.prepare(`SELECT id FROM plan_versions WHERE wedding_id = ? AND event_id = ? AND status = 'approved' ORDER BY version_number DESC LIMIT 1`).get(weddingId, DEMO_EVENTS.lunch) as { id: string } | undefined;

    const totalsByDietary: Record<string, number> = {};
    const allergies: Array<{ guestId: string; fullName: string; allergy: string; dietary: string; tableName: string }> = [];

    const seatMap = new Map<string, string>();
    const tableNameMap = new Map(tables.map((t) => [t.id, t.name]));
    const slotMap = new Map<string, string>();
    if (approvedLunch) {
      for (const a of db.prepare('SELECT guest_id, table_id FROM seat_assignments WHERE version_id = ?').all(approvedLunch.id) as Array<{ guest_id: string; table_id: string }>) {
        seatMap.set(a.guest_id, a.table_id);
      }
      for (const s of db.prepare('SELECT guest_id, slot_id FROM slot_assignments WHERE version_id = ?').all(approvedLunch.id) as Array<{ guest_id: string; slot_id: string }>) {
        slotMap.set(s.guest_id, s.slot_id);
      }
    }

    for (const g of confirmed) {
      totalsByDietary[g.dietary] = (totalsByDietary[g.dietary] ?? 0) + 1;
      if (g.allergies) {
        allergies.push({
          guestId: g.id,
          fullName: g.fullName,
          allergy: g.allergies,
          dietary: g.dietary,
          tableName: tableNameMap.get(seatMap.get(g.id) ?? '') ?? 'Unassigned',
        });
      }
    }

    const bySlot = slots.map((s) => {
      const slotGuests = confirmed.filter((g) => slotMap.get(g.id) === s.id);
      const counts: Record<string, number> = {};
      for (const g of slotGuests) counts[g.dietary] = (counts[g.dietary] ?? 0) + 1;
      return { slotId: s.id, label: s.label, total: slotGuests.length, counts };
    });

    const byTable = tables.map((t) => {
      const tGuests = confirmed.filter((g) => seatMap.get(g.id) === t.id);
      const counts: Record<string, number> = {};
      for (const g of tGuests) counts[g.dietary] = (counts[g.dietary] ?? 0) + 1;
      return {
        tableId: t.id,
        tableName: t.name,
        total: tGuests.length,
        counts,
        allergyCount: tGuests.filter((g) => Boolean(g.allergies)).length,
      };
    });

    res.json({
      totalMeals: confirmed.length,
      totalsByDietary,
      allergies,
      bySlot,
      byTable,
      disclaimer:
        'Dietary counts are compiled from guest self-reports. Confirm severe allergy protocols directly with the venue catering chef prior to service.',
    });
  });

  // =========================================================================
  // COORDINATOR LIVE VIEW
  // =========================================================================
  router.get('/weddings/:weddingId/coordinator', (req, res) => {
    const db = getDb();
    const weddingId = req.params.weddingId;
    const guests = (db.prepare('SELECT * FROM guests WHERE wedding_id = ? AND rsvp_status IN ("confirmed","late_confirmed") ORDER BY full_name').all(weddingId) as Array<Record<string, unknown>>).map(mapGuestRow);
    const tables = (db.prepare(`SELECT * FROM venue_elements WHERE wedding_id = ? AND kind = 'table'`).all(weddingId) as Array<Record<string, unknown>>).map(mapElementRow);
    const slots = (db.prepare('SELECT * FROM event_slots WHERE wedding_id = ? AND event_id = ? ORDER BY start_time').all(weddingId, DEMO_EVENTS.lunch) as Array<Record<string, unknown>>).map(mapSlotRow);
    const approved = db.prepare(`SELECT * FROM plan_versions WHERE wedding_id = ? AND event_id = ? AND status = 'approved' ORDER BY version_number DESC LIMIT 1`).get(weddingId, DEMO_EVENTS.lunch) as Record<string, unknown> | undefined;

    const tableMap = new Map(tables.map((t) => [t.id, t.name]));
    const slotLabelMap = new Map(slots.map((s) => [s.id, s.label]));
    const seatByGuest = new Map<string, string>();
    const slotByGuest = new Map<string, string>();

    if (approved) {
      for (const a of db.prepare('SELECT guest_id, table_id FROM seat_assignments WHERE version_id = ?').all(String(approved.id)) as Array<{ guest_id: string; table_id: string }>) {
        seatByGuest.set(a.guest_id, tableMap.get(a.table_id) ?? a.table_id);
      }
      for (const s of db.prepare('SELECT guest_id, slot_id FROM slot_assignments WHERE version_id = ?').all(String(approved.id)) as Array<{ guest_id: string; slot_id: string }>) {
        slotByGuest.set(s.guest_id, slotLabelMap.get(s.slot_id) ?? s.slot_id);
      }
    }

    const checkInStats = {
      not_arrived: guests.filter((g) => g.checkInStatus === 'not_arrived').length,
      arrived: guests.filter((g) => g.checkInStatus === 'arrived').length,
      seated: guests.filter((g) => g.checkInStatus === 'seated').length,
      checked_out: guests.filter((g) => g.checkInStatus === 'checked_out').length,
    };

    res.json({
      approvedPlanLabel: approved ? String(approved.label) : 'No approved plan yet',
      approvedAt: approved?.approved_at ? String(approved.approved_at) : null,
      checkInStats,
      guests: guests.map((g) => ({
        id: g.id,
        fullName: g.fullName,
        side: g.side,
        dietary: g.dietary,
        allergies: g.allergies,
        needsWheelchair: g.needsWheelchair,
        prefersWarm: g.prefersWarm,
        checkInStatus: g.checkInStatus,
        checkedInAt: g.checkedInAt,
        tableName: seatByGuest.get(g.id) ?? 'Unassigned',
        slotLabel: slotByGuest.get(g.id) ?? 'Open',
      })),
    });
  });

  // =========================================================================
  // REPORTS & CSV EXPORTS
  // =========================================================================
  router.get('/weddings/:weddingId/reports/:type/csv', (req: AuthedRequest, res) => {
    const db = getDb();
    const { weddingId, type } = req.params;
    const guests = (db.prepare('SELECT * FROM guests WHERE wedding_id = ? ORDER BY full_name').all(weddingId) as Array<Record<string, unknown>>).map(mapGuestRow);
    const households = (db.prepare('SELECT * FROM households WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapHouseholdRow);
    const tables = (db.prepare(`SELECT * FROM venue_elements WHERE wedding_id = ? AND kind = 'table'`).all(weddingId) as Array<Record<string, unknown>>).map(mapElementRow);
    const hhMap = new Map(households.map((h) => [h.id, h]));
    const tableMap = new Map(tables.map((t) => [t.id, t.name]));
    const approved = db.prepare(`SELECT id FROM plan_versions WHERE wedding_id = ? AND event_id = ? AND status = 'approved' ORDER BY version_number DESC LIMIT 1`).get(weddingId, DEMO_EVENTS.lunch) as { id: string } | undefined;
    const seatByGuest = new Map<string, string>();
    const slotByGuest = new Map<string, string>();
    const slotLabels = new Map(
      (db.prepare('SELECT id, label FROM event_slots WHERE wedding_id = ?').all(weddingId) as Array<{ id: string; label: string }>).map((r) => [r.id, r.label])
    );

    if (approved) {
      for (const a of db.prepare('SELECT guest_id, table_id FROM seat_assignments WHERE version_id = ?').all(approved.id) as Array<{ guest_id: string; table_id: string }>) {
        seatByGuest.set(a.guest_id, tableMap.get(a.table_id) ?? a.table_id);
      }
      for (const s of db.prepare('SELECT guest_id, slot_id FROM slot_assignments WHERE version_id = ?').all(approved.id) as Array<{ guest_id: string; slot_id: string }>) {
        slotByGuest.set(s.guest_id, slotLabels.get(s.slot_id) ?? s.slot_id);
      }
    }

    let headers: string[] = [];
    let rows: Array<Array<unknown>> = [];

    if (type === 'accessibility') {
      headers = ['Guest Name', 'Household', 'Wheelchair Required', 'Prefers Warm', 'Avoid Draught', 'Assigned Table', 'Mobility Notes'];
      rows = guests
        .filter((g) => g.needsWheelchair || g.ageGroup === 'senior' || g.prefersWarm)
        .map((g) => [g.fullName, hhMap.get(g.householdId)?.name, g.needsWheelchair ? 'Yes' : 'No', g.prefersWarm ? 'Yes' : 'No', g.avoidDraught ? 'Yes' : 'No', seatByGuest.get(g.id) ?? 'Unassigned', g.mobilityNotes]);
    } else if (type === 'dietary') {
      headers = ['Guest Name', 'Household', 'Dietary', 'Allergies', 'Lunch Slot', 'Assigned Table'];
      rows = guests
        .filter((g) => g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed')
        .map((g) => [g.fullName, hhMap.get(g.householdId)?.name, g.dietary, g.allergies, slotByGuest.get(g.id) ?? 'Open', seatByGuest.get(g.id) ?? 'Unassigned']);
    } else if (type === 'invitations') {
      const invs = db.prepare(`SELECT i.*, h.name AS hh_name, h.side, h.city FROM invitations i JOIN households h ON h.id = i.household_id WHERE i.wedding_id = ?`).all(weddingId) as Array<Record<string, unknown>>;
      headers = ['Household', 'Side', 'City', 'Status', 'Opened At', 'Submitted At', 'Expires At'];
      rows = invs.map((i) => [i.hh_name, i.side, i.city, i.status, i.opened_at ?? '', i.submitted_at ?? '', i.expires_at]);
    } else if (type === 'unassigned') {
      headers = ['Guest Name', 'Household', 'RSVP Status', 'Wheelchair', 'Dietary'];
      rows = guests
        .filter((g) => (g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed') && !seatByGuest.has(g.id))
        .map((g) => [g.fullName, hhMap.get(g.householdId)?.name, g.rsvpStatus, g.needsWheelchair ? 'Yes' : 'No', g.dietary]);
    } else {
      headers = ['Guest Name', 'Household', 'Side', 'Age Group', 'RSVP Status', 'Assigned Table', 'Lunch Slot', 'Dietary', 'Allergies', 'Wheelchair', 'Warm Zone'];
      rows = guests.map((g) => [
        g.fullName,
        hhMap.get(g.householdId)?.name,
        g.side,
        g.ageGroup,
        g.rsvpStatus,
        seatByGuest.get(g.id) ?? 'Unassigned',
        slotByGuest.get(g.id) ?? 'Open',
        g.dietary,
        g.allergies,
        g.needsWheelchair ? 'Yes' : 'No',
        g.prefersWarm ? 'Yes' : 'No',
      ]);
    }

    const csv = [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n');
    const fileName = `shaadiflow-${type}-${new Date().toISOString().slice(0, 10)}.csv`;

    db.prepare(`INSERT INTO export_records (id, wedding_id, report_type, format, file_name, row_count, generated_by, storage_mode, created_at) VALUES (?, ?, ?, 'csv', ?, ?, ?, 'local_stream', ?)`).run(
      `exp_${crypto.randomUUID().slice(0, 8)}`,
      weddingId,
      type,
      fileName,
      rows.length,
      req.user!.name,
      new Date().toISOString()
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(csv);
  });

  // =========================================================================
  // SETTINGS, AUDIT LOG, NOTIFICATIONS & DEMO RESET
  // =========================================================================
  router.get('/weddings/:weddingId/settings', requireRole('organizer'), (req, res) => {
    const db = getDb();
    const weddingId = req.params.weddingId;
    const wedding = db.prepare('SELECT * FROM weddings WHERE id = ?').get(weddingId);
    const auditLogs = db.prepare('SELECT * FROM audit_logs WHERE wedding_id = ? ORDER BY created_at DESC LIMIT 30').all(weddingId);
    const exports = db.prepare('SELECT * FROM export_records WHERE wedding_id = ? ORDER BY created_at DESC LIMIT 20').all(weddingId);
    const coordinators = db.prepare(`
      SELECT u.id, u.name, u.email, m.role, m.permissions_json
      FROM wedding_members m JOIN users u ON u.id = m.user_id
      WHERE m.wedding_id = ?
    `).all(weddingId);
    res.json({ wedding, auditLogs, exports, coordinators, awsStatus: getAwsRuntimeStatus() });
  });

  router.post('/weddings/:weddingId/notifications/read-all', (req, res) => {
    const db = getDb();
    db.prepare('UPDATE notifications SET is_read = 1 WHERE wedding_id = ?').run(req.params.weddingId);
    res.json({ ok: true });
  });

  router.post('/weddings/:weddingId/demo/reset', requireRole('organizer'), (_req, res) => {
    const db = getDb();
    const out = seedDemoDatabase(db, true);
    res.json({ reset: true, guestCount: out.guestCount });
  });

  return router;
}
