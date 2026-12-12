/* global process, console, setTimeout */
// Samples RSS and CPU of one process from /proc (Linux), without pidstat.
//   node tools/perf/sample.mjs <pid> [seconds=300] [intervalSeconds=10]
// Prints one line per sample and a final JSON summary: average and peak RSS (MB), average CPU (% of one core).
import { readFileSync } from 'node:fs';
const [pid, secsArg = '300', stepArg = '10'] = process.argv.slice(2);
if (!pid) {
  console.error('usage: sample.mjs <pid> [seconds=300] [intervalSeconds=10]');
  process.exit(2);
}
const hz = 100; // USER_HZ on Linux
const read = () => {
  const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
  const f = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
  const ticks = Number(f[11]) + Number(f[12]); // utime + stime
  const rss = Number(readFileSync(`/proc/${pid}/status`, 'utf8').match(/VmRSS:\s+(\d+) kB/)[1]) / 1024;
  return { ticks, rss };
};
const step = Number(stepArg);
const n = Math.floor(Number(secsArg) / step);
let prev = read();
const rssAll = [];
const cpuAll = [];
for (let i = 0; i < n; i++) {
  await new Promise((r) => setTimeout(r, step * 1000));
  const cur = read();
  const cpu = ((cur.ticks - prev.ticks) / hz / step) * 100;
  rssAll.push(cur.rss);
  cpuAll.push(cpu);
  console.log(`t=${(i + 1) * step}s rss=${cur.rss.toFixed(1)}MB cpu=${cpu.toFixed(2)}%`);
  prev = cur;
}
const avg = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
console.log(JSON.stringify({ samples: n, rssAvgMB: +avg(rssAll).toFixed(1), rssMaxMB: +Math.max(...rssAll).toFixed(1), cpuAvgPct: +avg(cpuAll).toFixed(2), cpuMaxPct: +Math.max(...cpuAll).toFixed(2) }));
