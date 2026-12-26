// ツミキapp: 2つのデータを足し合わせる決まり
// アプリの「インポート → 足す」と、about.tsumiki.app の編集ページの両方がこのファイルを読む。
// 画面にも保存場所にもさわらない(データを受け取って、足したあとのデータを返すだけ)ので、決まりはここだけ直せばよい。
//
// 考え方
// ･今あるもの(mine)は消さない。向こう(theirs)にしかないものだけを足す。同じものを何度足しても増えない。
// ･記録は「始まりの時刻(ミリ秒)」が目じるし。時間が重なるときは、重ならない分だけを足す(二重に数えない)。
// ･中身がちがう同じもの･前に消したものは、勝手に決めずに review に入れて返す。はじめは mine のまま。
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.TsumikiMerge = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const NEAR_MS = 2 * 60000;       // 始まりか終わりがこれより近く、半分以上重なるなら「同じ記録を直したもの」とみなす
    const MEMO_MAX = 100;            // カレンダーの一言メモの長さ(アプリの CAL_MEMO_MAX と同じ)
    const TODO_DATES_KEEP = 400;
    const REMOVED_KEEP = 1000;
    const SECTIONS = ['history', 'todos', 'groups', 'memos', 'cards', 'books', 'goals', 'music'];
    // 「設定」の中に入っているが、設定ではなく本人が作ったもの
    const CONTENT_SETTING_KEYS = ['custom_groups', 'group_colors', 'calendar_memos', 'calendar_events', 'flashcards', 'books',
        'goal_enabled', 'goal_minutes', 'exam_enabled', 'exam_date', 'exam_name', 'goal_board_week', 'goal_board_month'];

    // ── 小道具 ──
    const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
    const str = (v) => (typeof v === 'string' ? v : '');
    const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
    const own = (o, k) => isObj(o) && Object.prototype.hasOwnProperty.call(o, k);
    const isDateKey = (k) => /^\d{4}-\d{2}-\d{2}$/.test(k);

    function parse(value, fallback) {
        if (value === null || value === undefined || value === '') return fallback;
        if (typeof value !== 'string') return value;
        try { const v = JSON.parse(value); return v === null || v === undefined ? fallback : v; } catch (e) { return fallback; }
    }

    // キーの順番がちがっても同じ中身なら同じ文字列になる
    function canon(v) {
        if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
        if (isObj(v)) return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
        return JSON.stringify(v === undefined ? null : v);
    }

    function groupsOf(item) {
        if (!item) return [];
        if (Array.isArray(item.groups)) return item.groups.filter(g => typeof g === 'string' && g.trim()).map(g => g.trim());
        return str(item.group).split(/[,、]/).map(s => s.trim()).filter(Boolean);
    }

    function newId() {
        return Date.now().toString(36) + Math.random().toString(36).slice(2, 11);
    }

    // ── 読み込み ──
    // get(key) は保存してある文字列(なければ null)。アプリの中では getData、ファイルでは settings から読む
    function readContent(history, todos, get, playlists) {
        const cards = parse(get('flashcards'), null);
        const colors = parse(get('group_colors'), {});
        const memos = parse(get('calendar_memos'), {});
        const list = (key) => { const v = parse(get(key), []); return Array.isArray(v) ? v : []; };
        const c = {
            history: Array.isArray(history) ? history : [],
            todos: Array.isArray(todos) ? todos : [],
            groups: list('custom_groups').filter(g => typeof g === 'string' && g.trim()),
            colors: isObj(colors) ? colors : {},
            memos: isObj(memos) ? memos : {},
            cards: { ...(isObj(cards) ? cards : {}), groups: isObj(cards) && Array.isArray(cards.groups) ? cards.groups : [] },
            books: list('books'),
            goals: {},
            music: Array.isArray(playlists) ? playlists : []
        };
        ['goal_enabled', 'goal_minutes', 'exam_enabled', 'exam_date', 'exam_name', 'goal_board_week', 'goal_board_month'].forEach(k => {
            const v = get(k);
            if (v !== null && v !== undefined && v !== '') c.goals[k] = typeof v === 'string' ? v : (isObj(v) ? JSON.stringify(v) : String(v));
        });
        const events = list('calendar_events');
        if (events.length) {
            c.todos = c.todos.concat(eventsToTodos(events, c.todos));
            c.hadEvents = true;
        }
        return c;
    }

    // 前の形の予定(calendar_events)を ToDo の形にする(アプリの migrateCalendarEventsToTodos と同じ)
    function eventsToTodos(events, todos) {
        let order = nextOrder(todos);
        return events.filter(ev => ev && isDateKey(str(ev.date)) && str(ev.title).trim())
            .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.at || 0) - (b.at || 0)))
            .map(ev => {
                const [y, m, d] = ev.date.split('-').map(Number);
                const todo = {
                    text: ev.title.trim(), completed: false, id: 'ev_' + newId(), repeat: 'none', priority: 'normal',
                    createdAt: new Date(Number(ev.at) || Date.now()).toISOString(), order: order++,
                    period: { start: ev.date, end: ev.date, dates: [] }
                };
                if (/^([01]\d|2[0-3]):[0-5]\d$/.test(str(ev.time))) {
                    todo.repeatSchedule = { time: ev.time, weekdays: [new Date(y, m - 1, d).getDay()], monthDay: d };
                }
                return todo;
            });
    }

    // エクスポートした JSON(新しい形も、version のない古い形も)を読む。ツミキappのデータでなければ null
    function readExport(data) {
        if (!isObj(data)) return null;
        const known = ['studyHistory', 'todos', 'theme', 'mode'].some(k => own(data, k))
            || typeof data.version === 'number' || typeof data.version === 'string';
        if (!known) return null;
        const settings = isObj(data.settings) ? data.settings : {};
        const get = (k) => (own(settings, k) ? settings[k] : own(data, k) ? data[k] : null);
        let playlists = isObj(data.music) && Array.isArray(data.music.playlists) ? data.music.playlists : null;
        if (!playlists) {
            const old = parse(settings.music_playlists_v2, null);
            playlists = isObj(old) && Array.isArray(old.playlists) ? old.playlists : [];
        }
        return readContent(data.studyHistory, data.todos, get, playlists);
    }

    function isEmpty(c) {
        return !c.history.length && !c.todos.length && !c.cards.groups.length && !c.books.length
            && !c.groups.length && !Object.keys(c.memos).length;
    }

    // ── 記録の時間 ──
    function readRecord(item) {
        if (!isObj(item)) return null;
        const s = Date.parse(item.start);
        if (!Number.isFinite(s)) return null;
        let e = Date.parse(item.end);
        let d = item.duration === null || item.duration === undefined || item.duration === '' ? NaN : Number(item.duration);
        if (!(d >= 0)) d = NaN;
        if (!(e >= s)) {
            if (!Number.isFinite(d)) return null;
            e = s + d;
        }
        const pauses = [];
        (Array.isArray(item.pauses) ? item.pauses : []).forEach(p => {
            const ps = Math.max(s, Date.parse(p && p.start)), pe = Math.min(e, Date.parse(p && p.end));
            if (pe > ps) pauses.push([ps, pe]);
        });
        pauses.sort((x, y) => x[0] - y[0]);
        const segs = [];
        let at = s;
        pauses.forEach(([ps, pe]) => { if (ps > at) segs.push([at, ps]); at = Math.max(at, pe); });
        if (e > at) segs.push([at, e]);
        const net = segs.reduce((t, g) => t + g[1] - g[0], 0);
        if (!Number.isFinite(d)) d = net;
        return { item, s, e, d, segs, net, weight: net > 0 ? Math.min(1, d / net) : 0 };
    }

    // 足すときに、時刻や長さが数字でないものなどを今の形にそろえる(知らない項目はそのまま残す)
    function tidyRecord(r) {
        const out = clone(r.item);
        const iso = (ms) => new Date(ms).toISOString();
        if (Date.parse(out.start) !== r.s || typeof out.start !== 'string' || !/T.*Z$/.test(out.start)) out.start = iso(r.s);
        if (Date.parse(out.end) !== r.e || typeof out.end !== 'string' || !/T.*Z$/.test(out.end)) out.end = iso(r.e);
        if (out.duration !== r.d) out.duration = r.d;
        return out;
    }

    function sameRecord(a, b) {
        return a.s === b.s && Math.abs(a.e - b.e) < 1000 && Math.abs(a.d - b.d) < 1000
            && groupsOf(a.item).sort().join('\n') === groupsOf(b.item).sort().join('\n')
            && str(a.item.memo).trim() === str(b.item.memo).trim();
    }

    // 始まりの順に並べておいて、重なるものだけをすばやく取り出す
    function makeOccupied(records) {
        const list = records.filter(r => r && r.segs.length && r.weight > 0).sort((a, b) => a.s - b.s);
        const maxEnd = [];
        list.forEach((r, i) => { maxEnd[i] = Math.max(i ? maxEnd[i - 1] : -Infinity, r.e); });
        return function (s, e, skip) {
            let lo = 0, hi = list.length;
            while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].s < e) lo = m + 1; else hi = m; }
            const out = [];
            for (let i = lo - 1; i >= 0 && maxEnd[i] > s; i--) if (list[i].e > s && !(skip && skip.has(list[i]))) out.push(list[i]);
            return out;
        };
    }

    // r のうち、others と重なっている時間。others が何重でも1回だけ引く。
    // 休憩などで実際の勉強時間が短い記録は、その割合だけ重なったとみなす
    function overlapOf(r, others) {
        let counted = 0, solid = 0, whole = 0;
        const ranges = [];
        r.segs.forEach(([a, b]) => {
            const parts = [];
            others.forEach(o => o.segs.forEach(([x, y]) => {
                const s = Math.max(a, x), e = Math.min(b, y);
                if (e > s) parts.push([s, e, o.weight]);
            }));
            if (!parts.length) return;
            const cuts = [...new Set(parts.flatMap(p => [p[0], p[1]]))].sort((x, y) => x - y);
            for (let i = 0; i + 1 < cuts.length; i++) {
                const s = cuts[i], e = cuts[i + 1];
                const w = parts.reduce((m, p) => (p[0] <= s && p[1] >= e ? Math.max(m, p[2]) : m), 0);
                if (!w) continue;
                counted += (e - s) * w;
                whole += e - s;
                if (w >= 0.8) solid += e - s;
                const last = ranges[ranges.length - 1];
                if (last && last[1] === s) last[1] = e; else ranges.push([s, e]);
            }
        });
        return { ms: counted * r.weight, ranges, solid: solid === whole };
    }

    // 重なった分を引いた記録。引いた所は一時停止として残すので、始まりと終わりの時刻は変わらない
    function trimRecord(r, others) {
        const ov = overlapOf(r, others);
        if (ov.ms < 1000) return { rec: r, cut: 0, left: r.d, covered: false };
        const left = Math.max(0, Math.round(r.d - ov.ms));
        const item = tidyRecord(r);
        item.duration = left;
        if (ov.solid) {
            const iso = (ms) => new Date(ms).toISOString();
            item.pauses = (Array.isArray(item.pauses) ? item.pauses : [])
                .concat(ov.ranges.map(([s, e]) => ({ start: iso(s), end: iso(e) })))
                .sort((x, y) => Date.parse(x.start) - Date.parse(y.start));
        }
        // 時刻を分にそろえて直した記録などは、端に少しだけ残る。それは足さない
        return { rec: readRecord(item), cut: r.d - left, left, covered: left < 1000 || (left <= NEAR_MS && left < r.d * 0.2) };
    }

    function mergeHistory(ctx) {
        const { mine, theirs, pick, review, removed } = ctx;
        const out = { added: 0, same: 0, changed: 0, before: 0, after: 0, addedMs: 0 };
        const local = mine.history.map(readRecord);
        const running = ctx.opts.running ? readRecord(ctx.opts.running) : null;
        const file = [];
        theirs.history.forEach((item, i) => {
            const r = readRecord(item);
            if (!r) { ctx.unreadable++; return; }
            r.key = 'history:' + i;
            file.push(r);
        });
        const byStart = new Map();
        local.forEach((r, i) => {
            if (!r) return;
            r.at = i;
            out.before += Number(r.item.duration) || 0;
            if (!byStart.has(r.s)) byStart.set(r.s, []);
            byStart.get(r.s).push(r);
        });

        // 1. まったく同じもの
        const inFile = new Set();   // ファイルにもある記録(向こうでも両方あったものどうしの重なりは、直さずそのまま)
        let rest = file.filter(f => {
            const hit = (byStart.get(f.s) || []).find(m => sameRecord(m, f));
            if (hit) { inFile.add(hit); out.same++; }
            return !hit;
        });
        // 2. 前に足したときに、重なりを引いて入れたもの
        const valid = local.filter(Boolean);
        const occupied = makeOccupied(running ? valid.concat(running) : valid);
        const fileStarts = new Set(file.map(f => f.s));
        for (let round = 0; round < 3; round++) {
            const n = rest.length;
            rest = rest.filter(f => {
                const hit = (byStart.get(f.s) || []).find(m => {
                    if (inFile.has(m)) return false;
                    const near = occupied(f.s, f.e, inFile);
                    return sameRecord(m, trimRecord(f, near.filter(o => o !== m && !fileStarts.has(o.s))).rec)
                        || sameRecord(m, trimRecord(f, near.filter(o => o !== m)).rec);
                });
                if (hit) { inFile.add(hit); out.same++; }
                return !hit;
            });
            if (rest.length === n) break;
        }
        // 3. 同じ記録だが、中身がちがうもの(どちらかで直したもの)
        const paired = new Set();
        const pairs = [];
        const span = (r) => Math.max(1, r.e - r.s);
        rest = rest.filter(f => {
            let m = (byStart.get(f.s) || []).find(x => !inFile.has(x) && !paired.has(x));
            if (!m) {
                m = occupied(f.s, f.e, inFile).find(x => x !== running && !paired.has(x) && !fileStarts.has(x.s)
                    && (Math.abs(x.s - f.s) <= NEAR_MS || Math.abs(x.e - f.e) <= NEAR_MS)
                    && Math.min(x.e, f.e) - Math.max(x.s, f.s) >= Math.min(span(x), span(f)) / 2);
            }
            if (!m) return true;
            paired.add(m);
            pairs.push({ f, m });
            return false;
        });
        const result = mine.history.slice();
        const now = new Map(valid.map(r => [r, r]));   // 直したあとの姿
        pairs.forEach(({ f, m }) => {
            const on = !!pick(f.key, false);
            review.push({ key: f.key, section: 'history', kind: 'differ', on, mine: m.item, theirs: f.item });
            if (!on) return;
            const rec = trimRecord(f, occupied(f.s, f.e, inFile).filter(o => o !== m)).rec;
            result[m.at] = { ...clone(m.item), ...tidyRecord(rec) };
            if (!own(f.item, 'memo')) delete result[m.at].memo;
            now.set(m, readRecord(result[m.at]));
            out.changed++;
        });
        // 4. こちらにないもの
        const nowOccupied = makeOccupied([...now].filter(([r]) => !inFile.has(r)).map(([, r]) => r).concat(running || []));
        const fresh = [];
        rest.forEach(f => {
            if (fresh.some(x => x.s === f.s && sameRecord(x, f))) { out.same++; return; }
            const wasRemoved = own(removed.history, f.s.toString(36));
            const others = nowOccupied(f.s, f.e);
            const t = trimRecord(f, others);
            const hit = others.find(o => overlapOf(f, [o]).ms >= 1000);
            if (wasRemoved) {
                const on = !!pick(f.key, false);
                review.push({ key: f.key, section: 'history', kind: 'removed', on, theirs: f.item, left: t.left, cut: t.cut, covered: t.covered });
                if (!on || t.covered) return;
            } else if (t.covered) {
                review.push({ key: f.key, section: 'history', kind: 'covered', on: false, theirs: f.item, mine: hit && hit.item, running: hit === running && !!running });
                return;
            } else if (t.cut > 0) {
                const on = !!pick(f.key, true);
                review.push({ key: f.key, section: 'history', kind: 'overlap', on, theirs: f.item, mine: hit && hit.item, left: t.left, cut: t.cut, running: hit === running && !!running });
                if (!on) return;
            }
            fresh.push({ s: f.s, e: f.e, d: f.d, item: f.item, put: tidyRecord(t.rec) });
        });
        // 5. 新しい順(先頭が前回の学習)になる位置へ入れる。今ある記録の並びは動かさない
        fresh.sort((a, b) => b.s - a.s);
        const merged = [];
        let k = 0;
        result.forEach(item => {
            const s = Date.parse(item && item.start);
            while (k < fresh.length && Number.isFinite(s) && fresh[k].s > s) merged.push(fresh[k++].put);
            merged.push(item);
        });
        while (k < fresh.length) merged.push(fresh[k++].put);
        out.added = fresh.length;
        out.after = merged.reduce((t, it) => t + (Number(it && it.duration) || 0), 0);
        out.addedMs = out.after - out.before;
        out.value = out.added || out.changed ? merged : mine.history;
        return out;
    }

    // ── ToDo ──
    function nextOrder(todos) {
        return todos.reduce((m, t) => { const n = Number(t && t.order); return Number.isFinite(n) && n > m ? n : m; }, -1) + 1;
    }

    function todoCore(t) {
        const p = isObj(t.period) ? t.period : {};
        const s = isObj(t.repeatSchedule) ? t.repeatSchedule : {};
        const day = (v) => str(v).split('T')[0] || null;
        const repeat = t.repeat || 'none';
        return canon({
            text: String(t.text).trim(), repeat, priority: t.priority || 'normal',
            start: day(p.start), end: day(p.end), dates: (Array.isArray(p.dates) ? p.dates : []).map(day).sort(),
            time: s.time || null,
            weekdays: repeat === 'weekly' && Array.isArray(s.weekdays) ? s.weekdays.map(Number).sort() : null,
            monthDay: repeat === 'monthly' ? Number(s.monthDay) || null : null,
            notify: t.notify !== false
        });
    }

    const isRepeat = (t) => !!t.repeat && t.repeat !== 'none';

    // チェックは、どちらかで付いていれば付ける(繰り返しは、終えた日を合わせる)
    function joinTodoProgress(m, f) {
        const out = { ...m };
        if (isRepeat(m) || isRepeat(f)) {
            const dates = [...new Set([].concat(Array.isArray(m.completedDates) ? m.completedDates : [], Array.isArray(f.completedDates) ? f.completedDates : []))].sort().slice(-TODO_DATES_KEEP);
            if (dates.length && canon(dates) !== canon(m.completedDates)) out.completedDates = dates;
            if ((Date.parse(f.lastCompleted) || 0) > (Date.parse(m.lastCompleted) || 0)) {
                out.lastCompleted = f.lastCompleted;
                out.completed = !!f.completed;
                if (own(f, 'completedAt')) out.completedAt = f.completedAt;
            }
        } else if (f.completed && !m.completed) {
            out.completed = true;
            out.completedAt = f.completedAt || null;
        }
        return canon(out) === canon(m) ? m : out;
    }

    function mergeTodos(ctx) {
        const { mine, theirs, pick, review, removed } = ctx;
        const out = { added: 0, same: 0, changed: 0 };
        const result = mine.todos.slice();
        const used = new Set();
        const cores = mine.todos.map(t => (isObj(t) && t.text != null ? todoCore(t) : ''));
        const byId = new Map(), byCore = new Map();
        mine.todos.forEach((t, i) => {
            if (!cores[i]) return;
            if (t.id != null && !byId.has(String(t.id))) byId.set(String(t.id), i);
            if (!byCore.has(cores[i])) byCore.set(cores[i], []);
            byCore.get(cores[i]).push(i);
        });
        const files = [];
        theirs.todos.forEach((t, n) => {
            if (!isObj(t) || t.text == null || !String(t.text).trim()) { ctx.unreadable++; return; }
            files.push({ t, key: 'todos:' + n, core: todoCore(t) });
        });
        // 先に番号(id)で組にして、残りを中身で組にする
        files.forEach(f => {
            const i = f.t.id != null ? byId.get(String(f.t.id)) : undefined;
            if (i !== undefined && !used.has(i)) { used.add(i); f.at = i; }
        });
        files.forEach(f => {
            if (f.at !== undefined) return;
            const free = (byCore.get(f.core) || []).filter(i => !used.has(i));
            const i = free.find(j => f.t.createdAt && mine.todos[j].createdAt === f.t.createdAt)
                ?? free.find(j => {
                    const m = mine.todos[j];
                    if (isRepeat(m)) return true;
                    if (!!m.completed === !!f.t.completed) return !m.completed || (m.completedAt || null) === (f.t.completedAt || null);
                    return isObj(m.period) && !!(m.period.start || m.period.end); // 日付まで同じ予定なら、終えたかだけがちがう同じもの
                });
            if (i !== undefined) { used.add(i); f.at = i; }
        });
        let order = nextOrder(mine.todos);
        files.forEach(f => {
            if (f.at === undefined) {
                if (f.t.id != null && own(removed.todos, String(f.t.id))) {
                    const on = !!pick(f.key, false);
                    review.push({ key: f.key, section: 'todos', kind: 'removed', on, theirs: f.t });
                    if (!on) return;
                }
                const t = clone(f.t);
                t.order = order++;
                if (t.id != null && byId.has(String(t.id))) delete t.id; // 番号だけ重なった別のもの。アプリが新しい番号を付ける
                result.push(t);
                out.added++;
                return;
            }
            const m = mine.todos[f.at];
            let next = joinTodoProgress(m, f.t);
            if (cores[f.at] !== f.core) {
                const on = !!pick(f.key, false);
                review.push({ key: f.key, section: 'todos', kind: 'differ', on, mine: m, theirs: f.t });
                if (on) next = { ...clone(f.t), id: m.id, order: m.order, ...pickKeys(next, ['completed', 'completedAt', 'completedDates', 'lastCompleted']) };
            }
            if (next === m) { out.same++; return; }
            result[f.at] = next;
            out.changed++;
        });
        out.value = out.added || out.changed || mine.hadEvents ? result : mine.todos;
        out.converted = !!mine.hadEvents;
        return out;
    }

    function pickKeys(o, keys) {
        const out = {};
        keys.forEach(k => { if (own(o, k)) out[k] = o[k]; });
        return out;
    }

    // ── グループ(名前と色) ──
    function mergeGroups(ctx, history) {
        const { mine, theirs, pick, review, removed } = ctx;
        const out = { added: 0, same: 0, changed: 0 };
        const have = new Set(mine.groups.map(g => g.trim()));
        const inUse = new Set();
        history.forEach(it => groupsOf(it).forEach(g => inUse.add(g)));
        const value = mine.groups.slice();
        [...new Set(theirs.groups.map(g => g.trim()))].forEach(g => {
            if (have.has(g)) { out.same++; return; }
            if (own(removed.groups, g) && !inUse.has(g)) {
                const key = 'groups:' + g;
                const on = !!pick(key, false);
                review.push({ key, section: 'groups', kind: 'removed', on, theirs: g });
                if (!on) return;
            }
            value.push(g);
            have.add(g);
            out.added++;
        });
        const colors = { ...mine.colors };
        const all = new Set([...have, ...inUse]);
        Object.keys(theirs.colors).forEach(g => {
            if (own(colors, g) || !all.has(g) || !/^#[0-9a-f]{6}$/i.test(str(theirs.colors[g]))) return;
            colors[g] = theirs.colors[g];
        });
        out.value = value;
        out.colors = colors;
        return out;
    }

    // ── カレンダーの一言メモ(1日に1つ) ──
    function mergeMemos(ctx) {
        const { mine, theirs, pick, review, removed } = ctx;
        const out = { added: 0, same: 0, changed: 0 };
        const value = { ...mine.memos };
        Object.keys(theirs.memos).sort().forEach(day => {
            const f = str(theirs.memos[day]).trim();
            if (!isDateKey(day) || !f) return;
            const m = str(mine.memos[day]).trim();
            const key = 'memos:' + day;
            if (!m) {
                if (own(removed.memos, day)) {
                    const on = !!pick(key, false);
                    review.push({ key, section: 'memos', kind: 'removed', on, day, theirs: f });
                    if (!on) return;
                }
                value[day] = f.slice(0, MEMO_MAX);
                out.added++;
            } else if (m.includes(f)) {
                out.same++;
            } else if (f.includes(m)) {
                value[day] = f.slice(0, MEMO_MAX);
                out.changed++;
            } else if ((m + ' / ' + f).length <= MEMO_MAX) {
                value[day] = m + ' / ' + f;
                out.changed++;
            } else {
                const on = !!pick(key, false);
                review.push({ key, section: 'memos', kind: 'differ', on, day, mine: m, theirs: f });
                if (on) { value[day] = f.slice(0, MEMO_MAX); out.changed++; } else out.same++;
            }
        });
        out.value = out.added || out.changed ? value : mine.memos;
        return out;
    }

    // ── 暗記カード ──
    const cardCore = (c) => canon({ type: c.type || 'normal', front: str(c.front), back: str(c.back), fi: c.frontImage || null, bi: c.backImage || null, formula: c.formula || null });
    const cardImages = (c) => [c.frontImage, c.backImage].filter(v => typeof v === 'string' && v);

    function mergeCards(ctx) {
        const { mine, theirs, pick, review, removed } = ctx;
        const out = { added: 0, same: 0, changed: 0, decks: 0, images: [] };
        const decks = mine.cards.groups.map(g => (isObj(g) ? { ...g, cards: Array.isArray(g.cards) ? g.cards.slice() : [] } : g));
        const before = canon(mine.cards.groups);
        const live = decks.filter(isObj);
        theirs.cards.groups.forEach((fg, gi) => {
            if (!isObj(fg)) return;
            const fcards = (Array.isArray(fg.cards) ? fg.cards : []).filter(isObj);
            const name = str(fg.name).trim();
            let deck = live.find(g => fg.id != null && String(g.id) === String(fg.id)) || live.find(g => str(g.name).trim() === name);
            const deckKey = 'cards:' + gi;
            if (!deck) {
                if (fg.id != null && own(removed.cards, 'd:' + fg.id)) {
                    const on = !!pick(deckKey, false);
                    review.push({ key: deckKey, section: 'cards', kind: 'removed', on, theirs: { deck: name, cards: fcards.length } });
                    if (!on) return;
                }
                deck = { ...clone(fg), id: fg.id != null && fg.id !== '' ? fg.id : newId(), name, cards: [] };
                decks.push(deck);
                live.push(deck);
                out.decks++;
            } else if (isObj(fg.lastResult) && (Number(fg.lastResult.at) || 0) > (Number(deck.lastResult && deck.lastResult.at) || 0)) {
                deck.lastResult = clone(fg.lastResult);
            }
            const used = new Set();
            const byId = new Map(deck.cards.map((c, i) => [c && c.id != null ? String(c.id) : null, i]));
            const cores = deck.cards.map(c => (isObj(c) ? cardCore(c) : ''));
            const at = fcards.map(c => {
                const i = c.id != null ? byId.get(String(c.id)) : undefined;
                if (i === undefined || used.has(i)) return undefined;
                used.add(i);
                return i;
            });
            fcards.forEach((c, n) => {
                const core = cardCore(c);
                let i = at[n];
                if (i === undefined) { i = cores.findIndex((x, j) => x === core && !used.has(j)); if (i < 0) i = undefined; else used.add(i); }
                const key = deckKey + ':' + n;
                if (i === undefined) {
                    if (c.id != null && own(removed.cards, 'c:' + c.id)) {
                        const on = !!pick(key, false);
                        review.push({ key, section: 'cards', kind: 'removed', on, theirs: { deck: str(deck.name), card: c } });
                        if (!on) return;
                    }
                    const put = clone(c);
                    if (put.id == null || put.id === '') put.id = newId();
                    deck.cards.push(put);
                    out.images.push(...cardImages(put));
                    out.added++;
                } else if (cores[i] === core) {
                    out.same++;
                } else {
                    const on = !!pick(key, false);
                    review.push({ key, section: 'cards', kind: 'differ', on, mine: { deck: str(deck.name), card: deck.cards[i] }, theirs: { deck: str(fg.name), card: c } });
                    if (!on) { out.same++; return; }
                    deck.cards[i] = { ...clone(c), id: deck.cards[i].id };
                    out.images.push(...cardImages(c));
                    out.changed++;
                }
            });
        });
        out.value = canon(decks) === before ? mine.cards : { ...mine.cards, groups: decks };
        return out;
    }

    // ── 教材 ──
    const bookId = (b) => String(b.id == null ? '' : b.id).replace(/[^\w-]/g, '');
    const bookNum = (v) => Math.max(0, Math.floor(Number(v)) || 0);
    const bookCore = (b) => canon({ name: str(b.name).trim(), unit: b.unit || 'page', total: bookNum(b.total) || 1, deadline: str(b.deadline).split('T')[0] || null });

    function mergeBooks(ctx) {
        const { mine, theirs, pick, review, removed } = ctx;
        const out = { added: 0, same: 0, changed: 0 };
        const value = mine.books.slice();
        const used = new Set();
        const files = theirs.books.map((b, n) => ({ b, key: 'books:' + n })).filter(f => isObj(f.b) && str(f.b.name).trim());
        files.forEach(f => {
            const id = bookId(f.b);
            const i = id ? mine.books.findIndex((m, j) => isObj(m) && !used.has(j) && bookId(m) === id) : -1;
            if (i >= 0) { used.add(i); f.at = i; }
        });
        files.forEach(f => {
            if (f.at !== undefined) return;
            const i = mine.books.findIndex((m, j) => isObj(m) && !used.has(j) && str(m.name).trim() === str(f.b.name).trim()
                && (m.unit || 'page') === (f.b.unit || 'page') && bookNum(m.total) === bookNum(f.b.total));
            if (i >= 0) { used.add(i); f.at = i; }
        });
        files.forEach(f => {
            if (f.at === undefined) {
                const id = bookId(f.b);
                if (id && own(removed.books, id)) {
                    const on = !!pick(f.key, false);
                    review.push({ key: f.key, section: 'books', kind: 'removed', on, theirs: f.b });
                    if (!on) return;
                }
                value.push({ ...clone(f.b), id: id || newId() });
                out.added++;
                return;
            }
            const m = mine.books[f.at];
            let next = { ...m };
            if (bookCore(m) !== bookCore(f.b)) {
                const on = !!pick(f.key, false);
                review.push({ key: f.key, section: 'books', kind: 'differ', on, mine: m, theirs: f.b });
                if (on) ['name', 'unit', 'total', 'deadline'].forEach(k => { if (own(f.b, k)) next[k] = f.b[k]; });
            }
            // 「どこまで進んだか」は、進んでいるほう。その日に進んだ量も、多いほう(足すと二重になる)
            const total = bookNum(next.total) || 1;
            const done = Math.min(total, Math.max(bookNum(m.done), bookNum(f.b.done)));
            if (done !== bookNum(next.done)) next.done = done;
            const log = { ...(isObj(m.log) ? m.log : {}) };
            Object.keys(isObj(f.b.log) ? f.b.log : {}).forEach(d => {
                const n = Number(f.b.log[d]);
                if (isDateKey(d) && Number.isFinite(n) && (!own(log, d) || n > Number(log[d]))) log[d] = n;
            });
            if (canon(log) !== canon(isObj(m.log) ? m.log : {})) next.log = log;
            if (done >= total && !next.finishedAt) next.finishedAt = f.b.finishedAt || new Date(ctx.now).toISOString();
            if (done < total && next.finishedAt) next.finishedAt = null;
            if (canon(next) === canon(m)) { out.same++; return; }
            value[f.at] = next;
            out.changed++;
        });
        out.value = out.added || out.changed ? value : mine.books;
        return out;
    }

    // ── 目標と受験日(こちらで決めていないものだけ) ──
    function mergeGoals(ctx) {
        const { mine, theirs } = ctx;
        const out = { added: 0, same: 0, changed: 0 };
        const value = { ...mine.goals };
        const fill = (lead, keys) => {
            if (!own(theirs.goals, lead)) return;
            if (own(mine.goals, lead)) { out.same++; return; }
            keys.forEach(k => { if (own(theirs.goals, k) && !own(mine.goals, k)) value[k] = theirs.goals[k]; });
            out.added++;
        };
        fill('goal_minutes', ['goal_minutes', 'goal_enabled']);
        fill('exam_date', ['exam_date', 'exam_name', 'exam_enabled']);
        // 週･月の目標の文は期間つき。新しい期間のものがあれば、そちら
        ['goal_board_week', 'goal_board_month'].forEach(k => {
            const f = parse(theirs.goals[k], null), m = parse(mine.goals[k], null);
            if (!isObj(f) || !str(f.text)) return;
            if (isObj(m) && str(m.text) && !(str(f.key) > str(m.key))) { out.same++; return; }
            value[k] = theirs.goals[k];
            out.added++;
        });
        out.value = out.added ? value : mine.goals;
        return out;
    }

    // ── 音楽(YouTube だけ。アプリの mergeImportedMusic と同じ決まり) ──
    function mergeMusic(ctx) {
        const { mine, theirs } = ctx;
        const out = { added: 0, same: 0, changed: 0 };
        const value = mine.music.map(p => (isObj(p) ? { ...p, tracks: Array.isArray(p.tracks) ? p.tracks.slice() : [] } : p));
        theirs.music.forEach(p => {
            if (!isObj(p) || !Array.isArray(p.tracks)) return;
            const tracks = p.tracks.filter(t => t && typeof t.youtubeId === 'string' && t.youtubeId);
            if (!tracks.length) return;
            const lists = value.filter(isObj);
            let to = (p.id && lists.find(x => x.id === p.id)) || (p.name && lists.find(x => x.name === p.name));
            if (!to) {
                to = { id: p.id || 'pl_' + newId(), name: str(p.name) || ctx.opts.playlistName || 'Playlist', tracks: [] };
                value.push(to);
            }
            const have = new Set(to.tracks.filter(t => t && t.youtubeId).map(t => t.youtubeId));
            tracks.forEach(t => {
                if (have.has(t.youtubeId)) { out.same++; return; }
                have.add(t.youtubeId);
                const put = { title: String(t.title || 'YouTube: ' + t.youtubeId), youtubeId: t.youtubeId };
                to.tracks.push(ctx.opts.trackIds ? { id: Date.now() + Math.random(), ...put } : put);
                out.added++;
            });
        });
        out.value = out.added ? value : mine.music;
        return out;
    }

    // ══ 足し合わせ ══
    // mine / theirs: readContent・readExport の返すもの。どちらも書きかえない
    // opts.include[section] === false の項目は、何も足さない
    // opts.choices[key]: review の項目を入れるか(true / false)。なければ、はじめの値
    // opts.removed: trackRemoved が残したもの / opts.running: 計測中のセッション { start, end, duration, pauses }
    function merge(mine, theirs, opts) {
        opts = opts || {};
        const rm = isObj(opts.removed) ? opts.removed : {};
        const removed = {};
        ['history', 'todos', 'groups', 'memos', 'cards', 'books'].forEach(k => { removed[k] = isObj(rm[k]) ? rm[k] : {}; });
        const choices = opts.choices || {};
        const include = opts.include || {};
        const ctx = {
            mine, theirs, opts, removed, unreadable: 0, now: opts.now || Date.now(), review: [],
            pick: (key, def) => (own(choices, key) ? choices[key] : def)
        };
        const run = { history: mergeHistory, todos: mergeTodos, memos: mergeMemos, cards: mergeCards, books: mergeBooks, goals: mergeGoals, music: mergeMusic };
        const report = {}, content = { ...mine };
        SECTIONS.forEach(name => {
            if (name === 'groups') return;
            const r = run[name](ctx);
            report[name] = r;
            if (include[name] !== false) content[name] = r.value;
        });
        const g = mergeGroups(ctx, content.history);
        report.groups = g;
        if (include.groups !== false) {
            content.groups = g.value;
            content.colors = g.colors;
        }
        const off = (it) => include[it.section] === false;
        const total = (list) => list.reduce((t, it) => t + (Number(it && it.duration) || 0), 0);
        return {
            content, report, unreadable: ctx.unreadable,
            review: ctx.review.filter(it => !off(it)),
            images: include.cards === false ? [] : [...new Set(report.cards.images)],
            totalBefore: total(mine.history), totalAfter: total(content.history)
        };
    }

    // 変わったものだけを { 保存するキー: 文字列 } で返す(null は消す)。音楽は呼ぶ側で入れ物に戻す
    function changedKeys(before, after) {
        const out = {};
        const put = (key, a, b) => { if (canon(a) !== canon(b)) out[key] = JSON.stringify(b); };
        put('studyHistory', before.history, after.history);
        if (before.hadEvents) { out.todos = JSON.stringify(after.todos); out.calendar_events = null; } else put('todos', before.todos, after.todos);
        put('custom_groups', before.groups, after.groups);
        put('group_colors', before.colors, after.colors);
        put('calendar_memos', before.memos, after.memos);
        put('flashcards', before.cards, after.cards);
        put('books', before.books, after.books);
        Object.keys(after.goals).forEach(k => { if (before.goals[k] !== after.goals[k]) out[k] = after.goals[k]; });
        return out;
    }

    // エクスポートした JSON に、直した中身を書き戻す。変わっていない所と、知らない項目には触らない
    function writeExport(data, before, after) {
        const out = { ...data };
        const keys = changedKeys(before, after);
        Object.keys(keys).forEach(k => {
            if (k === 'studyHistory') { out.studyHistory = after.history; return; }
            if (k === 'todos') { out.todos = after.todos; return; }
            const settings = isObj(out.settings) ? { ...out.settings } : {};
            if (keys[k] === null) { delete settings[k]; if (own(out, k)) delete out[k]; } else settings[k] = keys[k];
            out.settings = settings;
        });
        if (canon(before.music) !== canon(after.music)) out.music = { ...(isObj(data.music) ? data.music : {}), playlists: after.music };
        return out;
    }

    // ══ 消したものの目じるし ══
    // 保存する直前に前と後を比べて、なくなったものの目じるしだけを残す(中身は残さない)。
    // 古いバックアップを足したときに、消したものがだまって戻ってこないようにするため。変わらなければ null を返す
    const LISTERS = {
        studyHistory: ['history', v => (Array.isArray(v) ? v : []).map(r => Date.parse(r && r.start)).filter(Number.isFinite).map(n => n.toString(36))],
        todos: ['todos', v => (Array.isArray(v) ? v : []).filter(t => t && t.id != null).map(t => String(t.id))],
        books: ['books', v => (Array.isArray(v) ? v : []).filter(isObj).map(bookId).filter(Boolean)],
        custom_groups: ['groups', v => (Array.isArray(v) ? v : []).filter(g => typeof g === 'string').map(g => g.trim())],
        calendar_memos: ['memos', v => (isObj(v) ? Object.keys(v).filter(k => str(v[k]).trim()) : [])],
        flashcards: ['cards', v => (isObj(v) && Array.isArray(v.groups) ? v.groups : []).filter(isObj)
            .flatMap(g => ['d:' + g.id].concat((Array.isArray(g.cards) ? g.cards : []).filter(c => c && c.id != null).map(c => 'c:' + c.id)))]
    };

    function trackRemoved(removed, key, oldValue, newValue, now) {
        const def = LISTERS[key];
        if (!def || oldValue === newValue || !oldValue) return null;
        const [name, list] = def;
        const before = list(parse(oldValue, null)), after = new Set(list(parse(newValue, null)));
        const map = { ...(isObj(removed) && isObj(removed[name]) ? removed[name] : {}) };
        let changed = false;
        const gone = [...new Set(before)].filter(k => !after.has(k));
        // 全部消したときは残さない(あとでバックアップから戻せなくならないように)
        if (gone.length && !(after.size === 0 && before.length >= 5)) {
            const at = Math.floor((now || Date.now()) / 1000);
            gone.forEach(k => { delete map[k]; map[k] = at; });
            changed = true;
        }
        Object.keys(map).forEach(k => { if (after.has(k)) { delete map[k]; changed = true; } });
        if (!changed) return null;
        const keys = Object.keys(map);
        if (keys.length > REMOVED_KEEP) keys.sort((a, b) => map[a] - map[b]).slice(0, keys.length - REMOVED_KEEP).forEach(k => delete map[k]);
        return { ...(isObj(removed) ? removed : {}), [name]: map };
    }

    return { SECTIONS, CONTENT_SETTING_KEYS, readContent, readExport, isEmpty, merge, changedKeys, writeExport, trackRemoved, readRecord, groupsOf, newId, canon };
});
