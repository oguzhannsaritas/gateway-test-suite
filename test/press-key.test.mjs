import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chromium } from 'playwright';

import { installRecorder } from '../server/browser/recorder-init.js';
import { applyStep } from '../server/utils/applyStep.js';
import { normalizeSteps } from '../server/utils/normalize.js';
import { validateStep } from '../server/utils/validation.js';

const fixture = `
  <form onsubmit="event.preventDefault(); document.getElementById('result').textContent = 'aranan: ' + document.getElementById('q').value">
    <input id="q" aria-label="Arama">
  </form>
  <textarea id="note" aria-label="Not"></textarea>
  <output id="result"></output>
`;

describe('Press Key action', () => {
  it('validates the key name and keeps the target optional', () => {
    assert.equal(validateStep({ testButton: 'Press Key' }).value, 'Enter');
    assert.equal(validateStep({ testButton: 'Press Key', value: 'Control+A' }).value, 'Control+A');
    assert.equal(validateStep({ type: 'press', value: 'Tab' }).testButton, 'Press Key');
    assert.throws(() => validateStep({ testButton: 'Press Key', value: 'Enter; rm -rf' }), /key name/u);
  });

  it('records Enter in a text field (not in a textarea) and replays the submit', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const context = await browser.newContext();
      const raw = [];
      await context.exposeFunction('__e2eRecordAction', (action) => raw.push(action));
      await context.addInitScript(installRecorder);
      const page = await context.newPage();
      await page.goto(`data:text/html,${encodeURIComponent(fixture)}`);
      await page.getByLabel('Arama').fill('playwright');
      await page.getByLabel('Arama').press('Enter');
      await page.getByLabel('Not').fill('satır');
      await page.getByLabel('Not').press('Enter');
      assert.deepEqual(raw.filter((action) => action.type === 'press').map((action) => action.value), ['Enter']);

      const steps = normalizeSteps(raw.filter((action) => ['fill', 'press'].includes(action.type)).slice(0, 2));
      assert.deepEqual(steps.map((step) => step.testButton), ['Fill Button', 'Press Key']);
      const replay = await browser.newPage();
      await replay.goto(`data:text/html,${encodeURIComponent(fixture)}`);
      for (const step of steps) await applyStep(replay, step);
      assert.equal(await replay.locator('#result').textContent(), 'aranan: playwright');

      // A manual step has no target: the key goes to the focused element.
      await replay.getByLabel('Arama').fill('odak');
      await applyStep(replay, { testButton: 'Press Key', value: 'Enter' });
      assert.equal(await replay.locator('#result').textContent(), 'aranan: odak');
    } finally {
      await browser.close();
    }
  });
});
