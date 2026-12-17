import PDFDocument from 'pdfkit';
import { OccurrenceEntry, OccurrenceHandover } from './types';

export interface DailyReportPayload {
  branchName: string;
  branchAddress?: string;
  reportDate: string;
  generatedAt: string;
  entries: OccurrenceEntry[];
  handovers: OccurrenceHandover[];
  typeCounts: Record<string, number>;
}

export async function generateDailyOccurrenceReportPdf(payload: DailyReportPayload): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 40,
        info: {
          Title: `Daily Occurrence Report - ${payload.branchName} - ${payload.reportDate}`,
          Author: 'Region Security Guarding',
          Subject: `DOB Report ${payload.reportDate}`,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err) => reject(err));

      const primaryRed = '#eb0505';
      const darkText = '#1f1f1f';
      const mutedText = '#666666';
      const lightBg = '#f4f5f7';
      const borderGray = '#dcdcdc';
      const white = '#ffffff';

      const checkPageBreak = (neededHeight: number) => {
        if (doc.y + neededHeight > 760) {
          doc.addPage();
          renderHeader(true);
        }
      };

      const renderHeader = (isContinuation: boolean = false) => {
        const headerY = 40;
        doc.rect(40, headerY, 515, isContinuation ? 40 : 64).fill(primaryRed);

        doc.fillColor(white).fontSize(isContinuation ? 14 : 18).font('Helvetica-Bold');
        doc.text('REGION SECURITY GUARDING', 55, headerY + 12);

        doc.fontSize(isContinuation ? 8 : 10).font('Helvetica');
        doc.text(
          isContinuation ? `DAILY OCCURRENCE REPORT (CONT.) — ${payload.reportDate}` : 'DAILY OCCURRENCE BOOK (DOB) REPORT',
          55,
          headerY + (isContinuation ? 26 : 38)
        );

        doc.fillColor(white).fontSize(9).font('Helvetica-Bold');
        doc.text(`DATE: ${payload.reportDate}`, 380, headerY + 12, { align: 'right', width: 160 });
        doc.fontSize(8).font('Helvetica');
        doc.text(`BRANCH: ${payload.branchName}`, 380, headerY + 28, { align: 'right', width: 160 });

        doc.y = headerY + (isContinuation ? 55 : 80);
      };

      // ─── 1. COVER / HEADER ──────────────────────────────────────────
      renderHeader(false);

      // ─── 2. SITE & REPORT METADATA ──────────────────────────────────
      const metaY = doc.y;
      doc.rect(40, metaY, 515, 65).fill(lightBg).stroke(borderGray);

      doc.fillColor(darkText).fontSize(9).font('Helvetica-Bold');
      doc.text('REPORT OVERVIEW', 50, metaY + 8);

      doc.font('Helvetica-Bold').fontSize(8).fillColor(mutedText);
      doc.text('Site / Branch:', 50, metaY + 25);
      doc.font('Helvetica').fillColor(darkText);
      doc.text(`${payload.branchName} ${payload.branchAddress ? `(${payload.branchAddress})` : ''}`, 130, metaY + 25, { width: 220 });

      doc.font('Helvetica-Bold').fillColor(mutedText);
      doc.text('Coverage Date:', 50, metaY + 45);
      doc.font('Helvetica').fillColor(darkText);
      doc.text(`${payload.reportDate} (Including overnight operations)`, 130, metaY + 45);

      doc.font('Helvetica-Bold').fillColor(mutedText);
      doc.text('Generated At:', 370, metaY + 25);
      doc.font('Helvetica').fillColor(darkText);
      doc.text(payload.generatedAt, 440, metaY + 25, { width: 100 });

      doc.font('Helvetica-Bold').fillColor(mutedText);
      doc.text('Total Entries:', 370, metaY + 45);
      doc.font('Helvetica-Bold').fillColor(primaryRed);
      doc.text(String(payload.entries.length), 440, metaY + 45);

      doc.y = metaY + 75;

      // ─── 3. ACTIVITY SUMMARY BREAKDOWN ──────────────────────────────
      checkPageBreak(50);
      doc.fillColor(darkText).font('Helvetica-Bold').fontSize(10);
      doc.text('OCCURRENCE BREAKDOWN BY TYPE', 40, doc.y);
      doc.y += 14;

      const summaryY = doc.y;
      doc.rect(40, summaryY, 515, 32).fill(white).stroke(borderGray);

      const typeKeys = Object.keys(payload.typeCounts);
      if (typeKeys.length === 0) {
        doc.font('Helvetica-Oblique').fontSize(8).fillColor(mutedText);
        doc.text('No entries recorded for this reporting period.', 50, summaryY + 11);
      } else {
        let colX = 50;
        for (const k of typeKeys.slice(0, 5)) {
          const count = payload.typeCounts[k];
          doc.font('Helvetica-Bold').fontSize(8).fillColor(mutedText);
          const label = k.replace(/_/g, ' ').toUpperCase();
          doc.text(`${label}: `, colX, summaryY + 11, { continued: true });
          doc.font('Helvetica-Bold').fillColor(darkText).text(`${count}   `);
          colX += 95;
        }
      }
      doc.y = summaryY + 42;

      // ─── 4. CHRONOLOGICAL OCCURRENCE LOG ────────────────────────────
      checkPageBreak(40);
      doc.fillColor(darkText).font('Helvetica-Bold').fontSize(11);
      doc.text('CHRONOLOGICAL OCCURRENCE ENTRIES', 40, doc.y);
      doc.y += 6;

      doc.rect(40, doc.y, 515, 1).fill(borderGray);
      doc.y += 10;

      if (payload.entries.length === 0) {
        doc.font('Helvetica-Oblique').fontSize(9).fillColor(mutedText);
        doc.text('No visible occurrence entries logged on this date.', 40, doc.y);
        doc.y += 20;
      } else {
        for (let i = 0; i < payload.entries.length; i++) {
          const entry = payload.entries[i];
          checkPageBreak(85);

          const cardY = doc.y;
          doc.rect(40, cardY, 515, 20).fill(lightBg);

          // Header line inside card
          const eventTime = new Date(entry.time_of_event).toISOString().substring(11, 16);
          const fullEventTime = new Date(entry.time_of_event).toUTCString();

          doc.fillColor(primaryRed).font('Helvetica-Bold').fontSize(9);
          doc.text(`[${eventTime} UTC]`, 48, cardY + 5);

          doc.fillColor(darkText).font('Helvetica-Bold').fontSize(8);
          doc.text(entry.type.replace(/_/g, ' ').toUpperCase(), 115, cardY + 5);

          doc.fillColor(mutedText).font('Helvetica').fontSize(8);
          doc.text(`Ref: ${entry.entry_number}`, 260, cardY + 5);

          if (entry.version > 1) {
            doc.fillColor('#b45309').font('Helvetica-Bold').fontSize(8);
            doc.text(`(Version ${entry.version})`, 450, cardY + 5, { align: 'right', width: 95 });
          }

          doc.y = cardY + 26;

          // Guard & Shift sub-header
          doc.font('Helvetica-Bold').fontSize(8).fillColor(mutedText);
          doc.text('Officer: ', 48, doc.y, { continued: true });
          doc.font('Helvetica').fillColor(darkText).text(`${entry.author_name || 'Guard'}    `, { continued: true });
          doc.font('Helvetica-Bold').fillColor(mutedText).text('Shift: ', { continued: true });
          doc.font('Helvetica').fillColor(darkText).text(`${entry.shift_name || 'Standard Site Shift'}    `, { continued: true });
          doc.font('Helvetica-Bold').fillColor(mutedText).text('Event Time: ', { continued: true });
          doc.font('Helvetica').fillColor(darkText).text(fullEventTime);
          doc.y += 6;

          // Narrative
          doc.font('Helvetica').fontSize(8.5).fillColor(darkText);
          doc.text(entry.narrative, 48, doc.y, { width: 495, lineGap: 2.5 });
          doc.y += 6;

          // Attachments if any
          if (entry.attachments && entry.attachments.length > 0) {
            doc.font('Helvetica-Bold').fontSize(7.5).fillColor(mutedText);
            const fileList = entry.attachments.map((a) => a.original_name).join(', ');
            doc.text(`📎 Attachments (${entry.attachments.length}): ${fileList}`, 48, doc.y, { width: 495 });
            doc.y += 4;
          }

          // Divider between entries
          doc.rect(40, doc.y + 4, 515, 0.5).fill(borderGray);
          doc.y += 12;
        }
      }

      // ─── 5. SHIFT HANDOVERS SECTION ─────────────────────────────────
      checkPageBreak(80);
      doc.y += 10;
      doc.fillColor(darkText).font('Helvetica-Bold').fontSize(11);
      doc.text('SHIFT HANDOVER VERIFICATION', 40, doc.y);
      doc.y += 6;

      doc.rect(40, doc.y, 515, 1).fill(borderGray);
      doc.y += 10;

      if (payload.handovers.length === 0) {
        doc.font('Helvetica-Oblique').fontSize(9).fillColor(mutedText);
        doc.text('No shift handovers logged for this date.', 40, doc.y);
        doc.y += 20;
      } else {
        for (const ho of payload.handovers) {
          checkPageBreak(70);
          const hoY = doc.y;
          doc.rect(40, hoY, 515, 22).fill(lightBg);

          doc.fillColor(darkText).font('Helvetica-Bold').fontSize(8.5);
          doc.text(`Handover #${ho.handover_number}`, 48, hoY + 6);

          const statusColor = ho.status === 'acknowledged' ? '#15803d' : ho.status === 'overdue' ? primaryRed : '#b45309';
          doc.fillColor(statusColor).font('Helvetica-Bold').fontSize(8);
          doc.text(`STATUS: ${ho.status.toUpperCase()}`, 400, hoY + 6, { align: 'right', width: 145 });

          doc.y = hoY + 28;

          doc.font('Helvetica-Bold').fontSize(8).fillColor(mutedText);
          doc.text('Offgoing Officer: ', 48, doc.y, { continued: true });
          doc.font('Helvetica').fillColor(darkText).text(`${ho.offgoing_guard_name || 'Guard'}    `, { continued: true });
          doc.font('Helvetica-Bold').fillColor(mutedText).text('Acknowledged By: ', { continued: true });
          doc.font('Helvetica').fillColor(darkText).text(
            `${ho.acknowledged_by_name || (ho.status === 'acknowledged' ? 'Incoming Officer' : 'Pending Acknowledgement')}`
          );
          doc.y += 6;

          if (ho.notes) {
            doc.font('Helvetica-Oblique').fontSize(8).fillColor(darkText);
            doc.text(`Briefing Notes: "${ho.notes}"`, 48, doc.y, { width: 495 });
            doc.y += 4;
          }

          // Checklist count
          const completedCount = (ho.checklist || []).filter((c) => c.completed).length;
          const totalChecklist = (ho.checklist || []).length;
          doc.font('Helvetica-Bold').fontSize(7.5).fillColor(mutedText);
          doc.text(`Checklist Completed: ${completedCount} / ${totalChecklist} verified items.`, 48, doc.y);
          doc.y += 4;

          // Outstanding actions count
          const openActions = (ho.outstanding_actions || []).filter((a) => a.status === 'open');
          if (openActions.length > 0) {
            doc.fillColor(primaryRed).font('Helvetica-Bold').fontSize(7.5);
            doc.text(`⚠️ Outstanding Shift Actions: ${openActions.length} open items carried forward:`, 48, doc.y);
            doc.y += 3;
            for (const act of openActions) {
              doc.font('Helvetica').fontSize(7.5).fillColor(darkText);
              doc.text(`  • [${act.priority.toUpperCase()}] ${act.description}`, 56, doc.y, { width: 480 });
              doc.y += 2;
            }
          }

          doc.rect(40, doc.y + 4, 515, 0.5).fill(borderGray);
          doc.y += 10;
        }
      }

      // ─── 6. SIGN-OFF / ATTESTATION BOX ──────────────────────────────
      checkPageBreak(85);
      doc.y += 10;
      const signY = doc.y;
      doc.rect(40, signY, 515, 60).fill(lightBg).stroke(borderGray);

      doc.fillColor(darkText).font('Helvetica-Bold').fontSize(8.5);
      doc.text('MANAGEMENT SIGN-OFF & AUDIT VERIFICATION', 50, signY + 8);

      doc.font('Helvetica').fontSize(7.5).fillColor(mutedText);
      doc.text(
        'This official Daily Occurrence Book report is generated by Region Security Guarding Platform. All entries are immutable, time-stamped in UTC, and stored permanently in compliance with BS 7499 and SIA standards.',
        50,
        signY + 22,
        { width: 330 }
      );

      doc.font('Helvetica-Bold').fontSize(8).fillColor(mutedText);
      doc.text('Branch Manager / Controller:', 395, signY + 12);
      doc.rect(395, signY + 38, 150, 1).fill(borderGray);
      doc.font('Helvetica-Oblique').fontSize(7).fillColor(mutedText);
      doc.text('Signature & Date', 395, signY + 44);

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
