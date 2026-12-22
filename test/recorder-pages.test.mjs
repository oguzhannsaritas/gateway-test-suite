import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { describe, it } from 'node:test';

import { trackNewRecorderPages } from '../server/browser/recorder-pages.js';

class FakePage extends EventEmitter {
  constructor(url = 'about:blank') {
    super();
    this.currentUrl = url;
    this.main = {};
  }

  url() { return this.currentUrl; }
  mainFrame() { return this.main; }
  navigate(url) {
    this.currentUrl = url;
    this.emit('framenavigated', this.main);
  }
}

describe('recorder page navigation tracking', () => {
  it('ignores same-tab navigation and records only the first URL of a new tab', () => {
    const context = new EventEmitter();
    const primaryPage = new FakePage('https://www.deneme.com');
    const actions = [];
    trackNewRecorderPages({ context, primaryPage, recordAction: (action) => actions.push(action) });

    primaryPage.navigate('https://www.deneme.com/dashboard');
    assert.deepEqual(actions, [], 'login redirect in the primary tab must not add a goto step');

    const popup = new FakePage();
    context.emit('page', popup);
    popup.navigate('https://docs.deneme.com/help');
    popup.navigate('https://docs.deneme.com/help/article');

    assert.equal(actions.length, 1);
    assert.equal(actions[0].type, 'goto');
    assert.equal(actions[0].url, 'https://docs.deneme.com/help');
    assert.equal(actions[0].navigationMode, 'navigate');
  });
});
