#!/usr/bin/env node
/**
 * TutorConnect Load & Stress Test Runner (Zero external dependencies, Node 20+)
 *
 * Usage:
 *   node scripts/load-test.mjs
 *   node scripts/load-test.mjs --profile phone --target http://127.0.0.1:3001
 *   node scripts/load-test.mjs --profile stress --vus 40 --duration 30
 *   node scripts/load-test.mjs --profile phone --target https://suachua.cv --json load-report.json
 */

import { writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';

const PROFILES = {
  smoke: {
    vus: 5,
    durationSec: 10,
    maxErrorRatePct: 1,
    maxP95Ms: 800,
    mode: 'constant',
  },
  phone: {
    vus: 15,
    durationSec: 30,
    maxErrorRatePct: 1,
    maxP95Ms: 1500,
    mode: 'constant',
  },
  stress: {
    vus: 50,
    durationSec: 30,
    maxErrorRatePct: 2,
    maxP95Ms: 2500,
    mode: 'constant',
  },
  spike: {
    vus: 50,
    durationSec: 30,
    maxErrorRatePct: 3,
    maxP95Ms: 3000,
    mode: 'spike',
  },
};

function parseArgs(argv) {
  const args = {
    target: 'http://127.0.0.1:3001',
    profile: 'smoke',
    vus: null,
    duration: null,
    timeoutMs: 10_000,
    jsonOut: null,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const next = argv[i + 1];
    if (token === '--target' && next) {
      args.target = next.replace(/\/+$/, '');
      i += 1;
    } else if (token === '--profile' && next) {
      args.profile = next;
      i += 1;
    } else if (token === '--vus' && next) {
      args.vus = Math.max(1, Number.parseInt(next, 10) || 1);
      i += 1;
    } else if (token === '--duration' && next) {
      args.duration = Math.max(1, Number.parseInt(next, 10) || 10);
      i += 1;
    } else if (token === '--timeout' && next) {
      args.timeoutMs = Math.max(1000, Number.parseInt(next, 10) || 10_000);
      i += 1;
    } else if (token === '--json' && next) {
      args.jsonOut = next;
      i += 1;
    } else if (token === '--help' || token === '-h') {
      console.log(`TutorConnect Load Test Runner
Options:
  --target <url>       Base URL (default: http://127.0.0.1:3001)
  --profile <name>     smoke | phone | stress | spike (default: smoke)
  --vus <number>       Override virtual users
  --duration <sec>     Override duration in seconds
  --timeout <ms>       Per-request timeout in ms (default: 10000)
  --json <file>        Write detailed JSON report to file`);
      process.exit(0);
    }
  }

  const preset = PROFILES[args.profile];
  if (!preset) {
    console.error(
      `Unknown profile "${args.profile}". Available: ${Object.keys(PROFILES).join(', ')}`,
    );
    process.exit(1);
  }

  return {
    ...args,
    vus: args.vus ?? preset.vus,
    durationSec: args.duration ?? preset.durationSec,
    mode: preset.mode,
    maxErrorRatePct: preset.maxErrorRatePct,
    maxP95Ms: preset.maxP95Ms,
  };
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[idx];
}

function fmt(n) {
  return Number(n).toFixed(1);
}

async function discoverSampleTutorId(target, timeoutMs) {
  try {
    const res = await fetch(`${target}/api/v1/tutors/search?pageSize=1`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const body = await res.json();
    return body?.items?.[0]?.id ?? null;
  } catch {
    return null;
  }
}

function buildScenarios(sampleTutorId) {
  const scenarios = [
    {
      name: 'GET /api/v1/health',
      weight: 10,
      path: '/api/v1/health',
      expectedStatuses: [200],
    },
    {
      name: 'GET /api/v1/subjects',
      weight: 15,
      path: '/api/v1/subjects',
      expectedStatuses: [200],
    },
    {
      name: 'GET /api/v1/tutors/search',
      weight: 25,
      path: '/api/v1/tutors/search?sort=RATING_DESC&pageSize=12',
      expectedStatuses: [200],
    },
    {
      name: 'GET /api/v1/tutors/search?city=TP.HCM',
      weight: 15,
      path: '/api/v1/tutors/search?city=TP.HCM',
      expectedStatuses: [200],
    },
    {
      name: 'SECURITY: unauth KYC endpoint (expect 401)',
      weight: 5,
      path: '/api/v1/tutors/documents/00000000-0000-4000-8000-000000000001/file',
      expectedStatuses: [401],
    },
    {
      name: 'SECURITY: public /uploads/tutor-documents (expect 404)',
      weight: 5,
      path: '/uploads/%74utor-documents/test/id.pdf',
      expectedStatuses: [404],
    },
  ];

  if (sampleTutorId) {
    scenarios.push(
      {
        name: 'GET /api/v1/tutors/:id',
        weight: 12,
        path: `/api/v1/tutors/${sampleTutorId}`,
        expectedStatuses: [200],
      },
      {
        name: 'GET /api/v1/tutors/:id/availability',
        weight: 13,
        path: `/api/v1/tutors/${sampleTutorId}/availability`,
        expectedStatuses: [200],
      },
    );
  }

  const totalWeight = scenarios.reduce((sum, s) => sum + s.weight, 0);
  return { scenarios, totalWeight };
}

function pickScenario(scenarios, totalWeight) {
  let cursor = Math.random() * totalWeight;
  for (const scenario of scenarios) {
    cursor -= scenario.weight;
    if (cursor <= 0) return scenario;
  }
  return scenarios[scenarios.length - 1];
}

function isWorkerActive(workerIndex, totalVus, elapsedMs, totalMs, mode) {
  if (mode !== 'spike') return true;
  const progress = elapsedMs / totalMs;
  // Spike pattern: 20% baseline (0..25%), 100% spike (25..75%), 20% recovery (75..100%)
  const activeVus =
    progress >= 0.25 && progress <= 0.75
      ? totalVus
      : Math.max(2, Math.ceil(totalVus * 0.2));
  return workerIndex < activeVus;
}

async function run() {
  const config = parseArgs(process.argv.slice(2));
  console.log(`\n=== TutorConnect Load Test ===`);
  console.log(`Target   : ${config.target}`);
  console.log(
    `Profile  : ${config.profile} (${config.vus} VUs, ${config.durationSec}s, mode=${config.mode})`,
  );

  const sampleTutorId = await discoverSampleTutorId(
    config.target,
    config.timeoutMs,
  );
  console.log(
    `Warmup   : ${sampleTutorId ? `discovered tutor ${sampleTutorId}` : 'no approved tutor seeded (skipping /:id scenarios)'}`,
  );

  const { scenarios, totalWeight } = buildScenarios(sampleTutorId);
  const allLatencies = [];
  const statusCounts = new Map();
  const perEndpoint = new Map();
  let totalRequests = 0;
  let unexpectedFailures = 0;
  let networkErrors = 0;

  for (const s of scenarios) {
    perEndpoint.set(s.name, {
      requests: 0,
      failures: 0,
      latencies: [],
      statuses: {},
    });
  }

  const startedAt = performance.now();
  const totalDurationMs = config.durationSec * 1000;
  const deadline = startedAt + totalDurationMs;

  async function worker(workerIndex) {
    while (performance.now() < deadline) {
      const now = performance.now();
      if (
        !isWorkerActive(
          workerIndex,
          config.vus,
          now - startedAt,
          totalDurationMs,
          config.mode,
        )
      ) {
        await new Promise((r) => setTimeout(r, 150));
        continue;
      }

      const scenario = pickScenario(scenarios, totalWeight);
      const stats = perEndpoint.get(scenario.name);
      const reqStart = performance.now();

      try {
        const response = await fetch(`${config.target}${scenario.path}`, {
          method: 'GET',
          signal: AbortSignal.timeout(config.timeoutMs),
        });
        // Consume body so sockets are reused cleanly
        await response.arrayBuffer();
        const durationMs = performance.now() - reqStart;

        totalRequests += 1;
        stats.requests += 1;
        allLatencies.push(durationMs);
        stats.latencies.push(durationMs);

        const statusKey = String(response.status);
        statusCounts.set(statusKey, (statusCounts.get(statusKey) ?? 0) + 1);
        stats.statuses[statusKey] = (stats.statuses[statusKey] ?? 0) + 1;

        if (!scenario.expectedStatuses.includes(response.status)) {
          unexpectedFailures += 1;
          stats.failures += 1;
        }
      } catch (error) {
        const durationMs = performance.now() - reqStart;
        totalRequests += 1;
        unexpectedFailures += 1;
        networkErrors += 1;
        stats.requests += 1;
        stats.failures += 1;
        allLatencies.push(durationMs);
        stats.latencies.push(durationMs);

        const code =
          error?.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK_ERR';
        statusCounts.set(code, (statusCounts.get(code) ?? 0) + 1);
        stats.statuses[code] = (stats.statuses[code] ?? 0) + 1;
      }
    }
  }

  await Promise.all(
    Array.from({ length: config.vus }, (_, idx) => worker(idx)),
  );

  const actualDurationSec = (performance.now() - startedAt) / 1000;
  allLatencies.sort((a, b) => a - b);

  const avgMs = allLatencies.length
    ? allLatencies.reduce((sum, v) => sum + v, 0) / allLatencies.length
    : 0;
  const p50 = percentile(allLatencies, 50);
  const p90 = percentile(allLatencies, 90);
  const p95 = percentile(allLatencies, 95);
  const p99 = percentile(allLatencies, 99);
  const maxMs = allLatencies.length ? allLatencies[allLatencies.length - 1] : 0;
  const minMs = allLatencies.length ? allLatencies[0] : 0;
  const rps = actualDurationSec > 0 ? totalRequests / actualDurationSec : 0;
  const errorRatePct =
    totalRequests > 0 ? (unexpectedFailures / totalRequests) * 100 : 100;

  const passedSlo =
    totalRequests > 0 &&
    errorRatePct <= config.maxErrorRatePct &&
    p95 <= config.maxP95Ms;

  console.log(`\n--- Summary ---`);
  console.log(`Total Requests : ${totalRequests}`);
  console.log(`Duration       : ${fmt(actualDurationSec)}s`);
  console.log(`Throughput     : ${fmt(rps)} req/s`);
  console.log(
    `Error Rate     : ${fmt(errorRatePct)}% (${unexpectedFailures} unexpected, ${networkErrors} network/timeout)`,
  );
  console.log(
    `Latency (ms)   : min=${fmt(minMs)} | avg=${fmt(avgMs)} | p50=${fmt(p50)} | p90=${fmt(p90)} | p95=${fmt(p95)} | p99=${fmt(p99)} | max=${fmt(maxMs)}`,
  );
  console.log(
    `Status Codes   : ${Array.from(statusCounts.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join(', ')}`,
  );

  const endpointSummary = [];
  console.log(`\n--- Per-Endpoint Breakdown ---`);
  for (const [name, stats] of perEndpoint.entries()) {
    stats.latencies.sort((a, b) => a - b);
    const epP50 = percentile(stats.latencies, 50);
    const epP95 = percentile(stats.latencies, 95);
    const epErr = stats.requests ? (stats.failures / stats.requests) * 100 : 0;
    endpointSummary.push({
      name,
      requests: stats.requests,
      failures: stats.failures,
      errorRatePct: Number(fmt(epErr)),
      p50Ms: Number(fmt(epP50)),
      p95Ms: Number(fmt(epP95)),
      statuses: stats.statuses,
    });
    console.log(
      `  ${name.padEnd(56)} req=${String(stats.requests).padStart(4)}  err=${fmt(epErr).padStart(5)}%  p50=${fmt(epP50).padStart(6)}ms  p95=${fmt(epP95).padStart(6)}ms`,
    );
  }

  console.log(
    `\nSLO Verdict    : ${passedSlo ? 'PASS' : 'FAIL'} (threshold: errorRate <= ${config.maxErrorRatePct}%, p95 <= ${config.maxP95Ms}ms)\n`,
  );

  if (config.jsonOut) {
    const report = {
      timestamp: new Date().toISOString(),
      config: {
        target: config.target,
        profile: config.profile,
        vus: config.vus,
        durationSec: config.durationSec,
        mode: config.mode,
      },
      summary: {
        totalRequests,
        actualDurationSec: Number(fmt(actualDurationSec)),
        rps: Number(fmt(rps)),
        unexpectedFailures,
        networkErrors,
        errorRatePct: Number(fmt(errorRatePct)),
        latencyMs: {
          min: Number(fmt(minMs)),
          avg: Number(fmt(avgMs)),
          p50: Number(fmt(p50)),
          p90: Number(fmt(p90)),
          p95: Number(fmt(p95)),
          p99: Number(fmt(p99)),
          max: Number(fmt(maxMs)),
        },
        statusCounts: Object.fromEntries(statusCounts.entries()),
        passedSlo,
      },
      endpoints: endpointSummary,
    };
    await writeFile(config.jsonOut, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`Saved JSON report to ${config.jsonOut}`);
  }

  process.exit(passedSlo ? 0 : 1);
}

run().catch((error) => {
  console.error('Load test crashed:', error);
  process.exit(1);
});
