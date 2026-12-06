const http = require('http');

const SERVER_HOST = 'localhost';
const SERVER_PORT = 3000;
const CONCURRENT_CLIENTS = 120; // More than 100 concurrent clients as requested

const sampleQueries = [
  { trackingNumber: '2203', phone: '771732364' },
  { trackingNumber: '2202', phone: '777506778' },
  { trackingNumber: '2201', phone: '782155547' },
  { trackingNumber: '2200', phone: '770000000' },
  { trackingNumber: 'TS202688921', phone: '770123456' },
];

function makeRequest(options, postData = null) {
  return new Promise((resolve) => {
    const startTime = process.hrtime.bigint();
    const req = http.request(
      {
        host: SERVER_HOST,
        port: SERVER_PORT,
        timeout: 10000,
        ...options,
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          const endTime = process.hrtime.bigint();
          const durationMs = Number(endTime - startTime) / 1e6;
          resolve({
            success: res.statusCode >= 200 && res.statusCode < 400,
            statusCode: res.statusCode,
            durationMs,
            bytes: Buffer.byteLength(body),
          });
        });
      }
    );

    req.on('error', (err) => {
      const endTime = process.hrtime.bigint();
      const durationMs = Number(endTime - startTime) / 1e6;
      resolve({
        success: false,
        statusCode: 0,
        error: err.message,
        durationMs,
        bytes: 0,
      });
    });

    req.on('timeout', () => {
      req.destroy();
      const endTime = process.hrtime.bigint();
      const durationMs = Number(endTime - startTime) / 1e6;
      resolve({
        success: false,
        statusCode: 408,
        error: 'Timeout (10s)',
        durationMs,
        bytes: 0,
      });
    });

    if (postData) {
      req.write(postData);
    }
    req.end();
  });
}

function calculateStats(latencies) {
  if (latencies.length === 0) return { min: 0, max: 0, avg: 0, p50: 0, p90: 0, p95: 0, p99: 0 };
  const sorted = [...latencies].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, val) => acc + val, 0);
  const avg = sum / sorted.length;
  const p50 = sorted[Math.floor(sorted.length * 0.5)];
  const p90 = sorted[Math.floor(sorted.length * 0.9)];
  const p95 = sorted[Math.floor(sorted.length * 0.95)];
  const p99 = sorted[Math.floor(sorted.length * 0.99)];
  return {
    min: sorted[0],
    max: sorted[sorted.length - 1],
    avg,
    p50,
    p90,
    p95,
    p99,
  };
}

async function runScenario(scenarioName, requestFactory, count) {
  console.log(`\n======================================================`);
  console.log(`🚀 بدء السيناريو: [${scenarioName}] مع ${count} عميل متزامن بنفس اللحظة...`);
  console.log(`======================================================`);

  const wallClockStart = Date.now();
  const promises = [];

  for (let i = 0; i < count; i++) {
    const { options, data } = requestFactory(i);
    promises.push(makeRequest(options, data));
  }

  const results = await Promise.all(promises);
  const wallClockDurationSec = (Date.now() - wallClockStart) / 1000;

  const successful = results.filter((r) => r.success);
  const failed = results.filter((r) => !r.success);
  const latencies = results.map((r) => r.durationMs);
  const stats = calculateStats(latencies);
  const rps = (results.length / wallClockDurationSec).toFixed(1);
  const totalBytes = results.reduce((acc, r) => acc + r.bytes, 0);

  console.log(`✔️ عدد العملاء المتزامنين: ${count} عميل`);
  console.log(`✔️ العمليات الناجحة: ${successful.length} / ${count} (${((successful.length / count) * 100).toFixed(1)}%)`);
  console.log(`❌ العمليات الفاشلة: ${failed.length}`);
  console.log(`⏱️ الزمن الإجمالي لإنهاء جميع الـ ${count} عميل: ${wallClockDurationSec.toFixed(3)} ثانية`);
  console.log(`⚡ معدل المعالجة (RPS / Throughput): ${rps} طلب/ثانية`);
  console.log(`📊 تفاصيل سرعة الاستجابة (Latency):`);
  console.log(`   - أسرع استجابة (Min):   ${stats.min.toFixed(2)} ms`);
  console.log(`   - المتوسط العام (Avg):    ${stats.avg.toFixed(2)} ms`);
  console.log(`   - الوسيط (Median / P50): ${stats.p50.toFixed(2)} ms`);
  console.log(`   - شريحة 90% (P90):      ${stats.p90.toFixed(2)} ms`);
  console.log(`   - شريحة 95% (P95):      ${stats.p95.toFixed(2)} ms`);
  console.log(`   - شريحة 99% (P99):      ${stats.p99.toFixed(2)} ms`);
  console.log(`   - أبطأ استجابة (Max):   ${stats.max.toFixed(2)} ms`);
  console.log(`📦 إجمالي البيانات المنقولة: ${(totalBytes / 1024).toFixed(1)} KB`);

  return {
    scenarioName,
    count,
    successful: successful.length,
    failed: failed.length,
    rps,
    durationSec: wallClockDurationSec,
    stats,
  };
}

async function main() {
  console.log('🏁 بدء فحص واختبار ضغط الدخول لـ TOP STORE (Concurrency Stress Test)...');
  console.log(`🌐 الخادم المستهدف: http://${SERVER_HOST}:${SERVER_PORT}`);

  const report = [];

  // Scenario 1: 120 concurrent clients opening the site homepage (GET /)
  const sc1 = await runScenario(
    'دخول 120 عميل في نفس اللحظة للصفحة الرئيسية (Page Load HTML/SPA)',
    () => ({
      options: {
        path: '/',
        method: 'GET',
        headers: { 'User-Agent': 'TopStoreLoadTester/1.0' },
      },
    }),
    CONCURRENT_CLIENTS
  );
  report.push(sc1);

  // Scenario 2: 120 concurrent clients fetching configuration & settings
  const sc2 = await runScenario(
    'طلب 120 عميل متزامن لإعدادات المتجر والتطبيق (/api/settings & /api/config)',
    (i) => ({
      options: {
        path: i % 2 === 0 ? '/api/settings' : '/api/config',
        method: 'GET',
        headers: { 'User-Agent': 'TopStoreLoadTester/1.0' },
      },
    }),
    CONCURRENT_CLIENTS
  );
  report.push(sc2);

  // Scenario 3: 120 concurrent clients tracking shipments simultaneously (POST /api/track)
  const sc3 = await runScenario(
    'استعلام وتتبع 120 عميل لشحناتهم في نفس الثانية (POST /api/track)',
    (i) => {
      const q = sampleQueries[i % sampleQueries.length];
      const payload = JSON.stringify(q);
      return {
        options: {
          path: '/api/track',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(payload),
            'User-Agent': 'TopStoreLoadTester/1.0',
          },
        },
        data: payload,
      };
    },
    CONCURRENT_CLIENTS
  );
  report.push(sc3);

  // Scenario 4: Extreme Stress Burst - 200 concurrent mixed clients in 1 single burst
  const sc4 = await runScenario(
    'اختبار الذروة القصوى (Burst Stress Test) مع 200 عميل متزامن',
    (i) => {
      if (i % 3 === 0) {
        const q = sampleQueries[i % sampleQueries.length];
        const payload = JSON.stringify(q);
        return {
          options: {
            path: '/api/track',
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
          },
          data: payload,
        };
      } else if (i % 3 === 1) {
        return {
          options: { path: '/api/shipments', method: 'GET' },
        };
      } else {
        return {
          options: { path: '/', method: 'GET' },
        };
      }
    },
    200
  );
  report.push(sc4);

  console.log('\n======================================================');
  console.log('📋 النتيجة والتقييم النهائي لفحص السرعة والضغط:');
  console.log('======================================================');
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error('Fatal error in stress test:', err);
});
