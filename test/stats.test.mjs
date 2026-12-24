import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildTrend,
  lastTests,
  mostRunTests,
  todayStats,
} from '../server/services/stats.js';

const history = [
  {
    runId: 'r1',
    scenario: 'login',
    status: 'passed',
    startedAt: '2026-07-10T08:00:00.000Z',
    finishedAt: '2026-07-10T08:01:00.000Z',
  },
  {
    runId: 'r2',
    scenario: 'checkout',
    status: 'failed',
    startedAt: '2026-07-10T09:00:00.000Z',
    finishedAt: '2026-07-10T09:01:00.000Z',
  },
  {
    runId: 'r3',
    scenario: 'login',
    status: 'running',
    startedAt: '2026-07-10T10:00:00.000Z',
    finishedAt: null,
  },
  {
    runId: 'r4',
    scenario: 'login',
    status: 'failed',
    startedAt: '2026-07-09T10:00:00.000Z',
    finishedAt: '2026-07-09T10:01:00.000Z',
  },
];

describe('dashboard statistics', () => {
  it('computes UTC-today totals and success rate', () => {
    assert.deepEqual(
      todayStats(history, new Date('2026-07-10T23:59:59.000Z'), { timeZone: 'UTC' }),
      {
        date: '2026-07-10',
        total: 3,
        passed: 1,
        failed: 1,
        running: 1,
        errored: 0,
        successRate: 33.33,
      },
    );
  });

  it('counts days in the team time zone (Istanbul) by default', () => {
    const lateNight = [{ runId: 'n', scenario: 'night', status: 'passed', startedAt: '2026-07-10T22:30:00.000Z', finishedAt: '2026-07-10T22:31:00.000Z' }];
    // 22:30 UTC is 01:30 on 11 July in Istanbul.
    const stats = todayStats(lateNight, new Date('2026-07-10T23:00:00.000Z'), { timeZone: 'Europe/Istanbul' });
    assert.equal(stats.date, '2026-07-11');
    assert.equal(stats.total, 1);
    const trend = buildTrend(lateNight, { days: 2, now: new Date('2026-07-10T23:00:00.000Z'), timeZone: 'Europe/Istanbul' });
    assert.deepEqual(trend.map(({ date, total }) => [date, total]), [['2026-07-10', 0], ['2026-07-11', 1]]);
  });

  it('reports a numeric zero success rate when there are no runs today', () => {
    const stats = todayStats([], new Date('2026-07-10T12:00:00.000Z'));
    assert.equal(stats.total, 0);
    assert.equal(stats.successRate, 0);
    assert.equal(Number.isFinite(stats.successRate), true);
  });

  it('builds a complete trend including zero-run dates', () => {
    const trend = buildTrend(history, {
        days: 3,
        now: new Date('2026-07-10T12:00:00.000Z'),
        timeZone: 'UTC',
      });
    assert.deepEqual(
      trend.map(({ date, passed, failed, total }) => ({
        date,
        passed,
        failed,
        total,
      })),
      [
        { date: '2026-07-08', passed: 0, failed: 0, total: 0 },
        { date: '2026-07-09', passed: 0, failed: 1, total: 1 },
        { date: '2026-07-10', passed: 1, failed: 1, total: 3 },
      ],
    );
  });

  it('returns the newest runs without mutating history', () => {
    const original = structuredClone(history);
    assert.deepEqual(lastTests(history, 2).map((run) => run.runId), ['r3', 'r2']);
    assert.deepEqual(history, original);
  });

  it('groups most-run scenarios with deterministic tie breaking', () => {
    assert.deepEqual(mostRunTests(history).map(({
      scenario,
      runs,
      passed,
      failed,
      lastRunAt,
    }) => ({ scenario, runs, passed, failed, lastRunAt })), [
      {
        scenario: 'login',
        runs: 3,
        passed: 1,
        failed: 1,
        lastRunAt: '2026-07-10T10:00:00.000Z',
      },
      {
        scenario: 'checkout',
        runs: 1,
        passed: 0,
        failed: 1,
        lastRunAt: '2026-07-10T09:00:00.000Z',
      },
    ]);
  });
});
