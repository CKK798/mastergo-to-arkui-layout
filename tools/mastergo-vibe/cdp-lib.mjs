export async function attach(wsUrl) {
  const target = new URL(wsUrl);
  if (target.protocol !== 'ws:' || target.hostname !== '127.0.0.1' || target.port !== '9222') {
    throw new Error('Expected a WebSocket on the local CDP endpoint');
  }
  const ws = new WebSocket(target);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('CDP WebSocket connection timed out'));
    }, 5000);
    ws.onopen = () => { clearTimeout(timer); resolve(); };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('CDP WebSocket connection failed')); };
  });
  let id = 0;
  const pending = new Map();
  ws.onclose = () => {
    for (const request of pending.values()) request.rej(new Error('CDP WebSocket closed'));
    pending.clear();
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
    }
  };
  const send = (method, params = {}, timeoutMs = 25000) => new Promise((res, rej) => {
    const mid = ++id;
    const timer = setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); rej(new Error('CDP_TIMEOUT ' + method)); } }, timeoutMs);
    pending.set(mid, {
      res: (v) => { clearTimeout(timer); res(v); },
      rej: (e) => { clearTimeout(timer); rej(e); }
    });
    try { ws.send(JSON.stringify({ id: mid, method, params })); } catch (e) { pending.delete(mid); clearTimeout(timer); rej(e); }
  });
  return { ws, send };
}

export async function newPage(url = 'about:blank') {
  const r = await fetch('http://127.0.0.1:9222/json/new?' + encodeURIComponent(url), {
    method: 'PUT', signal: AbortSignal.timeout(5000), redirect: 'error',
  });
  if (!r.ok) throw new Error('newPage failed: ' + r.status);
  return r.json();
}

export async function listPages() {
  const r = await fetch('http://127.0.0.1:9222/json/list', {
    signal: AbortSignal.timeout(3000), redirect: 'error',
  });
  if (!r.ok) throw new Error('CDP target listing failed');
  const targets = await r.json();
  if (!Array.isArray(targets)) throw new Error('Invalid CDP target list');
  return targets;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function evalJs(send, expression, awaitPromise = true) {
  const res = await send('Runtime.evaluate', {
    expression,
    awaitPromise,
    returnByValue: true,
    timeout: 30000
  });
  if (res.exceptionDetails) throw new Error('JS exception: ' + JSON.stringify(res.exceptionDetails).slice(0, 800));
  return res.result ? res.result.value : undefined;
}
