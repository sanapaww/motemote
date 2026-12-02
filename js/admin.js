import { dateText, dayKey, timeText, uid } from './model.js';
import { btn, clean, dark, empty, formInput, formSelect, formText, html, icon, linkDay, options, required } from './ui.js';

const accounts = [['active', 'active'], ['suspended', 'suspended']];
const tickets = [['open', 'open'], ['review', 'in review'], ['resolved', 'resolved']];
const roleChoices = [['admin', 'administrator'], ['support', 'support']];
const stateText = status => [...accounts, ...tickets].find(([key]) => key === status)?.[1] ?? status;
const status = value => `<span class="status-chip ${value}">${stateText(value)}</span>`;
const listLink = (path, label, cls = '') => `<a class="${cls}" href="#admin/${path}">${label}</a>`;
const entityLink = (kind, id, label) => listLink(`${kind}/${encodeURIComponent(id)}`, html(label), 'entity-link');
const sections = { accounts: 'accounts', requests: 'requests', activity: 'activity log', upcoming: 'upcoming changes' };
const adminOnly = new Set(['activity', 'upcoming']);
const canView = (role, section) => role === 'admin' || !adminOnly.has(section);
const capabilities = {
  admin: ['manage accounts', 'manage requests', 'read the activity log', 'manage upcoming changes'],
  support: ['view account details', 'manage requests'],
};
function editable(role, type) {
  return role === 'admin' || (role === 'support' && type === 'ticket');
}
function log(db, role, type, record, action, detail = '') {
  db.audit.unshift({ role, type, entityId: record.id, label: record.name ?? record.title, action, detail, time: Date.now(), id: uid() });
}

export function renderAdmin(db, view) {
  const { section, entity, role } = view.admin;
  const isAllowed = canView(role, section);
  return `<div class="sheet inner-sheet admin-sheet">
    <header class="view-head section-top"><div><a href="#today" class="back-link">← student workspace</a><h1>admin workspace</h1><p class="muted">manage service access and support requests.</p></div>
      <label class="inline-field">demo role <select data-change="admin-role">${options(roleChoices, role)}</select></label>
    </header>
    <div class="admin-context"><strong>${roleChoices.find(([key]) => key === role)[1]} permissions</strong><span>${capabilities[role].join(' · ')}</span></div>
    <nav class="admin-tabs" aria-label="admin sections">
      ${Object.entries(sections).filter(([key]) => canView(role, key)).map(([key, title]) =>
        listLink(key, title, section === key ? 'selected' : '')).join('')}
    </nav>
    ${!isAllowed ? empty('access restricted', `only an administrator can open ${sections[section]}.`) :
      section === 'upcoming' ? renderUpcoming(db) :
      entity ? renderCard(db, section, entity, role) :
      `<section><div class="section-top admin-list-heading"><h2>${sections[section]}</h2>
      ${section === 'accounts' && editable(role, 'account') ? dark(icon('plus') + ' add account', 'admin-account') :
        section === 'requests' ? dark(icon('plus') + ' add request', 'admin-ticket') : ''}</div>
      ${filters(view.admin)}
      <div id="admin-results">${adminResults(db, view.admin)}</div></section>`}
  </div>`;
}

function renderUpcoming(db) {
  const changes = db.upcomingChanges ?? [];
  return `<section class="upcoming-section">
    <div class="section-top admin-list-heading">
      ${btn(icon('plus') + ' add idea', 'admin-upcoming')}
    </div>
    ${changes.length ? `<div class="list-surface">${changes.map(change => `<article class="list-row">
      <span><strong>${html(change.title)}</strong>${change.details ? `<small class="preserve">${html(change.details)}</small>` : ''}</span>
      ${btn('edit', 'admin-upcoming', `data-id="${html(change.id)}" aria-label="edit ${html(change.title)}"`)}
    </article>`).join('')}</div>` : empty('no ideas yet', 'add an idea when you have something to explore.')}
  </section>`;
}

function filters({ section, query, filter, sort }) {
  const isLog = section === 'activity';
  const filterOptions = section === 'accounts' ? accounts : section === 'requests' ? tickets : roleChoices;
  const sortOptions = section === 'accounts' ? [['asc', 'name a–z'], ['desc', 'name z–a']] :
    [['desc', 'newest first'], ['asc', 'oldest first']];
  return `<div class="admin-filters">
    <label class="field">search<input type="search" data-input="admin-query" value="${html(query[section])}" placeholder="${section === 'accounts' ? 'search name or email' : isLog ? 'search action or record' : 'search title or account'}"></label>
    <label class="field">${isLog ? 'role' : 'status'}<select data-change="admin-filter">${options([['', isLog ? 'all roles' : 'all statuses'], ...filterOptions], filter[section])}</select></label>
    <label class="field">sort<select data-change="admin-sort">${options(sortOptions, sort[section])}</select></label>
  </div>`;
}

export function adminResults(db, { section, role, filter, query, sort, pages }) {
  if (section === 'activity' && role !== 'admin') return '';
  const accountsById = new Map(db.accounts.map(account => [account.id, account]));
  const search = query[section].trim().toLowerCase();
  const statusFilter = filter[section];
  const direction = sort[section] === 'asc' ? 1 : -1;
  let rows;
  if (section === 'accounts') {
    rows = db.accounts.filter(a => (!statusFilter || a.status === statusFilter) && (a.name + ' ' + a.email).toLowerCase().includes(search))
      .sort((a, b) => direction * a.name.localeCompare(b.name));
  } else if (section === 'requests') {
    rows = db.tickets.filter(t => (!statusFilter || t.status === statusFilter) && (t.title + ' ' + accountsById.get(t.accountId).name).toLowerCase().includes(search))
      .sort((a, b) => direction * (a.created - b.created));
  } else {
    rows = db.audit.filter(a => (!statusFilter || a.role === statusFilter) && (a.label + ' ' + a.action + ' ' + (a.detail ?? '')).toLowerCase().includes(search))
      .sort((a, b) => direction * (a.time - b.time));
  }
  if (!rows.length) return empty('no matching records', 'change the search or filters to see more results.');
  const size = 10;
  const page = Math.min(pages[section], Math.ceil(rows.length / size));
  const items = rows.slice((page - 1) * size, page * size);
  const pagination = rows.length > size ? `<div class="pagination">${btn('previous', 'admin-page', `data-step="-1" ${page <= 1 ? 'disabled' : ''}`)}<span>${page} / ${Math.ceil(rows.length / size)}</span>${btn('next', 'admin-page', `data-step="1" ${page * size >= rows.length ? 'disabled' : ''}`)}</div>` : '';
  return `<div class="list-surface">${items.map(record => {
    if (section === 'accounts') return listLink('accounts/' + record.id, `<span><strong>${html(record.name)}</strong><small>${html(record.email)}</small></span><span class="list-end">${status(record.status)}${icon('right', 16)}</span>`, 'list-row');
    if (section === 'requests') return listLink('requests/' + record.id, `<span><strong>${html(record.title)}</strong><small>${html(accountsById.get(record.accountId).name)} · ${dateText(dayKey(record.created))}</small></span><span class="list-end">${status(record.status)}${icon('right', 16)}</span>`, 'list-row');
    return `<article class="list-row audit-row"><span><strong>${record.action}</strong>
      ${entityLink(record.type === 'account' ? 'accounts' : 'requests', record.entityId, record.label)}
      ${record.detail ? `<small>${html(record.detail)}</small>` : ''}</span><span class="audit-time">${record.role} · ${dateText(dayKey(record.time))} · ${timeText(record.time)}</span></article>`;
  }).join('')}</div>${pagination}`;
}

function renderCard(db, section, id, role) {
  const isAccount = section === 'accounts';
  const record = (isAccount ? db.accounts : db.tickets).find(item => item.id === id);
  const back = listLink(section, '← back to ' + sections[section], 'back-link');
  if (!record) return back + empty('record unavailable', 'return to the list to select another record.');
  const attr = `data-id="${html(id)}"`;
  if (isAccount) {
    const linked = db.tickets.filter(ticket => ticket.accountId === id);
    return `<section class="entity-card">${back}
      <div class="section-top"><div><h2>${html(record.name)}</h2><p class="muted">${html(record.email)}</p></div>${status(record.status)}</div>
      ${record.status === 'suspended' && record.statusReason ? `<p>${html(record.statusReason)}</p>` : ''}
      ${editable(role, 'account') ? `<div class="button-row">${btn('edit account', 'admin-account', attr)}${btn(record.status === 'active' ? 'suspend account' : 'restore account', 'admin-access', attr)}</div>` : ''}
      <div class="related"><div class="section-top"><h3>linked requests</h3>${btn('add request', 'admin-ticket', `data-account="${id}"`)}</div>
      ${linked.length ? linked.map(t => listLink('requests/' + t.id, `<span>${html(t.title)}</span>${status(t.status)}`, 'list-row')).join('') : empty('no linked requests')}</div>
    </section>`;
  }
  const account = db.accounts.find(a => a.id === record.accountId);
  return `<section class="entity-card">${back}
    <div class="section-top"><div><h2>${html(record.title)}</h2><p class="muted">opened ${dateText(dayKey(record.created))} · ${entityLink('accounts', account.id, account.name)}</p></div>${status(record.status)}</div>
    <div class="related"><h3>request</h3><p class="preserve">${html(record.body)}</p></div>
    <div class="related"><h3>resolution</h3><p class="preserve">${html(record.resolution || 'no resolution recorded yet.')}</p></div>
    ${editable(role, 'ticket') ? `<div class="button-row">${dark('edit request', 'admin-ticket', attr)}</div>` : ''}
  </section>`;
}

export function adminActions({ get, save, modal, notify, render, go, view }) {
  const admin = view.admin;
  function refresh(restore) {
    admin.pages[admin.section] = 1;
    const target = document.querySelector('#admin-results');
    if (target) target.innerHTML = adminResults(get(), admin);
    if (restore) document.querySelector(`[data-change="${restore}"]`)?.focus();
  }
  function accountForm(id) {
    if (!editable(admin.role, 'account')) return notify('this role cannot manage accounts.');
    const db = get();
    const account = db.accounts.find(a => a.id === id);
    modal(account ? 'edit account' : 'add account',
      formInput('name', 'display name', account?.name, 'required maxlength="100"') +
      formInput('email', 'demo email', account?.email, 'type="email" required maxlength="150"') +
      '<p class="form-help">use a fictional address ending in .test or .example.</p>', values => {
      if (!editable(admin.role, 'account')) throw Error('this role cannot manage accounts.');
      const name = required(values.name, 'a display name');
      const email = clean(values.email).toLowerCase();
      if (!/\.(test|example)$/.test(email)) throw Error('use a fictional .test or .example address.');
      if (db.accounts.some(a => a.id !== id && a.email === email)) throw Error('an account with this email already exists.');
      const record = account ?? { id: uid(), status: 'active' };
      Object.assign(record, { name, email });
      if (!account) db.accounts.push(record);
      log(db, admin.role, 'account', record, account ? 'updated account' : 'created account');
      save(account ? 'account updated.' : 'account created.');
      go('admin/accounts/' + record.id);
    });
  }
  function accessForm(id) {
    if (!editable(admin.role, 'account')) return notify('this role cannot manage account access.');
    const db = get();
    const account = db.accounts.find(a => a.id === id);
    const suspending = account.status === 'active';
    const action = suspending ? 'suspend account' : 'restore account';
    modal(action + '?', `<p>${suspending ? 'planner data stays saved. for the linked demo student, the planner becomes read-only. any current study session can still be finished.' :
      'the linked demo student can edit the planner and record new sessions again.'}</p>` +
      formText('reason', 'reason for the audit log', '', 'required maxlength="500"'), values => {
      if (!editable(admin.role, 'account')) throw Error('this role cannot manage account access.');
      const reason = required(values.reason, 'a reason');
      account.status = suspending ? 'suspended' : 'active';
      account.statusReason = suspending ? reason : '';
      log(db, admin.role, 'account', account, suspending ? 'suspended account' : 'restored account', reason);
      save(suspending ? 'account suspended.' : 'account restored.');
    }, { submit: action, danger: suspending });
  }
  function ticketForm(id, accountId) {
    if (!editable(admin.role, 'ticket')) return notify('this role cannot manage requests.');
    const db = get();
    const ticket = db.tickets.find(t => t.id === id);
    modal(ticket ? 'edit request' : 'add request',
      formSelect('account', 'account', db.accounts.map(a => [a.id, a.name + ' · ' + a.email]), ticket?.accountId ?? accountId) +
      formInput('title', 'subject', ticket?.title, 'required maxlength="160"') +
      formText('body', 'request details', ticket?.body, 'required maxlength="2000"') +
      formSelect('status', 'status', tickets, ticket?.status ?? 'open') +
      formText('resolution', 'resolution', ticket?.resolution, 'maxlength="2000"') +
      '<p class="form-help">a resolution is required when you mark a request as resolved.</p>', values => {
      if (!editable(admin.role, 'ticket')) throw Error('this role cannot manage requests.');
      const resolution = clean(values.resolution);
      if (values.status === 'resolved' && !resolution) throw Error('add a resolution before closing the request.');
      const fields = { accountId: values.account, title: required(values.title, 'a subject'), body: required(values.body, 'request details'), status: values.status, resolution };
      const record = ticket ?? { id: uid(), created: Date.now() };
      const detail = ticket && ticket.status !== fields.status ? stateText(ticket.status) + ' → ' + stateText(fields.status) : stateText(fields.status);
      Object.assign(record, fields);
      if (!ticket) db.tickets.push(record);
      log(db, admin.role, 'ticket', record, ticket ? 'updated request' : 'created request', detail);
      save(ticket ? 'request updated.' : 'request created.');
      go('admin/requests/' + record.id);
    });
  }
  function upcomingForm(id) {
    if (!canView(admin.role, 'upcoming')) return notify('this role cannot manage upcoming changes.');
    const db = get();
    const idea = db.upcomingChanges?.find(change => change.id === id);
    if (id && !idea) return;
    modal(idea ? 'edit idea' : 'add idea',
      formInput('title', 'idea name', idea?.title, 'required maxlength="160"') +
      formText('details', 'details', idea?.details, 'maxlength="2000"'), values => {
        if (!canView(admin.role, 'upcoming')) throw Error('this role cannot manage upcoming changes.');
        const fields = { title: required(values.title, 'an idea name'), details: clean(values.details) };
        if (idea) Object.assign(idea, fields);
        else (db.upcomingChanges ??= []).push({ id: uid(), ...fields });
        save(idea ? 'idea updated.' : 'idea added.');
      });
  }
  return {
    'admin-upcoming': el => upcomingForm(el.dataset.id),
    'admin-role': el => { admin.role = el.value; render('admin-role'); },
    'admin-query': el => { admin.query[admin.section] = el.value; refresh(); },
    'admin-filter': el => { admin.filter[admin.section] = el.value; refresh(); },
    'admin-sort': el => { admin.sort[admin.section] = el.value; refresh(); },
    'admin-page': el => { admin.pages[admin.section] += Number(el.dataset.step); render('admin-page', el.dataset.step); },
    'admin-account': el => accountForm(el.dataset.id),
    'admin-ticket': el => ticketForm(el.dataset.id, el.dataset.account),
    'admin-access': el => accessForm(el.dataset.id),
  };
}
