import { canManage, canWrite } from './services/accounts.js';

/** Forward rejected promises from async handlers to the Express error handler. */
export const asyncRoute = (handler) => (request, response, next) => {
  Promise.resolve(handler(request, response, next)).catch(next);
};

export function httpError(message, statusCode, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (code) error.code = code;
  return error;
}

export function bearerToken(request) {
  return String(request.get('authorization') || '').match(/^Bearer\s+(.+)$/iu)?.[1] || null;
}

const LOOPBACK = /^(?:localhost|127(?:\.\d{1,3}){3}|::1|::ffff:127(?:\.\d{1,3}){3})$/iu;
const hostname = (host) => String(host || '').trim().replace(/:\d+$/u, '').replace(/^\[|\]$/gu, '');

/**
 * True unless the caller sits at this machine. Every hop has to be local, so a
 * tunnel or proxy (ngrok, nginx) counts as remote even though it connects from here.
 */
export function isRemoteRequest(request) {
  const list = (name) => String(request.get(name) || '').split(',').map((entry) => entry.trim()).filter(Boolean);
  return ![
    request.socket.remoteAddress,
    hostname(request.headers.host),
    ...list('x-forwarded-for'),
    ...list('x-forwarded-host').map(hostname),
  ].every((address) => LOOPBACK.test(address || ''));
}

/**
 * False on a server nobody sits at: a Linux machine without a display. No browser
 * window can open there, whatever a proxy in front leaves out about the caller.
 */
export const machineHasScreen = (env = process.env, platform = process.platform) =>
  platform !== 'linux' || Boolean(env.DISPLAY || env.WAYLAND_DISPLAY);

/** Resolve the session and attach the caller's identity and workspace stores. */
export function requireSession({ accounts, workspaces }) {
  return asyncRoute(async (request, response, next) => {
    const identity = await accounts.authenticate(bearerToken(request));
    if (!identity) {
      response.set('WWW-Authenticate', 'Bearer realm="Gateway-TestSuite"');
      throw httpError('Oturum açman gerekiyor.', 401, 'UNAUTHENTICATED');
    }
    request.identity = identity;
    if (!identity.systemAdmin) request.workspace = workspaces.forIdentity(identity);
    next();
  });
}

export function requireSystemAdmin(request, _response, next) {
  if (request.identity.systemAdmin) return next();
  return next(httpError('Sistem yöneticisi yetkisi gerekiyor.', 403, 'SYSTEM_ADMIN_REQUIRED'));
}

export function scopeSystemAdmin({ accounts, workspaces }) {
  return asyncRoute(async (request, response, next) => {
    const workspaceId = request.get('x-admin-workspace');
    if (!request.identity.systemAdmin) {
      if (workspaceId) throw httpError('Sistem yöneticisi yetkisi gerekiyor.', 403, 'SYSTEM_ADMIN_REQUIRED');
      return next();
    }
    if (!workspaceId) throw httpError('İşlem için bir çalışma alanı seç.', 400, 'ADMIN_WORKSPACE_REQUIRED');
    await accounts.adminWorkspace(workspaceId);
    response.set('Cache-Control', 'no-store');
    request.identity = { ...request.identity, workspaceId, role: 'admin' };
    request.workspace = workspaces.forIdentity(request.identity);
    next();
  });
}

export function requireWrite(request, _response, next) {
  if (canWrite(request.identity.role)) return next();
  return next(httpError('Bu çalışma alanında yalnızca görüntüleme yetkin var.', 403, 'READ_ONLY'));
}

export function requireManage(request, _response, next) {
  if (canManage(request.identity.role)) return next();
  return next(httpError('Bu işlem için yönetici yetkisi gerekiyor.', 403, 'FORBIDDEN'));
}
