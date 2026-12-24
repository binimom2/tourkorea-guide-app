// 여권 사본 → 글자 읽기(브라우저 안) → 표. 사진과 결과는 이 탭의 메모리에만 있다.
(() => {
  const VERSION = '3';   // 고칠 때마다 올린다. 옛 페이지가 열려 있는지 눈으로 확인하려고 제목 옆에 보인다
  const $ = id => document.getElementById(id);
  $('ver').textContent = VERSION + '판';
  const COLS = [['family', '성'], ['first', '이름'], ['passport', '여권번호'], ['birth', '생년월일'], ['sex', '성별'], ['issue', '발급일'], ['expiry', '만료일']];
  // 입국카드_기본양식.xlsx 의 B~H 칸 순서. 직업은 여권에 없어 비워 두고, 국적은 표에는 없지만 양식에 필요해 넣는다
  const FORM = ['first', 'family', 'passport', 'nation', 'birth', null, 'sex'], FORM_ROWS = 30;
  const DATE = ['birth', 'issue', 'expiry'];
  const CDN = 'https://cdn.jsdelivr.net/npm/';
  const LIB = {
    ocr: [CDN + 'tesseract.js@5.1.1/dist/tesseract.min.js', 'sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F'],
    pdf: [CDN + 'pdfjs-dist@3.11.174/build/pdf.min.js', 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e'],
    xlsx: ['https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js', 'sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT'],
  };
  const loaded = {};
  const lib = k => loaded[k] ||= new Promise((res, rej) => {
    const s = Object.assign(document.createElement('script'), { src: LIB[k][0], integrity: LIB[k][1], crossOrigin: 'anonymous', onload: res });
    s.onerror = () => { delete loaded[k]; s.remove(); rej(new Error('lib')); };
    document.head.append(s);
  });

  // ───────── 글자 읽기 ─────────
  let workers = null;
  const getWorkers = () => workers ||= (async () => {
    await lib('ocr');
    const base = { workerPath: CDN + 'tesseract.js@5.1.1/dist/worker.min.js', corePath: CDN + 'tesseract.js-core@5.1.1' };
    const [eng, ocrb] = await Promise.all([
      Tesseract.createWorker('eng', 1, base),
      // 여권 아래 두 줄 전용 글꼴(OCR-B) 자료
      Tesseract.createWorker('ocrb', 1, { ...base, langPath: 'https://cdn.jsdelivr.net/gh/Shreeshrii/tessdata_ocrb@0daabbebc043922effa111711a5804467bf961d4', gzip: false }),
    ]);
    await ocrb.setParameters({ tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<', tessedit_pageseg_mode: '6' });
    return { eng, ocrb };
  })().catch(e => { workers = null; throw e; });

  function canvas(w, h) { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; }
  const mid = a => [...a].sort((x, y) => x - y)[a.length >> 1];
  const slope = ({ baseline: b }) => Math.atan2(b.y1 - b.y0, b.x1 - b.x0) * 180 / Math.PI;
  function turn(img, deg, long) {
    const k = Math.min(long / Math.max(img.width, img.height), 3), r = deg * Math.PI / 180, s = Math.abs(Math.sin(r)), o = Math.abs(Math.cos(r));
    const w = img.width * k, h = img.height * k, c = canvas(w * o + h * s, w * s + h * o), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.translate(c.width / 2, c.height / 2); g.rotate(deg * Math.PI / 180); g.drawImage(img, -w / 2, -h / 2, w, h);
    return c;
  }
  function crop(src, x0, y0, x1, y1, width, gray) {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(src.width, x1); y1 = Math.min(src.height, y1);
    const k = width / (x1 - x0), c = canvas(width, (y1 - y0) * k), g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    if (gray) g.filter = 'grayscale(1)';
    g.drawImage(src, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
    return c;
  }
  // 그림자·검은 여백이 섞여도 글자가 묻히지 않게, 주변 밝기로 나눠 바탕을 고르게 편다. size: 글자 높이쯤
  function flat(c, size) {
    const w = c.width, h = c.height, s = canvas(Math.max(2, w / size), Math.max(2, h / size)), b = canvas(w, h), g = c.getContext('2d'), bg = b.getContext('2d');
    for (const [to, from] of [[s, c], [b, s]]) { const x = to.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(from, 0, 0, to.width, to.height); }
    const im = g.getImageData(0, 0, w, h), p = im.data, q = bg.getImageData(0, 0, w, h).data;
    for (let i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = ((p[i] + 4) / (q[i] + 4) - .35) / .6 * 255;
    g.putImageData(im, 0, 0);
    return c;
  }
  const url = c => new Promise(r => c.toBlob(b => r(URL.createObjectURL(b)), 'image/jpeg', .88));
  async function ocr(w, c, psm) {
    if (psm) await w.setParameters({ tessedit_pageseg_mode: psm });
    return (await w.recognize(c)).data;
  }

  // 한 장에서 여권을 모두 찾는다. 옆으로 누운 사진은 돌려 가며 찾는다
  async function readPage(img) {
    const { eng, ocrb } = await getWorkers();
    let best = null;
    for (const deg of [0, 90, 270, 180]) {
      const { lines } = await ocr(eng, turn(img, deg, LONG), '11'), out = await passports(img, deg, lines);
      if (out.length) return out;
      const n = lines.reduce((a, l) => a + (l.confidence > 60 ? MRZ.tidy(l.text).length : 0), 0);
      if (!best || n > best.n) best = { n, deg, lines };
    }
    // 두 줄을 한 토막도 못 찾았으면 글자가 가장 잘 읽힌 방향에서 기울기를 펴고 다른 방식으로 한 번 더
    const tilts = best.lines.filter(l => l.confidence > 60 && MRZ.tidy(l.text).length >= 8).map(slope).filter(a => Math.abs(a) < 20);
    const deg = best.deg - (tilts.length ? mid(tilts) : 0);
    for (const [w, psm] of best.n ? [[ocrb, '11'], [eng, '3'], [eng, '6']] : []) {
      const out = await passports(img, deg, (await ocr(w, turn(img, deg, LONG), psm)).lines);
      if (out.length) return out;
    }
    return [{ f: {}, sure: {}, img: await url(turn(img, 0, 1600)) }];
  }

  const LONG = 2400;
  // 읽은 글줄에서 아래 두 줄의 토막을 찾아, 그 기울기만큼 바로 세우고 그 띠만 크게 다시 읽는다
  async function passports(img, deg, lines) {
    const { eng, ocrb } = await getWorkers();
    const p = lines.filter(l => MRZ.piece(l.text) && l.bbox.x1 - l.bbox.x0 > l.bbox.y1 - l.bbox.y0);
    if (!p.length) return [];
    const tilts = p.map(slope).filter(a => Math.abs(a) < 20), tilt = tilts.length ? mid(tilts) : 0, r = -tilt * Math.PI / 180;
    const from = turn(img, deg, LONG), page = turn(img, deg - tilt, LONG);
    const at = p.map(({ bbox: b }) => {   // 바로 세운 그림에서의 높이
      const x = (b.x0 + b.x1 - from.width) / 2, y = (b.y0 + b.y1 - from.height) / 2;
      return { y: x * Math.sin(r) + y * Math.cos(r) + page.height / 2, h: Math.max(12, b.y1 - b.y0 - (b.x1 - b.x0) * Math.abs(Math.sin(r))) };
    }).sort((a, b) => a.y - b.y);
    const groups = [];
    for (const a of at) { const g = groups.at(-1); if (g && a.y - g.at(-1).y < g[0].h * 5) g.push(a); else groups.push([a]); }

    const src = turn(img, deg - tilt, Math.max(LONG, img.width, img.height)), k = src.width / page.width, out = [];
    for (const g of groups) {
      const lh = mid(g.map(a => a.h)), top = Math.max(0, g[0].y - lh * 4), end = g.at(-1).y + lh * 4;
      let got = null;
      for (const [w, high] of [[ocrb, 34], [ocrb, 48], [eng, 40]]) {   // 읽는 방식·글자 크기를 바꿔 가며 검사 숫자가 다 맞을 때까지
        const strip = flat(crop(src, 0, top * k, src.width, end * k, Math.min(3600, page.width * high / lh), true), high * 1.2), z = strip.width / page.width;
        const ls = (await ocr(w, strip, '6')).lines, txt = ls.map(l => l.text);
        const map = b => ({ x0: b.x0 / z, x1: b.x1 / z, y0: b.y0 / z + top, y1: b.y1 / z + top });
        const hits = MRZ.find(txt).map(h => ({ r: MRZ.line2(txt[h.l2]), n: h.l1 >= 0 ? MRZ.line1(txt[h.l1]) : null, b2: map(ls[h.l2].bbox), b1: h.l1 >= 0 ? map(ls[h.l1].bbox) : null }));
        got ||= hits.map(h => ({ ...h, reads: [], names: [] }));
        if (!got.length) { got = null; continue; }
        for (const h of hits) {
          const t = got.find(x => Math.abs(x.b2.y0 - h.b2.y0) < lh * 2);
          if (t) { t.reads.push(h.r); if (h.n) { t.names.push(h.n); t.b1 ||= h.b1; } }
        }
        if (got.every(t => t.names.length && t.reads.some(x => x.score === 3) && t.reads.length > 1)) break;
      }
      for (const t of got || []) out.push(await detail(src, k, t));
    }
    // 같은 여권이 두 번 잡히면 하나만
    return out.filter((x, i) => out.findIndex(y => y.f.passport === x.f.passport) === i);
  }

  // 여권 한 개: 위쪽에 인쇄된 글자로 이름·여권번호를 맞춰 보고 발급일을 찾는다
  async function detail(src, k, { b2, b1, reads, names }) {
    const { eng } = await getWorkers();
    b1 ||= { ...b2, y0: b2.y0 - (b2.y1 - b2.y0) * 2 };
    const x0 = Math.min(b1.x0, b2.x0), x1 = Math.max(b1.x1, b2.x1), y0 = Math.min(b1.y0, b2.y0), y1 = Math.max(b1.y1, b2.y1), W = x1 - x0, lh = b2.y1 - b2.y0;
    const box = [x0 - W * .04, y1 - W * .8, x1 + W * .04, y1 + lh];
    const body = w => crop(src, box[0] * k, box[1] * k, box[2] * k, (y0 - lh * .1) * k, w, true);
    const texts = [];
    for (const [w, psm, f] of [[1700, '11'], [1700, '3', 1], [1900, '11', 1], [2300, '11', 1]]) texts.push((await ocr(eng, f ? flat(body(w), w / 28) : body(w), psm)).text);
    const good = v => !!v && MRZ.inText(v, texts), seen = no => texts.some(t => MRZ.tidy(t).includes(no));
    reads.sort((a, b) => b.score - a.score || seen(b.passport) - seen(a.passport));
    const r = reads.find(x => x.score >= 2 && seen(x.passport)) || reads[0];
    const pickDate = key => reads.find(x => x.ok[key]) || r;   // 날짜는 검사 숫자가 맞은 쪽
    const birth = pickDate('birth'), expiry = pickDate('expiry');
    const name = names.find(n => good(n.family) && good(n.first)) || names[0] || { family: '', first: '' };
    const iss = MRZ.issue(texts, birth.birth, expiry.expiry);
    return {
      f: { family: name.family, first: name.first, birth: birth.birth, passport: r.passport, issue: iss.date, expiry: expiry.expiry, nation: r.nation, sex: r.sex },
      sure: {
        family: good(name.family), first: good(name.first), birth: birth.ok.birth, passport: r.ok.passport || seen(r.passport), issue: iss.sure, expiry: expiry.ok.expiry,
        nation: names.some(n => n.nation === r.nation), sex: reads.length > 1 && reads.every(x => x.sex === r.sex),   // 검사 숫자가 없는 칸이라 두 번 읽어 같을 때만 믿는다
      },
      img: await url(crop(src, box[0] * k, box[1] * k, box[2] * k, box[3] * k, Math.min(1600, (box[2] - box[0]) * k))),
    };
  }
  async function* pages(file) {
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      await lib('pdf');
      pdfjsLib.GlobalWorkerOptions.workerSrc = CDN + 'pdfjs-dist@3.11.174/build/pdf.worker.min.js';
      const task = pdfjsLib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }), doc = await task.promise;
      try {
        for (let i = 1; i <= doc.numPages; i++) {
          const p = await doc.getPage(i), v0 = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: 3000 / Math.max(v0.width, v0.height) }), c = canvas(v.width, v.height);
          await p.render({ canvasContext: c.getContext('2d'), viewport: v }).promise;
          yield { img: c, name: doc.numPages > 1 ? `${file.name} ${i}쪽` : file.name };
        }
      } finally { task.destroy(); }
    } else {
      const img = await createImageBitmap(file);
      yield { img, name: file.name };
      img.close();
    }
  }

  // ───────── 표 ─────────
  let rows = [], sel = null, running = false;
  const queue = [];
  const say = t => { $('busy').textContent = t; };

  const valid = (k, v) => k === 'nation' ? /^[A-Z]{3}$/.test(v) : k === 'sex' ? /^[MF]$/.test(v) : !DATE.includes(k) || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v));
  const mark = (r, k) => !r.f[k] ? 'no' : !r.sure[k] || !valid(k, r.f[k]) || (k === 'passport' && rows.some(x => x !== r && x.f.passport === r.f.passport)) ? 'chk' : '';
  const paint = () => document.querySelectorAll('#rows tr').forEach((tr, i) => {
    tr.className = rows[i] === sel ? 'sel' : '';
    tr.cells[0].textContent = i + 1;
    tr.querySelectorAll('input').forEach((el, c) => { el.className = mark(rows[i], COLS[c][0]); });
  });
  function pick(r) {
    sel = r;
    if (r) { $('vname').textContent = r.name; $('vimg').src = r.img; }
    paint();
  }
  function make(r) {
      const tr = document.createElement('tr'), cell = (...n) => { const td = document.createElement('td'); td.append(...n); tr.append(td); };
      cell('');
      for (const [k, label] of COLS) {
        const el = Object.assign(document.createElement('input'), { value: r.f[k] || '', spellcheck: false, autocomplete: 'off' });
        el.setAttribute('aria-label', label);
        if (DATE.includes(k)) el.placeholder = '2020-01-31';
        el.oninput = () => { r.f[k] = el.value.trim(); r.sure[k] = true; paint(); };
        el.onchange = () => {   // 20200131 · 2020.1.31 로 적어도 맞춰 준다
          let v = el.value.trim();
          const m = DATE.includes(k) && (v.match(/^(\d{4})\D+(\d{1,2})\D+(\d{1,2})\D*$/) || v.match(/^(\d{4})(\d{2})(\d{2})$/));
          v = m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : v.toUpperCase();
          el.value = r.f[k] = v; paint();
        };
        cell(el);
      }
      const del = Object.assign(document.createElement('button'), { className: 'del', textContent: '삭제' });
      del.onclick = e => { e.stopPropagation(); URL.revokeObjectURL(r.img); const i = rows.indexOf(r); rows = rows.filter(x => x !== r); tr.remove(); if (sel === r) sel = rows[Math.min(i, rows.length - 1)] || null; draw(); };
      cell(del);
      tr.onclick = () => pick(r);
      tr.addEventListener('focusin', () => { if (sel !== r) pick(r); });
      return tr;
  }
  // 이미 있는 줄은 그대로 두고 새 줄만 붙인다 — 읽는 동안 고치던 칸이 끊기지 않게
  function draw() {
    for (const r of rows) if (!r.tr) $('rows').append(r.tr = make(r));
    $('work').hidden = !rows.length;
    $('count').textContent = `${rows.length}명`;
    pick(sel || rows[0] || null);
  }

  async function add(files) {
    queue.push(...files);
    if (running) return;
    running = true;
    const bad = [], miss = [];
    let done = 0;
    while (queue.length) {
      const file = queue.shift();
      const at = () => `${done + 1} / ${done + queue.length + 1} 읽는 중… ${file.name}`;
      say(workers ? at() : '글자 읽는 프로그램을 준비하는 중… 처음 한 번은 조금 걸립니다');
      try {
        await getWorkers();
        for await (const p of pages(file)) {
          say(at());
          for (const r of await readPage(p.img)) { rows.push({ ...r, name: p.name }); draw(); if (!r.f.passport) miss.push(p.name); }
        }
      } catch (e) {
        console.error(e);
        if (e.message === 'lib' || !workers) { queue.length = 0; bad.length = 0; bad.push('인터넷 연결을 확인하고 다시 올려 주세요.'); break; }
        bad.push(`열 수 없는 파일: ${file.name}`);
      }
      done++;
    }
    running = false;
    if (miss.length) bad.push(`여권을 찾지 못함: ${miss.join(', ')} — 여권 면만 잘라 캡처해서 Ctrl+V로 붙여 넣어 보세요.`);
    say(bad.length ? bad.join(' · ') : '다 읽었습니다. 색칠된 칸은 여권을 보고 확인해 주세요.');
  }

  $('file').onchange = e => { const f = [...e.target.files]; e.target.value = ''; add(f); };
  addEventListener('dragover', e => { e.preventDefault(); $('drop').classList.add('on'); });
  addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').classList.remove('on'); });
  addEventListener('drop', e => { e.preventDefault(); $('drop').classList.remove('on'); add([...e.dataTransfer.files]); });
  // 화면 캡처(Win+Shift+S)를 바로 붙여 넣기. 칸에 글자를 붙여 넣는 것은 그대로 둔다
  let shots = 0;
  addEventListener('paste', e => {
    const f = [...(e.clipboardData?.files || [])].filter(x => /^image\//.test(x.type) || /\.pdf$/i.test(x.name));
    if (!f.length || e.clipboardData.types.includes('text/plain')) return;
    e.preventDefault();
    add(f.map(x => /^image\.\w+$/.test(x.name) ? new File([x], `캡처 ${++shots}`, { type: x.type }) : x));
  });
  addEventListener('beforeunload', e => { if (rows.length) e.preventDefault(); });

  const table = () => [['번호', ...COLS.map(c => c[1])], ...rows.map((r, i) => [i + 1, ...COLS.map(([k]) => r.f[k] || '')])];
  // 못 읽었거나 확인할 칸이 남은 채로 넘기지 않게 알린다
  const left = (keys = COLS.map(c => c[0])) => { const n = rows.reduce((a, r) => a + keys.filter(k => mark(r, k)).length, 0); return n ? ` 확인할 칸이 ${n}개 남아 있습니다.` : ''; };
  $('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(table().map(r => r.join('\t')).join('\n')); say('복사했습니다. 엑셀에 붙여 넣으세요.' + left()); }
    catch { say('복사하지 못했습니다. 「엑셀 저장」을 써 주세요.'); }
  };
  $('form').onclick = async () => {
    try { await navigator.clipboard.writeText(rows.map(r => FORM.map(k => k ? r.f[k] || '' : '').join('\t')).join('\n')); }
    catch { say('복사하지 못했습니다. 다시 눌러 주세요.'); return; }
    const odd = rows.filter(r => r.f.nation !== 'KOR' || !r.sure.nation);   // 외국인이거나 국적이 확실하지 않은 손님
    say('복사했습니다. 입국카드 기본양식의 첫 손님 「이름」 칸(B3)에 붙여 넣고 직업을 적어 주세요.' + (rows.length > FORM_ROWS ? ` 양식은 ${FORM_ROWS}명까지라 나눠서 넣어야 합니다.` : '') + (odd.length ? ` 국적 칸 확인: ${odd.map(r => `${rows.indexOf(r) + 1}번(${r.f.nation || '빈칸'})`).join(', ')}.` : '') + left(FORM.filter(k => k && k !== 'nation')));
  };
  $('save').onclick = async () => {
    try { await lib('xlsx'); } catch { say('인터넷 연결을 확인하고 다시 눌러 주세요.'); return; }
    const ws = XLSX.utils.aoa_to_sheet(table()), wb = XLSX.utils.book_new();
    ws['!cols'] = [6, 14, 22, 14, 13, 7, 13, 13].map(wch => ({ wch }));
    XLSX.utils.book_append_sheet(wb, ws, 'APIS');
    const d = new Date(), p = n => String(n).padStart(2, '0');
    XLSX.writeFile(wb, `APIS_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${rows.length}명.xlsx`);
    say('엑셀로 저장했습니다.' + left());
  };
  $('clear').onclick = () => {
    if (!confirm('올린 여권을 모두 지울까요?')) return;
    rows.forEach(r => URL.revokeObjectURL(r.img)); rows = []; sel = null; queue.length = 0; $('rows').replaceChildren(); $('vimg').removeAttribute('src'); draw(); say('');
  };
  $('vimg').onclick = () => { $('bigimg').src = $('vimg').src; $('big').showModal(); };
  $('big').onclick = () => $('big').close();
})();
