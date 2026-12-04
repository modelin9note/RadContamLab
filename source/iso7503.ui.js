/* RadContam Lab v2.0 — ISO 7503 표면오염 모듈 화면 로직
   의존: GMIso7503Core(계산), 기존 페이지의 viewSelect·notify·rate·coeff(있을 때만 사용). 외부 네트워크 자원 없음. */
(() => {
'use strict';
if (typeof document === 'undefined') return;
const C = window.GMIso7503Core;
if (!C) return;

const $i = id => document.getElementById(id);
const H = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KEY = 'GM20_ISO7503_PROJECT_LOCAL_V1';
const SOFTWARE = 'GM Frisker Lab v2.0 · ISO 7503 표면오염';
const TITLE = { direct: '직접법 · 총 표면오염', wipe: '간접법 · 제거성 오염' };
const RAD = { 'beta-high': 'β · E_max ≥ 0.4 MeV', 'beta-mid': 'β · 0.15~0.4 MeV', 'beta-low': 'β · E_max < 0.15 MeV', alpha: 'α', photon: '광자 (X·γ)' };
const EXAMPLE_LOCATION = C.defaults().location;
let st = C.defaults(), res = null;

const say = m => { if (typeof notify === 'function') notify(m); };
const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const setPath = (o, p, v) => { const ks = p.split('.'), last = ks.pop(); ks.reduce((a, k) => a[k], o)[last] = v; };
const U = () => C.UNIT[st.outputUnit] || C.UNIT['Bq/cm2'];
const nfmt = v => C.fmt(v, Math.max(3, Number(st.digits) || 4));
const uv = v => `${nfmt(v * U().f)} ${U().label}`;
const pct = v => `${C.fmt(v * 100, 4)} %`;
const channels = () => ['direct', 'wipe'].filter(k => res[k]);
const unitOf = mode => mode === 'counts' ? '(counts)' : mode === 'cps' ? '(cps)' : '(cpm)';

function status(x) {
  if (!x) return { cls: '', text: '사용 안 함' };
  if (!x.valid) return { cls: 'bad', text: '입력 오류' };
  if (x.verdict) return { cls: x.verdict.code, text: x.verdict.text };
  return x.detected ? { cls: 'warn', text: '오염 검출 (a > a*)' } : { cls: 'ok', text: '결정임계값 이하' };
}
function intervalText(x) { return `[${nfmt(x.lo * U().f)}, ${nfmt(x.hi * U().f)}] ${U().label}`; }
function timeText(x) {
  if (!x.verdict || x.verdict.suitable) return '';
  if (x.tNeed === null) return '계수시간을 늘려도 기준값 수준의 검출한계에 도달할 수 없습니다(교정 불확도가 지배).';
  return `기준값 수준을 검출하려면 시료 계수시간 약 ${C.fmt(x.tNeed, 3)} s 이상이 필요합니다(t_0/t_g 비율 유지).`;
}

function bannerHtml() {
  const bad = channels().map(k => res[k]).find(x => !x.valid);
  if (bad) return `<strong class="air-err">계산 불가 (${bad.kind === 'direct' ? '직접법' : '간접법'}):</strong> ${H(bad.errors[0])}`;
  if (!channels().length) return '<strong class="air-err">평가 방법이 선택되지 않았습니다.</strong> 직접법 또는 간접법을 하나 이상 켜십시오.';
  const ex = st.location === EXAMPLE_LOCATION ? '현재는 교육용 예제값입니다. ' : '';
  return `<strong>${H(st.sampleId || '미지정 시료')}</strong> · ${H(st.nuclide || '핵종 미지정')} · ${H(RAD[st.radiation] || '')}. ${ex}결과는 교정·기하학·핵종 가정이 확인된 경우에만 정량값으로 쓸 수 있습니다.`;
}

function cardHtml(kind) {
  const x = res[kind];
  if (!x) return `<div class="air-resultcard"><h4><span>${TITLE[kind]}</span><span class="air-pill">사용 안 함</span></h4><small>계산 제외</small></div>`;
  if (!x.valid) return `<div class="air-resultcard"><h4><span>${TITLE[kind]}</span><span class="air-pill bad">입력 오류</span></h4><small>${H(x.errors.join(' / '))}</small></div>`;
  const s = status(x), tt = timeText(x);
  return `<div class="air-resultcard"><h4><span>${TITLE[kind]}</span><span class="air-pill ${s.cls}">${H(s.text)}</span></h4>
<strong class="value">${nfmt(x.y * U().f)}</strong><small>${U().label} · 측정값 a (부호 유지)</small>
<div class="air-mini">결정임계값 a* <b>${uv(x.ystar)}</b></div><div class="air-mini">검출한계 a# <b>${uv(x.ydet)}</b></div>
<div class="air-mini">표준불확도 u(a) <b>± ${uv(x.u)}</b></div><div class="air-mini">${pct(1 - x.gamma)} 포함구간 <b>${intervalText(x)}</b></div>
<div class="air-mini">최선추정값 â <b>${uv(x.best)} ± ${uv(x.uBest)}</b></div><div class="air-mini">순계수율 <b>${nfmt(x.netRate)} s⁻¹</b></div>
${x.verdict ? `<div class="air-mini">기준 대비 <b>${nfmt(x.verdict.ratio)}배</b> · 측정조건 <b>${x.verdict.suitable ? '적합 (a# ≤ 기준)' : '부적합 (a# > 기준)'}</b></div>` : ''}${tt ? `<div class="air-mini">${H(tt)}</div>` : ''}</div>`;
}

function stepCells(x) {
  const r = x.rates, t = x.cf.terms, cells = [
    ['01 총계수 / 배경계수', `${nfmt(r.ng)} / ${nfmt(r.n0)} counts${r.isRaw ? '' : ' (환산)'}`],
    ['02 계수시간 t_g / t_0', `${nfmt(r.tg)} / ${nfmt(r.t0)} s`],
    ['03 총계수율 r_g / 배경 r_0', `${nfmt(r.rg)} / ${nfmt(r.r0)} s⁻¹`],
    ['04 순계수율 r_g − r_0', `${nfmt(x.netRate)} s⁻¹`]];
  if (x.cf.mode === 'calfactor') cells.push(['05 교정인자 C(A) (직접 입력)', `${nfmt(t.C)} (Bq/cm²)/s⁻¹`]);
  else if (x.kind === 'direct') cells.push(['05 ε_i · W · ε_s', `${nfmt(t.effI)} × ${nfmt(t.W)} cm² × ${nfmt(t.effS)} = ${nfmt(t.denom)} cm²`]);
  else cells.push(['05 ε_i · F · S · ε_s', `${nfmt(t.effI)} × ${nfmt(t.F)} × ${nfmt(t.S)} cm² × ${nfmt(t.effS)} = ${nfmt(t.denom)} cm²`]);
  cells.push(
    ['06 교정인자 w', `${nfmt(x.w)} (Bq/cm²)/s⁻¹`], ['07 상대 표준불확도 u_rel(w)', pct(x.urel)],
    ['08 측정값 a = w · (r_g − r_0)', uv(x.y)], ['09 계수율 표준불확도 u(r_net)', `${nfmt(x.uCount)} s⁻¹`],
    ['10 표준불확도 u(a)', uv(x.u)], ['11 분위수 k(1−α) / k(1−β)', `${nfmt(x.ka)} / ${nfmt(x.kb)}`],
    ['12 참값 0일 때 불확도 ũ(0)', uv(x.u0)], ['13 결정임계값 a* = k(1−α) · ũ(0)', uv(x.ystar)],
    ['14 검출한계 a#', uv(x.ydet)], ['15 ω = Φ(a / u(a))', nfmt(x.omega)],
    [`16 ${pct(1 - x.gamma)} 포함구간`, intervalText(x)], ['17 최선추정값 â ± u(â)', `${uv(x.best)} ± ${uv(x.uBest)}`]);
  return cells;
}
function formulaOf(x) {
  const w = x.cf.mode === 'calfactor' ? 'w = C(A)' : x.kind === 'direct' ? 'w = 1 / (ε_i · W · ε_s)' : 'w = 1 / (ε_i · F · S · ε_s)';
  return `a = w · (r_g − r_0),  ${w}<br>u²(a) = w² · (r_g/t_g + r_0/t_0) + a² · u_rel²(w)<br>a* = k(1−α) · w · √(r_0/t_g + r_0/t_0),  a# = a* + k(1−β) · ũ(a#)`;
}
function stepsHtml() {
  const html = channels().map(k => {
    const x = res[k];
    if (!x.valid) return `<div class="air-stepblock"><h4>${TITLE[k]} · 입력 오류</h4><p class="air-note">${H(x.errors.join(' / '))}</p></div>`;
    return `<div class="air-stepblock"><h4>${TITLE[k]}</h4><div class="air-stepgrid">${stepCells(x).map(a => `<div class="air-step"><span>${H(a[0])}</span><strong>${H(a[1])}</strong></div>`).join('')}</div><div class="air-formula">${formulaOf(x)}</div><p class="air-note">${H(x.warnings.join(' / '))}</p></div>`;
  }).join('');
  return html || '<div class="air-note">선택된 평가 방법이 없습니다.</div>';
}
function comparisonHtml() {
  const cols = ['방법', '순계수율 (s⁻¹)', `a (${U().label})`, 'u(a)', 'a*', 'a#', '포함구간', '판정'];
  const rows = channels().filter(k => res[k].valid).map(k => { const x = res[k], f = U().f; return `<tr><th>${k === 'direct' ? '직접법' : '간접법'}</th><td>${nfmt(x.netRate)}</td><td>${nfmt(x.y * f)}</td><td>${nfmt(x.u * f)}</td><td>${nfmt(x.ystar * f)}</td><td>${nfmt(x.ydet * f)}</td><td>[${nfmt(x.lo * f)}, ${nfmt(x.hi * f)}]</td><td>${H(status(x).text)}</td></tr>`; }).join('');
  return `<table><thead><tr>${cols.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table><p class="air-note">a* 는 "오염이 없는데 있다고 판단할 확률 α"를, a# 는 "그 크기의 오염을 놓칠 확률 β"를 기준으로 정한 값입니다. a ≤ a* 이면 결과를 "&lt; a#" 로 보고하는 것이 일반적입니다.</p>`;
}
function combinedHtml() {
  const c = res.combined; if (!c) return '';
  const frac = C.finite(c.removableFraction) ? pct(c.removableFraction) : '—';
  return `<div class="iso-combined"><div><span>고착성 오염 추정 (직접 − 간접)</span><strong>${uv(c.fixed)}</strong><small>± ${uv(c.uFixed)} · 독립 가정</small></div><div><span>제거성 비율 (간접 ÷ 직접)</span><strong>${frac}</strong><small>F 가정에 비례</small></div><div><span>두 방법의 일관성</span><strong>${c.consistent ? '일관' : '재확인 필요'}</strong><small>${c.consistent ? '간접 ≤ 직접 (불확도 범위)' : '간접 > 직접: F·효율·면적 점검'}</small></div></div><p class="air-note">고착성 추정은 두 방법이 같은 표면·같은 핵종을 대표하고 F가 실험으로 정해졌을 때만 의미가 있습니다. F 기본값(10 %)을 쓴 경우 차이를 정량값으로 인용하지 마십시오.</p>`;
}
function skinHtml() {
  const s = res.skin;
  if (s) return `피부선량률 ≈ ${nfmt(s.rate)} μSv/h (â = ${nfmt(s.a)} Bq/cm² × ${nfmt(s.coef)})<br>${nfmt(s.hours)} h 등가선량 ≈ <b>${nfmt(s.dose)} μSv</b> · 포함구간 상한 기준 ≈ ${nfmt(s.upper)} μSv`;
  if (C.pos(C.num(st.skin.coef)) && !(res.direct && res.direct.valid)) return '직접법의 유효한 결과가 있어야 환산할 수 있습니다.';
  return '환산계수와 지속시간을 입력하면 직접법 최선추정값으로 피부 등가선량을 어림합니다.';
}
function calHtml() {
  const c = res.cal;
  if (!c) return '기준선원 계수율과 표면방출률을 입력하면 ε_i를 계산합니다.';
  return `r_net = ${nfmt(c.net)} s⁻¹ · 기하보정 g = ${nfmt(c.g)} → <b>ε_i = ${C.fmt(c.eff * 100, 5)} %</b>${c.valid ? '' : ' <span class="air-err">(0~100 % 범위를 벗어남: 입력 확인)</span>'}`;
}

function render() {
  res = C.evaluateAll(st);
  $i('isoWarn').innerHTML = bannerHtml();
  const kpi = (x, id, sub, subText) => { $i(id).textContent = x && x.valid ? nfmt(x.y * U().f) : x ? '입력 오류' : '—'; $i(sub).textContent = x && x.valid ? `${U().label} · a# ${nfmt(x.ydet * U().f)}` : subText; };
  kpi(res.direct, 'isoKDirect', 'isoKDirectSub', '고착성 + 제거성');
  kpi(res.wipe, 'isoKWipe', 'isoKWipeSub', '스미어 시료');
  const valid = channels().map(k => res[k]).filter(x => x.valid), order = { bad: 3, warn: 2, ok: 1, '': 0 };
  const worst = valid.map(status).sort((a, b) => order[b.cls] - order[a.cls])[0];
  $i('isoKVerdict').textContent = worst ? worst.text : '—';
  $i('isoKVerdictSub').textContent = C.pos(C.num(st.limit)) ? `기준 ${nfmt(C.num(st.limit) * U().f)} ${U().label} · 참고 판정` : '결정임계값 기준 · 기준값 미입력';
  $i('isoResultCards').innerHTML = cardHtml('direct') + cardHtml('wipe');
  $i('isoCombined').innerHTML = combinedHtml();
  $i('isoSteps').innerHTML = stepsHtml();
  $i('isoComparison').innerHTML = comparisonHtml();
  $i('isoSkin').innerHTML = skinHtml();
  $i('isoCalResult').innerHTML = calHtml();
}
function update() {
  try { render(); if (st.remember) { try { localStorage.setItem(KEY, JSON.stringify({ inputs: st, version: '2.0' })); } catch (_) { /* 저장 불가 환경 */ } } }
  catch (e) { $i('isoWarn').innerHTML = `<strong class="air-err">계산 예외:</strong> ${H(e.message || e)}`; }
}
function setUI() {
  document.querySelectorAll('#view-iso7503 [data-iso]').forEach(el => { const v = getPath(st, el.dataset.iso); if (el.type === 'checkbox') el.checked = !!v; else el.value = (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v))) ? '' : v; });
  document.querySelectorAll('#view-iso7503 [data-iso-unit]').forEach(el => { el.textContent = unitOf(st[el.dataset.isoUnit].entryMode); });
  document.querySelectorAll('#view-iso7503 [data-iso-show]').forEach(el => { const [ch, mode] = el.dataset.isoShow.split('.'); el.hidden = st[ch].respMode !== mode; });
  $i('iso-direct').classList.toggle('iso-off', !st.useDirect);
  $i('iso-wipe').classList.toggle('iso-off', !st.useWipe);
}

/* ---------- 내보내기 ---------- */
function meta() { return { software: SOFTWARE, module_version: C.VERSION, generated_at: new Date().toISOString(), scope: '교육·연구용 조건부 추정. 규격 적합성 인증이나 규제 판정이 아님.', model: 'a = w·(r_g − r_0); 특성한계는 ISO 11929-1 계수율 모델 일반식의 독립 구현' }; }
function slim(x) { if (!x) return null; const { cf, rates, ...rest } = x; return { ...rest, rates, calibration: cf }; }
function exportData() { return { meta: meta(), inputs: JSON.parse(JSON.stringify(st)), results: { direct: slim(res.direct), wipe: slim(res.wipe), combined: res.combined, skin: res.skin, efficiency_helper: res.cal }, notes: ['ISO 7503은 설비·시설·용기 표면이 대상이며 피부·의류 오염에는 적용되지 않는다.', 'ε_s 0.5 / 0.25, F 0.1 은 실측값이 없을 때의 보수적 기본값이다.', '직접법은 고착성+제거성 오염을, 간접법은 제거성 오염만 평가한다.', '판정은 사용자가 입력한 기준값과의 단순 비교이며 법적 판정이 아니다.'] }; }
function rowsExport() {
  const d = exportData(), ar = [[SOFTWARE, 'SURFACE CONTAMINATION'], ['timestamp', d.meta.generated_at], ['sample_id', st.sampleId], ['location', st.location], ['surface', st.surface], ['nuclide_hypothesis', st.nuclide], ['radiation', RAD[st.radiation] || st.radiation], ['operator', st.operator], ['alpha', C.num(st.alpha) / 100], ['beta', C.num(st.beta) / 100], ['gamma', C.num(st.gamma) / 100], ['limit_Bq_cm2', st.limit], ['output_unit', U().label]];
  for (const k of channels()) {
    const x = res[k]; ar.push(['---METHOD---', k]);
    if (!x.valid) { ar.push(['error', x.errors.join(' ; ')]); continue; }
    const t = x.cf.terms;
    ar.push(['entry_mode', st[k].entryMode], ['gross_counts', x.rates.ng], ['background_counts', x.rates.n0], ['t_gross_s', x.rates.tg], ['t_background_s', x.rates.t0], ['gross_rate_cps', x.rates.rg], ['background_rate_cps', x.rates.r0], ['net_rate_cps', x.netRate], ['response_mode', x.cf.mode], ['eff_instrument', t.effI ?? ''], ['window_area_cm2', t.W ?? ''], ['eff_source', t.effS ?? ''], ['removal_factor', t.F ?? ''], ['wiped_area_cm2', t.S ?? ''], ['calibration_factor_w', x.w], ['u_rel_w', x.urel], ['a_Bq_cm2', x.y], ['a_output', x.y * U().f], ['u_a_Bq_cm2', x.u], ['decision_threshold_Bq_cm2', x.ystar], ['detection_limit_Bq_cm2', x.ydet], ['coverage_lower_Bq_cm2', x.lo], ['coverage_upper_Bq_cm2', x.hi], ['best_estimate_Bq_cm2', x.best], ['u_best_Bq_cm2', x.uBest], ['detected_above_threshold', x.detected], ['limit_ratio', x.verdict ? x.verdict.ratio : ''], ['verdict', x.verdict ? x.verdict.text : ''], ['procedure_suitable', x.verdict ? x.verdict.suitable : ''], ['required_count_time_s', x.tNeed ?? ''], ['warnings', x.warnings.join(' ; ')]);
  }
  if (res.combined) ar.push(['---COMBINED---', ''], ['fixed_estimate_Bq_cm2', res.combined.fixed], ['u_fixed_Bq_cm2', res.combined.uFixed], ['removable_fraction', res.combined.removableFraction]);
  if (res.skin) ar.push(['---SKIN (reference only)---', ''], ['coefficient_uSv_h_per_Bq_cm2', res.skin.coef], ['hours', res.skin.hours], ['dose_uSv', res.skin.dose]);
  return ar;
}
const csvEsc = v => { const t = String(v ?? ''); return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const toCsv = rows => '\ufeff' + rows.map(r => r.map(csvEsc).join(',')).join('\r\n');
function dl(blob, name) { const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 3000); }
const dlText = (str, name, mime = 'text/plain;charset=utf-8') => dl(new Blob([str], { type: mime }), name);
const filename = ext => `GM_ISO7503_${String(st.sampleId || 'sample').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 35)}_${new Date().toISOString().slice(0, 10)}.${ext}`;
function textSummary() {
  const L = [`${SOFTWARE}`, `시료: ${st.sampleId} / 위치: ${st.location}`, `핵종: ${st.nuclide} / ${RAD[st.radiation] || ''}`, `생성: ${new Date().toLocaleString('ko-KR')}`, '', '방법 | 측정값 a | 결정임계값 a* | 검출한계 a# | u(a) | 판정'];
  for (const k of channels()) { const x = res[k], n = k === 'direct' ? '직접법' : '간접법'; L.push(x.valid ? `${n} | ${uv(x.y)} | ${uv(x.ystar)} | ${uv(x.ydet)} | ${uv(x.u)} | ${status(x).text}` : `${n} | 입력 오류: ${x.errors[0]}`); }
  if (res.combined) L.push('', `고착성 추정(직접 − 간접): ${uv(res.combined.fixed)} ± ${uv(res.combined.uFixed)}`);
  L.push('', '계산: a = (r_g − r_0)/(ε_i·W·ε_s) [직접], a_r = (r_g − r_0)/(ε_i·F·S·ε_s) [간접]', '주의: 교정·기하학·핵종 가정 확인 필수. 사용자 기준값과의 비교는 참고용이며 법적 판정이 아닙니다.');
  return L.join('\n');
}
function asMd() {
  const R = [`# ${SOFTWARE} 평가 보고`, `생성: ${new Date().toISOString()}`, `시료: **${st.sampleId}** · 위치: **${st.location}** · 표면: ${st.surface || '미입력'}`, `핵종(가정): ${st.nuclide} · 방사선: ${RAD[st.radiation] || ''} · 작성자/기기: ${st.operator || '미입력'}`, '', '## 결과 요약', '', '| 방법 | 측정값 a | 결정임계값 a* | 검출한계 a# | u(a) | 포함구간 | 최선추정값 | 판정 |', '|---|---:|---:|---:|---:|---|---:|---|'];
  for (const k of channels()) { const x = res[k], n = k === 'direct' ? '직접법' : '간접법'; R.push(x.valid ? `| ${n} | ${uv(x.y)} | ${uv(x.ystar)} | ${uv(x.ydet)} | ${uv(x.u)} | ${intervalText(x)} | ${uv(x.best)} | ${status(x).text} |` : `| ${n} | 입력 오류 | | | | | | ${x.errors[0]} |`); }
  if (C.pos(C.num(st.limit))) R.push('', `판정 기준(사용자 입력): **${nfmt(C.num(st.limit))} Bq/cm²** — 단순 비교이며 법적 판정이 아님.`);
  if (res.combined) R.push('', `고착성 오염 추정(직접 − 간접): **${uv(res.combined.fixed)} ± ${uv(res.combined.uFixed)}** · 제거성 비율 ${C.finite(res.combined.removableFraction) ? pct(res.combined.removableFraction) : '—'}`);
  R.push('', '## 수식', '', '```text', '직접법   a   = (r_g − r_0) / (ε_i · W · ε_s)      또는 a = C(A) · (r_g − r_0)', '간접법   a_r = (r_g − r_0) / (ε_i · F · S · ε_s)', 'u²(a)   = w² · (r_g/t_g + r_0/t_0) + a² · u_rel²(w)', 'a*      = k(1−α) · w · sqrt(r_0/t_g + r_0/t_0)', 'a#      = a* + k(1−β) · ũ(a#),   ũ²(ã) = w² · [(ã/w + r_0)/t_g + r_0/t_0] + ã² · u_rel²(w)', '포함구간  a◁ = a − k_p·u(a), a▷ = a + k_q·u(a),  p = ω(1−γ/2), q = 1 − ωγ/2, ω = Φ(a/u(a))', '최선추정  â = a + u(a)·exp(−a²/2u²) / (ω·sqrt(2π))', '```', '');
  for (const k of channels()) { const x = res[k]; if (!x.valid) continue; R.push(`### ${TITLE[k]}`, '', '| 단계 | 값 |', '|---|---:|'); for (const [a, b] of stepCells(x)) R.push(`| ${a} | ${b} |`); R.push('', '확인 사항: ' + x.warnings.join(' / '), ''); }
  if (res.skin) R.push('## 피부 오염 참고 환산 (ISO 7503 범위 밖)', '', `- 환산계수(사용자 입력): ${nfmt(res.skin.coef)} (μSv/h)/(Bq/cm²), 지속시간 ${nfmt(res.skin.hours)} h`, `- 등가선량 어림: **${nfmt(res.skin.dose)} μSv** (포함구간 상한 기준 ${nfmt(res.skin.upper)} μSv)`, '');
  R.push('## 한계 및 주의', '- ISO 7503은 설비·시설·용기 표면이 대상이며 피부·의류 오염에는 적용되지 않습니다.', '- ε_s 0.5/0.25, F 0.1은 실측값이 없을 때의 보수적 기본값입니다.', '- 총계수만으로 핵종을 식별할 수 없으며, 혼합 핵종은 핵종별 교정이 필요합니다.', '- 본 결과는 ISO 7503·ISO 11929 개념을 따른 독립 구현의 조건부 추정이며 규격 적합성을 인증하지 않습니다.');
  return R.join('\n');
}
function copyText(v) { const fb = () => { const t = document.createElement('textarea'); t.value = v; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); say('복사했습니다.'); }; if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(v).then(() => say('클립보드에 복사했습니다.')).catch(fb); fb(); }
function reportPrintHtml() {
  const printed = new Date().toLocaleString('ko-KR'), list = channels();
  const mini = (k, v) => `<div class="mini"><span>${H(k)}</span><b>${H(v)}</b></div>`;
  const cards = list.map(k => { const x = res[k]; return x.valid ? `<article class="resultcard"><header><strong>${TITLE[k]}</strong><small>${H(status(x).text)}</small></header><div class="quant">${H(uv(x.y))}</div><div class="metrics">${mini('결정임계값 a*', uv(x.ystar))}${mini('검출한계 a#', uv(x.ydet))}${mini('u(a), k=1', uv(x.u))}${mini(pct(1 - x.gamma) + ' 포함구간', intervalText(x))}${mini('최선추정값 â', `${uv(x.best)} ± ${uv(x.uBest)}`)}</div></article>` : `<article class="resultcard"><header><strong>${TITLE[k]}</strong><small>입력 오류</small></header><p>${H(x.errors.join(' / '))}</p></article>`; }).join('');
  const detail = list.filter(k => res[k].valid).map(k => { const x = res[k]; return `<section class="detail"><h2>${TITLE[k]} — 단계별 산출값</h2><table><thead><tr><th>단계</th><th>결과 및 단위</th></tr></thead><tbody>${stepCells(x).map(a => `<tr><td>${H(a[0])}</td><td>${H(a[1])}</td></tr>`).join('')}</tbody></table><div class="formula">${formulaOf(x)}</div><p class="warnings">${H(x.warnings.join(' / '))}</p></section>`; }).join('');
  const comb = res.combined ? `<div class="formula">고착성 오염 추정(직접 − 간접) = <b>${H(uv(res.combined.fixed))}</b> ± ${H(uv(res.combined.uFixed))} · 제거성 비율 ${C.finite(res.combined.removableFraction) ? pct(res.combined.removableFraction) : '—'}</div>` : '';
  const skin = res.skin ? `<div class="formula">피부 오염 참고 환산(ISO 7503 범위 밖): ${nfmt(res.skin.coef)} (μSv/h)/(Bq/cm²) × ${nfmt(res.skin.hours)} h → <b>${nfmt(res.skin.dose)} μSv</b></div>` : '';
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>표면오염 평가 보고서 — ${H(st.sampleId)}</title><style>
 @page{size:A4;margin:14mm 13mm}*{box-sizing:border-box}body{font-family:system-ui,'Malgun Gothic','Apple SD Gothic Neo',sans-serif;color:#122b42;font-size:10.5px;margin:0;background:#fff;line-height:1.48;padding:10px}h1{font-size:21px;letter-spacing:-.6px;margin:8px 0}h2{font-size:13px;margin:12px 0 8px}.sub{font-size:11px;color:#577081;margin-bottom:17px}.brand{color:#107cad;font-weight:900;letter-spacing:.1em;font-size:11px}.meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:13px}.meta div{border:1px solid #dbe7ee;border-radius:7px;padding:8px}.meta span{color:#5d7281;font-size:9px;display:block;margin-bottom:4px}.meta b{font-size:12px}.results{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:14px}.resultcard{border:1px solid #cbdde7;border-radius:9px;padding:9px;break-inside:avoid}.resultcard header{display:flex;flex-direction:column;gap:4px}.resultcard small{font-size:9px;color:#607b8c}.quant{font-size:16px;font-weight:900;color:#086d94;margin:8px 0;word-break:break-word}.metrics{display:grid;gap:5px}.mini{display:flex;flex-direction:column;border-top:1px solid #e9eff2;padding-top:4px}.mini span{color:#648092;font-size:9px}.mini b{font-size:10px}.formula{padding:10px;border-radius:7px;background:#eaf3f8;font:10.5px ui-monospace,monospace;word-break:break-word;margin:10px 0}.detail{break-inside:avoid;margin:18px 0 0}.detail h2{border-left:4px solid #1584a6;padding-left:8px}.detail table{border-collapse:collapse;width:100%;font-size:10px}.detail th{background:#edf5f9;color:#3e596c}.detail th,.detail td{border:1px solid #d7e4eb;padding:5px 8px;text-align:left}.detail td:nth-child(2){font-variant-numeric:tabular-nums;word-break:break-word}.warnings{border-left:3px solid #bd8541;background:#fff9f1;padding:7px 9px;font-size:9.5px;line-height:1.5;margin-top:8px}.end{border-top:1px solid #d2dce3;margin-top:15px;padding-top:10px;color:#506879}.print-actions{position:sticky;top:0;display:flex;gap:8px;padding:8px 0;background:#fff}.print-actions button{font:inherit;padding:8px 14px;border:1px solid #b9cbd7;border-radius:8px;background:#eef5f9;cursor:pointer}
 @media print{.print-actions{display:none!important}body{padding:0;font-size:10px}h2{break-after:avoid}}
 </style></head><body><div class="print-actions"><button onclick="window.print()">인쇄 / PDF로 저장</button><button onclick="window.close()">닫기</button></div><div class="brand">GM FRISKER LAB 2.0 · ISO 7503 SURFACE CONTAMINATION</div><h1>표면오염 평가 보고서</h1><div class="sub">직접법 · 간접법(스미어) 조건부 계산 · ${H(printed)}</div>
 <section class="meta"><div><span>시료 ID / 위치</span><b>${H(st.sampleId)} / ${H(st.location)}</b></div><div><span>작성자 / 기기</span><b>${H(st.operator || '미입력')}</b></div><div><span>표면 / 핵종(가정)</span><b>${H(st.surface || '미입력')} / ${H(st.nuclide)}</b></div><div><span>방사선 / 판정 기준(사용자 입력)</span><b>${H(RAD[st.radiation] || '')} / ${C.pos(C.num(st.limit)) ? nfmt(C.num(st.limit)) + ' Bq/cm²' : '미입력'}</b></div></section>
 <section class="results">${cards}</section>${comb}${skin}${detail}
 <div class="end"><b>해석 한계:</b> ISO 7503은 설비·시설·용기 표면이 대상이며 피부·의류 오염에는 적용되지 않습니다. ε_s 0.5/0.25, F 0.1은 보수적 기본값입니다. 총계수만으로 핵종을 식별할 수 없습니다. 본 보고서는 ISO 7503·ISO 11929 개념을 따른 독립 구현의 조건부 추정이며, 교정성적서·품질보증·승인 절차 없이 규제 판정에 사용할 수 없습니다.</div></body></html>`;
}
function printPDF() {
  const html = reportPrintHtml(), popup = window.open('', '_blank');
  if (popup) { popup.document.open(); popup.document.write(html); popup.document.close(); popup.focus(); setTimeout(() => { try { popup.print(); } catch (_) { /* 사용자가 직접 인쇄 */ } }, 450); return; }
  dlText(html, filename('html'), 'text/html;charset=utf-8');
  say('새 창이 차단되어 보고서 HTML을 내려받았습니다. 파일을 열어 인쇄 → PDF로 저장하십시오.');
}
function exportPng() {
  const list = channels(), W = 1260, DPR = 2, pad = 65, Hgt = 470 + list.length * 400 + (res.combined ? 60 : 0);
  const c = document.createElement('canvas'); c.width = W * DPR; c.height = Hgt * DPR;
  const ctx = c.getContext('2d'); ctx.scale(DPR, DPR); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, Hgt);
  const text = (t, x, y, size = 24, bold = false, col = '#19384c') => { ctx.font = `${bold ? '700' : '400'} ${size}px system-ui,'Apple SD Gothic Neo','Malgun Gothic',sans-serif`; ctx.fillStyle = col; ctx.fillText(String(t), x, y); };
  const bar = y => { ctx.fillStyle = '#e7f2f7'; ctx.fillRect(pad, y, W - pad * 2, 2); };
  const cell = (label, value, x, y, w) => { ctx.fillStyle = '#edf5fb'; ctx.fillRect(x, y, w - 12, 73); text(label, x + 13, y + 24, 17, false, '#52687c'); text(value, x + 13, y + 56, 22, true); };
  const wrap = (t, x, y, width, max = 3, step = 25) => { ctx.font = '18px system-ui'; let line = '', n = 0; for (const word of String(t).split(/\s+/)) { const next = (line ? line + ' ' : '') + word; if (ctx.measureText(next).width > width && line) { text(line, x, y, 18, false, '#587088'); y += step; n++; line = word; if (n >= max) return; } else line = next; } if (line) text(line, x, y, 18, false, '#587088'); };
  let y = 54; text('GM FRISKER LAB 2.0', pad, y, 23, true, '#11749d'); y += 58; text('ISO 7503 표면오염 평가', pad, y, 39, true); y += 24; bar(y); y += 45;
  const metaLines = [['시료', st.sampleId], ['측정 위치', st.location], ['핵종(가정)', st.nuclide], ['방사선', RAD[st.radiation] || ''], ['판정 기준', C.pos(C.num(st.limit)) ? nfmt(C.num(st.limit)) + ' Bq/cm² (사용자 입력)' : '미입력'], ['분석 일시', new Date().toLocaleString('ko-KR')]];
  metaLines.forEach(([k, v], i) => text(`${k} : ${v}`.slice(0, 46), i % 2 ? 675 : pad, y + Math.floor(i / 2) * 39, 19));
  y += 150;
  for (const k of list) {
    const x = res[k]; text(TITLE[k], pad, y, 27, true, '#11749d'); y += 19; bar(y); y += 21;
    if (!x.valid) { wrap('입력 오류: ' + x.errors.join(' / '), pad, y + 20, 1130, 4); y += 340; continue; }
    const w = (W - pad * 2) / 3;
    cell('측정값 a / ' + U().label, nfmt(x.y * U().f), pad, y, w); cell('결정임계값 a*', nfmt(x.ystar * U().f), pad + w, y, w); cell('검출한계 a#', nfmt(x.ydet * U().f), pad + w * 2, y, w); y += 105;
    text('판정:', pad, y, 19, true); text(`${status(x).text} · u(a) = ${uv(x.u)}`, pad + 130, y, 19); y += 34;
    text('구간:', pad, y, 19, true); text(`${pct(1 - x.gamma)} ${intervalText(x)} · 최선추정 ${uv(x.best)}`, pad + 130, y, 19); y += 34;
    text('계수:', pad, y, 19, true); text(`r_g = ${nfmt(x.rates.rg)} / r_0 = ${nfmt(x.rates.r0)} s⁻¹ · t = ${nfmt(x.rates.tg)} / ${nfmt(x.rates.t0)} s`, pad + 130, y, 19); y += 34;
    text('교정:', pad, y, 19, true); text(`w = ${nfmt(x.w)} (Bq/cm²)/s⁻¹ · u_rel(w) = ${pct(x.urel)}`, pad + 130, y, 19); y += 42;
    wrap(x.warnings.join(' / '), pad, y, 1130, 3, 24); y += 92;
  }
  if (res.combined) { text(`고착성 추정(직접 − 간접): ${uv(res.combined.fixed)} ± ${uv(res.combined.uFixed)}`, pad, y, 21, true); y += 60; }
  bar(y); y += 38; wrap('교육·연구용 조건부 추정. ISO 7503은 피부·의류 오염에 적용되지 않습니다. 교정·기하학·핵종 가정을 확인해야 하며 사용자 기준값과의 비교는 법적 판정이 아닙니다.', pad, y, 1120, 3, 27);
  c.toBlob(b => { if (b) dl(b, filename('png')); else say('이미지 생성에 실패했습니다.'); }, 'image/png');
}

/* ---------- 불러오기 · 기존 계산 탭 연동 ---------- */
function merge(def, src) {
  const out = Array.isArray(def) ? [] : {};
  for (const k of Object.keys(def)) {
    const d = def[k], s = src && Object.prototype.hasOwnProperty.call(src, k) ? src[k] : undefined;
    if (d && typeof d === 'object') out[k] = merge(d, s && typeof s === 'object' ? s : {});
    else if (s === undefined) out[k] = d;
    else if (s === null) out[k] = '';
    else if (typeof d === 'boolean') out[k] = !!s;
    else if (typeof s === 'number' || typeof s === 'string') out[k] = typeof s === 'string' ? s.slice(0, 200) : s;
    else out[k] = d;
  }
  return out;
}
function fromImported(o) {
  const src = o && typeof o === 'object' ? (o.inputs || o) : null;
  if (!src || typeof src !== 'object' || typeof src.direct !== 'object' || typeof src.wipe !== 'object') throw Error('ISO 7503 표면오염 프로젝트 파일이 아닙니다.');
  const next = merge(C.defaults(), src);
  for (const k of ['direct', 'wipe']) if (!['cpm', 'cps', 'counts'].includes(next[k].entryMode)) next[k].entryMode = 'cpm';
  if (!['factors', 'calfactor'].includes(next.direct.respMode)) next.direct.respMode = 'factors';
  if (!C.UNIT[next.outputUnit]) next.outputUnit = 'Bq/cm2';
  if (!RAD[next.radiation]) next.radiation = 'beta-high';
  st = next; setUI(); update();
}
function copyFromGM() {
  try {
    if (typeof rate !== 'function' || typeof coeff !== 'function') throw Error('계산 탭의 상태를 읽을 수 없습니다.');
    const r = rate(), k = coeff(), core = typeof s !== 'undefined' ? s : null, d = st.direct;
    if (!(C.finite(r.g) && C.finite(r.b) && C.pos(r.tg) && C.pos(r.tb))) throw Error('계산 탭의 계수 입력이 유효하지 않습니다.');
    if (!C.pos(k.area) || !C.pos(k.K)) throw Error('계산 탭에서 면적이 미상이거나 응답계수가 유효하지 않아 가져올 수 없습니다.');
    if (core && core.rawMode) { d.entryMode = 'counts'; d.gross = core.grossCounts; d.background = core.bkgCounts; }
    else { d.entryMode = 'cps'; d.gross = Number(r.g.toPrecision(12)); d.background = Number(r.b.toPrecision(12)); }
    d.tg = r.tg; d.tb = r.tb;
    if (core && core.responseMode === 'factor') { d.respMode = 'factors'; d.effI = core.instrumentEff; d.effS = core.sourceEff / 100; d.W = k.area; }
    else { d.respMode = 'calfactor'; d.calC = Number((1 / (k.K * k.area)).toPrecision(10)); }
    st.useDirect = true; setUI(); update();
    say('계산 탭의 GM 계수값을 직접법에 가져왔습니다. 교정 조건을 다시 확인하십시오.');
  } catch (e) { alert(e.message); }
}

function attach() {
  const sec = $i('view-iso7503'); if (!sec) return;
  let saved = null; try { saved = localStorage.getItem(KEY); } catch (_) { /* 저장소 없음 */ }
  if (saved) { try { fromImported(JSON.parse(saved)); } catch (_) { setUI(); update(); } } else { setUI(); update(); }

  sec.addEventListener('input', e => { const el = e.target.closest('[data-iso]'); if (!el || el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'file') return; setPath(st, el.dataset.iso, el.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : el.value); update(); });
  sec.addEventListener('change', e => {
    const el = e.target.closest('[data-iso]'); if (!el) return; const p = el.dataset.iso;
    if (el.type === 'checkbox') { setPath(st, p, el.checked); if (p === 'remember' && !el.checked) { try { localStorage.removeItem(KEY); } catch (_) { /* noop */ } } setUI(); update(); return; }
    if (el.tagName !== 'SELECT') return;
    const v = el.value;
    if (p === 'direct.entryMode' || p === 'wipe.entryMode') { const ch = st[p.split('.')[0]]; if (v !== ch.entryMode) { Object.assign(ch, C.convertEntry(ch, v)); ch.entryMode = v; } }
    else if (p === 'cal.unit') { if (v !== st.cal.unit) { const f = v === 'cpm' ? 60 : 1 / 60; for (const k of ['gross', 'background']) if (C.finite(C.num(st.cal[k]))) st.cal[k] = Number((C.num(st.cal[k]) * f).toPrecision(12)); st.cal.unit = v; } }
    else setPath(st, p, v);
    setUI(); update();
  });
  sec.addEventListener('click', e => {
    const a = e.target.closest('[data-iso-effs]'); if (a) { const [ch, v] = a.dataset.isoEffs.split(':'); st[ch].effS = Number(v); setUI(); update(); return; }
    const w = e.target.closest('[data-iso-wipe]'); if (w) { if (w.dataset.isoWipe === 'F10') st.wipe.F = 10; else st.wipe.S = 100; setUI(); update(); return; }
    const j = e.target.closest('[data-iso-jump]'); if (j) $i(j.dataset.isoJump).scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $i('isoPreset').addEventListener('click', () => { if (!confirm('표면오염 입력을 교육용 예제로 복원합니까?')) return; const keep = st.remember; st = C.defaults(); st.remember = keep; setUI(); update(); });
  $i('isoCopyFromGM').addEventListener('click', copyFromGM);
  $i('isoCalApply').addEventListener('click', () => { const c = res && res.cal; if (!c || !c.valid) { say('유효한 ε_i가 계산되지 않았습니다.'); return; } st.direct.respMode = 'factors'; st.direct.effI = Number((c.eff * 100).toPrecision(6)); setUI(); update(); say('계산한 ε_i를 직접법에 적용했습니다.'); });
  $i('isoReportJump').addEventListener('click', () => $i('iso-export').scrollIntoView({ behavior: 'smooth' }));
  $i('isoCopySummary').addEventListener('click', () => copyText(textSummary()));
  $i('isoCopy').addEventListener('click', () => copyText(asMd()));
  $i('isoMd').addEventListener('click', () => dlText(asMd(), filename('md'), 'text/markdown;charset=utf-8'));
  $i('isoCsv').addEventListener('click', () => dlText(toCsv(rowsExport()), filename('csv'), 'text/csv;charset=utf-8'));
  $i('isoJson').addEventListener('click', () => dlText(JSON.stringify(exportData(), null, 2), filename('json'), 'application/json;charset=utf-8'));
  $i('isoPng').addEventListener('click', exportPng);
  $i('isoPdf').addEventListener('click', printPDF);
  $i('isoShare').addEventListener('click', async () => { const txt = textSummary(); try { if (navigator.share) await navigator.share({ title: 'ISO 7503 표면오염 평가 결과', text: txt }); else await copyText(txt); } catch (e) { if (e.name !== 'AbortError') alert('공유 또는 복사 실패: ' + e.message); } });
  $i('isoToConverter').addEventListener('click', () => { if (typeof viewSelect === 'function') viewSelect('converter'); });
  $i('isoForget').addEventListener('click', () => { try { localStorage.removeItem(KEY); } catch (_) { /* noop */ } st.remember = false; $i('isoRemember').checked = false; say('이 브라우저의 표면오염 저장 데이터를 삭제했습니다.'); });
  $i('isoImport').addEventListener('change', async e => { const file = e.target.files && e.target.files[0]; if (!file) return; try { if (file.size > 1e6) throw Error('1MB 이하 JSON만 허용'); fromImported(JSON.parse(await file.text())); say('표면오염 입력을 복원했습니다.'); } catch (err) { alert('파일 불러오기 실패: ' + err.message); } e.target.value = ''; });

  // 기존 화면 전환에 연결: 탭에 들어올 때 다시 계산하고, 주소의 #탭이름으로 바로 열 수 있게 한다.
  const prev = typeof viewSelect === 'function' ? viewSelect : null;
  if (prev) viewSelect = function (name) { prev(name); if (name === 'iso7503') update(); };
  const openHash = () => { const h = decodeURIComponent(location.hash.slice(1)); if (/^[a-z0-9]+$/.test(h) && $i('view-' + h) && typeof viewSelect === 'function') viewSelect(h); };
  window.addEventListener('hashchange', openHash); openHash();

  window.GM20Iso7503Test = {
    state: () => JSON.parse(JSON.stringify(st)), results: () => res,
    set: patch => { st = merge(C.defaults(), { ...st, ...patch, direct: { ...st.direct, ...(patch.direct || {}) }, wipe: { ...st.wipe, ...(patch.wipe || {}) }, cal: { ...st.cal, ...(patch.cal || {}) }, skin: { ...st.skin, ...(patch.skin || {}) } }); setUI(); update(); return res; },
    reset: () => { st = C.defaults(); setUI(); update(); return res; },
    load: fromImported, copyFromGM, printHtml: reportPrintHtml, md: asMd, csv: () => toCsv(rowsExport()), json: () => JSON.stringify(exportData()), text: textSummary, refresh: update
  };
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', attach, { once: true }); else attach();
})();
