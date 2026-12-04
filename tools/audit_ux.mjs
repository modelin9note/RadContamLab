// 가독성·조작성·응답 속도 진단 (헤드리스 Chrome). 눈으로 보는 대신 화면의 실제 계산값(글자 크기, 명암비, 터치 영역, 잘림, 넘침)을 잰다.
// 실행: node tools/audit_ux.mjs [--site=<폴더>] [--json=<파일>] [--themes=all] [--strict]
//   --site    진단할 사이트 폴더 (기본: 이 프로젝트). 예) --site=../RadContamLab_v2.0  ← 개선 전 값과 비교할 때
//   --themes  all 이면 7개 테마 전부, 기본은 light·dark
//   --strict  기준 미달 항목이 하나라도 있으면 종료 코드 1
import fs from 'node:fs';
import path from 'node:path';
import { root, sleep, startServer, startChrome } from './cdp.mjs';

const arg = k => (process.argv.find(a => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=');
const has = k => process.argv.includes(`--${k}`);
const site = arg('site') ? path.resolve(process.cwd(), arg('site')) : root;
const THEMES = arg('themes') === 'all' ? ['light', 'dark', 'contrast', 'sepia', 'blueprint', 'forest'] : ['light', 'dark'];
const VIEWS = ['main', 'mda', 'converter', 'scenario', 'spatial', 'uncertainty', 'calibration', 'air', 'iso7503', 'report', 'guide'];
const WIDTHS = [[360, 740], [390, 844], [768, 1024], [1366, 900]];

/* 기준값 — 근거: WCAG 2.2 (1.4.3 명암비 4.5:1, 큰 글자 3:1 / 2.5.8 터치 영역 최소 24px, 권장 44px), iOS 는 입력 글자 16px 미만이면 화면을 확대한다 */
const LIMIT = { minFont: 12, minFontSub: 11, contrast: 4.5, contrastLarge: 3, tap: 44, tapHard: 36, inputFont: 16 }; // 첨자(sub·sup)는 11px

/** 페이지 안에서 실행되는 측정 함수 */
const MEASURE = `((scopeSel, LIMIT) => {
  const scope = document.querySelector(scopeSel) || document.body;
  const W = innerWidth, mobile = W < 821;
  const parse = c => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const anyColor = c => { let p = parse(c); if (p) return p; cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 }; };
  const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(c.r) + .7152 * f(c.g) + .0722 * f(c.b); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  /** 배경: 조상으로 올라가며 반투명 색을 겹친다. 그라디언트는 첫 색상 정지점들의 평균으로 근사한다. */
  const bgOf = el => { const layers = []; for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); let c = anyColor(cs.backgroundColor); if (cs.backgroundImage && cs.backgroundImage.includes('gradient')) { const cols = (cs.backgroundImage.match(/(rgba?\\([^)]+\\)|color\\([^)]+\\)|oklab\\([^)]+\\))/g) || []).map(anyColor).filter(x => x && x.a > .5); if (cols.length) c = { r: cols.reduce((s, x) => s + x.r, 0) / cols.length, g: cols.reduce((s, x) => s + x.g, 0) / cols.length, b: cols.reduce((s, x) => s + x.b, 0) / cols.length, a: 1 }; } if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } } let base = { r: 255, g: 255, b: 255, a: 1 }; for (let i = layers.length - 1; i >= 0; i--) base = over(layers[i], base); return base; };
  const visible = el => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) return false; for (let n = el; n && n !== document.body; n = n.parentElement) { if (n.hidden) return false; const c = getComputedStyle(n); if (c.display === 'none' || c.visibility === 'hidden') return false; if (n.tagName === 'DETAILS' && !n.open && !(el.closest('summary') && el.closest('summary').parentElement === n)) return false; } return true; };
  const name = el => { const id = el.id ? '#' + el.id : ''; const cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : ''; return el.tagName.toLowerCase() + id + cls; };
  const sample = el => (el.textContent || el.value || el.getAttribute('aria-label') || '').trim().replace(/\\s+/g, ' ').slice(0, 28);
  const out = { small: [], contrast: [], tap: [], inputFont: [], clipped: [], overflow: [], scrollers: [], docW: document.documentElement.scrollWidth, W, texts: 0, taps: 0, fontHist: {} };
  const seenSmall = new Set(), seenC = new Set();
  // 1) 글자 크기 · 명암비 — 직접 텍스트 노드를 가진 요소만
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  const done = new Set();
  for (let node; (node = walker.nextNode());) {
    if (!node.nodeValue.trim()) continue; const el = node.parentElement; if (!el || done.has(el)) continue; done.add(el);
    if (['SCRIPT', 'STYLE', 'OPTION', 'NOSCRIPT'].includes(el.tagName) || !visible(el)) continue;
    const cs = getComputedStyle(el), fs = parseFloat(cs.fontSize); out.texts++;
    const bucket = fs < 11 ? '<11' : fs < 12 ? '11' : fs < 13 ? '12' : fs < 14 ? '13' : fs < 16 ? '14-15' : fs < 20 ? '16-19' : '20+'; out.fontHist[bucket] = (out.fontHist[bucket] || 0) + 1;
    const min = /^(SUB|SUP)$/.test(el.tagName) ? LIMIT.minFontSub : LIMIT.minFont;
    if (fs < min - .01) { const k = name(el) + fs; if (!seenSmall.has(k)) { seenSmall.add(k); out.small.push({ el: name(el), px: +fs.toFixed(1), text: sample(el) }); } }
    const fg0 = anyColor(cs.color), bg = bgOf(el), fg = over({ ...fg0, a: fg0.a * (+cs.opacity || 1) }, bg);
    let eff = +cs.opacity; for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) eff *= +getComputedStyle(n).opacity; // 흐리게 처리된 영역(비활성)은 따로 표시
    const rt = ratio(over({ ...fg0, a: fg0.a * eff }, bg), bg), large = fs >= 24 || (fs >= 18.66 && +cs.fontWeight >= 700), need = large ? LIMIT.contrastLarge : LIMIT.contrast;
    const disabled = el.closest(':disabled,[aria-disabled=true],.iso-off') !== null;
    if (rt < need - .005 && !disabled) { const k = name(el) + Math.round(rt * 10); if (!seenC.has(k)) { seenC.add(k); out.contrast.push({ el: name(el), ratio: +rt.toFixed(2), need, px: +fs.toFixed(1), text: sample(el) }); } }
  }
  // 2) 터치 영역 · 입력 글자 크기
  for (const el of scope.querySelectorAll('button,a[href],input,select,textarea,summary,[role=button],[tabindex]:not([tabindex="-1"])')) {
    if (!visible(el) || el.disabled) continue; const r = el.getBoundingClientRect(); out.taps++;
    let w = r.width, h = r.height; const lab = el.closest('label'); // 체크박스·라디오는 감싼 label 이 터치 영역
    if ((el.type === 'checkbox' || el.type === 'radio') && lab) { const lr = lab.getBoundingClientRect(); w = lr.width; h = lr.height; }
    if (el.type === 'range') h = Math.max(h, 28);
    const inlineLink = el.tagName === 'A' && getComputedStyle(el).display === 'inline'; // 문장 속 링크는 WCAG 2.5.8 예외
    if (mobile && !inlineLink && (h < LIMIT.tap - .5 || w < LIMIT.tap - .5)) out.tap.push({ el: name(el), w: Math.round(w), h: Math.round(h), hard: h < LIMIT.tapHard || w < LIMIT.tapHard, text: sample(el) });
    if (mobile && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && !['checkbox', 'radio', 'range', 'file', 'button', 'submit'].includes(el.type)) { const fs = parseFloat(getComputedStyle(el).fontSize); if (fs < LIMIT.inputFont - .01) out.inputFont.push({ el: name(el), px: +fs.toFixed(1) }); }
  }
  // 3) 잘린 글자(말줄임) · 화면 밖으로 나간 요소 · 가로 스크롤 영역
  for (const el of scope.querySelectorAll('*')) {
    if (!visible(el)) continue; const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    if ((cs.overflowX === 'hidden' || cs.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1 && el.childElementCount <= 1 && (el.textContent || '').trim()) out.clipped.push({ el: name(el), need: el.scrollWidth, has: el.clientWidth, text: sample(el) });
    if (el.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'file', 'hidden'].includes(el.type) && el.value && el.scrollWidth > el.clientWidth + 1) out.clipped.push({ el: name(el), need: el.scrollWidth, has: el.clientWidth, text: el.value.slice(0, 20) }); // 입력값이 칸보다 길어 잘림
    const inScroller = (() => { for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) { const o = getComputedStyle(n).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return true; } return false; })();
    if (!inScroller && (r.right > W + 1 || r.left < -1) && cs.position !== 'fixed') out.overflow.push({ el: name(el), left: Math.round(r.left), right: Math.round(r.right) });
    if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 2) out.scrollers.push({ el: name(el), need: el.scrollWidth, has: el.clientWidth });
  }
  return out;
})`;

const { server, base } = await startServer(site);
const chrome = await startChrome();
const report = { site: path.relative(process.cwd(), site) || '.', when: new Date().toISOString(), limit: LIMIT, pages: [], perf: {} };
const totals = { small: 0, contrast: 0, tapHard: 0, tapSoft: 0, inputFont: 0, clipped: 0, overflow: 0, docOverflow: 0 };
const worst = { small: new Map(), contrast: new Map(), tap: new Map(), inputFont: new Map(), clipped: new Map(), overflow: new Map() };
const note = (kind, key, info) => { const m = worst[kind]; if (!m.has(key)) m.set(key, { n: 0, ...info }); m.get(key).n++; };
function tally(label, r) {
  const hard = r.tap.filter(x => x.hard).length;
  totals.small += r.small.length; totals.contrast += r.contrast.length; totals.tapHard += hard; totals.tapSoft += r.tap.length - hard; totals.inputFont += r.inputFont.length; totals.clipped += r.clipped.length; totals.overflow += r.overflow.length; if (r.docW > r.W) totals.docOverflow++;
  for (const x of r.small) note('small', `${x.el} ${x.px}px`, { ex: x.text, where: label });
  for (const x of r.contrast) note('contrast', `${x.el} ${x.ratio}:1 (${x.px}px)`, { ex: x.text, where: label });
  for (const x of r.tap) note('tap', `${x.el} ${x.w}×${x.h}${x.hard ? ' !' : ''}`, { ex: x.text, where: label });
  for (const x of r.inputFont) note('inputFont', `${x.el} ${x.px}px`, { where: label });
  for (const x of r.clipped) note('clipped', `${x.el} ${x.has}/${x.need}`, { ex: x.text, where: label });
  for (const x of r.overflow) note('overflow', `${x.el} ${x.left}..${x.right}`, { where: label });
  report.pages.push({ label, texts: r.texts, taps: r.taps, small: r.small.length, contrast: r.contrast.length, tapHard: hard, tapSoft: r.tap.length - hard, inputFont: r.inputFont.length, clipped: r.clipped.length, overflow: r.overflow.length, docW: r.docW, W: r.W, scrollers: r.scrollers, fontHist: r.fontHist });
}

try {
  const p = await chrome.openPage();
  const measure = scope => p.eval(`${MEASURE}(${JSON.stringify(scope)}, ${JSON.stringify(LIMIT)})`);
  const hasPortalGate = fs.readFileSync(path.join(site, 'index.html'), 'utf8').includes('id="authGate"') || fs.readFileSync(path.join(site, 'index.html'), 'utf8').includes('id="gate"');

  /* ---------- 계산기: 화면 × 폭 × 테마 ---------- */
  await p.size(390, 844); await p.goto(`${base}/lab/index.html`);
  for (const [w, h] of WIDTHS) {
    await p.size(w, h);
    // 잠금 화면
    await p.eval(`document.documentElement.classList.remove('gm-unlocked'); true`); await sleep(60);
    tally(`lab 잠금화면 @${w} light`, await measure('#authGate'));
    await p.eval(`document.documentElement.classList.add('gm-unlocked'); true`);
    for (const theme of THEMES) {
      await p.eval(`settings.theme = ${JSON.stringify(theme)}; applyTheme(); true`); await sleep(80);
      for (const v of VIEWS) {
        if (!(await p.eval(`!!document.getElementById('view-${v}')`))) continue;
        await p.eval(`viewSelect(${JSON.stringify(v)}); document.querySelectorAll('#view-${v} details').forEach(d => d.open = true); true`); await sleep(160);
        tally(`lab ${v} @${w} ${theme}`, await measure('#appShell'));
      }
    }
    if (w < 821) {
      await p.eval(`settings.theme = 'light'; applyTheme(); viewSelect('main'); true`);
      for (const sheet of ['mobileMenu', 'mobileSettings']) {
        await p.eval(`(() => { const b = ${sheet === 'mobileMenu' ? `document.querySelector('[data-mobile-sheet="menu"]')` : `document.getElementById('btnSettingsMobile')`}; b.click(); return true; })()`); await sleep(120);
        tally(`lab ${sheet} @${w} light`, await measure('#' + sheet));
        await p.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); true`); await sleep(60);
      }
    }
  }
  /* ---------- 글자 크기를 키운 상태(20px)에서도 넘치거나 잘리지 않는지 ---------- */
  if (await p.eval(`parseFloat(getComputedStyle(document.documentElement).fontSize) === 16 && (settings.fontSize = 20, applyTheme(), parseFloat(getComputedStyle(document.documentElement).fontSize) === 20)`)) {
    for (const [w, h] of [[360, 740], [390, 844]]) {
      await p.size(w, h);
      for (const v of VIEWS) {
        if (!(await p.eval(`!!document.getElementById('view-${v}')`))) continue;
        await p.eval(`viewSelect(${JSON.stringify(v)}); document.querySelectorAll('#view-${v} details').forEach(d => d.open = true); true`); await sleep(160);
        tally(`lab ${v} @${w} 글자20`, await measure('#appShell'));
      }
    }
  }
  await p.eval(`settings.fontSize = 16; settings.theme = 'system'; applyTheme(); true`);
  /* ---------- 안내서 · 통합 홈 ---------- */
  for (const [w, h] of [[390, 844], [1366, 900]]) {
    await p.size(w, h);
    await p.goto(`${base}/lab/manual.html`);
    await p.eval(`document.body.classList.remove('locked'); const g = document.getElementById('manualGate'); if (g) g.hidden = true; document.documentElement.classList.add('gm-unlocked'); true`); await sleep(80);
    tally(`manual @${w} light`, await measure('body'));
    await p.goto(`${base}/index.html`);
    if (hasPortalGate) tally(`portal 잠금화면 @${w} light`, await measure('body'));
    await p.eval(`document.documentElement.classList.add('gm-unlocked'); true`); await sleep(80);
    tally(`portal @${w} light`, await measure('body'));
    await p.scheme('dark'); await sleep(80);
    tally(`portal @${w} dark`, await measure('body'));
    await p.scheme('light');
  }

  /* ---------- 응답 속도 ---------- */
  await p.size(390, 844);
  const cdpPerf = async () => Object.fromEntries((await p.S('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
  await p.S('Performance.enable');
  await p.goto(`${base}/lab/index.html`);
  const nav = await p.eval(`(() => { const n = performance.getEntriesByType('navigation')[0]; return { dcl: n.domContentLoadedEventEnd, load: n.loadEventEnd, transfer: n.transferSize, decoded: n.decodedBodySize, dom: document.getElementsByTagName('*').length }; })()`);
  const m0 = await cdpPerf();
  report.perf.load = { domContentLoaded_ms: +nav.dcl.toFixed(1), load_ms: +nav.load.toFixed(1), html_bytes: nav.decoded, dom_nodes: nav.dom, script_ms: +(m0.ScriptDuration * 1000).toFixed(1), layout_ms: +(m0.LayoutDuration * 1000).toFixed(1), style_ms: +(m0.RecalcStyleDuration * 1000).toFixed(1), heap_mb: +(m0.JSHeapUsedSize / 1048576).toFixed(1) };
  await p.eval(`document.documentElement.classList.add('gm-unlocked'); true`);
  /** 입력 1회 → 계산·화면 갱신(동기) 시간과 다음 화면 그리기까지의 시간 */
  const typing = (view, sel, values) => p.eval(`(async () => { viewSelect(${JSON.stringify(view)}); await new Promise(r => setTimeout(r, 120)); const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const keep = el.value; const sync = [], paint = []; for (const v of ${JSON.stringify(values)}) { const t0 = performance.now(); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); const t1 = performance.now(); document.body.offsetHeight; await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); sync.push(t1 - t0); paint.push(performance.now() - t0); } el.value = keep; el.dispatchEvent(new Event('input', { bubbles: true })); const med = a => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)]; return { n: sync.length, sync_med: +med(sync).toFixed(2), sync_max: +Math.max(...sync).toFixed(2), frame_med: +med(paint).toFixed(1), frame_max: +Math.max(...paint).toFixed(1) }; })()`);
  const vals = Array.from({ length: 30 }, (_, i) => String(100 + i * 7));
  report.perf.input = {
    'main · 총계수율': await typing('main', '#grossCpm', vals),
    'mda · 총계수율(그래프 2개 다시 그림)': await typing('mda', '#targetMdc', vals.map(v => String(+v / 500))),
    'scenario · 선원 방사능(지도 다시 그림)': await typing('scenario', '[data-key="sourceA"]', vals),
    'uncertainty · 효율 불확도': await typing('uncertainty', '[data-key="effUnc"]', vals.map(v => String(+v / 20))),
    'air · 첫 입력칸': await typing('air', '#view-air input[type=number]', vals),
    'iso7503 · 총계수율': await typing('iso7503', '#view-iso7503 [data-iso="direct.gross"]', vals),
    'converter · 변환값': await typing('converter', '#ucValue', vals)
  };
  report.perf.viewSwitch = await p.eval(`(async () => { const out = {}; for (const v of ${JSON.stringify(VIEWS)}) { const t0 = performance.now(); viewSelect(v); document.body.offsetHeight; await new Promise(r => setTimeout(r, 60)); await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); out[v] = +(performance.now() - t0 - 60).toFixed(1); } return out; })()`);
  report.perf.monteCarlo_ms = await p.eval(`(() => { viewSelect('uncertainty'); const t0 = performance.now(); document.getElementById('btnRunMC').click(); return +(performance.now() - t0).toFixed(1); })()`);
  // 보급형 휴대폰 가정: CPU 를 4배 느리게 한 상태에서 다시 잰다
  await p.S('Emulation.setCPUThrottlingRate', { rate: 4 });
  report.perf.slowCpu = {
    'main · 총계수율': await typing('main', '#grossCpm', vals),
    'mda · 목표 MDC(그래프 2개)': await typing('mda', '#targetMdc', vals.map(v => String(+v / 500))),
    'air · 첫 입력칸': await typing('air', '#view-air input[type=number]', vals),
    'iso7503 · 총계수율': await typing('iso7503', '#view-iso7503 [data-iso="direct.gross"]', vals)
  };
  await p.S('Emulation.setCPUThrottlingRate', { rate: 1 });
  report.perf.errors = p.errors.slice(0, 5);
  await p.close();
} finally { await chrome.stop(); server.close(); }

report.totals = totals;
report.worst = Object.fromEntries(Object.entries(worst).map(([k, m]) => [k, [...m.entries()].sort((a, b) => b[1].n - a[1].n).map(([key, v]) => ({ key, ...v }))]));
const top = (kind, n = 14) => [...worst[kind].entries()].sort((a, b) => b[1].n - a[1].n).slice(0, n).map(([k, v]) => `   ${String(v.n).padStart(4)}×  ${k}${v.ex ? `  “${v.ex}”` : ''}  [${v.where}]`).join('\n');
console.log(`가독성·조작성 진단 — ${report.site}  (화면 ${report.pages.length}개 조합)`);
console.log(`\n■ 글자 크기 ${LIMIT.minFont}px 미만: ${totals.small}건 (종류 ${worst.small.size})\n${top('small')}`);
console.log(`\n■ 명암비 미달(4.5:1, 큰 글자 3:1): ${totals.contrast}건 (종류 ${worst.contrast.size})\n${top('contrast')}`);
console.log(`\n■ 모바일 터치 영역: ${LIMIT.tapHard}px 미만 ${totals.tapHard}건 · ${LIMIT.tap}px 미만 ${totals.tapSoft}건 (종류 ${worst.tap.size})\n${top('tap')}`);
console.log(`\n■ 모바일 입력칸 글자 16px 미만(iOS 자동 확대): ${totals.inputFont}건\n${top('inputFont', 8)}`);
console.log(`\n■ 잘린 글자: ${totals.clipped}건 (종류 ${worst.clipped.size})\n${top('clipped', 10)}`);
console.log(`\n■ 화면 밖으로 나간 요소: ${totals.overflow}건 · 문서 가로 넘침 ${totals.docOverflow}개 화면\n${top('overflow', 8)}`);
const sc = new Map(); for (const pg of report.pages) for (const s of pg.scrollers) if (pg.W < 821) { const k = `${s.el}`; if (!sc.has(k)) sc.set(k, { n: 0, need: s.need, has: s.has, where: pg.label }); sc.get(k).n++; }
console.log(`\n■ 모바일에서 가로 스크롤이 필요한 영역: ${sc.size}종\n${[...sc.entries()].slice(0, 12).map(([k, v]) => `   ${String(v.n).padStart(4)}×  ${k}  ${v.has}/${v.need}px  [${v.where}]`).join('\n')}`);
console.log(`\n■ 응답 속도\n   로드: ${JSON.stringify(report.perf.load)}`);
for (const [k, v] of Object.entries(report.perf.input)) console.log(`   입력 ${k}: ${v ? `계산·갱신 중앙 ${v.sync_med} ms / 최대 ${v.sync_max} ms · 화면 반영 중앙 ${v.frame_med} ms / 최대 ${v.frame_max} ms` : '대상 없음'}`);
for (const [k, v] of Object.entries(report.perf.slowCpu || {})) console.log(`   [CPU 4배 느림] 입력 ${k}: ${v ? `계산·갱신 중앙 ${v.sync_med} ms / 최대 ${v.sync_max} ms` : '대상 없음'}`);
console.log(`   화면 전환(ms): ${JSON.stringify(report.perf.viewSwitch)}\n   Monte Carlo 5000회: ${report.perf.monteCarlo_ms} ms\n   오류: ${report.perf.errors.length ? report.perf.errors.join(' | ') : '없음'}`);
if (arg('json')) { fs.writeFileSync(path.resolve(process.cwd(), arg('json')), JSON.stringify(report, null, 1)); console.log(`\n자세한 결과: ${arg('json')}`); }
const failed = totals.small + totals.contrast + totals.tapHard + totals.inputFont + totals.overflow + totals.docOverflow;
if (has('strict')) process.exit(failed ? 1 : 0);
