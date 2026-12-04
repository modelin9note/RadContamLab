// 브라우저 통합 검증 (헤드리스 Chrome + DevTools Protocol, 외부 패키지 없음)
// 실행: node tools/test_browser.mjs [--examples] [--shots] [--md]
//   GATE_PASSWORD=<접속 비밀번호> 를 주면 첫 화면에서 실제로 비밀번호를 쳐서 들어가는 시험까지 한다.
//   (비밀번호를 저장소에 적지 않기 위해 환경변수로만 받는다. 없으면 그 항목은 SKIP 으로 표시한다.)
//   --examples  examples/ 에 ISO 7503 내보내기 예제(CSV·JSON·MD·PNG·PDF)를 실제 버튼 동작으로 만든다
//   --shots     assets/ 에 화면 캡처를 저장한다
//   --md        결과를 Markdown 표로 출력한다
// 지침서(guide/)는 복호화하지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { root, sleep, startServer, startChrome } from './cdp.mjs';

const args = new Set(process.argv.slice(2));
const PASS = process.env.GATE_PASSWORD || '';
const results = [];
const t = (name, cond, detail = '') => { results.push({ name, state: cond ? 'PASS' : 'FAIL', detail: String(detail ?? '') }); };
const skip = (name, why) => { results.push({ name, state: 'SKIP', detail: why }); };
const close = (a, b, rel = 1e-7) => typeof a === 'number' && Math.abs(a - b) <= rel * Math.max(1e-12, Math.abs(a), Math.abs(b));

const { server, base: BASE } = await startServer();
const chrome = await startChrome();
const { openPage, dlDir } = chrome;
const unlock = p => p.eval(`document.documentElement.classList.add('gm-unlocked'); true`);
/** 가로 넘침 검사: 문서 폭과, 스크롤 컨테이너 밖에서 화면 오른쪽을 벗어나는 요소 */
const overflowJs = sel => `(() => { const W = innerWidth, bad = []; for (const el of document.querySelectorAll('${sel} *')) { const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue; if (el.closest('.tbl-wrap,.air-toolbar,.air-chart,.uc-scroll,.adv-shortcuts,.adv-chips,.uc-advanced-tabs,.mobile-presetstrip,pre,table')) continue; if (getComputedStyle(el).position === 'fixed') continue; if (r.right > W + 1 || r.left < -1) bad.push(el.tagName + '.' + el.className + ':' + Math.round(r.right)); } return { doc: document.documentElement.scrollWidth, W, bad: bad.slice(0, 5) }; })()`;
/** 글자색과 실제 배경색의 명암비 (반투명 배경은 조상과 겹쳐 계산) */
const contrastJs = sel => `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return 0; const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true }); const col = c => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 }; }; const over = (t, b) => ({ r: t.r * t.a + b.r * (1 - t.a), g: t.g * t.a + b.g * (1 - t.a), b: t.b * t.a + b.b * (1 - t.a), a: 1 }); const layers = []; for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const c = col(getComputedStyle(n).backgroundColor); if (c.a > 0) { layers.push(c); if (c.a >= 1) break; } } let bg = { r: 255, g: 255, b: 255, a: 1 }; for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg); const fg = over(col(getComputedStyle(el).color), bg); const L = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(c.r) + .7152 * f(c.g) + .0722 * f(c.b); }; const a = L(fg), b = L(bg); return +((Math.max(a, b) + .05) / (Math.min(a, b) + .05)).toFixed(2); })()`;

try {
  /* ===== A. 계산기 (http) ===== */
  const p = await openPage();
  await p.size(1366, 900);
  await p.goto(`${BASE}/lab/index.html`);
  t('A01 계산기 로드 · 스크립트 오류 없음', p.errors.length === 0, p.errors.join(' | '));
  t('A02 확인되지 않은 사용자에게는 잠금 화면만 보임', await p.eval(`!document.documentElement.classList.contains('gm-unlocked') && getComputedStyle(document.getElementById('authGate')).display !== 'none' && getComputedStyle(document.getElementById('appShell')).display === 'none'`));
  await unlock(p);
  t('A03 제목·머리글이 v2.1', await p.eval(`document.title.includes('2.1') && document.querySelector('header h1').textContent.includes('v2.1')`));
  const legacy = await p.eval(`(() => { const r = testSuite(); return { passed: r.passed, total: r.total }; })()`);
  t('A04 기존 내장 수치시험 전부 통과', legacy.passed === legacy.total && legacy.total >= 28, `${legacy.passed}/${legacy.total}`);
  const air = await p.eval(`(() => { const r = GM15AirTest.compute({}, {}); return { C: r.r.P.C, V: r.cal.volume, mdc: r.r.P.mdaAir }; })()`);
  t('A05 Air 모듈 기본 예제 유지 (C = 13.7174211 Bq/m³)', close(air.C, 13.7174211248, 1e-9) && close(air.V, 0.9) && close(air.mdc, 4.4296003982, 1e-9), JSON.stringify(air));
  const main = await p.eval(`({ A: lastResults.A, ad: lastResults.ad, mda: lastResults.m.MDA })`);
  t('A06 기존 계산 대시보드 유지 (10 Bq, 0.645 Bq/cm², MDA 3.252 Bq)', close(main.A, 10) && close(main.ad, 10 / 15.5) && close(main.mda, (3 + 4.65 * Math.sqrt(60)) / 12), JSON.stringify(main));
  t('A07 화면 11개(안내 화면 포함) · 왼쪽 메뉴 11개', await p.eval(`RC21.views().length === 11 && document.querySelectorAll('.sidebar .nav[data-view]').length === 11`), await p.eval(`RC21.views().join()`));

  // ISO 7503 화면
  await p.eval(`document.querySelector('.nav[data-view="iso7503"]').click(); true`); await sleep(80);
  t('B01 사이드바에서 ISO 7503 화면 열림', await p.eval(`document.getElementById('view-iso7503').classList.contains('active') && document.querySelectorAll('.view.active').length === 1 && document.querySelector('.nav[data-view="iso7503"]').classList.contains('active')`));
  let r = await p.eval(`(() => { const x = GM20Iso7503Test.reset(); return { d: x.direct.y, w: x.wipe.y, ds: x.direct.ystar, dd: x.direct.ydet, fixed: x.combined.fixed }; })()`);
  t('B02 기본 예제: 직접 0.645161 / 간접 0.5 Bq/cm²', close(r.d, 0.6451612903225806) && close(r.w, 0.5), JSON.stringify(r));
  t('B03 결정임계값·검출한계 기준값 일치', close(r.ds, 0.09687348766403316) && close(r.dd, 0.2140850725433585), JSON.stringify(r));
  t('B04 화면 표시값이 계산값과 일치', await p.eval(`document.getElementById('isoKDirect').textContent === '0.6452' && document.getElementById('isoKWipe').textContent === '0.5' && document.querySelectorAll('#isoResultCards .air-resultcard').length === 2`), await p.eval(`document.getElementById('isoKDirect').textContent`));
  t('B05 계산 단계 17행 × 2 표시', await p.eval(`document.querySelectorAll('#isoSteps .air-step').length`) === 34);
  const type = (path_, v) => p.eval(`(() => { const el = document.querySelector('#view-iso7503 [data-iso="${path_}"]'); el.value = ${JSON.stringify(String(v))}; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const pick = (path_, v) => p.eval(`(() => { const el = document.querySelector('#view-iso7503 [data-iso="${path_}"]'); el.value = ${JSON.stringify(String(v))}; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  const val = path_ => p.eval(`document.querySelector('#view-iso7503 [data-iso="${path_}"]').value`);
  const res = expr => p.eval(`(() => { const x = GM20Iso7503Test.results(); return ${expr}; })()`);
  await type('direct.gross', 300);
  t('B06 총계수율 300 cpm 입력 → 1.290323 Bq/cm²', close(await res('x.direct.y'), 4 / 3.1), await res('x.direct.y'));
  await pick('direct.entryMode', 'cps');
  t('B07 cpm → cps 전환: 수치 환산(5 / 1), 결과 불변', (await val('direct.gross')) === '5' && (await val('direct.background')) === '1' && close(await res('x.direct.y'), 4 / 3.1) && await p.eval(`document.querySelector('[data-iso-unit="direct"]').textContent === '(cps)'`));
  await pick('direct.entryMode', 'counts');
  t('B08 cps → counts 전환: 300 / 60 counts, 결과 불변', (await val('direct.gross')) === '300' && (await val('direct.background')) === '60' && close(await res('x.direct.y'), 4 / 3.1) && await res('x.direct.rates.isRaw'));
  await type('direct.gross', 300.5);
  t('B09 원시계수 비정수 → 입력 오류 표시', (await res('x.direct.valid')) === false && await p.eval(`document.getElementById('isoWarn').textContent.includes('계산 불가') && document.querySelector('#isoResultCards .air-pill.bad') !== null`));
  await p.eval(`GM20Iso7503Test.reset(); true`);
  await pick('direct.respMode', 'calfactor');
  t('B10 교정인자 입력 방식: 관련 칸만 표시', await p.eval(`document.querySelector('[data-iso="direct.calC"]').closest('label').hidden === false && document.querySelector('[data-iso="direct.effI"]').closest('label').hidden === true && getComputedStyle(document.querySelector('[data-iso="direct.effI"]').closest('label')).display === 'none'`));
  await type('direct.calC', 1 / 3.1);
  t('B11 C(A) = 1/(ε_i·W·ε_s) 입력 → 같은 결과', close(await res('x.direct.y'), 0.6451612903225806, 1e-9));
  await p.eval(`GM20Iso7503Test.reset(); true`);
  await type('limit', 0.04);
  t('B12 기준 0.04 Bq/cm²: 초과 판정 + 측정조건 부적합 + 필요 계수시간 안내', await res(`x.direct.verdict.code === 'bad' && x.direct.verdict.suitable === false && x.direct.tNeed > 60`) && await p.eval(`document.getElementById('isoResultCards').textContent.includes('시료 계수시간 약') && document.getElementById('isoKVerdict').textContent === '기준 초과'`));
  await type('limit', 4);
  t('B13 기준 4 Bq/cm²: 기준 미만(상한 포함)', await res(`x.direct.verdict.code === 'ok' && x.wipe.verdict.code === 'ok'`) && await p.eval(`document.querySelector('#isoResultCards .air-pill.ok') !== null`));
  await type('limit', '');
  await p.eval(`document.querySelector('[data-iso-effs="direct:0.25"]').click(); true`);
  t('B14 ε_s 0.25 버튼 → 오염도 2배', close(await res('x.direct.y'), 2 * 0.6451612903225806) && (await val('direct.effS')) === '0.25');
  await p.eval(`GM20Iso7503Test.reset(); true`);
  await p.eval(`(() => { const el = document.querySelector('[data-iso="useWipe"]'); el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  t('B15 간접법 끄기 → 계산 제외, 고착성 추정 숨김', (await res('x.wipe === null && x.combined === null')) && await p.eval(`document.getElementById('isoCombined').innerHTML === '' && document.getElementById('iso-wipe').classList.contains('iso-off')`));
  await p.eval(`GM20Iso7503Test.reset(); true`);
  await type('cal.gross', 101); await type('cal.background', 1); await type('cal.emission', 500); await type('cal.area', 31);
  t('B16 교정 도우미: ε_i = 100/(500×15.5/31) = 40 %', close(await res('x.cal.eff'), 0.4) && await p.eval(`document.getElementById('isoCalResult').textContent.includes('40')`));
  await type('direct.effI', 10); await p.eval(`document.getElementById('isoCalApply').click(); true`);
  t('B17 계산한 ε_i 적용 → 직접법에 반영', (await val('direct.effI')) === '40' && close(await res('x.direct.y'), 0.6451612903225806));
  await type('skin.coef', 2); await type('skin.hours', 3);
  t('B18 피부 참고 환산 = â × 계수 × 시간', close(await res('x.skin.dose'), (await res('x.direct.best')) * 6) && await p.eval(`document.getElementById('isoSkin').textContent.includes('μSv')`));
  await p.eval(`GM20Iso7503Test.reset(); GM20Iso7503Test.set({ direct: { gross: 999, effI: 77 } }); document.getElementById('isoCopyFromGM').click(); true`);
  r = await p.eval(`({ y: GM20Iso7503Test.results().direct.y, ad: lastResults.ad, mode: GM20Iso7503Test.state().direct.respMode })`);
  t('B19 계산 탭 GM 계수값 가져오기 → 대시보드 오염도와 일치', close(r.y, r.ad, 1e-9), JSON.stringify(r));
  await p.eval(`GM20Iso7503Test.reset(); true`);
  const ex = await p.eval(`({ md: GM20Iso7503Test.md(), csv: GM20Iso7503Test.csv(), json: GM20Iso7503Test.json(), html: GM20Iso7503Test.printHtml(), text: GM20Iso7503Test.text() })`);
  t('B20 Markdown 보고서: 요약표·수식·단계 포함', ex.md.includes('| 직접법 | 0.6452 Bq/cm²') && ex.md.includes('a#') && ex.md.includes('13 결정임계값') && ex.md.length > 2500, ex.md.length);
  t('B21 CSV: BOM + 핵심 수치', ex.csv.charCodeAt(0) === 0xFEFF && ex.csv.includes('detection_limit_Bq_cm2,0.21408507254') && ex.csv.includes('---METHOD---,wipe'));
  const j = JSON.parse(ex.json);
  t('B22 JSON: 입력·결과·메타 포함', close(j.results.direct.y, 0.6451612903225806) && j.inputs.direct.effI === 40 && j.meta.module_version === '2.0' && Array.isArray(j.notes));
  t('B23 인쇄용 보고서 HTML', ex.html.startsWith('<!doctype html>') && ex.html.includes('표면오염 평가 보고서') && ex.html.includes('0.6452 Bq/cm²') && ex.html.includes('</html>'));
  await p.eval(`GM20Iso7503Test.set({ sampleId: 'RT-01', direct: { gross: 240 } }); window.__j = GM20Iso7503Test.json(); GM20Iso7503Test.reset(); GM20Iso7503Test.load(JSON.parse(window.__j)); true`);
  t('B24 JSON 내보내기 → 불러오기 왕복', (await val('sampleId')) === 'RT-01' && close(await res('x.direct.y'), 3 / 3.1));
  t('B25 잘못된 JSON 거부', await p.eval(`(() => { try { GM20Iso7503Test.load({ g: {}, filters: {} }); return false; } catch (e) { return /ISO 7503/.test(e.message); } })()`));
  await p.eval(`GM20Iso7503Test.reset(); (() => { const el = document.getElementById('isoRemember'); el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); })(); true`);
  await type('sampleId', 'KEEP-7');
  await p.goto(`${BASE}/lab/index.html#iso7503`); await unlock(p);
  t('B26 자동 저장 켜면 새로고침 뒤 복원', (await val('sampleId')) === 'KEEP-7' && await p.eval(`document.getElementById('isoRemember').checked`));
  t('B27 주소 #iso7503 → 해당 화면 바로 열림', await p.eval(`document.getElementById('view-iso7503').classList.contains('active') && document.body.dataset.view === 'iso7503'`));
  await p.eval(`document.getElementById('isoForget').click(); true`);
  t('B28 저장 데이터 삭제', await p.eval(`localStorage.getItem('GM20_ISO7503_PROJECT_LOCAL_V1') === null`));
  await p.goto(`${BASE}/lab/index.html#air`); await unlock(p);
  t('B29 주소 #air 로 새로 열기 → 공기시료 화면, 표면오염은 예제로 복귀', await p.eval(`document.getElementById('view-air').classList.contains('active')`) && await p.eval(`GM20Iso7503Test.state().sampleId === 'SC-EXAMPLE-001'`));
  await p.eval(`location.hash = '#mda'; true`); await sleep(150);
  t('B29b 열린 상태에서 주소의 # 만 바꿔도 화면 전환', await p.eval(`document.getElementById('view-mda').classList.contains('active') && document.querySelectorAll('.view.active').length === 1`));
  await p.goto(`${BASE}/lab/index.html#guide`); await unlock(p);
  t('B29c 주소 #guide → 수식·사용 안내 화면 (나중에 만들어지는 화면도 바로 열림)', await p.eval(`document.getElementById('view-guide').classList.contains('active') && view === 'guide'`));
  await p.eval(`viewSelect('air'); document.getElementById('airHelp').click(); true`); await sleep(120);
  t('B30 Air "ⓘ 산출 수식" 버튼 → 프로그램 안의 안내 화면 (v1.5 원본 동작)', await p.eval(`view === 'guide' && document.getElementById('view-guide').classList.contains('active') && document.querySelector('#view-guide a[href="manual.html#air"]') !== null && document.querySelector('#view-guide a[href="manual.html#iso7503"]') !== null`));
  t('B31 통합 홈·지침서 연결 링크', await p.eval(`document.querySelector('a.suite-home').getAttribute('href') === '../index.html' && document.querySelectorAll('.suite-links a').length === 2 && document.querySelector('#mobileMenu a[href="../guide/"]') !== null && document.querySelector('a.mobile-hbtn[href="../index.html"]') !== null`));
  t('B32 계산기 전 과정 스크립트 오류 없음', p.errors.length === 0, p.errors.join(' | '));

  /* ===== C. 반응형 ===== */
  for (const w of [320, 360, 390, 430, 768, 1024, 1366]) {
    await p.size(w, w < 700 ? 760 : 900);
    await p.eval(`viewSelect('iso7503'); document.querySelectorAll('#view-iso7503 details').forEach(d => d.open = true); true`); await sleep(140);
    const o = await p.eval(overflowJs('#view-iso7503'));
    t(`C 폭 ${w}px: ISO 7503 화면 가로 넘침 없음`, o.doc <= o.W && o.bad.length === 0, JSON.stringify(o));
    if (w < 700) {
      const d = await p.eval(`(() => { const b = [...document.querySelectorAll('#mobileDock .mobile-tab')].map(x => { const r = x.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), right: r.right, clip: x.scrollWidth > x.clientWidth + 1, sel: x.classList.contains('selected'), v: x.dataset.mobileView || 'menu', fs: parseFloat(getComputedStyle(x).fontSize) }; }); return { n: b.length, min: Math.min(...b.map(x => x.w)), minH: Math.min(...b.map(x => x.h)), minFs: Math.min(...b.map(x => x.fs)), out: b.some(x => x.right > innerWidth + 1), clip: b.some(x => x.clip), sel: b.filter(x => x.sel).map(x => x.v).join(), shown: getComputedStyle(document.getElementById('mobileDock')).display }; })()`);
      t(`C 폭 ${w}px: 하단 탭 6개 — 잘림 없음, 44px 이상, 글자 12px 이상, 7503 탭 선택 표시`, d.n === 6 && d.shown !== 'none' && !d.out && !d.clip && d.min >= 44 && d.minH >= 44 && d.minFs >= 12 && d.sel === 'iso7503', JSON.stringify(d));
    }
  }
  await p.size(390, 760);
  await p.eval(`document.querySelector('[data-mobile-sheet="menu"]').click(); true`); await sleep(100);
  t('C 모바일 더보기 메뉴에 ISO 7503 항목', await p.eval(`!document.getElementById('mobileMenu').hidden && document.querySelector('#mobileMenu [data-menu-view="iso7503"]') !== null`));
  await p.eval(`document.querySelector('#mobileMenu [data-menu-view="spatial"]').click(); true`); await sleep(150);
  t('C 모바일 메뉴 항목 → 화면 전환 + 메뉴 닫힘', await p.eval(`document.getElementById('view-spatial').classList.contains('active') && document.getElementById('mobileMenu').hidden`));
  await p.eval(`viewSelect('main'); document.querySelector('#mobileDock [data-mobile-view="iso7503"]').click(); true`); await sleep(100);
  t('C 모바일 하단 7503 탭 → 화면 전환', await p.eval(`document.getElementById('view-iso7503').classList.contains('active')`));
  for (const v of ['main', 'mda', 'converter', 'scenario', 'spatial', 'uncertainty', 'calibration', 'air', 'report', 'guide']) { await p.eval(`viewSelect('${v}'); document.querySelectorAll('#view-${v} details').forEach(d => d.open = true); true`); await sleep(140); const o = await p.eval(overflowJs('#view-' + v)); t(`C 폭 390px: 화면 '${v}' 가로 넘침 없음`, o.doc <= o.W && o.bad.length === 0, JSON.stringify(o)); }
  if (args.has('--shots')) {
    await p.eval(`GM20Iso7503Test.reset(); viewSelect('main'); window.scrollTo(0, 0); true`); await sleep(250);
    await p.shot(path.join(root, 'assets/Lab_Mobile_Main_390.png'));
    await p.eval(`viewSelect('iso7503'); document.querySelectorAll('#view-iso7503 details').forEach(d => d.open = false); window.scrollTo(0, 0); true`); await sleep(250);
    await p.shot(path.join(root, 'assets/ISO7503_Mobile_Main_390.png'));
    await p.eval(`document.getElementById('iso-results').scrollIntoView(); true`); await sleep(250);
    await p.shot(path.join(root, 'assets/ISO7503_Mobile_Results_390.png'));
    await p.eval(`settings.theme = 'dark'; applyTheme(); viewSelect('mda'); window.scrollTo(0, 0); true`); await sleep(300);
    await p.shot(path.join(root, 'assets/Lab_Mobile_MDA_Dark_390.png'));
    await p.eval(`settings.theme = 'system'; applyTheme(); true`);
  }

  /* ===== D. 실제 버튼으로 내보내기 ===== */
  await p.size(1366, 900);
  await p.eval(`GM20Iso7503Test.reset(); viewSelect('iso7503'); true`);
  const files = {};
  for (const [id, ext] of [['isoCsv', 'csv'], ['isoJson', 'json'], ['isoMd', 'md'], ['isoPng', 'png']]) {
    await p.eval(`document.getElementById('${id}').click(); true`);
    for (let i = 0; i < 50 && !files[ext]; i++) { await sleep(100); const f = fs.readdirSync(dlDir).find(n => n.endsWith('.' + ext)); if (f) files[ext] = path.join(dlDir, f); }
    const size = files[ext] ? fs.statSync(files[ext]).size : 0;
    t(`D 내보내기 버튼 ${ext.toUpperCase()} → 파일 생성`, size > (ext === 'png' ? 50000 : 1000), `${files[ext] ? path.basename(files[ext]) : '없음'} · ${size} B`);
  }
  if (files.png) { const b = fs.readFileSync(files.png); t('D PNG 형식·크기 (2520px 폭)', b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(16) === 2520, `${b.readUInt32BE(16)}×${b.readUInt32BE(20)}`); }
  const pr = await openPage();
  const html = await p.eval(`GM20Iso7503Test.printHtml()`);
  const { frameTree } = await pr.S('Page.getFrameTree'); await pr.S('Page.setDocumentContent', { frameId: frameTree.frame.id, html }); await sleep(300);
  const pdf = Buffer.from((await pr.S('Page.printToPDF', { printBackground: true, preferCSSPageSize: true })).data, 'base64');
  t('D 인쇄용 보고서 → PDF 렌더링', pdf.subarray(0, 5).toString() === '%PDF-' && pdf.length > 20000 && pr.errors.length === 0, `${pdf.length} B`);
  await pr.close();
  if (args.has('--examples')) {
    const out = path.join(root, 'examples'); fs.mkdirSync(out, { recursive: true });
    for (const [ext, f] of Object.entries(files)) fs.copyFileSync(f, path.join(out, `ISO7503_Default_Example.${ext}`));
    fs.writeFileSync(path.join(out, 'ISO7503_Default_Example.pdf'), pdf);
  }
  // 공기시료 내보내기 (막대 그래프 그리는 부분을 고쳤으므로 함께 확인)
  await p.eval(`viewSelect('air'); true`); await sleep(200);
  for (const [id, ext] of [['airCsv', 'csv'], ['airJson', 'json'], ['airMd', 'md'], ['airPng', 'png'], ['airJpg', 'jpg']]) {
    const had = new Set(fs.readdirSync(dlDir));
    await p.eval(`document.getElementById('${id}').click(); true`);
    let got = null; for (let i = 0; i < 60 && !got; i++) { await sleep(100); got = fs.readdirSync(dlDir).find(n => !had.has(n) && n.toLowerCase().endsWith('.' + ext)); }
    const size = got ? fs.statSync(path.join(dlDir, got)).size : 0;
    t(`D 공기시료 내보내기 ${ext.toUpperCase()} → 파일 생성`, size > (ext === 'png' || ext === 'jpg' ? 30000 : 800), `${got || '없음'} · ${size} B`);
  }
  const report = await p.eval(`reportText(lastResults)`);
  t('D 대시보드 요약 복사문의 프로그램 이름이 v2.1', report.startsWith('GM Frisker Lab v2.1 — 조건부 분석 결과') && report.includes('방사능: 10 Bq'), report.slice(0, 60));

  /* ===== E. 안내서 ===== */
  await p.goto(`${BASE}/lab/manual.html`);
  const before = p.errors.length;
  t('E00 안내서도 확인되지 않은 사용자에게는 잠금 화면', await p.eval(`document.body.classList.contains('locked') && !document.getElementById('manualGate').hidden`));
  await p.eval(`document.body.classList.remove('locked'); document.getElementById('manualGate').hidden = true; true`);
  t('E01 안내서: ISO 7503 절·목차 2곳·통합 홈 링크', await p.eval(`document.getElementById('iso7503') !== null && document.querySelectorAll('a[href="#iso7503"]').length === 2 && document.querySelector('.top-actions a[href="../index.html"]') !== null && document.getElementById('air') !== null && document.title.includes('2.1')`));
  t('E02 안내서 검증 예제 수치가 계산값과 일치', await p.eval(`(() => { const t = document.getElementById('iso7503').closest('section').textContent; return ['0.645161', '0.105354', '0.096873', '0.214085', '0.106175', '0.243118', '0.438670, 0.851652', '0.290201, 0.709802'].every(v => t.includes(v)); })()`));
  await p.size(390, 760); await sleep(100);
  const mo = await p.eval(`({ doc: document.documentElement.scrollWidth, W: innerWidth })`);
  t('E03 안내서 폭 390px 가로 넘침 없음 · 오류 없음', mo.doc <= mo.W && p.errors.length === before, JSON.stringify(mo) + p.errors.slice(before).join('|'));
  await p.close();

  /* ===== F. 첫 화면 사용자 확인 + 통합 홈 (저장소가 비어 있는 새 창) ===== */
  const hub = await openPage({ context: true });
  await hub.size(1366, 900); await hub.goto(`${BASE}/`);
  const gateState = () => hub.eval(`({ unlocked: document.documentElement.classList.contains('gm-unlocked'), gate: getComputedStyle(document.getElementById('authGate')).display, portal: getComputedStyle(document.getElementById('portal')).display, err: document.getElementById('authError').textContent, session: sessionStorage.getItem('gm-frisker-mobile-auth-session-v12') !== null, remember: localStorage.getItem('gm-frisker-mobile-auth-remember-v12') !== null })`);
  let g0 = await gateState();
  t('F01 첫 화면: 잠금 화면만 보이고 통합 홈은 숨김 · 오류 없음', !g0.unlocked && g0.gate !== 'none' && g0.portal === 'none' && hub.errors.length === 0 && await hub.eval(`document.querySelector('meta[name="robots"]').content.includes('noindex')`), JSON.stringify(g0) + hub.errors.join('|'));
  await hub.eval(`document.getElementById('authPassword').focus(); true`);
  await hub.key('Enter'); await sleep(250); g0 = await gateState();
  t('F02 빈 비밀번호 → 안내 문구, 잠금 유지', !g0.unlocked && g0.err.includes('입력'), JSON.stringify(g0));
  await hub.type('wrong-pass-0'); await hub.key('Enter'); await sleep(400); g0 = await gateState();
  t('F03 틀린 비밀번호 → 오류 문구, 잠금 유지, 저장 안 함', !g0.unlocked && g0.portal === 'none' && g0.err.includes('올바르지') && !g0.session && !g0.remember && await hub.eval(`document.getElementById('authPassword').value === ''`), JSON.stringify(g0));
  await hub.eval(`document.getElementById('authShow').click(); true`);
  t('F04 표시/숨김 버튼', await hub.eval(`document.getElementById('authPassword').type === 'text' && document.getElementById('authShow').getAttribute('aria-pressed') === 'true'`));
  await hub.eval(`document.getElementById('authShow').click(); true`);
  const digests = [fs.readFileSync(path.join(root, 'index.html'), 'utf8'), fs.readFileSync(path.join(root, 'lab/index.html'), 'utf8'), fs.readFileSync(path.join(root, 'lab/manual.html'), 'utf8')].map(s => [...new Set(s.match(/\b[0-9a-f]{64}\b/g) || [])].join());
  const cfg = JSON.parse(fs.readFileSync(path.join(root, 'source/gate.config.json'), 'utf8'));
  t('F05 첫 화면·계산기·안내서의 비밀번호 요약값이 설정 파일과 동일 (세 곳 모두 한 값)', digests.every(d => d === cfg.sha256), digests.map(d => d.slice(0, 12)).join(' / '));
  if (PASS) { const hits = []; const walk = d => { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, n.name); if (n.isDirectory()) { if (!['.git', 'node_modules'].includes(n.name)) walk(f); } else if (/\.(html|js|mjs|json|md|css|txt|sh|svg|webmanifest|fragment|csv)$/.test(n.name) && fs.readFileSync(f, 'utf8').includes(PASS)) hits.push(path.relative(root, f)); } }; walk(root); t('F06 이 폴더의 어떤 파일에도 비밀번호 평문이 없음 (원본 안내서에 적혀 있던 한 곳 삭제)', hits.length === 0, hits.join(', ')); } else skip('F06 이 폴더의 어떤 파일에도 비밀번호 평문이 없음', 'GATE_PASSWORD 없음'); 
  if (PASS) {
    await hub.eval(`document.getElementById('authPassword').focus(); true`);
    await hub.type(PASS); await hub.key('Enter'); await sleep(500); g0 = await gateState();
    t('F07 올바른 비밀번호(실제 자판 입력 + Enter) → 통합 홈 표시', g0.unlocked && g0.gate === 'none' && g0.portal !== 'none' && g0.session && !g0.remember, JSON.stringify(g0));
  } else { skip('F07 올바른 비밀번호(실제 자판 입력 + Enter) → 통합 홈 표시', 'GATE_PASSWORD 환경변수 없음 — 저장 키를 직접 넣어 이후 시험 진행'); await hub.eval(`sessionStorage.setItem('gm-frisker-mobile-auth-session-v12', ${JSON.stringify(cfg.sha256)}); location.reload(); true`); await sleep(600); }
  const links = await hub.eval(`[...document.querySelectorAll('#portal a[href]')].map(a => a.getAttribute('href'))`);
  const status = await hub.eval(`Promise.all(${JSON.stringify(links)}.map(h => fetch(h.split('#')[0], { method: 'GET' }).then(r => r.status)))`);
  t('F08 통합 홈의 모든 링크 대상 존재', links.length >= 12 && status.every(s => s === 200) && hub.errors.length === 0, links.map((l, i) => `${l}:${status[i]}`).join(' '));
  t('F09 http 접속 시 file:// 안내 숨김', await hub.eval(`document.getElementById('fileNotice').hidden === true`));
  for (const w of [320, 390, 768]) { await hub.size(w, 760); const o = await hub.eval(overflowJs('body')); t(`F 폭 ${w}px: 통합 홈 가로 넘침 없음`, o.doc <= o.W && o.bad.length === 0, JSON.stringify(o)); }
  if (args.has('--shots')) { await hub.size(390, 844); await hub.eval(`window.scrollTo(0, 0); true`); await sleep(150); await hub.shot(path.join(root, 'assets/Hub_Mobile_390.png')); }
  await hub.size(1366, 900);
  await hub.eval(`document.querySelector('a[href="lab/index.html#iso7503"]').click(); true`); await sleep(900);
  t('F10 홈에서 확인한 뒤 계산기로 가면 다시 묻지 않음 (해당 화면 바로 열림)', await hub.eval(`location.pathname.endsWith('/lab/index.html') && document.documentElement.classList.contains('gm-unlocked') && getComputedStyle(document.getElementById('authGate')).display === 'none' && document.getElementById('view-iso7503').classList.contains('active')`));
  await hub.goto(`${BASE}/lab/manual.html`);
  t('F11 안내서도 다시 묻지 않음', await hub.eval(`!document.body.classList.contains('locked') && document.getElementById('manualGate').hidden`));
  await hub.goto(`${BASE}/lab/index.html`);
  await hub.eval(`document.querySelector('a.suite-home').click(); true`); await sleep(700);
  t('F12 계산기 → "통합 홈" 링크로 복귀 (잠금 화면 없이)', await hub.eval(`location.pathname === '/index.html' && document.documentElement.classList.contains('gm-unlocked')`), await hub.eval(`location.pathname`));
  await hub.eval(`localStorage.setItem('rc21-last-view', 'air'); location.reload(); true`); await sleep(600);
  t('F13 "지난번에 쓰던 화면 이어서 열기" 표시', await hub.eval(`!document.getElementById('resume').hidden && document.getElementById('resume').getAttribute('href') === 'lab/index.html#air' && document.getElementById('resumeName').textContent.includes('공기시료')`));
  await hub.eval(`document.getElementById('btnLock').click(); true`); await sleep(200); g0 = await gateState();
  t('F14 홈의 "잠금" → 잠금 화면, 저장 키 삭제', !g0.unlocked && g0.gate !== 'none' && g0.portal === 'none' && !g0.session && !g0.remember, JSON.stringify(g0));
  await hub.goto(`${BASE}/lab/index.html`);
  t('F15 잠근 뒤에는 계산기도 다시 잠금 화면', await hub.eval(`!document.documentElement.classList.contains('gm-unlocked') && getComputedStyle(document.getElementById('appShell')).display === 'none'`));
  if (PASS) {
    await hub.eval(`document.getElementById('authRemember').checked = true; document.getElementById('authPassword').focus(); true`);
    await hub.type(PASS); await hub.key('Enter'); await sleep(500);
    t('F16 계산기 잠금 화면에서 확인(+7일 유지) → 계산기 열림', await hub.eval(`document.documentElement.classList.contains('gm-unlocked') && localStorage.getItem('gm-frisker-mobile-auth-remember-v12') !== null`));
    await hub.eval(`sessionStorage.clear(); true`); await hub.goto(`${BASE}/`);
    t('F17 "7일간 유지" → 탭을 새로 열어도(세션 없음) 첫 화면이 바로 통합 홈', await hub.eval(`document.documentElement.classList.contains('gm-unlocked') && getComputedStyle(document.getElementById('portal')).display !== 'none'`));
    await hub.eval(`(() => { const r = JSON.parse(localStorage.getItem('gm-frisker-mobile-auth-remember-v12')); r.until = Date.now() - 1000; localStorage.setItem('gm-frisker-mobile-auth-remember-v12', JSON.stringify(r)); location.reload(); return true; })()`); await sleep(600);
    t('F18 유지 기간이 지나면 다시 잠금 화면', await hub.eval(`!document.documentElement.classList.contains('gm-unlocked')`));
  } else { skip('F16 계산기 잠금 화면에서 확인(+7일 유지)', 'GATE_PASSWORD 없음'); skip('F17 "7일간 유지" 동작', 'GATE_PASSWORD 없음'); skip('F18 유지 기간 만료', 'GATE_PASSWORD 없음'); }
  await hub.goto(`${BASE}/no/such/page`); await sleep(900);
  t('F19 없는 주소 → 404.html 이 첫 화면으로 이동', await hub.eval(`location.pathname === '/' && document.title.includes('RadContam Lab')`), await hub.eval(`location.pathname`));
  await hub.close();

  /* ===== G. 지침서 (암호화본, 복호화하지 않음) ===== */
  const g = await openPage({ context: true });
  await g.size(390, 760); await g.goto(`${BASE}/guide/`);
  t('G01 지침서 잠금 화면 로드 · 오류 없음', await g.eval(`document.getElementById('form') !== null && document.getElementById('pw') !== null && !document.getElementById('go').disabled && !!(window.crypto && crypto.subtle)`) && g.errors.length === 0, g.errors.join(' | '));
  const metaFiles = (fs.readFileSync(path.join(root, 'guide/index.html'), 'utf8').match(/"(d\/[^"]+\.bin)"/g) || []).map(s => s.replace(/"/g, ''));
  const gs = await g.eval(`Promise.all(${JSON.stringify(metaFiles)}.map(f => fetch(f).then(r => r.status)))`);
  t('G02 잠금 화면이 참조하는 암호화 번들 2개 접근 가능', metaFiles.length === 2 && gs.every(s => s === 200), metaFiles.map((f, i) => `${f}:${gs[i]}`).join(' '));
  const orig = path.resolve(root, '../Iso7503/site');
  if (fs.existsSync(orig)) {
    const same = d => { const a = fs.readdirSync(path.join(orig, d)).filter(n => n.endsWith('.bin')).sort(), b = fs.readdirSync(path.join(root, 'guide', d)).filter(n => n.endsWith('.bin')).sort(); return a.length === b.length && a.every((n, i) => n === b[i] && fs.readFileSync(path.join(orig, d, n)).equals(fs.readFileSync(path.join(root, 'guide', d, n)))); };
    t('G03 지침서 파일이 원본 배포본과 바이트 단위로 동일 (그림 97 + 번들 2 + index.html)', same('f') && same('d') && fs.readFileSync(path.join(orig, 'index.html')).equals(fs.readFileSync(path.join(root, 'guide/index.html'))) && fs.readdirSync(path.join(root, 'guide/f')).length === 97);
  } else skip('G03 지침서 파일이 원본 배포본과 동일', '원본 폴더(../Iso7503/site) 없음');
  await g.close();

  /* ===== H. file:// 로 직접 열기 ===== */
  const f = await openPage({ context: true });
  await f.size(390, 760); await f.goto(pathToFileURL(path.join(root, 'lab/index.html')).href + '#iso7503'); await unlock(f);
  t('H01 계산기를 파일로 직접 열어도 동작 · 오류 없음', close(await f.eval(`GM20Iso7503Test.reset().direct.y`), 0.6451612903225806) && await f.eval(`document.getElementById('view-iso7503').classList.contains('active')`) && f.errors.length === 0, f.errors.join(' | '));
  await f.eval(`viewSelect('mda'); true`); await sleep(150);
  t('H02 파일로 열었을 때도 화면 전환·주소 # 갱신', await f.eval(`view === 'mda' && location.hash === '#mda'`) && f.errors.length === 0, await f.eval(`location.hash`) + f.errors.join('|'));
  await f.goto(pathToFileURL(path.join(root, 'index.html')).href);
  t('H03 첫 화면을 파일로 열어도 잠금 화면 동작 · 지침서 안내 표시', await f.eval(`!document.documentElement.classList.contains('gm-unlocked') && document.getElementById('fileNotice').hidden === false`) && f.errors.length === 0, f.errors.join(' | '));
  await f.close();

  /* ===== I. v2.1 가독성·모바일 사용성 ===== */
  const m = await openPage({ context: true });
  await m.size(390, 844); await m.goto(`${BASE}/lab/index.html`); await unlock(m); await sleep(150);
  t('I01 요약 띠: 숫자와 단위 분리, 잘림 없음', await m.eval(`(() => { const e = document.getElementById('quickDensity'); return e.textContent === '0.645' && e.scrollWidth <= e.clientWidth + 1 && document.getElementById('quickA').textContent === '10' && document.getElementById('mobileSummary').textContent.includes('Bq/cm²'); })()`));
  await m.eval(`viewSelect('air'); true`); await sleep(200);
  t('I02 공기시료 화면: 요약 띠가 공기시료 결과(13.717)를 표시', await m.eval(`getComputedStyle(document.getElementById('mobileSummary')).display === 'none' && getComputedStyle(document.getElementById('rcCtxSummary')).display !== 'none' && document.querySelector('#rcCtxSummary [data-src="airKMax"]').textContent === '13.717'`), await m.eval(`document.getElementById('rcCtxSummary').textContent`));
  await m.eval(`viewSelect('iso7503'); GM20Iso7503Test.reset(); true`); await sleep(200);
  await m.eval(`(() => { const el = document.querySelector('#view-iso7503 [data-iso="direct.gross"]'); el.value = '300'; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); await sleep(200);
  t('I03 표면오염 화면: 입력을 바꾸면 요약 띠도 따라 바뀜 (0.6452 → 1.29)', await m.eval(`document.querySelector('#rcCtxSummary [data-src="isoKDirect"]').textContent === document.getElementById('isoKDirect').textContent && document.getElementById('isoKDirect').textContent === '1.29'`), await m.eval(`document.getElementById('rcCtxSummary').textContent`));
  await m.eval(`GM20Iso7503Test.reset(); window.scrollTo(0, 0); document.getElementById('rcCtxSummary').click(); true`); await sleep(1100);
  t('I04 요약 띠를 누르면 결과 영역으로 이동', await m.eval(`(() => { const r = document.getElementById('iso-results').getBoundingClientRect(); return window.scrollY > 300 && r.top >= 0 && r.top < innerHeight * .6; })()`), await m.eval(`Math.round(document.getElementById('iso-results').getBoundingClientRect().top)`));
  await m.eval(`viewSelect('converter'); true`); await sleep(120);
  t('I05 단위 변환·보고서 화면에서는 요약 띠 숨김', await m.eval(`getComputedStyle(document.getElementById('mobileSummary')).display === 'none' && getComputedStyle(document.getElementById('rcCtxSummary')).display === 'none'`));
  // 뒤로 가기
  await m.goto(`${BASE}/lab/index.html`); await unlock(m);
  await m.eval(`viewSelect('mda'); viewSelect('air'); true`); await sleep(150);
  const h1 = await m.eval(`location.hash`);
  await m.eval(`history.back(); true`); await sleep(300);
  const b1 = await m.eval(`({ v: view, hash: location.hash })`);
  await m.eval(`history.back(); true`); await sleep(300);
  const b2 = await m.eval(`({ v: view, hash: location.hash, path: location.pathname })`);
  t('I06 뒤로 가기 → 이전 화면으로 (air → mda → main), 페이지를 벗어나지 않음', h1 === '#air' && b1.v === 'mda' && b1.hash === '#mda' && b2.v === 'main' && b2.path.endsWith('/lab/index.html'), JSON.stringify([h1, b1, b2]));
  await m.eval(`history.forward(); true`); await sleep(300);
  t('I07 앞으로 가기 → 다시 mda', await m.eval(`view === 'mda' && document.getElementById('view-mda').classList.contains('active') && document.querySelector('#mobileDock [data-mobile-view="mda"]').classList.contains('selected')`));
  await m.eval(`document.querySelector('[data-mobile-sheet="menu"]').click(); true`); await sleep(200);
  const s1 = await m.eval(`!document.getElementById('mobileMenu').hidden`);
  await m.eval(`history.back(); true`); await sleep(300);
  t('I08 메뉴가 열려 있을 때 뒤로 가기 → 메뉴만 닫힘 (화면 유지)', s1 && await m.eval(`document.getElementById('mobileMenu').hidden && view === 'mda' && document.body.style.overflow === ''`), await m.eval(`view + ' ' + location.hash`));
  await m.eval(`document.getElementById('btnSettingsMobile').click(); true`); await sleep(200);
  await m.eval(`document.querySelector('#mobileSettings .sheet-close').click(); true`); await sleep(300);
  await m.eval(`history.back(); true`); await sleep(300);
  t('I09 설정 창을 ✕ 로 닫은 뒤 뒤로 가기 한 번 → 바로 이전 화면(main)', await m.eval(`view === 'main'`), await m.eval(`view + ' ' + location.hash`));
  // 글자 크기 설정
  await m.eval(`viewSelect('main'); settings.fontSize = 16; applyTheme(); true`); await sleep(80);
  const f16 = await m.eval(`({ root: parseFloat(getComputedStyle(document.documentElement).fontSize), stat: parseFloat(getComputedStyle(document.querySelector('.stat span')).fontSize), label: parseFloat(getComputedStyle(document.querySelector('.field label')).fontSize), alert: parseFloat(getComputedStyle(document.querySelector('#view-main .alert')).fontSize) })`);
  await m.eval(`settings.fontSize = 20; applyTheme(); true`); await sleep(120);
  const f20 = await m.eval(`({ root: parseFloat(getComputedStyle(document.documentElement).fontSize), stat: parseFloat(getComputedStyle(document.querySelector('.stat span')).fontSize), label: parseFloat(getComputedStyle(document.querySelector('.field label')).fontSize), alert: parseFloat(getComputedStyle(document.querySelector('#view-main .alert')).fontSize), doc: document.documentElement.scrollWidth, W: innerWidth })`);
  t('I10 글자 크기 16 → 20: 라벨·안내문·결과 설명이 모두 함께 커지고 가로 넘침 없음', f16.root === 16 && f20.root === 20 && f20.stat > f16.stat * 1.2 && f20.label > f16.label * 1.2 && f20.alert > f16.alert * 1.2 && f20.doc <= f20.W, JSON.stringify([f16, f20]));
  await m.eval(`settings.fontSize = 28; applyTheme(); true`); await sleep(120);
  const f28 = await m.eval(`({ root: parseFloat(getComputedStyle(document.documentElement).fontSize), body: parseFloat(getComputedStyle(document.body).fontSize), doc: document.documentElement.scrollWidth, W: innerWidth })`);
  t('I11 글자 크기 최대(28): 화면 틀은 22px 에서 멈추고 본문만 28px, 가로 넘침 없음', f28.root === 22 && f28.body === 28 && f28.doc <= f28.W, JSON.stringify(f28));
  await m.eval(`settings.fontSize = 16; applyTheme(); true`);
  // 어두운 테마
  for (const theme of ['dark', 'contrast', 'blueprint']) {
    await m.eval(`settings.theme = '${theme}'; applyTheme(); viewSelect('mda'); true`); await sleep(150);
    const c1 = await m.eval(contrastJs('#view-mda .adv-hero h2')), c2 = await m.eval(contrastJs('#view-mda .adv-hero p'));
    await m.eval(`viewSelect('main'); true`); await sleep(100);
    const c3 = await m.eval(contrastJs('.mobile-presetstrip button:first-child')), c4 = await m.eval(contrastJs('.adv-shortcuts button'));
    t(`I12 ${theme} 테마: 이전에 보이지 않던 머리말·바로가기·강조 버튼 글자 명암비 4.5:1 이상`, Math.min(c1, c2, c3, c4) >= 4.5 && await m.eval(`document.documentElement.dataset.theme === '${theme}'`), `머리말 ${c1} · 설명 ${c2} · 강조 버튼 ${c3} · 바로가기 ${c4}`);
  }
  await m.eval(`settings.theme = 'system'; applyTheme(); true`);
  // 지도·그래프
  for (const w of [390, 1366]) {
    await m.size(w, w < 700 ? 844 : 900);
    await m.eval(`viewSelect('scenario'); true`); await sleep(250);
    const box = await m.eval(`(() => { const c = document.getElementById('scenarioMap'), r = c.getBoundingClientRect(); c.scrollIntoView({ block: 'center', behavior: 'instant' }); const q = c.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), x: q.left + q.width * .75, y: q.top + q.height * .5, world: s.worldSize }; })()`);
    await m.S('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 }); await m.S('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 }); await sleep(150);
    const pr2 = await m.eval(`({ x: s.probeX, y: s.probeY })`);
    t(`I13 폭 ${w}px: 오염 지도가 정사각형이고, 누른 위치(오른쪽 1/4 지점)에 프로브가 놓임`, box.w === box.h && Math.abs(pr2.x - box.world / 4) <= box.world * .01 && Math.abs(pr2.y) <= box.world * .01, JSON.stringify({ box, pr2 }));
    await m.eval(`s.probeX = 0; s.probeY = 0; updateAll(); true`);
  }
  await m.size(390, 844);
  await m.eval(`viewSelect('mda'); true`); await sleep(200);
  t('I14 그래프 위에서도 화면을 손가락으로 내릴 수 있음 (touch-action)', await m.eval(`getComputedStyle(document.getElementById('mdaChart')).touchAction === 'auto' && getComputedStyle(document.getElementById('scenarioMap')).touchAction === 'manipulation'`));
  await m.eval(`viewSelect('air'); document.querySelectorAll('#view-air details').forEach(d => d.open = true); true`); await sleep(400);
  const ac = await m.eval(`(() => { const c = document.querySelector('#airGraph canvas'), host = document.getElementById('airGraph'); if (!c) return null; const r = c.getBoundingClientRect(); return { css: Math.round(r.width), host: host.clientWidth, scale: +(c.width / r.width).toFixed(2), dpr: devicePixelRatio }; })()`);
  t('I15 공기시료 막대 그래프: 화면 폭에 맞춰 그림 (글자가 줄어들지 않음)', ac && ac.css <= ac.host + 1 && Math.abs(ac.scale - Math.min(2, ac.dpr)) < .05, JSON.stringify(ac));
  // 입력 편의
  await m.eval(`viewSelect('main'); document.getElementById('grossSec').focus(); true`); await sleep(120);
  const sel = await m.eval(`({ hint: document.getElementById('grossSec').getAttribute('enterkeyhint'), active: document.activeElement.id })`);
  await m.key('Enter'); await sleep(120);
  t('I16 Enter(자판의 "다음") → 다음 입력칸으로 이동', sel.hint === 'next' && sel.active === 'grossSec' && await m.eval(`document.activeElement.id === 'bkgSec'`), JSON.stringify(sel) + await m.eval(`document.activeElement.id`));
  t('I17 숫자 자판: 0 이상인 칸은 decimal, 음수가 가능한 좌표 칸은 − 가 있는 기본 자판', await m.eval(`document.getElementById('grossCpm').getAttribute('inputmode') === 'decimal' && !document.getElementById('pointX').hasAttribute('inputmode') && !document.querySelector('[data-key="sourceX"]').hasAttribute('inputmode')`));
  await m.eval(`window.__copied = null; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: t => { window.__copied = t; return Promise.resolve(); } } }); document.getElementById('kpiS').click(); true`); await sleep(200);
  const cp1 = await m.eval(`window.__copied`);
  await m.eval(`viewSelect('iso7503'); GM20Iso7503Test.reset(); document.getElementById('isoKDirect').click(); true`); await sleep(200);
  t('I18 결과 숫자를 누르면 값과 단위를 복사', cp1 === '0.645 Bq/cm²' && await m.eval(`window.__copied === '0.6452 Bq/cm²' && document.getElementById('toast').textContent.includes('복사했습니다')`), JSON.stringify([cp1, await m.eval(`window.__copied`)]));
  await m.eval(`document.querySelectorAll('#view-iso7503 details').forEach(d => d.open = true); document.getElementById('isoComparison').scrollIntoView(); document.body.click(); true`); await sleep(450);
  t('I19 옆으로 넘치는 표: 안내 문구 표시 + 첫 열 고정', await m.eval(`(() => { const w = document.getElementById('isoComparison'); return w.scrollWidth > w.clientWidth && w.classList.contains('rc-scrollable') && getComputedStyle(w, '::before').content.includes('옆으로') && getComputedStyle(w.querySelector('tbody tr > :first-child')).position === 'sticky'; })()`));
  await m.size(1366, 900);
  await m.eval(`viewSelect('main'); document.body.focus(); true`);
  await m.S('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: '2', code: 'Digit2', windowsVirtualKeyCode: 50, modifiers: 1 }); await m.S('Input.dispatchKeyEvent', { type: 'keyUp', key: '2', code: 'Digit2', windowsVirtualKeyCode: 50, modifiers: 1 }); await sleep(150);
  t('I20 단축키 Alt + 2 → 두 번째 화면(MDA)', await m.eval(`view === 'mda'`), await m.eval(`view`));
  await m.size(390, 844);
  await m.eval(`viewSelect('air'); window.scrollTo(0, 3000); true`); await sleep(350);
  const top1 = await m.eval(`document.getElementById('rcTop').classList.contains('show')`);
  await m.eval(`document.getElementById('rcTop').click(); true`); await sleep(900);
  t('I21 길게 내려가면 "맨 위로" 버튼 표시 → 누르면 맨 위로', top1 && await m.eval(`window.scrollY < 5 && !document.getElementById('rcTop').classList.contains('show')`), await m.eval(`window.scrollY`));
  t('I22 공기시료 필터 편집기 "사용" 체크가 한 줄로 표시 (세로 쪼개짐 수정)', await m.eval(`(() => { const l = document.querySelector('#view-air .air-toggle'); if (!l) return false; const r = l.getBoundingClientRect(); return r.width > 50 && r.height < 60; })()`), await m.eval(`(() => { const r = document.querySelector('#view-air .air-toggle').getBoundingClientRect(); return Math.round(r.width) + '×' + Math.round(r.height); })()`));
  await m.eval(`sessionStorage.removeItem('gm-frisker-mobile-auth-session-v12'); localStorage.removeItem('gm-frisker-mobile-auth-remember-v12'); window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); true`); await sleep(100);
  t('I22b 잠근 뒤 뒤로 가기로 되살아난 계산기 화면(bfcache)은 다시 잠김', await m.eval(`typeof rcAuthorized === 'function' && !document.documentElement.classList.contains('gm-unlocked') && getComputedStyle(document.getElementById('appShell')).display === 'none'`));
  await unlock(m);
  t('I23 v2.1 화면 전 과정 스크립트 오류 없음', m.errors.length === 0, m.errors.join(' | '));
  await m.close();
  // 기본 테마 = 기기 설정
  const dk = await openPage({ scheme: 'dark', context: true });
  await dk.size(390, 844); await dk.goto(`${BASE}/lab/index.html`); await unlock(dk); await sleep(150);
  t('I24 처음 쓰는 사람: 기기가 어두운 모드면 어두운 테마로 시작 (주소창 색 포함)', await dk.eval(`settings.theme === 'system' && document.body.dataset.theme === 'dark' && document.documentElement.dataset.theme === 'dark' && document.querySelector('meta[name="theme-color"]').content.toLowerCase() === '#162436'`), await dk.eval(`document.body.dataset.theme + ' ' + document.querySelector('meta[name="theme-color"]').content`));
  await dk.goto(`${BASE}/index.html`);
  t('I25 첫 화면도 어두운 모드를 따르고 글자 명암비 확보', await dk.eval(`document.documentElement.dataset.theme === 'dark'`) && (await dk.eval(contrastJs('.auth-submit'))) >= 4.5 && (await dk.eval(contrastJs('.auth-description'))) >= 4.5, `${await dk.eval(contrastJs('.auth-submit'))} / ${await dk.eval(contrastJs('.auth-description'))}`);
  await dk.close();

  /* ===== K. 전 화면 조작 점검: 모든 버튼을 누르고 모든 입력칸 값을 바꿔 본다 ===== */
  const k = await openPage({ context: true });
  await k.size(390, 844); await k.goto(`${BASE}/lab/index.html`); await unlock(k); await sleep(150);
  const monkey = await k.eval(`(async () => {
    window.print = () => {}; window.open = () => null; window.confirm = () => true; window.alert = () => {};
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.resolve() } });
    const wait = ms => new Promise(r => setTimeout(r, ms)); let buttons = 0, inputs = 0, selects = 0; const errs = [];
    window.addEventListener('error', e => errs.push(String(e.message)));
    window.addEventListener('unhandledrejection', e => errs.push('promise: ' + String(e.reason && e.reason.message || e.reason)));
    for (const v of RC21.views()) {
      viewSelect(v); await wait(80);
      const scope = document.getElementById('view-' + v);
      scope.querySelectorAll('details').forEach(d => d.open = true);
      for (const el of scope.querySelectorAll('select')) { if (el.disabled) continue; for (const o of [...el.options].slice(0, 8)) { el.value = o.value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); selects++; } await wait(5); }
      for (const el of scope.querySelectorAll('input')) {
        if (el.disabled || ['file', 'hidden'].includes(el.type)) continue;
        if (el.type === 'checkbox' || el.type === 'radio') { el.click(); el.click(); inputs++; continue; }
        const keep = el.value;
        for (const val of el.type === 'number' || el.getAttribute('inputmode') === 'decimal' ? ['0', '', '-1', '1e9', '0.0001', 'abc', keep] : ['', '시험 <b>&"\'', keep]) { el.value = val; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
        inputs++;
      }
      await wait(30);
      for (const el of [...scope.querySelectorAll('button')]) {
        if (!el.isConnected || el.disabled || /Pdf|Print|print/.test(el.id) || /Png|Jpg|Csv|Json|Md$|ExportMap|ExportProfile|Export/.test(el.id)) continue; // 파일 저장·인쇄는 D 항목에서 따로 확인
        try { el.click(); buttons++; } catch (e) { errs.push(v + ' ' + (el.id || el.textContent.trim().slice(0, 12)) + ': ' + e.message); }
        if (view !== v) viewSelect(v);
        await wait(3);
      }
      await wait(60);
    }
    for (const el of document.querySelectorAll('#mobileDock button, #mobileMenu button, #mobileSettings button, #mobileSettings select, #mobileSettings input, header button:not(#btnLockDesktop):not(#btnLockMobile), header select, header input')) { try { if (el.tagName === 'BUTTON') el.click(); else { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); } buttons++; } catch (e) { errs.push('chrome ' + (el.id || el.className) + ': ' + e.message); } await wait(5); }
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await wait(200);
    if (settings.lang !== 'ko') document.getElementById('btnLang').click();
    viewSelect('main'); loadPreset('original'); await wait(150);
    const ts = testSuite();
    return { buttons, inputs, selects, errs: errs.slice(0, 6), A: lastResults.A, ad: lastResults.ad, suite: ts.passed + '/' + ts.total, doc: document.documentElement.scrollWidth, W: innerWidth, sheets: !document.getElementById('mobileMenu').hidden || !document.getElementById('mobileSettings').hidden };
  })()`);
  t(`K01 전 화면 조작 점검: 버튼 ${monkey.buttons}개·입력칸 ${monkey.inputs}개·선택 ${monkey.selects}회 조작 중 스크립트 오류 없음`, monkey.buttons > 150 && monkey.inputs > 120 && monkey.errs.length === 0 && k.errors.length === 0, JSON.stringify(monkey.errs) + k.errors.slice(0, 4).join(' | '));
  t('K02 조작 뒤 기본 예제로 되돌리면 처음 값 그대로 (10 Bq, 0.645 Bq/cm²) · 내장 수치시험 통과 · 가로 넘침 없음', close(monkey.A, 10) && close(monkey.ad, 10 / 15.5) && /^(\d+)\/\1$/.test(monkey.suite) && monkey.doc <= monkey.W && !monkey.sheets, JSON.stringify(monkey));
  await k.close();

  /* ===== J. 오프라인 (서비스 워커) ===== */
  const s2 = await startServer();
  const off = await openPage({ context: true });
  await off.size(390, 844); await off.goto(`${s2.base}/index.html`);
  const ready = await off.eval(`Promise.race([navigator.serviceWorker.ready.then(r => new Promise(res => { const w = r.active; if (w && w.state === 'activated') return res(true); (r.installing || r.waiting || w).addEventListener('statechange', e => { if (e.target.state === 'activated') res(true); }); })), new Promise(r => setTimeout(() => r(false), 8000))])`);
  await sleep(400);
  const cached = await off.eval(`caches.keys().then(async ks => { const k = ks.find(x => x.startsWith('radcontam-')); if (!k) return []; const c = await caches.open(k); return (await c.keys()).map(r => new URL(r.url).pathname); })`);
  t('J01 서비스 워커 등록 · 통합 홈/계산기/안내서 저장 (지침서는 저장하지 않음)', ready && ['/index.html', '/lab/index.html', '/lab/manual.html'].every(x => cached.includes(x)) && !cached.some(x => x.startsWith('/guide')), cached.join(' '));
  s2.server.closeAllConnections?.(); await new Promise(r2 => s2.server.close(r2)); await sleep(200);
  await off.goto(`${s2.base}/lab/index.html#iso7503`); await sleep(300);
  const offOk = await off.eval(`typeof GM20Iso7503Test === 'object' && document.title.includes('2.1')`).catch(() => false);
  t('J02 서버가 꺼진 상태(통신 두절)에서도 계산기가 열리고 계산됨', offOk && close(await off.eval(`GM20Iso7503Test.reset().direct.y`), 0.6451612903225806));
  await off.goto(`${s2.base}/`); await sleep(300);
  t('J03 통신 두절 상태에서 첫 화면(잠금 화면)도 열림', await off.eval(`document.getElementById('authForm') !== null && document.title.includes('RadContam Lab')`).catch(() => false));
  await off.close();
} catch (e) {
  t('검증 스크립트 예외', false, e.stack || e.message);
} finally {
  await chrome.stop(); server.close();
}

const pass = results.filter(r => r.state === 'PASS').length, skipped = results.filter(r => r.state === 'SKIP').length, fail = results.length - pass - skipped;
if (args.has('--md')) { console.log('| 검증 항목 | 결과 | 기록 |\n|---|---|---|'); for (const r of results) console.log(`| ${r.name.replace(/\|/g, '/')} | ${r.state} | ${r.state === 'PASS' && r.detail.length > 70 ? '' : r.detail.replace(/\|/g, '/').slice(0, 160)} |`); }
else for (const r of results) console.log(`${r.state}  ${r.name}${r.state === 'PASS' ? '' : '  ← ' + r.detail.slice(0, 500)}`);
console.log(`\n브라우저 검증: ${pass}/${results.length - skipped} 통과${skipped ? ` · ${skipped}건 생략(GATE_PASSWORD 없음 등)` : ''}`);
process.exit(fail === 0 ? 0 : 1);
