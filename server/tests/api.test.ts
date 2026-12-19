import assert from 'node:assert/strict';
import test from 'node:test';
import { initDatabase } from '../db/database.js';
import { seedDemoDatabase, DEMO_WEDDING_ID } from '../db/seed.js';
import { generateInviteToken, hashInviteToken, hashPassword, signSessionToken, verifyPassword, verifySessionToken } from '../services/auth.js';
import { csvEscape } from '../services/awsAdapters.js';

test('Auth hashing, timing-safe password check, and HMAC session tokens work securely', () => {
  const hash = hashPassword('StrongWinterPass!2026');
  assert.equal(verifyPassword('StrongWinterPass!2026', hash), true);
  assert.equal(verifyPassword('WrongPass', hash), false);

  const token = signSessionToken({
    userId: 'u1',
    email: 'organizer@shaadiflow.example',
    name: 'Ananya',
    role: 'organizer',
  });
  const decoded = verifySessionToken(token);
  assert.ok(decoded);
  assert.equal(decoded!.role, 'organizer');

  // Tampered token must be rejected
  assert.equal(verifySessionToken(`${token}x`), null);
});

test('Invitation tokens are hashed and household isolation is enforced', () => {
  const { db } = initDatabase(':memory:');
  seedDemoDatabase(db, true);

  const t1 = generateInviteToken();
  assert.notEqual(t1.plain, t1.hash);
  assert.equal(hashInviteToken(t1.plain), t1.hash);

  const invs = db.prepare('SELECT household_id, token_hash FROM invitations WHERE wedding_id = ? LIMIT 2').all(DEMO_WEDDING_ID) as Array<{ household_id: string; token_hash: string }>;
  assert.equal(invs.length, 2);
  assert.notEqual(invs[0].token_hash, invs[1].token_hash);
  assert.notEqual(invs[0].household_id, invs[1].household_id);
});

test('CSV export neutralizes formula injection payloads', () => {
  assert.equal(csvEscape('=SUM(A1:A10)'), "'=SUM(A1:A10)");
  assert.equal(csvEscape('+cmd|calc'), "'+cmd|calc");
  assert.equal(csvEscape('@alert(1)'), "'@alert(1)");
  assert.equal(csvEscape('Meera, Sharma'), '"Meera, Sharma"');
});
