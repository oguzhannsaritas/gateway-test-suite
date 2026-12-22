/**
 * Record one navigation for every page opened after the primary recorder tab.
 * Navigations inside an existing tab are intentionally ignored: clicks/fills
 * already describe that user flow and replaying its resulting redirect as a
 * second `goto` would duplicate the browser's own navigation.
 */
export function trackNewRecorderPages({ context, primaryPage, recordAction }) {
  const recordedPages = new WeakSet();

  const recordFirstUrl = (page, frame) => {
    if (page === primaryPage || recordedPages.has(page)) return;
    if (frame && frame !== page.mainFrame()) return;
    const url = page.url();
    if (!/^https?:/u.test(url)) return;
    recordedPages.add(page);
    recordAction({ type: 'goto', url, navigationMode: 'navigate', timestamp: performance.now() });
  };

  const observe = (page) => {
    if (page === primaryPage) return;
    page.on('framenavigated', (frame) => recordFirstUrl(page, frame));
    recordFirstUrl(page);
  };

  context.on('page', observe);
  return () => context.off?.('page', observe);
}

export default trackNewRecorderPages;
