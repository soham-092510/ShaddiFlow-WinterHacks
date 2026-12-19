import { hashInviteToken } from '../services/auth.js';
import { getStore } from '../storage/storeFactory.js';
import type { ShaadiFlowStore } from '../storage/types.js';
import { jsonResponse, type ApiGatewayHttpEvent } from './_http.js';

export interface InvitationValidatorEvent extends ApiGatewayHttpEvent {
  token?: string;
}

export async function handler(event: InvitationValidatorEvent, storeOverride?: ShaadiFlowStore) {
  const origin = event?.headers?.origin || event?.headers?.Origin;
  const token = event?.token ?? event?.pathParameters?.token;
  if (!token || token.trim().length < 6) {
    return jsonResponse(400, { valid: false, error: 'Missing or invalid invitation token.' }, origin);
  }

  const store = await getStore(storeOverride);
  const inv = await store.getInvitationByTokenHash(hashInviteToken(token));
  if (!inv) {
    return jsonResponse(404, { valid: false, error: 'Invitation not found.' }, origin);
  }
  if (inv.status === 'revoked') {
    return jsonResponse(403, { valid: false, error: 'Invitation has been revoked.' }, origin);
  }
  if (new Date(inv.expiresAt).getTime() < Date.now()) {
    return jsonResponse(410, { valid: false, error: 'Invitation has expired.' }, origin);
  }

  if (inv.status === 'created' || inv.status === 'sent') {
    await store.markInvitationOpened(inv.id, inv.weddingId, new Date().toISOString());
  }

  const household = await store.getHousehold(inv.weddingId, inv.householdId);
  const members = await store.listGuestsByHousehold(inv.weddingId, inv.householdId);

  return jsonResponse(
    200,
    {
      valid: true,
      storageMode: store.mode,
      invitationId: inv.id,
      weddingId: inv.weddingId,
      household,
      members: members.map((g) => ({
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
        eventIds: g.eventIds,
      })),
    },
    origin
  );
}
