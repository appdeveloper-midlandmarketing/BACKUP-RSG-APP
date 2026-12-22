import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import { MonthlyReportExportData } from './client-portal.excel';
import {
  ClientApprovedIncidentItem,
  DailyReportResponse,
  MonthlyReportResponse,
  ReportSummary,
  WeeklyReportResponse,
} from './types';

const FOOTER_TEXT = 'Region Security Guarding • Operational report, not an invoice';

function resolveRsgLogoPath(): string | null {
  const candidates = [
    path.resolve(__dirname, '../../../../client-portal/public/RSG logo.png'),
    path.resolve(__dirname, '../../../../rsg-app-frontend-web/public/RSG logo.png'),
    path.resolve(__dirname, '../../../../rsg-app-frontend-mobile/assets/rsg-logo.png'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function drawFooter(doc: PDFKit.PDFDocument): void {
  const prevY = doc.y;
  doc
    .font('Helvetica')
    .fontSize(8)
    .fillColor('#777777')
    .text(FOOTER_TEXT, 40, 782, { align: 'center', width: 515, lineBreak: false });
  doc.y = prevY;
}

function drawHeaderBanner(
  doc: PDFKit.PDFDocument,
  options: {
    title: string;
    clientName: string;
    clientCode: string;
    branchName: string;
    periodLabel: string;
    generatedAt: string;
    isPartial: boolean;
  }
): number {
  const logoPath = resolveRsgLogoPath();
  doc.rect(40, 35, 515, 68).fill('#333333');
  doc.rect(40, 101, 515, 3).fill('#eb0505');

  let titleX = 52;
  if (logoPath && typeof (doc as any).image === 'function') {
    try {
      doc.image(logoPath, 50, 46, { fit: [38, 38] });
      titleX = 96;
    } catch {
      // Fallback if mock PDFDocument or unreadable image
    }
  }

  doc
    .fillColor('#ffffff')
    .font('Helvetica-Bold')
    .fontSize(15)
    .text('REGION SECURITY GUARDING', titleX, 46, { characterSpacing: 0.6 });
  doc
    .font('Helvetica')
    .fontSize(9.5)
    .fillColor('#bdbdbd')
    .text(options.title, titleX, 66);

  doc
    .font('Helvetica-Bold')
    .fontSize(9)
    .fillColor('#ffffff')
    .text(options.periodLabel, 360, 48, { align: 'right', width: 185 });
  if (options.isPartial) {
    doc
      .font('Helvetica-Bold')
      .fontSize(8)
      .fillColor('#eb0505')
      .text('PARTIAL PERIOD (IN PROGRESS)', 360, 62, { align: 'right', width: 185 });
  }

  let y = 114;
  doc.rect(40, y, 515, 48).fillAndStroke('#f8f9fa', '#dee2e6');
  doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#555555').text('Client:', 50, y + 8);
  doc.font('Helvetica').fillColor('#111111').text(`${options.clientName} (${options.clientCode})`, 105, y + 8, { width: 220 });

  doc.font('Helvetica-Bold').fillColor('#555555').text('Branch:', 50, y + 24);
  doc.font('Helvetica').fillColor('#111111').text(options.branchName, 105, y + 24, { width: 220 });

  doc.font('Helvetica-Bold').fillColor('#555555').text('Generated at:', 335, y + 8);
  doc
    .font('Helvetica')
    .fillColor('#111111')
    .text(`${options.generatedAt.replace('T', ' ').slice(0, 19)} UTC`, 405, y + 8, { width: 145 });

  doc.font('Helvetica-Bold').fillColor('#555555').text('Report Scope:', 335, y + 24);
  doc
    .font('Helvetica')
    .fillColor('#111111')
    .text(options.isPartial ? 'Partial (period in progress)' : 'Completed period', 405, y + 24, { width: 145 });

  return y + 60;
}

function drawSummaryCards(doc: PDFKit.PDFDocument, startY: number, summary: ReportSummary): number {
  const cards = [
    { label: 'Shifts Planned', value: String(summary.shifts_planned), accent: '#333333' },
    { label: 'Shifts Delivered', value: String(summary.shifts_delivered), accent: '#333333' },
    { label: 'Hours on Site', value: `${summary.hours_on_site.toFixed(2)}`, accent: '#eb0505' },
    { label: 'Guards on Duty', value: String(summary.guards_on_duty), accent: '#333333' },
    { label: 'Late', value: String(summary.late_count), accent: '#eb0505' },
    { label: 'Absent', value: String(summary.absent_count), accent: '#eb0505' },
    { label: 'Log Entries', value: String(summary.log_entries), accent: '#333333' },
    { label: 'Incidents', value: String(summary.incidents), accent: '#333333' },
  ];

  const cardW = 123;
  const cardH = 42;
  const gapX = 7.6;
  const gapY = 8;

  cards.forEach((c, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const x = 40 + col * (cardW + gapX);
    const y = startY + row * (cardH + gapY);
    doc.rect(x, y, cardW, cardH).fillAndStroke('#f8f9fa', '#e2e8f0');
    doc.rect(x, y, cardW, 2.5).fill(c.accent);
    doc.font('Helvetica').fontSize(7.5).fillColor('#666666').text(c.label, x + 7, y + 7, { width: cardW - 14 });
    doc.font('Helvetica-Bold').fontSize(13).fillColor('#111111').text(c.value, x + 7, y + 20, { width: cardW - 14 });
  });

  return startY + 2 * (cardH + gapY) + 8;
}

function drawSectionHeading(doc: PDFKit.PDFDocument, y: number, title: string): number {
  doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#222222').text(title, 40, y);
  doc.strokeColor('#cccccc').lineWidth(0.8).moveTo(40, y + 14).lineTo(555, y + 14).stroke();
  return y + 20;
}

function ensureSpace(doc: PDFKit.PDFDocument, curY: number, needed: number): number {
  if (curY + needed <= 765) return curY;
  drawFooter(doc);
  doc.addPage();
  return 40;
}

// ──────────────────────────────────────────────────────────────────────────────
// LEGACY MONTHLY PDF GENERATOR (patrol content removed per requirement 6)
// ──────────────────────────────────────────────────────────────────────────────

/**
 * Generates an executive Monthly Security & Operations PDF Report for the client.
 */
export async function generateClientMonthlyReportPdf(data: MonthlyReportExportData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 40,
        info: {
          Title: `Monthly Security Operations Report - ${data.clientName} - ${data.month}`,
          Author: 'Region Security Guarding',
          Subject: `Executive Client Report ${data.month}`,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err) => reject(err));

      // Header Banner
      doc.rect(40, 40, 515, 60).fill('#333333');
      doc.rect(40, 98, 515, 3).fill('#eb0505');

      const logoPath = resolveRsgLogoPath();
      let titleX = 55;
      if (logoPath && typeof (doc as any).image === 'function') {
        try {
          doc.image(logoPath, 50, 49, { fit: [36, 36] });
          titleX = 95;
        } catch {
          // ignore for mocked PDFDocument
        }
      }

      doc.fillColor('#ffffff').fontSize(16).text('REGION SECURITY GUARDING', titleX, 52, { characterSpacing: 1 });
      doc.fontSize(11).fillColor('#bdbdbd').text('Client Operations & Service Delivery Report', titleX, 72);
      doc.fontSize(9).fillColor('#eb0505').text(`PERIOD: ${data.month}`, 420, 72, { align: 'right' });

      doc.moveDown(4);

      // Client Overview
      doc.fillColor('#333333').fontSize(12).text('Client Information', 40, 120);
      doc.strokeColor('#cccccc').lineWidth(1).moveTo(40, 135).lineTo(555, 135).stroke();

      doc.fontSize(10).fillColor('#555555')
        .text('Client Name: ', 40, 145, { continued: true })
        .fillColor('#111111').text(data.clientName);

      doc.fillColor('#555555')
        .text('Client Code: ', 40, 160, { continued: true })
        .fillColor('#111111').text(data.clientCode);

      doc.fillColor('#555555')
        .text('Generated Date: ', 40, 175, { continued: true })
        .fillColor('#111111').text(`${new Date().toISOString().replace('T', ' ').substring(0, 19)} UTC`);

      doc.fontSize(9).fillColor('#eb0505')
        .text('Approved hours only', 40, 190);

      // Key Operational Metrics Card Grid (patrol card removed)
      const gridY = 208;
      const cardWidth = 164;
      const cardHeight = 65;

      const metrics = [
        { label: 'Approved Hours', value: `${data.totalHours.toFixed(1)} hrs`, color: '#eb0505' },
        { label: 'Completed Shifts', value: `${data.totalShifts}`, color: '#333333' },
        { label: 'Approved Incidents', value: `${data.totalIncidents}`, color: '#333333' },
      ];

      metrics.forEach((m, idx) => {
        const x = 40 + idx * (cardWidth + 11.5);
        doc.rect(x, gridY, cardWidth, cardHeight).fillAndStroke('#f8f9fa', '#e9ecef');
        doc.rect(x, gridY, cardWidth, 3).fill(m.color);
        doc.fontSize(9).fillColor('#6c757d').text(m.label, x + 8, gridY + 12);
        doc.fontSize(16).fillColor('#212529').text(m.value, x + 8, gridY + 30);
      });

      // Branch Breakdown Section
      doc.moveDown(7);
      const branchSectionY = 290;
      doc.fillColor('#333333').fontSize(12).text('Branch Delivery Breakdown (Approved hours only)', 40, branchSectionY);
      doc.strokeColor('#cccccc').lineWidth(1).moveTo(40, branchSectionY + 15).lineTo(555, branchSectionY + 15).stroke();

      let curY = branchSectionY + 25;
      doc.rect(40, curY, 515, 20).fill('#333333');
      doc.fillColor('#ffffff').fontSize(8);
      doc.text('BRANCH NAME', 45, curY + 6);
      doc.text('HOURS DELIVERED', 280, curY + 6);
      doc.text('SHIFTS', 390, curY + 6);
      doc.text('INCIDENTS', 480, curY + 6);

      curY += 20;

      if (data.branches.length === 0) {
        doc.rect(40, curY, 515, 20).fill('#ffffff');
        doc.fillColor('#666666').fontSize(9).text('No branch activity logged during this month.', 50, curY + 6);
        curY += 25;
      } else {
        data.branches.forEach((b, idx) => {
          const bg = idx % 2 === 0 ? '#ffffff' : '#f8f9fa';
          doc.rect(40, curY, 515, 20).fill(bg);
          doc.fillColor('#333333').fontSize(8);
          doc.text(b.name.substring(0, 36), 45, curY + 6);
          doc.text(b.hours.toFixed(1), 280, curY + 6);
          doc.text(String(b.shifts), 390, curY + 6);
          doc.text(String(b.incidents), 480, curY + 6);
          curY += 20;
        });
      }

      // Sign-off Footer
      doc.fontSize(8).fillColor('#999999').text(
        'Region Security Guarding Ltd • Operational report, not an invoice • Powered by RSG Platform',
        40,
        780,
        { align: 'center', width: 515 }
      );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// NEW OPERATIONAL PDF GENERATORS (Daily / Weekly / Monthly)
// ──────────────────────────────────────────────────────────────────────────────

export async function generateClientDailyReportPdf(
  client: { name: string; code: string },
  report: DailyReportResponse,
  obAttachmentPaths: Map<string, string> = new Map()
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 40,
        info: {
          Title: `Daily Operational Report - ${client.name} - ${report.date}`,
          Author: 'Region Security Guarding',
          Subject: `Daily Client Report ${report.date}`,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      let y = drawHeaderBanner(doc, {
        title: 'Daily Operational Report',
        clientName: client.name,
        clientCode: client.code,
        branchName: report.branch_name,
        periodLabel: `DATE: ${report.date}`,
        generatedAt: report.generatedAt,
        isPartial: report.isPartial,
      });

      y = drawSummaryCards(doc, y, report.summary);

      // 1. Working Time Table
      y = ensureSpace(doc, y, 60);
      y = drawSectionHeading(doc, y, 'Working Time');

      doc.rect(40, y, 515, 18).fill('#333333');
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#ffffff');
      doc.text('GUARD', 44, y + 5, { width: 95 });
      doc.text('BRANCH / SHIFT', 142, y + 5, { width: 120 });
      doc.text('SCHED', 266, y + 5, { width: 65 });
      doc.text('IN / OUT', 334, y + 5, { width: 75 });
      doc.text('HOURS', 412, y + 5, { width: 42 });
      doc.text('STATUS', 456, y + 5, { width: 95 });
      y += 18;

      if (report.working_time.length === 0) {
        doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#666666').text('No scheduled shifts or attendance recorded for this date.', 44, y + 6);
        y += 22;
      } else {
        report.working_time.forEach((w, idx) => {
          y = ensureSpace(doc, y, 22);
          doc.rect(40, y, 515, 20).fill(idx % 2 === 0 ? '#ffffff' : '#f8f9fa');
          const sched = w.scheduled_start && w.scheduled_end ? `${w.scheduled_start}-${w.scheduled_end}` : 'Unsched.';
          const inOut = w.local_clock_in ? `${w.local_clock_in} - ${w.local_clock_out || '...'}` : '—';
          const statusLabel = w.status === 'LATE' && w.late_minutes !== null
            ? `LATE (${w.late_minutes}m)`
            : w.status;

          doc.font('Helvetica').fontSize(7.5).fillColor('#111111');
          doc.text(w.guard_name.slice(0, 20), 44, y + 6, { width: 95 });
          doc.text(`${w.branch_name.slice(0, 14)} / ${w.shift_name.slice(0, 14)}`, 142, y + 6, { width: 120 });
          doc.text(sched, 266, y + 6, { width: 65 });
          doc.text(inOut, 334, y + 6, { width: 75 });
          doc.text(w.hours_on_site.toFixed(2), 412, y + 6, { width: 42 });
          doc.fillColor(w.status === 'LATE' || w.status === 'NOT_WORKED' ? '#eb0505' : '#111111');
          doc.text(statusLabel, 456, y + 6, { width: 95 });
          y += 20;
        });
      }

      y += 10;

      // 2. Security Log (Occurrence Book) with small photos
      y = ensureSpace(doc, y, 60);
      y = drawSectionHeading(doc, y, 'Security Log');

      if (!report.security_log.available) {
        doc
          .font('Helvetica-Oblique')
          .fontSize(8.5)
          .fillColor('#666666')
          .text(report.security_log.unavailable_reason || 'Security log unavailable.', 44, y);
        y += 18;
      } else if (report.security_log.entries.length === 0) {
        doc
          .font('Helvetica-Oblique')
          .fontSize(8.5)
          .fillColor('#666666')
          .text('No security log entries recorded for this date.', 44, y);
        y += 18;
      } else {
        for (const entry of report.security_log.entries) {
          y = ensureSpace(doc, y, 52);
          doc.rect(40, y, 515, 16).fill('#f1f3f5');
          doc.font('Helvetica-Bold').fontSize(8).fillColor('#eb0505').text(entry.local_time, 45, y + 4);
          doc.fillColor('#111111').text(entry.type_label.toUpperCase(), 90, y + 4, { width: 120 });
          doc.font('Helvetica').fillColor('#555555').text(`${entry.branch_name} • ${entry.guard_name}`, 215, y + 4, { width: 330 });
          y += 20;

          doc.font('Helvetica').fontSize(8.2).fillColor('#222222').text(entry.narrative, 45, y, { width: 505 });
          y = doc.y + 4;

          if (entry.attachments.length > 0) {
            let thumbX = 45;
            let hasThumbs = false;
            const nonImgNames: string[] = [];

            for (const att of entry.attachments) {
              const diskPath = obAttachmentPaths.get(att.id);
              const isImg = att.file_type.toLowerCase().startsWith('image/') || /\.(jpe?g|png)$/i.test(att.file_name);
              if (isImg && diskPath && typeof (doc as any).image === 'function') {
                try {
                  y = ensureSpace(doc, y, 56);
                  if (thumbX + 70 > 550) {
                    thumbX = 45;
                    y += 54;
                  }
                  doc.image(diskPath, thumbX, y, { fit: [64, 46] });
                  doc.rect(thumbX, y, 64, 46).stroke('#dddddd');
                  thumbX += 72;
                  hasThumbs = true;
                } catch {
                  nonImgNames.push(att.file_name);
                }
              } else {
                nonImgNames.push(att.file_name);
              }
            }
            if (hasThumbs) {
              y += 52;
            }
            if (nonImgNames.length > 0) {
              doc.font('Helvetica').fontSize(7.5).fillColor('#666666').text(`Attachments: ${nonImgNames.join(', ')}`, 45, y, { width: 505 });
              y += 12;
            }
          }
          y += 6;
        }
      }

      // 3. Incidents
      y = ensureSpace(doc, y, 55);
      y = drawSectionHeading(doc, y, 'Approved & Closed Incidents');

      if (report.incidents.length === 0) {
        doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#666666').text('No approved or closed incidents on this date.', 44, y);
        y += 18;
      } else {
        for (const inc of report.incidents) {
          y = ensureSpace(doc, y, 38);
          doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#111111')
            .text(`[${inc.local_time}] ${inc.incident_number} • ${inc.category} (${inc.severity.toUpperCase()} / ${inc.status.toUpperCase()})`, 44, y, { width: 505 });
          y += 12;
          doc.font('Helvetica').fontSize(8).fillColor('#333333').text(`${inc.branch_name}: ${inc.short_description}`, 44, y, { width: 505 });
          y = doc.y + 6;
        }
      }

      // 4. Exceptions
      y = ensureSpace(doc, y, 55);
      y = drawSectionHeading(doc, y, 'Exceptions (Late & Not Worked)');

      if (report.exceptions.length === 0) {
        doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#666666').text('No late or not-worked exceptions on this date.', 44, y);
        y += 18;
      } else {
        for (const ex of report.exceptions) {
          y = ensureSpace(doc, y, 18);
          const detail =
            ex.type === 'LATE'
              ? `Late by ${ex.late_minutes ?? 0} mins (sched ${ex.scheduled_start || '—'})`
              : `Not worked (sched ${ex.scheduled_start || '—'}-${ex.scheduled_end || '—'})`;
          doc.font('Helvetica').fontSize(8).fillColor('#eb0505')
            .text(`• ${ex.type}: `, 44, y, { continued: true })
            .fillColor('#111111')
            .text(`${ex.guard_name} @ ${ex.branch_name} (${ex.shift_name}) — ${detail}`);
          y += 14;
        }
      }

      drawFooter(doc);
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

function drawHoursBarChart(
  doc: PDFKit.PDFDocument,
  startY: number,
  title: string,
  bars: Array<{ label: string; value: number }>
): number {
  let y = ensureSpace(doc, startY, 120);
  y = drawSectionHeading(doc, y, title);
  if (bars.length === 0) {
    doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#666666').text('No hours logged in this period.', 44, y);
    return y + 18;
  }

  const maxVal = Math.max(...bars.map((b) => b.value), 1);
  const maxBarWidth = 310;

  for (const b of bars) {
    y = ensureSpace(doc, y, 16);
    const w = Math.max(0, Math.round((b.value / maxVal) * maxBarWidth));
    doc.font('Helvetica').fontSize(7.5).fillColor('#333333').text(b.label, 44, y + 2, { width: 120 });
    doc.rect(170, y + 2, maxBarWidth, 9).fill('#f1f3f5');
    if (w > 0) {
      doc.rect(170, y + 2, w, 9).fill('#eb0505');
    }
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#111111').text(`${b.value.toFixed(2)} h`, 488, y + 2, { width: 65, align: 'right' });
    y += 14;
  }

  return y + 8;
}

export async function generateClientWeeklyReportPdf(
  client: { name: string; code: string },
  report: WeeklyReportResponse
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 40,
        info: {
          Title: `Weekly Operational Report - ${client.name} - ${report.week_start}`,
          Author: 'Region Security Guarding',
          Subject: `Weekly Client Report ${report.week_start} to ${report.week_end}`,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      let y = drawHeaderBanner(doc, {
        title: 'Weekly Operational Report (Monday–Sunday)',
        clientName: client.name,
        clientCode: client.code,
        branchName: report.branch_name,
        periodLabel: `WEEK: ${report.week_start} to ${report.week_end}`,
        generatedAt: report.generatedAt,
        isPartial: report.isPartial,
      });

      y = drawSummaryCards(doc, y, report.summary);

      // Day-by-Day Table
      y = ensureSpace(doc, y, 70);
      y = drawSectionHeading(doc, y, 'Daily Breakdown');
      doc.rect(40, y, 515, 18).fill('#333333');
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#ffffff');
      doc.text('DATE', 45, y + 5);
      doc.text('PLANNED', 145, y + 5);
      doc.text('DELIVERED', 210, y + 5);
      doc.text('HOURS', 280, y + 5);
      doc.text('LATE', 345, y + 5);
      doc.text('ABSENT', 395, y + 5);
      doc.text('LOGS', 450, y + 5);
      doc.text('INCIDENTS', 495, y + 5);
      y += 18;

      report.days.forEach((d, idx) => {
        y = ensureSpace(doc, y, 18);
        doc.rect(40, y, 515, 17).fill(idx % 2 === 0 ? '#ffffff' : '#f8f9fa');
        doc.font('Helvetica').fontSize(7.5).fillColor('#111111');
        doc.text(`${d.date}${d.isPartial ? ' *' : ''}`, 45, y + 5);
        doc.text(String(d.summary.shifts_planned), 145, y + 5);
        doc.text(String(d.summary.shifts_delivered), 210, y + 5);
        doc.text(d.summary.hours_on_site.toFixed(2), 280, y + 5);
        doc.text(String(d.summary.late_count), 345, y + 5);
        doc.text(String(d.summary.absent_count), 395, y + 5);
        doc.text(String(d.summary.log_entries), 450, y + 5);
        doc.text(String(d.summary.incidents), 495, y + 5);
        y += 17;
      });
      y += 10;

      // Chart: Daily Hours on Site
      y = drawHoursBarChart(
        doc,
        y,
        'Hours on Site by Day',
        report.days.map((d) => ({ label: d.date, value: d.summary.hours_on_site }))
      );

      // Hours per Guard
      y = ensureSpace(doc, y, 50);
      y = drawSectionHeading(doc, y, 'Hours per Guard');
      if (report.hours_per_guard.length === 0) {
        doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#666666').text('No guard hours recorded this week.', 44, y);
        y += 18;
      } else {
        for (const g of report.hours_per_guard) {
          y = ensureSpace(doc, y, 16);
          doc.font('Helvetica').fontSize(8).fillColor('#111111').text(g.guard_name, 45, y, { width: 350 });
          doc.font('Helvetica-Bold').text(`${g.hours_on_site.toFixed(2)} hrs`, 440, y, { width: 110, align: 'right' });
          y += 14;
        }
      }
      y += 8;

      // Security Log Counts by Type
      y = ensureSpace(doc, y, 50);
      y = drawSectionHeading(doc, y, 'Security Log Counts by Type');
      if (!report.log_entries_by_type.available) {
        doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#666666')
          .text(report.log_entries_by_type.unavailable_reason || 'Security log unavailable.', 44, y);
        y += 18;
      } else if (Object.keys(report.log_entries_by_type.counts).length === 0) {
        doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#666666').text('No security log entries this week.', 44, y);
        y += 18;
      } else {
        for (const [k, v] of Object.entries(report.log_entries_by_type.counts)) {
          y = ensureSpace(doc, y, 16);
          doc.font('Helvetica').fontSize(8).fillColor('#111111').text(k.replace(/_/g, ' ').toUpperCase(), 45, y, { width: 300 });
          doc.font('Helvetica-Bold').text(String(v), 440, y, { width: 110, align: 'right' });
          y += 14;
        }
      }
      y += 8;

      // Incidents List
      y = ensureSpace(doc, y, 50);
      y = drawSectionHeading(doc, y, 'Approved & Closed Incidents');
      if (report.incidents.length === 0) {
        doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#666666').text('No approved or closed incidents this week.', 44, y);
        y += 18;
      } else {
        for (const inc of report.incidents) {
          y = ensureSpace(doc, y, 30);
          doc.font('Helvetica-Bold').fontSize(8).fillColor('#111111')
            .text(`${inc.date} ${inc.local_time} • ${inc.incident_number} • ${inc.category} (${inc.severity.toUpperCase()})`, 44, y, { width: 505 });
          y += 12;
          doc.font('Helvetica').fontSize(8).fillColor('#333333').text(`${inc.branch_name}: ${inc.short_description}`, 44, y, { width: 505 });
          y = doc.y + 6;
        }
      }

      drawFooter(doc);
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

export async function generateClientMonthlyOperationalReportPdf(
  client: { name: string; code: string },
  report: MonthlyReportResponse
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 40,
        info: {
          Title: `Monthly Operational Report - ${client.name} - ${report.month}`,
          Author: 'Region Security Guarding',
          Subject: `Monthly Client Report ${report.month}`,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      let y = drawHeaderBanner(doc, {
        title: 'Monthly Operational Report',
        clientName: client.name,
        clientCode: client.code,
        branchName: report.branch_name,
        periodLabel: `MONTH: ${report.month}`,
        generatedAt: report.generatedAt,
        isPartial: report.isPartial,
      });

      y = drawSummaryCards(doc, y, report.summary);

      // Previous Month Comparison
      const cmp = report.previous_month_comparison;
      y = ensureSpace(doc, y, 75);
      y = drawSectionHeading(doc, y, `Comparison vs Previous Month (${cmp.previous_month})`);
      const cmpRows = [
        { label: 'Hours on Site', m: cmp.hours_on_site, unit: 'h' },
        { label: 'Late Arrivals', m: cmp.late, unit: '' },
        { label: 'Absent / Not Worked', m: cmp.absent, unit: '' },
        { label: 'Incidents', m: cmp.incidents, unit: '' },
      ];
      for (const r of cmpRows) {
        const pctStr = r.m.percent_change === null ? 'N/A' : `${r.m.percent_change >= 0 ? '+' : ''}${r.m.percent_change.toFixed(2)}%`;
        const deltaStr = `${r.m.delta >= 0 ? '+' : ''}${r.m.delta}${r.unit}`;
        doc.font('Helvetica').fontSize(8).fillColor('#111111')
          .text(`${r.label}: Current ${r.m.current}${r.unit} vs Prev ${r.m.previous}${r.unit} (${deltaStr}, ${pctStr})`, 45, y);
        y += 14;
      }
      y += 8;

      // Week-by-Week Breakdown (clipped to month)
      y = ensureSpace(doc, y, 70);
      y = drawSectionHeading(doc, y, 'Weekly Breakdown (Clipped to Month)');
      doc.rect(40, y, 515, 18).fill('#333333');
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#ffffff');
      doc.text('WEEK', 45, y + 5);
      doc.text('RANGE', 100, y + 5);
      doc.text('PLANNED', 235, y + 5);
      doc.text('DELIV.', 290, y + 5);
      doc.text('HOURS', 340, y + 5);
      doc.text('LATE', 395, y + 5);
      doc.text('ABSENT', 435, y + 5);
      doc.text('INC.', 490, y + 5);
      y += 18;

      report.weeks.forEach((w, idx) => {
        y = ensureSpace(doc, y, 18);
        doc.rect(40, y, 515, 17).fill(idx % 2 === 0 ? '#ffffff' : '#f8f9fa');
        doc.font('Helvetica').fontSize(7.5).fillColor('#111111');
        doc.text(`W${w.week_number}${w.isPartial ? ' (Partial)' : ''}`, 45, y + 5);
        doc.text(`${w.start_date}..${w.end_date}`, 100, y + 5);
        doc.text(String(w.summary.shifts_planned), 235, y + 5);
        doc.text(String(w.summary.shifts_delivered), 290, y + 5);
        doc.text(w.summary.hours_on_site.toFixed(2), 340, y + 5);
        doc.text(String(w.summary.late_count), 395, y + 5);
        doc.text(String(w.summary.absent_count), 435, y + 5);
        doc.text(String(w.summary.incidents), 490, y + 5);
        y += 17;
      });
      y += 10;

      // Chart: Weekly Hours
      y = drawHoursBarChart(
        doc,
        y,
        'Hours on Site by Week',
        report.weeks.map((w) => ({ label: `Week ${w.week_number} (${w.start_date.slice(5)})`, value: w.summary.hours_on_site }))
      );

      // Hours per Guard
      y = ensureSpace(doc, y, 50);
      y = drawSectionHeading(doc, y, 'Hours per Guard');
      if (report.hours_per_guard.length === 0) {
        doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#666666').text('No guard hours recorded this month.', 44, y);
        y += 18;
      } else {
        for (const g of report.hours_per_guard) {
          y = ensureSpace(doc, y, 16);
          doc.font('Helvetica').fontSize(8).fillColor('#111111').text(g.guard_name, 45, y, { width: 350 });
          doc.font('Helvetica-Bold').text(`${g.hours_on_site.toFixed(2)} hrs`, 440, y, { width: 110, align: 'right' });
          y += 14;
        }
      }
      y += 8;

      // Security Log Counts by Type
      y = ensureSpace(doc, y, 50);
      y = drawSectionHeading(doc, y, 'Security Log Counts by Type');
      if (!report.log_entries_by_type.available) {
        doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#666666')
          .text(report.log_entries_by_type.unavailable_reason || 'Security log unavailable.', 44, y);
        y += 18;
      } else if (Object.keys(report.log_entries_by_type.counts).length === 0) {
        doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#666666').text('No security log entries this month.', 44, y);
        y += 18;
      } else {
        for (const [k, v] of Object.entries(report.log_entries_by_type.counts)) {
          y = ensureSpace(doc, y, 16);
          doc.font('Helvetica').fontSize(8).fillColor('#111111').text(k.replace(/_/g, ' ').toUpperCase(), 45, y, { width: 300 });
          doc.font('Helvetica-Bold').text(String(v), 440, y, { width: 110, align: 'right' });
          y += 14;
        }
      }
      y += 8;

      // Incidents List
      y = ensureSpace(doc, y, 50);
      y = drawSectionHeading(doc, y, 'Approved & Closed Incidents');
      if (report.incidents.length === 0) {
        doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#666666').text('No approved or closed incidents this month.', 44, y);
        y += 18;
      } else {
        for (const inc of report.incidents) {
          y = ensureSpace(doc, y, 30);
          doc.font('Helvetica-Bold').fontSize(8).fillColor('#111111')
            .text(`${inc.date} ${inc.local_time} • ${inc.incident_number} • ${inc.category} (${inc.severity.toUpperCase()})`, 44, y, { width: 505 });
          y += 12;
          doc.font('Helvetica').fontSize(8).fillColor('#333333').text(`${inc.branch_name}: ${inc.short_description}`, 44, y, { width: 505 });
          y = doc.y + 6;
        }
      }

      drawFooter(doc);
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Generates an official PDF report for an approved incident for client viewing.
 * Strictly masks guard phone, pay rate, ID, and licence numbers.
 */
export async function generateClientIncidentPdf(incident: ClientApprovedIncidentItem): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 40,
        info: {
          Title: `Incident Report - ${incident.incident_number}`,
          Author: 'Region Security Guarding',
          Subject: `Approved Incident Report ${incident.incident_number}`,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err) => reject(err));

      // Header Banner
      doc.rect(40, 40, 515, 60).fill('#333333');
      doc.rect(40, 98, 515, 3).fill('#eb0505');

      doc.fillColor('#ffffff').fontSize(16).text('REGION SECURITY GUARDING', 55, 52, { characterSpacing: 1 });
      doc.fontSize(11).fillColor('#bdbdbd').text('Official Security Incident Report', 55, 72);
      doc.fontSize(10).fillColor('#eb0505').text(`REF: ${incident.incident_number}`, 380, 72, { align: 'right' });

      // Incident Details
      let y = 120;
      doc.fillColor('#333333').fontSize(12).text('Incident Summary', 40, y);
      doc.strokeColor('#cccccc').lineWidth(1).moveTo(40, y + 15).lineTo(555, y + 15).stroke();

      y += 25;
      const drawField = (label: string, value: string) => {
        doc.fontSize(9).fillColor('#718096').text(label, 40, y);
        doc.fontSize(9).fillColor('#1a202c').text(value || 'N/A', 160, y, { width: 380 });
        y += 18;
      };

      drawField('Incident Title:', incident.title);
      drawField('Category:', incident.category_name);
      drawField('Severity Level:', (incident.severity || 'medium').toUpperCase());
      drawField('Branch / Site:', incident.branch_name);
      drawField('Specific Location:', incident.location_name);
      drawField('Time of Event (UTC):', incident.time_of_event);
      drawField('Reporting Officer:', incident.guard_name);
      drawField('Status:', (incident.status || 'approved').toUpperCase());
      drawField('Approved By:', incident.approved_by_name || (incident.status === 'approved' ? 'Operations Management' : 'Pending Review'));
      drawField('Approved Date (UTC):', incident.approved_at || (incident.status === 'approved' ? 'Verified' : 'Pending'));

      y += 10;
      doc.fillColor('#333333').fontSize(11).text('Incident Description', 40, y);
      doc.strokeColor('#e2e8f0').lineWidth(0.5).moveTo(40, y + 14).lineTo(555, y + 14).stroke();
      y += 20;
      doc.fontSize(9).fillColor('#2d3748').text(incident.description || 'N/A', 40, y, { width: 515 });
      y = doc.y + 15;

      doc.fillColor('#333333').fontSize(11).text('Immediate Actions Taken', 40, y);
      doc.strokeColor('#e2e8f0').lineWidth(0.5).moveTo(40, y + 14).lineTo(555, y + 14).stroke();
      y += 20;
      doc.fontSize(9).fillColor('#2d3748').text(incident.actions_taken || 'N/A', 40, y, { width: 515 });
      y = doc.y + 15;

      if (incident.witnesses) {
        doc.fillColor('#333333').fontSize(11).text('Witnesses', 40, y);
        doc.strokeColor('#e2e8f0').lineWidth(0.5).moveTo(40, y + 14).lineTo(555, y + 14).stroke();
        y += 20;
        doc.fontSize(9).fillColor('#2d3748').text(incident.witnesses, 40, y, { width: 515 });
        y = doc.y + 15;
      }

      if (incident.photos && incident.photos.length > 0) {
        doc.fillColor('#333333').fontSize(11).text(`Attached Photographic Evidence (${incident.photos.length} files)`, 40, y);
        doc.strokeColor('#e2e8f0').lineWidth(0.5).moveTo(40, y + 14).lineTo(555, y + 14).stroke();
        y += 20;
        incident.photos.forEach((p, idx) => {
          doc.fontSize(8).fillColor('#4a5568').text(`• [Photo ${idx + 1}] ${p.file_name} (${p.file_url})`, 45, y);
          y += 14;
        });
      }

      // Footer
      doc.fontSize(8).fillColor('#a0aec0').text(
        'Region Security Guarding • Confidential Client Incident Report • Generated via RSG Secure Portal',
        40,
        780,
        { align: 'center', width: 515 }
      );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
