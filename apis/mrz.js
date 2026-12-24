// 여권 아래 두 줄(MRZ) 해석 · 발급일 찾기. 화면과 무관한 계산만 둔다.
(() => {
  const WEIGHT = [7, 3, 1];
  const val = c => c === '<' ? 0 : c >= 'A' ? c.charCodeAt(0) - 55 : +c;
  // 국제 표준 검사 숫자 — 한 글자만 잘못 읽어도 대부분 걸러진다
  const check = s => String([...s].reduce((a, c, i) => a + val(c) * WEIGHT[i % 3], 0) % 10);

  const TO_DIGIT = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', J: '1', Z: '2', A: '4', S: '5', G: '6', T: '7', B: '8' };
  const TO_LETTER = { 0: 'O', 1: 'I', 2: 'Z', 4: 'A', 5: 'S', 6: 'G', 8: 'B' };
  const digits = s => s.replace(/[A-Z]/g, c => TO_DIGIT[c] || c);
  const letters = s => s.replace(/\d/g, c => TO_LETTER[c] || c);
  const tidy = s => String(s || '').toUpperCase().replace(/[«‹]/g, '<').replace(/[^A-Z0-9<]/g, '');

  // 여권번호는 글자와 숫자가 섞인다(M123A4567) → 헷갈리는 글자를 바꿔 가며 검사 숫자가 맞는 것이 하나뿐일 때만 고친다
  function fixNumber(raw, cd) {
    if (check(raw) === cd) return { no: raw, ok: true };
    const korean = /^[A-Z]\d{3}[A-Z\d]\d{4}$/;   // 한국 여권: M12345678 · M123A4567
    const alt = c => [c, TO_DIGIT[c], ...({ 0: 'OQD', 1: 'IL', 7: 'T' }[c] || TO_LETTER[c] || '')].filter(Boolean);
    const hits = new Set();
    for (let i = 0; i < raw.length; i++) for (const c of alt(raw[i]).slice(1)) {
      const t = raw.slice(0, i) + c + raw.slice(i + 1);
      if (check(t) === cd) hits.add(t);
    }
    const kr = [...hits].filter(t => korean.test(t)), one = hits.size === 1 ? [...hits] : kr;
    return { no: one.length === 1 ? one[0] : raw, ok: false };   // 고친 번호는 반드시 사람이 확인하게 둔다
  }

  const iso = (y, m, d) => {
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : '';
  };
  function yymmdd(s, birth, now = new Date()) {
    if (!/^\d{6}$/.test(s)) return '';
    const yy = +s.slice(0, 2), c = now.getUTCFullYear() % 100;
    return iso((birth && yy > c ? 1900 : 2000) + yy, +s.slice(2, 4), +s.slice(4, 6));
  }

  // 둘째 줄: 여권번호9 검사1 국적3 생년월일6 검사1 성별1 만료일6 검사1
  function line2(text) {
    const s = tidy(text);
    let best = null;
    for (let i = 0; i + 28 <= s.length && i <= 12; i++) {
      const t = s.slice(i), sex = t[20];
      if (!/[MFX<]/.test(sex)) continue;
      const b = digits(t.slice(13, 19)), bc = digits(t[19]), e = digits(t.slice(21, 27)), ec = digits(t[27]), nc = digits(t[9]);
      if (!/^\d{6}$/.test(b) || !/^\d{6}$/.test(e)) continue;
      const n = fixNumber(t.slice(0, 9), nc);
      const r = {
        passport: n.no.replace(/</g, ''), birth: yymmdd(b, true), expiry: yymmdd(e, false), nation: nationOf(t.slice(10, 13)), sex: /[MF]/.test(sex) ? sex : '',
        ok: { passport: n.ok, birth: check(b) === bc, expiry: check(e) === ec },
      };
      r.ok.birth &&= !!r.birth; r.ok.expiry &&= !!r.expiry;
      r.score = r.ok.passport + r.ok.birth + r.ok.expiry;
      if (!best || r.score > best.score) best = r;
    }
    return best && best.score ? best : null;
  }

  // 독일만 한 글자(D)로 적는다
  const nationOf = s => letters(s).replace(/</g, '').replace(/^D$/, 'DEU');

  // 첫 줄: P<KOR성<<이름<<<<
  function line1(text) {
    const s = tidy(text), k = s.search(/P[A-Z0-9<][A-Z0-9<]{3}[A-Z]/);
    if (k < 0 || k > 6 || !s.includes('<<')) return null;
    const [a, b] = letters(s.slice(k + 5)).split(/<<+/);
    // 빈칸 표시 「<<<<」를 KKKK·LLLL·CCCC로 잘못 읽은 꼬리는 잘라낸다
    const name = v => (v || '').replace(/[KLC<]*(KKK|LLL|CCC).*$/, '').replace(/</g, ' ').trim();
    return name(a) ? { family: name(a), first: name(b), nation: nationOf(s.slice(k + 2, k + 5)) } : null;
  }

  // 글줄 목록 → 여권별 { l1, l2 } (글줄 번호)
  function find(lines) {
    const out = [];
    lines.forEach((t, i) => {
      const r = line2(t);   // 첫 줄이 검사 숫자 두 개를 우연히 맞힐 일은 없다
      if (!r || r.score < 2) return;
      let j = i - 1;
      while (j >= 0 && j >= i - 3 && !line1(lines[j])) j--;
      out.push({ l1: j >= 0 && j >= i - 3 ? j : -1, l2: i });
    });
    return out;
  }

  // 비스듬하거나 휜 사진에서는 두 줄이 토막 나서 읽힌다 → 두 줄의 일부로 보이는 토막
  const piece = text => {
    const s = tidy(text);
    return s.length >= 8 && /<<|^P[A-Z<][A-Z]{3}[A-Z]{2,}<|[A-Z][A-Z0][A-Z]\d{6}|[MF]\d{7}/.test(s);
  };

  const MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, '5EP': 9, OCT: 10, '0CT': 10, NOV: 11, N0V: 11, DEC: 12 };
  function dates(text) {
    const t = String(text).toUpperCase(), out = [];
    const year = s => +s.replace(/O/g, '0');
    const add = (y, m, d) => { const v = y > 1900 && y < 2100 && iso(y, m, d); if (v) out.push(v); };
    // 「15 1월/JAN 2020」 — 한글은 깨져 읽히므로 날짜와 영문 달 사이의 몇 글자는 넘긴다
    for (const m of t.matchAll(/(?<![\dA-Z])([0-3O]?[\dO])(?![\dO])[^\n]{0,9}?(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|[S5]EP|[O0]CT|N[O0]V|DEC)[A-Z]{0,6}[^\n\dA-Z]{0,4}([12][\dO]{3})(?!\d)/g))
      add(year(m[3]), MON[m[2]], +m[1].replace(/O/g, '0'));
    for (const m of t.matchAll(/(?<!\d)(\d{1,2})\s?([.\/ -])\s?(\d{1,2})\s?\2\s?((?:19|20)\d{2})(?!\d)/g)) add(+m[4], +m[3], +m[1]);
    for (const m of t.matchAll(/(?<!\d)((?:19|20)\d{2})\s?([.\/ -])\s?(\d{1,2})\s?\2\s?(\d{1,2})(?!\d)/g)) add(+m[1], +m[3], +m[4]);
    return out;
  }

  // 발급일은 아래 두 줄에 없다 → 위쪽 글자에서 읽은 날짜 중 생년월일·만료일이 아니고 여권 기간에 맞는 것
  // sure: 만료일과 딱 5년·10년 차이(하루 차이까지)일 때만 참
  function issue(texts, birth, expiry, today = new Date().toISOString().slice(0, 10)) {
    const cnt = {};
    for (const t of texts) for (const d of new Set(dates(t))) {
      if (d === birth || d === expiry || d > today || (birth && d < birth)) continue;
      if (expiry && (d >= expiry || Date.parse(expiry) - Date.parse(d) > 3750 * 864e5)) continue;
      cnt[d] = (cnt[d] || 0) + 1;
    }
    const term = d => expiry && [5, 10].some(y => {
      const e = new Date(d); e.setUTCFullYear(e.getUTCFullYear() + y);
      return Math.abs(e - Date.parse(expiry)) <= 864e5;
    });
    const all = Object.keys(cnt), full = all.filter(term);
    if (full.length === 1) return { date: full[0], sure: true };
    const top = Math.max(...Object.values(cnt)), best = all.filter(d => cnt[d] === top);
    return best.length === 1 ? { date: best[0], sure: false } : { date: '', sure: false };
  }

  // 위쪽에 인쇄된 이름과 글자 전체가 같은지(앞뒤에 다른 글자가 붙으면 다른 이름) — 띄어쓰기 차이는 봐준다
  const inText = (name, texts) => {
    const n = name.replace(/[^A-Z]/g, '');
    if (!n) return false;
    const re = new RegExp(`(?<![A-Z])${[...n].join('[ -]?')}(?![A-Z])`);
    return texts.some(t => re.test(t.toUpperCase()));
  };

  globalThis.MRZ = { check, tidy, line1, line2, find, piece, dates, issue, inText };
})();
