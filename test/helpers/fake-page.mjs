import assert from 'node:assert/strict';

class FakeLocator {
  constructor(page, kind, target, options) {
    this.page = page;
    this.kind = kind;
    this.target = target;
    this.options = options;
  }

  first() {
    this.page.record(`${this.kind}.first`, [this.target]);
    return this;
  }

  async click() {
    this.page.record(`${this.kind}.click`, [this.target]);
    this.page.maybeFail(`${this.kind}.click`);
  }

  async fill(value) {
    this.page.record(`${this.kind}.fill`, [this.target, value]);
    this.page.maybeFail(`${this.kind}.fill`);
  }

  async check() {
    this.page.record(`${this.kind}.check`, [this.target]);
    this.page.maybeFail(`${this.kind}.check`);
  }

  async uncheck() {
    this.page.record(`${this.kind}.uncheck`, [this.target]);
    this.page.maybeFail(`${this.kind}.uncheck`);
  }

  async selectOption(value) {
    this.page.record(`${this.kind}.selectOption`, [this.target, value]);
    this.page.maybeFail(`${this.kind}.selectOption`);
  }
}

/**
 * A deliberately small Playwright Page test double. It records public calls in
 * order and can fail selected operations so fallback behavior is observable.
 */
export class FakePage {
  constructor({ fail = [] } = {}) {
    this.calls = [];
    this.failures = new Set(fail);
    this.mouse = {
      wheel: async (deltaX, deltaY) => {
        this.record('mouse.wheel', [deltaX, deltaY]);
        this.maybeFail('mouse.wheel');
      },
    };
  }

  record(method, args) {
    this.calls.push({ method, args });
  }

  maybeFail(method) {
    if (this.failures.has(method)) {
      throw new Error(`Synthetic ${method} failure`);
    }
  }

  async goto(url) {
    this.record('goto', [url]);
    this.maybeFail('goto');
  }

  locator(selector, options) {
    this.record('locator', options === undefined ? [selector] : [selector, options]);
    return new FakeLocator(this, 'locator', selector);
  }

  getByText(text, options) {
    this.record('getByText', [text, options]);
    return new FakeLocator(this, 'getByText', text, options);
  }

  getByRole(role, options) {
    this.record('getByRole', [role, options]);
    return new FakeLocator(this, 'getByRole', role, options);
  }

  async fill(selector, value) {
    this.record('fill', [selector, value]);
    this.maybeFail('fill');
  }

  getByPlaceholder(placeholder, options) {
    this.record('getByPlaceholder', [placeholder, options]);
    return new FakeLocator(this, 'getByPlaceholder', placeholder, options);
  }

  async waitForTimeout(milliseconds) {
    this.record('waitForTimeout', [milliseconds]);
    this.maybeFail('waitForTimeout');
  }

  async waitForLoadState(state, options) {
    this.record('waitForLoadState', options === undefined ? [state] : [state, options]);
    this.maybeFail('waitForLoadState');
  }

  async waitForURL(url, options) {
    this.record('waitForURL', [url, options]);
    this.maybeFail('waitForURL');
  }
}

export function assertCalls(page, expected) {
  assert.deepEqual(page.calls, expected);
}
