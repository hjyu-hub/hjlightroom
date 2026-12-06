'use strict';
/* ---------- Lucian UX/UI Prompt 요소 이식 (MIT) — 원본: lucian/lucian-*.html ---------- */

/* Lucian UX/UI Prompt #433 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#433
   스위치: 누르는 동안 손잡이가 늘어나고, 놓으면 스프링처럼 미끄러집니다 */
function sw(label, act, on) { return `<label class="ux u433-row u433-sw-row">${esc(label)}<input class="u433-in" type="checkbox" switch role="switch" data-act="${act}"${on ? ' checked' : ''}><span class="u433-sw" aria-hidden="true"></span></label>`; }
let swLast = null;
(() => {
  const release = () => document.querySelectorAll('.u433-sw-row.is-press').forEach(r => r.classList.remove('is-press'));
  for (const host of [els.panel, els.sheet]) {
    host.addEventListener('pointerdown', e => { const r = e.target.closest('.u433-sw-row'); if (r && e.button === 0) r.classList.add('is-press'); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => host.addEventListener(t, release));
    host.addEventListener('keydown', e => { if (e.key === ' ' && e.target.matches('.u433-in')) e.target.closest('.u433-sw-row').classList.add('is-press'); });
    host.addEventListener('keyup', release);
    host.addEventListener('click', e => { const i = e.target.closest('.u433-in'); if (i) swLast = i.dataset.act; }, true);
  }
})();
/* 패널을 다시 그려도 스위치가 옛 자리에서 새 자리로 미끄러지게 한 번 되돌렸다가 바꾼다 */
function swFlip(box) {
  const act = swLast; swLast = null; if (!act) return;
  const i = box.querySelector(`.u433-in[data-act="${act}"]`); if (!i) return;
  i.checked = !i.checked; void i.offsetWidth; i.focus({ preventScroll: true });
  requestAnimationFrame(() => { i.checked = !i.checked; });
}

/* Lucian UX/UI Prompt #416 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#416
   분할 탭: 움직이는 쪽 끝은 빠르게, 반대쪽 끝은 늦게 따라와 젤리처럼 늘었다 줄어듭니다 */
const SEGPREV = {}; let segFocus = null;
function seg(key, items) {
  return `<div class="ux u416-tl" role="tablist" data-seg="${key}"><span class="u416-th" aria-hidden="true"></span>${items.map(([attrs, label, on]) => `<button class="u416-tab" type="button" role="tab" ${attrs} aria-selected="${on ? 'true' : 'false'}" tabindex="${on ? 0 : -1}">${label}</button>`).join('')}</div>`;
}
function segThumb(tl, i, dir) {
  const th = tl.querySelector('.u416-th'), t = tl.querySelectorAll('.u416-tab')[i], W = tl.clientWidth; if (!t) return;
  th.style.setProperty('--tl', dir > 0 ? '.62s' : '.38s');
  th.style.setProperty('--tr', dir > 0 ? '.38s' : '.62s');
  th.style.setProperty('--l', t.offsetLeft + 'px');
  th.style.setProperty('--r', (W - t.offsetLeft - t.offsetWidth) + 'px');
}
function uxSegs(box) {
  for (const tl of box.querySelectorAll('.u416-tl')) {
    const key = tl.dataset.seg, tabs = [...tl.querySelectorAll('.u416-tab')], th = tl.querySelector('.u416-th');
    const i = Math.max(0, tabs.findIndex(t => t.getAttribute('aria-selected') === 'true')), p = SEGPREV[key];
    th.style.transition = 'none'; segThumb(tl, p != null && p < tabs.length ? p : i, 1); void th.offsetWidth; th.style.transition = '';
    if (p != null && p !== i) segThumb(tl, i, i > p ? 1 : -1);
    SEGPREV[key] = i;
    if (segFocus === key) { segFocus = null; tabs[i].focus({ preventScroll: true }); }
  }
}
document.addEventListener('keydown', e => {
  const tl = e.target.closest && e.target.closest('.u416-tl'); if (!tl) return;
  const tabs = [...tl.querySelectorAll('.u416-tab')], n = tabs.length, cur = tabs.indexOf(e.target);
  const to = e.key === 'ArrowRight' ? cur + 1 : e.key === 'ArrowLeft' ? cur - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null;
  if (to === null || cur < 0) return;
  e.preventDefault(); segFocus = tl.dataset.seg; tabs[(to + n) % n].click();
});
function uxAfter(box) { uxSegs(box); swFlip(box); initRulers(box); }

/* Lucian UX/UI Prompt #060 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#060
   미리보기 비교: 손잡이로 보정 전(왼쪽)과 보정 후(오른쪽)를 가르고, 끄는 동안 손잡이가 커집니다.
   사진 위 확대·이동과 겹치지 않도록 손잡이와 선만 터치를 받습니다 */
const CMP = { on: false, x: 0.5, raf: 0, drag: false };
const cmp = $('#cmp'), cmpLine = cmp.querySelector('.u060-line'), cmpHd = cmp.querySelector('.u060-hd'), cmpD = cmp.querySelector('.u060-tag.d'), cmpN = cmp.querySelector('.u060-tag.n');
const cmpRM = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
function cmpSync() {
  if (!CMP.on) return;
  const s = els.stage.getBoundingClientRect(), g = els.gl.getBoundingClientRect();
  const l = Math.max(0, g.left - s.left), r = Math.min(s.width, g.right - s.left), top = Math.max(0, g.top - s.top), bot = Math.min(s.height, g.bottom - s.top);
  cmp.style.setProperty('--x', (g.left - s.left + CMP.x * g.width) + 'px');
  cmpLine.style.top = top + 'px'; cmpLine.style.bottom = (s.height - bot) + 'px'; cmpHd.style.top = (top + bot) / 2 + 'px';
  cmpD.style.left = l + 16 + 'px'; cmpN.style.right = s.width - r + 16 + 'px'; cmpD.style.bottom = cmpN.style.bottom = s.height - bot + 18 + 'px';
}
function cmpSet(v) {
  CMP.x = clamp(v, 0, 1); const after = 100 - Math.round(CMP.x * 100);
  cmp.setAttribute('aria-valuenow', after); cmp.setAttribute('aria-valuetext', '보정 후 ' + after + '%');
  cmpD.classList.toggle('fade', CMP.x < 0.3); cmpN.classList.toggle('fade', CMP.x > 0.7);
  cmpSync(); requestRender();
}
/* 누른 곳까지는 스프링으로 따라가 경계가 툭 튀지 않게 합니다 (원본과 같은 상수, 퍼센트 단위) */
function cmpGlide(to) {
  cancelAnimationFrame(CMP.raf);
  if (cmpRM) { cmpSet(to); return; }
  let v = 0, x = CMP.x * 100; const T = clamp(to, 0, 1) * 100;
  (function step() {
    if (!CMP.on) return;
    const a = (T - x) * 0.14 - v * 0.38; v += a; x += v; cmpSet(x / 100);
    if (Math.abs(T - x) > 0.05 || Math.abs(v) > 0.05) CMP.raf = requestAnimationFrame(step); else cmpSet(T / 100);
  })();
}
const cmpAt = e => { const g = els.gl.getBoundingClientRect(); return (e.clientX - g.left) / g.width; };
cmp.addEventListener('pointerdown', e => {
  if (e.button !== 0 || !e.target.closest('.u060-hd,.u060-line')) return;
  e.preventDefault(); e.stopPropagation();
  CMP.drag = true; try { e.target.setPointerCapture(e.pointerId); } catch (er) { }
  cmp.classList.add('drag'); cmpGlide(cmpAt(e));
});
cmp.addEventListener('pointermove', e => { if (!CMP.drag) return; cancelAnimationFrame(CMP.raf); cmpSet(cmpAt(e)); });
const cmpUp = () => { CMP.drag = false; cmp.classList.remove('drag'); };
cmp.addEventListener('pointerup', cmpUp); cmp.addEventListener('pointercancel', cmpUp);
cmp.addEventListener('dblclick', () => cmpGlide(0.5));
cmp.addEventListener('keydown', e => {
  const d = e.key === 'ArrowRight' ? 0.05 : e.key === 'ArrowLeft' ? -0.05 : 0;
  if (e.key === 'Home') { e.preventDefault(); cmpGlide(0); } else if (e.key === 'End') { e.preventDefault(); cmpGlide(1); } else if (d) { e.preventDefault(); cmpGlide(CMP.x + d); }
});
function cmpToggle(on) {
  CMP.on = on; cmp.hidden = !on; $('#viewCmp').setAttribute('aria-pressed', on ? 'true' : 'false');
  if (on) cmpSet(CMP.x); else { cancelAnimationFrame(CMP.raf); cmpUp(); requestRender(); }
}
$('#viewCmp').onclick = () => cmpToggle(!CMP.on);

/* Lucian UX/UI Prompt #083 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#083
   끝을 모를 때는 조각 막대가 미끄러지고, 진행률을 알면 같은 자리에서 채워지는 막대로 바뀝니다 */
function busy(text, frac) {
  if (text === false) { els.busy.hidden = true; return; }
  els.busy.hidden = false; $('#busyText').textContent = text;
  const card = $('#busyCard'), trk = card.querySelector('.u083-trk'), fill = $('#busyFill'), det = frac != null && isFinite(frac);
  card.classList.toggle('is-det', det);
  fill.style.setProperty('--p', det ? clamp(frac, 0, 1) : 0);
  if (det) trk.setAttribute('aria-valuenow', Math.round(frac * 100)); else trk.removeAttribute('aria-valuenow');
  $('#busyR').textContent = det ? Math.round(frac * 100) + '%' : '';
}

/* Lucian UX/UI Prompt #435 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#435
   토스트: 아래에서 튀어 오르며 아이콘이 그려지고 시간 막대가 줄어듭니다. 최대 3개까지 카드처럼 겹치고,
   올리면 펼쳐지며 멈추고, 옆으로 밀거나 ×로 닫습니다. ‘실행 취소’가 있으면 ‘되돌렸어요’로 바뀝니다 */
const TOAST = (() => {
  const rg = $('#toasts'), rm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const T = { undone: '되돌렸어요', undo: '실행 취소', close: '알림 닫기' };
  const H = 56, GAP = 8, LIFE = 4500, MAX = 3;
  const ICON = { ok: '<path d="m6 12.5 4 4 8-9"/>', in: '<path d="M12 11v6M12 7.5v.01"/>', wn: '<path d="M12 7v6M12 16.5v.01"/>' };
  let toasts = [], open = false, paused = false;
  function layout() {
    const live = toasts.filter(t => !t.gone), n = live.length;
    live.forEach((t, k) => {
      const i = n - 1 - k, y = open ? -i * (H + GAP) : -i * 11, s = open ? 1 : 1 - i * 0.055;
      t.el.style.setProperty('--y', y + 'px'); t.el.style.setProperty('--s', s.toFixed(3)); t.el.style.setProperty('--o', i < MAX ? 1 : 0);
      t.el.style.zIndex = String(20 - i); t.el.classList.toggle('is-back', !open && i > 0);
    });
    rg.style.height = (open && n > 1 ? n * H + (n - 1) * GAP : H + 20) + 'px';
  }
  function timer(t) { clearTimeout(t.tm); t.t0 = Date.now(); if (!paused) t.tm = setTimeout(() => dismiss(t), t.left); }
  function bar(t, ms) { t.el.querySelector('.u435-pb').innerHTML = '<i style="animation-duration:' + ms + 'ms"></i>'; t.left = ms; timer(t); }
  function make(msg, kind, undoFn, life) {
    const el = document.createElement('div');
    el.className = 'u435-t'; el.setAttribute('role', 'status');
    el.innerHTML = `<span class="u435-ic" aria-hidden="true"><span class="ok ${kind}"><svg viewBox="0 0 24 24">${ICON[kind] || ICON.ok}</svg></span><span class="bk"><svg viewBox="0 0 24 24"><path d="M9 14 4.5 9.5 9 5"/><path d="M4.5 9.5h9a5.5 5.5 0 0 1 0 11H11"/></svg></span></span>` +
      `<span class="u435-tx"><b></b><b aria-hidden="true"></b></span>${undoFn ? '<button type="button" class="u435-un"></button>' : ''}<button type="button" class="u435-x"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button><span class="u435-pb" aria-hidden="true"></span>`;
    const bs = el.querySelectorAll('.u435-tx b'); bs[0].textContent = msg; bs[1].textContent = T.undone;
    el.querySelector('.u435-x').setAttribute('aria-label', T.close);
    const t = { el };
    el.querySelector('.u435-x').addEventListener('click', () => dismiss(t));
    if (undoFn) {
      const un = el.querySelector('.u435-un'); un.textContent = T.undo;
      un.addEventListener('click', () => {
        if (t.undone) return; t.undone = true; undoFn();
        el.classList.add('is-undo'); bs[0].setAttribute('aria-hidden', 'true'); bs[1].removeAttribute('aria-hidden');
        el.querySelector('.u435-x').focus({ preventScroll: true }); bar(t, 2000);
      });
    }
    swipe(t); toasts.push(t);
    if (!rm) {
      el.classList.add('is-in');
      el.style.setProperty('--y', '84px'); el.style.setProperty('--s', '.9'); el.style.setProperty('--o', '0');
      el.style.transition = 'none'; rg.appendChild(el); void el.offsetWidth; el.style.transition = '';
    } else rg.appendChild(el);
    bar(t, life);
    const live = toasts.filter(x => !x.gone);
    if (live.length > MAX) dismiss(live[0], 0, true);
    layout();
    return t;
  }
  /* 닫기: 옆으로 밀었으면 그 속도 그대로 날아가고, 아니면 살짝 가라앉으며 흐려집니다 */
  function dismiss(t, dir, quiet) {
    if (t.gone) return;
    t.gone = true; clearTimeout(t.tm);
    const el = t.el;
    if (el.contains(document.activeElement)) { const other = toasts.filter(x => !x.gone).pop(); if (other) other.el.querySelector('.u435-x').focus({ preventScroll: true }); else document.activeElement.blur(); }
    el.style.pointerEvents = 'none';
    const done = () => { el.remove(); const i = toasts.indexOf(t); if (i >= 0) toasts.splice(i, 1); };
    layout();
    if (rm || !el.animate) { done(); return; }
    const y = el.style.getPropertyValue('--y') || '0px', s = el.style.getPropertyValue('--s') || '1';
    if (dir) {
      const v = Math.max(1.2, Math.abs(t.v || 0)), dist = 380, dur = Math.max(160, Math.min(320, dist / v));
      el.classList.add('is-drag');
      el.animate([{ transform: 'translate3d(' + (t.dx || 0) + 'px,' + y + ',0) scale(' + s + ')', opacity: 1 }, { transform: 'translate3d(' + dir * dist + 'px,' + y + ',0) scale(' + s + ') rotate(' + dir * 6 + 'deg)', opacity: 0 }], { duration: dur, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' }).onfinish = done;
    } else {
      el.animate([{ opacity: quiet ? 0 : 1 }, { transform: 'translate3d(0,calc(' + y + ' + 14px),0) scale(' + (s * 0.94) + ')', opacity: 0 }], { duration: 260, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' }).onfinish = done;
    }
  }
  /* 밀어서 닫기: 마지막 움직임의 속도를 재서, 충분히 빠르거나 멀리 밀었으면 날려 보냅니다 */
  function swipe(t) {
    const el = t.el; let on = false, x0 = 0, last = [];
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('button') || t.gone) return;
      on = true; x0 = e.clientX; t.dx = 0; t.v = 0; last = [[e.clientX, e.timeStamp]];
      el.classList.add('is-drag'); try { el.setPointerCapture(e.pointerId); } catch (er) { }
    });
    el.addEventListener('pointermove', e => {
      if (!on) return;
      t.dx = e.clientX - x0; last.push([e.clientX, e.timeStamp]); if (last.length > 5) last.shift();
      el.style.setProperty('--x', t.dx.toFixed(1) + 'px'); el.style.opacity = String(Math.max(0.35, 1 - Math.abs(t.dx) / 320));
    });
    const end = () => {
      if (!on) return; on = false;
      const a = last[0], b = last[last.length - 1];
      t.v = b && a && b[1] > a[1] ? (b[0] - a[0]) / (b[1] - a[1]) : 0;
      el.style.opacity = '';
      if (Math.abs(t.dx) > 80 || Math.abs(t.v) > 0.6) { dismiss(t, (Math.abs(t.v) > 0.6 ? t.v : t.dx) > 0 ? 1 : -1); return; }
      el.classList.remove('is-drag'); el.style.setProperty('--x', '0px'); t.dx = 0;
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  }
  /* 커서를 올리거나 초점이 들어오면 펼치고 시간을 멈춥니다 */
  function setOpen(v) {
    if (open === v) return;
    open = v; paused = v; rg.classList.toggle('is-paused', v);
    toasts.forEach(t => { if (t.gone) return; if (v) { clearTimeout(t.tm); t.left = Math.max(500, t.left - (Date.now() - t.t0)); } else timer(t); });
    layout();
  }
  let leaveT = 0;
  rg.addEventListener('pointerenter', e => { if (e.pointerType !== 'mouse') return; clearTimeout(leaveT); setOpen(true); });
  rg.addEventListener('pointerleave', () => { clearTimeout(leaveT); leaveT = setTimeout(() => { if (!rg.contains(document.activeElement)) setOpen(false); }, 120); });
  rg.addEventListener('focusin', () => setOpen(true));
  rg.addEventListener('focusout', e => { if (!rg.contains(e.relatedTarget)) setOpen(false); });
  rg.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const el = e.target.closest('.u435-t'), t = toasts.find(x => x.el === el);
    if (t && !t.gone) { e.preventDefault(); e.stopPropagation(); dismiss(t); }
  });
  return { make, LIFE };
})();
/* 앱의 모든 안내가 여기로 옵니다: 실패·주의는 주황 느낌표, 해야 할 일 안내는 강조색 i, 나머지는 초록 체크 */
function toast(msg, ms, opts = {}) {
  const kind = opts.kind || (/(못|실패|없습니다|않습니다|막혀|취소했|쓸 수 없)/.test(msg) ? 'wn' : /(세요\.?$|줄여서|두 손가락)/.test(msg) ? 'in' : 'ok');
  TOAST.make(msg, kind, opts.undo ? () => els.undo.click() : null, ms ? Math.max(2600, ms) : TOAST.LIFE);
}

/* 홈 표시줄 피하기: 아티팩트 iframe 안에선 env(safe-area-inset-bottom)이 0 → 홈 막대가 있는 아이폰이면 탭 막대를 34px 띄움(style.css --dock-b) */
if (IS_IOS && Math.max(screen.width, screen.height) >= 812 && Math.min(screen.width, screen.height) < 600) document.documentElement.classList.add('home-ind');

/* iOS 홈 화면 앱(standalone): 레이아웃 높이가 상태 막대 높이만큼 짧게 잡혀 아래가 비는 문제 → 화면 높이로 직접 맞춤(style.css --app-h) */
if (IS_IOS && (navigator.standalone === true || matchMedia('(display-mode: standalone)').matches) && Math.min(screen.width, screen.height) < 600) {
  const fitH = () => document.documentElement.style.setProperty('--app-h', (innerWidth < innerHeight ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height)) + 'px');
  document.documentElement.classList.add('ios-pwa'); fitH(); addEventListener('resize', fitH);
}
