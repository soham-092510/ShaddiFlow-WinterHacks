import { csvEscape } from '../services/awsAdapters.js';

export async function handler(input: { headers: string[]; rows: Array<Array<unknown>> }) {
  const lines = [
    input.headers.map(csvEscape).join(','),
    ...input.rows.map((r) => r.map(csvEscape).join(',')),
  ];
  return { statusCode: 200, contentType: 'text/csv', body: lines.join('\n') };
}
