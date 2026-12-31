import { api, button, esc, icon, iconButton } from './ui.mjs';
import { bundleLimit, importSetup, inspectBundle, saveInstallPlan } from './portability.mjs';

const base = (id) => 'platform/apps/' + id + '/';
const appLink = (id) => '/apps/' + id;
const titleOf = (app) => app.manifest.title;
const details = [
  ['overview', 'Overview'], ['functions', 'Functions'], ['apis', 'APIs'],
  ['ideas-api', 'API ideas'], ['notifications', 'Notifications'], ['ideas-notification', 'Notification ideas'],
  ['widgets', 'Widgets'], ['ideas-widget', 'Widget ideas'], ['goals', 'Goals'], ['aws', 'Setup & AWS'], ['releases', 'Releases'], ['removal', 'Removal'],
];
const list = (items) => items?.length
  ? '<ul class="platform-list">' + items.map((item) => '<li>' + esc(item) + '</li>').join('') + '</ul>'
  : '<p class="muted">None documented.</p>';
const link = (href, label) => /^https:\/\//.test(href || '')
  ? `<a class="button" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)} ${icon('upRight', 14)}</a>`
  : '';
const status = (app) => app.status === 'active' ? 'Active' :
  (app.status === 'attention' ? 'Needs attention' : app.status[0].toUpperCase() + app.status.slice(1));

function operationSpecs(app, sharedOnly = false) {
  return Object.entries(app.manifest.operations).filter(([, spec]) => !sharedOnly || spec.shared).map(([name, spec]) =>
    `<article class="platform-entry"><h3><code>${esc(app.id + '/' + name + '@' + spec.version)}</code></h3>
      <p>${esc(spec.summary)}</p><small class="muted">${spec.shared ? 'Available to declared consumers' : 'App only'}</small>
      <details><summary>Input and output</summary><pre>${esc(JSON.stringify({ input: spec.input, output: spec.output }, null, 2))}</pre></details></article>`
  ).join('');
}

export function createPlatformUi({ dialog, openDialog, notify, refresh, go, updateBell }) {
  let apps = [];
  let inbox = [];
  let showArchived = false;
  let timer;
  let busy = false;
  let initialized = false;
  let view = 0;
  let importBundle;
  let widgetTimer;
  let widgetPass = 0;
  let dispose = () => {};
  const seen = new Set();

  async function load() { apps = await api('platform/apps'); }
  const find = (id) => apps.find((app) => app.id === id);

  function launcher() {
    const visible = apps.filter((app) => app.archived === showArchived);
    return `<div class="app-views">${button('Installed', 'platform-filter:installed', '', 'button ' + (!showArchived ? 'subtle' : ''))}
      ${button('Archived', 'platform-filter:archived', '', 'button ' + (showArchived ? 'subtle' : ''))}</div>
      <div class="project-grid">${visible.map((app) => `<article class="panel project app-card">
      <div class="panel-title"><span class="tile-icon">${icon(app.manifest.icon || 'extensions')}</span><h2>${esc(titleOf(app))}</h2>
      <details class="app-menu"><summary aria-label="Manage ${esc(titleOf(app))}">•••</summary><div>
      ${button('App details', 'platform-details:' + app.id + ':overview')}
      ${button('Settings', 'platform-details:' + app.id + ':aws')}
      ${app.downloadable ? `<a class="button" href="/api/${base(app.id)}download">Download app</a>` : ''}
      ${button(app.archived ? 'Unarchive' : 'Archive', 'platform-control:' + app.id + ':' + (app.archived ? 'unarchive' : 'archive'))}
      ${app.manifest.lifecycle.mode === 'manual' ? button('Pause instructions', 'platform-details:' + app.id + ':aws') : ''}
      ${app.status === 'attention' ? button('Retry pause', 'platform-confirm:' + app.id + ':pause') : ''}
      ${button(app.status === 'active' ? 'Pause' : 'Resume', 'platform-confirm:' + app.id + ':' + (app.status === 'active' ? 'pause' : 'resume'))}
      </div></details></div>
      <p class="project-detail">${esc(app.manifest.summary)}</p><div class="app-card-actions">
      ${app.status === 'active' ? `<a class="button" data-route href="${appLink(app.id)}">Open app ${icon('arrow', 15)}</a>` : ''}
      <span class="app-status">${esc(status(app))} · ${esc(app.manifest.version)}</span></div></article>`).join('') ||
        `<p class="empty-inline">${showArchived ? 'No archived apps.' : 'No apps installed.'}</p>`}</div>`;
  }

  function detailsLayout(app, tab, body, apiMode = false) {
    const tabs = apiMode ? details.filter(([id]) => id === 'apis' || id === 'ideas-api') : details;
    return `<nav class="platform-tabs" aria-label="App details">${tabs.map(([id, label]) =>
      `<button type="button" class="button ${id === tab ? 'subtle' : ''}" aria-pressed="${id === tab}" data-action="${apiMode ? 'platform-api' : 'platform-details'}:${app.id}:${id}">${label}</button>`).join('')}</nav>
      <section class="platform-detail">${body}</section><p class="form-error" role="alert"></p>`;
  }

  async function showDetails(app, tab = 'overview', apiMode = false) {
    const request = ++view;
    const manifest = app.manifest;
    const title = titleOf(app) + (apiMode ? ' API' : '');
    const mode = apiMode ? 'platform-api' : 'platform-details';
    const set = (body) => openDialog(title, detailsLayout(app, tab, body, apiMode));
    set('<p class="muted">Loading…</p>');
    let content;
    if (tab === 'overview') content = `<p>${esc(manifest.summary)}</p><p class="muted">${esc(status(app))} · Version ${esc(manifest.version)}</p>`;
    if (tab === 'functions') content = list(manifest.functions);
    if (tab === 'widgets') content = (manifest.widgets || []).map((widget) =>
      `<article class="platform-entry"><h3>${esc(widget.title)}</h3><p>Add this widget from Dashboard → Customize.</p>
      ${widget.fields?.length && app.status === 'active' && !app.archived ? button('Configure widget', 'platform-widget:' + app.id + ':' + widget.id) : ''}</article>`).join('')
      || '<p class="muted">No custom widgets in this release.</p>';
    if (tab === 'goals') content = list(manifest.goals);
    if (tab === 'apis') content = operationSpecs(app) || '<p class="muted">No live APIs declared.</p>';
    if (tab === 'releases') content = manifest.releases.map((release) =>
      `<details class="platform-entry" ${release.version === manifest.version ? 'open' : ''}><summary>
      ${esc(release.version)} · ${esc(release.date)}${release.version === manifest.version ? ' · Current' : ''}</summary>
      <p>${esc(release.summary)}</p>${list(release.changes)}</details>`).join('');
    if (tab === 'removal') content = `<h3>Owns</h3>${list(manifest.removal.inventory)}<h3>External integrations</h3>${list(manifest.removal.external)}
      <h3>Shared systems to preserve</h3>${list(manifest.removal.shared)}<h3>Removal procedure</h3>${list(manifest.removal.procedure)}`;
    if (tab === 'aws') content = `<h3>Workflow</h3>${list(manifest.workflow)}
      <h3>Pause and resume</h3><p>${esc(manifest.lifecycle.behavior)}</p>
      <p><strong>Retained data</strong> ${esc(manifest.lifecycle.retained)}</p>
      <p><strong>Costs while paused</strong> ${esc(manifest.lifecycle.residualCosts)}</p>
      <h3>AWS resources</h3>${link(app.stackUrl, app.stack || 'CloudFormation')}
      ${app.resources.map((resource) => `<article class="platform-entry"><h4>${esc(resource.name)}</h4>
        <p>${esc(resource.type)} · ${esc(resource.region)}<br><code>${esc(resource.physical)}</code></p>
        ${resource.info ? `<p>${esc(resource.info)}</p>` : ''}${link(resource.url, 'AWS console')}</article>`).join('') || '<p class="muted">No live AWS inventory in this preview.</p>'}`;
    if (tab === 'notifications') {
      const options = await api(base(app.id) + 'notifications');
      content = `<form class="platform-form" data-platform-form="notifications" data-app="${app.id}">
        <label class="option"><input name="enabled" type="checkbox" ${options.enabled ? 'checked' : ''}> All notifications from this app</label>
        ${Object.entries(manifest.notifications).map(([id, entry]) => `<label class="option"><input type="checkbox" name="type-${esc(id)}"
          ${options.types[id] ? 'checked' : ''}><span>${esc(entry.title)}<small>${esc(entry.summary)}</small></span></label>`).join('')}
        <button class="button primary">Save preferences</button></form>`;
    }
    if (['ideas-api', 'ideas-notification', 'ideas-widget'].includes(tab)) {
      const kind = tab.slice(6);
      const own = (await api(base(app.id) + 'ideas')).filter((entry) => entry.kind === kind);
      const proposals = (kind === 'api' ? manifest.apiIdeas : kind === 'widget' ? manifest.widgetIdeas : manifest.notificationIdeas) || [];
      const entry = (idea, fromUser) => `<article class="platform-entry"><h3>${esc(idea.name)}</h3><p>${esc(idea.description)}</p>
        ${idea.modifiers ? `<small>Options · ${esc(idea.modifiers)}</small>` : ''}
        ${fromUser ? button('Remove idea', 'platform-remove-idea:' + app.id + ':' + idea.id + ':' + tab + ':' + mode) : ''}</article>`;
      content = `<h3>Proposed by the app</h3>${proposals.map((idea) => entry(idea, false)).join('') || '<p class="muted">' +
          esc(manifest.review?.[({ api: 'noApiIdeasReason', widget: 'noWidgetIdeasReason', notification: 'noNotificationIdeasReason' })[kind]] || 'No proposals documented.') + '</p>'}
        <h3>Your ideas</h3>${own.map((idea) => entry(idea, true)).join('')}
        <form class="platform-form" data-platform-form="idea" data-app="${app.id}" data-kind="${kind}" data-mode="${mode}">
          <label>Name <input name="name" maxlength="120" required></label>
          <label>Description <textarea name="description" rows="2" maxlength="1600" required></textarea></label>
          <label>Optional modifiers <textarea name="modifiers" rows="2" maxlength="1000"></textarea></label>
          <button class="button primary">Save idea</button></form>`;
    }
    if (request === view && dialog.open) set(content || '<p class="muted">No details.</p>');
  }

  dialog.addEventListener('close', () => { ++view; });
  dialog.addEventListener('submit', async (event) => {
    const form = event.target.closest('[data-platform-form]');
    if (!form) return;
    event.preventDefault();
    const submit = form.querySelector('button');
    submit.disabled = true;
    const app = find(form.dataset.app);
    try {
      if (form.dataset.platformForm === 'import') {
        const file = form.elements.bundle.files[0];
        if (!file || file.size > bundleLimit) throw new Error('Choose an app bundle under 4 MB.');
        const bundle = inspectBundle(await file.text());
        if (!form.isConnected) return;
        if (find(bundle.app.id)) throw new Error('An app with this ID is already installed. Import this bundle into a workspace without that app.');
        importBundle = bundle;
        openDialog('Install ' + bundle.app.title, importSetup(bundle) + '<p class="form-error" role="alert"></p>');
        return;
      }
      if (form.dataset.platformForm === 'install') {
        saveInstallPlan(importBundle, new FormData(form));
        return;
      }
      if (!app) return;
      if (form.dataset.platformForm === 'widget') {
        await api(base(app.id) + 'widgets/' + form.dataset.widget + '/settings', 'PUT', Object.fromEntries(new FormData(form)));
        dialog.close();
        hydrateWidgets();
        notify('Widget settings saved.');
        return;
      }
      if (form.dataset.platformForm === 'notifications') {
        const types = Object.fromEntries(Object.keys(app.manifest.notifications).map((id) => [id, form.elements['type-' + id].checked]));
        await api(base(app.id) + 'notifications', 'PUT', { enabled: form.elements.enabled.checked, types });
        dialog.close();
        notify('Notification preferences saved.');
      } else {
        const kind = form.dataset.kind;
        await api(base(app.id) + 'ideas', 'POST', { ...Object.fromEntries(new FormData(form)), kind });
        if (form.isConnected) await showDetails(app, 'ideas-' + kind, form.dataset.mode === 'platform-api');
      }
    } catch (error) {
      const alert = dialog.querySelector('.form-error');
      if (alert) alert.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });

  function notifications() {
    openDialog('Notifications', inbox.map((entry) =>
      `<article class="platform-entry"><h3>${esc(entry.title)}</h3><p>${esc(entry.message)}</p><small>
        ${esc(find(entry.app)?.manifest.title || entry.app)}</small><div class="app-card-actions">
        ${button('Open app', 'platform-open-notice:' + entry.id)}
        ${button('Mark read', 'platform-read-notice:' + entry.id)}</div></article>`).join('') ||
      '<p class="muted">You’re caught up.</p>');
  }

  async function poll() {
    if (document.hidden || busy) return;
    busy = true;
    try {
      inbox = await api('platform/notifications');
      if (initialized) {
        const unread = [...inbox].reverse().filter((entry) => !seen.has(entry.id)).at(-1);
        if (unread) notify(unread.title + ' · ' + unread.message);
      }
      inbox.forEach((entry) => seen.add(entry.id));
      if (seen.size > 500) {
        seen.clear();
        inbox.forEach((entry) => seen.add(entry.id));
      }
      initialized = true;
      updateBell();
    } catch {
      // A temporary poll failure is retried by the next refresh.
    } finally {
      busy = false;
    }
  }

  async function action(name) {
    const [command, id, value, tab, mode] = name.split(':');
    const app = find(id);
    if (command === 'platform-import') return openDialog('Import an app',
      `<form class="platform-form" data-platform-form="import"><label>Wehrion app bundle
      <input name="bundle" type="file" accept=".json,application/json" required></label>
      <button class="button primary">Review setup</button></form><p class="form-error" role="alert"></p>`);
    if (command === 'platform-filter') { showArchived = id === 'archived'; return refresh(); }
    if (command === 'platform-inbox') { await poll(); return notifications(); }
    if (command === 'platform-directory') {
      return openDialog('API directory', apps.map((entry) => {
        const operations = operationSpecs(entry, true);
        return operations ? `<section class="platform-detail"><h3>${esc(titleOf(entry))} · ${esc(status(entry))}</h3>${operations}</section>` : '';
      }).join('') || '<p class="muted">No shared APIs installed.</p>');
    }
    if (command === 'platform-open-notice' || command === 'platform-read-notice') {
      const notice = inbox.find((entry) => entry.id === id + ':' + value);
      if (!notice) return;
      await api('platform/read/' + notice.id, 'POST', {});
      inbox = inbox.filter((entry) => entry !== notice);
      updateBell();
      if (command === 'platform-open-notice') { dialog.close(); return go(notice.href); }
      return notifications();
    }
    if (!app) return;
    if (command === 'platform-widget') return widgetSettings(app, value);
    if (command === 'platform-details' || command === 'platform-api') return showDetails(app, value, command === 'platform-api');
    if (command === 'platform-remove-idea') {
      await api(base(app.id) + 'ideas', 'DELETE', { id: value });
      return showDetails(app, tab, mode === 'platform-api');
    }
    if (command === 'platform-confirm') return openDialog(value === 'pause' ? 'Pause ' + titleOf(app) : 'Resume ' + titleOf(app),
      `<p>${esc(app.manifest.lifecycle.behavior)}</p>${app.manifest.lifecycle.mode === 'manual' ? '<p>Root access changes here. Follow the app’s operator procedure for its infrastructure.</p>' : ''}
      <p><strong>Retained</strong> ${esc(app.manifest.lifecycle.retained)}</p>
      <p><strong>Costs while paused</strong> ${esc(app.manifest.lifecycle.residualCosts)}</p>
      <p class="form-error" role="alert"></p><div class="dialog-actions">${button('Cancel','dismiss')}${button(value === 'pause' ? 'Pause app' : 'Resume app',
        'platform-control:' + app.id + ':' + value, '', 'button primary')}</div>`);
    if (command === 'platform-control') {
      try {
        await api(base(app.id) + 'control', 'POST', { action: value });
        if (dialog.open) dialog.close();
      } catch (error) {
        const alert = dialog.querySelector('.form-error');
        if (dialog.open && alert) alert.textContent = error.message;
        else throw error;
      } finally {
        await load();
        refresh();
      }
    }
  }

  function mount(app, root, path, extras) {
    const controller = new AbortController();
    const prefix = appLink(app.id);
    const styleLinks = [];
    let cleanup;
    dispose = () => {
      controller.abort();
      cleanup?.();
      styleLinks.forEach((style) => style.remove());
    };
    import('/assets/apps/' + app.id + '/index.mjs').then(async ({ default: definition }) => {
      if (!root.isConnected || controller.signal.aborted) return;
      const result = await definition.page(root, {
        ...extras,
        route: path.slice(prefix.length) || '/',
        signal: controller.signal,
        navigate(route) {
          if (!/^\/(?:[a-z0-9-]+\/)*[a-z0-9-]*$/.test(route)) throw new Error('Use a path inside this app.');
          go(prefix + (route === '/' ? '' : route));
        },
        stylesheet(name) {
          if (!/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.css$/.test(name)) throw new Error('Invalid stylesheet path.');
          const style = document.createElement('link');
          style.rel = 'stylesheet';
          style.href = '/assets/apps/' + app.id + '/' + name;
          styleLinks.push(document.head.appendChild(style));
        },
        async call(operation, input) {
          if (!Object.hasOwn(app.manifest.operations, operation)) throw new Error('Unknown app operation.');
          const result = await api('apps/' + app.id + '/' + operation, 'POST', input);
          extras.activity();
          poll();
          return result;
        },
        connections: { call: (target, operation, version, input) =>
          api(base(app.id) + 'connect', 'POST', { target, operation, version, input }) },
      });
      if (typeof result === 'function') {
        if (controller.signal.aborted) result(); else cleanup = result;
      }
    }).catch((error) => { if (root.isConnected) root.textContent = 'App could not load. ' + error.message; });
  }

  async function widgetSettings(app, id) {
    const spec = app.manifest.widgets.find((entry) => entry.id === id);
    if (!spec) return;
    const current = await api(base(app.id) + 'widgets/' + id + '/settings');
    openDialog(spec.title, `<form class="platform-form" data-platform-form="widget" data-app="${app.id}" data-widget="${id}">
      ${(spec.fields || []).map((field) => `<label>${esc(field.label)}${field.options
        ? `<select name="${esc(field.id)}"><option value="">Use app default</option>${field.options.map((option) =>
          `<option value="${esc(option)}" ${current[field.id] === option ? 'selected' : ''}>${esc(option)}</option>`).join('')}</select>`
        : `<input name="${esc(field.id)}" value="${esc(current[field.id] || '')}" maxlength="120">`}</label>`).join('')}
      <button class="button primary">Save widget settings</button></form><p class="form-error" role="alert"></p>`);
  }

  function widgetMarkup(result) {
    const row = (item) => `<span><strong>${esc(item.title)}</strong>${item.detail ? `<small>${esc(item.detail)}</small>` : ''}</span>`;
    return (result.status ? `<p class="muted">${esc(result.status)}</p>` : '') + result.blocks.map((block) => {
      if (block.type === 'text') return `<p>${esc(block.text)}</p>`;
      if (block.type === 'metric') return `<p class="app-widget-metric"><strong>${esc(block.value)}</strong><small>${esc(block.label)}</small></p>`;
      if (block.type === 'link') return `<a class="button subtle" data-route href="${esc(block.href)}">${esc(block.label)} ${icon('arrow', 14)}</a>`;
      return `<ul class="app-widget-list">${block.items.map((item) =>
        `<li>${item.href ? `<a data-route href="${esc(item.href)}">${row(item)} ${icon('right', 14)}</a>` : row(item)}</li>`).join('')}</ul>`;
    }).join('');
  }

  function widgets() {
    return apps.filter((app) => !app.archived).flatMap((app) => {
      const inactive = app.status !== 'active';
      const state = '<p class="app-widget-inactive">App deactivated</p>';
      const legacy = app.manifest.widget ? [{
        id: app.manifest.widget.id, title: app.manifest.widget.title, icon: app.manifest.icon,
        route: inactive ? null : appLink(app.id), defaultHidden: true,
        render: () => inactive ? state : `<p class="muted">${esc(app.manifest.widget.text)}</p>`,
      }] : [];
      return [...legacy, ...(app.manifest.widgets || []).map((widget) => ({
        id: 'app-' + app.id + '--' + widget.id,
        title: widget.title, icon: app.manifest.icon, defaultHidden: true,
        route: inactive ? null : appLink(app.id),
        settings: !inactive && widget.fields?.length ? 'platform-widget:' + app.id + ':' + widget.id : '',
        render: () => inactive ? state : `<div class="app-widget-content" data-app-widget="${app.id}/${widget.id}">
          <p class="muted">Loading…</p></div>`,
      }))];
    });
  }

  async function hydrateWidgets() {
    clearTimeout(widgetTimer);
    const pass = ++widgetPass;
    const targets = [...document.querySelectorAll('[data-app-widget]')];
    if (!targets.length) return;
    if (!document.hidden) {
      let index = 0;
      await Promise.all(Array.from({ length: Math.min(4, targets.length) }, async () => {
        while (index < targets.length && pass === widgetPass) {
          const target = targets[index++];
          const [app, widget] = target.dataset.appWidget.split('/');
          try {
            const result = await api(base(app) + 'widgets/' + widget);
            if (target.isConnected && pass === widgetPass) target.innerHTML = widgetMarkup(result) || '<p class="muted">No data yet.</p>';
          } catch (error) {
            if (target.isConnected && pass === widgetPass) target.textContent = error.status === 423 ? 'App deactivated' : 'Widget unavailable.';
          }
        }
      }));
    }
    if (pass === widgetPass) widgetTimer = setTimeout(hydrateWidgets, 60000);
  }

  return {
    load, find, launcher, mount, action,
    unmount() {
      const cleanup = dispose;
      dispose = () => {};
      cleanup();
    },
    appForPath: (path) => path.startsWith('/apps/') ? find(path.split('/')[2]) : undefined,
    widgets, hydrateWidgets,
    button: () => `<span class="notification-button">${iconButton(inbox.length ? 'Notifications: ' + inbox.length + ' unread' : 'Notifications',
      'platform-inbox', 'bell')}${inbox.length ? '<i aria-hidden="true"></i>' : ''}</span>`,
    start() {
      if (timer) return;
      poll();
      timer = setInterval(poll, 30000);
      document.addEventListener('visibilitychange', poll);
    },
  };
}
