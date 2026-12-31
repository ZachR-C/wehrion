import { readdirSync, readFileSync } from 'node:fs';
import { widgetDefinition } from './widgets.mjs';

const slug = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const version = /^\d+\.\d+\.\d+$/;
const nonempty = (value) => typeof value === 'string' && value.trim().length > 0;
const strings = (values) => Array.isArray(values) && values.every(nonempty);
const ideas = (values) => Array.isArray(values) && values.every((idea) =>
  idea && nonempty(idea.name) && nonempty(idea.description) && typeof idea.modifiers === 'string');
const removalFields = (removal) => ['inventory', 'external', 'shared', 'procedure'].flatMap((key) => removal?.[key] || []);
const entries = (value) => value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : null;

export function readApp(directory, id, { allowDraft = false } = {}) {
  const fail = (why) => { throw new Error(id + ': ' + why); };
  const read = (path) => JSON.parse(readFileSync(new URL(path, directory), 'utf8'));
  const manifest = read('manifest.json');
  const { operations, notifications, lifecycle } = manifest;
  if (manifest.contract !== 1 || id !== manifest.id || !slug.test(id) || id.length > 32 ||
      !version.test(manifest.version) || !nonempty(manifest.title) || !nonempty(manifest.summary)) {
    fail('invalid ID, title, summary, contract, or version');
  }
  if (![manifest.functions, manifest.goals, manifest.workflow, manifest.uses].every(strings) ||
      !ideas(manifest.apiIdeas) || !ideas(manifest.notificationIdeas)) fail('missing functions, goals, workflow, uses, or proposal inventories');
  if ((!manifest.apiIdeas.length && !nonempty(manifest.review?.noApiIdeasReason)) ||
      (!manifest.notificationIdeas.length && !nonempty(manifest.review?.noNotificationIdeasReason))) {
    fail('review both proposal categories and document any empty category');
  }
  if (!entries(operations)?.every(([key, spec]) => slug.test(key) && spec && Number.isSafeInteger(spec.version) &&
      spec.version > 0 && nonempty(spec.summary) && typeof spec.shared === 'boolean' &&
      entries(spec.input) && entries(spec.output))) fail('invalid operation contract');
  if (!manifest.uses.every((use) => /^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*@[1-9]\d*$/.test(use))) fail('invalid dependency reference');
  if (!entries(notifications)?.every(([key, type]) => slug.test(key) && type && nonempty(type.title) &&
      nonempty(type.summary) && typeof type.defaultEnabled === 'boolean')) fail('invalid notification contract');
  if (!lifecycle || !['on-demand', 'managed', 'manual'].includes(lifecycle.mode) ||
      ![lifecycle.behavior, lifecycle.retained, lifecycle.residualCosts].every(nonempty) ||
      (lifecycle.mode === 'managed' &&
        (!slug.test(lifecycle.pause || '') || !slug.test(lifecycle.resume || '') ||
          lifecycle.pause === lifecycle.resume ||
          [lifecycle.pause, lifecycle.resume].some((operation) => Object.hasOwn(operations, operation))))) {
    fail('invalid lifecycle plan or managed hooks');
  }
  if (manifest.widget && (manifest.widget.id !== id || ['activity', 'calendar', 'quick-actions', 'upcoming', 'recent-notes', 'library'].includes(id) || !nonempty(manifest.widget.title) || !nonempty(manifest.widget.text))) fail('invalid widget');
  if (!Array.isArray(manifest.widgets) || manifest.widgets.length > 12 || !manifest.widgets.every(widgetDefinition) ||
      new Set(manifest.widgets.map((widget) => widget.id)).size !== manifest.widgets.length ||
      !ideas(manifest.widgetIdeas) ||
      (!manifest.widgetIdeas.length && !nonempty(manifest.review?.noWidgetIdeasReason))) fail('declare widgets and review widget ideas');
  if (manifest.widgets.length) readFileSync(new URL('backend/widgets.mjs', directory));
  const releases = readdirSync(new URL('releases/', directory))
    .filter((name) => /^\d+\.\d+\.\d+\.json$/.test(name))
    .map((name) => {
      const release = read('releases/' + name);
      if (name !== release.version + '.json' || !/^\d{4}-\d{2}-\d{2}$/.test(release.date) ||
          !nonempty(release.summary) || !strings(release.changes) || !release.changes.length) fail('invalid release ' + name);
      return release;
    }).sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));
  const publishable = [manifest.summary, lifecycle.behavior, lifecycle.retained, lifecycle.residualCosts,
    ...removalFields(manifest.removal), manifest.review?.noApiIdeasReason, manifest.review?.noNotificationIdeasReason, manifest.review?.noWidgetIdeasReason,
    releases[0]?.summary, ...(releases[0]?.changes || [])];
  if (!allowDraft && publishable.some((item) => typeof item === 'string' && item.startsWith('TODO:'))) {
    fail('replace the starter placeholders before building or deploying');
  }
  if (releases[0]?.version !== manifest.version) fail('current release must match the highest release entry');
  const removal = manifest.removal;
  if (!removal || ![removal.inventory, removal.external, removal.shared, removal.procedure].every(strings) ||
      !removal.inventory.length || !removal.procedure.length) fail('missing app removal and ownership inventory');
  readFileSync(new URL('APP.md', directory));
  readFileSync(new URL('REMOVE.md', directory));
  readFileSync(new URL('web/index.mjs', directory));
  readFileSync(new URL('backend/index.mjs', directory));
  return { ...manifest, releases };
}
