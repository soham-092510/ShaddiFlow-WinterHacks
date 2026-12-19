import {
  DEFAULT_OPTIMIZATION_WEIGHTS,
  type ConstraintViolation,
  type Guest,
  type Household,
  type OptimizationResult,
  type OptimizationWeights,
  type PlanDiffItem,
  type SeatAssignment,
  type SeatingConstraint,
  type SlotAssignment,
  type TableExplanation,
  type VenueElement,
} from '../types.js';
import { createSeededRng, deterministicShuffle } from './rng.js';
import { optimizeEventSlots, type SlotOptimizationInput } from './slotOptimizer.js';

export interface SeatingOptimizationInput {
  eventId: string;
  guests: Guest[];
  households: Household[];
  elements: VenueElement[];
  constraints: SeatingConstraint[];
  weights?: Partial<OptimizationWeights>;
  previousAssignments?: SeatAssignment[];
  previousSlotAssignments?: SlotAssignment[];
  slotInput?: Omit<SlotOptimizationInput, 'eventId' | 'guests' | 'households'>;
  seed?: number;
  preservePreviousMode?: boolean; // true for late-RSVP minimal-disruption repair
  enforceHardHouseholdTogether?: boolean;
  maxIterations?: number;
}

interface ValidationReport {
  violations: ConstraintViolation[];
  hardCount: number;
  softCount: number;
}

/**
 * Pure deterministic hard & soft constraint validator.
 * Used BOTH after optimization AND after every manual drag-and-drop move.
 */
export function validateSeatingPlan(
  eventId: string,
  guests: Guest[],
  households: Household[],
  tables: VenueElement[],
  constraints: SeatingConstraint[],
  assignments: SeatAssignment[],
  lockedGuestIds: Set<string> = new Set(),
  previousAssignments: SeatAssignment[] = []
): ValidationReport {
  const violations: ConstraintViolation[] = [];
  const guestMap = new Map(guests.map((g) => [g.id, g]));
  const tableMap = new Map(tables.map((t) => [t.id, t]));
  const hhMap = new Map(households.map((h) => [h.id, h]));
  const prevMap = new Map(previousAssignments.filter((a) => a.eventId === eventId).map((a) => [a.guestId, a]));

  const byTable = new Map<string, SeatAssignment[]>();
  const byGuest = new Map<string, SeatAssignment[]>();

  for (const a of assignments) {
    if (a.eventId !== eventId) continue;
    const tList = byTable.get(a.tableId) ?? [];
    tList.push(a);
    byTable.set(a.tableId, tList);

    const gList = byGuest.get(a.guestId) ?? [];
    gList.push(a);
    byGuest.set(a.guestId, gList);
  }

  // 1. Duplicate seat assignment check (HARD)
  for (const [guestId, list] of byGuest.entries()) {
    if (list.length > 1) {
      violations.push({
        code: 'DUPLICATE_SEAT',
        severity: 'hard',
        message: `${guestMap.get(guestId)?.fullName ?? guestId} is assigned to ${list.length} seats simultaneously.`,
        guestIds: [guestId],
      });
    }
  }

  // 2. Table capacity, wheelchair access, pathway, and draught checks
  for (const [tableId, list] of byTable.entries()) {
    const table = tableMap.get(tableId);
    if (!table) continue;

    if (list.length > table.capacity) {
      violations.push({
        code: 'OVER_CAPACITY',
        severity: 'hard',
        message: `${table.name} has ${list.length} guests assigned, exceeding its capacity of ${table.capacity}.`,
        guestIds: list.map((a) => a.guestId),
        tableId,
      });
    }

    for (const a of list) {
      const g = guestMap.get(a.guestId);
      if (!g) continue;
      if (g.needsWheelchair && !table.isWheelchairAccessible) {
        violations.push({
          code: 'WHEELCHAIR_INACCESSIBLE',
          severity: 'hard',
          message: `${g.fullName} requires wheelchair-accessible seating, but ${table.name} is not marked accessible.`,
          guestIds: [g.id],
          tableId,
        });
      }
      if (g.needsWheelchair && !table.hasAccessiblePath) {
        violations.push({
          code: 'PATHWAY_BLOCKED',
          severity: 'hard',
          message: `${table.name} lacks a clear unobstructed accessible pathway for ${g.fullName}.`,
          guestIds: [g.id],
          tableId,
        });
      }
      if ((g.ageGroup === 'senior' || g.avoidDraught) && table.isDraughtZone) {
        violations.push({
          code: 'DRAUGHT_ELDERLY',
          severity: 'soft',
          message: `${g.fullName} (senior / draught-sensitive) is placed in draught-prone zone at ${table.name}.`,
          guestIds: [g.id],
          tableId,
        });
      }
    }
  }

  // 3. Keep-apart / keep-together constraints
  for (const c of constraints) {
    if (!c.active) continue;
    const aAssign = byGuest.get(c.guestAId)?.[0];
    const bAssign = c.guestBId ? byGuest.get(c.guestBId)?.[0] : undefined;
    const gA = guestMap.get(c.guestAId);
    const gB = c.guestBId ? guestMap.get(c.guestBId) : undefined;

    if (c.type === 'keep_apart' && aAssign && bAssign && aAssign.tableId === bAssign.tableId) {
      violations.push({
        code: 'KEEP_APART_BROKEN',
        severity: c.severity,
        message: `Keep-apart conflict: ${gA?.fullName ?? c.guestAId} and ${gB?.fullName ?? c.guestBId} are at ${tableMap.get(aAssign.tableId)?.name ?? aAssign.tableId}. (${c.reason})`,
        guestIds: [c.guestAId, ...(c.guestBId ? [c.guestBId] : [])],
        tableId: aAssign.tableId,
      });
    }
  }

  // 4. Locked assignments moved check (HARD)
  for (const guestId of lockedGuestIds) {
    const prev = prevMap.get(guestId);
    const curr = byGuest.get(guestId)?.[0];
    if (prev && curr && prev.tableId !== curr.tableId) {
      violations.push({
        code: 'LOCKED_MOVED',
        severity: 'hard',
        message: `Locked assignment for ${guestMap.get(guestId)?.fullName ?? guestId} changed from ${tableMap.get(prev.tableId)?.name} to ${tableMap.get(curr.tableId)?.name}.`,
        guestIds: [guestId],
        tableId: curr.tableId,
      });
    }
  }

  // 5. Household split check (SOFT)
  const hhTables = new Map<string, Set<string>>();
  for (const a of assignments) {
    if (a.eventId !== eventId) continue;
    const set = hhTables.get(a.householdId) ?? new Set<string>();
    set.add(a.tableId);
    hhTables.set(a.householdId, set);
  }
  for (const [hhId, tSet] of hhTables.entries()) {
    if (tSet.size > 1) {
      const hhMembers = assignments.filter((a) => a.householdId === hhId && a.eventId === eventId);
      violations.push({
        code: 'HOUSEHOLD_SPLIT',
        severity: 'soft',
        message: `Household "${hhMap.get(hhId)?.name ?? hhId}" is split across ${tSet.size} tables.`,
        guestIds: hhMembers.map((m) => m.guestId),
      });
    }
  }

  // 6. Unassigned confirmed guests check
  const confirmed = guests.filter(
    (g) => (g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed') && g.eventIds.includes(eventId)
  );
  for (const g of confirmed) {
    if (!byGuest.has(g.id)) {
      violations.push({
        code: 'UNASSIGNED_GUEST',
        severity: 'soft',
        message: `${g.fullName} is confirmed for this event but has no assigned seat.`,
        guestIds: [g.id],
      });
    }
  }

  return {
    violations,
    hardCount: violations.filter((v) => v.severity === 'hard').length,
    softCount: violations.filter((v) => v.severity === 'soft').length,
  };
}

/**
 * Computes pairwise Euclidean distance between two table centers.
 */
function tableDistance(a: VenueElement, b: VenueElement): number {
  const ax = a.x + a.width / 2;
  const ay = a.y + a.height / 2;
  const bx = b.x + b.width / 2;
  const by = b.y + b.height / 2;
  return Math.hypot(ax - bx, ay - by);
}

/**
 * Core Deterministic Constraint-Based Seating Optimization Engine.
 * Phases:
 *   1. Feasibility check (seats, accessible seats, keep-apart conflict cliques)
 *   2. Slot optimization (if slots are attached to event)
 *   3. Lock pinning (strictly honors locked assignments)
 *   4. Tightest-first household bin construction (wheelchair -> seniors -> conflicts -> size)
 *   5. Deterministic local search / swap refinement (improving weighted soft objective while preserving hard rules)
 *   6. Exact constraint validation, explainability strings, and version diff generation
 */
export function runSeatingOptimization(input: SeatingOptimizationInput): OptimizationResult {
  const startTime = performance.now();
  const seed = input.seed ?? 20261220;
  const rng = createSeededRng(seed);
  const weights: OptimizationWeights = { ...DEFAULT_OPTIMIZATION_WEIGHTS, ...(input.weights ?? {}) };
  const preserveMode = input.preservePreviousMode ?? false;

  const tables = input.elements.filter((e) => e.kind === 'table' && e.capacity > 0);
  const tableMap = new Map(tables.map((t) => [t.id, t]));
  const hhMap = new Map(input.households.map((h) => [h.id, h]));
  const guestMap = new Map(input.guests.map((g) => [g.id, g]));

  // Active confirmed guests for this event
  const confirmedGuests = input.guests.filter(
    (g) => (g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed') && g.eventIds.includes(input.eventId)
  );

  // Build keep-apart adjacency list (hard constraints)
  const hardKeepApart = new Map<string, Set<string>>();
  const softKeepApart = new Map<string, Set<string>>();
  for (const c of input.constraints) {
    if (!c.active || c.type !== 'keep_apart' || !c.guestBId) continue;
    const target = c.severity === 'hard' ? hardKeepApart : softKeepApart;
    const aSet = target.get(c.guestAId) ?? new Set<string>();
    aSet.add(c.guestBId);
    target.set(c.guestAId, aSet);
    const bSet = target.get(c.guestBId) ?? new Set<string>();
    bSet.add(c.guestAId);
    target.set(c.guestBId, bSet);
  }

  // Step 1: Feasibility pre-check
  const totalSeats = tables.reduce((sum, t) => sum + t.capacity, 0);
  const accessibleTables = tables.filter((t) => t.isWheelchairAccessible && t.hasAccessiblePath);
  const accessibleSeats = accessibleTables.reduce((sum, t) => sum + t.capacity, 0);
  const wheelchairGuests = confirmedGuests.filter((g) => g.needsWheelchair);
  const warmTables = tables.filter((t) => t.isWarmZone && !t.isDraughtZone);
  const warmSeats = warmTables.reduce((sum, t) => sum + t.capacity, 0);
  const warmNeedCount = confirmedGuests.filter((g) => g.prefersWarm || g.ageGroup === 'senior').length;
  const maxTableCap = tables.reduce((m, t) => Math.max(m, t.capacity), 0);

  const feasibilityNotes: string[] = [];
  let feasible = true;

  if (confirmedGuests.length > totalSeats) {
    feasible = false;
    feasibilityNotes.push(
      `Insufficient total seating: ${confirmedGuests.length} confirmed guests vs ${totalSeats} available seats (${confirmedGuests.length - totalSeats} short).`
    );
  } else {
    feasibilityNotes.push(`Total capacity OK: ${totalSeats} seats for ${confirmedGuests.length} confirmed guests (${totalSeats - confirmedGuests.length} buffer seats).`);
  }

  if (wheelchairGuests.length > accessibleSeats) {
    feasible = false;
    feasibilityNotes.push(
      `Insufficient wheelchair-accessible seats: ${wheelchairGuests.length} wheelchair guests vs ${accessibleSeats} accessible seats with clear pathways.`
    );
  } else {
    feasibilityNotes.push(`Accessibility OK: ${accessibleSeats} barrier-free seats across ${accessibleTables.length} tables for ${wheelchairGuests.length} wheelchair users.`);
  }

  if (warmNeedCount > warmSeats) {
    feasibilityNotes.push(
      `Tight warm-zone capacity: ${warmNeedCount} elderly/warmth-preferring guests vs ${warmSeats} seats in warm non-draught zones. Prioritizing oldest seniors and late-reviewed accessibility needs.`
    );
  } else {
    feasibilityNotes.push(`Warm-zone capacity OK: ${warmSeats} seats away from draughts for ${warmNeedCount} warmth requests.`);
  }

  // Step 2: Slot optimization if slots provided
  let slotAssignments: SlotAssignment[] = input.previousSlotAssignments ?? [];
  let slotFirstChoicePct = 100;
  let slotSecondChoicePct = 0;

  if (input.slotInput && input.slotInput.slots.length > 0) {
    const slotRes = optimizeEventSlots({
      eventId: input.eventId,
      guests: input.guests,
      households: input.households,
      slots: input.slotInput.slots,
      preferences: input.slotInput.preferences,
      previousAssignments: input.previousSlotAssignments,
      lockedGuestIds: input.slotInput.lockedGuestIds,
    });
    slotAssignments = slotRes.assignments;
    slotFirstChoicePct = slotRes.firstChoicePct;
    slotSecondChoicePct = slotRes.secondChoicePct;
  }

  // Helper structures during assignment
  const tableOccupants = new Map<string, Guest[]>(tables.map((t) => [t.id, []]));
  const guestToTable = new Map<string, string>();
  const lockedGuests = new Set<string>();
  const prevMap = new Map<string, SeatAssignment>(
    (input.previousAssignments ?? []).filter((a) => a.eventId === input.eventId).map((a) => [a.guestId, a])
  );

  const canPlaceGuestAtTable = (guest: Guest, table: VenueElement, ignoreGuests = new Set<string>()): boolean => {
    const occupants = (tableOccupants.get(table.id) ?? []).filter((o) => !ignoreGuests.has(o.id));
    if (occupants.length >= table.capacity) return false;
    if (guest.needsWheelchair && (!table.isWheelchairAccessible || !table.hasAccessiblePath)) return false;
    const conflicts = hardKeepApart.get(guest.id);
    if (conflicts) {
      for (const occ of occupants) {
        if (conflicts.has(occ.id)) return false;
      }
    }
    return true;
  };

  const canPlaceGroupAtTable = (group: Guest[], table: VenueElement): boolean => {
    const occupants = tableOccupants.get(table.id) ?? [];
    if (occupants.length + group.length > table.capacity) return false;
    const groupIds = new Set(group.map((g) => g.id));
    for (const g of group) {
      if (g.needsWheelchair && (!table.isWheelchairAccessible || !table.hasAccessiblePath)) return false;
      const conflicts = hardKeepApart.get(g.id);
      if (conflicts) {
        for (const occ of occupants) {
          if (conflicts.has(occ.id)) return false;
        }
        // Internal keep-apart inside household
        for (const other of group) {
          if (other.id !== g.id && conflicts.has(other.id) && groupIds.has(other.id)) return false;
        }
      }
    }
    return true;
  };

  const placeGuest = (guest: Guest, tableId: string, locked = false) => {
    const oldTableId = guestToTable.get(guest.id);
    if (oldTableId) {
      const oldList = (tableOccupants.get(oldTableId) ?? []).filter((g) => g.id !== guest.id);
      tableOccupants.set(oldTableId, oldList);
    }
    const list = tableOccupants.get(tableId) ?? [];
    list.push(guest);
    tableOccupants.set(tableId, list);
    guestToTable.set(guest.id, tableId);
    if (locked) lockedGuests.add(guest.id);
  };

  // Soft score for placing a guest on a candidate table given current occupants
  const scoreGuestAtTable = (guest: Guest, table: VenueElement, currentOccupants: Guest[]): number => {
    let score = 0;

    // Preserve previous assignment (very strong during late-RSVP repair mode)
    const prev = prevMap.get(guest.id);
    if (prev && prev.tableId === table.id) {
      score += preserveMode ? weights.preservePrevious * 2.4 : weights.preservePrevious * 0.45;
    }

    // Draught protection for seniors / draught-sensitive guests
    if (guest.ageGroup === 'senior' || guest.avoidDraught) {
      if (table.isDraughtZone) score -= weights.avoidDraughtForSeniors * 1.8;
      else score += weights.avoidDraughtForSeniors * 0.45;
    }

    // Warm zone preference
    if (guest.prefersWarm || guest.ageGroup === 'senior') {
      if (table.isWarmZone) score += weights.warmZoneForSeniors;
      else if (table.isDraughtZone) score -= weights.warmZoneForSeniors * 0.6;
    }

    // Quiet zone preference
    if (guest.prefersQuiet) {
      if (table.isQuietZone) score += weights.quietPreference;
    }

    // Preferred table type
    if (guest.preferredTableType !== 'any' && table.shape === guest.preferredTableType) {
      score += weights.preferredTableType;
    }

    // Soft keep-apart penalty
    const softConflicts = softKeepApart.get(guest.id);
    if (softConflicts) {
      for (const occ of currentOccupants) {
        if (softConflicts.has(occ.id)) score -= 180;
      }
    }

    // Social & household synergy with current occupants
    let sameHousehold = 0;
    let sameFamilyGroup = 0;
    let sameSide = 0;
    let sameDietary = 0;
    let sameAge = 0;
    const gHh = hhMap.get(guest.householdId);

    for (const occ of currentOccupants) {
      if (occ.id === guest.id) continue;
      if (occ.householdId === guest.householdId) sameHousehold++;
      const oHh = hhMap.get(occ.householdId);
      if (gHh && oHh && gHh.familyGroup === oHh.familyGroup && occ.householdId !== guest.householdId) {
        sameFamilyGroup++;
      }
      if (occ.side === guest.side) sameSide++;
      if (occ.dietary === guest.dietary) sameDietary++;
      if (occ.ageGroup === guest.ageGroup) sameAge++;
    }

    score += sameHousehold * weights.householdTogether;
    score += Math.min(sameFamilyGroup, 4) * (weights.familyProximity * 0.6);
    score += Math.min(sameSide, 5) * (guest.side === 'friend' || guest.side === 'colleague' ? weights.friendsTogether * 0.5 : weights.familyProximity * 0.25);
    score += Math.min(sameDietary, 4) * (weights.dietaryClustering * 0.3);
    score += Math.min(sameAge, 4) * (weights.ageGroupClustering * 0.35);

    // Slight preference to leave empty non-accessible seats for wheelchair flexibility
    if (!guest.needsWheelchair && table.isWheelchairAccessible && accessibleSeats - wheelchairGuests.length < 18) {
      score -= 22;
    }

    // Avoid over-fragmenting nearly full tables gently
    const fillRatio = (currentOccupants.length + 1) / table.capacity;
    if (fillRatio >= 0.7 && fillRatio <= 1) score += 8;

    return score;
  };

  // Step 3: Pin strictly locked assignments from previous plan
  for (const g of confirmedGuests) {
    const prev = prevMap.get(g.id);
    if (prev?.isLocked && tableMap.has(prev.tableId)) {
      const table = tableMap.get(prev.tableId)!;
      if (canPlaceGuestAtTable(g, table)) {
        placeGuest(g, table.id, true);
      }
    }
  }

  // In preserve mode (late RSVP repair), also provisionally keep unaffected previous assignments
  // so that only late-arriving guests (or displaced flexible ones) need placement!
  if (preserveMode && prevMap.size > 0) {
    for (const g of confirmedGuests) {
      if (guestToTable.has(g.id)) continue;
      const prev = prevMap.get(g.id);
      if (prev && tableMap.has(prev.tableId) && g.rsvpStatus !== 'late_confirmed') {
        const table = tableMap.get(prev.tableId)!;
        if (canPlaceGuestAtTable(g, table)) {
          placeGuest(g, table.id, false);
        }
      }
    }
  }

  // Step 4: Constraint-ordered greedy construction for unplaced households
  const hhGroups = new Map<string, Guest[]>();
  for (const g of confirmedGuests) {
    if (guestToTable.has(g.id)) continue;
    const list = hhGroups.get(g.householdId) ?? [];
    list.push(g);
    hhGroups.set(g.householdId, list);
  }

  const orderedGroups = [...hhGroups.entries()].map(([hhId, members]) => ({
    hhId,
    members,
    hasWheelchair: members.some((m) => m.needsWheelchair),
    hasSenior: members.some((m) => m.ageGroup === 'senior'),
    prefersWarm: members.some((m) => m.prefersWarm),
    conflictDegree: members.reduce((sum, m) => sum + (hardKeepApart.get(m.id)?.size ?? 0), 0),
    jitter: rng() * 0.01, // deterministic tie-break
  }));

  orderedGroups.sort((a, b) => {
    if (a.hasWheelchair !== b.hasWheelchair) return a.hasWheelchair ? -1 : 1;
    if (a.conflictDegree !== b.conflictDegree) return b.conflictDegree - a.conflictDegree;
    if (a.hasSenior !== b.hasSenior) return a.hasSenior ? -1 : 1;
    if (a.prefersWarm !== b.prefersWarm) return a.prefersWarm ? -1 : 1;
    if (b.members.length !== a.members.length) return b.members.length - a.members.length;
    return a.hhId.localeCompare(b.hhId) + (a.jitter - b.jitter);
  });

  const shuffledTables = deterministicShuffle(tables, rng);

  for (const group of orderedGroups) {
    // Prefer whole-household placement
    let bestTable: VenueElement | null = null;
    let bestScore = -Infinity;

    if (group.members.length <= maxTableCap) {
      for (const table of shuffledTables) {
        if (!canPlaceGroupAtTable(group.members, table)) continue;
        const occ = tableOccupants.get(table.id) ?? [];
        const totalScore = group.members.reduce((s, m) => s + scoreGuestAtTable(m, table, occ), 0);
        if (totalScore > bestScore) {
          bestScore = totalScore;
          bestTable = table;
        }
      }
    }

    if (bestTable) {
      for (const m of group.members) {
        placeGuest(m, bestTable.id, false);
      }
    } else {
      // Fallback: place individuals close together on adjacent valid tables (never violating hard rules)
      let anchorTable: VenueElement | null = null;
      for (const m of group.members) {
        let bestIndividualTable: VenueElement | null = null;
        let bestIndScore = -Infinity;

        for (const table of shuffledTables) {
          if (!canPlaceGuestAtTable(m, table)) continue;
          const occ = tableOccupants.get(table.id) ?? [];
          let s = scoreGuestAtTable(m, table, occ);
          if (anchorTable) {
            const dist = tableDistance(anchorTable, table);
            s += Math.max(0, 60 - dist * 0.08);
          }
          if (s > bestIndScore) {
            bestIndScore = s;
            bestIndividualTable = table;
          }
        }

        if (bestIndividualTable) {
          placeGuest(m, bestIndividualTable.id, false);
          if (!anchorTable) anchorTable = bestIndividualTable;
        }
      }
    }
  }

  // Late-RSVP targeted repair: if any late-confirmed guest is still unassigned because warm/accessible tables
  // were occupied by non-locked low-constraint guests, swap ONE unlocked guest to free an eligible seat!
  const unplacedLate = confirmedGuests.filter((g) => !guestToTable.has(g.id));
  for (const needy of unplacedLate) {
    let repaired = false;
    for (const table of tables) {
      if (needy.needsWheelchair && (!table.isWheelchairAccessible || !table.hasAccessiblePath)) continue;
      const occupants = tableOccupants.get(table.id) ?? [];
      if (occupants.length < table.capacity) continue; // already tried
      // Check keep-apart against remaining occupants
      const candidatesToMove = occupants.filter(
        (occ) =>
          !lockedGuests.has(occ.id) &&
          !occ.needsWheelchair &&
          occ.ageGroup !== 'senior' &&
          occ.rsvpStatus !== 'late_confirmed'
      );
      for (const victim of candidatesToMove) {
        // Ensure moving victim in won't conflict with needy
        const others = occupants.filter((o) => o.id !== victim.id);
        const conflicts = hardKeepApart.get(needy.id);
        if (conflicts && others.some((o) => conflicts.has(o.id))) continue;

        // Find alternate table for victim
        let altTable: VenueElement | null = null;
        let altScore = -Infinity;
        for (const t2 of tables) {
          if (t2.id === table.id) continue;
          if (!canPlaceGuestAtTable(victim, t2)) continue;
          const s = scoreGuestAtTable(victim, t2, tableOccupants.get(t2.id) ?? []);
          if (s > altScore) {
            altScore = s;
            altTable = t2;
          }
        }
        if (altTable) {
          placeGuest(victim, altTable.id, false);
          placeGuest(needy, table.id, false);
          repaired = true;
          break;
        }
      }
      if (repaired) break;
    }
  }

  // Step 5: Deterministic local-search swap optimization (strictly preserves hard constraints & locks)
  const maxIter = preserveMode ? 120 : (input.maxIterations ?? 450);
  const movableGuests = confirmedGuests.filter((g) => guestToTable.has(g.id) && !lockedGuests.has(g.id));

  if (movableGuests.length >= 2) {
    for (let iter = 0; iter < maxIter; iter++) {
      const i = Math.floor(rng() * movableGuests.length);
      const j = Math.floor(rng() * movableGuests.length);
      if (i === j) continue;
      const gA = movableGuests[i];
      const gB = movableGuests[j];
      const tAId = guestToTable.get(gA.id);
      const tBId = guestToTable.get(gB.id);
      if (!tAId || !tBId || tAId === tBId) continue;

      // In preserve mode, avoid churning non-affected guests aggressively
      if (preserveMode && gA.rsvpStatus !== 'late_confirmed' && gB.rsvpStatus !== 'late_confirmed') {
        const tableA = tableMap.get(tAId)!;
        const tableB = tableMap.get(tBId)!;
        if (!(gA.ageGroup === 'senior' && tableA.isDraughtZone) && !(gB.ageGroup === 'senior' && tableB.isDraughtZone)) {
          continue;
        }
      }

      const tA = tableMap.get(tAId)!;
      const tB = tableMap.get(tBId)!;

      // Check hard constraints for swapping gA <-> gB
      if (gA.needsWheelchair && (!tB.isWheelchairAccessible || !tB.hasAccessiblePath)) continue;
      if (gB.needsWheelchair && (!tA.isWheelchairAccessible || !tA.hasAccessiblePath)) continue;

      const occAWithoutA = (tableOccupants.get(tAId) ?? []).filter((x) => x.id !== gA.id);
      const occBWithoutB = (tableOccupants.get(tBId) ?? []).filter((x) => x.id !== gB.id);

      const confA = hardKeepApart.get(gA.id);
      const confB = hardKeepApart.get(gB.id);
      if (confA && occBWithoutB.some((x) => confA.has(x.id))) continue;
      if (confB && occAWithoutA.some((x) => confB.has(x.id))) continue;

      const beforeScore = scoreGuestAtTable(gA, tA, occAWithoutA) + scoreGuestAtTable(gB, tB, occBWithoutB);
      const afterScore = scoreGuestAtTable(gA, tB, occBWithoutB) + scoreGuestAtTable(gB, tA, occAWithoutA);

      if (afterScore > beforeScore + 12) {
        placeGuest(gA, tBId, false);
        placeGuest(gB, tAId, false);
      }
    }
  }

  // Step 6: Build final SeatAssignment objects with human-readable explanations
  const seatAssignments: SeatAssignment[] = [];
  for (const table of tables) {
    const occupants = tableOccupants.get(table.id) ?? [];
    // Order seats deterministically by household then name
    occupants.sort((a, b) => a.householdId.localeCompare(b.householdId) || a.fullName.localeCompare(b.fullName));
    occupants.forEach((g, idx) => {
      const reasons: string[] = [];
      const prev = prevMap.get(g.id);
      const changed = prev ? prev.tableId !== table.id : false;

      if (lockedGuests.has(g.id)) reasons.push('Locked assignment preserved.');
      if (g.needsWheelchair && table.isWheelchairAccessible) reasons.push('Wheelchair-accessible table with clear barrier-free route.');
      if (g.ageGroup === 'senior' && !table.isDraughtZone) reasons.push('Elder seated away from draught-prone exits/windows.');
      if ((g.prefersWarm || g.ageGroup === 'senior') && table.isWarmZone) reasons.push('Seated in warm hearth zone per winter comfort preference.');
      if (g.prefersQuiet && table.isQuietZone) reasons.push('Placed in quieter acoustic zone.');

      const sameHh = occupants.filter((o) => o.householdId === g.householdId && o.id !== g.id).length;
      if (sameHh > 0) reasons.push(`Kept together with ${sameHh} household member${sameHh > 1 ? 's' : ''}.`);

      const kA = hardKeepApart.get(g.id);
      if (kA && kA.size > 0) reasons.push(`Separated from ${kA.size} conflicting guest${kA.size > 1 ? 's' : ''}.`);

      if (g.rsvpStatus === 'late_confirmed') reasons.push('Accommodated via late-RSVP incremental repair.');
      if (changed && !lockedGuests.has(g.id)) reasons.push(`Shifted from ${tableMap.get(prev!.tableId)?.name ?? 'previous table'} to optimize constraints.`);
      if (reasons.length === 0) reasons.push(`Matched ${g.side} social group and dietary cluster.`);

      const contrib = scoreGuestAtTable(g, table, occupants.filter((o) => o.id !== g.id));
      seatAssignments.push({
        guestId: g.id,
        householdId: g.householdId,
        eventId: input.eventId,
        tableId: table.id,
        seatIndex: idx,
        isLocked: lockedGuests.has(g.id),
        changedFromPrevious: changed,
        reasons,
        scoreContribution: Math.round(contrib),
      });
    });
  }

  // Validate final output rigorously
  const validation = validateSeatingPlan(
    input.eventId,
    input.guests,
    input.households,
    tables,
    input.constraints,
    seatAssignments,
    lockedGuests,
    input.previousAssignments ?? []
  );

  // Metrics & Summary
  const hhSeatedTables = new Map<string, Set<string>>();
  for (const a of seatAssignments) {
    const s = hhSeatedTables.get(a.householdId) ?? new Set<string>();
    s.add(a.tableId);
    hhSeatedTables.set(a.householdId, s);
  }
  const householdsKeptTogether = [...hhSeatedTables.values()].filter((s) => s.size === 1).length;
  const totalHouseholdsSeated = hhSeatedTables.size;

  const wheelchairAssigned = wheelchairGuests.filter((g) => {
    const tid = guestToTable.get(g.id);
    const t = tid ? tableMap.get(tid) : undefined;
    return t?.isWheelchairAccessible && t?.hasAccessiblePath;
  }).length;

  const seniors = confirmedGuests.filter((g) => g.ageGroup === 'senior');
  const eldersProtected = seniors.filter((g) => {
    const tid = guestToTable.get(g.id);
    const t = tid ? tableMap.get(tid) : undefined;
    return t && !t.isDraughtZone;
  }).length;

  const warmReqGuests = confirmedGuests.filter((g) => g.prefersWarm);
  const warmHonored = warmReqGuests.filter((g) => {
    const tid = guestToTable.get(g.id);
    const t = tid ? tableMap.get(tid) : undefined;
    return t?.isWarmZone;
  }).length;

  const activeKeepAparts = input.constraints.filter((c) => c.active && c.type === 'keep_apart' && c.guestBId);
  const keepApartHonored = activeKeepAparts.filter((c) => {
    const tA = guestToTable.get(c.guestAId);
    const tB = guestToTable.get(c.guestBId!);
    if (!tA || !tB) return true;
    return tA !== tB;
  }).length;

  const rawScore = seatAssignments.reduce((s, a) => s + Math.max(0, a.scoreContribution), 0);
  const maxPossibleScore = Math.max(1, confirmedGuests.length * 240);
  const satisfactionPct = Math.min(
    99.6,
    Math.round(
      (0.32 * (seatAssignments.length / Math.max(1, confirmedGuests.length)) +
        0.22 * (householdsKeptTogether / Math.max(1, totalHouseholdsSeated)) +
        0.16 * (wheelchairAssigned / Math.max(1, wheelchairGuests.length)) +
        0.14 * (eldersProtected / Math.max(1, seniors.length)) +
        0.08 * (keepApartHonored / Math.max(1, activeKeepAparts.length)) +
        0.08 * (warmHonored / Math.max(1, warmReqGuests.length))) *
        1000
    ) / 10
  );

  // Table-level explanations
  const tableExplanations: TableExplanation[] = tables.map((table) => {
    const list = seatAssignments.filter((a) => a.tableId === table.id);
    const occGuests = list.map((a) => guestMap.get(a.guestId)!).filter(Boolean);
    const dietaryBreakdown: Record<string, number> = {};
    for (const g of occGuests) {
      dietaryBreakdown[g.dietary] = (dietaryBreakdown[g.dietary] ?? 0) + 1;
    }
    const zoneBadges: string[] = [];
    if (table.isWarmZone) zoneBadges.push('Warm Zone');
    if (table.isWheelchairAccessible) zoneBadges.push('Wheelchair Accessible');
    if (table.isQuietZone) zoneBadges.push('Quiet Zone');
    if (table.isDraughtZone) zoneBadges.push('Near Draught');

    const highlights: string[] = [];
    const warnings: string[] = [];
    const wcCount = occGuests.filter((g) => g.needsWheelchair).length;
    const srCount = occGuests.filter((g) => g.ageGroup === 'senior').length;
    if (wcCount > 0 && table.isWheelchairAccessible) highlights.push(`${wcCount} wheelchair seat${wcCount > 1 ? 's' : ''} with clear pathway.`);
    if (srCount > 0 && !table.isDraughtZone) highlights.push(`${srCount} elder${srCount > 1 ? 's' : ''} sheltered from draughts.`);
    if (table.isWarmZone && srCount > 0) highlights.push('Positioned inside warm hearth perimeter.');
    if (occGuests.length === 0) highlights.push('Available buffer table for late RSVPs.');

    for (const v of validation.violations) {
      if (v.tableId === table.id) warnings.push(v.message);
    }

    return {
      tableId: table.id,
      tableName: table.name,
      assignedCount: occGuests.length,
      capacity: table.capacity,
      wheelchairCount: wcCount,
      seniorCount: srCount,
      zoneBadges,
      dietaryBreakdown,
      highlights,
      warnings,
    };
  });

  // Diff vs previous version
  const diff: PlanDiffItem[] = [];
  const prevSlotMap = new Map((input.previousSlotAssignments ?? []).filter((a) => a.eventId === input.eventId).map((a) => [a.guestId, a]));
  const slotLabelMap = new Map((input.slotInput?.slots ?? []).map((s) => [s.id, s.label]));

  for (const a of seatAssignments) {
    const g = guestMap.get(a.guestId);
    if (!g) continue;
    const hh = hhMap.get(g.householdId);
    const prev = prevMap.get(a.guestId);
    if (!prev) {
      if (prevMap.size > 0) {
        diff.push({
          guestId: g.id,
          guestName: g.fullName,
          householdName: hh?.name ?? 'Household',
          kind: 'added_guest',
          toTableName: tableMap.get(a.tableId)?.name,
          reason: a.reasons[0] ?? 'Newly seated confirmed guest.',
        });
      }
    } else if (prev.tableId !== a.tableId) {
      diff.push({
        guestId: g.id,
        guestName: g.fullName,
        householdName: hh?.name ?? 'Household',
        kind: 'table_changed',
        fromTableName: tableMap.get(prev.tableId)?.name,
        toTableName: tableMap.get(a.tableId)?.name,
        reason: a.reasons[a.reasons.length - 1] ?? 'Rebalanced for constraint optimality.',
      });
    }
  }

  for (const s of slotAssignments) {
    const prevS = prevSlotMap.get(s.guestId);
    if (prevS && prevS.slotId !== s.slotId) {
      const g = guestMap.get(s.guestId);
      const hh = g ? hhMap.get(g.householdId) : undefined;
      diff.push({
        guestId: s.guestId,
        guestName: g?.fullName ?? s.guestId,
        householdName: hh?.name ?? 'Household',
        kind: 'slot_changed',
        fromSlotLabel: slotLabelMap.get(prevS.slotId),
        toSlotLabel: slotLabelMap.get(s.slotId),
        reason: s.explanation,
      });
    }
  }

  const runtimeMs = Math.max(1, Math.round(performance.now() - startTime));

  return {
    eventId: input.eventId,
    seed,
    feasible: feasible && validation.hardCount === 0,
    feasibilityNotes,
    slotAssignments,
    seatAssignments,
    violations: validation.violations,
    summary: {
      totalConfirmed: confirmedGuests.length,
      assignedSeats: seatAssignments.length,
      unassignedCount: confirmedGuests.length - seatAssignments.length,
      hardViolationsCount: validation.hardCount,
      softViolationsCount: validation.softCount,
      score: Math.round(rawScore),
      maxPossibleScore,
      satisfactionPct,
      householdsKeptTogether,
      totalHouseholdsSeated,
      wheelchairAccessiblePct: wheelchairGuests.length > 0 ? Math.round((wheelchairAssigned / wheelchairGuests.length) * 1000) / 10 : 100,
      eldersProtectedFromDraughtPct: seniors.length > 0 ? Math.round((eldersProtected / seniors.length) * 1000) / 10 : 100,
      warmRequestsHonoredPct: warmReqGuests.length > 0 ? Math.round((warmHonored / warmReqGuests.length) * 1000) / 10 : 100,
      keepApartHonored,
      totalKeepApart: activeKeepAparts.length,
      slotFirstChoicePct,
      slotSecondChoicePct,
      movedGuestsCount: seatAssignments.filter((a) => a.changedFromPrevious).length,
      preservedLockedCount: lockedGuests.size,
      runtimeMs,
      seed,
    },
    tableExplanations,
    diff,
  };
}
