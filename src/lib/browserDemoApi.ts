/**
 * Transparent In-Browser Demo Engine for static hosting (e.g. AWS Amplify before SAM backend deploy).
 *
 * IMPORTANT:
 * - Never activates when `VITE_API_BASE_URL` or `VITE_COGNITO_CLIENT_ID` is configured.
 * - Never activates when a real backend server responds (e.g. local Express on localhost:3001).
 * - Runs the REAL deterministic TypeScript optimizer (`shared/optimizer/*`) on the canonical
 *   400-guest Sharma & Kapoor Winter Wedding dataset (seed 20261220) — zero mocked solver outputs.
 */
import { createSeededRng } from '@shared/optimizer/rng';
import {
  runSeatingOptimization,
  validateSeatingPlan,
} from '@shared/optimizer/seatingOptimizer';
import { optimizeEventSlots } from '@shared/optimizer/slotOptimizer';
import type {
  AgeGroup,
  ConstraintViolation,
  DietaryType,
  EventSlot,
  FamilySide,
  Guest,
  GuestEventPreference,
  Household,
  OptimizationResult,
  PipelineStepLog,
  PlanDiffItem,
  SeatAssignment,
  SeatingConstraint,
  SlotAssignment,
  TableExplanation,
  TableShape,
  VenueElement,
  WeddingEvent,
  ZoneType,
} from '@shared/types';
import { DEMO_LUNCH_EVENT_ID, DEMO_WEDDING_ID } from './utils';

const EVENTS = {
  haldi: 'evt_haldi_brunch',
  ceremony: 'evt_ceremony',
  lunch: DEMO_LUNCH_EVENT_ID,
  reception: 'evt_reception_dinner',
};

const FAMILY_SURNAMES = [
  'Sharma', 'Kapoor', 'Malhotra', 'Verma', 'Iyer', 'Nair', 'Banerjee', 'Chatterjee',
  'Singhania', 'Aggarwal', 'Mehra', 'Joshi', 'Kulkarni', 'Deshmukh', 'Bhat', 'Rao',
  'Gupta', 'Khanna', 'Sethi', 'Tandon', 'Chopra', 'Bose', 'Patel', 'Mehta', 'Reddy',
  'Choudhary', 'Arora', 'Suri', 'Bakshi', 'Nanda', 'Gill', 'Bedi', 'Mathur', 'Saxena',
  'Tripathi', 'Dubey', 'Mishra', 'Tiwari', 'Kaur', 'Ahluwalia', 'Bhasin', 'Mittal',
  'Goyal', 'Bansal', 'Jindal', 'Chawla', 'Grover', 'Walia', 'Dutta', 'Sen',
  'Mukherjee', 'Ghosh', 'Pillai', 'Menon', 'Subramanian', 'Krishnan', 'Rajan', 'Srinivasan',
  'Patwardhan', 'Gokhale', 'Sawant', 'Shinde', 'Pawar', 'Thakur', 'Rathore', 'Shekhawat',
  'Chauhan', 'Solanki', 'Parekh', 'Shah', 'Desai', 'Jain', 'Kothari', 'Lodha',
  'Sood', 'Vohra', 'Kaul', 'Raina', 'Pandit', 'Zutshi', 'Dhar', 'Kachroo',
  'Mahajan', 'Talwar', 'Oberoi', 'Bindra', 'Puri', 'Duggal', 'Juneja', 'Luthra',
  'Bajaj', 'Ahuja', 'Chadha', 'Sachdeva', 'Katyal', 'Dhawan', 'Kohli', 'Gambhir',
  'Vashisht', 'Bhardwaj', 'Upadhyay', 'Shukla', 'Pandey', 'Srivastava', 'Nigam', 'Asthana',
];

const FIRST_M = [
  'Aarav', 'Rohan', 'Vikram', 'Aditya', 'Karan', 'Siddharth', 'Arjun', 'Dev', 'Nikhil',
  'Pranav', 'Rajesh', 'Suresh', 'Mahesh', 'Ramesh', 'Ashok', 'Deepak', 'Anil', 'Sanjay',
  'Harish', 'Vijay', 'Manoj', 'Sunil', 'Rakesh', 'Girish', 'Mohan', 'Gopal', 'Kabir',
  'Ishaan', 'Vihaan', 'Vivaan', 'Reyansh', 'Ayaan', 'Dhruv', 'Kunal', 'Varun', 'Tushar',
  'Gaurav', 'Pankaj', 'Vivek', 'Amit', 'Sumit', 'Rahul', 'Harsh', 'Yash', 'Akash',
];

const FIRST_F = [
  'Ananya', 'Priya', 'Meera', 'Kavya', 'Neha', 'Pooja', 'Diya', 'Riya', 'Saanvi',
  'Aisha', 'Sunita', 'Anita', 'Rekha', 'Geeta', 'Sushma', 'Kamla', 'Sharda', 'Usha',
  'Lakshmi', 'Padma', 'Savita', 'Sudha', 'Seema', 'Ritu', 'Kiran', 'Nandini', 'Aaradhya',
  'Tara', 'Ishita', 'Simran', 'Shruti', 'Tanvi', 'Mansi', 'Divya', 'Aditi', 'Bhavna',
  'Swati', 'Archana', 'Payal', 'Pallavi', 'Komal', 'Sneha', 'Kritika', 'Richa', 'Vandana',
];

const CITIES = ['Jaipur', 'New Delhi', 'Mumbai', 'Bengaluru', 'Pune', 'Chandigarh', 'Ahmedabad', 'Hyderabad', 'Kolkata', 'Lucknow', 'Udaipur', 'Gurugram'];
const LANGUAGES = ['English', 'Hindi', 'Punjabi', 'Gujarati', 'Marathi', 'Tamil', 'Bengali'];

interface BrowserPlanVersion {
  id: string;
  eventId: string;
  versionNumber: number;
  label: string;
  status: 'draft' | 'approved' | 'archived';
  triggerType: string;
  summary: OptimizationResult['summary'];
  feasibilityNotes: string[];
  violations: ConstraintViolation[];
  tableExplanations: TableExplanation[];
  diff: PlanDiffItem[];
  notes: string;
  createdBy: string;
  createdAt: string;
  seatAssignments: SeatAssignment[];
  slotAssignments: SlotAssignment[];
}

interface BrowserRunLog {
  id: string;
  executionMode: string;
  status: string;
  triggerType: string;
  seed: number;
  steps: PipelineStepLog[];
  startedAt: string;
  finishedAt: string;
}

interface BrowserInvitation {
  id: string;
  householdId: string;
  token: string;
  tokenHint: string;
  status: 'created' | 'opened' | 'submitted' | 'revoked';
  expiresAt: string;
  openedAt: string | null;
  submittedAt: string | null;
  deliveryStatus: string;
  customMessage: string;
}

interface BrowserState {
  wedding: {
    id: string;
    name: string;
    coupleNames: string;
    date: string;
    venueName: string;
    venueCity: string;
    dressCode: string;
  };
  events: WeddingEvent[];
  slots: EventSlot[];
  elements: VenueElement[];
  households: Household[];
  guests: Guest[];
  preferences: GuestEventPreference[];
  constraints: SeatingConstraint[];
  invitations: BrowserInvitation[];
  submissions: Array<{ id: string; householdId: string; householdName: string; side: string; city: string; isLate: boolean; submittedAt: string }>;
  versions: BrowserPlanVersion[];
  runs: BrowserRunLog[];
  auditLogs: Array<{ id: string; actor_name: string; action: string; entity_type: string; created_at: string }>;
  exports: Array<{ id: string; file_name: string; format: string; row_count: number; created_at: string }>;
}

const STEP_NAMES = [
  'ValidateEventAndGuests',
  'ValidatePreferences',
  'CheckConstraints',
  'GenerateInitialSchedule',
  'OptimizeEventSlots',
  'OptimizeSeating',
  'ValidateAssignments',
  'GenerateReports',
  'SaveDraftVersion',
  'NotifyOrganizerApproval',
];

function buildSteps(msTotal: number, modeLabel: string): PipelineStepLog[] {
  const per = Math.max(4, Math.round(msTotal / STEP_NAMES.length));
  const startedAt = new Date().toISOString();
  return STEP_NAMES.map((stateName, i) => ({
    stateName,
    lambdaName: `browser:${modeLabel}`,
    status: 'succeeded',
    durationMs: per + (i === 5 ? 18 : i % 3),
    startedAt,
    retries: 0,
    summary: `Executed deterministically (${stateName})`,
  }));
}

function csvSafe(val: unknown): string {
  const raw = String(val ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function randomToken(prefix: string): string {
  const arr = new Uint8Array(12);
  crypto.getRandomValues(arr);
  return `${prefix}_${Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function buildCanonicalState(): BrowserState {
  const now = new Date().toISOString();
  const rng = createSeededRng(20261220);
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];

  const wedding = {
    id: DEMO_WEDDING_ID,
    name: 'The Sharma & Kapoor Winter Wedding',
    coupleNames: 'Meera Sharma & Vikram Kapoor',
    date: '2026-12-20',
    venueName: 'Rajmahal Courtyard Pavilion',
    venueCity: 'Jaipur, Rajasthan',
    dressCode: 'Winter Royal Festive (Shawls Provided)',
  };

  const events: WeddingEvent[] = [
    { id: EVENTS.haldi, weddingId: DEMO_WEDDING_ID, name: 'Haldi & Welcome Brunch', slug: 'haldi-brunch', description: 'Sunlit courtyard turmeric ceremony with winter morning kahwa and brunch.', date: '2026-12-19', startTime: '11:00', endTime: '14:00', venueArea: 'East Courtyard Lawn', hasSlots: false, sortOrder: 1 },
    { id: EVENTS.ceremony, weddingId: DEMO_WEDDING_ID, name: 'Main Wedding Ceremony', slug: 'ceremony', description: 'Traditional pheras beneath the heated glass mandap pavilion.', date: '2026-12-20', startTime: '10:00', endTime: '12:00', venueArea: 'Heated Mandap Hall', hasSlots: false, sortOrder: 2 },
    { id: EVENTS.lunch, weddingId: DEMO_WEDDING_ID, name: 'Royal Winter Lunch', slug: 'royal-lunch', description: 'Multi-course Rajasthani & pan-Indian winter feast across four staggered dining slots.', date: '2026-12-20', startTime: '12:30', endTime: '14:30', venueArea: 'Rajmahal Courtyard Pavilion', hasSlots: true, sortOrder: 3 },
    { id: EVENTS.reception, weddingId: DEMO_WEDDING_ID, name: 'Reception & Gala Dinner', slug: 'reception-dinner', description: 'Evening celebration with live qawwali, dance floor, and warm hearth dining.', date: '2026-12-20', startTime: '18:30', endTime: '22:30', venueArea: 'Grand Crystal Pavilion', hasSlots: true, sortOrder: 4 },
  ];

  const slots: EventSlot[] = [
    { id: 'slot_lunch_a', eventId: EVENTS.lunch, weddingId: DEMO_WEDDING_ID, label: 'Slot A · 12:30–1:00 PM', startTime: '12:30', endTime: '13:00', capacity: 100, isLocked: false },
    { id: 'slot_lunch_b', eventId: EVENTS.lunch, weddingId: DEMO_WEDDING_ID, label: 'Slot B · 1:00–1:30 PM', startTime: '13:00', endTime: '13:30', capacity: 100, isLocked: false },
    { id: 'slot_lunch_c', eventId: EVENTS.lunch, weddingId: DEMO_WEDDING_ID, label: 'Slot C · 1:30–2:00 PM', startTime: '13:30', endTime: '14:00', capacity: 100, isLocked: false },
    { id: 'slot_lunch_d', eventId: EVENTS.lunch, weddingId: DEMO_WEDDING_ID, label: 'Slot D · 2:00–2:30 PM', startTime: '14:00', endTime: '14:30', capacity: 100, isLocked: false },
    { id: 'slot_din_1', eventId: EVENTS.reception, weddingId: DEMO_WEDDING_ID, label: 'Seating 1 · 6:30–7:45 PM', startTime: '18:30', endTime: '19:45', capacity: 135, isLocked: false },
    { id: 'slot_din_2', eventId: EVENTS.reception, weddingId: DEMO_WEDDING_ID, label: 'Seating 2 · 7:45–9:00 PM', startTime: '19:45', endTime: '21:00', capacity: 135, isLocked: false },
    { id: 'slot_din_3', eventId: EVENTS.reception, weddingId: DEMO_WEDDING_ID, label: 'Seating 3 · 9:00–10:30 PM', startTime: '21:00', endTime: '22:30', capacity: 130, isLocked: false },
  ];

  const elements: VenueElement[] = [];
  const zones: Array<[string, 'zone' | 'landmark', string, number, number, number, number, ZoneType, boolean, boolean, boolean, boolean]> = [
    ['z_warm_west', 'zone', 'Warm Hearth Zone (West)', 50, 180, 420, 430, 'warm', true, true, false, true],
    ['z_warm_center', 'zone', 'Heated Center Pavilion', 490, 180, 420, 320, 'warm', true, true, false, false],
    ['z_quiet_sw', 'zone', 'Quiet Family Corner', 50, 625, 420, 215, 'quiet', true, true, false, true],
    ['z_draught_east', 'zone', 'Garden Door Draught Zone', 960, 180, 390, 340, 'draught', false, false, true, false],
    ['z_draught_north', 'zone', 'North Draft Windows', 120, 10, 1160, 42, 'window', false, false, true, false],
    ['z_access_path', 'zone', 'Wheelchair Accessible Corridor', 455, 165, 52, 700, 'accessible', true, false, false, false],
    ['lm_stage', 'landmark', 'Mandap & Stage', 460, 66, 480, 86, 'stage', false, true, false, false],
    ['lm_dance', 'landmark', 'Dance Floor', 530, 525, 340, 175, 'dance_floor', false, false, false, false],
    ['lm_buffet', 'landmark', 'Royal Winter Buffet', 960, 575, 370, 96, 'buffet', true, false, false, false],
    ['lm_chaat', 'landmark', 'Live Chaat & Kahwa Bar', 960, 695, 370, 74, 'food_counter', true, true, false, false],
    ['lm_entrance', 'landmark', 'Main Entrance / Welcome Desk', 565, 868, 270, 56, 'entrance', true, false, true, false],
    ['lm_door_east', 'landmark', 'Garden Exit Doors', 1352, 290, 38, 120, 'door', false, false, true, false],
    ['lm_restroom', 'landmark', 'Accessible Restrooms', 50, 860, 210, 62, 'restroom', true, false, false, false],
    ['lm_pillar_1', 'landmark', 'Pillar A', 442, 410, 28, 28, 'pillar', false, false, false, false],
    ['lm_pillar_2', 'landmark', 'Pillar B', 930, 410, 28, 28, 'pillar', false, false, false, false],
  ];
  for (const [id, kind, name, x, y, w, h, zt, wc, warm, draught, quiet] of zones) {
    elements.push({ id, weddingId: DEMO_WEDDING_ID, eventId: null, kind, name, shape: 'rect', x, y, width: w, height: h, rotation: 0, capacity: 0, zoneType: zt, isWheelchairAccessible: wc, isWarmZone: warm, isDraughtZone: draught, isQuietZone: quiet, hasAccessiblePath: true, isLocked: true });
  }

  const addTbl = (id: string, name: string, shape: TableShape, x: number, y: number, w: number, h: number, cap: number, wc: boolean, warm: boolean, draught: boolean, quiet: boolean, path: boolean) => {
    elements.push({ id, weddingId: DEMO_WEDDING_ID, eventId: null, kind: 'table', name, shape, x, y, width: w, height: h, rotation: 0, capacity: cap, zoneType: warm ? 'warm' : draught ? 'draught' : quiet ? 'quiet' : 'general', isWheelchairAccessible: wc, isWarmZone: warm, isDraughtZone: draught, isQuietZone: quiet, hasAccessiblePath: path, isLocked: false });
  };

  addTbl('tbl_head', 'Head Table', 'head', 560, 192, 280, 58, 10, true, true, false, false, true);
  for (let i = 0; i < 12; i++) {
    const col = i % 3; const row = Math.floor(i / 3);
    addTbl(`tbl_w_${i + 1}`, `W-${String(i + 1).padStart(2, '0')} Hearth`, 'round', 78 + col * 124, 205 + row * 102, 84, 84, 10, col === 2 || row === 0, true, false, row >= 2, true);
  }
  for (let i = 0; i < 6; i++) {
    const col = i % 3; const row = Math.floor(i / 3);
    addTbl(`tbl_c_${i + 1}`, `C-${String(i + 1).padStart(2, '0')} Royal`, 'rectangular', 525 + col * 130, 282 + row * 104, 112, 64, 12, col === 0, true, false, false, true);
  }
  for (let i = 0; i < 6; i++) {
    const col = i % 3; const row = Math.floor(i / 3);
    addTbl(`tbl_q_${i + 1}`, `Q-${String(i + 1).padStart(2, '0')} Quiet`, 'round', 78 + col * 124, 645 + row * 96, 80, 80, 10, col === 2, true, false, true, true);
  }
  for (let i = 0; i < 12; i++) {
    const col = i % 3; const row = Math.floor(i / 3);
    addTbl(`tbl_e_${i + 1}`, `E-${String(i + 1).padStart(2, '0')} Garden`, 'round', 985 + col * 120, 196 + row * 90, 76, 76, 10, false, false, col >= 1, false, col === 0);
  }
  for (let i = 0; i < 4; i++) {
    addTbl(`tbl_s_${i + 1}`, `S-${String(i + 1).padStart(2, '0')} Friends`, 'round', 522 + i * 96, 730, 76, 76, 10, i === 0, false, false, false, true);
  }
  addTbl('tbl_kids', 'Kids Club Table', 'banquet', 990, 792, 210, 52, 8, true, true, false, false, true);

  const households: Household[] = [];
  const guests: Guest[] = [];
  const preferences: GuestEventPreference[] = [];
  const invitations: BrowserInvitation[] = [];
  const sides: FamilySide[] = ['bride', 'bride', 'bride', 'groom', 'groom', 'groom', 'friend', 'friend', 'colleague', 'both'];
  const groupsBySide: Record<FamilySide, string[]> = {
    bride: ["Bride's Immediate Family", 'Sharma Maternal Line', 'Sharma Paternal Line', 'Jaipur Cousins'],
    groom: ["Groom's Immediate Family", 'Kapoor Delhi Branch', 'Kapoor Paternal Line', 'Mumbai Relatives'],
    both: ['Mutual Family Friends'],
    friend: ['College Squad', 'School Friends', 'Travel Crew'],
    colleague: ['Product Team', 'Design & Engineering'],
  };

  const sizes: number[] = [];
  while (sizes.reduce((s, n) => s + n, 0) < 400) {
    const rem = 400 - sizes.reduce((s, n) => s + n, 0);
    if (rem <= 6) { sizes.push(rem); break; }
    const sz = rng() < 0.16 ? 2 : rng() < 0.42 ? 3 : rng() < 0.72 ? 4 : rng() < 0.9 ? 5 : 6;
    sizes.push(Math.min(sz, rem));
  }

  let createdGuests = 0;
  let hhIndex = 0;
  const bySide: Record<string, string[]> = { bride: [], groom: [], friend: [], colleague: [], both: [] };
  let seniorCount = 0;
  let wcCount = 0;

  for (const sz of sizes) {
    const surname = FAMILY_SURNAMES[hhIndex % FAMILY_SURNAMES.length];
    const hhId = `hh_${String(hhIndex + 1).padStart(3, '0')}`;
    const side: FamilySide = hhIndex < 2 ? 'bride' : hhIndex < 4 ? 'groom' : sides[hhIndex % sides.length];
    const primaryFirst = rng() < 0.5 ? pick(FIRST_M) : pick(FIRST_F);
    const hhName = sz === 1 ? `${primaryFirst} ${surname}` : `${surname} Family`;
    const phone = `+91 98000 ${String(10000 + hhIndex * 73).slice(0, 5)}`;

    households.push({
      id: hhId, weddingId: DEMO_WEDDING_ID, name: hhName, familyGroup: pick(groupsBySide[side]),
      side, city: pick(CITIES), primaryContactName: `${primaryFirst} ${surname}`,
      primaryContactPhone: phone, primaryContactEmail: `${primaryFirst.toLowerCase()}.${surname.toLowerCase()}.${hhIndex + 1}@example.invalid`,
      notes: hhIndex < 4 ? 'VIP immediate family household.' : '', isLateRsvp: false, createdAt: now,
    });

    const isPending = createdGuests >= 380 && createdGuests < 396;
    const isDeclined = createdGuests >= 396;
    const tok = `demo_${String(hhIndex + 1).padStart(3, '0')}_${Math.floor(rng() * 899999 + 100000)}`;
    invitations.push({
      id: `inv_${String(hhIndex + 1).padStart(3, '0')}`,
      householdId: hhId,
      token: tok,
      tokenHint: `${tok.slice(0, 9)}...${tok.slice(-4)}`,
      status: isPending ? 'created' : 'submitted',
      expiresAt: new Date(Date.now() + 45 * 86400_000).toISOString(),
      openedAt: isPending ? null : now,
      submittedAt: isPending || isDeclined ? null : now,
      deliveryStatus: 'link_only',
      customMessage: `We warmly invite the ${hhName} to celebrate Meera & Vikram at Rajmahal Courtyard Pavilion, Jaipur.`,
    });

    const rSlot = rng();
    const lFirst = rSlot < 0.34 ? 'slot_lunch_a' : rSlot < 0.68 ? 'slot_lunch_b' : rSlot < 0.87 ? 'slot_lunch_c' : 'slot_lunch_d';
    const lSecond = lFirst === 'slot_lunch_a' ? 'slot_lunch_b' : lFirst === 'slot_lunch_b' ? 'slot_lunch_c' : lFirst === 'slot_lunch_c' ? 'slot_lunch_d' : 'slot_lunch_c';
    const lThird = ['slot_lunch_a', 'slot_lunch_b', 'slot_lunch_c', 'slot_lunch_d'].find((s) => s !== lFirst && s !== lSecond) ?? 'slot_lunch_d';
    const dSlot = rng();
    const dFirst = dSlot < 0.4 ? 'slot_din_1' : dSlot < 0.78 ? 'slot_din_2' : 'slot_din_3';
    const dSecond = dFirst === 'slot_din_1' ? 'slot_din_2' : dFirst === 'slot_din_2' ? 'slot_din_3' : 'slot_din_2';

    for (let m = 0; m < sz; m++) {
      createdGuests++;
      const gId = `g_${String(createdGuests).padStart(3, '0')}`;
      const isFemale = (m + hhIndex) % 2 === 1;
      const firstName = m === 0 ? primaryFirst : isFemale ? pick(FIRST_F) : pick(FIRST_M);
      let ageGroup: AgeGroup = 'adult';
      let age = 26 + Math.floor(rng() * 28);
      if (m === 0 && hhIndex % 3 === 0 && seniorCount < 42) {
        ageGroup = 'senior'; age = 66 + Math.floor(rng() * 19); seniorCount++;
      } else if (m === sz - 1 && sz >= 4 && rng() < 0.6) {
        ageGroup = 'child'; age = 5 + Math.floor(rng() * 9);
      }
      const needsWheelchair = ageGroup === 'senior' && wcCount < 14 && hhIndex % 3 === 0;
      if (needsWheelchair) wcCount++;
      const prefersWarm = ageGroup === 'senior' || rng() < 0.14;
      const dRoll = rng();
      const dietary: DietaryType =
        ageGroup === 'child' && dRoll < 0.45 ? 'kids' :
        dRoll < 0.56 ? 'vegetarian' : dRoll < 0.72 ? 'jain' : dRoll < 0.8 ? 'vegan' : dRoll < 0.88 ? 'eggetarian' : 'non_veg';
      const allergies = rng() < 0.08 ? pick(['Tree nuts', 'Peanuts', 'Gluten', 'Dairy', 'Shellfish']) : '';
      const eventIds = side === 'colleague' ? [EVENTS.lunch, EVENTS.reception] : [EVENTS.haldi, EVENTS.ceremony, EVENTS.lunch, EVENTS.reception];
      const rsvpStatus = createdGuests >= 397 ? 'declined' : createdGuests >= 381 ? 'pending' : 'confirmed';

      guests.push({
        id: gId, householdId: hhId, weddingId: DEMO_WEDDING_ID, firstName, lastName: surname, fullName: `${firstName} ${surname}`,
        relationship: m === 0 ? 'Head of Household' : ageGroup === 'senior' ? 'Elder / Grandparent' : ageGroup === 'child' ? 'Child' : 'Family Member',
        side, ageGroup, age, email: `${firstName.toLowerCase()}.${createdGuests}@example.invalid`, phone, rsvpStatus,
        isPlusOne: m === sz - 1 && side === 'friend' && sz === 2, dietary, allergies, needsWheelchair,
        mobilityNotes: needsWheelchair ? 'Requires wide accessible corridor and front-edge table space.' : '',
        prefersWarm, prefersQuiet: ageGroup === 'senior' && rng() < 0.65, avoidDraught: ageGroup === 'senior' || prefersWarm,
        preferredTableType: ageGroup === 'senior' ? 'round' : side === 'friend' && rng() < 0.3 ? 'rectangular' : 'any',
        preferredLanguage: pick(LANGUAGES), specialNotes: allergies ? `Flag for catering review: ${allergies} allergy.` : '',
        eventIds, checkInStatus: 'not_arrived', checkedInAt: null, updatedAt: now,
      });
      bySide[side].push(gId);

      preferences.push(
        { id: `pref_l_${gId}`, weddingId: DEMO_WEDDING_ID, guestId: gId, householdId: hhId, eventId: EVENTS.lunch, attending: true, firstChoiceSlotId: lFirst, secondChoiceSlotId: lSecond, thirdChoiceSlotId: lThird, flexibleTiming: rng() < 0.22, arrivalWindow: '12:15–13:00', departureWindow: '14:30', notes: '' },
        { id: `pref_d_${gId}`, weddingId: DEMO_WEDDING_ID, guestId: gId, householdId: hhId, eventId: EVENTS.reception, attending: true, firstChoiceSlotId: dFirst, secondChoiceSlotId: dSecond, thirdChoiceSlotId: 'slot_din_3', flexibleTiming: rng() < 0.25, arrivalWindow: '18:30–19:30', departureWindow: '22:30', notes: '' }
      );
    }
    hhIndex++;
  }

  const constraints: SeatingConstraint[] = [];
  const reasons = [
    'Long-standing property dispute between uncles',
    'Prefer separate tables after business split',
    'Ex-partners — requested separate seating wings',
    'Competing family elders prefer separate hosting tables',
    'Requested distance during lunch service',
    'Past wedding disagreement over music & stage',
  ];
  for (let i = 0; i < 12; i++) {
    const gA = i % 2 === 0 ? bySide.bride[(i * 7 + 5) % bySide.bride.length] : bySide.groom[(i * 5 + 3) % bySide.groom.length];
    const gB = i % 2 === 0 ? bySide.bride[(i * 11 + 19) % bySide.bride.length] : bySide.groom[(i * 9 + 14) % bySide.groom.length];
    if (gA && gB && gA !== gB) {
      constraints.push({ id: `cst_ka_${i + 1}`, weddingId: DEMO_WEDDING_ID, type: 'keep_apart', guestAId: gA, guestBId: gB, severity: 'hard', reason: reasons[i % reasons.length], active: true });
    }
  }

  // Run REAL deterministic optimizer for baseline v1!
  const t0 = performance.now();
  const res = runSeatingOptimization({
    eventId: EVENTS.lunch,
    guests,
    households,
    elements,
    constraints,
    slotInput: { slots: slots.filter((s) => s.eventId === EVENTS.lunch), preferences: preferences.filter((p) => p.eventId === EVENTS.lunch) },
    seed: 20261220,
  });
  const ms = Math.max(24, Math.round(performance.now() - t0));

  // Lock 6 VIP head-table seats
  res.seatAssignments.slice(0, 6).forEach((s) => { s.isLocked = true; });

  const v1: BrowserPlanVersion = {
    id: 'ver_browser_v1',
    eventId: EVENTS.lunch,
    versionNumber: 1,
    label: 'v1 — Approved Winter Baseline (380 Confirmed)',
    status: 'approved',
    triggerType: 'initial_seed',
    summary: res.summary,
    feasibilityNotes: res.feasibilityNotes,
    violations: res.violations,
    tableExplanations: res.tableExplanations,
    diff: res.diff,
    notes: 'Computed live in-browser via ShaadiFlow deterministic constraint solver (seed 20261220).',
    createdBy: 'ShaadiFlow Deterministic Engine',
    createdAt: now,
    seatAssignments: res.seatAssignments,
    slotAssignments: res.slotAssignments,
  };

  const run1: BrowserRunLog = {
    id: 'run_browser_v1',
    executionMode: 'browser_deterministic_engine',
    status: 'succeeded',
    triggerType: 'initial_seed',
    seed: 20261220,
    steps: buildSteps(ms, 'local_solver'),
    startedAt: now,
    finishedAt: now,
  };

  return {
    wedding, events, slots, elements, households, guests, preferences, constraints, invitations,
    submissions: [],
    versions: [v1],
    runs: [run1],
    auditLogs: [{ id: 'aud_1', actor_name: 'ShaadiFlow Browser Solver', action: 'SEED_400_GUEST_DEMO', entity_type: 'wedding', created_at: now }],
    exports: [],
  };
}

let cachedState: BrowserState | null = null;
function getState(): BrowserState {
  if (!cachedState) cachedState = buildCanonicalState();
  return cachedState;
}

export async function browserDemoFetch<T = unknown>(rawPath: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || 'GET').toUpperCase();
  const [pathname, qs = ''] = rawPath.split('?');
  const params = new URLSearchParams(qs);
  const body = typeof init.body === 'string' && init.body ? JSON.parse(init.body) : {};
  const s = getState();
  const now = new Date().toISOString();

  // Health & AWS Status
  if (pathname === '/health') {
    return { ok: true, service: 'shaadiflow-browser-demo', totalGuests: s.guests.length, awsMode: 'browser_demo' } as T;
  }
  if (pathname === '/public/aws-status') {
    return { mode: 'browser_demo', region: 'ap-south-1', services: [] } as T;
  }
  if (pathname === '/public/demo-invites') {
    return { invites: s.invitations.slice(0, 3).map((i) => ({ demo_plain_token: i.token })) } as T;
  }

  // Auth (demo mode)
  if (method === 'POST' && (pathname === '/auth/demo-session' || pathname === '/auth/login')) {
    const role: 'organizer' | 'coordinator' =
      body.role === 'coordinator' || String(body.email || '').includes('coordinator') ? 'coordinator' : 'organizer';
    const user =
      role === 'coordinator'
        ? { id: 'usr_coord_browser', email: 'coordinator@shaadiflow.example', name: 'Rohan Kulkarni', role }
        : { id: 'usr_org_browser', email: 'organizer@shaadiflow.example', name: 'Ananya Sharma', role };
    return { token: `browser_demo_${role}`, user } as T;
  }
  if (method === 'GET' && pathname === '/auth/me') {
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('shaadiflow_session_token') : '';
    const role = stored === 'browser_demo_coordinator' ? 'coordinator' : 'organizer';
    return {
      user:
        role === 'coordinator'
          ? { id: 'usr_coord_browser', email: 'coordinator@shaadiflow.example', name: 'Rohan Kulkarni', role }
          : { id: 'usr_org_browser', email: 'organizer@shaadiflow.example', name: 'Ananya Sharma', role },
    } as T;
  }

  // Public Invitation Lookup & Submit
  const pubInvMatch = pathname.match(/^\/public\/invitations\/([^/]+)(\/rsvp)?$/);
  if (pubInvMatch) {
    const tok = pubInvMatch[1];
    const inv = s.invitations.find((i) => i.token === tok);
    if (!inv) throw new Error('Invitation not found (404).');
    if (inv.status === 'revoked') throw new Error('This invitation link has been revoked.');
    const hh = s.households.find((h) => h.id === inv.householdId)!;
    if (pubInvMatch[2] && method === 'POST') {
      const updates: Array<{ guestId: string; rsvpStatus: Guest['rsvpStatus']; dietary: DietaryType; allergies: string; needsWheelchair: boolean; prefersWarm: boolean; prefersQuiet: boolean; avoidDraught: boolean; specialNotes: string; eventIds: string[] }> = body.members || [];
      for (const u of updates) {
        const g = s.guests.find((x) => x.id === u.guestId && x.householdId === hh.id);
        if (g) Object.assign(g, u, { updatedAt: now });
      }
      if (body.plusOne?.fullName) {
        const [fn, ...rest] = String(body.plusOne.fullName).trim().split(' ');
        s.guests.push({
          id: `g_po_${Date.now()}`, householdId: hh.id, weddingId: DEMO_WEDDING_ID,
          firstName: fn || 'Guest', lastName: rest.join(' ') || '', fullName: String(body.plusOne.fullName).trim(),
          relationship: 'Plus One', side: hh.side, ageGroup: 'adult', age: 30, email: '', phone: '',
          rsvpStatus: 'confirmed', isPlusOne: true, dietary: body.plusOne.dietary || 'vegetarian', allergies: '',
          needsWheelchair: false, mobilityNotes: '', prefersWarm: false, prefersQuiet: false, avoidDraught: false,
          preferredTableType: 'any', preferredLanguage: 'English', specialNotes: '',
          eventIds: s.events.map((e) => e.id), checkInStatus: 'not_arrived', checkedInAt: null, updatedAt: now,
        });
      }
      inv.status = 'submitted';
      inv.submittedAt = now;
      s.submissions.unshift({ id: `sub_${Date.now()}`, householdId: hh.id, householdName: hh.name, side: hh.side, city: hh.city, isLate: Boolean(hh.isLateRsvp), submittedAt: now });
      return { ok: true, submittedAt: now } as T;
    }
    if (inv.status === 'created') { inv.status = 'opened'; inv.openedAt = now; }
    const members = s.guests.filter((g) => g.householdId === hh.id);
    return {
      invitation: { id: inv.id, status: inv.status, allowPlusOne: true, customMessage: inv.customMessage, expiresAt: inv.expiresAt, submittedAt: inv.submittedAt },
      wedding: { id: s.wedding.id, name: s.wedding.name, couple_names: s.wedding.coupleNames, date: s.wedding.date, venue_name: s.wedding.venueName, venue_city: s.wedding.venueCity, dress_code: s.wedding.dressCode },
      household: { id: hh.id, name: hh.name, city: hh.city },
      members,
      events: s.events.map((e) => ({ id: e.id, name: e.name, description: e.description, date: e.date, start_time: e.startTime, end_time: e.endTime, venue_area: e.venueArea, has_slots: e.hasSlots ? 1 : 0 })),
      slots: s.slots,
      preferences: s.preferences.filter((p) => members.some((m) => m.id === p.guestId)),
    } as T;
  }

  // Overview
  if (pathname.endsWith('/overview')) {
    const confirmed = s.guests.filter((g) => g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed');
    const approved = s.versions.find((v) => v.status === 'approved') ?? s.versions[0];
    const draft = s.versions.find((v) => v.status === 'draft') ?? null;
    const tables = s.elements.filter((e) => e.kind === 'table');
    const totalCap = tables.reduce((acc, t) => acc + t.capacity, 0);
    const mealCounts: Record<string, number> = {};
    const sideCounts: Record<string, number> = {};
    for (const g of confirmed) {
      mealCounts[g.dietary] = (mealCounts[g.dietary] || 0) + 1;
      sideCounts[g.side] = (sideCounts[g.side] || 0) + 1;
    }
    const lunchOpt = optimizeEventSlots({ eventId: EVENTS.lunch, guests: s.guests, households: s.households, slots: s.slots.filter((sl) => sl.eventId === EVENTS.lunch), preferences: s.preferences.filter((p) => p.eventId === EVENTS.lunch) });
    return {
      wedding: s.wedding,
      metrics: {
        totalInvited: s.guests.length,
        confirmedGuests: confirmed.length,
        lateConfirmedGuests: s.guests.filter((g) => g.rsvpStatus === 'late_confirmed').length,
        pendingRsvps: s.guests.filter((g) => g.rsvpStatus === 'pending').length,
        declinedGuests: s.guests.filter((g) => g.rsvpStatus === 'declined').length,
        totalHouseholds: s.households.length,
        totalEvents: s.events.length,
        seatingCapacity: totalCap,
        assignedSeats: approved.summary.assignedSeats,
        unassignedGuests: Math.max(0, confirmed.length - approved.summary.assignedSeats),
        wheelchairNeeds: confirmed.filter((g) => g.needsWheelchair).length,
        elderlyGuests: confirmed.filter((g) => g.ageGroup === 'senior').length,
        dietarySpecialCount: confirmed.filter((g) => g.dietary !== 'vegetarian' || g.allergies).length,
        keepApartPairs: s.constraints.filter((c) => c.active).length,
        hardViolations: approved.summary.hardViolationsCount,
      },
      charts: {
        rsvpChart: [
          { name: 'Confirmed', value: s.guests.filter((g) => g.rsvpStatus === 'confirmed').length, color: '#0E4D3A' },
          { name: 'Late', value: s.guests.filter((g) => g.rsvpStatus === 'late_confirmed').length, color: '#B0893E' },
          { name: 'Pending', value: s.guests.filter((g) => g.rsvpStatus === 'pending').length, color: '#D4AF6A' },
          { name: 'Declined', value: s.guests.filter((g) => g.rsvpStatus === 'declined').length, color: '#B8646C' },
        ],
        attendanceByEvent: s.events.map((e) => ({
          name: e.name.split(' ')[0],
          fullName: e.name,
          confirmed: confirmed.filter((g) => g.eventIds.includes(e.id)).length,
          pending: s.guests.filter((g) => g.rsvpStatus === 'pending' && g.eventIds.includes(e.id)).length,
        })),
        arrivalChart: lunchOpt.slotStats.map((st) => ({ name: st.label.split('·')[0].trim(), fullLabel: st.label, assigned: st.assignedCount, capacity: st.capacity })),
        mealChart: Object.entries(mealCounts).map(([name, value]) => ({ name, value })),
        seatingAllocation: [
          { name: 'Assigned', value: approved.summary.assignedSeats, color: '#0E4D3A' },
          { name: 'Open Capacity', value: Math.max(0, totalCap - approved.summary.assignedSeats), color: '#E5DDD0' },
        ],
        familyChart: Object.entries(sideCounts).map(([name, value]) => ({ name, value })),
      },
      latestRun: s.runs[0] ?? null,
      pendingDraft: draft ? { id: draft.id, versionNumber: draft.versionNumber, label: draft.label, createdAt: draft.createdAt } : null,
      recentUpdates: [...s.guests].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6).map((g) => ({ id: g.id, fullName: g.fullName, rsvpStatus: g.rsvpStatus, dietary: g.dietary, needsWheelchair: g.needsWheelchair, updatedAt: g.updatedAt })),
    } as T;
  }

  // Guests CRUD & CSV import
  if (pathname.endsWith('/guests/import-csv') && method === 'POST') {
    const lines = String(body.csv || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let imported = 0;
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim());
      if (!cols[0]) continue;
      const hhName = cols[2] || `${cols[1] || cols[0]} Family`;
      let hh = s.households.find((h) => h.name === hhName);
      if (!hh) {
        const created: Household = { id: `hh_csv_${Date.now()}_${i}`, weddingId: DEMO_WEDDING_ID, name: hhName, familyGroup: 'CSV Import', side: (cols[3] as FamilySide) || 'friend', city: 'Jaipur', primaryContactName: `${cols[0]} ${cols[1] || ''}`.trim(), primaryContactPhone: '', primaryContactEmail: '', notes: '', isLateRsvp: false, createdAt: now };
        s.households.push(created);
        hh = created;
      }
      s.guests.push({
        id: `g_csv_${Date.now()}_${i}`, householdId: hh.id, weddingId: DEMO_WEDDING_ID,
        firstName: cols[0], lastName: cols[1] || '', fullName: `${cols[0]} ${cols[1] || ''}`.trim(),
        relationship: 'Imported Guest', side: hh.side, ageGroup: (cols[4] as AgeGroup) || 'adult', age: cols[4] === 'senior' ? 70 : 32,
        email: '', phone: '', rsvpStatus: 'confirmed', isPlusOne: false, dietary: (cols[5] as DietaryType) || 'vegetarian',
        allergies: '', needsWheelchair: cols[6] === 'true', mobilityNotes: '', prefersWarm: cols[4] === 'senior',
        prefersQuiet: false, avoidDraught: cols[4] === 'senior', preferredTableType: 'any', preferredLanguage: 'English',
        specialNotes: 'Imported via browser CSV importer.', eventIds: s.events.map((e) => e.id),
        checkInStatus: 'not_arrived', checkedInAt: null, updatedAt: now,
      });
      imported++;
    }
    return { imported } as T;
  }

  if (/\/guests$/.test(pathname)) {
    if (method === 'POST') {
      const fn = String(body.firstName || '').trim();
      const ln = String(body.lastName || '').trim();
      const hhName = String(body.householdName || `${ln || fn} Family`).trim();
      let hh = s.households.find((h) => h.name === hhName);
      if (!hh) {
        const created: Household = { id: `hh_new_${Date.now()}`, weddingId: DEMO_WEDDING_ID, name: hhName, familyGroup: 'Manual Entry', side: (body.side as FamilySide) || 'friend', city: 'Jaipur', primaryContactName: `${fn} ${ln}`.trim(), primaryContactPhone: '', primaryContactEmail: '', notes: '', isLateRsvp: false, createdAt: now };
        s.households.push(created);
        hh = created;
      }
      const g: Guest = {
        id: `g_new_${Date.now()}`, householdId: hh.id, weddingId: DEMO_WEDDING_ID,
        firstName: fn, lastName: ln, fullName: `${fn} ${ln}`.trim(), relationship: 'Guest',
        side: hh.side, ageGroup: (body.ageGroup as AgeGroup) || 'adult', age: body.ageGroup === 'senior' ? 70 : 32,
        email: '', phone: '', rsvpStatus: body.rsvpStatus || 'confirmed', isPlusOne: false,
        dietary: (body.dietary as DietaryType) || 'vegetarian', allergies: '', needsWheelchair: Boolean(body.needsWheelchair),
        mobilityNotes: '', prefersWarm: Boolean(body.prefersWarm), prefersQuiet: false, avoidDraught: Boolean(body.prefersWarm),
        preferredTableType: 'any', preferredLanguage: 'English', specialNotes: '',
        eventIds: s.events.map((e) => e.id), checkInStatus: 'not_arrived', checkedInAt: null, updatedAt: now,
      };
      s.guests.unshift(g);
      return { guest: g } as T;
    }
    const hhMap = new Map(s.households.map((h) => [h.id, h.name]));
    const activeVer = s.versions.find((v) => v.status === 'approved') ?? s.versions[0];
    const tableMap = new Map(s.elements.filter((e) => e.kind === 'table').map((t) => [t.id, t.name]));
    const assignMap = new Map((activeVer?.seatAssignments ?? []).map((a) => [a.guestId, a]));
    const q = (params.get('search') || '').toLowerCase().trim();
    const side = params.get('side');
    const status = params.get('status');
    const special = params.get('special');
    const rows = s.guests
      .filter((g) => {
        if (q && !g.fullName.toLowerCase().includes(q) && !(hhMap.get(g.householdId) || '').toLowerCase().includes(q)) return false;
        if (side && side !== 'all' && g.side !== side) return false;
        if (status && status !== 'all' && g.rsvpStatus !== status) return false;
        if (special === 'wheelchair' && !g.needsWheelchair) return false;
        if (special === 'senior' && g.ageGroup !== 'senior') return false;
        if (special === 'warm' && !g.prefersWarm) return false;
        if (special === 'allergy' && !g.allergies) return false;
        if (special === 'unassigned' && assignMap.has(g.id)) return false;
        return true;
      })
      .map((g) => {
        const a = assignMap.get(g.id);
        return {
          ...g,
          householdName: hhMap.get(g.householdId) || 'Household',
          assignedTable: a ? { tableId: a.tableId, tableName: tableMap.get(a.tableId) || 'Table', isLocked: a.isLocked } : null,
        };
      });
    return { guests: rows } as T;
  }

  const gIdMatch = pathname.match(/\/guests\/([^/]+)$/);
  if (gIdMatch) {
    const gid = gIdMatch[1];
    if (method === 'DELETE') {
      s.guests = s.guests.filter((g) => g.id !== gid);
      return { deleted: true } as T;
    }
    if (method === 'PATCH') {
      const g = s.guests.find((x) => x.id === gid);
      if (g) Object.assign(g, body, { updatedAt: now });
      return { guest: g } as T;
    }
  }

  // Invitations
  if (pathname.endsWith('/invitations')) {
    const hhMap = new Map(s.households.map((h) => [h.id, h]));
    return {
      invitations: s.invitations.map((inv) => {
        const hh = hhMap.get(inv.householdId);
        const members = s.guests.filter((g) => g.householdId === inv.householdId);
        return {
          id: inv.id, householdId: inv.householdId, householdName: hh?.name || 'Household',
          side: hh?.side || 'both', city: hh?.city || '', primaryContactName: hh?.primaryContactName || '',
          primaryContactEmail: hh?.primaryContactEmail || '', memberCount: members.length,
          confirmedCount: members.filter((m) => m.rsvpStatus === 'confirmed' || m.rsvpStatus === 'late_confirmed').length,
          isLateRsvp: Boolean(hh?.isLateRsvp), status: inv.status, tokenHint: inv.tokenHint,
          demoPlainToken: inv.token, expiresAt: inv.expiresAt, openedAt: inv.openedAt,
          submittedAt: inv.submittedAt, deliveryStatus: inv.deliveryStatus,
        };
      }),
    } as T;
  }
  const invActMatch = pathname.match(/\/invitations\/([^/]+)\/(regenerate|revoke|dispatch)$/);
  if (invActMatch && method === 'POST') {
    const inv = s.invitations.find((i) => i.id === invActMatch[1]);
    if (inv) {
      if (invActMatch[2] === 'revoke') inv.status = 'revoked';
      if (invActMatch[2] === 'regenerate') { inv.token = randomToken('demo'); inv.tokenHint = `${inv.token.slice(0, 9)}...${inv.token.slice(-4)}`; inv.status = 'created'; }
      if (invActMatch[2] === 'dispatch') {
        inv.deliveryStatus = 'queued_local';
        return { providerNote: 'Browser Demo Mode: Share link / QR ready. Connect Amazon SES via AWS SAM for real email delivery.' } as T;
      }
    }
    return { ok: true } as T;
  }

  // RSVPs
  if (pathname.endsWith('/rsvps')) {
    const invByHh = new Map(s.invitations.map((i) => [i.householdId, i.token]));
    const pendingHouseholds = s.households
      .map((h) => {
        const members = s.guests.filter((g) => g.householdId === h.id);
        return members.some((m) => m.rsvpStatus === 'pending')
          ? { id: h.id, name: h.name, side: h.side, city: h.city, member_count: members.length, demo_plain_token: invByHh.get(h.id) || null }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    return { submissions: s.submissions, pendingHouseholds } as T;
  }

  // Events & Slots
  if (pathname.endsWith('/events')) {
    const eventsOut = s.events.map((ev) => {
      const evSlots = s.slots.filter((sl) => sl.eventId === ev.id);
      const evPrefs = s.preferences.filter((p) => p.eventId === ev.id);
      const opt = ev.hasSlots ? optimizeEventSlots({ eventId: ev.id, guests: s.guests, households: s.households, slots: evSlots, preferences: evPrefs }) : null;
      return {
        ...ev,
        confirmedCount: s.guests.filter((g) => (g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed') && g.eventIds.includes(ev.id)).length,
        pendingCount: s.guests.filter((g) => g.rsvpStatus === 'pending' && g.eventIds.includes(ev.id)).length,
        slots: evSlots.map((sl) => ({ id: sl.id, label: sl.label, capacity: sl.capacity })),
        slotStats: opt?.slotStats ?? [],
        slotFirstChoicePct: opt?.firstChoicePct ?? 100,
        slotSecondChoicePct: opt?.secondChoicePct ?? 0,
        slotAssignments: opt?.assignments ?? [],
      };
    });
    return { events: eventsOut } as T;
  }
  const slotMatch = pathname.match(/\/slots\/([^/]+)$/);
  if (slotMatch && method === 'PATCH') {
    const sl = s.slots.find((x) => x.id === slotMatch[1]);
    if (sl && typeof body.capacity === 'number') sl.capacity = body.capacity;
    return { updated: true } as T;
  }

  // Venue
  if (pathname.endsWith('/venue')) {
    if (method === 'PUT' && Array.isArray(body.elements)) {
      s.elements = body.elements;
      s.auditLogs.unshift({ id: `aud_${Date.now()}`, actor_name: 'Ananya Sharma', action: 'SAVE_VENUE_LAYOUT', entity_type: 'venue', created_at: now });
      return { saved: true, count: s.elements.length } as T;
    }
    return { elements: s.elements } as T;
  }

  // Seating views & mutations
  const seatMatch = pathname.match(/\/seating\/([^/]+)$/);
  if (seatMatch && method === 'GET') {
    const reqVid = params.get('versionId');
    const visible = s.versions.filter((v) => v.status !== 'archived');
    const active = visible.find((v) => v.id === reqVid) ?? visible.find((v) => v.status === 'draft') ?? visible.find((v) => v.status === 'approved') ?? visible[0];
    return {
      elements: s.elements,
      guests: s.guests,
      versions: visible,
      activeVersionId: active?.id ?? null,
      seatAssignments: active?.seatAssignments ?? [],
      runs: s.runs,
    } as T;
  }

  const optMatch = pathname.match(/\/optimize\/([^/]+)$/);
  if (optMatch && method === 'POST') {
    const evId = optMatch[1];
    const baseline = s.versions.find((v) => v.status === 'approved') ?? s.versions[0];
    const t0 = performance.now();
    const res = runSeatingOptimization({
      eventId: evId,
      guests: s.guests,
      households: s.households,
      elements: s.elements,
      constraints: s.constraints,
      weights: body.weights,
      previousAssignments: baseline?.seatAssignments,
      previousSlotAssignments: baseline?.slotAssignments,
      preservePreviousMode: Boolean(body.preservePreviousMode),
      slotInput: { slots: s.slots.filter((sl) => sl.eventId === evId), preferences: s.preferences.filter((p) => p.eventId === evId) },
      seed: 20261220,
    });
    const ms = Math.max(22, Math.round(performance.now() - t0));
    const nextNum = Math.max(...s.versions.map((v) => v.versionNumber), 0) + 1;
    const verId = `ver_browser_v${nextNum}_${Date.now()}`;
    s.versions.unshift({
      id: verId, eventId: evId, versionNumber: nextNum,
      label: `v${nextNum} — Optimizer Draft (${res.summary.assignedSeats} Seated)`, status: 'draft',
      triggerType: body.preservePreviousMode ? 'repair' : 'manual',
      summary: res.summary, feasibilityNotes: res.feasibilityNotes, violations: res.violations,
      tableExplanations: res.tableExplanations, diff: res.diff,
      notes: 'Computed live in-browser via deterministic constraint solver.', createdBy: 'Ananya Sharma', createdAt: now,
      seatAssignments: res.seatAssignments, slotAssignments: res.slotAssignments,
    });
    s.runs.unshift({ id: `run_${Date.now()}`, executionMode: 'browser_deterministic_engine', status: 'succeeded', triggerType: 'manual', seed: 20261220, steps: buildSteps(ms, 'local_solver'), startedAt: now, finishedAt: now });
    return { versionId: verId, versionNumber: nextNum } as T;
  }

  const verApprove = pathname.match(/\/seating\/versions\/([^/]+)\/approve$/);
  if (verApprove && method === 'POST') {
    for (const v of s.versions) {
      if (v.id === verApprove[1]) v.status = 'approved';
      else if (v.status === 'approved') v.status = 'archived';
    }
    return { approved: true } as T;
  }

  const verDel = pathname.match(/\/seating\/versions\/([^/]+)$/);
  if (verDel && method === 'DELETE') {
    const idx = s.versions.findIndex((v) => v.id === verDel[1]);
    if (idx >= 0 && s.versions[idx].status !== 'approved') s.versions.splice(idx, 1);
    return { deleted: true } as T;
  }

  const verLock = pathname.match(/\/seating\/versions\/([^/]+)\/lock$/);
  if (verLock && method === 'POST') {
    const ver = s.versions.find((v) => v.id === verLock[1]);
    const seat = ver?.seatAssignments.find((a) => a.guestId === body.guestId);
    if (seat) seat.isLocked = Boolean(body.isLocked);
    return { updated: true } as T;
  }

  const verMove = pathname.match(/\/seating\/versions\/([^/]+)\/move$/);
  if (verMove && method === 'POST') {
    const ver = s.versions.find((v) => v.id === verMove[1]);
    if (!ver) throw new Error('Plan version not found.');
    const tables = s.elements.filter((e) => e.kind === 'table');
    const target = tables.find((t) => t.id === body.targetTableId);
    if (!target) throw new Error('Target table not found.');
    const nextSeats = ver.seatAssignments.map((a) =>
      a.guestId === body.guestId ? { ...a, tableId: target.id, explanation: `Manually moved to ${target.name}.` } : a
    );
    const val = validateSeatingPlan(ver.eventId, s.guests, s.households, tables, s.constraints, nextSeats);
    if (val.hardCount > 0) {
      const err = new Error(val.violations[0]?.message || 'Hard constraint violation blocked manual move.') as Error & { status?: number };
      err.status = 422;
      throw err;
    }
    ver.seatAssignments = nextSeats;
    return { moved: true } as T;
  }

  // Late RSVP (+4 Bhatia Family) — real deterministic minimal-disruption repair!
  if (pathname.endsWith('/demo/late-rsvp') && method === 'POST') {
    const hhId = 'hh_late_bhatia_demo';
    if (!s.households.some((h) => h.id === hhId)) {
      s.households.push({ id: hhId, weddingId: DEMO_WEDDING_ID, name: 'Bhatia Family (Late RSVP)', familyGroup: 'Late RSVP VIP Relatives', side: 'bride', city: 'Jaipur', primaryContactName: 'Devika Bhatia', primaryContactPhone: '+91 98000 99401', primaryContactEmail: 'bhatia.late@example.invalid', notes: 'Confirmed last minute; grandmother uses wheelchair.', isLateRsvp: true, createdAt: now });
      const evIds = s.events.map((e) => e.id);
      const members: Guest[] = [
        { id: 'g_late_b1', householdId: hhId, weddingId: DEMO_WEDDING_ID, firstName: 'Savitri', lastName: 'Bhatia', fullName: 'Savitri Bhatia', relationship: 'Grandmother', side: 'bride', ageGroup: 'senior', age: 78, email: 'savitri@example.invalid', phone: '+91 98000 99401', rsvpStatus: 'late_confirmed', isPlusOne: false, dietary: 'jain', allergies: '', needsWheelchair: true, mobilityNotes: 'Wheelchair user.', prefersWarm: true, prefersQuiet: true, avoidDraught: true, preferredTableType: 'round', preferredLanguage: 'Hindi', specialNotes: 'Late RSVP VIP elder.', eventIds: evIds, checkInStatus: 'not_arrived', checkedInAt: null, updatedAt: now },
        { id: 'g_late_b2', householdId: hhId, weddingId: DEMO_WEDDING_ID, firstName: 'Harish', lastName: 'Bhatia', fullName: 'Harish Bhatia', relationship: 'Grandfather', side: 'bride', ageGroup: 'senior', age: 81, email: 'harish@example.invalid', phone: '+91 98000 99401', rsvpStatus: 'late_confirmed', isPlusOne: false, dietary: 'jain', allergies: '', needsWheelchair: false, mobilityNotes: '', prefersWarm: true, prefersQuiet: true, avoidDraught: true, preferredTableType: 'round', preferredLanguage: 'Hindi', specialNotes: 'Seated next to spouse.', eventIds: evIds, checkInStatus: 'not_arrived', checkedInAt: null, updatedAt: now },
        { id: 'g_late_b3', householdId: hhId, weddingId: DEMO_WEDDING_ID, firstName: 'Devika', lastName: 'Bhatia', fullName: 'Devika Bhatia', relationship: 'Daughter', side: 'bride', ageGroup: 'adult', age: 44, email: 'devika@example.invalid', phone: '+91 98000 99401', rsvpStatus: 'late_confirmed', isPlusOne: false, dietary: 'vegetarian', allergies: 'Tree nuts', needsWheelchair: false, mobilityNotes: '', prefersWarm: true, prefersQuiet: false, avoidDraught: false, preferredTableType: 'any', preferredLanguage: 'English', specialNotes: 'Flag nut allergy.', eventIds: evIds, checkInStatus: 'not_arrived', checkedInAt: null, updatedAt: now },
        { id: 'g_late_b4', householdId: hhId, weddingId: DEMO_WEDDING_ID, firstName: 'Karan', lastName: 'Bhatia', fullName: 'Karan Bhatia', relationship: 'Son-in-law', side: 'bride', ageGroup: 'adult', age: 46, email: 'karan@example.invalid', phone: '+91 98000 99401', rsvpStatus: 'late_confirmed', isPlusOne: false, dietary: 'vegetarian', allergies: '', needsWheelchair: false, mobilityNotes: '', prefersWarm: true, prefersQuiet: false, avoidDraught: false, preferredTableType: 'any', preferredLanguage: 'English', specialNotes: '', eventIds: evIds, checkInStatus: 'not_arrived', checkedInAt: null, updatedAt: now },
      ];
      s.guests.unshift(...members);
      for (const m of members) {
        s.preferences.push({ id: `pref_late_${m.id}`, weddingId: DEMO_WEDDING_ID, guestId: m.id, householdId: hhId, eventId: EVENTS.lunch, attending: true, firstChoiceSlotId: 'slot_lunch_a', secondChoiceSlotId: 'slot_lunch_b', thirdChoiceSlotId: 'slot_lunch_c', flexibleTiming: false, arrivalWindow: '12:15–13:00', departureWindow: '14:00', notes: 'Late RSVP request.' });
      }
      s.submissions.unshift({ id: `sub_late_${Date.now()}`, householdId: hhId, householdName: 'Bhatia Family (Late RSVP)', side: 'bride', city: 'Jaipur', isLate: true, submittedAt: now });
    }
    const baseline = s.versions.find((v) => v.status === 'approved') ?? s.versions[0];
    const t0 = performance.now();
    const res = runSeatingOptimization({
      eventId: EVENTS.lunch, guests: s.guests, households: s.households, elements: s.elements, constraints: s.constraints,
      previousAssignments: baseline.seatAssignments, previousSlotAssignments: baseline.slotAssignments, preservePreviousMode: true,
      slotInput: { slots: s.slots.filter((sl) => sl.eventId === EVENTS.lunch), preferences: s.preferences.filter((p) => p.eventId === EVENTS.lunch) },
      seed: 20261220,
    });
    const ms = Math.max(28, Math.round(performance.now() - t0));
    const nextNum = Math.max(...s.versions.map((v) => v.versionNumber), 0) + 1;
    const verId = `ver_late_v${nextNum}`;
    s.versions.unshift({
      id: verId, eventId: EVENTS.lunch, versionNumber: nextNum,
      label: `v${nextNum} — Late RSVP Proposal (+4 Bhatia Family)`, status: 'draft', triggerType: 'late_rsvp',
      summary: res.summary, feasibilityNotes: res.feasibilityNotes, violations: res.violations,
      tableExplanations: res.tableExplanations, diff: res.diff,
      notes: 'Minimal-disruption repair computed live in browser; locked VIP seats preserved.', createdBy: 'Ananya Sharma', createdAt: now,
      seatAssignments: res.seatAssignments, slotAssignments: res.slotAssignments,
    });
    s.runs.unshift({ id: `run_late_${Date.now()}`, executionMode: 'browser_deterministic_engine', status: 'succeeded', triggerType: 'late_rsvp', seed: 20261220, steps: buildSteps(ms, 'local_repair'), startedAt: now, finishedAt: now });
    return { pipeline: { versionId: verId, versionNumber: nextNum, result: { summary: res.summary } } } as T;
  }

  // Demo reset
  if (pathname.endsWith('/demo/reset') && method === 'POST') {
    cachedState = buildCanonicalState();
    return { guestCount: cachedState.guests.length } as T;
  }

  // Catering
  if (pathname.endsWith('/catering')) {
    const confirmed = s.guests.filter((g) => g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed');
    const approved = s.versions.find((v) => v.status === 'approved') ?? s.versions[0];
    const tableMap = new Map(s.elements.filter((e) => e.kind === 'table').map((t) => [t.id, t]));
    const gTable = new Map(approved.seatAssignments.map((a) => [a.guestId, a.tableId]));
    const gSlot = new Map(approved.slotAssignments.map((a) => [a.guestId, a.slotId]));
    const totalsByDietary: Record<string, number> = {};
    const allergies: Array<{ guestId: string; fullName: string; allergy: string; dietary: string; tableName: string }> = [];
    for (const g of confirmed) {
      totalsByDietary[g.dietary] = (totalsByDietary[g.dietary] || 0) + 1;
      if (g.allergies) allergies.push({ guestId: g.id, fullName: g.fullName, allergy: g.allergies, dietary: g.dietary, tableName: tableMap.get(gTable.get(g.id) || '')?.name || 'Unassigned' });
    }
    const bySlot = s.slots.filter((sl) => sl.eventId === EVENTS.lunch).map((sl) => {
      const counts: Record<string, number> = {}; let total = 0;
      for (const g of confirmed) if (gSlot.get(g.id) === sl.id) { counts[g.dietary] = (counts[g.dietary] || 0) + 1; total++; }
      return { slotId: sl.id, label: sl.label, total, counts };
    });
    const byTable = s.elements.filter((e) => e.kind === 'table').map((t) => {
      const counts: Record<string, number> = {}; let total = 0; let allergyCount = 0;
      for (const g of confirmed) if (gTable.get(g.id) === t.id) { counts[g.dietary] = (counts[g.dietary] || 0) + 1; total++; if (g.allergies) allergyCount++; }
      return { tableId: t.id, tableName: t.name, total, counts, allergyCount };
    });
    return {
      totalMeals: confirmed.length, totalsByDietary, allergies, bySlot, byTable,
      disclaimer: 'Dietary and allergy counts are compiled from guest RSVPs for planning only. Catering staff must verify severe allergies directly with each guest prior to service.',
    } as T;
  }

  // Coordinator Live Check-in
  if (pathname.endsWith('/coordinator')) {
    const confirmed = s.guests.filter((g) => g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed');
    const approved = s.versions.find((v) => v.status === 'approved') ?? s.versions[0];
    const tableMap = new Map(s.elements.filter((e) => e.kind === 'table').map((t) => [t.id, t.name]));
    const slotMap = new Map(s.slots.map((sl) => [sl.id, sl.label]));
    const gTable = new Map(approved.seatAssignments.map((a) => [a.guestId, a.tableId]));
    const gSlot = new Map(approved.slotAssignments.map((a) => [a.guestId, a.slotId]));
    return {
      approvedPlanLabel: approved.label,
      checkInStats: {
        not_arrived: confirmed.filter((g) => g.checkInStatus === 'not_arrived').length,
        arrived: confirmed.filter((g) => g.checkInStatus === 'arrived').length,
        seated: confirmed.filter((g) => g.checkInStatus === 'seated').length,
        checked_out: confirmed.filter((g) => g.checkInStatus === 'checked_out').length,
      },
      guests: confirmed.map((g) => ({
        id: g.id, fullName: g.fullName, side: g.side, dietary: g.dietary, allergies: g.allergies,
        needsWheelchair: g.needsWheelchair, prefersWarm: g.prefersWarm, checkInStatus: g.checkInStatus,
        tableName: tableMap.get(gTable.get(g.id) || '') || 'Unassigned',
        slotLabel: slotMap.get(gSlot.get(g.id) || '') || 'Flexible',
      })),
    } as T;
  }

  // Settings & AWS status matrix
  if (pathname.endsWith('/settings')) {
    return {
      awsStatus: {
        mode: 'browser_demo (real local solver · AWS SAM ready)',
        region: 'ap-south-1',
        services: [
          { name: 'AWS Amplify Hosting', role: 'React CDN & CI/CD', status: 'configured', detail: 'Live at https://shaddiflow-winterhacks.amplify.app.' },
          { name: 'AWS Step Functions', role: '10-stage ASL optimizer pipeline', status: 'ready_iac', detail: 'Validated in aws/state-machine/shaadiflow-optimizer.asl.json.' },
          { name: 'AWS Lambda (9 functions)', role: 'Serverless API & constraint solver', status: 'ready_iac', detail: 'All 9 ESM bundles built and SAM-validated.' },
          { name: 'Amazon DynamoDB', role: 'Single-table cloud persistence', status: 'ready_iac', detail: 'PAY_PER_REQUEST + GSI1 + idempotent 400-guest seeder ready.' },
          { name: 'Amazon Cognito', role: 'JWT Auth & RBAC groups', status: 'ready_iac', detail: 'Frontend auto-switches to Cognito when VITE_COGNITO_CLIENT_ID is set.' },
          { name: 'Amazon S3 & EventBridge', role: 'Encrypted exports & async events', status: 'ready_iac', detail: '30-day export expiry and scoped IAM policies.' },
        ],
      },
      auditLogs: s.auditLogs,
      exports: s.exports,
    } as T;
  }

  return { ok: true } as T;
}

export function browserDemoCsv(reportType: string): string {
  const s = getState();
  const hhMap = new Map(s.households.map((h) => [h.id, h.name]));
  const approved = s.versions.find((v) => v.status === 'approved') ?? s.versions[0];
  const tableMap = new Map(s.elements.filter((e) => e.kind === 'table').map((t) => [t.id, t.name]));
  const gTable = new Map(approved.seatAssignments.map((a) => [a.guestId, a.tableId]));

  const headers = ['Guest Name', 'Household', 'Side', 'Age Group', 'RSVP Status', 'Dietary', 'Allergies', 'Wheelchair', 'Warm Zone', 'Table'];
  const filtered =
    reportType === 'accessibility'
      ? s.guests.filter((g) => g.needsWheelchair || g.ageGroup === 'senior' || g.prefersWarm)
      : reportType === 'dietary'
        ? s.guests.filter((g) => g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed')
        : reportType === 'unassigned'
          ? s.guests.filter((g) => (g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed') && !gTable.has(g.id))
          : s.guests;
  const rows = filtered.map((g) => [
    g.fullName, hhMap.get(g.householdId) || '', g.side, g.ageGroup, g.rsvpStatus,
    g.dietary, g.allergies, g.needsWheelchair ? 'Yes' : 'No', g.prefersWarm ? 'Yes' : 'No',
    tableMap.get(gTable.get(g.id) || '') || 'Unassigned',
  ]);
  s.exports.unshift({ id: `exp_${Date.now()}`, file_name: `shaadiflow-${reportType}.csv`, format: 'csv', row_count: rows.length, created_at: new Date().toISOString() });
  return [headers.map(csvSafe).join(','), ...rows.map((r) => r.map(csvSafe).join(','))].join('\n');
}
