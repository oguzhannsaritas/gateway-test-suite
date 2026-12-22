import { Router } from 'express';
import { asyncRoute, httpError } from '../http.js';

/** Sign-up, sign-in and session endpoints. `session` guards the private ones. */
export function authRoutes({ accounts, session, registrationOpen }) {
  const router = Router();

  router.post('/register', asyncRoute(async (request, response) => {
    if (!registrationOpen && !request.body?.inviteCode) {
      throw httpError('Yeni kayıtlar kapalı. Bir davet bağlantısıyla kayıt olabilirsin.', 403, 'REGISTRATION_CLOSED');
    }
    response.status(201).json(await accounts.register(request.body || {}));
  }));

  router.post('/login', asyncRoute(async (request, response) => {
    response.json(await accounts.login(request.body || {}, { clientKey: request.ip }));
  }));

  router.get('/invite/:code', asyncRoute(async (request, response) => {
    response.json(await accounts.previewInvite(request.params.code));
  }));

  router.get('/me', session, asyncRoute(async (request, response) => {
    response.json(await accounts.me(request.identity));
  }));

  router.post('/logout', session, asyncRoute(async (request, response) => {
    await accounts.logout(request.identity);
    response.json({ success: true });
  }));

  router.post('/workspace', session, asyncRoute(async (request, response) => {
    response.json(await accounts.switchWorkspace(request.identity, request.body?.workspaceId));
  }));

  return router;
}
