import { randomUUID } from 'node:crypto';
import { ValidationError } from '../utils/validation.js';

const LEVELS = new Set(['info', 'success', 'error', 'warning']);

/** Notification feed of one workspace. */
export function createNotificationStore({ notifications, maxEntries = 200 }) {
  const list = () => notifications.find({}, { sort: { createdAt: -1 }, limit: maxEntries });

  async function add(input = {}) {
    const message = String(input.message ?? input.title ?? '').trim();
    if (!message) throw new ValidationError('Notification message is required');
    if (message.length > 2_000) throw new ValidationError('Notification message is too long');
    const level = input.type ?? input.level;
    const notification = {
      id: randomUUID(),
      title: String(input.title || 'Gateway-TestSuite').slice(0, 200),
      message,
      type: LEVELS.has(level) ? level : 'info',
      createdAt: new Date().toISOString(),
      ...(input.runId ? { runId: String(input.runId) } : {}),
    };
    await notifications.insert(notification);
    return notification;
  }

  async function remove(id) {
    if (!(await notifications.remove({ id: String(id || '') }))) {
      const error = new Error('Notification not found');
      error.statusCode = 404;
      throw error;
    }
  }

  return { list, add, remove };
}

export default createNotificationStore;
