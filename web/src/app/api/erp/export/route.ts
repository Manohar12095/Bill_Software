import { metric } from '@vercel/functions';
import { apiErrorResponse } from '@/lib/auth/api-response';
import { requireApiErpContext } from '@/lib/auth/session-context';
import { type AnalysisReportKey, runAnalysisReport } from '@/lib/services/analysis';
import {
  buildAnalysisWorkbookBuffer,
  buildVatWorkbookBuffer,
} from '@/lib/services/vat-excel';

export async function GET(request: Request) {
  const startedAt = performance.now();
  try {
    const ctx = await requireApiErpContext();
    const { searchParams } = new URL(request.url);
    const type = searchParams.get('type') ?? 'efiling_new';
    const fromDate = searchParams.get('fromDate') ?? ctx.fiscalFromDate;
    const toDate = searchParams.get('toDate') ?? ctx.fiscalToDate;

    let bytes: Uint8Array;
    let fileName: string;

    if (type === 'efiling_new' || type === 'efiling_old') {
      const mode = type === 'efiling_old' ? 'old_8col' : 'new_10col';
      bytes = await buildVatWorkbookBuffer(ctx, { fromDate, toDate, mode });
      fileName = `TN_VAT_${mode === 'new_10col' ? 'EFILING_New' : 'EFILING'}_${fromDate}_to_${toDate}.xlsx`;
    } else if (type === 'analysis') {
      const report = (searchParams.get('report') ?? 'customer_sales') as AnalysisReportKey;
      const data = await runAnalysisReport(ctx, report, { fromDate, toDate });
      bytes = await buildAnalysisWorkbookBuffer(data.title, data.headers, data.rows);
      fileName = `SparkSoft_${report}_${fromDate}.xlsx`;
    } else {
      return new Response(JSON.stringify({ error: 'Invalid export type' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    metric('sparksoft.export.generated', 1, { type, outcome: 'success' });
    metric('sparksoft.export.duration_ms', Math.round(performance.now() - startedAt));

    return new Response(Buffer.from(bytes), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    metric('sparksoft.export.generated', 1, { type: 'unknown', outcome: 'error' });
    return apiErrorResponse(err);
  }
}
