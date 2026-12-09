/* ledger_core.js — 더존 엑셀 해석(순수 함수). 화면/네트워크와 무관하게 테스트 가능 */
(function (root) {
  'use strict';

  const norm = s => String(s == null ? '' : s).replace(/\s+/g, '').replace(/[()（）\[\]·.:]/g, '').toLowerCase();

  // '=' 로 시작하는 별칭은 완전 일치만 허용
  const VOUCHER_FIELDS = [
    { key: 'date', label: '일자', required: true, aliases: ['일자', '전표일자', '회계일자', '거래일자', '전표일', '날짜'] },
    { key: 'voucher_no', label: '전표번호', aliases: ['전표번호', '=번호', '=no', '=전표no', '결의번호', '=결의no', '=기표번호'] },
    { key: 'line_no', label: '순번', aliases: ['=순번', '=행번', '=라인', '=seq', '=행', '라인번호'] },
    { key: 'account_code', label: '계정코드', required: true, aliases: ['계정코드', '계정과목코드', '과목코드', '=코드', '=계정번호'] },
    { key: 'account_name', label: '계정과목', aliases: ['=계정과목', '계정과목명', '계정명', '=과목', '=과목명', '=계정'] },
    { key: 'debit', label: '차변 금액', aliases: ['=차변', '차변금액', '=차변금'] },
    { key: 'credit', label: '대변 금액', aliases: ['=대변', '대변금액', '=대변금'] },
    { key: 'side', label: '차/대 구분(차변·대변 열이 없을 때)', aliases: ['=구분', '차대구분', '=차대'] },
    { key: 'amount', label: '금액(차변·대변 열이 없을 때)', aliases: ['=금액', '=전표금액'] },
    { key: 'partner_code', label: '거래처코드', aliases: ['거래처코드', '거래처번호'] },
    { key: 'partner_name', label: '거래처', aliases: ['=거래처', '거래처명', '=거래처이름', '=상호'] },
    { key: 'dept_code', label: '부서/사업장 코드', aliases: ['부서코드', '사업장코드', '지사코드', '지점코드'] },
    { key: 'dept_name', label: '부서/사업장', aliases: ['=부서', '부서명', '=사업장', '사업장명', '=지점', '지점명', '=지사', '지사명'] },
    { key: 'summary', label: '적요', aliases: ['=적요', '적요명', '=내용'] },
  ];

  const BALANCE_FIELDS = [
    { key: 'account_code', label: '계정코드', aliases: ['계정코드', '계정과목코드', '과목코드', '=코드'] },
    { key: 'account_name', label: '계정과목', required: true, aliases: ['=계정과목', '계정과목명', '계정명', '=과목', '=과목명', '=계정'] },
    { key: 'debit_balance', label: '차변 잔액', aliases: ['차변잔액', '차변잔', '=차변'] },
    { key: 'credit_balance', label: '대변 잔액', aliases: ['대변잔액', '대변잔', '=대변'] },
    { key: 'balance', label: '잔액(차·대 구분 열이 없을 때)', aliases: ['=잔액', '=기말잔액', '=당기잔액'] },
  ];

  const GENERIC = new Set(['잔액', '합계', '금액', '누계', '계', '당기', '전기', '이월']);

  function buildLabels(rows, h) {
    const header = rows[h] || [];
    const group = h > 0 ? (rows[h - 1] || []) : [];
    const labels = [];
    let lastGroup = '';
    const width = Math.max(header.length, group.length);
    for (let c = 0; c < width; c++) {
      const g = String(group[c] == null ? '' : group[c]).trim();
      if (g) lastGroup = g;
      const own = String(header[c] == null ? '' : header[c]).trim();
      if (!own) { labels.push(''); continue; }
      labels.push(GENERIC.has(norm(own)) && lastGroup ? lastGroup + own : own);
    }
    return labels;
  }

  function matchScore(label, alias) {
    const l = norm(label);
    if (!l) return 0;
    if (alias[0] === '=') return l === norm(alias.slice(1)) ? 1000 : 0;
    const a = norm(alias);
    if (l === a) return 1000;
    return l.includes(a) ? a.length : 0;
  }

  function autoMap(labels, fields) {
    const cands = [];
    fields.forEach(f => {
      labels.forEach((lab, c) => {
        let best = 0;
        f.aliases.forEach(al => { best = Math.max(best, matchScore(lab, al)); });
        if (best > 0) cands.push({ key: f.key, c, score: best });
      });
    });
    cands.sort((a, b) => b.score - a.score || a.c - b.c);
    const mapping = {};
    const usedCol = new Set();
    cands.forEach(x => {
      if (mapping[x.key] === undefined && !usedCol.has(x.c)) { mapping[x.key] = x.c; usedCol.add(x.c); }
    });
    fields.forEach(f => { if (mapping[f.key] === undefined) mapping[f.key] = -1; });
    return mapping;
  }

  // 제목줄 위치 추정: 별칭이 가장 많이 맞는 행
  function detectHeader(rows, fields) {
    let bestRow = 0, bestScore = -1;
    const limit = Math.min(rows.length, 25);
    for (let h = 0; h < limit; h++) {
      const labels = buildLabels(rows, h);
      const m = autoMap(labels, fields);
      const hit = fields.filter(f => m[f.key] >= 0).length;
      const req = fields.filter(f => f.required && m[f.key] >= 0).length;
      const score = hit + req * 2;
      if (score > bestScore) { bestScore = score; bestRow = h; }
    }
    // 머리글이 두 줄(예: 위 "차변/대변", 아래 "잔액/합계")이면 아래 줄을 제목줄로 쓴다.
    const nextRow = rows[bestRow + 1] || [];
    const nextCells = nextRow.map(v => norm(v)).filter(Boolean);
    if (nextCells.length >= 2 && nextCells.filter(v => GENERIC.has(v)).length >= 2) bestRow += 1;
    const labels = buildLabels(rows, bestRow);
    const mapping = autoMap(labels, fields);
    // "코드 | 거래처명"처럼 이름이 같은 "코드" 열이 둘일 때, 거래처명 바로 앞의 "코드"를 거래처코드로 본다.
    if (mapping.partner_code === -1 && mapping.partner_name > 0) {
      const c = mapping.partner_name - 1;
      if (norm(labels[c]) === '코드' && !Object.keys(mapping).some(k => mapping[k] === c)) mapping.partner_code = c;
    }
    return { headerRow: bestRow, labels, mapping };
  }

  const pad = n => String(n).padStart(2, '0');
  function validYMD(y, m, d) {
    if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCMonth() !== m - 1) return null;
    return `${y}-${pad(m)}-${pad(d)}`;
  }

  function toISODate(v, defaultYear) {
    if (v == null || v === '') return null;
    if (v instanceof Date && !isNaN(v)) return validYMD(v.getFullYear(), v.getMonth() + 1, v.getDate());
    if (typeof v === 'number') {
      if (v > 19000101 && v < 21001231 && Number.isInteger(v)) {
        const s = String(v); return validYMD(+s.slice(0, 4), +s.slice(4, 6), +s.slice(6, 8));
      }
      if (v > 20000 && v < 80000) {
        const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000);
        return validYMD(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
      }
      return null;
    }
    const s = String(v).trim();
    let m = s.match(/^(\d{4})[-./\s]+(\d{1,2})[-./\s]+(\d{1,2})/);
    if (m) return validYMD(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (m) return validYMD(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{2})[-./](\d{1,2})[-./](\d{1,2})$/);
    if (m) return validYMD(2000 + +m[1], +m[2], +m[3]);
    m = s.match(/^(\d{1,2})[-./](\d{1,2})$/);
    if (m && defaultYear) return validYMD(+defaultYear, +m[1], +m[2]);
    return null;
  }

  function toNumber(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    if (v == null) return 0;
    let s = String(v).trim();
    if (!s || s === '-') return 0;
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    s = s.replace(/[,\s원]/g, '');
    if (s.startsWith('△') || s.startsWith('▲')) { neg = true; s = s.slice(1); }
    const n = Number(s);
    if (!isFinite(n)) return 0;
    return neg ? -n : n;
  }

  const cellStr = v => (v == null ? '' : String(v).trim());
  const SUBTOTAL_RE = /(합\s*계|소\s*계|월\s*계|누\s*계|총\s*계|이월)/;

  function buildVouchers(rows, headerRow, mapping, opts) {
    opts = opts || {};
    const out = [], errors = [];
    let skipped = 0, prevDate = null, prevNo = '';
    const lineCounter = {}, kindOf = {};
    const get = (row, key) => (mapping[key] >= 0 ? row[mapping[key]] : '');
    const useSide = !(mapping.debit >= 0 || mapping.credit >= 0);

    for (let r = headerRow + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      if (row.every(c => c === '' || c == null)) { skipped++; continue; }
      const code = cellStr(get(row, 'account_code'));
      const name = cellStr(get(row, 'account_name'));
      let debit = 0, credit = 0, sideBad = false;
      if (useSide) {
        const amt = toNumber(get(row, 'amount'));
        const sd = norm(get(row, 'side'));
        if (sd.includes('차') || sd === '3') debit = amt;
        else if (sd.includes('대') || sd === '4') credit = amt;
        else if (amt !== 0) sideBad = true;
      } else {
        debit = toNumber(get(row, 'debit')); credit = toNumber(get(row, 'credit'));
      }
      if (!code && debit === 0 && credit === 0) { skipped++; continue; }
      if (!code) {
        if (SUBTOTAL_RE.test(name) || SUBTOTAL_RE.test(cellStr(get(row, 'date'))) || SUBTOTAL_RE.test(cellStr(get(row, 'voucher_no')))) { skipped++; continue; }
        errors.push(`${r + 1}행: 계정코드가 없습니다.`); continue;
      }
      if (sideBad) { errors.push(`${r + 1}행: 차변/대변 구분을 알 수 없습니다.`); continue; }
      if (debit === 0 && credit === 0) { skipped++; continue; }

      let date = toISODate(get(row, 'date'), opts.year);
      if (!date && cellStr(get(row, 'date')) === '' && prevDate) date = prevDate;
      if (!date) { errors.push(`${r + 1}행: 일자를 해석할 수 없습니다(${cellStr(get(row, 'date'))}).`); continue; }
      if (date !== prevDate) prevNo = '';
      let vno = cellStr(get(row, 'voucher_no'));
      if (!vno && date === prevDate) vno = prevNo;
      prevDate = date; prevNo = vno;

      const key = date + '|' + vno;
      if (!useSide) { const kd = cellStr(get(row, 'side')); if (kd.includes('출금') || kd.includes('입금')) kindOf[key] = kd.includes('출금') ? '출금' : '입금'; }
      lineCounter[key] = (lineCounter[key] || 0) + 1;
      let line = mapping.line_no >= 0 ? parseInt(get(row, 'line_no'), 10) : NaN;
      if (!(line > 0)) line = lineCounter[key];

      out.push({
        voucher_date: date, voucher_no: vno, line_no: line,
        account_code: code, account_name: name,
        debit, credit,
        partner_code: cellStr(get(row, 'partner_code')), partner_name: cellStr(get(row, 'partner_name')),
        dept_code: cellStr(get(row, 'dept_code')), dept_name: cellStr(get(row, 'dept_name')),
        summary: cellStr(get(row, 'summary')),
      });
    }
    // 입금·출금 전표는 상대계정(현금)이 파일에 나오지 않으므로 차대 차액만큼 현금 줄을 자동 생성
    let autoCash = 0;
    const cashCode = opts.cashCode || '10100';
    const net = {}, maxLine = {};
    out.forEach(x => { const k = x.voucher_date + '|' + x.voucher_no; net[k] = (net[k] || 0) + x.debit - x.credit; maxLine[k] = Math.max(maxLine[k] || 0, x.line_no); });
    const firstRow = {};
    out.forEach(x => { const k = x.voucher_date + '|' + x.voucher_no; if (!firstRow[k]) firstRow[k] = x; });
    Object.keys(kindOf).forEach(k => {
      const d = Math.round(net[k] || 0);
      if (!d || !firstRow[k]) return;
      const f = firstRow[k];
      out.push({
        voucher_date: f.voucher_date, voucher_no: f.voucher_no, line_no: maxLine[k] + 1,
        account_code: cashCode, account_name: '현금',
        debit: d < 0 ? -d : 0, credit: d > 0 ? d : 0,
        partner_code: '', partner_name: '', dept_code: '', dept_name: '',
        summary: `(${kindOf[k]}전표 상대계정 자동생성) ` + [...new Set(out.filter(x => x.voucher_date + '|' + x.voucher_no === k && x.summary).map(x => x.summary))].slice(0, 3).join(' / ').slice(0, 150),
      });
      autoCash++;
    });
    const stats = voucherStats(out); stats.autoCash = autoCash;
    return { rows: out, errors, skipped, stats };
  }

  function voucherStats(rows) {
    let dr = 0, cr = 0, min = null, max = null;
    const grp = {};
    rows.forEach(x => {
      dr += x.debit; cr += x.credit;
      if (!min || x.voucher_date < min) min = x.voucher_date;
      if (!max || x.voucher_date > max) max = x.voucher_date;
      const k = x.voucher_date + '|' + x.voucher_no;
      grp[k] = (grp[k] || 0) + x.debit - x.credit;
    });
    const unbalanced = Object.keys(grp).filter(k => Math.abs(grp[k]) >= 1);
    return { count: rows.length, debit: dr, credit: cr, dateFrom: min, dateTo: max, unbalanced: unbalanced.length, unbalancedKeys: unbalanced.slice(0, 10) };
  }

  // 잔액 표(기초잔액, 더존 시산표) 해석: balance = 차변잔액 - 대변잔액
  function buildBalances(rows, headerRow, mapping, opts) {
    opts = opts || {};
    const out = [], errors = [];
    let skipped = 0;
    const get = (row, key) => (mapping[key] >= 0 ? row[mapping[key]] : '');
    const split = mapping.debit_balance >= 0 || mapping.credit_balance >= 0;
    for (let r = headerRow + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      if (row.every(c => c === '' || c == null)) { skipped++; continue; }
      let code = cellStr(get(row, 'account_code'));
      let name = cellStr(get(row, 'account_name'));
      if (mapping.account_code < 0) {
        // 계정과목 칸이 "[10300]보통예금" 형태면 코드와 이름을 나눈다. 코드 없는 줄(소계·분류 제목)은 제외.
        const m = name.match(/^\[\s*([0-9A-Za-z]{3,})\s*\]\s*(.*)$/);
        if (m) { code = m[1]; name = m[2].replace(/\s+/g, ''); }
        else { skipped++; continue; }
      }
      if (mapping.account_code >= 0 && !code) { skipped++; continue; }  // 소계/합계 줄
      if (!code && !name) { skipped++; continue; }
      if (!code && SUBTOTAL_RE.test(name)) { skipped++; continue; }
      let bal, natural = false;
      if (split) bal = toNumber(get(row, 'debit_balance')) - toNumber(get(row, 'credit_balance'));
      else { bal = toNumber(get(row, 'balance')); natural = true; }
      out.push({ account_code: code, account_name: name, balance: bal, natural });
    }
    let dr = 0, cr = 0;
    out.forEach(x => { if (x.balance > 0) dr += x.balance; else cr -= x.balance; });
    return { rows: out, errors, skipped, stats: { count: out.length, debit: dr, credit: cr, split } };
  }

  // ── 더존 거래처원장(잔액) 해석 ─────────────────────────────────────
  // 계정별 블록이 여러 쪽에 걸쳐 이어지고, 쪽마다 제목/기간/회사/계정 머리줄이 반복된다.
  //   "계정과목 : 10300 - 보통예금" 줄이 나오면 그 아래 거래처 줄이 해당 계정에 속한다.
  //   열: 코드 | 거래처명 | 전기(월)이월 | 증가 | 감소 | 잔액
  function monthEnd(y, m) { const d = new Date(Date.UTC(y, m, 0)); return validYMD(y, m, d.getUTCDate()); }

  function parsePartnerLedger(rows) {
    const out = [], accounts = {};
    let acct = null, cols = null, asOf = null, periodText = '', skipped = 0;
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r] || [];
      // 머리줄: 기간, 계정과목
      for (let c = 0; c < row.length; c++) {
        const v = row[c];
        if (typeof v !== 'string') continue;
        let m = v.match(/계정과목\s*:\s*(\S+)\s*-\s*(.*)$/);
        if (m) { acct = { code: m[1].trim(), name: m[2].trim() }; accounts[acct.code] = acct.name; }
        m = v.match(/기\s*간\s*:\s*(\d{4})년\s*(\d{1,2})월(?:\s*(\d{1,2})일)?(?:\s*~\s*(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일)?/);
        if (m) {
          const end = m[4] ? validYMD(+m[4], +m[5], +m[6]) : (m[3] ? validYMD(+m[1], +m[2], +m[3]) : monthEnd(+m[1], +m[2]));
          if (end && (!asOf || end > asOf)) { asOf = end; periodText = v.replace(/\s+/g, ' ').trim(); }
        }
      }
      const first = norm(row[0]);
      if (first === '코드') {   // 열 제목줄: 열 위치 기억
        cols = { code: 0, name: -1, prev: -1, inc: -1, dec: -1, bal: -1 };
        row.forEach((v, i) => {
          const n = norm(v);
          if (n.includes('거래처명') || n === '거래처') cols.name = i;
          else if (n.includes('이월')) cols.prev = i;
          else if (n === '증가') cols.inc = i;
          else if (n === '감소') cols.dec = i;
          else if (n === '잔액') cols.bal = i;
        });
        continue;
      }
      if (!acct || !cols || cols.bal < 0) continue;
      const code = row[0] == null ? '' : String(row[0]).trim();
      const name = cols.name >= 0 && row[cols.name] != null ? String(row[cols.name]).trim() : '';
      if (/^(합\s*계|소\s*계|총\s*계)$/.test(code) || /^(합\s*계|소\s*계)$/.test(name)) { skipped++; continue; }
      if (code.includes(':') || /^(회\s*사|회계단위)/.test(code)) { skipped++; continue; }
      if (!code && !name) { skipped++; continue; }
      const hasNum = [cols.prev, cols.inc, cols.dec, cols.bal].some(i => i >= 0 && row[i] !== '' && row[i] != null);
      if (!hasNum) { skipped++; continue; }
      out.push({
        account_code: acct.code, account_name: acct.name,
        partner_code: code, partner_name: name,
        prev: cols.prev >= 0 ? toNumber(row[cols.prev]) : 0,
        inc: cols.inc >= 0 ? toNumber(row[cols.inc]) : 0,
        dec: cols.dec >= 0 ? toNumber(row[cols.dec]) : 0,
        closing: toNumber(row[cols.bal]),
      });
    }
    return { entries: out, accountNames: accounts, asOf, periodText, skipped };
  }

  // 계정 코드/이름으로 분류 추정 (서버의 guess_type과 같은 규칙)
  // 더존 iCUBE 5자리 코드: 10000~24999 자산, 25000~32999 부채, 33000~39999 자본, 40000~44999 수익, 45000 이상 비용
  function guessType(code, name) {
    name = name || '';
    const digits = String(code || '').replace(/\D/g, '');
    if (digits.length >= 5) {
      const n = parseInt(digits.slice(0, 5), 10);
      if (n < 25000) return 'asset';
      if (n < 33000) return 'liability';
      if (n < 40000) return 'equity';
      if (n < 45000) return 'revenue';
      if (n >= 90000 && /(수익|이익|차익|환입|수입)$/.test(name) && !name.includes('손실')) return 'revenue';
      return 'expense';
    }
    const f = String(code || '0')[0];
    let t = { '1': 'asset', '2': 'liability', '3': 'equity', '4': 'revenue' }[f] || 'expense';
    if (t === 'expense' && /(수익|이익|차익)$/.test(name) && !name.includes('손실')) t = 'revenue';
    return t;
  }

  // ── 더존 손익계산서 해석 ───────────────────────────────────────────
  //  · 기간별 손익계산서(월별): 과목 | 계 | 1월 … 12월
  //  · 손익계산서(당기·전기):   과목 | 제N(당)기 금액(세부) | 금액(소계) | 제N-1(전)기 금액(세부) | 금액(소계)
  //  과목 앞의 들여쓰기 칸 수로 단계를 구분한다(큰 제목 0, 세부 계정 6~8).
  const cleanLabel = v => String(v == null ? '' : v).replace(/\s+/g, '');
  const leadSpaces = v => { const t = String(v == null ? '' : v); return t.length - t.replace(/^\s+/, '').length; };

  function parsePl(rows) {
    // 1) 월별 파일: "1월" 제목이 있는 줄
    for (let h = 0; h < Math.min(rows.length, 8); h++) {
      const row = rows[h] || [];
      const monthCols = {};
      row.forEach((v, i) => {
        const n = norm(v);
        const m = n.match(/^(\d{1,2})월$/);
        if (m && +m[1] >= 1 && +m[1] <= 12) monthCols[+m[1]] = i;
        else if (n === '계' || n === '합계') monthCols[0] = i;
      });
      if (Object.keys(monthCols).filter(k => +k >= 1).length >= 2) {
        const out = [];
        for (let r = h + 1; r < rows.length; r++) {
          const raw = (rows[r] || [])[0];
          const label = cleanLabel(raw);
          if (!label || label === '과목') continue;
          const amounts = {};
          Object.keys(monthCols).forEach(k => { amounts[k] = toNumber(rows[r][monthCols[k]]); });
          out.push({ row_no: out.length + 1, label, indent: leadSpaces(raw), amounts });
        }
        return { kind: 'monthly', rows: out, months: Object.keys(monthCols).filter(k => +k >= 1).length, hasTotal: monthCols[0] !== undefined };
      }
    }
    // 2) 당기·전기 파일: "제 34 (당)기" 제목이 있는 줄
    for (let h = 0; h < Math.min(rows.length, 8); h++) {
      const row = rows[h] || [];
      const cols = { cur: [], prev: [] }, terms = {};
      row.forEach((v, i) => {
        const m = String(v == null ? '' : v).match(/제\s*(\d+)\s*\(\s*(당|전)\s*\)\s*기/);
        if (m) { const w = m[2] === '당' ? 'cur' : 'prev'; cols[w].push(i); terms[w] = +m[1]; }
      });
      if (cols.cur.length && cols.prev.length) {
        const out = [];
        for (let r = h + 1; r < rows.length; r++) {
          const raw = (rows[r] || [])[0];
          const label = cleanLabel(raw);
          if (!label || label === '과목') continue;
          const sum = w => cols[w].reduce((a, i) => a + toNumber(rows[r][i]), 0);   // 세부/소계 열 중 하나만 값이 있다
          out.push({ row_no: out.length + 1, label, indent: leadSpaces(raw), amounts: { cur: sum('cur'), prev: sum('prev') } });
        }
        return { kind: 'annual', rows: out, terms };
      }
    }
    return null;
  }

  const api = {
    norm, parsePl, cleanLabel, VOUCHER_FIELDS, BALANCE_FIELDS, buildLabels, autoMap, detectHeader,
    toISODate, toNumber, buildVouchers, voucherStats, buildBalances,
    parsePartnerLedger, guessType,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LedgerCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
