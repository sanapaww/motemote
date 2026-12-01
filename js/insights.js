import { dateText, dayDistance, dayKey, duration, groupSessions, minute, monthShift, pending, sessionDays, sessionTimes, shift, statuses, sum } from './model.js';
import { btn, dot, empty, html, icon, iconBtn, linkDay, options } from './ui.js';

const periods = { day: 'day', week: 'week', month: 'month', history: 'history' };
const daysByPeriod = { day: 1, week: 7, month: 30 };
const short = day => dateText(day, { month: 'short', day: 'numeric' });
const shortMonth = day => dateText(day, { month: 'short' });
const rangeLabel = (from, until) => shift(until, -1) === from ? short(from) : `${short(from)} – ${short(shift(until, -1))}`;
const datesBetween = (from, until) => Array.from({ length: dayDistance(from, until) }, (_, i) => shift(from, i));

export function windowFor(view) {
  const { period, offset } = view;
  const today = dayKey();
  if (period === 'history') {
    const nextMonth = monthShift(today, offset * 12 + 1);
    return { from: monthShift(nextMonth, -12), until: offset ? nextMonth : shift(today, 1) };
  }
  const count = daysByPeriod[period];
  const until = shift(today, offset * count + 1);
  return { from: shift(until, -count), until };
}
function bucketsFor(period, from, until) {
  if (period === 'history') {
    const months = [];
    for (let start = from; start < until; start = monthShift(start, 1)) {
      const next = monthShift(start, 1);
      months.push({ start, stop: next < until ? next : until, label: shortMonth(start), title: dateText(start, { month: 'long', year: 'numeric' }) });
    }
    return months;
  }
  if (period === 'day') return [{ start: from, stop: until, label: short(from), title: dateText(from) }];
  const size = period === 'month' ? 5 : 1;
  return datesBetween(from, until).filter((_, i) => i % size === 0).map(start => {
    const next = shift(start, size);
    const stop = next < until ? next : until;
    return { start, stop, label: period === 'week' ? dateText(start, { weekday: 'short' }) : short(start), title: rangeLabel(start, stop) };
  });
}
function scale(peak) {
  const target = Math.max(peak / minute, 5) / 4;
  const step = 10 ** Math.floor(Math.log10(target));
  return ([1, 2, 2.5, 5, 10].find(factor => factor * step >= target) ?? 10) * step * 4;
}
function chart(buckets, selected, period) {
  const max = scale(Math.max(...buckets.map(b => b.ms), 0));
  const labels = [1, .75, .5, .25, 0].map(f => (max * f).toLocaleString('en-US', { maximumFractionDigits: 2 }));
  return `<div class="chart-frame">
    <span class="chart-unit muted">minutes</span>
    <div class="chart" style="--buckets:${buckets.length}">
      <div class="chart-axis" aria-hidden="true">${labels.map(label => `<span>${label}</span>`).join('')}</div>
      <div class="chart-body" aria-label="study time by ${period === 'history' ? 'month' : period === 'month' ? 'five-day group' : 'day'}">
        <div class="chart-lines" aria-hidden="true">${labels.map(() => '<i></i>').join('')}</div>
        ${buckets.map((bucket, i) => `<button type="button" class="chart-column" data-action="insight-bucket" data-value="${bucket.start}" aria-pressed="${bucket.start === selected}"
          aria-label="${bucket.title}: ${duration(bucket.ms, true)}" title="${bucket.title} · ${duration(bucket.ms, true)}">
          <span class="chart-bar" style="--amount:${bucket.ms / minute / max * 100}%"></span>
          <span class="chart-tick ${period === 'history' && i % 2 ? 'optional-tick' : ''}">${bucket.label}</span>
        </button>`).join('')}
      </div>
    </div>
  </div>`;
}
function detail(db, index, activeBucket, view) {
  const dates = datesBetween(activeBucket.start, activeBucket.stop);
  const studyDays = dates.filter(day => index.has(day));
  const day = dates.includes(view.detailDay) ? view.detailDay : (studyDays.at(-1) ?? dates.at(-1));
  const entries = index.get(day) ?? [];
  const taskMap = new Map(db.tasks.map(task => [task.id, task]));
  const subjects = new Map(db.subjects.map(subject => [subject.id, subject]));
  const sessions = [...groupSessions(entries)];
  const size = 10;
  const page = Math.min(view.detailPage, Math.max(1, Math.ceil(sessions.length / size)));
  return `<section class="analytics-section detail-panel">
    <div class="section-top"><div><h2>day detail</h2><p class="muted">${dateText(day)} · ${duration(sum(entries), true)}</p></div>${linkDay(day, 'open sheet ' + icon('arrow', 15), 'button')}</div>
    ${dates.length > 1 ? `<label class="inline-field">date <select data-change="insight-day">${options(dates.map(date => [date, short(date) + ' · ' + duration(sum(index.get(date) ?? []), true)]), day)}</select></label>` : ''}
    ${sessions.length ? sessions.slice((page - 1) * size, page * size).map(([session, hits]) => {
      const subject = subjects.get(session.subjectId);
      return `<div class="simple-row">${dot(subject.color)}<span><strong>${html(taskMap.get(session.taskId).title)}</strong><small>${html(subject.name)} · ${sessionTimes(day, hits)}</small></span><b>${duration(sum(hits), true)}</b></div>`;
    }).join('') : empty('no sessions on this day', 'choose another date or open the sheet to log time.')}
    ${sessions.length > size ? `<div class="pagination">${btn('previous', 'insight-detail-page', `data-step="-1" ${page <= 1 ? 'disabled' : ''}`)}<span>${page} / ${Math.ceil(sessions.length / size)}</span>${btn('next', 'insight-detail-page', `data-step="1" ${page * size >= sessions.length ? 'disabled' : ''}`)}</div>` : ''}
  </section>`;
}
export function renderInsights(db, view) {
  const { period, subject } = view;
  const { from, until } = windowFor(view);
  const count = dayDistance(from, until);
  const index = sessionDays(db.sessions, from, until, subject);
  const previous = sessionDays(db.sessions, shift(from, -count), from, subject);
  const total = [...index.values()].reduce((ms, entries) => ms + sum(entries), 0);
  const prevTotal = [...previous.values()].reduce((ms, entries) => ms + sum(entries), 0);
  const delta = total - prevTotal;
  const buckets = bucketsFor(period, from, until).map(bucket => ({
    ...bucket, ms: datesBetween(bucket.start, bucket.stop).reduce((ms, day) => ms + sum(index.get(day) ?? []), 0),
  }));
  const active = buckets.find(bucket => bucket.start === view.bucket) ?? buckets.at(-1);
  const subjectTotals = new Map();
  for (const entries of index.values()) {
    for (const entry of entries) {
      const id = entry.session.subjectId;
      subjectTotals.set(id, (subjectTotals.get(id) ?? 0) + entry.ms);
    }
  }
  const subjects = [...db.subjects].filter(s => subjectTotals.has(s.id)).sort((a, b) => subjectTotals.get(b.id) - subjectTotals.get(a.id));
  const tasks = db.tasks.filter(t => t.day && t.day >= from && t.day < until && (!subject || t.subjectId === subject));
  const completed = tasks.filter(task => task.status === 'done').length;
  const unfinished = tasks.filter(pending).sort((a, b) => b.day.localeCompare(a.day));
  const recent = view.showAll ? unfinished : unfinished.slice(0, 5);
  const comparison = !prevTotal ? 'no study time in the previous period' : delta === 0 ? 'same as the previous period' :
    `${delta > 0 ? '+' : '−'}${duration(Math.abs(delta), true)} vs previous period`;
  return `<div class="sheet inner-sheet insights-sheet">
    <header class="view-head"><h1>insights</h1><p class="muted">review your study hours, routines and unfinished tasks.</p></header>
    <div class="insight-filters">
      <div class="segments" aria-label="analysis period">${Object.entries(periods).map(([value, name]) =>
        btn(name, 'insight-period', `data-value="${value}" aria-pressed="${period === value}"`)).join('')}</div>
      <label class="inline-field">subject <select data-change="insight-subject">${options([['', 'all subjects'], ...db.subjects.map(s => [s.id, s.name])], subject)}</select></label>
    </div>
    <div class="range-control"><div class="date-row">
      ${iconBtn('left', 'previous period', 'insight-offset', 'data-step="-1"')}
      <strong>${dateText(from, { month: 'short', day: 'numeric', ...(from.slice(0, 4) !== until.slice(0, 4) ? { year: 'numeric' } : {}) })}${count === 1 ? '' : ' – ' + dateText(shift(until, -1), { month: 'short', day: 'numeric', year: 'numeric' })}</strong>
      ${iconBtn('right', 'next period', 'insight-offset', `data-step="1" ${view.offset === 0 ? 'disabled' : ''}`)}
    </div><span class="muted">${count} ${count === 1 ? 'day' : 'days'}</span></div>
    <div class="metrics">
      <div><span>study time</span><strong>${duration(total, true)}</strong><small>${comparison}</small></div>
      <div><span>days studied</span><strong>${index.size} <small>/ ${count}</small></strong><small>days with recorded time</small></div>
      <div><span>assigned tasks done</span><strong>${completed}</strong><small>${unfinished.length} unfinished</small></div>
    </div>
    <section class="analytics-section">
      <div class="section-top"><div><h2>study rhythm</h2><p class="muted">${period === 'history' ? 'time per calendar month' : period === 'month' ? 'time per five-day group' : 'time per day'}</p></div></div>
      ${total ? chart(buckets, active.start, period) : empty('no study time in this period', 'change the subject or period to find recorded sessions.')}
    </section>
    ${detail(db, index, active, view)}
    <div class="analytics-columns">
      <section class="analytics-section"><h2>time by subject</h2><p class="muted">share of recorded study time in this view.</p>
        ${subjects.length ? subjects.map(s => {
          const time = subjectTotals.get(s.id);
          const share = time / total * 100;
          return `<div class="breakdown-row">
            <div>${dot(s.color)}<span>${html(s.name)}</span><strong>${duration(time, true)}</strong><small>${share < 1 ? '&lt;1' : Math.round(share)}%</small></div>
            <div class="share-track" aria-hidden="true"><i style="--subject:${s.color};width:${share}%"></i></div>
          </div>`;
        }).join('') : empty('no subject totals yet')}
      </section>
      <section class="analytics-section"><h2>unfinished tasks</h2><p class="muted">currently assigned in this period.</p>
        ${recent.length ? recent.map(task => linkDay(task.day, `<span><strong>${html(task.title)}</strong><small>${short(task.day)} · ${statuses[task.status][1]}</small></span>${icon('right', 16)}`, 'list-row')).join('') : empty('no unfinished tasks in this view')}
        ${unfinished.length > 5 ? btn(view.showAll ? 'show less' : 'show all ' + unfinished.length, 'insight-all', `aria-expanded="${view.showAll}"`) : ''}
      </section>
    </div>
  </div>`;
}

export function insightActions({ view, render }) {
  const insight = view.insight;
  function resetDetail() {
    Object.assign(insight, { bucket: '', detailDay: '', detailPage: 1, showAll: false });
  }
  return {
    'insight-period': el => {
      Object.assign(insight, { period: el.dataset.value, offset: 0 });
      resetDetail();
      render('insight-period', el.dataset.value);
    },
    'insight-offset': el => {
      insight.offset = Math.min(0, insight.offset + Number(el.dataset.step));
      resetDetail();
      render('insight-offset', el.dataset.step);
    },
    'insight-subject': el => { insight.subject = el.value; resetDetail(); render('insight-subject'); },
    'insight-bucket': el => {
      Object.assign(insight, { bucket: el.dataset.value, detailDay: '', detailPage: 1 });
      render('insight-bucket', el.dataset.value);
      document.querySelector('.detail-panel').scrollIntoView({ block: 'nearest' });
    },
    'insight-day': el => { insight.detailDay = el.value; insight.detailPage = 1; render('insight-day'); },
    'insight-detail-page': el => { insight.detailPage += Number(el.dataset.step); render('insight-detail-page', el.dataset.step); },
    'insight-all': () => { insight.showAll = !insight.showAll; render('insight-all'); },
  };
}
