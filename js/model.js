export const KEY = 'motemote.v1';
export const minute = 60_000;
export const statuses = {
  todo: ['○', 'not started'],
  progress: ['△', 'in progress'],
  done: ['✓', 'done'],
  cancelled: ['×', 'cancelled'],
};
export const colors = ['#b6aed3', '#ffdeee', '#a8c6b4', '#e9c39d', '#a7c3d9', '#ddd096'];
export const uid = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
const pad = n => String(n).padStart(2, '0');
export function dayKey(value = Date.now()) {
  const d = new Date(value);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export const at = (day, time = '00:00') => new Date(`${day}T${time}`).getTime();
export function shift(day, amount) {
  const d = new Date(at(day, '12:00'));
  d.setDate(d.getDate() + amount);
  return dayKey(d);
}
export function monthShift(day, amount) {
  const d = new Date(at(day.slice(0, 7) + '-01', '12:00'));
  d.setMonth(d.getMonth() + amount);
  return dayKey(d);
}
export const dateText = (day, opts = { month: 'long', day: 'numeric', year: 'numeric' }) =>
  new Intl.DateTimeFormat('en-US', opts).format(at(day, '12:00')).toLowerCase();
export const timeText = (ms, seconds = false) => new Date(ms).toTimeString().slice(0, seconds ? 8 : 5);
export const inputTime = ms => `${dayKey(ms)}T${timeText(ms)}:${pad(new Date(ms).getSeconds())}`;
export function duration(ms, seconds = false) {
  if (ms > 0 && ms < 1000) return 'under 1 s';
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor(total / 60) % 60;
  const secs = total % 60;
  return [hours && `${hours} h`, (mins || !hours && (!secs || !seconds)) && `${mins} min`,
    (seconds || total < 60) && secs && `${secs} s`].filter(Boolean).join(' ');
}
export function clock(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(seconds / 3600);
  return (hours ? pad(hours) + ':' : '') + pad(Math.floor(seconds / 60) % 60) + ':' + pad(seconds % 60);
}
export function dayDistance(a, b) {
  const utc = d => Date.parse(d + 'T00:00:00Z');
  return (utc(b) - utc(a)) / 86_400_000;
}
export const sum = entries => entries.reduce((total, entry) => total + entry.ms, 0);
export const intervalTotal = intervals => intervals.reduce((total, [start, end]) => total + end - start, 0);
export const pending = task => task.status === 'todo' || task.status === 'progress';

export function setTaskStatus(task, status) {
  if (status !== task.status) task.completedDay = status === 'done' ? dayKey() : null;
  task.status = status;
}

export function groupSessions(entries) {
  const grouped = new Map();
  for (const entry of entries) {
    const matches = grouped.get(entry.session) ?? [];
    matches.push(entry);
    grouped.set(entry.session, matches);
  }
  return grouped;
}
export function sessionTimes(day, entries) {
  const { start } = entries[0];
  const { end } = entries.at(-1);
  const seconds = start % minute !== 0 || end % minute !== 0;
  const last = end === at(shift(day, 1)) ? (seconds ? '24:00:00' : '24:00') : timeText(end, seconds);
  return timeText(start, seconds) + '–' + last;
}

export function taskContext(task, day) {
  if (task.day === day) return task;
  const entry = task.history.find(item => item.day === day);
  return entry && { ...task, status: entry.status, result: entry.result, moved: true };
}
export const assigned = (db, day) => db.tasks.filter(task => task.day === day);
export function reassign(task, day) {
  if (day === task.day) return;
  if (task.day) {
    task.history = task.history.filter(entry => entry.day !== task.day);
    task.history.push({ day: task.day, status: task.status, result: task.result });
  }
  task.day = day;
}

// Each hit retains the original timestamps and projects onto a local calendar day.
export function sessionDays(sessions, from, until, subject = '') {
  const days = new Map();
  const start = from ? at(from) : -Infinity;
  const end = until ? at(until) : Infinity;
  for (const session of sessions) {
    if (subject && session.subjectId !== subject) continue;
    for (const [left, right] of session.intervals) {
      let cursor = Math.max(left, start);
      const stop = Math.min(right, end);
      while (cursor < stop) {
        const day = dayKey(cursor);
        const next = Math.min(stop, at(shift(day, 1)));
        const entries = days.get(day) ?? [];
        entries.push({ session, start: cursor, end: next, ms: next - cursor });
        days.set(day, entries);
        cursor = next;
      }
    }
  }
  for (const entries of days.values()) entries.sort((a, b) => a.start - b.start);
  return days;
}
export function overlap(db, intervals, exceptId) {
  return db.sessions.some(session => session.id !== exceptId &&
    session.intervals.some(([a, b]) => intervals.some(([c, d]) => a < d && c < b)));
}
export function openIntervals(timer, now = Date.now()) {
  return timer.started !== null && now > timer.started ? [...timer.intervals, [timer.started, now]] : [...timer.intervals];
}
export const sessionRecord = (id, task, intervals) => ({
  id, taskId: task.id, subjectId: task.subjectId,
  start: intervals[0][0], end: intervals.at(-1)[1], intervals, ms: intervalTotal(intervals),
});

export function demoUpcomingChanges() {
  return [
    {
      id: 'idea-accounts',
      title: 'accounts and sign-in',
      details: 'add registration, sign-in, and sign-out. save each user’s tasks, study sessions, notes, and d-day events to their account.',
    },
    {
      id: 'idea-d-day',
      title: 'd-day placement',
      details: 'find a permanent place for the countdown to the next event. use its current spot in the tasks calendar as a starting point, then check how easy it is to spot on mobile and desktop.',
    },
    {
      id: 'idea-onboarding',
      title: 'first-visit onboarding',
      details: 'on the first visit, open a small panel at the bottom with options to start or skip a quick tour. show how to add a task, record study time in the grid or with the timer, and mark the task result separately.',
    },
  ];
}

export function demo(today = dayKey()) {
  const db = {
    studentId: 'u1', subjects: [
      { id: 'web', name: 'web design', color: colors[0] },
      { id: 'ko', name: 'korean', color: colors[1] },
      { id: 'research', name: 'design research', color: colors[2] },
    ],
    tasks: [], sessions: [], timer: null, days: {},
    upcomingChanges: demoUpcomingChanges(),
    events: [
      { id: 'e1', title: 'design project submission', day: shift(today, 8), note: 'upload the final prototype and discovery notes.' },
      { id: 'e2', title: 'korean vocabulary quiz', day: shift(today, 15), note: 'review units 4–6.' },
    ],
    accounts: [
      { id: 'u1', name: 'mira lane', email: 'mira@example.test', status: 'active' },
      { id: 'u2', name: 'eli park', email: 'eli@example.test', status: 'active' },
      { id: 'u3', name: 'noa reed', email: 'noa@example.test', status: 'suspended' },
    ],
    tickets: [
      { id: 'r1', accountId: 'u1', title: 'where can i correct a session?', body: 'i entered the wrong start time on my study sheet.', status: 'open', resolution: '', created: at(today) },
      { id: 'r2', accountId: 'u2', title: 'how do i find a previous day?', body: 'i want to revisit last week’s entries.', status: 'resolved', resolution: 'explained how to open a date in journal.', created: at(shift(today, -3)) },
    ],
    audit: [{ id: 'a1', role: 'support', type: 'ticket', entityId: 'r2', label: 'how do i find a previous day?', action: 'resolved request', time: at(shift(today, -2)) }],
  };
  function add(day, subjectId, title, status, start, end, result = '') {
    const task = { id: uid(), subjectId, title, status, day, result, history: [], completedDay: status === 'done' ? day : null };
    db.tasks.push(task);
    if (start) db.sessions.push(sessionRecord(uid(), task, [[at(day, start), at(day, end)]]));
    return task;
  }
  add(today, 'web', 'build the site header', 'done', '19:00', '19:40', 'header and navigation are ready.');
  add(today, 'web', 'build the hero section', 'progress', '20:00', '20:30', 'layout is ready. refine the buttons next.');
  add(today, 'ko', 'complete ten exercises', 'done', '20:30', '21:00', 'all ten exercises checked.');
  const titles = ['revise page layout', 'practice sentence endings', 'organize interview questions', 'refine navigation', 'review vocabulary', 'group research notes'];
  for (let i = 1; i <= 42; i++) {
    if (i % 7 === 0 || i % 7 === 3) continue;
    const day = shift(today, -i);
    add(day, db.subjects[i % 3].id, titles[i % titles.length], i % 5 === 0 ? 'progress' : 'done', '17:00', `17:${[23, 45, 50, 35, 18][i % 5]}`);
    if (i % 4 === 1) add(day, 'web', 'review responsive layouts', 'done', '18:00', '18:35');
    if (i % 6 === 1) db.days[day] = { notes: 'try another short review tomorrow.', review: 'a shorter session was easier to fit in.' };
  }
  const moved = add(shift(today, -6), 'research', 'draft interview prompts', 'progress', '19:15', '19:38', 'three prompts drafted.');
  reassign(moved, shift(today, 2));
  add(shift(today, 1), 'ko', 'review unit four', 'todo');
  add(null, 'web', 'collect type references', 'todo');
  db.days[today] = { notes: 'the header is ready. next time, start with the hero buttons.', review: 'switching subjects after a break helped me focus.' };
  return db;
}
