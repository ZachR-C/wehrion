export async function renderWidget({ widget, settings }) {
  if (widget !== 'checklist') return { status: 'Widget unavailable.' };
  const suggestions = settings.mode === 'Work'
    ? ['Draft a release checklist', 'Review open tasks']
    : ['Capture an idea', 'Plan the next steps'];
  return {
    blocks: [{
      type: 'list',
      items: suggestions.map((title) => ({ title, href: '/apps/quick-capture/checklist' })),
    }, { type: 'link', label: 'Open formatter', href: '/apps/quick-capture' }],
  };
}
