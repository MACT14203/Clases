/* ============================================================
   MUSAICO · APP.JS
   Gestión de clases, pagos y reportes
   ============================================================ */

'use strict';

/* ============ UTILS ============ */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const uid = () => 'id_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const fmt = (n) => '$' + (Number(n) || 0).toFixed(2);
const fmtDate = (iso) => {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('es-PR', { day: '2-digit', month: 'short', year: 'numeric' });
};
const fmtDateShort = (iso) => {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d}/${m}`;
};
const monthLabel = (yyyymm) => {
  if (!yyyymm) return '—';
  const [y, m] = yyyymm.split('-').map(Number);
  const dt = new Date(y, m - 1, 1);
  return dt.toLocaleDateString('es-PR', { month: 'long', year: 'numeric' });
};
const toISODate = (d) => {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};
const todayISO = () => toISODate(new Date());
const currentYYYYMM = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const addMonths = (yyyymm, delta) => {
  const [y, m] = yyyymm.split('-').map(Number);
  const dt = new Date(y, m - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
};

const DAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

function toast(msg, type = '') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast show ' + type;
  clearTimeout(toast._tid);
  toast._tid = setTimeout(() => t.classList.remove('show'), 2400);
}

/* ============ STATE / STORAGE ============ */

const STORAGE_KEY = 'musaico_data_v2';

const DEFAULT_STATE = {
  settings: {
    defaultMonthlyFee: 150,
    defaultPerClassValue: 35,
    matriculaFee: 35,
    adminEmail: '',
    ccEmail: '',
    ownerName: 'Musaico',
    contributionSuggestedPercent: 20,
    cancelDeadlineHours: 24,
    appPassword: '',
  },
  teachers: [],
  students: [],
  classes: [],
  payments: [],
  holidays: [],
  history: [],
  receipts: [],
  closedMonths: [],
  generatedMonths: [], // tracks which "studentId|yyyymm" combos have been auto-generated
  currentMonth: currentYYYYMM(),
  receiptCounter: 0,
};

let State = loadState();

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return JSON.parse(JSON.stringify(DEFAULT_STATE));
    const parsed = JSON.parse(raw);
    // merge defaults so new fields exist
    return {
      ...JSON.parse(JSON.stringify(DEFAULT_STATE)),
      ...parsed,
      settings: { ...DEFAULT_STATE.settings, ...(parsed.settings || {}) },
    };
  } catch (e) {
    console.error('loadState error', e);
    return JSON.parse(JSON.stringify(DEFAULT_STATE));
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(State));
}

function logHistory(action, details) {
  State.history.unshift({
    ts: new Date().toISOString(),
    action,
    details,
  });
  if (State.history.length > 500) State.history.length = 500;
  saveState();
}

/* ============ LOOKUP HELPERS ============ */

const getStudent = (id) => State.students.find(s => s.id === id);
const getTeacher = (id) => State.teachers.find(t => t.id === id);
const monthOfDate = (iso) => iso ? iso.slice(0, 7) : '';

function getClassesForStudentMonth(studentId, yyyymm) {
  return State.classes
    .filter(c => c.studentId === studentId && monthOfDate(c.date) === yyyymm)
    .sort((a, b) => a.date.localeCompare(b.date));
}

function isHoliday(iso) {
  return State.holidays.some(h => h.date === iso);
}

function getPayment(studentId, yyyymm) {
  return State.payments.find(p => p.studentId === studentId && p.month === yyyymm);
}

/* ============ CLASS GENERATION ============ */

function ensureClassesForMonth(studentId, yyyymm) {
  const key = `${studentId}|${yyyymm}`;
  if (State.generatedMonths.includes(key)) return;

  const student = getStudent(studentId);
  if (!student || student.status !== 'active') {
    State.generatedMonths.push(key);
    return;
  }

  const [y, m] = yyyymm.split('-').map(Number);
  const targetDow = Number(student.classDay);
  const daysInMonth = new Date(y, m, 0).getDate();

  for (let day = 1; day <= daysInMonth; day++) {
    const dt = new Date(y, m - 1, day);
    if (dt.getDay() !== targetDow) continue;
    const iso = toISODate(dt);
    // don't duplicate if already present
    const exists = State.classes.some(c => c.studentId === studentId && c.date === iso);
    if (exists) continue;
    State.classes.push({
      id: uid(),
      studentId,
      teacherId: student.teacherId,
      date: iso,
      time: student.classTime || '',
      status: isHoliday(iso) ? 'holiday' : 'pending',
      note: '',
      privateNote: '',
      repositionScheduledDate: null,
      repositionDate: null,
      repositionTeacherId: null,
      originalDateRef: null,
    });
  }
  State.generatedMonths.push(key);
  saveState();
}

function regenerateAllForMonth(yyyymm) {
  State.students.forEach(s => {
    if (s.status === 'active') ensureClassesForMonth(s.id, yyyymm);
  });
  // apply holiday flag to existing pending classes
  State.classes.forEach(c => {
    if (monthOfDate(c.date) === yyyymm && c.status === 'pending' && isHoliday(c.date)) {
      c.status = 'holiday';
    }
  });
  saveState();
  refreshAll();
}

/* ============ FINANCIAL CALC ============ */

// Returns metrics for a single student in a given month
function calcStudentMonth(studentId, yyyymm) {
  const student = getStudent(studentId);
  if (!student) return null;
  const cls = getClassesForStudentMonth(studentId, yyyymm);
  const billable = cls.filter(c => c.status !== 'holiday');
  const scheduled = billable.length;
  const monthlyFee = Number(student.monthlyFee) || State.settings.defaultMonthlyFee;
  const perClassValue = scheduled > 0 ? monthlyFee / scheduled : 0;

  // Classes that DEDUCT from the bill (cancelled and not yet repositioned)
  const DEDUCT_STATES = new Set([
    'cancelled_teacher',
    'cancelled_student_notice',
    'cancelled_agreement',
    'reposition_pending',
  ]);
  // Classes that COUNT as taken (no deduction)
  // 'cancelled_student_nonotice' counts as taken, no deduction
  // 'reposition_completed' counts as taken, no deduction
  // 'completed' counts as taken, no deduction

  let deductClasses = 0;
  let completedCount = 0;
  let repPendingCount = 0;
  let repCompletedCount = 0;
  let teacherCancelCount = 0;
  let studentCancelNoticeCount = 0;
  let studentCancelNoNoticeCount = 0;

  for (const c of billable) {
    if (DEDUCT_STATES.has(c.status)) deductClasses++;
    if (c.status === 'completed') completedCount++;
    if (c.status === 'reposition_pending') repPendingCount++;
    if (c.status === 'reposition_completed') repCompletedCount++;
    if (c.status === 'cancelled_teacher') teacherCancelCount++;
    if (c.status === 'cancelled_student_notice') studentCancelNoticeCount++;
    if (c.status === 'cancelled_student_nonotice') studentCancelNoNoticeCount++;
  }

  const discount = +(deductClasses * perClassValue).toFixed(2);
  const expected = +(monthlyFee - discount).toFixed(2);

  const payment = getPayment(studentId, yyyymm);
  const paidAmount = payment ? Number(payment.amount) : 0;
  const balance = +(expected - paidAmount).toFixed(2);
  let payStatus = 'pending';
  if (payment) {
    if (payment.status === 'paid' || paidAmount >= expected) payStatus = 'paid';
    else if (paidAmount > 0) payStatus = 'partial';
    else payStatus = 'pending';
  } else if (expected <= 0) {
    payStatus = 'credit';
  }

  return {
    student, scheduled, perClassValue, monthlyFee,
    deductClasses, discount, expected,
    paidAmount, balance, payStatus, payment,
    completedCount, repPendingCount, repCompletedCount,
    teacherCancelCount, studentCancelNoticeCount, studentCancelNoNoticeCount,
    classes: cls,
  };
}

function calcMonthSummary(yyyymm) {
  const activeStudents = State.students.filter(s => s.status === 'active');
  let totalExpected = 0, totalPaid = 0, totalDiscount = 0;
  let totalClassesGiven = 0, totalReposPending = 0;
  let paidCount = 0, pendingCount = 0, partialCount = 0;
  const perStudent = [];

  activeStudents.forEach(s => {
    const m = calcStudentMonth(s.id, yyyymm);
    if (!m) return;
    perStudent.push(m);
    totalExpected += m.expected;
    totalPaid += m.paidAmount;
    totalDiscount += m.discount;
    totalClassesGiven += m.completedCount + m.repCompletedCount;
    totalReposPending += m.repPendingCount;
    if (m.payStatus === 'paid') paidCount++;
    else if (m.payStatus === 'partial') partialCount++;
    else pendingCount++;
  });

  // Teacher cuts
  const teacherSummaries = State.teachers.map(t => {
    let gross = 0;
    perStudent.forEach(m => {
      // Income generated by classes ACTUALLY TAKEN with this teacher
      const teacherClasses = m.classes.filter(c => {
        const teacherInvolved = c.status === 'reposition_completed'
          ? (c.repositionTeacherId || c.teacherId)
          : c.teacherId;
        if (teacherInvolved !== t.id) return false;
        return c.status === 'completed' || c.status === 'reposition_completed' || c.status === 'cancelled_student_nonotice';
      });
      gross += teacherClasses.length * m.perClassValue;
    });
    gross = +gross.toFixed(2);
    const cutPct = Number(t.cutPercentage) || 0;
    const cutAmount = +(gross * cutPct / 100).toFixed(2);
    const net = +(gross - cutAmount).toFixed(2);
    return { teacher: t, gross, cutPct, cutAmount, net };
  });

  const totalPending = +(totalExpected - totalPaid).toFixed(2);
  const totalNet = teacherSummaries.reduce((sum, ts) => sum + ts.net, 0);
  const totalCut = teacherSummaries.reduce((sum, ts) => sum + ts.cutAmount, 0);

  return {
    activeStudents: activeStudents.length,
    totalExpected: +totalExpected.toFixed(2),
    totalPaid: +totalPaid.toFixed(2),
    totalPending,
    totalDiscount: +totalDiscount.toFixed(2),
    totalClassesGiven,
    totalReposPending,
    paidCount, pendingCount, partialCount,
    perStudent,
    teacherSummaries,
    totalNet: +totalNet.toFixed(2),
    totalCut: +totalCut.toFixed(2),
  };
}

/* ============ NAVIGATION ============ */

function setActiveView(name) {
  $$('.view').forEach(v => v.classList.toggle('active', v.dataset.view === name));
  $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.target === name));
  refreshView(name);
}

function refreshAll() {
  refreshTopbar();
  const active = $$('.view').find(v => v.classList.contains('active'))?.dataset.view;
  if (active) refreshView(active);
}

function refreshView(name) {
  switch (name) {
    case 'dashboard': renderDashboard(); break;
    case 'students': renderStudents(); break;
    case 'payments': renderPayments(); break;
    case 'teachers': renderTeachers(); break;
    case 'reports': renderReports(); break;
    case 'history': renderHistory(); break;
  }
}

function refreshTopbar() {
  $('#topbar-month-label').textContent = monthLabel(State.currentMonth);
}

/* ============ DASHBOARD ============ */

function renderDashboard() {
  // ensure classes generated for current month
  regenerateAllForMonth(State.currentMonth);
  const s = calcMonthSummary(State.currentMonth);
  $('#dash-month-name').textContent = monthLabel(State.currentMonth);
  const totalStudents = s.activeStudents;
  const percent = totalStudents ? Math.round((s.paidCount / totalStudents) * 100) : 0;
  $('#dash-pay-percent').textContent = percent + '%';
  $('#dash-pay-fill').style.width = percent + '%';
  $('#dash-pay-counts').textContent = `${s.paidCount} de ${totalStudents} pagados${s.partialCount ? ' · ' + s.partialCount + ' parciales' : ''}`;
  $('#dash-pay-pending').textContent = fmt(s.totalPending) + ' pendiente';

  $('#kpi-students').textContent = s.activeStudents;
  $('#kpi-classes-done').textContent = s.totalClassesGiven;
  $('#kpi-reps-pending').textContent = s.totalReposPending;
  $('#kpi-collected').textContent = fmt(s.totalPaid);
  $('#kpi-pending').textContent = fmt(s.totalPending);
  $('#kpi-net').textContent = fmt(s.totalNet);

  // alerts
  const ul = $('#dash-alerts-list');
  ul.innerHTML = '';
  const pending = s.perStudent.filter(m => m.payStatus === 'pending' || m.payStatus === 'partial');
  if (!pending.length) {
    ul.innerHTML = '<li class="alerts-empty">Todos los pagos al día ✓</li>';
  } else {
    pending.forEach(m => {
      const li = document.createElement('li');
      const status = m.payStatus === 'partial' ? 'parcial' : 'pendiente';
      li.innerHTML = `
        <div>
          <strong>${m.student.name}</strong>
          <div class="muted small">${fmt(m.balance)} ${status}</div>
        </div>
        <span class="alert-action" data-action="remind" data-student="${m.student.id}">Recordar →</span>
      `;
      ul.appendChild(li);
    });
  }
}

/* ============ STUDENTS VIEW ============ */

function renderStudents() {
  regenerateAllForMonth(State.currentMonth);
  // populate teacher filter
  const filter = $('#filter-teacher');
  const currentVal = filter.value;
  filter.innerHTML = '<option value="">Todos los maestros</option>' +
    State.teachers.map(t => `<option value="${t.id}">${t.name}</option>`).join('');
  filter.value = currentVal;

  const list = $('#students-list');
  let students = State.students.slice().sort((a, b) => {
    const aDay = Number(a.classDay), bDay = Number(b.classDay);
    if (aDay !== bDay) return aDay - bDay;
    return (a.classTime || '').localeCompare(b.classTime || '');
  });
  if (filter.value) students = students.filter(s => s.teacherId === filter.value);

  if (!students.length) {
    list.innerHTML = '<div class="empty">Aún no hay estudiantes. Toca <strong>+ Estudiante</strong> para comenzar.</div>';
    return;
  }

  list.innerHTML = '';
  students.forEach(s => {
    const m = calcStudentMonth(s.id, State.currentMonth);
    const teacher = getTeacher(s.teacherId);
    const card = document.createElement('article');
    card.className = 'student-card';
    const classCells = m.classes.map(c => classCellHTML(c)).join('');
    card.innerHTML = `
      <header class="student-head">
        <div>
          <div class="student-name">${escapeHTML(s.name)}</div>
          <div class="student-meta">
            <span class="badge">${DAY_NAMES[s.classDay]} ${s.classTime || ''}</span>
            <span>${escapeHTML(s.instrument || '')}</span>
            ${teacher ? `<span style="display:inline-flex;align-items:center;gap:4px"><span class="dot" style="background:${teacher.color}"></span>${escapeHTML(teacher.name)}</span>` : ''}
            ${s.tag && s.tag !== 'regular' ? `<span class="badge">${escapeHTML(s.tag)}</span>` : ''}
            ${s.status !== 'active' ? `<span class="badge" style="color:var(--c-warning)">${s.status}</span>` : ''}
          </div>
        </div>
        <span class="student-edit" data-action="edit-student" data-id="${s.id}">editar</span>
      </header>
      <div class="classes-row">${classCells || '<span class="muted small">Sin clases generadas este mes</span>'}</div>
      <div class="student-bottom">
        <div>
          <strong>${m.scheduled}</strong> clases · valor x clase <strong>${fmt(m.perClassValue)}</strong>
          ${m.discount > 0 ? `<span class="muted small"> · descuento ${fmt(m.discount)}</span>` : ''}
        </div>
        <div style="display:flex;gap:8px;align-items:center">
          <span class="pay-pill ${m.payStatus}">${payStatusLabel(m.payStatus)} · ${fmt(m.paidAmount)}/${fmt(m.expected)}</span>
          <button class="btn-secondary" data-action="open-payment" data-student="${s.id}">${m.payment ? 'Editar pago' : 'Marcar pago'}</button>
        </div>
      </div>
    `;
    list.appendChild(card);
  });
}

function classCellHTML(c) {
  const colors = {
    pending: '#facc15',
    completed: '#22c55e',
    cancelled_teacher: '#dc2626',
    cancelled_student_notice: '#f97316',
    cancelled_student_nonotice: '#7c2d12',
    cancelled_agreement: '#64748b',
    reposition_pending: '#a855f7',
    reposition_completed: '#3b82f6',
    holiday: '#475569',
  };
  const [y, mm, dd] = c.date.split('-');
  return `<div class="class-cell" data-action="open-class" data-id="${c.id}">
    <div class="day">${Number(dd)}</div>
    <span class="dot" style="background:${colors[c.status] || '#64748b'}"></span>
  </div>`;
}

function payStatusLabel(s) {
  return { paid: 'Pagado', partial: 'Parcial', pending: 'Pendiente', credit: 'Crédito' }[s] || s;
}

/* ============ PAYMENTS VIEW ============ */

function renderPayments() {
  const filter = $('#filter-pay-status').value;
  regenerateAllForMonth(State.currentMonth);
  const all = State.students.filter(s => s.status === 'active').map(s => calcStudentMonth(s.id, State.currentMonth));
  const filtered = filter === 'all' ? all : all.filter(m => m.payStatus === filter);

  const list = $('#payments-list');
  if (!filtered.length) {
    list.innerHTML = '<div class="empty">Sin registros con este filtro.</div>';
    return;
  }
  // Sort: pending first, then partial, then paid
  const order = { pending: 0, partial: 1, paid: 2, credit: 3 };
  filtered.sort((a, b) => order[a.payStatus] - order[b.payStatus] || a.student.name.localeCompare(b.student.name));

  list.innerHTML = '';
  filtered.forEach(m => {
    const card = document.createElement('div');
    card.className = 'payment-card';
    card.innerHTML = `
      <div class="payment-info">
        <div class="name">${escapeHTML(m.student.name)}</div>
        <div class="sub">
          ${m.scheduled} clases · ${fmt(m.perClassValue)} x clase
          ${m.discount > 0 ? `· desc. ${fmt(m.discount)}` : ''}
          ${m.payment ? `<br>Pagó ${fmt(m.paidAmount)} · ${escapeHTML(m.payment.method)} · ${fmtDate(m.payment.paidDate)}` : ''}
        </div>
      </div>
      <div class="payment-amount">${fmt(m.expected)}</div>
      <span class="pay-pill ${m.payStatus}">${payStatusLabel(m.payStatus)}</span>
      <button class="btn-secondary" data-action="open-payment" data-student="${m.student.id}">${m.payment ? 'Editar' : 'Marcar'}</button>
    `;
    list.appendChild(card);
  });
}

/* ============ TEACHERS VIEW ============ */

function renderTeachers() {
  const list = $('#teachers-list');
  if (!State.teachers.length) {
    list.innerHTML = '<div class="empty">Sin maestros registrados. Toca <strong>+ Maestro</strong>.</div>';
  } else {
    list.innerHTML = '';
    State.teachers.forEach(t => {
      const div = document.createElement('div');
      div.className = 'teacher-card';
      div.innerHTML = `
        <div class="teacher-info">
          <span class="swatch" style="background:${t.color}"></span>
          <div>
            <div class="name">${escapeHTML(t.name)}</div>
            <div class="sub">${escapeHTML(t.cutPurpose || '')} · ${t.cutPercentage || 0}%</div>
          </div>
        </div>
        <button class="btn-secondary" data-action="edit-teacher" data-id="${t.id}">Editar</button>
      `;
      list.appendChild(div);
    });
  }

  // earnings summary
  const s = calcMonthSummary(State.currentMonth);
  const body = $('#teacher-earnings-body');
  if (!s.teacherSummaries.length) {
    body.innerHTML = '<p class="muted">Aún no hay maestros.</p>';
    return;
  }
  const rows = s.teacherSummaries.map(ts => `
    <tr>
      <td>${escapeHTML(ts.teacher.name)}</td>
      <td class="num">${fmt(ts.gross)}</td>
      <td class="num">${ts.cutPct}%</td>
      <td class="num">-${fmt(ts.cutAmount)}</td>
      <td class="num"><strong>${fmt(ts.net)}</strong></td>
    </tr>
  `).join('');
  body.innerHTML = `
    <table>
      <thead><tr>
        <th>Maestro</th><th class="num">Generado</th><th class="num">%</th>
        <th class="num">${escapeHTML(s.teacherSummaries[0]?.teacher.cutPurpose || 'Aporte')}</th>
        <th class="num">Neto</th>
      </tr></thead>
      <tbody>
        ${rows}
        <tr class="total">
          <td>Totales</td>
          <td class="num">${fmt(s.teacherSummaries.reduce((a, x) => a + x.gross, 0))}</td>
          <td></td>
          <td class="num">-${fmt(s.totalCut)}</td>
          <td class="num">${fmt(s.totalNet)}</td>
        </tr>
      </tbody>
    </table>
  `;
}

/* ============ REPORTS VIEW ============ */

function renderReports() {
  // populate annual year dropdown
  const sel = $('#annual-year-select');
  const currentYear = new Date().getFullYear();
  const years = new Set([currentYear]);
  State.payments.forEach(p => years.add(Number(p.month.slice(0, 4))));
  State.classes.forEach(c => years.add(Number(c.date.slice(0, 4))));
  const sortedYears = Array.from(years).sort((a, b) => b - a);
  const currentVal = sel.value || currentYear;
  sel.innerHTML = sortedYears.map(y => `<option value="${y}">${y}</option>`).join('');
  sel.value = currentVal;

  renderAnnualPreview();

  // receipts
  const rl = $('#receipts-list');
  if (!State.receipts.length) {
    rl.innerHTML = '<p class="muted small">Sin recibos generados aún.</p>';
  } else {
    rl.innerHTML = State.receipts.slice(0, 10).map(r => `
      <div class="receipt-row">
        <div>${r.number} · ${escapeHTML(r.studentName)} · ${monthLabel(r.month)}</div>
        <div>${fmt(r.amount)}</div>
      </div>
    `).join('');
  }
}

function renderAnnualPreview() {
  const year = $('#annual-year-select').value;
  if (!year) return;
  const preview = $('#annual-preview');
  let totalPaid = 0, totalClasses = 0;
  const byMonth = [];
  for (let m = 1; m <= 12; m++) {
    const yyyymm = `${year}-${String(m).padStart(2, '0')}`;
    const s = calcMonthSummary(yyyymm);
    byMonth.push({ yyyymm, ...s });
    totalPaid += s.totalPaid;
    totalClasses += s.totalClassesGiven;
  }
  const settings = State.settings;
  const suggested = +(totalPaid * (settings.contributionSuggestedPercent / 100)).toFixed(2);
  preview.innerHTML = `
    <h4 style="margin-top:0">Resumen ${year}</h4>
    <table>
      <thead><tr><th>Mes</th><th class="num">Cobrado</th><th class="num">Clases dadas</th><th class="num">Pendiente</th></tr></thead>
      <tbody>
        ${byMonth.map(m => `
          <tr>
            <td>${monthLabel(m.yyyymm)}</td>
            <td class="num">${fmt(m.totalPaid)}</td>
            <td class="num">${m.totalClassesGiven}</td>
            <td class="num">${fmt(m.totalPending)}</td>
          </tr>
        `).join('')}
        <tr class="total" style="font-weight:700;border-top:2px solid var(--c-border)">
          <td>Total ${year}</td>
          <td class="num">${fmt(totalPaid)}</td>
          <td class="num">${totalClasses}</td>
          <td class="num">—</td>
        </tr>
      </tbody>
    </table>
    <div class="muted small" style="margin-top:10px">
      Cantidad sugerida a separar (${settings.contributionSuggestedPercent}%): <strong style="color:var(--c-accent)">${fmt(suggested)}</strong>
      <br>Este cálculo es una referencia administrativa. No sustituye la orientación de un contador.
    </div>
  `;
}

/* ============ HISTORY VIEW ============ */

function renderHistory() {
  const list = $('#history-list');
  if (!State.history.length) {
    list.innerHTML = '<div class="empty">Sin movimientos registrados.</div>';
    return;
  }
  list.innerHTML = State.history.map(h => `
    <div class="history-item">
      <div class="ts">${new Date(h.ts).toLocaleString('es-PR')}</div>
      <div>${escapeHTML(h.action)} · ${escapeHTML(h.details)}</div>
    </div>
  `).join('');
}

/* ============ MODALS ============ */

function openModal(id) {
  $('#' + id).classList.add('show');
}
function closeModal(el) {
  el.classList.remove('show');
}

/* ----- Student modal ----- */

function openStudentModal(id) {
  const modal = $('#modal-student');
  const form = $('#form-student');
  form.reset();
  // populate teachers
  const teacherSelect = form.elements.teacherId;
  teacherSelect.innerHTML = State.teachers.length
    ? State.teachers.map(t => `<option value="${t.id}">${t.name}</option>`).join('')
    : '<option value="">Añade un maestro primero</option>';

  $('#btn-delete-student').style.display = id ? '' : 'none';

  if (id) {
    const s = getStudent(id);
    $('#modal-student-title').textContent = 'Editar estudiante';
    Object.keys(s).forEach(k => {
      if (form.elements[k]) form.elements[k].value = s[k] ?? '';
    });
    form.elements.id.value = id;
  } else {
    $('#modal-student-title').textContent = 'Añadir estudiante';
    form.elements.monthlyFee.value = State.settings.defaultMonthlyFee;
    form.elements.startDate.value = todayISO();
  }
  openModal('modal-student');
}

$('#form-student').addEventListener('submit', e => {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries(new FormData(form));
  data.classDay = Number(data.classDay);
  data.age = data.age ? Number(data.age) : null;
  data.monthlyFee = Number(data.monthlyFee) || State.settings.defaultMonthlyFee;
  data.frequency = Number(data.frequency) || 1;

  if (data.id) {
    const idx = State.students.findIndex(s => s.id === data.id);
    State.students[idx] = { ...State.students[idx], ...data };
    logHistory('Editó estudiante', data.name);
  } else {
    delete data.id;
    data.id = uid();
    State.students.push(data);
    logHistory('Añadió estudiante', data.name);
  }
  saveState();
  closeModal($('#modal-student'));
  refreshAll();
  toast('Estudiante guardado', 'success');
});

$('#btn-delete-student').addEventListener('click', () => {
  const id = $('#form-student').elements.id.value;
  if (!id) return;
  const s = getStudent(id);
  confirmAction({
    title: 'Eliminar estudiante',
    message: `¿Eliminar a ${s.name} y todos sus registros de clases y pagos? Esta acción no se puede deshacer.`,
    requirePassword: true,
    onConfirm: () => {
      State.students = State.students.filter(x => x.id !== id);
      State.classes = State.classes.filter(c => c.studentId !== id);
      State.payments = State.payments.filter(p => p.studentId !== id);
      State.generatedMonths = State.generatedMonths.filter(k => !k.startsWith(id + '|'));
      logHistory('Eliminó estudiante', s.name);
      saveState();
      closeModal($('#modal-student'));
      refreshAll();
      toast('Estudiante eliminado');
    }
  });
});

/* ----- Teacher modal ----- */

function openTeacherModal(id) {
  const form = $('#form-teacher');
  form.reset();
  $('#btn-delete-teacher').style.display = id ? '' : 'none';
  if (id) {
    const t = getTeacher(id);
    $('#modal-teacher-title').textContent = 'Editar maestro';
    Object.keys(t).forEach(k => { if (form.elements[k]) form.elements[k].value = t[k] ?? ''; });
    form.elements.id.value = id;
  } else {
    $('#modal-teacher-title').textContent = 'Añadir maestro';
    form.elements.color.value = '#0ea5e9';
    form.elements.cutPercentage.value = 30;
    form.elements.cutPurpose.value = 'Pago de local';
  }
  openModal('modal-teacher');
}

$('#form-teacher').addEventListener('submit', e => {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries(new FormData(form));
  data.cutPercentage = Number(data.cutPercentage) || 0;
  if (data.id) {
    const idx = State.teachers.findIndex(t => t.id === data.id);
    State.teachers[idx] = { ...State.teachers[idx], ...data };
    logHistory('Editó maestro', data.name);
  } else {
    delete data.id;
    data.id = uid();
    State.teachers.push(data);
    logHistory('Añadió maestro', data.name);
  }
  saveState();
  closeModal($('#modal-teacher'));
  refreshAll();
  toast('Maestro guardado', 'success');
});

$('#btn-delete-teacher').addEventListener('click', () => {
  const id = $('#form-teacher').elements.id.value;
  if (!id) return;
  const t = getTeacher(id);
  confirmAction({
    title: 'Eliminar maestro',
    message: `¿Eliminar a ${t.name}? Los estudiantes asignados quedarán sin maestro.`,
    requirePassword: true,
    onConfirm: () => {
      State.teachers = State.teachers.filter(x => x.id !== id);
      logHistory('Eliminó maestro', t.name);
      saveState();
      closeModal($('#modal-teacher'));
      refreshAll();
      toast('Maestro eliminado');
    }
  });
});

/* ----- Class modal ----- */

function openClassModal(id) {
  const c = State.classes.find(x => x.id === id);
  if (!c) return;
  const s = getStudent(c.studentId);
  const t = getTeacher(c.teacherId);
  const form = $('#form-class');
  form.reset();
  form.elements.id.value = c.id;
  form.elements.status.value = c.status;
  form.elements.note.value = c.note || '';
  form.elements.privateNote.value = c.privateNote || '';
  form.elements.repositionScheduledDate.value = c.repositionScheduledDate || '';
  form.elements.repositionDate.value = c.repositionDate || '';
  form.elements.originalDateRef.value = c.originalDateRef || '';

  // populate teacher selects
  const teacherOptions = State.teachers.map(tt => `<option value="${tt.id}">${escapeHTML(tt.name)}</option>`).join('');
  form.elements.repositionTeacherId.innerHTML = '<option value="">—</option>' + teacherOptions;
  form.elements.repositionTeacherIdDone.innerHTML = '<option value="">—</option>' + teacherOptions;
  form.elements.repositionTeacherId.value = c.repositionTeacherId || '';
  form.elements.repositionTeacherIdDone.value = c.repositionTeacherId || '';

  // summary
  $('#class-summary').innerHTML = `
    <div class="row"><span>Estudiante</span><strong>${escapeHTML(s?.name || '—')}</strong></div>
    <div class="row"><span>Fecha original</span><strong>${fmtDate(c.date)} (${DAY_NAMES[new Date(c.date+'T12:00').getDay()]})</strong></div>
    <div class="row"><span>Maestro asignado</span><strong>${escapeHTML(t?.name || '—')}</strong></div>
  `;

  updateClassConditionals();
  openModal('modal-class');
}

function updateClassConditionals() {
  const status = $('#form-class').elements.status.value;
  $$('#form-class .conditional').forEach(el => {
    el.classList.toggle('show', el.dataset.showWhen === status);
  });
}

$('#form-class').elements.status.addEventListener('change', updateClassConditionals);

$('#form-class').addEventListener('submit', e => {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries(new FormData(form));
  const c = State.classes.find(x => x.id === data.id);
  if (!c) return;
  c.status = data.status;
  c.note = data.note;
  c.privateNote = data.privateNote;
  c.repositionScheduledDate = data.repositionScheduledDate || null;
  c.repositionDate = data.repositionDate || null;
  c.originalDateRef = data.originalDateRef || null;
  // teacher field depending on state
  if (data.status === 'reposition_pending') c.repositionTeacherId = data.repositionTeacherId || null;
  if (data.status === 'reposition_completed') c.repositionTeacherId = data.repositionTeacherIdDone || null;

  // Auto note for reposition_completed
  if (data.status === 'reposition_completed' && data.originalDateRef && data.repositionDate) {
    const autoNote = `Reposición de la clase del ${fmtDate(data.originalDateRef)}, dada el ${fmtDate(data.repositionDate)}.`;
    if (!c.note || !c.note.includes('Reposición de la clase')) {
      c.note = autoNote + (c.note ? '\n' + c.note : '');
    }
  }

  saveState();
  const s = getStudent(c.studentId);
  logHistory('Actualizó clase', `${s?.name || ''} · ${fmtDate(c.date)} → ${statusLabel(c.status)}`);
  closeModal($('#modal-class'));
  refreshAll();
  toast('Clase actualizada', 'success');
});

function statusLabel(s) {
  return {
    pending: 'Por ofrecer', completed: 'Completada',
    cancelled_teacher: 'Cancelada por maestro',
    cancelled_student_notice: 'Cancelada estudiante (con aviso)',
    cancelled_student_nonotice: 'Cancelada estudiante (sin aviso)',
    cancelled_agreement: 'Cancelada por acuerdo',
    reposition_pending: 'Reposición pendiente',
    reposition_completed: 'Reposición completada',
    holiday: 'Feriado',
  }[s] || s;
}

/* ----- Payment modal ----- */

function openPaymentModal(studentId) {
  const yyyymm = State.currentMonth;
  const m = calcStudentMonth(studentId, yyyymm);
  const form = $('#form-payment');
  form.reset();
  form.elements.studentId.value = studentId;
  form.elements.month.value = yyyymm;
  const existing = getPayment(studentId, yyyymm);
  $('#btn-delete-payment').style.display = existing ? '' : 'none';
  if (existing) {
    form.elements.id.value = existing.id;
    form.elements.amount.value = existing.amount;
    form.elements.paidDate.value = existing.paidDate;
    form.elements.method.value = existing.method;
    form.elements.status.value = existing.status;
    form.elements.note.value = existing.note || '';
  } else {
    form.elements.id.value = '';
    form.elements.amount.value = m.expected;
    form.elements.paidDate.value = todayISO();
    form.elements.status.value = 'paid';
  }
  $('#payment-summary').innerHTML = `
    <div class="row"><span>Estudiante</span><strong>${escapeHTML(m.student.name)}</strong></div>
    <div class="row"><span>Mes</span><strong>${monthLabel(yyyymm)}</strong></div>
    <div class="row"><span>Mensualidad</span><strong>${fmt(m.monthlyFee)}</strong></div>
    <div class="row"><span>Descuento (${m.deductClasses} clases)</span><strong>-${fmt(m.discount)}</strong></div>
    <div class="row"><span>A cobrar</span><strong style="color:var(--c-accent)">${fmt(m.expected)}</strong></div>
  `;
  openModal('modal-payment');
}

$('#form-payment').addEventListener('submit', e => {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries(new FormData(form));
  data.amount = Number(data.amount);
  if (data.id) {
    const idx = State.payments.findIndex(p => p.id === data.id);
    State.payments[idx] = { ...State.payments[idx], ...data };
  } else {
    delete data.id;
    data.id = uid();
    State.receiptCounter = (State.receiptCounter || 0) + 1;
    const num = `REC-${data.month.replace('-', '')}-${String(State.receiptCounter).padStart(3, '0')}`;
    data.receiptNumber = num;
    State.payments.push(data);
    // create receipt entry
    const s = getStudent(data.studentId);
    State.receipts.unshift({
      number: num, studentId: data.studentId, studentName: s.name,
      month: data.month, amount: data.amount, method: data.method,
      paidDate: data.paidDate, ts: new Date().toISOString(),
    });
  }
  const s = getStudent(data.studentId);
  logHistory('Pago registrado', `${s.name} · ${fmt(data.amount)} · ${data.method}`);
  saveState();
  closeModal($('#modal-payment'));
  refreshAll();
  toast('Pago guardado', 'success');
});

$('#btn-delete-payment').addEventListener('click', () => {
  const id = $('#form-payment').elements.id.value;
  if (!id) return;
  confirmAction({
    title: 'Borrar pago',
    message: '¿Borrar este registro de pago? Esto no elimina recibos previamente generados.',
    onConfirm: () => {
      const p = State.payments.find(x => x.id === id);
      State.payments = State.payments.filter(x => x.id !== id);
      const s = getStudent(p?.studentId);
      logHistory('Borró pago', `${s?.name || ''} · ${monthLabel(p?.month || '')}`);
      saveState();
      closeModal($('#modal-payment'));
      refreshAll();
      toast('Pago borrado');
    }
  });
});

/* ----- Settings modal ----- */

function openSettingsModal() {
  const form = $('#form-settings');
  form.reset();
  Object.entries(State.settings).forEach(([k, v]) => {
    if (form.elements[k]) form.elements[k].value = v ?? '';
  });
  renderHolidaysEditor();
  openModal('modal-settings');
}

function renderHolidaysEditor() {
  const box = $('#holidays-editor');
  box.innerHTML = State.holidays.map((h, i) => `
    <div class="holiday-row">
      <input type="date" value="${h.date}" data-i="${i}" data-k="date" />
      <input type="text" value="${escapeHTML(h.name || '')}" data-i="${i}" data-k="name" placeholder="Nombre (ej: Navidad)" />
      <button type="button" class="btn-secondary" data-action="remove-holiday" data-i="${i}">×</button>
    </div>
  `).join('');
  box.querySelectorAll('input').forEach(inp => {
    inp.addEventListener('change', e => {
      const i = Number(e.target.dataset.i), k = e.target.dataset.k;
      State.holidays[i][k] = e.target.value;
    });
  });
  box.querySelectorAll('[data-action="remove-holiday"]').forEach(b => {
    b.addEventListener('click', e => {
      const i = Number(e.target.dataset.i);
      State.holidays.splice(i, 1);
      renderHolidaysEditor();
    });
  });
}

$('#btn-add-holiday').addEventListener('click', () => {
  State.holidays.push({ date: todayISO(), name: '' });
  renderHolidaysEditor();
});

$('#form-settings').addEventListener('submit', e => {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries(new FormData(form));
  ['defaultMonthlyFee', 'matriculaFee', 'defaultPerClassValue', 'cancelDeadlineHours', 'contributionSuggestedPercent']
    .forEach(k => { if (data[k] !== undefined) data[k] = Number(data[k]); });
  State.settings = { ...State.settings, ...data };
  saveState();
  // mark classes on holidays
  State.classes.forEach(c => {
    if (c.status === 'pending' && isHoliday(c.date)) c.status = 'holiday';
    if (c.status === 'holiday' && !isHoliday(c.date)) c.status = 'pending';
  });
  saveState();
  logHistory('Actualizó ajustes', '');
  closeModal($('#modal-settings'));
  refreshAll();
  toast('Ajustes guardados', 'success');
});

$('#btn-export-json').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(State, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `musaico-backup-${todayISO()}.json`;
  a.click(); URL.revokeObjectURL(url);
});

$('#btn-import-json').addEventListener('click', () => $('#import-file-input').click());
$('#import-file-input').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      const data = JSON.parse(ev.target.result);
      confirmAction({
        title: 'Importar backup',
        message: 'Esto reemplazará TODOS los datos actuales. ¿Continuar?',
        requirePassword: true,
        onConfirm: () => {
          State = { ...DEFAULT_STATE, ...data, settings: { ...DEFAULT_STATE.settings, ...(data.settings || {}) } };
          saveState();
          logHistory('Importó backup', file.name);
          closeModal($('#modal-settings'));
          refreshAll();
          toast('Backup importado', 'success');
        }
      });
    } catch (err) {
      toast('Archivo inválido', 'error');
    }
  };
  reader.readAsText(file);
  e.target.value = '';
});

$('#btn-view-history').addEventListener('click', () => {
  closeModal($('#modal-settings'));
  setActiveView('history');
});

$('#btn-reset-all').addEventListener('click', () => {
  confirmAction({
    title: 'Borrar TODO',
    message: 'Se borrarán estudiantes, maestros, clases, pagos, historial y ajustes. Acción IRREVERSIBLE.',
    requirePassword: true,
    onConfirm: () => {
      State = JSON.parse(JSON.stringify(DEFAULT_STATE));
      saveState();
      closeModal($('#modal-settings'));
      refreshAll();
      toast('Todo borrado');
    }
  });
});

/* ----- Confirm modal ----- */

function confirmAction({ title, message, requirePassword = false, onConfirm }) {
  $('#confirm-title').textContent = title || 'Confirmar';
  $('#confirm-message').textContent = message || '';
  $('#confirm-password-wrap').style.display = requirePassword && State.settings.appPassword ? '' : 'none';
  $('#confirm-password').value = '';
  const ok = $('#confirm-ok');
  const newOk = ok.cloneNode(true);
  ok.parentNode.replaceChild(newOk, ok);
  newOk.addEventListener('click', () => {
    if (requirePassword && State.settings.appPassword) {
      if ($('#confirm-password').value !== State.settings.appPassword) {
        toast('Contraseña incorrecta', 'error');
        return;
      }
    }
    closeModal($('#modal-confirm'));
    onConfirm();
  });
  openModal('modal-confirm');
}

/* ============ MODAL CLOSE BEHAVIOR ============ */

document.addEventListener('click', e => {
  if (e.target.matches('[data-close-modal]')) {
    const modal = e.target.closest('.modal');
    if (modal) closeModal(modal);
  }
  // dismiss by backdrop
  if (e.target.classList.contains('modal')) closeModal(e.target);
});

/* ============ GLOBAL CLICK ROUTER ============ */

document.addEventListener('click', e => {
  const t = e.target.closest('[data-action]');
  if (!t) return;
  const action = t.dataset.action;
  const id = t.dataset.id;
  switch (action) {
    case 'edit-student': openStudentModal(id); break;
    case 'edit-teacher': openTeacherModal(id); break;
    case 'open-class': openClassModal(id); break;
    case 'open-payment': openPaymentModal(t.dataset.student); break;
    case 'remind': openReminder(t.dataset.student); break;
    case 'generate-month': regenerateAllForMonth(State.currentMonth); toast('Clases generadas', 'success'); break;
    case 'download-pdf': downloadMonthlyPDF(); break;
    case 'download-csv': downloadMonthlyCSV(); break;
    case 'send-email': sendEmailSummary(); break;
    case 'close-month': closeCurrentMonth(); break;
    case 'backup': $('#btn-export-json').click(); break;
    case 'download-annual-pdf': downloadAnnualPDF(); break;
    case 'download-annual-csv': downloadAnnualCSV(); break;
  }
});

/* ============ REMINDER MESSAGE ============ */

function openReminder(studentId) {
  const s = getStudent(studentId);
  if (!s) return;
  const m = calcStudentMonth(studentId, State.currentMonth);
  const msg =
    `Saludos. Le escribo como recordatorio del pago correspondiente al mes de ${monthLabel(State.currentMonth)} ` +
    `de las clases de música de ${s.name}. Según nuestro registro, el balance pendiente es ${fmt(m.balance)}. ` +
    `Puede comunicarse conmigo si ya fue realizado o si necesita verificar algún detalle. Gracias. — ${State.settings.ownerName || 'Musaico'}`;
  const phone = (s.parentPhone || s.phone || '').replace(/[^0-9]/g, '');
  const waUrl = phone ? `https://wa.me/${phone.length === 10 ? '1' + phone : phone}?text=${encodeURIComponent(msg)}` : '';
  // Open WhatsApp if phone known, otherwise copy to clipboard
  if (waUrl) {
    window.open(waUrl, '_blank');
  } else {
    navigator.clipboard?.writeText(msg);
    toast('Mensaje copiado al portapapeles');
  }
}

/* ============ NAVIGATION BINDINGS ============ */

$$('.nav-btn').forEach(b => b.addEventListener('click', () => setActiveView(b.dataset.target)));
$('#btn-add-student').addEventListener('click', () => openStudentModal());
$('#btn-add-teacher').addEventListener('click', () => openTeacherModal());
$('#btn-settings').addEventListener('click', () => openSettingsModal());
$('#filter-teacher').addEventListener('change', renderStudents);
$('#filter-pay-status').addEventListener('change', renderPayments);
$('#annual-year-select').addEventListener('change', renderAnnualPreview);

$('#btn-prev-month').addEventListener('click', () => {
  State.currentMonth = addMonths(State.currentMonth, -1);
  saveState(); refreshAll();
});
$('#btn-next-month').addEventListener('click', () => {
  State.currentMonth = addMonths(State.currentMonth, 1);
  saveState(); refreshAll();
});

$('#btn-clear-history').addEventListener('click', () => {
  confirmAction({
    title: 'Limpiar historial',
    message: '¿Borrar todo el historial de cambios?',
    onConfirm: () => { State.history = []; saveState(); renderHistory(); toast('Historial borrado'); }
  });
});

/* ============ PDF GENERATION ============ */

function downloadMonthlyPDF() {
  if (!window.jspdf) { toast('PDF no disponible aún, intenta de nuevo', 'error'); return; }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const yyyymm = State.currentMonth;
  const s = calcMonthSummary(yyyymm);

  // Header
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 60, 'F');
  doc.setTextColor(250, 204, 21);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(20);
  doc.text('MUSAICO', 40, 30);
  doc.setTextColor(255); doc.setFontSize(12); doc.setFont('helvetica', 'normal');
  doc.text(`Reporte mensual · ${monthLabel(yyyymm)}`, 40, 48);
  doc.setTextColor(0);

  let y = 90;

  // Section 1: General
  doc.setFontSize(14); doc.setFont('helvetica', 'bold');
  doc.text('1. Resumen general', 40, y); y += 18;
  doc.setFontSize(10); doc.setFont('helvetica', 'normal');
  const generalRows = [
    ['Mes', monthLabel(yyyymm)],
    ['Estudiantes activos', s.activeStudents],
    ['Clases ofrecidas (completadas + repuestas)', s.totalClassesGiven],
    ['Reposiciones pendientes', s.totalReposPending],
    ['Total cobrado', fmt(s.totalPaid)],
    ['Pendiente por cobrar', fmt(s.totalPending)],
    ['Total descuentos aplicados', fmt(s.totalDiscount)],
    ['Aporte total al local (acuerdos)', '-' + fmt(s.totalCut)],
    ['Total neto estimado maestros', fmt(s.totalNet)],
  ];
  doc.autoTable({ startY: y, head: [['Concepto', 'Cantidad']], body: generalRows, theme: 'grid',
    headStyles: { fillColor: [26, 37, 64], textColor: 255 },
    styles: { fontSize: 9 } });
  y = doc.lastAutoTable.finalY + 24;

  // Section 2: By student
  if (y > 700) { doc.addPage(); y = 50; }
  doc.setFontSize(14); doc.setFont('helvetica', 'bold');
  doc.text('2. Registro por estudiante', 40, y); y += 6;
  const studentRows = s.perStudent.map(m => [
    m.student.name,
    m.completedCount,
    m.teacherCancelCount,
    m.studentCancelNoticeCount + m.studentCancelNoNoticeCount,
    m.repCompletedCount,
    m.payment ? m.payment.method : '—',
    fmt(m.paidAmount),
    fmt(m.balance),
  ]);
  doc.autoTable({ startY: y + 4,
    head: [['Estudiante', 'Compl.', 'Cancel. M', 'Cancel. E', 'Repuestas', 'Método', 'Pagó', 'Balance']],
    body: studentRows, theme: 'striped',
    headStyles: { fillColor: [26, 37, 64], textColor: 255 },
    styles: { fontSize: 8 } });
  y = doc.lastAutoTable.finalY + 24;

  // Section 3: Detail of classes
  if (y > 650) { doc.addPage(); y = 50; }
  doc.setFontSize(14); doc.setFont('helvetica', 'bold');
  doc.text('3. Detalle de clases', 40, y); y += 6;
  const classRows = [];
  s.perStudent.forEach(m => {
    m.classes.forEach(c => {
      if (c.status === 'holiday') return;
      const t = getTeacher(c.repositionTeacherId || c.teacherId);
      classRows.push([
        fmtDateShort(c.date),
        m.student.name,
        t ? t.name : '—',
        statusLabel(c.status),
        c.note || '',
      ]);
    });
  });
  doc.autoTable({ startY: y + 4,
    head: [['Fecha', 'Estudiante', 'Maestro', 'Estado', 'Nota']],
    body: classRows, theme: 'striped',
    headStyles: { fillColor: [26, 37, 64], textColor: 255 },
    styles: { fontSize: 8 }, columnStyles: { 4: { cellWidth: 180 } } });
  y = doc.lastAutoTable.finalY + 24;

  // Section 4: Payments
  if (y > 650) { doc.addPage(); y = 50; }
  doc.setFontSize(14); doc.setFont('helvetica', 'bold');
  doc.text('4. Detalle de pagos', 40, y); y += 6;
  const paymentRows = s.perStudent.filter(m => m.payment).map(m => [
    fmtDateShort(m.payment.paidDate), m.student.name,
    m.payment.method, fmt(m.payment.amount), monthLabel(m.payment.month),
    m.payment.note || '',
  ]);
  doc.autoTable({ startY: y + 4,
    head: [['Fecha', 'Estudiante', 'Método', 'Cantidad', 'Mes aplicado', 'Nota']],
    body: paymentRows, theme: 'striped',
    headStyles: { fillColor: [26, 37, 64], textColor: 255 },
    styles: { fontSize: 8 } });
  y = doc.lastAutoTable.finalY + 24;

  // Section 5: Teacher earnings
  if (y > 650) { doc.addPage(); y = 50; }
  doc.setFontSize(14); doc.setFont('helvetica', 'bold');
  doc.text('5. Resumen por maestro', 40, y); y += 6;
  const teacherRows = s.teacherSummaries.map(ts => [
    ts.teacher.name, fmt(ts.gross), ts.cutPct + '%',
    ts.teacher.cutPurpose || 'Aporte', '-' + fmt(ts.cutAmount), fmt(ts.net),
  ]);
  doc.autoTable({ startY: y + 4,
    head: [['Maestro', 'Generado', '%', 'Propósito', 'Aporte', 'Neto']],
    body: teacherRows, theme: 'striped',
    headStyles: { fillColor: [26, 37, 64], textColor: 255 },
    styles: { fontSize: 8 } });
  y = doc.lastAutoTable.finalY + 24;

  // Section 6: Contributive summary
  if (y > 680) { doc.addPage(); y = 50; }
  doc.setFontSize(14); doc.setFont('helvetica', 'bold');
  doc.text('6. Resumen contributivo (referencia)', 40, y); y += 6;
  const sugg = +(s.totalPaid * (State.settings.contributionSuggestedPercent / 100)).toFixed(2);
  doc.autoTable({ startY: y + 4,
    head: [['Concepto', 'Cantidad']],
    body: [
      ['Ingreso bruto del mes', fmt(s.totalPaid)],
      ['Aporte registrado al local', '-' + fmt(s.totalCut)],
      ['Ingreso neto estimado', fmt(s.totalNet)],
      [`Sugerencia a separar (${State.settings.contributionSuggestedPercent}%)`, fmt(sugg)],
    ], theme: 'grid',
    headStyles: { fillColor: [26, 37, 64], textColor: 255 },
    styles: { fontSize: 9 } });

  doc.setFontSize(8); doc.setTextColor(120);
  doc.text('Este cálculo es solo una referencia administrativa. No sustituye la orientación de un contador.',
    40, doc.lastAutoTable.finalY + 20);

  // Footer
  const pageCount = doc.internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8); doc.setTextColor(120);
    doc.text(`Musaico · Generado ${new Date().toLocaleString('es-PR')} · Pág ${i}/${pageCount}`,
      40, doc.internal.pageSize.getHeight() - 20);
  }

  doc.save(`musaico-${yyyymm}.pdf`);
  toast('PDF generado', 'success');
  logHistory('Generó PDF', monthLabel(yyyymm));
}

function downloadAnnualPDF() {
  if (!window.jspdf) { toast('PDF no disponible aún', 'error'); return; }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const year = $('#annual-year-select').value;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 60, 'F');
  doc.setTextColor(250, 204, 21);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(20);
  doc.text('MUSAICO', 40, 30);
  doc.setTextColor(255); doc.setFontSize(12); doc.setFont('helvetica', 'normal');
  doc.text(`Resumen anual ${year}`, 40, 48);
  doc.setTextColor(0);

  let totalPaid = 0, totalNet = 0, totalCut = 0, totalClasses = 0;
  const rows = [];
  for (let m = 1; m <= 12; m++) {
    const yyyymm = `${year}-${String(m).padStart(2, '0')}`;
    const s = calcMonthSummary(yyyymm);
    totalPaid += s.totalPaid; totalNet += s.totalNet; totalCut += s.totalCut; totalClasses += s.totalClassesGiven;
    rows.push([monthLabel(yyyymm), s.totalClassesGiven, fmt(s.totalPaid), '-' + fmt(s.totalCut), fmt(s.totalNet)]);
  }
  rows.push(['TOTAL', totalClasses, fmt(totalPaid), '-' + fmt(totalCut), fmt(totalNet)]);

  doc.autoTable({ startY: 90,
    head: [['Mes', 'Clases dadas', 'Cobrado', 'Aporte local', 'Neto estimado']],
    body: rows, theme: 'striped',
    headStyles: { fillColor: [26, 37, 64], textColor: 255 },
    styles: { fontSize: 10 } });

  const sugg = +(totalPaid * (State.settings.contributionSuggestedPercent / 100)).toFixed(2);
  let y = doc.lastAutoTable.finalY + 30;
  doc.setFontSize(12); doc.setFont('helvetica', 'bold');
  doc.text('Sugerencia para contribuciones', 40, y); y += 16;
  doc.setFontSize(10); doc.setFont('helvetica', 'normal');
  doc.text(`Ingreso bruto anual: ${fmt(totalPaid)}`, 40, y); y += 14;
  doc.text(`Cantidad sugerida a separar (${State.settings.contributionSuggestedPercent}%): ${fmt(sugg)}`, 40, y); y += 20;
  doc.setFontSize(8); doc.setTextColor(120);
  doc.text('Este cálculo es solo una referencia administrativa. Consulta a un contador para tus planillas.', 40, y);

  doc.save(`musaico-anual-${year}.pdf`);
  toast('PDF anual generado', 'success');
  logHistory('Generó PDF anual', year);
}

/* ============ CSV GENERATION ============ */

function csvEscape(v) {
  if (v == null) return '';
  const s = String(v);
  if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function downloadCSV(filename, rows) {
  const csv = rows.map(r => r.map(csvEscape).join(',')).join('\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

function downloadMonthlyCSV() {
  const yyyymm = State.currentMonth;
  const s = calcMonthSummary(yyyymm);
  const rows = [['Estudiante', 'Maestro', 'Clases programadas', 'Completadas', 'Cancel. maestro', 'Cancel. estudiante (aviso)',
    'Cancel. estudiante (sin aviso)', 'Reposiciones completadas', 'Mensualidad', 'Descuento', 'A cobrar', 'Pagó', 'Método', 'Fecha pago', 'Balance', 'Estado']];
  s.perStudent.forEach(m => {
    const t = getTeacher(m.student.teacherId);
    rows.push([
      m.student.name, t?.name || '', m.scheduled, m.completedCount,
      m.teacherCancelCount, m.studentCancelNoticeCount, m.studentCancelNoNoticeCount,
      m.repCompletedCount, m.monthlyFee.toFixed(2), m.discount.toFixed(2),
      m.expected.toFixed(2), m.paidAmount.toFixed(2),
      m.payment?.method || '', m.payment?.paidDate || '',
      m.balance.toFixed(2), payStatusLabel(m.payStatus),
    ]);
  });
  downloadCSV(`musaico-${yyyymm}.csv`, rows);
  toast('CSV descargado', 'success');
  logHistory('Generó CSV', monthLabel(yyyymm));
}

function downloadAnnualCSV() {
  const year = $('#annual-year-select').value;
  const rows = [['Mes', 'Estudiante', 'Clases', 'Cobrado', 'Pendiente', 'Método']];
  for (let m = 1; m <= 12; m++) {
    const yyyymm = `${year}-${String(m).padStart(2, '0')}`;
    const s = calcMonthSummary(yyyymm);
    s.perStudent.forEach(ms => {
      rows.push([
        monthLabel(yyyymm), ms.student.name, ms.completedCount + ms.repCompletedCount,
        ms.paidAmount.toFixed(2), ms.balance.toFixed(2), ms.payment?.method || '',
      ]);
    });
  }
  downloadCSV(`musaico-anual-${year}.csv`, rows);
  toast('CSV anual descargado', 'success');
}

/* ============ EMAIL ============ */

function sendEmailSummary() {
  const yyyymm = State.currentMonth;
  const s = calcMonthSummary(yyyymm);
  const to = State.settings.adminEmail;
  if (!to) { toast('Configura el email administrador en Ajustes', 'error'); return; }
  const cc = State.settings.ccEmail || '';

  const lines = [];
  lines.push(`Resumen Musaico · ${monthLabel(yyyymm)}`, '');
  lines.push('— Resumen general —');
  lines.push(`Estudiantes activos: ${s.activeStudents}`);
  lines.push(`Clases ofrecidas: ${s.totalClassesGiven}`);
  lines.push(`Reposiciones pendientes: ${s.totalReposPending}`);
  lines.push(`Total cobrado: ${fmt(s.totalPaid)}`);
  lines.push(`Pendiente por cobrar: ${fmt(s.totalPending)}`);
  lines.push(`Aporte al local: ${fmt(s.totalCut)}`);
  lines.push(`Neto estimado maestros: ${fmt(s.totalNet)}`, '');
  lines.push('— Pagos pendientes —');
  s.perStudent.filter(m => m.payStatus !== 'paid').forEach(m => {
    lines.push(`  · ${m.student.name}: ${fmt(m.balance)} (${payStatusLabel(m.payStatus)})`);
  });
  lines.push('', 'Adjunta el PDF descargado del mes para detalle completo.');

  const subject = `Musaico · Resumen ${monthLabel(yyyymm)}`;
  const url = `mailto:${encodeURIComponent(to)}?` +
    (cc ? 'cc=' + encodeURIComponent(cc) + '&' : '') +
    'subject=' + encodeURIComponent(subject) +
    '&body=' + encodeURIComponent(lines.join('\n'));
  window.location.href = url;
  logHistory('Envió resumen email', monthLabel(yyyymm));
}

/* ============ CLOSE MONTH ============ */

function closeCurrentMonth() {
  const yyyymm = State.currentMonth;
  const s = calcMonthSummary(yyyymm);
  const warnings = [];
  s.perStudent.forEach(m => {
    if (m.payStatus !== 'paid' && m.expected > 0) warnings.push(`${m.student.name}: pago ${m.payStatus}`);
    m.classes.forEach(c => {
      if (c.status === 'pending' && c.date < todayISO()) warnings.push(`${m.student.name}: clase ${fmtDate(c.date)} aún "por ofrecer"`);
      if (c.status === 'reposition_pending') warnings.push(`${m.student.name}: reposición pendiente del ${fmtDate(c.date)}`);
    });
  });
  const msg = `¿Cerrar ${monthLabel(yyyymm)}?\n\nAdvertencias detectadas:\n${warnings.length ? warnings.slice(0, 10).join('\n') + (warnings.length > 10 ? `\n... y ${warnings.length - 10} más` : '') : 'Ninguna.'}\n\nTras cerrar, se sugiere descargar el PDF y guardar respaldo.`;
  confirmAction({
    title: 'Cerrar mes',
    message: msg,
    requirePassword: true,
    onConfirm: () => {
      if (!State.closedMonths.includes(yyyymm)) State.closedMonths.push(yyyymm);
      logHistory('Cerró mes', monthLabel(yyyymm));
      saveState();
      downloadMonthlyPDF();
      toast('Mes cerrado', 'success');
    }
  });
}

/* ============ HELPERS ============ */

function escapeHTML(s) {
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

/* ============ INIT ============ */

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// Initial render
refreshTopbar();
setActiveView('dashboard');
