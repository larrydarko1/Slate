import { afterEach, describe, it, expect } from 'vitest';

import {
    detectType,
    isNumericType,
    resolveType,
    resolveTypeList,
    formatCellDisplay,
    getTypeAlignment,
    getTypeLabel,
    isCheckedValue,
    toFormulaType,
    type CellDataType,
} from '@/renderer/composables/spreadsheet/engine/cellTypes';
import { dateToSerial, formatDate } from '@/renderer/composables/spreadsheet/engine/dates';
import { setNumberLocale } from '@/renderer/composables/spreadsheet/engine/numbers';

afterEach(() => {
    setNumberLocale('');
});

describe('detectType', () => {
    // Empty / null
    it('returns empty for an empty string', () => {
        const result = detectType('');
        expect(result.type).toBe('empty');
        expect(result.numericValue).toBeNull();
    });

    // Booleans
    it.each([
        ['true', 1],
        ['TRUE', 1],
        ['false', 0],
        ['FALSE', 0],
    ])('detects boolean "%s"', (input, expected) => {
        const result = detectType(input);
        expect(result.type).toBe('boolean');
        expect(result.numericValue).toBe(expected);
    });

    // Currency USD
    it.each([
        ['$10', 10],
        ['$1,234.56', 1234.56],
        ['-$50.00', -50],
        ['$0.99', 0.99],
    ])('detects currency_usd "%s"', (input, expected) => {
        const result = detectType(input);
        expect(result.type).toBe('currency_usd');
        expect(result.numericValue).toBeCloseTo(expected);
    });

    // Currency EUR
    it.each([
        ['€10', 10],
        ['€1.234,56', 1234.56],
        ['-€50,00', -50],
        ['12,50€', 12.5],
    ])('detects currency_eur "%s"', (input, expected) => {
        const result = detectType(input);
        expect(result.type).toBe('currency_eur');
        expect(result.numericValue).toBeCloseTo(expected);
    });

    // Percentage
    it.each([
        ['50%', 0.5],
        ['100%', 1],
        ['12.5%', 0.125],
        ['-3%', -0.03],
    ])('detects percent "%s"', (input, expected) => {
        const result = detectType(input);
        expect(result.type).toBe('percent');
        expect(result.numericValue).toBeCloseTo(expected);
    });

    // Integer
    it.each([
        ['42', 42],
        ['-7', -7],
        ['0', 0],
    ])('detects integer "%s"', (input, expected) => {
        const result = detectType(input);
        expect(result.type).toBe('integer');
        expect(result.numericValue).toBe(expected);
    });

    // Float
    it.each([
        ['3.14', 3.14],
        ['-0.5', -0.5],
        ['.25', 0.25],
    ])('detects float "%s"', (input, expected) => {
        const result = detectType(input);
        expect(result.type).toBe('float');
        expect(result.numericValue).toBeCloseTo(expected);
    });

    // URL
    it.each(['http://example.com', 'https://example.com/path?q=1'])('detects url "%s"', (input) => {
        const result = detectType(input);
        expect(result.type).toBe('url');
        expect(result.numericValue).toBeNull();
    });

    // Text (fallback)
    it('detects an ISO date as its serial', () => {
        expect(detectType('2026-03-04')).toEqual({
            type: 'date',
            numericValue: dateToSerial(2026, 3, 4),
            rawInput: '2026-03-04',
        });
    });

    it('leaves a date that does not exist as text', () => {
        expect(detectType('2026-02-30').type).toBe('text');
    });

    it.each(['hello', 'abc123', 'not a number', '=SUM(A1)'])('detects text "%s"', (input) => {
        const result = detectType(input);
        expect(result.type).toBe('text');
        expect(result.numericValue).toBeNull();
    });

    it.each([
        ['1,234', 'integer', 1234],
        ['1,234.5', 'float', 1234.5],
        ['1,234.5%', 'percent', 12.345],
    ] as const)('reads %s, grouped the way the US writes it', (input, type, numericValue) => {
        expect(detectType(input)).toMatchObject({ type, numericValue });
    });

    it('leaves a comma decimal as text where the decimal mark is a point', () => {
        expect(detectType('1,5').type).toBe('text');
    });

    describe('where the decimal mark is a comma', () => {
        it.each([
            ['1,5', 'float', 1.5],
            ['-0,25', 'float', -0.25],
            ['1.234,5', 'float', 1234.5],
            ['1.234', 'integer', 1234],
            ['12,5%', 'percent', 0.125],
            ['€1.234,56', 'currency_eur', 1234.56],
            ['$1,234.56', 'currency_usd', 1234.56],
        ] as const)('reads %s as a %s', (input, type, numericValue) => {
            setNumberLocale('it-IT');
            expect(detectType(input)).toMatchObject({ type, numericValue });
        });

        it('leaves a point decimal as text, rather than reading it as thousands', () => {
            setNumberLocale('it-IT');
            expect(detectType('1.5').type).toBe('text');
        });
    });

    it("reads a file's convention when given it, whatever the system's", () => {
        expect(detectType('1.234,5', { decimalMark: ',' })).toMatchObject({ type: 'float', numericValue: 1234.5 });
        expect(detectType('12,5%', { decimalMark: ',' })).toMatchObject({ type: 'percent', numericValue: 0.125 });
        setNumberLocale('it-IT');
        expect(detectType('1,234.5', { decimalMark: '.' })).toMatchObject({ type: 'float', numericValue: 1234.5 });
    });
});

// ── isNumericType ────────────────────────────────────────────────────────────

describe('isNumericType', () => {
    it.each(['integer', 'float', 'percent', 'currency_eur', 'currency_usd', 'date'] as CellDataType[])(
        'returns true for %s',
        (t) => {
            expect(isNumericType(t)).toBe(true);
        },
    );

    it.each(['text', 'boolean', 'url', 'empty'] as CellDataType[])('returns false for %s', (t) => {
        expect(isNumericType(t)).toBe(false);
    });
});

// ── resolveType ──────────────────────────────────────────────────────────────

describe('resolveType', () => {
    it('keeps a date moved by a number a date, whichever side it is on', () => {
        expect(resolveType('date', 'integer')).toBe('date');
        expect(resolveType('float', 'date')).toBe('date');
    });

    it('takes the other type when one is empty', () => {
        expect(resolveType('empty', 'integer')).toBe('integer');
        expect(resolveType('float', 'empty')).toBe('float');
    });

    it('returns null when text meets numeric', () => {
        expect(resolveType('text', 'integer')).toBeNull();
        expect(resolveType('float', 'text')).toBeNull();
    });

    it('returns null when url meets numeric', () => {
        expect(resolveType('url', 'integer')).toBeNull();
    });

    it('keeps same numeric type', () => {
        expect(resolveType('integer', 'integer')).toBe('integer');
        expect(resolveType('currency_eur', 'currency_eur')).toBe('currency_eur');
    });

    it('promotes integer + float to float', () => {
        expect(resolveType('integer', 'float')).toBe('float');
        expect(resolveType('float', 'integer')).toBe('float');
    });

    it('first currency wins in mixed currency', () => {
        expect(resolveType('currency_usd', 'currency_eur')).toBe('currency_usd');
        expect(resolveType('currency_eur', 'currency_usd')).toBe('currency_eur');
    });

    it('promotes boolean + numeric to the numeric type', () => {
        expect(resolveType('boolean', 'integer')).toBe('integer');
        expect(resolveType('float', 'boolean')).toBe('float');
    });

    it('counts two booleans as a whole number', () => {
        expect(resolveType('boolean', 'boolean')).toBe('integer');
    });
});

// ── resolveTypeList ──────────────────────────────────────────────────────────

describe('resolveTypeList', () => {
    it('returns empty for an empty list', () => {
        expect(resolveTypeList([])).toBe('empty');
    });

    it('skips empties and returns the remaining type', () => {
        expect(resolveTypeList(['empty', 'integer', 'empty'])).toBe('integer');
    });

    it('returns null when incompatible types are mixed', () => {
        expect(resolveTypeList(['integer', 'text'])).toBeNull();
    });

    it('promotes through a list of compatible types', () => {
        expect(resolveTypeList(['integer', 'float', 'integer'])).toBe('float');
    });

    it('counts a list of booleans, even a single one, as a whole number', () => {
        expect(resolveTypeList(['boolean', 'boolean'])).toBe('integer');
        expect(resolveTypeList(['empty', 'boolean'])).toBe('integer');
    });
});

// ── formatCellDisplay: numeric formatting per type ───────────────────────────

describe('formatCellDisplay numeric formatting', () => {
    it('returns empty string for null', () => {
        expect(formatCellDisplay(null, 'integer')).toBe('');
    });

    it('formats integer', () => {
        expect(formatCellDisplay(42, 'integer')).toBe('42');
        expect(formatCellDisplay(3.7, 'integer')).toBe('4');
    });

    it.each([
        [42, '42'],
        [2.5, '2.5'],
        [7.333333, '7.33'],
    ])('shows a stepper holding %s without a forced decimal point', (value, shown) => {
        expect(formatCellDisplay(value, 'stepper')).toBe(shown);
    });

    it('shows a stepper with the decimals it was given', () => {
        expect(formatCellDisplay(2.5, 'stepper', 3)).toBe('2.500');
    });

    it('formats float with default precision', () => {
        expect(formatCellDisplay(3.14, 'float')).toBe('3.14');
        expect(formatCellDisplay(5, 'float')).toBe('5.0');
    });

    it('shows at most two decimals unless told otherwise', () => {
        expect(formatCellDisplay(2 / 3, 'float')).toBe('0.67');
        expect(formatCellDisplay(3.14159, 'float')).toBe('3.14');
        expect(formatCellDisplay(1.5, 'float')).toBe('1.5');
    });

    it('still marks a decimal that rounds to a whole number as a decimal', () => {
        expect(formatCellDisplay(0.999, 'float')).toBe('1.0');
    });

    it('formats float with custom decimal places', () => {
        expect(formatCellDisplay(3.14159, 'float', 2)).toBe('3.14');
    });

    it('formats currency_usd', () => {
        expect(formatCellDisplay(1234.5, 'currency_usd')).toBe('$1,234.50');
        expect(formatCellDisplay(-50, 'currency_usd')).toBe('-$50.00');
    });

    it('formats percent', () => {
        expect(formatCellDisplay(0.5, 'percent')).toBe('50%');
        expect(formatCellDisplay(0.125, 'percent')).toBe('12.5%');
    });

    it('shows a percent with at most two decimals unless told otherwise', () => {
        expect(formatCellDisplay(2 / 3, 'percent')).toBe('66.67%');
        expect(formatCellDisplay(0.99999, 'percent')).toBe('100%');
    });

    it('formats boolean', () => {
        expect(formatCellDisplay(1, 'boolean')).toBe('TRUE');
        expect(formatCellDisplay(0, 'boolean')).toBe('FALSE');
    });

    it('writes decimals with the decimal mark of the region', () => {
        setNumberLocale('it-IT');
        expect(formatCellDisplay(3.14159, 'float')).toBe('3,14');
        expect(formatCellDisplay(5, 'float')).toBe('5,0');
        expect(formatCellDisplay(3.14159, 'float', 3)).toBe('3,142');
        expect(formatCellDisplay(0.125, 'percent')).toBe('12,5%');
        expect(formatCellDisplay(0.125, 'percent', 2)).toBe('12,50%');
        expect(formatCellDisplay(2.5, 'stepper')).toBe('2,5');
        expect(formatCellDisplay(2.5, 'stepper', 2)).toBe('2,50');
        expect(formatCellDisplay(1234, 'integer')).toBe('1234');
    });

    it('keeps each currency in its own convention, whatever the region', () => {
        setNumberLocale('it-IT');
        expect(formatCellDisplay(1234.5, 'currency_usd')).toBe('$1,234.50');
        expect(formatCellDisplay(1234.5, 'currency_eur')).toBe('€1.234,50');
    });
});

// ── formatCellDisplay ────────────────────────────────────────────────────────

describe('formatCellDisplay', () => {
    it('passes through text values', () => {
        expect(formatCellDisplay('hello', 'text')).toBe('hello');
    });

    it('passes through error strings', () => {
        expect(formatCellDisplay('#DIV/0!', 'integer')).toBe('#DIV/0!');
    });

    it('returns empty string for null/empty', () => {
        expect(formatCellDisplay(null, 'empty')).toBe('');
    });

    it('formats numeric values according to type', () => {
        expect(formatCellDisplay(42, 'integer')).toBe('42');
        expect(formatCellDisplay(0.5, 'percent')).toBe('50%');
    });

    it('writes a date serial as a date', () => {
        const serial = dateToSerial(2026, 3, 4);
        expect(formatCellDisplay(serial, 'date')).toBe(formatDate(serial));
    });

    it('writes a checkbox as TRUE or FALSE, and an empty one as nothing', () => {
        expect(formatCellDisplay(true, 'checkbox')).toBe('TRUE');
        expect(formatCellDisplay(0, 'checkbox')).toBe('FALSE');
        expect(formatCellDisplay(null, 'checkbox')).toBe('');
    });
});

describe('isCheckedValue', () => {
    it.each([true, 1, -2, 'TRUE', 'x'])('reads %s as ticked', (value) => {
        expect(isCheckedValue(value)).toBe(true);
    });

    it.each([false, 0, '', null, undefined, Number.NaN])('reads %s as unticked', (value) => {
        expect(isCheckedValue(value)).toBe(false);
    });
});

describe('toFormulaType', () => {
    it('hands formulas a checkbox as a boolean', () => {
        expect(toFormulaType('checkbox', true)).toBe('boolean');
    });

    it('hands formulas a star rating as a whole number', () => {
        expect(toFormulaType('rating', 3)).toBe('integer');
    });

    it.each([
        [42, 'integer'],
        [null, 'integer'],
        [2.5, 'float'],
    ])('hands formulas a stepper holding %s as a plain number of its kind', (value, type) => {
        expect(toFormulaType('stepper', value)).toBe(type);
    });

    it('leaves every other type as it is', () => {
        expect(toFormulaType('currency_usd', 5)).toBe('currency_usd');
        expect(toFormulaType('boolean', true)).toBe('boolean');
    });
});

// ── getTypeAlignment ─────────────────────────────────────────────────────────

describe('getTypeAlignment', () => {
    it('right-aligns numeric types', () => {
        expect(getTypeAlignment('integer')).toBe('right');
        expect(getTypeAlignment('currency_usd')).toBe('right');
        expect(getTypeAlignment('date')).toBe('right');
        expect(getTypeAlignment('stepper')).toBe('right');
    });

    it('centers booleans, checkboxes and star ratings', () => {
        expect(getTypeAlignment('boolean')).toBe('center');
        expect(getTypeAlignment('checkbox')).toBe('center');
        expect(getTypeAlignment('rating')).toBe('center');
    });

    it('left-aligns text and urls', () => {
        expect(getTypeAlignment('text')).toBe('left');
        expect(getTypeAlignment('url')).toBe('left');
    });
});

// ── getTypeLabel ─────────────────────────────────────────────────────────────

describe('getTypeLabel', () => {
    it('returns human-readable labels', () => {
        expect(getTypeLabel('integer')).toBe('Integer');
        expect(getTypeLabel('currency_eur')).toBe('Euro (€)');
        expect(getTypeLabel('percent')).toBe('Percent (%)');
        expect(getTypeLabel('empty')).toBe('Empty');
        expect(getTypeLabel('date')).toBe('Date');
        expect(getTypeLabel('checkbox')).toBe('Checkbox');
        expect(getTypeLabel('rating')).toBe('Star rating');
        expect(getTypeLabel('stepper')).toBe('Stepper');
    });
});
