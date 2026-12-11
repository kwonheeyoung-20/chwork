/* ledger.js — 자금현황 / 자금일보 / 더존 대조 / 데이터 관리 (관리자 전용) */
(function () {
  'use strict';
  const C = window.LedgerCore;
  const root = document.getElementById('section-ledger');
  if (!root || !C) return;

  /* ── 유틸 ── */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const fmt = n => (n == null || isNaN(n)) ? '-' : (Math.round(n) || 0).toLocaleString('ko-KR');
  const fmtSigned = n => (n == null || isNaN(n)) ? '-' : (n > 0 ? '+' : '') + (Math.round(n) || 0).toLocaleString('ko-KR');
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
    #section-ledger .ld-sumbar{display:flex;flex-wrap:wrap;gap:6px 22px;align-items:baseline;padding:10px 14px;margin:8px 0 10px;border:1px solid var(--border);border-radius:10px;background:var(--surface);font-size:14px}
    #section-ledger .ld-sumbar b{font-size:16px}
    #section-ledger .ld-onepage{display:grid;grid-template-columns:590px minmax(0,1fr);gap:12px;align-items:start}
    #section-ledger .ld-onepage.ld-cmpgrid{grid-template-columns:700px minmax(0,1fr)}
    @media (max-width:1250px){#section-ledger .ld-onepage,#section-ledger .ld-onepage.ld-cmpgrid{grid-template-columns:1fr}}
    #section-ledger .ld-dense .table th,#section-ledger .ld-dense .table td{padding:4px 6px;font-size:12.5px;white-space:nowrap}
    #section-ledger .ld-dense td.ld-t{max-width:140px;overflow:hidden;text-overflow:ellipsis}
    #section-ledger .ld-dense .table tfoot td{position:sticky;bottom:0;background:var(--bg);border-top:1px solid var(--border)}
    #section-ledger .ld-fit{max-height:calc(100vh - 330px);min-height:240px;overflow:auto}
    #section-ledger .ld-grp td{background:var(--bg)}
    #section-ledger tr.ld-sel td{background:rgba(37,99,235,.12)!important}
    #section-ledger td.ld-ell{max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #section-ledger .ld-subtab{padding:6px 12px;border-radius:8px;border:1px solid var(--border);background:var(--surface);color:var(--text-secondary);font-size:13px;font-weight:600;cursor:pointer}
    #section-ledger .ld-subtab.active{background:var(--accent,#1d4ed8);color:#fff;border-color:var(--accent,#1d4ed8)}
    #section-ledger .ld-fgrp{display:grid;grid-template-columns:3fr 2fr 1fr;gap:26px;margin-bottom:8px}
    #section-ledger .ld-fcap{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:var(--cap);margin:0 0 9px 4px}
    #section-ledger .ld-fcap i{display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--cap);box-shadow:0 0 0 3px var(--capbg)}
    #section-ledger .ld-frow{display:grid;gap:14px}
    #section-ledger .ld-g-fund{--cap:#1d5fb4;--capbg:#cfe2fa} #section-ledger .ld-g-claim{--cap:#c2610c;--capbg:#fbdcb8} #section-ledger .ld-g-save{--cap:#5a43c4;--capbg:#dcd5f8}
    #section-ledger .ld3{position:relative;border-radius:16px;padding:16px 16px 14px;color:var(--tx);overflow:hidden;min-width:0;
      background:linear-gradient(165deg,var(--hi) 0%,var(--mid) 55%,var(--lo) 100%);border:1px solid var(--bd);
      box-shadow:inset 0 2px 0 rgba(255,255,255,.95),inset 0 -3px 0 var(--edge),0 2px 3px rgba(15,23,42,.18),0 14px 26px -8px var(--sh);transition:transform .15s,box-shadow .15s}
    #section-ledger .ld3:hover{transform:translateY(-4px);box-shadow:inset 0 2px 0 rgba(255,255,255,.95),inset 0 -3px 0 var(--edge),0 3px 4px rgba(15,23,42,.2),0 22px 34px -10px var(--sh)}
    #section-ledger .ld3:before{content:"";position:absolute;left:0;right:0;top:0;height:7px;background:var(--bar)}
    #section-ledger .ld3:after{content:"";position:absolute;right:-26px;top:-30px;width:90px;height:90px;border-radius:50%;background:radial-gradient(circle,rgba(255,255,255,.55),rgba(255,255,255,0) 70%)}
    #section-ledger .ld3 .ic{display:inline-flex;flex:none;width:30px;height:30px;border-radius:10px;align-items:center;justify-content:center;font-size:15px;margin-right:8px;background:linear-gradient(180deg,var(--bar2),var(--bar));color:#fff;box-shadow:0 4px 8px var(--sh),inset 0 1px 0 rgba(255,255,255,.45);text-shadow:0 1px 1px rgba(0,0,0,.25)}
    #section-ledger .ld3 .l{font-size:12.5px;font-weight:700;display:flex;align-items:center;margin-top:5px;position:relative;z-index:1}
    #section-ledger .ld3 .v{font-size:22px;font-weight:800;margin-top:10px;letter-spacing:-.4px;font-variant-numeric:tabular-nums;text-shadow:0 1px 0 rgba(255,255,255,.7);position:relative;z-index:1;white-space:nowrap}
    #section-ledger .ld3 .s{font-size:11px;margin-top:3px;opacity:.88;font-weight:500;position:relative;z-index:1;word-break:keep-all}
    #section-ledger .c-navy{--bd:#08275a;--hi:#3b86d6;--mid:#1f63b8;--lo:#0f438a;--edge:rgba(0,0,0,.25);--sh:rgba(15,67,138,.7);--bar:#9fd0ff;--bar2:rgba(255,255,255,.35);--tx:#fff}
    #section-ledger .c-gsolid{--bd:#115a18;--hi:#52c24c;--mid:#2e9e34;--lo:#1a7821;--edge:rgba(0,0,0,.28);--sh:rgba(27,122,34,.75);--bar:#b6f0a8;--bar2:rgba(255,255,255,.35);--tx:#fff}
    #section-ledger .c-rsolid{--bd:#701212;--hi:#f26464;--mid:#d63a3a;--lo:#a52020;--edge:rgba(0,0,0,.28);--sh:rgba(190,40,40,.75);--bar:#ffc2c2;--bar2:rgba(255,255,255,.35);--tx:#fff}
    #section-ledger .c-tsolid{--bd:#054d43;--hi:#2cc8ae;--mid:#0f9f8a;--lo:#08776a;--edge:rgba(0,0,0,.28);--sh:rgba(8,119,106,.75);--bar:#aef2e4;--bar2:rgba(255,255,255,.35);--tx:#fff}
    #section-ledger .c-psolid{--bd:#6a0f3c;--hi:#f0609c;--mid:#cf2f78;--lo:#a01d58;--edge:rgba(0,0,0,.28);--sh:rgba(180,40,100,.75);--bar:#ffc4de;--bar2:rgba(255,255,255,.35);--tx:#fff}
    #section-ledger .c-gsolid .v,#section-ledger .c-rsolid .v,#section-ledger .c-tsolid .v,#section-ledger .c-psolid .v{text-shadow:0 2px 3px rgba(0,0,0,.4)}
    #section-ledger .c-gsolid .ic,#section-ledger .c-rsolid .ic,#section-ledger .c-tsolid .ic,#section-ledger .c-psolid .ic{background:rgba(255,255,255,.25)}
    #section-ledger .c-navy .v{text-shadow:0 2px 3px rgba(0,0,0,.4)} #section-ledger .c-navy .ic{background:rgba(255,255,255,.25)}
    #section-ledger .c-slate{--bd:#c3ccda;--hi:#f6f8fb;--mid:#e6ebf2;--lo:#d3dbe6;--edge:rgba(70,90,120,.22);--sh:rgba(90,110,140,.3);--bar:#8593a8;--bar2:#b0bbcb;--tx:#4a5a70}
    #section-ledger .ld3.big .v{font-size:27px} #section-ledger .ld-kp6 .ld3.big .v{font-size:30px}
    #section-ledger .c-blue{--bd:#6aa6e6;--hi:#f2f8ff;--mid:#d6e8fb;--lo:#b3d3f4;--edge:rgba(40,110,200,.28);--sh:rgba(31,99,184,.6);--bar:#1f63b8;--bar2:#4c93e6;--tx:#0b3a73}
    #section-ledger .c-sky{--bd:#7cc3e8;--hi:#f1fbff;--mid:#d4f0fb;--lo:#aee1f5;--edge:rgba(20,140,190,.28);--sh:rgba(14,140,196,.55);--bar:#0e8cc4;--bar2:#42b7e6;--tx:#07456a}
    #section-ledger .c-amber{--bd:#f0b259;--hi:#fff8e6;--mid:#ffe6b0;--lo:#fbd079;--edge:rgba(200,120,10,.3);--sh:rgba(214,130,10,.6);--bar:#d97a06;--bar2:#f2a63b;--tx:#5a3205}
    #section-ledger .c-coral{--bd:#f09a78;--hi:#fff3ec;--mid:#fed3bf;--lo:#fabb9d;--edge:rgba(205,80,35,.3);--sh:rgba(220,85,40,.6);--bar:#dc4f1f;--bar2:#f07d52;--tx:#6a230d}
    #section-ledger .c-violet{--bd:#a89ff0;--hi:#f7f5ff;--mid:#dcd6fb;--lo:#c2baf5;--edge:rgba(95,75,205,.3);--sh:rgba(100,80,215,.6);--bar:#5a43c4;--bar2:#8672ee;--tx:#2d2278}
    #section-ledger .c-green{--bd:#8cc65a;--hi:#f3fbe9;--mid:#d5eeb4;--lo:#b6df86;--edge:rgba(70,140,20,.3);--sh:rgba(70,140,20,.6);--bar:#3f8f12;--bar2:#6fbf3a;--tx:#1d4608}
    #section-ledger .c-red{--bd:#f09090;--hi:#fff2f2;--mid:#fbcdcd;--lo:#f6a9a9;--edge:rgba(210,50,50,.3);--sh:rgba(215,55,55,.6);--bar:#d63030;--bar2:#f06666;--tx:#6a1515}
    #section-ledger .c-teal{--bd:#59c2b0;--hi:#effcf9;--mid:#c3f0e7;--lo:#92e0d1;--edge:rgba(10,140,120,.3);--sh:rgba(10,150,130,.6);--bar:#0b8f7b;--bar2:#2fc2ab;--tx:#05453b}
    #section-ledger .c-rose{--bd:#e48fb3;--hi:#fff1f6;--mid:#fbcfe0;--lo:#f4a8c8;--edge:rgba(200,50,110,.3);--sh:rgba(205,50,115,.6);--bar:#c92a6d;--bar2:#ea6a9f;--tx:#6a1236}
    #section-ledger .ld-kp6{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:14px;margin-top:30px}
    @media(min-width:1100px){#section-ledger .ld-kp6{grid-template-columns:1.65fr repeat(5,minmax(0,1fr))}}
    #section-ledger tr.ld-sub td{font-weight:700;cursor:default}
    #section-ledger tr.ld-sub-cash td,#section-ledger tr.ld-sub-fund td{background:#cfe0fa;color:#0f3a85;font-size:13.5px;border-top:3px double #5b8fe0;border-bottom:2px solid #5b8fe0}
    #section-ledger .ld-p3d{border-radius:16px;border:1px solid #dbe2ee;box-shadow:inset 0 2px 0 #fff,0 2px 3px rgba(15,23,42,.1),0 18px 32px -14px rgba(15,23,42,.4)}
    #section-ledger .ld-p3d th{background:linear-gradient(180deg,#ece9ff,#d9d3fa)!important;color:#2d2278!important;font-weight:700}
    #section-ledger .ld-chip{font-size:11.5px;padding:4px 11px;border-radius:999px;background:linear-gradient(180deg,#8672ee,#5a43c4);color:#fff;box-shadow:0 3px 7px rgba(90,67,196,.55),inset 0 1px 0 rgba(255,255,255,.4);font-weight:600}
    @media(max-width:1100px){#section-ledger .ld-fgrp{grid-template-columns:1fr}}
    #section-ledger .ld-tab.ld-right{margin-left:auto;border-style:dashed}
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
    /* 카드 슬림화: 높이·그림자·광택을 줄여 화면에서 차지하는 비율을 낮춤 */
    #section-ledger .ld3{padding:9px 14px 9px;border-radius:12px}
    #section-ledger .ld3:before{height:4px}
    #section-ledger .ld3:after{display:none}
    #section-ledger .ld3:hover{transform:none}
    #section-ledger .ld3 .ic{width:22px;height:22px;border-radius:7px;font-size:11px;margin-right:6px;box-shadow:0 2px 4px var(--sh),inset 0 1px 0 rgba(255,255,255,.4)}
    #section-ledger .ld3 .l{font-size:12px;margin-top:2px}
    #section-ledger .ld3 .v{font-size:19px;margin-top:4px}
    #section-ledger .ld3 .s{font-size:10.5px;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    #section-ledger .ld3.big .v{font-size:22px} #section-ledger .ld-kp6 .ld3.big .v{font-size:24px}
    #section-ledger .ld-frow{gap:10px} #section-ledger .ld-kp6{gap:10px;margin-top:14px}
    @media screen and (max-width:700px){
      #section-ledger .ld-pane>*,#section-ledger #ldFundSum>*,#section-ledger .panel,#section-ledger .ld-g-fund,#section-ledger .ld-g-claim,#section-ledger .ld-g-save{min-width:0;max-width:100%}
      #section-ledger .ld-onepage,#section-ledger .ld-onepage.ld-cmpgrid,#section-ledger .ld-fgrp{grid-template-columns:minmax(0,1fr)!important}
      #section-ledger .ld-scroll{max-width:100%;overflow-x:auto}
      #section-ledger .ld-frow,#section-ledger .ld-kp6{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px}
      #section-ledger .ld-frow>.ld3.big,#section-ledger .ld-kp6>.ld3.big,#section-ledger .ld-frow>.ld3:only-child{grid-column:1/-1}
      #section-ledger .ld3{padding:10px 11px;min-width:0}
      #section-ledger .ld3 .l{font-size:12px;white-space:normal}
      #section-ledger .ld3 .v,#section-ledger .ld-kp6 .ld3.big .v{font-size:clamp(15px,4.8vw,20px);white-space:nowrap;letter-spacing:-.3px}
      #section-ledger .ld3.big .v,#section-ledger .ld-kp6 .ld3.big .v{font-size:clamp(18px,6.2vw,25px)}
      #section-ledger .ld3 .s{font-size:11px;word-break:keep-all;overflow-wrap:anywhere;white-space:normal;overflow:visible}
      #section-ledger .table th,#section-ledger .table td{padding:6px 7px;font-size:12px}
      #section-ledger .ld-t{max-width:110px}
      #section-ledger .ld-2col{grid-template-columns:minmax(0,1fr)!important}
      #section-ledger .panel{overflow-x:auto}
      #section-ledger .ld-frow>.ld3.c-slate,#section-ledger .ld-g-fund .ld-frow>.ld3:first-child{grid-column:1/-1}
      #section-ledger .ld-kp6>.ld3:nth-child(even):last-child{grid-column:1/-1}
    }
  </style>
  <div class="content">
    <div id="ldGate" class="panel" style="display:none">
      <p class="ld-warn">이 메뉴는 관리자 전용입니다. 그룹웨어에 로그인한 뒤 다시 열어 주세요.</p>
    </div>
    <div id="ldMain">
      <div class="ld-tabs">
        <button class="ld-tab active" data-pane="fund">오늘의 자금</button>
        <button class="ld-tab" data-pane="daily">자금일보</button>
        <button class="ld-tab" data-pane="cmp">현금 비교</button>
        <button class="ld-tab" data-pane="pl">재무제표</button>
        <button class="ld-tab ld-right" data-pane="data">데이터 관리</button>
      </div>
      <div class="ld-pane active" id="ldPane-fund"></div>
      <div class="ld-pane" id="ldPane-daily"></div>
      <div class="ld-pane" id="ldPane-cmp"></div>
      <div class="ld-pane" id="ldPane-pl"></div>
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
    if (!s.partner_opening_as_of) return '<p class="ld-warn">거래처별 기초잔액이 없어 은행 계좌별 잔액이 “(거래처 미지정)”에 합쳐져 보일 수 있습니다. “데이터 관리” 탭에서 거래처원장(잔액)을 올려 주세요.</p>';
    return '';
  }

  /* ═════════ 1) 오늘의 자금 ═════════ */
  /* 오늘의 자금 상단 요약: 현금 / 예금(외화 포함) / 미수금 / 단기금융상품(계약 정보) + 외화 환율 비교 */
  function groupsFromFund(accts) {
    const gs = [];
    accts.forEach(a => { const code = String(a.code).split('|')[0]; let g = gs.find(x => x.code === code);
      if (!g) { g = { code, name: a.account, bal: 0, bank: BANK_RE.test(a.account || '') }; gs.push(g); } g.bal += a.balance; });
    return { groups: gs.sort((x, y) => x.code.localeCompare(y.code)) };
  }
  function fundSummaryHtml(date, S, SF, CD, pending) {
    if (!S || !S.groups) return '';
    const sum = { cash: 0, dep: 0, fx: 0, stf: 0, recv: 0, bill: 0, other: 0 }, fxCodes = [], otherNames = [];
    S.groups.forEach(g => {
      if (/외화/.test(g.name)) { sum.fx += g.bal; fxCodes.push(g); }
      else if (/단기금융/.test(g.name)) sum.stf += g.bal;
      else if (/받을어음/.test(g.name)) sum.bill += g.bal;
      else if (/미수/.test(g.name)) sum.recv += g.bal;
      else if (g.bank) sum.dep += g.bal;
      else if (g.code === '10100' || /^현금/.test(g.name)) sum.cash += g.bal;
      else { sum.other += g.bal; otherNames.push(`${g.name} ${fmt(g.bal)}`); }
    });
    // 외화: 환율 비교
    let fxVal = sum.fx, fxLines = '', fxDiff = 0, fxNote = '';
    if (SF && SF.anchored && SF.rows) {
      const rows = SF.rows.filter(r => r.currency !== '?' && (Math.abs(r.bal_fx) >= 0.005 || Math.abs(r.bal_krw) >= 0.5));
      let val = 0, haveAll = rows.length > 0, book = 0;
      fxLines = rows.map(r => {
        const rt = SF.rates && SF.rates[r.currency], bookRate = r.bal_fx ? r.bal_krw / r.bal_fx : 0;
        book += r.bal_krw;
        if (!rt) { haveAll = false; val += r.bal_krw; return `<tr><td><b>${esc(r.currency)}</b> ${fxFmt(r.bal_fx)}</td><td class="num">${rateFmt(bookRate)}</td><td class="num ld-note" colspan="3">마감환율 미입력</td></tr>`; }
        const v = r.bal_fx * rt.rate, df = v - r.bal_krw; val += v; fxDiff += df;
        return `<tr><td><b>${esc(r.currency)}</b> ${fxFmt(r.bal_fx)}</td><td class="num">${rateFmt(bookRate)}</td><td class="num" style="white-space:nowrap">${rateFmt(rt.rate)} <span class="ld-note">(${esc(rt.date.slice(5))})</span></td><td class="num">${fmt(v)}</td><td class="num ${df >= 0 ? 'pos' : 'neg'}"><b>${fmtSigned(df)}</b></td></tr>`;
      }).join('');
      fxVal = sum.fx - book + val;   // 통화별 합계가 장부와 다를 때도 장부 잔액 기준으로 평가차액만 반영
      if (!haveAll && rows.length) fxNote = '마감환율이 없는 통화는 장부금액으로 계산했습니다. 자금일보 하단에서 환율을 입력·저장하세요.';
    } else if (sum.fx && !(pending && pending.fx)) fxNote = '통화별 외화 잔액이 등록되지 않았습니다(자금일보 하단 “외화 기준 잔액”).';
    const fxBook = sum.fx, avail = sum.cash + sum.dep + fxBook, availEval = sum.cash + sum.dep + fxVal;   // 가용자금은 재무상태표와 같은 장부 기준, 외화 평가 반영액은 별도 표기
    // 단기금융상품 계약 정보
    const todayS = todayISO();
    const docs = ((CD && CD.documents) || []).filter(x => x.doc_group === 'financial' && !x.terminated_date)
      .sort((a, b) => (a.contract_end_date || '9999').localeCompare(b.contract_end_date || '9999'));
    const dd = e => { if (!e) return ''; const n = Math.round((new Date(e + 'T00:00:00') - new Date(todayS + 'T00:00:00')) / 86400000);
      return n < 0 ? `<span class="neg">만료 D+${-n}</span>` : `<span class="${n <= 14 ? 'neg' : 'ld-note'}">D-${n}</span>`; };
    const contractSum = docs.reduce((a, x) => a + (Number(x.investment_amount) || 0), 0);
    const stfRows = docs.map(x => `<tr><td>${esc(x.vendor_name || '-')}</td><td class="ld-t" title="${esc(x.contract_title || '')}">${esc(x.contract_title || '-')}</td><td class="num">${x.investment_amount != null ? fmt(x.investment_amount) : '-'}</td><td class="num">${x.return_rate != null ? esc(x.return_rate) + '%' : '-'}</td><td>${esc((x.contract_end_date || '').slice(2))} ${dd(x.contract_end_date)}</td></tr>`).join('');
    const stfDiff = sum.stf - contractSum;
    const stfBlock = pending && pending.cd ? '<p class="ld-note">계약 정보를 불러오는 중…</p>' : CD ? `<div class="panel ld-p3d" style="margin:0"><div class="panel-header"><h2 style="font-size:14px"><span class="ld-chip">단기금융상품</span> 계약 현황 <span class="ld-note">(계약/증빙관리의 금융상품 · 해지 제외 · 새로 입력하면 자동 반영)</span></h2></div>
        <div class="ld-scroll"><table class="table ld-dense"><thead><tr><th>금융기관</th><th>상품</th><th class="num">가입금액</th><th class="num">이율</th><th>만기</th></tr></thead>
        <tbody>${stfRows || '<tr><td colspan="5" class="ld-note">등록된 금융상품이 없습니다.</td></tr>'}</tbody>
        <tfoot><tr><td colspan="2"><b>계약 합계</b></td><td class="num"><b>${fmt(contractSum)}</b></td><td colspan="2" class="ld-note">장부 ${fmt(sum.stf)}${Math.abs(stfDiff) >= 1 ? ` · <span class="neg">차이 ${fmtSigned(stfDiff)}</span>` : ' · 일치'}</td></tr></tfoot></table></div></div>`
      : '<p class="ld-note">계약/증빙관리 정보를 불러오지 못했습니다.</p>';
    const fxBlock = fxLines ? `<div class="panel ld-p3d" style="margin:0"><div class="panel-header"><h2 style="font-size:14px"><span class="ld-chip" style="background:linear-gradient(180deg,#42b7e6,#0e8cc4)">외화</span> 장부환율 vs 현재환율</h2></div>
        <table class="table ld-dense"><thead><tr><th>통화·잔액</th><th class="num">장부환율</th><th class="num">현재환율</th><th class="num">평가금액</th><th class="num">환차익(손)</th></tr></thead><tbody>${fxLines}</tbody>
        <tfoot><tr><td colspan="4"><b>합계 환차익(손)</b></td><td class="num ${fxDiff >= 0 ? 'pos' : 'neg'}"><b>${fmtSigned(fxDiff)}</b></td></tr></tfoot></table>${fxNote ? `<p class="ld-note" style="margin-top:4px">${esc(fxNote)}</p>` : ''}</div>`
      : (fxNote ? `<p class="ld-note">${esc(fxNote)}</p>` : '');
    return `<div class="ld-fgrp">
        <div class="ld-g-fund"><div class="ld-fcap"><i></i>가용자금 <span style="font-weight:500;opacity:.8">(바로 쓸 수 있는 돈)</span></div><div class="ld-frow" style="grid-template-columns:repeat(3,minmax(0,1fr))">
          <div class="ld3 c-navy"><div class="l"><span class="ic">◆</span>가용자금 합계</div><div class="v">${fmt(avail)}</div><div class="s" title="장부 기준 금액입니다.${fxDiff ? ` 외화를 현재환율로 평가하면 ${fmt(availEval)} (${fmtSigned(fxDiff)})` : ''}">${fxDiff ? `환율 반영 ${fmt(availEval)}` : '장부 기준'}</div></div>
          <div class="ld3 c-blue"><div class="l"><span class="ic">₩</span>현금</div><div class="v">${fmt(sum.cash)}</div>${sum.other ? `<div class="s" title="${esc(otherNames.join(' / '))}">그 외 현금성 계정 ${fmt(sum.other)}: ${esc(otherNames.join(', '))}</div>` : '<div class="s">&nbsp;</div>'}</div>
          <div class="ld3 c-sky"><div class="l"><span class="ic">▣</span>예금 (외화 포함)</div><div class="v">${fmt(sum.dep + fxBook)}</div><div class="s" title="보통 ${fmt(sum.dep)} · 외화 ${fmt(fxBook)}${fxDiff ? ` · 외화 현재환율 평가 ${fmt(fxVal)} (${fmtSigned(fxDiff)})` : ''}">보통 ${fmt(sum.dep)} · 외화 ${fmt(fxBook)}</div></div>
        </div></div>
        <div class="ld-g-claim"><div class="ld-fcap"><i></i>회수예정자금 <span style="font-weight:500;opacity:.8">(받을어음·미수금)</span></div><div class="ld-frow" style="grid-template-columns:repeat(2,minmax(0,1fr))">
          <div class="ld3 c-amber"><div class="l"><span class="ic">≡</span>받을어음</div><div class="v">${fmt(sum.bill)}</div><div class="s">&nbsp;</div></div>
          <div class="ld3 c-coral"><div class="l"><span class="ic">◔</span>미수금</div><div class="v">${fmt(sum.recv)}</div><div class="s">&nbsp;</div></div>
        </div></div>
        <div class="ld-g-save"><div class="ld-fcap"><i></i>운용자금 <span style="font-weight:500;opacity:.8">(단기금융상품)</span></div><div class="ld-frow" style="grid-template-columns:minmax(0,1fr)">
          <div class="ld3 c-violet"><div class="l"><span class="ic">★</span>단기금융상품</div><div class="v">${fmt(sum.stf)}</div><div class="s">${docs.length}건 계약</div></div>
        </div></div>
      </div>
      <div class="ld-2col" style="display:grid;grid-template-columns:1.3fr 1fr;gap:16px;align-items:start;margin-top:26px">${stfBlock}${pending && pending.fx ? '<p class="ld-note">환율 정보를 불러오는 중…</p>' : fxBlock}</div>`;
  }

  /* 계좌별 잔액: 모든 계정을 계정당 한 줄(위 카드와 같은 순서)로 보여주고, 줄을 누르면 거래처·통화별 세부내역을 펼침 */
  const FUND_OPEN = new Set();
  const fundRank = n => /^현금/.test(n) ? 0 : /외화/.test(n) ? 2 : /받을어음/.test(n) ? 3 : /미수/.test(n) ? 4 : /단기금융/.test(n) ? 5 : BANK_RE.test(n) ? 1 : 6;
  function fundAcctRowsHtml(accts, SF) {
    if (!accts.length) return '<tr><td colspan="5" class="ld-note">현금성 계정이 없습니다.</td></tr>';
    const cells = a => `<td class="num">${fmt(a.prev_balance)}</td><td class="num">${fmt(a.in)}</td><td class="num">${fmt(a.out)}</td><td class="num"><b>${fmt(a.balance)}</b></td>`;
    const gs = {};
    accts.forEach(a => { const code = String(a.code).split('|')[0]; (gs[code] || (gs[code] = { code, name: a.account || code, items: [] })).items.push(a); });
    return Object.values(gs).sort((x, y) => fundRank(x.name) - fundRank(y.name) || x.code.localeCompare(y.code)).map(g => {
      const sum = g.items.reduce((t, a) => ({ prev_balance: t.prev_balance + a.prev_balance, in: t.in + a.in, out: t.out + a.out, balance: t.balance + a.balance }), { prev_balance: 0, in: 0, out: 0, balance: 0 });
      let kids = g.items.filter(a => Math.abs(a.prev_balance) >= 0.5 || a.in || a.out || Math.abs(a.balance) >= 0.5).map(a => ({ label: a.name, o: a }));
      if (/외화/.test(g.name) && SF && SF.anchored && SF.rows) {   // 외화는 통화별로
        const cr = SF.rows.filter(r => Math.abs(r.bal_fx) >= 0.005 || Math.abs(r.bal_krw) >= 0.5 || Math.abs(r.prev_krw) >= 0.5 || r.in_krw || r.out_krw);
        if (cr.length) kids = cr.map(r => ({ label: r.currency === '?' ? '통화 미표기' : `${r.currency} ${fxFmt(r.bal_fx)} @${r.bal_fx ? rateFmt(r.bal_krw / r.bal_fx) : '-'}`, o: { prev_balance: r.prev_krw, in: r.in_krw, out: r.out_krw, balance: r.bal_krw } }));
      }
      const open = FUND_OPEN.has(g.code);
      return `<tr class="ld-click${open ? ' open' : ''}" data-fold="${esc(g.code)}" style="cursor:pointer;background:var(--bg)"><td><span class="ld-arrow">${open ? '▾' : '▸'}</span> <b>${esc(g.name)}</b> <span class="ld-note">${kids.length}건 · 누르면 세부내역${isClaimName(g.name) ? ' · 합계 제외' : ''}</span></td>${cells(sum)}</tr>`
        + kids.map(k => `<tr data-child="${esc(g.code)}" style="${open ? '' : 'display:none'}"><td style="padding-left:26px">${esc(k.label)}</td>${cells(k.o)}</tr>`).join('');
    }).join('');
  }

  async function renderFund(dateStr) {
    const pane = q('#ldPane-fund');
    pane.innerHTML = '<p class="ld-note">불러오는 중…</p>';
    try {
      // 상태 조회를 기다리지 않고 자금 조회와 동시에 실행(날짜를 안 주면 서버가 가장 최근 전표일을 사용)
      const known = dateStr || (state.status && state.status.voucher_last) || '';
      // 계약서류·환율도 자금 조회와 동시에 시작(자금 조회가 끝나길 기다리지 않음)
      const cdP = fetch(apiBase() + '/api/contract_docs', { headers: { 'X-HR-Password': hrPassword() } }).then(r => r.ok ? r.json() : null).catch(() => null);
      const fxDate = known, fxP = known ? apiGet({ action: 'fx', from: known, to: known }).catch(() => null) : null;
      const [d] = await Promise.all([apiGet(known ? { action: 'fund', date: known } : { action: 'fund' }),
        state.status ? null : loadStatus().catch(() => null)]);
      const t = d.total;
      const chg = t.change;
      pane.innerHTML = `
        <div class="ld-row">
          <label>기준일 <input type="date" id="ldFundDate" value="${esc(d.date)}"></label>
          <button class="secondary" id="ldFundGo">조회</button>
          <span class="ld-note">전표 반영 기간: ${esc(state.status.voucher_first || '-')} ~ ${esc(state.status.voucher_last || '-')}</span>
        </div>
        ${emptyNotice()}
        <div id="ldFundSum" data-d="${esc(d.date)}">${fundSummaryHtml(d.date, groupsFromFund(d.accounts), null, null, { fx: true, cd: true })}</div>
        <div class="ld-kp6">
          <div class="ld3 c-navy big"><div class="l"><span class="ic">▣</span>자금 잔액</div><div class="v">${fmt(t.balance)}</div><div class="s">전일 ${fmt(t.prev_balance)}</div></div>
          <div class="ld3 ${chg >= 0 ? 'c-teal' : 'c-rose'}"><div class="l"><span class="ic">${chg >= 0 ? '▲' : '▼'}</span>전일 대비</div><div class="v">${fmtSigned(chg)}</div><div class="s">${esc(d.date)} (${dow(d.date)})</div></div>
          <div class="ld3 c-green"><div class="l"><span class="ic">↓</span>당일 입금</div><div class="v">${fmt(t.in)}</div><div class="s">내부 이동 제외</div></div>
          <div class="ld3 c-red"><div class="l"><span class="ic">↑</span>당일 출금</div><div class="v">${fmt(t.out)}</div><div class="s">내부 이동 제외</div></div>
          <div class="ld3 c-green"><div class="l"><span class="ic">↓</span>이번 달 입금</div><div class="v">${fmt(t.month_in)}</div><div class="s">월초 잔액 ${fmt(t.month_open)}</div></div>
          <div class="ld3 c-red"><div class="l"><span class="ic">↑</span>이번 달 출금</div><div class="v">${fmt(t.month_out)}</div><div class="s">순증감 ${fmtSigned(t.month_in - t.month_out)}</div></div>
        </div>
        <div class="panel ld-p3d" style="margin-top:26px">
          <div class="panel-header"><h2 style="font-size:15px"><span class="ld-chip">계좌별</span> 잔액</h2></div>
          <div class="table-wrap"><table class="table">
            <thead><tr><th>계좌(거래처)</th><th class="num">전일 잔액</th><th class="num">입금</th><th class="num">출금</th><th class="num">잔액</th></tr></thead>
            <tbody id="ldFundBody">${fundAcctRowsHtml(d.accounts)}
            <tr><td><b>합계</b> </td><td class="num"><b>${fmt(t.prev_balance)}</b></td><td class="num"><b>${fmt(d.accounts.reduce((s, a) => s + a.in, 0))}</b></td><td class="num"><b>${fmt(d.accounts.reduce((s, a) => s + a.out, 0))}</b></td><td class="num"><b>${fmt(t.balance)}</b></td></tr>
            </tbody></table></div>
          <p class="ld-note" style="margin-top:8px">계좌별 입금·출금은 증가·감소 전체입니다. 위 카드의 입금·출금은 계좌 간 이체와 어음·미수금 결제 같은 내부 이동을 뺀 금액입니다.</p>
        </div>
        <div class="panel ld-p3d">
          <div class="panel-header"><h2 style="font-size:15px">최근 90일 자금 추이</h2></div>
          <div class="ld-chart"><canvas id="ldTrend"></canvas></div>
        </div>`;
      // 환율·계약 정보는 화면을 먼저 보여 준 뒤, 먼저 도착한 것부터 따로 채움(서로 기다리지 않음)
      let SFv = null, CDv = state.cdCache || undefined, fxDone = false;
      const paint = () => { const h = q('#ldFundSum'); if (!h || h.dataset.d !== d.date) return;
        h.innerHTML = fundSummaryHtml(d.date, groupsFromFund(d.accounts), SFv, CDv || null, { fx: !fxDone, cd: CDv === undefined });
        if (fxDone) { const fb = q('#ldFundBody'); if (fb) { const tot = fb.lastElementChild; fb.innerHTML = fundAcctRowsHtml(d.accounts, SFv); fb.appendChild(tot); } } };
      (fxP && fxDate === d.date ? fxP : apiGet({ action: 'fx', from: d.date, to: d.date }).catch(() => null)).then(r => { SFv = r; fxDone = true; paint(); });
      if (cdP) cdP.then(r => { CDv = r; state.cdCache = r || state.cdCache; paint(); });
      q('#ldFundBody').onclick = ev => {
        const tr = ev.target.closest('tr[data-fold]'); if (!tr) return;
        const open = tr.classList.toggle('open');
        if (open) FUND_OPEN.add(tr.dataset.fold); else FUND_OPEN.delete(tr.dataset.fold);
        tr.querySelector('.ld-arrow').textContent = open ? '▾' : '▸';
        q('#ldFundBody').querySelectorAll(`tr[data-child="${CSS.escape(tr.dataset.fold)}"]`).forEach(r => { r.style.display = open ? '' : 'none'; });
      };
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

  /* ═════════ 2) 자금일보 (한 장) ═════════ */
  const DY = { sel: null, data: null, lines: null, sort: 'seq' };
  const BANK_RE = /예금|금융상품|적금/;

  async function renderDaily(from, to) {
    const pane = q('#ldPane-daily');
    if (!state.status) { try { await loadStatus(); } catch (e) { pane.innerHTML = `<p class="ld-warn">${esc(e.message)}</p>`; return; } }
    to = to || state.status.voucher_last || todayISO();
    from = from || to;
    DY.sel = null;
    pane.innerHTML = `
      <div class="ld-row">
        <label>기간 <input type="date" id="ldDFrom" value="${esc(from)}"> ~ <input type="date" id="ldDTo" value="${esc(to)}"></label>
        <button class="secondary" id="ldDGo">조회</button>
        <button class="secondary" id="ldDCsv" disabled>CSV</button>
        <button class="primary" id="ldDPrint" disabled>보고서 인쇄 · PDF</button>
        <span class="ld-note">하루만 보려면 시작·종료를 같게 합니다(최대 93일). 왼쪽 항목을 누르면 오른쪽에 그 항목의 입출금 내역이 보입니다.</span>
      </div>
      <div id="ldDBody"><p class="ld-note">불러오는 중…</p></div>`;
    q('#ldDGo').onclick = () => renderDaily(q('#ldDFrom').value, q('#ldDTo').value || q('#ldDFrom').value);
    try {
      const [d, L, CB, FX] = await Promise.all([apiGet({ action: 'daily', from, to }), apiGet({ action: 'lines', from, to }),
        Promise.resolve(null), apiGet({ action: 'fx', from, to }).catch(() => null)]);   // 지사별 현금 구분은 자료가 명확해질 때까지 사용하지 않음
      DY.data = dailySummary(d); DY.lines = L; DY.from = from; DY.to = to; DY.branch = CB; DY.fx = FX;
      drawDaily();
      q('#ldDCsv').disabled = false;
      q('#ldDCsv').onclick = () => dailyCsv();
      q('#ldDPrint').disabled = false;
      q('#ldDPrint').onclick = () => printDailyReport();
    } catch (e) { q('#ldDBody').innerHTML = `<p class="ld-warn">${esc(e.message)}</p>`; }
  }

  // 계정(그룹) → 계좌(거래처) 단위로 전일잔액·증가·감소·잔액 집계
const isClaimName = n => /미수|받을어음/.test(n || '');
  function dailySummary(d) {
    const first = d.days[0], last = d.days[d.days.length - 1];
    const keys = d.accounts.map(a => {
      const k = a.code, p = k.indexOf('|');
      let inn = 0, out = 0; d.days.forEach(x => { inn += x.accounts[k].in; out += x.accounts[k].out; });
      return { key: k, code: k.slice(0, p), partner: k.slice(p + 1), name: a.name, acctName: a.account, prev: first.accounts[k].balance - first.accounts[k].in + first.accounts[k].out, inn, out, bal: last.accounts[k].balance };
    });
    const groups = [];
    keys.forEach(x => {
      let g = groups.find(y => y.code === x.code);
      if (!g) { g = { code: x.code, name: x.acctName, prev: 0, inn: 0, out: 0, bal: 0, rows: [], bank: BANK_RE.test(x.acctName) }; groups.push(g); }
      g.prev += x.prev; g.inn += x.inn; g.out += x.out; g.bal += x.bal; g.rows.push(x);
    });
    groups.sort((a, b) => a.code.localeCompare(b.code));
    const sum = arr => arr.reduce((t, g) => ({ prev: t.prev + g.prev, inn: t.inn + g.inn, out: t.out + g.out, bal: t.bal + g.bal }), { prev: 0, inn: 0, out: 0, bal: 0 });
    const kindOf = g => isClaimName(g.name) ? 'claim' : /단기금융/.test(g.name) ? 'stf' : 'cash';
    groups.forEach(g => { g.kind = kindOf(g); });
    const order = { cash: 0, stf: 1, claim: 2 };
    groups.sort((a, b) => order[a.kind] - order[b.kind] || a.code.localeCompare(b.code));
    const cash = sum(groups.filter(g => g.kind === 'cash')), fund = sum(groups.filter(g => g.kind !== 'claim')), claim = sum(groups.filter(g => g.kind === 'claim')), all = sum(groups);
    const tot = fund;
    const tLiq = d.days.reduce((s, x) => s + (x.transfer || 0), 0), tAll = d.days.reduce((s, x) => s + (x.transfer_all != null ? x.transfer_all : (x.transfer || 0)), 0);
    return { groups, tot, cash, fund, claim, all, flowIn: all.inn - tAll, flowOut: all.out - tAll, transfer: tAll, transferLiq: tLiq, prev: first.prev_balance, bal: last.balance,
      gap: (all.prev + (all.inn - tAll) - (all.out - tAll)) - all.bal };
  }

  const fxFmt = n => (n == null || isNaN(n)) ? '-' : Number(n).toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const FX_RE = /\b(USD|JPY|EUR|CNY|GBP|HKD|AUD|CAD|SGD|THB|VND)\b\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*[*xX×]\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i;
  const parseFxJs = t => { const m = FX_RE.exec(t || ''); return m ? m[1].toUpperCase() : null; };
  const TAIL_RE = /\[([^\]\[]{1,12})\]\s*$/;
  const BRANCH_DEFAULT = ['본사', '영남', '강북', '강서', '부천', '동부', '강남'];
  function branchOfJs(partner, summary) {
    const known = new Set(BRANCH_DEFAULT.concat((DY.branch && DY.branch.known) || []));
    let m = TAIL_RE.exec(partner || ''); if (m) return m[1];
    const sm = (summary || '').trim(); m = TAIL_RE.exec(sm);
    if (m) { const parts = m[1].split(/[:;]/); const tag = parts[parts.length - 1].trim(); if (known.has(tag)) return tag; }
    m = new RegExp('^(' + [...known].join('|') + ')[/\\s]').exec(sm); if (m) return m[1];
    return '(지사 미지정)';
  }
  const isBranchAcct = g => !g.bank && /현금/.test(g.name) && DY.branch && DY.branch.branches && DY.branch.branches.length > 0;
  const isFxAcct = g => /외화/.test(g.name) && DY.fx && DY.fx.anchored;

  function lineMatches(l, sel) {
    if (!sel) return true;
    if (l.is_residual) return false;   // 차액 줄은 왼쪽 증가·감소에 이미 포함되어 있어 계정을 고르면 숨김
    if (l.account_code !== sel.code) return false;
    if (sel.branch !== undefined) return (sel.branch === '(기초잔액)') ? false : branchOfJs(l.partner_name, l.summary) === sel.branch;
    if (sel.cur !== undefined) return (parseFxJs(l.summary) || '?') === sel.cur;
    if (sel.partner === undefined) return true;
    const nm = l.partner_name || '(거래처 미지정)';
    return (l.partner_code || '') === sel.partner || (!sel.partner && !l.partner_code) || nm === sel.name;
  }

  const rateFmt = n => (n == null || !isFinite(n)) ? '-' : (Math.abs(n) >= 100 ? n.toFixed(2) : n.toFixed(4));
  function fxRows() { return ((DY.fx && DY.fx.rows) || []).filter(r => Math.abs(r.bal_fx) >= 0.005 || Math.abs(r.bal_krw) >= 0.5 || Math.abs(r.prev_krw) >= 0.5 || r.in_krw || r.out_krw); }
  function fxEval() { // 화면 입력 환율(없으면 저장된 환율)로 평가
    const FX = DY.fx, out = [];
    fxRows().forEach(r => {
      if (r.currency === '?') { out.push({ r, rate: null, val: null, diff: null }); return; }
      const inp = document.querySelector(`.ld-fxrate[data-cur="${r.currency}"]`);
      let rate = inp && inp.value !== '' ? parseFloat(inp.value) : (FX.rates && FX.rates[r.currency] ? FX.rates[r.currency].rate : null);
      if (!(rate > 0)) rate = null;
      out.push({ r, rate, val: rate ? r.bal_fx * rate : null, diff: rate ? r.bal_fx * rate - r.bal_krw : null });
    });
    return out;
  }

  function fxPanelHtml() {
    const FX = DY.fx, to = DY.to;
    if (!FX) return '';
    const fxg = DY.data.groups.find(g => /외화/.test(g.name));
    const anc = FX.anchored ? FX.anchors : [];
    const ancRows = (anc.length ? anc : [{ currency: 'USD' }, { currency: 'JPY' }, {}]).map((a, i) => `<tr><td><input class="ld-ax" data-k="cur" maxlength="3" style="width:56px" value="${esc(a.currency || '')}"></td><td><input class="ld-ax" data-k="fx" type="number" step="any" style="width:140px" value="${a.fx_amount != null ? a.fx_amount : ''}"></td><td><input class="ld-ax" data-k="rate" type="number" step="any" style="width:100px" value="${a.fx_amount ? (a.krw_amount / a.fx_amount).toFixed(4) : ''}"></td><td><input class="ld-ax" data-k="krw" type="number" step="any" style="width:150px" value="${a.krw_amount != null ? a.krw_amount : ''}"></td></tr>`).join('');
    const form = `<details ${FX.anchored ? '' : 'open'} style="margin-top:8px"><summary style="cursor:pointer;font-size:12.5px">외화 기준 잔액 ${FX.anchored ? `등록/수정 (현재 기준일 ${esc(FX.anchor_date)})` : '등록하기'}</summary>
      <p class="ld-note" style="margin:6px 0">장부의 통화별 외화잔액과 환율을 한 번 입력하면, 그 이후 전표는 적요의 <b>USD 1,000.00 * 1,350.00</b> 같은 표기를 읽어 자동으로 늘리고 줄입니다. 적요에 통화 표기가 없는 전표는 “통화 미표기”로 따로 보입니다.</p>
      <div class="ld-row"><label>기준일 <input type="date" id="ldAxDate" value="${esc(FX.anchored ? FX.anchor_date : to)}"></label></div>
      <table class="table" style="width:auto;margin-top:6px"><thead><tr><th>통화</th><th>외화잔액</th><th>장부환율</th><th>원화 장부금액</th></tr></thead><tbody id="ldAxBody">${ancRows}</tbody></table>
      <div class="ld-row" style="margin-top:6px"><button class="primary" id="ldAxSave">기준 잔액 저장</button><span class="ld-note" id="ldAxMsg">환율을 쓰면 원화금액이 자동 계산되고, 원화금액을 직접 고칠 수도 있습니다.</span></div></details>`;
    if (!FX.anchored) return `<div class="panel ld-dense ld-p3d" id="ldFxPanel" style="margin-top:22px"><div class="panel-header"><h2 style="font-size:14px">외화보통예금 통화별 · 마감환율 평가</h2></div><p class="ld-note">통화별 기준 잔액이 아직 없습니다. 아래에 등록하면 통화별로 나뉘고 환차손익을 볼 수 있습니다.</p>${form}</div>`;
    const ev = fxEval(), sumKrw = fxRows().reduce((s, r) => s + r.bal_krw, 0), diff = fxg ? fxg.bal - sumKrw : 0;
    const rows = ev.map(e => { const r = e.r; const rs = FX.rates && FX.rates[r.currency];
      if (r.currency === '?') return `<tr><td>통화 미표기</td><td class="num">-</td><td class="num">-</td><td class="num">${fmt(r.bal_krw)}</td><td></td><td></td><td></td></tr>`;
      return `<tr><td><b>${esc(r.currency)}</b></td><td class="num">${fxFmt(r.bal_fx)}</td><td class="num">${r.bal_fx ? rateFmt(r.bal_krw / r.bal_fx) : '-'}</td><td class="num">${fmt(r.bal_krw)}</td>
        <td class="num"><input class="ld-fxrate" data-cur="${esc(r.currency)}" type="number" step="any" style="width:92px;text-align:right" value="${e.rate || ''}" title="${rs ? '저장된 환율 ' + esc(rs.date) : ''}"></td>
        <td class="num" data-ev="val">${e.val != null ? fmt(e.val) : '-'}</td><td class="num ${e.diff >= 0 ? 'pos' : 'neg'}" data-ev="diff"><b>${e.diff != null ? fmtSigned(e.diff) : '-'}</b></td></tr>`; }).join('');
    const tagged = ev.filter(e => e.diff != null), totDiff = tagged.reduce((s, e) => s + e.diff, 0);
    const unt = (FX.untagged || []);
    return `<div class="panel ld-dense ld-p3d" id="ldFxPanel" style="margin-top:22px"><div class="panel-header"><h2 style="font-size:14px">외화보통예금 통화별 · 마감환율 평가 <span class="ld-note">(${esc(to)} 기준 · 환율을 입력하면 환차손익이 계산됩니다)</span></h2></div>
      <table class="table"><thead><tr><th>통화</th><th class="num">외화잔액</th><th class="num">장부환율</th><th class="num">장부금액(원)</th><th class="num">마감환율</th><th class="num">평가금액(원)</th><th class="num">환차익(손)</th></tr></thead>
      <tbody>${rows}</tbody><tfoot><tr><td colspan="3"><b>합 계</b></td><td class="num"><b>${fmt(sumKrw)}</b></td><td></td><td class="num" id="ldFxTotVal"><b>${tagged.length ? fmt(tagged.reduce((s, e) => s + e.val, 0)) : '-'}</b></td><td class="num ${totDiff >= 0 ? 'pos' : 'neg'}" id="ldFxTotDiff"><b>${tagged.length ? fmtSigned(totDiff) : '-'}</b></td></tr></tfoot></table>
      <div class="ld-row" style="margin-top:6px"><button class="secondary" id="ldFxAuto">환율 자동 가져오기</button><button class="secondary" id="ldFxSave">${esc(to)} 환율 저장</button><span class="ld-note" id="ldFxMsg">환차익(손) = 외화잔액 × 마감환율 − 장부금액. 저장하지 않고 숫자만 바꿔 가며 시뮬레이션해도 됩니다.</span></div>
      ${Math.abs(diff) >= 1 ? `<p class="ld-warn" style="margin-top:6px">외화보통예금 장부 잔액(${fmt(fxg.bal)})과 통화별 합계(${fmt(sumKrw)})가 ${fmtSigned(diff)}원 차이납니다. 기준 잔액의 환율·원화금액을 확인해 주세요.</p>` : ''}
      ${unt.length ? `<details style="margin-top:6px"><summary style="cursor:pointer;font-size:12.5px" class="ld-warn">통화 표기가 없는 외화 전표 ${unt.length}건 (통화별로 나뉘지 않음)</summary><table class="table"><tbody>${unt.map(u => `<tr><td>${esc(u.date.slice(5))}</td><td>${esc(u.no)}</td><td class="num">${fmtSigned(u.krw)}</td><td>${esc(u.summary)}</td></tr>`).join('')}</tbody></table></details>` : ''}
      ${form}</div>`;
  }

  function bindFxPanel() {
    const host = q('#ldFxPanel'); if (!host) return;
    const recalc = () => {
      const ev = fxEval(); let tv = 0, td = 0, n = 0;
      host.querySelectorAll('.ld-fxrate').forEach(inp => {
        const e = ev.find(x => x.r.currency === inp.dataset.cur), tr = inp.closest('tr'); if (!e) return;
        tr.querySelector('[data-ev=val]').textContent = e.val != null ? fmt(e.val) : '-';
        const dc = tr.querySelector('[data-ev=diff]'); dc.innerHTML = `<b>${e.diff != null ? fmtSigned(e.diff) : '-'}</b>`; dc.className = 'num ' + (e.diff >= 0 ? 'pos' : 'neg');
        if (e.diff != null) { tv += e.val; td += e.diff; n++; }
      });
      const a = host.querySelector('#ldFxTotVal'), b = host.querySelector('#ldFxTotDiff');
      if (a) a.innerHTML = `<b>${n ? fmt(tv) : '-'}</b>`; if (b) { b.innerHTML = `<b>${n ? fmtSigned(td) : '-'}</b>`; b.className = 'num ' + (td >= 0 ? 'pos' : 'neg'); }
    };
    host.querySelectorAll('.ld-fxrate').forEach(i => i.addEventListener('input', recalc));
    const au = host.querySelector('#ldFxAuto');
    if (au) au.onclick = async () => {
      const msg = host.querySelector('#ldFxMsg'); msg.textContent = '환율을 가져오는 중…'; au.disabled = true;
      try {
        const r = await apiGet({ action: 'fxrate', date: DY.to });
        if (!r.available) { msg.innerHTML = `<span class="ld-warn">${esc(r.message || '환율을 가져오지 못했습니다. 직접 입력해 주세요.')}</span>`; return; }
        let n = 0;
        host.querySelectorAll('.ld-fxrate').forEach(i => { const v = r.rates[i.dataset.cur]; if (v) { i.value = Number(v.toFixed(4)); i.dispatchEvent(new Event('input')); n++; } });
        msg.innerHTML = `<span class="ld-ok">${esc(r.source)} ${esc(r.date)} 기준 ${n}개 통화를 채웠습니다.${r.date !== r.requested ? ` (${esc(r.requested)}은 환율이 없어 직전 영업일 사용)` : ''} 확인 후 “환율 저장”을 눌러 주세요.</span>`;
      } catch (e) { msg.innerHTML = `<span class="ld-warn">${esc(e.message)}</span>`; } finally { au.disabled = false; }
    };
    const sv = host.querySelector('#ldFxSave');
    if (sv) sv.onclick = async () => {
      const rates = [...host.querySelectorAll('.ld-fxrate')].filter(i => i.value !== '' && parseFloat(i.value) > 0).map(i => ({ currency: i.dataset.cur, rate: parseFloat(i.value) }));
      const msg = host.querySelector('#ldFxMsg'); if (!rates.length) { msg.textContent = '저장할 환율을 입력해 주세요.'; return; }
      try { await apiPost({ action: 'fx_rate_save', rate_date: DY.to, rates }); msg.innerHTML = '<span class="ld-ok">저장했습니다.</span>'; DY.fx.rates = DY.fx.rates || {}; rates.forEach(r => { DY.fx.rates[r.currency] = { date: DY.to, rate: r.rate }; }); } catch (e) { msg.innerHTML = `<span class="ld-warn">${esc(e.message)}</span>`; }
    };
    const body = host.querySelector('#ldAxBody');
    if (body) {
      body.querySelectorAll('tr').forEach(tr => {
        const g = k => tr.querySelector(`[data-k=${k}]`);
        const upd = from => { const fx = parseFloat(g('fx').value), rt = parseFloat(g('rate').value), krw = parseFloat(g('krw').value);
          if (from !== 'krw' && fx && rt) g('krw').value = Math.round(fx * rt); else if (from === 'krw' && fx && krw) g('rate').value = (krw / fx).toFixed(4); };
        g('fx').addEventListener('input', () => upd('fx')); g('rate').addEventListener('input', () => upd('rate')); g('krw').addEventListener('input', () => upd('krw'));
      });
      host.querySelector('#ldAxSave').onclick = async () => {
        const rows = [...body.querySelectorAll('tr')].map(tr => ({ currency: tr.querySelector('[data-k=cur]').value.trim().toUpperCase(), fx_amount: parseFloat(tr.querySelector('[data-k=fx]').value), krw_amount: parseFloat(tr.querySelector('[data-k=krw]').value) }))
          .filter(r => r.currency && isFinite(r.fx_amount) && isFinite(r.krw_amount));
        const msg = host.querySelector('#ldAxMsg'); if (!rows.length) { msg.innerHTML = '<span class="ld-warn">통화와 금액을 입력해 주세요.</span>'; return; }
        try { await apiPost({ action: 'fx_anchor_replace', as_of_date: host.querySelector('#ldAxDate').value, rows }); msg.innerHTML = '<span class="ld-ok">저장했습니다. 다시 불러옵니다…</span>'; renderDaily(DY.from, DY.to); } catch (e) { msg.innerHTML = `<span class="ld-warn">${esc(e.message)}</span>`; }
      };
    }
  }

  // 줄 순서: 현금·보통예금·외화보통예금 → 현금·예금 소계 → 단기금융상품 → 받을어음 → 미수금 → 자금 소계(전체 합)
  function dailyLayout(S) {
    const items = [], by = k => S.groups.filter(g => g.kind === k);
    const c = by('cash');
    c.forEach(g => items.push({ g }));
    if (c.length) items.push({ sub: 'cash', label: '현금·예금 소계', o: S.cash });
    by('stf').forEach(g => items.push({ g }));
    by('claim').forEach(g => items.push({ g }));
    items.push({ sub: 'fund', label: '자금 소계', o: S.all });
    return items;
  }

  function drawDaily() {
    const S = DY.data, sel = DY.sel, multi = DY.from !== DY.to;
    const row = (cls, attrs, label, o, bold) => `<tr class="ld-click ${cls}" ${attrs}><td class="ld-t" title="${label}" style="${bold ? 'font-weight:700;' : 'padding-left:22px;'}">${label}</td><td class="num">${fmt(o.prev)}</td><td class="num">${o.inn ? fmt(o.inn) : ''}</td><td class="num">${o.out ? fmt(o.out) : ''}</td><td class="num"><b>${fmt(o.bal)}</b></td></tr>`;
    const subRow = (kind, label, o) => `<tr class="ld-sub ld-sub-${kind}"><td>${label}</td><td class="num">${fmt(o.prev)}</td><td class="num">${o.inn ? fmt(o.inn) : ''}</td><td class="num">${o.out ? fmt(o.out) : ''}</td><td class="num">${fmt(o.bal)}</td></tr>`;
    const left = dailyLayout(S).map(it => {
      if (it.sub) return subRow(it.sub, it.label, it.o);
      const g = it.g;
      const gsel = sel && sel.code === g.code && sel.partner === undefined && sel.branch === undefined && sel.cur === undefined;
      let h = row('ld-grp' + (gsel ? ' ld-sel' : ''), `data-code="${esc(g.code)}"`, esc(g.name), g, true);
      if (isBranchAcct(g)) {
        DY.branch.branches.forEach(b => { const rs = sel && sel.code === g.code && sel.branch === b.name;
          h += row(rs ? 'ld-sel' : '', `data-code="${esc(g.code)}" data-branch="${esc(b.name)}"`, esc(b.name), { prev: b.prev, inn: b.in, out: b.out, bal: b.bal }, false); });
      } else if (isFxAcct(g)) {
        fxRows().forEach(r => { const rs = sel && sel.code === g.code && sel.cur === r.currency;
          const label = r.currency === '?' ? '통화 미표기' : `${esc(r.currency)} ${fxFmt(r.bal_fx)} @${r.bal_fx ? rateFmt(r.bal_krw / r.bal_fx) : '-'}`;
          h += row(rs ? 'ld-sel' : '', `data-code="${esc(g.code)}" data-cur="${esc(r.currency)}"`, label, { prev: r.prev_krw, inn: r.in_krw, out: r.out_krw, bal: r.bal_krw }, false); });
      } else if (g.bank) {
        g.rows.forEach(r => { if (Math.abs(r.prev) < 0.5 && !r.inn && !r.out && Math.abs(r.bal) < 0.5) return;
          const rs = sel && sel.code === g.code && sel.partner === r.partner;
          h += row(rs ? 'ld-sel' : '', `data-code="${esc(g.code)}" data-partner="${esc(r.partner)}" data-name="${esc(r.name)}"`, esc(r.name), r, false); });
      }
      return h;
    }).join('');
    let shown = DY.lines.lines.filter(l => lineMatches(l, sel));
    if (DY.sort === 'acct') {   // 계정과목(코드)별 → 같은 계정 안에서는 입력순(일자·전표번호·줄번호). 차액 줄은 맨 뒤
      const ord = new Map(shown.map((l, i) => [l, i]));
      shown = shown.slice().sort((a, b) => String(a.account_code || '').localeCompare(String(b.account_code || '')) || ord.get(a) - ord.get(b));
    }
    let tin = 0, tout = 0;
    const lrows = shown.map(l => {
      const tr = l.is_transfer, inn = l.debit > 0 ? l.debit : 0, out = l.credit > 0 ? l.credit : 0;
      if (!tr || sel) { tin += inn; tout += out; }   // 항목을 골랐을 때는 왼쪽 증가·감소와 같은 기준(이체 포함)
      const summ = lineSumm(l);
      const acct = l.is_residual ? '수수료 등 차액' : (l.partner_name || l.account_name);
      return `<tr style="${tr ? 'color:var(--text-muted)' : ''}">${multi ? `<td>${esc(l.d.slice(5))}</td>` : ''}<td class="ld-t" style="max-width:96px" title="${esc(l.account_name)}">${esc(l.account_name)}</td><td class="ld-t" title="${esc(l.account_name + ' ' + (l.partner_name || ''))}">${esc(acct)}</td><td class="ld-t" title="${esc(l.counter_partner || l.counter || '')}">${esc(l.counter_partner || (l.is_residual ? l.counter : '') || '')}</td><td class="ld-t" style="max-width:170px" title="${esc(summ)}">${l.is_residual ? '[차액] ' : ''}${esc(summ)}${tr ? ' [이체]' : ''}</td><td class="num">${inn ? fmt(inn) : ''}</td><td class="num">${out ? fmt(out) : ''}</td></tr>`;
    }).join('');
    const selName = sel ? (sel.branch !== undefined ? sel.branch : sel.cur !== undefined ? (sel.cur === '?' ? '통화 미표기' : sel.cur) : (sel.name || (S.groups.find(g => g.code === sel.code) || {}).name)) : '전체';
    q('#ldDBody').innerHTML = `
      <div class="ld-frow" style="grid-template-columns:repeat(4,minmax(0,1fr));margin:8px 0 14px">
        <div class="ld3 c-slate"><div class="l"><span class="ic">▣</span>${multi ? '기초' : '전일'}잔액</div><div class="v">${fmt(S.all.prev)}</div><div class="s">&nbsp;</div></div>
        <div class="ld3 c-gsolid"><div class="l"><span class="ic">↓</span>입금</div><div class="v">+${fmt(S.flowIn)}</div><div class="s">${S.transfer ? `내부 이동 ${fmt(S.transfer)} 제외` : '내부 이동 없음'}</div></div>
        <div class="ld3 c-rsolid"><div class="l"><span class="ic">↑</span>출금</div><div class="v">−${fmt(S.flowOut)}</div><div class="s">${S.transfer ? `내부 이동 ${fmt(S.transfer)} 제외` : '내부 이동 없음'}</div></div>
        <div class="ld3 c-navy big"><div class="l"><span class="ic">◆</span>잔액</div><div class="v">${fmt(S.all.bal)}</div><div class="s">증감 ${fmtSigned(S.all.bal - S.all.prev)}</div></div>
      </div>
      ${emptyNotice()}
      <div class="ld-onepage">
        <div class="panel ld-dense ld-p3d"><div class="panel-header"><h2 style="font-size:14px"><span class="ld-chip">계정·계좌</span> 증감 <span class="ld-note">(누르면 오른쪽에 내역)</span></h2></div>
          <div class="ld-scroll ld-fit"><table class="table"><thead><tr><th>계정 / 계좌</th><th class="num">${multi ? '기초잔액' : '전일잔액'}</th><th class="num">증가</th><th class="num">감소</th><th class="num">잔액</th></tr></thead>
          <tbody id="ldDLeft">${left}</tbody>
          </table></div>
          <p class="ld-note" style="margin:8px 4px 0">전일잔액 + 입금 − 출금 = 잔액. 입금·출금은 증가·감소 합계에서 내부 이동(계좌 간 이체 ${fmt(S.transferLiq)} + 어음·미수금 결제 ${fmt(S.transfer - S.transferLiq)})을 뺀 금액입니다.${Math.abs(S.gap) > 1 ? ` <b style="color:#c00">⚠ 차이 ${fmt(S.gap)}원 — 서버·SQL 137 반영 여부를 확인하세요.</b>` : ''}</p>
        </div>
        <div class="panel ld-dense ld-p3d"><div class="panel-header"><h2 style="font-size:14px"><span class="ld-chip" style="background:linear-gradient(180deg,#42b7e6,#0e8cc4)">입출금</span> 내역 · ${esc(selName)} <span class="ld-note">${sel ? '(다시 누르면 전체)' : ''}</span> <button type="button" id="ldSortBtn" class="btn btn-sm" style="margin-left:8px;font-size:12px;padding:2px 10px" title="입출금 내역 정렬 방식 바꾸기">정렬: ${DY.sort === 'acct' ? '계정과목별' : '입력순'}</button></h2></div>
          <div class="ld-scroll ld-fit"><table class="table"><thead><tr>${multi ? '<th>일자</th>' : ''}<th>계정과목</th><th>계좌</th><th>상대 거래처</th><th>적요</th><th class="num">입금</th><th class="num">출금</th></tr></thead>
          <tbody>${lrows || `<tr><td colspan="${multi ? 7 : 6}" class="ld-note">이 기간의 입출금 내역이 없습니다.</td></tr>`}</tbody>
          <tfoot><tr><td colspan="${multi ? 5 : 4}"><b>합 계</b> <span class="ld-note">${sel ? '(왼쪽 증가·감소와 같은 기준)' : '(내부 이동 제외)'}</span></td><td class="num"><b>${fmt(tin)}</b></td><td class="num"><b>${fmt(tout)}</b></td></tr></tfoot></table></div>
          ${DY.lines.truncated ? '<p class="ld-warn" style="margin-top:6px">내역이 1,000건을 넘어 일부만 보입니다. 기간을 줄여 주세요.</p>' : ''}
        </div>
      </div>
      ${fxPanelHtml()}`;
    q('#ldDLeft').onclick = ev => {
      const tr = ev.target.closest('tr[data-code]'); if (!tr) return;
      const next = { code: tr.dataset.code };
      if (tr.dataset.partner !== undefined) { next.partner = tr.dataset.partner; next.name = tr.dataset.name; }
      if (tr.dataset.branch !== undefined) next.branch = tr.dataset.branch;
      if (tr.dataset.cur !== undefined) next.cur = tr.dataset.cur;
      const same = sel && sel.code === next.code && sel.partner === next.partner && sel.branch === next.branch && sel.cur === next.cur;
      DY.sel = same ? null : next;
      drawDaily();
    };
    const sb = q('#ldSortBtn'); if (sb) sb.onclick = () => { DY.sort = DY.sort === 'acct' ? 'seq' : 'acct'; drawDaily(); };
    bindFxPanel();
  }

  function lineSumm(l) {
    const t = String(l.summary || '').replace(/^\((출금|입금)전표 [^)]*\)\s*/, '');
    return t || l.counter || '';
  }

  /* 자금일보 보고서 (A4 가로 한 장): 화면 내용을 인쇄 영역에 만들고 브라우저 인쇄(PDF 저장 가능)를 호출 */
  function printDailyReport() {
    if (!document.getElementById('ldPrintCss')) {
      const st = document.createElement('style'); st.id = 'ldPrintCss';
      st.textContent = `#ldPrintArea{display:none}
        @media print{ @page{size:A4 portrait;margin:14mm 8mm 10mm} body>*:not(#ldPrintArea){display:none!important}
          #ldPrintArea,#ldPrintArea *{visibility:visible!important} #ldPrintArea{display:block!important;position:static;width:100%;font-family:inherit;color:#111;font-size:9.5px;line-height:1.35;padding-top:10mm}
          #ldPrintArea h1{font-size:18px;margin:0 0 4px;padding-top:3mm} #ldPrintArea h2{font-size:11px;margin:12px 0 4px;border-bottom:1px solid #444;padding-bottom:1px}
          #ldPrintArea .rp-sub{color:#555;margin-bottom:8px} #ldPrintArea,#ldPrintArea *{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}
          #ldPrintArea .rp-cards{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:10px 0 4px}
          #ldPrintArea .rp-card{border-radius:6px;padding:9px 11px;color:#fff;border-bottom:3px solid rgba(0,0,0,.28)} #ldPrintArea .rp-card .l{font-size:9.5px;font-weight:700} #ldPrintArea .rp-card .v{font-size:15px;font-weight:800;margin-top:3px;letter-spacing:-.3px} #ldPrintArea .rp-card .s{font-size:8px;margin-top:2px;opacity:.95}
          #ldPrintArea .rp-card.c1{background:#e3e8f0;color:#4a5a70;border-bottom-color:#b9c3d2} #ldPrintArea .rp-card.c2{background:#2a9a30} #ldPrintArea .rp-card.c3{background:#d03232} #ldPrintArea .rp-card.c4,#ldPrintArea .rp-card.c5{background:#0a2a63;border-bottom-color:#04163a} #ldPrintArea .rp-card.c4 .v,#ldPrintArea .rp-card.c5 .v{font-size:19px}
          #ldPrintArea .rp-note{font-size:8.5px;color:#555;margin:0 0 6px}
          #ldPrintArea .rp-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
          #ldPrintArea table{width:100%;border-collapse:collapse} #ldPrintArea th,#ldPrintArea td{border-bottom:1px solid #ccc;padding:3px 4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:170px}
          #ldPrintArea th{background:#eee;text-align:left} #ldPrintArea .n{text-align:right} #ldPrintArea .g td{background:#f3f3f3;font-weight:700} #ldPrintArea .s td{font-weight:700} #ldPrintArea .s-cash td,#ldPrintArea .s-fund td{background:#cfdff7;border-top:3px double #1f4fa8;border-bottom:1.5px solid #1f4fa8;font-size:10.5px}  #ldPrintArea .i td:first-child{padding-left:14px}
          #ldPrintArea .rp-grid td{max-width:105px} #ldPrintArea tfoot td{font-weight:700;border-top:1.5px solid #444} #ldPrintArea .rp-foot{margin-top:12px;color:#666;font-size:8px} }`;
      document.head.appendChild(st);
    }
    const S = DY.data, multi = DY.from !== DY.to, per = multi ? `${DY.from} ~ ${DY.to}` : DY.to;
    const n = v => fmt(v), sg = v => fmtSigned(v);
    let trs = '';
    const subTr = (kind, label, o) => `<tr class="s s-${kind}"><td>${label}</td><td class="n">${n(o.prev)}</td><td class="n">${o.inn ? n(o.inn) : ''}</td><td class="n">${o.out ? n(o.out) : ''}</td><td class="n">${n(o.bal)}</td></tr>`;
    dailyLayout(S).forEach(it => {
      if (it.sub) { trs += subTr(it.sub, it.label, it.o); return; }
      const g = it.g;
      trs += `<tr class="g"><td>${esc(g.name)}</td><td class="n">${n(g.prev)}</td><td class="n">${g.inn ? n(g.inn) : ''}</td><td class="n">${g.out ? n(g.out) : ''}</td><td class="n">${n(g.bal)}</td></tr>`;
      const sub = (label, o) => { trs += `<tr class="i"><td>${esc(label)}</td><td class="n">${n(o.prev)}</td><td class="n">${o.inn ? n(o.inn) : ''}</td><td class="n">${o.out ? n(o.out) : ''}</td><td class="n">${n(o.bal)}</td></tr>`; };
      if (isBranchAcct(g)) DY.branch.branches.forEach(b => sub(b.name, { prev: b.prev, inn: b.in, out: b.out, bal: b.bal }));
      else if (isFxAcct(g)) fxRows().forEach(r => sub(r.currency === '?' ? '통화 미표기' : `${r.currency} ${fxFmt(r.bal_fx)} @${r.bal_fx ? rateFmt(r.bal_krw / r.bal_fx) : '-'}`, { prev: r.prev_krw, inn: r.in_krw, out: r.out_krw, bal: r.bal_krw }));
      else if (g.bank) g.rows.filter(r => Math.abs(r.prev) >= 0.5 || r.inn || r.out || Math.abs(r.bal) >= 0.5).forEach(r => sub(r.name, r));
    });
    // 외화 평가
    let fxHtml = '';
    if (DY.fx && DY.fx.anchored) {
      const ev = fxEval().filter(e => e.r.currency !== '?'), have = ev.filter(e => e.diff != null);
      fxHtml = `<h2>외화보통예금 통화별 · 마감환율 평가</h2><table><thead><tr><th>통화</th><th class="n">외화잔액</th><th class="n">장부환율</th><th class="n">장부금액</th><th class="n">마감환율</th><th class="n">평가금액</th><th class="n">환차익(손)</th></tr></thead><tbody>
        ${ev.map(e => `<tr><td>${esc(e.r.currency)}</td><td class="n">${fxFmt(e.r.bal_fx)}</td><td class="n">${e.r.bal_fx ? rateFmt(e.r.bal_krw / e.r.bal_fx) : '-'}</td><td class="n">${n(e.r.bal_krw)}</td><td class="n">${e.rate ? rateFmt(e.rate) : '-'}</td><td class="n">${e.val != null ? n(e.val) : '-'}</td><td class="n">${e.diff != null ? sg(e.diff) : '-'}</td></tr>`).join('')}</tbody>
        ${have.length ? `<tfoot><tr><td colspan="3">합계</td><td class="n">${n(ev.reduce((s, e) => s + e.r.bal_krw, 0))}</td><td></td><td class="n">${n(have.reduce((s, e) => s + e.val, 0))}</td><td class="n">${sg(have.reduce((s, e) => s + e.diff, 0))}</td></tr></tfoot>` : ''}</table>`;
    }
    // 주요 입출금 (이체 제외 상위)
    const real = DY.lines.lines.filter(l => !l.is_transfer);
    const top = (key, label) => { const arr = real.filter(l => l[key] > 0).sort((a, b) => b[key] - a[key]).slice(0, 10);
      return `<h2>주요 ${label} (상위 ${arr.length}건)</h2><table><tbody>${arr.map(l => `<tr>${multi ? `<td>${esc(l.d.slice(5))}</td>` : ''}<td>${esc(l.partner_name || l.account_name)}</td><td>${esc(l.counter_partner || lineSumm(l))}</td><td class="n">${n(l[key])}</td></tr>`).join('') || '<tr><td>내역 없음</td></tr>'}</tbody></table>`; };
    let area = document.getElementById('ldPrintArea'); if (area) area.remove();
    area = document.createElement('div'); area.id = 'ldPrintArea';
    area.innerHTML = `<h1>자금일보</h1><div class="rp-sub">㈜창현 · 기준 ${esc(per)} · 단위: 원</div>
      <div class="rp-cards"><div class="rp-card c1"><div class="l">${multi ? '기초' : '전일'}잔액</div><div class="v">${n(S.all.prev)}</div><div class="s">&nbsp;</div></div><div class="rp-card c2"><div class="l">입금</div><div class="v">+${n(S.flowIn)}</div><div class="s">내부 이동 ${n(S.transfer)} 제외</div></div><div class="rp-card c3"><div class="l">출금</div><div class="v">−${n(S.flowOut)}</div><div class="s">내부 이동 ${n(S.transfer)} 제외</div></div><div class="rp-card ${S.all.bal - S.all.prev >= 0 ? 'c4' : 'c5'}"><div class="l">잔액</div><div class="v">${n(S.all.bal)}</div><div class="s">증감 ${sg(S.all.bal - S.all.prev)}</div></div></div>
      <div class="rp-note">전일잔액 + 입금 − 출금 = 잔액. 입금·출금은 증가·감소 합계에서 내부 이동 ${n(S.transfer)}(계좌 간 이체 ${n(S.transferLiq)} + 어음·미수금 결제 ${n(S.transfer - S.transferLiq)})을 뺀 금액입니다.</div>
      <div><h2>계정·계좌별 증감</h2><table><thead><tr><th>계정 / 계좌</th><th class="n">${multi ? '기초' : '전일'}잔액</th><th class="n">증가</th><th class="n">감소</th><th class="n">잔액</th></tr></thead><tbody>${trs}</tbody></table></div>
      <div class="rp-grid"><div>${top('debit', '입금')}</div><div>${top('credit', '출금')}</div></div>
      ${fxHtml}
      <div class="rp-foot">작성일시 ${new Date().toLocaleString('ko-KR')} · 전표(더존 iCUBE) 기준 · 외화 환차익(손)은 입력한 마감환율 기준 미실현 평가손익입니다.</div>`;
    document.body.appendChild(area);
    window.addEventListener('afterprint', () => { const a = document.getElementById('ldPrintArea'); if (a) a.remove(); }, { once: true });
    window.print();
  }

  function dailyCsv() {
    const S = DY.data, rows = [['계정/계좌', '기초(전일)잔액', '증가', '감소', '잔액']];
    dailyLayout(S).forEach(it => { if (it.sub) { rows.push([it.label, it.o.prev, it.o.inn, it.o.out, it.o.bal]); return; } const g = it.g; rows.push([g.name, g.prev, g.inn, g.out, g.bal]); if (g.bank) g.rows.forEach(r => rows.push(['  ' + r.name, r.prev, r.inn, r.out, r.bal])); });
    rows.push([], ['일자', '계좌', '상대거래처', '적요', '입금', '출금', '이체']);
    DY.lines.lines.forEach(l => rows.push([l.d, l.account_name + (l.partner_name ? ' ' + l.partner_name : ''), l.counter_partner || '', l.summary || '', l.debit > 0 ? l.debit : '', l.credit > 0 ? l.credit : '', l.is_transfer ? 'Y' : '']));
    const csv = '﻿' + rows.map(r => r.map(v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `자금일보_${DY.from}${DY.from !== DY.to ? '_' + DY.to : ''}.csv`;
    a.click(); URL.revokeObjectURL(a.href);
  }

  /* ═════════ 현금성 자산 비교 (과거 시점 vs 현재) ═════════ */
  const CP = { date: null, base: null, stf: false };
  function yearAgo(iso) {
    const y = +iso.slice(0, 4) - 1, m = +iso.slice(5, 7), d = +iso.slice(8, 10);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
  }
  function shiftDate(iso, months) {
    const dt = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1 + months, 1));
    const last = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
    dt.setUTCDate(Math.min(+iso.slice(8, 10), last));
    return dt.toISOString().slice(0, 10);
  }
  const pctTxt = (a, b) => (!b ? '-' : ((a - b) / Math.abs(b) * 100).toFixed(1) + '%');

  // 계좌 목록 → 계정(그룹) 단위 {code, name, bank, rows:[{key,name,v}], v}
  function cmpGroups(snap) {
    const gs = {};
    snap.forEach(x => {
      const code = x.code.split('|')[0];
      const g = gs[code] || (gs[code] = { code, name: x.account, bank: BANK_RE.test(x.account), rows: {}, v: 0 });
      g.v += x.balance; g.rows[x.code] = { key: x.code, name: x.name, v: x.balance };
    });
    return gs;
  }

  async function renderCmp(date, base) {
    const pane = q('#ldPane-cmp');
    if (!state.status) { try { await loadStatus(); } catch (e) { pane.innerHTML = `<p class="ld-warn">${esc(e.message)}</p>`; return; } }
    date = date || CP.date || state.status.voucher_last || todayISO();
    base = base || CP.base || yearAgo(date);
    CP.date = date; CP.base = base;
    const quick = [['1년 전', yearAgo(date)], ['6개월 전', shiftDate(date, -6)], ['3개월 전', shiftDate(date, -3)], ['1개월 전', shiftDate(date, -1)], ['전년 말', `${+date.slice(0, 4) - 1}-12-31`]];
    pane.innerHTML = `
      <div class="ld-row">
        <label>기준일(현재) <input type="date" id="ldCDate" value="${esc(date)}"></label>
        <label>비교일 <input type="date" id="ldCBase" value="${esc(base)}"></label>
        <button class="secondary" id="ldCGo">비교</button>
        <label style="font-size:12.5px"><input type="checkbox" id="ldCStf" ${CP.stf ? 'checked' : ''}> 단기금융상품 포함</label>
        ${quick.map(([t, v]) => `<button class="secondary ld-cq" data-v="${v}" style="padding:4px 10px">${t}</button>`).join('')}
      </div>
      <div id="ldCBody"><p class="ld-note">불러오는 중…</p></div>`;
    q('#ldCGo').onclick = () => renderCmp(q('#ldCDate').value, q('#ldCBase').value);
    q('#ldCStf').onchange = () => { CP.stf = q('#ldCStf').checked; renderCmp(q('#ldCDate').value, q('#ldCBase').value); };
    pane.querySelectorAll('.ld-cq').forEach(b => { b.onclick = () => renderCmp(q('#ldCDate').value, b.dataset.v); });
    try {
      const d = await apiGet({ action: 'cashcmp', date, base });
      let C = null;
      if (d.base_available) C = await apiGet({ action: 'cashcounter', date, base, stf: CP.stf ? 1 : 0 }).catch(e => ({ error: e.message }));
      if (!d.base_available) {
        q('#ldCBody').innerHTML = `<div class="panel"><p class="ld-warn">비교일(${esc(base)})의 자료가 없습니다. 이 시스템의 자료는 ${esc(d.earliest_data || '(기초잔액 없음)')} 기초잔액부터 시작합니다.</p>
          <p class="ld-note" style="margin-top:6px">${d.earliest_data ? `비교일을 ${esc(d.earliest_data)} 이후로 바꾸거나, ` : ''}더 이전 시점과 비교하려면 그 전년도 말 시산표·거래처원장(기초잔액)과 해당 연도 전표를 올려 주세요.</p>
          ${d.earliest_data ? `<button class="primary" id="ldCEarliest" style="margin-top:8px">자료 시작일(${esc(d.earliest_data)})과 비교하기</button>` : ''}</div>`;
        const eb = q('#ldCEarliest'); if (eb) eb.onclick = () => renderCmp(date, d.earliest_data);
        return;
      }
      drawCmp(d, C);
    } catch (e) { q('#ldCBody').innerHTML = `<p class="ld-warn">${esc(e.message)}</p>`; }
  }

  function causeHtml(C) {
    if (!C || C.error) return `<div class="panel"><p class="ld-warn">유입·유출 원인 자료를 불러오지 못했습니다${C && C.error ? ': ' + esc(C.error) : ''}. (135_ledger_cash_counter.sql 실행 여부를 확인해 주세요)</p></div>`;
    const agg = { in: {}, out: {} };
    C.months.filter(x => !x.transfer).forEach(x => { const k = x.code + '|' + x.name; const o = agg[x.dir][k] || (agg[x.dir][k] = { code: x.code, name: x.name, v: 0, n: 0 }); o.v += x.amount; o.n += x.cnt; });
    const side = (dir, title, color) => {
      const arr = Object.values(agg[dir]).sort((a, b) => b.v - a.v), tot = arr.reduce((s, x) => s + x.v, 0), mx = arr.length ? arr[0].v : 1;
      return `<div><div style="font-weight:700;font-size:13px;margin-bottom:4px">${title} <span class="ld-note">합계 ${fmt(tot)}</span></div>
        <table class="table ld-dense"><thead><tr><th>상대계정</th><th class="num">금액</th><th class="num">비중</th><th class="num">건수</th></tr></thead><tbody>
        ${arr.slice(0, 12).map(x => `<tr class="ld-click ld-cause" data-dir="${dir}" data-code="${esc(x.code)}" data-name="${esc(x.name)}"><td class="ld-t" title="${esc(x.name)}"><div style="position:relative"><div style="position:absolute;left:0;top:0;bottom:0;width:${(x.v / mx * 100).toFixed(1)}%;background:${color};opacity:.14"></div><span style="position:relative">${esc(x.name)}</span></div></td><td class="num">${fmt(x.v)}</td><td class="num">${tot ? (x.v / tot * 100).toFixed(1) + '%' : '-'}</td><td class="num">${x.n.toLocaleString('ko-KR')}</td></tr>`).join('') || '<tr><td colspan="4" class="ld-note">내역 없음</td></tr>'}
        ${arr.length > 12 ? `<tr><td class="ld-note">기타 ${arr.length - 12}개 계정</td><td class="num">${fmt(arr.slice(12).reduce((s, x) => s + x.v, 0))}</td><td colspan="2"></td></tr>` : ''}</tbody></table></div>`;
    };
    return `<div class="panel ld-dense"><div class="panel-header"><h2 style="font-size:14px">유입·유출 원인 (상대계정별) <span class="ld-note">${CP.stf ? '현금·예금·단기금융상품' : '현금·예금(외화 포함)만'} · 내부 이체 제외 · 계정을 누르면 거래처별 상위 내역</span></h2></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">${side('in', '유입 (무엇으로 들어왔나)', '#16a34a')}${side('out', '유출 (무엇으로 나갔나)', '#dc2626')}</div>
      <div id="ldCDrill" style="margin-top:10px"></div></div>`;
  }
  function bindCause(C) {
    const host = q('#ldCBody'); if (!host || !C || C.error) return;
    host.querySelectorAll('.ld-cause').forEach(tr => tr.onclick = () => {
      const rows = C.partners.filter(x => !x.transfer && x.dir === tr.dataset.dir && x.code === tr.dataset.code).sort((a, b) => b.amount - a.amount);
      const tot = rows.reduce((s, x) => s + x.amount, 0);
      q('#ldCDrill').innerHTML = `<div style="font-weight:700;font-size:13px;margin-bottom:4px">${tr.dataset.dir === 'in' ? '유입' : '유출'} · ${esc(tr.dataset.name)} — 거래처별 상위 ${Math.min(rows.length, 12)}곳 <span class="ld-note">(상위 900건 범위)</span></div>
        <table class="table ld-dense"><thead><tr><th>거래처</th><th class="num">금액</th><th class="num">비중</th><th class="num">건수</th></tr></thead><tbody>${rows.slice(0, 12).map(x => `<tr><td class="ld-t" title="${esc(x.partner)}">${esc(x.partner)}</td><td class="num">${fmt(x.amount)}</td><td class="num">${tot ? (x.amount / tot * 100).toFixed(1) + '%' : '-'}</td><td class="num">${x.cnt.toLocaleString('ko-KR')}</td></tr>`).join('') || '<tr><td colspan="4" class="ld-note">내역 없음</td></tr>'}</tbody></table>`;
      q('#ldCDrill').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }

  function drawCmp(d, C) {
    const liq = s => s.filter(x => CP.stf ? !/미수/.test(x.account) : !/단기금융|미수/.test(x.account));
    const A = cmpGroups(liq(d.current)), B = cmpGroups(liq(d.base_snapshot));
    const totB0 = Object.values(B).reduce((s, g) => s + g.v, 0);
    let F;
    if (C && !C.error) {
      const mm = {}; let tr = 0;
      C.months.forEach(x => { if (x.transfer) { if (x.dir === 'in') tr += x.amount; return; } const o = mm[x.ym] || (mm[x.ym] = { ym: x.ym, in: 0, out: 0, balance: 0 }); o[x.dir] += x.amount; });
      let bal = totB0; const months = Object.keys(mm).sort().map(k => { bal += mm[k].in - mm[k].out; mm[k].balance = bal; return mm[k]; });
      F = { in: months.reduce((s, x) => s + x.in, 0), out: months.reduce((s, x) => s + x.out, 0), transfer: tr, months };
    } else F = d.flow;
    if (!F.months.length) F.months = [{ ym: d.date.slice(0, 7), in: 0, out: 0, balance: totB0 }];
    const codes = [...new Set([...Object.keys(A), ...Object.keys(B)])].sort();
    const totA = Object.values(A).reduce((s, g) => s + g.v, 0), totB = Object.values(B).reduce((s, g) => s + g.v, 0);
    const chg = totA - totB, cls = chg >= 0 ? 'pos' : 'neg';
    // 계좌 단위 증감 (은행 계좌 + 현금 등)
    const items = [];
    codes.forEach(c => {
      const ga = A[c], gb = B[c], bank = (ga || gb).bank;
      if (!bank) { items.push({ name: (ga || gb).name, a: ga ? ga.v : 0, b: gb ? gb.v : 0 }); return; }
      const keys = new Set([...Object.keys(ga ? ga.rows : {}), ...Object.keys(gb ? gb.rows : {})]);
      keys.forEach(k => items.push({ name: ((ga && ga.rows[k]) || (gb && gb.rows[k])).name, grp: (ga || gb).name, a: ga && ga.rows[k] ? ga.rows[k].v : 0, b: gb && gb.rows[k] ? gb.rows[k].v : 0 }));
    });
    const live = items.filter(x => Math.abs(x.a) >= 0.5 || Math.abs(x.b) >= 0.5);
    const ups = live.filter(x => x.a - x.b > 0).sort((x, y) => (y.a - y.b) - (x.a - x.b)).slice(0, 3);
    const downs = live.filter(x => x.a - x.b < 0).sort((x, y) => (x.a - x.b) - (y.a - y.b)).slice(0, 3);
    const months = F.months, net = F.in - F.out;
    const hi = months.reduce((m, x) => (x.balance > m.balance ? x : m), months[0]), lo = months.reduce((m, x) => (x.balance < m.balance ? x : m), months[0]);
    const m = n => `${fmt(Math.abs(n))}원`;
    const insight = [
      `${d.base} 대비 ${d.date} 현금·예금 유동자산은 <b>${m(chg)} ${chg >= 0 ? '증가' : '감소'}</b>했습니다 (${fmt(totB)} → ${fmt(totA)}, ${pctTxt(totA, totB)}).`,
      `그 사이 실제 입금 ${m(F.in)}, 출금 ${m(F.out)}으로 순${net >= 0 ? '유입' : '유출'} ${m(net)}이며, 월평균 ${net >= 0 ? '+' : '−'}${m(net / Math.max(months.length, 1))} 수준입니다. (계좌 간 이체 ${m(F.transfer)} 제외)`,
      ups.length ? `가장 늘어난 곳: ${ups.map(x => `${esc(x.name)} +${fmt(x.a - x.b)}`).join(', ')}` : '',
      downs.length ? `가장 줄어든 곳: ${downs.map(x => `${esc(x.name)} −${fmt(Math.abs(x.a - x.b))}`).join(', ')}` : '',
      ...(['in', 'out'].map(dir => { if (!C || C.error) return '';
        const a = {}; C.months.filter(x => !x.transfer && x.dir === dir).forEach(x => { a[x.name] = (a[x.name] || 0) + x.amount; });
        const top = Object.entries(a).sort((x, y) => y[1] - x[1]).slice(0, 3), tot = Object.values(a).reduce((s, v) => s + v, 0);
        return top.length ? `${dir === 'in' ? '유입' : '유출'}은 ${top.map(([n, v]) => `${esc(n)} ${fmt(v)}(${(v / tot * 100).toFixed(0)}%)`).join(', ')} 순으로 컸습니다.` : ''; })),
      months.length > 1 ? `월말 잔액이 가장 높았던 달은 ${hi.ym}(${fmt(hi.balance)}), 가장 낮았던 달은 ${lo.ym}(${fmt(lo.balance)})입니다.` : '',
    ].filter(Boolean).map(t => `<li>${t}</li>`).join('');
    const trs = [];
    const line = (label, a, b, o) => { o = o || {}; trs.push(`<tr style="${o.bold ? 'background:var(--bg)' : ''}"><td class="ld-t" style="${o.bold ? 'font-weight:700;' : 'padding-left:22px;'}" title="${esc(label)}">${esc(label)}</td><td class="num">${fmt(b)}</td><td class="num">${fmt(a)}</td><td class="num ${a - b >= 0 ? 'pos' : 'neg'}">${fmtSigned(a - b)}</td><td class="num">${pctTxt(a, b)}</td><td class="num">${totA ? (a / totA * 100).toFixed(1) + '%' : '-'}</td></tr>`); };
    codes.forEach(c => {
      const ga = A[c], gb = B[c], g = ga || gb;
      line(g.name, ga ? ga.v : 0, gb ? gb.v : 0, { bold: true });
      if (g.bank) {
        const keys = [...new Set([...Object.keys(ga ? ga.rows : {}), ...Object.keys(gb ? gb.rows : {})])];
        keys.map(k => ({ k, a: ga && ga.rows[k] ? ga.rows[k].v : 0, b: gb && gb.rows[k] ? gb.rows[k].v : 0, n: ((ga && ga.rows[k]) || (gb && gb.rows[k])).name }))
          .filter(x => Math.abs(x.a) >= 0.5 || Math.abs(x.b) >= 0.5).sort((x, y) => y.a - x.a).forEach(x => line(x.n, x.a, x.b));
      }
    });
    q('#ldCBody').innerHTML = `
      <div class="ld-sumbar">
        <span>${esc(d.base)} <b>${fmt(totB)}</b></span><span>→ ${esc(d.date)} <b>${fmt(totA)}</b></span>
        <span>증감 <b class="${cls}">${fmtSigned(chg)}</b></span><span>증감률 <b class="${cls}">${pctTxt(totA, totB)}</b></span>
      </div>
      <div class="panel"><div class="panel-header"><h2 style="font-size:14px">분석 요약</h2></div><ul style="margin:6px 0 4px 18px;font-size:13px;line-height:1.8">${insight}</ul></div>
      <div class="ld-onepage ld-cmpgrid">
        <div class="panel ld-dense"><div class="panel-header"><h2 style="font-size:14px">계정·계좌별 비교</h2></div>
          <div class="ld-scroll ld-fit"><table class="table"><thead><tr><th>계정 / 계좌</th><th class="num">${esc(d.base.slice(2))}</th><th class="num">${esc(d.date.slice(2))}</th><th class="num">증감</th><th class="num">증감률</th><th class="num">구성비</th></tr></thead>
          <tbody>${trs.join('')}</tbody>
          <tfoot><tr><td><b>합 계</b></td><td class="num"><b>${fmt(totB)}</b></td><td class="num"><b>${fmt(totA)}</b></td><td class="num"><b>${fmtSigned(chg)}</b></td><td class="num"><b>${pctTxt(totA, totB)}</b></td><td class="num"></td></tr></tfoot></table></div></div>
        <div class="panel ld-dense"><div class="panel-header"><h2 style="font-size:14px">월별 입출금과 월말 잔액</h2></div>
          <div class="ld-chart" style="height:230px"><canvas id="ldCmpChart"></canvas></div>
          <div class="ld-scroll" style="max-height:230px"><table class="table"><thead><tr><th>월</th><th class="num">입금</th><th class="num">출금</th><th class="num">순증감</th><th class="num">월말 잔액</th></tr></thead>
          <tbody>${months.map(x => `<tr><td>${esc(x.ym)}</td><td class="num">${fmt(x.in)}</td><td class="num">${fmt(x.out)}</td><td class="num ${x.in - x.out >= 0 ? 'pos' : 'neg'}">${fmtSigned(x.in - x.out)}</td><td class="num"><b>${fmt(x.balance)}</b></td></tr>`).join('')}</tbody></table></div></div>
      </div>
      ${causeHtml(C)}`;
    bindCause(C);
    if (typeof Chart !== 'undefined') {
      if (state.cmpChart) { state.cmpChart.destroy(); state.cmpChart = null; }
      state.cmpChart = new Chart(q('#ldCmpChart'), {
        data: { labels: months.map(x => x.ym), datasets: [
          { type: 'line', label: '월말 잔액', data: months.map(x => x.balance), yAxisID: 'y1', borderColor: '#2563eb', backgroundColor: '#2563eb', tension: 0.15, order: 1 },
          { type: 'bar', label: '입금', data: months.map(x => x.in), yAxisID: 'y', backgroundColor: 'rgba(22,163,74,0.55)', order: 2 },
          { type: 'bar', label: '출금', data: months.map(x => -x.out), yAxisID: 'y', backgroundColor: 'rgba(220,38,38,0.55)', order: 3 }] },
        options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
          scales: { y: { position: 'left', ticks: { callback: v => (v / 100000000).toLocaleString('ko-KR') + '억' } }, y1: { position: 'right', grid: { drawOnChartArea: false }, ticks: { callback: v => (v / 100000000).toLocaleString('ko-KR') + '억' } } },
          plugins: { tooltip: { callbacks: { label: c => `${c.dataset.label}: ${fmt(Math.abs(c.parsed.y))}` } } } },
      });
    }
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
      const useCode = duzon.rows.some(x => x.account_code);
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
  function currentHtml(s) {
    return `<p class="ld-note">기초잔액 기준일: <b>${esc(s.opening_as_of || '없음')}</b> · 전표 범위: <b>${esc(s.voucher_first || '-')} ~ ${esc(s.voucher_last || '-')}</b> · 계정 ${s.account_count}개 (현금성 ${s.cash_account_count}개) · 거래처별 기초 기준일: <b>${esc(s.partner_opening_as_of || '없음')}</b></p>
        <p class="ld-note" style="margin-top:6px">손익 자료: ${(s.pl_reports || []).map(r => `${r.year}년 ${r.kind === 'monthly' ? '월별' : '연간'}`).join(', ') || '<span class="ld-warn">없음</span>'}</p>
        <p class="ld-note" style="margin-top:6px">전표 반영 현황(월별): ${coverageHtml(s)}</p>`;
  }
  async function refreshCurrent() {
    state.loaded = {}; state.status = null;
    try { await loadStatus(); const h = q('#ldCurrent'); if (h) h.innerHTML = currentHtml(state.status); } catch (e) { /* 다음 조회 때 갱신 */ }
  }
  async function renderData() {
    const pane = q('#ldPane-data');
    pane.innerHTML = '<p class="ld-note">불러오는 중…</p>';
    try { await loadStatus(); } catch (e) { pane.innerHTML = `<p class="ld-warn">${esc(e.message)}</p>`; return; }
    const s = state.status;
    pane.innerHTML = `
      <div class="panel">
        <div class="panel-header"><h2 style="font-size:15px">현재 데이터</h2></div>
        <div id="ldCurrent">${currentHtml(s)}</div>
      </div>

      <div class="panel" id="ldVoucherPanel">
        <div class="panel-header"><h2 style="font-size:15px">② 전표 올리기 (더존 전표 엑셀)</h2></div>
        <p class="ld-note">매일 이번 달 1일부터 오늘까지의 전표를 한 번에 뽑아 올리면 됩니다. 파일에 들어 있는 <b>날짜 범위의 기존 전표는 새 파일로 통째로 교체</b>되므로, 더존에서 수정·삭제한 전표도 그대로 반영됩니다. 일부 계정만 뽑은 파일은 올리지 마세요.<br>
        <b>파일이 크면 상반기·하반기, 분기별, 월별로 나눠서 올려도 됩니다.</b> 서로 다른 기간의 파일은 각자 자기 기간만 교체하므로 순서에 상관없이 하나씩 올리면 됩니다. 기간이 겹치면 나중에 올린 파일이 그 겹친 날짜를 교체합니다. 위 “전표 반영 현황”에서 빠진 달을 확인하세요.</p>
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
      </div>

      <div class="panel" id="ldBasePanel">
        <div class="panel-header"><h2 style="font-size:15px">2025년 기준 자료 (연 1회 · 같은 기준일·연도는 다시 올리면 교체)</h2></div>
        <div class="ld-row" style="margin:6px 0"><label>기준일 <input type="date" id="ldOpDate" value="2025-12-31"></label><label>손익 회계연도 <input type="number" id="ldPlYear" style="width:90px" value="2025"></label><span class="ld-note">시산표를 먼저 올리면 거래처원장이 대조됩니다. 손익 두 파일은 순서 무관합니다.</span></div>
        <div id="ldOpPanel" style="padding:8px 0;border-top:1px solid var(--border)">
          <div class="ld-row"><label class="upload-card" for="ldOpFile" style="min-width:300px"><strong>합계잔액시산표 (기초잔액)</strong><span class="file-name" id="ldOpName">파일 선택</span><input type="file" id="ldOpFile" accept=".xlsx,.xls"></label><button class="primary" id="ldOpGo" disabled>저장</button></div>
          <div id="ldOpMap"></div><div id="ldOpPrev"></div>
        </div>
        <div id="ldPartnerPanel" style="padding:8px 0;border-top:1px solid var(--border)">
          <div class="ld-row"><label class="upload-card" for="ldPoFile" style="min-width:300px"><strong>거래처원장 (거래처별 잔액)</strong><span class="file-name" id="ldPoName">파일 선택</span><input type="file" id="ldPoFile" accept=".xlsx,.xls"></label><button class="primary" id="ldPoGo" disabled>저장</button><span id="ldPoMsg" class="ld-note"></span></div>
          <input type="hidden" id="ldPoDate" value="2025-12-31"><div id="ldPoPrev"></div>
        </div>
        <div id="ldPlPanel" style="padding:8px 0;border-top:1px solid var(--border)">
          <div class="ld-row"><label class="upload-card" for="ldPlFile" style="min-width:300px"><strong>손익계산서 (기간별·당기전기 각각)</strong><span class="file-name" id="ldPlName">파일 선택</span><input type="file" id="ldPlFile" accept=".xlsx,.xls"></label><button class="primary" id="ldPlGo" disabled>저장</button><span id="ldPlMsg" class="ld-note"></span></div>
          <div id="ldPlPrev"></div>
        </div>
      </div>
      <div id="ldPane-verify" style="display:flex;flex-direction:column;gap:16px"></div>`;
    renderVerify();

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
    q('#ldPlFile').onchange = onPlFile;
    q('#ldPlGo').onclick = savePl;
    q('#ldPlYear').onchange = () => { if (PL.parsed) previewPl(); };
    q('#ldPoFile').onchange = onPartnerFile;
    q('#ldOpDate').addEventListener('change', () => { q('#ldPoDate').value = q('#ldOpDate').value; if (P.parsed) previewPartner(); });
    q('#ldPoGo').onclick = savePartner;
    q('#ldVYear').onchange = () => { if (D.voucher) previewVouchers(); };
    q('#ldVcGo').onclick = uploadVouchers;
    loadAccounts();
  }

  /* 기초잔액 */
  function previewOpening() {
    const host = q('#ldOpPrev'), go = q('#ldOpGo');
    go.disabled = true;
    const up = D.opening; if (!up) return;
    const r = C.buildBalances(up.rows, up.headerRow, up.mapping);
    D.openingRows = r.rows;
    if (!r.rows.length) { host.innerHTML = '<p class="ld-warn">계정을 찾지 못했습니다. 계정코드 열 또는 계정과목 칸의 [코드] 표시와 제목줄 위치를 확인해 주세요.</p>'; return; }
    const bad = r.rows.filter(x => !x.account_code);
    const diff = Math.round(r.stats.debit - r.stats.credit);
    const embedded = up.mapping.account_code < 0 ? ' · 계정코드는 계정과목 칸의 [코드]에서 읽었습니다' : '';
    host.innerHTML = `<p class="ld-note">계정 ${r.stats.count}개${embedded} · 차변 잔액 ${fmt(r.stats.debit)} · 대변 잔액 ${fmt(r.stats.credit)} ·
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
      loadAccounts(); refreshCurrent();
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
    const autoNote = st.autoCash ? `<p class="ld-note">입금·출금 전표 ${fmt(st.autoCash)}건은 파일에 상대계정(현금)이 없어 <b>현금(10100) 줄을 자동으로 추가</b>했습니다.</p>` : '';
    host.innerHTML = `
      <p class="ld-note">전표 ${fmt(st.count)}행 · 기간 ${esc(st.dateFrom || '-')} ~ ${esc(st.dateTo || '-')} · 차변 ${fmt(st.debit)} · 대변 ${fmt(st.credit)} · 제외된 줄 ${r.skipped}개(빈 줄·합계 줄)</p>
      ${autoNote}${warns.length ? `<p>${warns.join('<br>')}</p>` : '<p class="ld-ok">✔ 차대 일치, 오류 없음</p>'}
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
      D.voucher = null; D.voucherRows = null;
      q('#ldVcFile').value = ''; q('#ldVcName').textContent = '다음 파일 선택';
      q('#ldVcMap').innerHTML = ''; q('#ldVcPrev').innerHTML = '';
      refreshCurrent();
    } catch (e) {
      prog.innerHTML = `<span class="ld-warn">${esc(e.message)}</span>`;
      if (uploadId) { try { await apiPost({ action: 'upload_cancel', upload_id: uploadId }); } catch (e2) { /* 미확정 업로드는 자동 정리됨 */ } }
      go.disabled = false;
    }
  }

  /* 전표 반영 현황(월별): 확정된 전표 업로드의 기간과 겹치는 달을 표시 */
  function coverageHtml(s) {
    const ups = (s.uploads || []).filter(u => u.kind === 'voucher' && u.status === 'committed' && u.date_from && u.date_to);
    if (!ups.length) return '<span class="ld-warn">아직 없음</span>';
    const first = s.voucher_first, last = s.voucher_last;
    const startYM = ((first || todayISO()).slice(0, 4)) + '-01';
    const endYM = (last && last.slice(0, 7) > todayISO().slice(0, 7)) ? last.slice(0, 7) : todayISO().slice(0, 7);
    const cells = [], multiYear = startYM.slice(0, 4) !== endYM.slice(0, 4);
    for (let ym = startYM; ym <= endYM; ym = nextYM(ym)) {
      const ms = ym + '-01', me = ym + '-31';
      const hit = ups.some(u => u.date_from <= me && u.date_to >= ms);
      cells.push(`<span style="display:inline-block;margin:1px 3px 1px 0;padding:1px 7px;border-radius:6px;border:1px solid var(--border);${hit ? 'color:var(--green)' : 'color:var(--red)'}">${multiYear ? ym.slice(2, 4) + '.' : ''}${+ym.slice(5)}월 ${hit ? '✓' : '없음'}</span>`);
    }
    return cells.join('') + (first ? ` <span class="ld-note">(${esc(first)} ~ ${esc(last)})</span>` : '');
  }
  function nextYM(ym) { let y = +ym.slice(0, 4), m = +ym.slice(5) + 1; if (m > 12) { y++; m = 1; } return `${y}-${String(m).padStart(2, '0')}`; }

  /* 손익계산서 올리기 */
  const PL = { parsed: null, file: null };
  async function onPlFile(ev) {
    const f = ev.target.files[0]; if (!f) return;
    q('#ldPlName').textContent = f.name;
    const host = q('#ldPlPrev'); q('#ldPlGo').disabled = true; PL.parsed = null;
    host.innerHTML = '<p class="ld-note">파일을 읽는 중…</p>';
    try {
      const wb = await readWorkbook(f);
      const parsed = C.parsePl(sheetRows(wb, wb.SheetNames[0]));
      if (!parsed || !parsed.rows.length) throw new Error('손익계산서 형식으로 인식하지 못했습니다. 더존의 “기간별 손익계산서” 또는 “손익계산서” 엑셀인지 확인해 주세요.');
      PL.parsed = parsed; PL.file = f;
      previewPl();
    } catch (e) { host.innerHTML = `<p class="ld-warn">${esc(e.message)}</p>`; }
  }
  function previewPl() {
    const host = q('#ldPlPrev'), P0 = PL.parsed, y = parseInt(q('#ldPlYear').value, 10);
    const find = re => P0.rows.find(r => r.indent === 0 && re.test(r.label));
    let info = '';
    if (P0.kind === 'monthly') {
      const bad = P0.rows.filter(r => r.indent === 0 && /매출액|당기순이익|영업이익/.test(r.label)).filter(r => { let t = 0; for (let m = 1; m <= 12; m++) t += r.amounts[m] || 0; return Math.abs(t - r.amounts[0]) >= 1; });
      const sales = find(/매출액/), ni = find(/당기순이익/);
      info = `<b>기간별 손익계산서(월별)</b> · ${P0.rows.length}개 과목 × ${P0.months}개월 · ${y}년으로 저장 ·
        매출액 ${sales ? fmt(sales.amounts[0]) : '-'} · 당기순이익 ${ni ? fmt(ni.amounts[0]) : '-'}
        ${bad.length ? `<br><span class="ld-warn">월 합계와 “계”가 다른 주요 과목: ${esc(bad.map(r => r.label).join(', '))}</span>` : '<br><span class="ld-ok">✔ 주요 과목의 12개월 합계가 “계”와 일치합니다.</span>'}`;
    } else {
      const sales = find(/매출액/), ni = find(/당기순이익/);
      info = `<b>손익계산서(당기·전기)</b> · ${P0.rows.length}개 과목 · 제${P0.terms.cur}기 = ${y}년, 제${P0.terms.prev}기 = ${y - 1}년으로 저장 ·
        매출액 ${sales ? fmt(sales.amounts.cur) : '-'} (전기 ${sales ? fmt(sales.amounts.prev) : '-'}) · 당기순이익 ${ni ? fmt(ni.amounts.cur) : '-'} (전기 ${ni ? fmt(ni.amounts.prev) : '-'})`;
    }
    host.innerHTML = `<p class="ld-note">${info}</p>`;
    q('#ldPlGo').disabled = !(y >= 2000 && y <= 2100);
  }
  async function savePl() {
    const go = q('#ldPlGo'), msg = q('#ldPlMsg'), y = parseInt(q('#ldPlYear').value, 10), P0 = PL.parsed;
    const lines = [];
    if (P0.kind === 'monthly') {
      P0.rows.forEach(r => Object.keys(r.amounts).forEach(k => lines.push({ fiscal_year: y, period_no: +k, row_no: r.row_no, label: r.label, indent: r.indent, amount: r.amounts[k] })));
    } else {
      P0.rows.forEach(r => {
        lines.push({ fiscal_year: y, period_no: 0, row_no: r.row_no, label: r.label, indent: r.indent, amount: r.amounts.cur });
        lines.push({ fiscal_year: y - 1, period_no: 0, row_no: r.row_no, label: r.label, indent: r.indent, amount: r.amounts.prev });
      });
    }
    const what = P0.kind === 'monthly' ? `${y}년 월별 손익` : `${y}년(당기)·${y - 1}년(전기) 연간 손익`;
    if (!confirm(`${what}을 저장합니다.\n같은 연도의 기존 자료는 교체됩니다.`)) return;
    go.disabled = true; msg.textContent = '저장 중…';
    try {
      const res = await apiPost({ action: 'pl_replace', kind: P0.kind, lines });
      msg.innerHTML = `<span class="ld-ok">저장했습니다: ${fmt(res.lines)}행 (${res.years.join(', ')}년)</span>`;
      refreshCurrent();
    } catch (e) { msg.innerHTML = `<span class="ld-warn">${esc(e.message)}</span>`; go.disabled = false; }
  }

  /* ═════════ 재무제표 (기간별 손익계산서 · 손익계산서 · 재무상태표) ═════════ */
  const FS = { sub: 'monthly', year: null, bsDate: null };
  const FS_SUBS = [['monthly', '기간별 손익계산서'], ['annual', '손익계산서'], ['bs', '재무상태표']];
  const strip = s => String(s || '').replace(/\s+/g, '');
  const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const plRowStyle = r => r.indent === 0 ? 'font-weight:700' : `padding-left:${12 + r.indent * 3}px`;

  // 회계연도 목록: 2025년부터 올해까지(해가 바뀌면 자동으로 늘어남) + 자료가 있는 연도
  function fsYears() {
    const cur = new Date().getFullYear(), reps = (state.status && state.status.pl_reports) || [];
    const hi = Math.max(cur, ...reps.map(r => r.year));
    const lo = Math.min(2025, ...reps.map(r => r.year));
    const ys = []; for (let y = hi; y >= lo; y--) ys.push(y);
    return ys;
  }

  // 전표(계정별 월 합계)로 더존 손익계산서 형식의 행을 만든다
  function plFromAccounts(list) {
    const accts = {};
    list.forEach(r => {
      const a = accts[r.account_code] || (accts[r.account_code] = { code: r.account_code, name: r.account_name, type: r.acct_type, amt: Array(13).fill(0) });
      const v = r.acct_type === 'revenue' ? (+r.credit || 0) - (+r.debit || 0) : (+r.debit || 0) - (+r.credit || 0);
      a.amt[r.m] += v; a.amt[0] += v;
    });
    const sec = { sales: [], cogs: [], sga: [], inc: [], exp: [], tax: [] };
    Object.values(accts).sort((x, y) => x.code.localeCompare(y.code)).forEach(a => {
      const c = parseInt(a.code, 10);
      if (a.type === 'revenue') (c < 45000 ? sec.sales : sec.inc).push(a);
      else if (c >= 90000 && /법인세/.test(a.name)) sec.tax.push(a);
      else if (c < 80000) sec.cogs.push(a);
      else if (c < 90000) sec.sga.push(a);
      else sec.exp.push(a);
    });
    const sum = arr => { const t = Array(13).fill(0); arr.forEach(a => a.amt.forEach((v, i) => { t[i] += v; })); return t; };
    const sub = (x, y) => x.map((v, i) => v - y[i]);
    const add = (x, y) => x.map((v, i) => v + y[i]);
    const rows = [];
    const head = (label, t) => { const am = {}; t.forEach((v, i) => { am[String(i)] = v; }); rows.push({ label, indent: 0, amounts: am }); };
    const items = arr => arr.forEach(a => { const am = {}; a.amt.forEach((v, i) => { am[String(i)] = v; }); rows.push({ label: strip(a.name), indent: 6, amounts: am }); });
    const sales = sum(sec.sales), cogs = sum(sec.cogs), sga = sum(sec.sga), inc = sum(sec.inc), exp = sum(sec.exp), tax = sum(sec.tax);
    const gross = sub(sales, cogs), op = sub(gross, sga), pre = sub(add(op, inc), exp), net = sub(pre, tax);
    head('Ⅰ.매출액', sales); items(sec.sales);
    head('Ⅱ.매출원가', cogs); items(sec.cogs);
    head('Ⅲ.매출총이익', gross);
    head('Ⅳ.판매관리비', sga); items(sec.sga);
    head('Ⅴ.영업이익', op);
    head('Ⅵ.영업외수익', inc); items(sec.inc);
    head('Ⅶ.영업외비용', exp); items(sec.exp);
    head('Ⅷ.법인세비용차감전순이익', pre);
    head('Ⅸ.법인세비용', tax); items(sec.tax);
    head('Ⅹ.당기순이익', net);
    return rows;
  }

  // 월별 자료: 더존 파일을 올렸으면 그것, 없으면 전표 집계
  async function fsMonthly(year) {
    const reps = state.status.pl_reports || [];
    if (reps.some(r => r.kind === 'monthly' && r.year === year)) return { rows: (await apiGet({ action: 'pl', kind: 'monthly', year })).rows, src: '더존 파일' };
    const d = await apiGet({ action: 'plm', year });
    if (!d.rows.length) return null;
    return { rows: plFromAccounts(d.rows), src: '전표 집계' };
  }
  // 연간(당기) 자료: 손익계산서 파일 → 월별 파일의 계 → 전표 집계 순
  async function fsAnnual(year) {
    const reps = state.status.pl_reports || [];
    if (reps.some(r => r.kind === 'annual' && r.year === year)) return { rows: (await apiGet({ action: 'pl', kind: 'annual', year })).rows, src: '더존 파일' };
    const m = await fsMonthly(year);
    return m;
  }

  function fsTabsHtml() {
    return `<div class="ld-row" style="margin-bottom:10px">
      <label>회계연도 <select id="ldFsYear">${fsYears().map(y => `<option ${y === FS.year ? 'selected' : ''}>${y}</option>`).join('')}</select></label>
      ${FS_SUBS.map(([k, t]) => `<button class="ld-subtab ${FS.sub === k ? 'active' : ''}" data-fssub="${k}">${t}</button>`).join('')}
      <span class="ld-note">금액 단위: 원</span></div>`;
  }

  async function renderPl(yearSel) {
    const pane = q('#ldPane-pl');
    pane.innerHTML = '<p class="ld-note">불러오는 중…</p>';
    try {
      if (!state.status) await loadStatus();
      if (yearSel) FS.year = yearSel;
      if (!FS.year) FS.year = new Date().getFullYear();
      let body = '';
      if (FS.sub === 'monthly') body = await fsMonthlyHtml(FS.year);
      else if (FS.sub === 'annual') body = await fsAnnualHtml(FS.year);
      else body = await fsBsHtml(FS.year);
      pane.innerHTML = fsTabsHtml() + body;
      q('#ldFsYear').onchange = ev => { FS.bsDate = null; renderPl(parseInt(ev.target.value, 10)); };
      pane.querySelectorAll('[data-fssub]').forEach(b => { b.onclick = () => { FS.sub = b.dataset.fssub; renderPl(); }; });
      const bd = q('#ldBsDate'); if (bd) bd.onchange = () => { FS.bsDate = bd.value; renderPl(); };
    } catch (e) { pane.innerHTML = fsTabsHtml() + `<p class="ld-warn">${esc(e.message)}</p>`; }
  }

  async function fsMonthlyHtml(year) {
    const m = await fsMonthly(year);
    if (!m) return `<p class="ld-note">${year}년 자료가 아직 없습니다. 전표를 올리면 전표 집계로 자동 표시되고, 더존의 “기간별 손익계산서”를 “데이터 관리” 맨 아래에서 올리면 그 파일 기준으로 표시됩니다.</p>`;
    return `<div class="panel"><div class="panel-header"><h2 style="font-size:15px">${year}년 기간별 손익계산서 <span class="ld-note" style="margin-left:8px">(${m.src === '전표 집계' ? '전표 집계 — 더존 파일을 올리면 그 값으로 바뀝니다' : '더존 파일 기준'})</span></h2></div><div class="ld-scroll" style="max-height:600px"><table class="table">
      <thead><tr><th>과목</th><th class="num">계</th>${MONTHS.map(n => `<th class="num">${n}월</th>`).join('')}</tr></thead><tbody>
      ${m.rows.map(r => `<tr style="${r.indent === 0 ? 'background:var(--bg)' : ''}"><td style="${plRowStyle(r)};white-space:nowrap">${esc(r.label)}</td><td class="num"><b>${fmt(r.amounts['0'])}</b></td>${MONTHS.map(n => `<td class="num">${fmt(r.amounts[String(n)])}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div></div>`;
  }

  async function fsAnnualHtml(year) {
    const cur = new Date().getFullYear(), st = state.status;
    const inProg = year === cur;
    const cut = inProg && st.voucher_last && st.voucher_last.slice(0, 4) === String(year) ? parseInt(st.voucher_last.slice(5, 7), 10) : 12;
    const a = await fsAnnual(year);
    if (!a) return `<p class="ld-note">${year}년 자료가 아직 없습니다.</p>`;
    // 올해는 아직 끝나지 않았으므로 전년도도 같은 기간(1월~N월)으로 맞춰 비교한다
    let pv = null, pvLabel = `${year - 1}년`;
    if (inProg) {
      const pm = await fsMonthly(year - 1);
      if (pm) { pv = { src: pm.src, rows: pm.rows.map(r => ({ label: r.label, amounts: { '0': MONTHS.filter(n => n <= cut).reduce((t, n) => t + (r.amounts[String(n)] || 0), 0) } })) }; pvLabel = `${year - 1}년 1~${cut}월`; }
    }
    if (!pv) pv = await fsAnnual(year - 1);
    const pmap = {}; if (pv) pv.rows.forEach(r => { pmap[r.label] = r.amounts['0']; });
    return `<div class="panel"><div class="panel-header"><h2 style="font-size:15px">${year}년 손익계산서${pv ? ` (${pvLabel} 비교)` : ''} <span class="ld-note" style="margin-left:8px">(${a.src}${inProg ? ` · ${year}년 1~${cut}월 누계` : ''}${pv ? ` / 비교: ${pv.src}` : ''})</span></h2></div><div class="ld-scroll" style="max-height:600px"><table class="table">
      <thead><tr><th>과목</th><th class="num">${year}년${inProg ? ` 1~${cut}월` : ''}</th>${pv ? `<th class="num">${pvLabel}</th><th class="num">증감</th><th class="num">증감률</th>` : ''}</tr></thead><tbody>
      ${a.rows.map(r => { const c = r.amounts['0'], p = pmap[r.label]; const d = p === undefined ? null : c - p;
        return `<tr style="${r.indent === 0 ? 'background:var(--bg)' : ''}"><td style="${plRowStyle(r)}">${esc(r.label)}</td><td class="num">${fmt(c)}</td>${pv ? `<td class="num">${p === undefined ? '-' : fmt(p)}</td><td class="num">${d === null ? '-' : fmtSigned(d)}</td><td class="num">${d === null || !p ? '-' : (d / Math.abs(p) * 100).toFixed(1) + '%'}</td>` : ''}</tr>`; }).join('')}
      </tbody></table></div></div>`;
  }

  /* 재무상태표: 시산표(기초잔액 + 전표 누계)를 더존 계정 구분으로 묶는다 */
  function bsGroup(code, type) {
    const c = parseInt(code, 10);
    if (type === 'asset') {
      if (c === 19100) return ['비유동자산', '투자자산'];
      if (c < 14000) return ['유동자산', '당좌자산'];
      if (c < 17000) return ['유동자산', '재고자산'];
      if (c < 18000) return ['비유동자산', '투자자산'];
      if (c < 20000) return ['비유동자산', '기타비유동자산'];
      if (c < 24000) return ['비유동자산', '유형자산'];
      if (c < 25000) return ['비유동자산', '무형자산'];
      return ['비유동자산', '기타비유동자산'];
    }
    if (type === 'liability') return [c < 29000 ? '유동부채' : '비유동부채', c < 29000 ? '유동부채' : '비유동부채'];
    const h = Math.floor(c / 1000);
    return ['자본', h === 33 ? '자본금' : h === 34 ? '자본잉여금' : h === 36 ? '자본조정' : h === 38 ? '기타포괄손익누계액' : '이익잉여금'];
  }

  async function fsBsHtml(year) {
    const cur = new Date().getFullYear();
    const st = state.status;
    let to = FS.bsDate;
    if (!to) {
      if (year < cur) to = `${year}-12-31`;
      else to = (st.voucher_last && st.voucher_last.slice(0, 4) === String(year)) ? st.voucher_last : (year === cur ? todayISO() : `${year}-12-31`);
    }
    const prevTo = `${year - 1}-12-31`;
    const [a, p] = await Promise.all([apiGet({ action: 'tb', to }), apiGet({ action: 'tb', to: prevTo })]);
    const build = rows => {
      const m = {}; let pl = 0;
      rows.forEach(r => {
        const end = +r.ending || 0;
        if (r.acct_type === 'revenue' || r.acct_type === 'expense') { pl += end; return; }
        const g = bsGroup(r.account_code, r.acct_type), sign = r.acct_type === 'asset' ? 1 : -1;
        const key = g[0] + '|' + g[1];
        (m[key] || (m[key] = { top: g[0], grp: g[1], items: [] })).items.push({ code: r.account_code, name: strip(r.account_name), v: sign * end });
      });
      if (Math.abs(pl) >= 1) { const g = (m['자본|이익잉여금'] || (m['자본|이익잉여금'] = { top: '자본', grp: '이익잉여금', items: [] })); g.items.push({ code: 'NI', name: '당기순이익(전표 집계)', v: -pl }); }
      return m;
    };
    const A = build(a.rows), B = build(p.rows), hasPrev = p.rows.length > 0;
    const val = (M, key) => (M[key] ? M[key].items.reduce((s, x) => s + x.v, 0) : 0);
    const sumTop = (M, tops) => Object.keys(M).filter(k => tops.includes(M[k].top)).reduce((s, k) => s + val(M, k), 0);
    const th = `<th>과목</th><th class="num">${esc(to)}</th>${hasPrev ? `<th class="num">${esc(prevTo)}</th><th class="num">증감</th>` : ''}`;
    const cell = (x, y) => `<td class="num">${fmt(x)}</td>${hasPrev ? `<td class="num">${fmt(y)}</td><td class="num">${fmtSigned(x - y)}</td>` : ''}`;
    const rowsHtml = [];
    const line = (label, x, y, o) => { o = o || {}; rowsHtml.push(`<tr style="${o.bg ? 'background:var(--bg)' : ''}"><td style="${o.bold ? 'font-weight:700;' : ''}padding-left:${12 + (o.indent || 0) * 14}px">${esc(label)}</td>${cell(x, y)}</tr>`); };
    const emitGroups = (tops, order, nest) => {
      order.forEach(([top, grp]) => {
        const key = top + '|' + grp, ga = A[key], gb = B[key];
        if (!ga && !gb) return;
        const names = new Map();
        [ga, gb].forEach(g => g && g.items.forEach(it => names.set(it.code, it.name)));
        if (grp !== top) line(grp, val(A, key), val(B, key), { bold: true, indent: 1 });
        [...names.keys()].sort().forEach(code => {
          const x = ga ? (ga.items.find(i => i.code === code) || { v: 0 }).v : 0;
          const y = gb ? (gb.items.find(i => i.code === code) || { v: 0 }).v : 0;
          if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) return;
          line(names.get(code), x, y, { indent: grp !== top ? 2 : 1 });
        });
      });
    };
    // 자산
    const assetTops = ['유동자산', '비유동자산'];
    line('자산', sumTop(A, assetTops), sumTop(B, assetTops), { bold: true, bg: true });
    line('유동자산', sumTop(A, ['유동자산']), sumTop(B, ['유동자산']), { bold: true, indent: 1 });
    emitGroups(null, [['유동자산', '당좌자산'], ['유동자산', '재고자산']]);
    line('비유동자산', sumTop(A, ['비유동자산']), sumTop(B, ['비유동자산']), { bold: true, indent: 1 });
    emitGroups(null, [['비유동자산', '투자자산'], ['비유동자산', '유형자산'], ['비유동자산', '무형자산'], ['비유동자산', '기타비유동자산']]);
    // 부채
    const debtTops = ['유동부채', '비유동부채'];
    line('부채', sumTop(A, debtTops), sumTop(B, debtTops), { bold: true, bg: true });
    emitGroups(null, [['유동부채', '유동부채'], ['비유동부채', '비유동부채']]);
    // 자본
    line('자본', sumTop(A, ['자본']), sumTop(B, ['자본']), { bold: true, bg: true });
    emitGroups(null, [['자본', '자본금'], ['자본', '자본잉여금'], ['자본', '자본조정'], ['자본', '기타포괄손익누계액'], ['자본', '이익잉여금']]);
    const tl = sumTop(A, debtTops.concat(['자본'])), tlb = sumTop(B, debtTops.concat(['자본']));
    line('부채와 자본 총계', tl, tlb, { bold: true, bg: true });
    const ta = sumTop(A, assetTops), diff = Math.round(ta - tl);
    const dateInput = `<label>기준일 <input type="date" id="ldBsDate" value="${esc(to)}"></label>`;
    return `<div class="panel"><div class="panel-header"><h2 style="font-size:15px">${year}년 재무상태표 <span class="ld-note" style="margin-left:8px">(시산표 기준 — 기초잔액 + 전표 누계)</span></h2></div>
      <div class="ld-row" style="margin:6px 0">${dateInput}<span class="ld-note">${hasPrev ? `비교: ${esc(prevTo)} (전기말)` : '전기말 자료가 없어 비교는 생략했습니다.'} · ${diff === 0 ? '<span class="ld-ok">자산 = 부채 + 자본 일치</span>' : `<span class="ld-warn">자산과 부채+자본이 ${fmtSigned(diff)} 차이납니다</span>`}</span></div>
      <p class="ld-note">당기순이익은 수익·비용 계정 전표 합계이며, 결산 분개 전에는 더존의 확정 재무상태표와 다를 수 있습니다.</p>
      <div class="ld-scroll" style="max-height:640px"><table class="table"><thead><tr>${th}</tr></thead><tbody>${rowsHtml.join('')}</tbody></table></div></div>`;
  }

  /* 거래처별 기초잔액 (거래처원장 잔액) */
  const P = { parsed: null, file: null, rows: [] };
  async function onPartnerFile(ev) {
    const f = ev.target.files[0]; if (!f) return;
    q('#ldPoName').textContent = f.name;
    const host = q('#ldPoPrev'); q('#ldPoGo').disabled = true; P.parsed = null;
    host.innerHTML = '<p class="ld-note">파일을 읽는 중…</p>';
    try {
      const wb = await readWorkbook(f);
      const parsed = C.parsePartnerLedger(sheetRows(wb, wb.SheetNames[0]));
      if (!parsed.entries.length) throw new Error('거래처원장(잔액) 형식으로 인식하지 못했습니다. 더존의 “거래처원장(잔액)” 엑셀인지 확인해 주세요.');
      P.parsed = parsed; P.file = f;
      if (parsed.asOf) q('#ldPoDate').value = parsed.asOf;
      await previewPartner();
    } catch (e) { host.innerHTML = `<p class="ld-warn">${esc(e.message)}</p>`; }
  }
  async function previewPartner() {
    const host = q('#ldPoPrev'), go = q('#ldPoGo');
    go.disabled = true;
    const date = q('#ldPoDate').value;
    let types = {};
    try { (await apiGet({ action: 'accounts' })).accounts.forEach(a => { types[a.account_code] = a.acct_type; }); } catch (e) { /* 추정 규칙 사용 */ }
    const rows = [], sums = {}, names = {};
    let skippedPL = 0;
    P.parsed.entries.forEach(e => {
      const t = types[e.account_code] || C.guessType(e.account_code, e.account_name);
      if (t === 'revenue' || t === 'expense') { skippedPL++; return; }
      const signed = t === 'asset' ? e.closing : -e.closing;   // 부채·자본은 대변 잔액이므로 부호 반대로 저장
      rows.push({ account_code: e.account_code, account_name: e.account_name, partner_code: e.partner_code, partner_name: e.partner_name, balance: signed });
      sums[e.account_code] = (sums[e.account_code] || 0) + signed; names[e.account_code] = e.account_name;
    });
    P.rows = rows;
    let cmpHtml = '';
    try {
      const op = (await apiGet({ action: 'opening', as_of: date })).rows;
      if (!op.length) cmpHtml = '<p class="ld-note">같은 기준일의 계정별 기초잔액이 아직 없어 합계 대조는 생략했습니다. (시산표를 먼저 올리면 대조됩니다)</p>';
      else {
        const opMap = {}; op.forEach(o => { opMap[o.account_code] = Number(o.balance); });
        const diffs = Object.keys(sums).filter(c => opMap[c] !== undefined && Math.abs(sums[c] - opMap[c]) >= 1)
          .map(c => ({ c, name: names[c], mine: sums[c], op: opMap[c] }));
        const cmp = Object.keys(sums).filter(c => opMap[c] !== undefined).length;
        cmpHtml = diffs.length
          ? `<p class="ld-warn">시산표 기초잔액과 합계가 다른 계정 ${diffs.length}개 (비교한 ${cmp}개 중)</p><div class="ld-scroll" style="max-height:200px"><table class="table"><thead><tr><th>계정</th><th class="num">거래처 합계</th><th class="num">시산표 기초</th><th class="num">차이</th></tr></thead><tbody>${diffs.slice(0, 30).map(x => `<tr><td>${esc(x.name)} <span class="ld-note">${esc(x.c)}</span></td><td class="num">${fmt(x.mine)}</td><td class="num">${fmt(x.op)}</td><td class="num neg">${fmtSigned(x.mine - x.op)}</td></tr>`).join('')}</tbody></table></div>`
          : `<p class="ld-ok">✔ 시산표 기초잔액과 ${cmp}개 계정의 합계가 모두 일치합니다.</p>`;
      }
    } catch (e) { cmpHtml = `<p class="ld-note">시산표 기초 대조는 건너뛰었습니다(${esc(e.message)})</p>`; }
    const banks = rows.filter(r => /(10300|10400|10600)/.test(r.account_code)).length;
    host.innerHTML = `<p class="ld-note">기간: ${esc(P.parsed.periodText || '-')} · 저장할 계정 ${Object.keys(sums).length}개 / 거래처 행 ${fmt(rows.length)} · 손익 계정 ${fmt(skippedPL)}행은 제외 · 예금류(10300·10400·10600) ${banks}행</p>${cmpHtml}`;
    go.disabled = !rows.length || !date;
  }
  async function savePartner() {
    const go = q('#ldPoGo'), msg = q('#ldPoMsg'), date = q('#ldPoDate').value;
    if (!confirm(`${date} 기준 거래처별 기초잔액 ${fmt(P.rows.length)}행을 저장합니다.\n같은 기준일의 기존 거래처별 기초잔액은 교체됩니다.`)) return;
    go.disabled = true; msg.textContent = '저장 중…';
    try {
      const res = await apiPost({ action: 'partner_opening_replace', as_of_date: date, file_name: P.file.name, rows: P.rows });
      msg.innerHTML = `<span class="ld-ok">저장했습니다: ${fmt(res.rows)}행 (${esc(res.as_of_date)})</span>`;
      refreshCurrent();
    } catch (e) { msg.innerHTML = `<span class="ld-warn">${esc(e.message)}</span>`; go.disabled = false; }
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
  const panes = { fund: () => renderFund(), daily: () => renderDaily(), cmp: () => renderCmp(), pl: () => renderPl(), data: renderData };
  /* ===== 월결산서: 자금현황(전표) 자료로 백데이터 4종 만들기 =====
     더존 보고서와 같은 모양의 엑셀(재무상태표 / 손익계산서 / 기간별손익계산서 당해 / 전년동기)을 만들어
     월결산서 화면의 업로드 칸에 채워 넣는다. 이후 미리보기·확정은 기존 방식 그대로. */
  const MCL = {};
  MCL.iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  MCL.rd = v => Math.round(+v || 0);
  MCL.nz = v => Math.abs(+v || 0) >= 0.5;
  MCL.CONTRA = { '10900': '10800', '11100': '11000', '20300': '20200', '20700': '20600', '20900': '20800', '21300': '21200' };
  MCL.COGS_DETAIL = ['기초상품재고액', '당기상품매입액', '매입할인', '기말상품재고액'];
  MCL.HEADS = { 'Ⅰ.매출액': 'sales', 'Ⅱ.매출원가': 'cogs', 'Ⅲ.매출총이익': null, 'Ⅳ.판매관리비': 'sga', 'Ⅴ.영업이익': null, 'Ⅵ.영업외수익': 'inc', 'Ⅶ.영업외비용': 'exp', 'Ⅷ.법인세비용차감전순이익': null, 'Ⅸ.법인세비용': 'tax', 'Ⅹ.당기순이익': null };

  // 월말(전년 말 포함) 시산표를 한꺼번에 가져온다. snaps[0]=전년 말, snaps[m]=m월 말(마지막 달은 기준일)
  MCL.fetch = async function (baseISO) {
    const y = +baseISO.slice(0, 4), cut = +baseISO.slice(5, 7);
    const dates = [MCL.iso(y - 1, 12, 31)];
    for (let m = 1; m <= cut; m++) dates.push(m === cut ? baseISO : MCL.iso(y, m, new Date(y, m, 0).getDate()));
    const [snaps, acc] = await Promise.all([
      Promise.all(dates.map(d => apiGet({ action: 'tb', to: d }).then(r => r.rows || []))),
      apiGet({ action: 'accounts' }).then(r => r.accounts || []).catch(() => [])]);
    return { y, cut, snaps, acc };
  };

  // 손익 계정: 월별 금액(수익=대변, 비용=차변). amt[0]=1월~기준월 합계
  MCL.plAccounts = function (snaps, cut) {
    const A = {};
    snaps.forEach((rows, i) => rows.forEach(r => {
      if (r.acct_type !== 'revenue' && r.acct_type !== 'expense') return;
      const a = A[r.account_code] || (A[r.account_code] = { code: r.account_code, name: strip(r.account_name), type: r.acct_type, end: Array(cut + 1).fill(0) });
      a.end[i] = +r.ending || 0;
    }));
    const sec = { sales: [], cogs: [], sga: [], inc: [], exp: [], tax: [] };
    Object.values(A).sort((x, y) => x.code.localeCompare(y.code)).forEach(a => {
      a.end[0] = 0;
      const sg = a.type === 'revenue' ? -1 : 1;
      a.amt = Array(cut + 1).fill(0);
      for (let m = 1; m <= cut; m++) { a.amt[m] = sg * (a.end[m] - a.end[m - 1]); a.amt[0] += a.amt[m]; }
      if (!a.amt.some(MCL.nz)) return;
      const c = parseInt(a.code, 10);
      if (a.type === 'revenue') (c < 45000 ? sec.sales : sec.inc).push(a);
      else if (c >= 90000 && /법인세/.test(a.name)) sec.tax.push(a);
      else if (c < 80000) sec.cogs.push(a);
      else if (c < 90000) sec.sga.push(a);
      else sec.exp.push(a);
    });
    return sec;
  };

  // 상품 재고(상품 + 매입할인) 월말 잔액, 월별 매입액·매입할인
  MCL.inventory = function (snaps) {
    const g = (rows, code) => rows.find(r => r.account_code === code) || {};
    const inv = snaps.map(rows => (+g(rows, '14600').ending || 0) + (+g(rows, '16000').ending || 0));
    const pur = [0], disc = [0];
    for (let m = 1; m < snaps.length; m++) {
      pur[m] = (+g(snaps[m], '14600').debit || 0) - (+g(snaps[m - 1], '14600').debit || 0);
      disc[m] = (+g(snaps[m], '16000').credit || 0) - (+g(snaps[m - 1], '16000').credit || 0);
    }
    return { inv, pur, disc };
  };

  // 더존 손익계산서 순서의 행 목록. amt = [계, 1월 … cut월]
  MCL.plRows = function (sec, I, cut, opt) {
    const N = cut + 1, sumA = arr => { const t = Array(N).fill(0); arr.forEach(a => a.amt.forEach((v, i) => { t[i] += v; })); return t; };
    const sub = (x, y) => x.map((v, i) => v - y[i]), add = (x, y) => x.map((v, i) => v + y[i]);
    const sales = sumA(sec.sales), cogs = sumA(sec.cogs), sga = sumA(sec.sga), inc = sumA(sec.inc), exp = sumA(sec.exp), tax = sumA(sec.tax);
    const gross = sub(sales, cogs), op = sub(gross, sga), pre = sub(add(op, inc), exp), net = sub(pre, tax);
    const rows = [], head = (label, amt) => rows.push({ label, kind: 'head', amt }), item = (label, amt, kind, code) => rows.push({ label, kind: kind || 'item', amt, code });
    const detail = () => {
      const a = [], p = [], d = [], e = [];
      for (let m = 0; m < N; m++) {
        a[m] = m === 0 ? I.inv[0] : I.inv[m - 1]; e[m] = m === 0 ? I.inv[cut] : I.inv[m];
        p[m] = m === 0 ? 0 : I.pur[m]; d[m] = m === 0 ? 0 : I.disc[m];
        if (m > 0) { p[0] += p[m]; d[0] += d[m]; }
      }
      item('기초상품재고액', a, 'cdet'); item('당기상품매입액', p, 'cdet'); item('매입할인', d, 'cdet'); item('기말상품재고액', e, 'cdet');
    };
    head('Ⅰ.매출액', sales); sec.sales.forEach(a => item(a.name, a.amt, 'item', a.code));
    head('Ⅱ.매출원가', cogs);
    sec.cogs.forEach(a => { item(a.name, a.amt, a.name === '상품매출원가' ? 'cogs' : 'item', a.code); if (a.name === '상품매출원가') detail(); });
    head('Ⅲ.매출총이익', gross);
    head('Ⅳ.판매관리비', sga); sec.sga.forEach(a => item(a.name, a.amt, 'item', a.code));
    head('Ⅴ.영업이익', op);
    head('Ⅵ.영업외수익', inc); sec.inc.forEach(a => item(a.name, a.amt, 'item', a.code));
    head('Ⅶ.영업외비용', exp); sec.exp.forEach(a => item(a.name, a.amt, 'item', a.code));
    head('Ⅷ.법인세비용차감전순이익', pre);
    head('Ⅸ.법인세비용', tax); if (opt && opt.taxItems) sec.tax.forEach(a => item(a.name, a.amt, 'item', a.code));
    head('Ⅹ.당기순이익', net);
    return rows;
  };

  // 기간별손익계산서(당해)
  MCL.monthlySheet = function (rows, cut) {
    const out = [['과  목', '계'].concat(MONTHS.map(m => m + '월'))];
    rows.forEach(r => out.push([r.label].concat(r.amt.map(MCL.rd), Array(12 - cut).fill(null))));
    return out;
  };

  // 손익계산서(당기 누계 + 전기 연간). prior = 업로드한 전년도 연간 행 [{label, indent, amounts}]
  MCL.annualSheet = function (rows, prior, y, acc) {
    const pmap = {}; (prior || []).forEach(r => { if (!(r.label in pmap)) pmap[r.label] = +r.amounts['0'] || 0; });
    // 전기에만 있는 계정 행을 같은 구역에 끼워 넣는다(계정코드 순)
    const name2code = {}; acc.forEach(a => { name2code[strip(a.account_name)] = a.account_code; });
    const secOf = {}; let cur = null;
    (prior || []).forEach(r => {
      if (r.label in MCL.HEADS) { cur = MCL.HEADS[r.label]; return; }
      if (cur && !MCL.COGS_DETAIL.includes(r.label)) secOf[r.label] = cur;
    });
    const have = new Set(rows.map(r => r.label));
    const extra = {}; Object.keys(secOf).forEach(l => { if (!have.has(l) && MCL.nz(pmap[l])) (extra[secOf[l]] = extra[secOf[l]] || []).push(l); });
    const order = [];   // 구역 순서대로 (머리행 → 항목행)
    let sec = null, items = [];
    const flush = () => {
      if (sec && extra[sec]) extra[sec].forEach(l => items.push({ label: l, kind: 'item', amt: null, code: name2code[l] || '999999' }));
      order.push(...items); items = [];
    };
    rows.forEach(r => {
      if (r.kind === 'head') { flush(); sec = MCL.HEADS[r.label]; order.push(r); return; }
      if (sec === 'cogs' || !sec) { order.push(r); return; }
      items.push(r);
    });
    flush();
    // 구역별 항목은 계정코드 순으로 정렬(현재 행은 이미 코드 순이므로, 전기 전용 행만 코드 위치에 맞춰 삽입)
    const codeOf = {};
    const res = []; let i = 0;
    while (i < order.length) {
      const r = order[i];
      if (r.kind === 'head' && ['sales', 'sga', 'inc', 'exp', 'tax'].includes(MCL.HEADS[r.label])) {
        res.push(r); i++;
        const blk = []; while (i < order.length && order[i].kind !== 'head') { blk.push(order[i]); i++; }
        blk.sort((p, q) => String(p.code || name2code[p.label] || '999999').localeCompare(String(q.code || name2code[q.label] || '999999')));
        res.push(...blk);
      } else { res.push(r); i++; }
    }
    const no = y - 1991;
    const out = [['과  목', `제 ${no} (당)기`, null, `제 ${no - 1} (전)기`, null], [null, '금    액', null, '금   액', null]];
    res.forEach(r => {
      const cur = r.amt ? MCL.rd(r.amt[0]) : 0, pv = MCL.rd(pmap[r.label]);
      const big = r.kind === 'head' || r.kind === 'cogs';
      out.push([r.label, big ? 0 : cur, big ? cur : 0, big ? 0 : pv, big ? pv : 0]);
    });
    return out;
  };

  // 전년동기 기간별손익계산서: 업로드한 전년도 월별 자료를 기준월까지만 잘라서 사용
  MCL.priorMonthlySheet = function (rows, cut) {
    const out = [['과  목', '계'].concat(MONTHS.map(m => m + '월'))];
    rows.forEach(r => {
      const mm = MONTHS.map(m => (m <= cut ? MCL.rd(r.amounts[String(m)]) : null));
      // 기준월까지 모두 0인 세부 계정은 더존 전년동기 보고서와 같게 뺀다(머리행은 유지)
      if (!(r.label in MCL.HEADS) && !mm.slice(0, cut).some(v => v)) return;
      let tot;
      if (r.label === '기초상품재고액') tot = mm[0]; else if (r.label === '기말상품재고액') tot = mm[cut - 1];
      else tot = mm.slice(0, cut).reduce((s, v) => s + (v || 0), 0);
      out.push([r.label, tot].concat(mm));
    });
    return out;
  };

  // 재무상태표: 시산표(기초잔액 + 전표 누계)를 더존 재무상태표 모양으로
  MCL.bsSheet = function (cur, prev, y, priorNi) {
    const norm = rows => {
      const M = {}; let pl = 0;
      rows.forEach(r => {
        const e = +r.ending || 0;
        if (r.acct_type === 'revenue' || r.acct_type === 'expense') { pl += e; return; }
        M[r.account_code] = { code: r.account_code, name: strip(r.account_name), type: r.acct_type, v: (r.acct_type === 'asset' ? 1 : -1) * e };
      });
      // 상품 = 상품 + 매입할인(재고 차감)
      if (M['16000']) { if (M['14600']) M['14600'].v += M['16000'].v; delete M['16000']; }
      // 미처분이익잉여금 = 이월이익잉여금 + 처분전이익잉여금 + 당기순이익(손익 합계의 반대)
      const u = (M['37500'] ? M['37500'].v : 0) + (M['37700'] ? M['37700'].v : 0) - pl;
      delete M['37500']; delete M['37700'];
      M['37500'] = { code: '37500', name: '미처분이익잉여금', type: 'equity', v: u };
      return { M, ni: -pl };
    };
    const A = norm(cur), B = norm(prev);
    const codes = [...new Set([...Object.keys(A.M), ...Object.keys(B.M)])].sort();
    const get = (X, c) => (X.M[c] ? X.M[c].v : 0);
    const nameOf = c => (A.M[c] || B.M[c] || {}).name;
    const typeOf = c => (A.M[c] || B.M[c] || {}).type;
    const out = [['과  목', `제 ${y - 1991} (당)기`, null, `제 ${y - 1992} (전)기`, null], [null, '금    액', null, '금   액', null]];
    const put = (label, b, c, d, e) => out.push([label, b == null ? null : MCL.rd(b), c == null ? null : MCL.rd(c), d == null ? null : MCL.rd(d), e == null ? null : MCL.rd(e)]);
    const tot = { a: [0, 0] };
    const grpRows = (pred) => {   // 그룹 안의 행을 만들고 [당기합, 전기합]을 반환
      const rowsOut = []; let sa = 0, sb = 0;
      codes.filter(c => typeOf(c) && pred(c, typeOf(c)) && !MCL.CONTRA[c]).forEach(c => {
        const ct = Object.keys(MCL.CONTRA).find(k => MCL.CONTRA[k] === c);
        const x = get(A, c), y0 = get(B, c), cx = ct ? get(A, ct) : 0, cy = ct ? get(B, ct) : 0;
        if (![x, y0, cx, cy].some(MCL.nz)) return;
        if (ct && [cx, cy].some(MCL.nz)) {
          rowsOut.push([nameOf(c), x, null, y0, null]);
          rowsOut.push([A.M[ct] ? A.M[ct].name : (B.M[ct] || {}).name || '대손충당금', Math.abs(cx), x + cx, Math.abs(cy), y0 + cy]);
          sa += x + cx; sb += y0 + cy;
        } else { rowsOut.push([nameOf(c), null, x, null, y0]); sa += x; sb += y0; }
      });
      return { rowsOut, sa, sb };
    };
    const emit = (label, g) => { if (!g.rowsOut.length) { out.push([label, null, null, null, null]); return; } put(label, null, g.sa, null, g.sb); g.rowsOut.forEach(r => out.push(r.map((v, i) => (i && v != null ? MCL.rd(v) : v)))); };
    const grp = (top, name) => (c, t) => { const x = bsGroup(c, t); return x[0] === top && x[1] === name; };
    // 자산
    out.push(['자산', null, null, null, null]);
    const gA = grp('유동자산', '당좌자산'), gI = grp('유동자산', '재고자산');
    const cA = grpRows(gA), cI = grpRows(gI);
    put('Ⅰ.유동자산', null, cA.sa + cI.sa, null, cA.sb + cI.sb);
    emit('(1)당좌자산', cA); emit('(2)재고자산', cI);
    const nI = grpRows(grp('비유동자산', '투자자산')), nT = grpRows(grp('비유동자산', '유형자산')), nM = grpRows(grp('비유동자산', '무형자산')), nO = grpRows(grp('비유동자산', '기타비유동자산'));
    put('Ⅱ.비유동자산', null, nI.sa + nT.sa + nM.sa + nO.sa, null, nI.sb + nT.sb + nM.sb + nO.sb);
    emit('(1)투자자산', nI); emit('(2)유형자산', nT); emit('(3)무형자산', nM); emit('(4)기타비유동자산', nO);
    const ta = cA.sa + cI.sa + nI.sa + nT.sa + nM.sa + nO.sa, tb0 = cA.sb + cI.sb + nI.sb + nT.sb + nM.sb + nO.sb;
    put('자산총계', null, ta, null, tb0);
    // 부채
    out.push(['부채', null, null, null, null]);
    const lC = grpRows((c, t) => t === 'liability' && parseInt(c, 10) < 29000), lN = grpRows((c, t) => t === 'liability' && parseInt(c, 10) >= 29000);
    emit('Ⅰ.유동부채', lC); emit('Ⅱ.비유동부채', lN);
    put('부채총계', null, lC.sa + lN.sa, null, lC.sb + lN.sb);
    // 자본
    out.push(['자본', null, null, null, null]);
    const eq = (h) => grpRows((c, t) => t === 'equity' && bsGroup(c, t)[1] === h);
    const e1 = eq('자본금'), e2 = eq('자본잉여금'), e3 = eq('자본조정'), e4 = eq('기타포괄손익누계액'), e5 = eq('이익잉여금');
    emit('Ⅰ.자본금', e1); emit('Ⅱ.자본잉여금', e2); emit('Ⅲ.자본조정', e3); emit('Ⅳ.기타포괄손익누계액', e4); emit('Ⅴ.이익잉여금', e5);
    // 더존 재무상태표처럼 미처분이익잉여금 아래에 당기·전기 순이익을 글자로 적어 둔다
    const won = v => Math.round(v).toLocaleString('ko-KR') + '원';
    out.push(['( 당 기 순 이 익 )', null, null, null, null]);
    out.push(['   당기 :     ' + won(A.ni), null, null, null, null]);
    out.push(['   전기 :     ' + (priorNi == null ? '-' : won(priorNi)), null, null, null, null]);
    const te = e1.sa + e2.sa + e3.sa + e4.sa + e5.sa, teb = e1.sb + e2.sb + e3.sb + e4.sb + e5.sb;
    put('자본총계', null, te, null, teb);
    put('부채및자본총계', null, lC.sa + lN.sa + te, null, lC.sb + lN.sb + teb);
    return { aoa: out, diff: Math.round(ta - (lC.sa + lN.sa + te)), diffPrev: Math.round(tb0 - (lC.sb + lN.sb + teb)), ni: A.ni };
  };

  MCL.file = (aoa, name) => {
    const ws = XLSX.utils.aoa_to_sheet(aoa), wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    return new File([buf], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  };
  MCL.setInput = (id, file) => {
    const inp = document.getElementById(id); if (!inp) return false;
    const dt = new DataTransfer(); dt.items.add(file); inp.files = dt.files;
    inp.dispatchEvent(new Event('change', { bubbles: true })); return true;
  };

  // 화면 버튼에서 호출. build()만 따로 쓰면 파일 없이 결과만 얻을 수 있다(검증용)
  MCL.build = async function (baseISO) {
    if (!state.status) state.status = await apiGet({ action: 'status' });
    const D = await MCL.fetch(baseISO), { y, cut, snaps, acc } = D;
    const sec = MCL.plAccounts(snaps, cut), I = MCL.inventory(snaps);
    const rowsM = MCL.plRows(sec, I, cut, {}), rowsA = MCL.plRows(sec, I, cut, { taxItems: true });
    const [pm, pa] = await Promise.all([fsMonthly(y - 1), fsAnnual(y - 1)]);
    const pr = pa ? pa.rows.find(x => x.label === 'Ⅹ.당기순이익') : null;
    const bs = MCL.bsSheet(snaps[snaps.length - 1], snaps[0], y, pr ? +pr.amounts['0'] : null);
    return {
      y, cut, bs, hasPrior: !!pm,
      sheets: {
        bs: bs.aoa,
        is: MCL.annualSheet(rowsA, pa ? pa.rows : null, y, acc),
        plc: MCL.monthlySheet(rowsM, cut),
        plp: pm ? MCL.priorMonthlySheet(pm.rows, cut) : null,
      },
    };
  };

  // 카드 숫자가 칸보다 넓으면 칸에 맞을 때까지 글자를 줄임(창 크기를 바꾸거나 새로 그릴 때마다)
  function fitCardValues() {
    document.querySelectorAll('#section-ledger .ld3 .v').forEach(v => {
      if (!v.offsetParent) return;
      v.style.fontSize = '';
      let size = parseFloat(getComputedStyle(v).fontSize) || 22;
      while (v.scrollWidth > v.clientWidth + 1 && size > 11) { size -= 1; v.style.fontSize = size + 'px'; }
    });
  }
  (function () {
    let raf = 0;
    const run = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fitCardValues); };
    window.addEventListener('resize', run);
    const root = document.getElementById('section-ledger');
    if (root) new MutationObserver(run).observe(root, { childList: true, subtree: true });
  })();

  window.mcFillFromLedger = async function () {
    const say = (m, t) => { if (window.showMcStatus) window.showMcStatus(m, t); };
    const base = (document.getElementById('mcBaseDate') || {}).value;
    if (!base) { say('기준일자를 먼저 선택해 주세요.', 'error'); return; }
    const btn = document.getElementById('mcFromLedgerBtn'); if (btn) btn.disabled = true;
    say('자금현황 전표로 백데이터를 만드는 중…', 'running');
    try {
      const r = await MCL.build(base), s = r.sheets, st = state.status || {};
      MCL.setInput('mcBsFile', MCL.file(s.bs, `재무상태표_자금현황_${base}.xlsx`));
      MCL.setInput('mcIsFile', MCL.file(s.is, `손익계산서_자금현황_${base}.xlsx`));
      MCL.setInput('mcPlCurrentFile', MCL.file(s.plc, `기간별손익계산서_자금현황_${base}.xlsx`));
      let msg = `자금현황 전표로 재무상태표·손익계산서·기간별손익(당해)을 채웠습니다. 전표 반영 기간 ${st.voucher_first || '-'} ~ ${st.voucher_last || '-'}.`;
      if (s.plp) MCL.setInput('mcPlPriorFile', MCL.file(s.plp, `기간별손익계산서_전년동기_${base}.xlsx`));
      else msg += ` ${r.y - 1}년 손익 자료가 없어 전년동기는 비워 두었습니다(직접 올려 주세요).`;
      if (st.voucher_last && st.voucher_last < base) msg += ` ⚠ 전표가 ${st.voucher_last}까지만 있어 기준일 이후 거래는 반영되지 않았습니다.`;
      if (st.voucher_first && st.voucher_first > `${r.y}-01-01`) msg += ` ⚠ 전표가 ${st.voucher_first}부터 있어 그 이전 손익은 빠져 있을 수 있습니다.`;
      msg += r.bs.diff === 0 ? ' 재무상태표 자산 = 부채 + 자본 일치.' : ` ⚠ 재무상태표 자산 − (부채+자본) 차이 ${r.bs.diff.toLocaleString('ko-KR')}원.`;
      say(msg + ' 아래 ① 미리보기 생성을 눌러 확인해 주세요.', r.bs.diff === 0 ? 'success' : 'error');
    } catch (e) { say('자금현황 자료로 채우지 못했습니다: ' + e.message, 'error'); }
    if (btn) btn.disabled = false;
  };
  window.__MCL = MCL;

  window.initLedger = function () {
    if (!hrPassword()) { q('#ldGate').style.display = ''; q('#ldMain').style.display = 'none'; return; }
    q('#ldGate').style.display = 'none'; q('#ldMain').style.display = '';
    if (!state.loaded.fund) { state.loaded.fund = true; renderFund(); }
  };
})();
