import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isSensitiveFillStep } from '../src/lib/sensitive-fields.js';

describe('sensitive fill presentation', () => {
  it('masks password-like fill controls without classifying ordinary fields', () => {
    assert.equal(isSensitiveFillStep({ testButton: 'Fill Button', selectedStep: '//*[@id="login-password"]' }), true);
    assert.equal(isSensitiveFillStep({ testButton: 'Fill Button', selectedStep: 'input[name="Şifre"]' }), true);
    assert.equal(isSensitiveFillStep({ testButton: 'Fill Button', selectedStep: '//*[@id="email"]' }), false);
    assert.equal(isSensitiveFillStep({ testButton: 'Click Button', selectedStep: '//*[@id="password"]' }), false);
  });
});
