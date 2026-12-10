// `cli launcher:render <launcher.yaml> <output dir>`: units, Caddy snippets, polkit rule (plan 08). Returns the exit code.
//
// Output layout (everything is written only after the whole file validated; an invalid file writes nothing):
//   units/dashboard-app-<id>.service    systemd unit; ExecStart runs the root-owned script below
//   scripts/<id>.start.sh, <id>.stop.sh the commands from launcher.yaml (stop only when set), run via /bin/sh
//   caddy/<id>.caddy                    snippet imported by the Caddyfile
//   polkit/90-dashboard-launcher.rules  only when there is at least one app
//   apps.tsv                            <id> TAB <user> TAB <workdir>, one line per app, for gen-units.sh
// Commands live in script files instead of the unit's ExecStart= so no systemd quoting, `%` or `$` expansion applies.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DASH_SERVER_PORT, parseLauncherFile, unitName, type LauncherApp } from './config.js';

export const SCRIPT_DIR = '/usr/local/lib/dashboard-launcher';

function templateDir(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i += 1) {
    const candidate = join(dir, 'deploy', 'launcher');
    if (existsSync(join(candidate, 'caddy-apps.tmpl'))) return candidate;
    dir = dirname(dir);
  }
  throw new Error('deploy/launcher templates not found');
}

function fill(template: string, vars: Record<string, string>): string {
  const out = template.replace(/@([A-Z_]+)@/g, (m, name: string) => {
    const v = vars[name];
    if (v === undefined) throw new Error(`template placeholder ${m} has no value`);
    return v;
  });
  return out;
}

export interface Rendered {
  files: Map<string, string>;
  apps: string;
}

/** Pure part: validated apps in, file contents (by relative path) out. */
export function renderApps(apps: LauncherApp[], dir = templateDir()): Rendered {
  const unitTmpl = readFileSync(join(dir, 'dashboard-app@.service.tmpl'), 'utf8');
  const caddyTmpl = readFileSync(join(dir, 'caddy-apps.tmpl'), 'utf8');
  const rulesTmpl = readFileSync(join(dir, '90-dashboard-launcher.rules'), 'utf8');
  const files = new Map<string, string>();
  let tsv = '';
  for (const a of apps) {
    const startScript = `${SCRIPT_DIR}/${a.id}.start.sh`;
    const stopScript = `${SCRIPT_DIR}/${a.id}.stop.sh`;
    files.set(`scripts/${a.id}.start.sh`, `#!/bin/sh\nexec ${a.start}\n`);
    if (a.stop !== '') files.set(`scripts/${a.id}.stop.sh`, `#!/bin/sh\n${a.stop}\n`);
    files.set(
      `units/${unitName(a.id)}`,
      fill(unitTmpl, {
        ID: a.id,
        USER: a.user,
        WORKDIR: a.workdir,
        START_SCRIPT: startScript,
        EXEC_STOP: a.stop !== '' ? `ExecStop=/bin/sh ${stopScript}\n` : '',
        PROTECT_HOME: a.workdir.startsWith('/home/') ? 'read-only' : 'yes',
        MEMORY_MAX: a.memoryMax,
        CPU_QUOTA: a.cpuQuota,
      }),
    );
    files.set(
      `caddy/${a.id}.caddy`,
      fill(caddyTmpl, {
        ID: a.id,
        ID_UNDERSCORE: a.id.replaceAll('-', '_'),
        PORT: String(a.port),
        DASH_PORT: String(DASH_SERVER_PORT),
        HANDLE: a.stripPrefix ? 'handle_path' : 'handle',
      }),
    );
    tsv += `${a.id}\t${a.user}\t${a.workdir}\n`;
  }
  if (apps.length > 0) {
    const units = JSON.stringify(apps.map((a) => unitName(a.id)));
    files.set('polkit/90-dashboard-launcher.rules', fill(rulesTmpl, { UNITS: units }));
  }
  return { files, apps: tsv };
}

/** `renderMain([yamlPath, outDir])`: 0 ok, 1 invalid file (nothing written), 2 usage. */
export function renderMain(args: string[]): number {
  const [yamlPath, outDir] = args;
  if (!yamlPath || !outDir || args.length !== 2) {
    console.error('Usage: cli launcher:render <launcher.yaml> <output dir>');
    return 2;
  }
  let source: string;
  try {
    source = readFileSync(yamlPath, 'utf8');
  } catch (err) {
    console.error(`launcher: cannot read ${yamlPath}: ${(err as Error).message}`);
    return 1;
  }
  const parsed = parseLauncherFile(source);
  if (!parsed.ok) {
    console.error(`launcher: ${yamlPath} is invalid:`);
    for (const e of parsed.errors) console.error(`  - ${e}`);
    return 1;
  }
  const rendered = renderApps(parsed.value.apps);
  for (const [rel, content] of rendered.files) {
    const dest = join(outDir, rel);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, content, { mode: 0o644 });
  }
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'apps.tsv'), rendered.apps);
  return 0;
}
