import { api, button, byDate, byUpdated, countStreak, dateKey, esc, icon, iconButton, parseDate, pretty } from './ui.mjs';
import { createPlatformUi } from './platform.mjs';

const main = document.querySelector('#main');
const sidebar = document.querySelector('#sidebar');
const page = document.documentElement;
const topbar = document.querySelector('#topbar');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const navigation = [
  ['/', 'Dashboard', 'dashboard'], ['/calendar', 'Calendar', 'calendar'], ['/notes', 'Notes & docs', 'notes'],
  ['/apps', 'Apps', 'extensions'], ['/library', 'Library', 'library'],
];
const today = () => dateKey();
const monthOf = (date) => new Date(date.getFullYear(), date.getMonth(), 1);
const state = {
  path: location.pathname, data: null, month: monthOf(new Date()), selected: today(),
  draft: null, filter: 'all', search: '', menuOpen: false, themeSaving: false,
};
const themeMedia = matchMedia('(prefers-color-scheme: dark)');
let toastTimer;
const platform = createPlatformUi({
  dialog, openDialog, notify, refresh: render, go,
  updateBell: () => {
    const target = topbar.querySelector('#notification-center');
    if (target) target.innerHTML = platform.button();
  },
});

function notify(message) {
  toast.textContent = message;
  toast.classList.add('shown');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('shown'), 3700);
}

function applyTheme(theme) {
  localStorage.setItem('wehrion-theme', theme);
  document.documentElement.dataset.theme = theme === 'system' ? (themeMedia.matches ? 'dark' : 'light') : theme;
}
themeMedia.addEventListener('change', () => {
  if (!state.data?.preferences?.theme || state.data.preferences.theme === 'system') applyTheme('system');
});

function link(path, label, glyph) {
  const active = state.path === path || (path !== '/' && state.path.startsWith(path + '/'));
  return `<a class="nav-link" href="${path}" data-route aria-label="${esc(label)}" aria-current="${active ? 'page' : 'false'}">${icon(glyph)}<span class="sidebar-label">${esc(label)}</span></a>`;
}

function syncSidebar() {
  const collapsed = page.dataset.sidebar === 'collapsed';
  const desktop = topbar.querySelector('[data-action="desktop-sidebar"]');
  const label = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
  desktop.setAttribute('aria-expanded', String(!collapsed));
  desktop.setAttribute('aria-label', label);
  desktop.title = label;
  sidebar.classList.toggle('mobile-open', state.menuOpen);
  topbar.querySelector('[data-action="mobile-menu"]').setAttribute('aria-expanded', String(state.menuOpen));
  for (const link of sidebar.querySelectorAll('nav a')) {
    if (collapsed) link.title = link.getAttribute('aria-label');
    else link.removeAttribute('title');
  }
}

function shell() {
  sidebar.innerHTML = `
    <a class="brand" href="/" data-route aria-label="Wehrion home"><span class="brand-mark">W</span><span class="sidebar-label">Wehrion</span></a>
    <nav aria-label="Workspace">${navigation.map((item) => link(...item)).join('')}</nav>
    <div class="sidebar-bottom">
      <div class="account"><span class="avatar">${state.data.preview ? 'L' : esc(state.data.user.name?.[0]?.toUpperCase() || 'A')}</span>
        <span class="sidebar-label"><strong>Administrator</strong>${state.data.preview ? '<small>Local preview</small>' : ''}</span></div>
      ${state.data.preview ? '' : `<form method="post" action="/auth/logout"><button class="nav-link sidebar-signout" title="Sign out" aria-label="Sign out">${icon('logout')}<span class="sidebar-label">Sign out</span></button></form>`}
    </div>`;
  const route = navigation.find(([path]) => state.path === path || (path !== '/' && state.path.startsWith(path + '/')));
  const isDark = page.dataset.theme === 'dark';
  topbar.innerHTML = `<div class="breadcrumb">
      <button type="button" class="icon-button desktop-sidebar-toggle" data-action="desktop-sidebar" aria-controls="sidebar">${icon('sidebar', 18)}</button>
      <button type="button" class="icon-button mobile-menu-toggle" data-action="mobile-menu" aria-controls="sidebar" aria-label="Toggle navigation" title="Toggle navigation">${icon('menu', 17)}</button>
      <strong class="mobile-title">${esc(route?.[1] || 'Dashboard')}</strong></div>
    <div class="top-actions">${iconButton(isDark ? 'Use light mode' : 'Use dark mode', 'theme', isDark ? 'sun' : 'moon')}
    <span id="notification-center">${platform.button()}</span>${button('New note', 'new-note', 'plus', 'button top-create')}</div>`;
  syncSidebar();
}

function heading(title, detail, actions = '', eyebrow = '') {
  return `<div class="page-heading"><div>${eyebrow ? `<p class="eyebrow">${esc(eyebrow)}</p>` : ''}<h1>${esc(title)}</h1>${detail ? `<p class="page-description">${esc(detail)}</p>` : ''}</div><div class="heading-actions">${actions}</div></div>`;
}

function activityWidget() {
  const activity = state.data.activity;
  const visit = countStreak(activity, 'visit', today());
  const work = countStreak(activity, 'work', today());
  const worked = activity.some((entry) => entry.kind === 'work' && entry.date === today());
  const days = Array.from({ length: 14 }, (_, index) => {
    const day = parseDate(today());
    day.setDate(day.getDate() - 13 + index);
    const key = dateKey(day);
    return { key, label: pretty(day, { month: 'short', day: 'numeric' }), weekday: pretty(day, { weekday: 'narrow' }) };
  });
  const marks = (kind) => days.map(({ key, label }) => {
    const active = activity.some((entry) => entry.date === key && entry.kind === kind);
    const description = label + ': ' + (active ? (kind === 'work' ? 'Work logged' : 'Visited') : 'No activity');
    return `<span role="cell" title="${esc(description)}" aria-label="${esc(description)}" class="activity-cell ${active ? 'marked ' + kind : ''} ${key === today() ? 'current' : ''}"></span>`;
  }).join('');
  return `<div class="activity-summary">
    <div class="activity-stat"><span>Work streak</span><div><strong>${work}</strong><small>${work === 1 ? 'day' : 'days'}</small></div></div>
    <div class="activity-stat"><span>Visit streak</span><div><strong>${visit}</strong><small>${visit === 1 ? 'day' : 'days'}</small></div></div>
    <div class="activity-control">${worked ? `<span class="logged">${icon('check', 14)} Logged today</span>` : button('Log work', 'record-work', 'plus', 'button subtle')}</div>
    </div><div class="activity-chart" role="table" aria-label="Last 14 days of activity">
      <div role="row"><span role="rowheader">Work</span>${marks('work')}</div>
      <div role="row"><span role="rowheader">Visits</span>${marks('visit')}</div>
      <div class="activity-scale" aria-hidden="true"><span></span>${days.map(({ label, weekday }) => `<span title="${esc(label)}">${esc(weekday)}</span>`).join('')}</div>
    </div>`;

}

function calendarGrid(compact = false) {
  const first = state.month;
  const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const offset = (first.getDay() + 6) % 7;
  const cells = Array.from({ length: Math.ceil((offset + count) / 7) * 7 }, (_, index) => {
    const day = new Date(first);
    day.setDate(index - offset + 1);
    const key = dateKey(day);
    const items = state.data.events.filter((event) => event.date === key).sort(byDate);
    return `<button type="button" class="calendar-day ${day.getMonth() !== first.getMonth() ? 'outside' : ''} ${key === today() ? 'today' : ''} ${key === state.selected ? 'selected' : ''}"
      data-action="day:${key}" aria-label="${esc(pretty(day, { month: 'long', day: 'numeric', year: 'numeric' }))}, ${items.length} events" aria-pressed="${key === state.selected}">
      <span>${day.getDate()}</span>
      ${compact ? (items.length ? '<i></i>' : '') : items.slice(0, 2).map((item) => `<small>${esc(item.title)}</small>`).join('')}
      ${!compact && items.length > 2 ? `<small>+${items.length - 2} more</small>` : ''}</button>`;
  });
  return `<div class="calendar-nav"><strong>${esc(pretty(first, { month: 'long', year: 'numeric' }))}</strong><div>${iconButton('Previous month', 'month:-1', 'left')}${iconButton('Next month', 'month:1', 'right')}</div></div>
    <div class="calendar-grid ${compact ? 'compact' : 'full'}">
    ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => `<span class="weekday">${compact ? day[0] : day}</span>`).join('')}${cells.join('')}</div>`;
}

function eventRows(events) {
  return events.length ? events.map((event) => `<button class="item-row" data-action="edit-event:${esc(event.id)}"><span class="event-date">
    <small>${esc(pretty(event.date, { month: 'short' }))}</small><strong>${esc(event.date.slice(-2))}</strong></span>
    <span><strong>${esc(event.title)}</strong><small>${esc(event.time ? event.time + (event.end ? ' – ' + event.end : '') : 'All day')}</small></span>${icon('right', 15)}</button>`).join('') : '<p class="empty-inline">No events scheduled.</p>';
}

function noteRows(notes) {
  return notes.length ? notes.map((note) => `<button class="item-row" data-action="edit-note:${esc(note.id)}"><span class="row-icon">${icon('notes', 17)}</span><span><strong>${esc(note.title)}</strong><small>${note.kind === 'document' ? 'Document' : 'Note'} · ${esc(pretty(note.updatedAt.slice(0, 10)))}</small></span>${icon('right', 15)}</button>`).join('') : '<p class="empty-inline">No notes yet.</p>';
}

const coreWidgets = [
  { id: 'activity', title: 'Activity', icon: 'flame', defaultWide: true, render: activityWidget },
  { id: 'calendar', title: 'Calendar', icon: 'calendar', tone: 'green', route: '/calendar', render: () => calendarGrid(true) },
  { id: 'quick-actions', title: 'Quick actions', icon: 'bolt', defaultHidden: true, render: () => `<div class="quick-stack">
    ${button('Write a note', 'new-note', 'notes')}${button('Schedule an event', 'new-event', 'calendar')}${button('Add to library', 'new-project', 'library')}</div>` },
  { id: 'upcoming', title: 'Upcoming', icon: 'calendar', tone: 'green', route: '/calendar',
    render: () => eventRows(state.data.events.filter((event) => event.date >= today()).sort(byDate).slice(0, 4)) },
  { id: 'recent-notes', title: 'Recent notes', icon: 'notes', tone: 'lavender', route: '/notes',
    render: () => noteRows([...state.data.notes].sort(byUpdated).slice(0, 4)) },
  { id: 'library', title: 'Library', icon: 'library', route: '/library', render: () => {
    const recent = [...state.data.projects].sort(byUpdated).slice(0, 3);
    return recent.length ? recent.map((project) => `<button class="item-row" data-action="edit-project:${esc(project.id)}"><span class="row-icon">${icon('library', 16)}</span><span><strong>${esc(project.title)}</strong><small>${esc(project.kind)}</small></span>${icon('right', 15)}</button>`).join('')
      : '<p class="empty-inline">No projects yet.</p>';
  } },
];
const widgets = () => [...coreWidgets, ...platform.widgets()];

function preferences() {
  return state.data.preferences || { widgets: [], theme: 'system', version: 0 };
}

function widgetOrder() {
  const result = preferences().widgets.filter((preference) => widgets().some((widget) => widget.id === preference.id)).map((item) => ({ ...item }));
  for (const widget of widgets()) {
    if (!result.some((item) => item.id === widget.id)) result.push({ id: widget.id, visible: !widget.defaultHidden, wide: !!widget.defaultWide });
  }
  return result;
}

function overview() {
  const date = pretty(new Date(), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const visible = widgetOrder().filter((item) => item.visible);
  return heading('Dashboard', date, button('Customize', 'customize', 'sliders')) +
    `<div class="widget-grid">${visible.map(({ id, wide }) => {
      const widget = widgets().find((entry) => entry.id === id);
      return `<section class="panel widget widget-${esc(id)} ${wide ? 'wide' : ''}"><header class="panel-title"><span class="tile-icon">${icon(widget.icon, 17)}</span><h3>${esc(widget.title)}</h3>
        ${widget.settings ? iconButton('Configure ' + widget.title, widget.settings, 'sliders') : ''}
        ${widget.route ? `<a class="icon-button widget-link" href="${widget.route}" data-route aria-label="Open ${esc(widget.title)}">${icon('upRight', 16)}</a>` : ''}</header>
        <div class="widget-body">${widget.render()}</div></section>`;
    }).join('') || '<p class="empty-inline">Open Customize to show widgets.</p>'}</div>`;
}

function calendarPage() {
  const list = state.data.events.filter((event) => event.date === state.selected).sort(byDate);
  return heading('Calendar', '', button('New event', 'new-event', 'plus', 'button primary')) +
    `<div class="calendar-layout"><section class="panel calendar-panel">${calendarGrid()}</section><section class="panel agenda"><h2>${esc(pretty(state.selected, { weekday: 'long', month: 'long', day: 'numeric' }))}</h2>
    ${eventRows(list)}${button('Add event', 'new-event', 'plus', 'button subtle')}</section></div>`;
}

function notesPage() {
  const available = [...state.data.notes].sort(byUpdated);
  return heading('Notes & docs', '',
    button('New document', 'new-document', 'notes') + button('New note', 'new-note', 'plus', 'button primary')) +
    `<section class="panel collection">${noteRows(available)}</section>`;
}

function libraryCards() {
  const filter = state.filter;
  const search = state.search.toLowerCase().trim();
  const projects = [...state.data.projects].sort(byUpdated).filter((item) =>
    (filter === 'all' || item.kind === filter) &&
    [item.title, item.detail, item.repository].some((value) => (value || '').toLowerCase().includes(search)));
  return projects.map((item) => `<article class="panel project"><div class="panel-title"><span class="tile-icon peach">${icon('library')}</span><div><h2>${esc(item.title)}</h2><p class="micro">${esc(item.kind === 'repository' ? 'Repository' : item.kind === 'app' ? 'App' : 'Resource')}</p></div></div>
      <p class="project-detail">${esc(item.detail)}</p><div class="project-links">
      ${item.repository ? `<a href="${esc(item.repository)}" class="button" target="_blank" rel="noopener noreferrer">${icon('upRight', 15)} Browse repository</a>` : ''}
      ${item.source ? `<a href="${esc(item.source)}" class="button" target="_blank" rel="noopener noreferrer">${icon('download', 15)} Source code</a>` : ''}
      ${item.release ? `<a href="${esc(item.release)}" class="button" target="_blank" rel="noopener noreferrer">${icon('upRight', 15)} App or release</a>` : ''}
      ${item.file ? `<a class="button primary" href="/api/projects/${esc(item.id)}/download">${icon('download', 15)} ${esc(item.file.name)}</a>` : ''}
      ${button('Edit', 'edit-project:' + item.id, '', 'button subtle')}</div></article>`).join('') ||
    '<p class="empty-inline">No projects match this view.</p>';
}

function libraryPage() {
  return heading('Library', '', button('Add project', 'new-project', 'plus', 'button primary')) +
    `<div class="library-tools"><label class="sr-only" for="library-search">Search projects</label><input id="library-search" type="search" placeholder="Search projects" value="${esc(state.search)}">
      <label class="sr-only" for="library-filter">Project type</label><select id="library-filter">${[['all', 'All types'], ['app', 'Apps'], ['repository', 'Repositories'], ['resource', 'Resources']].map(([id, name]) => `<option value="${id}" ${state.filter === id ? 'selected' : ''}>${name}</option>`).join('')}</select></div>
    <div id="projects" class="project-grid">${libraryCards()}</div>`;
}

function appsPage() {
  const app = platform.appForPath(state.path);
  const allApps = button('All apps', 'route:/apps', 'left');
  if (app) {
    const actions = allApps + button('API', 'platform-api:' + app.id + ':apis') +
      button('App notifications', 'platform-details:' + app.id + ':notifications', 'bell');
    return heading(app.manifest.title, '', actions) + (app.status === 'active'
      ? '<div id="app-root" class="app-surface"></div>' : '<p class="empty-inline">This app is paused. Manage it from Apps.</p>');
  }
  if (state.path !== '/apps') return heading('App unavailable', '', allApps);
  return heading('Apps', '', button('API directory', 'platform-directory') + button('Import app', 'platform-import', 'plus', 'button primary')) + platform.launcher();
}

function render() {
  platform.unmount();
  shell();
  const pages = { '/': overview, '/calendar': calendarPage, '/notes': notesPage, '/library': libraryPage };
  main.innerHTML = (pages[state.path] || appsPage)();
  platform.hydrateWidgets();
  const app = platform.appForPath(state.path);
  const root = document.querySelector('#app-root');
  if (app && root) platform.mount(app, root, state.path, {
    activity: () => logActivity('work').catch(() => notify('Work streak could not be updated.')),
    saveNote: (title, content) => saveItem('notes', null, { title, content, kind: 'document' }),
    notify,
  });
}

function go(path) {
  if (state.path !== path) history.pushState(null, '', path);
  state.path = path;
  state.menuOpen = false;
  render();
  main.focus();
  window.scrollTo(0, 0);
}

function openDialog(title, content) {
  dialog.innerHTML = `<div class="dialog-heading"><h2>${esc(title)}</h2>${iconButton('Close dialog', 'dismiss', 'close')}</div>${content}`;
  if (!dialog.open) dialog.showModal();
}

function customizer() {
  const rows = state.draft.map(({ id, visible, wide }, index) => {
    const widget = widgets().find((entry) => entry.id === id);
    return `<div class="custom-row" data-widget="${esc(id)}" draggable="true"><span class="drag-handle">${icon('move', 15)}</span>
      <span class="custom-name">${icon(widget.icon, 16)} ${esc(widget.title)}</span>
      <label><input type="checkbox" data-setting="visible" ${visible ? 'checked' : ''}> Show</label>
      <label><input type="checkbox" data-setting="wide" ${wide ? 'checked' : ''}> Wide</label>
      <button type="button" class="icon-button" data-action="move:${id}:-1" aria-label="Move ${esc(widget.title)} up" ${index === 0 ? 'disabled' : ''}>↑</button>
      <button type="button" class="icon-button" data-action="move:${id}:1" aria-label="Move ${esc(widget.title)} down" ${index === state.draft.length - 1 ? 'disabled' : ''}>↓</button></div>`;
  });
  openDialog('Customize dashboard', `<p class="muted">Choose your widgets, then drag them into order or use the arrow buttons.</p>
    <div class="custom-list">${rows.join('')}</div><p class="form-error" role="alert"></p><div class="dialog-actions">${button('Reset layout', 'reset-widgets', '', 'button subtle')}
    ${button('Save layout', 'save-widgets', 'check', 'button primary')}</div>`);
}

function moveWidget(id, position) {
  const from = state.draft.findIndex((entry) => entry.id === id);
  if (from < 0 || position < 0 || position >= state.draft.length || from === position) return;
  const [widget] = state.draft.splice(from, 1);
  state.draft.splice(position, 0, widget);
  customizer();
}

function input(label, name, value, options = '') {
  return `<label>${esc(label)}<input name="${name}" value="${esc(value)}" ${options}></label>`;
}

function markdownPreview(content) {
  return content.split(/\r?\n/).map((line) => {
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      const level = Math.min(6, heading[1].length + 2);
      return `<h${level}>${esc(heading[2])}</h${level}>`;
    }
    const task = /^[-*]\s+\[([ xX])\]\s*(.*)$/.exec(line);
    if (task) return `<p><span aria-label="${task[1] === ' ' ? 'Incomplete' : 'Complete'}">${task[1] === ' ' ? '□' : '☑'}</span> ${esc(task[2])}</p>`;
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    if (bullet) return '<p>• ' + esc(bullet[1]) + '</p>';
    return line.trim() ? '<p>' + esc(line) + '</p>' : '<br>';
  }).join('');
}

function edit(type, item = null, kind = 'note') {
  const note = type === 'notes';
  const event = type === 'events';
  const label = note ? (item?.kind || kind) : event ? 'event' : 'project';
  const selection = (name, value, entries) => `<label>${name}<select name="kind">${entries.map(([key, text]) => `<option value="${key}" ${key === value ? 'selected' : ''}>${text}</option>`).join('')}</select></label>`;
  const field = (name, label, value, options) => `<label>${label}<textarea name="${name}" ${options}>${esc(value)}</textarea></label>`;
  const noteFields = () => selection('Type', item?.kind || kind, [['note', 'Note'], ['document', 'Document']]) +
    field('content', 'Content', item?.content || '', 'rows="13" maxlength="45000" placeholder="Write here. Markdown headings, lists, and checkboxes are supported."') +
    '<button type="button" class="button preview-button" data-preview aria-pressed="false">Preview Markdown</button><div class="note-preview" hidden></div>';
  const eventFields = () => input('Date', 'date', item?.date || state.selected, 'type="date" required') +
    '<div class="field-pair">' + input('Start time', 'time', item?.time, 'type="time"') + input('End time', 'end', item?.end, 'type="time"') + '</div>' +
    field('detail', 'Details', item?.detail, 'rows="3" maxlength="1000"');
  const projectFields = () => selection('Type', item?.kind || 'app', [['app', 'App'], ['repository', 'Repository'], ['resource', 'Resource']]) +
    field('detail', 'Description', item?.detail, 'rows="3" maxlength="4000"') +
    input('Repository URL', 'repository', item?.repository, 'type="url" placeholder="https://github.com/…"') +
    input('Source archive URL', 'source', item?.source, 'type="url" placeholder="https://…"') +
    input('App or release URL', 'release', item?.release, 'type="url" placeholder="https://…"') +
    `<label>${item?.file ? 'Replace private file (' + esc(item.file.name) + ')' : 'Private file'}<input type="file" name="file"></label>
      <p class="micro">Optional · up to 25 MB through this upload form.</p>`;
  openDialog((item ? 'Edit ' : 'New ') + label, `<form id="editor"><div class="form-fields">
    ${input('Title', 'title', item?.title, 'required maxlength="120" autofocus')}${note ? noteFields() : event ? eventFields() : projectFields()}
    </div><p class="form-error" role="alert"></p><div class="dialog-actions">
    ${item ? button('Delete', 'delete-item', '', 'button danger') : ''}
    ${note && item ? button('Export Markdown', 'export-note', 'download', 'button') : ''}
    <button class="button primary" type="submit">${icon('check', 16)} Save ${label}</button></div></form>`);
  const form = dialog.querySelector('#editor');
  const errorBox = form.querySelector('.form-error');
  form.querySelector('[data-preview]')?.addEventListener('click', (event) => {
    const preview = form.querySelector('.note-preview');
    const viewer = event.currentTarget;
    preview.hidden = !preview.hidden;
    viewer.setAttribute('aria-pressed', String(!preview.hidden));
    if (preview.hidden) return;
    const content = new FormData(form).get('content');
    preview.innerHTML = markdownPreview(content) || '<p class="muted">Write something to preview it.</p>';
    preview.scrollIntoView({ block: 'nearest' });
  });
  form.elements.content?.addEventListener('input', () => {
    const preview = form.querySelector('.note-preview');
    if (!preview.hidden) preview.innerHTML = markdownPreview(form.elements.content.value);
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submit = form.querySelector('[type=submit]');
    submit.disabled = true;
    errorBox.textContent = '';
    try {
      const values = Object.fromEntries(new FormData(form));
      const upload = values.file;
      delete values.file;
      if (upload?.name) {
        if (upload.size > 25 * 1024 * 1024) throw new Error('Choose a file of 25 MB or less.');
        const { id, url } = await api('files', 'POST', { upload: true });
        const response = await fetch(url, { method: 'PUT', body: upload });
        if (!response.ok) throw new Error('File upload failed.');
        values.artifact = { id, name: upload.name };
      }
      const saved = await saveItem(type, item, values);
      if (event) { state.selected = saved.date; state.month = monthOf(parseDate(saved.date)); }
      dialog.close();
      render();
      notify('Saved.');
    } catch (error) {
      errorBox.textContent = error.message;
      submit.disabled = false;
    }
  });
  form.querySelector('[data-action=delete-item]')?.addEventListener('click', async (e) => {
    const target = e.currentTarget;
    if (target.dataset.confirm !== 'yes') {
      target.dataset.confirm = 'yes';
      target.textContent = 'Confirm delete';
      return;
    }
    target.disabled = true;
    try {
      await api(type + '/' + item.id, 'DELETE', { version: item.version });
      state.data[type] = state.data[type].filter(({ id }) => id !== item.id);
      dialog.close();
      render();
      notify('Deleted.');
    } catch (error) {
      errorBox.textContent = error.message;
      target.disabled = false;
    }
  });
  form.querySelector('[data-action=export-note]')?.addEventListener('click', () => {
    const draft = new FormData(form);
    const url = URL.createObjectURL(new Blob(['# ' + draft.get('title') + '\n\n' + draft.get('content')], { type: 'text/markdown' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = (draft.get('title').replace(/[^\p{L}\p{N} -]/gu, '').trim() || 'note') + '.md';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  });
}

async function logActivity(kind) {
  const date = today();
  if (!state.data.activity.some((entry) => entry.kind === kind && entry.date === date)) {
    await api('activity', 'POST', { date, kind });
    if (!state.data.activity.some((entry) => entry.kind === kind && entry.date === date)) state.data.activity.push({ date, kind });
  }
}

async function saveItem(type, item, values) {
  const saved = await api(type + (item ? '/' + item.id : ''), item ? 'PUT' : 'POST', { ...values, ...(item && { version: item.version }) });
  state.data[type] = [saved, ...state.data[type].filter(({ id }) => id !== saved.id)];
  logActivity('work').then(() => {
    if (state.path === '/' && !dialog.open) render();
  }).catch(() => notify('Saved. Work streak could not be updated.'));
  return saved;
}

async function action(name, target) {
  if (name.startsWith('platform-')) return platform.action(name);
  const [id, value, offset] = name.split(':');
  if (id === 'route') return go(value);
  if (id === 'mobile-menu') {
    state.menuOpen = !state.menuOpen;
    syncSidebar();
    return;
  }
  if (id === 'desktop-sidebar') {
    const collapsed = page.dataset.sidebar !== 'collapsed';
    page.dataset.sidebarMotion = '';
    page.dataset.sidebar = collapsed ? 'collapsed' : 'expanded';
    try { localStorage.setItem('wehrion-sidebar', page.dataset.sidebar); } catch {}
    syncSidebar();
    return;
  }
  if (id === 'theme') {
    if (state.themeSaving) return;
    state.themeSaving = true;
    const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    try {
      state.data.preferences = await api('preferences', 'PUT', { ...preferences(), theme });
      applyTheme(theme);
      shell();
    } finally {
      state.themeSaving = false;
    }
  } else if (id === 'customize') {
    state.draft = widgetOrder();
    customizer();
  } else if (id === 'reset-widgets') {
    state.draft = widgets().map((widget) => ({ id: widget.id, visible: !widget.defaultHidden, wide: !!widget.defaultWide }));
    customizer();
  } else if (id === 'save-widgets') {
    target.disabled = true;
    try {
      state.data.preferences = await api('preferences', 'PUT', { ...preferences(), widgets: [...state.draft, ...preferences().widgets.filter((item) =>
        !state.draft.some((visible) => visible.id === item.id))] });
      dialog.close();
      render();
      notify('Dashboard layout saved.');
    } catch (error) {
      dialog.querySelector('.form-error').textContent = error.message;
    } finally {
      target.disabled = false;
    }
  } else if (id === 'move') {
    moveWidget(value, state.draft.findIndex((entry) => entry.id === value) + Number(offset));
  } else if (id === 'dismiss') {
    dialog.close();
  } else if (id === 'month') {
    state.month = new Date(state.month.getFullYear(), state.month.getMonth() + Number(value), 1);
    render();
  } else if (id === 'day') {
    state.selected = value;
    state.month = monthOf(parseDate(value));
    if (state.path === '/') go('/calendar'); else render();
  } else if (id === 'new-note' || id === 'new-document') {
    edit('notes', null, id === 'new-document' ? 'document' : 'note');
  } else if (id === 'new-event') {
    edit('events');
  } else if (id === 'new-project') {
    edit('projects');
  } else if (id.startsWith('edit-')) {
    const type = { 'edit-note': 'notes', 'edit-event': 'events', 'edit-project': 'projects' }[id];
    const item = state.data[type]?.find((entry) => entry.id === value);
    if (item) {
      target.disabled = true;
      try {
        const record = await api(type + '/' + item.id);
        edit(type, record);
      } finally {
        target.disabled = false;
      }
    }
  } else if (id === 'record-work') {
    target.disabled = true;
    try {
      await logActivity('work');
      render();
      notify('Work logged for today.');
    } finally {
      target.disabled = false;
    }
  }
}

document.addEventListener('click', (event) => {
  const nav = event.target.closest('[data-route]');
  if (nav && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    go(nav.getAttribute('href'));
  }
  const target = event.target.closest('[data-action]');
  if (target) {
    const menu = target.closest('.app-menu');
    if (menu) menu.open = false;
    action(target.dataset.action, target).catch((error) => notify(error.message));
  }
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'library-search') {
    state.search = event.target.value;
    document.querySelector('#projects').innerHTML = libraryCards();
  }
});
document.addEventListener('change', (event) => {
  if (event.target.id === 'library-filter') {
    state.filter = event.target.value;
    document.querySelector('#projects').innerHTML = libraryCards();
  }
  if (event.target.dataset.setting && state.draft) {
    const item = state.draft.find(({ id }) => id === event.target.closest('[data-widget]').dataset.widget);
    item[event.target.dataset.setting] = event.target.checked;
  }
});
dialog.addEventListener('dragstart', (event) => {
  const row = event.target.closest('[data-widget]');
  if (row) event.dataTransfer.setData('text/plain', row.dataset.widget);
});
dialog.addEventListener('dragover', (event) => {
  if (event.target.closest('[data-widget]')) event.preventDefault();
});
dialog.addEventListener('drop', (event) => {
  const row = event.target.closest('[data-widget]');
  if (!row) return;
  event.preventDefault();
  moveWidget(event.dataTransfer.getData('text/plain'), state.draft.findIndex(({ id }) => id === row.dataset.widget));
});
window.addEventListener('popstate', () => { if (state.data) go(location.pathname); });

try {
  const [data] = await Promise.all([
    api('workspace'),
    platform.load().catch(() => notify('The app catalog is temporarily unavailable.')),
  ]);
  state.data = data;
  platform.start();
  applyTheme(preferences().theme);
  render();
  logActivity('visit').then(() => {
    if (state.path === '/' && !dialog.open) render();
  }).catch(() => notify('Visit streak could not be updated.'));
} catch (error) {
  main.innerHTML = `<p class="loading">${esc(error.message)} <a href="/">Reload workspace</a></p>`;
}
