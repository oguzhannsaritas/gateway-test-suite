import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  REDACTED_VALUE,
  isSensitiveFieldName,
  isSensitiveRecorderField,
  redactRecordedAction,
  redactRecordedScenario,
  redactRecordedUrl,
  redactSensitiveData,
  redactSensitiveLogMessage,
  redactSensitiveLogText,
} from '../server/utils/redaction.js';

describe('recorder secret redaction', () => {
  it('recognizes password, token, credential, and payment-secret fields', () => {
    for (const field of [
      { type: 'password' },
      { autocomplete: 'current-password' },
      { name: 'api_token' },
      { id: 'client-secret' },
      { autocomplete: 'cc-csc' },
      { name: 'card-cvv' },
      { ariaLabel: 'Şifre' },
      { placeholder: 'Kart numarası' },
    ]) {
      assert.equal(isSensitiveRecorderField(field), true, JSON.stringify(field));
    }
    assert.equal(isSensitiveRecorderField({ type: 'email', name: 'email' }), false);
    assert.equal(isSensitiveFieldName('compass'), false, 'substring matches must not redact ordinary fields');
  });

  it('redacts recorder fill values using element metadata or selector hints', () => {
    assert.deepEqual(redactRecordedAction({
      type: 'fill',
      selector: '#field',
      value: 'super-secret',
      sensitive: true,
    }), {
      type: 'fill',
      selector: '#field',
      value: REDACTED_VALUE,
    });
    assert.equal(redactRecordedAction({
      testButton: 'Fill Button',
      selectedStep: 'input[name="api_token"]',
      value: 'token-value',
    }).value, REDACTED_VALUE);
    assert.equal(redactRecordedAction({
      testButton: 'Fill Button',
      selectedStep: '#email',
      value: 'person@example.test',
    }).value, 'person@example.test');
  });

  it('redacts both simple and mixed recorder scenarios without mutating the source', () => {
    const source = {
      name: 'recorded-login',
      steps: [{ testButton: 'Fill Button', selectedStep: '#password', value: 'do-not-store' }],
      flow: [{ kind: 'e2e', step: { testButton: 'Fill Button', selectedStep: '#card-cvv', value: '123' } }],
    };
    const result = redactRecordedScenario(source);
    assert.equal(result.steps[0].value, REDACTED_VALUE);
    assert.equal(result.flow[0].step.value, REDACTED_VALUE);
    assert.equal(source.steps[0].value, 'do-not-store');
    assert.equal(source.flow[0].step.value, '123');
  });

  it('removes URL credentials and redacts common secret query/hash values', () => {
    const result = new URL(redactRecordedUrl(
      'https://user:password@example.test/callback?code=public&access_token=secret#id_token=hidden',
    ));

    assert.equal(result.username, '');
    assert.equal(result.password, '');
    assert.equal(result.searchParams.get('code'), 'public');
    assert.equal(result.searchParams.get('access_token'), REDACTED_VALUE);
    assert.equal(result.hash, '');
  });

  it('deeply redacts secret JSON keys while preserving ordinary payload structure', () => {
    const payload = {
      email: 'person@example.test',
      profile: { displayName: 'Tester', accessToken: 'abc123' },
      cards: [{ card_number: '4111111111111111', brand: 'visa' }],
    };
    const result = redactSensitiveData(payload);

    assert.deepEqual(result, {
      email: 'person@example.test',
      profile: { displayName: 'Tester', accessToken: REDACTED_VALUE },
      cards: [{ card_number: REDACTED_VALUE, brand: 'visa' }],
    });
    assert.equal(payload.profile.accessToken, 'abc123', 'the captured body must not be mutated');
  });

  it('redacts JSON and form-urlencoded string bodies without changing their type', () => {
    const json = redactSensitiveData('{"email":"person@example.test","password":"hidden","nested":{"api_key":"key"}}');
    assert.equal(typeof json, 'string');
    assert.deepEqual(JSON.parse(json), {
      email: 'person@example.test',
      password: REDACTED_VALUE,
      nested: { api_key: REDACTED_VALUE },
    });

    const form = redactSensitiveData('email=person%40example.test&password=hidden&csrf_token=abc');
    const params = new URLSearchParams(form);
    assert.equal(params.get('email'), 'person@example.test');
    assert.equal(params.get('password'), REDACTED_VALUE);
    assert.equal(params.get('csrf_token'), REDACTED_VALUE);
  });

  it('redacts bearer/basic credentials embedded in otherwise plain text bodies', () => {
    assert.equal(redactSensitiveData('Authorization: Bearer abc.def.ghi'), 'Authorization: Bearer [REDACTED]');
    assert.equal(redactSensitiveData('Basic dXNlcjpwYXNz'), 'Basic [REDACTED]');
  });

  it('redacts sensitive fill values in local and Jenkins lifecycle logs', () => {
    assert.equal(
      redactSensitiveLogMessage('▶️ Adım 05 başladı: Fill Button | //*[@id="login-password"] | Oguzhan.18'),
      '▶️ Adım 05 başladı: Fill Button | //*[@id="login-password"] | [REDACTED]',
    );
    assert.equal(
      redactSensitiveLogMessage('✅ Adım 05 tamamlandı: Alanı doldur | Hedef: input[name="sifre"] | Değer: gizli | Hata: yok'),
      '✅ Adım 05 tamamlandı: Alanı doldur | Hedef: input[name="sifre"] | Değer: [REDACTED] | Hata: yok',
    );
  });

  it('redacts snake_case, camelCase, Turkish and header-style credentials in free text', () => {
    const cases = {
      'access_token=abc123': 'access_token=[REDACTED]',
      'client_secret=zzz': 'client_secret=[REDACTED]',
      'x_api_key=abc': 'x_api_key=[REDACTED]',
      '{"accessToken":"abc123"}': '{"accessToken":"[REDACTED]"}',
      'Şifre: hunter22': 'Şifre: [REDACTED]',
      'şifre=hunter22': 'şifre=[REDACTED]',
      'Cookie: sid=abc; theme=dark': 'Cookie: [REDACTED]',
      'Authorization: Token abc | next': 'Authorization: [REDACTED] | next',
      'Authorization: Bearer abc.def': 'Authorization: Bearer [REDACTED]',
    };
    for (const [input, expected] of Object.entries(cases)) assert.equal(redactSensitiveLogMessage(input), expected, input);
    // Words that merely contain a keyword stay readable.
    for (const input of ['pinned: true', 'shipping=express', 'saat 12:30:45 https://x.test/a?b=c']) assert.equal(redactSensitiveLogMessage(input), input);
    assert.equal(isSensitiveFieldName('ŞİFRE'), true);
    assert.equal(isSensitiveFieldName('jwt'), true);
    assert.equal(isSensitiveFieldName('side'), false);
  });

  it('redacts credentials across multiline console output', () => {
    const text = [
      'normal log',
      'password=secret-value',
      'Authorization: Bearer abc.def',
      '[browser] {"token":"browser-secret","ok":true}',
    ].join('\n');
    assert.equal(
      redactSensitiveLogText(text),
      ['normal log', 'password=[REDACTED]', 'Authorization: Bearer [REDACTED]', '[browser] {"token":"[REDACTED]","ok":true}'].join('\n'),
    );
  });
});
