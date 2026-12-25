const wait = ms => new Promise(r => setTimeout(r, ms));
const t = document.getElementById('timer'), o = [];
const m = n => { const r = t.getBoundingClientRect(); o.push(`${n} ${t.textContent} ${getComputedStyle(t).fontSize} 幅${Math.round(r.width)} 上${Math.round(r.top)}`); };
const want = window.__on !== false;
m('はじめ');
[...document.querySelectorAll('#toggleFocusModeMain [data-i18n="focusSegmentFocus"]')][0].click(); await wait(500); m('フォーカス');
if (!/nostart/.test(parent.location.search)) { document.getElementById('startBtn').click(); await wait(1500); m('計測中'); }
o.push('横はみ出し ' + (document.documentElement.scrollWidth > innerWidth));
return o;
