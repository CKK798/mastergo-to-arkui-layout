import { readFileSync } from 'node:fs';
import path from 'node:path';

function browserEndpoint(userDataDir) {
  let contents;
  try {
    contents = readFileSync(path.join(userDataDir, 'DevToolsActivePort'), 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    throw new Error('未找到 DevToolsActivePort。请核对用户数据根目录，并确认该浏览器已开启远程调试。');
  }
  const [port, socketPath] = contents.trim().split(/\r?\n/);
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535 ||
      !/^\/devtools\/browser\/[a-zA-Z0-9_-]+$/.test(socketPath ?? '')) {
    throw new Error('DevToolsActivePort 未提供有效的本机浏览器调试端点。');
  }
  return { port: Number(port), url: 'ws://127.0.0.1:' + port + socketPath };
}

async function attach(wsUrl, port, kind, waitMs = 5000) {
  const target = new URL(wsUrl);
  if (target.protocol !== 'ws:' || !['127.0.0.1', 'localhost'].includes(target.hostname) ||
      Number(target.port || 80) !== port || target.username || target.password || target.search || target.hash ||
      !new RegExp('^/devtools/' + kind + '/[a-zA-Z0-9_-]+$').test(target.pathname)) {
    throw new Error('Expected a WebSocket on the authorized local CDP endpoint');
  }
  target.hostname = '127.0.0.1';
  const ws = new WebSocket(target);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('CDP WebSocket 连接超时，请检查浏览器是否正在等待本次调试授权。'));
      ws.close();
    }, waitMs);
    const failed = () => {
      clearTimeout(timer);
      reject(new Error('CDP WebSocket 连接失败或浏览器拒绝了本次调试授权。'));
    };
    ws.onopen = () => { clearTimeout(timer); resolve(); };
    ws.onerror = failed;
    ws.onclose = failed;
  });
  let id = 0;
  const pending = new Map();
  ws.onclose = () => {
    for (const request of pending.values()) request.rej(new Error('CDP WebSocket closed'));
    pending.clear();
  };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
    }
  };
  const send = (method, params = {}, timeoutMs = 25000, sessionId) => new Promise((res, rej) => {
    const mid = ++id;
    const timer = setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); rej(new Error('CDP_TIMEOUT ' + method)); } }, timeoutMs);
    pending.set(mid, {
      res: v => { clearTimeout(timer); res(v); },
      rej: e => { clearTimeout(timer); rej(e); },
    });
    const message = { id: mid, method, params };
    if (sessionId) message.sessionId = sessionId;
    try { ws.send(JSON.stringify(message)); } catch (e) { pending.delete(mid); clearTimeout(timer); rej(e); }
  });
  return { ws, send };
}

async function cdpRequest(port, resource, options) {
  const response = await fetch('http://127.0.0.1:' + port + '/json/' + resource, {
    redirect: 'error', ...options,
  });
  if (!response.ok) throw new Error('CDP HTTP ' + response.status);
  return response.json();
}

export async function connectCdp(port, userDataDir) {
  if (userDataDir) {
    const endpoint = browserEndpoint(userDataDir);
    const browser = await attach(endpoint.url, endpoint.port, 'browser', 45000);
    return {
      port: endpoint.port,
      async listPages() {
        return (await browser.send('Target.getTargets', {}, 45000)).targetInfos;
      },
      async newPage(url) {
        return { ...(await browser.send('Target.createTarget', { url })), url };
      },
      async attachPage(tab) {
        const { sessionId } = await browser.send('Target.attachToTarget', { targetId: tab.targetId, flatten: true });
        if (!sessionId) throw new Error('CDP did not return a target session');
        return (method, params, timeoutMs) => browser.send(method, params, timeoutMs, sessionId);
      },
      close() { browser.ws.close(); },
    };
  }

  let page;
  return {
    port,
    async listPages() {
      const targets = await cdpRequest(port, 'list', { signal: AbortSignal.timeout(3000) });
      if (!Array.isArray(targets)) throw new Error('Invalid CDP target list');
      return targets;
    },
    newPage(url) {
      return cdpRequest(port, 'new?' + encodeURIComponent(url), { method: 'PUT', signal: AbortSignal.timeout(5000) });
    },
    async attachPage(tab) {
      page = await attach(tab.webSocketDebuggerUrl, port, 'page');
      return page.send;
    },
    close() { page?.ws.close(); },
  };
}

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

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
