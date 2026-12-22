import path from 'node:path';
import { scopeCollection } from '../storage/collection.js';
import { createLiveRecordingStore, createScenarioStore } from './scenario-store.js';
import { createRunHistoryStore } from './history-store.js';
import { createNotificationStore } from './notifications.js';
import { createEnvironmentStore } from './environments.js';

/**
 * Builds the tenant-scoped stores for a request. Scenarios, runs, media,
 * notifications and backend environments belong to the workspace; the live recorder buffer belongs to
 * the individual user.
 */
export function createWorkspaces({ collections, media, artifactRoot, secretBox }) {
  const tests = collections('Tests');
  const runs = collections('Test Runs');
  const notifications = collections('Notifications');
  const liveRecordings = collections('Live Recording');
  const environments = collections('Backend Environments');
  environments.ensureIndex({ workspaceId: 1, id: 1 }, { unique: true });
  tests.ensureIndex({ workspaceId: 1, name: 1 }, { unique: true });
  runs.ensureIndex({ workspaceId: 1, startedAt: -1 });
  runs.ensureIndex({ workspaceId: 1, runId: 1 });
  notifications.ensureIndex({ workspaceId: 1, createdAt: -1 });
  liveRecordings.ensureIndex({ userId: 1 });

  const cache = new Map();

  const liveStores = new Map();
  function liveStoreFor(userId) {
    if (!liveStores.has(userId)) {
      liveStores.set(userId, createLiveRecordingStore({ liveRecordings: scopeCollection(liveRecordings, { userId }) }));
    }
    return liveStores.get(userId);
  }

  function forIdentity({ workspaceId, userId }) {
    const key = `${workspaceId}:${userId}`;
    if (!cache.has(key)) {
      const scope = { workspaceId };
      cache.set(key, {
        workspaceId,
        artifactRoot: path.join(artifactRoot, workspaceId),
        scenarios: createScenarioStore({ scenarios: scopeCollection(tests, scope) }),
        live: liveStoreFor(userId),
        history: createRunHistoryStore({ runs: scopeCollection(runs, scope) }),
        notifications: createNotificationStore({ notifications: scopeCollection(notifications, scope) }),
        environments: createEnvironmentStore({ environments: scopeCollection(environments, scope), secretBox }),
        media: {
          ingest: (result, options) => media.ingest(workspaceId, result, options),
          open: (kind, id) => media.open(workspaceId, kind, id),
          read: (kind, id) => media.read(workspaceId, kind, id),
          remove: (items) => media.remove(workspaceId, items),
          listRuns: (limit) => media.listRuns(workspaceId, limit),
        },
      });
    }
    return cache.get(key);
  }

  /** Erase everything a workspace holds: scenarios, runs, notifications and media. */
  async function purge(workspaceId) {
    await Promise.all([tests.remove({ workspaceId }), runs.remove({ workspaceId }), notifications.remove({ workspaceId }), environments.remove({ workspaceId })]);
    await media.removeAll(workspaceId);
    for (const key of [...cache.keys()]) if (key.startsWith(`${workspaceId}:`)) cache.delete(key);
  }

  /** Drop a user's private recorder buffer. */
  async function purgeUser(userId) {
    await liveRecordings.remove({ userId });
    liveStores.delete(userId);
  }

  return { forIdentity, liveStoreFor, purge, purgeUser };
}

export default createWorkspaces;
