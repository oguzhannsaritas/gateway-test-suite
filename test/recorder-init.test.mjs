import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chromium } from 'playwright';

import { installRecorder } from '../server/browser/recorder-init.js';

describe('recorder browser instrumentation', () => {
  it('ignores iframe events and records a resilient role-first locator chain', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      const actions = [];
      await page.exposeFunction('__e2eRecordAction', (action) => actions.push(action));
      await page.addInitScript(installRecorder);
      await page.goto(`data:text/html,${encodeURIComponent(`
        <div id="root">
          <div>
            <div>
              <div></div>
              <div><div><div><form><button type="button"><span>Login</span></button></form></div></div></div>
            </div>
            <div></div>
          </div>
        </div>
        <button type="button" data-ui="main-menu-item-root" class="acss-1m0b7vh"><span data-ui="main-menu-item-icon-wrap"><svg><path></path></svg></span><span data-ui="main-menu-item-label">All Apps</span></button>
        <label for="password">Password</label><input id="password" name="password" type="password">
        <label for="email">Email</label><input id="email" name="email" type="email">
        <iframe srcdoc="<button type='button'>Stripe frame button</button>"></iframe>
      `)}`);

      await page.getByText('Login').click();
      await page.getByText('All Apps').click();
      await page.getByLabel('Password').fill('visible-recorder-password');
      await page.getByLabel('Email').fill('visible-recorder-email@example.test');
      await page.evaluate(() => {
        history.pushState({}, '', '#dashboard');
        history.replaceState({}, '', '#account');
        dispatchEvent(new PopStateEvent('popstate'));
        dispatchEvent(new HashChangeEvent('hashchange'));
      });
      const frame = page.frames().find((candidate) => candidate !== page.mainFrame());
      await frame.getByText('Stripe frame button').click();

      const clicks = actions.filter((action) => action.type === 'click');
      assert.equal(clicks.length, 2, 'iframe click must not become a page-level recorder step');
      assert.equal(clicks[0].selector, 'role=button[name="Login"]');
      assert.equal(clicks[1].selector, 'role=button[name="All Apps"]');
      assert.deepEqual(
        {
          strategy: clicks[0].locatorCandidates[0].strategy,
          role: clicks[0].locatorCandidates[0].role,
          name: clicks[0].locatorCandidates[0].name,
          exact: clicks[0].locatorCandidates[0].exact,
        },
        { strategy: 'role-name', role: 'button', name: 'Login', exact: true },
      );
      assert.equal(clicks[0].locatorCandidates.at(-1).strategy, 'xpath');
      assert.ok(clicks[1].locatorCandidates.some((candidate) => candidate.strategy === 'data-ui'));
      assert.ok(clicks[0].locatorCandidates.some((candidate) => candidate.selector === '//*[@id=\'root\']/div/div[1]/div[2]/div/div/form/button'));
      const passwordFill = actions.find((action) => action.type === 'fill' && action.selector === 'role=textbox[name="Password"]');
      assert.equal(passwordFill?.value, 'visible-recorder-password');
      const emailFill = actions.find((action) => action.type === 'fill' && action.selector === 'role=textbox[name="Email"]');
      assert.equal(emailFill?.value, 'visible-recorder-email@example.test');
      assert.equal(actions.some((action) => action.type === 'goto'), false, 'iframe navigation must not emit goto');
    } finally {
      await browser.close();
    }
  });

  it('targets a custom select option by its own text instead of the stale trigger label', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      const actions = [];
      await page.exposeFunction('__e2eRecordAction', (action) => actions.push(action));
      await page.addInitScript(installRecorder);
      await page.goto(`data:text/html,${encodeURIComponent(`
        <div data-ui="select-root" role="combobox" aria-label="July" aria-expanded="false" tabindex="0">
          <div data-ui="select-trigger">
            <span data-ui="select-label">July</span>
          </div>
          <div data-ui="select-dropdown" hidden>
            <div data-ui="select-option" data-value="may" class="acss-1tzc4y6"><span>May</span></div>
            <div data-ui="select-option" data-value="june"><span>June</span></div>
          </div>
        </div>
        <script>
          const root = document.querySelector('[data-ui="select-root"]');
          const trigger = document.querySelector('[data-ui="select-trigger"]');
          const label = document.querySelector('[data-ui="select-label"]');
          const dropdown = document.querySelector('[data-ui="select-dropdown"]');
          trigger.addEventListener('click', () => {
            dropdown.hidden = false;
            root.setAttribute('aria-expanded', 'true');
          });
          document.querySelector('[data-value="may"]').addEventListener('click', () => {
            label.textContent = 'May';
            root.setAttribute('aria-label', 'May');
            root.setAttribute('aria-expanded', 'false');
            dropdown.hidden = true;
          });
        <\/script>
      `)}`);

      await page.locator('[data-ui="select-trigger"]').click();
      await page.getByText('May', { exact: true }).click();

      assert.equal(actions.length, 2);
      assert.equal(actions[0].selector, 'role=combobox[name="July"]');

      const optionAction = actions[1];
      assert.equal(optionAction.type, 'click');
      assert.equal(
        optionAction.selector,
        'div[data-ui="select-option"]:has-text("May")',
      );
      assert.equal(optionAction.locatorCandidates[0].strategy, 'select-option-text');
      assert.equal(optionAction.locatorCandidates[0].selector, optionAction.selector);
      assert.equal(
        optionAction.locatorCandidates.some((candidate) => candidate.strategy === 'data-ui'
          && candidate.selector === 'div[data-ui="select-option"]'
          && candidate.hasText === 'May'),
        true,
      );
      assert.equal(optionAction.locatorCandidates.at(-1).strategy, 'xpath');
      assert.equal(JSON.stringify(optionAction).includes('July'), false);
      assert.equal(optionAction.selector.includes('role=combobox'), false);
      assert.equal(await page.locator(optionAction.selector).count(), 1);
      assert.equal((await page.locator(optionAction.selector).textContent()).trim(), 'May');
      assert.equal(
        actions.filter((action) => action.selector === 'role=combobox[name="July"]').length,
        1,
        'the May interaction must not be recorded as another trigger click',
      );
    } finally {
      await browser.close();
    }
  });

  it('maps native controls to semantic Playwright actions without duplicate clicks or invalid fills', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      const actions = [];
      await page.exposeFunction('__e2eRecordAction', (action) => actions.push(action));
      await page.addInitScript(installRecorder);
      await page.goto(`data:text/html,${encodeURIComponent(`
        <label data-ui="checkbox-root">
          <input data-ui="checkbox-input" type="checkbox" checked>
          <span>Remember me</span>
        </label>

        <label>
          <input name="plan" type="radio" value="pro">
          <span>Pro plan</span>
        </label>

        <label for="workspace">Workspace</label>
        <select id="workspace" name="workspace">
          <option value="starter">Starter</option>
          <option value="pro">Pro</option>
        </select>

        <label for="full-name">Full name</label>
        <input id="full-name" type="text">
        <label for="notes">Notes</label>
        <textarea id="notes"></textarea>
        <div role="textbox" aria-label="Biography" contenteditable="true"></div>

        <button type="button">Save changes</button>
        <a href="#details">View details</a>
        <div role="checkbox" aria-label="Custom consent" tabindex="0">Custom consent</div>
        <button type="button" role="combobox" aria-label="Custom city">Choose city</button>
      `)}`);

      // The example starts checked: the first user interaction must be an
      // uncheck, and the next one must be a check. Neither is a fill("on").
      await page.getByText('Remember me').click();
      await page.getByRole('checkbox', { name: 'Remember me' }).click();
      await page.getByText('Pro plan').click();
      await page.getByLabel('Workspace').selectOption('pro');
      await page.getByLabel('Full name').fill('Ada Lovelace');
      await page.getByLabel('Notes').fill('Recorder note');
      await page.getByRole('textbox', { name: 'Biography' }).fill('Compiler pioneer');
      await page.getByRole('button', { name: 'Save changes' }).click();
      await page.getByRole('link', { name: 'View details' }).click();
      await page.getByRole('checkbox', { name: 'Custom consent' }).click();
      await page.getByRole('combobox', { name: 'Custom city' }).click();

      const checkboxActions = actions.filter((action) => action.selector === 'role=checkbox[name="Remember me"]');
      assert.deepEqual(checkboxActions.map((action) => action.type), ['uncheck', 'check']);
      assert.equal(
        checkboxActions.some((action) => action.type === 'fill' || action.type === 'click'),
        false,
        'native checkbox must not also emit generic click/fill actions',
      );
      assert.equal(actions.some((action) => action.type === 'fill' && action.value === 'on'), false);
      assert.deepEqual(
        {
          strategy: checkboxActions[0].locatorCandidates[0].strategy,
          role: checkboxActions[0].locatorCandidates[0].role,
          name: checkboxActions[0].locatorCandidates[0].name,
          exact: checkboxActions[0].locatorCandidates[0].exact,
        },
        { strategy: 'role-name', role: 'checkbox', name: 'Remember me', exact: true },
      );
      assert.equal(checkboxActions[0].locatorCandidates.at(-1).strategy, 'xpath');

      const radioActions = actions.filter((action) => action.selector === 'role=radio[name="Pro plan"]');
      assert.deepEqual(radioActions.map((action) => action.type), ['check']);

      const selectActions = actions.filter((action) => action.selector === 'role=combobox[name="Workspace"]');
      assert.equal(selectActions.length, 1);
      assert.deepEqual(
        {
          type: selectActions[0].type,
          value: selectActions[0].value,
          optionValues: selectActions[0].optionValues,
          multiple: selectActions[0].multiple,
        },
        { type: 'selectOption', value: 'pro', optionValues: ['pro'], multiple: false },
      );
      assert.equal(selectActions[0].locatorCandidates[0].role, 'combobox');
      assert.equal(selectActions[0].locatorCandidates.at(-1).strategy, 'xpath');

      assert.equal(
        actions.find((action) => action.selector === 'role=textbox[name="Full name"]')?.type,
        'fill',
      );
      assert.equal(
        actions.find((action) => action.selector === 'role=textbox[name="Notes"]')?.type,
        'fill',
      );
      assert.equal(
        actions.find((action) => action.selector === 'role=textbox[name="Biography"]')?.type,
        'fill',
      );
      assert.equal(
        actions.find((action) => action.selector === 'role=button[name="Save changes"]')?.type,
        'click',
      );
      assert.equal(
        actions.find((action) => action.selector === 'role=link[name="View details"]')?.type,
        'click',
      );

      // ARIA-only widgets are not native form controls, so replaying their
      // product-defined behavior remains a click instead of native check/select.
      assert.equal(
        actions.find((action) => action.selector === 'role=checkbox[name="Custom consent"]')?.type,
        'click',
      );
      assert.equal(
        actions.find((action) => action.selector === 'role=combobox[name="Custom city"]')?.type,
        'click',
      );
    } finally {
      await browser.close();
    }
  });

  it('records a custom readonly date picker as trigger and date clicks only', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      const actions = [];
      await page.exposeFunction('__e2eRecordAction', (action) => actions.push(action));
      await page.addInitScript(installRecorder);
      await page.goto(`data:text/html,${encodeURIComponent(`
        <label for="delivery-date">Delivery date</label>
        <input id="delivery-date" type="text" readonly aria-label="Delivery date" aria-haspopup="dialog">
        <div id="calendar" role="dialog" aria-label="Delivery calendar" hidden>
          <button id="day-14" type="button" aria-label="14 July 2026">14</button>
        </div>
        <input id="date-value" type="hidden" name="deliveryDate">
        <script>
          document.getElementById('delivery-date').addEventListener('click', () => {
            document.getElementById('calendar').hidden = false;
          });
          document.getElementById('day-14').addEventListener('click', () => {
            const display = document.getElementById('delivery-date');
            const backing = document.getElementById('date-value');
            display.value = '14 July 2026';
            backing.value = '2026-07-14';
            backing.dispatchEvent(new Event('input', { bubbles: true }));
            backing.dispatchEvent(new Event('change', { bubbles: true }));
            document.getElementById('calendar').hidden = true;
          });
        <\/script>
      `)}`);

      await page.getByLabel('Delivery date').click();
      await page.getByRole('button', { name: '14 July 2026' }).click();

      assert.deepEqual(actions.map((action) => action.type), ['click', 'click']);
      assert.equal(actions.some((action) => action.type === 'fill'), false);
      assert.equal(actions[0].selector, 'role=textbox[name="Delivery date"]');
      assert.equal(actions[1].selector, 'role=button[name="14 July 2026"]');
      assert.deepEqual(
        {
          role: actions[0].locatorCandidates[0].role,
          name: actions[0].locatorCandidates[0].name,
          exact: actions[0].locatorCandidates[0].exact,
        },
        { role: 'textbox', name: 'Delivery date', exact: true },
      );
      assert.equal(actions[0].locatorCandidates.at(-1).strategy, 'xpath');
      assert.equal(actions[1].locatorCandidates.at(-1).strategy, 'xpath');
    } finally {
      await browser.close();
    }
  });

  it('uses capability-based fallbacks for additional native and arbitrary elements', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      const actions = [];
      await page.exposeFunction('__e2eRecordAction', (action) => actions.push(action));
      await page.addInitScript(installRecorder);
      await page.goto(`data:text/html,${encodeURIComponent(`
        <label for="regions">Regions</label>
        <select id="regions" multiple>
          <option value="eu">Europe</option>
          <option value="us">United States</option>
          <option value="apac">Asia Pacific</option>
        </select>
        <label for="quantity">Quantity</label>
        <input id="quantity" type="number">
        <label for="native-date">Native date</label>
        <input id="native-date" type="date">
        <label for="volume">Volume</label>
        <input id="volume" type="range" min="0" max="100" value="25">
        <div id="canvas-hit-area">Arbitrary hit area</div>
      `)}`);

      await page.getByLabel('Regions').selectOption(['eu', 'us']);
      await page.getByLabel('Quantity').fill('4');
      await page.getByLabel('Native date').click();
      await page.getByLabel('Volume').click({ position: { x: 80, y: 5 } });
      await page.getByText('Arbitrary hit area').click();

      const multiple = actions.find((action) => action.selector === 'role=listbox[name="Regions"]');
      assert.deepEqual(
        {
          type: multiple?.type,
          optionValues: multiple?.optionValues,
          multiple: multiple?.multiple,
        },
        { type: 'selectOption', optionValues: ['eu', 'us'], multiple: true },
      );
      assert.equal(
        actions.find((action) => action.selector === 'role=spinbutton[name="Quantity"]')?.type,
        'fill',
      );
      assert.equal(
        actions.find((action) => action.selector === '#native-date')?.type,
        'click',
      );
      assert.equal(
        actions.find((action) => action.selector === 'role=slider[name="Volume"]')?.type,
        'click',
      );
      assert.equal(
        actions.find((action) => action.selector === '#canvas-hit-area')?.type,
        'click',
      );
      assert.equal(
        actions.some((action) => action.type === 'fill' && ['#native-date', 'role=slider[name="Volume"]'].includes(action.selector)),
        false,
        'unknown value controls must never fall back to fill',
      );
    } finally {
      await browser.close();
    }
  });
});
