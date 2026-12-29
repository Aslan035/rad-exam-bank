// Draws one question (stem, figure, options, answer, explanation) onto a canvas and returns a PNG Blob.
// No external library, so it works offline and on iPad Safari.
(function () {
  const W = 1080, PAD = 48, FONT = '"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif';

  function wrap(ctx, text, maxW) {
    const lines = [];
    for (const para of String(text).split('\n')) {
      let line = '';
      for (const ch of para) {
        const test = line + ch;
        if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = ch; }
        else line = test;
      }
      lines.push(line);
    }
    return lines;
  }

  function loadImg(src) {
    return new Promise((res) => {
      if (!src) return res(null);
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => res(null);
      im.src = src;
    });
  }

  // Build a list of draw ops first so we know the height, then draw.
  async function renderItem(item) {
    const meas = document.createElement('canvas').getContext('2d');
    const ops = []; let y = PAD;
    const block = (text, size, weight, color, gapAfter, indent = 0) => {
      meas.font = `${weight} ${size}px ${FONT}`;
      const lh = Math.round(size * 1.55);
      for (const ln of wrap(meas, text, W - PAD * 2 - indent)) {
        ops.push({ t: 'text', text: ln, x: PAD + indent, y, size, weight, color }); y += lh;
      }
      y += gapAfter;
    };
    block(`${item.year} 年第${item.exam === 1 ? '一' : '二'}次　${item.subject}　第 ${item.no} 題`, 24, 400, '#5b6475', 10);
    block(item.question, 32, 700, '#1d2433', 14);
    const img = await loadImg(item.figure);
    if (img) {
      const maxW = W - PAD * 2, scale = Math.min(1, maxW / img.width, 600 / img.height);
      const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
      ops.push({ t: 'img', img, x: PAD, y, w, h }); y += h + 16;
    }
    // 官方答案可能是 "A"、"B/D"、"A/D/AD"、"一律給分"：每個給分的選項都標綠
    const acc = item.answer === '一律給分' ? 'ABCD' : String(item.answer).replace(/[^A-D]/g, '');
    for (const k of ['A', 'B', 'C', 'D']) {
      const ok = acc.includes(k);
      block(`${k}. ${item.options[k]}`, 28, ok ? 700 : 400, ok ? '#1e8a4c' : '#1d2433', 4, 8);
    }
    y += 12;
    ops.push({ t: 'line', y }); y += 20;
    block(`官方答案：${item.answer}${item.answer_note ? '（' + item.answer_note + '）' : ''}`, 30, 700, '#1e8a4c', 10);
    for (const s of item.explanation) {
      if (s.label === '答案') continue;
      block(`【${s.label}】`, 26, 700, '#1b6fd1', 2);
      block(s.text, 27, 400, '#1d2433', 12, 8);
    }
    const expImg = await loadImg(item.exp_figure && item.exp_figure.src);
    if (expImg) { // 圖裡有小字，用整個內容寬度，不套題目附圖的 600 高度上限
      const w = W - PAD * 2, h = Math.round(expImg.height * w / expImg.width);
      ops.push({ t: 'img', img: expImg, x: PAD, y, w, h }); y += h + 16;
    }
    if (item.doubt) block(`待確認：${item.doubt}`, 24, 400, '#b26a00', 10);
    block('資料來源：考選部考畢試題（試題與答案）；解析由作者整理，AI 協助撰寫與驗證，僅供讀書參考。', 20, 400, '#8a93a3', 0);
    const H = y + PAD;

    const c = document.createElement('canvas');
    const dpr = 1; // keep file size modest; W is already large
    c.width = W * dpr; c.height = H * dpr;
    const ctx = c.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'top';
    for (const o of ops) {
      if (o.t === 'text') { ctx.font = `${o.weight} ${o.size}px ${FONT}`; ctx.fillStyle = o.color; ctx.fillText(o.text, o.x, o.y); }
      else if (o.t === 'img') { ctx.drawImage(o.img, o.x, o.y, o.w, o.h); ctx.strokeStyle = '#d9dee7'; ctx.strokeRect(o.x, o.y, o.w, o.h); }
      else if (o.t === 'line') { ctx.strokeStyle = '#d9dee7'; ctx.setLineDash([8, 6]); ctx.beginPath(); ctx.moveTo(PAD, o.y); ctx.lineTo(W - PAD, o.y); ctx.stroke(); ctx.setLineDash([]); }
    }
    return new Promise((res) => c.toBlob((b) => res(b), 'image/png'));
  }

  window.renderItemPng = renderItem;
})();
