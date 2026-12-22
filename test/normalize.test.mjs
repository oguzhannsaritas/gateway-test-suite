import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  ACTION_TYPES,
  normalizeStep,
  normalizeSteps,
  normalizeTestButton,
} from '../server/utils/normalize.js';

describe('normalizeTestButton', () => {
  const aliases = [
    ['goto', 'Goto URL'],
    ['GoTo Url', 'Goto URL'],
    ['fill', 'Fill Button'],
    ['Password input', 'Fill Button'],
    ['check', 'Check'],
    ['uncheck', 'Uncheck'],
    ['selectOption', 'Select Option'],
    ['CLICK', 'Click Button'],
    ['Login button', 'Click Button'],
    ['text', 'Text Button'],
    ['//button[normalize-space()="Continue"]', 'Text Button'],
    ['//div/text()', 'Text Button'],
    ['wait for timeout', 'Wait For Timeout'],
    ['WAIT then LOAD', 'Wait For Load State'],
    ['scroll down', 'Scroll'],
  ];

  for (const [input, expected] of aliases) {
    it(`maps ${JSON.stringify(input)} to ${expected}`, () => {
      assert.equal(normalizeTestButton(input), expected);
    });
  }

  it('uses Click Button as the compatibility fallback', () => {
    assert.equal(normalizeTestButton('unstructured model response'), 'Click Button');
    assert.equal(normalizeTestButton(undefined), 'Click Button');
  });

  it('publishes every required action in the backend contract', () => {
    const values = Array.isArray(ACTION_TYPES)
      ? ACTION_TYPES
      : Object.values(ACTION_TYPES);

    const available = new Set(values);
    for (const required of [
      'Goto URL',
      'Click Button',
      'Fill Button',
      'Check',
      'Uncheck',
      'Select Option',
      'Text Button',
      'Wait For Timeout',
      'Wait For Load State',
      'Scroll',
    ]) {
      assert.equal(available.has(required), true, `missing ${required}`);
    }

    assert.equal(available.has('Assert Visible'), true);
    assert.equal(available.has('Assert Text'), true);
  });
});

describe('normalizeStep', () => {
  it('normalizes recorder goto, click, and fill actions into panel steps', () => {
    const steps = normalizeSteps([
      { type: 'goto', url: 'https://example.test/path', sequence: 0 },
      { type: 'click', selector: '//*[@data-testid="login"]', sequence: 1 },
      {
        type: 'fill',
        selector: '//*[@id="email"]',
        value: 'person@example.test',
        sequence: 2,
      },
    ]);

    assert.deepEqual(
      steps.map(({ testButton, selectedStep, value }) => ({
        testButton,
        selectedStep,
        value,
      })),
      [
        {
          testButton: 'Goto URL',
          selectedStep: 'https://example.test/path',
          value: '',
        },
        {
          testButton: 'Click Button',
          selectedStep: '//*[@data-testid="login"]',
          value: '',
        },
        {
          testButton: 'Fill Button',
          selectedStep: '//*[@id="email"]',
          value: 'person@example.test',
        },
      ],
    );
  });

  it('normalizes recorder choice and select actions without leaking checkbox values into fill', () => {
    const steps = normalizeSteps([
      { type: 'check', selector: 'role=checkbox[name="Remember me"]', value: 'on' },
      { type: 'uncheck', selector: 'role=checkbox[name="Remember me"]', value: 'on' },
      {
        type: 'selectOption',
        selector: 'role=combobox[name="Plan"]',
        value: 'pro',
        optionValues: ['pro'],
        multiple: false,
      },
    ]);

    assert.deepEqual(steps.map(({ testButton, selectedStep, value }) => ({
      testButton,
      selectedStep,
      value,
    })), [
      { testButton: 'Check', selectedStep: 'role=checkbox[name="Remember me"]', value: '' },
      { testButton: 'Uncheck', selectedStep: 'role=checkbox[name="Remember me"]', value: '' },
      { testButton: 'Select Option', selectedStep: 'role=combobox[name="Plan"]', value: 'pro' },
    ]);
    assert.deepEqual(steps[2].optionValues, ['pro']);
    assert.equal(steps[2].multiple, false);
    assert.equal(steps.some((step) => step.testButton === 'Fill Button'), false);
  });

  it('preserves a panel step id and normalizes its string fields', () => {
    const step = normalizeStep({
      id: 'step-7',
      testButton: 'PASSWORD',
      selectedStep: '//*[@name="password"]',
      value: 1234,
    });

    assert.equal(step.id, 'step-7');
    assert.equal(step.testButton, 'Fill Button');
    assert.equal(step.selectedStep, '//*[@name="password"]');
    assert.equal(step.value, '1234');
  });

  it('preserves bounded recorder locator fallbacks', () => {
    const step = normalizeStep({
      type: 'click',
      selector: 'role=button[name="All Apps"]',
      locatorCandidates: [
        {
          selector: 'role=button[name="All Apps"]',
          strategy: 'role-name',
          role: 'button',
          name: 'All Apps',
          exact: true,
        },
        { selector: 'button[data-ui="main-menu-item-root"]', hasText: 'All Apps', strategy: 'data-ui' },
      ],
    });
    assert.equal(step.locatorCandidates.length, 2);
    assert.equal(step.locatorCandidates[0].role, 'button');
    assert.equal(step.locatorCandidates[0].name, 'All Apps');
    assert.equal(step.locatorCandidates[0].exact, true);
    assert.equal(step.locatorCandidates[1].hasText, 'All Apps');
  });

  it('preserves recorder-observed navigation mode', () => {
    const step = normalizeStep({
      type: 'goto',
      url: 'https://example.test/insight',
      navigationMode: 'wait',
    });
    assert.equal(step.navigationMode, 'wait');
  });

  it('converts selector => visible text AI output to a Text Button step', () => {
    const step = normalizeStep({
      testButton: 'click',
      selectedStep: '//*[@role="button"] => Continue',
    });

    assert.equal(step.testButton, 'Text Button');
    assert.equal(step.selectedStep, 'Continue');
    assert.equal(step.value, '');
  });

  it('keeps an arrow that belongs to a quoted name or a recorded locator', () => {
    for (const selectedStep of ['role=button[name="Devam => Öde"]', 'text="A => B"']) {
      const step = normalizeStep({ testButton: 'click', selectedStep });
      assert.equal(step.testButton, 'Click Button');
      assert.equal(step.selectedStep, selectedStep);
    }
    const recorded = normalizeStep({ testButton: 'click', selectedStep: '#pay => now', locatorCandidates: [{ selector: '#pay' }] });
    assert.equal(recorded.testButton, 'Click Button');
  });
});
