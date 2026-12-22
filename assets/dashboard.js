/* ───────── dashboard.js ───────── */

const $ = id => document.getElementById(id);

function apiBase() { return window.location.origin; }
function hrPassword() { return sessionStorage.getItem('chwork_hr_pw') || ''; }

function esc(s) {
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function authHeaders(json) {
  const h = { 'X-HR-Password': hrPassword() };
  if (json) h['Content-Type'] = 'application/json';
  return h;
}

function handle401(res) {
  if (res.status === 401) {
    sessionStorage.removeItem('chwork_hr_pw');
    $('loginPanel').style.display = 'block';
    $('dashMain').style.display = 'none';
    $('loginMsg').textContent = '세션이 만료되었습니다. 다시 로그인해주세요.';
    return true;
  }
  return false;
}

/* ── 로그인 ── */
async function dashLogin() {
  const pw = $('pwInput').value;
  $('loginMsg').textContent = '';
  try {
    const res = await fetch(`${apiBase()}/api/hr_login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: pw }),
    });
    const data = await res.json();
    if (data.ok && data.role === 'admin') {
      sessionStorage.setItem('chwork_hr_pw', pw);
      sessionStorage.setItem('chwork_hr_role', data.role);
      showMain();
    } else if (data.ok && data.role === 'family') {
      $('loginMsg').textContent = '이 계정은 개인 일정관리만 이용 가능합니다. 개인 일정관리로 이동합니다.';
      sessionStorage.setItem('chwork_hr_pw', pw);
      sessionStorage.setItem('chwork_hr_role', data.role);
      setTimeout(() => { window.location.href = 'personal.html'; }, 1200);
    } else {
      $('loginMsg').textContent = '비밀번호가 올바르지 않습니다.';
    }
  } catch (e) {
    $('loginMsg').textContent = '서버 연결에 실패했습니다.';
  }
}

function showMain() {
  $('mainSidebar').style.display = '';
  $('loginPanel').style.display = 'none';
  $('dashMain').style.display = 'flex';
  loadHrAlerts();
  loadScheduleAlerts();
  loadContractAlerts();
  loadPersonalAlerts();
  renderYearEndReminder();
  initTodoState();
  loadTodos();
}

window.addEventListener('DOMContentLoaded', () => {
  if (hrPassword() && sessionStorage.getItem('chwork_hr_role') !== 'family') { showMain(); }
  else if (hrPassword()) { window.location.href = 'personal.html'; return; }
  else { $('loginPanel').style.display = 'block'; }
  $('pwInput').addEventListener('keydown', e => { if (e.key === 'Enter') dashLogin(); });
  $('todoInput').addEventListener('keydown', e => { if (e.key === 'Enter') addTodo(); });
});

/* ── 인사/급여관리 알림 (수습 종료, 계약직 만료, 퇴직연금 가입 도래) ── */
async function loadHrAlerts() {
  const wrap = $('hrAlertWrap');
  try {
    const res = await fetch(`${apiBase()}/api/hr_employees?upcoming=1`, { headers: authHeaders() });
    if (handle401(res)) return;
    const data = await res.json();
    const list = data.upcoming || [];
    if (list.length === 0) {
      wrap.innerHTML = `<div class="dash-empty">현재 알릴 인사/급여 항목이 없습니다.</div>`;
      return;
    }
    const overdue = list.filter(x => x.days_left < 0);
    const soon = list.filter(x => x.days_left >= 0);
    let html = '';
    if (overdue.length > 0) {
      html += `<div class="sch-banner danger"><h3>⚠ 기한 지남 (${overdue.length}건)</h3>`;
      html += overdue.slice(0, 5).map(x => `
        <div class="sch-banner-row">
          <a href="hr.html#home"><span class="sch-dday overdue">D+${Math.abs(x.days_left)}</span> ${esc(x.title)}</a>
        </div>
      `).join('');
      html += `</div>`;
    }
    if (soon.length > 0) {
      html += `<div class="sch-banner warn"><h3>🔔 다가오는 항목 (${soon.length}건)</h3>`;
      html += soon.slice(0, 5).map(x => `
        <div class="sch-banner-row">
          <a href="hr.html#home"><span class="sch-dday soon">${x.days_left === 0 ? 'D-DAY' : 'D-' + x.days_left}</span> ${esc(x.title)}</a>
        </div>
      `).join('');
      html += `</div>`;
    }
    wrap.innerHTML = html;
  } catch (e) {
    wrap.innerHTML = `<div class="dash-empty">불러오기 실패</div>`;
  }
}

/* ── 업무 일정관리 알림 ── */
async function loadScheduleAlerts() {
  const wrap = $('scheduleAlertWrap');
  try {
    const res = await fetch(`${apiBase()}/api/schedule?upcoming=1`, { headers: authHeaders() });
    if (handle401(res)) return;
    const data = await res.json();
    const list = data.upcoming || [];
    if (list.length === 0) {
      wrap.innerHTML = `<div class="dash-empty">현재 알릴 일정이 없습니다.</div>`;
      return;
    }
    const overdue = list.filter(x => x.days_left < 0);
    const soon = list.filter(x => x.days_left >= 0);
    let html = '';
    if (overdue.length > 0) {
      html += `<div class="sch-banner danger"><h3>⚠ 기한 지남 (${overdue.length}건)</h3>`;
      html += overdue.slice(0, 5).map(x => `
        <div class="sch-banner-row">
          <a href="schedule.html"><span class="sch-dday overdue">D+${Math.abs(x.days_left)}</span> ${esc(x.title)}</a>
        </div>
      `).join('');
      html += `</div>`;
    }
    if (soon.length > 0) {
      html += `<div class="sch-banner warn"><h3>🔔 다가오는 일정 (${soon.length}건)</h3>`;
      html += soon.slice(0, 5).map(x => `
        <div class="sch-banner-row">
          <a href="schedule.html"><span class="sch-dday soon">${x.days_left === 0 ? 'D-DAY' : 'D-' + x.days_left}</span> ${esc(x.title)}</a>
        </div>
      `).join('');
      html += `</div>`;
    }
    wrap.innerHTML = html;
  } catch (e) {
    wrap.innerHTML = `<div class="dash-empty">불러오기 실패</div>`;
  }
}

/* ── 계약/증빙관리 알림 ── */
async function loadContractAlerts() {
  const wrap = $('contractAlertWrap');
  try {
    const res = await fetch(`${apiBase()}/api/contract_docs?upcoming=1`, { headers: authHeaders() });
    if (handle401(res)) return;
    const data = await res.json();
    const list = data.upcoming || [];
    if (list.length === 0) {
      wrap.innerHTML = `<div class="dash-empty">현재 알릴 서류가 없습니다.</div>`;
      return;
    }
    const overdue = list.filter(x => x.days_left < 0);
    const soon = list.filter(x => x.days_left >= 0);
    let html = '';
    if (overdue.length > 0) {
      html += `<div class="sch-banner danger"><h3>⚠ 계약 만료됨 (${overdue.length}건)</h3>`;
      html += overdue.slice(0, 5).map(x => `
        <div class="sch-banner-row">
          <a href="hr.html#contractdocs"><span class="sch-dday overdue">D+${Math.abs(x.days_left)}</span> ${esc(x.vendor_name || '-')} — ${esc(x.contract_title || x.doc_type || '')}</a>
        </div>
      `).join('');
      html += `</div>`;
    }
    if (soon.length > 0) {
      html += `<div class="sch-banner warn"><h3>🔔 만료 임박 (${soon.length}건)</h3>`;
      html += soon.slice(0, 5).map(x => `
        <div class="sch-banner-row">
          <a href="hr.html#contractdocs"><span class="sch-dday soon">${x.days_left === 0 ? 'D-DAY' : 'D-' + x.days_left}</span> ${esc(x.vendor_name || '-')} — ${esc(x.contract_title || x.doc_type || '')}</a>
        </div>
      `).join('');
      html += `</div>`;
    }
    wrap.innerHTML = html;
  } catch (e) {
    wrap.innerHTML = `<div class="dash-empty">불러오기 실패</div>`;
  }
}

/* ── 개인 일정관리 알림 ── */
async function loadPersonalAlerts() {
  const CATEGORY_EMOJI = { '생일': '🎂', '기념일': '💝', '결제일': '💳', '학교': '🏫', '학원': '🏫', '회사': '🏢', '일정': '📌', '기타': '⭐' };
  const catEmoji = c => CATEGORY_EMOJI[c] || '📌';
  const wrap = $('personalAlertWrap');
  try {
    const res = await fetch(`${apiBase()}/api/personal_schedule?upcoming=1`, { headers: authHeaders() });
    if (handle401(res)) return;
    const data = await res.json();
    const list = data.upcoming || [];
    if (list.length === 0) {
      wrap.innerHTML = `<div class="dash-empty">현재 알릴 개인 일정이 없습니다.</div>`;
      return;
    }
    const overdue = list.filter(x => x.days_left < 0);
    const soon = list.filter(x => x.days_left >= 0);
    let html = '';
    if (overdue.length > 0) {
      html += `<div class="sch-banner personal-danger"><h3>⚠ 지난 일정 (${overdue.length}건)</h3>`;
      html += overdue.slice(0, 5).map(x => `
        <div class="sch-banner-row">
          <a href="personal.html"><span class="sch-dday overdue">D+${Math.abs(x.days_left)}</span> ${catEmoji(x.category)} [${esc(x.member_name)}] ${esc(x.title)}</a>
        </div>
      `).join('');
      html += `</div>`;
    }
    if (soon.length > 0) {
      html += `<div class="sch-banner personal-warn"><h3>🔔 다가오는 일정 (${soon.length}건)</h3>`;
      html += soon.slice(0, 5).map(x => `
        <div class="sch-banner-row">
          <a href="personal.html"><span class="sch-dday personal-soon">${x.days_left === 0 ? 'D-DAY' : 'D-' + x.days_left}</span> ${catEmoji(x.category)} [${esc(x.member_name)}] ${esc(x.title)}</a>
        </div>
      `).join('');
      html += `</div>`;
    }
    wrap.innerHTML = html;
  } catch (e) {
    wrap.innerHTML = `<div class="dash-empty">불러오기 실패</div>`;
  }
}

/* ── 오늘 할 일 메모 ── */
let todoDate; // Date 객체
let todoItemsCache = [];

function localISO(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function initTodoState() {
  todoDate = new Date();
  todoDate.setHours(0, 0, 0, 0);
}

function todoDateLabel() {
  const w = ['일', '월', '화', '수', '목', '금', '토'];
  return `${todoDate.getFullYear()}년 ${todoDate.getMonth() + 1}월 ${todoDate.getDate()}일 (${w[todoDate.getDay()]})`;
}

function todoPrevDay() {
  todoDate.setDate(todoDate.getDate() - 1);
  loadTodos();
}

function todoNextDay() {
  todoDate.setDate(todoDate.getDate() + 1);
  loadTodos();
}

function todoGoToday() {
  initTodoState();
  loadTodos();
}

async function loadTodos() {
  $('todoDateLabel').textContent = todoDateLabel();
  const dateStr = localISO(todoDate);
  $('todoListWork').innerHTML = `<div class="dash-empty">불러오는 중…</div>`;
  $('todoListPersonal').innerHTML = '';
  try {
    const res = await fetch(`${apiBase()}/api/daily_todos?date=${dateStr}`, { headers: authHeaders() });
    if (handle401(res)) return;
    const data = await res.json();
    renderTodos(data.todos || []);
  } catch (e) {
    $('todoListWork').innerHTML = `<div class="dash-empty">불러오기 실패</div>`;
  }
}

function renderTodoGroup(containerId, items) {
  const el = $(containerId);
  if (items.length === 0) {
    el.innerHTML = `<div class="dash-empty">없음</div>`;
    return;
  }
  el.innerHTML = items.map(t => `
    <div class="todo-item ${t.done ? 'done' : ''}">
      <input type="checkbox" ${t.done ? 'checked' : ''} onchange="toggleTodo('${t.id}', this.checked)">
      ${editingTodoId === t.id ? `
        <input id="todoEditInput" class="hr-input" value="${esc(t.content)}" style="flex:1; min-width:0; padding:5px 8px;" onkeydown="if(event.key==='Enter') saveTodoEdit('${t.id}'); if(event.key==='Escape') cancelTodoEdit();">
        <span class="todo-del" style="color:var(--accent); font-weight:600;" onclick="saveTodoEdit('${t.id}')">저장</span>
        <span class="todo-del" onclick="cancelTodoEdit()">취소</span>
      ` : `
        <span class="todo-text">${esc(t.content)}</span>
        <span class="todo-del" onclick="startTodoEdit('${t.id}')">수정</span>
        ${!t.done ? `<span class="todo-del" onclick="carryOverTodo('${t.id}')">다음날로 이월</span>` : ''}
        <span class="todo-del" onclick="deleteTodo('${t.id}')">삭제</span>
      `}
    </div>
  `).join('');
}

function renderTodos(items) {
  todoItemsCache = items;
  const doneCount = items.filter(t => t.done).length;
  $('todoCount').textContent = items.length > 0 ? `총 ${items.length}개 · ${doneCount}개 완료` : '';
  const workItems = items.filter(t => (t.category || 'work') !== 'personal');
  const personalItems = items.filter(t => t.category === 'personal');
  renderTodoGroup('todoListWork', workItems);
  renderTodoGroup('todoListPersonal', personalItems);
}

let currentTodoCategory = 'work';
function setTodoCategory(cat) {
  currentTodoCategory = cat;
  document.querySelectorAll('#todoCatToggle button').forEach(b => b.classList.toggle('active', b.dataset.cat === cat));
}

async function addTodo() {
  const input = $('todoInput');
  const content = input.value.trim();
  if (!content) return;
  try {
    const res = await fetch(`${apiBase()}/api/daily_todos`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify({ todo_date: localISO(todoDate), content, category: currentTodoCategory }),
    });
    if (!res.ok) throw new Error('failed');
    input.value = '';
    loadTodos();
  } catch (e) {
    alert('추가 중 오류가 발생했습니다.');
  }
}

async function toggleTodo(id, done) {
  try {
    const res = await fetch(`${apiBase()}/api/daily_todos?id=${id}`, {
      method: 'PATCH',
      headers: authHeaders(true),
      body: JSON.stringify({ done }),
    });
    if (!res.ok) throw new Error('failed');
    loadTodos();
  } catch (e) {
    alert('처리 중 오류가 발생했습니다.');
  }
}

let editingTodoId = null;

function startTodoEdit(id) {
  const item = (todoItemsCache || []).find(t => t.id === id);
  if (!item) return;
  editingTodoId = id;
  renderTodos(todoItemsCache);
  requestAnimationFrame(() => {
    const input = $('todoEditInput');
    if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
  });
}

function cancelTodoEdit() {
  editingTodoId = null;
  renderTodos(todoItemsCache);
}

async function saveTodoEdit(id) {
  const item = (todoItemsCache || []).find(t => t.id === id);
  const input = $('todoEditInput');
  if (!item || !input) return;
  const trimmed = input.value.trim();
  if (!trimmed) { alert('할 일 문구는 비워둘 수 없습니다.'); return; }
  if (trimmed === item.content) { cancelTodoEdit(); return; }
  try {
    const res = await fetch(`${apiBase()}/api/daily_todos?id=${id}`, {
      method: 'PATCH', headers: authHeaders(true), body: JSON.stringify({ content: trimmed }),
    });
    if (!res.ok) throw new Error('failed');
    editingTodoId = null;
    loadTodos();
  } catch (e) {
    alert('수정 중 오류가 발생했습니다.');
  }
}

async function deleteTodo(id) {
  try {
    const res = await fetch(`${apiBase()}/api/daily_todos?id=${id}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    if (!res.ok) throw new Error('failed');
    loadTodos();
  } catch (e) {
    alert('삭제 중 오류가 발생했습니다.');
  }
}

async function carryOverTodo(id) {
  const item = (todoItemsCache || []).find(t => t.id === id);
  if (!item) return;
  const nextDay = new Date(todoDate);
  nextDay.setDate(nextDay.getDate() + 1);
  const nextDayStr = localISO(nextDay);
  if (!await appConfirm(`이 할 일을 ${nextDayStr}(다음날)로 이월하시겠습니까?\n오늘 목록에서는 사라지고, 다음날 목록에 그대로 추가됩니다.`, '할 일 이월')) return;
  try {
    const createRes = await fetch(`${apiBase()}/api/daily_todos`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify({ todo_date: nextDayStr, content: item.content, category: item.category || 'work' }),
    });
    if (!createRes.ok) throw new Error('create failed');

    const deleteRes = await fetch(`${apiBase()}/api/daily_todos?id=${id}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    if (!deleteRes.ok) throw new Error('delete failed');

    loadTodos();
  } catch (e) {
    alert('이월 처리 중 오류가 발생했습니다.');
  }
}

/* ── 연말/연초 체크리스트 알림 (공휴일 달력·최저임금 업데이트) ── */
function renderYearEndReminder() {
  const wrap = $('yearEndReminderWrap');
  const today = new Date();
  const month = today.getMonth() + 1; // 1~12
  const day = today.getDate();
  const year = today.getFullYear();

  // 12/22 ~ 12/31, 또는 1/1 ~ 1/15 사이에 노출 (해가 바뀌기 10일 전부터 ~ 새해 보름까지)
  const inWindow = (month === 12 && day >= 22) || (month === 1 && day <= 15);
  if (!inWindow) { wrap.innerHTML = ''; return; }

  const targetYear = month === 12 ? year + 1 : year;
  const isBefore = month === 12;
  wrap.innerHTML = `
    <div class="sch-banner warn">
      <h3>🔔 ${isBefore ? '연말' : '연초'} 체크리스트 — ${targetYear}년 준비</h3>
      <div class="sch-banner-row"><span>① 업무 일정관리·개인 일정관리 달력에 ${targetYear}년 공휴일이 반영되어 있는지 확인해주세요</span></div>
      <div class="sch-banner-row" id="minWageRow"><span>② ${targetYear}년 최저임금을 확인하는 중…</span></div>
    </div>
  `;
  loadMinWageRow(targetYear);
}

const MW_MONTH_HOURS = 209;   // 주 40시간 기준 월 환산 시간(주휴 포함)
function mwFmt(n) { return Number(n).toLocaleString('ko-KR'); }

async function loadMinWageRow(targetYear) {
  const row = $('minWageRow');
  if (!row) return;
  try {
    const res = await fetch(`${apiBase()}/api/hr_payroll?min_wage=1`, { headers: authHeaders() });
    if (handle401(res)) return;
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || data.detail || `상태코드 ${res.status}`);
    const cur = (data.min_wage || []).find(r => Number(r.year) === targetYear);
    const prev = (data.min_wage || []).find(r => Number(r.year) === targetYear - 1);
    if (cur) {
      row.innerHTML = `<span>② ✅ ${targetYear}년 최저임금 <b>${mwFmt(cur.hourly_wage)}원</b> (월 환산 ${mwFmt(cur.hourly_wage * MW_MONTH_HOURS)}원) 등록됨</span>
        <button class="secondary" style="font-size:11px; padding:3px 8px;" onclick="openMinWageForm(${targetYear}, ${cur.hourly_wage}, ${prev ? prev.hourly_wage : 'null'})">수정</button>`;
    } else {
      row.innerHTML = `<span>② ${targetYear}년 최저임금이 <b>아직 등록되지 않았습니다</b>${prev ? ` (${targetYear - 1}년 ${mwFmt(prev.hourly_wage)}원)` : ''}</span>
        <button class="primary" style="font-size:11px; padding:3px 8px;" onclick="openMinWageForm(${targetYear}, null, ${prev ? prev.hourly_wage : 'null'})">최저임금 등록</button>`;
    }
  } catch (e) {
    row.innerHTML = `<span>② ${targetYear}년 최저임금이 급여기준표/요율에 반영되어 있는지 확인해주세요 <span style="color:var(--text-muted)">(조회 실패: ${esc(e.message || '')})</span></span>`;
  }
}

function openMinWageForm(year, curWage, prevWage) {
  const row = $('minWageRow');
  row.style.flexWrap = 'wrap';
  row.innerHTML = `
    <span>② ${year}년 최저임금(시간급)</span>
    <span style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap;">
      <input id="mwInput" type="number" min="5000" max="50000" step="10" value="${curWage || ''}" placeholder="예: 10700" style="width:110px; padding:4px 6px; text-align:right;" oninput="mwPreview(${prevWage})"> 원
      <span id="mwPreview" style="font-size:12px; color:var(--text-muted);"></span>
      <button class="primary" style="font-size:11px; padding:3px 8px;" onclick="saveMinWage(${year}, ${curWage || 'null'})">저장</button>
      <button class="secondary" style="font-size:11px; padding:3px 8px;" onclick="loadMinWageRow(${year})">취소</button>
    </span>`;
  mwPreview(prevWage);
  $('mwInput').focus();
}

function mwPreview(prevWage) {
  const v = Number($('mwInput').value);
  const el = $('mwPreview');
  if (!v) { el.textContent = ''; return; }
  let t = `월 환산 ${mwFmt(v * MW_MONTH_HOURS)}원 (주 40시간·${MW_MONTH_HOURS}시간)`;
  if (prevWage) t += ` · 전년 대비 ${v >= prevWage ? '+' : ''}${mwFmt(v - prevWage)}원 (${((v / prevWage - 1) * 100).toFixed(1)}%)`;
  el.textContent = t;
}

async function saveMinWage(year, curWage) {
  const v = Math.round(Number($('mwInput').value));
  if (!v) { alert('시간급을 입력해주세요.'); return; }
  if (v < 5000 || v > 50000) { alert('시간급이 범위(5,000~50,000원)를 벗어났습니다. 입력값을 확인해주세요.'); return; }
  const msg = curWage
    ? `${year}년 최저임금을 ${mwFmt(curWage)}원 → ${mwFmt(v)}원으로 수정합니다.\n계속하시겠습니까?`
    : `${year}년 최저임금을 시간급 ${mwFmt(v)}원(월 환산 ${mwFmt(v * MW_MONTH_HOURS)}원)으로 등록합니다.\n등록하면 ${year}년 급여부터 최저임금 미달 직원은 자동 상향 보정 대상이 됩니다.\n계속하시겠습니까?`;
  if (!confirm(msg)) return;
  try {
    const res = await fetch(`${apiBase()}/api/hr_payroll`, {
      method: 'POST', headers: authHeaders(true),
      body: JSON.stringify({ type: 'min_wage_save', year, hourly_wage: v }),
    });
    if (handle401(res)) return;
    const data = await res.json();
    if (!res.ok) { alert('저장 실패: ' + (data.error || data.detail || `상태코드 ${res.status}`)); return; }
    loadMinWageRow(year);
  } catch (e) {
    alert('저장 중 오류가 발생했습니다: ' + (e.message || ''));
  }
}
