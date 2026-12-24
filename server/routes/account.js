import { Router } from 'express';
import { asyncRoute, httpError, requireManage } from '../http.js';
import { normalizeRepository } from '../services/github.js';

const AUTO_NOTIFY = new Set(['off', 'failed', 'all']);

/** Profile, team and third-party connection endpoints of the signed-in user. */
export function accountRoutes({ accounts, slack, github, secretBox, jenkinsService, recorders }) {
  const router = Router();

  router.patch('/profile', asyncRoute(async (request, response) => {
    response.json(await accounts.updateProfile(request.identity, request.body || {}));
  }));

  router.post('/password', asyncRoute(async (request, response) => {
    response.json(await accounts.changePassword(request.identity, request.body || {}));
  }));

  router.delete('/', asyncRoute(async (request, response) => {
    await Promise.resolve(recorders?.forUser(request.identity.userId).stop?.()).catch(() => {});
    response.json(await accounts.deleteAccount(request.identity, request.body || {}));
  }));

  router.get('/members', asyncRoute(async (request, response) => {
    response.json(await accounts.listMembers(request.identity));
  }));

  router.patch('/members/:userId', requireManage, asyncRoute(async (request, response) => {
    response.json(await accounts.updateMemberRole(request.identity, request.params.userId, request.body?.role));
  }));

  router.delete('/members/:userId', requireManage, asyncRoute(async (request, response) => {
    response.json(await accounts.removeMember(request.identity, request.params.userId));
  }));

  router.get('/invites', requireManage, asyncRoute(async (request, response) => {
    response.json(await accounts.listInvites(request.identity));
  }));

  router.post('/invites', requireManage, asyncRoute(async (request, response) => {
    response.status(201).json(await accounts.createInvite(request.identity, request.body || {}));
  }));

  router.delete('/invites/:id', requireManage, asyncRoute(async (request, response) => {
    response.json(await accounts.revokeInvite(request.identity, request.params.id));
  }));

  router.get('/invitations', asyncRoute(async (request, response) => {
    response.json(await accounts.listInvitations(request.identity));
  }));

  router.post('/invitations/accept', asyncRoute(async (request, response) => {
    response.json(await accounts.acceptInvite(request.identity, request.body || {}));
  }));

  router.post('/invitations/:id/decline', asyncRoute(async (request, response) => {
    response.json(await accounts.declineInvite(request.identity, request.params.id));
  }));

  async function connections(userId) {
    const all = await accounts.getConnections(userId);
    const slackConnection = all.slack;
    return {
      slack: slackConnection ? {
        connected: true,
        channelId: slackConnection.channelId,
        channelName: slackConnection.channelName || null,
        teamName: slackConnection.teamName || null,
        botName: slackConnection.botName || null,
        autoNotify: slackConnection.autoNotify || 'off',
        connectedAt: slackConnection.connectedAt,
      } : { connected: false },
      github: all.github ? {
        connected: true,
        repository: all.github.repository,
        defaultBranch: all.github.defaultBranch || null,
        login: all.github.login || null,
        connectedAt: all.github.connectedAt,
      } : { connected: false },
      jenkins: { configured: Boolean(jenkinsService.configured) },
    };
  }

  router.get('/connections', asyncRoute(async (request, response) => {
    response.json(await connections(request.identity.userId));
  }));

  router.put('/connections/slack', asyncRoute(async (request, response) => {
    const { userId } = request.identity;
    const current = (await accounts.getConnections(userId)).slack;
    // An omitted token keeps the stored one, so settings can change without re-entering it.
    const token = String(request.body?.botToken || '').trim() || (current ? secretBox.open(current.token) : '');
    const channelId = String(request.body?.channelId || current?.channelId || '').trim();
    const autoNotify = AUTO_NOTIFY.has(request.body?.autoNotify) ? request.body.autoNotify : current?.autoNotify || 'off';
    const verified = await slack.verify({ token, channelId });
    await accounts.setConnection(userId, 'slack', {
      token: secretBox.seal(token),
      channelId,
      autoNotify,
      ...verified,
      connectedAt: current?.connectedAt || new Date().toISOString(),
    });
    response.json(await connections(userId));
  }));

  router.post('/connections/slack/test', asyncRoute(async (request, response) => {
    const connection = (await accounts.getConnections(request.identity.userId)).slack;
    const token = connection ? secretBox.open(connection.token) : null;
    if (!token) return response.status(409).json({ error: 'Slack bağlantısı kurulmamış.', message: 'Slack bağlantısı kurulmamış.' });
    return response.json(await slack.sendTestMessage({
      token,
      channelId: connection.channelId,
      sender: request.identity.user.displayName,
    }));
  }));

  router.put('/connections/github', asyncRoute(async (request, response) => {
    const { userId } = request.identity;
    const current = (await accounts.getConnections(userId)).github;
    const token = String(request.body?.token || '').trim() || (current ? secretBox.open(current.token) : '');
    const repository = normalizeRepository(request.body?.repository || current?.repository);
    const verified = { ...(await github.verify({ token, repository })), repository };
    await accounts.setConnection(userId, 'github', {
      token: secretBox.seal(token),
      ...verified,
      connectedAt: current?.connectedAt || new Date().toISOString(),
    });
    response.json(await connections(userId));
  }));

  router.get('/connections/github/branches', asyncRoute(async (request, response) => {
    const connection = (await accounts.getConnections(request.identity.userId)).github;
    const token = connection ? secretBox.open(connection.token) : null;
    if (!token) return response.status(409).json({ error: 'GitHub bağlantısı kurulmamış.', message: 'GitHub bağlantısı kurulmamış.', code: 'GITHUB_NOT_CONNECTED' });
    return response.json({ repository: connection.repository, branches: await github.listBranches({ token, repository: connection.repository }) });
  }));

  router.get('/connections/github/workflows', asyncRoute(async (request, response) => {
    const connection = (await accounts.getConnections(request.identity.userId)).github;
    const token = connection ? secretBox.open(connection.token) : null;
    if (!token) throw httpError('GitHub bağlantısı kurulmamış.', 409, 'GITHUB_NOT_CONNECTED');
    return response.json({ repository: connection.repository, workflows: await github.listWorkflows({ token, repository: connection.repository }) });
  }));

  router.delete('/connections/github', asyncRoute(async (request, response) => {
    await accounts.setConnection(request.identity.userId, 'github', null);
    response.json(await connections(request.identity.userId));
  }));

  router.delete('/connections/slack', asyncRoute(async (request, response) => {
    await accounts.setConnection(request.identity.userId, 'slack', null);
    response.json(await connections(request.identity.userId));
  }));

  return router;
}
