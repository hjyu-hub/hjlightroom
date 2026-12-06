'use strict';
/* ---------- 내 프리셋 정렬: 사용자 정의(손잡이 끌기) · 이름순(가나다) · 추가순 ---------- */
let PSORT = 'custom'; try { PSORT = localStorage.getItem('hss.psort') || 'custom'; } catch (e) { }
const pKey = p => p.order ?? p.created ?? 0; /* 끌어 옮긴 적 없으면 추가 시각 순, 옮긴 뒤 새로 추가한 것은 맨 뒤 */
function sortedOwn() {
  const a = store.own.slice();
  if (PSORT === 'name') a.sort((x, y) => x.name.localeCompare(y.name, 'ko', { numeric: true, sensitivity: 'base' }));
  else if (PSORT === 'added') a.sort((x, y) => (x.created || 0) - (y.created || 0));
  else a.sort((x, y) => pKey(x) - pKey(y));
  return a;
}
async function saveOrder(ids) {
  const changed = [];
  ids.forEach((id, i) => { const p = store.own.find(x => x.id === id); if (p && p.order !== i + 1) { p.order = i + 1; changed.push(p); } });
  if (!changed.length) return;
  saveLocal();
  if (state.tab === 'preset') renderPanel();
  if (store.col) await Promise.all(changed.map(p => store.col.doc(p.id).update({ order: p.order }).catch(() => { p.unsynced = true; })));
}
const SORTS = [['custom', '사용자 정의'], ['name', '이름순'], ['added', '추가순']];
function sortBar() { return `<div class="row">${seg('psort', SORTS.map(([k, v]) => [`data-sact="psort" data-v="${k}"`, v, PSORT === k]))}</div>${PSORT === 'custom' ? '<p>왼쪽 손잡이(≡)를 끌어 순서를 바꾸세요.</p>' : ''}`; }
function presetRow(p) {
  const drag = PSORT === 'custom';
  return `<div class="p-row${drag ? ' drag' : ''}" data-row="${p.id}">${drag ? `<button class="ic drag-h" aria-label="${esc(p.name)} 순서 옮기기"><svg viewBox="0 0 24 24"><path d="M5 8h14M5 12h14M5 16h14"/></svg></button>` : ''}<input type="text" id="pn-${p.id}" data-rename="${p.id}" value="${esc(p.name)}" maxlength="60" aria-label="프리셋 이름"><button class="btn del" data-sact="del" data-id="${p.id}">삭제</button></div>`;
}
Object.assign(SHEET_ACTIONS, { psort(t) { PSORT = t.dataset.v; try { localStorage.setItem('hss.psort', PSORT); } catch (e) { } openManage(); if (state.tab === 'preset') renderPanel(); } });
(() => {
  /* 끌기 피드백: 들어 올림(확대·그림자) → 손가락 따라 이동 → 다른 줄은 비켜나는 애니메이션 → 놓으면 내려앉으며 반짝 */
  const calm = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const EASE = 'cubic-bezier(.2,.8,.2,1)', LIFT = 1.03;
  let d = null;
  /* 화면 위치(애니메이션 중일 수 있음) 대신 배치 위치(offsetTop)를 기준으로 계산한다 */
  const natTop = r => d.list.getBoundingClientRect().top + r.offsetTop - d.list.offsetTop;
  const place = y => { d.dy = y - d.off - natTop(d.row); d.row.style.transform = `translateY(${d.dy}px) scale(${LIFT})`; };
  els.sheet.addEventListener('pointerdown', e => {
    const h = e.target.closest('.drag-h'); if (!h) return;
    e.preventDefault(); const row = h.closest('.p-row'), r = row.getBoundingClientRect();
    d = { row, list: row.parentElement, id: e.pointerId, off: e.clientY - r.top, dy: 0, start: [...row.parentElement.children].indexOf(row) };
    row.classList.add('dragging'); row.style.transform = `scale(${LIFT})`;
    if (!calm()) row.animate([{ transform: 'scale(1)' }, { transform: `scale(${LIFT})` }], { duration: 140, easing: EASE });
    try { h.setPointerCapture(e.pointerId); } catch (err) { }
  });
  els.sheet.addEventListener('pointermove', e => {
    if (!d || e.pointerId !== d.id) return; e.preventDefault();
    let before = null;
    for (const r of d.list.children) { if (r === d.row) continue; if (e.clientY < natTop(r) + r.offsetHeight / 2) { before = r; break; } }
    if (before !== d.row.nextElementSibling) {
      const others = [...d.list.children].filter(r => r !== d.row), tops = new Map(others.map(r => [r, r.getBoundingClientRect().top]));
      d.list.insertBefore(d.row, before);
      if (!calm()) for (const r of others) { const dy = tops.get(r) - natTop(r); if (Math.abs(dy) > 0.5) r.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 200, easing: EASE }); }
    }
    place(e.clientY);
    const box = els.sheetBox.getBoundingClientRect();
    if (e.clientY < box.top + 48) els.sheetBox.scrollTop -= 10; else if (e.clientY > box.bottom - 48) els.sheetBox.scrollTop += 10;
  });
  const end = e => {
    if (!d || e.pointerId !== d.id) return;
    const { row, list, dy, start } = d; d = null;
    const from = row.style.transform; row.style.transform = ''; row.classList.remove('dragging');
    if (!calm()) row.animate([{ transform: from }, { transform: 'none' }], { duration: 220, easing: EASE });
    const ids = [...list.children].map(r => r.dataset.row);
    if (ids.indexOf(row.dataset.row) !== start) { row.classList.remove('settle'); void row.offsetWidth; row.classList.add('settle'); }
    saveOrder(ids);
  };
  els.sheet.addEventListener('pointerup', end); els.sheet.addEventListener('pointercancel', end);
})();
