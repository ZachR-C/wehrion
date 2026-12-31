const glyph = {
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  notes: '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7"/>',
  library: '<path d="M3 20V5h5v15zM8 20V5h5v15zM14 6l5-1 3 14-5 1z"/>',
  extensions: '<path d="M9 4h6v3h2a2 2 0 1 1 0 4h-2v3h3v6H5v-6h4v-3H7a2 2 0 1 1 0-4h2z"/>',
  sliders: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="17" r="2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  moon: '<path d="M20 15A8 8 0 0 1 9 4a8.5 8.5 0 1 0 11 11z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrow: '<path d="M4 12h15m-5-5 5 5-5 5"/>',
  upRight: '<path d="M6 18 18 6M8 6h10v10"/>',
  flame: '<path d="M12 22a7 7 0 0 0 7-7c0-4-2.5-6.4-4-7.7.1 2-1 3.1-1 3.1C14 5 10.5 2 10.5 2c.2 4-2.1 5.5-4 8A8 8 0 0 0 5 15a7 7 0 0 0 7 7Z"/><path d="M12 21c-1.7 0-3-1.3-3-3 0-1.4 1.1-2.7 3-4 1.8 1.3 3 2.6 3 4 0 1.7-1.3 3-3 3Z"/>',
  left: '<path d="m14 6-6 6 6 6"/>',
  right: '<path d="m10 6 6 6-6 6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  bolt: '<path d="m13 2-8 12h6l-1 8 9-12h-6z"/>',
  sidebar: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M9 5v14"/><path class="sidebar-arrow" d="m17 9-3 3 3 3"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3"/>',
  logout: '<path d="M10 4H5v16h5m4-12 4 4-4 4m-6-4h10"/>',
  move: '<path d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01" stroke-width="3"/>',
};
export const icon = (name, size = 18) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${glyph[name] || ''}</svg>`;

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => entities[char]);
export const dateKey = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
export const parseDate = (date) => new Date(date + 'T12:00:00');
export const pretty = (date, options = { month: 'short', day: 'numeric' }) =>
  new Intl.DateTimeFormat(undefined, options).format(typeof date === 'string' ? parseDate(date) : date);
export const byUpdated = (a, b) => b.updatedAt.localeCompare(a.updatedAt);
export const byDate = (a, b) => (a.date + a.time).localeCompare(b.date + b.time);

export async function api(path, method = 'GET', body) {
  const response = await fetch('/api/' + path, {
    method,
    ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (response.status === 401) {
    location.assign('/');
    throw new Error('Session expired.');
  }
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || 'The request failed.'), { status: response.status });
  return data;
}

export const button = (label, action, glyphName, style = 'button') =>
  `<button type="button" class="${style}" data-action="${esc(action)}">${glyphName ? icon(glyphName, 16) : ''}${esc(label)}</button>`;
export const iconButton = (label, action, glyphName) =>
  `<button type="button" class="icon-button" data-action="${esc(action)}" title="${esc(label)}" aria-label="${esc(label)}">${icon(glyphName, 17)}</button>`;

export function countStreak(activity, kind, today) {
  const days = new Set(activity.filter((entry) => entry.kind === kind).map((entry) => entry.date));
  const cursor = parseDate(today);
  if (!days.has(dateKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let count = 0;
  while (days.has(dateKey(cursor))) {
    count++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return count;
}
