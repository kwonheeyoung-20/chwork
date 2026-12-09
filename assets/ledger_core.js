/* ledger_core.js — 더존 엑셀 해석(순수 함수). 화면/네트워크와 무관하게 테스트 가능 */
(function (root) {
  'use strict';

  const norm = s => String(s == null ? '' : s).replace(/\s+/g, '').replace(/[()（）\[\]·.:]/g, '').toLowerCase();

  // '=' 로 시작하는 별칭은 완전 일치만 허용
  const VOUCHER_FIELDS = [
    { key: 'date', label: '일자', required: true, aliases: ['일자', '전표일자', '회계일자', '거래일자', '전표일', '날짜'] },
    { key: 'voucher_no', label: '전표번호', aliases: ['전표번호', '=번호', '=no', '=전표no', '결의번호'] },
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
    const labels = buildLabels(rows, bestRow);
    return { headerRow: bestRow, labels, mapping: autoMap(labels, fields) };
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
    const lineCounter = {};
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
    return { rows: out, errors, skipped, stats: voucherStats(out) };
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
      const code = cellStr(get(row, 'account_code'));
      const name = cellStr(get(row, 'account_name'));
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

  const api = {
    norm, VOUCHER_FIELDS, BALANCE_FIELDS, buildLabels, autoMap, detectHeader,
    toISODate, toNumber, buildVouchers, voucherStats, buildBalances,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LedgerCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
