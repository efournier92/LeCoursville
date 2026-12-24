import { CalendarPage } from './calendar-print.model';
import { calendarPrintPagesHtml } from './calendar-print-html';

function page(entries: Array<{ label: string; token?: string; text?: string; deceased?: boolean }>): CalendarPage {
  return {
    year: 2026,
    month: 5,
    monthName: 'May',
    title: 'LeCoursville Family - May 2026',
    weeks: [[
      {
        day: 1,
        moreCount: 0,
        entries: entries.map(entry => ({
          kind: 'birthday' as const,
          label: entry.label,
          token: entry.token ?? '',
          text: entry.text ?? entry.label,
          ...(entry.deceased ? { deceased: true } : {}),
        })),
      },
      ...Array.from({ length: 6 }, () => ({ day: null, entries: [], moreCount: 0 })),
    ]],
  };
}

describe('calendar print html', () => {
  it('escapes user-derived label and text markup', () => {
    const html = calendarPrintPagesHtml([page([{ label: 'A&B <script>x</script>', text: 'A&B <script>x</script>' }])]);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&amp;');
  });

  it('emits no footer and no more marker', () => {
    const html = calendarPrintPagesHtml([page([{ label: 'Alice Smith' }])]);
    expect(html).not.toContain('calendar-print-footer');
    expect(html).not.toContain('calendar-print-more');
  });

  it('joins a shared surname to the second name with a non-breaking space', () => {
    const html = calendarPrintPagesHtml([page([{ label: 'Alice & Bob Smith' }])]);
    expect(html).toContain('data-testid="calendar-print-entry"');
    expect(html).toContain('Bob\u00A0Smith');
    expect(html).toContain('Alice &amp; Bob\u00A0Smith');
  });

  it('emits the deceased class only for a deceased entry', () => {
    const html = calendarPrintPagesHtml([page([
      { label: 'Edith Evans', deceased: true },
      { label: 'Alice Smith' },
    ])]);
    const entries = html.match(/<div class="calendar-print-entry[^"]*"/g) ?? [];
    expect(entries[0]).toContain('calendar-print-entry--deceased');
    expect(entries[1]).not.toContain('calendar-print-entry--deceased');
  });
});
