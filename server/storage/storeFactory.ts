import { createAwsDynamoClient, DynamoDbStore } from './dynamodbAdapter.js';
import type { ShaadiFlowStore } from './types.js';

let cachedStore: ShaadiFlowStore | null = null;

/**
 * Resolves the active persistence adapter cleanly:
 * - In AWS Lambda / cloud mode (`STORAGE_MODE=dynamodb` or `DYNAMODB_TABLE` set),
 *   uses the production single-table Amazon DynamoDB adapter (`aws/template.yaml`).
 * - In local development (`STORAGE_MODE` unset or `sqlite`), dynamically loads
 *   Node.js 22 `node:sqlite` (`SqliteStore`) so cloud Lambda bundles stay free
 *   of SQLite dependencies.
 */
export async function getStore(override?: ShaadiFlowStore): Promise<ShaadiFlowStore> {
  if (override) return override;
  if (cachedStore) return cachedStore;

  const storageMode = (process.env.STORAGE_MODE || '').toLowerCase();
  const tableName = process.env.DYNAMODB_TABLE || process.env.AWS_DYNAMODB_TABLE;

  if (storageMode === 'dynamodb' || (tableName && process.env.AWS_LAMBDA_FUNCTION_NAME)) {
    if (!tableName) {
      throw new Error('DYNAMODB_TABLE environment variable is required when STORAGE_MODE=dynamodb.');
    }
    const client = await createAwsDynamoClient(tableName, process.env.AWS_REGION);
    cachedStore = new DynamoDbStore(client);
    return cachedStore;
  }

  // Lazy load SQLite only in local Node environments
  const { getDb } = await import('../db/database.js');
  const { SqliteStore } = await import('./sqliteAdapter.js');
  cachedStore = new SqliteStore(getDb());
  return cachedStore;
}

export function resetCachedStoreForTests(): void {
  cachedStore = null;
}
