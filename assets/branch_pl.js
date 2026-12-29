/* branch_pl.js — 지사별 손익 (월결산 > 지사별 손익, 관리자 전용)
 * 자료: 매출(월간 업무계획 대 실적) · 차량비용(차량별 비용현황) · 급여(급여지급현황 사원별) · 카드수금(수금 내역) 업로드
 *       임차료·카드수수료 총액은 전표에서 서버가 계산. 지사 구분 규칙은 설정에서 수정.
 */
(function () {
  'use strict';

  /* ══════════ 파일 읽기(순수 함수: 2차원 배열 → 자료) ══════════ */
  const nz = s => String(s == null ? '' : s).replace(/\s+/g, '');
  const toNum = v => { if (typeof v === 'number') return isFinite(v) ? v : 0; const n = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : 0; };
  const isStr = v => typeof v === 'string' && v.trim() !== '';
  const pad2 = n => String(n).padStart(2, '0');
  const BRANCHES = ['본사', '강서', '강북', '영남'];

  /* 월간 업무계획 대 실적 (천원 → 원) */
  function parseSales(rows) {
    let ym = null;
    for (let i = 0; i < Math.min(rows.length, 6) && !ym; i++) {
      for (const c of rows[i] || []) {
        const m = typeof c === 'string' && c.match(/(\d{4})\s*年\s*(\d{1,2})\s*月/);
        if (m) { ym = `${m[1]}-${pad2(m[2])}`; break; }
      }
    }
    let hr = -1;
    for (let i = 0; i < Math.min(rows.length, 15); i++) {
      if ((rows[i] || []).filter(c => nz(c) === '매출계획').length >= 2) { hr = i; break; }
    }
    if (hr < 0) throw new Error('매출계획/매출실적 머리글을 찾지 못했습니다. 월간 업무계획 대 실적 파일이 맞는지 확인해 주세요.');
    const planCols = [];
    (rows[hr] || []).forEach((c, j) => { if (nz(c) === '매출계획') planCols.push(j); });
    const cm = { plan: planCols[0], actual: planCols[0] + 1, profit: planCols[0] + 3 };
    // 누적 구역에는 이익금 합계가 없고 '월평균 이익금'·'월평균 이익률'만 있다 → 누적 매출이익금 = 누적 매출실적 × 이익률
    const cc = { plan: planCols[1], actual: planCols[1] + 1, rate: planCols[1] + 4 };
    const hd = rows[hr] || [];
    if (nz(hd[cm.actual]) !== '매출실적' || nz(hd[cc.actual]) !== '매출실적') throw new Error('매출실적 열 위치가 예상과 다릅니다.');
    if (!nz(hd[cm.profit]).includes('이익금') || !nz(hd[cc.rate]).includes('이익률')) throw new Error('매출이익금/이익률 열 위치가 예상과 다릅니다.');
    const lines = []; let total = null; let cur = ''; let etc = false;
    const K = 1000;
    const val = (r, c) => toNum(r[c]) * K;
    for (let i = hr + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      const b = nz(r[1]), c = nz(r[2]);
      if (b === '총계') { total = { actual: val(r, cm.actual), cum_actual: val(r, cc.actual) }; break; }
      if (b.startsWith('기타')) { etc = true; cur = ''; }
      else if (b) { cur = b; }
      const base = { plan: val(r, cm.plan), actual: val(r, cm.actual), profit: val(r, cm.profit), cum_plan: val(r, cc.plan), cum_actual: val(r, cc.actual), cum_profit: val(r, cc.actual) * (typeof r[cc.rate] === 'number' ? r[cc.rate] : 0) };
      if (!etc) {
        if (c === '소계' && BRANCHES.includes(cur)) lines.push({ label: cur, ...base });
        else if (['특판1', '특판', '수출사업부'].includes(b)) lines.push({ label: b, ...base });
      } else if (['본사', '강북', '강서', '영남', '관리부'].includes(c)) {
        lines.push({ label: '기타:' + c, ...base });
      }
    }
    if (!lines.length) throw new Error('지사/구분별 매출 줄을 찾지 못했습니다.');
    const sum = lines.reduce((a, l) => a + l.actual, 0), csum = lines.reduce((a, l) => a + l.cum_actual, 0);
    const check = total ? { sum, total: total.actual, ok: Math.abs(sum - total.actual) < 5, csum, ctotal: total.cum_actual, cok: Math.abs(csum - total.cum_actual) < 5 } : null;
    return { kind: 'sales', ym, lines, check };
  }

  /* 차량별 비용현황 (원) */
  function parseVehicle(rows) {
    let title = '', asof = null, tm = null;
    for (let i = 0; i < Math.min(rows.length, 6); i++) {
      for (const c of rows[i] || []) {
        if (typeof c !== 'string') continue;
        if (c.includes('비용현황')) { title = c; const m = c.match(/(\d{4})\s*년\s*(\d{1,2})\s*월/); if (m) tm = `${m[1]}-${pad2(m[2])}`; }
        const a = c.match(/(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일\s*기준/);
        if (a) asof = `${a[1]}-${pad2(a[2])}`;
      }
    }
    const isCum = title.includes('누계');
    const yr = (asof || tm || '').slice(0, 4) || (title.match(/(\d{4})\s*년/) || [])[1] || '';
    let hr = -1;
    for (let i = 0; i < Math.min(rows.length, 15); i++) if ((rows[i] || []).some(c => nz(c) === '부서명')) { hr = i; break; }
    if (hr < 0) throw new Error('부서명 머리글을 찾지 못했습니다. 차량별 비용현황 파일이 맞는지 확인해 주세요.');
    const want = { dept: '부서명', car: '차량구분', driver: '운행자', fuel: '주유비', repair: '수리비', toll: '통행료', tax: '세금', depr: '감가상각비', insurance: '보험료', rent: '지급수수료', total: '총계', note: '비고' };
    const col = {};
    for (let i = hr; i <= hr + 2 && i < rows.length; i++) {
      (rows[i] || []).forEach((c, j) => {
        const t = nz(c); if (!t) return;
        for (const k in want) if (!(k in col) && t.startsWith(want[k])) col[k] = j;
      });
    }
    ['dept', 'car', 'fuel', 'repair', 'toll', 'tax', 'depr', 'insurance', 'rent', 'total'].forEach(k => { if (!(k in col)) throw new Error(`'${want[k]}' 열을 찾지 못했습니다.`); });
    const lines = []; let cur = '', grand = null;
    for (let i = hr + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      const a = nz(r[col.dept]);
      if (a === '총계') { grand = toNum(r[col.total]); break; }
      if (a && a.endsWith('계')) continue;
      if (a) cur = String(r[col.dept]).trim();
      if (isStr(r[col.car])) {
        lines.push({ dept: cur, car: String(r[col.car]).trim(), driver: r[col.driver] == null ? '' : String(r[col.driver]).trim(),
          fuel: toNum(r[col.fuel]), repair: toNum(r[col.repair]), toll: toNum(r[col.toll]), tax: toNum(r[col.tax]), depr: toNum(r[col.depr]),
          insurance: toNum(r[col.insurance]), rent: toNum(r[col.rent]), total: toNum(r[col.total]), note: col.note != null && r[col.note] != null ? String(r[col.note]) : '' });
      }
    }
    if (!lines.length) throw new Error('차량 줄을 찾지 못했습니다.');
    const sum = lines.reduce((s, l) => s + l.total, 0);
    const to = asof || tm || '';
    return { kind: 'vehicle', isCum, period_from: isCum && yr ? `${yr}-01` : to, period_to: to, lines, grand, check: grand == null ? null : { sum, total: grand, ok: Math.abs(sum - grand) < 3 } };
  }

  /* 급여지급현황 (사원별) — 같은 직원이 여러 블록으로 나와도 (사번, 월) 기준으로 한 번만 */
  function parsePayroll(rows) {
    let monthsMap = {}; let cur = null; const data = {}; const order = [];
    const LAB = { '지급총액': 'gross', '상여': 'bonus', '건강보험': 'health', '건강보험정산': 'health2', '장기요양보험': 'ltc', '장기요양보험정산': 'ltc2', '국민연금': 'pension', '고용보험': 'employment' };
    for (const r0 of rows) {
      const r = r0 || [];
      if (!r.some(c => c != null && c !== '')) continue;
      const b = nz(r[1]);
      if (b.startsWith('현재사원')) {
        const rest = r.slice(2).filter(c => c != null && c !== '');
        const iNo = rest.findIndex(c => nz(c).startsWith('사번'));
        const name = String(rest[0] == null ? '' : rest[0]).trim();
        const empNo = iNo >= 0 && rest[iNo + 1] != null ? String(rest[iNo + 1]).trim() : '';
        cur = { name, emp_no: empNo };
        continue;
      }
      if (nz(r[2]) === '수당명') {
        monthsMap = {};
        r.forEach((c, j) => { const m = typeof c === 'string' && c.match(/(\d{4})\s*년\s*(\d{1,2})\s*월/); if (m && j > 5) monthsMap[j] = `${m[1]}-${pad2(m[2])}`; });
        continue;
      }
      if (!cur || !Object.keys(monthsMap).length) continue;
      const lab = nz(isStr(r[2]) ? r[2] : r[1]);
      const key = LAB[lab];
      if (!key) continue;
      for (const j in monthsMap) {
        const v = r[j];
        if (typeof v !== 'number') continue;
        const id = `${cur.emp_no}|${cur.name}|${monthsMap[j]}`;
        if (!data[id]) { data[id] = { ym: monthsMap[j], emp_no: cur.emp_no, name: cur.name }; order.push(id); }
        data[id][key] = v;
      }
    }
    const out = order.map(id => {
      const d = data[id];
      return { ym: d.ym, emp_no: d.emp_no, name: d.name, gross: d.gross || 0, bonus: d.bonus || 0, health: (d.health || 0) + (d.health2 || 0),
        ltc: (d.ltc || 0) + (d.ltc2 || 0), pension: d.pension || 0, employment: d.employment || 0 };
    }).filter(x => x.gross !== 0);
    if (!out.length) throw new Error('급여 자료를 찾지 못했습니다. 급여지급현황(사원별) 파일이 맞는지 확인해 주세요.');
    const byMonth = {};
    out.forEach(x => { const m = byMonth[x.ym] || (byMonth[x.ym] = { n: 0, gross: 0 }); m.n++; m.gross += x.gross; });
    return { kind: 'payroll', rows: out, byMonth };
  }

  /* 수금 내역 — 카드만 */
  function parseCard(rows) {
    let hr = -1;
    for (let i = 0; i < Math.min(rows.length, 10); i++) if ((rows[i] || []).some(c => nz(c) === '수금번호')) { hr = i; break; }
    if (hr < 0) throw new Error('수금번호 머리글을 찾지 못했습니다. 수금 내역 파일이 맞는지 확인해 주세요.');
    const col = {}; (rows[hr] || []).forEach((c, j) => { const t = nz(c); if (t && !(t in col)) col[t] = j; });
    const need = ['담당자', '고객', '수금일자', '수금번호', 'No', '수금구분', '관리번호', '정상수금', '금융기관'];
    need.forEach(k => { if (!(k in col)) throw new Error(`'${k}' 열을 찾지 못했습니다.`); });
    const out = []; let other = 0;
    for (let i = hr + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      const no = String(r[col['수금번호']] == null ? '' : r[col['수금번호']]).trim();
      if (!no) continue;
      if (!nz(r[col['수금구분']]).includes('카드')) { other++; continue; }
      let d = r[col['수금일자']];
      if (typeof d === 'number') { const dt = new Date(Math.round((d - 25569) * 86400000)); d = dt.toISOString().slice(0, 10); }
      out.push({ receipt_no: no, line_no: Math.round(toNum(r[col['No']])) || 1, pay_date: String(d || '').replace(/\//g, '-'), manager: String(r[col['담당자']] == null ? '' : r[col['담당자']]).trim(),
        customer: String(r[col['고객']] == null ? '' : r[col['고객']]).trim(), bank: String(r[col['금융기관']] == null ? '' : r[col['금융기관']]).trim(),
        merchant_no: String(r[col['관리번호']] == null ? '' : r[col['관리번호']]).trim(), amount: toNum(r[col['정상수금']]) });
    }
    if (!out.length) throw new Error('카드 수금 줄을 찾지 못했습니다.');
    const byMonth = {};
    out.forEach(x => { const m = x.pay_date.slice(0, 7); const o = byMonth[m] || (byMonth[m] = { n: 0, amount: 0 }); o.n++; o.amount += x.amount; });
    return { kind: 'card', rows: out, byMonth, skipped: other };
  }

  window.BranchPL = { parseSales, parseVehicle, parsePayroll, parseCard };

  /* 누적 검증: 이번 파일의 누적 = 전월 저장 누적 + 이번 달 당월 (1월은 누적 = 당월) */
  function salesCheck(p, ym, prev) {
    const m = +String(ym).slice(5), res = { first: m === 1, prevYm: prev && prev.prev_ym, rows: [], bad: 0, missing: false };
    if (!res.first && !(prev && prev.lines && prev.lines.length)) { res.missing = true; return res; }
    const pm = {}; ((prev && prev.lines) || []).forEach(l => { pm[l.label] = l; });
    p.lines.forEach(l => {
      const base = res.first ? { cum_actual: 0, cum_profit: 0 } : (pm[l.label] || { cum_actual: 0, cum_profit: 0 });
      const ea = base.cum_actual + l.actual, ep = base.cum_profit + l.profit;
      const da = l.cum_actual - ea, dp = l.cum_profit - ep;
      const tol = v => Math.abs(v) > Math.max(100000, Math.abs(l.cum_profit) * 0.001);
      const bad = tol(da) || tol(dp) || (!res.first && !pm[l.label] && (l.cum_actual || l.cum_profit));
      if (bad) res.bad++;
      res.rows.push({ label: l.label, ea, ep, fa: l.cum_actual, fp: l.cum_profit, da, dp, bad });
    });
    return res;
  }
  window.BranchPL.salesCheck = salesCheck;

  /* ══════════ 화면 ══════════ */
  const root = document.getElementById('section-bpl');
  if (!root) return;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const q = (sel, el) => (el || root).querySelector(sel);
  const hrPassword = () => sessionStorage.getItem('chwork_hr_pw') || '';
  const apiBase = () => { const s = localStorage.getItem('chwork_api_base'); return (s && s.trim()) ? s.trim().replace(/\/$/, '') : window.location.origin; };
  async function handle(res) {
    let data = null; try { data = await res.json(); } catch (e) { /* ignore */ }
    if (res.status === 401) throw new Error('인증이 필요합니다. 그룹웨어에 다시 로그인해 주세요.');
    if (!res.ok || !data || data.ok === false) throw new Error((data && data.message) || `요청 실패(${res.status})`);
    return data;
  }
  const apiGet = p => fetch(apiBase() + '/api/ledger?' + new URLSearchParams(p), { headers: { 'X-HR-Password': hrPassword() } }).then(handle);
  const apiPost = b => fetch(apiBase() + '/api/ledger', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-HR-Password': hrPassword() }, body: JSON.stringify(b) }).then(handle);

  const S = { year: new Date().getFullYear(), ym: null, mode: 'm', unit: 1000, data: null, parsed: {}, busy: false };
  const COLS = ['본사', '강서', '강북', '영남'];

  root.innerHTML = `
  <style>
    #section-bpl .bp-bar{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;margin:0 0 12px}
    #section-bpl .bp-bar label{font-size:13px;color:var(--text-secondary)}
    #section-bpl select,#section-bpl input[type=month],#section-bpl input[type=number],#section-bpl textarea{padding:6px 8px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text-primary);font-size:13px}
    #section-bpl .bp-seg{display:inline-flex;border:1px solid var(--border);border-radius:8px;overflow:hidden}
    #section-bpl .bp-seg button{padding:6px 14px;border:0;background:var(--surface);color:var(--text-secondary);font-size:13px;cursor:pointer}
    #section-bpl .bp-seg button.on{background:var(--text-primary);color:var(--surface)}
    #section-bpl .bp-btn{padding:6px 12px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text-primary);font-size:13px;cursor:pointer}
    #section-bpl .bp-btn.pri{background:var(--accent,#1d4ed8);color:#fff;border-color:var(--accent,#1d4ed8)}
    #section-bpl .bp-btn:disabled{opacity:.5;cursor:default}
    #section-bpl .bp-warn{margin:0 0 12px;padding:10px 14px;border:1px solid #f0c36d;background:rgba(240,195,109,.15);border-radius:8px;font-size:13px;line-height:1.6}
    #section-bpl .bp-err{margin:0 0 12px;padding:10px 14px;border:1px solid #e57373;background:rgba(229,115,115,.12);border-radius:8px;font-size:13px}
    #section-bpl table.bp{border-collapse:collapse;width:100%;font-size:13px}
    #section-bpl table.bp th,#section-bpl table.bp td{border-bottom:1px solid var(--border);padding:6px 10px;text-align:right;white-space:nowrap}
    #section-bpl table.bp th:first-child,#section-bpl table.bp td:first-child{text-align:left}
    #section-bpl table.bp thead th{background:var(--bg);position:sticky;top:0}
    #section-bpl table.bp tr.sec td{background:var(--bg);font-weight:600;color:var(--text-secondary);text-align:left}
    #section-bpl table.bp tr.tot td{font-weight:700;border-top:2px solid var(--border)}
    #section-bpl table.bp td.sum,#section-bpl table.bp th.sum{background:rgba(37,99,235,.06)}
    #section-bpl table.bp td.neg{color:#c62828}
    #section-bpl table.bp td.mut{color:var(--text-secondary)}
    #section-bpl table.bp td.edit{cursor:pointer;text-decoration:underline dotted}
    #section-bpl .bp-card{border:1px solid var(--border);border-radius:10px;padding:14px 16px;margin:0 0 12px;background:var(--surface)}
    #section-bpl .bp-card h3{margin:0 0 6px;font-size:14px}
    #section-bpl .bp-card p{margin:0 0 8px;font-size:12.5px;color:var(--text-secondary);line-height:1.6}
    #section-bpl .bp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:12px}
    #section-bpl .bp-pre{margin:8px 0 0;padding:8px 10px;background:var(--bg);border-radius:6px;font-size:12.5px;line-height:1.7}
    #section-bpl .bp-ok{color:#2e7d32}#section-bpl .bp-bad{color:#c62828}
    #section-bpl details{margin:0 0 12px}
    #section-bpl summary{cursor:pointer;font-size:14px;font-weight:600;padding:6px 0}
    #section-bpl textarea{width:100%;font-family:inherit;min-height:130px;box-sizing:border-box}
    #section-bpl .bp-note{font-size:12px;color:var(--text-secondary);margin:6px 0 0;line-height:1.6}
  </style>
  <div class="content">
    <div class="bp-bar">
      <label>연도 <select id="bpYear"></select></label>
      <label>기준월 <select id="bpMonth"></select></label>
      <span class="bp-seg" id="bpMode"><button data-m="m" class="on">월별</button><button data-m="c">누적(1월~기준월)</button></span>
      <span class="bp-seg" id="bpUnit"><button data-u="1000" class="on">천원</button><button data-u="1">원</button></span>
      <button class="bp-btn" id="bpReload">새로고침</button>
      <button class="bp-btn" id="bpXlsx">엑셀로 저장</button>
    </div>
    <div id="bpMsg"></div>
    <div id="bpWarn"></div>
    <div style="overflow:auto"><table class="bp" id="bpTable"></table></div>
    <p class="bp-note" id="bpNotes"></p>
    <details id="bpRoster"><summary>인원 명단 (월별로 누가 포함됐는지)</summary><div id="bpRosterBody"></div></details>
    <details id="bpCommon"><summary>공통 상세 (특판·수출·관리부·기술 등)</summary><div id="bpCommonBody"></div></details>
    <details id="bpUp"><summary>자료 올리기 (매월)</summary>
      <div class="bp-grid">
        <div class="bp-card"><h3>① 매출 · 월간 업무계획 대 실적</h3><p>엑셀(.xlsx). 올리면 월과 합계를 확인한 뒤 저장합니다. 같은 월을 다시 올리면 덮어씁니다.</p><input type="file" id="bpFSales" accept=".xlsx,.xls"><div id="bpPSales"></div></div>
        <div class="bp-card"><h3>② 차량비용 · 차량별 비용현황</h3><p>엑셀(.xlsx). 누계 파일은 기준 월까지의 누계로 저장되고, 월분 파일은 그 월로 저장됩니다. 기간이 겹치는 자료는 저장되지 않습니다.</p><input type="file" id="bpFVeh" accept=".xlsx,.xls"><div id="bpPVeh"></div></div>
        <div class="bp-card"><h3>③ 급여 · 급여지급현황(사원별)</h3><p>엑셀. 직원이 추가되어도 파일에 있는 직원은 모두 읽습니다. 부서·지사는 그룹웨어 직원 정보에서 가져옵니다.</p><input type="file" id="bpFPay" accept=".xlsx,.xls"><div id="bpPPay"></div></div>
        <div class="bp-card"><h3>④ 카드수금 · 수금 내역</h3><p>엑셀(.xls/.xlsx). 처음엔 1~10월 전체, 이후엔 해당 월만 올리세요. 수금번호가 같으면 덮어써서 중복되지 않습니다.</p><input type="file" id="bpFCard" accept=".xlsx,.xls"><div id="bpPCard"></div></div>
      </div>
    </details>
    <details id="bpSet"><summary>설정 (부서 구분 · 요율)</summary><div id="bpSetBody"></div></details>
  </div>`;

  /* ── 숫자 표기 ── */
  const fm = v => { if (v == null || !isFinite(v)) return '-'; const x = v / S.unit; const r = Math.round(x); return r === 0 ? '-' : r.toLocaleString('ko-KR'); };
  const fp = v => (v == null || !isFinite(v)) ? '-' : (Math.round(v * 10) / 10).toFixed(1) + '%';
  const fn1 = v => (v == null || !isFinite(v) || v === 0) ? '-' : (Math.round(v * 10) / 10).toLocaleString('ko-KR');
  const msg = (t, err) => { q('#bpMsg').innerHTML = t ? `<div class="${err ? 'bp-err' : 'bp-warn'}">${esc(t)}</div>` : ''; };

  /* ── 계산 ── */
  const monthsUpTo = ym => { const y = ym.slice(0, 4), m = +ym.slice(5); return Array.from({ length: m }, (_, i) => `${y}-${pad2(i + 1)}`); };
  function calc() {
    const D = S.data, ym = S.ym; if (!D || !ym) return null;
    const months = S.mode === 'm' ? [ym] : monthsUpTo(ym);
    const keys = new Set(COLS.concat(['공통', '미매핑']));
    const R = {}; const get = b => R[b] || (R[b] = { plan: 0, sales: 0, profit: 0, pay: 0, ins: 0, retire: 0, veh: 0, rent: 0, card: 0, nSum: 0, nCnt: 0, nSet: null });
    keys.forEach(get);
    const note = [];
    // 매출: 누적은 해당 월 파일의 누적 칸(없으면 월 합산)
    if (S.mode === 'c' && D.sales[ym]) {
      for (const b in D.sales[ym]) { const s = D.sales[ym][b]; const r = get(b); r.plan += s.cplan; r.sales += s.cactual; r.profit += s.cprofit; }
    } else {
      months.forEach(m => { for (const b in (D.sales[m] || {})) { const s = D.sales[m][b], r = get(b); r.plan += s.plan; r.sales += s.actual; r.profit += s.profit; } });
      if (S.mode === 'c' && !D.sales[ym]) note.push(`${ym} 매출 파일이 없어 올라온 월만 합산했습니다.`);
    }
    if (!months.some(m => D.sales[m])) note.push('이 기간의 매출 자료가 없습니다.');
    months.forEach(m => {
      // 인원 평균의 분모: 급여 자료가 있는 달이면 그 구분에 사람이 없던 달도 0명으로 센다
      if (D.payroll[m]) Object.keys(R).forEach(b => { get(b).nCnt += 1; });
      for (const b in (D.payroll[m] || {})) { const p = D.payroll[m][b], r = get(b); r.pay += p.gross || 0; r.ins += p.ins || 0; r.retire += p.retire || 0; const n = p.n_set != null ? p.n_set : (p.n || 0); r.nSum += n; if (S.mode === 'm' && p.n_set != null) r.nSet = p.n_set; }
      for (const b in (D.rent[m] || {})) get(b).rent += D.rent[m][b];
      for (const b in (D.card[m] || {})) get(b).card += D.card[m][b];
    });
    if (!months.some(m => D.payroll[m])) note.push('이 기간의 급여 자료가 없습니다.');
    // 차량
    const vrows = D.vehicle || [];
    let vUsed = 0;
    if (S.mode === 'm') {
      vrows.filter(v => v.from === ym && v.to === ym).forEach(v => { get(v.bucket).veh += v.total; vUsed++; });
      if (!vUsed) {
        const base = vrows.find(v => v.from < v.to && v.from <= ym && ym <= v.to);
        note.push(base ? `차량비용: ${ym}은 ${base.from}~${base.to} 누계에 포함되어 월별로 나눌 수 없습니다. (누적 보기에서 확인)` : '이 월의 차량비용 자료가 없습니다.');
      }
    } else {
      vrows.filter(v => v.to <= ym).forEach(v => { get(v.bucket).veh += v.total; vUsed++; });
      const lastTo = vrows.reduce((a, v) => v.to > a ? v.to : a, '');
      if (!vUsed) note.push('차량비용: 기준월 이전까지의 자료가 없습니다.');
      else if (lastTo < ym) note.push(`차량비용은 ${lastTo}까지만 올라와 있습니다.`);
    }
    const out = {};
    for (const b in R) { const r = R[b]; if (b === '미매핑' && !(r.sales || r.pay || r.card || r.veh || r.rent)) continue; out[b] = r; }
    return { R: out, note, months };
  }

  function build() {
    const c = calc(); const tbl = q('#bpTable');
    if (!c) { tbl.innerHTML = ''; return; }
    const cols = COLS.concat(['__sum', '공통']); if (c.R['미매핑']) cols.push('미매핑'); cols.push('__all');
    const val = (b, f) => (c.R[b] ? c.R[b][f] : 0) || 0;
    const sumOf = (bs, f) => bs.reduce((a, b) => a + val(b, f), 0);
    const bucketsAll = Object.keys(c.R);
    const get = (col, f) => col === '__sum' ? sumOf(COLS, f) : col === '__all' ? sumOf(bucketsAll, f) : val(col, f);
    const cost = col => ['pay', 'ins', 'retire', 'veh', 'rent', 'card'].reduce((a, f) => a + get(col, f), 0);
    const nOf = col => {
      const one = b => { const r = c.R[b]; if (!r) return 0; if (r.nSet != null) return r.nSet; return r.nCnt ? r.nSum / r.nCnt : 0; };
      return col === '__sum' ? COLS.reduce((a, b) => a + one(b), 0) : col === '__all' ? bucketsAll.reduce((a, b) => a + one(b), 0) : one(col);
    };
    const head = `<thead><tr><th>${S.mode === 'm' ? S.ym + ' 월별' : S.ym.slice(0, 4) + '-01 ~ ' + S.ym + ' 누적'} (${S.unit === 1000 ? '천원' : '원'})</th>${cols.map(k => `<th class="${k === '__sum' ? 'sum' : ''}">${k === '__sum' ? '지사 합계' : k === '__all' ? '전체' : k}</th>`).join('')}</tr></thead>`;
    const row = (label, fnc, o) => {
      o = o || {};
      return `<tr class="${o.cls || ''}"><td>${label}</td>${cols.map(k => {
        const v = fnc(k); const isP = o.pct; const txt = isP ? fp(v) : (o.n ? fn1(v) : fm(v));
        return `<td class="${k === '__sum' ? 'sum' : ''} ${(!isP && !o.n && v < 0) ? 'neg' : ''} ${o.mut ? 'mut' : ''}">${txt}</td>`;
      }).join('')}</tr>`;
    };
    const sec = t => `<tr class="sec"><td colspan="${cols.length + 1}">${t}</td></tr>`;
    const rate = (a, b) => b ? a / b * 100 : null;
    let h = head + '<tbody>';
    h += sec('매출');
    h += row('매출계획', k => get(k, 'plan'), { mut: true });
    h += row('매출실적 (VAT 별도)', k => get(k, 'sales'));
    h += row('달성률', k => (k === '공통' || k === '미매핑') ? null : rate(get(k, 'sales'), get(k, 'plan')), { pct: true, mut: true });
    h += row('매출이익금', k => get(k, 'profit'), { cls: 'tot' });
    h += row('매출이익률', k => rate(get(k, 'profit'), get(k, 'sales')), { pct: true, mut: true });
    h += sec('판관비');
    h += row('급여(상여·수당 포함)', k => get(k, 'pay'));
    h += row('4대보험(회사부담)', k => get(k, 'ins'));
    h += row('퇴직급여(추정)', k => get(k, 'retire'));
    h += row('차량비용', k => get(k, 'veh'));
    h += row('임차료', k => get(k, 'rent'));
    h += row('카드수수료', k => get(k, 'card'));
    h += row('판관비 합계', k => cost(k), { cls: 'tot' });
    h += sec('손익');
    h += row('지사 손익 (매출이익금 − 판관비)', k => get(k, 'profit') - cost(k), { cls: 'tot' });
    h += row('손익률 (매출 대비)', k => rate(get(k, 'profit') - cost(k), get(k, 'sales')), { pct: true, mut: true });
    h += sec('1인당');
    const noCommon = k => k === '공통' || k === '미매핑' || k === '__all';
    h += `<tr><td>인원 ${S.mode === 'c' ? '(월 평균)' : '(급여 지급 인원 · 숫자를 눌러 수정)'}</td>${cols.map(k => {
      if (noCommon(k)) return `<td class="mut">${k === '공통' || k === '__all' ? fn1(nOf(k)) : fn1(nOf(k))}</td>`;
      return `<td class="${k === '__sum' ? 'sum' : ''} ${S.mode === 'm' && k !== '__sum' ? 'edit' : ''}" data-hc="${k}">${fn1(nOf(k))}</td>`;
    }).join('')}</tr>`;
    const per = (k, f) => { const n = nOf(k); return n > 0 ? (f(k)) / n : null; };
    h += row('1인당 매출', k => noCommon(k) ? null : per(k, x => get(x, 'sales')), {});
    h += row('1인당 매출이익금', k => noCommon(k) ? null : per(k, x => get(x, 'profit')), {});
    h += row('1인당 손익', k => noCommon(k) ? null : per(k, x => get(x, 'profit') - cost(x)), { cls: 'tot' });
    h += '</tbody>';
    tbl.innerHTML = h;
    q('#bpNotes').innerHTML = c.note.map(esc).join('<br>');
    tbl.querySelectorAll('td[data-hc]').forEach(td => td.addEventListener('click', () => editHeadcount(td.dataset.hc)));
    q('#bpXlsx').onclick = () => exportXlsx(tbl);
    renderCommon(); renderRoster();
  }

  function renderCommon() {
    const D = S.data, ym = S.ym; if (!D) return;
    const months = S.mode === 'm' ? [ym] : monthsUpTo(ym);
    const box = q('#bpCommonBody'); const rows = [];
    const sm = {};
    months.forEach(m => (D.sales_lines[m] || []).forEach(l => { if (l.bucket === '공통') { const a = sm[l.label] || (sm[l.label] = { s: 0, p: 0 }); a.s += l.actual; a.p += l.profit; } }));
    if (S.mode === 'c' && D.sales_lines[ym]) { for (const k in sm) delete sm[k]; D.sales_lines[ym].forEach(l => { if (l.bucket === '공통') { const a = sm[l.label] || (sm[l.label] = { s: 0, p: 0 }); a.s += l.cactual; a.p += l.cprofit; } }); }
    Object.keys(sm).forEach(k => rows.push(`<tr><td>매출 · ${esc(k.replace('기타:', '기타 '))}</td><td>${fm(sm[k].s)}</td><td>${fm(sm[k].p)}</td></tr>`));
    const pd = {}; months.forEach(m => (D.payroll_dept[m] || []).forEach(x => { if (x.bucket === '공통') pd[x.dept] = (pd[x.dept] || 0) + x.gross; }));
    Object.keys(pd).forEach(k => rows.push(`<tr><td>급여 · ${esc(k)}</td><td>${fm(pd[k])}</td><td></td></tr>`));
    const vd = {}; (D.vehicle || []).forEach(v => { if (v.bucket !== '공통') return; const ok = S.mode === 'm' ? (v.from === ym && v.to === ym) : v.to <= ym; if (ok) vd[v.dept || '(부서 없음)'] = (vd[v.dept || '(부서 없음)'] || 0) + v.total; });
    Object.keys(vd).forEach(k => rows.push(`<tr><td>차량 · ${esc(k)}</td><td>${fm(vd[k])}</td><td></td></tr>`));
    box.innerHTML = rows.length ? `<table class="bp"><thead><tr><th>항목</th><th>금액 / 매출</th><th>매출이익금</th></tr></thead><tbody>${rows.join('')}</tbody></table>` : '<p class="bp-note">공통으로 분류된 항목이 없습니다.</p>';
  }

  function renderRoster() {
    const D = S.data, ym = S.ym; if (!D) return;
    const months = (S.mode === 'm' ? [ym] : monthsUpTo(ym)).filter(m => D.roster && D.roster[m]);
    const bs = COLS.concat(['공통', '미매핑']);
    if (!months.length) { q('#bpRosterBody').innerHTML = '<p class="bp-note">급여 자료가 없습니다.</p>'; return; }
    q('#bpRosterBody').innerHTML = `<p class="bp-note">그 달 급여 지급총액이 0보다 큰 직원만 인원에 들어갑니다. 입사·퇴사한 달도 급여가 지급됐으면 1명으로 셉니다.</p>
      <table class="bp"><thead><tr><th>월</th>${bs.map(b => `<th>${b}</th>`).join('')}</tr></thead><tbody>${months.map(m => `<tr><td>${m}</td>${bs.map(b => {
        const L = (D.roster[m] || {})[b] || [];
        return `<td style="white-space:normal;text-align:left;vertical-align:top"><b>${L.length}명</b><br><span class="bp-note">${esc(L.join(', '))}</span></td>`;
      }).join('')}</tr>`).join('')}</tbody></table>`;
  }

  async function editHeadcount(bucket) {
    if (S.mode !== 'm' || bucket === '__sum') return;
    const cur = (S.data.payroll[S.ym] || {})[bucket];
    const base = cur ? (cur.n_set != null ? cur.n_set : (cur.n || 0)) : 0;
    const v = prompt(`${S.ym} ${bucket} 인원 (급여 지급 인원 ${cur ? (cur.n || 0) : 0}명). 비우면 자동 값으로 돌아갑니다.`, base);
    if (v === null) return;
    const s = JSON.parse(JSON.stringify(S.data.settings)); s.headcount = s.headcount || {};
    s.headcount[S.ym] = s.headcount[S.ym] || {};
    if (String(v).trim() === '') delete s.headcount[S.ym][bucket]; else { const n = parseFloat(v); if (!isFinite(n) || n < 0) return msg('인원은 0 이상의 숫자로 입력해 주세요.', true); s.headcount[S.ym][bucket] = n; }
    try { await apiPost({ action: 'bp_settings_save', settings: s }); await load(); } catch (e) { msg(e.message, true); }
  }

  function exportXlsx(tbl) {
    if (!window.XLSX) return msg('엑셀 라이브러리를 불러오지 못했습니다.', true);
    const aoa = [...tbl.querySelectorAll('tr')].map(tr => [...tr.children].map(td => td.textContent.trim()));
    const ws = XLSX.utils.aoa_to_sheet(aoa); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, '지사별 손익');
    XLSX.writeFile(wb, `지사별손익_${S.ym}_${S.mode === 'm' ? '월별' : '누적'}.xlsx`);
  }

  /* ── 불러오기 ── */
  async function load() {
    msg('');
    try {
      S.data = await apiGet({ action: 'bp_data', year: S.year });
    } catch (e) { S.data = null; q('#bpTable').innerHTML = ''; return msg(e.message, true); }
    const W = S.data.warnings || [];
    q('#bpWarn').innerHTML = W.length ? `<div class="bp-warn">${W.map(esc).join('<br>')}</div>` : '';
    fillMonths();
    build(); renderUnmapped(); renderSettings();
  }

  function fillMonths() {
    const D = S.data; const set = new Set();
    ['sales', 'payroll', 'rent', 'card'].forEach(k => Object.keys(D[k] || {}).forEach(m => set.add(m)));
    (D.vehicle || []).forEach(v => set.add(v.to));
    const list = [...set].sort();
    const core = [...new Set(Object.keys(D.sales || {}).concat(Object.keys(D.payroll || {})))].sort();   // 매출·급여가 있는 마지막 달을 기본으로
    const sel = q('#bpMonth');
    if (!S.ym || S.ym.slice(0, 4) !== String(S.year)) S.ym = core.length ? core[core.length - 1] : (list.length ? list[list.length - 1] : `${S.year}-${pad2(new Date().getMonth() + 1)}`);
    const all = Array.from({ length: 12 }, (_, i) => `${S.year}-${pad2(i + 1)}`);
    sel.innerHTML = all.map(m => `<option value="${m}" ${m === S.ym ? 'selected' : ''}>${+m.slice(5)}월${set.has(m) ? '' : ' (자료 없음)'}</option>`).join('');
  }

  /* ── 미매핑 직원 지정 ── */
  function renderUnmapped() {
    const un = (S.data && S.data.unmapped) || []; let box = q('#bpUnmapped');
    if (!box) { box = document.createElement('div'); box.id = 'bpUnmapped'; q('#bpWarn').after(box); }
    if (!un.length) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="bp-card"><h3>지사를 정하지 못한 직원 ${un.length}명</h3><p>그룹웨어 직원 정보에 이름이 없거나 지사·부서가 비어 있는 직원입니다. 구분을 고르면 저장됩니다. 그룹웨어에서 지사를 입력하면 자동으로 정해집니다.</p>
      <table class="bp"><tbody>${un.map((u, i) => `<tr><td>${esc(u.name)} <span class="bp-note">${esc(u.dept || '')} ${esc(u.branch || '')}</span></td><td><select data-un="${i}"><option value="">선택</option>${['본사', '강서', '강북', '영남', '공통'].map(b => `<option>${b}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></div>`;
    box.querySelectorAll('select[data-un]').forEach(sel => sel.addEventListener('change', async () => {
      if (!sel.value) return; const u = un[+sel.dataset.un];
      const s = JSON.parse(JSON.stringify(S.data.settings)); s.emp_override = s.emp_override || {}; s.emp_override[u.name] = sel.value;
      try { await apiPost({ action: 'bp_settings_save', settings: s }); await load(); } catch (e) { msg(e.message, true); }
    }));
  }

  /* ── 설정 ── */
  const kv = o => Object.keys(o || {}).map(k => `${k}=${o[k]}`).join('\n');
  const parseKv = (t, numeric) => { const o = {}; String(t || '').split('\n').forEach(l => { const i = l.indexOf('='); if (i > 0) { const k = l.slice(0, i).trim(), v = l.slice(i + 1).trim(); if (k && v !== '') o[k] = numeric ? parseFloat(v) : v; } }); return o; };
  const list = t => String(t || '').split(/[,\n]/).map(x => x.trim()).filter(Boolean);
  function renderSettings() {
    const s = S.data.settings; const box = q('#bpSetBody');
    box.innerHTML = `<div class="bp-grid">
      <div class="bp-card"><h3>공통으로 보는 부서(직위)</h3><p>부서·직위에 이 글자가 들어 있으면 공통입니다. 쉼표나 줄바꿈으로 구분. 차량 부서에도 같이 적용됩니다.</p><textarea id="bsCommon">${esc(list(s.common_depts).join('\n'))}</textarea>
        <h3 style="margin-top:10px">본사로 보는 부서</h3><p>본사 소속 중 부서에 이 글자가 있는 직원만 본사이고, 나머지는 공통입니다.</p><textarea id="bsHq">${esc(list(s.hq_keep_depts || ['영업', '자재']).join('\n'))}</textarea></div>
      <div class="bp-card"><h3>지사 이름 → 구분</h3><p>한 줄에 하나, 이름=구분. 수금 파일 고객명 끝 [지사], 직원 지사, 차량명 끝 -지사에 쓰입니다.</p><textarea id="bsTag">${esc(kv(s.tag_map))}</textarea>
        <h3 style="margin-top:10px">지사 표기가 없는 수금 건: 담당자 → 구분</h3><textarea id="bsMgr">${esc(kv(s.mgr_map))}</textarea></div>
      <div class="bp-card"><h3>카드사별 수수료율(%)</h3><textarea id="bsRate">${esc(kv(s.card_rates))}</textarea>
        <h3 style="margin-top:10px">금융기관 → 카드사</h3><textarea id="bsBank">${esc(kv(s.bank_map))}</textarea>
        <h3 style="margin-top:10px">금융기관이 빈 건: 가맹점번호 → 카드사</h3><textarea id="bsMer">${esc(kv(s.merchant_map))}</textarea></div>
      <div class="bp-card"><h3>4대보험 · 퇴직급여</h3><p>건강·장기요양·국민연금은 급여 파일의 근로자 공제액과 같은 금액을 회사부담으로 봅니다.</p>
        <label>고용보험 사업주분(%) <input type="number" step="0.01" id="bsEmp" value="${s.rate_emp}"></label><br><br>
        <label>산재보험(%) <input type="number" step="0.01" id="bsInd" value="${s.rate_ind}"></label><br><br>
        <label>퇴직급여 = (지급총액 − 상여) ÷ <input type="number" step="1" id="bsDiv" value="${s.retire_div}" style="width:70px"></label><br><br>
        <label>카드사를 모를 때 수수료율(%) <input type="number" step="0.01" id="bsUnk" value="${s.unknown_card_rate}"></label>
        </div>
      <div class="bp-card"><h3>직원 직접 지정</h3><p>한 줄에 한 명, 이름=구분(본사·강서·강북·영남·공통). 여기에 적은 직원은 그룹웨어 부서·지사와 상관없이 이 구분으로 계산되고, 이미 저장된 달에도 적용됩니다. 줄을 지우면 자동 분류로 돌아갑니다.</p><textarea id="bsOv">${esc(kv(s.emp_override))}</textarea></div></div>
      <button class="bp-btn pri" id="bsSave">설정 저장</button>`;
    q('#bsSave').onclick = async () => {
      const ns = JSON.parse(JSON.stringify(s));
      ns.common_depts = list(q('#bsCommon').value); ns.hq_keep_depts = list(q('#bsHq').value);
      ns.tag_map = parseKv(q('#bsTag').value); ns.mgr_map = parseKv(q('#bsMgr').value);
      ns.card_rates = parseKv(q('#bsRate').value, true); ns.bank_map = parseKv(q('#bsBank').value); ns.merchant_map = parseKv(q('#bsMer').value);
      ns.rate_emp = parseFloat(q('#bsEmp').value) || 0; ns.rate_ind = parseFloat(q('#bsInd').value) || 0;
      ns.emp_override = parseKv(q('#bsOv').value); ns.retire_div = parseFloat(q('#bsDiv').value) || 12; ns.unknown_card_rate = parseFloat(q('#bsUnk').value) || 0;
      try { await apiPost({ action: 'bp_settings_save', settings: ns }); msg('설정을 저장했습니다.'); await load(); } catch (e) { msg(e.message, true); }
    };
  }

  /* ── 업로드 ── */
  function readSheet(file, pick) {
    return new Promise((resolve, reject) => {
      if (!window.XLSX) return reject(new Error('엑셀 라이브러리를 불러오지 못했습니다.'));
      const fr = new FileReader();
      fr.onload = () => {
        try {
          const wb = XLSX.read(new Uint8Array(fr.result), { type: 'array' });
          resolve(pick(wb));
        } catch (e) { reject(e); }
      };
      fr.onerror = () => reject(new Error('파일을 읽지 못했습니다.'));
      fr.readAsArrayBuffer(file);
    });
  }
  /* 시트가 B열이나 3행에서 시작해도 열·행 번호가 어긋나지 않도록 항상 A1부터 읽는다 */
  const sheetRows = ws => {
    if (!ws || !ws['!ref']) return [];
    const ref = XLSX.utils.decode_range(ws['!ref']); ref.s = { r: 0, c: 0 };
    return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, range: ref });
  };
  /* 시트 이름이 아니라 내용으로 찾는다 */
  function findSheet(wb, test) {
    for (const n of wb.SheetNames) { const rows = sheetRows(wb.Sheets[n]); if (test(rows)) return rows; }
    return sheetRows(wb.Sheets[wb.SheetNames[0]]);
  }
  const has = (rows, re, lim) => rows.slice(0, lim || 12).some(r => (r || []).some(c => typeof c === 'string' && re.test(c.replace(/\s+/g, ''))));

  const okMark = ok => ok ? '<span class="bp-ok">일치</span>' : '<span class="bp-bad">불일치</span>';
  const won = v => Math.round(v).toLocaleString('ko-KR') + '원';

  function wire(inputId, boxId, kind, parser, previewFn, saveFn, afterFn) {
    const inp = q(inputId), box = q(boxId);
    inp.addEventListener('change', async () => {
      const f = inp.files[0]; if (!f) return; box.innerHTML = '읽는 중...';
      try {
        const rows = await readSheet(f, wb => findSheet(wb, parser.find));
        const p = parser.fn(rows); S.parsed[kind] = p;
        box.innerHTML = previewFn(p) + `<div style="margin-top:8px"><button class="bp-btn pri" data-save>저장</button></div>`;
        if (afterFn) afterFn(p, box);
        box.querySelector('[data-save]').onclick = async ev => {
          const btn = ev.target; btn.disabled = true; btn.textContent = '저장 중...';
          try { const r = await saveFn(p, box); btn.textContent = '저장됨'; box.insertAdjacentHTML('beforeend', `<div class="bp-pre bp-ok">${esc(r)}</div>`); inp.value = ''; await load(); }
          catch (e) { btn.disabled = false; btn.textContent = '저장'; box.insertAdjacentHTML('beforeend', `<div class="bp-pre bp-bad">${esc(e.message)}</div>`); }
        };
      } catch (e) { box.innerHTML = `<div class="bp-pre bp-bad">${esc(e.message)}</div>`; }
    });
  }


  function salesCheckHtml(p, ym, prev) {
    const r = salesCheck(p, ym, prev);
    if (r.missing) return '<span class="bp-bad">전월 매출 자료가 저장되어 있지 않아 누적을 비교하지 못했습니다.</span> 전월 파일을 먼저 올리면 비교됩니다.';
    const head = r.first ? '1월 파일: 누적 = 당월인지 비교' : `${r.prevYm} 저장 누적 + ${ym} 당월 = 이번 파일의 누적인지 비교`;
    if (!r.bad) return `누적 검증 (${head}): <span class="bp-ok">모두 일치</span>`;
    const w = v => Math.round(v / 1000).toLocaleString('ko-KR');
    return `누적 검증 (${head}): <span class="bp-bad">${r.bad}줄 차이</span> <span class="bp-note">(천원)</span>
      <table class="bp" style="margin-top:6px"><thead><tr><th>구분</th><th>예상 누적이익금</th><th>파일 누적이익금</th><th>차이</th><th>누적실적 차이</th></tr></thead><tbody>${r.rows.filter(x => x.bad).map(x => `<tr><td>${esc(x.label.replace('기타:', '기타 '))}</td><td>${w(x.ep)}</td><td>${w(x.fp)}</td><td class="neg">${w(x.dp)}</td><td>${w(x.da)}</td></tr>`).join('')}</tbody></table>
      <span class="bp-note">전월 파일이 수정되었거나 파일의 이익률 기준이 바뀌었을 수 있습니다. 확인 후 저장하세요.</span>`;
  }

  wire('#bpFSales', '#bpPSales', 'sales',
    { find: rows => has(rows, /매출계획/), fn: parseSales },
    p => `<div class="bp-pre">대상 월 <input type="month" id="bpSalesYm" value="${p.ym || ''}"><br>${p.lines.length}줄 · 매출실적 합계 ${won(p.lines.reduce((a, l) => a + l.actual, 0))}
      ${p.check ? `<br>파일 총계 ${won(p.check.total)} → ${okMark(p.check.ok)} · 누적 ${won(p.check.ctotal)} → ${okMark(p.check.cok)}` : ''}
      <br><span class="bp-note">${p.lines.map(l => esc(l.label.replace('기타:', '기타 '))).join(', ')}</span></div>`,
    async p => { const ym = q('#bpSalesYm').value; if (!ym) throw new Error('대상 월을 입력해 주세요.'); if (ym.slice(0, 4) === String(S.year)) S.ym = ym; const r = await apiPost({ action: 'bp_sales_save', ym, lines: p.lines.map(l => ({ label: l.label, plan: l.plan, actual: l.actual, profit: l.profit, cum_plan: l.cum_plan, cum_actual: l.cum_actual, cum_profit: l.cum_profit })) }); return `${r.ym} 매출 ${r.saved}줄을 저장했습니다.`; },
    (p, box) => {
      const run = async () => {
        let slot = box.querySelector('[data-chk]');
        if (!slot) { slot = document.createElement('div'); slot.dataset.chk = '1'; slot.className = 'bp-pre'; box.querySelector('.bp-pre').after(slot); }
        const ym = (q('#bpSalesYm') || {}).value || p.ym;
        if (!ym) { slot.innerHTML = ''; return; }
        slot.textContent = '전월 자료와 누적 비교 중...';
        try { slot.innerHTML = salesCheckHtml(p, ym, await apiGet({ action: 'bp_sales_prev', ym })); }
        catch (e) { slot.innerHTML = `<span class="bp-bad">누적 비교를 하지 못했습니다: ${esc(e.message)}</span>`; }
      };
      run(); const inp = q('#bpSalesYm'); if (inp) inp.addEventListener('change', run);
    });

  wire('#bpFVeh', '#bpPVeh', 'vehicle',
    { find: rows => has(rows, /부서명/), fn: parseVehicle },
    p => `<div class="bp-pre">${p.isCum ? '누계 파일' : '월분 파일'} · 기간 <input type="month" id="bpVf" value="${p.period_from}"> ~ <input type="month" id="bpVt" value="${p.period_to}"><br>${p.lines.length}대 · 총계 ${won(p.lines.reduce((a, l) => a + l.total, 0))}
      ${p.check ? ` → 파일 총계 ${won(p.check.total)} ${okMark(p.check.ok)}` : ''}</div>`,
    async p => { const r = await apiPost({ action: 'bp_vehicle_save', period_from: q('#bpVf').value, period_to: q('#bpVt').value, grand_total: p.grand, lines: p.lines }); return `${r.period_from}~${r.period_to} 차량 ${r.saved}대를 저장했습니다.`; });

  wire('#bpFPay', '#bpPPay', 'payroll',
    { find: rows => has(rows, /급여지급현황|수당명/, 40), fn: parsePayroll },
    p => `<div class="bp-pre">${p.rows.length}건 · ${Object.keys(p.byMonth).sort().map(m => `${+m.slice(5)}월 ${p.byMonth[m].n}명 ${won(p.byMonth[m].gross)}`).join('<br>')}</div>`,
    async p => {
      const r = await apiPost({ action: 'bp_payroll_save', rows: p.rows });
      return `${r.months.join(', ')} 급여 ${r.saved}건을 저장했습니다.` + (r.unmatched.length ? ` 그룹웨어에서 찾지 못한 이름: ${r.unmatched.join(', ')}` : '');
    });

  wire('#bpFCard', '#bpPCard', 'card',
    { find: rows => has(rows, /수금번호/), fn: parseCard },
    p => `<div class="bp-pre">카드 ${p.rows.length}건 (카드 외 ${p.skipped}건 제외)<br>${Object.keys(p.byMonth).sort().map(m => `${+m.slice(5)}월 ${p.byMonth[m].n}건 ${won(p.byMonth[m].amount)}`).join('<br>')}</div>`,
    async p => {
      let saved = 0;
      for (let i = 0; i < p.rows.length; i += 400) { const r = await apiPost({ action: 'bp_card_save', rows: p.rows.slice(i, i + 400) }); saved += r.saved; }
      return `카드수금 ${saved}건을 저장했습니다.`;
    });

  /* ── 컨트롤 ── */
  const ys = q('#bpYear'); const cy = new Date().getFullYear();
  for (let y = cy + 1; y >= cy - 4; y--) ys.insertAdjacentHTML('beforeend', `<option value="${y}" ${y === S.year ? 'selected' : ''}>${y}년</option>`);
  ys.addEventListener('change', () => { S.year = +ys.value; S.ym = null; load(); });
  q('#bpMonth').addEventListener('change', e => { S.ym = e.target.value; build(); });
  q('#bpMode').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.mode = b.dataset.m; q('#bpMode').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); build(); });
  q('#bpUnit').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.unit = +b.dataset.u; q('#bpUnit').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); build(); });
  q('#bpReload').addEventListener('click', () => load());

  let inited = false;
  window.initBranchPl = function () { if (!inited) { inited = true; } load(); };
})();
