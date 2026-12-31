import { esc, icon } from './ui.mjs';

export const bundleLimit = 4_000_000;
const appId = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const version = /^\d+\.\d+\.\d+$/;

export function inspectBundle(raw) {
  if (!raw || raw.length > bundleLimit) throw new Error('Choose an app bundle under 4 MB.');
  const bundle = JSON.parse(raw);
  if (!bundle || bundle.format !== 'wehrion-app' || bundle.version !== 1 ||
      !appId.test(bundle.app?.id || '') || bundle.app.id.length > 32 ||
      typeof bundle.app.title !== 'string' || !version.test(bundle.app.release || '') ||
      !bundle.files || typeof bundle.files !== 'object' || Array.isArray(bundle.files) ||
      !Array.isArray(bundle.setup?.fields) || bundle.setup.fields.length > 20 ||
      !Array.isArray(bundle.setup?.steps) || !Array.isArray(bundle.setup?.resources)) {
    throw new Error('This file is not a supported Wehrion app bundle.');
  }
  if (!bundle.setup.fields.every((field) => field && appId.test(field.id || '') && field.id.length <= 28 &&
      ['text', 'secret'].includes(field.type) && typeof field.label === 'string' &&
      typeof field.required === 'boolean' && typeof field.help === 'string') ||
      new Set(bundle.setup.fields.map((field) => field.id)).size !== bundle.setup.fields.length ||
      ![...bundle.setup.steps, ...bundle.setup.resources].every((item) => typeof item === 'string') ||
      typeof bundle.setup.summary !== 'string' || Object.keys(bundle.files).length > 300) {
    throw new Error('The app has invalid installation instructions.');
  }
  const embedded = (name) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(bundle.files[name]), (char) => char.charCodeAt(0))));
  const stable = (value) => JSON.stringify(value, (_, entry) =>
    entry && typeof entry === 'object' && !Array.isArray(entry)
      ? Object.fromEntries(Object.keys(entry).sort().map((key) => [key, entry[key]]))
      : entry);
  try {
    const manifest = embedded('manifest.json');
    const setup = embedded('setup.json');
    const setupView = Object.fromEntries(['summary', 'steps', 'resources', 'fields'].map((key) => [key, setup[key]]));
    if (manifest.id !== bundle.app.id || manifest.title !== bundle.app.title || manifest.version !== bundle.app.release ||
        stable(setupView) !== stable(bundle.setup)) throw new Error('metadata mismatch');
  } catch {
    throw new Error('The package header does not match its embedded manifest and setup.');
  }
  return bundle;
}

export function importSetup(bundle) {
  const list = (items) => items.length
    ? '<ul class="platform-list">' + items.map((item) => '<li>' + esc(item) + '</li>').join('') + '</ul>'
    : '<p>No additional requirements.</p>';
  const fields = bundle.setup.fields.map((field) => field.type === 'secret'
    ? `<p class="platform-entry"><strong>${esc(field.label)}</strong> · ${field.required ? 'Required' : 'Optional'}<br>${esc(field.help)}<br><small>Enter this in the installer’s private terminal prompt.</small></p>`
    : `<label>${esc(field.label)}<input name="${esc(field.id)}" ${field.required ? 'required' : ''} maxlength="1000" autocomplete="off">
      <small>${esc(field.help)}</small></label>`).join('');
  return `<p>${esc(bundle.setup.summary)}</p><h3>Resources in the destination account</h3>${list(bundle.setup.resources)}
    <h3>Setup checklist</h3>${list(bundle.setup.steps)}
    <form class="platform-form" data-platform-form="install"><h3>Installation inputs</h3>${fields || '<p>None required for this app.</p>'}
      <p class="muted">Review the sender, source code, and AWS permissions before deploying. The plan contains the app source and only the settings entered here.</p>
      <button class="button primary">${icon('download', 16)} Download installation plan</button>
    </form><p class="muted"><strong>Review and install from your Wehrion repository</strong></p>
    <code>python3 scripts/portable.py import ${esc(bundle.app.id)}.wehrion-install.json</code>
    <p class="muted">The installer shows a plan first. Run it again with <code>--apply ${esc(bundle.app.id)}</code> after review and sign in to the destination AWS account.</p>`;
}

export function saveInstallPlan(bundle, fields) {
  const settings = Object.fromEntries(bundle.setup.fields.filter((field) => field.type === 'text')
    .map(({ id }) => [id, String(fields.get(id) || '').trim()]));
  const plan = JSON.stringify({ format: 'wehrion-install', version: 1, settings, bundle });
  const url = URL.createObjectURL(new Blob([plan], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = bundle.app.id + '.wehrion-install.json';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
