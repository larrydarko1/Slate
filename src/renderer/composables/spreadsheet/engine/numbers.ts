/**
 * numbers — plain numbers in the system's decimal mark and digit grouping.
 * Owns: the system's number locale, reading typed numbers, writing decimals with the system's mark.
 * Does NOT own: currencies, which keep their own convention, and type detection (cellTypes.ts);
 * dates (dates.ts).
 */

import type { DecimalMark } from '@/schemas/csv';

/** How a locale writes numbers: its decimal mark and the marks it groups thousands with. */
type NumberMarks = { decimal: DecimalMark; groups: ReadonlySet<string> };

/** A typed number, and whether it was written without a decimal part. */
type PlainNumber = { value: number; isWhole: boolean };

// Matched once marks are written the US way: 1,234 and 1,234.5
const WHOLE = /^-?(?:\d{1,3}(?:,\d{3})+|\d+)$/;
const DECIMAL = /^-?(?:\d{1,3}(?:,\d{3})+|\d+)?\.\d+$/;
// India groups the last three digits, then twos: 1,23,456. No other number is
// written that way, so it is read wherever a comma groups thousands
const LAKH_WHOLE = /^-?\d{1,2}(?:,\d{2})+,\d{3}$/;
const LAKH_DECIMAL = /^-?\d{1,2}(?:,\d{2})+,\d{3}\.\d+$/;
// French groups with a narrow no-break space and Swiss with a typographic apostrophe,
// neither on a keyboard, so the marks that look the same stand in for them
const SPACES = [' ', '\u00a0', '\u202f'];
const LOOK_ALIKES = [SPACES, ["'", '\u2019']];
// A file can group with spaces whichever mark it uses: one saved in France writes 1 234,5
const FILE_MARKS: Record<DecimalMark, NumberMarks> = {
    '.': { decimal: '.', groups: new Set([',', ...SPACES]) },
    ',': { decimal: ',', groups: new Set(['.', ...SPACES]) },
};

// Unset, Intl's own default stands in: in Electron that follows the UI language and not the region
let systemLocale: string | undefined;
let systemMarks: NumberMarks = localeMarks(undefined);

/** Sets the locale numbers are read and written in; '' goes back to Intl's default. */
export function setNumberLocale(locale: string): void {
    systemLocale = locale === '' ? undefined : locale;
    systemMarks = localeMarks(systemLocale);
}

/** The locale numbers are written in, for a library that formats its own (Chart.js). */
export function systemNumberLocale(): string | undefined {
    return systemLocale;
}

/**
 * Reads a typed number with the system's marks, 1,234.5 in the US and 1.234,5
 * in Italy, or with `decimalMark` when the text came from a file that says how
 * it writes them. Null if `text` is not a number: a mark the convention does
 * not use, or thousands not grouped in threes, or in India's twos after the
 * first three where a comma groups them.
 */
export function parsePlainNumber(text: string, decimalMark?: DecimalMark): PlainNumber | null {
    const marks = decimalMark === undefined ? systemMarks : FILE_MARKS[decimalMark];
    let usStyle = '';
    let groupedByComma = true;
    // Stops at the first character no number has, so a long text is not walked to its end
    for (const char of text) {
        if (char === marks.decimal) {
            usStyle += '.';
        } else if (marks.groups.has(char)) {
            usStyle += ',';
            groupedByComma &&= char === ',';
        } else if ((char >= '0' && char <= '9') || char === '-') {
            usStyle += char;
        } else {
            return null;
        }
    }
    const value = Number(usStyle.replaceAll(',', ''));
    if (WHOLE.test(usStyle) || (groupedByComma && LAKH_WHOLE.test(usStyle))) return { value, isWhole: true };
    if (DECIMAL.test(usStyle) || (groupedByComma && LAKH_DECIMAL.test(usStyle))) return { value, isWhole: false };
    return null;
}

/** A number already written with a decimal point, rewritten with the system's mark. */
export function toLocalDecimal(text: string): string {
    return text.replace('.', systemMarks.decimal);
}

/**
 * Read off a formatted sample number rather than kept in a table of locales.
 * A locale with marks of its own (Arabic writes ٫) falls back to the dot,
 * since its digits are not the ones a cell holds either.
 */
function localeMarks(locale: string | undefined): NumberMarks {
    const parts = new Intl.NumberFormat(locale).formatToParts(12_345.6);
    const decimal = parts.find((part) => part.type === 'decimal')?.value;
    const group = parts.find((part) => part.type === 'group')?.value;
    if (decimal === ',') return marksFor(',', group ?? '.');
    if (decimal === '.') return marksFor('.', group ?? ',');
    return marksFor('.', ',');
}

function marksFor(decimal: DecimalMark, group: string): NumberMarks {
    return { decimal, groups: new Set(LOOK_ALIKES.find((marks) => marks.includes(group)) ?? [group]) };
}
