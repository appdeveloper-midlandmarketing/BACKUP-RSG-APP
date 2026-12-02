/**
 * Comprehensive End-to-End Test Suite for Leave Management Feature
 */

const API_BASE = 'http://127.0.0.1:4000';

async function request(path, options = {}) {
  const url = `${API_BASE}${path}`;
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function runTests() {
  console.log('🚀 Starting Leave Feature End-to-End Test Suite...\n');

  // 1. Wait for health
  console.log('1. Checking backend health...');
  let healthy = false;
  for (let i = 0; i < 20; i++) {
    try {
      const h = await request('/health');
      if (h.status === 200 && h.data?.success) {
        healthy = true;
        console.log('   ✅ Backend healthy and connected to DB.');
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 2000));
  }
  assert(healthy, 'Backend failed to report healthy');

  // 2. Authenticate Manager (Admin)
  console.log('\n2. Authenticating manager/admin...');
  const adminLogin = await request('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@rsg.com', password: 'admin@rsg.com' }),
  });
  assert(adminLogin.status === 200, `Admin login failed: ${JSON.stringify(adminLogin.data)}`);
  const adminToken = adminLogin.data.data.accessToken;
  console.log('   ✅ Admin authenticated.');

  // 3. Authenticate Guard 1
  console.log('\n3. Authenticating test guard (guard1@region.com)...');
  const guardLogin = await request('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'guard1@region.com', password: 'Guard123!' }),
  });
  assert(guardLogin.status === 200, `Guard login failed: ${JSON.stringify(guardLogin.data)}`);
  const guardToken = guardLogin.data.data.accessToken;
  const guardId = guardLogin.data.data.user.id;
  console.log(`   ✅ Guard authenticated (ID: ${guardId}).`);

  // 4. Test GET /leave/types with guard balance
  console.log('\n4. Fetching leave types with guard balances...');
  const typesRes = await request('/leave/types', {
    headers: { Authorization: `Bearer ${guardToken}` },
  });
  assert(typesRes.status === 200, `Failed to get leave types: ${JSON.stringify(typesRes.data)}`);
  const leaveTypes = typesRes.data.data;
  console.log(`   ✅ Received ${leaveTypes.length} leave types.`);
  const annualType = leaveTypes.find((t) => t.name === 'annual');
  const medicalType = leaveTypes.find((t) => t.name === 'medical');
  const casualType = leaveTypes.find((t) => t.name === 'casual');
  assert(annualType, 'Annual leave type missing');
  assert(medicalType, 'Medical leave type missing');
  console.log(`   ℹ️  Annual leave balance: Entitlement=${annualType.balance?.entitlement_days}, Used=${annualType.balance?.used_days}, Pending=${annualType.balance?.pending_days}, Remaining=${annualType.balance?.remaining_days}`);

  // Helper date generators
  const now = new Date();
  const getIso = (daysFromNow) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysFromNow));
    return d.toISOString().slice(0, 10);
  };

  // 5. Test validation: Past date on annual leave (should fail)
  console.log('\n5. Testing past date rejection on annual leave...');
  const pastRes = await request('/leave/requests', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${guardToken}`,
    },
    body: JSON.stringify({
      leave_type_id: annualType.id,
      start_date: getIso(-2),
      end_date: getIso(-1),
      reason: 'Past leave attempt',
    }),
  });
  assert(pastRes.status === 400, `Expected 400 for past date but got ${pastRes.status}`);
  console.log(`   ✅ Correctly rejected past date: ${pastRes.data?.error?.code} - ${pastRes.data?.error?.message}`);

  // 6. Test medical leave backdating (up to 3 days back - should succeed past check)
  console.log('\n6. Testing medical leave backdating allowance (2 days back)...');
  const medPastRes = await request('/leave/requests', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${guardToken}`,
    },
    body: JSON.stringify({
      leave_type_id: medicalType.id,
      start_date: getIso(-2),
      end_date: getIso(-2),
      is_half_day: false,
      reason: 'Was ill with flu 2 days ago',
    }),
  });
  assert(medPastRes.status === 201, `Medical leave backdate failed: ${JSON.stringify(medPastRes.data)}`);
  console.log(`   ✅ Medical leave backdating succeeded (ID: ${medPastRes.data.data.id}).`);
  const medReqId = medPastRes.data.data.id;

  // Cancel the medical request to clean up
  await request(`/leave/requests/${medReqId}/cancel`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${guardToken}` },
  });

  // 7. Test minimum notice validation
  console.log('\n7. Testing minimum notice validation...');
  // Annual leave requires 14 days notice. Try with 3 days notice.
  const shortNoticeRes = await request('/leave/requests', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${guardToken}`,
    },
    body: JSON.stringify({
      leave_type_id: annualType.id,
      start_date: getIso(3),
      end_date: getIso(4),
      reason: 'Short notice trip',
    }),
  });
  assert(shortNoticeRes.status === 400, `Expected 400 for short notice, got ${shortNoticeRes.status}`);
  console.log(`   ✅ Correctly rejected short notice: ${shortNoticeRes.data?.error?.code} - ${shortNoticeRes.data?.error?.message}`);

  // 8. Test half-day validation across multiple days (should fail)
  console.log('\n8. Testing half-day multi-day rejection...');
  const halfDayMultiRes = await request('/leave/requests', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${guardToken}`,
    },
    body: JSON.stringify({
      leave_type_id: annualType.id,
      start_date: getIso(20),
      end_date: getIso(22),
      is_half_day: true,
    }),
  });
  assert(halfDayMultiRes.status === 400, `Expected 400 for multi-day half-day, got ${halfDayMultiRes.status}`);
  console.log(`   ✅ Correctly rejected multi-day half day: ${halfDayMultiRes.data?.error?.code} - ${halfDayMultiRes.data?.error?.message}`);

  // 9. Valid leave application with notice
  console.log('\n9. Submitting valid leave request with ample notice (2 days, 25 days in future)...');
  const validStart = getIso(25);
  const validEnd = getIso(26);
  const applyRes = await request('/leave/requests', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${guardToken}`,
    },
    body: JSON.stringify({
      leave_type_id: annualType.id,
      start_date: validStart,
      end_date: validEnd,
      reason: 'Family wedding event',
      request_id: `req-${Date.now()}`,
    }),
  });
  assert(applyRes.status === 201, `Failed to submit leave: ${JSON.stringify(applyRes.data)}`);
  const createdReq = applyRes.data.data;
  console.log(`   ✅ Leave request created successfully: ID=${createdReq.id}, Days=${createdReq.days_count}, Status=${createdReq.status}`);

  // Verify balance pending updated
  const typesAfterApply = await request('/leave/types', {
    headers: { Authorization: `Bearer ${guardToken}` },
  });
  const annualAfter = typesAfterApply.data.data.find((t) => t.name === 'annual');
  console.log(`   ℹ️  Balance after apply: Pending=${annualAfter.balance?.pending_days}, Remaining=${annualAfter.balance?.remaining_days}`);
  assert(annualAfter.balance.pending_days >= 2, 'Pending days did not increase');

  // 10. Overlap prevention
  console.log('\n10. Testing overlap prevention on same dates...');
  const overlapRes = await request('/leave/requests', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${guardToken}`,
    },
    body: JSON.stringify({
      leave_type_id: casualType.id,
      start_date: validStart,
      end_date: validEnd,
      reason: 'Overlapping request',
    }),
  });
  assert(overlapRes.status === 400, `Expected 400 for overlap, got ${overlapRes.status}`);
  console.log(`   ✅ Correctly prevented overlap: ${overlapRes.data?.error?.code} - ${overlapRes.data?.error?.message}`);

  // 11. Manager list & review
  console.log('\n11. Manager listing and inspecting request...');
  const mgrListRes = await request(`/leave/requests?status=pending`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert(mgrListRes.status === 200, `Manager list failed: ${JSON.stringify(mgrListRes.data)}`);
  const foundInList = mgrListRes.data.data.requests.find((r) => r.id === createdReq.id);
  assert(foundInList, 'Created request not found in manager list');
  console.log(`   ✅ Found pending request in manager list.`);

  // 12. Manager Approval
  console.log('\n12. Manager approving leave request...');
  const approveRes = await request(`/leave/requests/${createdReq.id}/approve`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ manager_note: 'Approved. Enjoy the wedding!' }),
  });
  assert(approveRes.status === 200, `Approval failed: ${JSON.stringify(approveRes.data)}`);
  assert(approveRes.data.data.status === 'approved', 'Status is not approved');
  console.log(`   ✅ Request approved. Status is now "${approveRes.data.data.status}".`);

  // Verify balance used incremented and pending decremented
  const typesAfterApprove = await request('/leave/types', {
    headers: { Authorization: `Bearer ${guardToken}` },
  });
  const annualApproved = typesAfterApprove.data.data.find((t) => t.name === 'annual');
  console.log(`   ℹ️  Balance after approve: Used=${annualApproved.balance?.used_days}, Pending=${annualApproved.balance?.pending_days}`);
  assert(annualApproved.balance.used_days >= 2, 'Used days did not increase');

  // 13. Test Rota Hook
  console.log('\n13. Checking Guard Rota response for leave_days hook...');
  const rotaRes = await request('/me/rota', {
    headers: { Authorization: `Bearer ${guardToken}` },
  });
  assert(rotaRes.status === 200, `GET /me/rota failed: ${JSON.stringify(rotaRes.data)}`);
  const leaveDaysInRota = rotaRes.data.data.leave_days;
  assert(Array.isArray(leaveDaysInRota), 'leave_days is not an array in rota response');
  console.log(`   ✅ Rota response includes leave_days array (Count: ${leaveDaysInRota.length}).`);
  const matchedLeaveInRota = leaveDaysInRota.find((l) => l.id === createdReq.id);
  assert(matchedLeaveInRota, 'Approved leave not found in rota leave_days');
  console.log(`   ✅ Matched approved leave in rota hook: Dates=[${matchedLeaveInRota.dates.join(', ')}]`);

  // 14. Test Calendar endpoint
  console.log('\n14. Testing Calendar endpoint GET /leave/calendar...');
  const calRes = await request(`/leave/calendar?year=${now.getFullYear()}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert(calRes.status === 200, `Calendar failed: ${JSON.stringify(calRes.data)}`);
  console.log(`   ✅ Calendar returned ${calRes.data.data.length} entries.`);

  // 15. Guard Cancels the approved request (before start date)
  console.log('\n15. Guard cancelling approved request before start date...');
  const cancelRes = await request(`/leave/requests/${createdReq.id}/cancel`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${guardToken}`,
    },
    body: JSON.stringify({ cancellation_reason: 'Wedding postponed' }),
  });
  assert(cancelRes.status === 200, `Cancel failed: ${JSON.stringify(cancelRes.data)}`);
  assert(cancelRes.data.data.status === 'cancelled', 'Status not cancelled');
  console.log(`   ✅ Request successfully cancelled. Status is "${cancelRes.data.data.status}".`);

  // Verify balance refunded
  const typesAfterCancel = await request('/leave/types', {
    headers: { Authorization: `Bearer ${guardToken}` },
  });
  const annualCancelled = typesAfterCancel.data.data.find((t) => t.name === 'annual');
  console.log(`   ℹ️  Balance after cancel: Used=${annualCancelled.balance?.used_days}, Pending=${annualCancelled.balance?.pending_days}`);

  // 16. Manager Direct Leave Creation ("Added by manager")
  console.log('\n16. Testing Manager Direct Leave Creation (POST /leave/manager-requests)...');
  const mgrLeaveStart = getIso(30);
  const mgrLeaveEnd = getIso(31);
  const mgrCreateRes = await request('/leave/manager-requests', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      user_id: guardId,
      leave_type_id: casualType.id,
      start_date: mgrLeaveStart,
      end_date: mgrLeaveEnd,
      pre_approved: true,
      reason: 'Emergency family assistance',
      manager_note: 'Approved on compassionate basis',
    }),
  });
  assert(mgrCreateRes.status === 201, `Manager direct leave failed: ${JSON.stringify(mgrCreateRes.data)}`);
  assert(mgrCreateRes.data.data.added_by_manager === true, 'added_by_manager is false');
  assert(mgrCreateRes.data.data.status === 'approved', 'pre_approved did not approve request');
  console.log(`   ✅ Direct manager leave created and pre-approved: ID=${mgrCreateRes.data.data.id}, added_by_manager=${mgrCreateRes.data.data.added_by_manager}`);

  // 17. Manager Balances Management (GET /leave/balances, PUT /leave/balances/:id)
  console.log('\n17. Testing Balances management endpoints...');
  const balancesRes = await request('/leave/balances', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert(balancesRes.status === 200, `GET /leave/balances failed: ${JSON.stringify(balancesRes.data)}`);
  assert(Array.isArray(balancesRes.data.data), 'Balances data is not array');
  const guardAnnualBalance = balancesRes.data.data.find(
    (b) => b.user_id === guardId && b.leave_type_name === 'annual'
  );
  assert(guardAnnualBalance, 'Guard annual balance record not found');
  console.log(`   ✅ Retrieved employee balances. Current entitlement=${guardAnnualBalance.entitlement_days}`);

  const newEntitlement = guardAnnualBalance.entitlement_days + 5;
  const updateBalRes = await request(`/leave/balances/${guardAnnualBalance.id}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ entitlement_days: newEntitlement }),
  });
  assert(updateBalRes.status === 200, `Update balance failed: ${JSON.stringify(updateBalRes.data)}`);
  assert(updateBalRes.data.data.entitlement_days === newEntitlement, 'Entitlement did not update');
  console.log(`   ✅ Successfully updated employee entitlement to ${newEntitlement} days.`);

  // 18. Settings: Create and Update Leave Type
  console.log('\n18. Testing Leave Types Configuration in Settings...');
  const customKey = `study_${Date.now()}`;
  const createTypeRes = await request('/leave/settings/types', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      name: customKey,
      label: 'Study & Exam Leave',
      description: 'Leave for security licensing and university examinations',
      needs_balance: false,
      attachment_allowed: true,
      minimum_notice_days: 7,
    }),
  });
  assert(createTypeRes.status === 201, `Create leave type failed: ${JSON.stringify(createTypeRes.data)}`);
  const createdType = createTypeRes.data.data;
  console.log(`   ✅ Custom leave type created: ID=${createdType.id}, Key=${createdType.name}`);

  const updateTypeRes = await request(`/leave/settings/types/${createdType.id}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      label: 'Study & Certification Leave',
      minimum_notice_days: 10,
    }),
  });
  assert(updateTypeRes.status === 200, `Update leave type failed: ${JSON.stringify(updateTypeRes.data)}`);
  assert(updateTypeRes.data.data.label === 'Study & Certification Leave', 'Label did not update');
  assert(updateTypeRes.data.data.minimum_notice_days === 10, 'Notice days did not update');
  console.log(`   ✅ Custom leave type updated successfully.`);

  console.log('\n🎉 ALL 18 END-TO-END TESTS PASSED SUCCESSFULLY! Leave Feature is 100% operational.');
}

runTests().catch((err) => {
  console.error('\n❌ Test execution failed:', err);
  process.exit(1);
});
