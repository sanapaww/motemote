import { assigned, at, clock, colors, dateText, dayDistance, dayKey, duration, groupSessions, inputTime, intervalTotal,
  minute, monthShift, openIntervals, overlap, pending, reassign, sessionDays, sessionRecord, sessionTimes, setTaskStatus, shift, statuses,
  sum, taskContext, uid } from './model.js';
import { btn, clean, dark, dot, empty, formColor, formInput, formSelect, formText, html, icon, iconBtn, linkDay, required } from './ui.js';

const subjectOf = (db, id) => db.subjects.find(subject => subject.id === id);
const taskOf = (db, id) => db.tasks.find(task => task.id === id);
const shortDate = day => dateText(day, { month: 'short', day: 'numeric' });
const idAttr = id => `data-id="${html(id)}"`;
const isoDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(at(value)) && dayKey(at(value)) === value;
const weekStart = day => shift(day, -(new Date(at(day, '12:00')).getDay() + 6) % 7);
const timerChoices = db => assigned(db, dayKey()).filter(pending);

function taskPicker(db, choices, { name, label, selected, change, disabled = false, linkedId }) {
  return `<fieldset class="task-picker" ${disabled ? 'disabled' : ''}>
    <legend>${label}</legend>
    <div class="task-choices">${choices.map(task => {
      const subject = subjectOf(db, task.subjectId);
      return `<label class="task-choice">
        <input type="radio" name="${name}" value="${html(task.id)}" ${change ? `data-change="${change}"` : 'required'} ${selected === task.id ? 'checked' : ''}>
        ${dot(subject.color)}<span><strong>${html(task.title)}</strong><small>${html(subject.name)}${task.id === linkedId ? ' · linked to this session' : ''}</small></span>
      </label>`;
    }).join('')}</div>
  </fieldset>`;
}
const marks = { todo: '', progress: '△', done: '○', cancelled: '×', moved: icon('right', 24) };
const slotOrder = slot => (Number(slot) + 1080) % 1440;
const timeForSlot = slot => `${String(Math.floor(slot / 60) % 24).padStart(2, '0')}:${String(slot % 60).padStart(2, '0')}`;
const slotAt = (day, slot) => at(slot >= 1440 ? shift(day, 1) : day, timeForSlot(slot));
function subtractRanges(intervals, cuts) {
  return cuts.reduce((remaining, [from, to]) => remaining.flatMap(([start, end]) => {
    if (end <= from || start >= to) return [[start, end]];
    const parts = [];
    if (start < from) parts.push([start, from]);
    if (end > to) parts.push([to, end]);
    return parts;
  }), intervals);
}
function clearRecordedTime(db, ranges) {
  db.sessions = db.sessions.flatMap(session => {
    const intervals = subtractRanges(session.intervals, ranges);
    if (!intervals.length) return [];
    const ms = intervalTotal(intervals);
    return ms === session.ms ? [session] : [{ ...session, intervals, ms, start: intervals[0][0], end: intervals.at(-1)[1] }];
  });
}
const compactTime = ms => ms < 1000 ? '‹1s' :
  duration(ms, ms < minute).replace(' h', 'h').replace(' min', 'm').replace(' s', 's');

function taskRow(task, subject) {
  const [, label] = statuses[task.status];
  return `<div class="task-row" style="--subject:${subject.color}">
    <button class="task-open" data-action="task" ${idAttr(task.id)} ${task.day && !task.moved && task.status !== 'cancelled' ? 'data-quick-task' : ''}>
      <strong>${html(task.title)}</strong><small>${task.moved ? `moved · ${label} at the time` : label}</small>
      ${task.result && (pending(task) || task.moved) ? `<span class="task-result">${html(task.result)}</span>` : ''}
    </button>
    <div class="task-actions">
      ${task.moved ? `<span class="task-mark" aria-label="moved">${marks.moved}</span>` : `<button class="task-mark" data-action="task-status" ${idAttr(task.id)} aria-haspopup="dialog" aria-label="${html(task.title)}: ${label}. change result" title="task result">${marks[task.status]}</button>`}
    </div>
  </div>`;
}

function clockPanel(db, timerTask, readOnly) {
  const timer = db.timer;
  const task = timer && taskOf(db, timer.taskId);
  const paused = timer?.started === null;
  const choices = timerChoices(db);
  const selected = choices.some(t => t.id === timerTask) ? timerTask : '';
  return `<div class="timer-panel">
    ${timer ? `<p class="timer-task">${html(task.title)}<span class="sr-only"> · ${paused ? 'paused' : 'running'}</span></p>` :
      choices.length ? taskPicker(db, choices, { name: 'timer-task', label: 'today’s tasks', selected, change: 'timer-task', disabled: readOnly }) :
        empty('no unfinished tasks today', 'add a task to today’s sheet to start a session.')}
    <output id="timer-clock" class="${paused ? 'paused' : ''}" aria-label="active study duration">${timer ? clock(intervalTotal(openIntervals(timer))) : '00:00'}</output>
    <div class="timer-controls">
      ${timer ? `${readOnly ? '' : btn(paused ? 'start again' : 'pause', paused ? 'resume-timer' : 'pause-timer', 'data-variant="outline"')}${dark('stop!', 'finish-timer')}` :
        btn('start', 'start-timer', `data-variant="outline" aria-label="start timer" ${selected && !readOnly ? '' : 'disabled'}`)}
    </div>
    ${readOnly ? '<p class="muted">this account is read-only.</p>' : ''}
    ${!timer && !choices.length && !readOnly ? btn('open today’s sheet', 'timer-today') : ''}
  </div>`;
}

function timeGrid(db, day, entries, showSessions) {
  const order = Array.from({ length: 24 }, (_, i) => (i + 6) % 24);
  const active = new Set(entries.map(entry => entry.session.subjectId));
  const segments = Array.from({ length: 144 }, () => []);
  const subjects = new Map(db.subjects.map(subject => [subject.id, subject]));
  const tasks = new Map(db.tasks.map(task => [task.id, task]));
  // Map absolute timestamps to local wall-clock cells, including repeated hours.
  for (const entry of entries) {
    for (let cursor = entry.start; cursor < entry.end;) {
      const wall = new Date(cursor);
      const cell = wall.getHours() * 6 + Math.floor(wall.getMinutes() / 10);
      const offset = (wall.getMinutes() % 10 * minute + wall.getSeconds() * 1000 + wall.getMilliseconds()) / (10 * minute);
      const stop = Math.min(entry.end, cursor + Math.round((1 - offset) * 10 * minute));
      const height = (stop - cursor) / (10 * minute);
      segments[cell].push({ entry, offset, width: height, range: [cursor, stop] });
      cursor = stop;
    }
  }
  return `<aside class="time-side" aria-labelledby="grid-heading">
    <h2 id="grid-heading">study time</h2>
    <div class="timeline" aria-label="study time by hour for ${dateText(day)}">
      <div class="time-axis" aria-hidden="true"><span>00:00</span>${[10, 20, 30, 40, 50, 60].map(n => `<span>${n}</span>`).join('')}</div>
      ${order.map(hour => {
        const hourText = String(hour).padStart(2, '0') + ':00';
        const hourMinutes = hour * 60;
        const cells = Array.from({ length: 6 }, (_, index) => {
          const wallMinutes = hourMinutes + index * 10;
          const time = String(hour).padStart(2, '0') + ':' + String(index * 10).padStart(2, '0');
          const hits = segments[hour * 6 + index];
          const targets = [...new Set(hits.map(hit => hit.entry.session.id))];
          const action = targets.length > 1 ? 'cell-sessions' : targets.length ? 'manual-edit' : 'manual';
          const titles = hits.map(({ entry }) => subjects.get(entry.session.subjectId).name + ' · ' + tasks.get(entry.session.taskId).title);
          return `<button type="button" class="time-cell ${hits.length ? 'filled' : ''}" tabindex="${wallMinutes === 360 ? 0 : -1}"
            data-action="${action}" ${targets.length ? `${idAttr(targets.join(','))} data-ranges="${html(JSON.stringify(hits.map(hit => hit.range)))}"` : ''}
            data-slot="${wallMinutes}" title="${html(titles.join(' / ') || 'log time at ' + time)}" aria-label="${html(time + (hits.length ? ' · ' + titles.join(' / ') : ' · log time'))}">
            ${hits.map(({ entry, offset, width }) => `<i style="--subject:${subjects.get(entry.session.subjectId).color};left:${offset * 100}%;width:${width * 100}%"></i>`).join('')}
          </button>`;
        }).join('');
        return `<div class="time-row ${segments.slice(hour * 6, hour * 6 + 6).some(items => items.length) ? 'has-time' : ''}"><span>${hourText}</span>${cells}</div>`;
      }).join('')}
    </div>
    ${btn(icon('plus') + ' log time', 'manual', 'data-wide')}
    ${btn('select', 'start-cell-selection', `data-wide aria-pressed="false" aria-controls="cell-selection" ${entries.length ? '' : 'disabled'}`)}
    <p class="grid-help muted">hold a task to quick log. use select to clear several cells.</p>
    <details class="session-list" ${showSessions ? 'open' : ''}><summary>recorded sessions</summary>
      <div class="legend">${db.subjects.filter(s => active.has(s.id)).map(s => `<span>${dot(s.color)}${html(s.name)}</span>`).join('')}</div>
      ${entries.length ? [...groupSessions(entries)].map(([session, hits]) => {
        const subject = subjects.get(session.subjectId);
        return `<button class="record" data-action="manual-edit" ${idAttr(session.id)}>
          ${dot(subject.color)}<span><strong>${html(tasks.get(session.taskId).title)}</strong><small>${html(subject.name)} · ${sessionTimes(day, hits)}</small></span><b>${duration(sum(hits), true)}</b>
        </button>`;
      }).join('') : `<p class="muted">no time recorded yet.</p>`}
    </details>
  </aside>`;
}

const countdownLabel = days => days === 0 ? 'today' : days < 0 ?
  `${-days} ${days === -1 ? 'day' : 'days'} ago` : `${days} ${days === 1 ? 'day' : 'days'} left`;

export function renderNextEvent(db, today = dayKey()) {
  const upcoming = db.events.reduce((nearest, event) =>
    event.day >= today && (!nearest || event.day < nearest.day) ? event : nearest, null);
  if (!upcoming) return '';
  return `<button type="button" class="calendar-countdown" data-action="show-calendar-event" data-value="${html(upcoming.day)}">
    <strong class="next-event-time">${countdownLabel(dayDistance(today, upcoming.day))}${icon('right', 15)}</strong>
    <span class="next-event-title">${html(upcoming.title)}</span>
  </button>`;
}

export function renderToday(db, view) {
  const { day, showBacklog } = view;
  const today = dayKey();
  const tasks = db.tasks.map(task => taskContext(task, day)).filter(Boolean);
  const entries = sessionDays(db.sessions, day, shift(day, 1)).get(day) ?? [];
  const current = assigned(db, day);
  const notes = db.days[day] ?? {};
  const unscheduled = db.tasks.filter(t => t.day === null && pending(t));
  return `<div class="sheet daily-sheet">
    <header class="sheet-head">
      <div>
        <p class="eyebrow">${day === today ? 'today' : 'daily sheet'} <span>·</span> ${dateText(day, { weekday: 'long' })}</p>
        <div class="date-row">
          ${iconBtn('left', 'previous day', 'move-day', 'data-step="-1"')}
          <h1>${dateText(day)}</h1>
          ${iconBtn('right', 'next day', 'move-day', 'data-step="1"')}
          ${btn('choose date ' + icon('down', 15), 'date-picker')}
        </div>
      </div>
      <div class="study-total"><span class="muted">actual study time</span><strong>${duration(sum(entries), true)}</strong></div>
    </header>
    <div class="spread">
      <div class="page-left">
        <section class="task-area" aria-label="daily tasks">
          <div class="task-head"><span>subject</span><span>task / result</span></div>
          ${tasks.length ? db.subjects.map(subject => {
            const group = tasks.filter(task => task.subjectId === subject.id);
            return group.length ? `<div class="subject-group">
              <h3 style="--subject:${subject.color}">${html(subject.name)}</h3>
              <button class="group-add" data-action="task" data-subject="${subject.id}" aria-label="add task for ${html(subject.name)}">${icon('plus', 15)}</button>
              <div class="task-stack">${group.map(task => taskRow(task, subject)).join('')}</div>
            </div>` : '';
          }).join('') : empty('a clear page', 'add a task to plan this day.')}
          <div class="task-footer">${dark(icon('plus', 18), 'task', 'aria-label="add task" title="add task"')}
            <button type="button" class="text-button" data-action="subjects">subjects</button>
            <button type="button" class="text-button" data-action="backlog" aria-expanded="${showBacklog}">unscheduled${unscheduled.length ? ' · ' + unscheduled.length : ''}</button>
          </div>
          ${showBacklog ? `<div class="backlog"><h3>unscheduled tasks</h3>
            ${unscheduled.map(t => taskRow(t, subjectOf(db, t.subjectId))).join('') || empty('nothing unscheduled')}</div>` : ''}
        </section>
        <section class="notes-block">
          <label for="notes">notes</label>
          <textarea id="notes" data-day-field="notes" maxlength="4000" rows="2" placeholder="write a thought to keep...">${html(notes.notes)}</textarea>
          <span class="note-clip">${icon('clip', 23)}</span>
        </section>
        <section class="review-block">
          <label for="review">day review</label>
          <div class="review-field"><p class="muted">${duration(sum(entries), true)} studied · ${current.filter(t => t.status === 'done').length} done</p>
          <textarea id="review" data-day-field="review" maxlength="4000" rows="1" placeholder="what worked today?">${html(notes.review)}</textarea></div>
        </section>
      </div>
      ${timeGrid(db, day, entries, view.showSessions)}
    </div>
    <p class="sheet-footnote">your time and task results are saved separately</p>
  </div>`;
}

export function renderJournal(db, page) {
  const index = sessionDays(db.sessions);
  const days = new Set([...index.keys(), ...Object.keys(db.days)]);
  const today = dayKey();
  const tasksByDay = new Map();
  const tasksById = new Map(db.tasks.map(task => [task.id, task]));
  const subjects = new Map(db.subjects.map(subject => [subject.id, subject]));
  function addTask(day, task) {
    if (!day || day > today) return;
    days.add(day);
    if (!tasksByDay.has(day)) tasksByDay.set(day, []);
    tasksByDay.get(day).push(task);
  }
  for (const task of db.tasks) {
    addTask(task.status === 'done' ? task.completedDay ?? task.day : task.day, task);
    for (const entry of task.history) {
      if (entry.day !== task.day && entry.day !== task.completedDay) {
        addTask(entry.day, { ...task, day: entry.day, status: entry.status, result: entry.result, moved: true });
      }
    }
  }
  const ordered = [...days].sort().reverse();
  const size = 12;
  const recent = ordered.slice((page - 1) * size, page * size);
  return `<div class="sheet inner-sheet">
    <header class="view-head"><h1>journal</h1><p class="muted">open a daily sheet to revisit your tasks, time and notes.</p></header>
    ${recent.length ? `<div class="journal-days">${recent.map(day => {
      const entries = index.get(day) ?? [];
      const tasks = tasksByDay.get(day) ?? [];
      const listed = new Set(tasks.map(task => task.id));
      const records = db.days[day] ?? {};
      const taskRows = tasks.map(task => {
        const subject = subjects.get(task.subjectId);
        const time = sum(entries.filter(e => e.session.taskId === task.id));
        const label = task.moved ? 'moved' : statuses[task.status][1];
        const href = task.day ? `#today/${task.day}/${encodeURIComponent(task.id)}` : '#today/' + day;
        return `<a class="journal-entry" href="${href}">
          ${dot(subject.color)}<span><strong>${html(task.title)}</strong><small>${html(subject.name)} · ${label}</small>
          ${task.result ? `<small class="journal-result">${html(task.result)}</small>` : ''}</span>
          ${time ? `<span class="journal-time">${duration(time, true)}</span>` : ''}${icon('right', 16)}</a>`;
      });
      const sessionRows = [...groupSessions(entries)].filter(([session]) => !listed.has(session.taskId)).map(([session, hits]) => {
        const subject = subjects.get(session.subjectId);
        return linkDay(day, `${dot(subject.color)}<span><strong>${html(tasksById.get(session.taskId).title)}</strong>
          <small>${html(subject.name)} · ${sessionTimes(day, hits)}</small></span><span class="journal-time">${duration(sum(hits), true)}</span>`, 'journal-entry');
      });
      return `<section class="journal-day">
        <div class="section-top journal-date"><div><h2>${dateText(day)}</h2><p class="muted">${duration(sum(entries), true)} studied · ${tasks.filter(t => t.status === 'done' && !t.moved).length} done</p></div>
          ${linkDay(day, 'open sheet ' + icon('arrow', 15), 'button')}</div>
        ${[...taskRows, ...sessionRows].join('')}
        ${[['notes', 'notes'], ['review', 'day review']].filter(([key]) => records[key]?.trim()).map(([key, label]) =>
          `<div class="journal-entry journal-note">${icon('note', 16)}<span><strong>${label}</strong><small>${html(records[key])}</small></span></div>`).join('')}
      </section>`;
    }).join('')}</div>` : empty('no saved sheets', 'your sheets appear here after you add an entry.')}
    ${ordered.length > size ? `<div class="pagination">${btn('previous', 'journal-page', `data-step="-1" ${page <= 1 ? 'disabled' : ''}`)}<span>page ${page} of ${Math.ceil(ordered.length / size)}</span>${btn('next', 'journal-page', `data-step="1" ${page * size >= ordered.length ? 'disabled' : ''}`)}</div>` : ''}
  </div>`;
}

export function renderCalendar(db, view) {
  const { month, calendarDay, calendarMode, calendarExpanded } = view;
  const monthEnd = monthShift(month, 1);
  const weeksStart = weekStart(month);
  const count = Math.ceil(dayDistance(weeksStart, monthEnd) / 7) * 7;
  const index = sessionDays(db.sessions, weeksStart, shift(weeksStart, count));
  const monthTotal = [...index.entries()].filter(([day]) => day >= month && day < monthEnd).reduce((n, [, list]) => n + sum(list), 0);
  const tasks = assigned(db, calendarDay);
  const taskMode = calendarMode === 'tasks';
  const selectedWeekEnd = Math.floor(dayDistance(weeksStart, calendarDay) / 7) * 7 + 6;
  return `<div class="sheet inner-sheet calendar-sheet">
    <header class="view-head section-top"><h1>calendar</h1>
      <div class="segments" aria-label="calendar view">${['tasks', 'study time'].map(mode =>
        btn(mode, 'calendar-mode', `data-value="${mode}" aria-pressed="${calendarMode === mode}"`)).join('')}</div>
    </header>
    <div class="section-top calendar-head"><div class="date-row">
      ${iconBtn('left', 'previous month', 'move-month', 'data-step="-1"')}<h2>${dateText(month, { month: 'long', year: 'numeric' })}</h2>${iconBtn('right', 'next month', 'move-month', 'data-step="1"')}
    </div>${calendarMode === 'study time' ? `<span class="muted">month total <strong>${duration(monthTotal, true)}</strong></span>` : `<div class="next-event-slot">${renderNextEvent(db)}</div>`}</div>
    <div class="calendar-grid">
      ${['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map(label => `<span class="weekday">${label}</span>`).join('')}
      ${Array.from({ length: count }, (_, i) => {
        const day = shift(weeksStart, i);
        const outside = day < month || day >= monthEnd;
        const time = sum(index.get(day) ?? []);
        const daily = assigned(db, day);
        const expanded = day === calendarDay && calendarExpanded;
        return `<button type="button" class="calendar-cell ${outside ? 'outside' : ''}" aria-label="${dateText(day)} · ${taskMode ? daily.length + ' tasks' : duration(time, true)}" aria-expanded="${expanded}" ${expanded ? 'aria-controls="calendar-day-tasks"' : ''} aria-pressed="${day === calendarDay}" tabindex="${day === calendarDay ? 0 : -1}" ${day === dayKey() ? 'aria-current="date"' : ''} data-action="select-calendar-day" data-value="${day}">
          <span class="day-number">${Number(day.slice(-2))}</span>
          ${!taskMode && time ? `<span class="daily-duration">${duration(time, true)}</span><span class="duration-compact">${compactTime(time)}</span>` : ''}
          ${taskMode && daily.length ? `<span class="calendar-task-titles">${daily.slice(0, 2).map(task => `<span class="calendar-task">${dot(subjectOf(db, task.subjectId).color)}<span>${html(task.title)}</span></span>`).join('')}${daily.length > 2 ? `<small>+${daily.length - 2} more</small>` : ''}</span>
            <span class="calendar-task-count">${dot(subjectOf(db, daily[0].subjectId).color)} ${daily.length}</span>` : ''}
        </button>${calendarExpanded && i === selectedWeekEnd ? calendarPreview(db, calendarDay, tasks, index.get(calendarDay) ?? [], taskMode) : ''}`;
      }).join('')}
    </div>
    ${calendarExpanded ? '' : `<section class="calendar-detail">
      <div class="section-top"><div><h2>${dateText(calendarDay)}</h2><p class="muted">${duration(sum(index.get(calendarDay) ?? []), true)} studied · ${tasks.length} assigned</p></div>
      ${linkDay(calendarDay, 'open sheet ' + icon('arrow', 16), 'button dark')}</div>
    </section>`}
  </div>`;
}

function calendarPreview(db, day, tasks, entries, taskMode) {
  const events = taskMode ? db.events.filter(event => event.day === day) : [];
  const eventRows = events.map(event => `<a class="calendar-task-row" href="#d-day">
    <span><strong>${html(event.title)}</strong><small>d-day</small></span>${icon('right', 19)}
  </a>`).join('');
  const rows = tasks.map(task => {
    const subject = subjectOf(db, task.subjectId);
    const hits = entries.filter(entry => entry.session.taskId === task.id);
    const recorded = hits.length === 1 ? sessionTimes(day, hits) : hits.length ? duration(sum(hits), true) + ' recorded' : '';
    return `<a class="calendar-task-row" href="#today/${day}/${encodeURIComponent(task.id)}">
      ${dot(subject.color)}<span><strong>${html(task.title)}</strong><small>${html(subject.name)} · ${recorded || statuses[task.status][1]}</small></span>${icon('right', 19)}
    </a>`;
  }).join('');
  return `<div class="calendar-expansion" data-week="${weekStart(day)}">
  <section class="calendar-task-window" id="calendar-day-tasks" aria-label="tasks for ${dateText(day)}">
    <div class="calendar-window-date"><h3>${dateText(day, { weekday: 'long', month: 'long', day: 'numeric' })}</h3>
      <span>${duration(sum(entries), true)} studied</span></div>
    ${eventRows}
    ${rows || (!events.length ? '<p class="calendar-no-tasks">no tasks scheduled for this date.</p>' : '')}
    <div class="calendar-window-footer">${linkDay(day, 'open daily sheet ' + icon('arrow', 16), 'button dark')}</div>
  </section></div>`;
}

function animateCalendarHeight(panel, from, to, { closing = false, firstOpen = false } = {}) {
  return panel.animate([
    { height: `${from}px`, opacity: firstOpen ? .68 : closing ? 1 : .86 },
    { height: `${to}px`, opacity: closing ? .64 : 1 },
  ], {
    duration: closing ? 260 : 370,
    easing: closing ? 'cubic-bezier(.42, 0, .66, 1)' : 'cubic-bezier(.22, 1, .36, 1)',
    fill: closing ? 'forwards' : 'none',
  });
}

export function renderEvents(db) {
  const today = dayKey();
  const events = [...db.events].sort((a, b) => Number(a.day < today) - Number(b.day < today) || (a.day < today ? b.day.localeCompare(a.day) : a.day.localeCompare(b.day)));
  return `<div class="sheet inner-sheet">
    <header class="view-head section-top"><div><h1>d-day</h1><p class="muted">count down to exams, deadlines and other important dates.</p></div>${dark(icon('plus') + ' add event', 'event')}</header>
    ${events.length ? `<div class="event-list">${events.map(event => `<article class="event-row">
      <div class="countdown">${countdownLabel(dayDistance(today, event.day))}</div>
      <div class="event-details"><h2>${html(event.title)}</h2><p class="muted">${dateText(event.day)}</p>${event.note ? `<p>${html(event.note)}</p>` : ''}</div>
      ${iconBtn('edit', 'edit ' + event.title, 'event', idAttr(event.id))}
    </article>`).join('')}</div>` : empty('no events yet', 'add a date you want to count down to.')}
  </div>`;
}

export function plannerActions(ctx) {
  const { get, save, modal, confirm, notify, render, go, view, isSuspended, paintQuickLog, paintCellSelection, stopCellSelection, closeModal } = ctx;
  function subjectValues(db, name, color, id) {
    name = required(name, 'a subject name');
    if (db.subjects.some(s => s.id !== id && s.name.toLowerCase() === name.toLowerCase())) throw Error('a subject with this name already exists.');
    return { name, color };
  }

  function taskForm(id, subject) {
    const db = get();
    const existing = taskOf(db, id);
    const originalDay = existing?.day;
    const lockedSubject = existing && (db.sessions.some(s => s.taskId === id) || db.timer?.taskId === id);
    const subjects = db.subjects.map(s => [s.id, s.name]);
    modal(existing ? 'edit task' : 'add task',
      formInput('title', 'task name', existing?.title, 'required maxlength="160"') +
      `<div class="task-subject-field"><div id="existing-task-subject">${formSelect('subject', 'subject', subjects, existing?.subjectId ?? subject, lockedSubject ? 'disabled' : 'required')}</div>
      ${lockedSubject ? '' : `<fieldset id="new-task-subject" class="inline-subject" hidden disabled>
        <legend>new subject</legend>
        ${formInput('new-subject-name', 'subject name', '', 'required maxlength="70"')}
        ${formColor('new-subject-color', 'subject color', colors[subjects.length % colors.length])}
      </fieldset>
      ${btn('add subject', 'toggle-task-subject', 'aria-expanded="false" aria-controls="new-task-subject"')}`}
      </div>` +
      formInput('day', 'assigned date', existing ? originalDay : view.day, 'type="date"') +
      `<p class="form-help">leave the date empty to keep the task unscheduled. changing a date keeps the earlier sheet and recorded time.</p>` +
      formSelect('status', 'status', Object.entries(statuses).map(([key, [, label]]) => [key, label]), existing?.status ?? 'todo') +
      formText('result', 'result or progress', existing?.result, 'maxlength="1000"'),
      values => {
        const task = existing ?? { id: uid(), history: [], day: null, status: 'todo', result: '' };
        const date = clean(values.day) || null;
        if (date && !isoDate(date)) throw Error('choose a valid date.');
        const title = required(values.title, 'a task name');
        const newSubject = values['new-subject-name'] !== undefined
          ? { id: uid(), ...subjectValues(db, values['new-subject-name'], values['new-subject-color']) } : null;
        const subjectId = newSubject?.id ?? values.subject ?? existing?.subjectId;
        if (!newSubject && !subjectOf(db, subjectId)) throw Error('choose a subject.');
        if (existing) reassign(task, date);
        else task.day = date;
        Object.assign(task, { title, subjectId, result: clean(values.result) });
        setTaskStatus(task, values.status);
        if (newSubject) db.subjects.push(newSubject);
        if (!existing) db.tasks.push(task);
        save(existing && date !== originalDay ? 'task rescheduled.' : existing ? 'task updated.' : 'task added.');
      }, {
        extra: (existing && pending(existing) ? btn('move task', 'move-task', idAttr(id)) : '') +
          (existing && existing.day === view.day && existing.status !== 'cancelled' ? btn('quick log', 'quick-log-task', idAttr(id)) : ''),
      });
  }
  function statusMenu(id) {
    const task = taskOf(get(), id);
    const statusButton = (status, label) => `<button type="button" class="result-choice" data-action="save-task-status" ${idAttr(id)} data-value="${status}">
      <span class="task-mark">${marks[status]}</span>${label}</button>`;
    modal('task result', `<div class="result-menu">${statusButton('done', 'done')}${statusButton('progress', 'partially done')}
      ${pending(task) ? `<button type="button" class="result-choice" data-action="move-task" ${idAttr(id)}>
        <span class="task-mark">${marks.moved}</span>continue on another day</button>` : ''}
      </div><p class="form-help">time stays on the day it was recorded</p>
      <div class="result-secondary">${statusButton('todo', 'not started')}${statusButton('cancelled', 'cancelled')}</div>`,
    null, { variant: 'result' });
  }
  function saveStatus(id, status) {
    const task = taskOf(get(), id);
    if (status !== 'progress') return saveResult(task, status);
    modal('partially done', `<p class="form-context">${html(task.title)}</p>` +
      formText('result', 'partial result · optional', task.result, 'maxlength="1000"'), values => {
      task.result = clean(values.result);
      saveResult(task, status);
    });
  }
  function saveResult(task, status) {
    setTaskStatus(task, status);
    save('result saved.');
    document.querySelector('#dialog').close();
  }
  function moveForm(id) {
    const task = taskOf(get(), id);
    modal('continue this task', `<p class="form-context">${html(task.title)}</p>` +
      formText('result', 'partial result · optional', task.result, 'maxlength="1000"') +
      `<div class="move-options">${btn('tomorrow', 'move-quick', 'data-value="tomorrow"')}
      ${btn('choose date', 'show-move-date')}${btn('leave unscheduled', 'move-quick', 'data-value="unscheduled"')}</div>
      <div id="move-date" hidden>${formInput('day', 'new date', shift(view.day, 1), 'type="date"')}</div>
      <p class="form-help">time stays on the day it was recorded. this remains the same task.</p>`, (values, form, submitter) => {
      const date = submitter?.value === 'tomorrow' ? shift(dayKey(), 1) : submitter?.value === 'unscheduled' ? null : clean(values.day) || null;
      if (!submitter?.value && (form.querySelector('#move-date').hidden || !date)) throw Error('choose a new date.');
      if (date && !isoDate(date)) throw Error('choose a valid date.');
      task.result = clean(values.result);
      if (task.result && task.status === 'todo') task.status = 'progress';
      reassign(task, date);
      save(date ? 'task moved to ' + shortDate(date) + '.' : 'task is now unscheduled.');
    }, { submit: 'move task', hideSubmit: true });
  }
  function subjectForm(id) {
    const db = get();
    const subject = subjectOf(db, id);
    modal(subject ? 'edit subject' : 'add subject', formInput('name', 'subject name', subject?.name, 'required maxlength="70"') +
      formColor('color', 'subject color', subject?.color ?? colors[db.subjects.length % colors.length]), values => {
      const fields = subjectValues(db, values.name, values.color, id);
      if (subject) Object.assign(subject, fields);
      else db.subjects.push({ id: uid(), ...fields });
      save(subject ? 'subject updated.' : 'subject added.');
    });
  }

  function clearCellButton(ranges) {
    return btn('clear this cell', 'clear-cell', `data-ranges="${html(ranges)}"`);
  }
  function manualForm(id, slot, rangeEnd, cellRanges) {
    const db = get();
    const session = db.sessions.find(s => s.id === id);
    const initial = slot !== undefined ? Number(slot) : 18 * 60;
    const last = rangeEnd ?? initial + 10;
    const start = slotAt(view.day, initial);
    const end = slotAt(view.day, last);
    const tasks = assigned(db, view.day).filter(task => task.status !== 'cancelled');
    const linked = session && !tasks.some(task => task.id === session.taskId) ? taskOf(db, session.taskId) : null;
    if (linked) tasks.unshift(linked);
    if (!tasks.length) {
      modal('log time', empty('no tasks on this sheet', 'add a task to this date before recording time.'), null, { extra: dark('add task', 'task') });
      return;
    }
    const preferred = session?.taskId ?? tasks.find(pending)?.id ?? tasks[0].id;
    const intervals = session?.intervals ?? [[start, end]];
    modal(session ? 'edit recorded session' : 'log time',
      taskPicker(db, tasks, { name: 'task', label: view.day === dayKey() ? 'today’s tasks' : 'tasks for ' + shortDate(view.day), selected: preferred, linkedId: linked?.id }) +
      `<p class="form-help">enter local start and end times. add multiple intervals to record breaks or use a next-day end time for midnight.</p>
      <div id="intervals">${intervals.map(([left, right], index) => intervalFields(index, left, right)).join('')}</div>
      ${btn(icon('plus', 15) + ' add interval', 'add-interval')}`,
      (values, form) => {
        const task = tasks.find(item => item.id === values.task);
        if (!task) throw Error('choose a task.');
        // Keep subsecond timestamps when an existing interval is left untouched.
        const pairs = [...form.querySelectorAll('.interval-fields')].map(row =>
          [...row.querySelectorAll('input')].map(input => {
            const original = input.dataset.original;
            return original && Date.parse(input.value) === Date.parse(inputTime(Number(original))) ? Number(original) : Date.parse(input.value);
          }));
        if (pairs.some(([left, right]) => !Number.isFinite(left) || !Number.isFinite(right) || right <= left)) throw Error('each end must be after its start.');
        if (pairs.some(([left, right]) => right - left > 31 * 86400000)) throw Error('split intervals longer than 31 days.');
        pairs.sort((a, b) => a[0] - b[0]);
        if (pairs.some(([left], i) => i > 0 && pairs[i - 1][1] > left) || overlap(db, pairs, session?.id) ||
          db.timer && openIntervals(db.timer).some(([a, b]) => pairs.some(([c, d]) => a < d && c < b))) {
          throw Error('this time overlaps another study interval. adjust the start or end.');
        }
        const updated = sessionRecord(session?.id ?? uid(), task, pairs);
        if (session) Object.assign(session, updated);
        else db.sessions.push(updated);
        save(session ? 'session updated.' : 'time recorded.');
      }, { variant: 'session', focus: 'input[name="task"]:checked',
        extra: (cellRanges ? clearCellButton(cellRanges) : '') + (session ? btn('delete session', 'delete-session', idAttr(session.id)) : '') });
  }
  function intervalFields(index, start, end) {
    const attrs = ms => `type="datetime-local" step="1" required${ms === undefined ? '' : ` data-original="${ms}"`}`;
    return `<div class="interval-fields">
      ${formInput('start-' + index, 'start', start === undefined ? '' : inputTime(start), attrs(start))}
      ${formInput('end-' + index, 'end', end === undefined ? '' : inputTime(end), attrs(end))}
      ${iconBtn('close', 'remove interval', 'remove-interval')}
    </div>`;
  }
  function timerStart() {
    const db = get();
    if (db.timer) return notify('a session is already open.');
    const task = timerChoices(db).find(t => t.id === view.timerTask);
    if (!task) return showTimer();
    db.timer = { taskId: task.id, started: Date.now(), intervals: [] };
    if (save('timer started.')) showTimer('pause-timer');
  }
  function quickLog(start, end) {
    const db = get();
    const task = assigned(db, view.day).find(item => item.id === view.quickTask && item.status !== 'cancelled');
    if (!task || isSuspended()) return;
    const from = slotAt(view.day, start);
    const to = slotAt(view.day, end);
    if (to <= from) return notify('this time range is unavailable.');
    const booked = db.sessions.flatMap(session => session.intervals);
    if (db.timer) booked.push(...openIntervals(db.timer));
    const intervals = subtractRanges([[from, to]], booked);
    if (!intervals.length) return notify('this time is already recorded.');
    db.sessions.push(sessionRecord(uid(), task, intervals));
    save(`${duration(intervalTotal(intervals), true)} recorded.`);
  }
  function showTimer(focusAction) {
    modal('study timer', clockPanel(get(), view.timerTask, isSuspended()), null, {
      variant: 'timer', compact: true, focus: focusAction ? `[data-action="${focusAction}"]` : undefined,
    });
  }
  function timerFinish() {
    const db = get();
    if (!db.timer) return;
    const now = Date.now();
    const intervals = openIntervals(db.timer, now);
    if (!intervals.length) return notify('let the timer run before finishing.');
    if (overlap(db, intervals)) {
      modal('finish study session', '<p>part of the session overlaps recorded time. close this dialog and edit the overlapping record, or discard the timer.</p>', null,
        { extra: btn('discard timer', 'discard-timer') });
      return;
    }
    const task = taskOf(db, db.timer.taskId);
    db.sessions.push(sessionRecord(uid(), task, intervals));
    db.timer = null;
    if (save('session saved. update the task result separately.')) closeModal();
  }
  function selectCalendarDate(day, preview, keepOpen = false) {
    const sameDay = day === view.calendarDay;
    const panel = document.querySelector('.calendar-expansion');
    const animate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const height = panel?.getBoundingClientRect().height ?? 0;
    view.calendarExpanded = preview ? keepOpen || !sameDay || !view.calendarExpanded : view.calendarExpanded;
    view.calendarDay = day;
    view.month = day.slice(0, 7) + '-01';
    if (animate && preview && panel && !view.calendarExpanded) {
      const selected = document.querySelector('.calendar-cell[aria-pressed="true"]');
      selected?.setAttribute('aria-expanded', 'false');
      selected?.removeAttribute('aria-controls');
      panel.inert = true;
      panel.getAnimations().forEach(animation => animation.cancel());
      animateCalendarHeight(panel, height, 0, { closing: true }).finished.then(() => {
        if (panel.isConnected && !view.calendarExpanded) render('select-calendar-day', day);
      }, () => {});
      return;
    }
    render('select-calendar-day', day);
    if (animate && view.calendarExpanded) {
      const next = document.querySelector('.calendar-expansion');
      if (!next) return;
      const sameWeek = panel?.dataset.week === next.dataset.week;
      if (preview || sameWeek) animateCalendarHeight(next, sameWeek ? height : 0, next.getBoundingClientRect().height,
        { firstOpen: !sameWeek });
    }
  }
  return {
    task: el => taskForm(el.dataset.id, el.dataset.subject),
    'subject-color': el => el.parentElement.style.setProperty('--swatch', el.value),
    'toggle-task-subject': el => {
      const draft = el.form.querySelector('#new-task-subject');
      const existing = el.form.querySelector('#existing-task-subject');
      const show = draft.hidden;
      draft.hidden = draft.disabled = !show;
      existing.hidden = existing.querySelector('select').disabled = show;
      el.textContent = show ? 'use existing subject' : 'add subject';
      el.setAttribute('aria-expanded', String(show));
      el.form.querySelector('#form-error').hidden = true;
      (show ? draft.querySelector('input') : existing.querySelector('select')).focus();
    },
    'task-status': el => statusMenu(el.dataset.id),
    'save-task-status': el => saveStatus(el.dataset.id, el.dataset.value),
    'move-task': el => moveForm(el.dataset.id),
    'show-move-date': el => {
      el.form.querySelector('#move-date').hidden = false;
      el.form.querySelector('#dialog-submit').hidden = false;
      el.form.querySelector('[name="day"]').focus();
    },
    'move-quick': el => {
      const submit = el.form.querySelector('#dialog-submit');
      submit.value = el.dataset.value;
      try { el.form.requestSubmit(submit); } finally { submit.value = ''; }
    },
    'move-day': el => go('today/' + shift(view.day, Number(el.dataset.step))),
    'date-picker': () => modal('choose date', formInput('day', 'calendar date', view.day, 'type="date" required'), values => {
      if (!isoDate(values.day)) throw Error('choose a valid date.');
      go('today/' + values.day);
    }, { submit: 'open sheet' }),
    subjects: () => modal('subjects', `<div class="dialog-list">${get().subjects.map(s => `<div class="simple-row">${dot(s.color)}<span>${html(s.name)}</span>${iconBtn('edit', 'edit ' + s.name, 'edit-subject', idAttr(s.id))}</div>`).join('')}</div>`,
      null, { extra: dark(icon('plus') + ' add subject', 'edit-subject') }),
    'edit-subject': el => subjectForm(el.dataset.id),
    backlog: () => { view.showBacklog = !view.showBacklog; render('backlog'); },
    'journal-page': el => { view.journalPage += Number(el.dataset.step); render('journal-page'); },
    'calendar-mode': el => { view.calendarMode = el.dataset.value; render('calendar-mode', el.dataset.value); },
    'move-month': el => { view.month = monthShift(view.month, Number(el.dataset.step)); view.calendarDay = view.month; view.calendarExpanded = false; render('move-month', el.dataset.step); },
    'focus-calendar-day': day => selectCalendarDate(day, false),
    'select-calendar-day': el => selectCalendarDate(el.dataset.value, true),
    'show-calendar-event': el => {
      selectCalendarDate(el.dataset.value, true, true);
      document.querySelector('.calendar-cell[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
    },
    manual: el => manualForm(undefined, el.dataset.slot),
    'manual-range': (start, end) => manualForm(undefined, start, end),
    'manual-edit': el => manualForm(el.dataset.id, undefined, undefined, el.dataset.ranges),
    'quick-log-task': el => {
      stopCellSelection();
      view.quickTask = el.dataset.id;
      if (el.closest('dialog')) closeModal();
      paintQuickLog();
    },
    'quick-log-range': quickLog,
    'quick-log-cell': el => quickLog(Number(el.dataset.slot), Number(el.dataset.slot) + 10),
    'toggle-grid-cell': el => {
      if (!el.dataset.ranges) return;
      const { slot } = el.dataset;
      if (!view.selectedCells.delete(slot)) view.selectedCells.add(slot);
      paintCellSelection();
    },
    'select-grid-range': (start, end) => {
      const left = slotOrder(start);
      const right = left + end - start;
      for (const cell of document.querySelectorAll('.time-cell.filled')) {
        const position = slotOrder(cell.dataset.slot);
        if (position >= left && position < right) view.selectedCells.add(cell.dataset.slot);
      }
      paintCellSelection();
    },
    'clear-selected-cells': () => {
      const count = view.selectedCells.size;
      if (!count) return;
      const label = count === 1 ? '1 cell' : `${count} cells`;
      confirm(`clear ${label}?`, 'only the recorded time inside the selected cells will be removed.', () => {
        const ranges = [...document.querySelectorAll('.time-cell.filled[aria-pressed="true"]')]
          .flatMap(cell => JSON.parse(cell.dataset.ranges));
        clearRecordedTime(get(), ranges);
        stopCellSelection();
        save(`${label} cleared.`);
      }, 'clear selected');
    },
    'cell-sessions': el => {
      const db = get();
      const ids = el.dataset.id.split(',');
      const labels = ids.map(id => {
        const session = db.sessions.find(s => s.id === id);
        const task = taskOf(db, session.taskId);
        return `<div class="cell-session">${btn(html(task.title) + ' · ' + duration(session.ms, true), 'manual-edit', idAttr(id))}</div>`;
      });
      modal('recorded sessions in this cell', labels.join(''), null,
        { extra: clearCellButton(el.dataset.ranges) + btn('log another session', 'manual', `data-slot="${el.dataset.slot}"`) });
    },
    'add-interval': () => {
      const list = document.querySelector('#intervals');
      list.insertAdjacentHTML('beforeend', intervalFields(uid()));
      list.lastElementChild.querySelector('input').focus();
    },
    'remove-interval': el => {
      if (document.querySelectorAll('.interval-fields').length === 1) {
        const error = document.querySelector('#form-error');
        error.hidden = false;
        error.textContent = 'keep at least one interval.';
        return;
      }
      el.closest('.interval-fields').remove();
      document.querySelector('[data-action="add-interval"]').focus();
    },
    'delete-session': el => confirm('delete this session?', 'its active time will be removed from the sheet, calendar and insights. the task and its result stay saved.', () => {
      const db = get();
      db.sessions = db.sessions.filter(s => s.id !== el.dataset.id);
      save('session deleted.');
    }, 'delete session'),
    'clear-cell': el => confirm('clear this cell?', 'only the recorded time inside this cell will be removed.', () => {
      clearRecordedTime(get(), JSON.parse(el.dataset.ranges));
      save('cell cleared.');
    }, 'clear this cell'),
    'open-timer': () => showTimer(),
    'timer-today': () => { closeModal(); go('today'); },
    'timer-task': el => {
      view.timerTask = el.value;
      document.querySelector('[data-action="start-timer"]').disabled = !el.value;
    },
    'start-timer': timerStart,
    'pause-timer': () => {
      const timer = get().timer;
      if (!timer || timer.started === null) return;
      timer.intervals = openIntervals(timer);
      timer.started = null;
      if (save('timer paused.')) showTimer('resume-timer');
    },
    'resume-timer': () => {
      const timer = get().timer;
      if (!timer || timer.started !== null) return;
      timer.started = Date.now();
      if (save('timer resumed.')) showTimer('pause-timer');
    },
    'finish-timer': timerFinish,
    'discard-timer': () => confirm('discard timer?', 'all active time from this running session will be lost.', () => {
      get().timer = null;
      save('timer discarded.');
    }, 'discard timer'),
    event: el => {
      const db = get();
      const existing = db.events.find(e => e.id === el.dataset.id);
      modal(existing ? 'edit event' : 'add event', formInput('title', 'event name', existing?.title, 'required maxlength="160"') +
        formInput('date', 'event date', existing?.day ?? dayKey(), 'type="date" required') +
        formText('note', 'event note', existing?.note, 'maxlength="1000"'), values => {
        if (!isoDate(values.date)) throw Error('choose a valid date.');
        const fields = { title: required(values.title, 'an event name'), day: values.date, note: clean(values.note) };
        if (existing) Object.assign(existing, fields);
        else db.events.push({ id: uid(), ...fields });
        save(existing ? 'event updated.' : 'event added.');
      }, { extra: existing ? btn('delete event', 'delete-event', idAttr(existing.id)) : '' });
    },
    'delete-event': el => confirm('delete this event?', 'the countdown and event note will be removed.', () => {
      const db = get();
      db.events = db.events.filter(e => e.id !== el.dataset.id);
      save('event deleted.');
    }, 'delete event'),
  };
}

export function bindTimeGrid(main, openRange, quickMode) {
  let drag;
  let preventClick = false;
  const cellAt = event => document.elementFromPoint(event.clientX, event.clientY)?.closest('.time-cell');
  const cellsIn = grid => [...grid.querySelectorAll('.time-cell')];
  function clear() {
    drag?.grid.querySelectorAll('.in-range').forEach(cell => cell.classList.remove('in-range'));
    drag = undefined;
  }
  main.addEventListener('pointerdown', event => {
    preventClick = false;
    const cell = event.target.closest('.time-cell');
    if ((event.pointerType !== 'mouse' && !(quickMode() && event.pointerType === 'touch')) || event.button !== 0 || !cell || cell.disabled) return;
    drag = { grid: cell.closest('.timeline'), pointer: event.pointerId, first: cell, last: cell, moved: false };
  });
  document.addEventListener('pointermove', event => {
    if (drag?.pointer !== event.pointerId) return;
    const cell = cellAt(event);
    if (!cell || !drag.grid.contains(cell) || cell === drag.last) return;
    drag.last = cell;
    drag.moved = true;
    const bounds = [slotOrder(drag.first.dataset.slot), slotOrder(cell.dataset.slot)].sort((a, b) => a - b);
    cellsIn(drag.grid).forEach(item => {
      const position = slotOrder(item.dataset.slot);
      item.classList.toggle('in-range', position >= bounds[0] && position <= bounds[1]);
    });
  });
  document.addEventListener('pointerup', event => {
    if (drag?.pointer !== event.pointerId) return;
    const { grid, first, last, moved } = drag;
    clear();
    if (!moved) return;
    preventClick = true;
    if (!grid.contains(cellAt(event)) || first === last) return;
    const [start, end] = [Number(first.dataset.slot), Number(last.dataset.slot)].sort((a, b) => slotOrder(a) - slotOrder(b));
    openRange(start, end + 10 + (end < start ? 1440 : 0));
  });
  document.addEventListener('pointercancel', clear);
  window.addEventListener('blur', clear);
  main.addEventListener('click', event => {
    if (!preventClick || event.detail === 0 || !event.target.closest('.time-cell')) return;
    preventClick = false;
    event.stopPropagation();
  }, true);
  main.addEventListener('keydown', event => {
    const cell = event.target.closest('.time-cell');
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -6, ArrowDown: 6 }[event.key];
    if (!cell || !step) return;
    event.preventDefault();
    const cells = cellsIn(cell.closest('.timeline'));
    const next = cells[cells.indexOf(cell) + step];
    if (!next) return;
    cells.find(item => item.tabIndex === 0)?.setAttribute('tabindex', '-1');
    next.tabIndex = 0;
    next.focus();
  });
}

export function bindTaskHold(main, select, logCell) {
  let hold;
  let suppressClick = false;
  function clear() {
    if (hold) clearTimeout(hold.timer);
    hold = undefined;
  }
  main.addEventListener('pointerdown', event => {
    suppressClick = false;
    const row = event.target.closest('[data-quick-task]');
    if (!row || row.disabled || !event.isPrimary || event.button !== 0) return;
    hold = { pointer: event.pointerId, x: event.clientX, y: event.clientY, active: false, timer: setTimeout(() => {
      if (!row.isConnected) return clear();
      hold.active = true;
      suppressClick = true;
      select(row);
    }, 420) };
  });
  document.addEventListener('pointermove', event => {
    if (hold?.pointer !== event.pointerId || hold.active) return;
    if (Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 10) clear();
  });
  document.addEventListener('pointerup', event => {
    if (hold?.pointer !== event.pointerId) return;
    const cell = hold.active && event.pointerType === 'mouse' &&
      document.elementFromPoint(event.clientX, event.clientY)?.closest('.time-cell');
    clear();
    if (cell && !cell.disabled) logCell(cell);
  });
  document.addEventListener('pointercancel', clear);
  window.addEventListener('blur', clear);
  main.addEventListener('contextmenu', event => {
    if (event.target.closest('[data-quick-task]') && hold) event.preventDefault();
  });
  main.addEventListener('click', event => {
    if (!suppressClick || !event.detail || !event.target.closest('.task-open, .time-cell')) return;
    suppressClick = false;
    event.stopPropagation();
  }, true);
}
