import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createNetworkJournal } from '../server/services/network-observer.js';

function eventPage() {
  const listeners = new Map();
  return {
    page: {
      on(event, handler) {
        const handlers = listeners.get(event) || [];
        handlers.push(handler);
        listeners.set(event, handlers);
        return this;
      },
    },
    emit(event, value) {
      for (const handler of listeners.get(event) || []) handler(value);
    },
  };
}

function networkExchange({
  method = 'GET',
  url,
  payload = null,
  status = 200,
  statusText = 'OK',
  contentType = 'application/json',
  contentLength,
  body = '{}',
  onRead = () => {},
}) {
  const request = {
    method: () => method,
    url: () => url,
    postData: () => payload,
  };
  const headers = {
    'content-type': contentType,
    ...(contentLength === undefined ? {} : { 'content-length': String(contentLength) }),
  };
  const response = {
    request: () => request,
    status: () => status,
    statusText: () => statusText,
    headerValue: async (name) => headers[String(name).toLowerCase()] ?? null,
    async text() {
      onRead();
      return body;
    },
  };
  return { request, response };
}

function emitExchange(events, exchange) {
  events.emit('request', exchange.request);
  events.emit('response', exchange.response);
}

const observation = (url, capture = 'response') => ({
  method: 'POST',
  url,
  capture,
  timeoutMs: 5,
  lookbackMs: 1_000,
});

describe('passive browser network journal', () => {
  it('allows each browser exchange to be consumed at most once', async () => {
    const events = eventPage();
    const journal = createNetworkJournal(events.page);
    emitExchange(events, networkExchange({
      method: 'POST',
      url: 'https://api.example.test/login',
      payload: '{"email":"tester@example.test"}',
      body: '{"ok":true}',
    }));

    const first = await journal.capture(observation('https://api.example.test/login', 'payload'));
    assert.deepEqual(first.data, { email: 'tester@example.test' });
    await assert.rejects(
      journal.capture(observation('https://api.example.test/login', 'response')),
      /No browser network request matched/u,
    );
  });

  it('rejects an oversized response from content-length without reading its body', async () => {
    let reads = 0;
    const events = eventPage();
    const journal = createNetworkJournal(events.page, { captureLimit: 32 });
    emitExchange(events, networkExchange({
      method: 'POST',
      url: 'https://api.example.test/export',
      contentLength: 10_000,
      body: '{"large":"body"}',
      onRead: () => { reads += 1; },
    }));

    await assert.rejects(
      journal.capture(observation('https://api.example.test/export')),
      /exceeds the 32 byte capture limit/u,
    );
    assert.equal(reads, 0);
  });

  it('rejects binary responses without reading their body', async () => {
    let reads = 0;
    const events = eventPage();
    const journal = createNetworkJournal(events.page);
    emitExchange(events, networkExchange({
      method: 'POST',
      url: 'https://api.example.test/avatar',
      contentType: 'image/png',
      contentLength: 128,
      body: 'not-really-an-image',
      onRead: () => { reads += 1; },
    }));

    await assert.rejects(
      journal.capture(observation('https://api.example.test/avatar')),
      /not text-readable \(image\/png\)/u,
    );
    assert.equal(reads, 0);
  });

  it('continues to capture JSON and text response bodies', async () => {
    const events = eventPage();
    const journal = createNetworkJournal(events.page);
    emitExchange(events, networkExchange({
      method: 'POST',
      url: 'https://api.example.test/json',
      contentType: 'application/problem+json; charset=utf-8',
      body: '{"error":"invalid"}',
    }));
    emitExchange(events, networkExchange({
      method: 'POST',
      url: 'https://api.example.test/text',
      contentType: 'text/plain; charset=utf-8',
      body: 'accepted',
    }));

    const json = await journal.capture(observation('https://api.example.test/json'));
    const text = await journal.capture(observation('https://api.example.test/text'));
    assert.deepEqual(json.data, { error: 'invalid' });
    assert.equal(text.data, 'accepted');
  });

  it('redacts sensitive fields before returning payload and response data', async () => {
    const events = eventPage();
    const journal = createNetworkJournal(events.page);
    emitExchange(events, networkExchange({
      method: 'POST',
      url: 'https://api.example.test/session',
      payload: '{"email":"tester@example.test","password":"very-secret"}',
      body: '{"ok":true,"accessToken":"token-value","profile":{"name":"Ada"}}',
    }));
    emitExchange(events, networkExchange({
      method: 'POST',
      url: 'https://api.example.test/session',
      payload: '{"email":"tester@example.test","password":"very-secret"}',
      body: '{"ok":true,"accessToken":"token-value","profile":{"name":"Ada"}}',
    }));

    const payload = await journal.capture(observation('https://api.example.test/session', 'payload'));
    const response = await journal.capture(observation('https://api.example.test/session', 'response'));

    assert.deepEqual(payload.data, {
      email: 'tester@example.test',
      password: '[REDACTED]',
    });
    assert.deepEqual(response.data, {
      ok: true,
      accessToken: '[REDACTED]',
      profile: { name: 'Ada' },
    });
  });
});
