import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { applyStep } from '../server/utils/applyStep.js';
import { FakePage, assertCalls } from './helpers/fake-page.mjs';

describe('applyStep', () => {
  it('navigates for Goto URL', async () => {
    const page = new FakePage();

    await applyStep(page, {
      testButton: 'Goto URL',
      selectedStep: 'https://example.test/login',
    });

    assertCalls(page, [
      { method: 'goto', args: ['https://example.test/login'] },
    ]);
  });

  it('waits for a recorder-observed route instead of navigating twice', async () => {
    const page = new FakePage();

    await applyStep(page, {
      testButton: 'Goto URL',
      selectedStep: 'https://example.test/insight',
      navigationMode: 'wait',
    });

    assertCalls(page, [
      { method: 'waitForURL', args: ['https://example.test/insight', { timeout: 30_000, waitUntil: 'domcontentloaded' }] },
      { method: 'waitForLoadState', args: ['networkidle', { timeout: 10_000 }] },
    ]);
  });

  it('clicks the first matching locator', async () => {
    const page = new FakePage();

    await applyStep(page, {
      testButton: 'Click Button',
      selectedStep: '//*[@id="login"]',
    });

    assertCalls(page, [
      { method: 'locator', args: ['//*[@id="login"]'] },
      { method: 'locator.first', args: ['//*[@id="login"]'] },
      { method: 'locator.click', args: ['//*[@id="login"]'] },
    ]);
  });

  it('prefers the recorder locator chain over a fragile XPath fallback', async () => {
    const page = new FakePage();

    await applyStep(page, {
      testButton: 'Click Button',
      selectedStep: '//*[@id="root"]/div/div/button',
      locatorCandidates: [
        { selector: 'role=button[name="All Apps"]', strategy: 'role-name' },
        { selector: 'button[data-ui="main-menu-item-root"]', hasText: 'All Apps', strategy: 'data-ui' },
      ],
    });

    assertCalls(page, [
      { method: 'getByRole', args: ['button', { name: 'All Apps', exact: true }] },
      { method: 'getByRole.first', args: ['button'] },
      { method: 'getByRole.click', args: ['button'] },
    ]);
  });

  it('checks and unchecks native controls without calling fill', async () => {
    const checkedPage = new FakePage();
    const uncheckedPage = new FakePage();

    await applyStep(checkedPage, {
      testButton: 'Check',
      selectedStep: 'role=checkbox[name="Remember me"]',
      locatorCandidates: [{
        selector: 'role=checkbox[name="Remember me"]',
        strategy: 'role-name',
        role: 'checkbox',
        name: 'Remember me',
        exact: true,
      }],
    });
    await applyStep(uncheckedPage, {
      testButton: 'Uncheck',
      selectedStep: '//*[@data-ui="checkbox-input"]',
    });

    assertCalls(checkedPage, [
      { method: 'getByRole', args: ['checkbox', { name: 'Remember me', exact: true }] },
      { method: 'getByRole.first', args: ['checkbox'] },
      { method: 'getByRole.check', args: ['checkbox'] },
    ]);
    assertCalls(uncheckedPage, [
      { method: 'locator', args: ['//*[@data-ui="checkbox-input"]'] },
      { method: 'locator.first', args: ['//*[@data-ui="checkbox-input"]'] },
      { method: 'locator.uncheck', args: ['//*[@data-ui="checkbox-input"]'] },
    ]);
    assert.equal([...checkedPage.calls, ...uncheckedPage.calls].some(({ method }) => method.includes('fill')), false);
  });

  it('selects native options and preserves a multiple selection', async () => {
    const singlePage = new FakePage();
    const multiplePage = new FakePage();

    await applyStep(singlePage, {
      testButton: 'Select Option',
      selectedStep: 'role=combobox[name="Plan"]',
      value: 'pro',
      optionValues: ['pro'],
      multiple: false,
      locatorCandidates: [{
        selector: 'role=combobox[name="Plan"]',
        strategy: 'role-name',
        role: 'combobox',
        name: 'Plan',
      }],
    });
    await applyStep(multiplePage, {
      testButton: 'Select Option',
      selectedStep: '#regions',
      optionValues: ['eu', 'us'],
      multiple: true,
    });

    assertCalls(singlePage, [
      { method: 'getByRole', args: ['combobox', { name: 'Plan', exact: true }] },
      { method: 'getByRole.first', args: ['combobox'] },
      { method: 'getByRole.selectOption', args: ['combobox', 'pro'] },
    ]);
    assertCalls(multiplePage, [
      { method: 'locator', args: ['#regions'] },
      { method: 'locator.first', args: ['#regions'] },
      { method: 'locator.selectOption', args: ['#regions', ['eu', 'us']] },
    ]);
  });

  it('falls back from getByRole to the final XPath candidate', async () => {
    const page = new FakePage({ fail: ['getByRole.check'] });

    await applyStep(page, {
      testButton: 'Check',
      selectedStep: 'role=checkbox[name="Remember me"]',
      locatorCandidates: [
        { selector: 'role=checkbox[name="Remember me"]', strategy: 'role-name' },
        { selector: '/html/body/label/input', strategy: 'xpath' },
      ],
    });

    assertCalls(page, [
      { method: 'getByRole', args: ['checkbox', { name: 'Remember me', exact: true }] },
      { method: 'getByRole.first', args: ['checkbox'] },
      { method: 'getByRole.check', args: ['checkbox'] },
      { method: 'locator', args: ['xpath=/html/body/label/input'] },
      { method: 'locator.first', args: ['xpath=/html/body/label/input'] },
      { method: 'locator.check', args: ['xpath=/html/body/label/input'] },
    ]);
  });

  it('falls back to an inexact text click when a locator click fails', async () => {
    const page = new FakePage({ fail: ['locator.click'] });

    await applyStep(page, {
      testButton: 'Click Button',
      selectedStep: 'Sign in',
    });

    assertCalls(page, [
      { method: 'locator', args: ['Sign in'] },
      { method: 'locator.first', args: ['Sign in'] },
      { method: 'locator.click', args: ['Sign in'] },
      { method: 'getByText', args: ['Sign in', undefined] },
      { method: 'getByText.first', args: ['Sign in'] },
      { method: 'getByText.click', args: ['Sign in'] },
    ]);
  });

  it('fills the selected locator', async () => {
    const page = new FakePage();

    await applyStep(page, {
      testButton: 'Fill Button',
      selectedStep: '//*[@id="email"]',
      value: 'person@example.test',
    });

    assertCalls(page, [
      {
        method: 'fill',
        args: ['//*[@id="email"]', 'person@example.test'],
      },
    ]);
  });

  it('falls back to placeholder lookup when page.fill fails', async () => {
    const page = new FakePage({ fail: ['fill'] });

    await applyStep(page, {
      testButton: 'Fill Button',
      selectedStep: 'Email address',
      value: 'person@example.test',
    });

    assertCalls(page, [
      {
        method: 'fill',
        args: ['Email address', 'person@example.test'],
      },
      { method: 'getByPlaceholder', args: ['Email address', undefined] },
      {
        method: 'getByPlaceholder.fill',
        args: ['Email address', 'person@example.test'],
      },
    ]);
  });

  it('clicks visible text using inexact matching', async () => {
    const page = new FakePage();

    await applyStep(page, {
      testButton: 'Text Button',
      selectedStep: 'Welcome back',
    });

    assertCalls(page, [
      { method: 'getByText', args: ['Welcome back', { exact: false }] },
      { method: 'getByText.first', args: ['Welcome back'] },
      { method: 'getByText.click', args: ['Welcome back'] },
    ]);
  });

  it('waits for the requested timeout and defaults to 3000ms', async () => {
    const explicit = new FakePage();
    const defaulted = new FakePage();

    await applyStep(explicit, {
      testButton: 'Wait For Timeout',
      value: '1250',
    });
    await applyStep(defaulted, {
      testButton: 'Wait For Timeout',
    });

    assertCalls(explicit, [
      { method: 'waitForTimeout', args: [1250] },
    ]);
    assertCalls(defaulted, [
      { method: 'waitForTimeout', args: [3000] },
    ]);
  });

  it('waits for the requested load state and defaults to load', async () => {
    const explicit = new FakePage();
    const defaulted = new FakePage();

    await applyStep(explicit, {
      testButton: 'Wait For Load State',
      value: 'networkidle',
    });
    await applyStep(defaulted, {
      testButton: 'Wait For Load State',
    });

    assertCalls(explicit, [
      { method: 'waitForTimeout', args: [250] },
      { method: 'waitForLoadState', args: ['networkidle'] },
    ]);
    assertCalls(defaulted, [
      { method: 'waitForLoadState', args: ['load'] },
    ]);
  });

  it('scrolls 600px in English and Turkish directions', async () => {
    const down = new FakePage();
    const turkishDown = new FakePage();
    const up = new FakePage();
    const turkishUp = new FakePage();

    await applyStep(down, { testButton: 'Scroll', selectedStep: 'down' });
    await applyStep(turkishDown, {
      testButton: 'Scroll',
      selectedStep: 'aşağı',
    });
    await applyStep(up, { testButton: 'Scroll', selectedStep: 'up' });
    await applyStep(turkishUp, {
      testButton: 'Scroll',
      selectedStep: 'yukarı',
    });

    assertCalls(down, [{ method: 'mouse.wheel', args: [0, 600] }]);
    assertCalls(turkishDown, [{ method: 'mouse.wheel', args: [0, 600] }]);
    assertCalls(up, [{ method: 'mouse.wheel', args: [0, -600] }]);
    assertCalls(turkishUp, [{ method: 'mouse.wheel', args: [0, -600] }]);
  });

  it('normalizes recorder-shaped steps before dispatch', async () => {
    const page = new FakePage();

    await applyStep(page, {
      type: 'fill',
      selector: '//*[@name="query"]',
      value: 'playwright',
    });

    assert.deepEqual(page.calls, [
      {
        method: 'fill',
        args: ['//*[@name="query"]', 'playwright'],
      },
    ]);
  });

  it('supports visible and text assertions through an injected expect', async () => {
    const visiblePage = new FakePage();
    const textPage = new FakePage();
    const assertions = [];
    const expect = (locator) => ({
      async toBeVisible() {
        assertions.push({ matcher: 'toBeVisible', locator });
      },
      async toContainText(value) {
        assertions.push({ matcher: 'toContainText', locator, value });
      },
    });

    await applyStep(visiblePage, {
      testButton: 'Assert Visible',
      selectedStep: '//*[@id="success"]',
    }, { expect });
    await applyStep(textPage, {
      testButton: 'Assert Text',
      selectedStep: '//*[@id="message"]',
      value: 'Signed in',
    }, { expect });

    assert.deepEqual(
      assertions.map(({ matcher, value }) => ({ matcher, value })),
      [
        { matcher: 'toBeVisible', value: undefined },
        { matcher: 'toContainText', value: 'Signed in' },
      ],
    );
    assertCalls(visiblePage, [
      { method: 'locator', args: ['//*[@id="success"]'] },
      { method: 'locator.first', args: ['//*[@id="success"]'] },
    ]);
    assertCalls(textPage, [
      { method: 'locator', args: ['//*[@id="message"]'] },
      { method: 'locator.first', args: ['//*[@id="message"]'] },
    ]);
  });
});
