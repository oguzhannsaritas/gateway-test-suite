import { expect as playwrightExpect } from '@playwright/test';
import { ACTION_TYPES, normalizeStep } from './normalize.js';
import { validateStep } from './validation.js';

/** A fallback locator is a second guess; it should not double the wait on a real failure. */
const FALLBACK_TIMEOUT_MS = 5_000;

function parseRoleCandidate(candidate) {
  let role = String(candidate?.role || '').trim().toLowerCase();
  let name = String(candidate?.name || '').trim();
  if (role && name) return { role, name };

  const match = /^role=([a-z][a-z0-9-]*)\[name=(.+)\]$/iu.exec(String(candidate?.selector || '').trim());
  if (!match) return null;
  role = match[1].toLowerCase();
  try {
    const parsedName = JSON.parse(match[2]);
    name = typeof parsedName === 'string' ? parsedName : '';
  } catch {
    name = match[2].replace(/^["']|["']$/gu, '');
  }
  return name ? { role, name } : null;
}

function locatorForCandidate(page, candidate) {
  const roleCandidate = candidate?.strategy === 'role-name' || String(candidate?.selector || '').startsWith('role=')
    ? parseRoleCandidate(candidate)
    : null;
  if (roleCandidate && typeof page.getByRole === 'function') {
    return page.getByRole(roleCandidate.role, {
      name: roleCandidate.name,
      exact: candidate.exact !== false,
    }).first();
  }
  const selector = candidate.strategy === 'xpath' && !String(candidate.selector).startsWith('xpath=')
    ? `xpath=${candidate.selector}`
    : candidate.selector;
  return page.locator(
    selector,
    candidate.hasText ? { hasText: candidate.hasText } : undefined,
  ).first();
}

function selectOptionValue(step) {
  const optionValues = Array.isArray(step.optionValues) ? step.optionValues : [];
  if (step.multiple) return optionValues;
  return optionValues[0] ?? step.value;
}

async function applyLocatorOperation(locator, step, operation, timeout) {
  switch (operation) {
    case 'click':
      await locator.click({ timeout });
      break;
    case 'fill':
      await locator.fill(step.value, { timeout });
      break;
    case 'check':
      await locator.check({ timeout });
      break;
    case 'uncheck':
      await locator.uncheck({ timeout });
      break;
    case 'selectOption':
      await locator.selectOption(selectOptionValue(step), { timeout });
      break;
    case 'press':
      await locator.press(step.value, { timeout });
      break;
    default:
      throw new Error(`Unsupported locator operation: ${operation}`);
  }
}

async function applyLocatorCandidates(page, step, operation) {
  const candidates = Array.isArray(step.locatorCandidates) ? step.locatorCandidates : [];
  let lastError;
  for (const [index, candidate] of candidates.entries()) {
    try {
      const locator = locatorForCandidate(page, candidate);
      const timeout = index === 0 ? 10_000 : index === 1 ? 5_000 : 2_500;
      await applyLocatorOperation(locator, step, operation, timeout);
      return true;
    } catch (error) {
      lastError = error;
    }
  }
  if (candidates.length && lastError) throw lastError;
  return false;
}

/** Apply a canonical Panel Step to a Playwright Page. */
export async function applyStep(page, input, { expect: expectFn = playwrightExpect, validate = true } = {}) {
  const step = validate ? validateStep(input) : normalizeStep(input);

  switch (step.testButton) {
    case ACTION_TYPES.GOTO:
      if (step.navigationMode === 'wait') {
        await page.waitForURL(step.selectedStep, { timeout: 30_000, waitUntil: 'domcontentloaded' });
        await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
      } else {
        await page.goto(step.selectedStep);
      }
      break;
    case ACTION_TYPES.CLICK:
      try {
        const applied = await applyLocatorCandidates(page, step, 'click');
        if (!applied) await page.locator(step.selectedStep).first().click();
      } catch (error) {
        if (step.locatorCandidates?.length) throw error;
        await page.getByText(step.selectedStep).first().click({ timeout: FALLBACK_TIMEOUT_MS });
      }
      break;
    case ACTION_TYPES.FILL:
      try {
        const applied = await applyLocatorCandidates(page, step, 'fill');
        if (!applied) await page.fill(step.selectedStep, step.value);
      } catch (error) {
        if (step.locatorCandidates?.length) throw error;
        await page.getByPlaceholder(step.selectedStep).fill(step.value, { timeout: FALLBACK_TIMEOUT_MS });
      }
      break;
    case ACTION_TYPES.CHECK: {
      const applied = await applyLocatorCandidates(page, step, 'check');
      if (!applied) await page.locator(step.selectedStep).first().check();
      break;
    }
    case ACTION_TYPES.UNCHECK: {
      const applied = await applyLocatorCandidates(page, step, 'uncheck');
      if (!applied) await page.locator(step.selectedStep).first().uncheck();
      break;
    }
    case ACTION_TYPES.SELECT_OPTION: {
      const applied = await applyLocatorCandidates(page, step, 'selectOption');
      if (!applied) {
        await page.locator(step.selectedStep).first().selectOption(selectOptionValue(step));
      }
      break;
    }
    case ACTION_TYPES.TEXT:
      await page.getByText(step.selectedStep, { exact: false }).first().click();
      break;
    case ACTION_TYPES.WAIT_TIMEOUT:
      await page.waitForTimeout(Number(step.value ?? 3_000));
      break;
    case ACTION_TYPES.WAIT_LOAD:
      if ((step.value ?? 'load') === 'networkidle') await page.waitForTimeout(250);
      await page.waitForLoadState(step.value ?? 'load');
      break;
    case ACTION_TYPES.SCROLL: {
      const direction = String(step.selectedStep || step.value || 'down').toLocaleLowerCase('tr-TR');
      const delta = /^(up|yukarı|yukari)$/u.test(direction) ? -600 : 600;
      await page.mouse.wheel(0, delta);
      break;
    }
    case ACTION_TYPES.PRESS: {
      // Without a target the key goes to whatever the previous step focused.
      const applied = await applyLocatorCandidates(page, step, 'press');
      if (!applied) {
        if (step.selectedStep) await page.locator(step.selectedStep).first().press(step.value);
        else await page.keyboard.press(step.value);
      }
      break;
    }
    case ACTION_TYPES.ASSERT_VISIBLE:
      await expectFn(page.locator(step.selectedStep).first()).toBeVisible();
      break;
    case ACTION_TYPES.ASSERT_TEXT:
      await expectFn(page.locator(step.selectedStep).first()).toContainText(step.value);
      break;
    default:
      throw new Error(`Unsupported action: ${step.testButton}`);
  }

  return step;
}

export { normalizeStep, normalizeTestButton } from './normalize.js';

export default applyStep;
