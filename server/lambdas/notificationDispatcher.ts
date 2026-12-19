import { dispatchNotification } from '../services/awsAdapters.js';
import { jsonResponse, parseEventBody, publishEventBridgeEvent, type ApiGatewayHttpEvent } from './_http.js';

export interface NotificationEvent extends ApiGatewayHttpEvent {
  recipientEmail?: string;
  subject?: string;
  bodyText?: string;
  channel?: 'email' | 'whatsapp' | 'link_only';
  weddingId?: string;
}

export async function handler(event: NotificationEvent) {
  const origin = event?.headers?.origin || event?.headers?.Origin;
  const input = parseEventBody<NotificationEvent>(event);
  const subject = input.subject || 'ShaadiFlow update';
  const body = input.bodyText || 'A wedding plan update is ready for organizer review.';

  const dispatch = dispatchNotification({
    recipientEmail: input.recipientEmail,
    subject,
    body,
    channel: input.channel ?? 'link_only',
  });

  // Real SES send only when running on AWS Lambda with verified AWS_SES_FROM_EMAIL
  if (
    input.channel === 'email' &&
    input.recipientEmail &&
    process.env.AWS_SES_FROM_EMAIL &&
    process.env.AWS_LAMBDA_FUNCTION_NAME
  ) {
    const sdkName = '@aws-sdk/client-ses';
    const { SESClient, SendEmailCommand } = await import(/* @vite-ignore */ sdkName);
    const ses = new SESClient({ region: process.env.AWS_REGION || 'ap-south-1' });
    await ses.send(
      new SendEmailCommand({
        Source: process.env.AWS_SES_FROM_EMAIL,
        Destination: { ToAddresses: [input.recipientEmail] },
        Message: {
          Subject: { Data: subject },
          Body: { Text: { Data: body } },
        },
      })
    );
    return jsonResponse(
      200,
      { channel: 'email_ses', delivered: true, status: 'sent', providerNote: 'Dispatched via Amazon SES.' },
      origin
    );
  }

  const bus = await publishEventBridgeEvent('notification.queued', {
    weddingId: input.weddingId || null,
    subject,
    channel: dispatch.channel,
    status: dispatch.status,
  });

  return jsonResponse(200, { ...dispatch, eventBridgeMode: bus.mode }, origin);
}
