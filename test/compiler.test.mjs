import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';

import { RESULT_MANIFEST, compileScenarioSource } from '../server/services/compiler.js';

const scenario = {
  name: 'checkout-flow',
  type: 'mixed',
  flow: [
    { id: 'open', kind: 'e2e', step: { testButton: 'Goto URL', selectedStep: 'https://shop.test/' } },
    { id: 'health', kind: 'system', check: { name: 'api', url: 'https://shop.test/health', expectStatus: 200 } },
  ],
};

describe('scenario compiler', () => {
  it('emits a syntactically valid spec that runs the shared engine', () => {
    const source = compileScenarioSource(scenario);
    assert.match(source, /import \{ executeScenario \} from '\.\.\/server\/services\/executor\.js';/u);
    assert.match(source, /test\("checkout-flow"/u);
    assert.ok(source.includes(RESULT_MANIFEST));
    const check = spawnSync(process.execPath, ['--input-type=module', '--check', '-'], { input: source, encoding: 'utf8' });
    assert.equal(check.status, 0, check.stderr);
  });

  it('interpolates scenario content only as JSON, so hostile text cannot inject code', () => {
    const hostile = 'x"); process.exit(1); //</script>`${1}';
    const source = compileScenarioSource({
      name: 'injection-proof',
      type: 'e2e',
      steps: [{ testButton: 'Fill Button', selectedStep: '//input', value: hostile }],
    });
    assert.ok(source.includes(JSON.stringify(hostile)));
    const check = spawnSync(process.execPath, ['--input-type=module', '--check', '-'], { input: source, encoding: 'utf8' });
    assert.equal(check.status, 0, check.stderr);
  });

  it('rejects scenarios that fail validation before producing any source', () => {
    assert.throws(() => compileScenarioSource({ name: '../escape', type: 'e2e', steps: [] }), /Scenario name/u);
    assert.throws(() => compileScenarioSource({ name: 'ok', type: 'mixed', flow: [] }), /flow must contain/u);
  });
});
