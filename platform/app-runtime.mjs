import { readFile } from 'node:fs/promises';
import { handler as appHandler } from './backend/index.mjs';

const validPath = /^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(mjs|js|css|json)$/;

export async function handler(event) {
  if (event.contract !== 1) return { error: 'Unsupported platform contract.' };
  if (event.kind === 'widget') return (await import('./backend/widgets.mjs')).renderWidget(event);
  if (event.kind !== 'asset') return appHandler(event);
  if (!validPath.test(event.asset)) return { missing: true };
  try {
    const content = await readFile(new URL('./web/' + event.asset, import.meta.url), 'utf8');
    if (Buffer.byteLength(content) > 2_000_000) return { missing: true };
    return { asset: content };
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') return { missing: true };
    throw error;
  }
}
