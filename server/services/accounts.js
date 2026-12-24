import { randomUUID } from 'node:crypto';
import { createToken, digestToken, hashPassword, verifyPassword } from './security.js';
import { ValidationError } from '../utils/validation.js';

export const ROLES = Object.freeze({ OWNER: 'owner', ADMIN: 'admin', VISITOR: 'visitor' });
const INVITABLE_ROLES = new Set([ROLES.ADMIN, ROLES.VISITOR]);
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1_000;
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1_000;
const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/u;
const SYSTEM_ADMIN_ID = 'system-admin';
const SYSTEM_ADMIN = Object.freeze({ id: SYSTEM_ADMIN_ID, username: 'admingateway', displayName: 'AdminGateway' });
// Nobody may take a name that reads like the system account, e.g. "Admin Gateway" or "ADMİN.GATEWAY".
const readsAsSystemAdmin = (name) => String(name ?? '').toLowerCase().normalize('NFKD')
  .replace(/ı/gu, 'i').replace(/[^a-z0-9]/gu, '') === SYSTEM_ADMIN.username;

function httpError(message, statusCode, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (code) error.code = code;
  return error;
}

export function normalizeUsername(input) {
  const username = String(input ?? '').trim().toLowerCase();
  if (!USERNAME.test(username)) {
    throw new ValidationError('Kullanıcı adı 3-32 karakter olmalı; harf, rakam, nokta, alt çizgi ve tire içerebilir, boşluk içeremez.');
  }
  return username;
}

function validatePassword(input) {
  const password = String(input ?? '');
  if (password.length < 8) throw new ValidationError('Şifre en az 8 karakter olmalı.');
  if (password.length > 200) throw new ValidationError('Şifre en fazla 200 karakter olabilir.');
  return password;
}

function cleanDisplayName(input, fallback) {
  const value = String(input ?? '').replace(/\s+/gu, ' ').trim().slice(0, 60);
  // The system account signs invites and Slack posts with its display name.
  if (readsAsSystemAdmin(value)) throw httpError('Bu görünen ad ayrılmıştır.', 409, 'DISPLAY_NAME_RESERVED');
  return value || fallback;
}

export const canWrite = (role) => role === ROLES.OWNER || role === ROLES.ADMIN;
export const canManage = canWrite;

function publicUser(user) {
  return { id: user.id, username: user.username, displayName: user.displayName, createdAt: user.createdAt };
}

/**
 * Accounts, sessions, workspace memberships and invitations.
 *
 * Every user owns exactly one workspace (its id is the owner's user id) and can
 * additionally be a member of workspaces they were invited to. A session always
 * points at one active workspace; all tenant data is resolved through it.
 */
export function createAccountService({ collections, now = () => new Date(), onFirstUser, purgeWorkspace, purgeUser, systemAdminPasswordHash = '' } = {}) {
  const users = collections('Users');
  const sessions = collections('Sessions');
  const members = collections('Members');
  const invites = collections('Invites');
  users.ensureIndex({ username: 1 }, { unique: true });
  users.ensureIndex({ id: 1 }, { unique: true });
  sessions.ensureIndex({ tokenHash: 1 }, { unique: true });
  members.ensureIndex({ workspaceId: 1, userId: 1 }, { unique: true });
  invites.ensureIndex({ code: 1 }, { unique: true });

  const failedLogins = new Map();
  const iso = () => now().toISOString();
  if (systemAdminPasswordHash && !/^scrypt\$[\w-]{22}\$[\w-]{86}$/u.test(systemAdminPasswordHash)) {
    throw new Error('SYSTEM_ADMIN_PASSWORD_HASH geçerli bir scrypt özeti olmalı.');
  }
  const adminCredentialVersion = systemAdminPasswordHash ? digestToken(systemAdminPasswordHash) : null;

  function adminSession() {
    return { user: SYSTEM_ADMIN, workspace: null, workspaces: [], permissions: { systemAdmin: true, canWrite: false, canManage: false } };
  }

  async function workspaceSummary(workspaceId, role) {
    // Ownership can be handed over, so the owner is whoever holds the owner role.
    const ownership = await members.findOne({ workspaceId, role: ROLES.OWNER });
    const owner = await users.findOne({ id: ownership?.userId || workspaceId });
    return {
      id: workspaceId,
      name: owner ? `${owner.displayName} çalışma alanı` : 'Çalışma alanı',
      ownerUsername: owner?.username || null,
      role,
    };
  }

  async function membershipsOf(userId) {
    const rows = await members.find({ userId });
    const summaries = await Promise.all(rows.map((row) => workspaceSummary(row.workspaceId, row.role)));
    return summaries.sort((a, b) => Number(b.id === userId) - Number(a.id === userId) || a.name.localeCompare(b.name, 'tr'));
  }

  async function issueSession(user, workspaceId = user.id) {
    const token = createToken();
    const createdAt = now();
    await sessions.insert({
      tokenHash: digestToken(token),
      userId: user.id,
      workspaceId,
      ...(user === SYSTEM_ADMIN ? { adminCredentialVersion } : {}),
      createdAt: createdAt.toISOString(),
      expiresAt: new Date(createdAt.getTime() + SESSION_TTL_MS).toISOString(),
    });
    return token;
  }

  async function describe(user, workspaceId) {
    const workspaces = await membershipsOf(user.id);
    const workspace = workspaces.find((item) => item.id === workspaceId) || workspaces[0];
    return {
      user: publicUser(user),
      workspace,
      workspaces,
      permissions: { canWrite: canWrite(workspace.role), canManage: canManage(workspace.role) },
    };
  }

  async function findInvite(code) {
    const invite = code ? await invites.findOne({ code: String(code).trim() }) : null;
    if (!invite || invite.status !== 'pending') return null;
    if (new Date(invite.expiresAt).getTime() < now().getTime()) return null;
    return invite;
  }

  async function join(invite, user) {
    if (invite.username && invite.username !== user.username) {
      throw httpError('Bu davet başka bir kullanıcı adına oluşturulmuş.', 403);
    }
    const existing = await members.findOne({ workspaceId: invite.workspaceId, userId: user.id });
    if (!existing) {
      await members.insert({
        workspaceId: invite.workspaceId,
        userId: user.id,
        role: invite.role,
        invitedBy: invite.createdBy,
        joinedAt: iso(),
      });
    }
    await invites.patch({ id: invite.id }, { status: 'accepted', acceptedBy: user.id, acceptedAt: iso() });
    return invite.workspaceId;
  }

  async function register({ username: rawUsername, password: rawPassword, displayName, inviteCode } = {}) {
    if (readsAsSystemAdmin(rawUsername)) throw httpError('Bu kullanıcı adı ayrılmıştır.', 409, 'USERNAME_RESERVED');
    const username = normalizeUsername(rawUsername);
    const password = validatePassword(rawPassword);
    const invite = inviteCode ? await findInvite(inviteCode) : null;
    if (inviteCode && !invite) throw httpError('Davet bağlantısı geçersiz veya süresi dolmuş.', 400, 'INVITE_INVALID');
    if (invite?.username && invite.username !== username) {
      throw httpError(`Bu davet "${invite.username}" kullanıcı adı için oluşturulmuş.`, 400, 'INVITE_USERNAME_MISMATCH');
    }
    if (await users.findOne({ username })) throw httpError('Bu kullanıcı adı zaten kullanılıyor.', 409, 'USERNAME_TAKEN');

    const isFirstUser = (await users.count()) === 0;
    const user = {
      id: randomUUID(),
      username,
      displayName: cleanDisplayName(displayName, username),
      passwordHash: await hashPassword(password),
      createdAt: iso(),
      connections: {},
    };
    await users.insert(user);
    await members.insert({ workspaceId: user.id, userId: user.id, role: ROLES.OWNER, joinedAt: user.createdAt });
    if (isFirstUser) await onFirstUser?.(user);

    const workspaceId = invite ? await join(invite, user) : user.id;
    const token = await issueSession(user, workspaceId);
    return { token, ...(await describe(user, workspaceId)) };
  }

  // Two counters: one per client and username (stops a single client quickly)
  // and one per username across all clients, so a client that rotates its
  // apparent IP (X-Forwarded-For behind TRUST_PROXY) still hits a ceiling.
  const LOGIN_LIMITS = Object.freeze({
    client: { attempts: 5, lockMs: 60_000 },
    account: { attempts: 30, lockMs: 5 * 60_000 },
  });
  const FAILURE_WINDOW_MS = 15 * 60_000;
  const MAX_TRACKED_LOGINS = 10_000;
  let dummyHash = null;

  function pruneFailures() {
    if (failedLogins.size < MAX_TRACKED_LOGINS) return;
    const current = now().getTime();
    for (const [key, entry] of failedLogins) {
      if (entry.lockedUntil <= current && current - entry.updatedAt > FAILURE_WINDOW_MS) failedLogins.delete(key);
    }
    // Still full (a spray of fresh usernames): drop the oldest entries.
    for (const key of failedLogins.keys()) {
      if (failedLogins.size < MAX_TRACKED_LOGINS) break;
      failedLogins.delete(key);
    }
  }

  function throttle(key) {
    const entry = failedLogins.get(key);
    if (!entry) return;
    const current = now().getTime();
    const waitMs = entry.lockedUntil - current;
    if (waitMs > 0) {
      throw httpError(`Çok fazla hatalı deneme. ${Math.ceil(waitMs / 1_000)} saniye sonra tekrar dene.`, 429, 'LOGIN_THROTTLED');
    }
    if (entry.lockedUntil || current - entry.updatedAt > FAILURE_WINDOW_MS) failedLogins.delete(key);
  }

  function recordFailure(key, { attempts, lockMs }) {
    pruneFailures();
    const entry = failedLogins.get(key) || { count: 0, lockedUntil: 0, updatedAt: 0 };
    entry.count += 1;
    entry.updatedAt = now().getTime();
    if (entry.count >= attempts) entry.lockedUntil = entry.updatedAt + lockMs;
    failedLogins.set(key, entry);
  }

  async function login({ username: rawUsername, password } = {}, { clientKey = '' } = {}) {
    const username = String(rawUsername ?? '').trim().toLowerCase();
    const admin = username === SYSTEM_ADMIN.username;
    const key = `${clientKey}:${username}`;
    const accountKey = `*:${username}`;
    throttle(key);
    throttle(accountKey);
    const fail = () => {
      recordFailure(key, LOGIN_LIMITS.client);
      recordFailure(accountKey, LOGIN_LIMITS.account);
      return httpError('Kullanıcı adı veya şifre hatalı.', 401, 'INVALID_CREDENTIALS');
    };
    if (String(password ?? '').length > 200) throw fail();
    if (admin && adminCredentialVersion && await verifyPassword(password, systemAdminPasswordHash)) {
      failedLogins.delete(key);
      return { token: await issueSession(SYSTEM_ADMIN, null), ...adminSession() };
    }
    // An existing workspace account never inherits platform privileges.
    const user = username ? await users.findOne({ username }) : null;
    // Unknown usernames still pay for one scrypt so timing does not reveal
    // which usernames exist.
    if (!user) {
      dummyHash ||= await hashPassword('gateway-testsuite-dummy-password');
      await verifyPassword(password, dummyHash);
      throw fail();
    }
    if (!(await verifyPassword(password, user.passwordHash))) throw fail();
    failedLogins.delete(key);
    const token = await issueSession(user);
    return { token, ...(await describe(user, user.id)) };
  }

  /** Resolve a bearer token into the request identity, or null when invalid. */
  async function authenticate(token) {
    if (!token) return null;
    const session = await sessions.findOne({ tokenHash: digestToken(token) });
    if (!session) return null;
    if (new Date(session.expiresAt).getTime() < now().getTime()) {
      await sessions.remove({ tokenHash: session.tokenHash });
      return null;
    }
    if (session.userId === SYSTEM_ADMIN_ID) {
      if (!adminCredentialVersion || session.adminCredentialVersion !== adminCredentialVersion) return null;
      return { user: SYSTEM_ADMIN, userId: SYSTEM_ADMIN_ID, systemAdmin: true, tokenHash: session.tokenHash };
    }
    const user = await users.findOne({ id: session.userId });
    if (!user) return null;
    let membership = await members.findOne({ workspaceId: session.workspaceId, userId: user.id });
    if (!membership) {
      // Access to the active workspace was revoked; fall back to the user's own.
      membership = await members.findOne({ workspaceId: user.id, userId: user.id })
        || (await members.find({ userId: user.id }))[0];
      if (!membership) return null;
      await sessions.patch({ tokenHash: session.tokenHash }, { workspaceId: membership.workspaceId });
    }
    return {
      user,
      userId: user.id,
      workspaceId: membership.workspaceId,
      role: membership.role,
      tokenHash: session.tokenHash,
    };
  }

  const logout = (identity) => sessions.remove({ tokenHash: identity.tokenHash });
  const me = (identity) => identity.systemAdmin ? adminSession() : describe(identity.user, identity.workspaceId);

  async function switchWorkspace(identity, workspaceId) {
    if (identity.systemAdmin) throw httpError('Sistem yöneticisi için Kullanıcılar menüsünü kullan.', 403);
    const membership = await members.findOne({ workspaceId: String(workspaceId), userId: identity.userId });
    if (!membership) throw httpError('Bu çalışma alanına erişimin yok.', 403);
    await sessions.patch({ tokenHash: identity.tokenHash }, { workspaceId: membership.workspaceId });
    return describe(identity.user, membership.workspaceId);
  }

  async function updateProfile(identity, { displayName } = {}) {
    const next = cleanDisplayName(displayName, identity.user.displayName);
    await users.patch({ id: identity.userId }, { displayName: next });
    return describe({ ...identity.user, displayName: next }, identity.workspaceId);
  }

  async function changePassword(identity, { currentPassword, newPassword } = {}) {
    if (!(await verifyPassword(currentPassword, identity.user.passwordHash))) {
      throw httpError('Mevcut şifre hatalı.', 400, 'INVALID_CURRENT_PASSWORD');
    }
    const password = validatePassword(newPassword);
    if (password === String(currentPassword)) throw new ValidationError('Yeni şifre mevcut şifreden farklı olmalı.');
    await users.patch({ id: identity.userId }, { passwordHash: await hashPassword(password) });
    // Every other device must sign in again with the new password.
    const active = await sessions.find({ userId: identity.userId });
    await Promise.all(active
      .filter((session) => session.tokenHash !== identity.tokenHash)
      .map((session) => sessions.remove({ tokenHash: session.tokenHash })));
    return { success: true };
  }

  async function listMembers(identity) {
    const rows = await members.find({ workspaceId: identity.workspaceId });
    const result = await Promise.all(rows.map(async (row) => {
      const user = await users.findOne({ id: row.userId });
      return user ? { ...publicUser(user), role: row.role, joinedAt: row.joinedAt, isSelf: user.id === identity.userId } : null;
    }));
    const rank = { [ROLES.OWNER]: 0, [ROLES.ADMIN]: 1, [ROLES.VISITOR]: 2 };
    return result.filter(Boolean).sort((a, b) => rank[a.role] - rank[b.role] || a.username.localeCompare(b.username));
  }

  async function targetMembership(identity, userId) {
    const membership = await members.findOne({ workspaceId: identity.workspaceId, userId: String(userId) });
    if (!membership) throw httpError('Üye bulunamadı.', 404);
    if (membership.role === ROLES.OWNER) throw httpError('Çalışma alanı sahibinin yetkisi değiştirilemez.', 400);
    return membership;
  }

  async function updateMemberRole(identity, userId, role) {
    if (!INVITABLE_ROLES.has(role)) throw new ValidationError('Yetki admin veya visitor olmalı.');
    if (String(userId) === identity.userId) throw httpError('Kendi yetkini değiştiremezsin.', 400);
    await targetMembership(identity, userId);
    await members.patch({ workspaceId: identity.workspaceId, userId: String(userId) }, { role });
    if (!canManage(role)) await revokeInvitesBy(identity.workspaceId, userId);
    return listMembers(identity);
  }

  async function removeMember(identity, userId) {
    await targetMembership(identity, userId);
    await members.remove({ workspaceId: identity.workspaceId, userId: String(userId) });
    await revokeInvitesBy(identity.workspaceId, userId);
    return listMembers(identity);
  }

  /**
   * Pending invites keep the rights of the member who created them, so they
   * are revoked when that member loses the right to invite. Otherwise a
   * removed admin could rejoin with a code they kept.
   */
  function revokeInvitesBy(workspaceId, userId) {
    const filter = { createdBy: String(userId), status: 'pending', ...(workspaceId ? { workspaceId } : {}) };
    return invites.patch(filter, { status: 'revoked' });
  }

  function publicInvite(invite) {
    return {
      id: invite.id,
      code: invite.code,
      role: invite.role,
      username: invite.username || null,
      createdAt: invite.createdAt,
      expiresAt: invite.expiresAt,
    };
  }

  async function createInvite(identity, { role, username: rawUsername } = {}) {
    if (!INVITABLE_ROLES.has(role)) throw new ValidationError('Davet yetkisi admin veya visitor olmalı.');
    const username = rawUsername ? normalizeUsername(rawUsername) : null;
    if (username) {
      const target = await users.findOne({ username });
      if (target && await members.findOne({ workspaceId: identity.workspaceId, userId: target.id })) {
        throw httpError('Bu kullanıcı zaten çalışma alanının üyesi.', 409);
      }
    }
    const createdAt = now();
    const invite = {
      id: randomUUID(),
      code: createToken(18),
      workspaceId: identity.workspaceId,
      role,
      username,
      createdBy: identity.userId,
      createdAt: createdAt.toISOString(),
      expiresAt: new Date(createdAt.getTime() + INVITE_TTL_MS).toISOString(),
      status: 'pending',
    };
    await invites.insert(invite);
    return publicInvite(invite);
  }

  async function listInvites(identity) {
    const rows = await invites.find({ workspaceId: identity.workspaceId, status: 'pending' }, { sort: { createdAt: -1 } });
    return rows.filter((invite) => new Date(invite.expiresAt).getTime() >= now().getTime()).map(publicInvite);
  }

  async function revokeInvite(identity, inviteId) {
    const removed = await invites.patch(
      { id: String(inviteId), workspaceId: identity.workspaceId, status: 'pending' },
      { status: 'revoked' },
    );
    if (!removed) throw httpError('Davet bulunamadı.', 404);
    return listInvites(identity);
  }

  /** Public preview used by the registration page. */
  async function previewInvite(code) {
    const invite = await findInvite(code);
    if (!invite) throw httpError('Davet bağlantısı geçersiz veya süresi dolmuş.', 404, 'INVITE_INVALID');
    const [workspace, inviter] = await Promise.all([
      workspaceSummary(invite.workspaceId, invite.role),
      users.findOne({ id: invite.createdBy }),
    ]);
    return {
      workspaceName: workspace.name,
      role: invite.role,
      username: invite.username || null,
      invitedBy: inviter?.displayName || null,
      expiresAt: invite.expiresAt,
    };
  }

  /** Invitations addressed to the signed-in user by username. */
  async function listInvitations(identity) {
    const rows = await invites.find({ username: identity.user.username, status: 'pending' });
    const open = rows.filter((invite) => new Date(invite.expiresAt).getTime() >= now().getTime());
    return Promise.all(open.map(async (invite) => {
      const [workspace, inviter] = await Promise.all([
        workspaceSummary(invite.workspaceId, invite.role),
        users.findOne({ id: invite.createdBy }),
      ]);
      return {
        id: invite.id,
        role: invite.role,
        workspaceName: workspace.name,
        invitedBy: inviter?.displayName || null,
        expiresAt: invite.expiresAt,
      };
    }));
  }

  async function acceptInvite(identity, { id, code } = {}) {
    const candidate = code
      ? await findInvite(code)
      : await invites.findOne({ id: String(id), username: identity.user.username, status: 'pending' });
    const invite = candidate && new Date(candidate.expiresAt).getTime() >= now().getTime() ? candidate : null;
    if (!invite) throw httpError('Davet geçersiz veya süresi dolmuş.', 404, 'INVITE_INVALID');
    const workspaceId = await join(invite, identity.user);
    return switchWorkspace(identity, workspaceId);
  }

  async function declineInvite(identity, id) {
    const changed = await invites.patch(
      { id: String(id), username: identity.user.username, status: 'pending' },
      { status: 'declined' },
    );
    if (!changed) throw httpError('Davet bulunamadı.', 404);
    return listInvitations(identity);
  }

  /**
   * Delete the caller's account. Each workspace they own goes to its longest
   * standing admin when there is one; otherwise the workspace and everything
   * in it is erased. Visitors keep their own accounts and simply lose access.
   */
  async function deleteAccount(identity, { password } = {}) {
    if (!(await verifyPassword(password, identity.user.passwordHash))) {
      throw httpError('Şifre hatalı.', 400, 'INVALID_CURRENT_PASSWORD');
    }
    const { userId } = identity;
    const owned = (await members.find({ userId, role: ROLES.OWNER })).map((row) => row.workspaceId);
    const transferred = [];
    for (const workspaceId of owned) {
      const admins = (await members.find({ workspaceId, role: ROLES.ADMIN }))
        .sort((a, b) => String(a.joinedAt).localeCompare(String(b.joinedAt)));
      const heir = admins[0] ? await users.findOne({ id: admins[0].userId }) : null;
      if (heir) {
        await members.patch({ workspaceId, userId: heir.id }, { role: ROLES.OWNER });
        transferred.push(heir.username);
      } else {
        await purgeWorkspace?.(workspaceId);
        await members.remove({ workspaceId });
        await invites.remove({ workspaceId });
      }
    }
    await purgeUser?.(userId);
    await revokeInvitesBy(null, userId);
    await members.remove({ userId });
    await sessions.remove({ userId });
    await invites.remove({ username: identity.user.username, status: 'pending' });
    await users.remove({ id: userId });
    return { success: true, transferredTo: transferred[0] || null };
  }

  const getUser = (userId) => users.findOne({ id: String(userId) });
  const membership = (workspaceId, userId) => members.findOne({ workspaceId, userId });

  async function adminDirectory() {
    const [people, owners] = await Promise.all([
      users.find({}, { sort: { username: 1 }, fields: ['id', 'username', 'displayName', 'createdAt', 'remoteRecorder'] }),
      members.find({ role: ROLES.OWNER }),
    ]);
    const byId = new Map(people.map((user) => [user.id, publicUser(user)]));
    return {
      users: people.map((user) => ({ ...publicUser(user), remoteRecorder: Boolean(user.remoteRecorder) })),
      workspaces: owners.filter((row) => byId.has(row.userId)).map((row) => ({
        id: row.workspaceId,
        name: row.workspaceId === row.userId ? byId.get(row.userId).displayName : `${byId.get(row.userId).displayName} · ${row.workspaceId.slice(0, 8)}`,
        owner: byId.get(row.userId),
      })).sort((left, right) => left.name.localeCompare(right.name, 'tr')),
    };
  }

  /** Let one person use the browser recorder from another computer. */
  async function setRemoteRecorder(userId, allowed) {
    if (typeof allowed !== 'boolean') throw new ValidationError('İzin değeri geçersiz.');
    if (!await users.findOne({ id: userId })) throw httpError('Kullanıcı bulunamadı.', 404, 'USER_NOT_FOUND');
    await users.patch({ id: userId }, { remoteRecorder: allowed });
    return { id: userId, remoteRecorder: allowed };
  }

  async function adminWorkspace(workspaceId) {
    if (!await members.findOne({ workspaceId, role: ROLES.OWNER })) {
      throw httpError('Çalışma alanı bulunamadı.', 404, 'WORKSPACE_NOT_FOUND');
    }
  }

  async function getConnections(userId) {
    return (await users.findOne({ id: userId }))?.connections || {};
  }

  async function setConnection(userId, name, value) {
    // Only this connection's key changes, so saving Slack and GitHub at the
    // same moment cannot drop one of them. null disconnects.
    await users.patch({ id: userId }, { [`connections.${name}`]: value ?? null });
    return getConnections(userId);
  }

  return {
    register,
    login,
    logout,
    authenticate,
    me,
    switchWorkspace,
    updateProfile,
    changePassword,
    listMembers,
    updateMemberRole,
    removeMember,
    createInvite,
    listInvites,
    revokeInvite,
    previewInvite,
    listInvitations,
    acceptInvite,
    declineInvite,
    deleteAccount,
    getUser,
    adminDirectory,
    adminWorkspace,
    setRemoteRecorder,
    membership,
    getConnections,
    setConnection,
  };
}

export default createAccountService;
