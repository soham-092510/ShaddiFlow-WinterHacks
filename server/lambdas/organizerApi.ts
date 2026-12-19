import crypto from 'node:crypto';
import type { VenueElement } from '../../shared/types.js';
import { runSeatingOptimization, validateSeatingPlan } from '../../shared/optimizer/seatingOptimizer.js';
import { optimizeEventSlots } from '../../shared/optimizer/slotOptimizer.js';
import { generateInviteToken } from '../services/auth.js';
import { getAwsRuntimeStatus } from '../services/awsAdapters.js';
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
      if (!body.eventId) return jsonResponse(400, { error: 'eventId is required.' }, origin);
      const ok = await store.approvePlanVersion(weddingId, body.eventId, versionId, new Date().toISOString());
      return ok ? jsonResponse(200, { approved: true, versionId }, origin) : jsonResponse(404, { error: 'Plan version not found.' }, origin);
    }

    return jsonResponse(404, { error: `Route not found: ${method} ${rawPath}` }, origin);
  });
}
