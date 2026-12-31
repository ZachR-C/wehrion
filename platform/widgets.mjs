const slug = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

export function widgetDefinition(value) {
  return value && slug.test(value.id || '') && value.id.length <= 28 &&
    typeof value.title === 'string' && value.title.trim().length > 0 && value.title.length <= 80 &&
    Array.isArray(value.fields || []) && (value.fields || []).length <= 6 &&
    new Set((value.fields || []).map((field) => field?.id)).size === (value.fields || []).length &&
    (value.fields || []).every((field) => field && typeof field.id === 'string' && slug.test(field.id) &&
      field.id.length <= 28 && typeof field.label === 'string' && field.label.trim() &&
      (field.options === undefined || (Array.isArray(field.options) && field.options.length <= 20 &&
        field.options.every((value) => typeof value === 'string' && value.length <= 120))));
}

export function widgetView(app, result) {
  const text = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : '';
  const href = (value) => {
    if (typeof value !== 'string' || value.length > 300) return '';
    const base = '/apps/' + app;
    return /^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*\/?$/.test(value) &&
      (value === base || value.startsWith(base + '/')) ? value : '';
  };
  return {
    status: text(result?.status, 140),
    blocks: (Array.isArray(result?.blocks) ? result.blocks : []).slice(0, 6).flatMap((block) => {
      if (block?.type === 'text') return [{ type: 'text', text: text(block.text, 350) }];
      if (block?.type === 'metric') return [{ type: 'metric', value: text(block.value, 30), label: text(block.label, 100) }];
      if (block?.type === 'list' && Array.isArray(block.items)) return [{
        type: 'list', items: block.items.slice(0, 8).filter((item) => item && typeof item.title === 'string').map((item) => ({
          title: text(item.title, 120), detail: text(item.detail, 140), href: href(item.href),
        })),
      }];
      if (block?.type === 'link' && href(block.href)) return [{ type: 'link', href: href(block.href), label: text(block.label, 80) }];
      return [];
    }),
  };
}
