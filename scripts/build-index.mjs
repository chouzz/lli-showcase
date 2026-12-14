import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const TRACES_DIR = path.join(ROOT, 'traces');
const OUT_API_DIR = path.join(ROOT, 'public', 'api');

function readJsonSafe(filePath, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data), 'utf8');
}

function detectProvider(url = '', body = {}) {
  const u = String(url).toLowerCase();
  if (u.includes('anthropic') || u.includes('/v1/messages')) return 'anthropic';
  if (u.includes('googleapis.com') || u.includes('cloudcode-pa')) return 'gemini';
  if (u.includes('/responses') || (body && typeof body === 'object' && 'instructions' in body)) {
    return 'openai_responses';
  }
  return 'openai_chat';
}

function extractModel(reqBody, respBody) {
  const respModel =
    respBody?.model || respBody?.modelVersion || respBody?.response?.modelVersion;
  if (typeof respModel === 'string' && respModel.trim()) return respModel.trim();
  const reqModel = reqBody?.model || reqBody?.request?.model;
  if (typeof reqModel === 'string' && reqModel.trim()) return reqModel.trim();
  return 'unknown-model';
}

function extractUsage(respBody) {
  const u = respBody?.usage || respBody?.usageMetadata || respBody?.response?.usageMetadata;
  if (!u || typeof u !== 'object') {
    return { input_tokens: 0, output_tokens: 0, total_tokens: 0 };
  }
  const input =
    Number(u.input_tokens ?? u.prompt_tokens ?? u.promptTokenCount ?? 0) || 0;
  const output =
    Number(u.output_tokens ?? u.completion_tokens ?? u.candidatesTokenCount ?? 0) || 0;
  const total = Number(u.total_tokens ?? u.totalTokenCount ?? input + output) || 0;
  return { input_tokens: input, output_tokens: output, total_tokens: total };
}

function extractToolNames(reqBody) {
  const tools = reqBody?.tools || reqBody?.request?.tools;
  if (!Array.isArray(tools)) return [];
  const names = [];
  for (const t of tools) {
    if (!t || typeof t !== 'object') continue;
    if (typeof t.name === 'string') names.push(t.name);
    else if (typeof t.function?.name === 'string') names.push(t.function.name);
    else if (Array.isArray(t.functionDeclarations)) {
      for (const fn of t.functionDeclarations) {
        if (typeof fn?.name === 'string') names.push(fn.name);
      }
    }
  }
  return names;
}

function extractSystemPromptKey(reqBody) {
  if (!reqBody || typeof reqBody !== 'object') return '';
  let sys = reqBody.system ?? reqBody.instructions ?? reqBody.systemInstruction ?? reqBody.request?.systemInstruction;
  if (!sys && Array.isArray(reqBody.messages)) {
    const sysMsgs = reqBody.messages.filter((m) => m?.role === 'system' || m?.role === 'developer');
    if (sysMsgs.length > 0) sys = sysMsgs;
  }
  if (!sys) return '';
  return crypto.createHash('sha1').update(JSON.stringify(sys)).digest('hex').slice(0, 12);
}

function parseSplitFiles(sessionDir) {
  const pairs = new Map();
  const scanDir = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      if (['session_meta.json', 'run_meta.json', 'annotations.json'].includes(entry.name)) {
        continue;
      }
      const match = entry.name.match(/^(\d+)_(request|response)_/);
      if (!match) continue;
      const [, seq, kind] = match;
      if (!pairs.has(seq)) pairs.set(seq, { seq, request: null, response: null });
      pairs.get(seq)[kind] = readJsonSafe(path.join(dir, entry.name));
    }
  };
  scanDir(sessionDir);
  scanDir(path.join(sessionDir, 'split_output'));
  return [...pairs.values()].sort((a, b) => a.seq.localeCompare(b.seq));
}

function buildSiteIndex() {
  fs.rmSync(OUT_API_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_API_DIR, { recursive: true });

  const sessionSummaries = [];
  if (fs.existsSync(TRACES_DIR)) {
    const dirs = fs
      .readdirSync(TRACES_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();

    for (const dirName of dirs) {
      const sessionDir = path.join(TRACES_DIR, dirName);
      const meta = readJsonSafe(path.join(sessionDir, 'session_meta.json'), {}) || {};
      const sessionId = String(meta.session_id || dirName);
      const annotations = readJsonSafe(path.join(sessionDir, 'annotations.json'), {
        session_note: '',
        requests: {},
      });

      const pairs = parseSplitFiles(sessionDir);
      const exchanges = [];
      let totalLatency = 0;
      let totalTokens = 0;
      let failedCount = 0;
      let firstTs = meta.started_at || '';
      let lastTs = meta.ended_at || meta.last_activity_at || firstTs;

      for (const { seq, request, response } of pairs) {
        const reqBody = request?.body ?? {};
        const respBody = response?.body ?? {};
        const provider = detectProvider(request?.url || '', reqBody);
        const model = extractModel(reqBody, respBody);
        const usage = extractUsage(respBody);
        const statusCode = Number(response?.status_code ?? 0) || 0;
        const latencyMs = Number(response?.latency_ms ?? 0) || 0;
        const toolNames = extractToolNames(reqBody);
        const systemPromptKey = extractSystemPromptKey(reqBody);
        const exchangeId = String(request?.id || `${sessionId}_${seq}`);
        const timestamp = String(request?.timestamp || firstTs || '');

        if (!firstTs && timestamp) firstTs = timestamp;
        if (timestamp) lastTs = timestamp;
        totalLatency += latencyMs;
        totalTokens += usage.total_tokens;
        if (statusCode >= 400 || (!response && request)) failedCount += 1;

        exchanges.push({
          id: exchangeId,
          sequence_id: seq,
          timestamp,
          request_method: String(request?.method || 'POST'),
          request_url: String(request?.url || ''),
          status_code: statusCode,
          latency_ms: latencyMs,
          provider,
          model,
          system_prompt_key: systemPromptKey,
          usage,
          has_response: Boolean(response),
          tool_names: toolNames,
        });

        writeJson(
          path.join(OUT_API_DIR, 'sessions', sessionId, 'exchanges', `${seq}.json`),
          {
            id: exchangeId,
            sequence_id: seq,
            provider,
            model,
            system_prompt_key: systemPromptKey,
            usage,
            tool_names: toolNames,
            pair: {
              request: request ? { ...request, type: 'request', request_id: exchangeId } : null,
              response: response ? { ...response, type: 'response' } : null,
            },
          }
        );
      }

      const startMs = Date.parse(meta.started_at || firstTs || '') || 0;
      const endMs = Date.parse(meta.ended_at || meta.last_activity_at || lastTs || '') || startMs;
      const durationMs = Math.max(0, endMs - startMs);

      sessionSummaries.push({
        id: sessionId,
        timestamp: meta.started_at || firstTs || new Date().toISOString(),
        request_count: exchanges.length,
        total_latency_ms: totalLatency,
        total_tokens: totalTokens,
        duration_ms: durationMs,
        failed_count: failedCount,
        agent: meta.agent ?? null,
        external_session_id: meta.external_session_id ?? null,
        status: meta.status || 'closed',
        capture_mode: meta.capture_mode || 'auto',
        session_note: annotations?.session_note || '',
      });

      writeJson(path.join(OUT_API_DIR, 'sessions', sessionId, 'overview.json'), {
        id: sessionId,
        exchanges,
      });
      writeJson(
        path.join(OUT_API_DIR, 'sessions', sessionId, 'annotations.json'),
        annotations || { session_note: '', requests: {} }
      );
    }
  }

  sessionSummaries.sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
  writeJson(path.join(OUT_API_DIR, 'sessions.json'), sessionSummaries);
  writeJson(path.join(OUT_API_DIR, 'status.json'), {
    output_dir: 'static-showcase',
    is_default_output_dir: false,
    has_sessions: sessionSummaries.length > 0,
    active: false,
    session_id: null,
    mode: 'static',
    active_sessions: [],
    version: 'showcase',
    commit: null,
  });

  console.log(
    `Generated static API for ${sessionSummaries.length} session(s) in ${path.relative(ROOT, OUT_API_DIR)}`
  );
}

buildSiteIndex();
