import { createHash, randomUUID } from 'node:crypto';
import { HttpError } from './core.mjs';
import { widgetView } from '../platform/widgets.mjs';

export const platformOwner = 'wehrion-platform';
const slug = '[a-z][a-z0-9-]*';
const subject = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const timestamp = () => new Date().toISOString();
const keyHash = (value) => createHash('sha256').update(value).digest('hex');
const validID = (value) => typeof value === 'string' && value.length <= 128 && /^[a-zA-Z0-9_.:-]+$/.test(value);
const detail = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const active = (state) => !state?.status || state.status === 'active';
const relativeLink = (app, value) => {
  const base = '/apps/' + app;
  return typeof value === 'string' && value.startsWith(base + '/') &&
    /^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*\/?$/.test(value) ? value : base;
};

export function appPlatform({ store, catalog, invoke, portable, local }) {
  async function app(id) {
    const installed = await catalog.get(id);
    if (!installed) throw new HttpError(404, 'App unavailable.');
    return installed;
  }

  const control = (id) => store.get(platformOwner, 'app-control', id);
  async function requireActive(id) {
    const installed = await app(id);
    if (!active(await control(id))) throw new HttpError(423, 'This app is paused.');
    return installed;
  }

  async function apps() {
    return Promise.all((await catalog.list()).map(async ({ id, manifest, resources, stack, stackUrl, portableKey }) => {
      const state = await control(id);
      return { id, manifest, resources, stack, stackUrl, downloadable: !!portableKey || !!local, archived: !!state?.archived, status: state?.status || 'active' };
    }));
  }

  async function updateControl(id, action, user) {
    const installed = await app(id);
    const plan = installed.manifest.lifecycle;
    const previous = await control(id);
    if (previous?.status === 'removing') throw new HttpError(409, 'This app is being removed.');
    const version = previous?.version || 0;
    const state = { ...previous, id, status: previous?.status || 'active', updatedAt: timestamp() };
    if (['archive', 'unarchive'].includes(action)) {
      const saved = await store.save(platformOwner, 'app-control', { ...state, archived: action === 'archive' }, version);
      return { archived: saved.archived, status: saved.status };
    }
    if (!['pause', 'resume'].includes(action)) throw new HttpError(400, 'Invalid app action.');
    const paused = action === 'pause';
    const target = paused ? 'paused' : 'active';
    if (state.status === target) return { archived: !!state.archived, status: target };
    if (['pausing', 'resuming'].includes(state.status) &&
        Date.now() - Date.parse(previous.updatedAt) < 60000) {
      throw new HttpError(409, 'An app lifecycle update is already running.');
    }
    if (plan.mode !== 'managed') {
      await store.save(platformOwner, 'app-control', { ...state, status: target }, version);
      return { archived: !!state.archived, status: target };
    }
    const transition = await store.save(platformOwner, 'app-control', { ...state, status: paused ? 'pausing' : 'resuming' }, version);
    try {
      const result = await invoke(installed, {
        contract: 1, kind: 'lifecycle', operation: plan[action], user,
        input: { previous: state.status, target },
      });
      if (result.error || result.data?.ready !== true) throw new Error('The app did not confirm the transition.');
    } catch {
      await finishControl(id, transition.status, 'attention');
      throw new HttpError(502, 'The app needs attention. Calls stay blocked. Check its lifecycle instructions, then retry.');
    }
    return finishControl(id, transition.status, target);
  }

  async function finishControl(id, expected, status) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await control(id);
      if (current?.status !== expected) throw new HttpError(409, 'The app lifecycle changed.');
      try {
        await store.save(platformOwner, 'app-control', { ...current, status, updatedAt: timestamp() }, current.version);
        return { archived: !!current.archived, status };
      } catch (error) {
        if (error.status !== 409 || attempt === 2) throw error;
      }
    }
  }

  async function notify(installed, user, event) {
    if (!event || typeof event !== 'object') return false;
    const types = installed.manifest.notifications;
    if (typeof event.type !== 'string' || !Object.hasOwn(types, event.type)) return false;
    const settings = await store.get(user, 'app-notification-settings', installed.id);
    if (settings?.enabled === false || !(settings?.types?.[event.type] ?? types[event.type].defaultEnabled)) return false;
    const message = detail(event.message, 300);
    if (!message) return false;
    const id = installed.id + ':' + keyHash(validID(event.id) ? event.id : randomUUID());
    const record = {
      id, app: installed.id, type: event.type, title: detail(event.title, 90) || types[event.type].title,
      message, href: relativeLink(installed.id, event.href), createdAt: timestamp(),
      expires: Math.floor(Date.now() / 1000) + 30 * 86400,
    };
    try {
      await store.save(user, 'app-notifications', record, 0);
      return true;
    } catch (error) {
      if (error.status !== 409) throw error;
      return false;
    }
  }

  async function operation(id, name, input, user, { version, source } = {}) {
    const installed = await requireActive(id);
    const contract = installed.manifest.operations[name];
    if (!Object.hasOwn(installed.manifest.operations, name) || (source && (!contract.shared || version !== contract.version ||
        !source.manifest.uses.includes(id + '/' + name + '@' + version)))) {
      throw new HttpError(404, 'This API connection is unavailable.');
    }
    const result = await invoke(installed, {
      contract: 1, kind: 'operation', operation: name, version: contract.version,
      input, user, ...(source && { source: source.id }),
    });
    if (result.error) throw new HttpError(400, detail(result.error, 300) || 'The app rejected the request.');
    if (!Object.hasOwn(result, 'data')) throw new HttpError(502, 'The app returned an invalid response.');
    if (Array.isArray(result.notifications)) {
      await Promise.allSettled(result.notifications.slice(0, 5).map((event) => notify(installed, user, event)));
    }
    return result.data;
  }

  async function service(id, iam, body) {
    const caller = await app(id);
    const callerArn = iam?.userArn || '';
    const ownsRole = [caller.roleArn, ...(caller.serviceRoleArns || [])].some((role) => {
      const match = /^arn:([^:]+):iam::(\d+):role\/(?:.*\/)?([^/]+)$/.exec(role || '');
      return match && callerArn.startsWith(`arn:${match[1]}:sts::${match[2]}:assumed-role/${match[3]}/`);
    });
    if (local || !ownsRole) throw new HttpError(403, 'App service identity is not allowed.');
    if (!active(await control(id))) throw new HttpError(423, 'This app is paused.');
    if (typeof body.user !== 'string' || !subject.test(body.user)) throw new HttpError(400, 'A workspace user is required.');
    if (body.action === 'notify') {
      if (!validID(body.event?.id)) throw new HttpError(400, 'A stable notification ID is required.');
      return { delivered: await notify(caller, body.user, body.event) };
    }
    if (body.action === 'status') return { status: 'active' };
    if (body.action === 'call' && typeof body.target === 'string' && typeof body.operation === 'string' &&
        body.input && typeof body.input === 'object' && !Array.isArray(body.input)) {
      return operation(body.target, body.operation, body.input, body.user, { version: body.version, source: caller });
    }
    throw new HttpError(400, 'Invalid app service request.');
  }

  async function dashboardWidget(id, widgetId, user, method, body) {
    const installed = await requireActive(id);
    const definition = installed.manifest.widgets?.find((widget) => widget.id === widgetId);
    if (!definition || (await control(id))?.archived) throw new HttpError(404, 'Widget unavailable.');
    const key = id + ':' + widgetId;
    const saved = await store.get(user, 'app-widget-settings', key);
    const fields = definition.fields || [];
    if (method === 'PUT') {
      const values = Object.fromEntries(fields.map((field) => {
        const value = detail(body?.[field.id], 120);
        if (value && field.options && !field.options.includes(value)) throw new HttpError(400, 'Invalid widget setting.');
        return [field.id, value];
      }));
      return (await store.save(user, 'app-widget-settings', { id: key, values }, saved?.version || 0)).values;
    }
    if (method !== 'GET') throw new HttpError(405, 'This widget action is unavailable.');
    if (body === 'settings') return saved?.values || {};
    const result = await invoke(installed, {
      contract: 1, kind: 'widget', widget: widgetId, user, settings: saved?.values || {},
    });
    return widgetView(id, result);
  }

  async function download(id) {
    const installed = await app(id);
    if (!local && !installed.portableKey) throw new HttpError(404, 'No portable bundle for this release.');
    const version = installed.manifest.version;
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new HttpError(404, 'No portable bundle for this release.');
    return portable.download(id, version);
  }

  async function admin(path, method, body, user) {
    const widget = new RegExp('^/api/platform/apps/(' + slug + ')/widgets/(' + slug + ')(/settings)?$').exec(path);
    if (widget && (method === 'GET' || (method === 'PUT' && widget[3]))) {
      return dashboardWidget(widget[1], widget[2], user, method, widget[3] && method === 'GET' ? 'settings' : body);
    }
    if (path === '/api/platform/apps' && method === 'GET') return apps();
    if (path === '/api/platform/notifications' && method === 'GET') {
      return (await store.list(user, 'app-notifications'))
        .filter((item) => !item.read && item.expires > Date.now() / 1000)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 30);
    }
    const [prefix, id] = path.slice('/api/platform/'.length).split('/');
    if (prefix === 'read' && method === 'POST' && validID(id)) {
      const entry = await store.get(user, 'app-notifications', id);
      if (entry && !entry.read) {
        try {
          await store.save(user, 'app-notifications', { ...entry, read: true }, entry.version);
        } catch (error) {
          if (error.status !== 409) throw error;
        }
      }
      return { ok: true };
    }
    const match = new RegExp('^/api/platform/apps/(' + slug + ')/(control|ideas|notifications|connect)$').exec(path);
    if (!match) throw new HttpError(404, 'Platform endpoint unavailable.');
    const [, appId, section] = match;
    const installed = await app(appId);
    if (section === 'control' && method === 'POST') return updateControl(appId, body.action, user);
    if (section === 'connect' && method === 'POST' && typeof body.target === 'string' && typeof body.operation === 'string' &&
        body.input && typeof body.input === 'object' && !Array.isArray(body.input)) {
      await requireActive(appId);
      return operation(body.target, body.operation, body.input, user, { version: body.version, source: installed });
    }
    if (section === 'notifications') {
      const current = await store.get(user, 'app-notification-settings', appId);
      const defaults = Object.fromEntries(Object.entries(installed.manifest.notifications).map(([type, spec]) => [type, spec.defaultEnabled]));
      const types = { ...defaults, ...current?.types };
      if (method === 'GET') return { enabled: current?.enabled ?? true, types };
      if (method === 'PUT' && typeof body.enabled === 'boolean' && body.types && typeof body.types === 'object') {
        for (const type of Object.keys(defaults)) if (typeof body.types[type] === 'boolean') types[type] = body.types[type];
        return store.save(user, 'app-notification-settings', { id: appId, enabled: body.enabled, types }, current?.version || 0);
      }
    }
    if (section === 'ideas') {
      const current = await store.get(user, 'app-ideas', appId);
      const items = current?.items || [];
      if (method === 'GET') return items;
      if (method === 'POST') {
        const name = detail(body.name, 120);
        const description = detail(body.description, 1600);
        const modifiers = detail(body.modifiers, 1000);
        if (!name || !description || !['api', 'notification', 'widget'].includes(body.kind)) throw new HttpError(400, 'Enter a name and description.');
        if (items.length >= 50) throw new HttpError(400, 'This app has reached its idea limit.');
        const next = [...items, { id: randomUUID(), kind: body.kind, name, description, modifiers }];
        await store.save(user, 'app-ideas', { id: appId, items: next }, current?.version || 0);
        return next;
      }
      if (method === 'DELETE' && current) {
        const next = items.filter((entry) => entry.id !== body.id);
        await store.save(user, 'app-ideas', { id: appId, items: next }, current.version);
        return next;
      }
    }
    throw new HttpError(405, 'This platform action is unavailable.');
  }

  return {
    admin, service, operation, download,
    async asset(id, asset) {
      const installed = await requireActive(id);
      return invoke(installed, { contract: 1, kind: 'asset', asset });
    },
  };
}
