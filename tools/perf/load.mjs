/* global process, console, fetch, performance */
// Load test without extra dependencies: N concurrent keep-alive loops against one URL with a session cookie.
//   node tools/perf/load.mjs <baseUrl> <name> <password> [--path /api/pages] [-c 20] [-d 30]
// Prints one JSON line: requests, errors, rps, latency percentiles in ms. Exit 1 on errors or p99 >= 150 ms.
const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const [base, name, password] = args;
if (!base || !name || !password) {
  console.error('usage: load.mjs <baseUrl> <name> <password> [--path /api/pages] [-c 20] [-d 30]');
  process.exit(2);
}
const path = opt('--path', '/api/pages');
const conc = Number(opt('-c', '20'));
const secs = Number(opt('-d', '30'));

const login = await fetch(`${base}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ name, password }),
});
if (!login.ok) {
  console.error(`login failed: ${login.status}`);
  process.exit(2);
}
const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

const lat = [];
let errors = 0;
const end = performance.now() + secs * 1000;
async function loop() {
  while (performance.now() < end) {
    const t0 = performance.now();
    try {
      const res = await fetch(base + path, { headers: { cookie } });
      await res.arrayBuffer();
      if (!res.ok) errors++;
    } catch {
      errors++;
    }
    lat.push(performance.now() - t0);
  }
}
const started = performance.now();
await Promise.all(Array.from({ length: conc }, loop));
const elapsed = (performance.now() - started) / 1000;
lat.sort((a, b) => a - b);
const pct = (p) => +lat[Math.min(lat.length - 1, Math.floor((p / 100) * lat.length))].toFixed(2);
const out = { path, concurrency: conc, seconds: +elapsed.toFixed(1), requests: lat.length, errors, rps: +(lat.length / elapsed).toFixed(0), p50: pct(50), p90: pct(90), p99: pct(99), max: +lat[lat.length - 1].toFixed(2) };
console.log(JSON.stringify(out));
process.exit(errors > 0 || out.p99 >= 150 ? 1 : 0);
