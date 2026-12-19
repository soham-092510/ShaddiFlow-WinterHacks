import crypto from 'node:crypto';
import type { DietaryType, RsvpStatus } from '../../shared/types.js';
import { hashInviteToken } from '../services/auth.js';
import { getStore } from '../storage/storeFactory.js';
import type { ShaadiFlowStore } from '../storage/types.js';
import { jsonResponse, parseEventBody, publishEventBridgeEvent, type ApiGatewayHttpEvent } from './_http.js';

export interface RsvpSubmissionInput {
  token?: string;
  members: Array<{
    guestId: string;
    rsvpStatus: RsvpStatus;
    dietary?: DietaryType;
    allergies?: string;
    needsWheelchair?: boolean;
    prefersWarm?: boolean;
    prefersQuiet?: boolean;
    avoidDraught?: boolean;
    specialNotes?: string;
    eventIds?: string[];
  }>;
  eventPreferences?: Array<{
    guestId: string;
    eventId: string;
    attending: boolean;
    firstChoiceSlotId?: string | null;
    secondChoiceSlotId?: string | null;
    thirdChoiceSlotId?: string | null;
    flexibleTiming?: boolean;
    arrivalWindow?: string;
    departureWindow?: string;
    notes?: string;
  }>;
}

export async function handler(
  event: ApiGatewayHttpEvent & Partial<RsvpSubmissionInput>,
  storeOverride?: ShaadiFlowStore
) {
  const origin = event?.headers?.origin || event?.headers?.Origin;
  const input = parseEventBody<RsvpSubmissionInput>(event);
  const token = event?.pathParameters?.token ?? input.token;

  if (!token) {
    return jsonResponse(400, { error: 'Invitation token is required.' }, origin);
  }
  if (!Array.isArray(input.members) || input.members.length === 0) {
    return jsonResponse(400, { error: 'At least one household member response is required.' }, origin);
  }

  const store = await getStore(storeOverride);
  const inv = await store.getInvitationByTokenHash(hashInviteToken(token));
  if (!inv) {
    return jsonResponse(404, { error: 'Invitation link not found.' }, origin);
  }
  if (inv.status === 'revoked') {
    return jsonResponse(403, { error: 'Invitation link has been revoked.' }, origin);
  }
  if (new Date(inv.expiresAt).getTime() < Date.now()) {
    return jsonResponse(410, { error: 'Invitation link has expired.' }, origin);
  }

  const now = new Date().toISOString();
  const householdMembers = await store.listGuestsByHousehold(inv.weddingId, inv.householdId);
  const allowedIds = new Set(householdMembers.map((g) => g.id));

  // Strict household isolation check: reject ANY cross-household tampering!
  for (const m of input.members) {
    if (!allowedIds.has(m.guestId)) {
      return jsonResponse(
        403,
        { error: 'Unauthorized guest modification attempt detected.' },
        origin
      );
    }
  }

  let updatedCount = 0;
  for (const m of input.members) {
    const ok = await store.updateGuestFields(
      inv.weddingId,
      inv.householdId,
      m.guestId,
      {
        rsvpStatus: m.rsvpStatus,
        dietary: m.dietary,
        allergies: m.allergies,
        needsWheelchair: m.needsWheelchair,
        prefersWarm: m.prefersWarm,
        prefersQuiet: m.prefersQuiet,
        avoidDraught: m.avoidDraught,
        specialNotes: m.specialNotes,
        eventIds: m.eventIds,
      },
      now
    );
    if (ok) updatedCount++;
  }

  for (const pref of input.eventPreferences ?? []) {
    if (!allowedIds.has(pref.guestId)) continue;
    await store.upsertEventPreference({
      weddingId: inv.weddingId,
      householdId: inv.householdId,
      guestId: pref.guestId,
      eventId: pref.eventId,
      attending: pref.attending,
      firstChoiceSlotId: pref.firstChoiceSlotId ?? null,
      secondChoiceSlotId: pref.secondChoiceSlotId ?? null,
      thirdChoiceSlotId: pref.thirdChoiceSlotId ?? null,
      flexibleTiming: Boolean(pref.flexibleTiming),
      arrivalWindow: pref.arrivalWindow ?? '',
      departureWindow: pref.departureWindow ?? '',
      notes: pref.notes ?? '',
    });
  }

  await store.markInvitationSubmitted(inv.id, inv.weddingId, now);
  await store.saveRsvpSubmission({
    id: `rsvp_${crypto.randomUUID().slice(0, 10)}`,
    weddingId: inv.weddingId,
    householdId: inv.householdId,
    invitationId: inv.id,
    isLate: input.members.some((m) => m.rsvpStatus === 'late_confirmed'),
    payload: { members: input.members.length },
    submittedAt: now,
  });

  await store.saveNotification({
    id: `notif_${crypto.randomUUID().slice(0, 10)}`,
    weddingId: inv.weddingId,
    type: 'rsvp',
    title: 'Household RSVP submitted',
    message: `${updatedCount} guest response(s) saved securely via invitation link.`,
    severity: 'info',
    isRead: false,
    linkPath: '/app/rsvps',
    createdAt: now,
  });

  const busResult = await publishEventBridgeEvent('rsvp.submitted', {
    weddingId: inv.weddingId,
    householdId: inv.householdId,
    updatedMembers: updatedCount,
    submittedAt: now,
  });

  return jsonResponse(
    200,
    {
      success: true,
      storageMode: store.mode,
      householdId: inv.householdId,
      updatedMembers: updatedCount,
      eventBridgeMode: busResult.mode,
      submittedAt: now,
    },
    origin
  );
}
