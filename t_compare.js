// 1つの版のいろいろな画面を順に開き、見えている部品の位置と見た目を文字列にして返す(版どうしの見比べ用)
const wait = ms => new Promise(r => setTimeout(r, ms));
const out = {};
const SKIP = /clock|loadingOverlay|statsPage|undoBar\b|editorAddDropdown/;
function snap() {
  const rows = [];
  const walk = (el, path) => {
    if (SKIP.test(el.id || '') || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' && !el.children.length) return;
    const r = el.getBoundingClientRect();
    const id = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '');
    const p = cs.getPropertyValue.bind(cs);
    const bef = getComputedStyle(el, '::before'), aft = getComputedStyle(el, '::after');
    const txt = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue.trim()).join('');
    rows.push([id, [r.left, r.top, r.width, r.height].map(v => Math.round(v * 2) / 2).join(','), p('color'), p('background-color'), p('border-top-width') + p('border-top-color'), p('border-radius'), p('font-size') + p('font-weight'), p('opacity'), p('box-shadow'), p('visibility'), p('z-index'), p('transform'), p('padding'), p('gap'), p('cursor'), bef.content + bef.width + bef.height + bef.backgroundColor, aft.content + aft.width + aft.height + aft.backgroundColor, /\d\d:\d\d|^\d\d$/.test(txt) ? '' : txt.slice(0, 40)].join('¦'));
    for (const c of el.children) walk(c, path);
  };
  walk(document.body, '');
  return rows;
}
const steps = [];
const step = (name, fn, close) => steps.push([name, fn, close]);
for (const p of ['timer', 'list', 'music', 'todo', 'calendar']) step('page:' + p, () => showPage(p));
step('todo focus', () => { showPage('todo'); const i = document.querySelector('#todoPage input[type=text], #todoPage textarea'); if (i) { i.focus(); i.value = 'あ'; i.dispatchEvent(new Event('input', { bubbles: true })); } });
step('list select', () => { showPage('list'); toggleSelection(null, 3); }, () => toggleSelection(null, 3));
showPage('settings'); await wait(300);
const tabs = [...document.querySelectorAll('.settings-tab')].map(b => (/switchSettingsTab\('(\w+)'\)/.exec(b.getAttribute('onclick') || '') || [])[1]).filter(Boolean);
for (const t of tabs) step('settings:' + t, () => { showPage('settings'); switchSettingsTab(t); });
const closeAll = () => document.querySelectorAll('.show').forEach(e => { if (/overlay|dialog|modal|sheet/i.test(e.className)) e.classList.remove('show'); });
for (const f of ['openWeekPage', 'openBooksPage', 'openBestPage', 'openFlashcardMenu', 'openRecap', 'openTsumikiPage', 'showAboutModal', 'showQAModal', 'openTodoPeek', 'openTodoPriorityColorModal', 'openSessionInfoEditor'])
  if (typeof window[f] === 'function') step('open:' + f, () => window[f](), closeAll);
step('open:manual', () => openManualRecord(2), closeAll);
step('open:datepicker', () => openDatePicker('dailyTimeline'), closeAll);
step('open:confirm', () => { customConfirm('本当に消しますか?', '確認'); }, closeAll);
step('open:textprompt', () => { openTextPrompt({ title: '名前', value: 'あいう' }); }, closeAll);
step('open:calday', () => openCalendarDayDialog(new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())), closeAll);
step('editor', () => { showPage('timer'); enterEditorMode(); }, () => exitEditorMode());
step('page:timer again', () => showPage('timer'));
for (const [name, fn, close] of steps) {
  try { await fn(); } catch (e) { out[name] = ['ERR ' + e.message]; continue; }
  await wait(900);
  out[name] = snap();
  try { if (close) await close(); } catch (e) { out[name].push('CLOSE ERR ' + e.message); }
  await wait(300);
}
parent.__cmp = parent.__cmp || {};
parent.__cmp[window.__ref] = out;
return Object.keys(out).length + ' 画面';
