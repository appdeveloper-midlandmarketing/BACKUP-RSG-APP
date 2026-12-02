const fs = require('fs');
const path = require('path');

const API_BASE = 'http://127.0.0.1:4000';

async function main() {
  console.log('--- STARTING OCCURRENCE BOOK END-TO-END VERIFICATION ---');

  // 1. Authenticate as Admin
  console.log('\n[1] Logging in as Admin...');
  const loginRes = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'admin@rsg.com',
      password: 'admin@rsg.com',
    }),
  });
  const loginData = await loginRes.json();
  if (!loginData.success) throw new Error('Login failed: ' + JSON.stringify(loginData));
  const adminToken = loginData.data.accessToken;
  const adminUser = loginData.data.user;
  console.log(`✓ Admin logged in: ${adminUser.name} (${adminUser.id})`);

  // 2. Fetch Entry Types from Server (not hardcoded)
  console.log('\n[2] Fetching Occurrence Entry Types from server...');
  const typesRes = await fetch(`${API_BASE}/occurrence-book/settings/types`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  const typesData = await typesRes.json();
  const types = typesData.data;
  console.log(`✓ Retrieved ${types.length} entry types from server:`, types.map((t) => t.key).join(', '));
  if (types.length === 0) throw new Error('Expected entry types from server');

  // 3. Add an Entry with a Photo Attachment
  console.log('\n[3] Adding a new Occurrence Log Entry with photo attachment...');
  const testBranchId = 'branch-hq-001';

  const form = new FormData();
  form.append('branch_id', testBranchId);
  form.append('type', 'visitor');
  const nowIso = new Date().toISOString();
  form.append('time_of_event', nowIso);
  form.append('narrative', 'Contractor arrived at Main Gate for fire panel inspection. Badge #108 issued.');
  form.append('request_id', `req-test-e2e-${Date.now()}`);

  const blob = new Blob(['FAKE_JPEG_IMAGE_CONTENT_FOR_TESTING_E2E'], { type: 'image/jpeg' });
  form.append('files', blob, 'test_badge.jpg');

  const createEntryRes = await fetch(`${API_BASE}/occurrence-book/entries`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${adminToken}`,
    },
    body: form,
  });
  const createEntryData = await createEntryRes.json();
  if (!createEntryData.success) throw new Error('Create entry failed: ' + JSON.stringify(createEntryData));

  const entry = createEntryData.data;
  console.log(`✓ Entry created successfully! OB Number: ${entry.entry_number}, ID: ${entry.id}, Version: ${entry.version}`);
  console.log(`✓ Attachments count: ${entry.attachments ? entry.attachments.length : 0}`);
  if (!entry.attachments || entry.attachments.length === 0) {
    throw new Error('Expected attachment on created entry');
  }

  // 4. Verify Entry visible in Web Portal / List view
  console.log('\n[4] Querying Entry List as Web Portal does...');
  const listRes = await fetch(`${API_BASE}/occurrence-book/entries?branch_id=${testBranchId}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  const listData = await listRes.json();
  const entriesList = listData.data.entries;
  const foundInList = entriesList.find((e) => e.id === entry.id);
  if (!foundInList) throw new Error('Created entry was not found in branch entries list');
  console.log(`✓ Found entry in web portal list query: ${foundInList.entry_number} with ${foundInList.attachments.length} attachment(s)`);

  // 5. Correct the Entry with a Reason (Immutable versioning)
  console.log('\n[5] Submitting correction (creating immutable v2 revision)...');
  const corrForm = new FormData();
  corrForm.append('correction_reason', 'Corrected badge number from #108 to #110 after badge safe reconciliation');
  corrForm.append('narrative', 'Contractor arrived at Main Gate for fire panel inspection. Badge #110 issued.');
  corrForm.append('type', 'visitor');
  corrForm.append('request_id', `req-corr-e2e-${Date.now()}`);

  const corrRes = await fetch(`${API_BASE}/occurrence-book/entries/${entry.id}/corrections`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${adminToken}`,
    },
    body: corrForm,
  });
  const corrData = await corrRes.json();
  if (!corrData.success) throw new Error('Correction failed: ' + JSON.stringify(corrData));

  const correctedEntry = corrData.data;
  console.log(`✓ Correction submitted! Version is now: v${correctedEntry.version}`);
  if (correctedEntry.version !== 2) throw new Error('Expected entry version to be 2');

  // Verify version history
  const detailRes = await fetch(`${API_BASE}/occurrence-book/entries/${entry.id}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  const detailData = await detailRes.json();
  const detailed = detailData.data;
  console.log(`✓ Entry detail loaded with ${detailed.versions.length} versions in audit history:`);
  detailed.versions.forEach((v) => {
    console.log(`   - v${v.version_number}: "${v.narrative}" (Reason: ${v.correction_reason}, Editor: ${v.author_name})`);
  });
  if (detailed.versions.length < 2) throw new Error('Expected at least 2 versions in audit history');

  // 6. Shift Handover flow: Outgoing Guard Submits Handover
  console.log('\n[6] Outgoing Guard initiates Shift Handover with checklist & outstanding actions...');
  const handoverPayload = {
    branch_id: testBranchId,
    notes: 'Keys in locker 2. Night contractor on site until 22:00. CCTV monitors checked.',
    ack_deadline_minutes: 60,
    request_id: `req-ho-e2e-${Date.now()}`,
    checklist: [
      { title: 'Perimeter gates padlocked and verified', completed: true, notes: 'East gate checked' },
      { title: 'Key register reconciled and locked in safe', completed: true },
      { title: 'Two-way radios docked and charging', completed: true },
    ],
    outstanding_actions: [
      { description: 'Escort contractor off site at 22:00', priority: 'high', status: 'open' },
    ],
  };

  const createHoRes = await fetch(`${API_BASE}/occurrence-book/handovers`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(handoverPayload),
  });
  const createHoData = await createHoRes.json();
  if (!createHoData.success) throw new Error('Create handover failed: ' + JSON.stringify(createHoData));

  const handover = createHoData.data;
  console.log(`✓ Handover created! Number: ${handover.handover_number}, Status: ${handover.status}`);
  if (handover.status !== 'pending') throw new Error('Expected handover status to be pending');

  // 7. Incoming Guard Acknowledges Handover
  console.log('\n[7] Incoming Guard reviews and acknowledges Handover...');
  const ackRes = await fetch(`${API_BASE}/occurrence-book/handovers/${handover.id}/acknowledge`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      acknowledgment_notes: 'Handover received. All keys and radio equipment verified in order.',
      request_id: `req-ack-e2e-${Date.now()}`,
    }),
  });
  const ackData = await ackRes.json();
  if (!ackData.success) throw new Error('Acknowledge handover failed: ' + JSON.stringify(ackData));

  const ackHandover = ackData.data;
  console.log(`✓ Handover acknowledged! Status: ${ackHandover.status}, AcknowledgedAt: ${ackHandover.acknowledged_at}`);
  if (ackHandover.status !== 'acknowledged') throw new Error('Expected handover status to be acknowledged');

  console.log('\n========================================');
  console.log('✅ ALL OCCURRENCE BOOK E2E FLOWS PASSED!');
  console.log('========================================\n');
}

main().catch((err) => {
  console.error('❌ E2E Test Failed:', err);
  process.exit(1);
});
