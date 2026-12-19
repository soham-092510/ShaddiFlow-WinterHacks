import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { createSeededRng } from '../../shared/optimizer/rng.js';
import type { AgeGroup, DietaryType, FamilySide, TableShape, ZoneType } from '../../shared/types.js';
import { generateInviteToken, hashPassword } from '../services/auth.js';
import { resetDatabaseTables } from './database.js';
import { executeOptimizationPipeline } from '../lambdas/pipeline.js';

export const DEMO_WEDDING_ID = 'wed_sharma_kapoor_2026';
export const DEMO_EVENTS = {
  haldi: 'evt_haldi_brunch',
  ceremony: 'evt_ceremony',
  lunch: 'evt_royal_lunch',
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

const FIRST_NAMES_M = [
  'Aarav', 'Rohan', 'Vikram', 'Aditya', 'Karan', 'Siddharth', 'Arjun', 'Dev', 'Nikhil',
  'Pranav', 'Rajesh', 'Suresh', 'Mahesh', 'Ramesh', 'Ashok', 'Deepak', 'Anil', 'Sanjay',
  'Harish', 'Vijay', 'Manoj', 'Sunil', 'Rakesh', 'Girish', 'Mohan', 'Gopal', 'Kabir',
  'Ishaan', 'Vihaan', 'Vivaan', 'Reyansh', 'Ayaan', 'Dhruv', 'Kunal', 'Varun', 'Tushar',
  'Gaurav', 'Pankaj', 'Vivek', 'Amit', 'Sumit', 'Rahul', 'Harsh', 'Yash', 'Akash',
];

const FIRST_NAMES_F = [
  'Ananya', 'Priya', 'Meera', 'Kavya', 'Neha', 'Pooja', 'Diya', 'Riya', 'Saanvi',
  'Aisha', 'Sunita', 'Anita', 'Rekha', 'Geeta', 'Sushma', 'Kamla', 'Sharda', 'Usha',
  'Lakshmi', 'Padma', 'Savita', 'Sudha', 'Seema', 'Ritu', 'Kiran', 'Nandini', 'Aaradhya',
  'Tara', 'Ishita', 'Simran', 'Shruti', 'Tanvi', 'Mansi', 'Divya', 'Aditi', 'Bhavna',
  'Swati', 'Archana', 'Payal', 'Pallavi', 'Komal', 'Sneha', 'Kritika', 'Richa', 'Vandana',
];

const CITIES = ['Jaipur', 'New Delhi', 'Mumbai', 'Bengaluru', 'Pune', 'Chandigarh', 'Ahmedabad', 'Hyderabad', 'Kolkata', 'Lucknow', 'Udaipur', 'Gurugram'];
const LANGUAGES = ['English', 'Hindi', 'Punjabi', 'Gujarati', 'Marathi', 'Tamil', 'Bengali'];

export function seedDemoDatabase(db: DatabaseSync, forceReset = false): { seeded: boolean; guestCount: number } {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM weddings WHERE id = ?').get(DEMO_WEDDING_ID) as { cnt: number };
  if (existing.cnt > 0 && !forceReset) {
    const gCnt = db.prepare('SELECT COUNT(*) AS cnt FROM guests WHERE wedding_id = ?').get(DEMO_WEDDING_ID) as { cnt: number };
    return { seeded: false, guestCount: Number(gCnt.cnt) };
  }

  resetDatabaseTables(db);
  const now = new Date().toISOString();
  const rng = createSeededRng(20261220);
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];

  // Users (fictional demo accounts)
  const organizerId = 'usr_organizer_demo';
  const coordinatorId = 'usr_coordinator_demo';
  db.prepare(`INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)`).run(
    organizerId,
    'organizer@shaadiflow.example',
    'Ananya Sharma',
    hashPassword('ShaadiDemo!2026'),
    'organizer',
    now
  );
  db.prepare(`INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)`).run(
    coordinatorId,
    'coordinator@shaadiflow.example',
    'Rohan Kulkarni',
    hashPassword('CoordDemo!2026'),
    'coordinator',
    now
  );

  // Wedding
  db.prepare(`
    INSERT INTO weddings (id, name, couple_names, date, venue_name, venue_city, dress_code, owner_id, notes, settings_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    DEMO_WEDDING_ID,
    'The Sharma & Kapoor Winter Wedding',
    'Meera Sharma & Vikram Kapoor',
    '2026-12-20',
    'Rajmahal Courtyard Pavilion',
    'Jaipur, Rajasthan',
    'Winter Royal Festive (Shawls Provided)',
    organizerId,
    '400-guest winter wedding featuring heated hearth zones, barrier-free wheelchair corridors, staggered royal lunch slots, and strict draught protection for elders.',
    JSON.stringify({
      defaultTimezone: 'Asia/Kolkata',
      requireApprovalBeforePublish: true,
      protectEldersFromDraught: true,
      preserveLockedAssignments: true,
    }),
    now
  );

  db.prepare(`INSERT INTO wedding_members (wedding_id, user_id, role, permissions_json, created_at) VALUES (?, ?, ?, ?, ?)`).run(
    DEMO_WEDDING_ID,
    organizerId,
    'organizer',
    JSON.stringify({ all: true }),
    now
  );
  db.prepare(`INSERT INTO wedding_members (wedding_id, user_id, role, permissions_json, created_at) VALUES (?, ?, ?, ?, ?)`).run(
    DEMO_WEDDING_ID,
    coordinatorId,
    'coordinator',
    JSON.stringify({ checkIn: true, viewSeating: true, viewCatering: true, editSettings: false }),
    now
  );

  // Events
  const events = [
    {
      id: DEMO_EVENTS.haldi,
      name: 'Haldi & Welcome Brunch',
      slug: 'haldi-brunch',
      description: 'Sunlit courtyard turmeric ceremony with winter morning kahwa and brunch.',
      date: '2026-12-19',
      startTime: '11:00',
      endTime: '14:00',
      venueArea: 'East Courtyard Lawn',
      hasSlots: 0,
      sortOrder: 1,
    },
    {
      id: DEMO_EVENTS.ceremony,
      name: 'Main Wedding Ceremony',
      slug: 'ceremony',
      description: 'Traditional pheras beneath the heated glass mandap pavilion.',
      date: '2026-12-20',
      startTime: '10:00',
      endTime: '12:00',
      venueArea: 'Heated Mandap Hall',
      hasSlots: 0,
      sortOrder: 2,
    },
    {
      id: DEMO_EVENTS.lunch,
      name: 'Royal Winter Lunch',
      slug: 'royal-lunch',
      description: 'Multi-course Rajasthani & pan-Indian winter feast across four staggered dining slots.',
      date: '2026-12-20',
      startTime: '12:30',
      endTime: '14:30',
      venueArea: 'Rajmahal Courtyard Pavilion',
      hasSlots: 1,
      sortOrder: 3,
    },
    {
      id: DEMO_EVENTS.reception,
      name: 'Reception & Gala Dinner',
      slug: 'reception-dinner',
      description: 'Evening celebration with live qawwali, dance floor, and warm hearth dining.',
      date: '2026-12-20',
      startTime: '18:30',
      endTime: '22:30',
      venueArea: 'Grand Crystal Pavilion',
      hasSlots: 1,
      sortOrder: 4,
    },
  ];

  const insertEvent = db.prepare(`
    INSERT INTO events (id, wedding_id, name, slug, description, date, start_time, end_time, venue_area, has_slots, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const e of events) {
    insertEvent.run(e.id, DEMO_WEDDING_ID, e.name, e.slug, e.description, e.date, e.startTime, e.endTime, e.venueArea, e.hasSlots, e.sortOrder);
  }

  // Slots for Lunch (tight capacities totaling 400 so preference balancing shines)
  const lunchSlots = [
    { id: 'slot_lunch_a', eventId: DEMO_EVENTS.lunch, label: 'Slot A · 12:30–1:00 PM', startTime: '12:30', endTime: '13:00', capacity: 100 },
    { id: 'slot_lunch_b', eventId: DEMO_EVENTS.lunch, label: 'Slot B · 1:00–1:30 PM', startTime: '13:00', endTime: '13:30', capacity: 100 },
    { id: 'slot_lunch_c', eventId: DEMO_EVENTS.lunch, label: 'Slot C · 1:30–2:00 PM', startTime: '13:30', endTime: '14:00', capacity: 100 },
    { id: 'slot_lunch_d', eventId: DEMO_EVENTS.lunch, label: 'Slot D · 2:00–2:30 PM', startTime: '14:00', endTime: '14:30', capacity: 100 },
  ];
  const dinnerSlots = [
    { id: 'slot_din_1', eventId: DEMO_EVENTS.reception, label: 'Seating 1 · 6:30–7:45 PM', startTime: '18:30', endTime: '19:45', capacity: 135 },
    { id: 'slot_din_2', eventId: DEMO_EVENTS.reception, label: 'Seating 2 · 7:45–9:00 PM', startTime: '19:45', endTime: '21:00', capacity: 135 },
    { id: 'slot_din_3', eventId: DEMO_EVENTS.reception, label: 'Seating 3 · 9:00–10:30 PM', startTime: '21:00', endTime: '22:30', capacity: 130 },
  ];
  const insertSlot = db.prepare(`
    INSERT INTO event_slots (id, event_id, wedding_id, label, start_time, end_time, capacity, is_locked)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0)
  `);
  for (const s of [...lunchSlots, ...dinnerSlots]) {
    insertSlot.run(s.id, s.eventId, DEMO_WEDDING_ID, s.label, s.startTime, s.endTime, s.capacity);
  }

  // Venue Elements (Grand Winter Pavilion: 1400 x 940)
  const insertEl = db.prepare(`
    INSERT INTO venue_elements (
      id, wedding_id, event_id, kind, name, shape, x, y, width, height, rotation, capacity,
      zone_type, is_wheelchair_accessible, is_warm_zone, is_draught_zone, is_quiet_zone,
      has_accessible_path, is_locked, color_tag
    ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Architectural Zones & Landmarks
  const zones: Array<[string, 'zone' | 'landmark', string, string, number, number, number, number, ZoneType, number, number, number, number]> = [
    ['z_warm_west', 'zone', 'Warm Hearth Zone (West)', 'rect', 50, 180, 420, 430, 'warm', 1, 1, 0, 1],
    ['z_warm_center', 'zone', 'Heated Center Pavilion', 'rect', 490, 180, 420, 320, 'warm', 1, 1, 0, 0],
    ['z_quiet_sw', 'zone', 'Quiet Family Corner', 'rect', 50, 625, 420, 215, 'quiet', 1, 1, 0, 1],
    ['z_draught_east', 'zone', 'Garden Door Draught Zone', 'rect', 960, 180, 390, 340, 'draught', 0, 0, 1, 0],
    ['z_draught_north', 'zone', 'North Draft Windows', 'rect', 120, 10, 1160, 42, 'window', 0, 0, 1, 0],
    ['z_access_path', 'zone', 'Wheelchair Accessible Corridor', 'rect', 455, 165, 52, 700, 'accessible', 1, 0, 0, 0],
    ['lm_stage', 'landmark', 'Mandap & Stage', 'rect', 460, 66, 480, 86, 'stage', 0, 1, 0, 0],
    ['lm_dance', 'landmark', 'Dance Floor', 'rect', 530, 525, 340, 175, 'dance_floor', 0, 0, 0, 0],
    ['lm_buffet', 'landmark', 'Royal Winter Buffet', 'rect', 960, 575, 370, 96, 'buffet', 1, 0, 0, 0],
    ['lm_chaat', 'landmark', 'Live Chaat & Kahwa Bar', 'rect', 960, 695, 370, 74, 'food_counter', 1, 1, 0, 0],
    ['lm_entrance', 'landmark', 'Main Entrance / Welcome Desk', 'rect', 565, 868, 270, 56, 'entrance', 1, 0, 1, 0],
    ['lm_door_east', 'landmark', 'Garden Exit Doors', 'rect', 1352, 290, 38, 120, 'door', 0, 0, 1, 0],
    ['lm_restroom', 'landmark', 'Accessible Restrooms', 'rect', 50, 860, 210, 62, 'restroom', 1, 0, 0, 0],
    ['lm_pillar_1', 'landmark', 'Pillar A', 'rect', 442, 410, 28, 28, 'pillar', 0, 0, 0, 0],
    ['lm_pillar_2', 'landmark', 'Pillar B', 'rect', 930, 410, 28, 28, 'pillar', 0, 0, 0, 0],
  ];
  for (const [id, kind, name, shape, x, y, w, h, zt, wc, warm, draught, quiet] of zones) {
    insertEl.run(id, DEMO_WEDDING_ID, kind, name, shape, x, y, w, h, 0, 0, zt, wc, warm, draught, quiet, 1, 1, null);
  }

  // Tables: 42 tables totaling 428 seats
  interface TableSeed {
    id: string;
    name: string;
    shape: TableShape;
    x: number;
    y: number;
    w: number;
    h: number;
    cap: number;
    wc: boolean;
    warm: boolean;
    draught: boolean;
    quiet: boolean;
    path: boolean;
  }
  const tables: TableSeed[] = [];

  // Head Table (Center front near stage)
  tables.push({ id: 'tbl_head', name: 'Head Table', shape: 'head', x: 560, y: 192, w: 280, h: 58, cap: 10, wc: true, warm: true, draught: false, quiet: false, path: true });

  // Warm Hearth Zone (West): 12 Round Tables (10 seats each = 120 seats) - accessible & warm!
  for (let i = 0; i < 12; i++) {
    const col = i % 3;
    const row = Math.floor(i / 3);
    tables.push({
      id: `tbl_w_${i + 1}`,
      name: `W-${String(i + 1).padStart(2, '0')} Hearth`,
      shape: 'round',
      x: 78 + col * 124,
      y: 205 + row * 102,
      w: 84,
      h: 84,
      cap: 10,
      wc: col === 2 || row === 0, // 6 tables right next to corridor/front are wheelchair accessible
      warm: true,
      draught: false,
      quiet: row >= 2,
      path: true,
    });
  }

  // Center Heated Pavilion (around head table, above dance floor): 6 Rectangular Banquet Tables (12 seats = 72)
  for (let i = 0; i < 6; i++) {
    const col = i % 3;
    const row = Math.floor(i / 3);
    tables.push({
      id: `tbl_c_${i + 1}`,
      name: `C-${String(i + 1).padStart(2, '0')} Royal`,
      shape: 'rectangular',
      x: 525 + col * 130,
      y: 282 + row * 104,
      w: 112,
      h: 64,
      cap: 12,
      wc: col === 0,
      warm: true,
      draught: false,
      quiet: false,
      path: true,
    });
  }

  // Quiet Family Corner (South-West): 6 Round Tables (10 seats = 60)
  for (let i = 0; i < 6; i++) {
    const col = i % 3;
    const row = Math.floor(i / 3);
    tables.push({
      id: `tbl_q_${i + 1}`,
      name: `Q-${String(i + 1).padStart(2, '0')} Quiet`,
      shape: 'round',
      x: 78 + col * 124,
      y: 645 + row * 96,
      w: 80,
      h: 80,
      cap: 10,
      wc: col === 2,
      warm: true,
      draught: false,
      quiet: true,
      path: true,
    });
  }

  // East Wing (near garden door - marked draught-prone so optimizer keeps elders AWAY!)
  // 12 Round Tables (10 seats = 120)
  for (let i = 0; i < 12; i++) {
    const col = i % 3;
    const row = Math.floor(i / 3);
    tables.push({
      id: `tbl_e_${i + 1}`,
      name: `E-${String(i + 1).padStart(2, '0')} Garden`,
      shape: 'round',
      x: 985 + col * 120,
      y: 196 + row * 90,
      w: 76,
      h: 76,
      cap: 10,
      wc: false,
      warm: false,
      draught: col >= 1, // outer columns closest to garden doors are draught-prone
      quiet: false,
      path: col === 0,
    });
  }

  // Center-South Youth & Friends Tables (below dance floor): 4 Round Tables (10 seats = 40) + 1 Kids Table (8)
  for (let i = 0; i < 4; i++) {
    tables.push({
      id: `tbl_s_${i + 1}`,
      name: `S-${String(i + 1).padStart(2, '0')} Friends`,
      shape: 'round',
      x: 522 + i * 96,
      y: 730,
      w: 76,
      h: 76,
      cap: 10,
      wc: i === 0,
      warm: false,
      draught: false,
      quiet: false,
      path: true,
    });
  }
  tables.push({
    id: 'tbl_kids',
    name: 'Kids Club Table',
    shape: 'banquet',
    x: 990,
    y: 792,
    w: 210,
    h: 52,
    cap: 8,
    wc: true,
    warm: true,
    draught: false,
    quiet: false,
    path: true,
  });

  // Total seats: 10 + 120 + 72 + 60 + 120 + 40 + 8 = 430 seats for 400 guests!
  for (const t of tables) {
    insertEl.run(
      t.id,
      DEMO_WEDDING_ID,
      'table',
      t.name,
      t.shape,
      t.x,
      t.y,
      t.w,
      t.h,
      0,
      t.cap,
      t.warm ? 'warm' : t.draught ? 'draught' : t.quiet ? 'quiet' : 'general',
      t.wc ? 1 : 0,
      t.warm ? 1 : 0,
      t.draught ? 1 : 0,
      t.quiet ? 1 : 0,
      t.path ? 1 : 0,
      0,
      null
    );
  }

  // Generate EXACTLY 400 Guests across ~108 households!
  // Initial distribution: 380 confirmed, 16 pending, 4 declined = 400 total
  const insertHh = db.prepare(`
    INSERT INTO households (
      id, wedding_id, name, family_group, side, city, primary_contact_name,
      primary_contact_phone, primary_contact_email, notes, is_late_rsvp, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `);
  const insertGuest = db.prepare(`
    INSERT INTO guests (
      id, wedding_id, household_id, first_name, last_name, full_name, relationship, side,
      age_group, age, email, phone, rsvp_status, is_plus_one, dietary, allergies,
      needs_wheelchair, mobility_notes, prefers_warm, prefers_quiet, avoid_draught,
      preferred_table_type, preferred_language, special_notes, event_ids_json,
      check_in_status, checked_in_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'not_arrived', NULL, ?)
  `);
  const insertPref = db.prepare(`
    INSERT INTO guest_event_preferences (
      id, wedding_id, guest_id, household_id, event_id, attending,
      first_choice_slot_id, second_choice_slot_id, third_choice_slot_id,
      flexible_timing, arrival_window, departure_window, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertInv = db.prepare(`
    INSERT INTO invitations (
      id, wedding_id, household_id, token_hash, preview_token_hint, demo_plain_token,
      status, allow_plus_one, custom_message, expires_at, opened_at, submitted_at,
      delivery_channel, delivery_status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, 'link_only', 'not_sent', ?)
  `);

  const sides: FamilySide[] = ['bride', 'bride', 'bride', 'groom', 'groom', 'groom', 'friend', 'friend', 'colleague', 'both'];
  const familyGroupsBySide: Record<FamilySide, string[]> = {
    bride: ["Bride's Immediate Family", 'Sharma Maternal Line', 'Sharma Paternal Line', 'Jaipur Cousins'],
    groom: ["Groom's Immediate Family", 'Kapoor Delhi Branch', 'Kapoor Paternal Line', 'Mumbai Relatives'],
    both: ['Mutual Family Friends'],
    friend: ['College Squad', 'School Friends', 'Travel Crew'],
    colleague: ['Product Team', 'Design & Engineering'],
  };

  let createdGuests = 0;
  let hhIndex = 0;
  const allGuestIdsBySide: Record<string, string[]> = { bride: [], groom: [], friend: [], colleague: [], both: [] };
  const householdIds: string[] = [];
  const seniorGuestIds: string[] = [];
  const wheelchairGuestIds: string[] = [];

  // Create deterministic household sizes summing to EXACTLY 400
  const sizes: number[] = [];
  while (sizes.reduce((s, n) => s + n, 0) < 400) {
    const rem = 400 - sizes.reduce((s, n) => s + n, 0);
    if (rem <= 6) {
      sizes.push(rem);
      break;
    }
    const sz = rng() < 0.16 ? 2 : rng() < 0.42 ? 3 : rng() < 0.72 ? 4 : rng() < 0.9 ? 5 : 6;
    sizes.push(Math.min(sz, rem));
  }

  for (const sz of sizes) {
    const surname = FAMILY_SURNAMES[hhIndex % FAMILY_SURNAMES.length];
    const hhId = `hh_${String(hhIndex + 1).padStart(3, '0')}`;
    const side: FamilySide = hhIndex < 2 ? 'bride' : hhIndex < 4 ? 'groom' : sides[hhIndex % sides.length];
    const familyGroup = pick(familyGroupsBySide[side]);
    const city = pick(CITIES);
    const hhName = sz === 1 ? `${pick(FIRST_NAMES_M)} ${surname}` : `${surname} Family`;
    const primaryFirst = rng() < 0.5 ? pick(FIRST_NAMES_M) : pick(FIRST_NAMES_F);
    const primaryName = `${primaryFirst} ${surname}`;
    const phone = `+91 98000 ${String(10000 + hhIndex * 73).slice(0, 5)}`;
    const email = `${primaryFirst.toLowerCase()}.${surname.toLowerCase()}.${hhIndex + 1}@example.invalid`;

    insertHh.run(
      hhId,
      DEMO_WEDDING_ID,
      hhName,
      familyGroup,
      side,
      city,
      primaryName,
      phone,
      email,
      hhIndex < 4 ? 'VIP immediate family household.' : '',
      now
    );
    householdIds.push(hhId);

    // Household-level RSVP status: last 4 households pending (16 guests), 1 household declined (4 guests)
    const remainingAfter = 400 - createdGuests;
    const isDeclinedHh = createdGuests >= 396;
    const isPendingHh = !isDeclinedHh && createdGuests >= 380;
    const hhRsvp = isDeclinedHh ? 'declined' : isPendingHh ? 'pending' : 'confirmed';

    // Lunch preference weighted towards Slot A & B so optimizer demonstrates balancing
    const rSlot = rng();
    const lFirst = rSlot < 0.34 ? 'slot_lunch_a' : rSlot < 0.68 ? 'slot_lunch_b' : rSlot < 0.87 ? 'slot_lunch_c' : 'slot_lunch_d';
    const lSecond = lFirst === 'slot_lunch_a' ? 'slot_lunch_b' : lFirst === 'slot_lunch_b' ? 'slot_lunch_c' : lFirst === 'slot_lunch_c' ? 'slot_lunch_d' : 'slot_lunch_c';
    const lThird = ['slot_lunch_a', 'slot_lunch_b', 'slot_lunch_c', 'slot_lunch_d'].find((s) => s !== lFirst && s !== lSecond) ?? 'slot_lunch_d';

    const dSlot = rng();
    const dFirst = dSlot < 0.4 ? 'slot_din_1' : dSlot < 0.78 ? 'slot_din_2' : 'slot_din_3';
    const dSecond = dFirst === 'slot_din_1' ? 'slot_din_2' : 'slot_din_2' === dFirst ? 'slot_din_3' : 'slot_din_2';

    const expiresAt = new Date(Date.now() + 45 * 86400_000).toISOString();
    const tok = generateInviteToken();
    insertInv.run(
      `inv_${String(hhIndex + 1).padStart(3, '0')}`,
      DEMO_WEDDING_ID,
      hhId,
      tok.hash,
      tok.hint,
      tok.plain,
      hhRsvp === 'pending' ? 'created' : 'submitted',
      `We warmly invite the ${hhName} to celebrate Meera & Vikram at Rajmahal Courtyard Pavilion, Jaipur.`,
      expiresAt,
      hhRsvp === 'pending' ? null : now,
      hhRsvp === 'pending' ? null : now,
      now
    );

    for (let m = 0; m < sz; m++) {
      createdGuests++;
      const gId = `g_${String(createdGuests).padStart(3, '0')}`;
      const isFemale = (m + hhIndex) % 2 === 1;
      const firstName = m === 0 ? primaryFirst : isFemale ? pick(FIRST_NAMES_F) : pick(FIRST_NAMES_M);
      const fullName = `${firstName} ${surname}`;

      // Realistic Indian wedding demographics: ~42 seniors, ~38 children, rest adults
      let ageGroup: AgeGroup = 'adult';
      let age = 26 + Math.floor(rng() * 28);
      if (m === 0 && hhIndex % 3 === 0 && seniorGuestIds.length < 42) {
        ageGroup = 'senior';
        age = 66 + Math.floor(rng() * 19);
      } else if (m === sz - 1 && sz >= 4 && rng() < 0.6) {
        ageGroup = 'child';
        age = 5 + Math.floor(rng() * 9);
      }

      const needsWheelchair = ageGroup === 'senior' && wheelchairGuestIds.length < 14 && (hhIndex % 3 === 0);
      const prefersWarm = ageGroup === 'senior' || (rng() < 0.14);
      const prefersQuiet = ageGroup === 'senior' && rng() < 0.65;
      const avoidDraught = ageGroup === 'senior' || prefersWarm;

      if (ageGroup === 'senior') seniorGuestIds.push(gId);
      if (needsWheelchair) wheelchairGuestIds.push(gId);

      // Dietary distribution
      const dRoll = rng();
      let dietary: DietaryType = 'vegetarian';
      if (ageGroup === 'child' && dRoll < 0.45) dietary = 'kids';
      else if (dRoll < 0.56) dietary = 'vegetarian';
      else if (dRoll < 0.72) dietary = 'jain';
      else if (dRoll < 0.8) dietary = 'vegan';
      else if (dRoll < 0.88) dietary = 'eggetarian';
      else dietary = 'non_veg';

      const allergies = rng() < 0.08 ? pick(['Tree nuts', 'Peanuts', 'Gluten', 'Dairy', 'Shellfish']) : '';
      const eventIds =
        side === 'colleague'
          ? [DEMO_EVENTS.lunch, DEMO_EVENTS.reception]
          : [DEMO_EVENTS.haldi, DEMO_EVENTS.ceremony, DEMO_EVENTS.lunch, DEMO_EVENTS.reception];

      const prefTable: TableShape | 'any' =
        ageGroup === 'senior' ? 'round' : side === 'friend' && rng() < 0.3 ? 'rectangular' : 'any';

      const guestRsvp = createdGuests >= 397 ? 'declined' : createdGuests >= 381 ? 'pending' : 'confirmed';
      insertGuest.run(
        gId,
        DEMO_WEDDING_ID,
        hhId,
        firstName,
        surname,
        fullName,
        m === 0 ? 'Head of Household' : ageGroup === 'senior' ? 'Elder / Grandparent' : ageGroup === 'child' ? 'Child' : 'Family Member',
        side,
        ageGroup,
        age,
        `${firstName.toLowerCase()}.${createdGuests}@example.invalid`,
        phone,
        guestRsvp,
        m === sz - 1 && side === 'friend' && sz === 2 ? 1 : 0,
        dietary,
        allergies,
        needsWheelchair ? 1 : 0,
        needsWheelchair ? 'Requires wide accessible corridor and front-edge table space.' : '',
        prefersWarm ? 1 : 0,
        prefersQuiet ? 1 : 0,
        avoidDraught ? 1 : 0,
        prefTable,
        pick(LANGUAGES),
        allergies ? `Flag for catering review: ${allergies} allergy.` : '',
        JSON.stringify(eventIds),
        now
      );

      allGuestIdsBySide[side].push(gId);

      // Event slot preferences
      insertPref.run(
        `pref_l_${gId}`,
        DEMO_WEDDING_ID,
        gId,
        hhId,
        DEMO_EVENTS.lunch,
        1,
        lFirst,
        lSecond,
        lThird,
        rng() < 0.22 ? 1 : 0,
        '12:15–13:00',
        '14:30',
        ''
      );
      insertPref.run(
        `pref_d_${gId}`,
        DEMO_WEDDING_ID,
        gId,
        hhId,
        DEMO_EVENTS.reception,
        1,
        dFirst,
        dSecond,
        'slot_din_3',
        rng() < 0.25 ? 1 : 0,
        '18:30–19:30',
        '22:30',
        ''
      );
    }

    hhIndex++;
  }

  // 12 realistic Keep-Apart family conflict pairs (hard constraints)
  const insertConstraint = db.prepare(`
    INSERT INTO seating_constraints (id, wedding_id, type, guest_a_id, guest_b_id, target_table_id, severity, reason, active)
    VALUES (?, ?, 'keep_apart', ?, ?, NULL, 'hard', ?, 1)
  `);
  const conflictReasons = [
    'Long-standing property dispute between uncles',
    'Prefer separate tables after business split',
    'Ex-partners — requested separate seating wings',
    'Competing family elders prefer separate hosting tables',
    'Requested distance during lunch service',
    'Past wedding disagreement over music & stage',
  ];
  const brideList = allGuestIdsBySide.bride;
  const groomList = allGuestIdsBySide.groom;
  for (let i = 0; i < 12; i++) {
    const gA = i % 2 === 0 ? brideList[(i * 7 + 5) % brideList.length] : groomList[(i * 5 + 3) % groomList.length];
    const gB = i % 2 === 0 ? brideList[(i * 11 + 19) % brideList.length] : groomList[(i * 9 + 14) % groomList.length];
    if (gA && gB && gA !== gB) {
      insertConstraint.run(
        `cst_ka_${i + 1}`,
        DEMO_WEDDING_ID,
        gA,
        gB,
        conflictReasons[i % conflictReasons.length]
      );
    }
  }

  // Run the REAL deterministic Step Functions pipeline to generate Approved Baseline v1 for Royal Winter Lunch!
  const pipelineRes = executeOptimizationPipeline({
    db,
    weddingId: DEMO_WEDDING_ID,
    eventId: DEMO_EVENTS.lunch,
    triggerType: 'initial_seed',
    actorName: 'ShaadiFlow System Seed',
    seed: 20261220,
    label: 'v1 — Approved Winter Baseline (380 Confirmed)',
    autoApprove: true,
  });

  // Lock 6 VIP/elderly head-table seats so the Late RSVP demo proves locked assignments are NEVER disturbed!
  const headAssigns = pipelineRes.result.seatAssignments.slice(0, 6);
  const lockStmt = db.prepare(`UPDATE seat_assignments SET is_locked = 1 WHERE version_id = ? AND guest_id = ?`);
  for (const a of headAssigns) {
    lockStmt.run(pipelineRes.versionId, a.guestId);
  }

  // Welcome notification & audit log
  db.prepare(`
    INSERT INTO notifications (id, wedding_id, type, title, message, severity, is_read, link_path, created_at)
    VALUES (?, ?, 'system', ?, ?, 'info', 0, '/app/seating', ?)
  `).run(
    'notif_welcome_1',
    DEMO_WEDDING_ID,
    'Baseline v1 approved for Royal Winter Lunch',
    `380 confirmed guests seated with ${pipelineRes.result.summary.hardViolationsCount} hard violations and ${pipelineRes.result.summary.wheelchairAccessiblePct}% wheelchair compliance. ${headAssigns.length} VIP seats locked.`,
    now
  );

  db.prepare(`
    INSERT INTO audit_logs (id, wedding_id, actor_name, actor_role, action, entity_type, entity_id, details_json, created_at)
    VALUES (?, ?, 'ShaadiFlow System', 'organizer', 'SEED_DEMO_WEDDING', 'wedding', ?, ?, ?)
  `).run(
    'aud_seed_1',
    DEMO_WEDDING_ID,
    DEMO_WEDDING_ID,
    JSON.stringify({ totalGuests: createdGuests, households: householdIds.length, seats: 430, lockedSeats: headAssigns.length }),
    now
  );

  return { seeded: true, guestCount: createdGuests };
}
