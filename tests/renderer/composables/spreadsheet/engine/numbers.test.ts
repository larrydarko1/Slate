import { afterEach, describe, expect, it } from 'vitest';

import {
    parsePlainNumber,
    setNumberLocale,
    systemNumberLocale,
    toLocalDecimal,
} from '@/renderer/composables/spreadsheet/engine/numbers';

afterEach(() => {
    setNumberLocale('');
});

describe('parsePlainNumber', () => {
    it.each([
        ['en-US', '1234.5', 1234.5, false],
        ['en-US', '1,234.5', 1234.5, false],
        ['en-US', '1,234,567', 1_234_567, true],
        ['en-US', '-0.25', -0.25, false],
        ['en-US', '.5', 0.5, false],
        ['it-IT', '1234,5', 1234.5, false],
        ['it-IT', '1.234,5', 1234.5, false],
        ['it-IT', '1.234', 1234, true],
        ['de-DE', '-12,75', -12.75, false],
        ['fr-FR', '1 234,5', 1234.5, false],
        ['fr-FR', '1\u202f234,5', 1234.5, false],
        ['de-CH', "1'234.5", 1234.5, false],
        ['de-CH', '1\u2019234.5', 1234.5, false],
        ['en-IN', '1,23,456', 123_456, true],
        ['en-IN', '-12,34,567.25', -1_234_567.25, false],
        ['en-US', '1,23,456', 123_456, true],
        ['en-GB', '1,00,00,000', 10_000_000, true],
    ] as const)('reads %s %s as %d', (locale, text, value, isWhole) => {
        setNumberLocale(locale);
        expect(parsePlainNumber(text)).toEqual({ value, isWhole });
    });

    it.each([
        ['en-US', '1,5', 'a comma that is not a thousands group'],
        ['en-US', '1.234,5', 'the other convention'],
        ['it-IT', '1.5', 'a point that is not a thousands group'],
        ['it-IT', '1,234.5', 'the other convention'],
        ['en-US', '12,34', 'a group of two digits'],
        ['en-US', ',234', 'a group with nothing before it'],
        ['en-US', '1.2.3', 'two decimal points'],
        ['en-US', '1 234', 'a space where the locale groups with a comma'],
        ['en-US', '1e5', 'an exponent'],
        ['en-IN', '1,23,45', 'twos with no group of three at the end'],
        ['en-IN', '123,45,678', 'three digits before a group of two'],
        ['it-IT', '1.23.456', "India's grouping where a point groups thousands"],
        ['fr-FR', '1 23 456', "India's grouping where a space groups thousands"],
        ['en-US', '', 'nothing'],
        ['en-US', '-', 'a sign alone'],
    ] as const)('refuses %s %s: %s', (locale, text, _reason) => {
        setNumberLocale(locale);
        expect(parsePlainNumber(text)).toBeNull();
    });

    it("reads a file's convention whatever the system's", () => {
        setNumberLocale('en-US');
        expect(parsePlainNumber('1.234,5', ',')).toEqual({ value: 1234.5, isWhole: false });
        expect(parsePlainNumber('1,5', '.')).toBeNull();
        setNumberLocale('it-IT');
        expect(parsePlainNumber('1,234.5', '.')).toEqual({ value: 1234.5, isWhole: false });
        expect(parsePlainNumber('1.5', ',')).toBeNull();
    });

    it("reads India's grouping in a comma-separated file, and not in a semicolon one", () => {
        setNumberLocale('it-IT');
        expect(parsePlainNumber('1,23,456.5', '.')).toEqual({ value: 123_456.5, isWhole: false });
        expect(parsePlainNumber('1 23 456', '.')).toBeNull();
        expect(parsePlainNumber('1.23.456', ',')).toBeNull();
    });

    it('reads a file grouped with spaces, as one saved in France is', () => {
        expect(parsePlainNumber('1\u00a0234,5', ',')).toEqual({ value: 1234.5, isWhole: false });
    });

    it('falls back to a point for a locale with marks of its own', () => {
        setNumberLocale('ar-EG');
        expect(parsePlainNumber('1,234.5')).toEqual({ value: 1234.5, isWhole: false });
    });
});

describe('toLocalDecimal', () => {
    it.each([
        ['en-US', '12.5'],
        ['it-IT', '12,5'],
        ['fr-FR', '12,5'],
    ])('writes 12.5 the way %s does', (locale, written) => {
        setNumberLocale(locale);
        expect(toLocalDecimal('12.5')).toBe(written);
    });
});

describe('setNumberLocale', () => {
    it('hands back the locale it was given, and nothing once reset', () => {
        setNumberLocale('it-IT');
        expect(systemNumberLocale()).toBe('it-IT');
        setNumberLocale('');
        expect(systemNumberLocale()).toBeUndefined();
    });
});
