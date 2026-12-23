const wait = ms => new Promise(r => setTimeout(r, ms));
const $ = s => document.querySelector(s);
const o = [];
const names = () => [...document.querySelectorAll('.group-stat-name')].map(e => e.textContent).join();
const before = localStorage.getItem('studyHistory');
o.push('groups ' + names());
deleteGroupsByName(['数学']); await wait(300);
o.push('after del ' + names() + ' / ' + $('#undoBarText').textContent + ' ' + $('#undoBar').getBoundingClientRect().height);
const hit = getComputedStyle($('#undoBarBtn'), '::after'), hx = getComputedStyle($('#undoBarClose'), '::after');
o.push('当たり判定 ' + hit.height + ' / ' + hx.height + 'x' + hx.width);
$('#undoBarBtn').click(); await wait(500);
o.push('undone same=' + (localStorage.getItem('studyHistory') === before) + ' ' + names() + ' / ' + $('#undoBarText').textContent + ' ' + $('#undoBar').getBoundingClientRect().height);
// 再生中の表示に渡す絵
const wav = new Uint8Array(44 + 8000); const dv = new DataView(wav.buffer);
[...'RIFF'].forEach((c, i) => wav[i] = c.charCodeAt()); dv.setUint32(4, 36 + 8000, true); [...'WAVEfmt '].forEach((c, i) => wav[8 + i] = c.charCodeAt());
dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, 8000, true); dv.setUint32(28, 8000, true); dv.setUint16(32, 1, true); dv.setUint16(34, 8, true);
[...'data'].forEach((c, i) => wav[36 + i] = c.charCodeAt()); dv.setUint32(40, 8000, true); wav.fill(128, 44);
musicFiles.push({ id: 1, title: 'test.wav', url: URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })) });
playMusic(0); await wait(1200);
const m = navigator.mediaSession.metadata;
o.push('media ' + (m && m.title));
for (const a of (m ? m.artwork : [])) {
  const im = new Image(); im.src = a.src; await im.decode().catch(() => { });
  o.push(`${a.src.split('/').pop()} ${a.sizes} ${a.type} 実物${im.naturalWidth}x${im.naturalHeight} ${(await fetch(a.src)).headers.get('content-type')}`);
}
// 書き出しの中身のキー
try { o.push('export ' + (typeof collectExportData)); } catch (e) { }
showUndoBar({ id: 'x', label: 'undoDelPlaylist', name: 'とても長い名前のプレイリスト その2 作業用BGM' });
$('#multiTabBar').classList.add('show');
document.querySelectorAll('style').forEach(s => { s.textContent = s.textContent.replace('#multiTabBar,', ''); });
showPage('list');
return o;
