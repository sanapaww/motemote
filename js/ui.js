export const html = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const icons = {
  today: 'M5 4h14v16H5z M8 8h8 M8 12h8 M8 16h5',
  journal: 'M6 4h13v16H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M8 4v16 M11 9h5 M11 13h5',
  calendar: 'M4 6h16v14H4z M8 4v4 M16 4v4 M4 10h16 M8 14h2 M14 14h2',
  'd-day': 'M5 21V4 M5 5h13l-2.5 4L18 13H5',
  insights: 'M4 20h16 M7 16v-4 M12 16V5 M17 16V9',
  timer: 'M10 3h4 M12 7a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M12 11v3l2 1',
  pause: 'M9 5v14 M15 5v14',
  plus: 'M12 5v14 M5 12h14',
  left: 'm14 6-6 6 6 6',
  right: 'm10 6 6 6-6 6',
  down: 'm6 9 6 6 6-6',
  play: 'm9 6 10 6-10 6z',
  note: 'M5 4h14v16H5z M8 8h8 M8 12h8 M8 16h4',
  edit: 'm6 15-1 4 4-1L19 8l-3-3z M14 7l3 3',
  arrow: 'M4 12h15 m-6-6 6 6-6 6',
  close: 'm6 6 12 12 M18 6 6 18',
  clip: 'm21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l10.61-10.61a4 4 0 0 1 5.66 5.66L9.41 17.41a2 2 0 0 1-2.83-2.83l9.2-9.19',
};
export function icon(name, size = 18) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name] ?? ''}"/></svg>`;
}
export function btn(label, action, attrs = '') {
  return `<button type="button" class="button" data-action="${action}" ${attrs}>${label}</button>`;
}
export function iconBtn(name, label, action, attrs = '') {
  return `<button type="button" class="icon-button" aria-label="${html(label)}" title="${html(label)}" data-action="${action}" ${attrs}>${icon(name)}</button>`;
}
export const dark = (label, action, attrs = '') =>
  `<button type="button" class="button dark" data-action="${action}" ${attrs}>${label}</button>`;
export const empty = (title, body = '') => `<div class="empty"><strong>${title}</strong>${body ? `<p>${body}</p>` : ''}</div>`;
export const dot = color => `<span class="dot" style="--subject:${html(color)}" aria-hidden="true"></span>`;
export const options = (entries, selected) => entries.map(([value, name]) =>
  `<option value="${html(value)}" ${value === selected ? 'selected' : ''}>${html(name)}</option>`).join('');
export const linkDay = (day, label, cls = '') => `<a class="${cls}" href="#today/${html(day)}">${label}</a>`;
export const field = (name, label, body) => `<label class="field" for="${name}">${label}${body}</label>`;
export function formInput(name, label, value = '', attrs = '') {
  return field(name, label, `<input name="${name}" id="${name}" value="${html(value)}" ${attrs}>`);
}
export function formColor(name, label, value) {
  const color = /^#[\da-f]{6}$/i.test(value) ? value : '#252525';
  return field(name, label, `<span class="color-slot" style="--swatch:${color}"><input type="color" name="${name}" id="${name}" value="${color}" data-input="subject-color"></span>`);
}
export function formText(name, label, value = '', attrs = '') {
  return field(name, label, `<textarea name="${name}" id="${name}" ${attrs}>${html(value)}</textarea>`);
}
export function formSelect(name, label, entries, value, attrs = '') {
  return field(name, label, `<select id="${name}" name="${name}" ${attrs}>${options(entries, value)}</select>`);
}
export function clean(value) {
  return String(value ?? '').trim();
}
export const required = (value, label) => {
  const cleanValue = clean(value);
  if (!cleanValue) throw Error(`enter ${label}.`);
  return cleanValue;
};
