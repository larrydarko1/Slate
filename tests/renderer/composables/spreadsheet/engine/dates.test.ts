import { afterEach, describe, it, expect, vi } from 'vitest';

import {
    dateToSerial,
    findColumnDateOrder,
    formatDate,
    parseDate,
    serialToDate,
    setDateLocale,
    todaySerial,
} from '@/renderer/composables/spreadsheet/engine/dates';

describe('serial numbers', () => {
    it('counts days from the spreadsheet epoch', () => {
        expect(dateToSerial(1899, 12, 30)).toBe(0);
        expect(dateToSerial(2026, 1, 1)).toBe(46023);
    });

    it('round-trips through a calendar date', () => {
        expect(serialToDate(46023)).toEqual({ year: 2026, month: 1, day: 1 });
        expect(serialToDate(dateToSerial(2024, 2, 29))).toEqual({ year: 2024, month: 2, day: 29 });
    });

    it('rolls out-of-range parts over', () => {
        expect(dateToSerial(2026, 13, 1)).toBe(dateToSerial(2027, 1, 1));
        expect(dateToSerial(2026, 3, 0)).toBe(dateToSerial(2026, 2, 28));
    });

    it('drops a fraction of a day', () => {
        expect(serialToDate(46023.75)).toEqual({ year: 2026, month: 1, day: 1 });
    });

    it('reads today off the local calendar', () => {
        expect(todaySerial(new Date(2026, 2, 4, 23, 59))).toBe(dateToSerial(2026, 3, 4));
    });
});

describe('setDateLocale', () => {
    const march4 = dateToSerial(2026, 3, 4);

    afterEach(() => {
        setDateLocale('');
    });

    it.each([
        ['en-US', '03/04/2026'],
        ['it-IT', '04/03/2026'],
        ['de-DE', '04/03/2026'],
        ['ja-JP', '2026-03-04'],
    ])('writes dates the way %s does', (locale, written) => {
        setDateLocale(locale);
        expect(formatDate(march4)).toBe(written);
    });

    it('reads and writes dates in the system locale it is given', () => {
        setDateLocale('en-MT');
        expect(parseDate('12/11/2026')).toBe(dateToSerial(2026, 11, 12));
        expect(parseDate('13/11/2026')).toBe(dateToSerial(2026, 11, 13));
        expect(formatDate(dateToSerial(2026, 11, 13))).toBe('13/11/2026');
    });

    it('works out the order once, not for every date it reads or writes', () => {
        setDateLocale('it-IT');
        const formatters = vi.spyOn(Intl, 'DateTimeFormat');
        for (let day = 1; day <= 28; day++) formatDate(parseDate(`${String(day)}/03/2026`) ?? 0);
        expect(formatters).not.toHaveBeenCalled();
        formatters.mockRestore();
    });

    it('goes back to the default order when cleared', () => {
        const fallback = formatDate(march4);
        setDateLocale('ja-JP');
        setDateLocale('');
        expect(formatDate(march4)).toBe(fallback);
    });
});

describe('parseDate', () => {
    const march4 = dateToSerial(2026, 3, 4);

    it('reads an ISO date the same in every order', () => {
        expect(parseDate('2026-03-04', 'MDY')).toBe(march4);
        expect(parseDate('2026-03-04', 'DMY')).toBe(march4);
        expect(parseDate('2026/3/4', 'DMY')).toBe(march4);
    });

    it('reads the day and month in the order given', () => {
        expect(parseDate('04/03/2026', 'DMY')).toBe(march4);
        expect(parseDate('03/04/2026', 'MDY')).toBe(march4);
        expect(parseDate('4.3.2026', 'DMY')).toBe(march4);
        expect(parseDate('4-3-2026', 'DMY')).toBe(march4);
    });

    it('allows the spacing and trailing dot some locales write', () => {
        expect(parseDate('2026. 03. 04.', 'YMD')).toBe(march4);
    });

    it.each([
        ['04/03/26', 'DMY', dateToSerial(2026, 3, 4)],
        ['03/04/26', 'MDY', dateToSerial(2026, 3, 4)],
        ['1.2.29', 'DMY', dateToSerial(2029, 2, 1)],
        ['1.2.30', 'DMY', dateToSerial(1930, 2, 1)],
        ['31/12/99', 'DMY', dateToSerial(1999, 12, 31)],
    ] as const)("reads %s in %s with Excel's century for a two-digit year", (text, order, serial) => {
        expect(parseDate(text, order)).toBe(serial);
    });

    it.each(['2026年3月4日', '2026年03月04日', '2026 年 3 月 4 日', '2026년 3월 4일'])(
        'reads %s, labelled year, month and day, whatever the order',
        (text) => {
            expect(parseDate(text, 'MDY')).toBe(march4);
        },
    );

    it.each(['4 March 2026', '4 Mar 2026', '04-Mar-26', 'March 4, 2026', 'Mar 4 2026', 'MARCH 4, 2026', 'mar 4 2026'])(
        'reads %s, its month named in English, in any order',
        (text) => {
            expect(parseDate(text, 'DMY')).toBe(march4);
            expect(parseDate(text, 'MDY')).toBe(march4);
        },
    );

    it.each(['31/02/2026', '13/13/2026', '0/1/2026', '1/2/3', '26/3/4', '2026-03', '12.5', 'March 4', '2026-03-2026'])(
        'rejects %s',
        (text) => {
            expect(parseDate(text, 'DMY')).toBeNull();
        },
    );

    it.each(['Mar 2026', 'Room 4 2026', '32 March 2026', '31 February 2026', '2026年13月4日', '4 March 2026 noon'])(
        'rejects %s, a written date that is missing a part or does not exist',
        (text) => {
            expect(parseDate(text, 'DMY')).toBeNull();
        },
    );
});

describe('month names in the system language', () => {
    const march4 = dateToSerial(2026, 3, 4);

    afterEach(() => {
        setDateLocale('');
    });

    it.each([
        ['it-IT', '4 marzo 2026'],
        ['de-DE', '4. März 2026'],
        ['es-ES', '4 de marzo de 2026'],
        ['fr-FR', '4 mars 2026'],
        ['ru-RU', '4 марта 2026'],
        ['ru-RU', '4 март 2026'],
    ])('reads, set to %s, %s', (locale, text) => {
        setDateLocale(locale);
        expect(parseDate(text)).toBe(march4);
    });

    it('reads a short month name with its dot, as French writes février', () => {
        setDateLocale('fr-FR');
        expect(parseDate('4 févr. 2026')).toBe(dateToSerial(2026, 2, 4));
    });

    it('reads English the British way too', () => {
        setDateLocale('it-IT');
        expect(parseDate('4 Sept 2026')).toBe(dateToSerial(2026, 9, 4));
        expect(parseDate('4 Sep 2026')).toBe(dateToSerial(2026, 9, 4));
    });

    it("forgets a language's month names once the region changes", () => {
        setDateLocale('it-IT');
        setDateLocale('de-DE');
        expect(parseDate('4 marzo 2026')).toBeNull();
    });
});

describe('findColumnDateOrder', () => {
    it.each([
        [['Due', '04/03/2026', '25/12/2026'], 'DMY'],
        [['04/03/2026', '12/25/2026', ''], 'MDY'],
        [['31.1.26'], 'DMY'],
        [['04/03/2026', '05/06/2026'], null],
        [['25/12/2026', '12/25/2026'], null],
        [['2026-12-25', 'Total 25/12', '13'], null],
    ] as const)('finds %j in the order %s', (texts, order) => {
        expect(findColumnDateOrder(texts)).toBe(order);
    });
});

describe('formatDate', () => {
    const march4 = dateToSerial(2026, 3, 4);

    it.each([
        ['YMD', '2026-03-04'],
        ['DMY', '04/03/2026'],
        ['MDY', '03/04/2026'],
    ] as const)('writes %s as %s', (order, text) => {
        expect(formatDate(march4, order)).toBe(text);
    });

    it.each(['YMD', 'DMY', 'MDY'] as const)('reads back what it writes in %s', (order) => {
        expect(parseDate(formatDate(march4, order), order)).toBe(march4);
    });
});
