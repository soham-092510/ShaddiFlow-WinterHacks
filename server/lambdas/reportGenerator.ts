import crypto from 'node:crypto';
import { csvEscape } from '../services/awsAdapters.js';
import { getStore } from '../storage/storeFactory.js';
import type { ShaadiFlowStore } from '../storage/types.js';
import { getCorsHeaders, jsonResponse, parseEventBody, type ApiGatewayHttpEvent } from './_http.js';

export interface ReportGeneratorEvent extends ApiGatewayHttpEvent {
  weddingId?: string;
  reportType?: string;
  headersList?: string[];
  headers?: Record<string, string | undefined>;
  rows?: Array<Array<unknown>>;
  uploadToS3?: boolean;
}

export async function handler(event: ReportGeneratorEvent, storeOverride?: ShaadiFlowStore) {
  const origin = event?.headers?.origin || event?.headers?.Origin;
  const body = parseEventBody<ReportGeneratorEvent>(event);
  const weddingId = body.weddingId ?? event?.pathParameters?.weddingId;
  const reportType = body.reportType ?? event?.pathParameters?.type ?? 'guests';

  let csvHeaders: string[] = [];
  let csvRows: Array<Array<unknown>> = [];

  if (Array.isArray(body.rows) && Array.isArray(body.headersList)) {
    csvHeaders = body.headersList;
    csvRows = body.rows;
  } else if (weddingId) {
    const store = await getStore(storeOverride);
    const [guests, households] = await Promise.all([
      store.listGuests(weddingId),
      store.listHouseholds(weddingId),
    ]);
    const hhMap = new Map(households.map((h) => [h.id, h.name]));
    csvHeaders = ['Guest Name', 'Household', 'Side', 'Age Group', 'RSVP Status', 'Dietary', 'Allergies', 'Wheelchair', 'Warm Zone'];
    const filtered =
      reportType === 'accessibility'
        ? guests.filter((g) => g.needsWheelchair || g.ageGroup === 'senior' || g.prefersWarm)
        : reportType === 'dietary'
          ? guests.filter((g) => g.rsvpStatus === 'confirmed' || g.rsvpStatus === 'late_confirmed')
          : guests;

    csvRows = filtered.map((g) => [
      g.fullName,
      hhMap.get(g.householdId) ?? '',
      g.side,
      g.ageGroup,
      g.rsvpStatus,
      g.dietary,
      g.allergies,
      g.needsWheelchair ? 'Yes' : 'No',
      g.prefersWarm ? 'Yes' : 'No',
    ]);

    await store.saveExportRecord({
      id: `exp_${crypto.randomUUID().slice(0, 8)}`,
      weddingId,
      reportType,
      format: 'csv',
      fileName: `shaadiflow-${reportType}-${new Date().toISOString().slice(0, 10)}.csv`,
      rowCount: csvRows.length,
      generatedBy: 'reportGenerator.handler',
      storageMode: process.env.EXPORTS_BUCKET && process.env.AWS_LAMBDA_FUNCTION_NAME ? 's3' : 'local_stream',
      createdAt: new Date().toISOString(),
    });
  } else {
    return jsonResponse(400, { error: 'Provide weddingId or inline headersList + rows.' }, origin);
  }

  const csv = [csvHeaders.map(csvEscape).join(','), ...csvRows.map((r) => r.map(csvEscape).join(','))].join('\n');
  const bucket = process.env.EXPORTS_BUCKET;

  if (body.uploadToS3 && bucket && process.env.AWS_LAMBDA_FUNCTION_NAME) {
    const key = `exports/${weddingId || 'ad-hoc'}/shaadiflow-${reportType}-${Date.now()}.csv`;
    const sdkName = '@aws-sdk/client-s3';
    const { S3Client, PutObjectCommand } = await import(/* @vite-ignore */ sdkName);
    const s3 = new S3Client({ region: process.env.AWS_REGION || 'ap-south-1' });
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: csv,
        ContentType: 'text/csv; charset=utf-8',
        ServerSideEncryption: 'AES256',
      })
    );
    return jsonResponse(200, { storage: 's3', bucket, key, rowCount: csvRows.length }, origin);
  }

  return {
    statusCode: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="shaadiflow-${reportType}.csv"`,
      ...getCorsHeaders(origin),
    },
    body: csv,
  };
}
