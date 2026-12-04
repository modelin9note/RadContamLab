// 접속 비밀번호 바꾸기: 새 비밀번호의 요약값을 source/gate.config.json 에 적는다. 비밀번호 자체는 어디에도 저장하지 않는다.
// 실행 (비밀번호가 명령 기록에 남지 않도록 표준 입력으로 받는다):
//   node tools/set_password.mjs          ← 실행 후 새 비밀번호를 입력하고 Enter
//   printf '%s' '새비밀번호' | node tools/set_password.mjs
// 그다음 node tools/build.mjs 로 다시 빌드하고 배포한다. 이전에 '7일간 유지'를 켠 기기도 새 비밀번호를 다시 물어본다.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'source/gate.config.json');
const SALT = 'gm-frisker-mobile-v12|'; // 계산기·안내서·첫 화면이 함께 쓰는 값. 바꾸면 안 된다.

const fnv1a = text => { let n = 2166136261 >>> 0; for (let i = 0; i < text.length; i++) n = Math.imul(n ^ text.charCodeAt(i), 16777619) >>> 0; return n.toString(16).padStart(8, '0'); };
const digests = pwd => ({ sha256: crypto.createHash('sha256').update(SALT + pwd, 'utf8').digest('hex'), fnv1a: fnv1a(SALT + pwd) });

async function readPassword() {
  if (!process.stdin.isTTY) { let s = ''; for await (const chunk of process.stdin) s += chunk; return s.replace(/\r?\n$/, ''); }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise(r => rl.question('새 접속 비밀번호: ', r)); rl.close(); return answer;
}

if (process.argv.includes('--check')) {       // 현재 설정이 주어진 비밀번호와 맞는지만 확인
  const pwd = await readPassword(), cur = JSON.parse(fs.readFileSync(file, 'utf8')), d = digests(pwd);
  const ok = d.sha256 === cur.sha256 && d.fnv1a === cur.fnv1a;
  console.log(ok ? '일치: 현재 설정된 비밀번호입니다.' : '불일치: 현재 설정된 비밀번호가 아닙니다.'); process.exit(ok ? 0 : 1);
}
const pwd = await readPassword();
if (pwd.length < 4) { console.error('비밀번호는 4자 이상이어야 합니다.'); process.exit(1); }
const cur = JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, JSON.stringify({ ...cur, ...digests(pwd) }, null, 2) + '\n');
console.log('source/gate.config.json 을 갱신했습니다. 이어서 node tools/build.mjs 를 실행하세요.');
