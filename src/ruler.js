'use strict';
/* Lucian UX/UI Prompt #464 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#464
   눈금자 슬라이더: 가운데 바늘은 그대로 있고 눈금자를 좌우로 끌면 한 칸(step)마다 값이 바뀝니다. 휙 밀면 관성으로 미끄러지다
   가장 가까운 눈금에 스프링처럼 멈추고, 끝을 넘기면 고무줄처럼 버팁니다. 눈금을 누르면 그 값으로, 두 번 누르면 기본값으로.
   앱 연결: 값은 안쪽 숨은 <input type=range>로 'input'(바뀔 때)·'change'(멈췄을 때) 이벤트를 보내 기존 처리기를 그대로 쓴다.
   밖에서 값을 바꾸면(초기화 등) 그 input에 'rsync'를 보내면 눈금자가 새 값으로 미끄러진다. */
/* 촉각: 아이폰(iOS 18+) 사파리는 진동 기능이 없어, 숨긴 스위치 입력을 눌러 나는 시스템 햅틱을 빌린다(설정 > 사운드 및 햅틱의
   ‘시스템 햅틱’을 따름). iOS는 화면을 누르거나 뗄 때(사용자 동작 처리 중)만 햅틱을 허용하고 끄는 동안(pointermove)은 막는다.
   그래서 잡을 때·놓을 때·눈금을 누를 때 울리고, 끄는 동안의 눈금 신호는 허용되는 브라우저에서만 난다.
   호출 방식은 알려진 구현과 같게: 매번 label+switch를 head에 넣고 누른 뒤 바로 지운다 */
/* 방식(진동 테스트 시트에서 고름, localStorage 'hss.haptic'): a = head에 숨긴 label 누르기(기본), b = body에 1px로 둔 스위치를 직접 누르기,
   c = navigator.vibrate, off = 끔. iOS는 사용자 동작(손 뗄 때·탭) 처리 중에만 울린다 */
let HAPTIC_MODE = 'a'; try { HAPTIC_MODE = localStorage.getItem('hss.haptic') || 'a'; } catch (e) { }
function hapticBy(m) {
  try {
    if (m === 'c') { if (navigator.vibrate) navigator.vibrate(8); return; }
    if (m !== 'a' && m !== 'b') return;
    const lb = document.createElement('label'), cb = document.createElement('input');
    cb.type = 'checkbox'; cb.setAttribute('switch', ''); lb.setAttribute('aria-hidden', 'true'); lb.appendChild(cb);
    if (m === 'a') { lb.style.display = 'none'; document.head.appendChild(lb); lb.click(); }
    else { lb.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:.01;overflow:hidden;pointer-events:none'; document.body.appendChild(lb); cb.click(); }
    lb.remove();
  } catch (e) { }
}
const TICK_E = 'cubic-bezier(.34,1.8,.5,1)';
const haptic = (() => {
  let last = 0;
  const fn = force => {
    const now = performance.now(); if (!force && now - last < 40) return; last = now; fn.count++;
    if (typeof navigator.vibrate === 'function' && !IS_IOS && HAPTIC_MODE !== 'off') { try { navigator.vibrate(6); } catch (e) { } return; }
    if (IS_IOS) { fn.want = true; return; } /* 아래 touchend/click에서 울림 */
    hapticBy(HAPTIC_MODE);
  };
  fn.count = 0; return fn;
})();
/* iOS는 pointerdown/pointerup이 아니라 touchend·click 처리 중에만 스위치 햅틱을 허용 → 요청을 모아 두었다가 그때 한 번 */
if (IS_IOS) ['touchend', 'click', 'dblclick'].forEach(t => addEventListener(t, () => { if (haptic.want) { haptic.want = false; hapticBy(HAPTIC_MODE); } }));
function openHapticTest() {
  const b = (m, l) => `<button class="btn" data-sact="hap" data-m="${m}" aria-pressed="${HAPTIC_MODE === m}">${l}</button>`;
  openSheet('haptic', `<h2>진동 테스트</h2><p>버튼을 하나씩 눌러 보세요. <b>진동이 느껴진 버튼</b>을 누르면 앞으로 그 방식을 씁니다(지금 선택된 방식은 밝게 표시).</p>
    <div class="row">${b('a', '방식 1')}${b('b', '방식 2')}${b('c', '방식 3')}</div>
    <label class="hap-native">아이폰 기본 스위치 직접 누르기 <input type="checkbox" switch></label>
    <p>기본 스위치를 눌러도 진동이 없다면, 이 화면(claude.ai 안에 끼워진 페이지)에서는 아이폰이 진동을 막고 있는 것입니다.</p>
    <div class="sheet-actions">${b('off', '진동 끄기')}<button class="btn primary" data-sact="close">닫기</button></div>`);
}
Object.assign(SHEET_ACTIONS, {
  hap(t) { HAPTIC_MODE = t.dataset.m; try { localStorage.setItem('hss.haptic', HAPTIC_MODE); } catch (e) { } hapticBy(HAPTIC_MODE); openHapticTest(); },
  hapTest() { openHapticTest(); },
});
function rulerHTML(id, o, v, label) {
  return `<div class="ux u464-vp" role="slider" tabindex="0" data-rb="${id}" aria-label="${esc(label)}" aria-valuemin="${o.min}" aria-valuemax="${o.max}" aria-valuenow="${v}">` +
    `<div class="u464-st${o.trk ? ' has-trk' : ''}"${o.trk ? ` style="--trk:${o.trk}"` : ''}></div><i class="u464-nd"></i>` +
    `<input type="range" class="u464-in" id="${id}" data-b="${id}" min="${o.min}" max="${o.max}" step="${o.step || 1}" value="${v}" tabindex="-1" aria-hidden="true"></div>`;
}
function initRulers(box) { for (const vp of box.querySelectorAll('.u464-vp:not([data-on])')) ruler(vp); }
window.addEventListener('resize', () => document.querySelectorAll('.u464-vp[data-on]').forEach(vp => vp._fit && vp._fit()));
function ruler(vp) {
  vp.dataset.on = '1';
  const id = vp.dataset.rb, b = binds[id], inp = vp.querySelector('.u464-in'), st = vp.querySelector('.u464-st'), bb = vp.parentElement.querySelector('.u464-bb');
  const rm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const min = +inp.min, max = +inp.max, step = +inp.step || 1, K = Math.max(1, Math.round((max - min) / step));
  const dec = (String(step).split('.')[1] || '').length, val = k => +(min + k * step).toFixed(dec), kOf = v => clamp(Math.round((v - min) / step), 0, K);
  /* 값 범위가 넓은 슬라이더도 끝까지 갈 수 있게 칸 간격을 6~20px로, 굵은 눈금은 56px 이상 띄운다.
     관성·스프링 상수는 원본의 20px 칸 기준 속도를 그대로 쓰도록 s(=GAP/20)로 환산한다 */
  const GAP = clamp(1200 / K, 6, 20), s = GAP / 20, M = [1, 2, 5, 10, 20, 50, 100, 200].find(m => m * GAP >= 56) || 200;
  const signed = min < 0, tick = v => { if (v === 0) return '0'; const a = +Math.abs(v).toFixed(dec); return (signed ? (v > 0 ? '+' : '−') : '') + a; };
  st.style.setProperty('--gap', GAP + 'px'); st.style.width = K * GAP + 'px';
  for (let k = 0; k <= K; k++) {
    if (Math.abs(Math.round(val(k) / step)) % M !== 0) continue;
    const t = document.createElement('i'); t.className = 'u464-t is-maj'; t.style.left = k * GAP + 'px';
    const lb = document.createElement('b'); lb.textContent = tick(val(k)); t.appendChild(lb); st.appendChild(t);
  }
  let W = vp.clientWidth || 200, MID = W / 2, pos = kOf(+inp.value), vel = 0, mode = 'rest', target = pos, raf = 0, drag = null, shown = pos, startK = pos, quiet = false;
  function paint() {
    st.style.transform = 'translate3d(' + (MID - pos * GAP).toFixed(2) + 'px,0,0)'; /* GPU로 바로 이동(변수 경유 X) */
    const n = clamp(Math.round(pos), 0, K);
    if (n !== shown) {
      shown = n;
      const v = val(n); vp.setAttribute('aria-valuenow', v); vp.setAttribute('aria-valuetext', slText(b, v));
      if (!quiet) { inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); }
      if (!quiet && !(IS_IOS && drag)) haptic(); /* iOS는 끄는 동안 막혀 있어 시도하지 않음(불필요한 DOM 작업 방지) */
      if (bb && !rm && bb.animate) bb.animate([{ transform: 'none', easing: TICK_E }, { transform: 'scale(1.09)', offset: .4, easing: TICK_E }, { transform: 'none' }], { duration: 320 }); /* #464 u464-tick 과 같은 값, 강제 레이아웃 없이 */
    }
  }
  function settle() {
    mode = 'rest';
    if (quiet) { quiet = false; return; }
    if (shown !== startK) { startK = shown; inp.dispatchEvent(new Event('change', { bubbles: true })); }
  }
  let lastT = 0;
  function frame(t) {
    raf = 0;
    /* 실제 경과 시간만큼 240Hz 단계로 적분(60·120Hz 화면 모두 같은 속도로 부드럽게) */
    const steps = lastT ? clamp(Math.round((t - lastT) * 0.24), 1, 12) : 4; lastT = t;
    if (!vp.isConnected) return;
    for (let i = 0; i < steps; i++) {
      if (mode === 'coast') {
        /* 관성: 마찰로 서서히 느려지고, 끝을 넘으면 되돌아오는 힘이 붙습니다 */
        vel *= Math.pow(0.0022, 1 / 240);
        if (pos < 0) vel += (0 - pos) * 120 / 240; else if (pos > K) vel += (K - pos) * 120 / 240;
        pos += vel / 240;
        if (Math.abs(vel) < 3.2 / s) { mode = 'snap'; target = clamp(Math.round(pos + vel * 0.08), 0, K); }
      } else if (mode === 'snap') {
        const a = 260 * (target - pos) - 17 * vel; vel += a / 240; pos += vel / 240;
        if (Math.abs(target - pos) < 0.002 / s && Math.abs(vel) < 0.01 / s) { pos = target; vel = 0; paint(); settle(); return; }
      }
    }
    paint();
    if (mode !== 'rest') raf = requestAnimationFrame(frame);
  }
  const run = () => { if (!raf) { lastT = 0; raf = requestAnimationFrame(frame); } };
  function snapTo(n) {
    target = clamp(n, 0, K);
    if (rm) { pos = target; vel = 0; paint(); settle(); return; }
    mode = 'snap'; run();
  }
  vp._fit = () => { W = vp.clientWidth || W; MID = W / 2; paint(); };
  vp.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    W = vp.clientWidth || W; MID = W / 2;
    if (mode === 'rest') startK = shown;
    drag = { x: e.clientX, p0: pos, lx: e.clientX, lt: performance.now(), v: 0, moved: false };
    mode = 'drag'; vel = 0; quiet = false; haptic(true);
    try { vp.setPointerCapture(e.pointerId); } catch (er) { }
  });
  vp.addEventListener('pointermove', e => {
    if (!drag) return;
    const now = performance.now(), dt = Math.max(1, now - drag.lt), dx = e.clientX - drag.x;
    if (Math.abs(dx) > 3) drag.moved = true;
    drag.v = drag.v * 0.5 + (-(e.clientX - drag.lx) / GAP / dt * 1000) * 0.5;
    drag.lx = e.clientX; drag.lt = now;
    const raw = drag.p0 - dx / GAP;
    pos = raw < 0 ? raw * 0.35 : raw > K ? K + (raw - K) * 0.35 : raw;
    const over = raw < 0 || raw > K; if (over && !drag.over) haptic(true); drag.over = over;
    paint();
  });
  vp.addEventListener('pointerup', e => {
    if (!drag) return;
    const d = drag; drag = null; haptic(true);
    if (!d.moved) { const r = vp.getBoundingClientRect(); snapTo(Math.round(pos + (e.clientX - r.left - MID) / GAP)); return; }
    if (rm) { snapTo(Math.round(pos)); return; }
    vel = clamp(performance.now() - d.lt > 90 ? 0 : d.v, -60 / s, 60 / s);
    mode = 'coast'; run();
  });
  vp.addEventListener('pointercancel', () => { if (drag) { drag = null; snapTo(Math.round(pos)); } });
  vp.addEventListener('dblclick', () => { haptic(true); if (mode === 'rest') startK = shown; snapTo(kOf(b.def)); });
  vp.addEventListener('keydown', e => {
    const k = e.key; let n = mode === 'snap' ? target : Math.round(pos);
    if (k === 'ArrowRight' || k === 'ArrowUp') n += 1;
    else if (k === 'ArrowLeft' || k === 'ArrowDown') n -= 1;
    else if (k === 'PageUp') n += M;
    else if (k === 'PageDown') n -= M;
    else if (k === 'Home') n = 0;
    else if (k === 'End') n = K;
    else if (k === '0') n = kOf(b.def);
    else return;
    e.preventDefault(); if (mode === 'rest') startK = shown; snapTo(n);
  });
  inp.addEventListener('rsync', () => { const k = kOf(+inp.value); quiet = true; shown = k; startK = k; vp.setAttribute('aria-valuenow', val(k)); snapTo(k); });
  paint();
}
