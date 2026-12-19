import { optimizeEventSlots, type SlotOptimizationInput } from '../../shared/optimizer/slotOptimizer.js';
import { getStore } from '../storage/storeFactory.js';
import type { ShaadiFlowStore } from '../storage/types.js';
import { jsonResponse, parseEventBody, type ApiGatewayHttpEvent } from './_http.js';

export interface SlotAllocatorEvent extends ApiGatewayHttpEvent, Partial<SlotOptimizationInput> {
  weddingId?: string;
}

export async function handler(event: SlotAllocatorEvent, storeOverride?: ShaadiFlowStore) {
  const origin = event?.headers?.origin || event?.headers?.Origin;
  const body = parseEventBody<Partial<SlotOptimizationInput> & { weddingId?: string }>(event);
  const eventId = body.eventId ?? event?.pathParameters?.eventId;

  if (!eventId) {
    return jsonResponse(400, { error: 'eventId is required.' }, origin);
  }

  // If caller passed full dataset directly (Step Functions / unit tests), run statelessly
  if (Array.isArray(body.guests) && Array.isArray(body.slots)) {
    const output = optimizeEventSlots({
      eventId,
      guests: body.guests,
      households: body.households ?? [],
      slots: body.slots,
      preferences: body.preferences ?? [],
      previousAssignments: body.previousAssignments,
      lockedGuestIds: body.lockedGuestIds,
    });
    return jsonResponse(200, output, origin);
  }

  // Otherwise load from active persistence store (DynamoDB in AWS / SQLite locally)
  if (!body.weddingId) {
    return jsonResponse(400, { error: 'weddingId is required when guests/slots are not supplied inline.' }, origin);
  }
  const store = await getStore(storeOverride);
  const [guests, households, slots, preferences] = await Promise.all([
    store.listGuests(body.weddingId),
    store.listHouseholds(body.weddingId),
    store.listSlots(body.weddingId, eventId),
    store.listPreferences(body.weddingId, eventId),
  ]);

  const output = optimizeEventSlots({ eventId, guests, households, slots, preferences });
  return jsonResponse(200, { storageMode: store.mode, ...output }, origin);
}
