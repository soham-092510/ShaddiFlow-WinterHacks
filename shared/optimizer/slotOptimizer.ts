import type {
  ConstraintViolation,
  EventSlot,
  Guest,
  GuestEventPreference,
  Household,
  SlotAssignment,
} from '../types.js';

export interface SlotOptimizationInput {
  eventId: string;
  guests: Guest[];
  households: Household[];
  slots: EventSlot[];
  preferences: GuestEventPreference[];
  previousAssignments?: SlotAssignment[];
  lockedGuestIds?: Set<string>;
}

export interface SlotOptimizationOutput {
  assignments: SlotAssignment[];
  violations: ConstraintViolation[];
  slotStats: Array<{
    slotId: string;
    label: string;
    capacity: number;
    assignedCount: number;
    firstChoiceCount: number;
    secondChoiceCount: number;
    thirdChoiceCount: number;
    flexibleCount: number;
    utilizationPct: number;
    overbooked: boolean;
    underutilized: boolean;
  }>;
  firstChoicePct: number;
  secondChoicePct: number;
  movedCount: number;
}

/**
 * Deterministic multi-event time slot optimizer.
 * - Strictly respects slot capacity (never silently overbooks a slot)
 * - Keeps households together in the same slot whenever capacity permits
 * - Prioritizes elderly/wheelchair households and locked/previously assigned guests
 *   during last-minute RSVP incremental rebalancing
 * - Produces plain-English explanations when a guest receives a non-first choice
 */
export function optimizeEventSlots(input: SlotOptimizationInput): SlotOptimizationOutput {
  const { eventId, guests, households, slots, preferences } = input;
  const previousMap = new Map<string, SlotAssignment>(
    (input.previousAssignments ?? [])
      .filter((a) => a.eventId === eventId)
      .map((a) => [a.guestId, a])
  );
  const lockedIds = input.lockedGuestIds ?? new Set<string>();

  const slotMap = new Map(slots.map((s) => [s.id, s]));
  const slotRemaining = new Map(slots.map((s) => [s.id, s.capacity]));
  const slotAssignedGuests = new Map<string, string[]>(slots.map((s) => [s.id, []]));

  const prefMap = new Map<string, GuestEventPreference>(
    preferences.filter((p) => p.eventId === eventId).map((p) => [p.guestId, p])
  );

  // Eligible confirmed guests attending this event
  const attendingGuests = guests.filter((g) => {
    if (g.rsvpStatus !== 'confirmed' && g.rsvpStatus !== 'late_confirmed') return false;
    const pref = prefMap.get(g.id);
    if (pref) return pref.attending;
    return g.eventIds.includes(eventId);
  });

  if (slots.length === 0) {
    return {
      assignments: [],
      violations: [],
      slotStats: [],
      firstChoicePct: 100,
      secondChoicePct: 0,
      movedCount: 0,
    };
  }

  // Group by household
  const hhMap = new Map(households.map((h) => [h.id, h]));
  const hhGroups = new Map<string, Guest[]>();
  for (const g of attendingGuests) {
    const list = hhGroups.get(g.householdId) ?? [];
    list.push(g);
    hhGroups.set(g.householdId, list);
  }

  const assignments: SlotAssignment[] = [];
  const violations: ConstraintViolation[] = [];
  const assignedGuestIds = new Set<string>();

  const assignGuestToSlot = (
    guest: Guest,
    slotId: string,
    rankReceived: 1 | 2 | 3 | 0,
    isLocked: boolean,
    explanation: string
  ) => {
    const prev = previousMap.get(guest.id);
    const changed = prev ? prev.slotId !== slotId : false;
    slotRemaining.set(slotId, (slotRemaining.get(slotId) ?? 0) - 1);
    const arr = slotAssignedGuests.get(slotId) ?? [];
    arr.push(guest.id);
    slotAssignedGuests.set(slotId, arr);
    assignedGuestIds.add(guest.id);
    assignments.push({
      guestId: guest.id,
      householdId: guest.householdId,
      eventId,
      slotId,
      rankReceived,
      isLocked,
      changedFromPrevious: changed,
      explanation,
    });
  };

  // Phase 1: Pin locked & unchanged previous assignments that still fit
  for (const g of attendingGuests) {
    const prev = previousMap.get(g.id);
    const isLocked = lockedIds.has(g.id) || prev?.isLocked === true;
    if (isLocked && prev && slotMap.has(prev.slotId)) {
      const rem = slotRemaining.get(prev.slotId) ?? 0;
      if (rem > 0) {
        assignGuestToSlot(
          g,
          prev.slotId,
          prev.rankReceived,
          true,
          'Locked confirmed slot preserved during optimization.'
        );
      } else {
        violations.push({
          code: 'LOCKED_MOVED',
          severity: 'hard',
          message: `Locked slot ${slotMap.get(prev.slotId)?.label} exceeded capacity for ${g.fullName}.`,
          guestIds: [g.id],
          slotId: prev.slotId,
        });
      }
    }
  }

  // Phase 2: Sort remaining households deterministically by priority:
  // 1) Previously confirmed (preserve stability during late RSVP repair)
  // 2) Accessibility / elderly priority
  // 3) Strict (non-flexible) ranked preferences
  // 4) Household size descending (bin-packing tightest first)
  // 5) Deterministic household id tie-breaker
  const remainingHouseholds = [...hhGroups.entries()]
    .map(([hhId, members]) => {
      const unplaced = members.filter((m) => !assignedGuestIds.has(m.id));
      return { hhId, hh: hhMap.get(hhId), members: unplaced };
    })
    .filter((item) => item.members.length > 0);

  remainingHouseholds.sort((a, b) => {
    const aHasPrev = a.members.some((m) => previousMap.has(m.id)) ? 1 : 0;
    const bHasPrev = b.members.some((m) => previousMap.has(m.id)) ? 1 : 0;
    if (aHasPrev !== bHasPrev) return bHasPrev - aHasPrev;

    const aPriority = a.members.some((m) => m.needsWheelchair || m.ageGroup === 'senior') ? 1 : 0;
    const bPriority = b.members.some((m) => m.needsWheelchair || m.ageGroup === 'senior') ? 1 : 0;
    if (aPriority !== bPriority) return bPriority - aPriority;

    const aFlex = a.members.every((m) => prefMap.get(m.id)?.flexibleTiming) ? 1 : 0;
    const bFlex = b.members.every((m) => prefMap.get(m.id)?.flexibleTiming) ? 1 : 0;
    if (aFlex !== bFlex) return aFlex - bFlex;

    if (b.members.length !== a.members.length) return b.members.length - a.members.length;
    return a.hhId.localeCompare(b.hhId);
  });

  const getRankedSlotsForHousehold = (members: Guest[]): Array<{ slotId: string; rank: 1 | 2 | 3 | 0; note: string }> => {
    const lead = members.find((m) => prefMap.has(m.id)) ?? members[0];
    const pref = prefMap.get(lead.id);
    const ranked: Array<{ slotId: string; rank: 1 | 2 | 3 | 0; note: string }> = [];
    const seen = new Set<string>();

    // Prefer keeping previously assigned slot for incremental late-RSVP stability
    const prevSlot = members.map((m) => previousMap.get(m.id)?.slotId).find((id) => id && slotMap.has(id));
    if (prevSlot && !seen.has(prevSlot)) {
      const prevRank = previousMap.get(lead.id)?.rankReceived ?? 1;
      ranked.push({
        slotId: prevSlot,
        rank: prevRank,
        note: 'Existing confirmed slot preserved to minimize guest disruption.',
      });
      seen.add(prevSlot);
    }

    if (pref?.firstChoiceSlotId && slotMap.has(pref.firstChoiceSlotId) && !seen.has(pref.firstChoiceSlotId)) {
      ranked.push({
        slotId: pref.firstChoiceSlotId,
        rank: 1,
        note: `Assigned first preferred slot (${slotMap.get(pref.firstChoiceSlotId)?.label}).`,
      });
      seen.add(pref.firstChoiceSlotId);
    }
    if (pref?.secondChoiceSlotId && slotMap.has(pref.secondChoiceSlotId) && !seen.has(pref.secondChoiceSlotId)) {
      ranked.push({
        slotId: pref.secondChoiceSlotId,
        rank: 2,
        note: `Moved to second choice (${slotMap.get(pref.secondChoiceSlotId)?.label}) because first choice reached capacity.`,
      });
      seen.add(pref.secondChoiceSlotId);
    }
    if (pref?.thirdChoiceSlotId && slotMap.has(pref.thirdChoiceSlotId) && !seen.has(pref.thirdChoiceSlotId)) {
      ranked.push({
        slotId: pref.thirdChoiceSlotId,
        rank: 3,
        note: `Moved to third choice (${slotMap.get(pref.thirdChoiceSlotId)?.label}) because higher preferences reached capacity.`,
      });
      seen.add(pref.thirdChoiceSlotId);
    }

    // Remaining slots ordered by most remaining capacity (balances load evenly)
    const fallbackSlots = [...slots]
      .filter((s) => !seen.has(s.id))
      .sort((a, b) => (slotRemaining.get(b.id) ?? 0) - (slotRemaining.get(a.id) ?? 0));

    for (const s of fallbackSlots) {
      ranked.push({
        slotId: s.id,
        rank: pref?.flexibleTiming ? 0 : 0,
        note: pref?.flexibleTiming
          ? `Guest marked flexible timing; placed in ${s.label} to balance slot capacity.`
          : `Placed in ${s.label} because preferred slot(s) were full.`,
      });
    }
    return ranked;
  };

  for (const group of remainingHouseholds) {
    const candidates = getRankedSlotsForHousehold(group.members);
    const chosen = candidates.find((c) => (slotRemaining.get(c.slotId) ?? 0) >= group.members.length);

    if (chosen) {
      const lead = group.members[0];
      const pref = prefMap.get(lead.id);
      const firstLabel = pref?.firstChoiceSlotId ? slotMap.get(pref.firstChoiceSlotId)?.label : null;
      for (const m of group.members) {
        const isLate = m.rsvpStatus === 'late_confirmed';
        const reason =
          chosen.rank === 2 && firstLabel
            ? `${isLate ? 'Late RSVP: ' : ''}Assigned second choice (${slotMap.get(chosen.slotId)?.label}) because ${firstLabel} reached capacity while keeping household together.`
            : chosen.rank === 3 && firstLabel
              ? `${isLate ? 'Late RSVP: ' : ''}Assigned third choice (${slotMap.get(chosen.slotId)?.label}) to avoid splitting household; ${firstLabel} was full.`
              : isLate
                ? `Late RSVP household seated in ${slotMap.get(chosen.slotId)?.label}${chosen.rank === 1 ? ' (first choice available)' : ' (alternate balanced slot)'}.`
                : chosen.note;
        assignGuestToSlot(m, chosen.slotId, chosen.rank, false, reason);
      }
    } else {
      // Try member-by-member fallback and flag household split soft warning
      let anySplit = false;
      const usedSlots = new Set<string>();
      for (const m of group.members) {
        const memberRanked = getRankedSlotsForHousehold([m]);
        const fit = memberRanked.find((c) => (slotRemaining.get(c.slotId) ?? 0) >= 1);
        if (fit) {
          usedSlots.add(fit.slotId);
          assignGuestToSlot(
            m,
            fit.slotId,
            fit.rank,
            false,
            `Split from household due to tight slot capacity; placed in ${slotMap.get(fit.slotId)?.label}.`
          );
        } else {
          violations.push({
            code: 'SLOT_OVER_CAPACITY',
            severity: 'hard',
            message: `No remaining capacity across any time slot for ${m.fullName}.`,
            guestIds: [m.id],
          });
        }
      }
      if (usedSlots.size > 1) anySplit = true;
      if (anySplit) {
        violations.push({
          code: 'HOUSEHOLD_SPLIT',
          severity: 'soft',
          message: `Household "${group.hh?.name ?? group.hhId}" had to be split across multiple time slots due to capacity limits.`,
          guestIds: group.members.map((m) => m.id),
        });
      }
    }
  }

  // Build slot stats
  const slotStats = slots.map((s) => {
    const slotItems = assignments.filter((a) => a.slotId === s.id);
    const assignedCount = slotItems.length;
    const utilizationPct = s.capacity > 0 ? Math.round((assignedCount / s.capacity) * 1000) / 10 : 0;
    return {
      slotId: s.id,
      label: s.label,
      capacity: s.capacity,
      assignedCount,
      firstChoiceCount: slotItems.filter((a) => a.rankReceived === 1).length,
      secondChoiceCount: slotItems.filter((a) => a.rankReceived === 2).length,
      thirdChoiceCount: slotItems.filter((a) => a.rankReceived === 3).length,
      flexibleCount: slotItems.filter((a) => a.rankReceived === 0).length,
      utilizationPct,
      overbooked: assignedCount > s.capacity,
      underutilized: assignedCount < s.capacity * 0.45,
    };
  });

  const totalAssigned = assignments.length;
  const firstCount = assignments.filter((a) => a.rankReceived === 1).length;
  const secondCount = assignments.filter((a) => a.rankReceived === 2).length;
  const movedCount = assignments.filter((a) => a.changedFromPrevious).length;

  return {
    assignments,
    violations,
    slotStats,
    firstChoicePct: totalAssigned > 0 ? Math.round((firstCount / totalAssigned) * 1000) / 10 : 100,
    secondChoicePct: totalAssigned > 0 ? Math.round((secondCount / totalAssigned) * 1000) / 10 : 0,
    movedCount,
  };
}
