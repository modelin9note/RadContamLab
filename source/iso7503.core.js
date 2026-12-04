/* RadContam Lab v2.0 — ISO 7503 표면오염 평가 계산 코어
   순수 함수만 포함(DOM 비의존). 브라우저: window.GMIso7503Core / Node: module.exports.
   모델:  a = w · (r_g − r_0)
     직접법  w = 1 / (ε_i · W · ε_s)        또는 교정인자 C(A) [(Bq/cm²)/s⁻¹]
     간접법  w = 1 / (ε_i · F · S · ε_s)
   특성한계(결정임계값·검출한계·포함구간·최선추정값)는 ISO 11929-1의 계수율 모델 일반식을 따른 독립 구현이다.
   내장 계수는 사용법을 보여주는 예제이며 어떤 계측기의 교정값도 아니다. */
(function (root) {
'use strict';

const finite = x => typeof x === 'number' && Number.isFinite(x);
const pos = x => finite(x) && x > 0;
const SQRT2PI = Math.sqrt(2 * Math.PI);

function num(v) { if (v === '' || v === null || v === undefined) return NaN; const n = Number(v); return Number.isFinite(n) ? n : NaN; }

/** 표준정규 누적분포 Φ(x). Hart/West 알고리즘(배정밀도 수준). */
function Phi(x) {
  if (!finite(x)) return x === Infinity ? 1 : x === -Infinity ? 0 : NaN;
  const ax = Math.abs(x); let c;
  if (ax > 37) c = 0;
  else {
    const e = Math.exp(-ax * ax / 2);
    if (ax < 7.07106781186547) {
      let b = 3.52624965998911e-02 * ax + 0.700383064443688;
      b = b * ax + 6.37396220353165; b = b * ax + 33.912866078383; b = b * ax + 112.079291497871;
      b = b * ax + 221.213596169931; b = b * ax + 220.206867912376;
      c = e * b;
      b = 8.83883476483184e-02 * ax + 1.75566716318264;
      b = b * ax + 16.064177579207; b = b * ax + 86.7807322029461; b = b * ax + 296.564248779674;
      b = b * ax + 637.333633378831; b = b * ax + 793.826512519948; b = b * ax + 440.413735824752;
      c = c / b;
    } else {
      let b = ax + 0.65; b = ax + 4 / b; b = ax + 3 / b; b = ax + 2 / b; b = ax + 1 / b;
      c = e / b / SQRT2PI;
    }
  }
  return x > 0 ? 1 - c : c;
}

/** 표준정규 분위수 Φ⁻¹(p). Acklam 근사 + Halley 1회 보정. */
function qnorm(p) {
  if (!(p > 0 && p < 1)) return p === 0 ? -Infinity : p === 1 ? Infinity : NaN;
  const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
  const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
  const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
  const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
  const pl = 0.02425; let x, q, r;
  if (p < pl) { q = Math.sqrt(-2 * Math.log(p)); x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  else if (p <= 1 - pl) { q = p - 0.5; r = q * q; x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1); }
  else { q = Math.sqrt(-2 * Math.log(1 - p)); x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const e = Phi(x) - p, u = e * SQRT2PI * Math.exp(x * x / 2);
  if (finite(u)) x = x - u / (1 + x * u / 2);
  return x;
}

/** 출력 단위: Bq/cm² 값에 f를 곱한다. */
const UNIT = {
  'Bq/cm2': { f: 1, label: 'Bq/cm²' },
  'Bq/m2': { f: 1e4, label: 'Bq/m²' },
  'kBq/m2': { f: 10, label: 'kBq/m²' },
  'Bq/100cm2': { f: 100, label: 'Bq/100 cm²' },
  'dpm/100cm2': { f: 6000, label: 'dpm/100 cm²' },
  'pCi/100cm2': { f: 100 / 0.037, label: 'pCi/100 cm²' },
  'uCi/cm2': { f: 1 / 37000, label: 'μCi/cm²' }
};

function fmt(x, n = 4) {
  if (!finite(x)) return x === Infinity ? '∞' : '—';
  if (x === 0) return '0';
  const ax = Math.abs(x);
  if (ax >= 1e6 || ax < 1e-4) return x.toExponential(Math.max(2, n - 1));
  return Number(x.toPrecision(n)).toLocaleString('en-US', { maximumSignificantDigits: n });
}

const channelDefaults = kind => kind === 'direct'
  ? { entryMode: 'cpm', gross: 180, background: 60, tg: 60, tb: 60, respMode: 'factors', effI: 40, W: 15.5, effS: 0.5, calC: '', uEffI: 10, uEffS: 0, uC: 10 }
  : { entryMode: 'cpm', gross: 90, background: 30, tg: 60, tb: 60, effI: 40, effS: 0.5, F: 10, S: 100, uEffI: 10, uEffS: 0, uF: 0, uS: 5 };

const defaults = () => ({
  sampleId: 'SC-EXAMPLE-001', location: '교육용 예제 · 실측값 아님', surface: '', nuclide: '미지 β/γ 방출체(가정)', radiation: 'beta-high', operator: '',
  useDirect: true, useWipe: true,
  alpha: 5, beta: 5, gamma: 5,
  outputUnit: 'Bq/cm2', digits: '4', limit: '', remember: false,
  direct: channelDefaults('direct'), wipe: channelDefaults('wipe'),
  cal: { unit: 'cps', gross: '', background: '', emission: '', area: '' },
  skin: { coef: '', hours: '' }
});

/** 입력 방식(cpm | cps | counts)을 계수율 [s⁻¹]로 통일 */
function toRates(c) {
  const tg = num(c.tg), t0 = num(c.tb); let rg, r0, ng, n0, isRaw = false;
  if (c.entryMode === 'counts') { ng = num(c.gross); n0 = num(c.background); rg = ng / tg; r0 = n0 / t0; isRaw = true; }
  else { const k = c.entryMode === 'cps' ? 1 : 1 / 60; rg = num(c.gross) * k; r0 = num(c.background) * k; ng = rg * tg; n0 = r0 * t0; }
  return { rg, r0, ng, n0, tg, t0, isRaw };
}

/** 입력 방식 변경 시 물리량(계수율)을 보존하도록 수치를 환산 */
function convertEntry(c, to) {
  const r = toRates(c);
  const out = v => to === 'counts' ? null : to === 'cps' ? v : v * 60;
  if (to === 'counts') return { gross: finite(r.ng) ? Math.round(r.ng) : c.gross, background: finite(r.n0) ? Math.round(r.n0) : c.background };
  return { gross: finite(r.rg) ? Number(out(r.rg).toPrecision(12)) : c.gross, background: finite(r.r0) ? Number(out(r.r0).toPrecision(12)) : c.background };
}

/** 교정인자 w [(Bq/cm²)/s⁻¹] 와 상대 표준불확도 */
function calibrationFactor(kind, p) {
  const errors = [], terms = {}; let w, urel;
  const pct = v => num(v) / 100;
  const uOk = (...v) => v.every(x => finite(x) && x >= 0 && x <= 1);
  if (kind === 'direct' && p.respMode === 'calfactor') {
    w = num(p.calC); urel = pct(p.uC); terms.C = w;
    if (!pos(w)) errors.push('교정인자 C(A)는 0보다 커야 합니다.');
    if (!uOk(urel)) errors.push('상대 표준불확도(%)는 0~100 범위여야 합니다.');
    return { w, urel, mode: 'calfactor', terms, errors };
  }
  const effI = pct(p.effI), effS = num(p.effS), uI = pct(p.uEffI), uS_ = pct(p.uEffS);
  terms.effI = effI; terms.effS = effS;
  if (!(effI > 0 && effI <= 1)) errors.push('기기효율 ε_i는 0 초과 100 % 이하여야 합니다.');
  if (!(effS > 0 && effS <= 2)) errors.push('선원효율 ε_s는 0 초과 2 이하여야 합니다.');
  let denom;
  if (kind === 'direct') {
    const W = num(p.W); terms.W = W;
    if (!pos(W)) errors.push('검출창 면적 W는 0보다 커야 합니다.');
    denom = effI * W * effS; urel = Math.hypot(uI, uS_);
    if (!uOk(uI, uS_)) errors.push('상대 표준불확도(%)는 0~100 범위여야 합니다.');
  } else {
    const F = pct(p.F), S = num(p.S), uF = pct(p.uF), uA = pct(p.uS); terms.F = F; terms.S = S;
    if (!(F > 0 && F <= 1)) errors.push('제거인자 F는 0 초과 100 % 이하여야 합니다.');
    if (!pos(S)) errors.push('문지른 면적 S는 0보다 커야 합니다.');
    denom = effI * F * S * effS; urel = Math.hypot(uI, uS_, uF, uA);
    if (!uOk(uI, uS_, uF, uA)) errors.push('상대 표준불확도(%)는 0~100 범위여야 합니다.');
  }
  w = 1 / denom; terms.denom = denom;
  return { w, urel, mode: 'factors', terms, errors };
}

/** ISO 11929-1 계수율 모델의 특성한계.
    alpha, beta, gamma 는 확률(예: 0.05). */
function characteristic({ rg, r0, tg, t0, w, urel, alpha = 0.05, beta = 0.05, gamma = 0.05 }) {
  const ka = qnorm(1 - alpha), kb = qnorm(1 - beta);
  const y = w * (rg - r0);
  const uCount = Math.sqrt(Math.max(0, rg / tg + r0 / t0));          // u(r_net) [s⁻¹]
  const u = Math.sqrt(w * w * uCount * uCount + y * y * urel * urel);  // u(y)
  const u0 = w * Math.sqrt(Math.max(0, r0 * (1 / tg + 1 / t0)));      // ũ(0)
  const ystar = ka * u0;                                              // 결정임계값
  // 검출한계: y# = y* + k_β·ũ(y#),  ũ²(ỹ) = w²[(ỹ/w + r0)/tg + r0/t0] + ỹ²·u_rel²(w)
  const A = 1 - kb * kb * urel * urel, B = 2 * ystar + kb * kb * w / tg, Cq = ystar * ystar - kb * kb * u0 * u0;
  let ydet = Infinity;
  if (A > 0) { const disc = B * B - 4 * A * Cq; ydet = (B + Math.sqrt(Math.max(0, disc))) / (2 * A); }
  // 포함구간과 최선추정값
  let omega = NaN, lo = NaN, hi = NaN, best = NaN, uBest = NaN;
  if (u > 0 && finite(y)) {
    omega = Phi(y / u);
    if (omega > 1e-300) {
      const p = omega * (1 - gamma / 2), q = 1 - omega * gamma / 2;
      lo = y - qnorm(p) * u; hi = y + qnorm(q) * u;
      best = y + u * Math.exp(-y * y / (2 * u * u)) / (omega * SQRT2PI);
      uBest = Math.sqrt(Math.max(0, u * u - (best - y) * best));
      if (lo < 0) lo = 0;
    } else { lo = 0; hi = 0; best = 0; uBest = 0; }
  } else if (u === 0 && finite(y)) { omega = y > 0 ? 1 : 0.5; lo = hi = best = Math.max(0, y); uBest = 0; }
  return { y, u, uCount, u0, ystar, ydet, ka, kb, A, omega, lo, hi, best, uBest, detected: y > ystar, netRate: rg - r0 };
}

/** 검출한계가 target 이하가 되는 최소 시료 계수시간 t_g [s] (t_0/t_g 비율 유지). 달성 불가면 null */
function requiredTime({ r0, w, urel, alpha, beta, ratio = 1, target }) {
  if (!(pos(target) && pos(w) && finite(r0) && r0 >= 0 && pos(ratio))) return null;
  const det = tg => characteristic({ rg: r0, r0, tg, t0: tg * ratio, w, urel, alpha, beta }).ydet;
  let lo = 1e-2, hi = 1e7;
  if (!(det(hi) <= target)) return null;
  if (det(lo) <= target) return lo;
  for (let i = 0; i < 80; i++) { const mid = Math.sqrt(lo * hi); if (det(mid) <= target) hi = mid; else lo = mid; }
  return hi;
}

/** 채널(직접법/간접법) 하나의 전체 평가 */
function evaluateChannel(kind, cfg, opts) {
  const errors = [], warnings = [];
  const r = toRates(cfg), cf = calibrationFactor(kind, cfg);
  const alpha = num(opts.alpha) / 100, beta = num(opts.beta) / 100, gamma = num(opts.gamma) / 100;
  if (!(pos(r.tg) && pos(r.t0))) errors.push('시료·배경 계수시간은 0보다 커야 합니다.');
  if (!(finite(r.rg) && r.rg >= 0 && finite(r.r0) && r.r0 >= 0)) errors.push('총계수와 배경계수는 0 이상의 숫자여야 합니다.');
  if (r.isRaw && !(Number.isInteger(r.ng) && Number.isInteger(r.n0))) errors.push('원시계수(counts)는 0 이상의 정수여야 합니다.');
  if (!(alpha > 0 && alpha < 0.5 && beta > 0 && beta < 0.5 && gamma > 0 && gamma < 1)) errors.push('α·β는 0~50 %, γ는 0~100 % 사이(경계 제외)여야 합니다.');
  errors.push(...cf.errors);
  const base = { kind, valid: false, errors, warnings, rates: r, cf };
  if (errors.length) return base;

  const ch = characteristic({ rg: r.rg, r0: r.r0, tg: r.tg, t0: r.t0, w: cf.w, urel: cf.urel, alpha, beta, gamma });
  if (!finite(ch.y) || !finite(ch.u) || !finite(ch.ystar)) { errors.push('계산 범위를 벗어나 결과를 산출할 수 없습니다.'); return base; }

  if (!r.isRaw) warnings.push('계수율(cpm/cps) 입력: 계수율×계수시간으로 환산한 유효 계수로 통계를 계산합니다. 레이트미터 지시값이면 계수시간에 2τ(시정수의 2배)를 넣으십시오.');
  if (r.n0 === 0) warnings.push('배경계수가 0이면 결정임계값이 0으로 계산됩니다. 배경 계수시간을 늘려 유한한 배경계수를 확보하십시오.');
  else if (r.n0 < 10 || r.ng < 10) warnings.push('계수가 10 미만입니다. 정규근사 기반 특성한계는 저계수 영역에서 부정확할 수 있습니다.');
  if (!finite(ch.ydet)) warnings.push('k²·u_rel²(w) ≥ 1 이어서 검출한계가 존재하지 않습니다. 교정인자의 상대불확도를 줄여야 합니다.');
  if (cf.mode === 'factors' && cf.terms.effS > 1) warnings.push('선원효율 ε_s가 1을 넘습니다. 붕괴당 방출 입자가 여럿인 핵종 등 근거가 있는 경우에만 사용하십시오.');
  if (kind === 'direct') warnings.push('직접법 지시값은 고착성+제거성 오염의 합이며, 주변 선원·내부 오염 등 간섭 방사선의 영향을 받을 수 있습니다.');
  if (kind === 'wipe') {
    if (Math.abs(cf.terms.F - 0.1) < 1e-12) warnings.push('제거인자 F=0.1은 실험으로 정하지 않았을 때 쓰는 보수적 기본값입니다. 실제 제거성 오염을 과대평가할 수 있습니다.');
    warnings.push('간접법은 제거성(비고착성) 오염만 평가하며, 문지른 면적·압력·재질에 따라 F가 달라집니다.');
  }
  if (opts.radiation === 'alpha') warnings.push('α 방출체는 표면 거칠기·먼지·수분층의 자기흡수와 검출기 거리 변화에 매우 민감합니다.');
  if (opts.radiation === 'beta-low') warnings.push('저에너지 β(E_max < 0.15 MeV, 예: H-3)는 직접법으로 평가하기 어렵습니다. 간접법과 적합한 계측법을 검토하십시오.');

  const limit = num(opts.limit); let verdict = null, tNeed = null;
  if (pos(limit)) {
    const suitable = ch.ydet <= limit;
    if (!suitable) warnings.push('검출한계가 판정 기준값보다 큽니다. 이 측정조건으로는 기준 충족 여부를 확인할 수 없습니다(계수시간 증가·배경 저감 필요).');
    let code, text;
    if (ch.y > limit) { code = 'bad'; text = '기준 초과'; }
    else if (ch.hi > limit) { code = 'warn'; text = '기준 미만 · 상한은 초과'; }
    else { code = 'ok'; text = '기준 미만 (상한 포함)'; }
    verdict = { code, text, ratio: ch.y / limit, suitable };
    tNeed = requiredTime({ r0: r.r0, w: cf.w, urel: cf.urel, alpha, beta, ratio: r.t0 / r.tg, target: limit });
  }
  return { ...base, valid: true, ...ch, w: cf.w, urel: cf.urel, alpha, beta, gamma, limit: pos(limit) ? limit : null, verdict, tNeed };
}

/** 기준선원으로 기기효율 ε_i 산출: ε_i = r_net / (q_2π · g),  g = min(1, W/S_src) */
function efficiencyFromSource({ unit, gross, background, emission, area, W }) {
  const k = unit === 'cpm' ? 1 / 60 : 1, net = (num(gross) - num(background)) * k, q = num(emission), S = num(area), w = num(W);
  if (!(finite(net) && pos(q))) return null;
  const g = pos(S) && pos(w) && S > w ? w / S : 1;
  const eff = net / (q * g);
  return { net, g, eff, valid: eff > 0 && eff <= 1 };
}

/** 전체 평가: 직접법·간접법·고착성 추정·피부선량 참고 환산 */
function evaluateAll(st) {
  const opts = { alpha: st.alpha, beta: st.beta, gamma: st.gamma, limit: st.limit, radiation: st.radiation };
  const direct = st.useDirect ? evaluateChannel('direct', st.direct, opts) : null;
  const wipe = st.useWipe ? evaluateChannel('wipe', st.wipe, opts) : null;
  let combined = null;
  if (direct && wipe && direct.valid && wipe.valid) {
    const fixed = direct.y - wipe.y, uFixed = Math.hypot(direct.u, wipe.u);
    combined = { fixed, uFixed, removableFraction: direct.y > 0 ? wipe.y / direct.y : NaN, consistent: fixed >= -2 * uFixed };
  }
  let skin = null;
  const coef = num(st.skin && st.skin.coef), hours = num(st.skin && st.skin.hours);
  const ref = direct && direct.valid ? direct : null;
  if (ref && pos(coef) && finite(hours) && hours >= 0) {
    skin = { a: ref.best, rate: ref.best * coef, dose: ref.best * coef * hours, upper: ref.hi * coef * hours, coef, hours };
  }
  const cal = efficiencyFromSource({ ...(st.cal || {}), W: st.direct && st.direct.W });
  return { direct, wipe, combined, skin, cal, opts };
}

const api = { finite, pos, num, Phi, qnorm, UNIT, fmt, defaults, channelDefaults, toRates, convertEntry, calibrationFactor, characteristic, requiredTime, evaluateChannel, efficiencyFromSource, evaluateAll, VERSION: '2.0' };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.GMIso7503Core = api;
})(typeof window !== 'undefined' ? window : globalThis);
