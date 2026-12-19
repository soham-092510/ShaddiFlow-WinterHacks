import { dispatchNotification } from '../services/awsAdapters.js';

export async function handler(input: {
  recipientEmail?: string;
  subject: string;
  body: string;
  channel?: 'email' | 'whatsapp' | 'link_only';
}) {
  const result = dispatchNotification(input);
  return { statusCode: 200, body: JSON.stringify(result) };
}
