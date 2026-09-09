import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

let serverModule;
let serverCount = 0;

/**
 * Boot the real Express app against a throwaway data directory so tests never
 * touch the developer's `data/store.json`.
 *
 * NOTE: the app reads its data directory once at import time, so call this at
 * most once per test file. Use `resetStore()` when a test needs a clean slate.
 */
export async function startTestServer() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'career-agent-test-'));
  if (serverCount++ > 0) throw new Error('startTestServer must be called once per test file; use resetStore() for a clean slate.');
  process.env.CAREER_AGENT_DATA_DIR = dir;
  serverModule = await import('../server.js');
  const app = serverModule.app;
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    dir,
    storePath: path.join(dir, 'store.json'),
    close: async () => {
      server.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

/** Reset the app's store so the next request starts from a fresh workspace. */
export async function resetStore(server) {
  await rm(server.storePath, { force: true });
}

/** Thin fetch wrapper that JSON-decodes and surfaces the HTTP status. */
export async function api(base, url, { method = 'GET', body, headers = {} } = {}) {
  const options = { method, headers };
  if (body !== undefined) {
    options.body = body instanceof FormData ? body : JSON.stringify(body);
    if (!(body instanceof FormData) && !headers['content-type']) options.headers['content-type'] = 'application/json';
  }
  const response = await fetch(`${base}${url}`, options);
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

/**
 * Replace global fetch with a stub for the duration of `fn`; restores after.
 * Requests to the local test server pass through to the real fetch so tests
 * can still call the app while external board URLs are stubbed.
 */
export async function withFetchStub(impl, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = (url, options) => {
    const target = String(url);
    if (target.startsWith('http://127.0.0.1') || target.startsWith('http://localhost')) return original(url, options);
    return impl(url, options);
  };
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
}

/** Build a canned JSON HTTP response for the fetch stub. */
export function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } });
}

/** Upload a resume as multipart form data and return the parsed response. */
export async function uploadResume(base, text, { filename = 'resume.txt', type = 'text/plain' } = {}) {
  const form = new FormData();
  form.append('resume', new Blob([text], { type }), filename);
  return api(base, '/api/resumes', { method: 'POST', body: form });
}