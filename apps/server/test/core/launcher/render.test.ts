import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parseLauncherFile, parseServiceConfig } from '../../../src/core/launcher/config.ts';
import { renderMain } from '../../../src/core/launcher/render.ts';

const APP = `
apps:
  - id: skills
    name: Skills App
    icon: launch
    workdir: /opt/skills-app
    start: npm run start
    stop: ""
    port: 3000
    health: /
    startTimeoutSec: 90
    user: skills
    memoryMax: 1G
    cpuQuota: 150%
    minimalMode: true
    stripPrefix: true
    allowedUsers: []
`;

function render(yaml: string): { code: number; out: string; err: string } {
  const dir = mkdtempSync(join(tmpdir(), 'launcher-render-'));
  const file = join(dir, 'launcher.yaml');
  writeFileSync(file, yaml);
  const out = join(dir, 'out');
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const code = renderMain([file, out]);
    return { code, out, err: err.mock.calls.map((c) => String(c[0])).join('\n') };
  } finally {
    err.mockRestore();
  }
}

const withApp = (patch: string): string => APP.replace('    user: skills', `    user: skills\n${patch}`);
const replaceLine = (from: string, to: string): string => APP.replace(from, to);

describe('launcher render', () => {
  it('writes unit, start script, caddy snippet and polkit rule', () => {
    const r = render(APP);
    expect(r.code).toBe(0);
    const unit = readFileSync(join(r.out, 'units/dashboard-app-skills.service'), 'utf8');
    expect(unit).toContain('ExecStart=/bin/sh /usr/local/lib/dashboard-launcher/skills.start.sh');
    expect(unit).toContain('User=skills');
    expect(unit).toContain('MemoryMax=1G');
    expect(unit).toContain('CPUQuota=150%');
    expect(unit).toContain('WorkingDirectory=/opt/skills-app');
    expect(unit).toContain('ReadWritePaths=/opt/skills-app');
    for (const d of ['NoNewPrivileges=yes', 'ProtectSystem=strict', 'PrivateTmp=yes', 'Restart=no', 'ProtectHome=yes']) expect(unit).toContain(d);
    expect(unit).not.toContain('npm run start'); // the command lives in the root-owned script
    expect(unit).not.toContain('ExecStop=');
    expect(readFileSync(join(r.out, 'scripts/skills.start.sh'), 'utf8')).toBe('#!/bin/sh\nnpm run start\n');
    expect(existsSync(join(r.out, 'scripts/skills.stop.sh'))).toBe(false);

    const caddy = readFileSync(join(r.out, 'caddy/skills.caddy'), 'utf8');
    expect(caddy).toContain('handle_path /apps/skills/*');
    expect(caddy).toContain('forward_auth 127.0.0.1:8787');
    expect(caddy).toContain('uri /api/launcher/skills/access');
    expect(caddy).toContain('reverse_proxy 127.0.0.1:3000');
    expect(caddy).toContain('header_up -Authorization');
    expect(caddy).toContain('dash_sid');
    expect(caddy).toContain('header_down -X-Frame-Options');
    expect(caddy).toContain('header_down Set-Cookie "(?i)^[ \\t]*dash_sid[ \\t]*=" "app-blocked-dash_sid="');
    expect(caddy).toContain('header_down Set-Cookie "(?i)^[ \\t]*=" "app-blocked-nameless="');
    expect(caddy).not.toContain('handle_errors'); // one error page for all apps lives in the Caddyfile

    const rules = readFileSync(join(r.out, 'polkit/90-dashboard-launcher.rules'), 'utf8');
    expect(rules).toContain('"dashboard-app-skills.service"');
    expect(readFileSync(join(r.out, 'apps.tsv'), 'utf8')).toBe('skills\tskills\t/opt/skills-app\n');
  });

  it('keeps the prefix when stripPrefix is false, and writes a stop script when stop is set', () => {
    const r = render(APP.replace('stripPrefix: true', 'stripPrefix: false').replace('stop: ""', 'stop: ./bin/stop.sh --now'));
    expect(r.code).toBe(0);
    const caddy = readFileSync(join(r.out, 'caddy/skills.caddy'), 'utf8');
    expect(caddy).toContain('handle /apps/skills/*');
    expect(caddy).not.toContain('handle_path');
    expect(readFileSync(join(r.out, 'units/dashboard-app-skills.service'), 'utf8')).toContain(
      'ExecStop=/bin/sh /usr/local/lib/dashboard-launcher/skills.stop.sh',
    );
    expect(readFileSync(join(r.out, 'scripts/skills.stop.sh'), 'utf8')).toBe('#!/bin/sh\n./bin/stop.sh --now\n');
  });

  it('start commands with systemd specials stay out of the unit file', () => {
    const r = render(replaceLine('npm run start', "sh -c 'echo %h $HOME \"x\" \\\\'"));
    expect(r.code).toBe(0);
    const unit = readFileSync(join(r.out, 'units/dashboard-app-skills.service'), 'utf8');
    expect(unit).not.toContain('%h');
    expect(readFileSync(join(r.out, 'scripts/skills.start.sh'), 'utf8')).toContain('%h $HOME');
  });

  it('home directory: workdir under /home gets a read-only home, anything else a protected one', () => {
    const home = render(replaceLine('/opt/skills-app', '/home/skills/app'));
    expect(home.code).toBe(0);
    const u = readFileSync(join(home.out, 'units/dashboard-app-skills.service'), 'utf8');
    expect(u).toContain('ProtectHome=read-only');
    expect(u).not.toContain('ProtectHome=yes');
  });

  it.each([
    ['an environment prefix', 'FOO=bar sh -c \'echo "$FOO" > out\'', 'out', 'bar\n'],
    ['cd and &&', 'mkdir -p sub && cd sub && pwd > ../out', 'out', null],
    ['a list with ;', 'echo a > out; echo b >> out', 'out', 'a\nb\n'],
    ['an if block', 'if true; then echo yes > out; fi', 'out', 'yes\n'],
  ])('the start script runs %s as a shell command', (_n, cmd, file, expected) => {
    const r = render(replaceLine('npm run start', JSON.stringify(cmd)));
    expect(r.code).toBe(0);
    const cwd = mkdtempSync(join(tmpdir(), 'launcher-run-'));
    mkdirSync(join(cwd, 'sub'), { recursive: true });
    execFileSync('/bin/sh', [join(r.out, 'scripts/skills.start.sh')], { cwd });
    const got = readFileSync(join(cwd, file), 'utf8');
    if (expected === null) expect(got.trim()).toBe(join(cwd, 'sub'));
    else expect(got).toBe(expected);
  });

  it('an empty file or no apps renders nothing but succeeds', () => {
    for (const y of ['', 'apps: []\n', '# only comments\n']) {
      const r = render(y);
      expect(r.code).toBe(0);
      expect(readdirSync(r.out)).toEqual(['apps.tsv']);
      expect(readFileSync(join(r.out, 'apps.tsv'), 'utf8')).toBe('');
    }
  });

  it.each([
    ['id with slash', replaceLine('id: skills', 'id: ../skills')],
    ['id too short', replaceLine('id: skills', 'id: a')],
    ['port below 1024', replaceLine('port: 3000', 'port: 80')],
    ['the dashboard port', replaceLine('port: 3000', 'port: 8787')],
    ['port above 65535', replaceLine('port: 3000', 'port: 70000')],
    ['relative workdir', replaceLine('/opt/skills-app', 'skills-app')],
    ['workdir with ..', replaceLine('/opt/skills-app', '/opt/x/../etc')],
    ['workdir in /etc', replaceLine('/opt/skills-app', '/etc/foo')],
    ['workdir inside /opt/dashboard', replaceLine('/opt/skills-app', '/opt/dashboard/apps')],
    ['workdir /var/lib/dashboard', replaceLine('/opt/skills-app', '/var/lib/dashboard')],
    ['workdir /', replaceLine('workdir: /opt/skills-app', 'workdir: /')],
    ['workdir with percent', replaceLine('/opt/skills-app', '/opt/a%h')],
    ['user root', replaceLine('user: skills', 'user: root')],
    ['user dashboard', replaceLine('user: skills', 'user: dashboard')],
    ['user caddy', replaceLine('user: skills', 'user: caddy')],
    ['user with uppercase', replaceLine('user: skills', 'user: Skills')],
    ['newline in start', replaceLine('start: npm run start', 'start: "a\\nExecStartPre=/bin/evil"')],
    ['control char in name', replaceLine('name: Skills App', 'name: "x\\u0007y"')],
    ['unknown field', withApp('    shell: true')],
    ['bad memoryMax', replaceLine('memoryMax: 1G', 'memoryMax: lots')],
    ['bad cpuQuota', replaceLine('cpuQuota: 150%', 'cpuQuota: fast')],
    ['memoryMax with newline', replaceLine('memoryMax: 1G', 'memoryMax: "1G\\nUser=root"')],
    ['health without slash', replaceLine('health: /', 'health: ping')],
    ['health protocol-relative', replaceLine('health: /', 'health: //evil.example')],
    ['duplicate id', APP + APP.replace('apps:', '').replace('port: 3000', 'port: 3001')],
    ['duplicate port', APP + APP.replace('apps:', '').replace('id: skills', 'id: other')],
    ['invalid yaml', 'apps: [\n'],
  ])('rejects %s and writes nothing', (_name, yaml) => {
    const r = render(yaml);
    expect(r.code).toBe(1);
    expect(r.err).not.toBe('');
    expect(existsSync(r.out)).toBe(false);
  });

  it('usage error without arguments', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(renderMain([])).toBe(2);
    err.mockRestore();
  });
});

describe('launcher config for the server', () => {
  it('keeps only the fields the service needs: no commands, workdir or user', () => {
    const r = parseServiceConfig(APP);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.apps[0]).toEqual({
      id: 'skills',
      name: 'Skills App',
      icon: 'launch',
      port: 3000,
      health: '/',
      startTimeoutSec: 90,
      minimalMode: true,
      allowedUsers: [],
    });
    expect(JSON.stringify(r.value)).not.toContain('npm');
  });

  it('applies defaults', () => {
    const r = parseLauncherFile('apps:\n  - {id: tool, name: Tool, workdir: /srv/tool, start: ./run, port: 4000, user: tool}\n');
    expect(r).toMatchObject({
      ok: true,
      value: { apps: [{ icon: 'launch', health: '/', startTimeoutSec: 90, memoryMax: '1G', cpuQuota: '150%', minimalMode: false, stripPrefix: true, stop: '' }] },
    });
  });
});
