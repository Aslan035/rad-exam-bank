(function () {
  const items = window.EXAM_ITEMS || [];
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  const PAGE = 80;
  const SUBJECT_ORDER = ['基礎醫學', '醫學物理學與輻射安全', '放射線器材學', '放射線診斷原理與技術學', '放射線治療原理與技術學', '核子醫學診療原理與技術學'];
  const subjRank = (s) => { const n = SUBJECT_ORDER.findIndex((o) => s.startsWith(o)); return n < 0 ? 99 : n; };
  const MISSING = [];
  const MARKS = [{ k: 'u', icon: '▲', name: '不確定' }, { k: 'r', icon: '●', name: '需重算' }, { k: 'n', icon: '■', name: '完全不會' }];
  const FONT_SIZES = [15, 17, 19, 22, 25];

  // ---------- 存在這台裝置瀏覽器的資料 ----------
  // rt-bank-answers-v1：{ v:1, q: { <題目 id>: { n:作答次數, w:答錯次數, last:最近選的選項（沒寫是 ""）, ok:最近是否答對, b:在錯題本, s:連續答對次數, t:時間毫秒 } } }
  // rt-bank-pending-v1：還沒交卷的選擇 { <題目 id>: "A" }
  // rt-bank-marks-v1：三色標記 { <題目 id>: { u:1 不確定, r:1 需重算, n:1 完全不會 } }
  // rt-bank-mode-v1："practice" 或 "read"；rt-bank-view-v1：上次開的卷 { y, e, s, qi }；rt-bank-font-v1：字級 0–4
  const TKEY = 'rt-bank-timer-v1'; // 測驗時間：{ <這組的名稱>: { ms:已累計毫秒, start:開始計時的時間或 null, done:交卷了 } }
  const KEY = 'rt-bank-answers-v1', PKEY = 'rt-bank-pending-v1', MKEY = 'rt-bank-mode-v1', VKEY = 'rt-bank-view-v1', XKEY = 'rt-bank-marks-v1', FKEY = 'rt-bank-font-v1';
  let canSave = true;
  const load = (k, d) => { try { const raw = localStorage.getItem(k); return raw ? JSON.parse(raw) : d; } catch (e) { canSave = false; return d; } };
  const store = (k, v) => {
    if (!canSave) return;
    try { localStorage.setItem(k, JSON.stringify(v)); }
    catch (e) { canSave = false; toast('這個瀏覽器不能存作答紀錄，關掉頁面後會消失'); }
  };
  let rec = load(KEY, { v: 1, q: {} }); if (!rec || typeof rec.q !== 'object') rec = { v: 1, q: {} };
  // 舊紀錄沒有 b/s：答錯過就留在錯題本，最近答對算連續 1 次
  for (const r of Object.values(rec.q)) {
    if (typeof r.b !== 'boolean') { r.b = !r.ok || r.w > 0; r.s = r.ok ? 1 : 0; }
    if (r.b && r.s >= 2) r.b = false;
  }
  let pending = load(PKEY, {}); if (!pending || typeof pending !== 'object') pending = {};
  for (const id of Object.keys(pending)) if (!byId[id] || !/^[A-D]$/.test(pending[id])) delete pending[id];
  let marks = load(XKEY, {}); if (!marks || typeof marks !== 'object') marks = {};
  for (const id of Object.keys(marks)) if (!byId[id] || typeof marks[id] !== 'object') delete marks[id];
  let mode = load(MKEY, 'practice') === 'read' ? 'read' : 'practice';
  let fontIdx = Number(load(FKEY, 1)); if (!(fontIdx >= 0 && fontIdx < FONT_SIZES.length)) fontIdx = 1;
  let graded = {}; // 這次交卷的結果（只在畫面上）：{ id: { k, ok, out } }
  let page = 0, qi = 0, opened = false; // opened：按了「開始」才進題目；選年度、次別、科目只篩選卷清單 // qi：作答模式一次一題時，目前是這組的第幾題
  let timers = load(TKEY, {}); if (!timers || typeof timers !== 'object') timers = {};
  // rt-bank-sessions-v1：每次交卷一筆 { t:交卷時間, title, n:題數, ok:答對, blank:沒寫算錯, ms:用時, by: { <科目>: { n, ok, ms } } }，最多留 500 筆
  const SKEY = 'rt-bank-sessions-v1';
  let sessions = load(SKEY, []); if (!Array.isArray(sessions)) sessions = [];
  const saveSessions = () => store(SKEY, sessions.slice(-500));
  let statsOpen = false; // 總整理頁
  // ---------- 考點分類與歷年同類題（topics.js）----------
  const TOP = window.EXAM_TOPICS || { names: {}, labels: {}, clusters: [] };
  const simOf = {}; // 題目 id → 同一個觀念的其他題 id
  for (const cl of TOP.clusters) for (const id of cl) simOf[id] = cl.filter((x) => x !== id && byId[x]);
  const topicName = (c) => TOP.names[c] || '';
  let trendOpen = false, trendSubj = 0, topicF = ''; // 考點趨勢頁、目前看哪一科、從趨勢頁點進來的考點
  const saveRec = () => store(KEY, rec), savePending = () => store(PKEY, pending), saveMarks = () => store(XKEY, marks);

  // 官方答案可能是 "A"、"B/D"、"A/D/AD"、"一律給分"
  const isFree = (i) => i.answer === '一律給分';
  function accepted(i) {
    if (isFree(i)) return new Set(['A', 'B', 'C', 'D']);
    return new Set(String(i.answer).replace(/[^A-D]/g, '').split(''));
  }
  const short = (s) => String(s).replace(/（.*）/, '');
  const examName = (y, e) => `${y} 年第${Number(e) === 1 ? '一' : '二'}次`;

  function fillSelect(el, values, fmt) {
    el.innerHTML = '<option value="">全部</option>' + values.map((v) => `<option value="${esc(v)}">${esc(fmt ? fmt(v) : v)}</option>`).join('');
  }
  const uniq = (arr) => [...new Set(arr)];
  const subjects = uniq(items.map((i) => i.subject)).sort((a, b) => subjRank(a) - subjRank(b));
  fillSelect($('f-year'), uniq(items.map((i) => i.year)).sort((a, b) => b - a), (v) => v + ' 年');
  fillSelect($('f-exam'), uniq(items.map((i) => i.exam)).sort(), (v) => (v === 1 ? '第一次' : '第二次'));
  fillSelect($('f-subject'), subjects, short);
  // 搜尋：題目＋四個選項；全形半形、大小寫視為相同
  const norm = (x) => String(x).normalize('NFKC').toLowerCase();
  const hay = items.map((i) => norm(i.question + ' ' + Object.values(i.options).join(' ')));
  const reEsc = (c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 把搜尋字串拆成詞（空白分開），每個詞都要出現；回傳 0 = 不符合、2 = 每個詞都完整出現、1 = 有詞只是字依序出現（中間最多夾 3 個字）
  let searchCache = { q: null, tokens: [], loose: [] };
  function prepSearch(q) {
    if (searchCache.q === q) return searchCache;
    const tokens = norm(q).split(/\s+/).filter(Boolean);
    const loose = tokens.map((t) => [...t].length >= 2 ? new RegExp([...t].map(reEsc).join('[^]{0,3}')) : null);
    return (searchCache = { q, tokens, loose });
  }
  function searchScore(n, q) {
    const { tokens, loose } = prepSearch(q);
    let exact = true;
    for (let k = 0; k < tokens.length; k++) {
      if (hay[n].includes(tokens[k])) continue;
      if (loose[k] && loose[k].test(hay[n])) { exact = false; continue; }
      return 0;
    }
    return exact ? 2 : 1;
  }

  function toast(msg) {
    const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
    document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
  }

  // ---------- 字級 ----------
  function applyFont() {
    document.documentElement.style.setProperty('--fs', FONT_SIZES[fontIdx] + 'px');
    document.querySelectorAll('.fontctl button').forEach((b) => {
      b.disabled = (b.dataset.fs === '-1' && fontIdx === 0) || (b.dataset.fs === '1' && fontIdx === FONT_SIZES.length - 1);
    });
  }
  document.querySelectorAll('.fontctl button').forEach((b) => {
    b.onclick = () => {
      fontIdx = Math.max(0, Math.min(FONT_SIZES.length - 1, fontIdx + Number(b.dataset.fs)));
      store(FKEY, fontIdx); applyFont(); toast(`字級 ${FONT_SIZES[fontIdx]} px`);
    };
  });
  applyFont();

  // ---------- 彈出視窗：焦點移進去、Tab 不跑出去、Esc 關閉、關閉後焦點回原處 ----------
  let dlg = null;
  function openDlg(el, focusEl, onEsc) {
    if (dlg) closeDlg();
    dlg = { el, back: document.activeElement, onEsc };
    el.hidden = false;
    (focusEl || el.querySelector('button, textarea, [tabindex]')).focus();
  }
  function closeDlg() {
    if (!dlg) return;
    const { el, back } = dlg; dlg = null; el.hidden = true;
    if (back && back !== document.body && document.body.contains(back) && !back.closest('[hidden]')) back.focus();
    else if (!$('runbar').hidden) ($('rb-submit').hidden ? $('rb-back') : $('rb-submit')).focus();
  }
  const dropDlg = () => { if (dlg) { dlg.el.hidden = true; dlg = null; } }; // 關掉但不還焦點（接著要跳到題目）
  document.addEventListener('keydown', (ev) => {
    if (!dlg) {
      // 作答模式一次一題：左右方向鍵切換題目（在輸入框或選單裡不作用）
      if (mode === 'practice' && cur && !$('qnav').hidden && !(ev.target.closest && ev.target.closest('input, select, textarea'))) {
        if (ev.key === 'ArrowLeft') { ev.preventDefault(); go(qi - 1); }
        if (ev.key === 'ArrowRight') { ev.preventDefault(); go(qi + 1); }
      }
      return;
    }
    if (ev.key === 'Escape') { ev.preventDefault(); (dlg.onEsc || closeDlg)(); return; }
    if (ev.key !== 'Tab') return;
    const f = [...dlg.el.querySelectorAll('button, textarea, select, input, [tabindex]')].filter((x) => !x.hidden && !x.disabled && x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  });
  function showModal(msg, blob) {
    $('modal-msg').textContent = msg;
    $('modal-img').src = URL.createObjectURL(blob);
    openDlg($('modal'), $('modal-close'));
  }
  $('modal-close').onclick = closeDlg;

  // ---------- 目前要顯示哪些題目 ----------
  function filters() {
    const t = $('f-text').value.trim();
    return { y: $('f-year').value, e: $('f-exam').value, s: $('f-subject').value, st: $('f-state').value, mk: $('f-mark').value, d: $('f-doubt').checked, t: t.length >= 2 ? t : '' };
  }
  function matchState(i, st) {
    const r = rec.q[i.id];
    if (!st) return true;
    if (st === 'new') return !r;
    if (!r) return false;
    if (st === 'book') return r.b;
    if (st === 'ever') return r.w > 0;
    if (st === 'twice') return r.w >= 2;
    if (st === 'ok') return r.ok;
    return true;
  }
  function matchMark(i, mk) {
    if (!mk) return true;
    const m = marks[i.id];
    if (!m) return false;
    return mk === 'any' ? !!(m.u || m.r || m.n) : !!m[mk];
  }
  // 有搜尋字時找全部卷（不看年度、次別、科目）；先找完整出現的題，一題都沒有才改找字依序出現的
  function idsFor(f, counts) {
    const exact = [], near = [];
    items.forEach((i, n) => {
      if (!f.t && ((f.y && String(i.year) !== f.y) || (f.e && String(i.exam) !== f.e) || (f.s && i.subject !== f.s))) return;
      if (!matchState(i, f.st) || !matchMark(i, f.mk) || (f.d && i.status !== '待確認')) return;
      if (topicF && !String(TOP.labels[i.id] || '').startsWith(topicF)) return;
      const sc = f.t ? searchScore(n, f.t) : 2;
      if (sc === 2) exact.push(i.id); else if (sc === 1) near.push(i.id);
    });
    if (f.t && exact.length) near.length = 0; // 有完整相符的題就只列那些；完全找不到才改用「字依序出現」
    if (counts) { counts.exact = exact.length; counts.near = near.length; }
    return exact.concat(near);
  }
  function currentSet() {
    const f = filters();
    const isPaper = f.y && f.e && f.s;
    const extra = f.st || f.mk || f.d || f.t || topicF;
    if (!opened || (!isPaper && !extra)) return null; // 還沒按「開始」：顯示選卷
    const ids = idsFor(f);
    let title;
    if (isPaper && !extra) title = `${examName(f.y, f.e)}・${short(f.s)}`;
    else {
      const parts = [];
      if (topicF) parts.push(`考點：${topicName(topicF) || topicF}（105–115 年）`);
      if (f.t) parts.push('全部卷');
      else { if (f.y) parts.push(f.y + ' 年'); if (f.e) parts.push(Number(f.e) === 1 ? '第一次' : '第二次'); if (f.s) parts.push(short(f.s)); }
      if (f.st) parts.push($('f-state').selectedOptions[0].textContent);
      if (f.mk) parts.push($('f-mark').selectedOptions[0].textContent);
      if (f.d) parts.push('待確認'); if (f.t) parts.push(`搜尋「${f.t}」`);
      title = parts.join('・');
    }
    const pages = Math.max(1, Math.ceil(ids.length / PAGE));
    if (page >= pages) page = pages - 1;
    const pageIds = ids.slice(page * PAGE, page * PAGE + PAGE);
    if (pages > 1) title += `（第 ${page * PAGE + 1}–${page * PAGE + pageIds.length} 題）`;
    if (qi >= pageIds.length) qi = Math.max(0, pageIds.length - 1);
    return { title, ids, pageIds, pages };
  }

  // ---------- 題卡 ----------
  function histBadge(i) {
    const r = rec.q[i.id];
    if (!r) return '';
    if (r.b) return `<span class="badge hist bad">✗ 錯題本・錯 ${r.w} 次${r.s === 1 ? '・再對 1 次就移出' : ''}</span>`;
    return `<span class="badge hist ok">✓ 上次答對${r.w ? `・曾錯 ${r.w} 次` : ''}</span>`;
  }
  function verdictHtml(item, g) {
    const right = esc([...accepted(item)].join(' 或 '));
    const r = rec.q[item.id] || {};
    if (isFree(item)) return `<b class="v-ok">✓ 考選部更正為一律給分</b>，${g.k ? `你選 ${g.k}` : '沒有作答也給分'}。`;
    if (g.ok) {
      let tail = '';
      if (g.out) tail = '連續答對 2 次，已移出錯題本。';
      else if (r.b) tail = '這題還在錯題本，再答對 1 次就移出。';
      return `<b class="v-ok">✓ 答對了</b>，你選 ${g.k}${accepted(item).size > 1 ? `（官方答案 ${esc(item.answer)} 都給分）` : ''}。${tail}`;
    }
    if (!g.k) return `<b class="v-bad">✗ 沒有作答，算答錯</b>。正確答案是 ${right}，已收進錯題本。`;
    return `<b class="v-bad">✗ 答錯了</b>，你選 ${g.k}，正確答案是 ${right}。已收進錯題本。`;
  }
  // 錯誤回報：開 Google 表單，「題目」欄（entry.1983275513）自動帶入卷別、題號和題目編號
  const REPORT_FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSdODTvoobPNo3YCxY7n72UaDeTl6F-aRxTlFr_VZFM0Pb0ozA/viewform?usp=pp_url&entry.1983275513=';
  const reportUrl = (i) => REPORT_FORM + encodeURIComponent(`${examName(i.year, i.exam)}・${short(i.subject)}・第 ${i.no} 題（${i.id}）`);
  function markButtons(i) {
    const m = marks[i.id] || {};
    return `<div class="marks" role="group" aria-label="標記這題">${MARKS.map((x) =>
      `<button type="button" class="mkbtn ${x.k}" data-act="mark" data-m="${x.k}" aria-pressed="${!!m[x.k]}"><b class="mk ${x.k}" aria-hidden="true">${x.icon}</b>${x.name}</button>`).join('')}
      <a class="report" href="${esc(reportUrl(i))}" target="_blank" rel="noopener" aria-label="回報第 ${i.no} 題的錯誤（另開 Google 表單）">⚑ 回報錯誤</a></div>`;
  }
  function simLabel(x) { return `${examName(x.year, x.exam)}・${short(x.subject)}・第 ${x.no} 題`; }
  function topicHtml(i) {
    const c = TOP.labels[i.id]; if (!c) return '';
    const sims = (simOf[i.id] || []).map((id) => byId[id]).sort((a, b) => b.year - a.year || b.exam - a.exam);
    const list = sims.length
      ? `<ul class="simlist">${sims.map((x) => `<li><button type="button" class="simbtn" data-act="sim" data-sim="${esc(x.id)}">${esc(simLabel(x))}</button></li>`).join('')}</ul>`
      : `<p class="sim-none">105–115 年沒有考同一個觀念的題。</p>`;
    return `<div class="topicbox"><div class="topic-line"><b>考點</b><span>${esc(topicName(c))}</span></div>
      <div class="sim-head"><b>歷年同類題</b>${sims.length ? `<span>${sims.length} 題，點了可以直接看題目和解析</span>` : ''}</div>${list}</div>`;
  }
  // 解析用的示意圖：和題目附圖（figure）分開，只放在解析裡，免得作答時先看到答案
  // 擺位模擬器（simulator/）：只連過去，按了才載入那一頁的檔案
  const SIM3D = { '108-2-0603-01': 'scaphoid', '108-1-0603-06': 'scaphoid', '107-2-0603-06': 'scaphoid', '105-1-0603-06': 'elbow-lateral', '108-2-0603-03': 'shoulder-ext', '107-1-0603-01': 'shoulder-ext', '115-2-0603-01': 'scapular-y', '113-2-0603-06': 'scapular-y', '111-1-0603-02': 'scapular-y', '109-2-0603-12': 'scapular-y', '106-2-0603-05': 'scapular-y', '110-2-0603-03': 'grashey', '112-2-0603-08': 'garth', '109-1-0603-01': 'ankle-mortise', '107-1-0603-05': 'foot-lateral-wb', '110-1-0603-05': 'knee-tunnel', '106-2-0603-01': 'knee-tunnel', '108-1-0603-01': 'patella-skyline', '113-1-0603-04': 'patella-skyline', '114-1-0603-05': 'patella-hughston', '113-2-0603-11': 'patella-inferosuperior', '105-1-0603-01': 'pelvis-ap', '105-2-0603-01': 'pelvis-ap', '107-2-0603-05': 'pelvis-ap', '105-1-0603-10': 'pelvis-inlet', '105-2-0603-02': 'pelvis-outlet', '108-2-0603-02': 'judet-obturator', '106-1-0603-01': 'frog-leg', '105-2-0603-22': 'danelius-miller', '110-1-0603-06': 'sacroiliac-pa', '114-1-0603-06': 'teufel' };
  const sim3d = (i) => (SIM3D[i.id] ? `<a class="sim3d" href="simulator/#${SIM3D[i.id]}" target="_blank" rel="noopener">打開擺位模擬器，轉著看這個擺位</a>` : '');
  const expFig = (i) => (i.exp_figure ? `<a class="exp-fig" href="${esc(i.exp_figure.src)}" target="_blank" rel="noopener"><img class="fig" loading="lazy" src="${esc(i.exp_figure.src)}" alt="${esc(i.exp_figure.alt)}"><span>點圖看原尺寸</span></a>` : '') + sim3d(i);
  function simCard(i) {
    const acc = accepted(i);
    const opts = ['A', 'B', 'C', 'D'].map((k) => `<li><span class="opt${acc.has(k) ? ' correct' : ''}"><span class="mark" aria-hidden="true"></span>${k}. ${esc(i.options[k])}</span></li>`).join('');
    const steps = i.explanation.filter((s) => s.label !== '答案').map((s) => `<div class="step"><b>${esc(s.label)}</b><div>${esc(s.text)}</div></div>`).join('');
    return `<div class="qtext">${esc(i.question)}</div>
      ${i.figure ? `<img class="fig" loading="lazy" src="${esc(i.figure)}" alt="第 ${i.no} 題附圖">` : ''}
      <ol class="opts simopts">${opts}</ol>
      <div class="exp"><div class="ans">官方答案：${esc(i.answer)}${i.answer_note ? `<span class="ans-note">（${esc(i.answer_note)}）</span>` : ''}</div>${steps}${expFig(i)}
      ${i.doubt ? `<div class="doubt-box">待確認：${esc(i.doubt)}</div>` : ''}</div>`;
  }
  function openSim(id) {
    const i = byId[id]; if (!i) return;
    $('sim-title').textContent = simLabel(i);
    $('sim-body').innerHTML = simCard(i);
    $('sim-body').scrollTop = 0;
    if (dlg && dlg.el === $('dlg-sim')) { $('sim-close').focus(); return; } // 已經開著：換內容就好
    openDlg($('dlg-sim'), $('sim-close'));
  }
  function card(i, pos) {
    const g = graded[i.id];
    const reveal = mode === 'read' || !!g; // 作答模式交卷前：不產生答案、解析和存圖按鈕
    const acc = accepted(i), p = pending[i.id];
    const live = mode === 'practice' && !g;
    const opts = ['A', 'B', 'C', 'D'].map((k) => {
      const c = ['opt'];
      if (reveal && acc.has(k)) c.push('correct');
      if (g && acc.has(k)) c.push('reveal');
      if (g && g.k === k) c.push(g.ok ? 'chosen-ok' : 'chosen-bad');
      if (live && p === k) c.push('picked');
      return `<li><button type="button" class="${c.join(' ')}" data-act="pick" data-k="${k}"${live ? ` aria-pressed="${p === k}"` : ' disabled'}><span class="mark" aria-hidden="true"></span>${k}. ${esc(i.options[k])}</button></li>`;
    }).join('');
    let exp = '', actions = '';
    if (reveal) {
      const steps = i.explanation.filter((s) => s.label !== '答案').map((s) => `<div class="step"><b>${esc(s.label)}</b><div>${esc(s.text)}</div></div>`).join('');
      exp = `<div class="exp"><div class="ans">官方答案：${esc(i.answer)}${i.answer_note ? `<span class="ans-note">（${esc(i.answer_note)}）</span>` : ''}</div>${steps}${expFig(i)}
        ${i.doubt ? `<div class="doubt-box">待確認：${esc(i.doubt)}</div>` : ''}${topicHtml(i)}</div>`;
      actions = `<div class="actions">
        <button class="primary" data-act="toggle" aria-expanded="${!!g}">${g ? '收起解析' : '看答案與解析'}</button>
        <button data-act="copy">複製整題解析（圖片）</button>
        <button data-act="save">儲存</button></div>`;
    }
    return `<article class="card${g ? ' graded show' : ''}" id="q-${esc(i.id)}" data-id="${esc(i.id)}" data-pos="${pos}">
      <div class="qhead"><span tabindex="-1" class="qlabel">${pos + 1}. ${examName(i.year, i.exam)}・${esc(short(i.subject))}・第 ${i.no} 題</span>
      <span class="badges"><span class="hist-slot">${histBadge(i)}</span>${i.status === '待確認' ? '<span class="badge doubt">待確認</span>' : ''}</span></div>
      ${markButtons(i)}
      <div class="qtext">${esc(i.question)}</div>
      ${i.figure ? `<img class="fig" loading="lazy" src="${esc(i.figure)}" alt="第 ${i.no} 題附圖">` : ''}
      <ol class="opts">${opts}</ol>
      <div class="verdict" role="status">${g ? verdictHtml(i, g) : ''}</div>
      ${exp}${actions}</article>`;
  }

  // ---------- 選卷畫面 ----------
  function paperList() {
    const f = filters();
    const papers = [];
    const seen = new Set();
    for (const i of items) {
      const k = `${i.year}|${i.exam}|${i.subject}`;
      if (seen.has(k)) continue; seen.add(k);
      if ((f.y && String(i.year) !== f.y) || (f.e && String(i.exam) !== f.e) || (f.s && i.subject !== f.s)) continue;
      papers.push({ y: i.year, e: i.exam, s: i.subject });
    }
    for (const m of MISSING) if ((!f.y || String(m.year) === f.y) && (!f.e || String(m.exam) === f.e) && (!f.s || m.subject === f.s)) papers.push({ y: m.year, e: m.exam, s: m.subject, missing: true });
    papers.sort((a, b) => b.y - a.y || b.e - a.e || subjRank(a.s) - subjRank(b.s));
    const prog = {};
    for (const i of items) {
      const k = `${i.year}|${i.exam}|${i.subject}`;
      const p = prog[k] || (prog[k] = { pend: 0, book: 0, done: 0 });
      if (pending[i.id]) p.pend++;
      const r = rec.q[i.id]; if (r) { p.done++; if (r.b) p.book++; }
    }
    let html = '<p class="pick-hint">用上面的年度、次別、科目篩選卷，按卷上的「開始」才會進題目。也可以用「作答」「標記」「只看待確認」或搜尋挑題，再按下面的「開始這組」。</p>';
    if (f.st || f.mk || f.d || f.t) {
      const cnt = {};
      const n = idsFor(f, cnt).length;
      const desc = [f.t && '全部卷', f.st && $('f-state').selectedOptions[0].textContent, f.mk && $('f-mark').selectedOptions[0].textContent, f.d && '待確認', f.t && `搜尋「${f.t}」`].filter(Boolean).join('・');
      const how = f.t && cnt.near ? '（沒有完全相同的字，列出字依序出現的題目）' : '';
      html += `<div class="setstart"><span>${esc(desc)}：符合 ${n} 題${how}${n > PAGE ? `，每組 ${PAGE} 題` : ''}</span>`
        + (n ? '<button type="button" class="primary" data-open-set="1">開始這組</button>' : '') + '</div>';
    }
    html += '<div class="papers">';
    let lastGroup = '';
    for (const p of papers) {
      const group = examName(p.y, p.e);
      if (group !== lastGroup) { html += `${lastGroup ? '</div>' : ''}<h2 class="pgroup">${esc(group)}</h2><div class="pgrid">`; lastGroup = group; }
      if (p.missing) { html += `<div class="paper missing"><b>${esc(short(p.s))}</b><span>這份卷尚未收錄</span></div>`; continue; }
      const g = prog[`${p.y}|${p.e}|${p.s}`] || {};
      const info = [g.pend ? `作答中 ${g.pend} 題` : '', g.done ? `做過 ${g.done} 題` : '', g.book ? `錯題本 ${g.book}` : ''].filter(Boolean).join('・') || '還沒做過';
      html += `<button type="button" class="paper" data-y="${p.y}" data-e="${p.e}" data-s="${esc(p.s)}"><b>${esc(short(p.s))}</b><span>${esc(info)}</span><span class="go" aria-hidden="true">開始 →</span></button>`;
    }
    html += (lastGroup ? '</div>' : '') + '</div>';
    return html;
  }

  // ---------- 測驗時間：作答模式按「開始」起算，離開這份卷或切到別的頁面時暫停，回來接著算，交卷停止 ----------
  const fmtTime = (ms) => {
    const t = Math.floor(ms / 1000), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    const two = (n) => String(n).padStart(2, '0');
    return h ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
  };
  const elapsed = (t) => (t ? t.ms + (t.start ? Date.now() - t.start : 0) : 0);
  function pauseTimers() {
    let changed = false;
    for (const t of Object.values(timers)) if (t.start) { t.ms += Date.now() - t.start; t.start = null; changed = true; }
    if (changed) store(TKEY, timers);
  }
  function syncTimer() {
    const el = $('rb-time');
    const active = mode === 'practice' && cur && cur.pageIds.length && !document.hidden;
    pauseTimers();
    if (!active) { el.hidden = true; return; }
    const k = cur.title;
    const t = timers[k] || (timers[k] = { ms: 0, start: null, done: false });
    const open = cur.pageIds.some((id) => !graded[id]);
    if (t.done && open) { t.ms = 0; t.done = false; } // 上次交卷後重新作答：歸零
    if (!t.done) t.start = Date.now();
    store(TKEY, timers);
    el.hidden = false;
    paintTimer();
  }
  function paintTimer() {
    if (!cur || $('rb-time').hidden) return;
    const t = timers[cur.title];
    $('rb-time').textContent = `${t && t.done ? '用時' : '⏱'} ${fmtTime(elapsed(t))}`;
  }
  setInterval(paintTimer, 1000);
  document.addEventListener('visibilitychange', () => { if (cur) syncTimer(); });
  window.addEventListener('pagehide', pauseTimers);

  // ---------- 畫面 ----------
  let cur = null;
  const single = () => mode === 'practice' && cur && cur.pageIds.length > 0; // 作答模式一次顯示一題
  function updateStats() {
    const rs = Object.values(rec.q);
    const book = rs.filter((r) => r.b).length;
    const nm = Object.values(marks).filter((m) => m.u || m.r || m.n).length;
    $('stats').textContent = (rs.length ? `已作答 ${rs.length} 題・錯題本 ${book} 題（連續答對 2 次才移出）` : '選好一份卷就能開始作答') + (nm ? `・有標記 ${nm} 題` : '');
    if (!canSave) $('stats').textContent += '（這個瀏覽器不能存紀錄）';
  }
  function updateBar() {
    if (!cur) return;
    $('rb-title').textContent = cur.title;
    const n = cur.pageIds.length;
    const open = cur.pageIds.filter((id) => !graded[id]);
    if (mode === 'practice') {
      if (!open.length && n) {
        const ok = cur.pageIds.filter((id) => graded[id] && graded[id].ok).length;
        $('rb-prog').textContent = `已交卷・答對 ${ok} / ${n}`;
      } else $('rb-prog').textContent = `已答 ${open.filter((id) => pending[id]).length} / ${open.length}`;
      $('rb-submit').hidden = false;
      $('rb-submit').disabled = !open.length;
      $('rb-submit').textContent = open.length ? '交卷' : '已交卷';
    } else {
      $('rb-prog').textContent = `共 ${n} 題`;
      $('rb-submit').hidden = true;
    }
    if (single()) {
      $('qn-pos').textContent = `${qi + 1} / ${n}`;
      $('qn-prev').disabled = qi <= 0;
      $('qn-next').disabled = qi >= n - 1;
    }
  }
  function syncModeButtons() {
    document.body.dataset.mode = mode;
    document.querySelectorAll('.modes button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === mode));
  }
  function saveView() { const f = filters(); store(VKEY, { y: f.y, e: f.e, s: f.s, qi, open: opened && !!(f.y && f.e && f.s) && !(f.st || f.mk || f.d || f.t) }); }
  function render() {
    syncModeButtons();
    cur = (statsOpen || trendOpen) ? null : currentSet();
    saveView();
    if (statsOpen || trendOpen) {
      document.body.classList.remove('running');
      $('runbar').hidden = true; $('full-head').hidden = false; $('result').hidden = true; $('qnav').hidden = true;
      $('list').innerHTML = trendOpen ? trendHtml() : statsHtml();
      updateStats(); pauseTimers();
      return;
    }
    if (!cur) {
      document.body.classList.remove('running');
      $('runbar').hidden = true; $('full-head').hidden = false; $('result').hidden = true; $('qnav').hidden = true;
      $('list').innerHTML = paperList();
      updateStats(); pauseTimers();
      return;
    }
    document.body.classList.add('running');
    $('runbar').hidden = false; $('full-head').hidden = true;
    $('qnav').hidden = !single();
    let html = single()
      ? card(byId[cur.pageIds[qi]], qi)
      : cur.pageIds.map((id, n) => card(byId[id], n)).join('');
    if (!cur.ids.length) html = `<p class="missing">${filters().st === 'book' ? '錯題本目前是空的。' : '沒有符合條件的題目。'}</p>`;
    if (cur.pages > 1) {
      html += `<nav class="pager" aria-label="分頁"><button type="button" data-pg="-1"${page === 0 ? ' disabled' : ''}>上一組 80 題</button>
        <span>第 ${page + 1} / ${cur.pages} 組，共 ${cur.ids.length} 題</span>
        <button type="button" data-pg="1"${page >= cur.pages - 1 ? ' disabled' : ''}>下一組 80 題</button></nav>`;
    }
    $('list').innerHTML = html;
    updateBar(); updateStats(); syncTimer();
  }
  function refilter() { page = 0; qi = 0; graded = {}; $('result').hidden = true; render(); window.scrollTo(0, 0); }
  const filterChanged = () => { opened = false; statsOpen = false; trendOpen = false; topicF = ''; refilter(); }; // 篩選只過濾卷清單，不會自己進題目
  ['f-year', 'f-exam', 'f-subject', 'f-state', 'f-mark', 'f-doubt'].forEach((id) => $(id).addEventListener('change', filterChanged));
  let tmr = 0;
  $('f-text').addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(filterChanged, 300); });


  // ---------- 總整理 ----------
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  function fmtDur(ms) {
    if (!ms) return '0 分';
    const m = Math.round(ms / 60000);
    if (m < 1) return `${Math.round(ms / 1000)} 秒`;
    return m >= 60 ? `${Math.floor(m / 60)} 小時 ${m % 60} 分` : `${m} 分`;
  }
  function fmtPerQ(ms) { const s = Math.round(ms / 1000); return s >= 60 ? `${Math.floor(s / 60)} 分 ${s % 60} 秒` : `${s} 秒`; }
  function fmtDate(t) {
    const d = new Date(t), two = (n) => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}/${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}`;
  }
  function statsHtml() {
    const rs = Object.entries(rec.q);
    const attempts = rs.reduce((a, [, r]) => a + (r.n || 0), 0);
    const done = rs.length, okNow = rs.filter(([, r]) => r.ok).length, book = rs.filter(([, r]) => r.b).length;
    const totalMs = sessions.reduce((a, x) => a + (x.ms || 0), 0);
    const nMarks = Object.values(marks).filter((m) => m.u || m.r || m.n).length;
    // 各科
    const subj = {};
    for (const s of subjects) subj[short(s)] = { total: 0, done: 0, attempts: 0, okNow: 0, book: 0, qn: 0, qms: 0, papers: 0, paperMs: 0 };
    for (const i of items) subj[short(i.subject)].total++;
    for (const [id, r] of rs) {
      const it = byId[id]; if (!it) continue;
      const x = subj[short(it.subject)];
      x.done++; x.attempts += r.n || 0; if (r.ok) x.okNow++; if (r.b) x.book++;
    }
    for (const ses of sessions) {
      for (const [sj, b] of Object.entries(ses.by || {})) {
        const x = subj[sj]; if (!x || !b.n || !ses.ms) continue;
        x.qn += b.n; x.qms += b.ms;
        if (Object.keys(ses.by).length === 1 && ses.n >= 70) { x.papers++; x.paperMs += ses.ms; } // 整份卷（80 題左右）
      }
    }
    const big = [
      ['總練習題數', `${attempts.toLocaleString()} 題`, `交卷 ${sessions.length} 次`],
      ['做過的題目', `${done.toLocaleString()} / ${items.length.toLocaleString()}`, `占全部 ${pct(done, items.length)}%`],
      ['最近一次答對率', done ? `${pct(okNow, done)}%` : '—', `答對 ${okNow} 題`],
      ['總練習時間', fmtDur(totalMs), totalMs ? `平均每題 ${fmtPerQ(totalMs / Math.max(1, sessions.reduce((a, x) => a + x.n, 0)))}` : '交卷後才會記'],
      ['錯題本', `${book} 題`, '連續答對 2 次才移出'],
      ['有標記', `${nMarks} 題`, '▲ 不確定・● 需重算・■ 完全不會'],
    ];
    let h = `<section class="stats" aria-labelledby="st-title">
      <div class="st-head"><h2 id="st-title">總整理</h2><button type="button" id="st-back" class="quiet">← 回選卷頁</button></div>
      <div class="st-big">${big.map(([k, v, sub]) => `<div class="st-tile"><span class="k">${esc(k)}</span><b>${esc(v)}</b><span class="sub">${esc(sub)}</span></div>`).join('')}</div>
      <h3>各科</h3>
      <div class="scroll"><table class="st-table">
        <thead><tr><th>科目</th><th>做過</th><th>練習題數</th><th>最近答對率</th><th>錯題本</th><th>平均每題</th><th>平均每份卷</th></tr></thead><tbody>`;
    for (const [name, x] of Object.entries(subj)) {
      const acc = x.done ? pct(x.okNow, x.done) : null;
      const weak = acc !== null && acc < 60;
      h += `<tr${weak ? ' class="weak"' : ''}><th scope="row">${esc(name)}</th>
        <td><span class="bar" style="--w:${pct(x.done, x.total)}%"></span>${x.done} / ${x.total}</td>
        <td>${x.attempts}</td>
        <td>${acc === null ? '—' : `${acc}%${weak ? '<span class="tag-weak">需加強</span>' : ''}`}</td>
        <td>${x.book}</td>
        <td>${x.qn ? fmtPerQ(x.qms / x.qn) : '—'}</td>
        <td>${x.papers ? `${fmtDur(x.paperMs / x.papers)}（${x.papers} 份）` : '—'}</td></tr>`;
    }
    h += `</tbody></table></div>
      <p class="st-note">最近答對率低於 60% 的科目標「需加強」（國考六科平均 60 分及格）。平均時間只算有計時的交卷；同一組混了不同科目時，用時按題數分到各科。</p>
      <h3>最近交卷</h3>`;
    const recent = sessions.slice(-10).reverse();
    h += recent.length
      ? `<ol class="st-recent">${recent.map((x) => `<li><span class="d">${fmtDate(x.t)}</span><span class="tt">${esc(x.title)}</span>
          <span class="sc">答對 ${x.ok} / ${x.n}（${pct(x.ok, x.n)}%）</span><span class="tm">用時 ${fmtTime(x.ms || 0)}</span></li>`).join('')}</ol>`
      : '<p class="missing">還沒有交卷紀錄。交卷後這裡會列出成績和用時。</p>';
    h += `<p class="st-note">這些統計只存在這台裝置的這個瀏覽器，可以在「作答紀錄」裡備份。加入總整理以前交的卷只有對錯紀錄，沒有用時。</p></section>`;
    return h;
  }
  function openStats() { statsOpen = true; trendOpen = false; opened = false; render(); window.scrollTo(0, 0); const t = $('st-title'); if (t) { t.tabIndex = -1; t.focus(); } }
  $('stats-btn').onclick = openStats;

  // ---------- 考點趨勢：每次考試各考點出了幾題 ----------
  const examKeys = uniq(items.map((i) => `${i.year}-${i.exam}`)).sort((a, b) => { const [ay, ae] = a.split('-').map(Number), [by, be] = b.split('-').map(Number); return ay - by || ae - be; });
  const SUBJ_PREFIX = ['B', 'P', 'E', 'D', 'T', 'N'];
  let trendData = null;
  function buildTrend() {
    if (trendData) return trendData;
    const cnt = {}, papers = {}; // cnt[code][exam]；papers[科目字首] = 收錄了幾次考試
    for (const i of items) {
      const c = TOP.labels[i.id]; if (!c) continue;
      const k = `${i.year}-${i.exam}`;
      for (const key of c.length > 3 ? [c, c.slice(0, 3)] : [c]) { const r = cnt[key] || (cnt[key] = {}); r[k] = (r[k] || 0) + 1; }
      (papers[c[0]] || (papers[c[0]] = new Set())).add(k);
    }
    return (trendData = { cnt, papers });
  }
  const sumRow = (r) => Object.values(r || {}).reduce((a, b) => a + b, 0);
  const bigName = (c) => (TOP.names[c] || TOP.names[Object.keys(TOP.names).find((k) => k.startsWith(c))] || c).split('・')[0];
  function trendHtml() {
    const { cnt, papers } = buildTrend();
    const pre = SUBJ_PREFIX[trendSubj];
    const subjName = short(subjects[trendSubj] || '');
    const exams = examKeys.filter((k) => papers[pre] && papers[pre].has(k));
    const nEx = exams.length || 1;
    const codes = Object.keys(cnt).filter((c) => c[0] === pre).sort();
    const bigs = codes.filter((c) => c.length === 3);
    const max = Math.max(1, ...codes.map((c) => Math.max(...exams.map((k) => (cnt[c] && cnt[c][k]) || 0))));
    const head = exams.map((k) => { const [y, e] = k.split('-'); return `<th scope="col"><span>${y}</span><span>${e === '1' ? '一' : '二'}</span></th>`; }).join('');
    const row = (c, sub) => {
      const r = cnt[c] || {}, tot = sumRow(r);
      const cells = exams.map((k) => { const v = r[k] || 0; return `<td class="hm" style="--h:${(v / max).toFixed(2)}">${v || ''}</td>`; }).join('');
      const name = sub ? (TOP.names[c] || c).split('・')[1] || c : bigName(c);
      return `<tr class="${sub ? 'sub' : 'big'}"><th scope="row">${sub ? '<span aria-hidden="true">└ </span>' : ''}${esc(name)}</th>${cells}
        <td class="tot">${tot}</td><td class="avg">${(tot / nEx).toFixed(1)}</td>
        <td><button type="button" class="quiet tlink" data-topic="${esc(c)}" aria-label="看「${esc(name)}」的 ${tot} 題">看題目</button></td></tr>`;
    };
    let rows = '';
    for (const b of bigs) {
      rows += row(b, false);
      const subs = codes.filter((c) => c.length > 3 && c.startsWith(b));
      for (const s of subs) rows += row(s, true);
    }
    // TOP 20：全部科目、以最細的考點排
    const leaves = Object.keys(cnt).filter((c) => !Object.keys(cnt).some((x) => x !== c && x.startsWith(c)));
    const top = leaves.map((c) => { const ex = papers[c[0]] ? papers[c[0]].size : 1; const t = sumRow(cnt[c]); return { c, t, avg: t / ex, ex }; })
      .sort((a, b) => b.avg - a.avg || b.t - a.t).slice(0, 20);
    const recent = examKeys.slice(-4);
    const tabs = SUBJ_PREFIX.map((p, n) => `<button type="button" data-tsub="${n}" aria-pressed="${n === trendSubj}">${esc(short(subjects[n] || ''))}</button>`).join('');
    return `<section class="stats trend" aria-labelledby="tr-title">
      <div class="st-head"><h2 id="tr-title">考點趨勢</h2><button type="button" id="tr-back" class="quiet">← 回選卷頁</button></div>
      <p class="st-note">統計 105–115 年共 ${examKeys.length} 次考試、每題一個主考點。數字是題數，顏色越深出越多。</p>
      <h3>最常考 TOP 20（全部科目，按每次考試平均題數）</h3>
      <div class="scroll"><table class="st-table top20">
        <thead><tr><th scope="col">名次</th><th scope="col">科目</th><th scope="col">考點</th><th scope="col">每次平均</th><th scope="col">合計</th><th scope="col">最近四次（${recent.join('、')}）</th><th scope="col"><span class="sr">看題目</span></th></tr></thead><tbody>
        ${top.map((x, n) => `<tr><td>${n + 1}</td><td>${esc(short(subjects[SUBJ_PREFIX.indexOf(x.c[0])] || ''))}</td><th scope="row">${esc(topicName(x.c) || x.c)}</th>
          <td>${x.avg.toFixed(1)} 題</td><td>${x.t}</td><td>${recent.map((k) => (cnt[x.c][k] || 0)).join('・')}</td>
          <td><button type="button" class="quiet tlink" data-topic="${esc(x.c)}" aria-label="看「${esc(topicName(x.c))}」的 ${x.t} 題">看題目</button></td></tr>`).join('')}
      </tbody></table></div>
      <h3>各科逐次題數</h3>
      <div class="tsub" role="group" aria-label="選科目">${tabs}</div>
      <div class="scroll"><table class="st-table heat" aria-label="${esc(subjName)} 各考點逐次題數">
        <thead><tr><th scope="col">${esc(subjName)}</th>${head}<th scope="col">合計</th><th scope="col">每次平均</th><th scope="col"><span class="sr">看題目</span></th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      <p class="st-note">按「看題目」會把 105–115 年這個考點的所有題目排在一起，可以照平常一樣作答或看解析。</p></section>`;
  }
  function openTrend() { trendOpen = true; statsOpen = false; opened = false; render(); window.scrollTo(0, 0); const t = $('tr-title'); if (t) { t.tabIndex = -1; t.focus(); } }
  $('trend-btn').onclick = openTrend;
  $('sim-close').onclick = closeDlg;

  // ---------- 題目切換、答題總覽 ----------
  function go(n, focusOpt) {
    if (!cur || !cur.pageIds.length) return;
    n = Math.max(0, Math.min(cur.pageIds.length - 1, n));
    if (single()) {
      qi = n; saveView(); render();
      window.scrollTo(0, 0);
      const c = $('list').querySelector('.card');
      if (c) (focusOpt && c.querySelector('.opt:not(:disabled)') || c.querySelector('.qlabel')).focus({ preventScroll: true });
    } else {
      const c = $('list').querySelector(`.card[data-pos="${n}"]`);
      if (c) { c.scrollIntoView({ block: 'start' }); c.querySelector('.qlabel').focus({ preventScroll: true }); }
    }
  }
  $('qn-prev').onclick = () => go(qi - 1);
  $('qn-next').onclick = () => go(qi + 1);
  function openMap() {
    if (!cur) return;
    let done = 0, todo = 0;
    $('map-grid').innerHTML = cur.pageIds.map((id, n) => {
      const g = graded[id], m = marks[id] || {};
      let st, label;
      if (g) { st = g.ok ? 'ok' : 'bad'; label = g.ok ? '答對' : '答錯'; }
      else if (mode === 'practice' && pending[id]) { st = 'done'; label = '已作答'; done++; }
      else if (mode === 'practice') { st = 'todo'; label = '未作答'; todo++; }
      else { st = 'plain'; label = ''; }
      const mk = MARKS.filter((x) => m[x.k]);
      const here = (single() && n === qi) ? ' here' : '';
      return `<button type="button" class="cell ${st}${here}" data-go="${n}" aria-label="第 ${n + 1} 題${label ? '，' + label : ''}${mk.length ? '，標記：' + mk.map((x) => x.name).join('、') : ''}"${here ? ' aria-current="true"' : ''}>
        <span class="num">${n + 1}</span><span class="mks">${mk.map((x) => `<b class="mk ${x.k}" aria-hidden="true">${x.icon}</b>`).join('')}</span></button>`;
    }).join('');
    $('map-sum').textContent = mode === 'practice'
      ? (cur.pageIds.every((id) => graded[id]) ? '已交卷，綠色答對、紅色答錯。' : `已作答 ${done} 題，未作答 ${todo} 題。點題號就能跳過去。`)
      : '點題號就能跳過去。';
    const here = $('map-grid').querySelector('.here') || $('map-grid').querySelector('.cell');
    openDlg($('dlg-map'), here || $('map-close'));
  }
  $('rb-map').onclick = openMap;
  $('qn-map').onclick = openMap;
  $('map-close').onclick = closeDlg;
  $('map-grid').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-go]'); if (!b) return;
    dropDlg(); go(Number(b.dataset.go), true);
  });

  $('list').addEventListener('click', (ev) => {
    if (ev.target.closest('#st-back')) { statsOpen = false; render(); window.scrollTo(0, 0); const b = $('stats-btn'); if (b) b.focus(); return; }
    if (ev.target.closest('#tr-back')) { trendOpen = false; render(); window.scrollTo(0, 0); const b = $('trend-btn'); if (b) b.focus(); return; }
    const ts = ev.target.closest('button[data-tsub]');
    if (ts) { trendSubj = Number(ts.dataset.tsub); render(); const b = $('list').querySelector(`button[data-tsub="${trendSubj}"]`); if (b) b.focus(); return; }
    const tp = ev.target.closest('button[data-topic]');
    if (tp) {
      ['f-year', 'f-exam', 'f-subject', 'f-state', 'f-mark'].forEach((id) => { $(id).value = ''; });
      $('f-doubt').checked = false; $('f-text').value = '';
      topicF = tp.dataset.topic; trendOpen = false; opened = true; refilter(); focusFirst(); return;
    }
    const pb = ev.target.closest('button.paper');
    if (pb) {
      $('f-year').value = pb.dataset.y; $('f-exam').value = pb.dataset.e; $('f-subject').value = pb.dataset.s;
      $('f-state').value = ''; $('f-mark').value = ''; $('f-doubt').checked = false; $('f-text').value = '';
      opened = true; refilter(); focusFirst(); return;
    }
    if (ev.target.closest('button[data-open-set]')) { opened = true; refilter(); focusFirst(); return; }
    const pg = ev.target.closest('button[data-pg]');
    if (pg) { page += Number(pg.dataset.pg); qi = 0; graded = {}; $('result').hidden = true; render(); window.scrollTo(0, 0); }
  });
  function focusFirst() { const c = $('list').querySelector('.card .qlabel'); if (c) c.focus({ preventScroll: true }); }
  $('rb-back').onclick = () => {
    // 回選卷頁：篩選條件保留；還沒交卷的選擇和標記仍然存著
    const fromTopic = !!topicF; topicF = '';
    opened = false; if (fromTopic) { trendOpen = true; render(); window.scrollTo(0, 0); return; } refilter();
    const first = $('list').querySelector('[data-open-set], button.paper'); if (first) first.focus();
  };

  // ---------- 模式切換 ----------
  function applyMode(m) { mode = m; store(MKEY, m); render(); }
  document.querySelectorAll('.modes button').forEach((b) => {
    b.onclick = () => {
      const m = b.dataset.mode;
      if (m === mode) return;
      const hasPicks = cur && cur.pageIds.some((id) => pending[id] && !graded[id]);
      if (m === 'read' && mode === 'practice' && hasPicks) { openDlg($('dlg-switch'), $('dw-submit')); return; }
      applyMode(m);
    };
  });
  $('dw-submit').onclick = () => { closeDlg(); submit(() => applyMode('read')); };
  $('dw-keep').onclick = () => { closeDlg(); applyMode('read'); };
  $('dw-cancel').onclick = closeDlg;

  // ---------- 作答、標記 ----------
  function pick(cardEl, item, k) {
    if (mode !== 'practice' || graded[item.id]) return;
    if (pending[item.id] === k) delete pending[item.id]; // 再按一次同一個選項 = 取消
    else pending[item.id] = k;
    savePending(); // 每選一題就暫存
    cardEl.querySelectorAll('.opt').forEach((b) => {
      const on = pending[item.id] === b.dataset.k;
      b.classList.toggle('picked', on); b.setAttribute('aria-pressed', on);
    });
    updateBar();
  }
  function toggleMark(btn, item) {
    const k = btn.dataset.m;
    const m = marks[item.id] || {};
    if (m[k]) delete m[k]; else m[k] = 1;
    if (m.u || m.r || m.n) marks[item.id] = m; else delete marks[item.id];
    saveMarks();
    btn.setAttribute('aria-pressed', !!m[k]);
    updateStats();
  }

  // ---------- 交卷：沒寫的題算答錯 ----------
  let afterSubmit = null;
  function submit(after) {
    if (!cur) return;
    const open = cur.pageIds.filter((id) => !graded[id]);
    if (!open.length) return;
    const blank = open.filter((id) => !pending[id]);
    afterSubmit = after || null;
    if (blank.length) {
      $('ds-title').textContent = `還有 ${blank.length} 題沒寫`;
      $('ds-jump').innerHTML = blank.map((id) => `<button type="button" data-jump="${cur.pageIds.indexOf(id)}">第 ${cur.pageIds.indexOf(id) + 1} 題</button>`).join('');
      openDlg($('dlg-submit'), $('ds-back'));
      return;
    }
    doSubmit();
  }
  function doSubmit() {
    const open = cur.pageIds.filter((id) => !graded[id]);
    const now = Date.now();
    let ok = 0, blank = 0, out = 0; // blank = 沒寫而且算錯的題
    for (const id of open) {
      const item = byId[id], k = pending[id] || '';
      const right = isFree(item) || (!!k && accepted(item).has(k));
      const r = rec.q[id] || { n: 0, w: 0, b: false, s: 0 };
      const wasBook = r.b;
      r.n += 1; r.last = k; r.ok = right; r.t = now;
      if (right) { r.s = (r.s || 0) + 1; if (r.b && r.s >= 2) r.b = false; }
      else { r.w += 1; r.s = 0; r.b = true; }
      rec.q[id] = r;
      graded[id] = { k, ok: right, out: wasBook && !r.b };
      if (right) ok++; if (!k && !right) blank++; if (wasBook && !r.b) out++;
      delete pending[id];
    }
    saveRec(); savePending();
    const tk = timers[cur.title] || (timers[cur.title] = { ms: 0, start: null });
    const used = elapsed(tk); tk.ms = used; tk.start = null; tk.done = true; store(TKEY, timers);
    const by = {};
    for (const id of open) {
      const sj = short(byId[id].subject);
      const b = by[sj] || (by[sj] = { n: 0, ok: 0, ms: 0 });
      b.n++; if (graded[id].ok) b.ok++;
    }
    for (const b of Object.values(by)) b.ms = Math.round(used * b.n / open.length); // 混合科目的組：用時按題數分到各科
    sessions.push({ t: now, title: cur.title, n: open.length, ok, blank, ms: used, by }); saveSessions();
    const wrong = open.length - ok;
    $('result-text').textContent = `交卷結果：${open.length} 題，答對 ${ok} 題（${Math.round((ok / open.length) * 100)}%）`
      + (wrong ? `，答錯 ${wrong} 題${blank ? `（其中沒寫 ${blank} 題）` : ''}已收進錯題本` : '')
      + (out ? `，${out} 題連續答對 2 次已移出錯題本` : '') + `，用時 ${fmtTime(used)}` + '。可以按「答題總覽」看哪幾題錯，每題的解析已經展開。';
    $('result').hidden = false;
    qi = 0;
    const after = afterSubmit; afterSubmit = null;
    if (after) after(); else render();
    $('result').scrollIntoView({ block: 'start' });
    $('new-round').focus({ preventScroll: true });
  }
  $('rb-submit').onclick = () => submit();
  $('ds-back').onclick = () => { afterSubmit = null; closeDlg(); };
  $('ds-go').onclick = () => { closeDlg(); doSubmit(); };
  $('ds-jump').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-jump]'); if (!b) return;
    afterSubmit = null; dropDlg(); go(Number(b.dataset.jump), true);
  });
  $('new-round').onclick = () => {
    if (cur) { for (const id of cur.pageIds) delete graded[id]; delete timers[cur.title]; store(TKEY, timers); }
    qi = 0; $('result').hidden = true; render(); window.scrollTo(0, 0);
  };

  // ---------- 題卡上的按鈕 ----------
  const fileName = (i) => `放射師_${i.year}-${i.exam}_${i.subject_code}_第${i.no}題.png`;
  $('list').addEventListener('click', async (ev) => {
    const btn = ev.target.closest('.card button'); if (!btn) return;
    const cardEl = btn.closest('.card'); const item = byId[cardEl.dataset.id];
    const act = btn.dataset.act;
    if (act === 'pick') { pick(cardEl, item, btn.dataset.k); return; }
    if (act === 'mark') { toggleMark(btn, item); return; }
    if (act === 'sim') { openSim(btn.dataset.sim); return; }
    if (act === 'toggle') {
      const on = !cardEl.classList.contains('show');
      cardEl.classList.toggle('show', on); btn.textContent = on ? '收起解析' : '看答案與解析'; btn.setAttribute('aria-expanded', on);
      return;
    }
    if (act === 'copy') {
      // Safari needs the ClipboardItem created synchronously inside the tap, with a Promise for the data.
      const blobP = window.renderItemPng(item);
      try {
        if (!navigator.clipboard || !window.ClipboardItem) throw new Error('no clipboard');
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobP })]);
        toast('已複製，可到筆記 App 貼上');
      } catch (err) {
        showModal('這個瀏覽器不允許直接複製圖片。請長按下面的圖片，選「拷貝」。', await blobP);
      }
      return;
    }
    if (act === 'save') {
      btn.disabled = true;
      try {
        const blob = await window.renderItemPng(item);
        const file = new File([blob], fileName(item), { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file] }); }
          catch (e) {
            // AbortError = user closed the sheet. NotAllowedError = tap expired while drawing; fall back to long-press save.
            if (e.name !== 'AbortError') showModal('請長按下面的圖片，選「加入照片」或「儲存影像」。', blob);
          }
        } else if (window.self !== window.top) {
          // Inside an embedded frame (e.g. the private preview link) downloads are blocked, so offer long-press save.
          showModal('預覽頁不能直接下載。請長按下面的圖片，選「加入照片」或「儲存影像」。', blob);
        } else {
          const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name;
          document.body.appendChild(a); a.click(); a.remove();
          toast('已下載圖片');
        }
      } catch (e) {
        toast('儲存失敗：' + e.message);
      } finally { btn.disabled = false; }
    }
  });

  // ---------- 作答紀錄視窗：備份、還原、清除 ----------
  function recReset() {
    ['rec-text', 'rec-restore-ok', 'rec-clear-ok'].forEach((id) => { $(id).hidden = true; });
    $('rec-text').value = '';
  }
  $('rec-btn').onclick = () => {
    const rs = Object.values(rec.q);
    $('rec-sum').textContent = `已作答 ${rs.length} 題，錯題本 ${rs.filter((r) => r.b).length} 題，有標記 ${Object.keys(marks).length} 題。`;
    recReset(); openDlg($('rec'), $('rec-close'));
  };
  $('rec-close').onclick = closeDlg;
  $('rec-copy').onclick = async () => {
    const text = JSON.stringify({ v: 1, q: rec.q, marks, sessions });
    try { await navigator.clipboard.writeText(text); toast('已複製備份文字，可以貼到筆記保存'); }
    catch (e) { $('rec-text').hidden = false; $('rec-text').value = text; $('rec-text').select(); toast('無法自動複製，請手動複製框內文字'); }
  };
  $('rec-restore').onclick = () => { recReset(); $('rec-text').hidden = false; $('rec-restore-ok').hidden = false; $('rec-text').focus(); };
  $('rec-restore-ok').onclick = () => {
    try {
      const p = JSON.parse($('rec-text').value.trim());
      if (!p || typeof p.q !== 'object') throw new Error('bad');
      // 合併：同一題保留時間比較新的那筆
      for (const [id, r] of Object.entries(p.q)) {
        if (!byId[id] || !r || typeof r.n !== 'number') continue;
        if (!rec.q[id] || (r.t || 0) > (rec.q[id].t || 0)) {
          const ok = !!r.ok, w = r.w | 0;
          rec.q[id] = { n: r.n, w, last: String(r.last || '').replace(/[^A-D]/g, ''), ok, t: Number(r.t) || 0,
            b: typeof r.b === 'boolean' ? r.b : (!ok || w > 0), s: typeof r.s === 'number' ? r.s : (ok ? 1 : 0) };
        }
      }
      if (Array.isArray(p.sessions)) {
        const have = new Set(sessions.map((x) => x.t + '|' + x.title));
        for (const x of p.sessions) {
          if (!x || typeof x.t !== 'number' || have.has(x.t + '|' + x.title)) continue;
          const by = {};
          for (const [sj, b] of Object.entries(x.by || {})) if (b) by[String(sj)] = { n: b.n | 0, ok: b.ok | 0, ms: Number(b.ms) || 0 };
          sessions.push({ t: x.t, title: String(x.title || ''), n: x.n | 0, ok: x.ok | 0, blank: x.blank | 0, ms: Number(x.ms) || 0, by });
        }
        sessions.sort((a, b) => a.t - b.t); saveSessions();
      }
      if (p.marks && typeof p.marks === 'object') {
        for (const [id, m] of Object.entries(p.marks)) {
          if (!byId[id] || !m) continue;
          const c = {}; for (const x of MARKS) if (m[x.k]) c[x.k] = 1;
          if (c.u || c.r || c.n) marks[id] = Object.assign(marks[id] || {}, c);
        }
        saveMarks();
      }
      saveRec(); closeDlg(); render(); toast('已還原作答紀錄');
    } catch (e) { toast('還原失敗：備份文字格式不對'); }
  };
  $('rec-clear').onclick = () => { recReset(); $('rec-clear-ok').hidden = false; $('rec-clear-ok').focus(); };
  $('rec-clear-ok').onclick = () => { rec = { v: 1, q: {} }; marks = {}; sessions = []; saveRec(); saveMarks(); saveSessions(); closeDlg(); render(); toast('已清除作答紀錄、標記和總整理'); };

  // ---------- iPhone 提示：navigator.standalone 只有 iPhone、iPad 有，從主畫面打開時是 true ----------
  // rt-bank-iostip-v1：按過「不再顯示」
  $('ios-tip').hidden = navigator.standalone !== false || !!load('rt-bank-iostip-v1', 0);
  $('ios-tip-x').onclick = () => { $('ios-tip').hidden = true; store('rt-bank-iostip-v1', 1); };

  // ---------- 開始：回到上次開的卷和題目 ----------
  const v = load(VKEY, {});
  if (v && typeof v === 'object') {
    for (const [k, id] of [['y', 'f-year'], ['e', 'f-exam'], ['s', 'f-subject']]) {
      if (v[k] && [...$(id).options].some((o) => o.value === String(v[k]))) $(id).value = String(v[k]);
    }
    if (Number.isInteger(v.qi) && v.qi >= 0) qi = v.qi;
    if (v.open === true && v.y && v.e && v.s) opened = true; // 上次在題目裡：回到那一題
  }
  render();
})();
