import { initDatabase } from './database.js';
import { seedDemoDatabase } from './seed.js';

const { db, dbPath } = initDatabase();
const force = process.argv.includes('--reset');
const res = seedDemoDatabase(db, force);
console.log(
  res.seeded
    ? `Seeded ${res.guestCount} guests into ${dbPath}`
    : `Database already seeded (${res.guestCount} guests). Pass --reset to reseed.`
);
