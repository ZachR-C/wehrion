import { button, icon } from '../../ui.mjs';

export default {
  id: 'quick-capture',
  title: 'Quick capture',
  description: 'Turn rough lines into a Markdown checklist and save it to Notes.',
  icon: 'bolt',
  widgets: [{
    id: 'quick-capture',
    title: 'Quick capture',
    icon: 'bolt',
    render: () => `<p class="muted">Turn loose thoughts into a checklist.</p>
      ${button('Open Quick capture', 'route:/apps/quick-capture', 'arrow', 'button subtle')}`,
  }],
  page(root, { call, saveNote, notify }) {
    root.innerHTML = `<section class="panel extension-tool">
      <div class="panel-title"><span class="tile-icon lavender">${icon('bolt')}</span><div><h2>Checklist formatter</h2><p class="muted">Enter one thought or task per line.</p></div></div>
      <form>
        <label for="capture-text">Raw text</label><textarea id="capture-text" name="text" rows="8" required maxlength="12000" placeholder="Sketch the release notes&#10;Collect app screenshots&#10;Review the download links"></textarea>
        <button class="button primary" type="submit">${icon('bolt', 16)} Format checklist</button>
      </form>
      <div class="tool-output" hidden>
        <label for="capture-result">Markdown checklist</label><textarea id="capture-result" rows="8" readonly></textarea>
        <button type="button" class="button" data-save>${icon('notes', 16)} Save to Notes</button>
      </div>
      <p role="status" class="muted tool-status"></p>
    </section>`;
    const form = root.querySelector('form');
    const output = root.querySelector('.tool-output');
    const status = root.querySelector('.tool-status');
    const result = root.querySelector('#capture-result');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const submit = form.querySelector('button');
      submit.disabled = true;
      status.textContent = '';
      try {
        const data = await call('format', { text: new FormData(form).get('text') });
        result.value = data.markdown;
        output.hidden = false;
        status.textContent = `${data.items} checklist ${data.items === 1 ? 'item' : 'items'}`;
      } catch (error) {
        output.hidden = true;
        status.textContent = error.message;
      } finally {
        submit.disabled = false;
      }
    });
    root.querySelector('[data-save]').addEventListener('click', async (event) => {
      const save = event.currentTarget;
      save.disabled = true;
      try {
        await saveNote('Captured checklist', result.value);
        notify('Checklist saved to Notes.');
      } catch (error) {
        status.textContent = error.message;
      } finally {
        save.disabled = false;
      }
    });
  },
};
