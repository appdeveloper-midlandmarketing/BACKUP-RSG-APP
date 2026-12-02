const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');
const path = require('path');

const BASE_URL = 'http://127.0.0.1:4000';

async function run() {
  console.log('=== STARTING MOBILE LEAVE FLOW VERIFICATION TEST ===\n');

  // 1. Log in as Guard
  console.log('[1] Logging in as Guard (guard1@region.com)...');
  const guardLoginRes = await axios.post(`${BASE_URL}/auth/login`, {
    email: 'guard1@region.com',
    password: 'Guard123!',
    client_type: 'mobile',
  });
  const guardToken = guardLoginRes.data.data.accessToken;
  const guardUser = guardLoginRes.data.data.user;
  console.log(`✓ Guard logged in: ID = ${guardUser.id}, Name = ${guardUser.name}`);

  // 2. Log in as Admin/Manager
  console.log('\n[2] Logging in as Manager (admin@rsg.com)...');
  const adminLoginRes = await axios.post(`${BASE_URL}/auth/login`, {
    email: 'admin@rsg.com',
    password: 'admin@rsg.com',
  });
  const adminToken = adminLoginRes.data.data.accessToken;
  console.log('✓ Manager logged in.');

  const guardHeaders = { Authorization: `Bearer ${guardToken}` };
  const adminHeaders = { Authorization: `Bearer ${adminToken}` };

  // 3. Fetch Leave Types & Entitlements
  console.log('\n[3] Fetching Leave Types & Balances (GET /leave/types)...');
  const typesRes = await axios.get(`${BASE_URL}/leave/types`, { headers: guardHeaders });
  const types = typesRes.data.data;
  console.log(`✓ Retrieved ${types.length} leave types:`);
  types.forEach((t) => {
    const rem = t.balance?.remaining_days ?? (t.needs_balance ? 0 : 'Unlimited');
    console.log(`   - [${t.id}] ${t.label || t.name}: remaining = ${rem}, needs_balance = ${t.needs_balance}, attach_allowed = ${t.attachment_allowed}`);
  });

  const casualType = types.find((t) => t.name.includes('casual')) || types[0];
  const medicalType = types.find((t) => t.name.includes('medical') || t.attachment_allowed) || types[0];

  // 4. Test Apply Leave: Half Day
  console.log('\n[4] Testing Apply Leave: Half Day (0.5 day)...');
  const halfDayDate = '2026-12-08';
  const halfDayReqId = `req-mob-hd-${Date.now()}`;
  const halfDayPayload = {
    request_id: halfDayReqId,
    leave_type_id: casualType.id,
    start_date: halfDayDate,
    end_date: halfDayDate,
    is_half_day: true,
    half_day_period: 'morning',
    reason: 'Doctor appointment morning',
  };

  const halfDayRes = await axios.post(`${BASE_URL}/leave/requests`, halfDayPayload, { headers: guardHeaders });
  const halfDayLeave = halfDayRes.data.data;
  console.log(`✓ Half day leave created: #${halfDayLeave.request_number}, Days = ${halfDayLeave.days_count}, Status = ${halfDayLeave.status}`);
  if (halfDayLeave.days_count !== 0.5) throw new Error(`Expected 0.5 days, got ${halfDayLeave.days_count}`);

  // 5. Test Apply Leave: With Attachment (JPG/PNG/PDF)
  console.log('\n[5] Testing Apply Leave: With File Attachment...');
  const attachStartDate = '2026-12-14';
  const attachEndDate = '2026-12-15';
  const attachReqId = `req-mob-att-${Date.now()}`;

  // Create a dummy certificate file
  const testCertPath = path.join(__dirname, 'test_medical_cert.txt');
  fs.writeFileSync(testCertPath, 'MEDICAL CERTIFICATE - Guard excused on medical grounds.');

  const form = new FormData();
  form.append('request_id', attachReqId);
  form.append('leave_type_id', medicalType.id);
  form.append('start_date', attachStartDate);
  form.append('end_date', attachEndDate);
  form.append('reason', 'Severe flu with medical certificate');
  form.append('file', fs.createReadStream(testCertPath), {
    filename: 'medical_cert.pdf',
    contentType: 'application/pdf',
  });

  const attachRes = await axios.post(`${BASE_URL}/leave/requests`, form, {
    headers: {
      ...guardHeaders,
      ...form.getHeaders(),
    },
  });
  const attachLeave = attachRes.data.data;
  console.log(`✓ Leave with attachment created: #${attachLeave.request_number}, Days = ${attachLeave.days_count}`);
  console.log(`   Attachment URL = ${attachLeave.attachment_url}, Name = ${attachLeave.attachment_name}`);

  // 6. Test Overlapping Request
  console.log('\n[6] Testing Overlap Prevention (Trying to apply overlapping dates 2026-12-14)...');
  try {
    await axios.post(
      `${BASE_URL}/leave/requests`,
      {
        request_id: `req-mob-overlap-${Date.now()}`,
        leave_type_id: casualType.id,
        start_date: '2026-12-14',
        end_date: '2026-12-14',
        reason: 'Overlapping request test',
      },
      { headers: guardHeaders }
    );
    throw new Error('FAILED: Backend allowed overlapping leave request!');
  } catch (err) {
    if (err.response && err.response.status === 400 && err.response.data?.error?.code === 'LEAVE_OVERLAP') {
      console.log(`✓ Overlap correctly rejected with 400 LEAVE_OVERLAP: "${err.response.data.error.message}"`);
    } else {
      throw err;
    }
  }

  // 7. Manager Approves Half Day Request
  console.log('\n[7] Manager Approving Half Day Request...');
  const approveRes = await axios.post(
    `${BASE_URL}/leave/requests/${halfDayLeave.id}/approve`,
    { note: 'Approved half day for medical appointment' },
    { headers: adminHeaders }
  );
  console.log(`✓ Request approved: status = ${approveRes.data.data.status}`);

  // 8. Verify Status, Balance and Calendar /me/rota
  console.log('\n[8] Verifying Calendar /me/rota updates and Balance deduction...');
  const rotaRes = await axios.get(`${BASE_URL}/me/rota`, { headers: guardHeaders });
  const rotaData = rotaRes.data.data;
  console.log(`✓ /me/rota returned ${rotaData.rota.length} rota shifts and ${rotaData.leave_days?.length ?? 0} leave day items`);

  const approvedLeaveItem = rotaData.leave_days?.find((l) => l.id === halfDayLeave.id);
  if (!approvedLeaveItem) {
    throw new Error(`Expected approved leave ${halfDayLeave.id} in /me/rota leave_days!`);
  }
  console.log(`✓ Found leave entry in /me/rota: Type = ${approvedLeaveItem.leave_type_name}, Status = ${approvedLeaveItem.status}, Dates = ${JSON.stringify(approvedLeaveItem.dates)}`);

  // Check updated balances
  const updatedTypesRes = await axios.get(`${BASE_URL}/leave/types`, { headers: guardHeaders });
  const updatedCasual = updatedTypesRes.data.data.find((t) => t.id === casualType.id);
  console.log(`✓ Casual balance after approval: used = ${updatedCasual.balance?.used_days}, remaining = ${updatedCasual.balance?.remaining_days}`);

  // 9. Cancellation Test
  console.log('\n[9] Testing Guard Leave Cancellation...');
  const cancelDate = '2026-12-22';
  const cancelReqRes = await axios.post(
    `${BASE_URL}/leave/requests`,
    {
      request_id: `req-mob-cancel-${Date.now()}`,
      leave_type_id: casualType.id,
      start_date: cancelDate,
      end_date: cancelDate,
      reason: 'Personal errands',
    },
    { headers: guardHeaders }
  );
  const cancelTarget = cancelReqRes.data.data;
  console.log(`   Created temporary request #${cancelTarget.request_number} to cancel`);

  const cancelResult = await axios.post(
    `${BASE_URL}/leave/requests/${cancelTarget.id}/cancel`,
    { cancellation_reason: 'Changed my mind, will work shift' },
    { headers: guardHeaders }
  );
  console.log(`✓ Request cancelled: status = ${cancelResult.data.data.status}`);

  // Clean up scratch file
  if (fs.existsSync(testCertPath)) fs.unlinkSync(testCertPath);

  console.log('\n======================================================');
  console.log('✓ ALL MOBILE LEAVE FLOW VERIFICATION TESTS PASSED!');
  console.log('======================================================\n');
}

run().catch((err) => {
  console.error('Test execution failed:', err.response?.data || err.message);
  process.exit(1);
});
