import { Capacitor } from '@capacitor/core';
import type { CustomSprayRecord } from '@/types/farm';
import { downloadFile } from '@/lib/downloadFile';
import { native } from '@/lib/native';
import { sanitizeCsvValue } from '@/utils/csv';
import { compareWorkDateDesc } from '@/utils/dates';
import { drawPageFooters, REPORT_PAGE_FORMAT } from '@/lib/complianceReports/pdfBranding';

export function customSprayRows(records: CustomSprayRecord[]) {
  return records.filter(r => !r.deleted_at).sort(compareWorkDateDesc).map(r => [
    [r.date, r.applicationTime].filter(Boolean).join(' '), r.fieldName, r.applicator,
    r.recipe ?? '', [r.windDirection, r.windSpeed == null ? '' : r.windSpeed + ' mph'].filter(Boolean).join(' '),
    r.temperature == null ? '' : r.temperature + ' °F', r.notes ?? '',
  ]);
}

export async function exportCustomSpray(records: CustomSprayRecord[], farm: string | null, season: number, format: 'pdf' | 'csv') {
  const rows = customSprayRows(records);
  if (!rows.length) throw new Error('No custom applications selected.');
  const name = 'Custom_Spray_' + season + '.' + format;
  const headers = ['Date / time', 'Field', 'Custom applicator', 'Recipe', 'Wind', 'Temp', 'Notes'];
  if (format === 'csv') {
    const csv = [headers, ...rows].map(row => row.map(sanitizeCsvValue).join(',')).join('\r\n');
    if (!await downloadFile(csv, name, 'text/csv;charset=utf-8')) throw new Error('CSV unavailable');
    return;
  }
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: 'landscape', format: REPORT_PAGE_FORMAT });
  doc.setFontSize(16).text('Custom spray applications', 14, 16);
  doc.setFontSize(10).text([farm, season + ' crop season', 'Outside applicators'].filter(Boolean).join('  /  '), 14, 23, { maxWidth: 245 });
  autoTable(doc, {
    head: [headers], body: rows, startY: 32, margin: { bottom: 23 },
    styles: { fontSize: 9, cellPadding: 2, overflow: 'linebreak' },
    headStyles: { fillColor: [25, 86, 63] },
  });
  drawPageFooters(doc, 'Custom spray applications');
  if (Capacitor.isNativePlatform()) await native.sharePdf(name, doc);
  else doc.save(name);
}
