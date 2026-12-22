// @ts-check
import { defineConfig } from '@playwright/test';

/**
 * Jenkins runs the compiled scenarios in `e2e/` with this configuration. The
 * scenario spec drives Gateway-TestSuite's own run engine, which launches the
 * browser and records screenshots and video itself, so Playwright's fixtures,
 * retries and recorders stay off.
 */
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  retries: 0,
  timeout: 0,
  reporter: 'line',
});
