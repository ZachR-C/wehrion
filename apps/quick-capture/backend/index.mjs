export async function handler({ contract, operation, input }) {
  if (contract !== 1 || operation !== 'format') return { error: 'Unknown operation.' };
  const source = typeof input?.text === 'string' ? input.text.trim() : '';
  if (!source || source.length > 12000) return { error: 'Enter between 1 and 12,000 characters.' };
  const lines = source.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const bullets = lines.map((line) => '- [ ] ' + line.replace(/^[-*]\s+(?:\[[ xX]\]\s+)?/, ''));
  return { data: { markdown: bullets.join('\n'), items: bullets.length }, notifications: [{ type: 'formatted', title: 'Checklist ready', message: 'Your Markdown checklist is ready.' }] };
}
