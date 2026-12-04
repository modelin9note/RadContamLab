// RadContam Lab v2.1 빌드
//   source/base (GM Frisker Lab v1.5 원본) + source/iso7503.* (v2.0 ISO 7503 모듈) + source/ux21.* (v2.1 가독성·편의 층)
//   → index.html (첫 화면 사용자 확인 + 통합 홈), lab/index.html, lab/manual.html, sw.js
// 실행: node tools/build.mjs
// 산출물은 손으로 고치지 말고 source/ 를 고친 뒤 다시 빌드한다. 원본에서 바꿀 지점이 정확히 1곳(지정한 횟수)이 아니면 즉시 실패한다.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const VERSION = '2.1';
const DATE = '2026-12-04';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const write = (p, s) => { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), s); };

function swap(html, find, replacement, label, count = 1) {
  const n = html.split(find).length - 1;
  if (n !== count) throw new Error(`[${label}] 바꿀 지점이 ${n}곳입니다 (기대 ${count}곳). 원본이 바뀌었는지 확인하세요.`);
  return html.split(find).join(replacement);
}
const before = (html, anchor, insert, label) => swap(html, anchor, insert + anchor, label);
const after = (html, anchor, insert, label) => swap(html, anchor, anchor + insert, label);
/** start 부터 end 까지(양 끝 포함)를 통째로 바꾼다. */
function swapBetween(html, start, end, replacement, label) {
  for (const [m, s] of [['시작', start], ['끝', end]]) { const n = html.split(s).length - 1; if (n !== 1) throw new Error(`[${label}] ${m} 표식이 ${n}곳입니다 (기대 1곳).`); }
  const a = html.indexOf(start), b = html.indexOf(end, a);
  if (b < 0) throw new Error(`[${label}] 끝 표식이 시작 표식보다 앞에 있습니다.`);
  return html.slice(0, a) + replacement + html.slice(b + end.length);
}
const noScriptEnd = (name, code) => { if (/<\/script/i.test(code)) throw new Error(`${name} 안에 </script 문자열이 있으면 안 됩니다.`); return code; };

const gate = JSON.parse(read('source/gate.config.json'));
if (!/^[0-9a-f]{64}$/.test(gate.sha256) || !/^[0-9a-f]{8}$/.test(gate.fnv1a)) throw new Error('source/gate.config.json 의 요약값 형식이 잘못되었습니다. node tools/set_password.mjs 로 다시 만드세요.');
const BASE_SHA = '888fa60f08bc9df572f798f423de3e823f6f0413c70e8dec0bbcdf3b84df7fff', BASE_FNV = '4350f871'; // v1.5 원본에 들어 있는 값

const isoCss = read('source/iso7503.css').trim();
const isoFragment = read('source/iso7503.html.fragment').trim();
const isoCore = noScriptEnd('iso7503.core.js', read('source/iso7503.core.js').trim());
const isoUi = noScriptEnd('iso7503.ui.js', read('source/iso7503.ui.js').trim());
const isoManual = read('source/iso7503.manual.fragment').trim();
const uxCss = read('source/ux21.css').trim();
const uxJs = noScriptEnd('ux21.js', read('source/ux21.js').trim());

const ICON = `<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' rx='22' fill='%230f6a9d'/%3E%3Ctext x='50' y='70' font-size='62' text-anchor='middle' fill='white'%3E%E2%98%A2%3C/text%3E%3C/svg%3E">`; // 문서 안에 넣어 파일로 직접 열어도 /favicon.ico 요청이 생기지 않는다
/* <head> 맨 앞에서 실행: 이미 확인된 사용자면 잠금 화면이 깜빡이지 않게 먼저 열고, 웹앱 매니페스트는 http(s) 일 때만 건다(file:// 에서는 브라우저가 오류를 낸다). */
const EARLY = `<script>(function(){var D='${gate.sha256}',el=document.documentElement;function ok(){var v=false;try{v=sessionStorage.getItem('gm-frisker-mobile-auth-session-v12')===D}catch(e){}try{if(!v){var r=JSON.parse(localStorage.getItem('gm-frisker-mobile-auth-remember-v12')||'null');v=!!(r&&r.digest===D&&r.until>Date.now())}}catch(e){}return v}window.rcAuthorized=ok;if(ok())el.classList.add('gm-unlocked');if(/^https?:$/.test(location.protocol)){var l=document.createElement('link');l.rel='manifest';l.href='../manifest.webmanifest';document.head.appendChild(l)}})();</script>`;
const HEAD = `<meta name="robots" content="noindex, nofollow"><meta name="theme-color" content="#ffffff"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="GM Frisker Lab"><link rel="apple-touch-icon" href="../icons/icon-180.png">${ICON}${EARLY}`;

/* ================= lab/index.html ================= */
let h = read('source/base/gm_frisker_lab_v1.5.html');

/* ----- (나) v2.1: 접속 비밀번호 요약값 (source/gate.config.json) — 다른 삽입보다 먼저 한다 ----- */
h = swap(h, BASE_SHA, gate.sha256, 'gate sha256');
h = swap(h, `const fallbackDigest = '${BASE_FNV}';`, `const fallbackDigest = '${gate.fnv1a}';`, 'gate fnv');

/* ----- (가) v2.0: ISO 7503 모듈과 통합 홈 연결 ----- */
h = swap(h, '<title>GM Frisker Lab 1.5 Air Monitoring Mobile — 표면오염·MDA·계수통계 시뮬레이터</title>',
  `${HEAD}<title>GM Frisker Lab ${VERSION} — 표면오염(ISO 7503)·공기시료·MDA·계수통계 시뮬레이터</title>`, 'title');
h = swap(h, '</style></head><body data-theme="light">', `</style>\n<style id="gm20iso7503">\n${isoCss}\n</style>\n<style id="rc21ux">\n${uxCss}\n</style></head><body data-theme="light">`, 'css');
h = swap(h, 'Radiation Measurement Workbench · v1.5', `Radiation Measurement Workbench · v${VERSION}`, 'auth version');
h = swap(h, 'GM Frisker Lab <span style="font-size:.7rem;font-weight:500;color:var(--muted)">v1.5</span>', `GM Frisker Lab <span style="font-size:.7rem;font-weight:500;color:var(--muted)">v${VERSION}</span>`, 'header version');
h = before(h, '<button class="btn mini" id="ucMainShortcut" type="button">', '<a class="btn mini suite-home" href="../index.html" title="RadContam Lab 통합 홈">⌂ 통합 홈</a>', 'header home');
h = before(h, '<button id="btnSettingsMobile" class="mobile-hbtn"', '<a class="mobile-hbtn" href="../index.html" aria-label="통합 홈" title="통합 홈">⌂</a>', 'mobile home');
h = before(h, '<button class="nav" data-view="report">', '<button class="nav" data-view="iso7503"><span>▧</span><span data-ko="ISO 7503 표면오염" data-en="ISO 7503 surface">ISO 7503 표면오염</span></button>', 'sidebar nav');
h = after(h, '<div class="sidebar-note">', '<div class="suite-links"><a href="../index.html">통합 홈 <span>⌂</span></a><a href="../guide/">지침서 노트·시뮬레이터 <span>🔒</span></a></div>', 'sidebar links');
h = before(h, '<section id="view-report" class="view">', isoFragment + '\n\n', 'view section');
h = swap(h, 'GM Frisker Lab v1.5 · Mobile-first', `GM Frisker Lab v${VERSION} · RadContam Lab · 결과 숫자를 누르면 복사됩니다 · Mobile-first`, 'footer');
h = before(h, ' <button type="button" class="mobile-tab" data-mobile-view="air"', ' <button type="button" class="mobile-tab" data-mobile-view="iso7503" aria-label="ISO 7503 표면오염 평가"><span class="mobile-icon">▧</span>7503</button>\n', 'mobile dock');
h = after(h, '<button class="mobile-menu-option" type="button" data-menu-view="mda">MDA · MDC · 결정임계값 <span>◎</span></button>', '\n  <button class="mobile-menu-option" type="button" data-menu-view="iso7503">ISO 7503 표면오염 평가 <span>▧</span></button>', 'mobile menu');
h = before(h, '<button class="mobile-menu-option" type="button" id="menuOpenSettings">', '<a class="mobile-menu-option" href="../guide/">지침서 노트 + 시뮬레이터 (전용 비밀번호) <span>🔒</span></a>\n  <a class="mobile-menu-option" href="../index.html">RadContam Lab 통합 홈 <span>⌂</span></a>\n  ', 'mobile menu links');
// 보고서에 찍히는 프로그램 이름만 맞춘다. Air 모듈의 계산식과 저장 형식(version 1.5)은 그대로다.
h = swap(h, "software:'GM Frisker Lab v1.5'", `software:'GM Frisker Lab v${VERSION} (Air module v1.5)'`, 'air meta');
h = swap(h, "['GM Frisker Lab v1.5','AIR SAMPLER']", `['GM Frisker Lab v${VERSION}','AIR SAMPLER']`, 'air csv');
h = swap(h, '`GM Frisker Lab 1.5 · Air Sampling Calculation`', `\`GM Frisker Lab ${VERSION} · Air Sampling Calculation\``, 'air text');
h = swap(h, "'# GM Frisker Lab v1.5 · Air Sampler 공기 중 방사능농도 평가'", `'# GM Frisker Lab v${VERSION} · Air Sampler 공기 중 방사능농도 평가'`, 'air md');
h = swap(h, 'GM FRISKER LAB 1.5 · AIR SAMPLER', `GM FRISKER LAB ${VERSION} · AIR SAMPLER`, 'air print');
h = swap(h, 'GM Frisker Lab v1.3 — 조건부 분석 결과', `GM Frisker Lab v${VERSION} — 조건부 분석 결과`, 'report text version');
// (v2.0 에서 Air 화면 'ⓘ 산출 수식' 버튼을 안내서 새 창으로 바꿨던 것은 되돌렸다. 원본 동작 = 프로그램 안의 '수식·사용 안내' 화면으로 이동.)

/* ----- (다) v2.1: 화면 요약 띠 — 숫자와 단위를 나눠 긴 값이 잘리지 않게 한다 ----- */
h = swap(h, '<div><span>방사능</span><strong id="quickA">10.000 <small>Bq</small></strong></div>', '<div><span>방사능 <i>Bq</i></span><strong id="quickA">10</strong></div>', 'summary A');
h = swap(h, '<div><span>오염도</span><strong id="quickDensity">0.645 <small>Bq/cm²</small></strong></div>', '<div><span>오염도 <i>Bq/cm²</i></span><strong id="quickDensity">0.645</strong></div>', 'summary density');
h = swap(h, '<div><span>MDA</span><strong id="quickMda">3.252 <small>Bq</small></strong></div>', '<div><span>MDA <i>Bq</i></span><strong id="quickMda">3.252</strong></div>', 'summary MDA');
h = swap(h, "Math.max(0,a).toLocaleString('ko-KR',{maximumFractionDigits:3})+' Bq':'—'", "Math.max(0,a).toLocaleString('ko-KR',{maximumFractionDigits:3}):'—'", 'quick A');
h = swap(h, "Math.max(0,ad).toLocaleString('ko-KR',{maximumFractionDigits:3})+' Bq/cm²':'—'", "Math.max(0,ad).toLocaleString('ko-KR',{maximumFractionDigits:3}):'—'", 'quick density');
h = swap(h, "m.MDA.toLocaleString('ko-KR',{maximumFractionDigits:3})+' Bq':'—'", "m.MDA.toLocaleString('ko-KR',{maximumFractionDigits:3}):'—'", 'quick MDA');

/* ----- (라) v2.1: 오염 지도 — 작은 화면에서도 글자가 12px 이상으로 보이게, 누른 위치 = 프로브 위치 ----- */
// 지도는 600×600 으로 그린 뒤 화면 폭에 맞춰 줄여 보여 준다. 줄어든 비율만큼 글자·표식을 키워서 그린다.
h = after(h, "const ctx=c.getContext('2d'),n=grid.n,W=grid.W,cell=size/n;", "const rcK=size/Math.max(120,c.clientWidth||size),rcF1=Math.round(Math.max(19,13*rcK)),rcF2=Math.round(Math.max(15,12.5*rcK)),rcR=Math.max(1,rcK*.75);", 'heatmap scale');
h = swap(h, "ctx.font='bold 19px system-ui'", "ctx.font='bold '+rcF1+'px system-ui'", 'heatmap axis font');
h = swap(h, "' cm',11,25)", "' cm',11,rcF1+6)", 'heatmap axis pos');
h = swap(h, "ctx.font='bold 15px system-ui'", "ctx.font='bold '+rcF2+'px system-ui'", 'heatmap label font');
h = swap(h, 'ctx.arc(px,py,m.r||7,0,2*Math.PI)', 'ctx.arc(px,py,(m.r||7)*rcR,0,2*Math.PI)', 'heatmap marker');
// pointerdown → click: 화면을 내리려고 지도 위에 손가락을 올리기만 해도 프로브가 옮겨지던 것을 막는다.
h = swap(h, "$('scenarioMap').addEventListener('pointerdown',e=>{", "$('scenarioMap').addEventListener('click',e=>{", 'map tap');

/* ----- (마) v2.1: 공기시료 막대 그래프 — 고정 740px 로 그려 줄이던 것을 화면 폭에 맞춰 그린다(모바일에서 글자 6px → 13px 이상) ----- */
const drawChart = `function drawChart(){const host=$a('airGraph');const data=Object.values(computed.r).filter(x=>x.enabled&&x.valid);const cs=getComputedStyle(document.body);const W=Math.max(240,Math.min(650,Math.round(host.clientWidth||650)));const rowH=62,H=42+Math.max(1,data.length)*rowH;const dpr=Math.min(window.devicePixelRatio||1,2);const c=document.createElement('canvas');c.width=Math.round(W*dpr);c.height=Math.round(H*dpr);c.style.width=W+'px';c.setAttribute('role','img');c.setAttribute('aria-label','채널별 공기 중 농도와 MDC 막대 그래프');const ctx=c.getContext('2d');ctx.scale(dpr,dpr);const ink=cs.getPropertyValue('--ink').trim()||'#222';ctx.fillStyle=cs.getPropertyValue('--panel').trim()||'#fff';ctx.fillRect(0,0,W,H);const max=Math.max(1,...data.map(x=>Math.max(x.positiveC,x.mdaAir)));const left=34,barW=W-left-10;ctx.font='600 14px system-ui,sans-serif';ctx.fillStyle=ink;ctx.fillText('C (양수 부분) 및 MDCair · Bq/m³',8,20);
 data.forEach((x,i)=>{const y=40+i*rowH;ctx.font='700 15px system-ui,sans-serif';ctx.fillStyle=ink;ctx.fillText(x.id,8,y+15);ctx.fillStyle='#2089bc';ctx.fillRect(left,y,Math.max(0,Math.min(barW,x.positiveC/max*barW)),17);ctx.fillStyle='#c68e34';ctx.fillRect(left,y+20,Math.max(0,Math.min(barW,x.mdaAir/max*barW)),11);ctx.font='13px system-ui,sans-serif';ctx.fillStyle=ink;ctx.fillText(\`\${nfmt(x.positiveC)} / \${nfmt(x.mdaAir)}\`,left,y+47);});
 host.replaceChildren(c);
}
window.addEventListener('rc21:redraw',()=>{try{if(computed&&computed.r)drawChart()}catch(_){}});
document.addEventListener('toggle',e=>{try{if(e.target&&e.target.open&&e.target.contains($a('airGraph'))&&computed&&computed.r)drawChart()}catch(_){}},true);`;
h = swapBetween(h, 'function drawChart(){', "$a('airGraph').replaceChildren(c);\n}", drawChart, 'air chart');

/* ----- (바) v2.1: 처음 쓰는 사람의 기본 테마 = 기기 설정(밝음/어두움) 따르기. 직접 고른 테마는 그대로 유지된다. ----- */
h = swap(h, "settings={theme:'light',fontSize:16,lineHeight:1.55,lang:'ko',autoSave:false}", "settings={theme:'system',fontSize:16,lineHeight:1.55,lang:'ko',autoSave:false}", 'default theme');
h = swap(h, "()=>{settings.theme='light';settings.fontSize=16", "()=>{settings.theme='system';settings.fontSize=16", 'reset theme');

/* ----- 스크립트 ----- */
h = swap(h, '</script>\n</body></html>', `</script>\n<script id="gm20iso7503-core">\n${isoCore}\n</script>\n<script id="gm20iso7503-ui">\n${isoUi}\n</script>\n<script id="rc21ux-script">\n${uxJs}\n</script>\n</body></html>`, 'scripts');

// 문법 점검: 들어 있는 스크립트 블록을 모두 파싱해 본다(실행하지 않음)
let blocks = 0;
for (const m of h.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)) { blocks++; try { new vm.Script(m[1], { filename: `lab/index.html#script${blocks}` }); } catch (e) { throw new Error(`lab/index.html 의 ${blocks}번째 스크립트 문법 오류: ${e.message}`); } }
write('lab/index.html', h);

/* ================= lab/manual.html ================= */
let m = read('source/base/manual_v1.5.html');
m = swap(m, '<title>GM Frisker Lab 1.4 · 수식·근거 안내서</title>', `<meta name="robots" content="noindex, nofollow"><meta name="theme-color" content="#ffffff">${ICON}<title>GM Frisker Lab ${VERSION} · 수식·근거 안내서</title>`, 'manual title');
m = swap(m, 'GM FRISKER LAB · METHODS v1.5', `GM FRISKER LAB · METHODS v${VERSION}`, 'manual gate');
m = swap(m, '<div class="brand">GM Frisker Lab · v1.4 방법 안내서</div>', `<div class="brand">GM Frisker Lab · v${VERSION} 방법 안내서</div>`, 'manual brand');
m = after(m, '<a href="index.html">← 계산기로 돌아가기</a>', '<a href="../index.html">⌂ 통합 홈</a>', 'manual home');
m = swap(m, '<a href="#air">17. Air Sampler P/G/I</a>', '<a href="#air">17. Air Sampler P/G/I</a><a href="#iso7503">18. ISO 7503 표면오염</a>', 'manual toc', 2);
m = swap(m, '</section><footer>교육·연구용.', `</section>${isoManual}<footer>교육·연구용.`, 'manual section');
m = swap(m, BASE_SHA, gate.sha256, 'manual sha256');
m = swap(m, `const off='${BASE_FNV}'`, `const off='${gate.fnv1a}'`, 'manual fnv');
// v2.1: 터치 영역 44px, 넓은 표·수식은 옆으로 밀어 보기
m = swap(m, '</style><style>.airguide h1', '</style><style id="rc21manual">@media(max-width:820px){.top-actions button,.top-actions a{min-width:44px;min-height:44px}}pre,table{-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain}</style><style>.airguide h1', 'manual css');
write('lab/manual.html', m);

/* ================= index.html (첫 화면) ================= */
let p = read('source/portal.html');
p = p.split('__SHA256__').join(gate.sha256).split('__FNV__').join(gate.fnv1a).split('__VERSION__').join(VERSION).split('__DATE__').join(DATE);
if (/__[A-Z0-9]+__/.test(p)) throw new Error('portal.html 에 채워지지 않은 자리표시가 남아 있습니다.');
for (const s of p.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(s[1], { filename: 'index.html#script' });
write('index.html', p);

/* ================= sw.js · suite.json ================= */
const stamp = crypto.createHash('sha256').update(p).update(h).update(m).digest('hex').slice(0, 12);
write('sw.js', read('source/sw.template.js').replace('__CACHE__', `${VERSION}-${stamp}`));
write('suite.json', JSON.stringify({ app: 'radcontam-lab', v: VERSION, build: stamp }) + '\n');

const kb = f => (fs.statSync(path.join(root, f)).size / 1024).toFixed(1) + ' KB';
console.log(`index.html      ${kb('index.html')}\nlab/index.html  ${kb('lab/index.html')}  (스크립트 ${blocks}개 문법 통과)\nlab/manual.html ${kb('lab/manual.html')}\nsw.js           캐시 이름 radcontam-${VERSION}-${stamp}\n빌드 완료`);
