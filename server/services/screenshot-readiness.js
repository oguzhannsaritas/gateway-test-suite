/** Wait for SPA data requests, visible loading placeholders and DOM changes. */
export function createScreenshotReadiness(page) {
  if (typeof page?.evaluate !== 'function' || typeof page?.on !== 'function') return null;
  const pending = new Set();
  let lastNetworkChange = performance.now();
  const start = (request) => {
    if (!['document', 'xhr', 'fetch'].includes(request.resourceType())) return;
    pending.add(request);
    lastNetworkChange = performance.now();
  };
  const finish = (request) => {
    if (pending.delete(request)) lastNetworkChange = performance.now();
  };
  page.on('request', start);
  page.on('requestfinished', finish);
  page.on('requestfailed', finish);

  return {
    async wait({ timeoutMs = 15_000, quietMs = 500 } = {}) {
      const deadline = performance.now() + timeoutMs;
      let lastState = null;
      // A new quiet interval after every action also catches delayed SPA updates.
      const started = performance.now();
      while (performance.now() < deadline) {
        if (page.isClosed()) return { ready: false, reason: 'page closed' };
        try {
          lastState = await page.evaluate(() => {
            const key = '__e2eScreenshotReadiness';
            if (!document[key]) {
              const state = { changedAt: performance.now() };
              state.observer = new MutationObserver(() => { state.changedAt = performance.now(); });
              state.observer.observe(document, {
                subtree: true, childList: true, characterData: true,
                attributes: true, attributeFilter: ['aria-busy', 'data-loading', 'hidden'],
              });
              document[key] = state;
            }
            const selector = [
              '[aria-busy="true"]', '[role="progressbar"]', '[data-loading="true"]',
              '[data-state="loading"]', '[data-ui*="skeleton" i]', '[data-testid*="skeleton" i]',
              '[class*="skeleton" i]', '[class*="spinner" i]',
            ].join(',');
            const busy = [...document.querySelectorAll(selector)].some((element) => {
              const rect = element.getBoundingClientRect();
              const style = getComputedStyle(element);
              return rect.width > 0 && rect.height > 0 && style.display !== 'none'
                && style.visibility !== 'hidden' && style.opacity !== '0'
                && element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
            });
            return {
              loaded: document.readyState !== 'loading', busy,
              quietFor: performance.now() - document[key].changedAt,
            };
          });
          const now = performance.now();
          if (lastState.loaded && !lastState.busy && lastState.quietFor >= quietMs
            && !pending.size && now - lastNetworkChange >= quietMs && now - started >= quietMs) {
            return { ready: true };
          }
        } catch {
          // A click may replace the document while it is being inspected.
          lastState = null;
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return { ready: false, reason: `${pending.size} pending requests; visible loading=${lastState?.busy ?? 'unknown'}` };
    },
    dispose() {
      page.off('request', start);
      page.off('requestfinished', finish);
      page.off('requestfailed', finish);
    },
  };
}
