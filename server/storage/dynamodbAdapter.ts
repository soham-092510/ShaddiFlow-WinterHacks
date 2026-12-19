import crypto from 'node:crypto';
import type {
  EventSlot,
  Guest,
  GuestEventPreference,
  Household,
  SeatAssignment,
  SeatingConstraint,
  SlotAssignment,
  VenueElement,
  WeddingEvent,
} from '../../shared/types.js';
import {
  DynamoKeys,
  type AuditLogRecord,
  type ExportRecord,
  type GuestPatch,
  type InvitationRecord,
  type NewHouseholdInput,
  type NotificationRecord,
  type RsvpSubmissionRecord,
  type ShaadiFlowStore,
  type StoredPlanVersion,
  type UpsertPreferenceInput,
  type WeddingRecord,
} from './types.js';

export type DynamoItem = Record<string, unknown>;

export interface DynamoClientLike {
  put(item: DynamoItem): Promise<void>;
  get(pk: string, sk: string): Promise<DynamoItem | null>;
  delete(pk: string, sk: string): Promise<void>;
  update(pk: string, sk: string, updates: Record<string, unknown>): Promise<void>;
  queryByPK(pk: string, skPrefix?: string): Promise<DynamoItem[]>;
  queryGSI1(gsi1pk: string, gsi1skPrefix?: string): Promise<DynamoItem[]>;
}

/**
 * In-memory DynamoDB-compatible Document store emulating single-table
 * PK/SK + GSI1 queries for zero-credential unit & integration testing.
 */
export class InMemoryDynamoClient implements DynamoClientLike {
  private items = new Map<string, DynamoItem>();

  private key(pk: string, sk: string): string {
    return `${pk}\u0000${sk}`;
  }

  async put(item: DynamoItem): Promise<void> {
    this.items.set(this.key(String(item.PK), String(item.SK)), structuredClone(item));
  }

  async get(pk: string, sk: string): Promise<DynamoItem | null> {
    const found = this.items.get(this.key(pk, sk));
    return found ? structuredClone(found) : null;
  }

  async delete(pk: string, sk: string): Promise<void> {
    this.items.delete(this.key(pk, sk));
  }

  async update(pk: string, sk: string, updates: Record<string, unknown>): Promise<void> {
    const existing = this.items.get(this.key(pk, sk));
    if (!existing) throw new Error(`DynamoDB item not found: ${pk} / ${sk}`);
    this.items.set(this.key(pk, sk), structuredClone({ ...existing, ...updates }));
  }

  async queryByPK(pk: string, skPrefix?: string): Promise<DynamoItem[]> {
    const out: DynamoItem[] = [];
    for (const item of this.items.values()) {
      if (item.PK !== pk) continue;
      if (skPrefix && !String(item.SK).startsWith(skPrefix)) continue;
      out.push(structuredClone(item));
    }
    return out.sort((a, b) => String(a.SK).localeCompare(String(b.SK)));
  }

  async queryGSI1(gsi1pk: string, gsi1skPrefix?: string): Promise<DynamoItem[]> {
    const out: DynamoItem[] = [];
    for (const item of this.items.values()) {
      if (item.GSI1PK !== gsi1pk) continue;
      if (gsi1skPrefix && !String(item.GSI1SK ?? '').startsWith(gsi1skPrefix)) continue;
      out.push(structuredClone(item));
    }
    return out;
  }

  size(): number {
    return this.items.size;
  }
}

/**
 * Production AWS SDK v3 DynamoDB DocumentClient wrapper.
 * Loads `@aws-sdk/client-dynamodb` and `@aws-sdk/lib-dynamodb` lazily because
 * AWS Lambda Node.js 22 provides AWS SDK v3 in the execution runtime.
 */
export async function createAwsDynamoClient(tableName: string, region?: string): Promise<DynamoClientLike> {
  const sdkDynamo = '@aws-sdk/client-dynamodb';
  const sdkLib = '@aws-sdk/lib-dynamodb';
  const { DynamoDBClient } = await import(/* @vite-ignore */ sdkDynamo);
  const {
    DynamoDBDocumentClient,
    PutCommand,
    GetCommand,
    DeleteCommand,
    UpdateCommand,
    QueryCommand,
  } = await import(/* @vite-ignore */ sdkLib);

  const client = DynamoDBDocumentClient.from(
    new DynamoDBClient({ region: region || process.env.AWS_REGION || 'ap-south-1' }),
    { marshallOptions: { removeUndefinedValues: true } }
  );

  const queryAll = async (params: Record<string, unknown>): Promise<DynamoItem[]> => {
    const items: DynamoItem[] = [];
    let lastKey: Record<string, unknown> | undefined;
    do {
      const res = await client.send(
        new QueryCommand({
          TableName: tableName,
          ...params,
          ...(lastKey ? { ExclusiveStartKey: lastKey } : {}),
        })
      );
      if (Array.isArray(res.Items)) items.push(...(res.Items as DynamoItem[]));
      lastKey = res.LastEvaluatedKey as Record<string, unknown> | undefined;
    } while (lastKey);
    return items;
  };

  return {
    async put(item: DynamoItem) {
      await client.send(new PutCommand({ TableName: tableName, Item: item }));
    },
    async get(pk: string, sk: string) {
      const res = await client.send(new GetCommand({ TableName: tableName, Key: { PK: pk, SK: sk } }));
      return (res.Item as DynamoItem) ?? null;
    },
    async delete(pk: string, sk: string) {
      await client.send(new DeleteCommand({ TableName: tableName, Key: { PK: pk, SK: sk } }));
    },
    async update(pk: string, sk: string, updates: Record<string, unknown>) {
      const entries = Object.entries(updates).filter(([, v]) => v !== undefined);
      if (entries.length === 0) return;
      const exprNames: Record<string, string> = {};
      const exprValues: Record<string, unknown> = {};
      const parts = entries.map(([k, v], i) => {
        exprNames[`#k${i}`] = k;
        exprValues[`:v${i}`] = v;
        return `#k${i} = :v${i}`;
      });
      await client.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { PK: pk, SK: sk },
          UpdateExpression: `SET ${parts.join(', ')}`,
          ExpressionAttributeNames: exprNames,
          ExpressionAttributeValues: exprValues,
        })
      );
    },
    async queryByPK(pk: string, skPrefix?: string) {
      return queryAll({
        KeyConditionExpression: skPrefix ? 'PK = :pk AND begins_with(SK, :sk)' : 'PK = :pk',
        ExpressionAttributeValues: skPrefix ? { ':pk': pk, ':sk': skPrefix } : { ':pk': pk },
      });
    },
    async queryGSI1(gsi1pk: string, gsi1skPrefix?: string) {
      return queryAll({
        IndexName: 'GSI1',
        KeyConditionExpression: gsi1skPrefix
          ? 'GSI1PK = :pk AND begins_with(GSI1SK, :sk)'
          : 'GSI1PK = :pk',
        ExpressionAttributeValues: gsi1skPrefix
          ? { ':pk': gsi1pk, ':sk': gsi1skPrefix }
          : { ':pk': gsi1pk },
      });
    },
  };
}

function stripKeys<T>(item: DynamoItem): T {
  const { PK: _pk, SK: _sk, GSI1PK: _g1, GSI1SK: _g2, entityType: _et, ...rest } = item;
  return rest as T;
}

/**
 * Production-compatible single-table Amazon DynamoDB persistence adapter
 * implementing the exact same `ShaadiFlowStore` contract as local SQLite.
 */
export class DynamoDbStore implements ShaadiFlowStore {
  readonly mode = 'dynamodb' as const;
  constructor(private readonly client: DynamoClientLike) {}

  async getWedding(weddingId: string): Promise<WeddingRecord | null> {
    const item = await this.client.get(DynamoKeys.weddingPK(weddingId), DynamoKeys.weddingSK());
    return item ? stripKeys<WeddingRecord>(item) : null;
  }

  async saveWedding(wedding: WeddingRecord): Promise<void> {
    await this.client.put({
      PK: DynamoKeys.weddingPK(wedding.id),
      SK: DynamoKeys.weddingSK(),
      entityType: 'WEDDING',
      ...wedding,
    });
  }

  async getInvitationByTokenHash(tokenHash: string): Promise<InvitationRecord | null> {
    const items = await this.client.queryGSI1(DynamoKeys.inviteTokenGSI1PK(tokenHash));
    return items.length > 0 ? stripKeys<InvitationRecord>(items[0]) : null;
  }

  async listInvitations(weddingId: string): Promise<InvitationRecord[]> {
    return (await this.client.queryByPK(DynamoKeys.weddingPK(weddingId), 'INVITE#')).map((i) =>
      stripKeys<InvitationRecord>(i)
    );
  }

  async markInvitationOpened(invitationId: string, weddingId: string, openedAt: string): Promise<void> {
    await this.client.update(DynamoKeys.weddingPK(weddingId), DynamoKeys.inviteSK(invitationId), {
      status: 'opened',
      openedAt,
    });
  }

  async markInvitationSubmitted(invitationId: string, weddingId: string, submittedAt: string): Promise<void> {
    await this.client.update(DynamoKeys.weddingPK(weddingId), DynamoKeys.inviteSK(invitationId), {
      status: 'submitted',
      submittedAt,
    });
  }

  async updateInvitation(weddingId: string, invitationId: string, patch: Partial<InvitationRecord>): Promise<boolean> {
    const pk = DynamoKeys.weddingPK(weddingId);
    const sk = DynamoKeys.inviteSK(invitationId);
    const existing = await this.client.get(pk, sk);
    if (!existing) return false;
    const next: DynamoItem = { ...existing, ...patch };
    if (patch.tokenHash) {
      next.GSI1PK = DynamoKeys.inviteTokenGSI1PK(patch.tokenHash);
    }
    await this.client.put(next);
    return true;
  }

  async saveInvitation(record: InvitationRecord): Promise<void> {
    await this.client.put({
      PK: DynamoKeys.weddingPK(record.weddingId),
      SK: DynamoKeys.inviteSK(record.id),
      GSI1PK: DynamoKeys.inviteTokenGSI1PK(record.tokenHash),
      GSI1SK: record.weddingId,
      entityType: 'INVITATION',
      ...record,
    });
  }

  async getHousehold(weddingId: string, householdId: string): Promise<Household | null> {
    const item = await this.client.get(DynamoKeys.weddingPK(weddingId), DynamoKeys.householdSK(householdId));
    return item ? stripKeys<Household>(item) : null;
  }

  async listHouseholds(weddingId: string): Promise<Household[]> {
    return (await this.client.queryByPK(DynamoKeys.weddingPK(weddingId), 'HOUSEHOLD#')).map((i) =>
      stripKeys<Household>(i)
    );
  }

  async saveHousehold(input: NewHouseholdInput): Promise<Household> {
    const hh: Household = { ...input };
    await this.client.put({
      PK: DynamoKeys.weddingPK(input.weddingId),
      SK: DynamoKeys.householdSK(input.id),
      entityType: 'HOUSEHOLD',
      ...hh,
    });
    return hh;
  }

  async getGuest(weddingId: string, guestId: string): Promise<Guest | null> {
    const item = await this.client.get(DynamoKeys.weddingPK(weddingId), DynamoKeys.guestSK(guestId));
    return item ? stripKeys<Guest>(item) : null;
  }

  async listGuestsByHousehold(weddingId: string, householdId: string): Promise<Guest[]> {
    const items = await this.client.queryGSI1(DynamoKeys.householdGSI1PK(householdId), 'GUEST#');
    return items.filter((i) => i.weddingId === weddingId).map((i) => stripKeys<Guest>(i));
  }

  async listGuests(weddingId: string): Promise<Guest[]> {
    return (await this.client.queryByPK(DynamoKeys.weddingPK(weddingId), 'GUEST#')).map((i) =>
      stripKeys<Guest>(i)
    );
  }

  async saveGuest(guest: Guest): Promise<void> {
    await this.client.put({
      PK: DynamoKeys.weddingPK(guest.weddingId),
      SK: DynamoKeys.guestSK(guest.id),
      GSI1PK: DynamoKeys.householdGSI1PK(guest.householdId),
      GSI1SK: DynamoKeys.guestSK(guest.id),
      entityType: 'GUEST',
      ...guest,
    });
  }

  async deleteGuest(weddingId: string, guestId: string): Promise<boolean> {
    const pk = DynamoKeys.weddingPK(weddingId);
    const sk = DynamoKeys.guestSK(guestId);
    const existing = await this.client.get(pk, sk);
    if (!existing) return false;
    await this.client.delete(pk, sk);
    return true;
  }

  async updateGuestFields(
    weddingId: string,
    householdId: string,
    guestId: string,
    patch: GuestPatch,
    updatedAt: string
  ): Promise<boolean> {
    const pk = DynamoKeys.weddingPK(weddingId);
    const sk = DynamoKeys.guestSK(guestId);
    const existing = await this.client.get(pk, sk);
    if (!existing) return false;
    // Empty householdId allows organizer-scoped updates; otherwise enforce strict household isolation
    if (householdId && existing.householdId !== householdId) return false;
    const updates: Record<string, unknown> = { updatedAt };
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) updates[k] = v;
    }
    await this.client.update(pk, sk, updates);
    return true;
  }

  async listEvents(weddingId: string): Promise<WeddingEvent[]> {
    return (await this.client.queryByPK(DynamoKeys.weddingPK(weddingId), 'EVENT#'))
      .map((i) => stripKeys<WeddingEvent>(i))
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }

  async listEventIds(weddingId: string): Promise<string[]> {
    return (await this.listEvents(weddingId)).map((e) => e.id);
  }

  async saveEvent(event: WeddingEvent): Promise<void> {
    await this.client.put({
      PK: DynamoKeys.weddingPK(event.weddingId),
      SK: DynamoKeys.eventSK(event.id),
      entityType: 'EVENT',
      ...event,
    });
  }

  async listSlots(weddingId: string, eventId?: string): Promise<EventSlot[]> {
    const prefix = eventId ? `SLOT#${eventId}#` : 'SLOT#';
    return (await this.client.queryByPK(DynamoKeys.weddingPK(weddingId), prefix))
      .map((i) => stripKeys<EventSlot>(i))
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  }

  async saveSlot(slot: EventSlot): Promise<void> {
    await this.client.put({
      PK: DynamoKeys.weddingPK(slot.weddingId),
      SK: DynamoKeys.slotSK(slot.eventId, slot.id),
      entityType: 'EVENT_SLOT',
      ...slot,
    });
  }

  async updateSlotCapacity(weddingId: string, eventId: string, slotId: string, capacity: number): Promise<boolean> {
    const pk = DynamoKeys.weddingPK(weddingId);
    const sk = DynamoKeys.slotSK(eventId, slotId);
    const existing = await this.client.get(pk, sk);
    if (!existing) return false;
    await this.client.update(pk, sk, { capacity });
    return true;
  }

  async upsertEventPreference(input: UpsertPreferenceInput): Promise<void> {
    await this.client.put({
      PK: DynamoKeys.weddingPK(input.weddingId),
      SK: DynamoKeys.prefSK(input.guestId, input.eventId),
      GSI1PK: DynamoKeys.householdGSI1PK(input.householdId),
      GSI1SK: DynamoKeys.prefSK(input.guestId, input.eventId),
      entityType: 'EVENT_PREFERENCE',
      id: `pref_${crypto.createHash('sha256').update(`${input.guestId}:${input.eventId}`).digest('hex').slice(0, 12)}`,
      ...input,
    });
  }

  async listPreferences(weddingId: string, eventId?: string): Promise<GuestEventPreference[]> {
    const prefs = (await this.client.queryByPK(DynamoKeys.weddingPK(weddingId), 'PREF#')).map((i) =>
      stripKeys<GuestEventPreference>(i)
    );
    return eventId ? prefs.filter((p) => p.eventId === eventId) : prefs;
  }

  async listVenueElements(weddingId: string): Promise<VenueElement[]> {
    return (await this.client.queryByPK(DynamoKeys.weddingPK(weddingId), 'VENUE#')).map((i) =>
      stripKeys<VenueElement>(i)
    );
  }

  async saveVenueElement(element: VenueElement): Promise<void> {
    await this.client.put({
      PK: DynamoKeys.weddingPK(element.weddingId),
      SK: DynamoKeys.venueElementSK(element.id),
      entityType: 'VENUE_ELEMENT',
      ...element,
    });
  }

  async replaceVenueElements(weddingId: string, elements: VenueElement[]): Promise<void> {
    const pk = DynamoKeys.weddingPK(weddingId);
    const existing = await this.client.queryByPK(pk, 'VENUE#');
    for (const old of existing) {
      await this.client.delete(pk, String(old.SK));
    }
    for (const el of elements) {
      await this.saveVenueElement({ ...el, weddingId });
    }
  }

  async listConstraints(weddingId: string): Promise<SeatingConstraint[]> {
    return (await this.client.queryByPK(DynamoKeys.weddingPK(weddingId), 'CONSTRAINT#')).map((i) =>
      stripKeys<SeatingConstraint>(i)
    );
  }

  async saveConstraint(constraint: SeatingConstraint): Promise<void> {
    await this.client.put({
      PK: DynamoKeys.weddingPK(constraint.weddingId),
      SK: DynamoKeys.constraintSK(constraint.id),
      entityType: 'CONSTRAINT',
      ...constraint,
    });
  }

  async saveRsvpSubmission(record: RsvpSubmissionRecord): Promise<void> {
    await this.client.put({
      PK: DynamoKeys.weddingPK(record.weddingId),
      SK: DynamoKeys.rsvpSK(record.submittedAt, record.id),
      entityType: 'RSVP_SUBMISSION',
      ...record,
    });
  }

  async listRsvpSubmissions(weddingId: string): Promise<RsvpSubmissionRecord[]> {
    return (await this.client.queryByPK(DynamoKeys.weddingPK(weddingId), 'RSVP#'))
      .map((i) => stripKeys<RsvpSubmissionRecord>(i))
      .reverse();
  }

  async saveNotification(record: NotificationRecord): Promise<void> {
    await this.client.put({
      PK: DynamoKeys.weddingPK(record.weddingId),
      SK: DynamoKeys.notificationSK(record.createdAt, record.id),
      entityType: 'NOTIFICATION',
      ...record,
    });
  }

  async listNotifications(weddingId: string): Promise<NotificationRecord[]> {
    return (await this.client.queryByPK(DynamoKeys.weddingPK(weddingId), 'NOTIF#'))
      .map((i) => stripKeys<NotificationRecord>(i))
      .reverse();
  }

  async saveAuditLog(record: AuditLogRecord): Promise<void> {
    await this.client.put({
      ...record,
      PK: DynamoKeys.weddingPK(record.weddingId),
      SK: DynamoKeys.auditSK(record.createdAt, record.id),
      entityType: 'AUDIT_LOG',
    });
  }

  async listAuditLogs(weddingId: string): Promise<AuditLogRecord[]> {
    return (await this.client.queryByPK(DynamoKeys.weddingPK(weddingId), 'AUDIT#'))
      .map((i) => stripKeys<AuditLogRecord>(i))
      .reverse();
  }

  async saveExportRecord(record: ExportRecord): Promise<void> {
    await this.client.put({
      PK: DynamoKeys.weddingPK(record.weddingId),
      SK: DynamoKeys.exportSK(record.createdAt, record.id),
      entityType: 'EXPORT_RECORD',
      ...record,
    });
  }

  async listExportRecords(weddingId: string): Promise<ExportRecord[]> {
    return (await this.client.queryByPK(DynamoKeys.weddingPK(weddingId), 'EXPORT#'))
      .map((i) => stripKeys<ExportRecord>(i))
      .reverse();
  }

  async savePlanVersion(
    version: StoredPlanVersion,
    seats: SeatAssignment[],
    slots: SlotAssignment[]
  ): Promise<void> {
    const pk = DynamoKeys.weddingPK(version.weddingId);
    await this.client.put({
      PK: pk,
      SK: DynamoKeys.planVersionSK(version.eventId, version.versionNumber),
      entityType: 'PLAN_VERSION',
      ...version,
    });
    for (const s of seats) {
      await this.client.put({
        PK: pk,
        SK: DynamoKeys.seatAssignmentSK(version.id, s.guestId),
        entityType: 'SEAT_ASSIGNMENT',
        versionId: version.id,
        ...s,
      });
    }
    for (const sl of slots) {
      await this.client.put({
        PK: pk,
        SK: DynamoKeys.slotAssignmentSK(version.id, sl.eventId, sl.guestId),
        entityType: 'SLOT_ASSIGNMENT',
        versionId: version.id,
        ...sl,
      });
    }
  }

  async listPlanVersions(weddingId: string, eventId: string): Promise<StoredPlanVersion[]> {
    return (await this.client.queryByPK(DynamoKeys.weddingPK(weddingId), `PLAN#${eventId}#`))
      .map((i) => stripKeys<StoredPlanVersion>(i))
      .sort((a, b) => b.versionNumber - a.versionNumber);
  }

  async listSeatAssignments(weddingId: string, versionId: string): Promise<SeatAssignment[]> {
    return (await this.client.queryByPK(DynamoKeys.weddingPK(weddingId), `SEAT#${versionId}#`)).map((i) =>
      stripKeys<SeatAssignment>(i)
    );
  }

  async listSlotAssignments(weddingId: string, versionId: string): Promise<SlotAssignment[]> {
    return (await this.client.queryByPK(DynamoKeys.weddingPK(weddingId), `SLOT_ASSIGN#${versionId}#`)).map((i) =>
      stripKeys<SlotAssignment>(i)
    );
  }

  async approvePlanVersion(weddingId: string, eventId: string, versionId: string, approvedAt: string): Promise<boolean> {
    const pk = DynamoKeys.weddingPK(weddingId);
    const all = await this.client.queryByPK(pk, `PLAN#${eventId}#`);
    const target = all.find((i) => i.id === versionId);
    if (!target) return false;
    for (const item of all) {
      if (item.id === versionId) {
        await this.client.update(pk, String(item.SK), { status: 'approved', approvedAt });
      } else if (item.status === 'approved') {
        await this.client.update(pk, String(item.SK), { status: 'archived' });
      }
    }
    return true;
  }

  async setSeatLock(weddingId: string, versionId: string, guestId: string, locked: boolean): Promise<boolean> {
    const pk = DynamoKeys.weddingPK(weddingId);
    const sk = DynamoKeys.seatAssignmentSK(versionId, guestId);
    const existing = await this.client.get(pk, sk);
    if (!existing) return false;
    await this.client.update(pk, sk, { isLocked: locked });
    return true;
  }
}
