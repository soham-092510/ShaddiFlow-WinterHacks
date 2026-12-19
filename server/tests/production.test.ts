import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { DEMO_EVENTS, DEMO_WEDDING_ID } from '../db/seed.js';
import { DynamoDbStore, InMemoryDynamoClient } from '../storage/dynamodbAdapter.js';
import { seedStoreFromDemo } from '../storage/dynamoSeed.js';
import { handler as organizerApi } from '../lambdas/organizerApi.js';
import { handler as validateConstraints } from '../lambdas/constraintValidator.js';
import { handler as allocateSlots } from '../lambdas/slotAllocator.js';
import { handler as optimizeSeating } from '../lambdas/seatingOptimizer.js';
import { handler as generateReport } from '../lambdas/reportGenerator.js';
import { handler as dispatchNotif } from '../lambdas/notificationDispatcher.js';
import type { ApiGatewayHttpEvent } from '../lambdas/_http.js';

function makeJwtEvent(
  method: string,
  rawPath: string,
  role: 'organizer' | 'coordinator' | null,
  opts: { pathParameters?: Record<string, string>; body?: unknown; queryStringParameters?: Record<string, string> } = {}
): ApiGatewayHttpEvent {
  return {
    rawPath,
    pathParameters: opts.pathParameters,
    queryStringParameters: opts.queryStringParameters,
    headers: { origin: 'https://main.shaadiflow.amplifyapp.com' },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    requestContext: {
      http: { method, path: rawPath },
      ...(role
        ? {
            authorizer: {
              jwt: {
                claims: {
                  sub: role === 'organizer' ? 'cog_org_1' : 'cog_coord_1',
                  email: `${role}@shaadiflow.example`,
                  name: role === 'organizer' ? 'Ananya Sharma' : 'Rohan Kulkarni',
                  'cognito:groups': [role],
                },
              },
            },
          }
        : {}),
    },
  };
}

test('Idempotent 400-guest DynamoDB seeder populates exact dataset without duplicates', async () => {
  const client = new InMemoryDynamoClient();
  const store = new DynamoDbStore(client);

  const first = await seedStoreFromDemo(store);
  assert.equal(first.seeded, true);
  assert.equal(first.guestCount, 400);
  assert.equal(first.households, 117);
  assert.equal(first.tables, 42);
  const countAfterFirst = client.size();

  // Second run must be a no-op (zero duplicate records!)
  const second = await seedStoreFromDemo(store);
  assert.equal(second.seeded, false);
  assert.equal(second.guestCount, 400);
  assert.equal(client.size(), countAfterFirst);
});

test('OrganizerApi enforces Cognito 401 and strict RBAC 403 on sensitive routes', async () => {
  const store = new DynamoDbStore(new InMemoryDynamoClient());
  await seedStoreFromDemo(store);

  // Public health works without JWT
  const health = await organizerApi(makeJwtEvent('GET', '/api/health', null), store);
  assert.equal(health.statusCode, 200);

  // Missing JWT -> 401 on ALL protected routes
  const protectedPaths = [
    ['GET', `/api/weddings/${DEMO_WEDDING_ID}/overview`, { weddingId: DEMO_WEDDING_ID }],
    ['GET', `/api/weddings/${DEMO_WEDDING_ID}/guests`, { weddingId: DEMO_WEDDING_ID }],
    ['GET', `/api/weddings/${DEMO_WEDDING_ID}/settings`, { weddingId: DEMO_WEDDING_ID }],
    ['GET', `/api/weddings/${DEMO_WEDDING_ID}/invitations`, { weddingId: DEMO_WEDDING_ID }],
    ['PUT', `/api/weddings/${DEMO_WEDDING_ID}/venue`, { weddingId: DEMO_WEDDING_ID }],
    ['GET', `/api/weddings/${DEMO_WEDDING_ID}/coordinator`, { weddingId: DEMO_WEDDING_ID }],
  ] as const;

  for (const [m, p, pp] of protectedPaths) {
    const res = await organizerApi(makeJwtEvent(m, p, null, { pathParameters: pp }), store);
    assert.equal(res.statusCode, 401, `Expected 401 for unauthenticated ${m} ${p}`);
  }

  // Coordinator JWT -> 403 on organizer-only routes
  const coordForbidden = [
    ['GET', `/api/weddings/${DEMO_WEDDING_ID}/settings`, { weddingId: DEMO_WEDDING_ID }, undefined],
    ['GET', `/api/weddings/${DEMO_WEDDING_ID}/invitations`, { weddingId: DEMO_WEDDING_ID }, undefined],
    ['POST', `/api/weddings/${DEMO_WEDDING_ID}/guests`, { weddingId: DEMO_WEDDING_ID }, { firstName: 'Hack' }],
    ['DELETE', `/api/weddings/${DEMO_WEDDING_ID}/guests/g_001`, { weddingId: DEMO_WEDDING_ID, guestId: 'g_001' }, undefined],
    ['PUT', `/api/weddings/${DEMO_WEDDING_ID}/venue`, { weddingId: DEMO_WEDDING_ID }, { elements: [] }],
    ['PATCH', `/api/weddings/${DEMO_WEDDING_ID}/guests/g_001`, { weddingId: DEMO_WEDDING_ID, guestId: 'g_001' }, { dietary: 'vegan' }],
  ] as const;

  for (const [m, p, pp, body] of coordForbidden) {
    const res = await organizerApi(makeJwtEvent(m, p, 'coordinator', { pathParameters: pp, body }), store);
    assert.equal(res.statusCode, 403, `Expected 403 for coordinator ${m} ${p}`);
  }

  // Coordinator CAN check in a guest
  const checkIn = await organizerApi(
    makeJwtEvent('PATCH', `/api/weddings/${DEMO_WEDDING_ID}/guests/g_001`, 'coordinator', {
      pathParameters: { weddingId: DEMO_WEDDING_ID, guestId: 'g_001' },
      body: { checkInStatus: 'arrived' },
    }),
    store
  );
  assert.equal(checkIn.statusCode, 200);
  assert.equal(JSON.parse(checkIn.body).guest.checkInStatus, 'arrived');
});

test('OrganizerApi handles full CRUD, missing resources (404), and duplicate operations', async () => {
  const store = new DynamoDbStore(new InMemoryDynamoClient());
  await seedStoreFromDemo(store);

  // Missing wedding -> 404
  const noWed = await organizerApi(
    makeJwtEvent('GET', '/api/weddings/wed_missing/overview', 'organizer', { pathParameters: { weddingId: 'wed_missing' } }),
    store
  );
  assert.equal(noWed.statusCode, 404);

  // Create -> Read -> Update -> Delete guest
  const createRes = await organizerApi(
    makeJwtEvent('POST', `/api/weddings/${DEMO_WEDDING_ID}/guests`, 'organizer', {
      pathParameters: { weddingId: DEMO_WEDDING_ID },
      body: { firstName: 'Raghav', lastName: 'Cloud', dietary: 'jain', rsvpStatus: 'confirmed' },
    }),
    store
  );
  assert.equal(createRes.statusCode, 201);
  const newId = JSON.parse(createRes.body).guest.id;

  const delRes = await organizerApi(
    makeJwtEvent('DELETE', `/api/weddings/${DEMO_WEDDING_ID}/guests/${newId}`, 'organizer', {
      pathParameters: { weddingId: DEMO_WEDDING_ID, guestId: newId },
    }),
    store
  );
  assert.equal(delRes.statusCode, 200);

  // Deleting again -> 404
  const delAgain = await organizerApi(
    makeJwtEvent('DELETE', `/api/weddings/${DEMO_WEDDING_ID}/guests/${newId}`, 'organizer', {
      pathParameters: { weddingId: DEMO_WEDDING_ID, guestId: newId },
    }),
    store
  );
  assert.equal(delAgain.statusCode, 404);

  // Regenerate + revoke invitation
  const invs = JSON.parse(
    (await organizerApi(makeJwtEvent('GET', `/api/weddings/${DEMO_WEDDING_ID}/invitations`, 'organizer', { pathParameters: { weddingId: DEMO_WEDDING_ID } }), store)).body
  ).invitations;
  const targetInvId = invs[0].id;
  const regen = await organizerApi(
    makeJwtEvent('POST', `/api/weddings/${DEMO_WEDDING_ID}/invitations/${targetInvId}/regenerate`, 'organizer', {
      pathParameters: { weddingId: DEMO_WEDDING_ID, invId: targetInvId },
    }),
    store
  );
  assert.equal(regen.statusCode, 200);
  const rev = await organizerApi(
    makeJwtEvent('POST', `/api/weddings/${DEMO_WEDDING_ID}/invitations/${targetInvId}/revoke`, 'organizer', {
      pathParameters: { weddingId: DEMO_WEDDING_ID, invId: targetInvId },
    }),
    store
  );
  assert.equal(rev.statusCode, 200);
});

test('Step Functions Lambda input/output contract passes end-to-end on 400-guest DynamoDB', async () => {
  const store = new DynamoDbStore(new InMemoryDynamoClient());
  await seedStoreFromDemo(store);

  const checkRes = await validateConstraints({ weddingId: DEMO_WEDDING_ID, eventId: DEMO_EVENTS.lunch }, store);
  assert.equal(checkRes.statusCode, 200);
  const checkBody = JSON.parse(checkRes.body);
  assert.equal(checkBody.hardInfeasible, false);

  const slotRes = await allocateSlots({ weddingId: DEMO_WEDDING_ID, eventId: DEMO_EVENTS.lunch }, store);
  assert.equal(slotRes.statusCode, 200);
  const slotBody = JSON.parse(slotRes.body);
  assert.equal(slotBody.assignments.length, 380);

  const optRes = await optimizeSeating({ weddingId: DEMO_WEDDING_ID, eventId: DEMO_EVENTS.lunch, persistDraft: true, seed: 20261220 }, store);
  assert.equal(optRes.statusCode, 200);
  const optBody = JSON.parse(optRes.body);
  assert.equal(optBody.summary.assignedSeats, 380);
  assert.equal(optBody.summary.hardViolationsCount, 0);

  const finalVal = await validateConstraints({ weddingId: DEMO_WEDDING_ID, eventId: DEMO_EVENTS.lunch, assignments: optBody.seatAssignments }, store);
  assert.equal(JSON.parse(finalVal.body).hardCount, 0);

  const rep = await generateReport({ pathParameters: { weddingId: DEMO_WEDDING_ID, type: 'dietary' } }, store);
  assert.equal(rep.statusCode, 200);
  assert.ok(rep.body.split('\n').length >= 380);

  const notif = await dispatchNotif({ subject: 'Cloud draft ready', bodyText: `Version ${optBody.versionId}`, weddingId: DEMO_WEDDING_ID });
  assert.equal(notif.statusCode, 200);
});

test('AWS SAM template enforces Cognito JWT, 14-day CloudWatch logs, DynamoDB mode, and no wildcard IAM', async () => {
  const yaml = fs.readFileSync(path.resolve(process.cwd(), 'aws', 'template.yaml'), 'utf8');
  assert.ok(yaml.includes('CognitoJwtAuthorizer'), 'Cognito JWT authorizer required');
  assert.ok(yaml.includes('OrganizerGroup'), 'Cognito organizer group required');
  assert.ok(yaml.includes('CoordinatorGroup'), 'Cognito coordinator group required');
  assert.ok(yaml.includes('STORAGE_MODE: dynamodb'), 'Lambdas must run in dynamodb mode');
  assert.ok(yaml.includes('OrganizerApiFunction'), 'OrganizerApiFunction must be defined');
  assert.ok(yaml.includes('HttpApiUrl'), 'HttpApiUrl output required for Amplify');
  assert.equal(yaml.includes("Resource: '*'"), false, 'Wildcard IAM Resource must not be present');

  const logRetentionMatches = yaml.match(/RetentionInDays:\s*14/g) ?? [];
  assert.equal(logRetentionMatches.length, 9, `Expected 9 Lambda log groups with 14-day retention, found ${logRetentionMatches.length}`);
  assert.equal(
    yaml.includes('ValidatePreferencesLambdaArn: !GetAtt InvitationValidatorFunction.Arn'),
    false,
    'ValidatePreferences must not invoke InvitationValidatorFunction (which requires a private RSVP token)'
  );

  // Verify Step Functions ASL preserves execution input via ResultPath and parses Lambda JSON body
  const asl = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'aws', 'state-machine', 'shaadiflow-optimizer.asl.json'), 'utf8'));
  assert.equal(asl.States.EvaluateFeasibility.Choices[0].Variable, '$.constraintCheck.parsed.hardInfeasible');
  for (const [stateName, state] of Object.entries<Record<string, unknown>>(asl.States)) {
    if (state.Type === 'Task') {
      assert.ok(typeof state.ResultPath === 'string', `Task state ${stateName} must define ResultPath to preserve weddingId/eventId`);
    }
  }
  assert.equal(asl.States.CheckConstraints.ResultSelector['parsed.$'], 'States.StringToJson($.body)');

  // Confirm organizerApi bundle exists and imports cleanly when built
  const bundlePath = path.resolve(process.cwd(), 'dist-lambdas', 'organizerApi', 'index.mjs');
  if (fs.existsSync(bundlePath)) {
    const mod = await import(pathToFileURL(bundlePath).href);
    assert.equal(typeof mod.handler, 'function');
  }
});

test('Frontend API client uses VITE_API_BASE_URL without hardcoding localhost', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'src', 'lib', 'api.ts'), 'utf8');
  assert.ok(src.includes('VITE_API_BASE_URL'));
  assert.equal(src.includes('http://localhost'), false, 'api.ts must not hardcode localhost URLs');
});

test('Cloud parity routes (catering, rsvps, events, slots, lock, approve, late-rsvp, demo-invites, dispatch) work on DynamoDB', async () => {
  const store = new DynamoDbStore(new InMemoryDynamoClient());
  await seedStoreFromDemo(store);

  const demoInv = await organizerApi(makeJwtEvent('GET', '/api/public/demo-invites', null), store);
  assert.equal(demoInv.statusCode, 200);
  assert.deepEqual(JSON.parse(demoInv.body).invites, []);

  const cat = await organizerApi(
    makeJwtEvent('GET', `/api/weddings/${DEMO_WEDDING_ID}/catering`, 'organizer', { pathParameters: { weddingId: DEMO_WEDDING_ID } }),
    store
  );
  assert.equal(cat.statusCode, 200);
  assert.equal(JSON.parse(cat.body).totalMeals, 380);

  const rsvps = await organizerApi(
    makeJwtEvent('GET', `/api/weddings/${DEMO_WEDDING_ID}/rsvps`, 'coordinator', { pathParameters: { weddingId: DEMO_WEDDING_ID } }),
    store
  );
  assert.equal(rsvps.statusCode, 200);
  assert.ok(Array.isArray(JSON.parse(rsvps.body).pendingHouseholds));

  const evs = await organizerApi(
    makeJwtEvent('GET', `/api/weddings/${DEMO_WEDDING_ID}/events`, 'organizer', { pathParameters: { weddingId: DEMO_WEDDING_ID } }),
    store
  );
  assert.equal(evs.statusCode, 200);
  const lunch = JSON.parse(evs.body).events.find((e: { id: string }) => e.id === DEMO_EVENTS.lunch);
  assert.ok(lunch.slotStats.length === 4);

  const slotPatch = await organizerApi(
    makeJwtEvent('PATCH', `/api/weddings/${DEMO_WEDDING_ID}/slots/slot_lunch_a`, 'organizer', {
      pathParameters: { weddingId: DEMO_WEDDING_ID, slotId: 'slot_lunch_a' },
      body: { capacity: 110 },
    }),
    store
  );
  assert.equal(slotPatch.statusCode, 200);

  const late = await organizerApi(
    makeJwtEvent('POST', `/api/weddings/${DEMO_WEDDING_ID}/demo/late-rsvp`, 'organizer', {
      pathParameters: { weddingId: DEMO_WEDDING_ID },
    }),
    store
  );
  assert.equal(late.statusCode, 200);
  const draftId = JSON.parse(late.body).pipeline.versionId;
  assert.equal(JSON.parse(late.body).pipeline.result.summary.assignedSeats, 384);

  // Approve draft WITHOUT passing eventId in body (matches SmartSeatingPage.tsx)
  const approve = await organizerApi(
    makeJwtEvent('POST', `/api/weddings/${DEMO_WEDDING_ID}/seating/versions/${draftId}/approve`, 'organizer', {
      pathParameters: { weddingId: DEMO_WEDDING_ID, versionId: draftId },
    }),
    store
  );
  assert.equal(approve.statusCode, 200);
  assert.equal(JSON.parse(approve.body).approved, true);

  // Cannot discard an approved version
  const delApproved = await organizerApi(
    makeJwtEvent('DELETE', `/api/weddings/${DEMO_WEDDING_ID}/seating/versions/${draftId}`, 'organizer', {
      pathParameters: { weddingId: DEMO_WEDDING_ID, versionId: draftId },
    }),
    store
  );
  assert.equal(delApproved.statusCode, 400);

  // Public invitation RSVP path exists in SAM template
  const yaml = fs.readFileSync(path.resolve(process.cwd(), 'aws', 'template.yaml'), 'utf8');
  assert.ok(yaml.includes('Path: /api/public/invitations/{token}/rsvp'));
  assert.ok(yaml.includes('ALLOW_USER_PASSWORD_AUTH'));
});

test('Cognito JWT helper, CI/CD workflows, and Amplify build config are release-ready', () => {
  const cognitoSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'lib', 'cognito.ts'), 'utf8');
  assert.ok(cognitoSrc.includes('USER_PASSWORD_AUTH'));
  assert.ok(cognitoSrc.includes('decodeCognitoIdToken'));

  const authSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'lib', 'auth.tsx'), 'utf8');
  assert.ok(authSrc.includes('isCognitoConfigured'));

  const ciYaml = fs.readFileSync(path.resolve(process.cwd(), '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.ok(ciYaml.includes('npm test'));
  assert.ok(ciYaml.includes('sam validate --lint'));

  const deployYaml = fs.readFileSync(path.resolve(process.cwd(), '.github', 'workflows', 'deploy-backend.yml'), 'utf8');
  assert.ok(deployYaml.includes('id-token: write'));
  assert.ok(deployYaml.includes('AWS_DEPLOY_ROLE_ARN'));

  const amplifyYaml = fs.readFileSync(path.resolve(process.cwd(), 'amplify.yml'), 'utf8');
  assert.ok(amplifyYaml.includes('npm run build:client'));
  assert.ok(amplifyYaml.includes('baseDirectory: dist'));
});
