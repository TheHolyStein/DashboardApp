// The translatable strings whose keys are built at run time, so `i18n-extract.ts` cannot read them from a call site:
// module names (`module.<id>.name`), settings forms (`settings.<id>.<field>`), table lookups such as
// `t(`m.weather.condition.${c}`, CONDITION[c])` and the notification texts the servers send as `titleKey`/`bodyKey`.
// Manifests, schemas, links and theme backgrounds are read from the source; the small fixed tables are written out
// here. `KNOWN_DYNAMIC_SITES` names every run-time `t()` call the extractor reports: a new one fails the test until
// its keys are added (here, or by the manifest/schema reader) and it is listed.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from './i18n-extract.ts';

const MODULES = join(REPO_ROOT, 'modules');

/** Key expressions of the run-time `t()` calls this file covers. */
export const KNOWN_DYNAMIC_SITES = new Set([
  '`module.${e.manifest.id}.name`', '`module.${e.manifest.id}.description`', '`module.${m.id}.name`', '`module.${entry.manifest.id}.name`',
  '`module.${id}.name`', '`module.${m.id}.page`', '`module.${moduleId}.page`', '`module.${manifest.id}.name`', '`module.${m.id}.secret.${sec.name}`',
  '`links.${l.id}.name`', '`links.${l.id}.description`', '`background.${b.id}`',
  'tk(`${path}.${sub.key}`)', 'tk(`${path}.${sub.key}`, \'.help\')', 'tk(path, `.${o}`)', 'tk(spec.key)', 'tk(spec.key, \'.help\')',
  'n.titleKey', 'n.bodyKey',
  '`m.weather.condition.${c}`', '`m.weather.level.${l}`', '`m.weather.band.${b}`', '`m.weather.pollen.${type}`', '`m.weather.pollen.${p}`',
  '`m.weather.barometer.${s.id}`',
  '`m.moon.phase.${name}`', '`m.nas.range.${r.key}`', '`m.nas.status.${s}`', '`m.notes.color.${c}`', '`m.notifications.level.${level}`',
  '`m.todo.icon.${key}`', '`m.briefing.list.${known}`', '`m.briefing.greeting.${greeting}`', '`m.briefing.${alert.kind}`',
  "'settings.users.conflict'", 'key', 'r.key', 'tk', 'SLOT_LABEL[s][0]', 'SLOT_LABEL[e.slot][0]', 'SLOT_LABEL[m.slot][0]',
  '`module.${id}.name`',
]);

const FIXED: Record<string, string> = {
  // weather (modules/weather, packages/ui theme tiles)
  'm.weather.condition.clear': 'Clear', 'm.weather.condition.cloudy': 'Cloudy', 'm.weather.condition.fog': 'Fog',
  'm.weather.condition.drizzle': 'Drizzle', 'm.weather.condition.rain': 'Rain', 'm.weather.condition.snow': 'Snow',
  'm.weather.condition.storm': 'Thunderstorm',
  'm.weather.level.0': 'None', 'm.weather.level.1': 'Very low', 'm.weather.level.2': 'Low', 'm.weather.level.3': 'Moderate',
  'm.weather.level.4': 'High', 'm.weather.level.5': 'Very high',
  'm.weather.band.good': 'Good', 'm.weather.band.fair': 'Fair', 'm.weather.band.moderate': 'Moderate', 'm.weather.band.poor': 'Poor',
  'm.weather.band.very-poor': 'Very poor',
  'm.weather.pollen.alder': 'Alder', 'm.weather.pollen.birch': 'Birch', 'm.weather.pollen.grass': 'Grass',
  'm.weather.pollen.mugwort': 'Mugwort', 'm.weather.pollen.olive': 'Olive', 'm.weather.pollen.ragweed': 'Ragweed',
  // moon
  'm.moon.phase.new': 'New moon', 'm.moon.phase.waxing-crescent': 'Waxing crescent', 'm.moon.phase.first-quarter': 'First quarter',
  'm.moon.phase.waxing-gibbous': 'Waxing gibbous', 'm.moon.phase.full': 'Full moon', 'm.moon.phase.waning-gibbous': 'Waning gibbous',
  'm.moon.phase.last-quarter': 'Last quarter', 'm.moon.phase.waning-crescent': 'Waning crescent',
  // nas
  'm.nas.range.24h': '24 hours', 'm.nas.range.7d': '7 days', 'm.nas.range.30d': '30 days',
  'm.nas.status.ok': 'Healthy', 'm.nas.status.degraded': 'Degraded', 'm.nas.status.failed': 'Failed', 'm.nas.status.normal': 'Normal',
  'm.nas.status.warning': 'Warning', 'm.nas.status.failing': 'Failing', 'm.nas.status.crashed': 'Crashed', 'm.nas.status.unknown': 'Unknown',
  // notes, notifications, todo, briefing
  'm.notes.color.default': 'Plain', 'm.notes.color.accent': 'Accent', 'm.notes.color.ok': 'Green', 'm.notes.color.warn': 'Amber',
  'm.notifications.level.info': 'Info', 'm.notifications.level.warn': 'Warning', 'm.notifications.level.critical': 'Critical',
  'm.todo.icon.todo': 'todo', 'm.todo.icon.note': 'note', 'm.todo.icon.calendar': 'calendar', 'm.todo.icon.clock': 'clock',
  'm.todo.icon.bell': 'bell', 'm.todo.icon.user': 'user', 'm.todo.icon.warn': 'warn', 'm.todo.icon.ok': 'ok', 'm.todo.icon.link': 'link',
  'm.todo.icon.timer': 'timer', 'm.todo.icon.habit': 'habit', 'm.todo.icon.weather': 'weather',
  'm.briefing.list.week': 'This week', 'm.briefing.list.month': 'This month', 'm.briefing.list.deadline': 'Deadlines',
  'm.briefing.list.shopping': 'Shopping', 'm.briefing.list.chores': 'Chores',
  'm.briefing.greeting.morning': 'Good morning', 'm.briefing.greeting.day': 'Hello', 'm.briefing.greeting.evening': 'Good evening',
  'm.briefing.greeting.night': 'Good night',
  // the theme barometer's segments (themes/gloomy)
  'm.weather.barometer.stormy': 'Stormy', 'm.weather.barometer.rain': 'Rain', 'm.weather.barometer.change': 'Change',
  'm.weather.barometer.fair': 'Fair', 'm.weather.barometer.dry': 'Very dry',
  // texts the servers send with `titleKey` / `bodyKey` (the stored English title/body is the fallback)
  'calendar.subscription.failed': 'Calendar subscription "{name}" could not be updated',
  'm.countdowns.notify.today': 'Birthday today: {title}',
  'm.countdowns.notify.soon': 'Birthday in {days} days: {title}',
  'm.countdowns.notify.turns': 'Turns {turns}',
  'calendar.reminder.title': '{title}',
  'calendar.reminder.in': 'Starts in {minutes} min',
  'calendar.reminder.now': 'Starts now',
  'm.clock.notify.finished': 'Timer finished: {label}',
  'm.focus.notify.workEnded': 'Focus round finished',
  'm.focus.notify.breakEnded': 'Break finished',
  'm.network.notify.unknown': 'Unknown device on the network',
  'm.network.notify.unknownBody': '{vendor}, {mac}, {ip}',
  'm.notes.notify.mention': 'You were mentioned in Notes',
  'm.pings.notify.down': '{name} is down',
  'm.pings.notify.up': '{name} is back up',
  'm.stocks.notify.above': '{symbol} is above {line}',
  'm.stocks.notify.below': '{symbol} is below {line}',
  'm.server-health.alert.disk.title': 'Disk is almost full',
  'm.server-health.alert.disk.body': 'The data disk is {pct} % full.',
  'm.server-health.alert.temp.title': 'Server is running hot',
  'm.server-health.alert.temp.body': 'The server temperature is {c} °C.',
  'm.server-health.alert.mem.title': 'Memory is almost full',
  'm.server-health.alert.mem.body': 'Memory use is {pct} %.',
  'm.server-health.alert.backup.title': 'No recent backup',
  'm.server-health.alert.backup.body': 'The newest backup is more than 48 hours old.',
  'launcher.timeout': '{name} did not become ready in time and was stopped.',
  'launcher.startFailed': '{name} could not be started.',
  'launcher.died': '{name} stopped unexpectedly.',
  'launcher.stopFailed': '{name} could not be stopped.',
  'links.air.ventilate': 'Ventilate: {metric} {value}',
  'links.tripped': 'Link "{name}" was switched off after repeated errors',
  'links.device.offline': '{name} is offline',
  'links.outdoor.rain': '{title}: rain is expected',
  'links.outdoor.pollen': '{title}: high pollen',
  'm.wled.notify.offline': '{label} is offline',
  'm.wled.notify.request': 'Lights: {label}',
  'm.bills.notify.soon': 'Bill due in {days} days: {name}',
  'm.bills.notify.today': 'Bill due today: {name}',
  'm.bills.notify.overdue': 'Bill overdue: {name}',
  'm.bills.notify.amount': '{amount}',
  'm.breathe.notify.title': 'Time for a break',
  'm.breathe.notify.body': 'Take a minute to breathe.',
  'm.maintenance.notify.soon': 'Due in {days} days: {title}',
  'm.maintenance.notify.today': 'Due today: {title}',
  'm.maintenance.notify.overdue': 'Overdue: {title}',
  'm.meters.notify.title': 'Time to read the meters',
  'm.meters.notify.body': 'Not read yet this month: {names}',
  'm.pet.notify.hungry': '{name} is hungry',
  'm.pet.notify.hungryBody': 'Feed {name} soon.',
  'm.plants.notify.title': '{count} plant(s) need water',
  'm.plants.notify.body': '{names}',
  'm.polls.notify.new': 'New poll: {question}',
  'm.polls.notify.closed': 'Your poll closed: {question}',
  'm.pomodoro.notify.workEnded': 'Focus round finished',
  'm.pomodoro.notify.breakEnded': 'Break finished',
  'm.water.notify.title': 'Time for some water',
  'm.water.notify.body': 'You are behind your daily water goal.',
  'settings.links.moon-calendar.onlyFull': 'Only full',
  'settings.users.conflict': 'That conflicts with another account or setting.',
};

function humanize(key: string): string {
  const words = key.replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim().toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : key;
}

type Spec = {
  key: string; label: string; help?: string;
  kind: string; options?: string[]; fields?: Spec[]; of?: Spec;
};

/** The keys `SchemaForm` asks for, with the fallbacks it passes; mirrors `tk()` of apps/web/src/shell/SchemaForm.svelte. */
function formKeys(scope: string, fields: Spec[], out: Record<string, string>): void {
  const tk = (path: string, suffix = ''): string => `settings.${scope}.${path.replace(/\.\d+(?=\.|$)/g, '')}${suffix}`;
  const visit = (spec: Spec, path: string): void => {
    if (spec.kind === 'enum') for (const o of spec.options ?? []) out[tk(path, `.${o}`)] = humanize(o);
    if (spec.kind === 'group') {
      for (const sub of spec.fields ?? []) {
        out[tk(`${path}.${sub.key}`)] = sub.label;
        if (sub.help !== undefined) out[tk(`${path}.${sub.key}`, '.help')] = sub.help;
        visit(sub, `${path}.${sub.key}`);
      }
    }
    if (spec.kind === 'list' && spec.of) visit(spec.of, `${path}.0`);
  };
  for (const spec of fields) {
    out[tk(spec.key)] = spec.label;
    if (spec.help !== undefined) out[tk(spec.key, '.help')] = spec.help;
    visit(spec, spec.key);
  }
}

/** Every run-time-keyed string with its English text. */
export async function dynamicStrings(): Promise<Record<string, string>> {
  const out: Record<string, string> = { ...FIXED };
  const { describeSchema } = await import('../apps/web/src/lib/schema-form.ts');
  const describe = (schema: unknown, scope: string): void => {
    try {
      const specs: unknown = describeSchema(schema as Parameters<typeof describeSchema>[0]);
      formKeys(scope, specs as Spec[], out);
    } catch {
      /* a module with its own Settings component has no generated form */
    }
  };
  for (const id of readdirSync(MODULES).sort()) {
    let manifest: Record<string, unknown>;
    try {
      manifest = ((await import(join(MODULES, id, 'manifest.ts'))) as { default: Record<string, unknown> }).default;
    } catch {
      continue;
    }
    out[`module.${id}.name`] = String(manifest['name']);
    out[`module.${id}.description`] = String(manifest['description']);
    const page = manifest['page'] as { title: string } | undefined;
    if (page) out[`module.${id}.page`] = page.title;
    for (const s of (manifest['secrets'] as { name: string; label: string }[] | undefined) ?? []) out[`module.${id}.secret.${s.name}`] = s.label;
    describe(manifest['settings'], id);
  }
  // links (apps/server/src/core/links): name, description and the generated options form
  const linksDir = join(REPO_ROOT, 'apps/server/src/core/links');
  for (const f of readdirSync(linksDir).sort()) {
    if (!f.endsWith('.ts') || ['index.ts', 'registry.ts'].includes(f) || f.endsWith('.test.ts')) continue;
    const src = readFileSync(join(linksDir, f), 'utf8');
    const m = /\bid:\s*'([\w-]+)',\s*name:\s*'([^']+)',\s*description:\s*'((?:[^'\\]|\\.)*)'/.exec(src);
    if (!m) continue;
    out[`links.${m[1]}.name`] = m[2]!;
    out[`links.${m[1]}.description`] = m[3]!.replace(/\\(.)/g, '$1');
    try {
      const mod = (await import(join(linksDir, f))) as Record<string, { id?: string; options?: unknown } | undefined>;
      for (const v of Object.values(mod)) if (v && typeof v === 'object' && v.id === m[1] && v.options) describe(v.options, `links.${m[1]}`);
    } catch {
      /* factory-built links keep their options inside the factory; listed in FIXED */
    }
  }
  // theme backgrounds
  for (const th of readdirSync(join(REPO_ROOT, 'themes')).sort()) {
    let src: string;
    try {
      src = readFileSync(join(REPO_ROOT, 'themes', th, 'theme.ts'), 'utf8');
    } catch {
      continue;
    }
    for (const m of src.matchAll(/\{\s*id:\s*'([\w-]+)',\s*name:\s*'([^']+)',\s*component/g)) out[`background.${m[1]}`] = m[2]!;
  }
  return out;
}


/** All strings a German translation must cover: call sites plus run-time-keyed ones (call sites win on a clash). */
export async function allStrings(): Promise<Record<string, string>> {
  const { extract } = await import('./i18n-extract.ts');
  const { strings } = extract();
  const merged: Record<string, string> = { ...(await dynamicStrings()), ...Object.fromEntries(strings) };
  return Object.fromEntries(Object.entries(merged).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
