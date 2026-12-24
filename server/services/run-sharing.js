import { parseMediaUrl } from './media.js';
import { runLogText } from './slack.js';

const DEFAULT_INCLUDE = Object.freeze({ summary: true, logs: false, screenshots: false, videos: false });

function httpError(message, statusCode, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

/**
 * Sends runs to the Slack channel a user connected. The same code path serves
 * the manual "share" action and the automatic notification after a run.
 */
export function createRunSharing({ accounts, slack, secretBox }) {
  async function connectionOf(userId) {
    const connection = (await accounts.getConnections(userId)).slack;
    const token = connection ? secretBox.open(connection.token) : null;
    return token ? { ...connection, token } : null;
  }

  async function collectFiles(workspace, run, include) {
    const files = [];
    if (include.logs && run.logs?.length) {
      files.push({ fileName: `${run.scenario}-loglar.txt`, title: 'Test logları', data: Buffer.from(runLogText(run), 'utf8') });
    }
    const add = async (url, title) => {
      const reference = parseMediaUrl(url);
      const media = reference ? await workspace.media.read(reference.kind, reference.id) : null;
      if (media) files.push({ fileName: media.fileName, title, data: media.data });
    };
    if (include.screenshots) {
      const labelled = new Map((run.steps || [])
        .map((step, index) => [step.screenshot, `Adım ${String(index + 1).padStart(2, '0')} · ${step.testButton}`]));
      const urls = [...new Set([...(run.steps || []).map((step) => step.screenshot), ...(run.artifacts?.screenshots || [])].filter(Boolean))];
      for (const url of urls) await add(url, labelled.get(url) || 'Ekran görüntüsü');
    }
    if (include.videos) {
      for (const url of run.artifacts?.videos || []) await add(url, 'Test oturumu kaydı');
    }
    return files;
  }

  async function share({ identity, workspace, run, include: requested, note }) {
    const connection = await connectionOf(identity.userId);
    if (!connection) throw httpError('Önce Bağlantılar sekmesinden Slack bağlantısını kur.', 409, 'SLACK_NOT_CONNECTED');
    const include = { ...DEFAULT_INCLUDE, ...(requested || {}) };
    if (!Object.values(include).some(Boolean)) throw httpError('Gönderilecek en az bir içerik seç.', 400, 'NOTHING_TO_SHARE');
    const files = await collectFiles(workspace, run, include);
    const outcome = await slack.shareRun({
      token: connection.token,
      channelId: connection.channelId,
      run,
      files,
      note,
      sender: identity.user.displayName,
      includeSummary: include.summary,
    });
    return { success: true, channelId: connection.channelId, channelName: connection.channelName || null, files: outcome.files };
  }

  /** Honour the user's "notify me after every run / only failures" preference. */
  async function notifyAfterRun({ identity, workspace, run }) {
    const connection = await connectionOf(identity.userId);
    const policy = connection?.autoNotify || 'off';
    if (policy === 'off' || (policy === 'failed' && run.status === 'passed')) return null;
    return share({
      identity,
      workspace,
      run,
      include: { summary: true, screenshots: run.status === 'failed' },
    });
  }

  return { share, notifyAfterRun, connectionOf };
}

export default createRunSharing;
