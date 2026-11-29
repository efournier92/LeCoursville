import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import * as sass from 'sass';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');
let INK_NAMES = {};
let INK_CHOICES = '';
let DEFAULT_COLOR;

function usage(message) {
  console.error(message);
  console.error('Usage: node scripts/calendar/calendar-pdf.mjs --csv <path> [--out <path>] [--year <n>] [--month <n>] [--color <name|#hex>] [--no-birthdays] [--no-anniversaries] [--no-holidays] [--include-deceased]');
  process.exit(1);
}

function inkHex(value) {
  const byName = INK_NAMES[value.toLowerCase()];
  if (byName) {
    return byName;
  }
  if (/^#[0-9a-fA-F]{6}$/.test(value)) {
    return value.toLowerCase();
  }
  usage(`--color must be one of ${INK_CHOICES} (or a #rrggbb hex)`);
}

function parseArgs(argv) {
  const flags = new Map();
  const switches = new Set();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      usage(`unexpected argument ${arg}`);
    }
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags.set(key, next);
      i++;
    } else {
      switches.add(key);
    }
  }

  const csv = flags.get('csv');
  if (!csv) {
    usage('--csv <path> is required');
  }

  const year = flags.has('year') ? Number(flags.get('year')) : new Date().getFullYear();
  if (!Number.isInteger(year) || year < 1900 || year > 2100) {
    usage('--year must be an integer between 1900 and 2100');
  }

  let month = null;
  if (flags.has('month')) {
    month = Number(flags.get('month'));
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      usage('--month must be an integer between 1 and 12');
    }
  }

  return {
    csv,
    out: flags.get('out') ?? `scripts/calendar/out/calendar-${year}.pdf`,
    year,
    month,
    ink: inkHex(flags.get('color') ?? DEFAULT_COLOR),
    noBirthdays: switches.has('no-birthdays'),
    noAnniversaries: switches.has('no-anniversaries'),
    noHolidays: switches.has('no-holidays'),
    includeDeceased: switches.has('include-deceased'),
  };
}

async function loadModules() {
  const contents = [
    "export { buildCalendarPages } from './src/app/components/calendar-print/calendar-print.model.ts';",
    "export { calendarPrintPagesHtml } from './src/app/components/calendar-print/calendar-print-html.ts';",
    "export { fitCalendarLayout } from './src/app/components/calendar-print/calendar-print-layout.ts';",
    "export { parsePeopleCsv } from './scripts/calendar/csv.ts';",
    "export { CALENDAR_COLORS, DEFAULT_CALENDAR_COLOR } from './src/app/config/calendar-colors.ts';",
  ].join('\n');

  const result = await build({
    stdin: { contents, resolveDir: repoRoot, sourcefile: 'calendar-bundle.ts', loader: 'ts' },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    tsconfig: resolve(repoRoot, 'tsconfig.json'),
    loader: { '.ts': 'ts' },
    logLevel: 'silent',
  });

  const tmp = resolve(tmpdir(), `calendar-bundle-${randomUUID()}.mjs`);
  writeFileSync(tmp, result.outputFiles[0].text);
  try {
    return await import(pathToFileURL(tmp).href);
  } finally {
    unlinkSync(tmp);
  }
}

function fontFace(family, weight, path) {
  if (!existsSync(path)) {
    return '';
  }
  const base64 = readFileSync(path).toString('base64');
  return `@font-face{font-family:"${family}";font-style:normal;font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${base64}) format("woff2");}`;
}

function renderDocument(pages, ink, calendarPrintPagesHtml) {
  const figtree = fontFace('Figtree', '500', resolve(repoRoot, 'src/assets/fonts/figtree-500.woff2'));
  const inter = fontFace('Inter Variable', '100 900',
    resolve(repoRoot, 'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'));

  const base = 'html,body{margin:0;padding:0;background:#fff;}'
    + '.visually-hidden{position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;}';
  const tokens = `:root{--font-body:"Inter Variable","Inter","Segoe UI",sans-serif;--calendar-paper:#fff;--calendar-ink:${ink};}`;
  const page = '@page{size:letter landscape;margin:0;}';
  const componentCss = sass.compile(
    resolve(repoRoot, 'src/app/components/calendar-print/calendar-print.component.scss'),
  ).css;

  const css = [base, tokens, figtree + inter, page, componentCss].join('\n');
  const body = '<div class="calendar-print-root page-ground page-content">'
    + '<div class="calendar-print-sheet-viewport">'
    + '<div class="calendar-print-sheet-stack">'
    + calendarPrintPagesHtml(pages)
    + '</div></div></div>';

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${body}</body></html>`;
}

async function main() {
  const { buildCalendarPages, calendarPrintPagesHtml, fitCalendarLayout, parsePeopleCsv, CALENDAR_COLORS, DEFAULT_CALENDAR_COLOR } = await loadModules();
  INK_NAMES = Object.fromEntries(Object.values(CALENDAR_COLORS).map((value) => [value.name.toLowerCase(), value.hex]));
  INK_CHOICES = Object.values(CALENDAR_COLORS).map((value) => value.name.toLowerCase()).join(', ');
  DEFAULT_COLOR = CALENDAR_COLORS[DEFAULT_CALENDAR_COLOR].hex;
  const cli = parseArgs(process.argv.slice(2));

  const text = readFileSync(cli.csv, 'utf8');
  const people = parsePeopleCsv(text);
  console.log(`Read ${people.length} people`);

  const pages = buildCalendarPages(people, {
    year: cli.year,
    months: cli.month ? [cli.month] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    includeBirthdays: !cli.noBirthdays,
    includeAnniversaries: !cli.noAnniversaries,
    includeDeceased: cli.includeDeceased,
    showLifespan: true,
    includeHolidays: !cli.noHolidays,
  });

  const html = renderDocument(pages, cli.ink, calendarPrintPagesHtml);

  mkdirSync(dirname(cli.out), { recursive: true });

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.emulateMedia({ media: 'print' });
    // fitCalendarLayout is zero-import and serializable; hand it the document root.
    await page.evaluate(`(${fitCalendarLayout.toString()})(document)`);
    const pdf = await page.pdf({
      width: '11in',
      height: '8.5in',
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: '0', right: '0', bottom: '0', left: '0' },
    });
    writeFileSync(cli.out, pdf);
  } finally {
    await browser.close();
  }

  console.log(`Wrote ${cli.out} (${pages.length} pages)`);
}

main().catch(error => {
  // Report the message only; it is authored by this script and carries no row data.
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
