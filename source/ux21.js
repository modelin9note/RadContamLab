/* RadContam Lab v2.1 — 사용 편의 층 (오프라인, 외부 자원 없음)
   계산식은 건드리지 않는다. 기존 페이지의 전역(viewSelect · applyTheme · view · notify · fallbackCopy · renderScenario · renderSpatial)에 얹혀 동작하고,
   없으면 해당 기능만 건너뛴다. */
(function () {
  'use strict';
  const d = document, html = d.documentElement;
  const $ = id => d.getElementById(id);
  const LAST_VIEW = 'rc21-last-view';
  const store = { get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* 저장소 차단 */ } } };
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const say = msg => { if (typeof notify === 'function') notify(msg); };

  function init() {
    const body = d.body;
    const views = () => [...d.querySelectorAll('section.view[id^="view-"]')].map(el => el.id.slice(5));
    const isView = n => typeof n === 'string' && /^[a-z0-9]+$/.test(n) && !!$('view-' + n);
    const current = () => { try { return view; } catch (_) { return 'main'; } };

    /* ---------- 1. 테마: html 에도 테마를 걸어 파생색·바깥 여백·브라우저 주소창 색을 맞춘다 ---------- */
    const themeMeta = d.querySelector('meta[name="theme-color"]');
    const syncTheme = () => {
      html.dataset.theme = body.dataset.theme || 'light';
      if (themeMeta) themeMeta.setAttribute('content', getComputedStyle(body).getPropertyValue('--panel').trim() || '#ffffff');
    };
    if (typeof applyTheme === 'function') {
      const prevApply = applyTheme;
      applyTheme = function () { const r = prevApply.apply(this, arguments); syncTheme(); setTimeout(redraw, 60); return r; };
    }
    syncTheme();

    /* ---------- 2. 머리글 높이 → 요약 띠·바로 가기 위치 ---------- */
    const header = d.querySelector('#appShell header');
    const setHdr = () => { const h = header ? header.getBoundingClientRect().height : 0; if (h > 0) html.style.setProperty('--hdr-h', Math.round(h) + 'px'); };
    if (header && window.ResizeObserver) new ResizeObserver(setHdr).observe(header);
    setHdr();

    /* ---------- 3. 그래프·지도 다시 그리기 (화면 전환·창 크기·테마 변경 뒤) ---------- */
    function redraw() {
      const v = current();
      try {
        if (v === 'air') window.dispatchEvent(new Event('rc21:redraw'));
        if (v === 'scenario' && typeof renderScenario === 'function' && lastResults && lastResults.r) renderScenario(lastResults);
        if (v === 'spatial' && typeof renderSpatial === 'function') renderSpatial();
      } catch (_) { /* 그래프는 다음 입력 때 다시 그려진다 */ }
      markScroll();
    }

    /* ---------- 4. 화면 상태: body[data-view] · 주소의 # · 뒤로 가기 · 마지막 화면 기억 ---------- */
    const sheets = ['mobileMenu', 'mobileSettings'].map($).filter(Boolean);
    const anyOpen = () => sheets.some(s => !s.hidden);
    const hideSheets = () => { sheets.forEach(s => { s.hidden = true; s.setAttribute('aria-hidden', 'true'); }); body.style.overflow = ''; };
    let fromHistory = false, sheetPushed = false;
    const setUrl = (name, replace) => {
      try { history[replace ? 'replaceState' : 'pushState'](null, '', '#' + name); }
      catch (_) { try { location.hash = name; } catch (__) { /* 주소를 못 바꿔도 화면은 바뀐다 */ } }
    };
    if (typeof viewSelect === 'function') {
      const prevView = viewSelect;
      viewSelect = function (name) {
        prevView(name);
        if (!isView(name) || current() !== name) return;
        body.dataset.view = name;
        store.set(LAST_VIEW, name);
        if (!fromHistory && decodeURIComponent(location.hash.slice(1)) !== name) setUrl(name, !!(history.state && history.state.rcSheet));
        setTimeout(redraw, 90);
      };
      window.addEventListener('popstate', () => {
        if (anyOpen()) { sheetPushed = false; hideSheets(); }
        const h = decodeURIComponent(location.hash.slice(1)) || 'main';
        if (isView(h) && h !== current()) { fromHistory = true; try { viewSelect(h); } finally { fromHistory = false; } }
      });
      // 메뉴·설정 창이 열려 있을 때 '뒤로'는 창만 닫는다
      if (sheets.length && window.MutationObserver) {
        const mo = new MutationObserver(() => {
          const open = anyOpen();
          if (open && !sheetPushed) { try { history.pushState({ rcSheet: 1 }, '', location.href); sheetPushed = true; } catch (_) { /* file:// 일부 환경 */ } }
          else if (!open && sheetPushed) { sheetPushed = false; if (history.state && history.state.rcSheet) history.back(); }
        });
        sheets.forEach(s => mo.observe(s, { attributes: true, attributeFilter: ['hidden'] }));
      }
      // 주소에 붙은 화면 이름(#guide 처럼 나중에 만들어지는 화면 포함)
      const h0 = decodeURIComponent(location.hash.slice(1));
      if (isView(h0) && h0 !== current()) { fromHistory = true; try { viewSelect(h0); } finally { fromHistory = false; } }
    }
    body.dataset.view = current();

    /* ---------- 5. 상단 요약 띠: 공기시료·표면오염 화면에서는 그 화면의 결과를 보여 준다 ---------- */
    const CTX = {
      air: { jump: 'air-results', cells: [['채취 공기량', 'airKVolume'], ['최대 결과 <i>Bq/m³</i>', 'airKMax'], ['검출 판단', 'airKDetect']] },
      iso7503: { jump: 'iso-results', cells: [['직접법 <i>Bq/cm²</i>', 'isoKDirect'], ['간접법 <i>Bq/cm²</i>', 'isoKWipe'], ['판정', 'isoKVerdict']] }
    };
    const gmSummary = $('mobileSummary');
    if (gmSummary) {
      const ctx = d.createElement('div');
      ctx.id = 'rcCtxSummary'; ctx.className = 'mobile-summary rc-ctx'; ctx.setAttribute('role', 'button'); ctx.tabIndex = 0;
      ctx.setAttribute('aria-label', '현재 화면의 주요 결과 · 누르면 결과 영역으로 이동');
      gmSummary.after(ctx);
      const short = t => t.replace(/\s*\(.*\)\s*$/, '').trim();
      let key = '';
      const renderCtx = () => {
        const cfg = CTX[current()]; if (!cfg) return;
        if (key !== current()) { key = current(); ctx.innerHTML = cfg.cells.map(c => `<div><span>${c[0]}</span><strong data-src="${c[1]}">—</strong></div>`).join(''); }
        ctx.querySelectorAll('strong[data-src]').forEach(el => { const src = $(el.dataset.src); const t = src ? short(src.textContent) : '—'; if (el.textContent !== t) el.textContent = t; el.classList.toggle('rc-long', t.length > 8); });
      };
      const later = debounce(renderCtx, 40);
      if (window.MutationObserver) d.querySelectorAll('#view-air .air-kpis, #view-iso7503 .air-kpis').forEach(k => new MutationObserver(later).observe(k, { subtree: true, childList: true, characterData: true }));
      const jump = () => { const cfg = CTX[current()], t = cfg && $(cfg.jump); if (t) t.scrollIntoView({ block: 'start' }); };
      ctx.addEventListener('click', jump);
      ctx.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); jump(); } });
      if (typeof viewSelect === 'function') { const pv = viewSelect; viewSelect = function (name) { pv(name); renderCtx(); }; }
      renderCtx();
    }

    /* ---------- 6. 입력 편의 ---------- */
    // 음수가 들어갈 수 있는 칸(좌표 등)은 '−' 가 있는 자판이 뜨도록 inputmode 를 지운다 (iOS 숫자 자판에는 − 가 없다)
    d.querySelectorAll('#appShell input[type="number"]').forEach(el => { if (!(el.min !== '' && Number(el.min) >= 0)) el.removeAttribute('inputmode'); });
    d.querySelectorAll('#appShell .stepper').forEach(st => { const f = st.closest('.field'); if (f) f.classList.add('rc-wide'); }); // 좁은 화면에서 한 줄 전체 사용(ux21.css)
    const FIELD = 'input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=hidden]):not([type=button]),select';
    const fieldsOf = el => { const scope = el.closest('.view'); return scope ? [...scope.querySelectorAll(FIELD)].filter(x => !x.disabled && x.offsetParent !== null) : []; };
    const isNumeric = el => el instanceof HTMLInputElement && (el.type === 'number' || el.getAttribute('inputmode') === 'decimal');
    // Enter(모바일 자판의 '다음') → 다음 입력칸
    d.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
      const el = e.target;
      if (!(el instanceof HTMLInputElement) || !el.closest('#appShell .view') || el.closest('form') || ['checkbox', 'radio', 'file', 'range', 'button', 'submit'].includes(el.type)) return;
      const list = fieldsOf(el), i = list.indexOf(el); if (i < 0) return;
      e.preventDefault();
      const next = list[i + 1]; if (next) next.focus(); else el.blur();
    });
    // 숫자 칸에 들어가면 기존 값을 전체 선택해 바로 덮어쓸 수 있게 한다
    d.addEventListener('focusin', e => {
      const el = e.target; if (!(el instanceof HTMLInputElement) || !el.closest('#appShell .view')) return;
      const list = fieldsOf(el); el.setAttribute('enterkeyhint', list.indexOf(el) < list.length - 1 ? 'next' : 'done');
      if (isNumeric(el) && !el.readOnly) requestAnimationFrame(() => { try { if (d.activeElement === el) el.select(); } catch (_) { /* 일부 브라우저는 number 칸 선택을 막는다 */ } });
    });

    /* ---------- 7. 결과 숫자를 누르면 값과 단위를 복사 ---------- */
    const COPY = '.stat b, .air-kpis strong, .adv-kpis strong, .air-resultcard strong.value, .iso-combined strong, .uc-result-number';
    const unitOf = el => {
      if (el.matches('.uc-result-number')) { const u = $('ucResultUnit'); return u ? u.textContent.trim() : ''; }
      const sib = el.parentElement && el.parentElement.querySelector('em, small');
      const u = sib ? sib.textContent.split(' · ')[0].split(' (')[0].trim() : '';
      return /^[A-Za-zµμ²³/%·\s\-0-9]{1,14}$/.test(u) ? u : '';
    };
    const copyText = t => {
      const ok = () => say('복사했습니다 · ' + t);
      const fb = () => { if (typeof fallbackCopy === 'function') fallbackCopy(t); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, fb); else fb();
    };
    d.addEventListener('click', e => {
      const t = e.target; if (!(t instanceof Element) || t.closest('button, a, input, select, label, summary')) return;
      const el = t.closest(COPY); if (!el || !el.closest('#appShell')) return;
      const picked = window.getSelection && window.getSelection();
      if (picked && !picked.isCollapsed && el.contains(picked.anchorNode)) return; // 결과 글자를 끌어서 선택하는 중이면 방해하지 않는다
      const v = el.textContent.trim(); if (!v || v === '—') return;
      const u = unitOf(el); copyText(u && !v.endsWith(u) ? v + ' ' + u : v);
      el.classList.remove('rc-copied'); void el.offsetWidth; el.classList.add('rc-copied');
    });

    /* ---------- 8. 옆으로 넘치는 표 표시 · 맨 위로 ---------- */
    function markScroll() { d.querySelectorAll('.view.active .tbl-wrap, .view.active .uc-scroll').forEach(w => w.classList.toggle('rc-scrollable', !!w.querySelector('table') && w.scrollWidth > w.clientWidth + 4)); }
    const markLater = debounce(markScroll, 220);
    d.addEventListener('input', markLater); d.addEventListener('change', markLater); d.addEventListener('click', markLater);
    d.addEventListener('toggle', markLater, true);
    const top = d.createElement('button');
    top.id = 'rcTop'; top.type = 'button'; top.textContent = '↑'; top.setAttribute('aria-label', '맨 위로'); top.title = '맨 위로';
    body.appendChild(top);
    top.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
    let ticking = false;
    window.addEventListener('scroll', () => { if (ticking) return; ticking = true; requestAnimationFrame(() => { ticking = false; top.classList.toggle('show', window.scrollY > window.innerHeight * 1.2); }); }, { passive: true });
    window.addEventListener('resize', debounce(() => { setHdr(); redraw(); }, 200));

    /* ---------- 9. 단축키: Alt + 1…9, 0 → 왼쪽 메뉴 순서대로 화면 전환 ---------- */
    const navOrder = () => [...d.querySelectorAll('.sidebar .nav[data-view]')].map(b => b.dataset.view);
    navOrder().forEach((v, i) => { const b = d.querySelector(`.sidebar .nav[data-view="${v}"]`); if (b && i < 10) b.title = `Alt + ${(i + 1) % 10}`; });
    d.addEventListener('keydown', e => {
      if (!e.altKey || e.ctrlKey || e.metaKey || !/^Digit[0-9]$/.test(e.code) || !html.classList.contains('gm-unlocked')) return;
      const n = Number(e.code.slice(5)), v = navOrder()[n === 0 ? 9 : n - 1];
      if (v && typeof viewSelect === 'function') { e.preventDefault(); viewSelect(v); }
    });

    /* ---------- 10. 잠금 화면: Caps Lock 알림 ---------- */
    const pw = $('authPassword');
    if (pw) {
      const caps = d.createElement('p'); caps.className = 'rc-caps'; caps.hidden = true; caps.textContent = 'Caps Lock 이 켜져 있습니다.'; caps.setAttribute('aria-live', 'polite');
      const wrap = pw.closest('.auth-input-wrap'); if (wrap) wrap.after(caps);
      const check = e => { if (e.getModifierState) caps.hidden = !e.getModifierState('CapsLock'); };
      pw.addEventListener('keydown', check); pw.addEventListener('keyup', check); pw.addEventListener('blur', () => { caps.hidden = true; });
    }

    // 첫 화면에서 '잠금'을 누른 뒤 뒤로 가기로 이 화면이 되살아나도(bfcache) 다시 잠근다
    window.addEventListener('pageshow', e => {
      if (!e.persisted || typeof window.rcAuthorized !== 'function' || window.rcAuthorized()) return;
      if (anyOpen()) { sheetPushed = false; hideSheets(); }
      html.classList.remove('gm-unlocked'); window.scrollTo(0, 0);
    });

    /* ---------- 11. 안내 화면에 ISO 7503 절 연결 ---------- */
    const links = d.querySelector('#view-guide .adv-guide-links');
    if (links && !links.querySelector('a[href="manual.html#iso7503"]')) {
      for (const [href, label] of [['manual.html#air', '공기시료 P·G·I'], ['manual.html#iso7503', 'ISO 7503 표면오염']]) {
        if (links.querySelector(`a[href="${href}"]`)) continue;
        const a = d.createElement('a'); a.href = href; a.textContent = label; links.appendChild(a);
      }
    }

    /* ---------- 12. 오프라인 사용: 서비스 워커 (https · localhost 에서만) ---------- */
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      window.addEventListener('load', () => { navigator.serviceWorker.register('../sw.js').catch(() => { /* 등록 실패해도 온라인 사용에는 지장 없다 */ }); });
    }

    markScroll();
    window.RC21 = { version: '2.1', views, redraw };
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', init); else init();
})();
