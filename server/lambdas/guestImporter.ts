import crypto from 'node:crypto';
import type { AgeGroup, DietaryType, FamilySide, RsvpStatus } from '../../shared/types.js';
import { getStore } from '../storage/storeFactory.js';
import type { ShaadiFlowStore } from '../storage/types.js';
import { jsonResponse, parseEventBody, type ApiGatewayHttpEvent } from './_http.js';

export interface GuestImportRow {
  firstName: string;
  lastName: string;
  householdName: string;
  side?: FamilySide;
  ageGroup?: AgeGroup;
  dietary?: DietaryType;
  rsvpStatus?: RsvpStatus;
  needsWheelchair?: boolean;
  prefersWarm?: boolean;
  email?: string;
  phone?: string;
}

export interface GuestImporterEvent extends ApiGatewayHttpEvent {
  weddingId?: string;
  rows?: GuestImportRow[];
}

export async function handler(event: GuestImporterEvent, storeOverride?: ShaadiFlowStore) {
  const origin = event?.headers?.origin || event?.headers?.Origin;
  const body = parseEventBody<{ weddingId?: string; rows?: GuestImportRow[] }>(event);
  const weddingId = event?.pathParameters?.weddingId ?? body.weddingId;
  const rows = body.rows;

  if (!weddingId || !Array.isArray(rows) || rows.length === 0) {
    return jsonResponse(400, { error: 'weddingId and non-empty rows array are required.' }, origin);
  }
  if (rows.length > 1000) {
    return jsonResponse(400, { error: 'Batch import is limited to 1000 guests per request.' }, origin);
  }

  const store = await getStore(storeOverride);
  const now = new Date().toISOString();
  const eventIds = await store.listEventIds(weddingId);
  const existingHouseholds = await store.listHouseholds(weddingId);
  const hhCache = new Map(existingHouseholds.map((h) => [h.name.toLowerCase(), h.id]));

  let imported = 0;
  let createdHouseholds = 0;

  for (const row of rows) {
    if (!row.firstName?.trim()) continue;
    const hhKey = (row.householdName || `${row.lastName || row.firstName} Family`).trim();
    let hhId = hhCache.get(hhKey.toLowerCase());
    if (!hhId) {
      hhId = `hh_${crypto.randomUUID().slice(0, 10)}`;
      await store.saveHousehold({
        id: hhId,
        weddingId,
        name: hhKey,
        familyGroup: row.side || 'friend',
        side: (row.side || 'friend') as FamilySide,
        city: 'Imported',
        primaryContactName: `${row.firstName} ${row.lastName ?? ''}`.trim(),
        primaryContactPhone: row.phone || '',
        primaryContactEmail: row.email || '',
        notes: 'Imported via CSV',
        isLateRsvp: false,
        createdAt: now,
      });
      hhCache.set(hhKey.toLowerCase(), hhId);
      createdHouseholds++;
    }

    const gId = `g_${crypto.randomUUID().slice(0, 10)}`;
    const fullName = `${row.firstName.trim()} ${row.lastName?.trim() || ''}`.trim();
    const ageGroup: AgeGroup = (row.ageGroup || 'adult') as AgeGroup;

    await store.saveGuest({
      id: gId,
      weddingId,
      householdId: hhId,
      firstName: row.firstName.trim(),
      lastName: row.lastName?.trim() || '',
      fullName,
      relationship: 'Guest',
      side: (row.side || 'friend') as FamilySide,
      ageGroup,
      age: ageGroup === 'senior' ? 69 : ageGroup === 'child' ? 9 : 34,
      email: row.email || '',
      phone: row.phone || '',
      rsvpStatus: (row.rsvpStatus || 'pending') as RsvpStatus,
      isPlusOne: false,
      dietary: (row.dietary || 'vegetarian') as DietaryType,
      allergies: '',
      needsWheelchair: Boolean(row.needsWheelchair),
      mobilityNotes: '',
      prefersWarm: Boolean(row.prefersWarm),
      prefersQuiet: false,
      avoidDraught: ageGroup === 'senior',
      preferredTableType: 'any',
      preferredLanguage: 'English',
      specialNotes: '',
      eventIds,
      checkInStatus: 'not_arrived',
      checkedInAt: null,
      updatedAt: now,
    });
    imported++;
  }

  return jsonResponse(
    200,
    { imported, createdHouseholds, storageMode: store.mode },
    origin
  );
}
