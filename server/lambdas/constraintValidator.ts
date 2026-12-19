import { validateSeatingPlan } from '../../shared/optimizer/seatingOptimizer.js';
import type { Guest, Household, SeatAssignment, SeatingConstraint, VenueElement } from '../../shared/types.js';
import { getStore } from '../storage/storeFactory.js';
import type { ShaadiFlowStore } from '../storage/types.js';
import { jsonResponse, parseEventBody, type ApiGatewayHttpEvent } from './_http.js';

export interface ConstraintValidatorEvent extends ApiGatewayHttpEvent {
  weddingId?: string;
  eventId?: string;
  guests?: Guest[];
  households?: Household[];
  tables?: VenueElement[];
  constraints?: SeatingConstraint[];
  assignments?: SeatAssignment[];
}

export async function handler(event: ConstraintValidatorEvent, storeOverride?: ShaadiFlowStore) {
  const origin = event?.headers?.origin || event?.headers?.Origin;
  const body = parseEventBody<ConstraintValidatorEvent>(event);
  const eventId = body.eventId ?? event?.pathParameters?.eventId;

  if (!eventId) {
    return jsonResponse(400, { error: 'eventId is required.' }, origin);
  }

  let guests = body.guests;
  let households = body.households;
  let tables = body.tables;
  let constraints = body.constraints;
  let storageMode = 'inline';

  if (!guests || !tables) {
    if (!body.weddingId) {
      return jsonResponse(400, { error: 'weddingId or inline guests/tables are required.' }, origin);
    }
    const store = await getStore(storeOverride);
    storageMode = store.mode;
    const [g, h, el, c] = await Promise.all([
      store.listGuests(body.weddingId),
      store.listHouseholds(body.weddingId),
      store.listVenueElements(body.weddingId),
      store.listConstraints(body.weddingId),
    ]);
    guests = g;
    households = h;
    tables = el.filter((e) => e.kind === 'table');
    constraints = c;
  }

  const report = validateSeatingPlan(
    eventId,
    guests,
    households ?? [],
    tables,
    constraints ?? [],
    body.assignments ?? []
  );

  // Also include feasibility flag for Step Functions `EvaluateFeasibility` Choice state
  const confirmedCount = guests.filter(
    (g) => (g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed') && g.eventIds.includes(eventId)
  ).length;
  const totalSeats = tables.reduce((sum, t) => sum + t.capacity, 0);
  const hardInfeasible = confirmedCount > totalSeats;

  return jsonResponse(200, { storageMode, hardInfeasible, ...report }, origin);
}
