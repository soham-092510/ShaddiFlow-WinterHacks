export type UserRole = 'organizer' | 'coordinator';

export type RsvpStatus = 'pending' | 'confirmed' | 'declined' | 'late_confirmed';
export type FamilySide = 'bride' | 'groom' | 'both' | 'friend' | 'colleague';
export type AgeGroup = 'child' | 'adult' | 'senior';
export type DietaryType = 'vegetarian' | 'jain' | 'vegan' | 'non_veg' | 'eggetarian' | 'kids';
export type TableShape = 'round' | 'rectangular' | 'banquet' | 'head';
export type ZoneType =
  | 'warm'
  | 'draught'
  | 'quiet'
  | 'accessible'
  | 'stage'
  | 'dance_floor'
  | 'buffet'
  | 'food_counter'
  | 'entrance'
  | 'exit'
  | 'restroom'
  | 'pillar'
  | 'wall'
  | 'window'
  | 'door'
  | 'general';

export type CheckInStatus = 'not_arrived' | 'arrived' | 'seated' | 'checked_out';

export interface Household {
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
  isLateRsvp?: boolean;
  createdAt: string;
}

export interface Guest {
  id: string;
  weddingId: string;
  householdId: string;
  firstName: string;
  lastName: string;
  fullName: string;
  relationship: string;
  side: FamilySide;
  ageGroup: AgeGroup;
  age: number;
  email: string;
  phone: string;
  rsvpStatus: RsvpStatus;
  isPlusOne: boolean;
  dietary: DietaryType;
  allergies: string;
  needsWheelchair: boolean;
  mobilityNotes: string;
  prefersWarm: boolean;
  prefersQuiet: boolean;
  avoidDraught: boolean;
  preferredTableType: TableShape | 'any';
  preferredLanguage: string;
  specialNotes: string;
  eventIds: string[];
  checkInStatus: CheckInStatus;
  checkedInAt?: string | null;
  updatedAt: string;
}

export interface WeddingEvent {
  id: string;
  weddingId: string;
  name: string;
  slug: string;
  description: string;
  date: string;
  startTime: string;
  endTime: string;
  venueArea: string;
  hasSlots: boolean;
  sortOrder: number;
}

export interface EventSlot {
  id: string;
  eventId: string;
  weddingId: string;
  label: string;
  startTime: string;
  endTime: string;
  capacity: number;
  isLocked?: boolean;
}

export interface GuestEventPreference {
  id: string;
  weddingId: string;
  guestId: string;
  householdId: string;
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

export interface VenueElement {
  id: string;
  weddingId: string;
  eventId: string | null;
  kind: 'table' | 'zone' | 'landmark';
  name: string;
  shape: TableShape | 'rect';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  capacity: number;
  zoneType: ZoneType;
  isWheelchairAccessible: boolean;
  isWarmZone: boolean;
  isDraughtZone: boolean;
  isQuietZone: boolean;
  hasAccessiblePath: boolean;
  isLocked: boolean;
  colorTag?: string;
}

export interface SeatingConstraint {
  id: string;
  weddingId: string;
  type: 'keep_apart' | 'keep_together' | 'must_table' | 'avoid_zone';
  guestAId: string;
  guestBId: string | null;
  targetTableId?: string | null;
  severity: 'hard' | 'soft';
  reason: string;
  active: boolean;
}

export interface SlotAssignment {
  guestId: string;
  householdId: string;
  eventId: string;
  slotId: string;
  rankReceived: 1 | 2 | 3 | 0; // 0 = flexible or fallback
  isLocked: boolean;
  changedFromPrevious: boolean;
  explanation: string;
}

export interface SeatAssignment {
  guestId: string;
  householdId: string;
  eventId: string;
  tableId: string;
  seatIndex: number;
  isLocked: boolean;
  changedFromPrevious: boolean;
  reasons: string[];
  scoreContribution: number;
}

export interface ConstraintViolation {
  code:
    | 'OVER_CAPACITY'
    | 'DUPLICATE_SEAT'
    | 'WHEELCHAIR_INACCESSIBLE'
    | 'PATHWAY_BLOCKED'
    | 'KEEP_APART_BROKEN'
    | 'LOCKED_MOVED'
    | 'HOUSEHOLD_SPLIT'
    | 'DRAUGHT_ELDERLY'
    | 'UNASSIGNED_GUEST'
    | 'SLOT_OVER_CAPACITY';
  severity: 'hard' | 'soft';
  message: string;
  guestIds: string[];
  tableId?: string;
  slotId?: string;
}

export interface OptimizationWeights {
  householdTogether: number;
  familyProximity: number;
  friendsTogether: number;
  warmZoneForSeniors: number;
  avoidDraughtForSeniors: number;
  quietPreference: number;
  dietaryClustering: number;
  ageGroupClustering: number;
  preferredTableType: number;
  preservePrevious: number;
}

export const DEFAULT_OPTIMIZATION_WEIGHTS: OptimizationWeights = {
  householdTogether: 120,
  familyProximity: 45,
  friendsTogether: 35,
  warmZoneForSeniors: 80,
  avoidDraughtForSeniors: 95,
  quietPreference: 50,
  dietaryClustering: 18,
  ageGroupClustering: 16,
  preferredTableType: 15,
  preservePrevious: 110,
};

export interface OptimizationSummary {
  totalConfirmed: number;
  assignedSeats: number;
  unassignedCount: number;
  hardViolationsCount: number;
  softViolationsCount: number;
  score: number;
  maxPossibleScore: number;
  satisfactionPct: number;
  householdsKeptTogether: number;
  totalHouseholdsSeated: number;
  wheelchairAccessiblePct: number;
  eldersProtectedFromDraughtPct: number;
  warmRequestsHonoredPct: number;
  keepApartHonored: number;
  totalKeepApart: number;
  slotFirstChoicePct: number;
  slotSecondChoicePct: number;
  movedGuestsCount: number;
  preservedLockedCount: number;
  runtimeMs: number;
  seed: number;
}

export interface PlanDiffItem {
  guestId: string;
  guestName: string;
  householdName: string;
  kind: 'added_guest' | 'table_changed' | 'slot_changed' | 'unassigned';
  fromTableName?: string;
  toTableName?: string;
  fromSlotLabel?: string;
  toSlotLabel?: string;
  reason: string;
}

export interface TableExplanation {
  tableId: string;
  tableName: string;
  assignedCount: number;
  capacity: number;
  wheelchairCount: number;
  seniorCount: number;
  zoneBadges: string[];
  dietaryBreakdown: Record<string, number>;
  highlights: string[];
  warnings: string[];
}

export interface OptimizationResult {
  eventId: string;
  seed: number;
  feasible: boolean;
  feasibilityNotes: string[];
  slotAssignments: SlotAssignment[];
  seatAssignments: SeatAssignment[];
  violations: ConstraintViolation[];
  summary: OptimizationSummary;
  tableExplanations: TableExplanation[];
  diff: PlanDiffItem[];
}

export interface PipelineStepLog {
  stateName: string;
  lambdaName: string;
  status: 'pending' | 'running' | 'succeeded' | 'failed' | 'skipped';
  startedAt: string;
  finishedAt?: string;
  durationMs: number;
  retries: number;
  summary: string;
  metrics?: Record<string, number | string | boolean>;
}

export interface PlanVersion {
  id: string;
  weddingId: string;
  eventId: string;
  versionNumber: number;
  label: string;
  status: 'draft' | 'approved' | 'archived';
  triggerType: 'manual' | 'initial_seed' | 'late_rsvp' | 'slot_rebalance';
  summary: OptimizationSummary;
  notes: string;
  createdBy: string;
  createdAt: string;
  approvedAt?: string | null;
}
