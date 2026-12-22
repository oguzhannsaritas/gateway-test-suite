import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  artifactValue,
  buildEvidenceItems,
  buildLogRows,
  formatObservationData,
  mergeRunSteps,
} from '../src/lib/run-presentation.js';

describe('run presentation', () => {
  it('keeps an edited saved plan order while merging backend results by stable step id', () => {
    const plan = [
      { id: 'fill-email', testButton: 'Fill Button', selectedStep: '#email', planKind: 'e2e' },
      { id: 'open-login', testButton: 'Goto URL', selectedStep: '/login', planKind: 'e2e' },
    ];
    const backend = [
      { stepId: 'open-login', status: 'passed', durationMs: 40, screenshot: 'screenshots/open.png' },
      { stepId: 'fill-email', status: 'passed', durationMs: 25, screenshot: 'screenshots/fill.png' },
    ];

    const merged = mergeRunSteps(plan, backend, 'passed');

    assert.deepEqual(merged.map((step) => step.id), ['fill-email', 'open-login']);
    assert.deepEqual(merged.map((step) => step.screenshot), ['screenshots/fill.png', 'screenshots/open.png']);
    assert.equal(merged[0].planKind, 'e2e');
    assert.equal(merged[0].stepId, 'fill-email');
  });

  it('retains unexecuted saved steps as pending after the first failure', () => {
    const plan = [
      { id: 'one', testButton: 'Goto URL' },
      { id: 'two', testButton: 'Click Button' },
      { id: 'three', testButton: 'Assert Text' },
    ];
    const backend = [{ stepId: 'one', status: 'failed', error: 'navigation failed' }];

    const merged = mergeRunSteps(plan, backend, 'failed');

    assert.deepEqual(merged.map((step) => step.status), ['failed', 'pending', 'pending']);
    assert.deepEqual(merged.map((step) => step.id), ['one', 'two', 'three']);
  });

  it('expands speed samples in place so later screenshots keep authored order', () => {
    const plan = [
      { id: 'open', testButton: 'Goto URL', planKind: 'e2e' },
      { id: 'speed-check', testButton: 'Speed Measurement', planKind: 'speed' },
      { id: 'assert', testButton: 'Assert Text', planKind: 'e2e' },
    ];
    const backend = [
      { stepId: 'open', status: 'passed', screenshot: 'shots/open.png' },
      { stepId: 'speed-check-run-1', testButton: 'Speed Run', status: 'passed', screenshot: 'shots/speed-1.png' },
      { stepId: 'speed-check-run-2', testButton: 'Speed Run', status: 'passed', screenshot: 'shots/speed-2.png' },
      { stepId: 'assert', status: 'passed', screenshot: 'shots/assert.png' },
    ];

    const merged = mergeRunSteps(plan, backend, 'passed');

    assert.deepEqual(merged.map((step) => step.stepId), ['open', 'speed-check-run-1', 'speed-check-run-2', 'assert']);
    assert.deepEqual(buildEvidenceItems(merged).map((item) => artifactValue(item.item)), [
      'shots/open.png',
      'shots/speed-1.png',
      'shots/speed-2.png',
      'shots/assert.png',
    ]);
  });

  it('orders step screenshots by the saved plan before extra artifacts and videos', () => {
    const steps = [
      { id: 'second', testButton: 'Click Button', status: 'passed', screenshot: 'shots/step-2.png' },
      { id: 'first', testButton: 'Goto URL', status: 'passed', screenshot: { path: 'shots/step-1.png', name: 'step-1.png' } },
    ];
    const items = buildEvidenceItems(
      steps,
      ['shots/step-1.png', 'shots/step-9-extra.png', 'shots/step-2.png'],
      ['videos/run.webm'],
    );

    assert.deepEqual(items.map((item) => artifactValue(item.item)), [
      'shots/step-2.png',
      'shots/step-1.png',
      'shots/step-9-extra.png',
      'videos/run.webm',
    ]);
    assert.deepEqual(items.map((item) => item.sequenceLabel), ['01', '02', 'E01', 'V01']);
  });

  it('preserves source log order and binds rows to saved-plan steps', () => {
    const steps = [
      { id: 'open', testButton: 'Goto URL' },
      { id: 'assert', testButton: 'Assert Text' },
    ];
    const rows = buildLogRows([
      { timestamp: '2026-07-13T10:00:00.000Z', level: 'info', message: 'run started' },
      { timestamp: '2026-07-13T10:00:01.000Z', level: 'success', stepId: 'assert', message: 'assertion passed' },
      { timestamp: '2026-07-13T10:00:02.000Z', level: 'error', message: 'Adım 01 başarısız' },
    ], steps);

    assert.deepEqual(rows.map((row) => row.sequence), [1, 2, 3]);
    assert.deepEqual(rows.map((row) => row.stepNumber), [null, 2, 1]);
    assert.equal(rows[1].stepLabel, 'Metni doğrula');
  });

  it('turns plain console output into filterable rows without changing line order', () => {
    const rows = buildLogRows('runner ready\nERROR timeout\n✅ complete');
    assert.deepEqual(rows.map((row) => row.level), ['info', 'error', 'success']);
    assert.deepEqual(rows.map((row) => row.message), ['runner ready', 'ERROR timeout', '✅ complete']);
  });

  it('keeps API observation details and formats JSON or text bodies readably', () => {
    const details = {
      kind: 'api-observation',
      capture: 'response',
      method: 'POST',
      url: 'https://api.example.test/login',
      data: { token: 'session-42', user: { id: 7 } },
    };
    const [row] = buildLogRows([{ level: 'success', message: 'observed', details }]);

    assert.equal(row.details, details);
    assert.equal(formatObservationData(details.data), '{\n  "token": "session-42",\n  "user": {\n    "id": 7\n  }\n}');
    assert.equal(formatObservationData('{"ok":true}'), '{\n  "ok": true\n}');
    assert.equal(formatObservationData('plain response'), 'plain response');
    assert.equal(formatObservationData(undefined), 'Bu kayıtta veri gövdesi yok.');
  });
});
