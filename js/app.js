import { demo, demoUpcomingChanges, KEY, clock, colors, dayKey, intervalTotal, openIntervals, at, shift } from './model.js';
import { renderToday, renderJournal, renderCalendar, renderEvents, renderNextEvent, plannerActions, bindTaskHold, bindTimeGrid } from './planner.js';
import { renderInsights, insightActions } from './insights.js';
import { renderAdmin, adminActions } from './admin.js';
import { btn, html, icon } from './ui.js';

const main = document.querySelector('#main');
const nav = document.querySelector('#navigation');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const masthead = document.querySelector('.masthead');
const timerDock = document.querySelector('#timer-dock');
const quickDock = document.querySelector('#quick-log');
const selectionDock = document.querySelector('#cell-selection');
const routes = ['today', 'calendar', 'journal', 'd-day', 'insights'];
const calendarDay = dayKey();
const view = {
  route: 'today', day: calendarDay, showBacklog: false, journalPage: 1,
  timerTask: '', showSessions: false, quickTask: '', selectingCells: false, selectedCells: new Set(),
  month: calendarDay.slice(0, 7) + '-01', calendarDay, calendarMode: 'tasks', calendarExpanded: false,
  insight: { period: 'week', offset: 0, subject: '', bucket: '', detailDay: '', detailPage: 1, showAll: false },
  admin: {
    role: 'admin', section: 'accounts', entity: '',
    query: { accounts: '', requests: '', activity: '' }, filter: { accounts: '', requests: '', activity: '' },
    sort: { accounts: 'asc', requests: 'desc', activity: 'desc' }, pages: { accounts: 1, requests: 1, activity: 1 },
  },
};
let db;
let committed;
let storageNote = '';
let submitForm;
let modalOrigin;
let toastTimeout;
let observedDay = dayKey();
let midnight = false;
try {
  const stored = localStorage.getItem(KEY);
  db = stored ? JSON.parse(stored) : demo();
  if (!Array.isArray(db?.tasks) || !Array.isArray(db?.sessions) || !Array.isArray(db?.accounts)) throw Error('unreadable data');
  db.upcomingChanges ??= demoUpcomingChanges();
  for (const [id, old, updated] of [['web', '#b2a7d1', colors[0]], ['ko', '#f3c9db', colors[1]]]) {
    const subject = db.subjects.find(item => item.id === id && item.color === old);
    if (subject) subject.color = updated;
  }
  committed = JSON.stringify(db);
  if (stored !== committed) localStorage.setItem(KEY, committed);
} catch {
  db = demo();
  committed = JSON.stringify(db);
  storageNote = 'saved data could not be opened or storage is unavailable.';
}

function notify(message) {
  clearTimeout(toastTimeout);
  toast.textContent = message;
  toast.classList.add('visible');
  toastTimeout = setTimeout(() => toast.classList.remove('visible'), 4200);
}
function save(message, rerender = true) {
  try {
    const next = JSON.stringify(db);
    localStorage.setItem(KEY, next);
    committed = next;
    storageNote = '';
  } catch {
    db = JSON.parse(committed);
    storageNote = 'changes could not be saved in this browser.';
    if (!dialog.open) {
      notify(storageNote);
      if (rerender) render();
      return false;
    }
    dialog.close();
    render();
    notify(storageNote);
    return false;
  }
  if (message) notify(message);
  if (rerender) render();
  return true;
}
const isSuspended = () => db.accounts.find(account => account.id === db.studentId)?.status === 'suspended';
const suspendedActions = new Set([
  'task', 'task-status', 'save-task-status', 'move-task', 'edit-subject', 'manual', 'manual-edit', 'cell-sessions', 'add-interval', 'remove-interval',
  'delete-session', 'clear-cell', 'start-cell-selection', 'clear-selected-cells', 'quick-log-task', 'start-timer', 'event', 'delete-event',
]);
const validDay = date => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(at(date)) && dayKey(at(date)) === date;

function paintQuickLog() {
  const task = view.route === 'today' && !isSuspended() && db.tasks.find(item =>
    item.id === view.quickTask && item.day === view.day && item.status !== 'cancelled');
  if (!task) view.quickTask = '';
  quickDock.hidden = !task;
  document.body.toggleAttribute('data-quick-log', Boolean(task));
  main.querySelectorAll('[data-quick-task]').forEach(button => {
    button.toggleAttribute('data-quick-selected', Boolean(task && button.dataset.id === task.id));
  });
  if (task) {
    const title = quickDock.querySelector('strong');
    if (title.textContent !== task.title) title.textContent = task.title;
  }
}
function stopCellSelection() {
  view.selectingCells = false;
  view.selectedCells.clear();
  paintCellSelection();
}
function paintCellSelection() {
  if (view.route !== 'today' || isSuspended()) {
    view.selectingCells = false;
    view.selectedCells.clear();
  }
  const active = view.selectingCells;
  selectionDock.hidden = !active;
  document.body.toggleAttribute('data-select-cells', active);
  main.querySelector('[data-action="start-cell-selection"]')?.setAttribute('aria-pressed', String(active));
  const filled = [...main.querySelectorAll('.time-cell.filled')];
  const available = new Set(filled.map(cell => cell.dataset.slot));
  for (const slot of view.selectedCells) if (!available.has(slot)) view.selectedCells.delete(slot);
  for (const cell of filled) {
    if (active) cell.setAttribute('aria-pressed', String(view.selectedCells.has(cell.dataset.slot)));
    else cell.removeAttribute('aria-pressed');
  }
  const count = view.selectedCells.size;
  const status = selectionDock.querySelector('strong');
  const text = `${count} selected`;
  if (status.textContent !== text) status.textContent = text;
  selectionDock.querySelector('[data-action="clear-selected-cells"]').disabled = !count;
}

function renderTimerDock() {
  const timer = db.timer;
  const paused = timer?.started === null;
  const state = timer ? paused ? 'paused' : 'running' : 'idle';
  if (timerDock.dataset.state !== state) {
    timerDock.dataset.state = state;
    timerDock.setAttribute('aria-label', timer ? `open study timer, ${state}` : 'open study timer');
    timerDock.innerHTML = timer ? `${paused ? icon('pause', 14) : ''}<span id="dock-clock" aria-hidden="true"></span>` : icon('timer', 22);
  }
  paintClock();
}

function render(action, value) {
  const { route } = view;
  const activeSection = route === 'admin';
  const navLink = name => `<a href="#${name}" ${route === name ? 'aria-current="page"' : ''}>${name}</a>`;
  if (nav.dataset.route !== route) {
    nav.dataset.route = route;
    nav.innerHTML = activeSection
      ? '<div class="nav-group"><a href="#today">student workspace</a></div><div class="nav-extra"><a href="#admin" aria-current="page">admin</a></div>'
      : `<div class="nav-group">${routes.slice(0, -1).map(navLink).join('')}</div><div class="nav-extra">${navLink('insights')}</div>`;
  }
  renderTimerDock();
  document.title = route === 'today' ? 'motemote · study planner' : `${route} · motemote`;
  const notices = [];
  if (storageNote) notices.push(`<div class="notice" role="status">${storageNote}</div>`);
  if (midnight && !activeSection) notices.push(`<div class="notice" role="status"><span>it’s a new day. this sheet is still open.</span>${btn('go to today', 'jump-today')}</div>`);
  if (isSuspended() && !activeSection) notices.push('<div class="notice" role="status">this demo account is suspended. the planner is read-only. any current session can still be finished.</div>');
  const pages = {
    today: () => renderToday(db, view),
    journal: () => renderJournal(db, view.journalPage),
    calendar: () => renderCalendar(db, view),
    'd-day': () => renderEvents(db),
    insights: () => renderInsights(db, view.insight),
    admin: () => renderAdmin(db, view),
  };
  main.innerHTML = notices.join('') + pages[route]();
  paintQuickLog();
  paintCellSelection();
  if (isSuspended() && !activeSection) {
    main.querySelectorAll('button[data-action], [data-day-field]').forEach(control => {
      if (control.matches('[data-day-field]')) control.readOnly = true;
      else if (suspendedActions.has(control.dataset.action)) control.disabled = true;
    });
  }
  if (action) {
    const candidates = [...main.querySelectorAll('[data-action], [data-change]')].filter(el =>
      el.dataset.action === action || el.dataset.change === action);
    const target = candidates.find(el => value === undefined || [el.dataset.step, el.dataset.value].includes(value));
    target?.focus({ preventScroll: true });
  }
}
function handleRoute() {
  const [route, param, id] = location.hash.slice(1).split('/');
  const previous = view.route;
  const previousDay = view.day;
  view.route = route === 'admin' || routes.includes(route) ? route : 'today';
  if (view.route === 'today') {
    view.day = validDay(param ?? '') ? param : dayKey();
    view.showBacklog = false;
    if (view.day === dayKey()) midnight = false;
  } else if (view.route === 'admin') {
    view.admin.section = ['accounts', 'requests', 'activity', 'upcoming'].includes(param) ? param : 'accounts';
    view.admin.entity = ['accounts', 'requests'].includes(view.admin.section) ? id ?? '' : '';
  }
  if (view.route === 'journal') view.journalPage = 1;
  if (view.route !== 'today' || view.day !== previousDay) {
    view.quickTask = '';
    stopCellSelection();
  }
  if (dialog.open) {
    modalOrigin = null;
    dialog.close();
  }
  render();
  if (previous !== view.route && !id) window.scrollTo(0, 0);
  if (view.route === 'today' && id) {
    const task = [...main.querySelectorAll('.task-open')].find(item => item.dataset.id === id);
    if (task) {
      task.scrollIntoView({ block: 'center' });
      task.focus({ preventScroll: true });
    }
  }
}
function go(path) {
  if (location.hash === '#' + path) handleRoute();
  else location.hash = path;
}
function modal(title, content, submit, settings = {}) {
  const wasOpen = dialog.open;
  if (!wasOpen) modalOrigin = document.activeElement;
  submitForm = submit;
  dialog.dataset.variant = settings.variant ?? '';
  dialog.innerHTML = `<form id="modal-form">
    <div class="section-top dialog-head"><h2 id="dialog-title">${html(title)}</h2><button type="button" class="icon-button" data-action="close-modal" aria-label="close dialog">${icon('close')}</button></div>
    <div class="dialog-body">${content}<p class="form-error" id="form-error" role="alert" hidden></p></div>
    ${settings.compact ? '' : `<div class="dialog-actions"><div>${settings.extra ?? ''}</div><div>${btn(submit ? 'cancel' : 'close', 'close-modal')}
      ${submit ? `<button type="submit" id="dialog-submit" class="button dark ${settings.danger ? 'danger' : ''}" ${settings.hideSubmit ? 'hidden' : ''}>${html(settings.submit ?? 'save')}</button>` : ''}</div></div>`}
  </form>`;
  if (!wasOpen) dialog.showModal();
  if (settings.variant === 'result' && modalOrigin?.isConnected) {
    const anchor = modalOrigin.getBoundingClientRect();
    const { width, height } = dialog.getBoundingClientRect();
    const below = anchor.bottom + 8;
    const above = anchor.top - height - 8;
    dialog.style.setProperty('--result-left', Math.max(12, Math.min(innerWidth - width - 12, anchor.right - width)) + 'px');
    dialog.style.setProperty('--result-top', Math.max(12, below + height + 12 <= innerHeight ? below : above) + 'px');
  }
  ((settings.focus && dialog.querySelector(settings.focus)) ??
    dialog.querySelector('input:not(:disabled), select:not(:disabled), textarea:not(:disabled), .result-choice') ??
    dialog.querySelector('[data-action="close-modal"]')).focus();
}
function confirm(title, message, action, label) {
  modal(title, `<p>${html(message)}</p>`, action, { submit: label, danger: true });
}
const context = { get: () => db, save, notify, modal, confirm, render, go, view, isSuspended, paintQuickLog, paintCellSelection, stopCellSelection, closeModal: () => dialog.close() };
const actions = {
  ...plannerActions(context),
  ...insightActions(context),
  ...adminActions(context),
  'close-modal': () => dialog.close(),
  'stop-quick-log': () => { view.quickTask = ''; paintQuickLog(); },
  'start-cell-selection': () => {
    if (view.selectingCells) return stopCellSelection();
    view.quickTask = '';
    paintQuickLog();
    view.selectingCells = true;
    paintCellSelection();
  },
  'stop-cell-selection': stopCellSelection,
  'jump-today': () => { midnight = false; go('today'); },
  reset: () => confirm('reset demo data?', 'all changes and any active timer in this browser will be replaced with the original example.', () => {
    db = demo();
    stopCellSelection();
    view.timerTask = '';
    view.insight.subject = '';
    view.insight.offset = 0;
    view.admin.role = 'admin';
    Object.assign(view.admin.query, { accounts: '', requests: '', activity: '' });
    Object.assign(view.admin.filter, { accounts: '', requests: '', activity: '' });
    if (save('demo restored.')) go('today');
  }, 'reset demo'),
};
bindTimeGrid(main, (start, end) => {
  if (!isSuspended()) actions[view.selectingCells ? 'select-grid-range' : view.quickTask ? 'quick-log-range' : 'manual-range'](start, end);
}, () => view.selectingCells || Boolean(view.quickTask));
bindTaskHold(main, task => {
  if (!isSuspended()) actions['quick-log-task'](task);
}, cell => {
  if (view.quickTask && !isSuspended()) actions['quick-log-cell'](cell);
});
main.addEventListener('keydown', event => {
  const day = event.target.closest('.calendar-cell');
  const amount = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
  if (!day || !amount) return;
  event.preventDefault();
  actions['focus-calendar-day'](shift(day.dataset.value, amount));
});

document.addEventListener('click', event => {
  if (event.target.closest('.skip')) {
    event.preventDefault();
    main.focus();
    return;
  }
  const el = event.target.closest('[data-action]');
  if (!el || el.disabled) return;
  if (view.selectingCells && el.matches('.time-cell')) {
    event.preventDefault();
    actions['toggle-grid-cell'](el);
    return;
  }
  if (view.quickTask && el.matches('.time-cell')) {
    event.preventDefault();
    actions['quick-log-cell'](el);
    return;
  }
  const action = el.dataset.action;
  if (isSuspended() && suspendedActions.has(action)) {
    notify('this planner is read-only.');
    return;
  }
  event.preventDefault();
  actions[action]?.(el);
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || dialog.open) return;
  if (view.selectingCells) stopCellSelection();
  else if (view.quickTask) actions['stop-quick-log']();
});
document.addEventListener('change', event => {
  const el = event.target;
  if (el.dataset.change) actions[el.dataset.change]?.(el);
});
main.addEventListener('toggle', event => {
  if (event.target.matches('.session-list')) view.showSessions = event.target.open;
}, true);
document.addEventListener('input', event => {
  const el = event.target;
  if (el.dataset.input) actions[el.dataset.input]?.(el);
  if (el.dataset.dayField && view.route === 'today' && !isSuspended()) {
    const page = db.days[view.day] ?? { notes: '', review: '' };
    page[el.dataset.dayField] = el.value;
    if (page.notes.trim() || page.review.trim()) db.days[view.day] = page;
    else delete db.days[view.day];
    if (!save('', false)) el.value = db.days[view.day]?.[el.dataset.dayField] ?? '';
  }
});
dialog.addEventListener('submit', event => {
  event.preventDefault();
  if (!submitForm) return;
  const form = event.target;
  try {
    submitForm(Object.fromEntries(new FormData(form)), form, event.submitter);
    if (dialog.open) dialog.close();
  } catch (error) {
    const target = dialog.querySelector('#form-error');
    target.hidden = false;
    target.textContent = error.message || 'something went wrong. try again.';
  }
});
dialog.addEventListener('click', event => {
  if (event.target !== dialog || !['timer', 'result'].includes(dialog.dataset.variant)) return;
  const rect = dialog.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
});
dialog.addEventListener('close', () => {
  if (dialog.open || !modalOrigin) return;
  let target = modalOrigin;
  const action = target?.dataset.action;
  if (!target?.isConnected && action) {
    const { id, value } = target.dataset;
    target = [...main.querySelectorAll('[data-action]')].find(el =>
      el.dataset.action === action && el.dataset.id === id && el.dataset.value === value);
  }
  (target?.isConnected && !target.disabled ? target : main).focus({ preventScroll: true });
});
window.addEventListener('hashchange', handleRoute);
window.addEventListener('storage', event => {
  if (event.key !== KEY || event.newValue === committed) return;
  try {
    db = event.newValue ? JSON.parse(event.newValue) : demo();
    db.upcomingChanges ??= demoUpcomingChanges();
    committed = JSON.stringify(db);
    if (dialog.open) dialog.close();
    render();
    notify('planner updated in another tab.');
  } catch {
    notify('changes from another tab could not be opened.');
  }
});
function updateClock() {
  const now = dayKey();
  if (now !== observedDay) {
    observedDay = now;
    const nextEvent = main.querySelector('.next-event-slot');
    if (nextEvent) nextEvent.innerHTML = renderNextEvent(db, now);
    if (view.route === 'today' && view.day !== now) {
      midnight = true;
      // Preserve unfinished text and focus in an already open sheet.
      const notice = document.createElement('div');
      notice.className = 'notice midnight-notice';
      notice.setAttribute('role', 'status');
      notice.innerHTML = `<span>it’s a new day. this sheet is still open.</span>${btn('go to today', 'jump-today')}`;
      main.querySelector('.midnight-notice')?.remove();
      main.prepend(notice);
    } else if (view.route === 'd-day' && !dialog.open) render();
  }
  paintClock();
}
function paintClock() {
  if (!db.timer) return;
  const text = clock(intervalTotal(openIntervals(db.timer)));
  for (const id of ['timer-clock', 'dock-clock']) {
    const display = document.getElementById(id);
    if (display && display.textContent !== text) display.textContent = text;
  }
}

let lastScroll = Math.max(0, scrollY);
let hideTimer;
function updateHeader() {
  const position = Math.max(0, scrollY);
  const distance = position - lastScroll;
  masthead.classList.toggle('is-floating', position > 12);
  if (position < 24 || distance <= -4) {
    clearTimeout(hideTimer);
    hideTimer = undefined;
    masthead.classList.remove('is-tucked');
  } else if (position > 80 && distance > 0 && !hideTimer && !masthead.classList.contains('is-tucked')) {
    hideTimer = setTimeout(() => {
      masthead.classList.add('is-tucked');
      hideTimer = undefined;
    }, 350);
  }
  if (distance > 0 || distance <= -4 || position < 24) lastScroll = position;
}
window.addEventListener('scroll', updateHeader, { passive: true });
updateHeader();
setInterval(updateClock, 300);
document.addEventListener('visibilitychange', updateClock);
handleRoute();
