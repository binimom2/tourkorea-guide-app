// 여권 사본 → 글자 읽기(브라우저 안) → 표. 사진과 결과는 이 탭의 메모리에만 있다.
(() => {
  const $ = id => document.getElementById(id);
  const COLS = [['family', '성'], ['first', '이름'], ['birth', '생년월일'], ['passport', '여권번호'], ['issue', '발급일'], ['expiry', '만료일']];
  const EXTRA = [['nation', '국적'], ['sex', '성별']], ALL = [...COLS, ...EXTRA];   // 입국카드용 복사에만 쓴다
  // 입국카드_기본양식.xlsx 의 B~H 칸 순서. 직업은 여권에 없어 비워 둔다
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
  // 긴 글줄(아래 두 줄 후보)의 기울기. 0.4도 미만이거나 글줄이 없으면 0
  function tiltOf(lines) {
    const a = lines.filter(l => MRZ.tidy(l.text).length >= 28 && l.baseline.x1 - l.baseline.x0 > 300)
      .map(({ baseline: b }) => Math.atan2(b.y1 - b.y0, b.x1 - b.x0) * 180 / Math.PI).sort((x, y) => x - y);
    const t = a.length ? a[a.length >> 1] : 0;
    return Math.abs(t) >= .4 && Math.abs(t) < 20 ? t : 0;
  }
  // 바로 세우려면 시계 방향으로 몇 도 돌려야 하나
  function quarter(lines, h) {
    if (!h || h.l1 < 0) return 0;
    const a = lines[h.l1].bbox, b = lines[h.l2].bbox;
    if (b.x1 - b.x0 > b.y1 - b.y0) return b.y0 + b.y1 < a.y0 + a.y1 ? 180 : 0;
    return b.x0 + b.x1 < a.x0 + a.x1 ? 270 : 90;
  }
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
  const url = c => new Promise(r => c.toBlob(b => r(URL.createObjectURL(b)), 'image/jpeg', .88));
  async function ocr(w, c, psm) {
    if (psm) await w.setParameters({ tessedit_pageseg_mode: psm });
    return (await w.recognize(c)).data;
  }

  // 한 장에서 여권을 모두 찾는다. 옆으로 누운 사진은 돌려 가며 찾는다
  async function readPage(img) {
    const { eng, ocrb } = await getWorkers();
    for (let [deg, psm] of [[0, '3'], [90, '3'], [270, '3'], [180, '3'], [0, '11'], [90, '11'], [270, '11'], [180, '11']]) {
      let page = turn(img, deg, 2400), { lines } = await ocr(eng, page, psm), txt = lines.map(l => l.text), hits = MRZ.find(txt);
      // 누운 사진인데도 아래 두 줄만은 읽히는 때가 있다 → 두 줄의 위치로 방향을 알아내 바로 돌린다
      const q = quarter(lines, hits[0]);
      if (q) {
        deg = (deg + q) % 360; page = turn(img, deg, 2400);
        lines = (await ocr(eng, page, psm)).lines; txt = lines.map(l => l.text); hits = MRZ.find(txt);
      }
      // 비스듬한 사진은 아래 두 줄의 기울기만큼 바로 세워 다시 읽는다
      const tilt = tiltOf(lines);
      if (tilt) {
        const page2 = turn(img, deg - tilt, 2400), l2 = (await ocr(eng, page2, psm)).lines, t2 = l2.map(l => l.text), h2 = MRZ.find(t2);
        if (h2.length >= hits.length && h2.length) { deg -= tilt; page = page2; lines = l2; txt = t2; hits = h2; }
      }
      if (!hits.length) continue;
      const out = [];
      for (const h of hits) {
        const b2 = lines[h.l2].bbox, b1 = h.l1 >= 0 ? lines[h.l1].bbox : { ...b2, y0: b2.y0 - (b2.y1 - b2.y0) * 2 };
        const x0 = Math.min(b1.x0, b2.x0), x1 = Math.max(b1.x1, b2.x1), y0 = Math.min(b1.y0, b2.y0), y1 = Math.max(b1.y1, b2.y1), W = x1 - x0, lh = b2.y1 - b2.y0;
        const box = [x0 - W * .04, y1 - W * .8, x1 + W * .04, y1 + lh], src = turn(img, deg, Math.max(img.width, img.height)), k = src.width / page.width;
        const strip = crop(src, (x0 - W * .02) * k, (y0 - lh * .6) * k, (x1 + W * .02) * k, (y1 + lh * .6) * k, 1500, true);
        const m = (await ocr(ocrb, strip)).lines.map(l => l.text);
        const reads = [...m, txt[h.l2]].map(MRZ.line2).filter(Boolean).sort((a, b) => b.score - a.score);
        const names = [...m, txt[h.l1] || ''].map(MRZ.line1).filter(Boolean);
        const body = crop(src, box[0] * k, box[1] * k, box[2] * k, (y0 - lh * .2) * k, 1700, true), body2 = crop(body, 0, 0, body.width, body.height, 2300);
        const texts = [(await ocr(eng, body, '3')).text, (await ocr(eng, body, '11')).text, (await ocr(eng, body2, '11')).text];
        const r = reads[0], good = v => v && MRZ.inText(v, texts);
        const name = names.find(n => good(n.family) && good(n.first)) || names[0] || { family: '', first: '' };
        const iss = MRZ.issue(texts, r.birth, r.expiry);
        const f = { family: name.family, first: name.first, birth: r.birth, passport: r.passport, issue: iss.date, expiry: r.expiry, nation: r.nation, sex: r.sex };
        const sure = { family: good(name.family), first: good(name.first), birth: r.ok.birth, passport: r.ok.passport, issue: iss.sure, expiry: r.ok.expiry,
          nation: names.some(n => n.nation === r.nation), sex: reads.length > 1 && reads.every(x => x.sex === r.sex) };   // 검사 숫자가 없는 칸이라 두 번 읽어 같을 때만 믿는다
        out.push({ f, sure, img: await url(crop(src, box[0] * k, box[1] * k, box[2] * k, box[3] * k, Math.min(1600, (box[2] - box[0]) * k))) });
      }
      return out;
    }
    return [{ f: {}, sure: {}, img: await url(turn(img, 0, 1600)) }];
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
    tr.querySelectorAll('input').forEach((el, c) => { el.className = mark(rows[i], ALL[c][0]); });
  });
  function pick(r) {
    sel = r;
    if (r) { $('vname').textContent = r.name; $('vimg').src = r.img; }
    paint();
  }
  function make(r) {
      const tr = document.createElement('tr'), cell = (...n) => { const td = document.createElement('td'); td.append(...n); tr.append(td); };
      cell('');
      for (const [k, label] of ALL) {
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
    const bad = [];
    let done = 0;
    while (queue.length) {
      const file = queue.shift();
      const at = () => `${done + 1} / ${done + queue.length + 1} 읽는 중… ${file.name}`;
      say(workers ? at() : '글자 읽는 프로그램을 준비하는 중… 처음 한 번은 조금 걸립니다');
      try {
        await getWorkers();
        for await (const p of pages(file)) {
          say(at());
          for (const r of await readPage(p.img)) { rows.push({ ...r, name: p.name }); draw(); }
        }
      } catch (e) {
        console.error(e);
        if (e.message === 'lib' || !workers) { queue.length = 0; bad.length = 0; bad.push('인터넷 연결을 확인하고 다시 올려 주세요.'); break; }
        bad.push(`열 수 없는 파일: ${file.name}`);
      }
      done++;
    }
    running = false;
    say(bad.length ? bad.join(' · ') : '다 읽었습니다. 색칠된 칸은 여권을 보고 확인해 주세요.');
  }

  $('file').onchange = e => { const f = [...e.target.files]; e.target.value = ''; add(f); };
  addEventListener('dragover', e => { e.preventDefault(); $('drop').classList.add('on'); });
  addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').classList.remove('on'); });
  addEventListener('drop', e => { e.preventDefault(); $('drop').classList.remove('on'); add([...e.dataTransfer.files]); });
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
    say('복사했습니다. 입국카드 기본양식의 첫 손님 「이름」 칸(B3)에 붙여 넣고 직업을 적어 주세요.' + (rows.length > FORM_ROWS ? ` 양식은 ${FORM_ROWS}명까지라 나눠서 넣어야 합니다.` : '') + left(FORM.filter(Boolean)));
  };
  $('save').onclick = async () => {
    try { await lib('xlsx'); } catch { say('인터넷 연결을 확인하고 다시 눌러 주세요.'); return; }
    const ws = XLSX.utils.aoa_to_sheet(table()), wb = XLSX.utils.book_new();
    ws['!cols'] = [6, 14, 22, 13, 14, 13, 13].map(wch => ({ wch }));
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
