import { createAwsDynamoClient, DynamoDbStore } from '../server/storage/dynamodbAdapter.js';
import { seedStoreFromDemo } from '../server/storage/dynamoSeed.js';

const tableName = process.env.DYNAMODB_TABLE || process.env.AWS_DYNAMODB_TABLE;
if (!tableName) {
  console.error('Error: set DYNAMODB_TABLE before running scripts/seed-dynamodb.ts');
  process.exit(1);
}

const force = process.argv.includes('--force');
const client = await createAwsDynamoClient(tableName, process.env.AWS_REGION);
const store = new DynamoDbStore(client);
const res = await seedStoreFromDemo(store, { force });
console.log(
  res.seeded
    ? `Seeded DynamoDB table "${tableName}": ${res.guestCount} guests, ${res.households} households, ${res.tables} tables.`
    : `DynamoDB table "${tableName}" already seeded (${res.guestCount} guests). Pass --force to re-seed.`
);
