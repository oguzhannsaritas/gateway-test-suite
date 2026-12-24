/**
 * The path part of PANEL_URL, the address people open the panel at: '' at the
 * root of a site, '/test-suite' below another one.
 */
export function panelPath(value) {
  const address = String(value || '').trim();
  if (!address) return '';
  let url;
  try { url = new URL(address); } catch { /* reported below */ }
  const pathname = url?.pathname.replace(/\/+$/u, '');
  if (!url || !/^https?:$/u.test(url.protocol) || !/^(?:\/[\w.~-]+)*$/u.test(pathname)) {
    throw new Error(`PANEL_URL geçersiz: ${address}. Tam adresi yaz, örneğin https://sirket.com/test-suite`);
  }
  return pathname;
}
