import { readdirSync } from 'node:fs';
import { readApp } from '../platform/manifest.mjs';

export function localCatalog() {
  const directory = new URL('../apps/', import.meta.url);
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^[a-z][a-z0-9-]*$/.test(entry.name))
    .flatMap(({ name }) => {
      try {
        return [{
          id: name,
          manifest: readApp(new URL(name + '/', directory), name, { allowDraft: true }),
          resources: [],
          stack: 'Local preview',
        }];
      } catch (error) {
        console.error('Skipping app in local preview:', error.message);
        return [];
      }
    });
}
