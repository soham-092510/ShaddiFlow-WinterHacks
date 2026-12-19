export interface AwsRuntimeStatus {
  mode: 'local_adapter' | 'aws_connected';
  region: string;
  services: Array<{
    name: string;
    role: string;
    status: 'simulated_locally' | 'configured' | 'ready_iac';
    detail: string;
  }>;
}

export function getAwsRuntimeStatus(): AwsRuntimeStatus {
  const hasAwsStepFn = Boolean(process.env.AWS_STEP_FUNCTIONS_ARN);
  const hasSes = Boolean(process.env.AWS_SES_FROM_EMAIL);
  const hasCognito = Boolean(process.env.AWS_COGNITO_USER_POOL_ID);
  const hasS3 = Boolean(process.env.AWS_S3_EXPORTS_BUCKET);
  const mode = hasAwsStepFn ? 'aws_connected' : 'local_adapter';

  return {
    mode,
    region: process.env.AWS_REGION || 'ap-south-1',
    services: [
      {
        name: 'AWS Amplify',
        role: 'Frontend hosting & CI/CD',
        status: 'ready_iac',
        detail: 'Configured via amplify.yml with security headers and Vite production build.',
      },
      {
        name: 'AWS Step Functions',
        role: 'Optimization pipeline orchestration',
        status: hasAwsStepFn ? 'configured' : 'simulated_locally',
        detail: hasAwsStepFn
          ? `Connected to ${process.env.AWS_STEP_FUNCTIONS_ARN}`
          : 'Executing real ASL state machine (aws/state-machine/shaadiflow-optimizer.asl.json) via local runner.',
      },
      {
        name: 'AWS Lambda',
        role: '8 modular serverless functions',
        status: 'simulated_locally',
        detail: 'Handlers in server/lambdas/ run identically locally and under AWS SAM Node.js 22 runtime.',
      },
      {
        name: 'Amazon DynamoDB',
        role: 'Single-table cloud persistence',
        status: 'ready_iac',
        detail: 'SAM template defines PAY_PER_REQUEST table with GSI1; local runtime uses relational SQLite.',
      },
      {
        name: 'Amazon S3',
        role: 'Reports & floor-plan exports',
        status: hasS3 ? 'configured' : 'simulated_locally',
        detail: 'Private encrypted bucket with 30-day lifecycle in SAM; local exports stream directly.',
      },
      {
        name: 'Amazon EventBridge',
        role: 'Async RSVP & approval events',
        status: 'simulated_locally',
        detail: 'Logs rsvp.submitted and plan.approval_required events locally into notifications & audit_logs.',
      },
      {
        name: 'Amazon SES',
        role: 'Email invitation delivery',
        status: hasSes ? 'configured' : 'simulated_locally',
        detail: hasSes
          ? `Configured sender: ${process.env.AWS_SES_FROM_EMAIL}`
          : 'No SES credentials set; invitations use secure share links & QR codes (never falsely marked sent).',
      },
      {
        name: 'Amazon Cognito',
        role: 'Organizer & coordinator auth',
        status: hasCognito ? 'configured' : 'ready_iac',
        detail: 'User Pool defined in aws/template.yaml; local runtime uses scrypt + HMAC session tokens.',
      },
    ],
  };
}

export interface NotificationDispatchResult {
  channel: string;
  delivered: boolean;
  status: 'sent' | 'queued_local';
  providerNote: string;
}

export function dispatchNotification(params: {
  recipientEmail?: string;
  subject: string;
  body: string;
  channel?: 'email' | 'whatsapp' | 'link_only';
}): NotificationDispatchResult {
  const hasSes = Boolean(process.env.AWS_SES_FROM_EMAIL);
  if (params.channel === 'email' && hasSes && params.recipientEmail) {
    // Placeholder adapter: real @aws-sdk/client-ses call activates when deployed with IAM credentials
    return {
      channel: 'email_ses',
      delivered: false,
      status: 'queued_local',
      providerNote: 'SES sender env configured; live SDK dispatch requires IAM execution role.',
    };
  }
  return {
    channel: params.channel ?? 'link_only',
    delivered: false,
    status: 'queued_local',
    providerNote: 'Local adapter active: no external messaging credentials configured. Share the secure invitation link or QR code directly.',
  };
}

/**
 * Neutralize CSV formula injection (Excel/Sheets =, +, -, @ prefixes)
 */
export function csvEscape(value: unknown): string {
  const raw = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
