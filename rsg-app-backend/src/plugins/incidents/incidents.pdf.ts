import PDFDocument from 'pdfkit';
import path from 'path';
import fs from 'fs';
import { Incident } from './types';

/**
 * Generates an official PDF report for an approved incident.
 * Contains company branding, incident metadata, description, actions taken,
 * witnesses, embedded photos, manager sign-off, and chronological audit history.
 */
export async function generateIncidentPdf(incident: Incident): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 40,
        info: {
          Title: `Incident Report - ${incident.incident_number}`,
          Author: 'Region Security Guarding',
          Subject: `Security Incident Report ${incident.incident_number}`,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err) => reject(err));

      const primaryColor = '#eb0505';
      const darkColor = '#111111';
      const grayColor = '#555555';
      const lightBg = '#f4f5f7';
      const borderColor = '#cccccc';

      // ─── 1. HEADER ───────────────────────────────────────────────────────────
      doc.rect(40, 40, 515, 60).fill(primaryColor);

      doc.fillColor('#ffffff').fontSize(20).font('Helvetica-Bold');
      doc.text('REGION SECURITY GUARDING', 55, 52);

      doc.fontSize(10).font('Helvetica');
      doc.text('CONFIDENTIAL SECURITY INCIDENT REPORT', 55, 76);

      doc.fillColor('#ffffff').fontSize(11).font('Helvetica-Bold');
      doc.text(`REF: ${incident.incident_number}`, 420, 56, { align: 'right' });
      doc.fontSize(9).font('Helvetica');
      doc.text(`Status: ${incident.status.toUpperCase()}`, 420, 72, { align: 'right' });

      doc.moveDown(2);
      let y = 115;

      // ─── 2. INCIDENT OVERVIEW TABLE ──────────────────────────────────────────
      doc.rect(40, y, 515, 110).fill(lightBg).stroke(borderColor);

      doc.fillColor(darkColor).fontSize(10).font('Helvetica-Bold');
      doc.text('INCIDENT OVERVIEW', 50, y + 10);

      doc.font('Helvetica-Bold').fontSize(9).fillColor(grayColor);
      doc.text('Site / Branch:', 50, y + 30);
      doc.font('Helvetica').fillColor(darkColor);
      doc.text(incident.branch_name || 'N/A', 130, y + 30);

      doc.font('Helvetica-Bold').fillColor(grayColor);
      doc.text('Category:', 50, y + 48);
      doc.font('Helvetica').fillColor(darkColor);
      doc.text(incident.category_name || 'Security Occurrence', 130, y + 48);

      doc.font('Helvetica-Bold').fillColor(grayColor);
      doc.text('Severity Level:', 50, y + 66);
      doc.font('Helvetica-Bold');
      const sevColor =
        incident.severity === 'critical' || incident.severity === 'high' ? primaryColor : darkColor;
      doc.fillColor(sevColor);
      doc.text(incident.severity.toUpperCase(), 130, y + 66);

      doc.font('Helvetica-Bold').fillColor(grayColor);
      doc.text('Specific Location:', 50, y + 84);
      doc.font('Helvetica').fillColor(darkColor);
      const locText = `${incident.location_name}${incident.lat ? ` (GPS: ${incident.lat}, ${incident.lng})` : ''}`;
      doc.text(locText, 130, y + 84, { width: 170 });

      // Column 2
      doc.font('Helvetica-Bold').fillColor(grayColor);
      doc.text('Time of Event:', 320, y + 30);
      doc.font('Helvetica').fillColor(darkColor);
      doc.text(new Date(incident.time_of_event).toUTCString(), 400, y + 30, { width: 145 });

      doc.font('Helvetica-Bold').fillColor(grayColor);
      doc.text('Reported By:', 320, y + 54);
      doc.font('Helvetica').fillColor(darkColor);
      doc.text(`${incident.guard_name || 'Officer'}`, 400, y + 54);

      doc.font('Helvetica-Bold').fillColor(grayColor);
      doc.text('Shift Rota:', 320, y + 72);
      doc.font('Helvetica').fillColor(darkColor);
      doc.text(incident.shift_name || 'Standard Duty', 400, y + 72);

      y += 125;

      // ─── 3. INCIDENT TITLE & DESCRIPTION ─────────────────────────────────────
      doc.fillColor(darkColor).font('Helvetica-Bold').fontSize(11);
      doc.text(`INCIDENT SUMMARY: ${incident.title.toUpperCase()}`, 40, y);
      y += 18;

      doc.rect(40, y, 515, 1).fill(borderColor);
      y += 8;

      doc.fillColor(darkColor).font('Helvetica-Bold').fontSize(9);
      doc.text('Event Description & Circumstances:', 40, y);
      y += 14;

      doc.font('Helvetica').fontSize(9).fillColor(darkColor);
      doc.text(incident.description, 40, y, { width: 515, lineGap: 3 });
      y = doc.y + 14;

      // ─── 4. ACTIONS TAKEN ───────────────────────────────────────────────────
      doc.fillColor(darkColor).font('Helvetica-Bold').fontSize(9);
      doc.text('Immediate Actions Taken by Security Personnel:', 40, y);
      y += 14;

      doc.font('Helvetica').fontSize(9).fillColor(darkColor);
      doc.text(incident.actions_taken, 40, y, { width: 515, lineGap: 3 });
      y = doc.y + 14;

      // ─── 5. WITNESSES & THIRD PARTIES ───────────────────────────────────────
      if (incident.witnesses) {
        doc.fillColor(darkColor).font('Helvetica-Bold').fontSize(9);
        doc.text('Witnesses & Involved Third Parties:', 40, y);
        y += 14;

        doc.font('Helvetica').fontSize(9).fillColor(darkColor);
        doc.text(incident.witnesses, 40, y, { width: 515, lineGap: 3 });
        y = doc.y + 14;
      }

      // Check space for Photos section or add page
      if (y > 650) {
        doc.addPage();
        y = 40;
      }

      // ─── 6. PHOTOS & MEDIA EVIDENCE ─────────────────────────────────────────
      doc.fillColor(darkColor).font('Helvetica-Bold').fontSize(11);
      doc.text('EVIDENCE & MEDIA ATTACHMENTS', 40, y);
      y += 16;
      doc.rect(40, y, 515, 1).fill(borderColor);
      y += 12;

      const attachments = incident.attachments || [];
      if (attachments.length === 0) {
        doc.font('Helvetica-Oblique').fontSize(9).fillColor(grayColor);
        doc.text('No photos or media files were attached to this incident report.', 40, y);
        y += 20;
      } else {
        let photoX = 40;
        let photoRowY = y;
        let embeddedCount = 0;

        for (const att of attachments) {
          const isImage = att.file_type.startsWith('image/');
          const localPath = path.resolve(process.cwd(), att.file_url.replace(/^\//, ''));

          if (isImage && fs.existsSync(localPath)) {
            try {
              if (photoRowY > 620) {
                doc.addPage();
                photoRowY = 40;
                photoX = 40;
              }

              doc.image(localPath, photoX, photoRowY, { fit: [240, 140], align: 'center' });
              doc.rect(photoX, photoRowY, 240, 140).stroke(borderColor);

              doc.font('Helvetica').fontSize(8).fillColor(grayColor);
              doc.text(`${att.original_name} (${Math.round(att.file_size / 1024)} KB)`, photoX, photoRowY + 144, {
                width: 240,
                align: 'center',
              });

              embeddedCount++;
              if (photoX === 40) {
                photoX = 300;
              } else {
                photoX = 40;
                photoRowY += 165;
              }
            } catch {
              // If image decoding fails, print text fallback
              doc.font('Helvetica').fontSize(9).fillColor(darkColor);
              doc.text(`• File: ${att.original_name} (${att.file_type})`, 40, photoRowY);
              photoRowY += 16;
            }
          } else {
            doc.font('Helvetica').fontSize(9).fillColor(darkColor);
            doc.text(`• ${att.file_type.includes('video') ? 'Video Asset' : 'File'}: ${att.original_name} (${Math.round(att.file_size / 1024)} KB) - ${att.file_url}`, 40, photoRowY);
            photoRowY += 16;
          }
        }

        if (photoX !== 40) photoRowY += 165;
        y = Math.max(y + 20, photoRowY + 10);
      }

      // Check space for manager sign-off or add page
      if (y > 600) {
        doc.addPage();
        y = 40;
      }

      // ─── 7. MANAGERIAL REVIEW & SIGN-OFF ────────────────────────────────────
      doc.fillColor(darkColor).font('Helvetica-Bold').fontSize(11);
      doc.text('MANAGERIAL REVIEW & OFFICIAL SIGN-OFF', 40, y);
      y += 16;
      doc.rect(40, y, 515, 1).fill(borderColor);
      y += 10;

      doc.rect(40, y, 515, 110).fill(lightBg).stroke(borderColor);

      doc.fillColor(darkColor).font('Helvetica-Bold').fontSize(9);
      doc.text('Operational Reviewer:', 50, y + 10);
      doc.font('Helvetica').text(incident.reviewed_by_name || 'Operations Supervisor', 170, y + 10);

      doc.font('Helvetica-Bold').text('Review Timestamp:', 50, y + 26);
      doc.font('Helvetica').text(incident.reviewed_at ? new Date(incident.reviewed_at).toUTCString() : 'N/A', 170, y + 26);

      doc.font('Helvetica-Bold').text('Review Notes:', 50, y + 42);
      doc.font('Helvetica').text(incident.review_notes || 'Confirmed within operational duty scope.', 170, y + 42, { width: 360 });

      doc.font('Helvetica-Bold').text('Approved Sign-Off By:', 50, y + 66);
      doc.font('Helvetica-Bold').fillColor(primaryColor);
      doc.text(`${incident.approved_by_name || 'Designated Operations Manager'} (SIGN-OFF COMPLETED)`, 170, y + 66);

      doc.fillColor(darkColor).font('Helvetica-Bold').text('Approval Date (UTC):', 50, y + 82);
      doc.font('Helvetica').text(incident.approved_at ? new Date(incident.approved_at).toUTCString() : 'N/A', 170, y + 82);

      doc.font('Helvetica-Bold').text('Approval Notes:', 50, y + 96);
      doc.font('Helvetica').text(incident.approval_notes || 'Report validated for official regulatory records.', 170, y + 96, { width: 360 });

      y += 125;

      // ─── 8. CHRONOLOGICAL AUDIT HISTORY ──────────────────────────────────────
      if (y > 660) {
        doc.addPage();
        y = 40;
      }

      doc.fillColor(darkColor).font('Helvetica-Bold').fontSize(11);
      doc.text('CHRONOLOGICAL AUDIT TIMELINE', 40, y);
      y += 16;
      doc.rect(40, y, 515, 1).fill(borderColor);
      y += 8;

      const history = incident.history || [];
      for (const h of history) {
        if (y > 750) {
          doc.addPage();
          y = 40;
        }

        doc.fillColor(primaryColor).font('Helvetica-Bold').fontSize(8);
        doc.text(`[${new Date(h.created_at).toLocaleString()}]`, 40, y);

        doc.fillColor(darkColor).font('Helvetica-Bold');
        doc.text(`${h.action.replace(/_/g, ' ')}`, 160, y);

        doc.font('Helvetica').fillColor(grayColor);
        doc.text(`by ${h.performed_by_name || 'User'} (${h.role})`, 270, y);

        if (h.note) {
          doc.font('Helvetica-Oblique').fillColor(darkColor);
          doc.text(`- "${h.note}"`, 390, y, { width: 165 });
        }

        y += 16;
      }

      // Finalize PDF stream
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
