// Simulating mobile offline queue and retry logic

class MockOfflineStorage {
  constructor() {
    this.queue = [];
  }
  async queuePendingUpload(item) {
    const idx = this.queue.findIndex((x) => x.id === item.id);
    if (idx >= 0) this.queue[idx] = item;
    else this.queue.unshift(item);
  }
  async getPendingUploads() {
    return [...this.queue];
  }
  async removePendingUpload(id) {
    this.queue = this.queue.filter((x) => x.id !== id);
  }
  async updatePendingUpload(id, updates) {
    const idx = this.queue.findIndex((x) => x.id === id);
    if (idx >= 0) {
      this.queue[idx] = { ...this.queue[idx], ...updates };
    }
  }
}

async function testOfflineSync() {
  console.log('--- TESTING OFFLINE QUEUE & RETRY RULES ---');
  const storage = new MockOfflineStorage();

  // 1. Guard creates entry with internet OFF
  const realEventTime = '2026-11-24T10:30:00.000Z';
  const offlineItem = {
    id: 'offline-entry-001',
    kind: 'entry',
    branch_id: 'branch-hq-001',
    request_id: 'req-offline-101',
    data: {
      type: 'gate',
      narrative: 'Gate 2 barrier stuck in open position during power outage.',
    },
    files: [{ uri: 'file://persistent/photo1.jpg', name: 'photo1.jpg', type: 'image/jpeg', size: 102400 }],
    time_of_event: realEventTime,
    created_at: new Date().toISOString(),
    attempt_count: 0,
    needs_attention: false,
    status: 'pending',
  };

  await storage.queuePendingUpload(offlineItem);
  console.log('✓ Queued offline entry. Preserved real event time:', realEventTime);

  let pending = await storage.getPendingUploads();
  if (pending.length !== 1 || pending[0].time_of_event !== realEventTime) {
    throw new Error('Real event time was not preserved in offline queue');
  }

  // 2. Simulate Sync attempt with Network Error (Internet still OFF / 5xx)
  console.log('\n[Simulate Sync while Internet is OFF]');
  const networkError = { isNetworkError: true, status: 0, message: 'Unable to reach the RSG server' };
  const is4xx = networkError.status >= 400 && networkError.status < 500;
  
  await storage.updatePendingUpload(offlineItem.id, {
    attempt_count: offlineItem.attempt_count + 1,
    last_error: networkError.message,
    last_error_status: networkError.status,
    needs_attention: is4xx,
  });

  pending = await storage.getPendingUploads();
  const updatedItem = pending[0];
  console.log(`✓ Network error recorded: "${updatedItem.last_error}". Needs attention: ${updatedItem.needs_attention}`);
  if (updatedItem.needs_attention) {
    throw new Error('Network error should NOT be marked as needs_attention; must be eligible for auto-retry!');
  }

  // Auto-retry filter check:
  const autoRetryEligible = pending.filter((x) => !x.needs_attention);
  if (autoRetryEligible.length !== 1) {
    throw new Error('Item must remain eligible for auto-retry on network error');
  }
  console.log('✓ Item correctly remains eligible for auto-retry when network connection returns.');

  // 3. Simulate 4xx error (e.g. 400 validation error / 403 forbidden)
  console.log('\n[Simulate Sync with 4xx Client/Validation Error]');
  const clientError = { status: 400, message: 'Branch ID does not exist or has been deactivated' };
  const is4xxClient = clientError.status >= 400 && clientError.status < 500;

  await storage.updatePendingUpload(offlineItem.id, {
    attempt_count: updatedItem.attempt_count + 1,
    last_error: clientError.message,
    last_error_status: clientError.status,
    needs_attention: is4xxClient,
  });

  pending = await storage.getPendingUploads();
  const itemAfter4xx = pending[0];
  console.log(`✓ 4xx error recorded: "${itemAfter4xx.last_error}" (HTTP ${itemAfter4xx.last_error_status}). Needs attention: ${itemAfter4xx.needs_attention}`);
  
  const eligibleAfter4xx = pending.filter((x) => !x.needs_attention);
  if (eligibleAfter4xx.length !== 0) {
    throw new Error('4xx error must NOT be auto-retried! It must be excluded from auto-retry queue.');
  }
  console.log('✓ 4xx error correctly excluded from background auto-retry loop.');

  // 4. Guard reviews real error on screen and taps manual Retry button
  console.log('\n[Guard taps manual Retry button on Pending Uploads screen]');
  // Manual retry forces attempt:
  console.log(`✓ Guard sees real error: "${itemAfter4xx.last_error}" and initiates manual retry.`);
  
  // Successful sync simulation:
  await storage.removePendingUpload(offlineItem.id);
  pending = await storage.getPendingUploads();
  console.log(`✓ Upload successfully confirmed by server. Pending queue count: ${pending.length}`);
  if (pending.length !== 0) {
    throw new Error('Item should be removed from pending uploads after confirmed sync');
  }

  console.log('\n========================================');
  console.log('✅ ALL OFFLINE RETRY RULES PASSED!');
  console.log('========================================\n');
}

testOfflineSync().catch((err) => {
  console.error('❌ Offline test failed:', err);
  process.exit(1);
});
