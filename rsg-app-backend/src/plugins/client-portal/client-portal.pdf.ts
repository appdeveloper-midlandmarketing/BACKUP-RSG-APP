import PDFDocument from 'pdfkit';
import { MonthlyReportExportData } from './client-portal.excel';
import { ClientApprovedIncidentItem } from './types';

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

      doc.fillColor('#ffffff').fontSize(16).text('REGION SECURITY GUARDING', 55, 52, { characterSpacing: 1 });
      doc.fontSize(11).fillColor('#bdbdbd').text('Client Operations & Service Delivery Report', 55, 72);
      doc.fontSize(9).fillColor('#eb0505').text(`PERIOD: ${data.month}`, 420, 72, { align: 'right' });

      doc.moveDown(4);

      // Client Overview
      doc.fillColor('#333333').fontSize(12).text('Client Information', 40, 120);
      doc.strokeColor('#cccccc').lineWidth(1).moveTo(40, 135).lineTo(555, 135).stroke();

      doc.fontSize(10).fillColor('#555555')
        .text(`Client Name: `, 40, 145, { continued: true })
        .fillColor('#111111').text(data.clientName);

      doc.fillColor('#555555')
        .text(`Client Code: `, 40, 160, { continued: true })
        .fillColor('#111111').text(data.clientCode);

      doc.fillColor('#555555')
        .text(`Generated Date: `, 40, 175, { continued: true })
        .fillColor('#111111').text(`${new Date().toISOString().replace('T', ' ').substring(0, 19)} UTC`);

      doc.fontSize(9).fillColor('#eb0505')
        .text('Approved hours only', 40, 190);

      // Key Operational Metrics Card Grid
      const gridY = 208;
      const cardWidth = 120;
      const cardHeight = 65;

      const metrics = [
        { label: 'Approved Hours', value: `${data.totalHours.toFixed(1)} hrs`, color: '#eb0505' },
        { label: 'Completed Shifts', value: `${data.totalShifts}`, color: '#333333' },
        { label: 'Patrol Scans', value: `${data.totalPatrolScans}`, color: '#333333' },
        { label: 'Approved Incidents', value: `${data.totalIncidents}`, color: '#333333' },
      ];

      metrics.forEach((m, idx) => {
        const x = 40 + idx * (cardWidth + 11);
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

      // Table Header
      let curY = branchSectionY + 25;
      doc.rect(40, curY, 515, 20).fill('#333333');
      doc.fillColor('#ffffff').fontSize(8);
      doc.text('BRANCH NAME', 45, curY + 6);
      doc.text('HOURS DELIVERED', 240, curY + 6);
      doc.text('SHIFTS', 350, curY + 6);
      doc.text('PATROL SCANS', 420, curY + 6);
      doc.text('INCIDENTS', 495, curY + 6);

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
          doc.text(b.name.substring(0, 32), 45, curY + 6);
          doc.text(b.hours.toFixed(1), 240, curY + 6);
          doc.text(String(b.shifts), 350, curY + 6);
          doc.text(String(b.patrols), 420, curY + 6);
          doc.text(String(b.incidents), 495, curY + 6);
          curY += 20;
        });
      }

      // Mandatory Disclaimer Box
      curY += 20;
      doc.rect(40, curY, 515, 45).fillAndStroke('#fff5f5', '#fed7d7');
      doc.fillColor('#c53030').fontSize(8).text('OPERATIONAL AUDIT DISCLAIMER', 50, curY + 8);
      doc.fillColor('#742a2a').fontSize(8).text(
        'All patrol checkpoint scans confirm the physical presence and scan event recorded by the assigned officer at that checkpoint timestamp. A QR scan confirms the physical scan event, not all site or environmental conditions. Data is logged in UTC.',
        50,
        curY + 20,
        { width: 495 }
      );

      // Sign-off Footer
      doc.fontSize(8).fillColor('#999999').text(
        'Region Security Guarding Ltd • Confidential Client Operations Document • Powered by RSG Platform',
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
