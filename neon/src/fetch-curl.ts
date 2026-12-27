import { spawn } from 'node:child_process';

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MAX_BODY_BYTES = 12 * 1024 * 1024;

function headersToRecord(h: RequestInit['headers']): Record<string, string> {
  const out: Record<string, string> = {};
  if (!h) return out;
  if (h instanceof Headers) {
    h.forEach((v, k) => {
      out[k] = v;
    });
    return out;
  }
  if (Array.isArray(h)) {
    for (const [k, v] of h) out[k] = v;
    return out;
  }
  return { ...(h as Record<string, string>) };
}

function abortError(): Error {
  const err = new Error('This operation was aborted');
  err.name = 'AbortError';
  return err;
}

interface ParsedCurl {
  status: number;
  statusText: string;
  headers: Headers;
  body: Buffer;
}

function parseCurlOutput(buf: Buffer, method: string): ParsedCurl | null {
  let offset = 0;
  let status = 0;
  let statusText = '';
  let headers: Headers | null = null;
  while (offset < buf.length && buf.subarray(offset, offset + 5).toString('latin1') === 'HTTP/') {
    const end = buf.indexOf('\r\n\r\n', offset);
    if (end === -1) return null;
    const lines = buf.subarray(offset, end).toString('latin1').split('\r\n');
    const m = /^HTTP\/[\d.]+ (\d{3})\s*(.*)$/.exec(lines[0]);
    if (!m) return null;
    const code = parseInt(m[1], 10);
    const hs = new Headers();
    for (const line of lines.slice(1)) {
      const i = line.indexOf(':');
      if (i <= 0) continue;
      hs.append(line.slice(0, i).trim(), line.slice(i + 1).trim());
    }
    offset = end + 4;
    if (code >= 100 && code < 200) continue;
    status = code;
    statusText = m[2];
    headers = hs;
    if (!/^HTTP\/[\d.]+ \d{3}/.test(buf.subarray(offset, offset + 16).toString('latin1'))) break;
  }
  if (!headers || !status) return null;
  const noBody = method === 'HEAD' || status === 204 || status === 304;
  return { status, statusText, headers, body: noBody ? Buffer.alloc(0) : buf.subarray(offset) };
}

export function curlFetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
  const url = typeof input === 'string' ? input : input.href;
  const method = (init.method || 'GET').toUpperCase();
  const headers = headersToRecord(init.headers);
  const lower = new Set(Object.keys(headers).map((k) => k.toLowerCase()));
  const follow = init.redirect !== 'manual';
  const args = ['-sS', '--compressed', '--proto', '=http,https', '--connect-timeout', '8', '--max-time', '25'];
  if (follow) args.push('-L', '--max-redirs', '10');
  const uaKey = Object.keys(headers).find((k) => k.toLowerCase() === 'user-agent');
  args.push('-A', uaKey ? headers[uaKey] : DEFAULT_UA);
  for (const [k, v] of Object.entries(headers)) {
    const lk = k.toLowerCase();
    if (lk === 'user-agent' || lk === 'content-length' || lk === 'accept-encoding' || lk === 'host' || lk === 'connection') {
      continue;
    }
    args.push('-H', `${k}: ${v}`);
  }
  if (!lower.has('accept')) args.push('-H', 'Accept: */*');
  if (!lower.has('accept-language')) args.push('-H', 'Accept-Language: es-MX,es;q=0.9,en;q=0.8');
  let bodyBuf: Buffer | null = null;
  if (init.body != null) {
    if (typeof init.body === 'string') bodyBuf = Buffer.from(init.body);
    else if (init.body instanceof Uint8Array) bodyBuf = Buffer.from(init.body);
    else if (init.body instanceof URLSearchParams) bodyBuf = Buffer.from(init.body.toString());
    else bodyBuf = Buffer.from(String(init.body));
  }
  if (method === 'HEAD') args.push('--head');
  else args.push('-X', method);
  if (bodyBuf) args.push('--data-binary', '@-');
  args.push('-D', '-', '--', url);

  const started = Date.now();
  const debug = !!process.env.NEON_DEBUG;
  const logDebug = (status: string) => {
    if (debug) console.error(`[curl] ${method} ${url} -> ${status} (${Date.now() - started}ms)`);
  };

  return new Promise<Response>((resolve, reject) => {
    if (init.signal?.aborted) return reject(abortError());
    const child = spawn('curl', args, { stdio: ['pipe', 'pipe', 'ignore'] });
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      init.signal?.removeEventListener('abort', onAbort);
      fn();
    };
    const onAbort = () => {
      try {
        child.kill('SIGKILL');
      } catch {}
      logDebug('aborted');
      finish(() => reject(abortError()));
    };
    init.signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        try {
          child.kill('SIGKILL');
        } catch {}
        finish(() => reject(new Error('Respuesta demasiado grande')));
        return;
      }
      chunks.push(chunk);
    });
    child.on('error', (err) => {
      logDebug('spawn error');
      finish(() => reject(err));
    });
    child.on('close', (code) => {
      if (code !== 0) {
        logDebug('exit ' + code);
        return finish(() => reject(new Error('curl exit ' + code)));
      }
      const parsed = parseCurlOutput(Buffer.concat(chunks), method);
      if (!parsed) {
        logDebug('bad output');
        return finish(() => reject(new Error('Respuesta inválida de curl')));
      }
      logDebug(parsed.status + ' ' + parsed.body.length + 'B');
      const body = parsed.body.length ? new Uint8Array(parsed.body) : null;
      finish(() => resolve(new Response(body, { status: parsed.status, statusText: parsed.statusText, headers: parsed.headers })));
    });
    if (bodyBuf) child.stdin.write(bodyBuf);
    child.stdin.end();
  });
}
