import { validateSeatingPlan } from '../../shared/optimizer/seatingOptimizer.js';
import type { Guest, Household, SeatAssignment, SeatingConstraint, VenueElement } from '../../shared/types.js';

export async function handler(input: {
  eventId: string;
  guests: Guest[];
  households: Household[];
  tables: VenueElement[];
  constraints: SeatingConstraint[];
  assignments: SeatAssignment[];
}) {
  const report = validateSeatingPlan(
    input.eventId,
    input.guests,
    input.households,
    input.tables,
    input.constraints,
    input.assignments
  );
  return { statusCode: 200, body: JSON.stringify(report) };
}
