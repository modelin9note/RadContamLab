// 시험 도구 공용 모듈: GitHub Pages 를 흉내 내는 로컬 서버 + 헤드리스 Chrome(DevTools Protocol) 연결. 외부 패키지 없음.
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const sleep = ms => new Promise(r => setTimeout(r, ms));

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.bin': 'application/octet-stream', '.md': 'text/markdown; charset=utf-8' };

/** GitHub Pages 흉내: 폴더는 index.html, 없는 경로는 404.html 을 404 상태로 돌려준다. siteRoot 를 바꾸면 다른 폴더도 시험할 수 있다. */
export async function startServer(siteRoot = root) {
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.join(siteRoot, p);
    if (!file.startsWith(siteRoot)) { res.writeHead(403).end(); return; }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) { if (!p.endsWith('/')) { res.writeHead(301, { Location: p + '/' }).end(); return; } file = path.join(file, 'index.html'); }
    if (!fs.existsSync(file)) { const nf = path.join(siteRoot, '404.html'); res.writeHead(404, { 'Content-Type': MIME['.html'] }).end(fs.existsSync(nf) ? fs.readFileSync(nf) : 'not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    if (req.method === 'HEAD') res.end(); else fs.createReadStream(file).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

export async function startChrome() {
  const CHROME = process.env.CHROME_PATH || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(p => fs.existsSync(p));
  if (!CHROME) { console.error('Chrome/Edge/Brave 를 찾지 못했습니다. CHROME_PATH 환경변수로 지정하세요.'); process.exit(2); }
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'radcontam-test-'));
  const dlDir = fs.mkdtempSync(path.join(os.tmpdir(), 'radcontam-dl-'));
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--disable-popup-blocking', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = ''; const to = setTimeout(() => reject(new Error('Chrome 시작 시간 초과')), 20000);
    chrome.stderr.on('data', d => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(to); resolve(m[1]); } });
    chrome.on('exit', c => reject(new Error('Chrome 종료: ' + c)));
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('DevTools 연결 실패')); });
  let seq = 0; const pending = new Map(), listeners = [];
  ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const { resolve, reject } = pending.get(m.id); pending.delete(m.id); m.error ? reject(new Error(m.error.message)) : resolve(m.result); } else if (m.method) for (const l of [...listeners]) l(m); };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dlDir, eventsEnabled: true });

  /** scheme: 'light' | 'dark' — 시스템 설정과 무관하게 같은 결과를 얻기 위해 항상 지정한다. context: true 면 저장소가 분리된 새 브라우저 컨텍스트(시크릿 창과 같음)에서 연다. */
  async function openPage({ scheme = 'light', context = false } = {}) {
    let browserContextId;
    if (context) browserContextId = (await send('Target.createBrowserContext')).browserContextId;
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const errors = [];
    const onMsg = m => {
      if (m.sessionId !== sessionId) return;
      if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(`${m.params.entry.text} ${m.params.entry.url || ''}`);
    };
    listeners.push(onMsg);
    const S = (method, params) => send(method, params, sessionId);
    await S('Page.enable'); await S('Runtime.enable'); await S('Log.enable');
    await S('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    const page = {
      errors, S, targetId, sessionId,
      /** 해시가 있는 주소는 about:blank 를 거쳐 새 문서로 연다(같은 문서 안 이동으로 처리되지 않게). */
      async goto(url, viaBlank = url.includes('#')) {
        if (viaBlank) await page.goto('about:blank', false);
        const loaded = new Promise(r => { const l = m => { if (m.sessionId === sessionId && m.method === 'Page.loadEventFired') { listeners.splice(listeners.indexOf(l), 1); r(); } }; listeners.push(l); });
        await S('Page.navigate', { url }); await Promise.race([loaded, sleep(15000)]); await sleep(150);
      },
      async eval(expression) { const r = await S('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; },
      async size(width, height = 800, mobile = width < 700) { await S('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile }); await S('Emulation.setTouchEmulationEnabled', { enabled: mobile }); await sleep(120); },
      async scheme(value) { await S('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] }); await sleep(60); },
      async shot(file, full = false) { const { data } = await S('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full }); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(data, 'base64')); },
      /** 실제 키 입력(글자) */
      async type(text) { for (const ch of text) { await S('Input.dispatchKeyEvent', { type: 'keyDown', text: ch, key: ch }); await S('Input.dispatchKeyEvent', { type: 'keyUp', key: ch }); } },
      async key(key, code = key, keyCode = { Enter: 13, Escape: 27, Tab: 9 }[key] || 0, modifiers = 0) { const base = { key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, modifiers }; await S('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base }); if (key === 'Enter') await S('Input.dispatchKeyEvent', { type: 'char', text: '\r', ...base }); await S('Input.dispatchKeyEvent', { type: 'keyUp', ...base }); },
      async close() { listeners.splice(listeners.indexOf(onMsg), 1); await send('Target.closeTarget', { targetId }); if (browserContextId) await send('Target.disposeBrowserContext', { browserContextId }).catch(() => {}); }
    };
    return page;
  }
  async function stop() {
    try { ws.close(); } catch (_) { /* noop */ }
    chrome.kill('SIGKILL'); await sleep(300);
    for (const d of [profile, dlDir]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) { /* 임시 폴더 */ } }
  }
  return { openPage, stop, dlDir, send };
}
