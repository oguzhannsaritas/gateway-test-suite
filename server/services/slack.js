import { ValidationError } from '../utils/validation.js';

const API = 'https://slack.com/api';
const MAX_FILES = 30;
const MAX_FILE_BYTES = 200 * 1024 * 1024;

const ERROR_MESSAGES = Object.freeze({
  invalid_auth: 'Slack token geçersiz. Bot User OAuth Token değerini kontrol et.',
  not_authed: 'Slack token eksik.',
  account_inactive: 'Slack uygulaması devre dışı bırakılmış veya kaldırılmış.',
  token_revoked: 'Slack token iptal edilmiş. Yeni bir token ile yeniden bağlan.',
  channel_not_found: 'Slack kanalı bulunamadı. Kanal kimliğini kontrol et.',
  not_in_channel: 'Bot bu kanalda değil. Kanalda "/invite @bot-adı" komutunu çalıştır.',
  is_archived: 'Slack kanalı arşivlenmiş.',
  missing_scope: 'Slack uygulamasında gerekli izinler eksik (chat:write ve files:write).',
  ratelimited: 'Slack istek sınırına takıldı. Biraz sonra tekrar dene.',
});

export class SlackError extends Error {
  constructor(code, method) {
    super(ERROR_MESSAGES[code] || `Slack isteği başarısız oldu (${method}: ${code}).`);
    this.name = 'SlackError';
    this.code = `SLACK_${String(code).toUpperCase()}`;
    this.statusCode = 502;
  }
}

function duration(run) {
  const milliseconds = Math.max(0, new Date(run.finishedAt || run.startedAt).getTime() - new Date(run.startedAt).getTime());
  if (milliseconds < 1_000) return `${milliseconds} ms`;
  const seconds = Math.round(milliseconds / 1_000);
  return seconds < 60 ? `${seconds} sn` : `${Math.floor(seconds / 60)} dk ${seconds % 60} sn`;
}

function escapeMrkdwn(value) {
  return String(value ?? '').replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;');
}

const verdict = (run) => ({
  passed: { icon: '✅', label: 'Başarılı' },
  error: { icon: '⛔', label: 'Çalıştırılamadı' },
}[run.status] || { icon: '❌', label: 'Başarısız' });

/** Slack Block Kit summary of one finished run. */
export function runSummaryBlocks(run, { note, sender } = {}) {
  const { icon, label } = verdict(run);
  const steps = run.steps || [];
  const failedStep = steps.find((step) => step.status === 'failed');
  const fields = [
    `*Sonuç*\n${icon} ${label}`,
    `*Süre*\n${duration(run)}`,
    ...(run.status === 'error' ? [] : [`*Adımlar*\n${steps.filter((step) => step.status === 'passed').length} / ${steps.length} başarılı`]),
    `*Çalıştırıcı*\n${run.executor === 'jenkins' ? `Jenkins #${run.jenkinsBuildId ?? '—'}` : 'Yerel'}`,
  ];
  const blocks = [
    { type: 'header', text: { type: 'plain_text', text: `${icon} ${run.scenario}`.slice(0, 150), emoji: true } },
    { type: 'section', fields: fields.map((text) => ({ type: 'mrkdwn', text })) },
  ];
  if (failedStep) {
    const detail = [failedStep.testButton, failedStep.selectedStep].filter(Boolean).join(' · ');
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Başarısız adım*\n${escapeMrkdwn(detail)}\n\`\`\`${escapeMrkdwn(String(failedStep.error || run.error || 'Hata ayrıntısı yok').slice(0, 2_400))}\`\`\``,
      },
    });
  }
  if (run.status === 'error') {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*Neden*\n${escapeMrkdwn(String(run.error || 'Hata ayrıntısı yok').slice(0, 2_400))}` } });
  }
  if (note) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*Not*\n${escapeMrkdwn(String(note).slice(0, 1_500))}` } });
  blocks.push({
    type: 'context',
    elements: [{
      type: 'mrkdwn',
      text: `Gateway-TestSuite · ${new Date(run.startedAt).toLocaleString('tr-TR')}${sender ? ` · gönderen: ${escapeMrkdwn(sender)}` : ''}`,
    }],
  });
  return blocks;
}

export function runLogText(run) {
  return (run.logs || [])
    .map((log) => `[${log.timestamp}] ${String(log.level || 'info').toUpperCase().padEnd(7)} ${log.message}`)
    .join('\n');
}

export function createSlackService({ fetch: fetchFn = globalThis.fetch } = {}) {
  async function call(method, token, { json, form } = {}) {
    const response = await fetchFn(`${API}/${method}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': json ? 'application/json; charset=utf-8' : 'application/x-www-form-urlencoded',
      },
      body: json ? JSON.stringify(json) : new URLSearchParams(form || {}).toString(),
    });
    const payload = await response.json().catch(() => ({ ok: false, error: `http_${response.status}` }));
    if (!payload.ok) throw new SlackError(payload.error || 'unknown_error', method);
    return payload;
  }

  /** Confirm the credentials and resolve display names for the UI. */
  async function verify({ token, channelId }) {
    if (!/^xox[a-z]-/u.test(String(token || ''))) {
      throw new ValidationError('Slack token "xoxb-" ile başlayan Bot User OAuth Token olmalı.');
    }
    if (!/^[CGD][A-Z0-9]{6,}$/u.test(String(channelId || ''))) {
      throw new ValidationError('Slack kanal kimliği "C0123ABCD" biçiminde olmalı.');
    }
    const identity = await call('auth.test', token);
    // Reading the channel name needs an optional scope; the id alone is enough to post.
    const channel = await call('conversations.info', token, { form: { channel: channelId } }).catch((error) => {
      if (error.code === 'SLACK_CHANNEL_NOT_FOUND') throw error;
      return null;
    });
    return {
      teamName: identity.team || null,
      botName: identity.user || null,
      channelName: channel?.channel?.name || null,
    };
  }

  async function uploadFiles({ token, channelId, threadTs, files }) {
    const uploaded = [];
    for (const file of files.slice(0, MAX_FILES)) {
      if (!file?.data?.length || file.data.length > MAX_FILE_BYTES) continue;
      const ticket = await call('files.getUploadURLExternal', token, {
        form: { filename: file.fileName, length: String(file.data.length) },
      });
      const response = await fetchFn(ticket.upload_url, { method: 'POST', body: file.data });
      if (!response.ok) throw new SlackError(`upload_http_${response.status}`, 'files.upload');
      uploaded.push({ id: ticket.file_id, title: file.title || file.fileName });
    }
    if (uploaded.length) {
      await call('files.completeUploadExternal', token, {
        json: { files: uploaded, channel_id: channelId, ...(threadTs ? { thread_ts: threadTs } : {}) },
      });
    }
    return uploaded.length;
  }

  /** Post the run summary and attach the requested evidence in its thread. */
  async function shareRun({ token, channelId, run, files = [], note, sender, includeSummary = true }) {
    const { icon, label } = verdict(run);
    const message = await call('chat.postMessage', token, {
      json: {
        channel: channelId,
        text: `${icon} ${run.scenario} — ${label.toLocaleLowerCase('tr')}`,
        ...(includeSummary ? { blocks: runSummaryBlocks(run, { note, sender }) } : {}),
        unfurl_links: false,
      },
    });
    const uploaded = await uploadFiles({ token, channelId, threadTs: message.ts, files });
    return { ts: message.ts, channel: message.channel, files: uploaded };
  }

  async function sendTestMessage({ token, channelId, sender }) {
    await call('chat.postMessage', token, {
      json: {
        channel: channelId,
        text: `🔗 Gateway-TestSuite bağlantısı hazır${sender ? ` (${sender})` : ''}. Test sonuçları bu kanala gönderilebilir.`,
      },
    });
    return { success: true };
  }

  return { verify, shareRun, sendTestMessage };
}

export default createSlackService;
