import crypto from 'node:crypto';
import { runSeatingOptimization, type SeatingOptimizationInput } from '../../shared/optimizer/seatingOptimizer.js';
import { getStore } from '../storage/storeFactory.js';
import type { ShaadiFlowStore } from '../storage/types.js';
import { jsonResponse, parseEventBody, type ApiGatewayHttpEvent } from './_http.js';

export interface SeatingOptimizerEvent extends ApiGatewayHttpEvent, Partial<SeatingOptimizationInput> {
  weddingId?: string;
  persistDraft?: boolean;
  label?: string;
}

export async function handler(event: SeatingOptimizerEvent, storeOverride?: ShaadiFlowStore) {
  const origin = event?.headers?.origin || event?.headers?.Origin;
  const body = parseEventBody<Partial<SeatingOptimizationInput> & { weddingId?: string; persistDraft?: boolean; label?: string }>(event);
  const eventId = body.eventId ?? event?.pathParameters?.eventId;

  if (!eventId) {
    return jsonResponse(400, { error: 'eventId is required.' }, origin);
  }

  let input: SeatingOptimizationInput;
  let storageMode: 'inline' | 'sqlite' | 'dynamodb' = 'inline';

  if (Array.isArray(body.guests) && Array.isArray(body.elements)) {
    input = {
      eventId,
      guests: body.guests,
      households: body.households ?? [],
      elements: body.elements,
      constraints: body.constraints ?? [],
      weights: body.weights,
      previousAssignments: body.previousAssignments,
      previousSlotAssignments: body.previousSlotAssignments,
      slotInput: body.slotInput,
      seed: body.seed,
      preservePreviousMode: body.preservePreviousMode,
    };
  } else {
    if (!body.weddingId) {
      return jsonResponse(400, { error: 'weddingId is required when guests/elements are not supplied inline.' }, origin);
    }
    const store = await getStore(storeOverride);
    storageMode = store.mode;
    const [guests, households, elements, constraints, slots, preferences] = await Promise.all([
      store.listGuests(body.weddingId),
      store.listHouseholds(body.weddingId),
      store.listVenueElements(body.weddingId),
      store.listConstraints(body.weddingId),
      store.listSlots(body.weddingId, eventId),
      store.listPreferences(body.weddingId, eventId),
    ]);
    input = {
      eventId,
      guests,
      households,
      elements,
      constraints,
      weights: body.weights,
      seed: body.seed,
      preservePreviousMode: body.preservePreviousMode,
      slotInput: { slots, preferences },
    };

    const result = runSeatingOptimization(input);
    if (body.persistDraft) {
      const versionId = `ver_${crypto.randomUUID().slice(0, 10)}`;
      await store.savePlanVersion(
        {
          id: versionId,
          weddingId: body.weddingId,
          eventId,
          versionNumber: 1,
          label: body.label || 'Cloud Optimization Draft',
          status: 'draft',
          triggerType: body.preservePreviousMode ? 'late_rsvp' : 'manual',
          summary: result.summary,
          notes: 'Saved by AWS Lambda seatingOptimizer handler.',
          createdBy: 'seatingOptimizer.handler',
          createdAt: new Date().toISOString(),
        },
        result.seatAssignments,
        result.slotAssignments
      );
      return jsonResponse(200, { storageMode, versionId, ...result }, origin);
    }
    return jsonResponse(200, { storageMode, ...result }, origin);
  }

  const result = runSeatingOptimization(input);
  return jsonResponse(200, { storageMode, ...result }, origin);
}
