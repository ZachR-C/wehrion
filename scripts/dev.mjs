import { createServer } from 'node:http';
import { mkdir, readFile, writeFile, stat, rename, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { workspace, HttpError } from '../server/core.mjs';
import { localCatalog } from '../server/installed-apps.mjs';

const port = Number(process.env.PORT || 4587);
const origin = `http://127.0.0.1:${port}`;
const directory = process.env.MERIDIAN_DEV_DATA
  ? pathToFileURL(resolve(process.env.MERIDIAN_DEV_DATA) + '/')
  : new URL('../.dev/', import.meta.url);
const dataFile = new URL('workspace.json', directory);
await mkdir(directory, { recursive: true });
const items = JSON.parse(await readFile(dataFile, 'utf8').catch((error) => {
  if (error.code === 'ENOENT') return '{}';
  throw error;
}));
let pending = Promise.resolve();
const file = (id) => new URL(id, directory);
const fakeUser = { id: 'local-admin', name: 'Local Administrator' };
const ownedKey = (user, type, id = '') => user + '/' + type + '/' + id;
const saveFile = () => {
  const contents = JSON.stringify(items, null, 2);
  pending = pending.catch(() => {}).then(async () => {
    await writeFile(file('workspace.tmp'), contents);
    await rename(file('workspace.tmp'), dataFile);
  });
  return pending;
};
const conflict = () => new HttpError(409, 'This item changed. Reload it and try again.');
const apps = localCatalog();
const handler = workspace({
  catalog: { list: async () => apps, get: async (id) => apps.find((app) => app.id === id) },
  local: true,
  origin,
  auth: {
    user: async () => fakeUser,
    logout: () => ({ statusCode: 303, headers: { location: '/' } }),
  },
  store: {
    async list(user, type) {
      return Object.entries(items).filter(([key]) => key.startsWith(ownedKey(user, type))).map(([, value]) => value);
    },
    async get(user, type, id) {
      return items[ownedKey(user, type, id)];
    },
    async save(user, type, item, version) {
      const key = ownedKey(user, type, item.id);
      if ((items[key]?.version || 0) !== version) throw conflict();
      items[key] = { ...item, version: version + 1 };
      const saved = items[key];
      await saveFile();
      return saved;
    },
    async remove(user, type, id, version) {
      const key = ownedKey(user, type, id);
      if (items[key]?.version !== version) throw conflict();
      delete items[key];
      await saveFile();
    },
  },
  files: {
    async upload() {
      const id = randomUUID();
      return { id, url: '/local-upload/' + id };
    },
    async confirm(user, id) {
      return { id, bytes: (await stat(file(id)).catch(() => { throw new HttpError(400, 'Upload not found.'); })).size };
    },
    async download(user, id, name) {
      return '/local-upload/' + id + '?filename=' + encodeURIComponent(name);
    },
    async cleanup(user, id) {
      await unlink(file(id));
    },
  },
  portable: {
    async download(id) {
      const target = file(id + '-portable-review.json');
      await promisify(execFile)('python3', [
        fileURLToPath(new URL('./portable.py', import.meta.url)),
        'export', id, '--output', fileURLToPath(target),
      ]);
      return { body: await readFile(target, 'utf8') };
    },
  },
  async invoke(app, event) {
    if (event.kind === 'asset') {
      const value = await readFile(new URL('../apps/' + app.id + '/web/' + event.asset, import.meta.url), 'utf8').catch((error) => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
      return value === null ? { missing: true } : { asset: value };
    }
    if (event.kind === 'widget') {
      const { renderWidget } = await import(new URL('../apps/' + app.id + '/backend/widgets.mjs', import.meta.url));
      return renderWidget(event);
    }
    const { handler } = await import(new URL('../apps/' + app.id + '/backend/index.mjs', import.meta.url));
    return handler(event);
  },
});

createServer(async (request, response) => {
  if (request.headers.host !== new URL(origin).host) {
    response.writeHead(403).end();
    return;
  }
  try {
    const url = new URL(request.url, origin);
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > 25 * 1024 * 1024) {
        response.writeHead(413).end();
        return;
      }
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    const artifact = /^\/local-upload\/([a-f0-9-]{36})$/.exec(url.pathname);
    if (artifact && request.method === 'PUT' && request.headers.origin === origin) {
      await writeFile(file(artifact[1]), bytes);
      response.writeHead(200).end();
    } else if (artifact && request.method === 'GET') {
      const content = await readFile(file(artifact[1]));
      const filename = encodeURIComponent(url.searchParams.get('filename') || 'download').replace(/'/g, '%27');
      response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': "attachment; filename*=UTF-8''" + filename });
      response.end(content);
    } else {
      const result = await handler({
        rawPath: url.pathname, requestContext: { http: { method: request.method } },
        headers: request.headers, queryStringParameters: Object.fromEntries(url.searchParams),
        body: bytes.toString(),
      });
      response.writeHead(result.statusCode, { ...result.headers, ...(result.cookies && { 'Set-Cookie': result.cookies }) });
      response.end(result.body);
    }
  } catch (error) {
    console.error(error.message);
    response.writeHead(500).end('Local request failed.');
  }
}).listen(port, '127.0.0.1', () => console.log('Wehrion local preview: ' + origin));
