/* 擺位模擬器。沒有用到外部程式庫，全部是靜態檔。
   用法：<div id="sim"></div>  PositioningSim.mount('#sim', '')   第二個參數是這個資料夾的路徑，結尾要有 /
   網址加 #擺位代號（例如 #grashey）會直接打開那個擺位。
   加擺位：改 positions.json、放網格檔（data/）和模擬片（film/），這個檔不用改。 */
(function (root) {
'use strict';
const COL = { bone: [.93, .9, .82], skin: [.93, .72, .58], plate: [.33, .4, .43], tube: [.62, .66, .67], orange: [1, .52, .08], green: [.13, .72, .55], purple: [.62, .5, .95], light: [.62, .82, 1], red: [1, .29, .24], blue: [.36, .68, 1] };

/* ---------- 向量和矩陣 ---------- */
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
const I4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
const basis = (back, up) => { const b = unit(back), r = unit(cross(up, b)); return { r, u: cross(b, r), b }; };
const turn = (v, k, a) => { const c = Math.cos(a), s = Math.sin(a), x = cross(k, v), d = dot(k, v) * (1 - c); return [0, 1, 2].map(i => v[i] * c + x[i] * s + k[i] * d); };
const apply = (m, p) => [0, 1, 2].map(i => m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i]);

/* ---------- 網格檔 ---------- */
const bytes = s => { const t = atob(s), n = t.length, a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = t.charCodeAt(i); return a.buffer; };
const points = q => { const i = new Int16Array(bytes(q.v)), v = new Float32Array(i.length); for (let k = 0; k < i.length; k++) v[k] = i[k] * q.s + q.o[k % 3]; return v; };
function normals(v, f) {
  const n = new Float32Array(v.length);
  for (let i = 0; i < f.length; i += 3) {
    const a = f[i] * 3, b = f[i + 1] * 3, c = f[i + 2] * 3, x1 = v[b] - v[a], y1 = v[b + 1] - v[a + 1], z1 = v[b + 2] - v[a + 2], x2 = v[c] - v[a], y2 = v[c + 1] - v[a + 1], z2 = v[c + 2] - v[a + 2], x = y1 * z2 - z1 * y2, y = z1 * x2 - x1 * z2, z = x1 * y2 - y1 * x2;
    for (const k of [a, b, c]) { n[k] += x; n[k + 1] += y; n[k + 2] += z; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}
/* 每個零件在每個姿勢的頂點；沒寫的姿勢＝原本的樣子 */
function decode(file) {
  return file.parts.map(p => {
    const f = new Uint16Array(bytes(p.f)), base = points(p), V = { base }, N = { base: normals(base, f) };
    for (const k in p.shape || {}) { V[k] = points(p.shape[k]); N[k] = normals(V[k], f); }
    for (const k in p.pose || {}) { const m = p.pose[k], v = V[k] = new Float32Array(base.length); for (let i = 0; i < base.length; i += 3) for (let r = 0; r < 3; r++) v[i + r] = m[r * 4] * base[i] + m[r * 4 + 1] * base[i + 1] + m[r * 4 + 2] * base[i + 2] + m[r * 4 + 3]; N[k] = normals(v, f); }
    return { name: p.name, kind: p.kind, f, V, N, at: k => V[k] ? k : 'base' };
  });
}

/* ---------- 中心線、片子、球管這些簡單形狀 ---------- */
const side = d => Math.abs(unit(d)[1]) > .9 ? [1, 0, 0] : [0, 1, 0];
function prism(a, b, r0, r1, N, up, spin = 0) { /* 圓柱、圓錐；N=4 就是方的 */
  const { r, u } = basis(sub(b, a), up || side(sub(b, a))), v = [], f = [];
  for (let i = 0; i < N; i++) { const t = i / N * 2 * Math.PI + spin, d = [0, 1, 2].map(k => r[k] * Math.cos(t) + u[k] * Math.sin(t)); v.push(...add(a, d, r0), ...add(b, d, r1)); }
  for (let i = 0; i < N; i++) { const p = i * 2, q = (i + 1) % N * 2; f.push(p, q, q + 1, p, q + 1, p + 1); }
  const m = v.length / 3; v.push(...a, ...b); for (let i = 0; i < N; i++) { const p = i * 2, q = (i + 1) % N * 2; f.push(m, q, p, m + 1, p + 1, q + 1); }
  return hard(v, f);
}
function hard(v, f) { const o = []; for (const i of f) o.push(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]); return { v: new Float32Array(o), f: Uint16Array.from(f, (_, i) => i) }; }
function box(b) {
  const [x0, y0, z0, x1, y1, z1] = b, v = [], f = [];
  for (const q of [[[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]]) { const m = v.length / 3; q.forEach(p => v.push(...p)); f.push(m, m + 1, m + 2, m, m + 2, m + 3); }
  return { v: new Float32Array(v), f: new Uint16Array(f) };
}
function target(c, dir, R, w) { /* 對準的十字 */
  const { r, u } = basis(dir, side(dir)), v = [], f = [], N = 40, at = (x, y) => add(add(c, r, x), u, y);
  for (let i = 0; i < N; i++) { const t = i / N * 2 * Math.PI, x = Math.cos(t), y = Math.sin(t); v.push(...at(x * (R - w), y * (R - w)), ...at(x * (R + w), y * (R + w))); const p = i * 2, q = (i + 1) % N * 2; f.push(p, q, q + 1, p, q + 1, p + 1); }
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const m = v.length / 3; for (const [s, e] of [[R * .55, -w], [R * 1.5, -w], [R * 1.5, w], [R * .55, w]]) v.push(...at(x * s - y * e, y * s + x * e)); f.push(m, m + 1, m + 2, m, m + 2, m + 3); }
  return { v: new Float32Array(v), f: new Uint16Array(f) };
}

/* 身體在時間 t（0＝開始，1＝擺好）的位置 */
function place(pos, t) {
  if (!pos.place) return I4;
  const e = pos.place, s0 = pos.start, a = (s0.a + (e.a - s0.a) * t) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), T = mix(s0.s, e.s, t), p = e.p;
  return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, T[0] - c * p[0] - s * p[2], T[1] - p[1], T[2] + s * p[0] - c * p[2], 1]);
}

/* ---------- 繪圖（只碰 WebGL，不碰網頁） ---------- */
function Renderer(gl) {
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(o)); return o; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec3 p,n;uniform mat4 M,V;varying vec3 N;void main(){N=mat3(M[0].xyz,M[1].xyz,M[2].xyz)*n;gl_Position=V*M*vec4(p,1.);}'));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec3 N;uniform vec4 C;uniform vec3 R,U,B;uniform float F;void main(){vec3 n=normalize(N);if(dot(n,B)<0.)n=-n;float a=max(0.,dot(n,normalize(B+U*.7-R*.6))),b=max(0.,dot(n,normalize(B+R*.8))),f=max(0.,dot(n,B));vec3 c=C.rgb*(.3+.62*a+.18*b+.12*f)+vec3(.1)*pow(a,24.);gl_FragColor=vec4(mix(c,C.rgb,F),C.a);}'));
  gl.bindAttribLocation(pr, 0, 'p'); gl.bindAttribLocation(pr, 1, 'n'); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(pr));
  gl.useProgram(pr); gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1);
  const U = {}; for (const k of 'MVCRUBF') U[k] = gl.getUniformLocation(pr, k);
  const store = (v, n, f) => { const o = { v: gl.createBuffer(), n: gl.createBuffer(), f: gl.createBuffer(), c: f.length }; fill(o, v, n); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, o.f); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, f, gl.STATIC_DRAW); return o; };
  const fill = (o, v, n) => { gl.bindBuffer(gl.ARRAY_BUFFER, o.v); gl.bufferData(gl.ARRAY_BUFFER, v, gl.DYNAMIC_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, o.n); gl.bufferData(gl.ARRAY_BUFFER, n, gl.DYNAMIC_DRAW); };
  const free = o => { gl.deleteBuffer(o.v); gl.deleteBuffer(o.n); gl.deleteBuffer(o.f); }, simple = g => store(g.v, normals(g.v, g.f), g.f);
  let parts = [], mesh = null, fixed = null, pos = null, body = I4;
  const lerp = (a, b, t) => { if (a === b || t >= 1) return b; if (t <= 0) return a; const o = new Float32Array(a.length); for (let i = 0; i < o.length; i++) o[i] = a[i] + (b[i] - a[i]) * t; return o; };

  this.load = (m, p) => {
    if (m !== mesh) { parts.forEach(q => free(q.g)); parts = m.map(q => ({ q, g: store(q.V.base, q.N.base, q.f), key: 'base' })); mesh = m; }
    if (fixed) fixed.all.forEach(free);
    pos = p; const all = [], M = g => { const o = simple(g); all.push(o); return o; }, d = unit(p.beam.dir), at = p.beam.at, z = p.plate[5], end = add(at, d, (z - at[2]) / d[2]), top = add(at, d, -p.beam.len), k = p.beam.size, up = Math.abs(d[2]) > .99 && p.up[2] ? [0, 1, 0] : p.up[2] ? [0, 1, 0] : [0, 1, 0], ax = basis(d, up).r;
    fixed = { all, d, at, top, end, z, plate: M(box(p.plate)), beam: [M(prism(top, add(end, d, -9 * k), 1.2 * k, 1.2 * k, 14)), M(prism(add(end, d, -10 * k), end, 3.6 * k, .1, 16))], aim: M(target(at, d, 11 * k, .75 * k)),
      tube: [M(prism(add(top, d, -16 * k), top, 9 * k, 12 * k, 4, up, Math.PI / 4)), M(prism(add(add(top, d, -25 * k), ax, -24 * k), add(add(top, d, -25 * k), ax, 24 * k), 10 * k, 10 * k, 24, d))],
      lines: (p.lines || []).map(l => ({ m: M(prism(l.a, l.b, .5 * k, .5 * k, 8)), c: COL[l.c], body: l.body })) };
    this.at(0);
  };
  this.at = t => {
    body = place(pos, t); const from = pos.start.pose, to = pos.pose;
    for (const p of parts) { const a = p.q.at(from), b = p.q.at(to), key = a === b || t >= 1 ? b : t <= 0 ? a : ''; if (key && key === p.key) continue; fill(p.g, lerp(p.q.V[a], p.q.V[b], t), lerp(p.q.N[a], p.q.N[b], t)); p.key = key; }
  };
  const draw = (m, c, a, M, flat) => {
    gl.uniformMatrix4fv(U.M, false, M || I4); gl.uniform4f(U.C, c[0], c[1], c[2], a); gl.uniform1f(U.F, flat ? 1 : 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.v); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ARRAY_BUFFER, m.n); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.f); gl.drawElements(gl.TRIANGLES, m.c, gl.UNSIGNED_SHORT, 0);
  };
  this.matrix = (cam, w, h) => {
    const { r, u, b } = cam.axes, D = cam.dist, t = add(cam.target, b, D), f = 1 / Math.tan(FOV / 2), n = D * .08, F = D * 4;
    const view = new Float32Array([r[0], u[0], b[0], 0, r[1], u[1], b[1], 0, r[2], u[2], b[2], 0, -dot(r, t), -dot(u, t), -dot(b, t), 1]);
    return mul(new Float32Array([f * h / w, 0, 0, 0, 0, f, 0, 0, 0, 0, (F + n) / (n - F), -1, 0, 0, 2 * F * n / (n - F), 0]), view);
  };
  this.render = (cam, w, h, skin) => {
    const e = fixed, { r, u, b } = cam.axes, endOn = Math.abs(dot(b, e.d)) > .985, mask = on => gl.colorMask(!on, !on, !on, !on), col = p => COL[pos.color[p.q.name] || 'bone'], focus = parts.filter(p => pos.focus.includes(p.q.name));
    gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1); gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniformMatrix4fv(U.V, false, this.matrix(cam, w, h)); gl.uniform3fv(U.R, r); gl.uniform3fv(U.U, u); gl.uniform3fv(U.B, b);
    draw(e.plate, COL.plate, 1);
    /* 沿著中心線把骨頭壓平到片子上＝影子落在哪裡 */
    if (b[2] > 0 && pos.shadow.length) { const d = e.d, S = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, -d[0] / d[2], -d[1] / d[2], 0, 0, e.z * d[0] / d[2], e.z * d[1] / d[2], e.z + .4, 1]); for (const p of parts) if (pos.shadow.includes(p.q.name)) draw(p.g, [.85, .38, 0], 1, mul(S, body), true); }
    for (const p of parts) if (p.q.kind !== 'skin') draw(p.g, col(p), 1, body);
    if (!endOn) { for (const m of e.beam) draw(m, COL.red, 1, I4, true); for (const m of e.tube) draw(m, COL.tube, 1); }
    gl.enable(gl.BLEND);
    if (skin) for (const p of parts) if (p.q.kind === 'skin') { mask(true); draw(p.g, COL.skin, 1, body); mask(false); gl.depthMask(false); draw(p.g, COL.skin, .4, body); gl.depthMask(true); }
    /* 重點骨頭被擋住也淡淡看得到 */
    gl.clear(gl.DEPTH_BUFFER_BIT); mask(true); for (const p of focus) draw(p.g, COL.bone, 1, body); mask(false); for (const p of focus) draw(p.g, col(p), .5, body);
    gl.disable(gl.DEPTH_TEST);
    for (const l of e.lines) draw(l.m, l.c, .8, l.body ? body : I4, true);
    if (endOn) draw(e.aim, COL.red, 1, I4, true); else for (const m of e.beam) draw(m, COL.red, .3, I4, true);
  };
  this.info = () => ({ ...fixed, body });
}
const FOV = .36, fit = (pos, w, h) => pos.radius * 1.02 / Math.tan(FOV / 2) * Math.max(1, .74 * h / w);
const view = (pos, k) => basis(pos.views[k].b, pos.views[k].u);
const look = (pos, k, w, h) => { const v = pos.views[k]; return { axes: view(pos, k), target: (v.c || pos.center).slice(), dist: fit({ radius: v.r || pos.radius }, w, h) }; };

/* ---------- 網頁 ---------- */
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const button = (t, f, label) => { const b = el('button', '', t); b.type = 'button'; if (label) b.setAttribute('aria-label', label); b.onclick = f; return b; };
const load = async (u, kind) => { const r = await fetch(u); if (!r.ok) throw Error(u + ' ' + r.status); return kind === 'json' ? r.json() : r; };

async function mount(host, dir = '') {
  host = typeof host === 'string' ? document.querySelector(host) : host; host.classList.add('ps');
  let data; try { data = await load(dir + 'positions.json', 'json'); } catch (e) { console.error(e); host.textContent = location.protocol === 'file:' ? '這一頁要從網站打開，直接點檔案看不到。' : '沒有載入成功，請重新整理再試一次。'; return; }
  host.textContent = '';
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), pick = el('nav', 'ps-pick'); pick.setAttribute('aria-label', '選擺位');
  const main = el('div', 'ps-main'), left = el('section', 'ps-3d'), right = el('section', 'ps-info'), stage = el('div', 'ps-stage'), cv = el('canvas'), layer = el('div'), hint = el('div', 'ps-hint', matchMedia('(hover: hover) and (pointer: fine)').matches ? '拖曳轉動，滾輪縮放，按住 Shift 拖曳可扭轉' : '單指轉動，兩指縮放、扭轉'), wait = el('div', 'ps-wait', '載入中'), zoom = el('div', 'ps-zoom'), bar = el('div', 'ps-bar');
  layer.setAttribute('aria-hidden', 'true'); wait.setAttribute('role', 'status'); cv.tabIndex = 0; cv.setAttribute('role', 'img');
  stage.append(cv, layer, el('div', 'ps-mark', '示意圖，不是 X 光片'), zoom, hint, wait); left.append(stage, bar); main.append(left, right); if (data.notice) host.append(el('p', 'ps-notice', data.notice)); host.append(pick, main);
  zoom.append(button('+', () => scale(.8), '放大'), button('−', () => scale(1.25), '縮小'));
  const chips = {}; let g = '';
  for (const p of data.positions) { if (p.group !== g) { g = p.group; pick.append(el('span', 'ps-group', g)); } const b = button(p.name, () => open(p.id, true)); chips[p.id] = b; pick.append(b); }
  const foot = el('footer', 'ps-foot'), credit = c => { const e = el('p', '', c.t || c); for (const [t, u] of c.links || []) { const a = el('a', '', t); a.href = u; a.target = '_blank'; a.rel = 'noopener'; e.append(' ', a); } return e; };
  foot.append(el('h2', '', '說明和授權'), el('p', '', data.note), el('p', '', data.filmNote), ...data.credits.map(credit)); host.append(foot);

  let gl = null, R = null; try { gl = cv.getContext('webgl', { antialias: true, alpha: true }); R = gl && new Renderer(gl); } catch (e) { console.error(e); gl = null; }
  const meshes = {}; let pos = null, cam = null, skin = true, names = true, raf = 0, anim = 0, labels = [], ready = false;
  if (!gl) { stage.classList.add('none'); hint.textContent = '這個瀏覽器不能顯示立體圖，模擬片和說明還是可以看。'; }

  async function open(id, tap) {
    const p = data.positions.find(x => x.id === id) || data.positions.find(x => x.id === data.first) || data.positions[0]; pos = p;
    for (const k in chips) chips[k].setAttribute('aria-pressed', k === p.id);
    const c = chips[p.id]; pick.scrollTo({ left: c.offsetLeft - (pick.clientWidth - c.offsetWidth) / 2, behavior: tap && !calm.matches ? 'smooth' : 'auto' });
    if (tap) try { history.replaceState(null, '', '#' + p.id); } catch (e) { /* 內嵌時可能不給改 */ }
    cv.setAttribute('aria-label', p.name + '的立體示意圖。方向鍵轉動，Shift 加左右鍵扭轉，加減鍵縮放。'); info(p); tools(p); if (!gl) { wait.hidden = true; return; }
    wait.hidden = false; wait.textContent = '載入中'; ready = false; layer.textContent = '';
    try { meshes[p.mesh] = meshes[p.mesh] || load(dir + 'data/' + p.mesh + '.json', 'json').then(decode); const m = await meshes[p.mesh]; if (pos !== p) return; R.load(m, p); }
    catch (e) { console.error(e); delete meshes[p.mesh]; wait.textContent = '立體圖沒有載入成功，請再點一次。'; return; }
    wait.hidden = true; ready = true;
    labels = [...p.labels, { t: '中心線', at: R.info().top, c: 'red', side: -1, beam: 1 }].map(l => { const e = el('span', 'ps-l', l.t); if (l.c) e.dataset.c = l.c; layer.append(e); return { ...l, e }; });
    cam = home(p.home); play();
  }
  const home = k => look(pos, k, ...size());
  /* 從開始的姿勢擺到定位 */
  function play() {
    cancelAnimationFrame(anim); if (calm.matches) { R.at(1); return paint(); }
    const t0 = performance.now() + 250, step = now => { const t = Math.max(0, Math.min(1, (now - t0) / 1300)); R.at(t * t * (3 - 2 * t)); paint(); if (t < 1) anim = requestAnimationFrame(step); }; R.at(0); paint(); anim = requestAnimationFrame(step);
  }
  function go(k) {
    if (!ready) return; cancelAnimationFrame(anim); R.at(1); const to = home(k), from = cam; if (calm.matches) { cam = to; return paint(); }
    const t0 = performance.now(), step = now => {
      const t = Math.min(1, (now - t0) / 420), s = t * t * (3 - 2 * t); let b = mix(from.axes.b, to.axes.b, s), u = mix(from.axes.u, to.axes.u, s); if (Math.hypot(...b) < .05) { b = to.axes.b; u = to.axes.u; } if (Math.hypot(...cross(u, b)) < .05) u = to.axes.u;
      cam = t < 1 ? { axes: basis(b, u), target: mix(from.target, to.target, s), dist: from.dist + (to.dist - from.dist) * s } : to; paint(); if (t < 1) anim = requestAnimationFrame(step);
    }; anim = requestAnimationFrame(step);
  }
  function tools(p) {
    bar.textContent = ''; if (!gl) return; for (const [k, t] of p.viewList) bar.append(button(t, () => go(k)));
    bar.append(button('再擺一次', () => { if (ready) play(); })); const s = button('皮膚', () => { skin = !skin; s.setAttribute('aria-pressed', skin); paint(); }); s.setAttribute('aria-pressed', skin); bar.append(s);
  }
  function info(p) {
    right.textContent = ''; const f = p.film; if (p.warn) right.append(el('p', 'ps-warn', p.warn));
    if (f && f.src) {
      const fig = el('figure', 'ps-film'), im = el('img'), tags = el('div'); im.src = dir + f.src; im.width = f.w; im.height = f.h; im.alt = p.name + '的電腦模擬片，不是真的 X 光片';
      for (const l of f.labels) { const s = el('span', 'ps-t', l.t); s.style.left = l.x * 100 + '%'; s.style.top = l.y * 100 + '%'; if (l.side) s.dataset.s = l.side; tags.append(s); }
      const wrap = el('div', 'ps-pic'), nb = button('標出名稱', () => { names = !names; nb.setAttribute('aria-pressed', names); tags.hidden = !names; }); wrap.append(im, tags); nb.setAttribute('aria-pressed', names); tags.hidden = !names;
      const cap = el('figcaption', '', '電腦模擬，不是真的 X 光片。方向和從球管看一樣。'); cap.append(nb); fig.append(wrap, cap); right.append(fig);
    } else if (f && f.why) right.append(el('p', 'ps-why', '這個擺位沒有放模擬片：' + f.why));
    const txt = el('div', 'ps-txt'); txt.append(el('h2', '', p.name)); const dl = el('dl'); for (const [k, v] of p.facts) dl.append(el('dt', '', k), el('dd', '', v)); txt.append(dl);
    if (p.questions.length) { txt.append(el('h3', '', '考過的題目')); const ul = el('ul', 'ps-q'); for (const q of p.questions) { const li = el('li'); if (data.questionUrl) { const a = el('a', '', q[1]); a.href = data.questionUrl.replace('{id}', q[0]); li.append(a); } else li.textContent = q[1]; ul.append(li); } txt.append(ul); }
    const more = el('details'); more.append(el('summary', '', '依據和還不準的地方'), ...p.basis.map(b => el('p', '', b)), ...p.limits.map(b => el('p', '', b))); txt.append(more); right.append(txt);
  }

  const size = () => [stage.clientWidth || 1, stage.clientHeight || 1];
  function scale(k) { if (!ready) return; const f = fit(pos, ...size()); cam.dist = Math.max(f * .13, Math.min(f * 1.6, cam.dist * k)); if (k < 1) aim(Math.min(.35, (1 - k) * 1.8)); paint(); }
  const aim = k => { cam.target = mix(cam.target, pos.beam.at, k); }; /* 放大時畫面中心慢慢移到重點 */
  const roll = a => { const { u, b } = cam.axes; cam.axes = basis(b, turn(u, b, a)); }; /* 畫面在螢幕平面上轉；a 是順時針的弧度 */
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), DEAD = 10 * Math.PI / 180; /* 兩指轉不到 10° 不算扭轉，單純縮放才不會歪 */
  const paint = () => { if (!raf) raf = requestAnimationFrame(frame); };
  function frame() {
    raf = 0; if (!ready || !cam || gl.isContextLost()) return;
    const [w, h] = size(), q = Math.min(2, window.devicePixelRatio || 1), W = Math.round(w * q), H = Math.round(h * q); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    R.render(cam, W, H, skin); const M = R.matrix(cam, w, h), F = R.info(), endOn = Math.abs(dot(cam.axes.b, F.d)) > .985;
    const put = [];
    for (const l of labels) {
      const p = l.body ? apply(F.body, l.at) : l.at, k = M[3] * p[0] + M[7] * p[1] + M[11] * p[2] + M[15], x = ((M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12]) / k + 1) / 2 * w, y = (1 - (M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13]) / k) / 2 * h;
      l.e.hidden = (endOn && l.beam) || k <= 0 || x < -20 || x > w + 20 || y < 8 || y > h - 4;
      if (l.e.hidden) continue; const m = l.e.offsetWidth, d = l.side < 0 ? -m - 14 : l.side > 0 ? 8 : -m / 2, X = Math.max(4, Math.min(w - m - (y < 117 ? 60 : 4), x + d)); let Y = y - 11; /* 右上角留給放大、縮小按鈕 */
      for (let i = 0; i < 6; i++) { const o = put.find(o => X < o[0] + o[2] + 4 && o[0] < X + m + 4 && Math.abs(Y - o[1]) < 21); if (!o) break; Y = o[1] + 21; } /* 疊到別的字就往下讓 */
      put.push([X, Y, m]); l.e.style.transform = `translate(${X.toFixed(1)}px,${Y.toFixed(1)}px)`;
    }
  }
  /* 手指、滑鼠、鍵盤 */
  const P = new Map(); let pinch = 0, ang = 0, twist = 0; const seen = () => { hint.style.opacity = 0; };
  cv.addEventListener('pointerdown', e => { if (!ready) return; cancelAnimationFrame(anim); R.at(1); paint(); try { cv.setPointerCapture(e.pointerId); } catch (x) { /* 抓不到也照樣能轉 */ } P.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; twist = 0; seen(); });
  cv.addEventListener('pointermove', e => {
    const o = P.get(e.pointerId); if (!o || !ready) return; const n = [e.clientX, e.clientY], dx = n[0] - o[0], dy = n[1] - o[1]; P.set(e.pointerId, n); const { u, r, b } = cam.axes;
    if (P.size === 1 && e.shiftKey) { const q = cv.getBoundingClientRect(), cx = q.left + q.width / 2, cy = q.top + q.height / 2; roll(wrap(Math.atan2(n[1] - cy, n[0] - cx) - Math.atan2(o[1] - cy, o[0] - cx))); paint(); }
    else if (P.size === 1) { const k = 3.4 / Math.min(...size()); cam.axes = basis(turn(turn(b, u, -dx * k), r, -dy * k), turn(u, r, -dy * k)); paint(); }
    else if (P.size === 2) { const [a, c] = [...P.values()], d = Math.hypot(a[0] - c[0], a[1] - c[1]), g = Math.atan2(c[1] - a[1], c[0] - a[0]); if (pinch) { scale(pinch / d);
        const was = twist; twist += wrap(g - ang); const over = x => Math.sign(x) * Math.max(0, Math.abs(x) - DEAD); if (over(twist) !== over(was)) roll(over(twist) - over(was)); const m = cam.dist * Math.tan(FOV / 2) / size()[1]; cam.target = add(add(cam.target, r, -dx * m), u, dy * m); } pinch = d; ang = g; paint(); }
  });
  const up = e => { P.delete(e.pointerId); pinch = 0; twist = 0; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', e => { e.preventDefault(); seen(); scale(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * .004)); }, { passive: false });
  cv.addEventListener('keydown', e => { if (!ready) return; const s = .12, { u, r, b } = cam.axes, K = e.shiftKey ? 0 : { ArrowLeft: [u, s], ArrowRight: [u, -s], ArrowUp: [r, s], ArrowDown: [r, -s] }[e.key]; if (K) { cam.axes = basis(turn(b, ...K), turn(u, ...K)); paint(); } else if (e.shiftKey && /^Arrow(Left|Right)$/.test(e.key)) { roll(e.key === 'ArrowRight' ? s : -s); paint(); } else if (e.key === '+' || e.key === '=') scale(.85); else if (e.key === '-') scale(1.18); else return; e.preventDefault(); seen(); });
  cv.addEventListener('webglcontextlost', e => e.preventDefault()); cv.addEventListener('webglcontextrestored', async () => { R = new Renderer(gl); R.load(await meshes[pos.mesh], pos); R.at(1); paint(); });
  let last = 0; new ResizeObserver(() => { if (!pos) return; const f = fit(pos, ...size()); if (last && cam) cam.dist *= f / last; last = f; paint(); }).observe(stage);
  const fromHash = () => decodeURIComponent(location.hash.slice(1)); addEventListener('hashchange', () => { if (chips[fromHash()] && fromHash() !== pos.id) open(fromHash()); });
  await open(fromHash()); last = fit(pos, ...size()); return { open, camera: () => cam };
}
root.PositioningSim = { mount, Renderer, decode, look };
if (typeof module !== 'undefined') module.exports = root.PositioningSim;
})(typeof window !== 'undefined' ? window : globalThis);
