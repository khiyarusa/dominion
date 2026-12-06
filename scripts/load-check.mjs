// Lightweight load probe. Real 500/5,000-user tests must run against staging, not the dev box.
const BASE = process.env.BASE ?? "http://127.0.0.1:8787";
const TOTAL = Number(process.env.TOTAL ?? 300);
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 30);

const paths = ["/api/health", "/api/ready", "/api/countries"];
const lat = [];
let errors = 0;
let i = 0;

async function worker() {
  while (true) {
    const idx = i++;
    if (idx >= TOTAL) return;
    const path = paths[idx % paths.length];
    const t0 = performance.now();
    try {
      const r = await fetch(BASE + path);
      if (!r.ok) errors++;
      await r.arrayBuffer();
    } catch {
      errors++;
    }
    lat.push(performance.now() - t0);
  }
}

const start = performance.now();
const t = performance.now();
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
const wall = performance.now() - start;
lat.sort((a, b) => a - b);
const p = (q) => lat[Math.min(lat.length - 1, Math.floor(lat.length * q))];
console.log(JSON.stringify({
  base: BASE, total: TOTAL, concurrency: CONCURRENCY,
  wallMs: Math.round(wall),
  rps: Math.round((TOTAL / wall) * 1000),
  p50: Math.round(p(0.5) * 10) / 10,
  p95: Math.round(p(0.95) * 10) / 10,
  p99: Math.round(p(0.99) * 10) / 10,
  errors,
}, null, 2));
if (errors > TOTAL * 0.01) process.exitCode = 1;
