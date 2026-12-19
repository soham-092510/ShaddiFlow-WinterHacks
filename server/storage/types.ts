import type {
  DietaryType,
  EventSlot,
  FamilySide,
  Guest,
  GuestEventPreference,
  Household,
  PlanVersion,
  RsvpStatus,
  SeatAssignment,
  SeatingConstraint,
  SlotAssignment,
  VenueElement,
  WeddingEvent,
} from '../../shared/types.js';

export interface WeddingRecord {
  id: string;
  name: string;
  coupleNames: string;
  date: string;
  venueName: string;
  venueCity: string;
  dressCode: string;
  ownerId: string;
  notes: string;
  createdAt: string;
}

export interface InvitationRecord {
  id: string;
  weddingId: string;
  householdId: string;
  tokenHash: string;
  previewTokenHint: string;
  status: 'draft' | 'created' | 'sent' | 'opened' | 'submitted' | 'revoked';
  allowPlusOne: boolean;
  customMessage: string;
  expiresAt: string;
  openedAt: string | null;
  submittedAt: string | null;
  deliveryChannel: string;
  deliveryStatus: string;
  createdAt: string;
}

export interface RsvpSubmissionRecord {
  id: string;
  weddingId: string;
  householdId: string;
  invitationId: string | null;
  isLate: boolean;
  payload: unknown;
  submittedAt: string;
}

export interface NotificationRecord {
  id: string;
  weddingId: string;
  type: string;
  title: string;
  message: string;
  severity: string;
  isRead: boolean;
  linkPath: string | null;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  weddingId: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface ExportRecord {
  id: string;
  weddingId: string;
  reportType: string;
  format: string;
  fileName: string;
  rowCount: number;
  generatedBy: string;
  storageMode: string;
  createdAt: string;
}

export interface GuestPatch {
  rsvpStatus?: RsvpStatus;
  dietary?: DietaryType;
  allergies?: string;
  needsWheelchair?: boolean;
  prefersWarm?: boolean;
  prefersQuiet?: boolean;
  avoidDraught?: boolean;
  specialNotes?: string;
  eventIds?: string[];
  checkInStatus?: Guest['checkInStatus'];
  checkedInAt?: string | null;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  side?: FamilySide;
  ageGroup?: Guest['ageGroup'];
  age?: number;
  email?: string;
  phone?: string;
}

export interface UpsertPreferenceInput {
  guestId: string;
  householdId: string;
  weddingId: string;
  eventId: string;
  attending: boolean;
  firstChoiceSlotId: string | null;
  secondChoiceSlotId: string | null;
  thirdChoiceSlotId: string | null;
  flexibleTiming: boolean;
  arrivalWindow: string;
  departureWindow: string;
  notes: string;
}

export interface NewHouseholdInput {
  id: string;
  weddingId: string;
  name: string;
  familyGroup: string;
  side: FamilySide;
  city: string;
  primaryContactName: string;
  primaryContactPhone: string;
  primaryContactEmail: string;
  notes: string;
  isLateRsvp: boolean;
  createdAt: string;
}

export interface StoredPlanVersion extends PlanVersion {
  feasibilityNotes?: string[];
  violations?: unknown[];
  tableExplanations?: unknown[];
  diff?: unknown[];
}

/**
 * Single-table DynamoDB key builders matching `aws/template.yaml`
 * (`PK`, `SK`, `GSI1PK`, `GSI1SK`).
 */
export const DynamoKeys = {
  weddingPK: (weddingId: string) => `WEDDING#${weddingId}`,
  weddingSK: () => 'METADATA',
  householdSK: (householdId: string) => `HOUSEHOLD#${householdId}`,
  guestSK: (guestId: string) => `GUEST#${guestId}`,
  eventSK: (eventId: string) => `EVENT#${eventId}`,
  slotSK: (eventId: string, slotId: string) => `SLOT#${eventId}#${slotId}`,
  prefSK: (guestId: string, eventId: string) => `PREF#${guestId}#${eventId}`,
  inviteSK: (invitationId: string) => `INVITE#${invitationId}`,
  inviteTokenGSI1PK: (tokenHash: string) => `INVITE_TOKEN#${tokenHash}`,
  householdGSI1PK: (householdId: string) => `HOUSEHOLD#${householdId}`,
  rsvpSK: (submittedAt: string, id: string) => `RSVP#${submittedAt}#${id}`,
  venueElementSK: (elementId: string) => `VENUE#${elementId}`,
  constraintSK: (constraintId: string) => `CONSTRAINT#${constraintId}`,
  planVersionSK: (eventId: string, versionNumber: number) =>
    `PLAN#${eventId}#V${String(versionNumber).padStart(4, '0')}`,
  seatAssignmentSK: (versionId: string, guestId: string) => `SEAT#${versionId}#${guestId}`,
  slotAssignmentSK: (versionId: string, eventId: string, guestId: string) =>
    `SLOT_ASSIGN#${versionId}#${eventId}#${guestId}`,
  notificationSK: (createdAt: string, id: string) => `NOTIF#${createdAt}#${id}`,
  auditSK: (createdAt: string, id: string) => `AUDIT#${createdAt}#${id}`,
  exportSK: (createdAt: string, id: string) => `EXPORT#${createdAt}#${id}`,
};

export interface ShaadiFlowStore {
  readonly mode: 'sqlite' | 'dynamodb';

  // Wedding metadata
  getWedding(weddingId: string): Promise<WeddingRecord | null>;
  saveWedding(wedding: WeddingRecord): Promise<void>;

  // Invitations & scoped household reads
  getInvitationByTokenHash(tokenHash: string): Promise<InvitationRecord | null>;
  listInvitations(weddingId: string): Promise<InvitationRecord[]>;
  markInvitationOpened(invitationId: string, weddingId: string, openedAt: string): Promise<void>;
  markInvitationSubmitted(invitationId: string, weddingId: string, submittedAt: string): Promise<void>;
  updateInvitation(weddingId: string, invitationId: string, patch: Partial<InvitationRecord>): Promise<boolean>;
  saveInvitation(record: InvitationRecord): Promise<void>;

  // Households & Guests
  getHousehold(weddingId: string, householdId: string): Promise<Household | null>;
  listHouseholds(weddingId: string): Promise<Household[]>;
  saveHousehold(input: NewHouseholdInput): Promise<Household>;

  getGuest(weddingId: string, guestId: string): Promise<Guest | null>;
  listGuestsByHousehold(weddingId: string, householdId: string): Promise<Guest[]>;
  listGuests(weddingId: string): Promise<Guest[]>;
  saveGuest(guest: Guest): Promise<void>;
  deleteGuest(weddingId: string, guestId: string): Promise<boolean>;
  updateGuestFields(weddingId: string, householdId: string, guestId: string, patch: GuestPatch, updatedAt: string): Promise<boolean>;

  // Events, Slots, Preferences
  listEvents(weddingId: string): Promise<WeddingEvent[]>;
  listEventIds(weddingId: string): Promise<string[]>;
  saveEvent(event: WeddingEvent): Promise<void>;
  listSlots(weddingId: string, eventId?: string): Promise<EventSlot[]>;
  saveSlot(slot: EventSlot): Promise<void>;
  updateSlotCapacity(weddingId: string, eventId: string, slotId: string, capacity: number): Promise<boolean>;
  upsertEventPreference(input: UpsertPreferenceInput): Promise<void>;
  listPreferences(weddingId: string, eventId?: string): Promise<GuestEventPreference[]>;

  // Venue & Constraints
  listVenueElements(weddingId: string): Promise<VenueElement[]>;
  saveVenueElement(element: VenueElement): Promise<void>;
  replaceVenueElements(weddingId: string, elements: VenueElement[]): Promise<void>;
  listConstraints(weddingId: string): Promise<SeatingConstraint[]>;
  saveConstraint(constraint: SeatingConstraint): Promise<void>;

  // RSVPs, Notifications, Audit, Exports
  saveRsvpSubmission(record: RsvpSubmissionRecord): Promise<void>;
  listRsvpSubmissions(weddingId: string): Promise<RsvpSubmissionRecord[]>;
  saveNotification(record: NotificationRecord): Promise<void>;
  listNotifications(weddingId: string): Promise<NotificationRecord[]>;
  saveAuditLog(record: AuditLogRecord): Promise<void>;
  listAuditLogs(weddingId: string): Promise<AuditLogRecord[]>;
  saveExportRecord(record: ExportRecord): Promise<void>;
  listExportRecords(weddingId: string): Promise<ExportRecord[]>;

  // Plan Versions & Assignments
  savePlanVersion(
    version: StoredPlanVersion,
    seats: SeatAssignment[],
    slots: SlotAssignment[]
  ): Promise<void>;
  listPlanVersions(weddingId: string, eventId: string): Promise<StoredPlanVersion[]>;
  listSeatAssignments(weddingId: string, versionId: string): Promise<SeatAssignment[]>;
  listSlotAssignments(weddingId: string, versionId: string): Promise<SlotAssignment[]>;
  approvePlanVersion(weddingId: string, eventId: string, versionId: string, approvedAt: string): Promise<boolean>;
  setSeatLock(weddingId: string, versionId: string, guestId: string, locked: boolean): Promise<boolean>;
}
