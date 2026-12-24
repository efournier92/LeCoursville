import { CalendarDay, CalendarPage, CalendarPrintEntry, WEEKDAY_NAMES } from './calendar-print.model';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Glue the second name to the surname so a couple breaks as "A &" / "B Surname".
function displayLabel(entry: CalendarPrintEntry): string {
  const label = entry.label;
  const i = label.indexOf(' & ');
  if (i < 0) {
    return label;
  }
  const head = label.slice(0, i + 2);
  const tail = label.slice(i + 3).replace(/ /g, '\u00A0');
  return `${head} ${tail}`;
}

function renderCell(cell: CalendarDay): string {
  if (cell.day === null) {
    return '<div class="calendar-print-cell"></div>';
  }
  const md = cell.entries.length > 4 && cell.entries.length <= 6;
  const sm = cell.entries.length > 6 || cell.entries.some(entry => entry.label.length > 30);
  const classes = ['calendar-print-entries', md ? 'calendar-print-entries-md' : '', sm ? 'calendar-print-entries-sm' : '']
    .filter(Boolean)
    .join(' ');

  const entries = cell.entries.map(entry => {
    const kindClass = entry.kind === 'holiday'
      ? ' calendar-print-entry--holiday'
      : entry.kind === 'anniversary'
        ? ' calendar-print-entry--anniversary'
        : '';
    const deceasedClass = entry.deceased ? ' calendar-print-entry--deceased' : '';
    const token = entry.token
      ? `<span class="calendar-print-entry-token" aria-hidden="true">${escapeHtml(entry.token)}</span>`
      : '';
    return `<div class="calendar-print-entry${kindClass}${deceasedClass}" data-testid="calendar-print-entry">`
      + `<span class="calendar-print-entry-label" aria-hidden="true">${escapeHtml(displayLabel(entry))}</span>`
      + token
      + `<span class="visually-hidden">${escapeHtml(entry.text)}</span></div>`;
  }).join('');

  return `<div class="calendar-print-cell">`
    + `<span class="calendar-print-day">${cell.day}</span>`
    + `<div class="${classes}" data-lines="${cell.entries.length}">${entries}</div>`
    + '</div>';
}

function renderPage(page: CalendarPage): string {
  const cells = page.weeks.map(week => week.map(renderCell).join('')).join('');
  const weekdays = WEEKDAY_NAMES.map(name => `<span>${escapeHtml(name)}</span>`).join('');
  return `<section class="calendar-print-page" data-testid="calendar-print-page" data-weeks="${page.weeks.length}">`
    + '<div class="calendar-print-frame">'
    + '<header class="calendar-print-title" data-testid="calendar-print-title">'
    + '<span class="calendar-print-masthead">'
    + `<span class="calendar-print-month-name" data-testid="calendar-print-month-name">${escapeHtml(page.monthName)}</span>`
    + `<span class="calendar-print-year-label" data-testid="calendar-print-year-label">${page.year}</span>`
    + '</span>'
    + '<span class="calendar-print-brand" data-testid="calendar-print-brand">LeCours Family</span>'
    + '</header>'
    + `<div class="calendar-print-weekdays">${weekdays}</div>`
    + `<div class="calendar-print-grid">${cells}</div>`
    + '</div></section>';
}

export function calendarPrintPagesHtml(pages: CalendarPage[]): string {
  return pages.map(renderPage).join('');
}
