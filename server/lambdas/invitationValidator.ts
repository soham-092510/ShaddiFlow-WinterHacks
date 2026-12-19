import { getDb } from '../db/database.js';
import { hashInviteToken } from '../services/auth.js';
import { mapHouseholdRow, mapGuestRow } from './pipeline.js';

export async function handler(event: { token?: string; pathParameters?: { token?: string } }) {
  const token = event.token ?? event.pathParameters?.token;
  if (!token) {
    return { statusCode: 400, body: JSON.stringify({ valid: false, error: 'Missing invitation token' }) };
  }
  const db = getDb();
  const inv = db.prepare('SELECT * FROM invitations WHERE token_hash = ?').get(hashInviteToken(token)) as Record<string, unknown> | undefined;
  if (!inv) {
    return { statusCode: 404, body: JSON.stringify({ valid: false, error: 'Invitation not found' }) };
  }
  if (inv.status === 'revoked') {
    return { statusCode: 403, body: JSON.stringify({ valid: false, error: 'Invitation revoked' }) };
  }
  if (new Date(String(inv.expires_at)).getTime() < Date.now()) {
    return { statusCode: 410, body: JSON.stringify({ valid: false, error: 'Invitation expired' }) };
  }
  const household = db.prepare('SELECT * FROM households WHERE id = ?').get(String(inv.household_id)) as Record<string, unknown>;
  const members = (db.prepare('SELECT * FROM guests WHERE household_id = ?').all(String(inv.household_id)) as Array<Record<string, unknown>>).map(mapGuestRow);
  return {
    statusCode: 200,
    body: JSON.stringify({
      valid: true,
      invitationId: String(inv.id),
      household: mapHouseholdRow(household),
      memberCount: members.length,
    }),
  };
}
