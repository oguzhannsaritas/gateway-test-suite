import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { chromium } from 'playwright';

import { installRecorder } from '../server/browser/recorder-init.js';
import { compileScenarioSource } from '../server/services/compiler.js';
import { applyStep } from '../server/utils/applyStep.js';
import { normalizeSteps } from '../server/utils/normalize.js';

const fixture = `
  <label data-ui="checkbox-root">
    <input data-ui="checkbox-input" type="checkbox" checked>
    <span>Remember me</span>
  </label>
  <label for="plan">Plan</label>
  <select id="plan">
    <option value="starter">Starter</option>
    <option value="pro">Pro</option>
  </select>
  <button id="date-trigger" type="button" aria-label="Choose date">Choose date</button>
  <div id="calendar" hidden>
    <button id="day" type="button" aria-label="14 July 2026">14</button>
  </div>
  <output id="chosen-date"></output>
  <script>
    document.getElementById('date-trigger').addEventListener('click', () => {
      document.getElementById('calendar').hidden = false;
    });
    document.getElementById('day').addEventListener('click', () => {
      document.getElementById('chosen-date').textContent = '2026-07-14';
      document.getElementById('calendar').hidden = true;
    });
  <\/script>
`;

describe('recorder action mapping integration', () => {
  it('captures, compiles, and replays checkbox, select, and custom date actions', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const capturePage = await browser.newPage();
      const rawActions = [];
      await capturePage.exposeFunction('__e2eRecordAction', (action) => rawActions.push(action));
      await capturePage.addInitScript(installRecorder);
      await capturePage.goto(`data:text/html,${encodeURIComponent(fixture)}`);

      await capturePage.getByText('Remember me').click();
      await capturePage.getByLabel('Plan').selectOption('pro');
      await capturePage.getByRole('button', { name: 'Choose date' }).click();
      await capturePage.getByRole('button', { name: '14 July 2026' }).click();

      assert.deepEqual(rawActions.map((action) => action.type), [
        'uncheck',
        'selectOption',
        'click',
        'click',
      ]);
      assert.equal(rawActions.some((action) => action.type === 'fill'), false);

      const steps = normalizeSteps(rawActions);
      const source = compileScenarioSource({
        name: 'semantic-recorder-proof',
        type: 'e2e',
        steps,
      });
      assert.deepEqual(steps.map((step) => step.testButton), [
        'Uncheck',
        'Select Option',
        'Click Button',
        'Click Button',
      ]);
      assert.match(source, /"testButton": "Uncheck"/u);
      assert.match(source, /"testButton": "Select Option"/u);
      assert.doesNotMatch(source, /"testButton": "Fill Button"/u);
      const syntaxCheck = spawnSync(process.execPath, ['--input-type=module', '--check', '-'], {
        input: source,
        encoding: 'utf8',
      });
      assert.equal(syntaxCheck.status, 0, syntaxCheck.stderr);

      const replayPage = await browser.newPage();
      await replayPage.goto(`data:text/html,${encodeURIComponent(fixture)}`);
      for (const step of steps) await applyStep(replayPage, step);

      assert.equal(await replayPage.getByRole('checkbox', { name: 'Remember me' }).isChecked(), false);
      assert.equal(await replayPage.getByLabel('Plan').inputValue(), 'pro');
      assert.equal(await replayPage.locator('#chosen-date').textContent(), '2026-07-14');
    } finally {
      await browser.close();
    }
  });
});
