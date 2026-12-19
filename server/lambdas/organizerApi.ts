import crypto from 'node:crypto';
import type { Guest, VenueElement } from '../../shared/types.js';
import { runSeatingOptimization, validateSeatingPlan } from '../../shared/optimizer/seatingOptimizer.js';
import { optimizeEventSlots } from '../../shared/optimizer/slotOptimizer.js';
import { generateInviteToken } from '../services/auth.js';
import { dispatchNotification, getAwsRuntimeStatus } from '../services/awsAdapters.js';
import { seedStoreFromDemo } from '../storage/dynamoSeed.js';
import { getStore } from '../storage/storeFactory.js';
import type { ShaadiFlowStore } from '../storage/types.js';
import {
  jsonResponse,
  parseEventBody,
  requireAuthRole,
  withLambdaErrorHandling,
  type ApiGatewayHttpEvent,
} from './_http.js';

/**
 * Cloud-parity Organizer & Coordinator API Lambda backed by `ShaadiFlowStore`
 * (Amazon DynamoDB single-table in AWS / SQLite locally).
 * Protected by API Gateway Cognito JWT Authorizer + defense-in-depth RBAC claims check.
 */
export async function handler(event: ApiGatewayHttpEvent, storeOverride?: ShaadiFlowStore) {
  return withLambdaErrorHandling('organizerApi', event, async () => {
    const origin = event?.headers?.origin || event?.headers?.Origin;
    const method = (event?.requestContext?.http?.method || 'GET').toUpperCase();
    const rawPath = (event?.rawPath || event?.requestContext?.http?.path || '').replace(/\/+$/, '');

    if (method === 'OPTIONS') {
      return jsonResponse(204, {}, origin);
    }

    // Public endpoints (no Cognito JWT required)
    if (method === 'GET' && rawPath === '/api/health') {
      return jsonResponse(
        200,
        { ok: true, service: 'shaadiflow-cloud-api', timestamp: new Date().toISOString(), awsMode: getAwsRuntimeStatus().mode },
        origin
      );
    }
    if (method === 'GET' && rawPath === '/api/public/aws-status') {
      return jsonResponse(200, getAwsRuntimeStatus(), origin);
    }
    if (method === 'GET' && rawPath === '/api/public/demo-invites') {
      // Cloud mode does not expose raw invitation tokens publicly.
      return jsonResponse(200, { invites: [], mode: 'cloud_protected' }, origin);
    }

    const store = await getStore(storeOverride);
    const weddingId = event?.pathParameters?.weddingId;

    // ------------------------------------------------------------------
    // GET /api/weddings/{weddingId}/overview (organizer | coordinator)
    // ------------------------------------------------------------------
    if (method === 'GET' && /^\/api\/weddings\/[^/]+\/overview$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer', 'coordinator']);
      if (!auth.ok) return auth.response;

      const wedding = await store.getWedding(weddingId);
      if (!wedding) return jsonResponse(404, { error: 'Wedding not found.' }, origin);

      const [guests, households, events, elements, constraints, notifications] = await Promise.all([
        store.listGuests(weddingId),
        store.listHouseholds(weddingId),
        store.listEvents(weddingId),
        store.listVenueElements(weddingId),
        store.listConstraints(weddingId),
        store.listNotifications(weddingId),
      ]);
      const confirmed = guests.filter((g) => g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed');
      const tables = elements.filter((e) => e.kind === 'table');
      const totalCapacity = tables.reduce((s, t) => s + t.capacity, 0);

      return jsonResponse(
        200,
        {
          storageMode: store.mode,
          wedding,
          metrics: {
            totalInvited: guests.length,
            confirmedGuests: confirmed.length,
            pendingRsvps: guests.filter((g) => g.rsvpStatus === 'pending').length,
            declinedGuests: guests.filter((g) => g.rsvpStatus === 'declined').length,
            totalHouseholds: households.length,
            totalEvents: events.length,
            seatingCapacity: totalCapacity,
            wheelchairNeeds: confirmed.filter((g) => g.needsWheelchair).length,
            elderlyGuests: confirmed.filter((g) => g.ageGroup === 'senior').length,
            keepApartPairs: constraints.filter((c) => c.active && c.type === 'keep_apart').length,
          },
          notifications: notifications.slice(0, 8),
        },
        origin
      );
    }

    // ------------------------------------------------------------------
    // GET /api/weddings/{weddingId}/guests
    // ------------------------------------------------------------------
    if (method === 'GET' && /^\/api\/weddings\/[^/]+\/guests$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer', 'coordinator']);
      if (!auth.ok) return auth.response;

      const [guests, households] = await Promise.all([
        store.listGuests(weddingId),
        store.listHouseholds(weddingId),
      ]);
      const search = (event?.queryStringParameters?.search || '').toLowerCase().trim();
      const filtered = search
        ? guests.filter((g) => g.fullName.toLowerCase().includes(search) || g.email.toLowerCase().includes(search))
        : guests;
      return jsonResponse(200, { guests: filtered, households, total: filtered.length }, origin);
    }

    // ------------------------------------------------------------------
    // POST /api/weddings/{weddingId}/guests (organizer only)
    // ------------------------------------------------------------------
    if (method === 'POST' && /^\/api\/weddings\/[^/]+\/guests$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer']);
      if (!auth.ok) return auth.response;

      const body = parseEventBody<Record<string, unknown>>(event);
      const firstName = String(body.firstName || '').trim();
      const lastName = String(body.lastName || '').trim();
      if (!firstName) return jsonResponse(400, { error: 'firstName is required.' }, origin);

      const now = new Date().toISOString();
      let householdId = body.householdId ? String(body.householdId) : '';
      if (!householdId) {
        householdId = `hh_${crypto.randomUUID().slice(0, 10)}`;
        await store.saveHousehold({
          id: householdId,
          weddingId,
          name: String(body.householdName || `${lastName || firstName} Family`),
          familyGroup: String(body.side || 'friend'),
          side: (String(body.side || 'friend') as 'bride' | 'groom' | 'both' | 'friend' | 'colleague'),
          city: 'Jaipur',
          primaryContactName: `${firstName} ${lastName}`.trim(),
          primaryContactPhone: String(body.phone || ''),
          primaryContactEmail: String(body.email || ''),
          notes: '',
          isLateRsvp: body.rsvpStatus === 'late_confirmed',
          createdAt: now,
        });
      }
      const eventIds = await store.listEventIds(weddingId);
      const guestId = `g_${crypto.randomUUID().slice(0, 10)}`;
      const guest = {
        id: guestId,
        weddingId,
        householdId,
        firstName,
        lastName,
        fullName: `${firstName} ${lastName}`.trim(),
        relationship: String(body.relationship || 'Guest'),
        side: (String(body.side || 'friend') as 'bride' | 'groom' | 'both' | 'friend' | 'colleague'),
        ageGroup: (String(body.ageGroup || 'adult') as 'child' | 'adult' | 'senior'),
        age: Number(body.age ?? 32),
        email: String(body.email || ''),
        phone: String(body.phone || ''),
        rsvpStatus: (String(body.rsvpStatus || 'confirmed') as 'pending' | 'confirmed' | 'declined' | 'late_confirmed'),
        isPlusOne: false,
        dietary: (String(body.dietary || 'vegetarian') as 'vegetarian' | 'jain' | 'vegan' | 'non_veg' | 'eggetarian' | 'kids'),
        allergies: String(body.allergies || ''),
        needsWheelchair: Boolean(body.needsWheelchair),
        mobilityNotes: '',
        prefersWarm: Boolean(body.prefersWarm),
        prefersQuiet: Boolean(body.prefersQuiet),
        avoidDraught: Boolean(body.avoidDraught),
        preferredTableType: 'any' as const,
        preferredLanguage: 'English',
        specialNotes: String(body.specialNotes || ''),
        eventIds,
        checkInStatus: 'not_arrived' as const,
        checkedInAt: null,
        updatedAt: now,
      };
      await store.saveGuest(guest);
      await store.saveAuditLog({
        id: `aud_${crypto.randomUUID().slice(0, 10)}`,
        weddingId,
        actorName: auth.user.name,
        actorRole: auth.user.role,
        action: 'ADD_GUEST',
        entityType: 'guest',
        entityId: guestId,
        details: { fullName: guest.fullName },
        createdAt: now,
      });
      return jsonResponse(201, { guest }, origin);
    }

    // ------------------------------------------------------------------
    // PATCH /api/weddings/{weddingId}/guests/{guestId} (RBAC scoped!)
    // ------------------------------------------------------------------
    if (method === 'PATCH' && /^\/api\/weddings\/[^/]+\/guests\/[^/]+$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer', 'coordinator']);
      if (!auth.ok) return auth.response;

      const guestId = event?.pathParameters?.guestId;
      if (!guestId) return jsonResponse(400, { error: 'guestId is required.' }, origin);

      const existing = await store.getGuest(weddingId, guestId);
      if (!existing) return jsonResponse(404, { error: 'Guest not found.' }, origin);

      const body = parseEventBody<Record<string, unknown>>(event);
      const now = new Date().toISOString();

      if (auth.user.role === 'coordinator') {
        const nextStatus = String(body.checkInStatus || '');
        if (!['not_arrived', 'arrived', 'seated', 'checked_out'].includes(nextStatus)) {
          return jsonResponse(403, { error: 'Coordinators can only update guest check-in status.' }, origin);
        }
        await store.updateGuestFields(
          weddingId,
          '',
          guestId,
          { checkInStatus: nextStatus as 'not_arrived' | 'arrived' | 'seated' | 'checked_out', checkedInAt: now },
          now
        );
        return jsonResponse(200, { guest: await store.getGuest(weddingId, guestId) }, origin);
      }

      await store.updateGuestFields(
        weddingId,
        '',
        guestId,
        {
          rsvpStatus: body.rsvpStatus as 'pending' | 'confirmed' | 'declined' | 'late_confirmed' | undefined,
          dietary: body.dietary as 'vegetarian' | 'jain' | 'vegan' | 'non_veg' | 'eggetarian' | 'kids' | undefined,
          allergies: typeof body.allergies === 'string' ? body.allergies : undefined,
          needsWheelchair: typeof body.needsWheelchair === 'boolean' ? body.needsWheelchair : undefined,
          prefersWarm: typeof body.prefersWarm === 'boolean' ? body.prefersWarm : undefined,
          checkInStatus: body.checkInStatus as 'not_arrived' | 'arrived' | 'seated' | 'checked_out' | undefined,
        },
        now
      );
      return jsonResponse(200, { guest: await store.getGuest(weddingId, guestId) }, origin);
    }

    // ------------------------------------------------------------------
    // DELETE /api/weddings/{weddingId}/guests/{guestId} (organizer only)
    // ------------------------------------------------------------------
    if (method === 'DELETE' && /^\/api\/weddings\/[^/]+\/guests\/[^/]+$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer']);
      if (!auth.ok) return auth.response;

      const guestId = event?.pathParameters?.guestId;
      if (!guestId) return jsonResponse(400, { error: 'guestId is required.' }, origin);
      const deleted = await store.deleteGuest(weddingId, guestId);
      if (!deleted) return jsonResponse(404, { error: 'Guest not found.' }, origin);
      return jsonResponse(200, { deleted: true }, origin);
    }

    // ------------------------------------------------------------------
    // GET / PUT /api/weddings/{weddingId}/venue (PUT = organizer only)
    // ------------------------------------------------------------------
    if (/^\/api\/weddings\/[^/]+\/venue$/.test(rawPath) && weddingId) {
      if (method === 'GET') {
        const auth = requireAuthRole(event, ['organizer', 'coordinator']);
        if (!auth.ok) return auth.response;
        return jsonResponse(200, { elements: await store.listVenueElements(weddingId) }, origin);
      }
      if (method === 'PUT') {
        const auth = requireAuthRole(event, ['organizer']);
        if (!auth.ok) return auth.response;
        const body = parseEventBody<{ elements?: VenueElement[] }>(event);
        if (!Array.isArray(body.elements)) {
          return jsonResponse(400, { error: 'elements array is required.' }, origin);
        }
        await store.replaceVenueElements(weddingId, body.elements);
        await store.saveAuditLog({
          id: `aud_${crypto.randomUUID().slice(0, 10)}`,
          weddingId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: 'SAVE_VENUE_LAYOUT',
          entityType: 'venue',
          entityId: weddingId,
          details: { count: body.elements.length },
          createdAt: new Date().toISOString(),
        });
        return jsonResponse(200, { saved: true, count: body.elements.length }, origin);
      }
    }

    // ------------------------------------------------------------------
    // GET /api/weddings/{weddingId}/invitations (organizer only)
    // ------------------------------------------------------------------
    if (method === 'GET' && /^\/api\/weddings\/[^/]+\/invitations$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer']);
      if (!auth.ok) return auth.response;
      return jsonResponse(200, { invitations: await store.listInvitations(weddingId) }, origin);
    }

    // POST /api/weddings/{weddingId}/invitations/{invId}/regenerate | revoke
    if (method === 'POST' && /^\/api\/weddings\/[^/]+\/invitations\/[^/]+\/(regenerate|revoke)$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer']);
      if (!auth.ok) return auth.response;
      const invId = event?.pathParameters?.invId;
      if (!invId) return jsonResponse(400, { error: 'invId is required.' }, origin);

      if (rawPath.endsWith('/revoke')) {
        const ok = await store.updateInvitation(weddingId, invId, { status: 'revoked' });
        return ok ? jsonResponse(200, { status: 'revoked' }, origin) : jsonResponse(404, { error: 'Invitation not found.' }, origin);
      }
      const tok = generateInviteToken();
      const expiresAt = new Date(Date.now() + 45 * 86400_000).toISOString();
      const ok = await store.updateInvitation(weddingId, invId, {
        tokenHash: tok.hash,
        previewTokenHint: tok.hint,
        status: 'created',
        expiresAt,
      });
      return ok
        ? jsonResponse(200, { token: tok.plain, tokenHint: tok.hint, expiresAt, status: 'created' }, origin)
        : jsonResponse(404, { error: 'Invitation not found.' }, origin);
    }

    // ------------------------------------------------------------------
    // GET /api/weddings/{weddingId}/coordinator
    // ------------------------------------------------------------------
    if (method === 'GET' && /^\/api\/weddings\/[^/]+\/coordinator$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer', 'coordinator']);
      if (!auth.ok) return auth.response;

      const guests = (await store.listGuests(weddingId)).filter(
        (g) => g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed'
      );
      return jsonResponse(
        200,
        {
          storageMode: store.mode,
          checkInStats: {
            not_arrived: guests.filter((g) => g.checkInStatus === 'not_arrived').length,
            arrived: guests.filter((g) => g.checkInStatus === 'arrived').length,
            seated: guests.filter((g) => g.checkInStatus === 'seated').length,
            checked_out: guests.filter((g) => g.checkInStatus === 'checked_out').length,
          },
          guests,
        },
        origin
      );
    }

    // ------------------------------------------------------------------
    // GET /api/weddings/{weddingId}/settings (organizer ONLY -> 403 for coord)
    // ------------------------------------------------------------------
    if (method === 'GET' && /^\/api\/weddings\/[^/]+\/settings$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer']);
      if (!auth.ok) return auth.response;

      const [wedding, auditLogs, exports] = await Promise.all([
        store.getWedding(weddingId),
        store.listAuditLogs(weddingId),
        store.listExportRecords(weddingId),
      ]);
      if (!wedding) return jsonResponse(404, { error: 'Wedding not found.' }, origin);
      return jsonResponse(200, { wedding, auditLogs, exports, awsStatus: getAwsRuntimeStatus() }, origin);
    }

    // ------------------------------------------------------------------
    // GET /api/weddings/{weddingId}/seating/{eventId}
    // ------------------------------------------------------------------
    if (method === 'GET' && /^\/api\/weddings\/[^/]+\/seating\/[^/]+$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer', 'coordinator']);
      if (!auth.ok) return auth.response;
      const eventId = event?.pathParameters?.eventId || '';
      const [elements, guests, households, constraints, versions] = await Promise.all([
        store.listVenueElements(weddingId),
        store.listGuests(weddingId),
        store.listHouseholds(weddingId),
        store.listConstraints(weddingId),
        store.listPlanVersions(weddingId, eventId),
      ]);
      const activeVersion = versions.find((v) => v.status === 'draft') ?? versions.find((v) => v.status === 'approved') ?? versions[0];
      const seatAssignments = activeVersion ? await store.listSeatAssignments(weddingId, activeVersion.id) : [];
      return jsonResponse(200, { elements, guests, households, constraints, versions, activeVersionId: activeVersion?.id ?? null, seatAssignments }, origin);
    }

    // ------------------------------------------------------------------
    // POST /api/weddings/{weddingId}/seating/versions/{versionId}/approve (organizer)
    // ------------------------------------------------------------------
    if (method === 'POST' && /^\/api\/weddings\/[^/]+\/seating\/versions\/[^/]+\/approve$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer']);
      if (!auth.ok) return auth.response;
      const versionId = event?.pathParameters?.versionId || '';
      const body = parseEventBody<{ eventId?: string }>(event);
      let eventId = body.eventId;
      if (!eventId) {
        const events = await store.listEvents(weddingId);
        for (const ev of events) {
          const vs = await store.listPlanVersions(weddingId, ev.id);
          if (vs.some((v) => v.id === versionId)) {
            eventId = ev.id;
            break;
          }
        }
      }
      if (!eventId) return jsonResponse(404, { error: 'Plan version not found.' }, origin);
      const ok = await store.approvePlanVersion(weddingId, eventId, versionId, new Date().toISOString());
      return ok ? jsonResponse(200, { approved: true, versionId, eventId }, origin) : jsonResponse(404, { error: 'Plan version not found.' }, origin);
    }

    // ------------------------------------------------------------------
    // DELETE /api/weddings/{weddingId}/seating/versions/{versionId} (organizer)
    // ------------------------------------------------------------------
    if (method === 'DELETE' && /^\/api\/weddings\/[^/]+\/seating\/versions\/[^/]+$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer']);
      if (!auth.ok) return auth.response;
      const versionId = event?.pathParameters?.versionId || '';
      const events = await store.listEvents(weddingId);
      for (const ev of events) {
        const versions = await store.listPlanVersions(weddingId, ev.id);
        const target = versions.find((v) => v.id === versionId);
        if (target) {
          if (target.status === 'approved') {
            return jsonResponse(400, { error: 'Cannot discard the currently approved live plan.' }, origin);
          }
          const seats = await store.listSeatAssignments(weddingId, versionId);
          const slots = await store.listSlotAssignments(weddingId, versionId);
          await store.savePlanVersion({ ...target, status: 'archived', notes: 'Discarded by organizer.' }, seats, slots);
          return jsonResponse(200, { archived: true, versionId }, origin);
        }
      }
      return jsonResponse(404, { error: 'Plan version not found.' }, origin);
    }

    // ------------------------------------------------------------------
    // POST /api/weddings/{weddingId}/seating/versions/{versionId}/lock (organizer)
    // ------------------------------------------------------------------
    if (method === 'POST' && /^\/api\/weddings\/[^/]+\/seating\/versions\/[^/]+\/lock$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer']);
      if (!auth.ok) return auth.response;
      const versionId = event?.pathParameters?.versionId || '';
      const body = parseEventBody<{ guestId?: string; isLocked?: boolean }>(event);
      if (!body.guestId || typeof body.isLocked !== 'boolean') {
        return jsonResponse(400, { error: 'guestId and boolean isLocked are required.' }, origin);
      }
      const ok = await store.setSeatLock(weddingId, versionId, body.guestId, body.isLocked);
      return ok ? jsonResponse(200, { updated: true, guestId: body.guestId, isLocked: body.isLocked }, origin) : jsonResponse(404, { error: 'Seat assignment not found.' }, origin);
    }

    // ------------------------------------------------------------------
    // POST /api/weddings/{weddingId}/seating/versions/{versionId}/move (organizer)
    // ------------------------------------------------------------------
    if (method === 'POST' && /^\/api\/weddings\/[^/]+\/seating\/versions\/[^/]+\/move$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer']);
      if (!auth.ok) return auth.response;
      const versionId = event?.pathParameters?.versionId || '';
      const body = parseEventBody<{ guestId?: string; targetTableId?: string }>(event);
      if (!body.guestId || !body.targetTableId) {
        return jsonResponse(400, { error: 'guestId and targetTableId are required.' }, origin);
      }
      const events = await store.listEvents(weddingId);
      let matchedVersion = null as Awaited<ReturnType<ShaadiFlowStore['listPlanVersions']>>[number] | null;
      for (const ev of events) {
        const vs = await store.listPlanVersions(weddingId, ev.id);
        const found = vs.find((v) => v.id === versionId);
        if (found) {
          matchedVersion = found;
          break;
        }
      }
      if (!matchedVersion) return jsonResponse(404, { error: 'Plan version not found.' }, origin);

      const [guests, households, elements, constraints, seats, slots] = await Promise.all([
        store.listGuests(weddingId),
        store.listHouseholds(weddingId),
        store.listVenueElements(weddingId),
        store.listConstraints(weddingId),
        store.listSeatAssignments(weddingId, versionId),
        store.listSlotAssignments(weddingId, versionId),
      ]);
      const tables = elements.filter((e) => e.kind === 'table');
      const target = tables.find((t) => t.id === body.targetTableId);
      if (!target) return jsonResponse(404, { error: 'Target table not found.' }, origin);

      const nextSeats = seats.map((s) =>
        s.guestId === body.guestId ? { ...s, tableId: body.targetTableId!, explanation: `Manually moved to ${target.name}.` } : s
      );
      if (!seats.some((s) => s.guestId === body.guestId)) {
        const guest = guests.find((g) => g.id === body.guestId);
        nextSeats.push({
          eventId: matchedVersion.eventId,
          guestId: body.guestId,
          householdId: guest?.householdId ?? '',
          tableId: body.targetTableId,
          seatIndex: nextSeats.filter((x) => x.tableId === body.targetTableId).length,
          isLocked: false,
          changedFromPrevious: true,
          reasons: [`Manually placed at ${target.name}.`],
          explanation: `Manually placed at ${target.name}.`,
          scoreContribution: 0,
        });
      }
      const validation = validateSeatingPlan(matchedVersion.eventId, guests, households, tables, constraints, nextSeats);
      if (validation.hardCount > 0) {
        return jsonResponse(422, { error: 'Hard constraint violation blocked manual move.', violations: validation.violations }, origin);
      }
      await store.savePlanVersion(matchedVersion, nextSeats, slots);
      return jsonResponse(200, { moved: true, guestId: body.guestId, targetTableId: body.targetTableId, validation }, origin);
    }

    // ------------------------------------------------------------------
    // POST /api/weddings/{weddingId}/invitations/{invId}/dispatch (organizer)
    // ------------------------------------------------------------------
    if (method === 'POST' && /^\/api\/weddings\/[^/]+\/invitations\/[^/]+\/dispatch$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer']);
      if (!auth.ok) return auth.response;
      const invId = event?.pathParameters?.invId || '';
      const invs = await store.listInvitations(weddingId);
      const inv = invs.find((i) => i.id === invId);
      if (!inv) return jsonResponse(404, { error: 'Invitation not found.' }, origin);
      const hh = await store.getHousehold(weddingId, inv.householdId);
      const res = dispatchNotification({
        recipientEmail: hh?.primaryContactEmail || undefined,
        subject: 'Your ShaadiFlow Wedding Invitation',
        body: inv.customMessage || 'Please confirm your RSVP using your private invitation link.',
        channel: 'link_only',
      });
      await store.updateInvitation(weddingId, invId, { deliveryStatus: res.status });
      return jsonResponse(200, res, origin);
    }

    // ------------------------------------------------------------------
    // GET /api/weddings/{weddingId}/rsvps (organizer | coordinator)
    // ------------------------------------------------------------------
    if (method === 'GET' && /^\/api\/weddings\/[^/]+\/rsvps$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer', 'coordinator']);
      if (!auth.ok) return auth.response;
      const [households, guests, subs] = await Promise.all([
        store.listHouseholds(weddingId),
        store.listGuests(weddingId),
        store.listRsvpSubmissions(weddingId),
      ]);
      const hhMap = new Map(households.map((h) => [h.id, h]));
      const pendingHouseholds = households
        .map((h) => {
          const members = guests.filter((g) => g.householdId === h.id);
          const hasPending = members.some((g) => g.rsvpStatus === 'pending');
          return hasPending
            ? { id: h.id, name: h.name, side: h.side, city: h.city, member_count: members.length, demo_plain_token: null }
            : null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      const submissions = subs.map((s) => {
        const hh = hhMap.get(s.householdId);
        return {
          id: s.id,
          householdName: hh?.name ?? 'Household',
          side: hh?.side ?? 'both',
          city: hh?.city ?? '',
          isLate: s.isLate,
          submittedAt: s.submittedAt,
        };
      });
      return jsonResponse(200, { submissions, pendingHouseholds }, origin);
    }

    // ------------------------------------------------------------------
    // GET /api/weddings/{weddingId}/events (organizer | coordinator)
    // ------------------------------------------------------------------
    if (method === 'GET' && /^\/api\/weddings\/[^/]+\/events$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer', 'coordinator']);
      if (!auth.ok) return auth.response;
      const [events, allSlots, guests, households, allPrefs] = await Promise.all([
        store.listEvents(weddingId),
        store.listSlots(weddingId),
        store.listGuests(weddingId),
        store.listHouseholds(weddingId),
        store.listPreferences(weddingId),
      ]);
      const enriched = events.map((ev) => {
        const slots = allSlots.filter((s) => s.eventId === ev.id);
        const prefs = allPrefs.filter((p) => p.eventId === ev.id);
        const attendingConfirmed = guests.filter(
          (g) => (g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed') && g.eventIds.includes(ev.id)
        );
        const opt = ev.hasSlots
          ? optimizeEventSlots({ eventId: ev.id, guests, households, slots, preferences: prefs })
          : null;
        return {
          ...ev,
          confirmedCount: attendingConfirmed.length,
          slotStats: opt?.slotStats ?? [],
          slotFirstChoicePct: opt?.firstChoicePct ?? 100,
          slotSecondChoicePct: opt?.secondChoicePct ?? 0,
          slotAssignments: opt?.assignments ?? [],
        };
      });
      return jsonResponse(200, { events: enriched }, origin);
    }

    // ------------------------------------------------------------------
    // PATCH /api/weddings/{weddingId}/slots/{slotId} (organizer)
    // ------------------------------------------------------------------
    if (method === 'PATCH' && /^\/api\/weddings\/[^/]+\/slots\/[^/]+$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer']);
      if (!auth.ok) return auth.response;
      const slotId = event?.pathParameters?.slotId || '';
      const body = parseEventBody<{ capacity?: number }>(event);
      const cap = Number(body.capacity);
      if (!Number.isFinite(cap) || cap < 10 || cap > 600) {
        return jsonResponse(400, { error: 'capacity must be between 10 and 600.' }, origin);
      }
      const allSlots = await store.listSlots(weddingId);
      const target = allSlots.find((s) => s.id === slotId);
      if (!target) return jsonResponse(404, { error: 'Slot not found.' }, origin);
      await store.updateSlotCapacity(weddingId, target.eventId, slotId, Math.round(cap));
      return jsonResponse(200, { updated: true, slotId, capacity: Math.round(cap) }, origin);
    }

    // ------------------------------------------------------------------
    // GET /api/weddings/{weddingId}/catering (organizer | coordinator)
    // ------------------------------------------------------------------
    if (method === 'GET' && /^\/api\/weddings\/[^/]+\/catering$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer', 'coordinator']);
      if (!auth.ok) return auth.response;
      const [guests, elements, events, allSlots, allPrefs] = await Promise.all([
        store.listGuests(weddingId),
        store.listVenueElements(weddingId),
        store.listEvents(weddingId),
        store.listSlots(weddingId),
        store.listPreferences(weddingId),
      ]);
      const confirmed = guests.filter((g) => g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed');
      const lunchEvent = events.find((e) => e.slug === 'royal-lunch') ?? events.find((e) => e.hasSlots) ?? events[0];
      const versions = lunchEvent ? await store.listPlanVersions(weddingId, lunchEvent.id) : [];
      const active = versions.find((v) => v.status === 'approved') ?? versions[0];
      const seats = active ? await store.listSeatAssignments(weddingId, active.id) : [];
      const slotAssigns = active ? await store.listSlotAssignments(weddingId, active.id) : [];
      const tableMap = new Map(elements.filter((e) => e.kind === 'table').map((t) => [t.id, t]));
      const guestTable = new Map(seats.map((s) => [s.guestId, s.tableId]));
      const guestSlot = new Map(slotAssigns.map((s) => [s.guestId, s.slotId]));

      const totalsByDietary: Record<string, number> = {};
      const allergies: Array<{ guestId: string; fullName: string; allergy: string; dietary: string; tableName: string }> = [];
      for (const g of confirmed) {
        totalsByDietary[g.dietary] = (totalsByDietary[g.dietary] || 0) + 1;
        if (g.allergies) {
          const tid = guestTable.get(g.id);
          allergies.push({
            guestId: g.id,
            fullName: g.fullName,
            allergy: g.allergies,
            dietary: g.dietary,
            tableName: tid ? tableMap.get(tid)?.name ?? 'Unassigned' : 'Unassigned',
          });
        }
      }

      const lunchSlots = lunchEvent ? allSlots.filter((s) => s.eventId === lunchEvent.id) : [];
      const bySlot = lunchSlots.map((s) => {
        const counts: Record<string, number> = {};
        let total = 0;
        for (const g of confirmed) {
          const assignedSlot = guestSlot.get(g.id) ?? allPrefs.find((p) => p.guestId === g.id && p.eventId === lunchEvent?.id)?.firstChoiceSlotId;
          if (assignedSlot === s.id) {
            counts[g.dietary] = (counts[g.dietary] || 0) + 1;
            total++;
          }
        }
        return { slotId: s.id, label: s.label, total, counts };
      });

      const byTable = elements
        .filter((e) => e.kind === 'table')
        .map((t) => {
          const counts: Record<string, number> = {};
          let total = 0;
          let allergyCount = 0;
          for (const g of confirmed) {
            if (guestTable.get(g.id) === t.id) {
              counts[g.dietary] = (counts[g.dietary] || 0) + 1;
              total++;
              if (g.allergies) allergyCount++;
            }
          }
          return { tableId: t.id, tableName: t.name, total, counts, allergyCount };
        });

      return jsonResponse(
        200,
        {
          totalMeals: confirmed.length,
          totalsByDietary,
          allergies,
          bySlot,
          byTable,
          disclaimer:
            'Dietary and allergy counts are compiled from guest RSVPs for planning only. Catering staff must verify severe allergies directly with each guest prior to service.',
        },
        origin
      );
    }

    // ------------------------------------------------------------------
    // POST /api/weddings/{weddingId}/demo/late-rsvp (organizer)
    // ------------------------------------------------------------------
    if (method === 'POST' && /^\/api\/weddings\/[^/]+\/demo\/late-rsvp$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer']);
      if (!auth.ok) return auth.response;
      const now = new Date().toISOString();
      const events = await store.listEvents(weddingId);
      const lunchEvent = events.find((e) => e.slug === 'royal-lunch') ?? events[0];
      if (!lunchEvent) return jsonResponse(404, { error: 'Lunch event not found.' }, origin);

      const hhId = 'hh_late_bhatia_demo';
      await store.saveHousehold({
        id: hhId,
        weddingId,
        name: 'Bhatia Family (Late RSVP)',
        familyGroup: 'Late RSVP VIP Relatives',
        side: 'bride',
        city: 'Jaipur',
        primaryContactName: 'Devika Bhatia',
        primaryContactPhone: '+91 98000 99401',
        primaryContactEmail: 'bhatia.late@example.invalid',
        notes: 'Confirmed last minute; grandmother uses wheelchair and requests heated hearth seating.',
        isLateRsvp: true,
        createdAt: now,
      });

      const eventIds = events.map((e) => e.id);
      const lateMembers: Guest[] = [
        { id: 'g_late_b1', householdId: hhId, weddingId, firstName: 'Savitri', lastName: 'Bhatia', fullName: 'Savitri Bhatia', relationship: 'Grandmother', side: 'bride', ageGroup: 'senior', age: 78, email: 'savitri.late@example.invalid', phone: '+91 98000 99401', rsvpStatus: 'late_confirmed', isPlusOne: false, dietary: 'jain', allergies: '', needsWheelchair: true, mobilityNotes: 'Wheelchair user; needs corridor access.', prefersWarm: true, prefersQuiet: true, avoidDraught: true, preferredTableType: 'round', preferredLanguage: 'Hindi', specialNotes: 'Late RSVP VIP elder.', eventIds, checkInStatus: 'not_arrived', checkedInAt: null, updatedAt: now },
        { id: 'g_late_b2', householdId: hhId, weddingId, firstName: 'Harish', lastName: 'Bhatia', fullName: 'Harish Bhatia', relationship: 'Grandfather', side: 'bride', ageGroup: 'senior', age: 81, email: 'harish.late@example.invalid', phone: '+91 98000 99401', rsvpStatus: 'late_confirmed', isPlusOne: false, dietary: 'jain', allergies: '', needsWheelchair: false, mobilityNotes: '', prefersWarm: true, prefersQuiet: true, avoidDraught: true, preferredTableType: 'round', preferredLanguage: 'Hindi', specialNotes: 'Seated next to spouse.', eventIds, checkInStatus: 'not_arrived', checkedInAt: null, updatedAt: now },
        { id: 'g_late_b3', householdId: hhId, weddingId, firstName: 'Devika', lastName: 'Bhatia', fullName: 'Devika Bhatia', relationship: 'Daughter', side: 'bride', ageGroup: 'adult', age: 44, email: 'devika.late@example.invalid', phone: '+91 98000 99401', rsvpStatus: 'late_confirmed', isPlusOne: false, dietary: 'vegetarian', allergies: 'Tree nuts', needsWheelchair: false, mobilityNotes: '', prefersWarm: true, prefersQuiet: false, avoidDraught: false, preferredTableType: 'any', preferredLanguage: 'English', specialNotes: 'Flag nut allergy.', eventIds, checkInStatus: 'not_arrived', checkedInAt: null, updatedAt: now },
        { id: 'g_late_b4', householdId: hhId, weddingId, firstName: 'Karan', lastName: 'Bhatia', fullName: 'Karan Bhatia', relationship: 'Son-in-law', side: 'bride', ageGroup: 'adult', age: 46, email: 'karan.late@example.invalid', phone: '+91 98000 99401', rsvpStatus: 'late_confirmed', isPlusOne: false, dietary: 'vegetarian', allergies: '', needsWheelchair: false, mobilityNotes: '', prefersWarm: true, prefersQuiet: false, avoidDraught: false, preferredTableType: 'any', preferredLanguage: 'English', specialNotes: '', eventIds, checkInStatus: 'not_arrived', checkedInAt: null, updatedAt: now },
      ];
      for (const gm of lateMembers) {
        await store.saveGuest(gm);
        await store.upsertEventPreference({
          guestId: gm.id, householdId: hhId, weddingId, eventId: lunchEvent.id, attending: true,
          firstChoiceSlotId: 'slot_lunch_a', secondChoiceSlotId: 'slot_lunch_b', thirdChoiceSlotId: 'slot_lunch_c',
          flexibleTiming: false, arrivalWindow: '12:15–13:00', departureWindow: '14:00', notes: 'Late RSVP Slot A request.',
        });
      }
      await store.saveRsvpSubmission({ id: `rsvp_late_${Date.now()}`, weddingId, householdId: hhId, invitationId: null, isLate: true, payload: { members: lateMembers.length }, submittedAt: now });

      const [guests, households, elements, constraints, slots, preferences, versions] = await Promise.all([
        store.listGuests(weddingId),
        store.listHouseholds(weddingId),
        store.listVenueElements(weddingId),
        store.listConstraints(weddingId),
        store.listSlots(weddingId, lunchEvent.id),
        store.listPreferences(weddingId, lunchEvent.id),
        store.listPlanVersions(weddingId, lunchEvent.id),
      ]);
      const baseline = versions.find((v) => v.status === 'approved') ?? versions[0];
      const prevSeats = baseline ? await store.listSeatAssignments(weddingId, baseline.id) : [];
      const prevSlots = baseline ? await store.listSlotAssignments(weddingId, baseline.id) : [];
      const nextNum = (versions[0]?.versionNumber ?? 0) + 1;
      const versionId = `ver_late_${crypto.randomUUID().slice(0, 8)}`;
      const result = runSeatingOptimization({
        eventId: lunchEvent.id,
        guests,
        households,
        elements,
        constraints,
        previousAssignments: prevSeats,
        previousSlotAssignments: prevSlots,
        slotInput: { slots, preferences },
        preservePreviousMode: true,
        seed: 20261220,
      });
      await store.savePlanVersion(
        {
          id: versionId, weddingId, eventId: lunchEvent.id, versionNumber: nextNum,
          label: `v${nextNum} — Late RSVP Proposal (+4 Bhatia Family)`, status: 'draft',
          triggerType: 'late_rsvp', summary: result.summary,
          notes: 'Minimal-disruption repair draft awaiting organizer approval.',
          createdBy: auth.user.name, createdAt: now,
          feasibilityNotes: result.feasibilityNotes, violations: result.violations,
          tableExplanations: result.tableExplanations, diff: result.diff,
        },
        result.seatAssignments,
        result.slotAssignments
      );
      return jsonResponse(200, { pipeline: { versionId, versionNumber: nextNum, result } }, origin);
    }

    // ------------------------------------------------------------------
    // POST /api/weddings/{weddingId}/demo/reset (organizer)
    // ------------------------------------------------------------------
    if (method === 'POST' && /^\/api\/weddings\/[^/]+\/demo\/reset$/.test(rawPath) && weddingId) {
      const auth = requireAuthRole(event, ['organizer']);
      if (!auth.ok) return auth.response;
      const seeded = await seedStoreFromDemo(store, { force: true });
      return jsonResponse(200, { reset: true, guestCount: seeded.guestCount }, origin);
    }

    return jsonResponse(404, { error: `Route not found: ${method} ${rawPath}` }, origin);
  });
}
