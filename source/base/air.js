/* GM Frisker Lab v1.5 Air Sampling Module
   Self-contained. Dependency: pre-existing page DOM and helper viewSelect (for navigation only).
   No network resources. All coefficients below are instructional examples, never instrument calibrations.
*/
(() => {
'use strict';
const $a = id => document.getElementById(id);
const H = x => String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const pos=x=>finite(x)&&x>0;
const fmt=(x,n=5)=>!finite(x)?'—':x===0?'0':Math.abs(x)>=1e6||Math.abs(x)<.0001?x.toExponential(Math.max(2,n-1)):Number(x.toPrecision(n)).toLocaleString('en-US',{maximumSignificantDigits:n});
const tsec={s:1,min:60,h:3600,d:86400,y:31557600};
const flowM3Min={'L/min':.001,'m3/h':1/60,'m3/min':1,cfm:.028316846592};
const volM3={m3:1,L:.001,ft3:.028316846592};
const outConv={'Bq/m3':1,'mBq/m3':1000,'Bq/L':.001,'pCi/L':1/37,'pCi/m3':1/.037,'uCi/m3':1/37000,'dpm/m3':60};
const outLabel={'Bq/m3':'Bq/m³','mBq/m3':'mBq/m³','Bq/L':'Bq/L','pCi/L':'pCi/L','pCi/m3':'pCi/m³','uCi/m3':'μCi/m³','dpm/m3':'dpm/m³'};
const defaults=()=>({sampleId:'AIR-EXAMPLE-001',location:'교육용 시료 · 실측값 아님',operator:'',flow:30,flowUnit:'L/min',sampleTime:30,sampleTimeUnit:'min',volumeMode:'flow',volume:.9,volumeUnit:'m3',volumeBasis:'actual',tempC:20,pressure:101.325,refTempC:20,refPressure:101.325,flowUnc:5,outputUnit:'Bq/m3',digits:'5',limit:'',remember:false});
const mkFilter=(id)=>({id,enabled:true,radionuclide:id==='I'?'I-131 (가정)':id==='G'?'미지 기체상(가정)':'미지 입자상(가정)',media:id==='P'?'입자 포집 필터':id==='G'?'기체상 흡착 카트리지(성분 선택성 필요)':'요오드 흡착제/활성탄 카트리지',instrument:'GM-Frisker',entryMode:'rate',countUnit:'cpm',gross:id==='P'?180:id==='G'?60:90,background:60,grossCounts:id==='P'?180:id==='G'?60:90,bgCounts:60,rawVerified:false,countTime:60,bgTime:60,K:id==='P'?.2:id==='G'?.12:.1,kUnit:'cps/Bq',collection:id==='P'?90:id==='G'?70:80,recovery:90,aliquot:100,delay:0,delayUnit:'h',halfLife:id==='I'?8.02:0,halfLifeUnit:'d',uK:10,uCollection:5,uRecovery:5,uAliquot:0,calibrated:false,methodNote:'예제값; 매질·기하학·핵종별 교정 확인 필요'});
let g=defaults(), filters={P:mkFilter('P'),G:mkFilter('G'),I:mkFilter('I')}, active='P', computed={}, savedTime=null;
const KB='GM15_AIR_PROJECT_LOCAL_V1';
function fnum(v){if(v===''||v===null||v===undefined)return NaN;const n=Number(v);return Number.isFinite(n)?n:NaN}
function numval(x){return fnum(x)}
function GVal(){return {...g}}
function sampleMeta(){const now=new Date();return {software:'GM Frisker Lab v1.5',generated_at:now.toISOString(),version:'1.5',scope:'Conditional research/education estimation; not a radionuclide identifier or compliance certificate',calibration_warning:'All K factors must be calibrated for the filter, nuclide, instrument, geometry and counting protocol.'}}
function calcOne(f,cal){const warnings=[],stages={};
 if(!f.enabled)return {id:f.id,enabled:false,warnings:[],valid:false};
 const tg=fnum(f.countTime),tb=fnum(f.bgTime),K=fnum(f.K)*(f.kUnit==='percent'?.01:1),col=fnum(f.collection)/100,recovery=fnum(f.recovery)/100,aliquot=fnum(f.aliquot)/100;
 const volume=cal.volume,Ts=cal.sampleSec, hl=fnum(f.halfLife)*(tsec[f.halfLifeUnit]??1),td=fnum(f.delay)*(tsec[f.delayUnit]??1);
 let gr,br,Ng,Nb,realCounts=false;
 if(f.entryMode==='raw'){Ng=fnum(f.grossCounts);Nb=fnum(f.bgCounts);gr=Ng/tg;br=Nb/tb;realCounts=Number.isInteger(Ng)&&Number.isInteger(Nb)&&Ng>=0&&Nb>=0; if(!realCounts)warnings.push('원시계수는 0 이상의 정수여야 합니다.');}
 else{const unit=f.countUnit==='cps'?1:1/60;gr=fnum(f.gross)*unit;br=fnum(f.background)*unit;Ng=gr*tg;Nb=br*tb;warnings.push('cpm/cps 입력은 계수율로부터 계수를 환산한 값입니다. 실제 원시계수의 정수성은 확인되지 않았습니다.');}
 const net=gr-br,netCounts=net*tg,bgt=br*tg;
 const lambda=pos(hl)?Math.LN2/hl:0;
 const SF=pos(Ts)&&lambda>0?-Math.expm1(-lambda*Ts)/(lambda*Ts):1;
 const DF=Math.exp(-lambda*td),CF=lambda>0?-Math.expm1(-lambda*tg)/(lambda*tg):1;
 const response=K*col*recovery*aliquot*SF*DF*CF, denom=volume*response;
 const A=net/K, filterActivity=net/K, C=net/denom;
 const uRate=Math.sqrt(Math.max(0,Ng)/tg**2+Math.max(0,Nb)/tb**2);
 const variance0=br*tg*(1+tg/tb), Lc=1.645*Math.sqrt(Math.max(0,variance0)), Ld=2.71+3.29*Math.sqrt(Math.max(0,variance0));
 const criticalRate=Lc/tg, mdaAir=Ld/(tg*denom), mdaFilter=Ld/(tg*K);
 const relUnc=Math.hypot(fnum(g.flowUnc),fnum(f.uK),fnum(f.uCollection),fnum(f.uRecovery),fnum(f.uAliquot))/100;
 const uStat=uRate/denom, uSystem=Math.abs(C)*relUnc, uCombined=Math.hypot(uStat,uSystem), k95=1.96;
 let det=netCounts>Lc;
 if(f.kUnit==='percent'&&fnum(f.K)>100)warnings.push('유효효율(%)이 100%보다 클 수 없습니다. K 입력 단위를 점검하십시오.');
 if(!f.calibrated)warnings.push('핵종/매질/검출기/기하학에 대한 K 교정을 확인하지 않았습니다. 표시값은 조건부 추정입니다.');
 if(f.id==='G')warnings.push('G는 포집 대상 기체종/화학형과 흡착 매질을 지정해야 합니다. 일반 흡착 필터로 희가스(Xe, Kr 등)를 정량 포집한다고 가정할 수 없습니다.');
 if(f.id==='I')warnings.push('I 채널은 요오드 화학형(입자상·원소·유기요오드)에 따라 포집효율과 계측응답이 달라집니다. P/I 채널의 포집 중복 가능성에 주의하십시오.');
 if(f.id==='P')warnings.push('P 입자상 필터의 총 GM 계수율은 핵종의 종류를 특정하지 않으며, 라돈/토론 자핵종 기여와 자기흡수의 검토가 필요합니다.');
 if(lambda>0&&lambda*td>4)warnings.push('채취 후 지연 동안 큰 붕괴가 발생하여 보정값과 불확도가 급격히 증가할 수 있습니다.');
 if(lambda>0&&lambda*Ts>2)warnings.push('채취 중 뚜렷한 붕괴가 발생합니다. 일정 공기 중 농도·유량을 가정했으므로 시간 변화가 있다면 별도 적분이 필요합니다.');
 if(!(tg>0&&tb>0&&volume>0&&Ts>0&&K>0&&col>0&&col<=1&&recovery>0&&recovery<=1&&aliquot>0&&aliquot<=1&&td>=0&&hl>=0&&gr>=0&&br>=0&&DF>1e-100&&CF>0))warnings.push('계측시간, 계수율, 유효응답 K, 체적, 보정계수 또는 반감기에 유효하지 않은 값이 있습니다.');
 if(!finite(denom)||denom<=0||!finite(C)||!finite(mdaAir)||!finite(uCombined))warnings.push('0으로 나눔 또는 계산범위 초과로 결과를 산출할 수 없습니다.');
 let pExact=null;
 if(realCounts&&f.rawVerified&&typeof exactConditionalP==='function'){pExact=exactConditionalP(Ng,Nb,tg,tb);det=pExact<=.05;}
 if(realCounts&&!f.rawVerified)warnings.push('원시계수 입력의 출처 확인이 표시되지 않았습니다. exact Poisson 판정은 보류합니다.');
 if(bgt<10)warnings.push('배경 기대계수 10 미만: Currie형 정규근사 MDC는 부정확할 수 있습니다.');
 if(!finite(fnum(f.uK))||!finite(fnum(f.uCollection))||!finite(fnum(f.uRecovery))||!finite(fnum(f.uAliquot))||[f.uK,f.uCollection,f.uRecovery,f.uAliquot].some(x=>fnum(x)<0||fnum(x)>100))warnings.push('상대 표준불확도(%)는 0~100 범위여야 합니다.');
 stages.volume=volume;stages.grossCps=gr;stages.bgCps=br;stages.grossCounts=Ng;stages.bgCounts=Nb;stages.bgGrossEquiv=bgt;stages.netCps=net;stages.netCounts=netCounts;stages.lambda=lambda;stages.SF=SF;stages.DF=DF;stages.CF=CF;stages.K=K;stages.collection=col;stages.recovery=recovery;stages.aliquot=aliquot;stages.activity=filterActivity;stages.atEnd=filterActivity/(recovery*aliquot*DF*CF);stages.atInlet=C*volume;stages.response=response;stages.denom=denom;stages.criticalCounts=Lc;stages.detectableCounts=Ld;stages.uRate=uRate;stages.relUnc=relUnc;
 return {id:f.id,enabled:true,valid:!warnings.some(x=>x.includes('유효하지 않은')||x.includes('산출할 수 없습니다.')||x.includes('100%보다')||x.includes('0~100 범위'))&&finite(C)&&finite(mdaAir)&&finite(uCombined),C,positiveC:Math.max(0,C),mdaAir,mdaFilter,net,gr,br,Ng,Nb,netCounts,Lc,Ld,det,pExact,uStat,uSystem,uCombined,lo95:C-k95*uCombined,hi95:C+k95*uCombined,ratio:finite(fnum(g.limit))&&pos(fnum(g.limit))?C/fnum(g.limit):null,warnings,stages,source:f.radionuclide};
}
function calcGlobal(){let sampleSec=fnum(g.sampleTime)*(tsec[g.sampleTimeUnit]??60),volume;
 if(g.volumeMode==='measured')volume=fnum(g.volume)*(volM3[g.volumeUnit]??1);
 else volume=fnum(g.flow)*(flowM3Min[g.flowUnit]??.001)*(sampleSec/60);
 const vActual=volume;
 if(g.volumeBasis==='standard')volume=volume*fnum(g.pressure)/fnum(g.refPressure)*(fnum(g.refTempC)+273.15)/(fnum(g.tempC)+273.15);
 const warnings=[];
 if(!pos(volume)||!pos(sampleSec)||!finite(vActual))warnings.push('채취 유량·시간·적산 공기량이 0보다 커야 합니다.');
 if(g.volumeBasis==='standard'&&!(fnum(g.pressure)>0&&fnum(g.refPressure)>0&&fnum(g.tempC)>-273.15&&fnum(g.refTempC)>-273.15))warnings.push('절대압력/기체온도 입력이 물리적으로 유효하지 않습니다.');
 if(!(fnum(g.flowUnc)>=0&&fnum(g.flowUnc)<=100))warnings.push('공기량 상대 표준불확도는 0~100% 범위여야 합니다.');
 if(g.volumeMode==='measured')warnings.push('적산 체적은 검증된 유량계와 측정 유로를 기준으로 입력해야 합니다.');
 if(g.volumeBasis==='standard')warnings.push('현재 출력 농도는 표준상태 체적을 기준으로 합니다. 현장조건 m³와 혼동하지 마십시오.');
 return {volume,vActual,sampleSec,warnings};
}
function calcAll(){const cal=calcGlobal();const r={P:calcOne(filters.P,cal),G:calcOne(filters.G,cal),I:calcOne(filters.I,cal)};computed={cal,r};return computed;}
function warningText(){const c=computed.cal;const err=c.warnings.find(w=>w.includes('0보다')||w.includes('유효하지')||w.includes('0~100'));
 if(err)return `<strong class="air-err">계산 불가:</strong> ${H(err)}`;
 let w=[];if(!Object.values(filters).some(x=>x.calibrated))w.push('교정 확인 채널이 없습니다.');if(Object.values(filters).some(x=>x.id==='G'&&x.enabled))w.push('G는 기체종·포집매질 확인이 필요합니다.');
 return `<strong>${H(g.sampleId||'미지정 시료')}</strong> · ${w.join(' ')} ${g.location==='교육용 시료 · 실측값 아님'?'현재는 교육용 예제값입니다.':''} 결과는 조건부 추정이며 핵종 선택성을 보증하지 않습니다.`;
}
function airUnit(v){return v*outConv[g.outputUnit];}
function nfmt(v){return fmt(v,Math.max(3,Number(g.digits)||5));}
function unitVal(v){return `${nfmt(airUnit(v))} ${outLabel[g.outputUnit]}`;}
function filterForm(f){const fld=(key,label,unit='',type='number')=>`<label>${H(label)}${unit?` <span style="font-weight:400">(${H(unit)})</span>`:''}<input data-fkey="${key}" type="${type}" ${type==='number'?'step="any"':''} value="${H(f[key])}" /></label>`;
return `<div class="air-editorhead"><div><h4>${f.id} 채널 · ${f.id==='P'?'Particulate (입자상)':f.id==='G'?'Gas Sorbent (기체상 흡착)': 'Iodine (요오드 흡착)'}</h4><p>${f.id==='G'?'G는 기체 종류와 실제 포집 능력 확인 필수':f.id==='I'?'요오드의 물리·화학형과 흡착효율 확인 필수':'P는 에어로졸 및 입자결합 핵종에 적용'}</p></div><label class="air-toggle"><input type="checkbox" data-fkey="enabled" ${f.enabled?'checked':''}/> 사용</label></div>
<div class="air-quickstrip"><button data-fpreset="nodecay" type="button">붕괴보정 해제</button><button data-fpreset="iodine" type="button">I-131 반감기</button><button data-fpreset="cs137" type="button">Cs-137 반감기</button><button data-fpreset="demo" type="button">이 채널 예제 복원</button></div>
<div class="air-form">
${fld('radionuclide','대상 핵종 / 측정분류','','text')}${fld('media','필터 매질 / 기체 화학형','','text')}${fld('instrument','검출기·프로브','','text')}
<label>계수 입력 방식<select data-fkey="entryMode"><option value="rate" ${f.entryMode==='rate'?'selected':''}>계수율 입력 (cpm/cps)</option><option value="raw" ${f.entryMode==='raw'?'selected':''}>원시계수 (counts)</option></select></label>
${f.entryMode==='rate'?`<label>계수율 단위<select data-fkey="countUnit"><option value="cpm" ${f.countUnit==='cpm'?'selected':''}>cpm</option><option value="cps" ${f.countUnit==='cps'?'selected':''}>cps</option></select></label>${fld('gross','시료 총계수율')}${fld('background','배경계수율')}`:`${fld('grossCounts','시료 총계수 (counts)')}${fld('bgCounts','배경계수 (counts)')}`}
${f.entryMode==='raw'?'<label style="display:flex;flex-direction:row;align-items:center;gap:8px;min-height:43px"><input data-fkey="rawVerified" type="checkbox" '+(f.rawVerified?'checked':'')+' style="width:auto;min-height:unset">실측 원시계수 확인</label>':''}
${fld('countTime','시료 총계수시간','s')}${fld('bgTime','배경 계수시간','s')}${fld('K','유효응답 K',f.kUnit==='percent'?'% = counts/decay ×100':'cps/Bq')}
<label>K 단위<select data-fkey="kUnit"><option value="cps/Bq" ${f.kUnit==='cps/Bq'?'selected':''}>cps/Bq</option><option value="percent" ${f.kUnit==='percent'?'selected':''}>효율 % (동일 의미로 가정)</option></select></label>
${fld('collection','포집·전달 효율','%')}${fld('recovery','회수·보존율','%')}${fld('aliquot','계수한 시료 비율','%')}
${fld('halfLife','반감기 (0=붕괴보정 없음)')}
<label>반감기 단위<select data-fkey="halfLifeUnit">${Object.entries({s:'초',min:'분',h:'시간',d:'일',y:'년'}).map(([k,v])=>`<option value="${k}" ${k===f.halfLifeUnit?'selected':''}>${v}</option>`).join('')}</select></label>
${fld('delay','채취 종료~측정 시작 경과시간')}
<label>지연시간 단위<select data-fkey="delayUnit">${Object.entries({s:'초',min:'분',h:'시간',d:'일'}).map(([k,v])=>`<option value="${k}" ${k===f.delayUnit?'selected':''}>${v}</option>`).join('')}</select></label>
</div>
<details class="air-advanced"><summary>계수 효율·포집 효율의 불확도 / 교정 이력</summary><div class="air-form">
${fld('uK','K 상대 표준불확도','%')}${fld('uCollection','포집효율 상대 표준불확도','%')}${fld('uRecovery','회수율 상대 표준불확도','%')}${fld('uAliquot','시료분율 상대 표준불확도','%')}
<label style="justify-content:center;flex-direction:row;align-items:center"><input data-fkey="calibrated" type="checkbox" ${f.calibrated?'checked':''} style="min-height:unset;width:auto">검증된 교정자료 보유 (사용자 확인)</label>
${fld('methodNote','기하학·교정번호·시료 조건 기록','','text')}
</div><div class="air-banner light">K는 **해당 핵종·필터·프로브·거리·측정조건에 맞는 유효 cps/Bq**입니다. K에 이미 자기흡수/기하학 보정이 포함되어 있다면 같은 보정을 다시 곱하지 마십시오.</div></details>`;
}
function airRenderEditor(){const f=filters[active];$a('airFilterEditor').innerHTML=filterForm(f);document.querySelectorAll('[data-air-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.airFilter===active)));}
function renderResults(){calcAll();$a('airWarn').innerHTML=warningText();$a('airKVolume').textContent=nfmt(computed.cal.volume)+' m³';
const ar=Object.values(computed.r).filter(v=>v.enabled&&v.valid);const detected=ar.filter(x=>x.det).length;
$a('airKMax').textContent=ar.length?nfmt(Math.max(...ar.map(x=>airUnit(x.positiveC)))):'—';$a('airKMaxSub').textContent=outLabel[g.outputUnit]+' · 0 미만 순계수는 0 처리';$a('airKDetect').textContent=`${detected} / ${ar.length} 채널`;
const html=Object.values(computed.r).map(x=>{
 const f=filters[x.id];if(!x.enabled)return `<div class="air-resultcard"><h4>${x.id} · ${H(f.radionuclide)} <span class="air-pill">비활성</span></h4><small>계산 제외</small></div>`;
 if(!x.valid)return `<div class="air-resultcard"><h4>${x.id} · ${H(f.radionuclide)} <span class="air-pill bad">입력 오류</span></h4><small>${H(x.warnings.at(-1)||'유효한 입력 필요')}</small></div>`;
 const flag=x.det?'검출 신호':'결정임계 미달';const tag=x.det?'ok':'warn';
 return `<div class="air-resultcard"><h4><span>${x.id} · ${H(f.radionuclide)}</span><span class="air-pill ${tag}">${flag}</span></h4>
<strong class="value">${nfmt(airUnit(x.C))}</strong><small>${outLabel[g.outputUnit]} · 부호 유지 추정</small>
<div class="air-mini">MDC<sub>air</sub> <b>${unitVal(x.mdaAir)}</b></div><div class="air-mini">u(C) <b>± ${unitVal(x.uCombined)}</b></div><div class="air-mini">순계수 <b>${nfmt(x.net*60)} cpm</b></div>${x.pExact!==null?`<div class="air-mini">정확 Poisson p: <b>${nfmt(x.pExact)}</b></div>`:''}<div class="air-mini">교정 <b>${f.calibrated?'사용자 확인':'미확인'}</b></div>
${x.ratio!==null?`<div class="air-mini">사용자 기준 대비 <b>${nfmt(x.ratio)}배</b></div>`:''}</div>`;
}).join('');$a('airResultCards').innerHTML=html;
renderSteps();renderComparison();renderSum();}
function renderSteps(){let html='';for(const x of Object.values(computed.r)){if(!x.enabled)continue;const f=filters[x.id];let st=x.stages||{};
 const cells=[['01 채취 공기량 (V)',`${nfmt(computed.cal.volume)} m³`],['02 시료/배경 계수',`${nfmt(x.Ng)} / ${nfmt(x.Nb)} counts`],['03 총계수율 / 배경',`${nfmt(x.gr)} / ${nfmt(x.br)} cps`],['04 순계수율 r_net',`${nfmt(x.net)} cps`],['05 유효응답 K',`${nfmt(st.K)} cps/Bq`],['06 필터 회수계수 ηcol·ηrec·f',`${nfmt(st.collection)} × ${nfmt(st.recovery)} × ${nfmt(st.aliquot)}`],['07 붕괴상수 λ',`${nfmt(st.lambda)} s⁻¹`],['08 채취 중 붕괴 F_s',nfmt(st.SF)],['09 채취 후 붕괴 F_d',nfmt(st.DF)],['10 계측 중 붕괴 F_c',nfmt(st.CF)],['10-1 채취 종료시 포집 방사능',`${nfmt(st.atEnd)} Bq`],['10-2 공기 유입 전 등가 방사능',`${nfmt(st.atInlet)} Bq`],['11 필터에 대응하는 방사능 (계측시)',`${nfmt(st.activity)} Bq`],['12 전체 유효응답 K_eff',`${nfmt(st.response)} cps/Bq`],['13 분모 K_eff·V',`${nfmt(st.denom)} cps·m³/Bq`],['14 공기 중 농도 C',unitVal(x.C)],['15 계수율 표준불확도 u(r)',`${nfmt(st.uRate)} cps`],['16 결합 표준불확도 u(C)',unitVal(x.uCombined)],['17 검출 결정임계 Lc',`${nfmt(x.Lc)} net counts`],['17-1 조건부 Poisson 정확 p',x.pExact===null?'미확인 / 미적용':nfmt(x.pExact)],['18 최소검출가능 순계수 LD',`${nfmt(x.Ld)} counts`],['19 최소검출가능 농도 MDCair',unitVal(x.mdaAir)]];
 html+=`<div class="air-stepblock"><h4>${x.id} · ${H(f.radionuclide)} ${!x.valid?'· 입력 오류':''}</h4><div class="air-stepgrid">${cells.map(a=>`<div class="air-step"><span>${H(a[0])}</span><strong>${H(a[1])}</strong></div>`).join('')}</div><div class="air-formula">C_air = (R_gross − R_background) / [V × K × η_capture × η_recovery × f_count × F_sampling × F_delay × F_count]</div><p class="air-note">${H(x.warnings.join(' / '))}</p></div>`;
}
$a('airSteps').innerHTML=html||'<div class="air-note">선택된 필터가 없습니다.</div>';
}
function renderComparison(){const cols=['구분','순계수(cps)','농도(Bq/m³)','검출판정','MDCair (Bq/m³)','u_stat','u_system','u_combined','95% 근사 범위'];
 const rows=Object.values(computed.r).filter(x=>x.enabled).map(x=>`<tr><th>${x.id}</th><td>${nfmt(x.net)}</td><td>${nfmt(x.C)}</td><td>${x.det?'검출 신호':'임계 미달'}</td><td>${nfmt(x.mdaAir)}</td><td>${nfmt(x.uStat)}</td><td>${nfmt(x.uSystem)}</td><td>${nfmt(x.uCombined)}</td><td>[${nfmt(x.lo95)}, ${nfmt(x.hi95)}]</td></tr>`).join('');
 $a('airComparison').innerHTML=`<table><thead><tr>${cols.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table><p class="air-note">95% 값은 독립·정규근사 기반의 탐색용 구간입니다. 저계수량에서는 Garwood/Poisson 기반 구간 검토가 필요합니다. MDCair는 동일 관측 시간의 Currie형 5%/5% 근사이며, 정식 ISO 11929 전체 구현이 아닙니다.</p>`;
 drawChart();}
function renderSum(){const enabled=Object.values(computed.r).filter(x=>x.enabled&&x.valid);
 if(!$a('airDisjoint').checked){$a('airSum').innerHTML='<div class="air-banner">합산을 기본으로 제공하지 않습니다. 채널들이 상호 배타적 화학종을 수집한다는 근거가 확인된 경우에만 표시합니다.</div>';return;}
 if(!enabled.length){$a('airSum').textContent='유효한 활성 필터가 없습니다.';return;}
 const sum=enabled.reduce((a,x)=>a+x.C,0), u=Math.sqrt(enabled.reduce((a,x)=>a+x.uCombined**2,0));
 $a('airSum').innerHTML=`<div class="air-kpis"><div><span>조건부 합산 농도</span><strong>${unitVal(sum)}</strong><small>단일 핵종 농도 아님</small></div><div><span>u 합성 (독립 가정)</span><strong>${unitVal(u)}</strong><small>공통 유량 상관 포함 안 함</small></div><div><span>검증 상태</span><strong>조건부</strong><small>중복·상관 검증 필요</small></div></div><p class="air-note">공통 유량 불확도에 기인하는 상관 항 때문에 실제 합산 불확도는 일반적으로 단순 RSS와 다릅니다. 정확한 합성값으로 인용하지 마십시오.</p>`;
}
function drawChart(){const c=document.createElement('canvas');c.width=740;c.height=260;const ctx=c.getContext('2d');ctx.fillStyle=getComputedStyle(document.body).getPropertyValue('--panel')||'#fff';ctx.fillRect(0,0,c.width,c.height);const data=Object.values(computed.r).filter(x=>x.enabled&&x.valid);const max=Math.max(1,...data.map(x=>Math.max(x.positiveC,x.mdaAir)));ctx.font='15px system-ui';ctx.fillStyle=getComputedStyle(document.body).getPropertyValue('--ink')||'#222';ctx.fillText('C (양수 부분) 및 MDCair · Bq/m³',20,24);
 data.forEach((x,i)=>{const y=48+i*64;ctx.fillStyle='#2089bc';ctx.fillRect(78,y,Math.max(0,Math.min(560,x.positiveC/max*550)),17);ctx.fillStyle='#c68e34';ctx.fillRect(78,y+20,Math.max(0,Math.min(560,x.mdaAir/max*550)),11);ctx.fillStyle=getComputedStyle(document.body).getPropertyValue('--ink')||'#222';ctx.fillText(x.id,25,y+16);ctx.font='13px system-ui';ctx.fillText(`${nfmt(x.positiveC)} / ${nfmt(x.mdaAir)}`,85,y+47);ctx.font='15px system-ui';});
 $a('airGraph').replaceChildren(c);
}
function updateAllAir(){try{renderResults();if(g.remember){try{localStorage.setItem(KB,JSON.stringify({g,filters,version:1.5}));}catch(_){}}}catch(e){$a('airWarn').innerHTML=`<strong class="air-err">계산 예외:</strong> ${H(e.message||e)}`;}}
function exportData(){return {meta:sampleMeta(),g:GVal(),filters:JSON.parse(JSON.stringify(filters)),cal:computed.cal,results:computed.r,notes:['Original raw counts are preferable to count rates converted to quasi-counts.','K is a nuclide/filter/instrument/geometry-specific effective response (cps/Bq).','MDCair is a conditional Currie approximation, not a verified regulatory detection limit.','GM gross counting does not identify radionuclides.','G filters do not generically capture noble gases.','Channel summation requires mutually-exclusive sampling pathways and calibration.']};}
function rowsExport(){const dat=exportData(),ar=[['GM Frisker Lab v1.5','AIR SAMPLER'],['timestamp',dat.meta.generated_at],['sample_id',g.sampleId],['location',g.location],['air_m3',computed.cal.volume],['volume_basis',g.volumeBasis],['sampling_duration_s',computed.cal.sampleSec],['output_unit',outLabel[g.outputUnit]]];
 for(const x of Object.values(computed.r)){const f=filters[x.id];ar.push(['---FILTER---',x.id],['filter_media',f.media],['nuclide_hypothesis',f.radionuclide],['count_entry',f.entryMode],['gross_counts',x.Ng],['background_counts',x.Nb],['net_cps',x.net],['K_cps_Bq',x.stages?.K],['collection_eff',x.stages?.collection],['recovery',x.stages?.recovery],['counted_fraction',x.stages?.aliquot],['sample_decay_factor',x.stages?.SF],['delay_decay_factor',x.stages?.DF],['count_decay_factor',x.stages?.CF],['denominator',x.stages?.denom],['C_Bq_m3',x.C],['C_output',airUnit(x.C)],['MDC_air_Bq_m3',x.mdaAir],['MDC_air_output',airUnit(x.mdaAir)],['u_C_Bq_m3',x.uCombined],['L_C_counts',x.Lc],['L_D_counts',x.Ld],['exact_conditional_p_if_raw_verified',x.pExact],['detected_above_Lc',x.det],['user_confirmed_calibration',f.calibrated],['warnings',x.warnings.join(' ; ')]);}
 return ar;}
function csvEsc(v){const text=String(v??'');return /[",\r\n]/.test(text)?`"${text.replace(/"/g,'""')}"`:text;}
function toCsv(rows){return '\ufeff'+rows.map(x=>x.map(csvEsc).join(',')).join('\r\n');}
function dl(blob,name){const u=URL.createObjectURL(blob);const a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),3000);}
function dlText(str,name,mime='text/plain;charset=utf-8'){dl(new Blob([str],{type:mime}),name)}
function filename(ext){return `GM_Air_${String(g.sampleId||'sample').replace(/[^A-Za-z0-9_-]/g,'_').slice(0,35)}_${new Date().toISOString().slice(0,10)}.${ext}`;}
function textSummary(){const lines=[`GM Frisker Lab 1.5 · Air Sampling Calculation`, `시료: ${g.sampleId} / 장소: ${g.location}`,`생성: ${new Date().toLocaleString('ko-KR')}`,`체적: ${nfmt(computed.cal.volume)} ${g.volumeBasis==='standard'?'std m³':'m³'}, 채취시간: ${nfmt(computed.cal.sampleSec)} s`,`표시: ${outLabel[g.outputUnit]}`, '', '채널 | 농도 | MDCair | 표준불확도 | 결정임계 초과 | K 교정확인'];for(const x of Object.values(computed.r)){if(!x.enabled)continue;lines.push(`${x.id} | ${unitVal(x.C)} | ${unitVal(x.mdaAir)} | ${unitVal(x.uCombined)} | ${x.det?'YES':'NO'} | ${filters[x.id].calibrated?'YES':'NO'}`)}lines.push('', '계산: C=(Rg-Rb)/(V×K×ηcol×ηrec×f×Fs×Fd×Fc)');lines.push('주의: GM 총계수만으로 핵종 식별 불가; 채널별 교정·포집 검증 필수; MDA는 조건부 근사.');return lines.join('\n')}
function asMd(){const rows=['# GM Frisker Lab v1.5 · Air Sampler 공기 중 방사능농도 평가',`생성: ${new Date().toISOString()}`,`시료: **${g.sampleId}** · 장소: **${g.location}**`,'','## 채취 및 결과',`- 채취 공기량: **${nfmt(computed.cal.volume)} m³** (${g.volumeBasis})`,`- 채취시간: **${nfmt(computed.cal.sampleSec)} s**`,'','| 채널 | 공기 중 농도 | MDCair | u(C) | 결정임계 초과 | 교정 확인 |','|---|---:|---:|---:|---|---|'];for(const x of Object.values(computed.r)){if(!x.enabled)continue;rows.push(`| ${x.id} | ${unitVal(x.C)} | ${unitVal(x.mdaAir)} | ${unitVal(x.uCombined)} | ${x.det?'예':'아니요'} | ${filters[x.id].calibrated?'예':'아니요'} |`)}rows.push('','## 단계별 수식','', '```text','Rnet = Ng/tg − Nb/tb','V = Q × Ts (or integrated sample volume)','Fs = (1-exp(-λTs))/(λTs)','Fd = exp(-λ tdelay)','Fc = (1-exp(-λtg))/(λtg)','Keff = K × ηcol × ηrec × f × Fs × Fd × Fc','Cair = Rnet / (Keff × V)','Var(Rnet) ≈ Ng/tg² + Nb/tb²','Lc ≈ 1.645 sqrt(Bg × (1+tg/tb))','Ld ≈ 2.71 + 3.29 sqrt(Bg × (1+tg/tb))','MDCair ≈ Ld / (tg × Keff × V)','```','');for(const x of Object.values(computed.r)){if(!x.enabled)continue;rows.push(`### ${x.id} — ${filters[x.id].radionuclide}`,'','| 항목 | 계산값 |','|---|---:|');for(const [key,val] of Object.entries(x.stages||{}))rows.push(`| ${key} | ${nfmt(val)} |`);rows.push('','검증 사항: '+x.warnings.join(' / '),'')}
 rows.push('## 한계 및 주의','- GM 계수율만으로 핵종을 식별할 수 없습니다.','- 기체 포집 매질이 없으면 일반적인 희가스에 대한 정량 결과를 산출할 수 없습니다.','- 본 문서의 Lc, MDCair는 Currie 근사식이며 공식 ISO 11929 절차의 전 항목 구현이 아닙니다.','- 고농도·고습도·미지 핵종·요오드 화학형이 변하면 보정/실측 검증이 필요합니다.');return rows.join('\n')}
function copyText(v){if(navigator.clipboard&&window.isSecureContext)return navigator.clipboard.writeText(v).then(()=>{if(typeof notify==='function')notify('클립보드에 복사했습니다.');}).catch(()=>fallbackCopy(v));fallbackCopy(v);}
function fallbackCopy(v){const t=document.createElement('textarea');t.value=v;document.body.appendChild(t);t.select();document.execCommand('copy');t.remove();if(typeof notify==='function')notify('복사했습니다.');}
function exportImage(format){const dat=Object.values(computed.r).filter(x=>x.enabled);const lines=[['시료',g.sampleId],['측정 위치',g.location],['채취 공기량',nfmt(computed.cal.volume)+' m³'],['채취시간',nfmt(computed.cal.sampleSec)+' s'],['체적 기준',g.volumeBasis==='actual'?'현장 actual m³':'표준상태 std m³'],['분석 일시',new Date().toLocaleString('ko-KR')]];
 const W=1260,DPR=2,pad=65;const blocks=[];const push=(h,kind='text')=>blocks.push({h,kind});push(150,'header');push(120,'meta');for(const x of dat){push(72,'section');push(190,'values');push(180,'details');push(110,'warning');}push(150,'footer');const Hgt=620+dat.length*410;const c=document.createElement('canvas');c.width=W*DPR;c.height=Hgt*DPR;const ctx=c.getContext('2d');ctx.scale(DPR,DPR);ctx.fillStyle='#fff';ctx.fillRect(0,0,W,Hgt);
 let y=54;function text(t,x,Y,size=24,bold=false,col='#19384c'){ctx.font=`${bold?'700':'400'} ${size}px system-ui,'Malgun Gothic',sans-serif`;ctx.fillStyle=col;ctx.fillText(String(t),x,Y)}
 function bar(y0){ctx.fillStyle='#e7f2f7';ctx.fillRect(pad,y0,W-pad*2,2)}
 function cell(label,value,x0,yy,w){ctx.fillStyle='#edf5fb';ctx.fillRect(x0,yy,w-12,73);text(label,x0+13,yy+24,18,false,'#52687c');text(value,x0+13,yy+56,23,true)}
 function wrap(t,x0,y0,width,max=3,step=25){ctx.font='18px system-ui';const words=String(t).split(/\s+/);let line='',yCur=y0,count=0;for(const word of words){const next=(line?line+' ':'')+word;if(ctx.measureText(next).width>width&&line){text(line,x0,yCur,18,false,'#587088');yCur+=step;count++;line=word;if(count>=max)break;}else line=next;}if(line&&count<max)text(line,x0,yCur,18,false,'#587088');}
 text('GM FRISKER LAB',pad,y,23,true,'#11749d');y+=58;text('Air Sampler · 공기 중 방사능농도 평가',pad,y,39,true);y+=24;bar(y);y+=45;
 for(let i=0;i<lines.length;i++){const [k,v]=lines[i];const yy=y+Math.floor(i/2)*39;const xx=i%2?675:pad;text(k+' : '+v,xx,yy,19,false);}y+=165;
 for(const x of dat){const f=filters[x.id];text(`${x.id}  |  ${f.radionuclide}`,pad,y,27,true,'#11749d');y+=19;bar(y);y+=21;
 const width=(W-pad*2)/3;cell('농도 / '+outLabel[g.outputUnit],nfmt(airUnit(x.C)),pad,y,width);cell('MDCair',nfmt(airUnit(x.mdaAir)),pad+width,y,width);cell('u(C) · k=1',nfmt(airUnit(x.uCombined)),pad+width*2,y,width);y+=100;
 text('결정임계:',pad,y,19,true);text(`${x.det?'검출 신호':'결정임계 미달'} · Lc=${nfmt(x.Lc)} counts  · Ld=${nfmt(x.Ld)} counts`,pad+130,y,19);y+=34;
 text('계수:',pad,y,19,true);text(`총=${nfmt(x.Ng)} / 배경=${nfmt(x.Nb)} counts · 순=${nfmt(x.net)} cps`,pad+130,y,19);y+=34;
 text('보정:',pad,y,19,true);text(`K=${nfmt(x.stages?.K)} cps/Bq · ηc=${nfmt(x.stages?.collection)} · ηr=${nfmt(x.stages?.recovery)}`,pad+130,y,19);y+=32;
 text('붕괴:',pad,y,19,true);text(`Fs=${nfmt(x.stages?.SF)} · Fd=${nfmt(x.stages?.DF)} · Fc=${nfmt(x.stages?.CF)}`,pad+130,y,19);y+=45;
 wrap(x.warnings.join(' / '),pad,y,1130,3,24);y+=113;
 }
 bar(y);y+=38;wrap('교육·연구용 조건부 추정. GM 총계수만으로 핵종을 특정할 수 없습니다. 필터 포집과 검출효율은 실제 교정자료로 확인해야 합니다. MDA는 Currie형 근사입니다.',pad,y,1120,4,27);
 if(c.height*c.width>180e6){if(typeof notify==='function')notify('이미지 크기가 브라우저 제한을 초과했습니다.');return;}
 c.toBlob(blob=>{if(blob)dl(blob,filename(format==='jpeg'?'jpg':'png'));else if(typeof notify==='function')notify('이미지 생성에 실패했습니다.');},format==='jpeg'?'image/jpeg':'image/png',.94);
}
function reportPrintHtml(){
 const sr=Object.values(computed.r).filter(x=>x.enabled);
 const printed=new Date().toLocaleString('ko-KR');
 const pcell=(k,v)=>`<div class="mini"><span>${H(k)}</span><b>${H(v)}</b></div>`;
 let cards=sr.map(x=>`<article class="resultcard"><header><strong>${x.id} · ${H(filters[x.id].radionuclide)}</strong><small>${filters[x.id].calibrated?'교정정보 사용자 확인':'교정 미확인'}</small></header><div class="quant">${H(unitVal(x.C))}</div><div class="metrics">${pcell('MDCair',unitVal(x.mdaAir))}${pcell('u(C), k=1',unitVal(x.uCombined))}${pcell('순계수율',nfmt(x.net)+' cps')}${pcell('검출 판단',x.det?'검출 신호':'결정임계 미달')}</div></article>`).join('');
 const detailed=sr.map(x=>{const f=filters[x.id];return `<section class="detail"><h2>${x.id} · 단계별 산출값 — ${H(f.media)}</h2><table><thead><tr><th>단계</th><th>결과 및 단위</th><th>해석</th></tr></thead><tbody>
 <tr><td>원시/환산 계수</td><td>${nfmt(x.Ng)} / ${nfmt(x.Nb)} counts</td><td>시료 / 배경</td></tr>
 <tr><td>계수시간</td><td>${nfmt(f.countTime)} / ${nfmt(f.bgTime)} s</td><td>시료 / 배경</td></tr>
 <tr><td>순계수율</td><td>${nfmt(x.net)} cps</td><td>총 − 배경</td></tr>
 <tr><td>K</td><td>${nfmt(x.stages?.K)} cps/Bq</td><td>해당 기하학 유효응답</td></tr>
 <tr><td>포집·회수·시료분율</td><td>${nfmt(x.stages?.collection)} / ${nfmt(x.stages?.recovery)} / ${nfmt(x.stages?.aliquot)}</td><td>단위 없는 비율</td></tr>
 <tr><td>붕괴보정 Fs / Fd / Fc</td><td>${nfmt(x.stages?.SF)} / ${nfmt(x.stages?.DF)} / ${nfmt(x.stages?.CF)}</td><td>채취 / 대기 / 계수 구간</td></tr>
 <tr><td>채취종료 포집 방사능</td><td>${nfmt(x.stages?.atEnd)} Bq</td><td>채취종료 시점 보정</td></tr>
 <tr><td>유입 공기의 등가 방사능</td><td>${nfmt(x.stages?.atInlet)} Bq</td><td>농도 × 공기량</td></tr>
 <tr><td>Keff</td><td>${nfmt(x.stages?.response)} cps/Bq</td><td>전체 유효응답</td></tr>
 <tr><td>분모 V × Keff</td><td>${nfmt(x.stages?.denom)}</td><td>cps·m³/Bq</td></tr>
 <tr><td>최종 농도</td><td><b>${H(unitVal(x.C))}</b></td><td>부호 유지 추정치</td></tr>
 <tr><td>불확도 u_stat / u_sys</td><td>${nfmt(x.uStat)} / ${nfmt(x.uSystem)} Bq/m³</td><td>계수 / 입력불확도 근사</td></tr>
 <tr><td>95% 정규근사 구간</td><td>[${nfmt(x.lo95)}, ${nfmt(x.hi95)}] Bq/m³</td><td>저계수 영역에선 부정확</td></tr>
 <tr><td>결정임계 / 검출가능계수</td><td>${nfmt(x.Lc)} / ${nfmt(x.Ld)} counts</td><td>Currie형 근사</td></tr>
 <tr><td>MDCair</td><td>${H(unitVal(x.mdaAir))}</td><td>조건부 검출능력</td></tr>
 ${x.pExact!==null?`<tr><td>정확 조건부 Poisson p</td><td>${nfmt(x.pExact)}</td><td>실측 원시계수 확인</td></tr>`:''}
 </tbody></table><p class="warnings">${H(x.warnings.join(' / '))}</p></section>`}).join('');
 return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>Air Sampler 보고서 — ${H(g.sampleId)}</title><style>
 @page{size:A4;margin:14mm 13mm}*{box-sizing:border-box}body{font-family:system-ui,'Malgun Gothic','Apple SD Gothic Neo',sans-serif;color:#122b42;font-size:10.5px;margin:0;background:#fff;line-height:1.48}h1{font-size:21px;letter-spacing:-.6px;margin:8px 0}h2{font-size:13px;margin:12px 0 8px}.sub{font-size:11px;color:#577081;margin-bottom:17px}.brand{color:#107cad;font-weight:900;letter-spacing:.1em;font-size:11px}.meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:13px}.meta div{border:1px solid #dbe7ee;border-radius:7px;padding:8px}.meta span{color:#5d7281;font-size:9px;display:block;margin-bottom:4px}.meta b{font-size:12px}.results{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:14px}.resultcard{border:1px solid #cbdde7;border-radius:9px;padding:9px;break-inside:avoid}.resultcard header{display:flex;flex-direction:column;gap:4px}.resultcard small{font-size:9px;color:#607b8c}.quant{font-size:15px;font-weight:900;color:#086d94;margin:8px 0;word-break:break-word}.metrics{display:grid;gap:5px}.mini{display:flex;flex-direction:column;border-top:1px solid #e9eff2;padding-top:4px}.mini span{color:#648092;font-size:9px}.mini b{font-size:10px}.formula{padding:10px;border-radius:7px;background:#eaf3f8;font:11px ui-monospace,monospace;word-break:break-word;margin-bottom:12px}.detail{break-inside:avoid;page-break-inside:avoid;margin:20px 0 0;page-break-before:auto}.detail h2{border-left:4px solid #1584a6;padding-left:8px}.detail table{border-collapse:collapse;width:100%;font-size:10px}.detail th{background:#edf5f9;color:#3e596c}.detail th,.detail td{border:1px solid #d7e4eb;padding:5px 8px;text-align:left}.detail td:nth-child(2){font-variant-numeric:tabular-nums;word-break:break-word}.warnings{border-left:3px solid #bd8541;background:#fff9f1;padding:7px 9px;font-size:9.5px;line-height:1.5;margin-top:8px}.end{border-top:1px solid #d2dce3;margin-top:15px;padding-top:10px;color:#506879}.print-actions{position:sticky;top:0;display:flex;gap:8px;background:#fff;border-bottom:1px solid #d7e0e6;padding:10px;margin-bottom:12px;z-index:1}.print-actions button{padding:10px 15px;border:1px solid #b8d1e0;border-radius:8px;background:#117da3;color:#fff;font-weight:700;cursor:pointer}
 @media print{.print-actions{display:none!important}.detail{break-inside:avoid}h2{break-after:avoid}body{font-size:10px}}
 </style></head><body><div class="print-actions"><button onclick="window.print()">인쇄 / PDF로 저장</button><button onclick="window.close()">닫기</button></div><div class="brand">GM FRISKER LAB 1.5 · AIR SAMPLER</div><h1>공기 중 방사능농도 분석 보고서</h1><div class="sub">P / G / I 필터별 GM-Frisker · GM-Counter 조건부 계산 · ${H(printed)}</div>
 <section class="meta"><div><span>시료 ID / 위치</span><b>${H(g.sampleId)} / ${H(g.location)}</b></div><div><span>작성자 / 기기</span><b>${H(g.operator||'미입력')}</b></div><div><span>채취 공기량</span><b>${nfmt(computed.cal.volume)} ${g.volumeBasis==='standard'?'std m³':'m³'}</b></div><div><span>채취시간 / 표시 단위</span><b>${nfmt(computed.cal.sampleSec)} s / ${H(outLabel[g.outputUnit])}</b></div></section>
 <section class="results">${cards}</section><div class="formula">C = (Rg − Rb) / (V · K · ηcol · ηrec · f · Fs · Fd · Fc)<br>MDCair ≈ [2.71 + 3.29√(Bg·(1+tg/tb))] / [tg · V · Keff]</div>
 ${detailed}<div class="end"><b>해석 한계:</b> GM 총계수는 핵종식별에 충분하지 않습니다. G 채널은 모든 가스·희가스에 적용할 수 없습니다. P/I 중복·공통 공기량·요오드 화학형을 확인해야 합니다. 결정임계 및 MDC는 근사식입니다. 교정값·불확도 예산·품질보증 없이 규제적합성 판정에 사용하지 마십시오.</div></body></html>`;
}
function printPDF(){const html=reportPrintHtml();const popup=window.open('','_blank');if(popup){popup.document.open();popup.document.write(html);popup.document.close();popup.focus();setTimeout(()=>{try{popup.print()}catch(_){}},450);return;}
 // Fallback when mobile popup is blocked.
 document.body.classList.add('air-print');const prev=[...document.querySelectorAll('#view-air details')].map(n=>[n,n.open]);prev.forEach(x=>x[0].open=true);const cleanup=()=>{document.body.classList.remove('air-print');prev.forEach(x=>x[0].open=x[1]);window.removeEventListener('afterprint',cleanup)};window.addEventListener('afterprint',cleanup);window.print();setTimeout(()=>{if(document.body.classList.contains('air-print'))cleanup()},12000);}

function fromImported(o){if(!o||typeof o!=='object'||!o.g||!o.filters)throw Error('v1.5 Air Sampler 프로젝트가 아닙니다.');const ng=defaults(), nf={P:mkFilter('P'),G:mkFilter('G'),I:mkFilter('I')};for(const k of Object.keys(ng))if(Object.prototype.hasOwnProperty.call(o.g,k))ng[k]=o.g[k];for(const id of ['P','G','I'])for(const k of Object.keys(nf[id]))if(o.filters[id]&&Object.prototype.hasOwnProperty.call(o.filters[id],k))nf[id][k]=o.filters[id][k];g=ng;filters=nf; active='P';setUI();updateAllAir();}
function setUI(){document.querySelectorAll('[data-air-global]').forEach(el=>{const k=el.dataset.airGlobal; if(el.type==='checkbox')el.checked=!!g[k];else el.value=g[k]??'';});$a('airVolume').disabled=g.volumeMode!=='measured';$a('airFlow').disabled=g.volumeMode==='measured';airRenderEditor();}
function activateAir(){if(typeof viewSelect==='function')viewSelect('air');else{document.querySelectorAll('.view').forEach(x=>x.classList.toggle('active',x.id==='view-air'));}try{window.scrollTo({top:0,behavior:'instant'})}catch(_){window.scrollTo(0,0)}updateAllAir();}
function attach(){
 const side=document.querySelector('.sidebar');const b=document.createElement('button');b.className='nav';b.dataset.view='air';b.innerHTML='<span>◈</span><span>공기시료 · P/G/I</span>';if(side){const r=side.querySelector('[data-view="report"]');if(r)side.insertBefore(b,r);else side.appendChild(b);b.addEventListener('click',activateAir);}
 const menu=document.querySelector('#mobileMenu .mobile-sheet-inner');if(menu){const x=document.createElement('button');x.className='mobile-menu-option';x.dataset.menuView='air';x.innerHTML='공기시료 P·G·I 분석 <span>◈</span>';const target=menu.querySelector('[data-menu-view="mda"]');if(target)target.after(x);else menu.appendChild(x);x.addEventListener('click',()=>{activateAir();const m=$a('mobileMenu');if(m){m.hidden=true;m.setAttribute('aria-hidden','true');}});}
 const guide=$a('view-guide');if(guide){const help=document.createElement('div');help.className='adv-card';help.innerHTML='<h3>Air Sampler · P/G/I 계산과 중간 결과</h3><p>채취 공기량 V, GM 순계수율 Rnet, 필터 유효응답 K, 포집효율 η, 회수율, 시료분율, 세 구간 붕괴보정을 독립적으로 계산합니다.</p><div class="air-formula">Cair = Rnet / (V × K × ηcol × ηrec × f × Fs × Fd × Fc)</div><p>채취 공기 중 농도, 계수 표준불확도, 간이 Currie 최소검출가능농도와 중간단계 19개를 Air Sampler 화면에서 확인하세요. 기체 G 채널은 일반 희가스 포집에 적용되지 않으며 GM은 핵종식별기가 아닙니다.</p><p><a href="manual.html#air" target="_blank" rel="noopener">전체 수식·근거 안내서(별도 페이지)</a></p>';guide.appendChild(help);}
 const mob=document.querySelector('[data-mobile-view="air"]');if(mob)mob.addEventListener('click',activateAir);
 let prev=null;try{prev=localStorage.getItem(KB);}catch(_){}if(prev){try{fromImported(JSON.parse(prev));}catch(_){setUI();updateAllAir();}}else{setUI();updateAllAir();}
 $a('airFilterChips').addEventListener('click',e=>{const b=e.target.closest('[data-air-filter]');if(!b)return;active=b.dataset.airFilter;airRenderEditor();});
 $a('airFilterEditor').addEventListener('change',e=>{const inp=e.target.closest('[data-fkey]');if(!inp)return;const key=inp.dataset.fkey;const f=filters[active];const v=inp.type==='checkbox'?inp.checked:(inp.type==='number'?fnum(inp.value):inp.value);if(key==='kUnit'&&v!==f.kUnit){f.K=v==='percent'?f.K*100:f.K/100;}if(key==='entryMode'&&v==='raw'&&f.entryMode!=='raw'){const mul=f.countUnit==='cps'?1:1/60;f.grossCounts=Math.round(f.gross*mul*f.countTime);f.bgCounts=Math.round(f.background*mul*f.bgTime);f.rawVerified=false;}f[key]=v;if(['entryMode','countUnit','halfLifeUnit','delayUnit','kUnit'].includes(key))airRenderEditor();updateAllAir();});
 $a('airFilterEditor').addEventListener('input',e=>{const inp=e.target.closest('[data-fkey]');if(!inp||inp.tagName==='SELECT'||inp.type==='checkbox')return;const key=inp.dataset.fkey;filters[active][key]=inp.type==='number'?fnum(inp.value):inp.value;updateAllAir();});
 $a('airFilterEditor').addEventListener('click',e=>{const b=e.target.closest('[data-fpreset]');if(!b)return;const f=filters[active];if(b.dataset.fpreset==='demo')filters[active]=mkFilter(active);else if(b.dataset.fpreset==='nodecay')f.halfLife=0;else if(b.dataset.fpreset==='iodine'){f.halfLife=8.02;f.halfLifeUnit='d';f.radionuclide='I-131 (가정)';}else if(b.dataset.fpreset==='cs137'){f.halfLife=30.05;f.halfLifeUnit='y';f.radionuclide='Cs-137 (가정)';}airRenderEditor();updateAllAir();});
 document.querySelectorAll('[data-air-global]').forEach(el=>{const handler=()=>{const key=el.dataset.airGlobal;const value=el.type==='checkbox'?el.checked:(el.type==='number'?fnum(el.value):el.value);
 if(key==='flowUnit'&&value!==g.flowUnit)g.flow=g.flow*flowM3Min[g.flowUnit]/flowM3Min[value];
 if(key==='sampleTimeUnit'&&value!==g.sampleTimeUnit)g.sampleTime=g.sampleTime*tsec[g.sampleTimeUnit]/tsec[value];
 if(key==='volumeUnit'&&value!==g.volumeUnit)g.volume=g.volume*volM3[g.volumeUnit]/volM3[value];
 g[key]=value;
 if(['volumeMode','flowUnit','sampleTimeUnit','volumeUnit'].includes(key))setUI();
 if(key==='remember'&&!value){try{localStorage.removeItem(KB)}catch(_){}}
 updateAllAir();};el.addEventListener(el.type==='number'||el.type==='text'?'input':'change',handler);});
 $a('airPreset').addEventListener('click',()=>{if(!confirm('Air Sampler 입력을 교육용 예제로 복원합니까?'))return;g=defaults();filters={P:mkFilter('P'),G:mkFilter('G'),I:mkFilter('I')};active='P';setUI();updateAllAir();});
 $a('airCopyFromGM').addEventListener('click',()=>{try{const r=rate(),k=coeff();filters.P.gross=r.g*60;filters.P.background=r.b*60;filters.P.countTime=r.tg;filters.P.bgTime=r.tb;filters.P.K=k.K;filters.P.entryMode='rate';filters.P.countUnit='cpm';filters.P.calibrated=false;active='P';airRenderEditor();updateAllAir();if(typeof notify==='function')notify('GM 계수율을 P 예제에 가져왔습니다. K 및 필터 교정 재확인 필수.');}catch(e){alert(e.message)}});
 $a('airDisjoint').addEventListener('change',renderSum);
 document.querySelectorAll('[data-air-jump]').forEach(b=>b.addEventListener('click',()=>{$a(b.dataset.airJump).scrollIntoView({behavior:'smooth',block:'start'});}));
 $a('airHelp').addEventListener('click',()=>{if(typeof viewSelect==='function')viewSelect('guide');else window.open('manual.html#air','_blank');});
 $a('airReportJump').addEventListener('click',()=>$a('air-export').scrollIntoView({behavior:'smooth'}));
 $a('airCopySummary').addEventListener('click',()=>copyText(textSummary()));
 $a('airCopy').addEventListener('click',()=>copyText(asMd()));
 $a('airMd').addEventListener('click',()=>dlText(asMd(),filename('md'),'text/markdown;charset=utf-8'));
 $a('airCsv').addEventListener('click',()=>dlText(toCsv(rowsExport()),filename('csv'),'text/csv;charset=utf-8'));
 $a('airJson').addEventListener('click',()=>dlText(JSON.stringify(exportData(),null,2),filename('json'),'application/json;charset=utf-8'));
 $a('airPng').addEventListener('click',()=>exportImage('png'));
 $a('airJpg').addEventListener('click',()=>exportImage('jpeg'));
 $a('airPdf').addEventListener('click',printPDF);
 $a('airShare').addEventListener('click',async()=>{const txt=textSummary();try{if(navigator.share)await navigator.share({title:'GM Frisker Lab Air Sampler 결과',text:txt});else await copyText(txt);}catch(e){if(e.name!=='AbortError')alert('공유 또는 복사 실패: '+e.message)}});
 $a('airForget').addEventListener('click',()=>{try{localStorage.removeItem(KB)}catch(_){}g.remember=false;$a('airRemember').checked=false;if(typeof notify==='function')notify('이 브라우저의 Air 저장 데이터를 삭제했습니다.');});
 $a('airImport').addEventListener('change',async e=>{const file=e.target.files?.[0];if(!file)return;try{if(file.size>1e6)throw Error('1MB 이하 JSON만 허용');fromImported(JSON.parse(await file.text()));if(typeof notify==='function')notify('Air Sampler 입력을 복원했습니다.')}catch(err){alert('파일 불러오기 실패: '+err.message)}e.target.value='';});
 // Keep existing themes and navigation; Air entries are added after the legacy init() binds event listeners.
 const oldSelect=typeof viewSelect==='function'?viewSelect:null;
 if(oldSelect){viewSelect=function(name){oldSelect(name);if(name==='air'){document.querySelectorAll('.nav').forEach(el=>el.classList.toggle('active',el.dataset.view==='air'));document.querySelectorAll('[data-mobile-view]').forEach(el=>el.classList.toggle('selected',el.dataset.mobileView==='air'));}else document.querySelectorAll('[data-mobile-view="air"]').forEach(el=>el.classList.remove('selected'));};}
 window.GM15AirTest={compute:(g1,fl)=>{const og=g,of=filters;try{g={...defaults(),...g1};filters={P:{...mkFilter('P'),...(fl?.P||{})},G:{...mkFilter('G'),...(fl?.G||{})},I:{...mkFilter('I'),...(fl?.I||{})}};return calcAll();}finally{g=og;filters=of;calcAll();}},state:()=>exportData(),printHtml:reportPrintHtml,refresh:updateAllAir};
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',attach,{once:true});else attach();
})();
