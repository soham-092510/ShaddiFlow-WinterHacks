import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export interface DbContext {
  db: DatabaseSync;
  dbPath: string;
}

let singleton: DbContext | null = null;

export function getDbPath(): string {
  const configured = process.env.DATABASE_PATH;
  if (configured) return path.resolve(configured);
  return path.resolve(process.cwd(), 'data', 'shaadiflow.db');
}

export function initDatabase(customPath?: string): DbContext {
  if (!customPath && singleton) return singleton;

  const dbPath = customPath === ':memory:' ? ':memory:' : customPath ? path.resolve(customPath) : getDbPath();
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('organizer', 'coordinator')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS weddings (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      couple_names TEXT NOT NULL,
      date TEXT NOT NULL,
      venue_name TEXT NOT NULL,
      venue_city TEXT NOT NULL,
      dress_code TEXT NOT NULL DEFAULT 'Winter Festive / Formal',
      owner_id TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      settings_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS wedding_members (
      wedding_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('organizer', 'coordinator')),
      permissions_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      PRIMARY KEY (wedding_id, user_id),
      FOREIGN KEY (wedding_id) REFERENCES weddings(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS households (
      id TEXT PRIMARY KEY,
      wedding_id TEXT NOT NULL,
      name TEXT NOT NULL,
      family_group TEXT NOT NULL,
      side TEXT NOT NULL,
      city TEXT NOT NULL,
      primary_contact_name TEXT NOT NULL,
      primary_contact_phone TEXT NOT NULL,
      primary_contact_email TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      is_late_rsvp INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (wedding_id) REFERENCES weddings(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS guests (
      id TEXT PRIMARY KEY,
      wedding_id TEXT NOT NULL,
      household_id TEXT NOT NULL,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      full_name TEXT NOT NULL,
      relationship TEXT NOT NULL,
      side TEXT NOT NULL,
      age_group TEXT NOT NULL,
      age INTEGER NOT NULL DEFAULT 30,
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      rsvp_status TEXT NOT NULL DEFAULT 'pending',
      is_plus_one INTEGER NOT NULL DEFAULT 0,
      dietary TEXT NOT NULL DEFAULT 'vegetarian',
      allergies TEXT NOT NULL DEFAULT '',
      needs_wheelchair INTEGER NOT NULL DEFAULT 0,
      mobility_notes TEXT NOT NULL DEFAULT '',
      prefers_warm INTEGER NOT NULL DEFAULT 0,
      prefers_quiet INTEGER NOT NULL DEFAULT 0,
      avoid_draught INTEGER NOT NULL DEFAULT 0,
      preferred_table_type TEXT NOT NULL DEFAULT 'any',
      preferred_language TEXT NOT NULL DEFAULT 'English',
      special_notes TEXT NOT NULL DEFAULT '',
      event_ids_json TEXT NOT NULL DEFAULT '[]',
      check_in_status TEXT NOT NULL DEFAULT 'not_arrived',
      checked_in_at TEXT,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (wedding_id) REFERENCES weddings(id) ON DELETE CASCADE,
      FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_guests_wedding ON guests(wedding_id);
    CREATE INDEX IF NOT EXISTS idx_guests_household ON guests(household_id);
    CREATE INDEX IF NOT EXISTS idx_guests_rsvp ON guests(wedding_id, rsvp_status);

    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      wedding_id TEXT NOT NULL,
      name TEXT NOT NULL,
      slug TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      venue_area TEXT NOT NULL,
      has_slots INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (wedding_id) REFERENCES weddings(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS event_slots (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL,
      wedding_id TEXT NOT NULL,
      label TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      capacity INTEGER NOT NULL,
      is_locked INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
      FOREIGN KEY (wedding_id) REFERENCES weddings(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS guest_event_preferences (
      id TEXT PRIMARY KEY,
      wedding_id TEXT NOT NULL,
      guest_id TEXT NOT NULL,
      household_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      attending INTEGER NOT NULL DEFAULT 1,
      first_choice_slot_id TEXT,
      second_choice_slot_id TEXT,
      third_choice_slot_id TEXT,
      flexible_timing INTEGER NOT NULL DEFAULT 0,
      arrival_window TEXT NOT NULL DEFAULT '',
      departure_window TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      UNIQUE(guest_id, event_id),
      FOREIGN KEY (guest_id) REFERENCES guests(id) ON DELETE CASCADE,
      FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS invitations (
      id TEXT PRIMARY KEY,
      wedding_id TEXT NOT NULL,
      household_id TEXT NOT NULL,
      token_hash TEXT UNIQUE NOT NULL,
      preview_token_hint TEXT NOT NULL,
      demo_plain_token TEXT,
      status TEXT NOT NULL DEFAULT 'created' CHECK(status IN ('draft','created','sent','opened','submitted','revoked')),
      allow_plus_one INTEGER NOT NULL DEFAULT 1,
      custom_message TEXT NOT NULL DEFAULT '',
      expires_at TEXT NOT NULL,
      opened_at TEXT,
      submitted_at TEXT,
      delivery_channel TEXT NOT NULL DEFAULT 'link_only',
      delivery_status TEXT NOT NULL DEFAULT 'not_sent',
      created_at TEXT NOT NULL,
      FOREIGN KEY (wedding_id) REFERENCES weddings(id) ON DELETE CASCADE,
      FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_invitations_token_hash ON invitations(token_hash);

    CREATE TABLE IF NOT EXISTS rsvp_submissions (
      id TEXT PRIMARY KEY,
      wedding_id TEXT NOT NULL,
      household_id TEXT NOT NULL,
      invitation_id TEXT,
      is_late INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL,
      submitted_at TEXT NOT NULL,
      FOREIGN KEY (wedding_id) REFERENCES weddings(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS venue_elements (
      id TEXT PRIMARY KEY,
      wedding_id TEXT NOT NULL,
      event_id TEXT,
      kind TEXT NOT NULL CHECK(kind IN ('table','zone','landmark')),
      name TEXT NOT NULL,
      shape TEXT NOT NULL,
      x REAL NOT NULL,
      y REAL NOT NULL,
      width REAL NOT NULL,
      height REAL NOT NULL,
      rotation REAL NOT NULL DEFAULT 0,
      capacity INTEGER NOT NULL DEFAULT 0,
      zone_type TEXT NOT NULL DEFAULT 'general',
      is_wheelchair_accessible INTEGER NOT NULL DEFAULT 0,
      is_warm_zone INTEGER NOT NULL DEFAULT 0,
      is_draught_zone INTEGER NOT NULL DEFAULT 0,
      is_quiet_zone INTEGER NOT NULL DEFAULT 0,
      has_accessible_path INTEGER NOT NULL DEFAULT 1,
      is_locked INTEGER NOT NULL DEFAULT 0,
      color_tag TEXT,
      FOREIGN KEY (wedding_id) REFERENCES weddings(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS seating_constraints (
      id TEXT PRIMARY KEY,
      wedding_id TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('keep_apart','keep_together','must_table','avoid_zone')),
      guest_a_id TEXT NOT NULL,
      guest_b_id TEXT,
      target_table_id TEXT,
      severity TEXT NOT NULL DEFAULT 'hard' CHECK(severity IN ('hard','soft')),
      reason TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (wedding_id) REFERENCES weddings(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS plan_versions (
      id TEXT PRIMARY KEY,
      wedding_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      version_number INTEGER NOT NULL,
      label TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('draft','approved','archived')),
      trigger_type TEXT NOT NULL,
      summary_json TEXT NOT NULL,
      feasibility_json TEXT NOT NULL DEFAULT '[]',
      violations_json TEXT NOT NULL DEFAULT '[]',
      table_explanations_json TEXT NOT NULL DEFAULT '[]',
      diff_json TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      approved_at TEXT,
      FOREIGN KEY (wedding_id) REFERENCES weddings(id) ON DELETE CASCADE,
      FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS seat_assignments (
      version_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      guest_id TEXT NOT NULL,
      household_id TEXT NOT NULL,
      table_id TEXT NOT NULL,
      seat_index INTEGER NOT NULL,
      is_locked INTEGER NOT NULL DEFAULT 0,
      changed_from_previous INTEGER NOT NULL DEFAULT 0,
      reasons_json TEXT NOT NULL DEFAULT '[]',
      score_contribution REAL NOT NULL DEFAULT 0,
      PRIMARY KEY (version_id, guest_id),
      FOREIGN KEY (version_id) REFERENCES plan_versions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS slot_assignments (
      version_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      guest_id TEXT NOT NULL,
      household_id TEXT NOT NULL,
      slot_id TEXT NOT NULL,
      rank_received INTEGER NOT NULL DEFAULT 1,
      is_locked INTEGER NOT NULL DEFAULT 0,
      changed_from_previous INTEGER NOT NULL DEFAULT 0,
      explanation TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (version_id, event_id, guest_id),
      FOREIGN KEY (version_id) REFERENCES plan_versions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS optimization_runs (
      id TEXT PRIMARY KEY,
      wedding_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      version_id TEXT,
      state_machine_arn TEXT NOT NULL,
      execution_mode TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('running','succeeded','failed')),
      trigger_type TEXT NOT NULL,
      seed INTEGER NOT NULL,
      steps_json TEXT NOT NULL DEFAULT '[]',
      error_message TEXT,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      FOREIGN KEY (wedding_id) REFERENCES weddings(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      wedding_id TEXT NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'info',
      is_read INTEGER NOT NULL DEFAULT 0,
      link_path TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (wedding_id) REFERENCES weddings(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      wedding_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      FOREIGN KEY (wedding_id) REFERENCES weddings(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS export_records (
      id TEXT PRIMARY KEY,
      wedding_id TEXT NOT NULL,
      report_type TEXT NOT NULL,
      format TEXT NOT NULL,
      file_name TEXT NOT NULL,
      row_count INTEGER NOT NULL DEFAULT 0,
      generated_by TEXT NOT NULL,
      storage_mode TEXT NOT NULL DEFAULT 'local_stream',
      created_at TEXT NOT NULL,
      FOREIGN KEY (wedding_id) REFERENCES weddings(id) ON DELETE CASCADE
    );
  `);

  const ctx: DbContext = { db, dbPath };
  if (!customPath) singleton = ctx;
  return ctx;
}

export function getDb(): DatabaseSync {
  return initDatabase().db;
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function resetDatabaseTables(db: DatabaseSync): void {
  const tables = [
    'export_records',
    'audit_logs',
    'notifications',
    'optimization_runs',
    'slot_assignments',
    'seat_assignments',
    'plan_versions',
    'seating_constraints',
    'venue_elements',
    'rsvp_submissions',
    'invitations',
    'guest_event_preferences',
    'event_slots',
    'events',
    'guests',
    'households',
    'wedding_members',
    'weddings',
    'users',
  ];
  db.exec('PRAGMA foreign_keys = OFF;');
  for (const t of tables) {
    db.exec(`DELETE FROM ${t};`);
  }
  db.exec('PRAGMA foreign_keys = ON;');
}
