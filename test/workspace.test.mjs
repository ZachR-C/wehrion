import assert from 'node:assert/strict';
import test from 'node:test';
import { workspace, HttpError } from '../server/core.mjs';
import { localCatalog } from '../server/installed-apps.mjs';
import { appPlatform } from '../server/platform.mjs';
import { countStreak } from '../public/ui.mjs';
import { handler as capture } from '../apps/quick-capture/backend/index.mjs';

const origin = 'https://workspace.example.test';
const example = localCatalog().find((app) => app.id === 'quick-capture');
const user = 'b27502a0-e117-4db9-bd67-c357e26e1ebc';

function memoryStore() {
  const rows = new Map();
  const key = (owner, group, id) => [owner, group, id].join('/');
  return {
    async get(owner, group, id) { return rows.get(key(owner, group, id)); },
    async list(owner, group) {
      return [...rows].filter(([lookup]) => lookup.startsWith(key(owner, group, ''))).map(([, value]) => value);
    },
    async save(owner, group, entry, version) {
      const lookup = key(owner, group, entry.id);
      if ((rows.get(lookup)?.version || 0) !== version) throw new HttpError(409, 'Version conflict.');
      const result = { ...entry, version: version + 1 };
      rows.set(lookup, result);
      return result;
    },
  };
}

function request(path, { method = 'GET', admin = false, requestOrigin = origin, body } = {}) {
  return {
    rawPath: path,
    requestContext: { domainName: new URL(origin).host, http: { method } },
    cookies: admin ? ['session=admin'] : [],
    headers: { origin: requestOrigin },
    body: body && JSON.stringify(body),
  };
}

test('anonymous requests can see sign-in while app assets, API, extension and downloads require admin', async () => {
  const handler = workspace({ origin, auth: { user: async () => null } });
  const login = await handler(request('/'));
  assert.equal(login.statusCode, 200);
  assert.match(login.body, /Administrator sign-in/);
  assert.match(login.headers['cache-control'], /no-store/);
  const extensionPage = await handler(request('/apps/quick-capture'));
  assert.equal(extensionPage.statusCode, 303);
  for (const path of ['/api/workspace', '/assets/app.mjs', '/assets/apps/quick-capture/index.mjs', '/api/projects/abc/download']) {
    assert.equal((await handler(request(path))).statusCode, 401);
  }
  assert.equal((await handler(request('/api/apps/quick-capture/format', {
    method: 'POST', body: { text: 'example' },
  }))).statusCode, 401);
});

test('cross-origin writes are rejected and app operations are allowlisted', async () => {
  const calls = [];
  const admin = { id: 'admin-sub', name: 'admin' };
  const handler = workspace({
    origin,
    auth: { user: async (cookies) => cookies.session === 'admin' ? admin : null },
    store: memoryStore(),
    catalog: { get: async (id) => id === example.id ? example : null },
    invoke: async (...args) => { calls.push(args); return { data: { items: 1 } }; },
  });
  const path = '/api/apps/quick-capture/';
  const options = { method: 'POST', admin: true, body: { text: 'example' } };
  assert.equal((await handler(request(path + 'format', { ...options, requestOrigin: 'https://other.test' }))).statusCode, 403);
  assert.equal((await handler(request(path + 'unknown', options))).statusCode, 404);
  assert.equal(calls.length, 0);
  assert.equal((await handler(request(path + 'format', options))).statusCode, 200);
  assert.deepEqual(calls, [[example, {
    contract: 1, kind: 'operation', operation: 'format', version: 1, input: { text: 'example' }, user: admin.id,
  }]]);
});

test('visit and work streaks count separately across a month boundary', () => {
  const activity = [
    { kind: 'visit', date: '2026-12-31' },
    { kind: 'visit', date: '2027-01-01' },
    { kind: 'work', date: '2026-12-31' },
  ];
  assert.equal(countStreak(activity, 'visit', '2027-01-01'), 2);
  assert.equal(countStreak(activity, 'work', '2027-01-01'), 1);
  assert.equal(countStreak(activity, 'work', '2027-01-02'), 0);
});

test('the extension normalizes existing bullets into a checklist', async () => {
  const response = await capture({ contract: 1, operation: 'format', input: { text: 'Ship workspace\r\n\n* [x] Review downloads' } });
  assert.deepEqual(response.data, { markdown: '- [ ] Ship workspace\n- [ ] Review downloads', items: 2 });
  assert.equal(response.notifications[0].type, 'formatted');
});


test('app lifecycle blocks operations and assets while preserving state and archived listings', async () => {
  let executions = 0;
  const store = memoryStore();
  const platform = appPlatform({
    store, catalog: { get: async () => example, list: async () => [example] },
    invoke: async () => { executions++; return { data: true }; },
  });
  const control = '/api/platform/apps/quick-capture/control';
  assert.deepEqual(await platform.admin(control, 'POST', { action: 'archive' }, user), { archived: true, status: 'active' });
  assert.equal(await platform.operation(example.id, 'format', {}, user), true);
  await platform.admin(control, 'POST', { action: 'pause' }, user);
  await assert.rejects(platform.operation(example.id, 'format', {}, user), { status: 423 });
  await assert.rejects(platform.asset(example.id, 'index.mjs'), { status: 423 });
  assert.equal(executions, 1);
  await platform.admin(control, 'POST', { action: 'resume' }, user);
  assert.equal((await platform.admin('/api/platform/apps', 'GET', null, user))[0].archived, true);
  assert.equal(await platform.operation(example.id, 'format', {}, user), true);
});

test('IAM service calls enforce app role ownership, permissions, version pins, and per-type notifications', async () => {
  const consumer = {
    id: 'consumer',
    roleArn: 'arn:aws:iam::123456789012:role/consumer-role',
    manifest: { uses: ['quick-capture/format@1'] },
  };
  const provider = { ...example, roleArn: 'arn:aws:iam::123456789012:role/capture-role' };
  const catalog = { get: async (id) => [consumer, provider].find((app) => app.id === id) };
  const platform = appPlatform({ catalog, store: memoryStore(), invoke: async (app, event) => capture(event) });
  const consumerIam = { userArn: 'arn:aws:sts::123456789012:assumed-role/consumer-role/test' };
  const providerIam = { userArn: 'arn:aws:sts::123456789012:assumed-role/capture-role/test' };
  const request = { action: 'call', user, target: 'quick-capture', operation: 'format', version: 1, input: { text: 'Act' } };
  await assert.rejects(platform.service(consumer.id, providerIam, request), { status: 403 });
  await assert.rejects(platform.service(consumer.id, consumerIam, { ...request, version: 2 }), { status: 404 });
  assert.equal((await platform.service(consumer.id, consumerIam, request)).markdown, '- [ ] Act');
  const notify = { action: 'notify', user, event: { id: 'test-ready-1', type: 'formatted', message: 'Ready.' } };
  assert.deepEqual(await platform.service(provider.id, providerIam, notify), { delivered: false });
  await platform.admin('/api/platform/apps/quick-capture/notifications', 'PUT', { enabled: true, types: { formatted: true } }, user);
  assert.deepEqual(await platform.service(provider.id, providerIam, notify), { delivered: true });
  assert.deepEqual(await platform.service(provider.id, providerIam, notify), { delivered: false });
  const messages = await platform.admin('/api/platform/notifications', 'GET', null, user);
  assert.equal(messages.length, 1);
  await platform.admin('/api/platform/read/' + messages[0].id, 'POST', {}, user);
  assert.deepEqual(await platform.admin('/api/platform/notifications', 'GET', null, user), []);
});


test('dashboard widgets invoke the app with user settings and reject outside links or paused reads', async () => {
  const original = { ...example, manifest: { ...example.manifest, widgets: [{ id: 'checklist', title: 'List',
    fields: [{ id: 'mode', label: 'Mode', options: ['Work', 'Personal'] }],
  }] } };
  let called;
  const platform = appPlatform({
    store: memoryStore(),
    catalog: { get: async (id) => id === original.id ? original : null },
    invoke: async (_app, event) => {
      called = event;
      return { blocks: [{ type: 'list', items: [
        { title: 'Open app', href: '/apps/quick-capture/checklist' },
        { title: 'Another app', href: '/apps/other' },
        { title: 'External', href: 'https://example.test' },
      ] }, { type: 'html', source: '<script>' }] };
    },
  });
  const route = '/api/platform/apps/quick-capture/widgets/checklist';
  await assert.rejects(platform.admin(route + '/settings', 'PUT', { mode: 'Invalid' }, user), { status: 400 });
  await platform.admin(route + '/settings', 'PUT', { mode: 'Work', unexpected: 'discard' }, user);
  const view = await platform.admin(route, 'GET', null, user);
  assert.equal(called.user, user);
  assert.deepEqual(called.settings, { mode: 'Work' });
  assert.deepEqual(view.blocks[0].items.map(({ href }) => href), ['/apps/quick-capture/checklist', '', '']);
  assert.equal(view.blocks.length, 1);
  await platform.admin('/api/platform/apps/quick-capture/control', 'POST', { action: 'pause' }, user);
  await assert.rejects(platform.admin(route, 'GET', null, user), { status: 423 });
});
