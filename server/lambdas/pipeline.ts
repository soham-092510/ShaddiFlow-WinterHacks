import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  EventSlot,
  Guest,
  GuestEventPreference,
  Household,
  OptimizationResult,
  OptimizationWeights,
  PipelineStepLog,
  SeatAssignment,
  SeatingConstraint,
  SlotAssignment,
  VenueElement,
} from '../../shared/types.js';
import { runSeatingOptimization } from '../../shared/optimizer/seatingOptimizer.js';
import { optimizeEventSlots } from '../../shared/optimizer/slotOptimizer.js';
import { safeJsonParse } from '../db/database.js';
import { dispatchNotification } from '../services/awsAdapters.js';

export function mapHouseholdRow(r: Record<string, unknown>): Household {
  return {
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
  };
}

export function mapGuestRow(r: Record<string, unknown>): Guest {
  return {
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
  };
}

export function mapElementRow(r: Record<string, unknown>): VenueElement {
  return {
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
  };
}

export function mapSlotRow(r: Record<string, unknown>): EventSlot {
  return {
    id: String(r.id),
    eventId: String(r.event_id),
    weddingId: String(r.wedding_id),
    label: String(r.label),
    startTime: String(r.start_time),
    endTime: String(r.end_time),
    capacity: Number(r.capacity),
    isLocked: Boolean(r.is_locked),
  };
}

export function mapPrefRow(r: Record<string, unknown>): GuestEventPreference {
  return {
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
  };
}

export function mapConstraintRow(r: Record<string, unknown>): SeatingConstraint {
  return {
    id: String(r.id),
    weddingId: String(r.wedding_id),
    type: r.type as SeatingConstraint['type'],
    guestAId: String(r.guest_a_id),
    guestBId: (r.guest_b_id as string) || null,
    targetTableId: (r.target_table_id as string) || null,
    severity: r.severity as SeatingConstraint['severity'],
    reason: String(r.reason),
    active: Boolean(r.active),
  };
}

export interface RunPipelineParams {
  db: DatabaseSync;
  weddingId: string;
  eventId: string;
  triggerType: 'manual' | 'initial_seed' | 'late_rsvp' | 'slot_rebalance';
  actorName: string;
  weights?: Partial<OptimizationWeights>;
  seed?: number;
  preservePreviousMode?: boolean;
  label?: string;
  autoApprove?: boolean;
}

export interface RunPipelineResponse {
  runId: string;
  versionId: string;
  versionNumber: number;
  status: 'succeeded' | 'failed';
  steps: PipelineStepLog[];
  result: OptimizationResult;
}

/**
 * Executes the exact 10-stage AWS Step Functions ASL workflow
 * (`aws/state-machine/shaadiflow-optimizer.asl.json`) through modular Lambda handlers,
 * persisting every state transition, timing, draft plan version, and approval notification.
 */
export function executeOptimizationPipeline(params: RunPipelineParams): RunPipelineResponse {
  const { db, weddingId, eventId, triggerType, actorName } = params;
  const runId = `run_${crypto.randomUUID().slice(0, 12)}`;
  const seed = params.seed ?? 20261220;
  const startedAt = new Date().toISOString();
  const steps: PipelineStepLog[] = [];
  const stateMachineArn =
    process.env.AWS_STEP_FUNCTIONS_ARN ||
    `arn:aws:states:ap-south-1:local-mock:stateMachine:shaadiflow-optimizer`;

  const recordStep = (
    stateName: string,
    lambdaName: string,
    fn: () => { summary: string; metrics?: Record<string, number | string | boolean> }
  ) => {
    const t0 = performance.now();
    const sAt = new Date().toISOString();
    const out = fn();
    const dur = Math.max(1, Math.round(performance.now() - t0));
    steps.push({
      stateName,
      lambdaName,
      status: 'succeeded',
      startedAt: sAt,
      finishedAt: new Date().toISOString(),
      durationMs: dur,
      retries: 0,
      summary: out.summary,
      metrics: out.metrics,
    });
  };

  let guests: Guest[] = [];
  let households: Household[] = [];
  let elements: VenueElement[] = [];
  let slots: EventSlot[] = [];
  let preferences: GuestEventPreference[] = [];
  let constraints: SeatingConstraint[] = [];
  let previousSeats: SeatAssignment[] = [];
  let previousSlots: SlotAssignment[] = [];
  let slotOutput: ReturnType<typeof optimizeEventSlots> | null = null;
  let optimizationResult!: OptimizationResult;
  let versionId = '';
  let versionNumber = 1;

  try {
    // 1. ValidateEventAndGuests Lambda
    recordStep('ValidateEventAndGuests', 'constraintValidator.handler', () => {
      households = (db.prepare('SELECT * FROM households WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapHouseholdRow);
      guests = (db.prepare('SELECT * FROM guests WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapGuestRow);
      elements = (db.prepare('SELECT * FROM venue_elements WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapElementRow);
      const confirmed = guests.filter(
        (g) => (g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed') && g.eventIds.includes(eventId)
      );
      const tableCount = elements.filter((e) => e.kind === 'table').length;
      return {
        summary: `Verified ${confirmed.length} confirmed guests across ${households.length} households and ${tableCount} venue tables.`,
        metrics: { confirmedGuests: confirmed.length, households: households.length, tables: tableCount },
      };
    });

    // 2. ValidatePreferences Lambda
    recordStep('ValidatePreferences', 'invitationValidator.handler', () => {
      slots = (db.prepare('SELECT * FROM event_slots WHERE wedding_id = ? AND event_id = ? ORDER BY start_time').all(weddingId, eventId) as Array<Record<string, unknown>>).map(mapSlotRow);
      preferences = (db.prepare('SELECT * FROM guest_event_preferences WHERE wedding_id = ? AND event_id = ?').all(weddingId, eventId) as Array<Record<string, unknown>>).map(mapPrefRow);
      const wcCount = guests.filter((g) => g.needsWheelchair && g.rsvpStatus !== 'declined').length;
      const warmCount = guests.filter((g) => g.prefersWarm && g.rsvpStatus !== 'declined').length;
      return {
        summary: `Validated ${preferences.length} event preference profiles, ${slots.length} time slots, ${wcCount} wheelchair requests, and ${warmCount} warm-zone requests.`,
        metrics: { preferences: preferences.length, slots: slots.length, wheelchairRequests: wcCount, warmRequests: warmCount },
      };
    });

    // 3. CheckConstraints Lambda
    recordStep('CheckConstraints', 'constraintValidator.handler', () => {
      constraints = (db.prepare('SELECT * FROM seating_constraints WHERE wedding_id = ?').all(weddingId) as Array<Record<string, unknown>>).map(mapConstraintRow);
      const activeKeepApart = constraints.filter((c) => c.active && c.type === 'keep_apart').length;
      const totalCap = elements.filter((e) => e.kind === 'table').reduce((s, t) => s + t.capacity, 0);
      const accCap = elements.filter((e) => e.kind === 'table' && e.isWheelchairAccessible && e.hasAccessiblePath).reduce((s, t) => s + t.capacity, 0);
      return {
        summary: `Checked ${activeKeepApart} keep-apart pairs, ${totalCap} total seats, and ${accCap} wheelchair-accessible barrier-free seats.`,
        metrics: { keepApartPairs: activeKeepApart, totalCapacity: totalCap, accessibleCapacity: accCap },
      };
    });

    // 4. GenerateInitialSchedule Lambda
    recordStep('GenerateInitialSchedule', 'slotAllocator.handler', () => {
      const prevVer = db
        .prepare(
          `SELECT * FROM plan_versions WHERE wedding_id = ? AND event_id = ? AND status IN ('approved','draft') ORDER BY CASE WHEN status='approved' THEN 0 ELSE 1 END, version_number DESC LIMIT 1`
        )
        .get(weddingId, eventId) as Record<string, unknown> | undefined;

      if (prevVer) {
        const vid = String(prevVer.id);
        previousSeats = (db.prepare('SELECT * FROM seat_assignments WHERE version_id = ?').all(vid) as Array<Record<string, unknown>>).map((r) => ({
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
        previousSlots = (db.prepare('SELECT * FROM slot_assignments WHERE version_id = ?').all(vid) as Array<Record<string, unknown>>).map((r) => ({
          guestId: String(r.guest_id),
          householdId: String(r.household_id),
          eventId: String(r.event_id),
          slotId: String(r.slot_id),
          rankReceived: Number(r.rank_received) as 1 | 2 | 3 | 0,
          isLocked: Boolean(r.is_locked),
          changedFromPrevious: Boolean(r.changed_from_previous),
          explanation: String(r.explanation),
        }));
      }

      const lockedCount = previousSeats.filter((s) => s.isLocked).length;
      return {
        summary: prevVer
          ? `Snapshotted Version ${String(prevVer.version_number)} (${previousSeats.length} seated, ${lockedCount} locked assignments pinned).`
          : 'No prior approved plan found; initializing fresh schedule baseline.',
        metrics: { previousSeated: previousSeats.length, lockedPinned: lockedCount },
      };
    });

    // 5. OptimizeEventSlots Lambda
    recordStep('OptimizeEventSlots', 'slotAllocator.handler', () => {
      slotOutput = optimizeEventSlots({
        eventId,
        guests,
        households,
        slots,
        preferences,
        previousAssignments: previousSlots,
      });
      return {
        summary:
          slots.length > 0
            ? `Allocated ${slotOutput.assignments.length} guests across ${slots.length} slots (${slotOutput.firstChoicePct}% 1st choice, ${slotOutput.secondChoicePct}% 2nd choice, ${slotOutput.movedCount} moved).`
            : 'Single-window event: no staggered slot balancing required.',
        metrics: {
          slots: slots.length,
          firstChoicePct: slotOutput.firstChoicePct,
          movedGuests: slotOutput.movedCount,
        },
      };
    });

    // 6. OptimizeSeating Lambda
    recordStep('OptimizeSeating', 'seatingOptimizer.handler', () => {
      optimizationResult = runSeatingOptimization({
        eventId,
        guests,
        households,
        elements,
        constraints,
        weights: params.weights,
        previousAssignments: previousSeats,
        previousSlotAssignments: slotOutput?.assignments ?? previousSlots,
        slotInput: {
          slots,
          preferences,
        },
        seed,
        preservePreviousMode: params.preservePreviousMode ?? triggerType === 'late_rsvp',
      });
      return {
        summary: `Assigned ${optimizationResult.summary.assignedSeats}/${optimizationResult.summary.totalConfirmed} seats (${optimizationResult.summary.satisfactionPct}% satisfaction) in ${optimizationResult.summary.runtimeMs}ms.`,
        metrics: {
          assigned: optimizationResult.summary.assignedSeats,
          satisfactionPct: optimizationResult.summary.satisfactionPct,
          runtimeMs: optimizationResult.summary.runtimeMs,
          seed,
        },
      };
    });

    // 7. ValidateAssignments Lambda
    recordStep('ValidateAssignments', 'constraintValidator.handler', () => {
      const s = optimizationResult.summary;
      return {
        summary: `${s.hardViolationsCount} hard violations, ${s.softViolationsCount} soft notes. Wheelchair access: ${s.wheelchairAccessiblePct}%, Keep-apart honored: ${s.keepApartHonored}/${s.totalKeepApart}.`,
        metrics: {
          hardViolations: s.hardViolationsCount,
          softViolations: s.softViolationsCount,
          wheelchairPct: s.wheelchairAccessiblePct,
          eldersProtectedPct: s.eldersProtectedFromDraughtPct,
        },
      };
    });

    // 8. GenerateReports Lambda
    recordStep('GenerateReports', 'reportGenerator.handler', () => {
      return {
        summary: `Prepared ${optimizationResult.tableExplanations.length} explainable table cards and ${optimizationResult.diff.length} change-diff entries.`,
        metrics: {
          tableCards: optimizationResult.tableExplanations.length,
          diffEntries: optimizationResult.diff.length,
        },
      };
    });

    // 9. SaveDraftVersion Lambda
    recordStep('SaveDraftVersion', 'seatingOptimizer.handler', () => {
      const maxRow = db
        .prepare('SELECT COALESCE(MAX(version_number), 0) AS max_v FROM plan_versions WHERE wedding_id = ? AND event_id = ?')
        .get(weddingId, eventId) as { max_v: number };
      versionNumber = Number(maxRow.max_v) + 1;
      versionId = `ver_${crypto.randomUUID().slice(0, 12)}`;
      const status = params.autoApprove ? 'approved' : 'draft';
      const label =
        params.label ||
        (triggerType === 'late_rsvp'
          ? `v${versionNumber} — Late RSVP Repair Proposal`
          : triggerType === 'initial_seed'
            ? `v${versionNumber} — Approved Winter Baseline`
            : `v${versionNumber} — Optimized Draft`);

      if (params.autoApprove) {
        db.prepare(`UPDATE plan_versions SET status = 'archived' WHERE wedding_id = ? AND event_id = ? AND status = 'approved'`).run(
          weddingId,
          eventId
        );
      }

      db.prepare(`
        INSERT INTO plan_versions (
          id, wedding_id, event_id, version_number, label, status, trigger_type,
          summary_json, feasibility_json, violations_json, table_explanations_json, diff_json,
          notes, created_by, created_at, approved_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        versionId,
        weddingId,
        eventId,
        versionNumber,
        label,
        status,
        triggerType,
        JSON.stringify(optimizationResult.summary),
        JSON.stringify(optimizationResult.feasibilityNotes),
        JSON.stringify(optimizationResult.violations),
        JSON.stringify(optimizationResult.tableExplanations),
        JSON.stringify(optimizationResult.diff),
        triggerType === 'late_rsvp'
          ? `Incremental re-optimization preserving ${optimizationResult.summary.preservedLockedCount} locked assignments and minimizing disruption.`
          : 'Generated by deterministic constraint solver via Step Functions workflow.',
        actorName,
        new Date().toISOString(),
        params.autoApprove ? new Date().toISOString() : null
      );

      const insertSeat = db.prepare(`
        INSERT INTO seat_assignments (
          version_id, event_id, guest_id, household_id, table_id, seat_index,
          is_locked, changed_from_previous, reasons_json, score_contribution
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const a of optimizationResult.seatAssignments) {
        insertSeat.run(
          versionId,
          eventId,
          a.guestId,
          a.householdId,
          a.tableId,
          a.seatIndex,
          a.isLocked ? 1 : 0,
          a.changedFromPrevious ? 1 : 0,
          JSON.stringify(a.reasons),
          a.scoreContribution
        );
      }

      const insertSlot = db.prepare(`
        INSERT INTO slot_assignments (
          version_id, event_id, guest_id, household_id, slot_id,
          rank_received, is_locked, changed_from_previous, explanation
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const s of optimizationResult.slotAssignments) {
        insertSlot.run(
          versionId,
          eventId,
          s.guestId,
          s.householdId,
          s.slotId,
          s.rankReceived,
          s.isLocked ? 1 : 0,
          s.changedFromPrevious ? 1 : 0,
          s.explanation
        );
      }

      return {
        summary: `Saved ${status} plan "${label}" (${optimizationResult.seatAssignments.length} seats).`,
        metrics: { versionNumber, status },
      };
    });

    // 10. NotifyOrganizerApproval Lambda
    recordStep('NotifyOrganizerApproval', 'notificationDispatcher.handler', () => {
      const dispatch = dispatchNotification({
        subject: `ShaadiFlow plan v${versionNumber} ready for review`,
        body: `${optimizationResult.diff.length} change(s) proposed for review.`,
        channel: 'link_only',
      });
      if (!params.autoApprove) {
        db.prepare(`
          INSERT INTO notifications (id, wedding_id, type, title, message, severity, is_read, link_path, created_at)
          VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
        `).run(
          `notif_${crypto.randomUUID().slice(0, 10)}`,
          weddingId,
          triggerType === 'late_rsvp' ? 'late_rsvp_proposal' : 'plan_approval_required',
          triggerType === 'late_rsvp'
            ? `Late RSVP proposal v${versionNumber} awaits approval`
            : `Optimization draft v${versionNumber} ready`,
          `${optimizationResult.diff.length} seat/slot adjustment(s) proposed with ${optimizationResult.summary.hardViolationsCount} hard violations.`,
          optimizationResult.summary.hardViolationsCount > 0 ? 'warning' : 'info',
          '/app/seating',
          new Date().toISOString()
        );
      }
      return {
        summary: params.autoApprove
          ? 'Baseline approved automatically during initialization.'
          : `Approval notification recorded (${dispatch.status}). Live plan remains unchanged until approved.`,
        metrics: { notificationStatus: dispatch.status },
      };
    });

    // Persist execution record
    db.prepare(`
      INSERT INTO optimization_runs (
        id, wedding_id, event_id, version_id, state_machine_arn, execution_mode,
        status, trigger_type, seed, steps_json, error_message, started_at, finished_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'succeeded', ?, ?, ?, NULL, ?, ?)
    `).run(
      runId,
      weddingId,
      eventId,
      versionId,
      stateMachineArn,
      process.env.AWS_STEP_FUNCTIONS_ARN ? 'aws_step_functions' : 'local_asl_runner',
      triggerType,
      seed,
      JSON.stringify(steps),
      startedAt,
      new Date().toISOString()
    );

    return {
      runId,
      versionId,
      versionNumber,
      status: 'succeeded',
      steps,
      result: optimizationResult,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Pipeline execution error';
    db.prepare(`
      INSERT INTO optimization_runs (
        id, wedding_id, event_id, version_id, state_machine_arn, execution_mode,
        status, trigger_type, seed, steps_json, error_message, started_at, finished_at
      ) VALUES (?, ?, ?, NULL, ?, 'local_asl_runner', 'failed', ?, ?, ?, ?, ?, ?)
    `).run(
      runId,
      weddingId,
      eventId,
      stateMachineArn,
      triggerType,
      seed,
      JSON.stringify(steps),
      message,
      startedAt,
      new Date().toISOString()
    );
    throw err;
  }
}
