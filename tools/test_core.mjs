// ISO 7503 계산 코어 수치 검증 (Node 단독 실행: node tools/test_core.mjs)
// 기준값은 Python statistics.NormalDist + 고정점 반복으로 만든 독립 구현 결과다.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const C = require(path.join(here, '../source/iso7503.core.js'));

const results = [];
const close = (a, b, rel = 1e-9) => Math.abs(a - b) <= rel * Math.max(1e-12, Math.abs(a), Math.abs(b));
const t = (name, cond, detail = '') => results.push({ name, pass: !!cond, detail });

// 1) 정규분포 함수
const q = [[1e-10, -6.361340902404057], [0.001, -3.090232306167813], [0.025, -1.9599639845400538], [0.4875, -0.031337982021426604], [0.95, 1.6448536269514715], [0.975, 1.9599639845400534], [0.999999, 4.753424308817086]];
for (const [p, x] of q) t(`qnorm(${p})`, close(C.qnorm(p), x, 1e-9), C.qnorm(p));
t('qnorm(0.5)=0', Math.abs(C.qnorm(0.5)) < 1e-12);
const cdf = [[-3, 0.0013498980316301035], [-1.2, 0.11506967022170828], [0, 0.5], [0.5, 0.691462461274013], [1.6448536269514722, 0.95], [1.959963984540054, 0.975], [5, 0.9999997133484282]];
for (const [x, p] of cdf) t(`Phi(${x})`, close(C.Phi(x), p, 1e-12), C.Phi(x));
t('Phi(-8) ≈ 6.22e-16', close(C.Phi(-8), 6.220960574271785e-16, 1e-6), C.Phi(-8));
t('Phi 대칭', close(C.Phi(1.3) + C.Phi(-1.3), 1, 1e-14));

// 2) 특성한계 — Python 기준값
const ref = {
  direct_default: [{ rg: 3, r0: 1, tg: 60, t0: 60, w: 1 / (0.4 * 15.5 * 0.5), urel: 0.10 }, { y: 0.6451612903225806, u: 0.10535439753906142, ystar: 0.09687348766403316, ydet: 0.2140850725433585, lo: 0.4386704663364226, hi: 0.8516521151326542, best: 0.6451612906249524, uBest: 0.10535439661324066 }],
  wipe_default: [{ rg: 1.5, r0: 0.5, tg: 60, t0: 60, w: 1 / (0.4 * 0.1 * 100 * 0.5), urel: Math.hypot(0.10, 0.05) }, { y: 0.5, u: 0.10704360482220938, ystar: 0.10617484506886526, ydet: 0.24311796326456878, lo: 0.2902010660465926, hi: 0.7098016788509893, best: 0.5000007811122671, uBest: 0.10704178051858812 }],
  zero_net: [{ rg: 1, r0: 1, tg: 60, t0: 60, w: 1 / (0.4 * 15.5 * 0.5), urel: 0.10 }, { y: 0, u: 0.05889489865646947, ystar: 0.09687348766403316, ydet: 0.2140850725433585, lo: 0.0018456472752501822, hi: 0.13200718649062756, best: 0.046991330348046416, uBest: 0.03550245005456076 }],
  asym: [{ rg: 0.9, r0: 0.5, tg: 100, t0: 600, w: 0.25, urel: 0.2, alpha: 0.05, beta: 0.10, gamma: 0.05 }, { y: 0.1, u: 0.031852524756027324, ystar: 0.03140694271928239, ydet: 0.0652689480051486, lo: 0.03801379153503042, hi: 0.16244133588522414, best: 0.10009207915699114, uBest: 0.03170752180576507 }],
  neg_net: [{ rg: 0.4, r0: 0.6, tg: 300, t0: 300, w: 2.0, urel: 0.15 }, { y: -0.4, u: 0.13012814197295422, ystar: 0.20805935515022286, ydet: 0.4622979270973333, lo: 0.0009818742711018014, hi: 0.12607939120745038, best: 0.03617165173774595, uBest: 0.03400417987245358 }]
};
for (const [name, [inp, exp]] of Object.entries(ref)) {
  const r = C.characteristic(inp);
  for (const k of Object.keys(exp)) {
    const ok = exp[k] === 0 ? Math.abs(r[k]) < 1e-12 : close(r[k], exp[k], k === 'lo' && name !== 'direct_default' ? 1e-6 : 1e-8);
    t(`${name}.${k}`, ok, `${r[k]} vs ${exp[k]}`);
  }
}

// 3) 닫힌 식과의 일치: α=β 이면 y# = (2y* + k²w/tg)/(1 − k²u_rel²)
{
  const w = 0.3, tg = 120, r = C.characteristic({ rg: 2, r0: 0.8, tg, t0: 240, w, urel: 0.12 });
  const k = C.qnorm(0.95);
  t('검출한계 닫힌 식(α=β)', close(r.ydet, (2 * r.ystar + k * k * w / tg) / (1 - k * k * 0.12 * 0.12), 1e-12));
  t('검출한계 > 결정임계값', r.ydet > r.ystar);
  const self = r.ystar + r.kb * Math.sqrt(w * w * ((r.ydet / w + 0.8) / tg + 0.8 / 240) + r.ydet * r.ydet * 0.12 * 0.12);
  t('검출한계 암시적 방정식 충족', close(self, r.ydet, 1e-12));
}
t('k²u_rel² ≥ 1 → 검출한계 없음', C.characteristic({ rg: 2, r0: 1, tg: 60, t0: 60, w: 1, urel: 0.7 }).ydet === Infinity);

// 4) 채널 평가와 물리적 일관성
const D = C.defaults();
const all = C.evaluateAll(D);
t('기본 직접법 a = 0.645161 Bq/cm²', close(all.direct.y, 2 / (0.4 * 15.5 * 0.5), 1e-12), all.direct.y);
t('기본 간접법 a_r = 0.5 Bq/cm²', close(all.wipe.y, 1 / (0.4 * 0.1 * 100 * 0.5), 1e-12), all.wipe.y);
t('기본 예제 검출', all.direct.detected && all.wipe.detected);
t('고착성 추정 = 직접 − 간접', close(all.combined.fixed, all.direct.y - all.wipe.y, 1e-12));
{
  const a = C.evaluateChannel('direct', { ...D.direct, entryMode: 'cps', gross: 3, background: 1 }, all.opts);
  const b = C.evaluateChannel('direct', { ...D.direct, entryMode: 'counts', gross: 180, background: 60 }, all.opts);
  t('cpm = cps = counts 동일 결과', close(a.y, all.direct.y) && close(b.y, all.direct.y) && close(a.ydet, b.ydet) && close(b.u, all.direct.u));
  const c = C.evaluateChannel('direct', { ...D.direct, effI: 80 }, all.opts);
  t('ε_i 2배 → 오염도·검출한계 1/2', close(c.y, all.direct.y / 2) && close(c.ydet, all.direct.ydet / 2));
  const d = C.evaluateChannel('direct', { ...D.direct, respMode: 'calfactor', calC: 1 / (0.4 * 15.5 * 0.5), uC: 10 }, all.opts);
  t('교정인자 C(A) 입력 = 인자 분해 입력', close(d.y, all.direct.y) && close(d.ydet, all.direct.ydet) && close(d.u, all.direct.u));
  const e = C.evaluateChannel('wipe', { ...D.wipe, F: 100 }, all.opts);
  t('F 0.1 → 1.0 이면 1/10', close(e.y, all.wipe.y / 10));
  const f = C.evaluateChannel('direct', { ...D.direct, tg: 240, tb: 240 }, all.opts);
  t('계수시간 증가 → 검출한계 감소', f.ydet < all.direct.ydet && close(f.y, all.direct.y));
  const g = C.evaluateChannel('direct', { ...D.direct, gross: 60 }, all.opts);
  t('순계수 0 → 미검출, 검출한계 양수', !g.detected && g.ydet > 0 && g.y === 0);
}
// 5) 입력 검증
t('계수시간 0 → 오류', !C.evaluateChannel('direct', { ...D.direct, tg: 0 }, all.opts).valid);
t('ε_i 120 % → 오류', !C.evaluateChannel('direct', { ...D.direct, effI: 120 }, all.opts).valid);
t('원시계수 비정수 → 오류', !C.evaluateChannel('direct', { ...D.direct, entryMode: 'counts', gross: 180.5 }, all.opts).valid);
t('빈 입력 → 오류', !C.evaluateChannel('wipe', { ...D.wipe, S: '' }, all.opts).valid);

// 6) 기준값 판정과 필요 계수시간
{
  const o = { ...all.opts, limit: 0.4 };
  const a = C.evaluateChannel('direct', D.direct, o);
  t('기준 0.4: 초과 판정', a.verdict.code === 'bad' && a.verdict.suitable && close(a.verdict.ratio, a.y / 0.4));
  const b = C.evaluateChannel('direct', D.direct, { ...all.opts, limit: 0.7 });
  t('기준 0.7: 미만이나 상한 초과', b.verdict.code === 'warn');
  const c = C.evaluateChannel('direct', D.direct, { ...all.opts, limit: 4 });
  t('기준 4: 미만(상한 포함)', c.verdict.code === 'ok');
  const d = C.evaluateChannel('direct', D.direct, { ...all.opts, limit: 0.04 });
  t('기준 0.04: 측정조건 부적합 + 필요시간 제시', !d.verdict.suitable && d.tNeed > 60);
  const chk = C.characteristic({ rg: 1, r0: 1, tg: d.tNeed, t0: d.tNeed, w: d.w, urel: d.urel });
  t('필요시간에서 검출한계 = 기준값', close(chk.ydet, 0.04, 1e-6), chk.ydet);
  t('달성 불가 기준 → null', C.requiredTime({ r0: 1, w: 1, urel: 0.1, alpha: .05, beta: .05, target: 1e-12 }) === null);
}
// 7) 효율 교정·단위·입력 환산
{
  const e = C.efficiencyFromSource({ unit: 'cps', gross: 101, background: 1, emission: 500, area: 100, W: 50 });
  t('ε_i = r_net/(q·W/S) = 0.4', close(e.eff, 0.4) && close(e.g, 0.5));
  const e2 = C.efficiencyFromSource({ unit: 'cpm', gross: 6060, background: 60, emission: 250, area: 10, W: 50 });
  t('선원이 창보다 작으면 g=1', close(e2.eff, 0.4) && e2.g === 1);
  t('1 Bq/cm² = 6000 dpm/100cm² = 10 kBq/m²', C.UNIT['dpm/100cm2'].f === 6000 && C.UNIT['kBq/m2'].f === 10 && C.UNIT['Bq/m2'].f === 1e4);
  t('1 Bq/cm² = 2702.7 pCi/100cm²', close(C.UNIT['pCi/100cm2'].f, 2702.7027027027025));
  const cv = C.convertEntry({ entryMode: 'cpm', gross: 180, background: 60, tg: 60, tb: 120 }, 'counts');
  t('cpm → counts 환산', cv.gross === 180 && cv.background === 120);
  const cv2 = C.convertEntry({ entryMode: 'counts', gross: 180, background: 120, tg: 60, tb: 120 }, 'cps');
  t('counts → cps 환산', close(cv2.gross, 3) && close(cv2.background, 1));
}
// 8) 피부선량 참고 환산
{
  const s = C.evaluateAll({ ...D, skin: { coef: 2, hours: 3 } }).skin;
  t('피부 참고 환산 = â·계수·시간', close(s.dose, all.direct.best * 6) && close(s.rate, all.direct.best * 2));
  t('계수 미입력 → 환산 없음', C.evaluateAll(D).skin === null);
}

const pass = results.filter(r => r.pass).length;
for (const r of results) if (!r.pass) console.log('FAIL', r.name, r.detail);
console.log(`ISO 7503 core: ${pass}/${results.length} 통과`);
if (process.argv.includes('--json')) console.log(JSON.stringify(results));
process.exit(pass === results.length ? 0 : 1);
