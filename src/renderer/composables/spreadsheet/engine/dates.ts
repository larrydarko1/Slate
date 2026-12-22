/**
 * dates — the calendar arithmetic behind the date cell type.
 * Owns: serial numbers, parsing typed dates, the day/month order a column of
 * dates proves, formatting dates for display.
 * Does NOT own: type detection (cellTypes.ts), date functions (evaluator.ts).
 *
 * A date is stored as a serial number: whole days since 30 December 1899, the
 * epoch Excel and Numbers use, so 1 January 2026 is 46023. Dates are calendar
 * days with no time and no zone; every conversion runs in UTC so a date never
 * shifts by a day across a daylight-saving change.
 */

/** The order the day, month and year of a numeric date are written in. */
export type DateOrder = 'DMY' | 'MDY' | 'YMD';

type DateParts = { year: number; month: number; day: number };

const MS_PER_DAY = 86_400_000;
const EPOCH_MS = Date.UTC(1899, 11, 30);
const NUMERIC_DATE = /^(\d{1,4})\s?[/.-]\s?(\d{1,2})\s?[/.-]\s?(\d{1,4})\.?$/;
// Japan and China write 2026年3月4日, Korea 2026년 3월 4일: each part labelled, so never ambiguous
const LABELLED_DATE = /^(\d{4})\s?[年년]\s?(\d{1,2})\s?[月월]\s?(\d{1,2})\s?[日일]$/u;
// 4 March 2026, 4. März 2026, 4 de marzo de 2026, 4-Mar-26 (Excel's own export)
const NAMED_DAY_FIRST =
    /^(?<day>\d{1,2})\.?[\s-]+(?:de\s+)?(?<month>\p{L}+)\.?,?[\s-]+(?:de\s+)?(?<year>\d{4}|\d{2})$/u;
// March 4, 2026 and Mar 4 2026
const NAMED_MONTH_FIRST = /^(?<month>\p{L}+)\.?[\s-]+(?<day>\d{1,2}),?[\s-]+(?<year>\d{4}|\d{2})$/u;
const MONTH_STYLES = ['long', 'short'] as const;
// English beside the system's language: the US and the UK shorten September differently
const ENGLISH_LOCALES = ['en-US', 'en-GB'];
// Excel's rule for a two-digit year: 00 to 29 are 2000 to 2029, 30 to 99 are 1930 to 1999
const TWO_DIGIT_YEAR_PIVOT = 30;

// The system locale, set at startup. Unset, Intl's own default stands in: in
// Electron that follows the UI language and not the region.
let systemLocale: string | undefined;
// Worked out once per locale: every text cell an import types is tried as a date,
// and building a formatter for each took ten seconds over 250,000 cells
let dateOrder: DateOrder = localeDateOrder();
let monthNames: ReadonlyMap<string, number> = buildMonthNames();

/**
 * The serial for a calendar date. Out-of-range parts roll over the way
 * spreadsheets expect: month 13 is January of the next year, day 0 is the last
 * day of the previous month.
 */
export function dateToSerial(year: number, month: number, day: number): number {
    return Math.round((Date.UTC(year, month - 1, day) - EPOCH_MS) / MS_PER_DAY);
}

/** The calendar date a serial stands for. */
export function serialToDate(serial: number): { year: number; month: number; day: number } {
    const date = new Date(EPOCH_MS + Math.floor(serial) * MS_PER_DAY);
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

/** Today's serial, by the local calendar. */
export function todaySerial(now: Date = new Date()): number {
    return dateToSerial(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** Sets the locale dates are read and written in; '' goes back to Intl's default. */
export function setDateLocale(locale: string): void {
    systemLocale = locale === '' ? undefined : locale;
    dateOrder = localeDateOrder();
    monthNames = buildMonthNames();
}

/**
 * Reads a typed date as a serial, or null if `text` is not one. A date that
 * starts with its year (2026-03-04, 2026/3/4, 2026年3月4日) or names its month
 * (4 March 2026, in English or the system's language) is read the same
 * everywhere. One with its year at the end is read in `order`, so 04/03/2026
 * is 4 March in Italy and April 3 in the US; a two-digit year there is read
 * the way Excel reads it. The date must exist: 31/02/2026 is not a date.
 */
export function parseDate(text: string, order: DateOrder = dateOrder): number | null {
    const trimmed = text.trim();
    const parts = findNumericParts(trimmed, order) ?? findLabelledParts(trimmed) ?? findNamedParts(trimmed);
    if (parts === null) return null;

    const { year, month, day } = parts;
    if (month < 1 || month > 12 || day < 1) return null;
    const serial = dateToSerial(year, month, day);
    // A day past the end of its month rolls over; that is not what was typed.
    return serialToDate(serial).day === day ? serial : null;
}

/**
 * The order a column of dates is written in, when one of them proves it: a
 * first number over 12 can only be the day (25/12/2026), a second one only the
 * day after the month (12/25/2026). Null when none does, or when the column
 * proves both and so follows no one order.
 */
export function findColumnDateOrder(texts: readonly string[]): DateOrder | null {
    let proven: DateOrder | null = null;
    for (const text of texts) {
        const order = findProvenOrder(text);
        if (order === null) continue;
        if (proven !== null && order !== proven) return null;
        proven = order;
    }
    return proven;
}

/**
 * A serial written as a date the way `order` reads it back: 2026-03-04 for
 * YMD, 04/03/2026 for DMY, 03/04/2026 for MDY. A fraction of a day is dropped.
 */
export function formatDate(serial: number, order: DateOrder = dateOrder): string {
    const { year, month, day } = serialToDate(serial);
    const yyyy = String(year).padStart(4, '0');
    const mm = String(month).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    switch (order) {
        case 'YMD':
            return `${yyyy}-${mm}-${dd}`;
        case 'DMY':
            return `${dd}/${mm}/${yyyy}`;
        case 'MDY':
            return `${mm}/${dd}/${yyyy}`;
    }
}

function findNumericParts(text: string, order: DateOrder): DateParts | null {
    const [, a = '', b = '', c = ''] = NUMERIC_DATE.exec(text) ?? [];
    if (a.length === 4 && c.length <= 2) return { year: Number(a), month: Number(b), day: Number(c) };
    if (a.length > 2 || (c.length !== 4 && c.length !== 2)) return null;
    const year = toFullYear(c);
    return order === 'MDY' ? { year, month: Number(a), day: Number(b) } : { year, month: Number(b), day: Number(a) };
}

function findLabelledParts(text: string): DateParts | null {
    const [, year = '', month = '', day = ''] = LABELLED_DATE.exec(text) ?? [];
    return year === '' ? null : { year: Number(year), month: Number(month), day: Number(day) };
}

function findNamedParts(text: string): DateParts | null {
    const groups = (NAMED_DAY_FIRST.exec(text) ?? NAMED_MONTH_FIRST.exec(text))?.groups;
    const month = monthNames.get(toMonthKey(groups?.['month'] ?? ''));
    if (groups === undefined || month === undefined) return null;
    return { year: toFullYear(groups['year'] ?? ''), month, day: Number(groups['day'] ?? '') };
}

function findProvenOrder(text: string): DateOrder | null {
    const [, a = '', b = '', c = ''] = NUMERIC_DATE.exec(text.trim()) ?? [];
    if (a.length > 2 || (c.length !== 4 && c.length !== 2)) return null;
    const [first, second] = [Number(a), Number(b)];
    if (first > 12 && first <= 31 && second <= 12) return 'DMY';
    if (second > 12 && second <= 31 && first <= 12) return 'MDY';
    return null;
}

function toFullYear(digits: string): number {
    const year = Number(digits);
    if (digits.length !== 2) return year;
    return year < TWO_DIGIT_YEAR_PIVOT ? 2000 + year : 1900 + year;
}

function toMonthKey(name: string): string {
    return name.toLocaleLowerCase(systemLocale).replace(/\.$/, '');
}

/**
 * Every month's name, long and short, in English and the system's language,
 * both as written alone and inside a date: Russian writes март alone and
 * 4 марта in a date. The system's language is set last, so it wins a clash.
 */
function buildMonthNames(): ReadonlyMap<string, number> {
    const names = new Map<string, number>();
    const formats = [...ENGLISH_LOCALES, systemLocale].flatMap((locale) =>
        MONTH_STYLES.map((style) => ({
            alone: new Intl.DateTimeFormat(locale, { month: style, timeZone: 'UTC' }),
            inDate: new Intl.DateTimeFormat(locale, { day: 'numeric', month: style, timeZone: 'UTC' }),
        })),
    );
    for (const { alone, inDate } of formats) {
        for (let month = 1; month <= 12; month++) {
            const date = new Date(Date.UTC(2000, month - 1, 1));
            names.set(toMonthKey(alone.format(date)), month);
            const written = inDate.formatToParts(date).find((part) => part.type === 'month')?.value;
            if (written !== undefined) names.set(toMonthKey(written), month);
        }
    }
    return names;
}

/**
 * The order the system locale writes numeric dates in, read off a formatted
 * sample date rather than kept in a table of locales.
 */
function localeDateOrder(): DateOrder {
    const parts = new Intl.DateTimeFormat(systemLocale, { year: 'numeric', month: '2-digit', day: '2-digit' })
        .formatToParts(new Date(Date.UTC(2000, 0, 31)))
        .filter((part) => part.type === 'year' || part.type === 'month' || part.type === 'day')
        .map((part) => part.type[0]?.toUpperCase() ?? '')
        .join('');
    return parts === 'DMY' || parts === 'MDY' || parts === 'YMD' ? parts : 'YMD';
}
