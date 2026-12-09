/* ledger.js — 자금현황 / 자금일보 / 더존 대조 / 데이터 관리 (관리자 전용) */
(function () {
  'use strict';
  const C = window.LedgerCore;
  const root = document.getElementById('section-ledger');
  if (!root || !C) return;

  /* ── 유틸 ── */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const fmt = n => (n == null || isNaN(n)) ? '-' : Math.round(n).toLocaleString('ko-KR');
  const fmtSigned = n => (n == null || isNaN(n)) ? '-' : (n > 0 ? '+' : '') + Math.round(n).toLocaleString('ko-KR');
  const q = (sel, el) => (el || root).querySelector(sel);
  const hrPassword = () => sessionStorage.getItem('chwork_hr_pw') || '';
  const apiBase = () => {
    const saved = localStorage.getItem('chwork_api_base');
    return (saved && saved.trim()) ? saved.trim().replace(/\/$/, '') : window.location.origin;
  };
  const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  const dow = iso => WEEK[new Date(iso + 'T00:00:00Z').getUTCDay()];

  async function apiGet(params) {
    const res = await fetch(apiBase() + '/api/ledger?' + new URLSearchParams(params), { headers: { 'X-HR-Password': hrPassword() } });
    return handle(res);
  }
  async function apiPost(body) {
    const res = await fetch(apiBase() + '/api/ledger', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-HR-Password': hrPassword() }, body: JSON.stringify(body),
    });
    return handle(res);
  }
  async function handle(res) {
    let data = null;
    try { data = await res.json(); } catch (e) { /* ignore */ }
    if (res.status === 401) throw new Error('인증이 필요합니다. 그룹웨어에 다시 로그인해 주세요.');
    if (!res.ok || !data || data.ok === false) throw new Error((data && data.message) || `요청 실패(${res.status})`);
    return data;
  }

  /* ── 뼈대 ── */
  root.innerHTML = `
  <style>
    #section-ledger .ld-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 14px}
    #section-ledger .ld-tab{padding:7px 14px;border-radius:8px;border:1px solid var(--border);background:var(--surface);color:var(--text-secondary);font-size:13px;font-weight:600;cursor:pointer}
    #section-ledger .ld-tab.active{background:var(--text-primary);color:var(--surface);border-color:var(--text-primary)}
    #section-ledger .ld-pane{display:none;flex-direction:column;gap:16px}
    #section-ledger .ld-pane.active{display:flex}
    #section-ledger .ld-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
    #section-ledger input[type=date],#section-ledger input[type=text],#section-ledger input[type=number],#section-ledger select{padding:6px 9px;border:1px solid var(--border-strong);border-radius:8px;background:var(--surface);color:var(--text-primary);font-size:13px}
    #section-ledger .ld-note{font-size:12px;color:var(--text-muted);line-height:1.6}
    #section-ledger .ld-warn{font-size:12.5px;color:var(--red);line-height:1.6}
    #section-ledger .ld-ok{font-size:12.5px;color:var(--green);line-height:1.6}
    #section-ledger .ld-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}
    #section-ledger .ld-kpi{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:12px 14px}
    #section-ledger .ld-kpi .l{font-size:11px;color:var(--text-muted);margin-bottom:4px}
    #section-ledger .ld-kpi .v{font-size:19px;font-weight:700;font-variant-numeric:tabular-nums}
    #section-ledger .ld-kpi .s{font-size:11px;color:var(--text-secondary);margin-top:2px}
    #section-ledger .pos{color:var(--green)} #section-ledger .neg{color:var(--red)}
    #section-ledger .ld-map{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:8px 14px;margin:10px 0}
    #section-ledger .ld-map label{display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--text-secondary)}
    #section-ledger .ld-map select{width:100%}
    #section-ledger .ld-scroll{max-height:420px;overflow:auto}
    #section-ledger tr.ld-click{cursor:pointer}
    #section-ledger tr.ld-detail td{background:var(--bg);font-size:12px}
    #section-ledger .ld-chart{position:relative;height:280px}
    #section-ledger #ldOpPrev,#section-ledger #ldVcPrev,#section-ledger #ldVMap{margin-bottom:12px}
  </style>
  <div class="content">
    <div id="ldGate" class="panel" style="display:none">
      <p class="ld-warn">이 메뉴는 관리자 전용입니다. 그룹웨어에 로그인한 뒤 다시 열어 주세요.</p>
    </div>
    <div id="ldMain">
      <div class="ld-tabs">
        <button class="ld-tab active" data-pane="fund">오늘의 자금</button>
        <button class="ld-tab" data-pane="daily">자금일보</button>
        <button class="ld-tab" data-pane="verify">더존 대조</button>
        <button class="ld-tab" data-pane="data">데이터 관리</button>
      </div>
      <div class="ld-pane active" id="ldPane-fund"></div>
      <div class="ld-pane" id="ldPane-daily"></div>
      <div class="ld-pane" id="ldPane-verify"></div>
      <div class="ld-pane" id="ldPane-data"></div>
    </div>
  </div>`;

  const state = { status: null, loaded: {}, chart: null };

  root.querySelectorAll('.ld-tab').forEach(btn => btn.addEventListener('click', () => showPane(btn.dataset.pane)));

  function showPane(name) {
    root.querySelectorAll('.ld-tab').forEach(b => b.classList.toggle('active', b.dataset.pane === name));
    root.querySelectorAll('.ld-pane').forEach(p => p.classList.toggle('active', p.id === 'ldPane-' + name));
    if (!state.loaded[name]) { state.loaded[name] = true; panes[name](); }
  }

  async function loadStatus() {
    state.status = await apiGet({ action: 'status' });
    return state.status;
  }

  function emptyNotice() {
    const s = state.status;
    if (!s) return '';
    if (!s.voucher_last) return '<p class="ld-warn">전표 데이터가 아직 없습니다. “데이터 관리” 탭에서 기초잔액과 전표를 먼저 올려 주세요.</p>';
    if (!s.cash_account_count) return '<p class="ld-warn">현금성 계정이 지정되지 않았습니다. “데이터 관리” 탭의 계정 분류에서 현금·예금 계정에 체크해 주세요.</p>';
    if (!s.opening_as_of) return '<p class="ld-warn">기초잔액이 없어 잔액이 전표 누계만으로 계산됩니다. “데이터 관리” 탭에서 2025년 말 기초잔액을 올려 주세요.</p>';
    return '';
  }

  /* ═════════ 1) 오늘의 자금 ═════════ */
  async function renderFund(dateStr) {
    const pane = q('#ldPane-fund');
    pane.innerHTML = '<p class="ld-note">불러오는 중…</p>';
    try {
      if (!state.status) await loadStatus();
      const date = dateStr || state.status.voucher_last || todayISO();
      const d = await apiGet({ action: 'fund', date });
      const t = d.total;
      const chg = t.change;
      pane.innerHTML = `
        <div class="ld-row">
          <label>기준일 <input type="date" id="ldFundDate" value="${esc(d.date)}"></label>
          <button class="secondary" id="ldFundGo">조회</button>
          <span class="ld-note">전표 반영 기간: ${esc(state.status.voucher_first || '-')} ~ ${esc(state.status.voucher_last || '-')}</span>
        </div>
        ${emptyNotice()}
        <div class="ld-kpis">
          <div class="ld-kpi"><div class="l">현금성 자산 잔액</div><div class="v">${fmt(t.balance)}</div><div class="s">전일 ${fmt(t.prev_balance)}</div></div>
          <div class="ld-kpi"><div class="l">전일 대비</div><div class="v ${chg >= 0 ? 'pos' : 'neg'}">${fmtSigned(chg)}</div><div class="s">${esc(d.date)} (${dow(d.date)})</div></div>
          <div class="ld-kpi"><div class="l">당일 입금</div><div class="v">${fmt(t.in)}</div><div class="s">계좌 간 이체 제외</div></div>
          <div class="ld-kpi"><div class="l">당일 출금</div><div class="v">${fmt(t.out)}</div><div class="s">계좌 간 이체 제외</div></div>
          <div class="ld-kpi"><div class="l">이번 달 입금</div><div class="v">${fmt(t.month_in)}</div><div class="s">월초 잔액 ${fmt(t.month_open)}</div></div>
          <div class="ld-kpi"><div class="l">이번 달 출금</div><div class="v">${fmt(t.month_out)}</div><div class="s">순증감 ${fmtSigned(t.month_in - t.month_out)}</div></div>
        </div>
        <div class="panel">
          <div class="panel-header"><h2 style="font-size:15px">계좌별 잔액</h2></div>
          <div class="table-wrap"><table class="table">
            <thead><tr><th>계정</th><th class="num">전일 잔액</th><th class="num">입금</th><th class="num">출금</th><th class="num">잔액</th></tr></thead>
            <tbody>${d.accounts.map(a => `<tr><td>${esc(a.name)} <span class="ld-note">${esc(a.code)}</span></td><td class="num">${fmt(a.prev_balance)}</td><td class="num">${fmt(a.in)}</td><td class="num">${fmt(a.out)}</td><td class="num"><b>${fmt(a.balance)}</b></td></tr>`).join('') || '<tr><td colspan="5" class="ld-note">현금성 계정이 없습니다.</td></tr>'}
            <tr><td><b>합계</b></td><td class="num"><b>${fmt(t.prev_balance)}</b></td><td class="num"><b>${fmt(d.accounts.reduce((s, a) => s + a.in, 0))}</b></td><td class="num"><b>${fmt(d.accounts.reduce((s, a) => s + a.out, 0))}</b></td><td class="num"><b>${fmt(t.balance)}</b></td></tr>
            </tbody></table></div>
          <p class="ld-note" style="margin-top:8px">계좌별 입금·출금에는 계좌 간 이체가 포함됩니다. 위 요약 숫자에서는 이체를 뺀 실제 입출금만 보여 줍니다.</p>
        </div>
        <div class="panel">
          <div class="panel-header"><h2 style="font-size:15px">최근 90일 자금 추이</h2></div>
          <div class="ld-chart"><canvas id="ldTrend"></canvas></div>
        </div>`;
      q('#ldFundGo').onclick = () => renderFund(q('#ldFundDate').value);
      q('#ldFundDate').onkeydown = e => { if (e.key === 'Enter') renderFund(q('#ldFundDate').value); };
      drawTrend(d.trend);
    } catch (e) {
      pane.innerHTML = `<p class="ld-warn">${esc(e.message)}</p>`;
    }
  }

  function drawTrend(trend) {
    if (typeof Chart === 'undefined') return;
    if (state.chart) { state.chart.destroy(); state.chart = null; }
    const ctx = q('#ldTrend');
    if (!ctx) return;
    state.chart = new Chart(ctx, {
      data: {
        labels: trend.map(x => x.date.slice(5)),
        datasets: [
          { type: 'line', label: '잔액', data: trend.map(x => x.balance), yAxisID: 'y1', borderColor: '#2563eb', backgroundColor: '#2563eb', pointRadius: 0, tension: 0.15, order: 1 },
          { type: 'bar', label: '입금', data: trend.map(x => x.in), yAxisID: 'y', backgroundColor: 'rgba(22,163,74,0.55)', order: 2 },
          { type: 'bar', label: '출금', data: trend.map(x => -x.out), yAxisID: 'y', backgroundColor: 'rgba(220,38,38,0.55)', order: 3 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        scales: {
          y: { position: 'left', title: { display: true, text: '입·출금' }, ticks: { callback: v => (v / 10000).toLocaleString('ko-KR') + '만' } },
          y1: { position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: '잔액' }, ticks: { callback: v => (v / 10000).toLocaleString('ko-KR') + '만' } },
          x: { ticks: { maxTicksLimit: 12 } },
        },
        plugins: { tooltip: { callbacks: { label: c => `${c.dataset.label}: ${fmt(Math.abs(c.parsed.y))}` } } },
      },
    });
  }

  /* ═════════ 2) 자금일보 ═════════ */
  async function renderDaily(from, to) {
    const pane = q('#ldPane-daily');
    if (!state.status) { try { await loadStatus(); } catch (e) { pane.innerHTML = `<p class="ld-warn">${esc(e.message)}</p>`; return; } }
    const last = state.status.voucher_last || todayISO();
    to = to || last;
    from = from || (to.slice(0, 8) + '01');
    pane.innerHTML = `
      <div class="ld-row">
        <label>시작 <input type="date" id="ldDFrom" value="${esc(from)}"></label>
        <label>종료 <input type="date" id="ldDTo" value="${esc(to)}"></label>
        <button class="secondary" id="ldDGo">조회</button>
        <button class="secondary" id="ldDCsv" disabled>CSV 내려받기</button>
        <span class="ld-note">최대 93일. 날짜 줄을 누르면 그날의 입출금 내역이 펼쳐집니다.</span>
      </div>
      <div id="ldDBody"><p class="ld-note">불러오는 중…</p></div>`;
    q('#ldDGo').onclick = () => renderDaily(q('#ldDFrom').value, q('#ldDTo').value);
    try {
      const d = await apiGet({ action: 'daily', from, to });
      const days = d.days;
      const showAll = false;
      const rows = days.map(x => {
        const quiet = !x.has_activity;
        return `<tr class="ld-click ${quiet ? 'ld-quiet' : ''}" data-d="${x.date}" style="${quiet ? 'color:var(--text-muted)' : ''}">
          <td>${x.date.slice(5)} (${dow(x.date)})</td><td class="num">${fmt(x.prev_balance)}</td>
          <td class="num">${fmt(x.in)}</td><td class="num">${fmt(x.out)}</td><td class="num">${x.transfer ? fmt(x.transfer) : '-'}</td>
          <td class="num"><b>${fmt(x.balance)}</b></td></tr>`;
      }).join('');
      const sumIn = days.reduce((s, x) => s + x.in, 0), sumOut = days.reduce((s, x) => s + x.out, 0);
      q('#ldDBody').innerHTML = `
        <div class="ld-kpis">
          <div class="ld-kpi"><div class="l">기초 잔액</div><div class="v">${fmt(days[0].prev_balance)}</div></div>
          <div class="ld-kpi"><div class="l">기간 입금</div><div class="v">${fmt(sumIn)}</div></div>
          <div class="ld-kpi"><div class="l">기간 출금</div><div class="v">${fmt(sumOut)}</div></div>
          <div class="ld-kpi"><div class="l">기말 잔액</div><div class="v">${fmt(days[days.length - 1].balance)}</div></div>
        </div>
        <div class="panel"><div class="ld-scroll"><table class="table">
          <thead><tr><th>일자</th><th class="num">전일 잔액</th><th class="num">입금</th><th class="num">출금</th><th class="num">계좌 간 이체</th><th class="num">잔액</th></tr></thead>
          <tbody id="ldDRows">${rows}</tbody></table></div>
          <p class="ld-note" style="margin-top:8px">입금·출금은 계좌 간 이체를 뺀 금액입니다. 이체 금액은 참고용으로 따로 표시합니다.</p></div>`;
      q('#ldDCsv').disabled = false;
      q('#ldDCsv').onclick = () => downloadCsv(d);
      q('#ldDRows').addEventListener('click', ev => {
        const tr = ev.target.closest('tr.ld-click'); if (!tr) return;
        toggleDayDetail(tr, d);
      });
    } catch (e) {
      q('#ldDBody').innerHTML = `<p class="ld-warn">${esc(e.message)}</p>`;
    }
  }

  async function toggleDayDetail(tr, daily) {
    const next = tr.nextElementSibling;
    if (next && next.classList.contains('ld-detail')) { next.remove(); return; }
    const date = tr.dataset.d;
    const det = document.createElement('tr');
    det.className = 'ld-detail';
    det.innerHTML = '<td colspan="6">불러오는 중…</td>';
    tr.after(det);
    try {
      const day = daily.days.find(x => x.date === date);
      const accRows = daily.accounts.map(a => ({ a, v: day.accounts[a.code] })).filter(x => x.v.in || x.v.out)
        .map(x => `<tr><td>${esc(x.a.name)}</td><td class="num">${fmt(x.v.in)}</td><td class="num">${fmt(x.v.out)}</td><td class="num">${fmt(x.v.balance)}</td></tr>`).join('');
      const L = await apiGet({ action: 'lines', from: date, to: date });
      const lines = L.lines.map(l => `<tr><td>${esc(l.voucher_no)}</td><td>${esc(l.account_name)}</td>
        <td class="num">${l.debit > 0 ? fmt(l.debit) : ''}</td><td class="num">${l.credit > 0 ? fmt(l.credit) : ''}</td>
        <td>${esc(l.counter || '')}</td><td>${esc(l.partner_name || '')}</td><td>${esc(l.summary || '')}</td></tr>`).join('');
      det.innerHTML = `<td colspan="6">
        ${accRows ? `<table class="table" style="margin-bottom:10px"><thead><tr><th>계좌</th><th class="num">입금</th><th class="num">출금</th><th class="num">잔액</th></tr></thead><tbody>${accRows}</tbody></table>` : ''}
        ${lines ? `<table class="table"><thead><tr><th>전표</th><th>계좌</th><th class="num">입금(차변)</th><th class="num">출금(대변)</th><th>상대 계정</th><th>거래처</th><th>적요</th></tr></thead><tbody>${lines}</tbody></table>` : '<span class="ld-note">이 날은 현금성 계정 거래가 없습니다.</span>'}</td>`;
    } catch (e) { det.innerHTML = `<td colspan="6" class="ld-warn">${esc(e.message)}</td>`; }
  }

  function downloadCsv(d) {
    const head = ['일자', '전일잔액', '입금', '출금', '계좌간이체', '잔액'].concat(d.accounts.map(a => a.name + ' 잔액'));
    const lines = [head].concat(d.days.map(x => [x.date, x.prev_balance, x.in, x.out, x.transfer, x.balance].concat(d.accounts.map(a => x.accounts[a.code].balance))));
    const csv = '﻿' + lines.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `자금일보_${d.days[0].date}_${d.days[d.days.length - 1].date}.csv`;
    a.click(); URL.revokeObjectURL(a.href);
  }

  /* ═════════ 엑셀 읽기 + 열 매핑 공용 ═════════ */
  function readWorkbook(file) {
    return new Promise((resolve, reject) => {
      if (typeof XLSX === 'undefined') return reject(new Error('엑셀 라이브러리를 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.'));
      const fr = new FileReader();
      fr.onerror = () => reject(new Error('파일을 읽지 못했습니다.'));
      fr.onload = () => {
        try {
          const wb = XLSX.read(new Uint8Array(fr.result), { type: 'array', cellDates: false });
          resolve(wb);
        } catch (e) { reject(new Error('엑셀 파일을 해석하지 못했습니다: ' + e.message)); }
      };
      fr.readAsArrayBuffer(file);
    });
  }
  const sheetRows = (wb, name) => XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' });

  /* 매핑 위젯: host 안에 시트 선택 + 제목줄 + 열 선택을 그린다 */
  function mapperUI(host, up, fields, onChange) {
    const labelOpts = sel => '<option value="-1">(사용 안 함)</option>' + up.labels.map((l, i) => `<option value="${i}" ${sel === i ? 'selected' : ''}>${colName(i)}열 · ${esc(l || '(빈 제목)')}</option>`).join('');
    host.innerHTML = `
      <div class="ld-row">
        ${up.wb.SheetNames.length > 1 ? `<label>시트 <select data-k="__sheet">${up.wb.SheetNames.map(n => `<option ${n === up.sheet ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>` : ''}
        <label>제목줄(행 번호) <input type="number" min="1" max="60" style="width:70px" data-k="__header" value="${up.headerRow + 1}"></label>
        ${up.extra || ''}
      </div>
      <div class="ld-map">${fields.map(f => `<label>${esc(f.label)}${f.required ? ' *' : ''}<select data-k="${f.key}">${labelOpts(up.mapping[f.key])}</select></label>`).join('')}</div>`;
    host.querySelectorAll('select,input').forEach(el => el.addEventListener('change', () => {
      const k = el.dataset.k;
      if (k === '__sheet') { up.sheet = el.value; up.rows = sheetRows(up.wb, up.sheet); redetect(up, fields); }
      else if (k === '__header') { up.headerRow = Math.max(0, (parseInt(el.value, 10) || 1) - 1); up.labels = C.buildLabels(up.rows, up.headerRow); up.mapping = C.autoMap(up.labels, fields); }
      else if (k && !k.startsWith('__')) { up.mapping[k] = parseInt(el.value, 10); onChange(); return; }
      else { onChange(); return; }
      mapperUI(host, up, fields, onChange); onChange();
    }));
  }
  function colName(i) { let s = ''; i += 1; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  function redetect(up, fields) { const h = C.detectHeader(up.rows, fields); up.headerRow = h.headerRow; up.labels = h.labels; up.mapping = h.mapping; }
  async function loadFileInto(file, fields) {
    const wb = await readWorkbook(file);
    const sheet = wb.SheetNames[0];
    const up = { wb, sheet, file, rows: sheetRows(wb, sheet) };
    redetect(up, fields);
    return up;
  }

  /* ═════════ 3) 더존 대조 ═════════ */
  const V = { up: null };
  function renderVerify() {
    const pane = q('#ldPane-verify');
    pane.innerHTML = `
      <div class="panel">
        <div class="panel-header"><h2 style="font-size:15px">더존 합계잔액시산표와 대조</h2></div>
        <p class="ld-note">더존에서 <b>1월 1일부터 기준일까지</b> 누계로 뽑은 합계잔액시산표(ACB0021) 엑셀을 올리면, 이 시스템이 전표로 계산한 계정별 잔액과 비교합니다.</p>
        <div class="ld-row" style="margin-top:10px">
          <label>기준일 <input type="date" id="ldVDate"></label>
          <label class="upload-card" for="ldVFile" style="min-width:240px"><strong>시산표 엑셀</strong><span class="file-name" id="ldVName">파일 선택</span><input type="file" id="ldVFile" accept=".xlsx,.xls"></label>
        </div>
        <div id="ldVMap"></div>
        <div class="ld-row"><button class="primary" id="ldVRun" disabled>대조 실행</button></div>
        <div id="ldVOut"></div>
      </div>`;
    loadStatus().then(s => { q('#ldVDate').value = s.voucher_last || todayISO(); }).catch(() => { q('#ldVDate').value = todayISO(); });
    q('#ldVFile').onchange = async ev => {
      const f = ev.target.files[0]; if (!f) return;
      q('#ldVName').textContent = f.name;
      try {
        V.up = await loadFileInto(f, C.BALANCE_FIELDS);
        mapperUI(q('#ldVMap'), V.up, C.BALANCE_FIELDS, () => {});
        q('#ldVRun').disabled = false;
      } catch (e) { q('#ldVOut').innerHTML = `<p class="ld-warn">${esc(e.message)}</p>`; }
    };
    q('#ldVRun').onclick = runVerify;
  }

  const normName = s => String(s || '').replace(/\s+/g, '').toLowerCase();

  async function runVerify() {
    const out = q('#ldVOut');
    const date = q('#ldVDate').value;
    if (!date) { out.innerHTML = '<p class="ld-warn">기준일을 선택해 주세요.</p>'; return; }
    if (V.up.mapping.account_code < 0 && V.up.mapping.account_name < 0) { out.innerHTML = '<p class="ld-warn">계정코드나 계정과목 열을 지정해 주세요.</p>'; return; }
    out.innerHTML = '<p class="ld-note">계산 중…</p>';
    try {
      const duzon = C.buildBalances(V.up.rows, V.up.headerRow, V.up.mapping);
      const tb = (await apiGet({ action: 'tb', to: date })).rows;
      const useCode = V.up.mapping.account_code >= 0;
      const ours = new Map();
      tb.forEach(r => ours.set(useCode ? r.account_code : normName(r.account_name), r));
      const typeOf = r => r ? r.acct_type : null;
      const seen = new Set();
      const diffs = [], onlyDz = [];
      let matched = 0, same = 0;
      duzon.rows.forEach(x => {
        const key = useCode ? x.account_code : normName(x.account_name);
        const mine = ours.get(key);
        let dz = x.balance;
        if (x.natural && mine && (typeOf(mine) === 'liability' || typeOf(mine) === 'equity' || typeOf(mine) === 'revenue')) dz = -x.balance;
        if (!mine) { if (Math.abs(dz) >= 1) onlyDz.push({ code: x.account_code, name: x.account_name, dz }); return; }
        seen.add(key); matched++;
        const diff = Number(mine.ending) - dz;
        if (Math.abs(diff) < 1) same++; else diffs.push({ code: mine.account_code, name: mine.account_name, mine: Number(mine.ending), dz, diff });
      });
      const onlyMine = tb.filter(r => !seen.has(useCode ? r.account_code : normName(r.account_name)) && Math.abs(Number(r.ending)) >= 1)
        .map(r => ({ code: r.account_code, name: r.account_name, mine: Number(r.ending) }));
      const allGood = !diffs.length && !onlyDz.length && !onlyMine.length;
      out.innerHTML = `
        <div class="ld-kpis" style="margin-top:12px">
          <div class="ld-kpi"><div class="l">비교한 계정</div><div class="v">${matched}</div></div>
          <div class="ld-kpi"><div class="l">일치</div><div class="v pos">${same}</div></div>
          <div class="ld-kpi"><div class="l">금액 차이</div><div class="v ${diffs.length ? 'neg' : ''}">${diffs.length}</div></div>
          <div class="ld-kpi"><div class="l">한쪽에만 있음</div><div class="v ${(onlyDz.length + onlyMine.length) ? 'neg' : ''}">${onlyDz.length + onlyMine.length}</div></div>
        </div>
        ${allGood ? '<p class="ld-ok" style="margin-top:10px">✔ 더존 시산표와 모든 계정의 잔액이 일치합니다.</p>' : ''}
        ${diffs.length ? `<h3 style="font-size:13px;margin:14px 0 6px">금액 차이 (시스템 − 더존)</h3><div class="ld-scroll"><table class="table"><thead><tr><th>계정</th><th class="num">시스템</th><th class="num">더존</th><th class="num">차이</th></tr></thead><tbody>${diffs.map(x => `<tr><td>${esc(x.name)} <span class="ld-note">${esc(x.code)}</span></td><td class="num">${fmt(x.mine)}</td><td class="num">${fmt(x.dz)}</td><td class="num neg">${fmtSigned(x.diff)}</td></tr>`).join('')}</tbody></table></div>` : ''}
        ${onlyDz.length ? `<h3 style="font-size:13px;margin:14px 0 6px">더존에만 있는 계정</h3><table class="table"><thead><tr><th>계정</th><th class="num">더존 잔액</th></tr></thead><tbody>${onlyDz.map(x => `<tr><td>${esc(x.name)} <span class="ld-note">${esc(x.code)}</span></td><td class="num">${fmt(x.dz)}</td></tr>`).join('')}</tbody></table>` : ''}
        ${onlyMine.length ? `<h3 style="font-size:13px;margin:14px 0 6px">시스템에만 있는 계정</h3><table class="table"><thead><tr><th>계정</th><th class="num">시스템 잔액</th></tr></thead><tbody>${onlyMine.map(x => `<tr><td>${esc(x.name)} <span class="ld-note">${esc(x.code)}</span></td><td class="num">${fmt(x.mine)}</td></tr>`).join('')}</tbody></table>` : ''}
        <p class="ld-note" style="margin-top:12px">차이가 나면 ① 기준일·기간(1/1부터 누계인지) ② 해당 기간 전표 업로드 여부 ③ 기초잔액 ④ 계정 코드 일치를 순서대로 확인해 보세요. 이월이익잉여금은 전년도 결산 반영 방식에 따라 기초잔액 파일과 달라질 수 있습니다.</p>`;
    } catch (e) { out.innerHTML = `<p class="ld-warn">${esc(e.message)}</p>`; }
  }

  /* ═════════ 4) 데이터 관리 ═════════ */
  const D = { opening: null, voucher: null, accounts: [] };
  async function renderData() {
    const pane = q('#ldPane-data');
    pane.innerHTML = '<p class="ld-note">불러오는 중…</p>';
    try { await loadStatus(); } catch (e) { pane.innerHTML = `<p class="ld-warn">${esc(e.message)}</p>`; return; }
    const s = state.status;
    pane.innerHTML = `
      <div class="panel">
        <div class="panel-header"><h2 style="font-size:15px">현재 데이터</h2></div>
        <p class="ld-note">기초잔액 기준일: <b>${esc(s.opening_as_of || '없음')}</b> · 전표 범위: <b>${esc(s.voucher_first || '-')} ~ ${esc(s.voucher_last || '-')}</b> · 계정 ${s.account_count}개 (현금성 ${s.cash_account_count}개)</p>
      </div>

      <div class="panel" id="ldOpenPanel">
        <div class="panel-header"><h2 style="font-size:15px">① 기초잔액 올리기 (2025년 말 이월 시산표)</h2></div>
        <p class="ld-note">더존의 2025년 말 합계잔액시산표(또는 재무상태표 이월 기준 계정별 잔액) 엑셀입니다. 같은 기준일을 다시 올리면 통째로 교체됩니다. 손익 계정은 새 회계연도에 0으로 시작하므로 영향을 주지 않습니다.</p>
        <div class="ld-row" style="margin-top:8px">
          <label>기준일 <input type="date" id="ldOpDate" value="2025-12-31"></label>
          <label class="upload-card" for="ldOpFile" style="min-width:240px"><strong>기초잔액 엑셀</strong><span class="file-name" id="ldOpName">파일 선택</span><input type="file" id="ldOpFile" accept=".xlsx,.xls"></label>
        </div>
        <div id="ldOpMap"></div><div id="ldOpPrev"></div>
        <div class="ld-row"><button class="primary" id="ldOpGo" disabled>기초잔액 저장</button></div>
      </div>

      <div class="panel" id="ldVoucherPanel">
        <div class="panel-header"><h2 style="font-size:15px">② 전표 올리기 (더존 전표 엑셀)</h2></div>
        <p class="ld-note">매일 이번 달 1일부터 오늘까지의 전표를 한 번에 뽑아 올리면 됩니다. 파일에 들어 있는 <b>날짜 범위의 기존 전표는 새 파일로 통째로 교체</b>되므로, 더존에서 수정·삭제한 전표도 그대로 반영됩니다. 일부 계정만 뽑은 파일은 올리지 마세요.</p>
        <div class="ld-row" style="margin-top:8px">
          <label>일자에 연도가 없을 때 연도 <input type="number" id="ldVYear" style="width:90px" value="${new Date().getFullYear()}"></label>
          <label class="upload-card" for="ldVcFile" style="min-width:240px"><strong>전표 엑셀</strong><span class="file-name" id="ldVcName">파일 선택</span><input type="file" id="ldVcFile" accept=".xlsx,.xls"></label>
        </div>
        <div id="ldVcMap"></div><div id="ldVcPrev"></div>
        <div class="ld-row"><button class="primary" id="ldVcGo" disabled>전표 업로드 확정</button><span id="ldVcProg" class="ld-note"></span></div>
      </div>

      <div class="panel" id="ldApiPanel">
        <div class="panel-header"><h2 style="font-size:15px">②-2 더존 API로 전표 가져오기 ${s.api_ready ? '' : '<span class="ld-note" style="margin-left:8px">(연동 준비 중)</span>'}</h2></div>
        <p class="ld-note">엑셀 없이 더존에서 바로 전표를 가져옵니다. 가져온 전표도 엑셀과 같이 미리보기를 거친 뒤 확정하며, 같은 기간의 기존 전표는 교체됩니다.</p>
        <div class="ld-row" style="margin-top:8px">
          <label>시작 <input type="date" id="ldApiFrom" value="${new Date().toISOString().slice(0, 8)}01"></label>
          <label>종료 <input type="date" id="ldApiTo" value="${todayISO()}"></label>
          <button class="primary" id="ldApiGo">더존 API에서 가져오기</button>
        </div>
        <div id="ldApiOut" style="margin-top:10px"></div>
      </div>

      <div class="panel">
        <div class="panel-header"><h2 style="font-size:15px">업로드 이력</h2></div>
        <div class="ld-scroll"><table class="table"><thead><tr><th>일시</th><th>종류</th><th>방식</th><th>파일</th><th>기간</th><th class="num">행수</th><th class="num">차변 합계</th><th class="num">대변 합계</th><th>상태</th></tr></thead>
        <tbody>${s.uploads.map(u => `<tr><td>${esc(String(u.created_at).slice(0, 16).replace('T', ' '))}</td><td>${u.kind === 'voucher' ? '전표' : '기초잔액'}</td><td>${u.source === 'api' ? 'API' : '엑셀'}</td><td>${esc(u.file_name || '')}</td><td>${esc(u.date_from || '')}${u.date_to && u.date_to !== u.date_from ? ' ~ ' + esc(u.date_to) : ''}</td><td class="num">${fmt(u.row_count)}</td><td class="num">${fmt(u.debit_total)}</td><td class="num">${fmt(u.credit_total)}</td><td>${{ committed: '반영됨', pending: '미확정', replaced: '교체됨' }[u.status] || esc(u.status)}</td></tr>`).join('') || '<tr><td colspan="9" class="ld-note">이력이 없습니다.</td></tr>'}</tbody></table></div>
      </div>

      <div class="panel">
        <div class="panel-header"><h2 style="font-size:15px">③ 계정 분류 (현금성 계정 지정)</h2></div>
        <p class="ld-note">전표를 올리면 새 계정이 자동으로 추가되며 분류는 추정값입니다. <b>자금현황에 포함할 현금·예금 계정에 체크</b>하고, 구분이 틀린 계정은 바로잡아 저장하세요. (단기금융상품·정기적금 등을 자금에 포함할지는 직접 정합니다.)</p>
        <div class="ld-row" style="margin:8px 0"><input type="text" id="ldAcFilter" placeholder="계정명·코드 검색"><label><input type="checkbox" id="ldAcCashOnly"> 현금성만</label><button class="primary" id="ldAcSave">변경 저장</button><span id="ldAcMsg" class="ld-note"></span></div>
        <div class="ld-scroll"><table class="table"><thead><tr><th>코드</th><th>계정과목</th><th>구분</th><th>현금성</th></tr></thead><tbody id="ldAcBody"></tbody></table></div>
      </div>`;

    q('#ldOpFile').onchange = async ev => {
      const f = ev.target.files[0]; if (!f) return;
      q('#ldOpName').textContent = f.name;
      try {
        D.opening = await loadFileInto(f, C.BALANCE_FIELDS);
        mapperUI(q('#ldOpMap'), D.opening, C.BALANCE_FIELDS, previewOpening);
        previewOpening();
      } catch (e) { q('#ldOpPrev').innerHTML = `<p class="ld-warn">${esc(e.message)}</p>`; }
    };
    q('#ldOpGo').onclick = saveOpening;

    q('#ldVcFile').onchange = async ev => {
      const f = ev.target.files[0]; if (!f) return;
      q('#ldVcName').textContent = f.name;
      try {
        D.voucher = await loadFileInto(f, C.VOUCHER_FIELDS);
        mapperUI(q('#ldVcMap'), D.voucher, C.VOUCHER_FIELDS, previewVouchers);
        previewVouchers();
      } catch (e) { q('#ldVcPrev').innerHTML = `<p class="ld-warn">${esc(e.message)}</p>`; }
    };
    q('#ldApiGo').onclick = importFromApi;
    q('#ldVYear').onchange = () => { if (D.voucher) previewVouchers(); };
    q('#ldVcGo').onclick = uploadVouchers;
    loadAccounts();
  }

  /* 기초잔액 */
  function previewOpening() {
    const host = q('#ldOpPrev'), go = q('#ldOpGo');
    go.disabled = true;
    const up = D.opening; if (!up) return;
    if (up.mapping.account_code < 0) { host.innerHTML = '<p class="ld-warn">계정코드 열이 필요합니다. 코드 열을 지정해 주세요.</p>'; return; }
    const r = C.buildBalances(up.rows, up.headerRow, up.mapping);
    D.openingRows = r.rows;
    const bad = r.rows.filter(x => !x.account_code);
    const diff = Math.round(r.stats.debit - r.stats.credit);
    host.innerHTML = `<p class="ld-note">계정 ${r.stats.count}개 · 차변 잔액 ${fmt(r.stats.debit)} · 대변 잔액 ${fmt(r.stats.credit)} ·
      ${diff === 0 ? '<span class="ld-ok">차대 일치</span>' : `<span class="ld-warn">차대 차이 ${fmtSigned(diff)} (시산표 전체 합계가 아닌 계정만 올렸다면 정상일 수 있습니다)</span>`}
      ${r.stats.split ? '' : '<br><span class="ld-warn">차변/대변 잔액 열이 아닌 단일 잔액 열은 부호 구분이 불가능합니다. 차변·대변 잔액 열을 지정해 주세요.</span>'}</p>`;
    go.disabled = !(r.rows.length && r.stats.split && !bad.length);
  }
  async function saveOpening() {
    const go = q('#ldOpGo'); go.disabled = true;
    const asOf = q('#ldOpDate').value;
    if (!asOf) { alert('기준일을 선택해 주세요.'); go.disabled = false; return; }
    if (!confirm(`${asOf} 기준 기초잔액 ${D.openingRows.length}개 계정을 저장합니다.\n같은 기준일의 기존 기초잔액은 교체됩니다.`)) { go.disabled = false; return; }
    try {
      const res = await apiPost({ action: 'opening_replace', as_of_date: asOf, file_name: D.opening.file.name, rows: D.openingRows.map(x => ({ account_code: x.account_code, account_name: x.account_name, balance: x.balance })) });
      state.loaded = {}; state.status = null;
      q('#ldOpPrev').innerHTML = `<p class="ld-ok">기초잔액 ${res.rows}개 계정을 저장했습니다.</p>`;
      loadAccounts(); loadStatus().catch(() => {});
    } catch (e) { q('#ldOpPrev').innerHTML = `<p class="ld-warn">${esc(e.message)}</p>`; go.disabled = false; }
  }

  /* 전표 */
  function previewVouchers() {
    const host = q('#ldVcPrev'), go = q('#ldVcGo');
    go.disabled = true;
    const up = D.voucher; if (!up) return;
    const miss = C.VOUCHER_FIELDS.filter(f => f.required && up.mapping[f.key] < 0).map(f => f.label);
    const hasAmt = up.mapping.debit >= 0 || up.mapping.credit >= 0 || (up.mapping.side >= 0 && up.mapping.amount >= 0);
    if (miss.length || !hasAmt) {
      host.innerHTML = `<p class="ld-warn">필수 열을 지정해 주세요: ${esc(miss.concat(hasAmt ? [] : ['차변·대변 금액']).join(', '))}</p>`; return;
    }
    const r = C.buildVouchers(up.rows, up.headerRow, up.mapping, { year: parseInt(q('#ldVYear').value, 10) || null });
    D.voucherRows = r.rows;
    const st = r.stats;
    const balDiff = Math.round(st.debit - st.credit);
    const warns = [];
    if (r.errors.length) warns.push(`<span class="ld-warn">오류 ${r.errors.length}건 — 해결 전에는 업로드할 수 없습니다:<br>${r.errors.slice(0, 8).map(esc).join('<br>')}${r.errors.length > 8 ? '<br>…' : ''}</span>`);
    if (balDiff !== 0 || st.unbalanced) warns.push(`<span class="ld-warn">차대 불일치: 전체 차이 ${fmtSigned(balDiff)}, 전표 단위 불일치 ${st.unbalanced}건${st.unbalancedKeys.length ? ' (예: ' + esc(st.unbalancedKeys.slice(0, 3).join(', ')) + ')' : ''}. 일부 행만 뽑은 파일이거나 열 지정이 틀렸을 수 있습니다.</span>`);
    const sample = r.rows.slice(0, 6).map(x => `<tr><td>${x.voucher_date}</td><td>${esc(x.voucher_no)}</td><td>${esc(x.account_code)}</td><td>${esc(x.account_name)}</td><td class="num">${fmt(x.debit)}</td><td class="num">${fmt(x.credit)}</td><td>${esc(x.partner_name)}</td><td>${esc(x.summary)}</td></tr>`).join('');
    host.innerHTML = `
      <p class="ld-note">전표 ${fmt(st.count)}행 · 기간 ${esc(st.dateFrom || '-')} ~ ${esc(st.dateTo || '-')} · 차변 ${fmt(st.debit)} · 대변 ${fmt(st.credit)} · 제외된 줄 ${r.skipped}개(빈 줄·합계 줄)</p>
      ${warns.length ? `<p>${warns.join('<br>')}</p>` : '<p class="ld-ok">✔ 차대 일치, 오류 없음</p>'}
      <div class="ld-scroll" style="max-height:200px"><table class="table"><thead><tr><th>일자</th><th>번호</th><th>코드</th><th>계정</th><th class="num">차변</th><th class="num">대변</th><th>거래처</th><th>적요</th></tr></thead><tbody>${sample}</tbody></table></div>`;
    go.disabled = !(st.count && !r.errors.length);
  }
  async function uploadVouchers() {
    const go = q('#ldVcGo'), prog = q('#ldVcProg');
    const rows = D.voucherRows, st = C.voucherStats(rows);
    const unb = st.unbalanced || Math.round(st.debit - st.credit) !== 0;
    const msg = `${st.dateFrom} ~ ${st.dateTo} 기간의 기존 전표가 이 파일(${fmt(rows.length)}행)로 교체됩니다.` + (unb ? '\n\n⚠ 차대가 맞지 않는 전표가 있습니다. 그래도 진행할까요?' : '\n\n진행할까요?');
    if (!confirm(msg)) return;
    go.disabled = true;
    let uploadId = null;
    try {
      uploadId = (await apiPost({ action: 'upload_start', file_name: D.voucher.file.name })).upload_id;
      const CH = 1500;
      for (let i = 0; i < rows.length; i += CH) {
        prog.textContent = `전송 중… ${Math.min(i + CH, rows.length).toLocaleString('ko-KR')} / ${rows.length.toLocaleString('ko-KR')}`;
        await apiPost({ action: 'upload_chunk', upload_id: uploadId, rows: rows.slice(i, i + CH) });
      }
      prog.textContent = '확정 중…';
      const res = (await apiPost({ action: 'upload_commit', upload_id: uploadId })).result;
      prog.innerHTML = `<span class="ld-ok">완료: ${fmt(res.rows)}행 반영 (${esc(res.date_from)} ~ ${esc(res.date_to)}), 교체된 기존 ${fmt(res.replaced_rows)}행</span>`;
      state.loaded = {}; state.status = null;
      loadStatus().then(() => { state.loaded.data = true; }).catch(() => {});
    } catch (e) {
      prog.innerHTML = `<span class="ld-warn">${esc(e.message)}</span>`;
      if (uploadId) { try { await apiPost({ action: 'upload_cancel', upload_id: uploadId }); } catch (e2) { /* 미확정 업로드는 자동 정리됨 */ } }
      go.disabled = false;
    }
  }

  /* 더존 API 가져오기 (미확정으로 받아 미리보기 후 확정) */
  async function importFromApi() {
    const out = q('#ldApiOut'), go = q('#ldApiGo');
    const from = q('#ldApiFrom').value, to = q('#ldApiTo').value;
    if (!from || !to) { out.innerHTML = '<p class="ld-warn">기간을 선택해 주세요.</p>'; return; }
    go.disabled = true; out.innerHTML = '<p class="ld-note">더존에서 가져오는 중…</p>';
    try {
      const res = await apiPost({ action: 'api_import', date_from: from, date_to: to });
      const st = res.stats, diff = Math.round(st.debit - st.credit);
      const bad = diff !== 0 || st.unbalanced;
      out.innerHTML = `
        <p class="ld-note">전표 ${fmt(st.count)}행 · 기간 ${esc(st.date_from)} ~ ${esc(st.date_to)} · 차변 ${fmt(st.debit)} · 대변 ${fmt(st.credit)}</p>
        ${bad ? `<p class="ld-warn">차대 불일치: 전체 차이 ${fmtSigned(diff)}, 전표 단위 불일치 ${st.unbalanced}건</p>` : '<p class="ld-ok">✔ 차대 일치</p>'}
        <div class="ld-row"><button class="primary" id="ldApiOk">확정 (${esc(st.date_from)} ~ ${esc(st.date_to)} 기존 전표 교체)</button><button class="secondary" id="ldApiNo">취소</button></div>`;
      q('#ldApiNo').onclick = async () => {
        try { await apiPost({ action: 'upload_cancel', upload_id: res.upload_id }); } catch (e) { /* 자동 정리됨 */ }
        out.innerHTML = '<p class="ld-note">취소했습니다.</p>';
      };
      q('#ldApiOk').onclick = async () => {
        if (bad && !confirm('차대가 맞지 않는 전표가 있습니다. 그래도 확정할까요?')) return;
        try {
          const r = (await apiPost({ action: 'upload_commit', upload_id: res.upload_id })).result;
          out.innerHTML = `<p class="ld-ok">완료: ${fmt(r.rows)}행 반영 (${esc(r.date_from)} ~ ${esc(r.date_to)}), 교체된 기존 ${fmt(r.replaced_rows)}행</p>`;
          state.loaded = {}; state.status = null;
        } catch (e) { out.innerHTML = `<p class="ld-warn">${esc(e.message)}</p>`; }
      };
    } catch (e) {
      out.innerHTML = `<p class="ld-warn">${esc(e.message)}</p>`;
    } finally { go.disabled = false; }
  }

  /* 계정 분류 */
  const TYPES = [['asset', '자산'], ['liability', '부채'], ['equity', '자본'], ['revenue', '수익'], ['expense', '비용']];
  async function loadAccounts() {
    try {
      D.accounts = (await apiGet({ action: 'accounts' })).accounts;
      D.dirty = {};
      drawAccounts();
      q('#ldAcFilter').oninput = drawAccounts;
      q('#ldAcCashOnly').onchange = drawAccounts;
      q('#ldAcSave').onclick = saveAccounts;
    } catch (e) { const b = q('#ldAcBody'); if (b) b.innerHTML = `<tr><td colspan="4" class="ld-warn">${esc(e.message)}</td></tr>`; }
  }
  function drawAccounts() {
    const f = (q('#ldAcFilter').value || '').trim().toLowerCase(), cashOnly = q('#ldAcCashOnly').checked;
    const list = D.accounts.filter(a => (!f || (a.account_code + ' ' + (a.account_name || '')).toLowerCase().includes(f)) && (!cashOnly || (D.dirty[a.account_code] ? D.dirty[a.account_code].is_cash : a.is_cash)));
    q('#ldAcBody').innerHTML = list.slice(0, 400).map(a => {
      const cur = D.dirty[a.account_code] || a;
      return `<tr><td>${esc(a.account_code)}</td><td>${esc(a.account_name)}</td>
        <td><select data-c="${esc(a.account_code)}" data-f="acct_type">${TYPES.map(t => `<option value="${t[0]}" ${cur.acct_type === t[0] ? 'selected' : ''}>${t[1]}</option>`).join('')}</select></td>
        <td><input type="checkbox" data-c="${esc(a.account_code)}" data-f="is_cash" ${cur.is_cash ? 'checked' : ''}></td></tr>`;
    }).join('') + (list.length > 400 ? `<tr><td colspan="4" class="ld-note">${list.length - 400}개 더 있습니다. 검색으로 좁혀 주세요.</td></tr>` : '') || '<tr><td colspan="4" class="ld-note">계정이 없습니다. 전표나 기초잔액을 먼저 올려 주세요.</td></tr>';
    q('#ldAcBody').querySelectorAll('select,input').forEach(el => el.onchange = () => {
      const code = el.dataset.c, base = D.accounts.find(a => a.account_code === code);
      const cur = D.dirty[code] || Object.assign({}, base);
      cur[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value;
      D.dirty[code] = cur;
      q('#ldAcMsg').textContent = `변경 ${Object.keys(D.dirty).length}건 (저장 전)`;
    });
  }
  async function saveAccounts() {
    const list = Object.values(D.dirty);
    if (!list.length) { q('#ldAcMsg').textContent = '변경된 내용이 없습니다.'; return; }
    try {
      await apiPost({ action: 'accounts_save', accounts: list });
      list.forEach(x => { const a = D.accounts.find(y => y.account_code === x.account_code); if (a) Object.assign(a, x); });
      D.dirty = {};
      q('#ldAcMsg').innerHTML = '<span class="ld-ok">저장했습니다.</span>';
      state.loaded.fund = false; state.loaded.daily = false; state.status = null;
    } catch (e) { q('#ldAcMsg').innerHTML = `<span class="ld-warn">${esc(e.message)}</span>`; }
  }

  /* ── 진입 ── */
  const panes = { fund: () => renderFund(), daily: () => renderDaily(), verify: renderVerify, data: renderData };
  window.initLedger = function () {
    if (!hrPassword()) { q('#ldGate').style.display = ''; q('#ldMain').style.display = 'none'; return; }
    q('#ldGate').style.display = 'none'; q('#ldMain').style.display = '';
    if (!state.loaded.fund) { state.loaded.fund = true; renderFund(); }
  };
})();
