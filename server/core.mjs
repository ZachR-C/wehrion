import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { appPlatform } from './platform.mjs';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const isAppPage = (path) => /^\/apps(?:\/[a-z0-9-]+)+\/?$/.test(path);
const legacyAppPage = /^\/extensions(?=\/|$)/;
const pagePaths = new Set(['/', '/calendar', '/notes', '/library', '/apps']);
const assets = new Map([
  ['/assets/app.mjs', 'text/javascript; charset=utf-8'],
  ['/assets/ui.mjs', 'text/javascript; charset=utf-8'],
  ['/assets/theme.mjs', 'text/javascript; charset=utf-8'],
  ['/assets/portability.mjs', 'text/javascript; charset=utf-8'],
  ['/assets/platform.mjs', 'text/javascript; charset=utf-8'],
  ['/assets/style.css', 'text/css; charset=utf-8'],
]);
const types = new Set(['notes', 'events', 'projects']);
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const headers = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'x-robots-tag': 'noindex, nofollow',
  'referrer-policy': 'no-referrer',
  'strict-transport-security': 'max-age=31536000',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://*.amazonaws.com; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
};
const reply = (statusCode, body, type = 'text/plain; charset=utf-8') =>
  ({ statusCode, headers: { 'content-type': type }, body });
const json = (data, status = 200) => reply(status, JSON.stringify(data), 'application/json; charset=utf-8');
const redirect = (location) => ({ statusCode: 303, headers: { location } });
const now = () => new Date().toISOString();
const staticFile = async (path, type) =>
  reply(200, await readFile(new URL('../public/' + path, import.meta.url), 'utf8'), type);
const bodyOf = (event) => {
  const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString() : event.body;
  if (!raw || Buffer.byteLength(raw) > 230000) throw new HttpError(400, 'Invalid request size.');
  try {
    const body = JSON.parse(raw);
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {}
  throw new HttpError(400, 'Send a JSON object.');
};

function text(value, name, limit, required = true) {
  if (typeof value === 'string' && value.length <= limit && (!required || value.trim())) return value;
  if (!required && value == null) return '';
  throw new HttpError(400, `${name} must be ${required ? 'between 1 and ' : 'at most '}${limit} characters.`);
}

function date(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(value + 'T00:00:00Z');
    if (Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === value) return value;
  }
  throw new HttpError(400, 'Choose a valid date.');
}

function time(value) {
  if (!value || /^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return value || '';
  throw new HttpError(400, 'Choose a valid time.');
}

function httpsLink(value) {
  if (!value) return '';
  try {
    const link = new URL(text(value, 'Link', 1500));
    if (link.protocol === 'https:' && !link.username && !link.password) return link.href;
  } catch {}
  throw new HttpError(400, 'Use an HTTPS link.');
}

async function recordActivity(store, user, day, kind) {
  const activityDate = date(day);
  if (Math.abs(Date.parse(activityDate) - Date.parse(now().slice(0, 10))) > 86400000) {
    throw new HttpError(400, 'Use today’s local date.');
  }
  const id = activityDate + '-' + kind;
  if (await store.get(user, 'activity', id)) return;
  try {
    await store.save(user, 'activity', { id, date: activityDate, kind }, 0);
  } catch (error) {
    if (error.status !== 409) throw error;
  }
}

async function prepare(type, body, previous, services, user) {
  const title = text(body.title, 'Title', 120).trim();
  if (type === 'notes') {
    return { title, kind: body.kind === 'document' ? 'document' : 'note', content: text(body.content, 'Content', 45000, false) };
  }
  if (type === 'events') {
    const start = time(body.time);
    const end = time(body.end);
    if (end && (!start || end < start)) throw new HttpError(400, 'End time must follow start time.');
    return { title, date: date(body.date), time: start, end, detail: text(body.detail, 'Details', 1000, false) };
  }

  const artifact = body.artifact;
  let file = previous?.file || null;
  if (artifact && artifact.id !== file?.id) {
    if (typeof artifact.id !== 'string' || !uuid.test(artifact.id)) throw new HttpError(400, 'Invalid upload.');
    const name = text(artifact.name, 'Filename', 180);
    const confirmed = await services.files.confirm(user, artifact.id);
    file = { ...confirmed, name };
  }
  return {
    title, detail: text(body.detail, 'Description', 4000, false),
    kind: ['app', 'repository', 'resource'].includes(body.kind) ? body.kind : 'app',
    repository: httpsLink(body.repository), source: httpsLink(body.source), release: httpsLink(body.release), file,
  };
}

export function workspace(services) {
  const { origin, auth, store, files } = services;
  const platform = appPlatform({
    ...services,
    catalog: services.catalog || { list: async () => [], get: async () => null },
  });
  const responseHeaders = { ...headers };
  if (auth.formOrigin) responseHeaders['content-security-policy'] += ' ' + auth.formOrigin;
  async function route(event) {
    const path = event.rawPath;
    const method = event.requestContext.http.method;
    const requestHeaders = event.headers || {};
    const query = event.queryStringParameters || {};
    const cookies = Object.fromEntries((event.cookies || []).map((value) => {
      const split = value.indexOf('=');
      return [value.slice(0, split).trim(), value.slice(split + 1)];
    }));

    if (!services.local && event.requestContext.domainName !== new URL(origin).host) {
      return reply(404, 'Not found.');
    }
    const broker = /^\/api\/platform\/service\/([a-z][a-z0-9-]*)$/.exec(path);
    if (broker && method === 'POST') {
      const iam = event.requestContext.authorizer?.iam;
      if (!iam) throw new HttpError(403, 'App service identity is required.');
      return json(await platform.service(broker[1], iam, bodyOf(event)));
    }
    if (!['GET', 'HEAD'].includes(method) && requestHeaders.origin !== origin) {
      throw new HttpError(403, 'Request origin is not allowed.');
    }
    if (method === 'GET' && path === '/auth/style.css') return staticFile('locked.css', 'text/css; charset=utf-8');
    if (method === 'GET' && path === '/auth/start') return auth.start();
    if (method === 'GET' && path === '/auth/callback') return auth.finish(query, cookies);
    if (method === 'POST' && path === '/auth/logout') return auth.logout();

    if (method === 'GET' && legacyAppPage.test(path)) return redirect(path.replace(legacyAppPage, '/apps'));
    const identity = await auth.user(cookies);
    if (!identity) {
      if (path === '/' && method === 'GET') {
        const page = await staticFile('locked.html', 'text/html; charset=utf-8');
        const message = {
          denied: 'This account does not have administrator access.',
          required: 'Sign-in expired or could not be completed. Try again.',
        }[query.signin];
        if (typeof message === 'string') page.body = page.body.replace('Administrator sign-in', message);
        return page;
      }
      if ((pagePaths.has(path) || isAppPage(path)) && method === 'GET') return redirect('/');
      return json({ error: 'Sign in required.' }, 401);
    }
    const user = identity.id;
    if (method === 'GET' && (pagePaths.has(path) || isAppPage(path))) return staticFile('index.html', 'text/html; charset=utf-8');
    if (method === 'GET' && path === '/assets/favicon.txt') return reply(204, '');
    const appAsset = /^\/assets\/apps\/([a-z][a-z0-9-]*)\/((?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(mjs|js|css|json))$/.exec(path);
    if (method === 'GET' && appAsset) {
      const result = await platform.asset(appAsset[1], appAsset[2]);
      const mime = { mjs: 'text/javascript', js: 'text/javascript', css: 'text/css', json: 'application/json' };
      if (result.missing || typeof result.asset !== 'string') return reply(404, 'Not found.');
      return reply(200, result.asset, mime[appAsset[3]] + '; charset=utf-8');
    }
    if (method === 'GET' && assets.has(path)) return staticFile(path.slice('/assets/'.length), assets.get(path));

    const bundle = /^\/api\/platform\/apps\/([a-z][a-z0-9-]*)\/download$/.exec(path);
    if (bundle && method === 'GET') {
      const result = await platform.download(bundle[1]);
      if (result.location) return redirect(result.location);
      return { ...reply(200, result.body, 'application/json'), headers: {
        'content-type': 'application/json',
        'content-disposition': 'attachment; filename="' + bundle[1] + '.wehrion.json"',
      }};
    }
    if (path.startsWith('/api/platform/')) {
      return json(await platform.admin(path, method, method === 'GET' ? null : bodyOf(event), user));
    }
    if (method === 'GET' && path === '/api/workspace') {
      const [notes, events, projects, activity, preferences] = await Promise.all([
        ...['notes', 'events', 'projects', 'activity'].map((type) => store.list(user, type)),
        store.get(user, 'settings', 'dashboard'),
      ]);
      const noteIndex = notes.map(({ id, title, kind, createdAt, updatedAt, version }) =>
        ({ id, title, kind, createdAt, updatedAt, version }));
      return json({ user: { name: identity.name }, notes: noteIndex, events, projects, activity, preferences: preferences || null, preview: !!services.local });
    }
    if (method === 'PUT' && path === '/api/preferences') {
      const body = bodyOf(event);
      if (!Number.isSafeInteger(body.version) || body.version < 0 || !Array.isArray(body.widgets) || body.widgets.length > 80) throw new HttpError(400, 'Invalid widget list.');
      const ids = new Set();
      const widgets = body.widgets.map((widget) => {
        if (!widget || typeof widget !== 'object') throw new HttpError(400, 'Invalid widget.');
        const { id, visible, wide } = widget;
        if (typeof id !== 'string' || !/^[a-z0-9-]{1,80}$/.test(id) || ids.has(id)) throw new HttpError(400, 'Invalid widget.');
        ids.add(id);
        return { id, visible: visible !== false, wide: wide === true };
      });
      return json(await store.save(user, 'settings', {
        id: 'dashboard', widgets, theme: ['light', 'dark', 'system'].includes(body.theme) ? body.theme : 'system',
      }, body.version || 0));
    }
    if (method === 'POST' && path === '/api/activity') {
      const body = bodyOf(event);
      await recordActivity(store, user, body.date, body.kind === 'work' ? 'work' : 'visit');
      return json({ ok: true });
    }
    if (method === 'POST' && path === '/api/files' && bodyOf(event).upload === true) return json(await files.upload(user));

    const download = /^\/api\/projects\/([a-f0-9-]+)\/download$/.exec(path);
    if (download && method === 'GET') {
      const project = await store.get(user, 'projects', download[1]);
      if (!project?.file) throw new HttpError(404, 'Download unavailable.');
      return redirect(await files.download(user, project.file.id, project.file.name));
    }
    const app = /^\/api\/(?:apps|extensions)\/([a-z0-9-]+)\/([a-z0-9-]+)$/.exec(path);
    if (app && method === 'POST') {
      return json(await platform.operation(app[1], app[2], bodyOf(event), user));
    }
    const item = /^\/api\/([a-z]+)(?:\/([a-f0-9-]+))?$/.exec(path);
    if (item && types.has(item[1])) {
      const [, type, id] = item;
      if (id && !uuid.test(id)) throw new HttpError(404, 'Item not found.');
      if (id && method === 'GET') {
        const record = await store.get(user, type, id);
        if (!record) throw new HttpError(404, 'Item not found.');
        return json(record);
      }
      if ((!id && method === 'POST') || (id && method === 'PUT')) {
        const body = bodyOf(event);
        if (id && (!Number.isSafeInteger(body.version) || body.version < 1)) throw new HttpError(400, 'Item version is required.');
        const existing = id && await store.get(user, type, id);
        if (id && !existing) throw new HttpError(404, 'Item not found.');
        const data = await prepare(type, body, existing, services, user);
        const saved = await store.save(user, type, {
          ...data, id: id || randomUUID(), createdAt: existing?.createdAt || now(), updatedAt: now(),
        }, id ? body.version : 0).catch(async (error) => {
          if (data.file && data.file.id !== existing?.file?.id && error.status === 409) {
            await files.cleanup(user, data.file.id).catch((cleanup) => console.error('Artifact cleanup failed', cleanup.name));
          }
          throw error;
        });
        if (existing?.file && existing.file.id !== saved.file?.id) {
          await files.cleanup(user, existing.file.id).catch((error) => console.error('Artifact cleanup failed', error.name));
        }
        return json(saved, id ? 200 : 201);
      }
      if (id && method === 'DELETE') {
        const { version } = bodyOf(event);
        if (!Number.isSafeInteger(version) || version < 1) throw new HttpError(400, 'Item version is required.');
        const existing = type === 'projects' && await store.get(user, type, id);
        await store.remove(user, type, id, version);
        if (existing?.file) await files.cleanup(user, existing.file.id).catch((error) => console.error('Artifact cleanup failed', error.name));
        return json({ ok: true });
      }
    }
    return json({ error: 'Not found.' }, 404);
  }

  return async (event) => {
    let result;
    try {
      result = await route(event);
    } catch (error) {
      if (!(error instanceof HttpError)) console.error('Request failed', error.name, error.message);
      result = json({ error: error instanceof HttpError ? error.message : 'The workspace could not complete that request.' }, error.status || 500);
    }
    return { ...result, headers: { ...responseHeaders, ...result.headers } };
  };
}
