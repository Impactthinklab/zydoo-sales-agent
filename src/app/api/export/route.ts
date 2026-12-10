import ExcelJS from 'exceljs';
import { requireAdmin } from '@/lib/auth';
import { db } from '@/lib/supabase';
import { audit } from '@/lib/ops';

export const dynamic = 'force-dynamic';

export async function GET() {
  const actor = await requireAdmin();
  const { data: prospects } = await db().from('prospects').select('*').order('created_at');
  const { data: emails } = await db()
    .from('emails')
    .select('created_at, sent_at, received_at, direction, kind, step, status, classification, subject, ai_summary, prospect:prospects(email)')
    .order('created_at');

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Zydoo Sales Agent';

  const ps = wb.addWorksheet('Prospects');
  ps.columns = [
    { header: 'Email', key: 'email', width: 32 },
    { header: 'First name', key: 'first_name', width: 14 },
    { header: 'Last name', key: 'last_name', width: 14 },
    { header: 'Company', key: 'company', width: 24 },
    { header: 'Title', key: 'title', width: 22 },
    { header: 'Country', key: 'country', width: 12 },
    { header: 'Segment', key: 'segment', width: 12 },
    { header: 'Consent', key: 'consent', width: 10 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Emails sent', key: 'sequence_step', width: 11 },
    { header: 'Last contacted', key: 'last_contacted_at', width: 20 },
    { header: 'Last reply', key: 'last_reply_at', width: 20 },
    { header: 'Revenue', key: 'revenue', width: 10 },
    { header: 'Source', key: 'source', width: 16 },
    { header: 'Notes', key: 'notes', width: 30 },
  ];
  (prospects || []).forEach((p) =>
    ps.addRow({ ...p, last_contacted_at: p.last_contacted_at ? new Date(p.last_contacted_at) : null, last_reply_at: p.last_reply_at ? new Date(p.last_reply_at) : null, revenue: Number(p.revenue) }),
  );

  const es = wb.addWorksheet('Emails');
  es.columns = [
    { header: 'Prospect', key: 'prospect', width: 32 },
    { header: 'Direction', key: 'direction', width: 10 },
    { header: 'Type', key: 'kind', width: 10 },
    { header: 'Step', key: 'step', width: 6 },
    { header: 'Status', key: 'status', width: 16 },
    { header: 'Classification', key: 'classification', width: 16 },
    { header: 'Subject', key: 'subject', width: 40 },
    { header: 'AI summary', key: 'ai_summary', width: 50 },
    { header: 'Date', key: 'date', width: 20 },
  ];
  (emails || []).forEach((e: any) =>
    es.addRow({ ...e, prospect: e.prospect?.email, date: new Date(e.sent_at || e.received_at || e.created_at) }),
  );

  for (const ws of [ps, es]) {
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2A44' } };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columnCount } };
  }

  await audit(actor, 'exported_excel');
  const buf = await wb.xlsx.writeBuffer();
  const date = new Date().toISOString().slice(0, 10);
  return new Response(buf as ArrayBuffer, {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="zydoo-prospects-${date}.xlsx"`,
    },
  });
}
