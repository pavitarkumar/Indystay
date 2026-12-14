/**
 * ============================================================================
 * TEAM MEMBER 3: PRIYANSHU
 * MODULE OWNED : Stay Date Intervals & Intelligent Location Search Engine
 * SOURCE FILES : src/utils/date.ts                  -> parseDateOnly, calculateNights, areIntervalsOverlapping
 *                src/lib/search/locationFilter.ts   -> buildLocationSearchFilter, rankHotelsBySearchRelevance
 * RUN COMMAND  : npm test -- priyanshu
 * ============================================================================
 *
 * HOW TO EXPLAIN TO SIR (RUBRIC OVERVIEW):
 * This test suite tests IndiStay's stay calendar & destination search engine:
 *   1. `parseDateOnly` normalizes Indian (`DD-MM-YYYY`) & ISO (`YYYY-MM-DD`) dates to UTC midnight.
 *   2. `calculateNights` calculates stay duration accurately and clamps invalid reversed dates to 0.
 *   3. `areIntervalsOverlapping` prevents double bookings while allowing same-day checkout -> check-in.
 *   4. `buildLocationSearchFilter` extracts known cities from messy queries like "Golden Temple, Amritsar, India".
 *   5. `rankHotelsBySearchRelevance` puts exact city matches above locality or partial matches.
 *
 * ============================================================================
 * HOW TO INTENTIONALLY FAIL & RECOVER THIS TEST SUITE (DEMO FOR SIR):
 *
 * -> STEP 1 (FAIL DATE OVERLAP TEST):
 *    Open `src/utils/date.ts` around line 78:
 *      Original : return s1 < e2 && e1 > s2;
 *      Change to: return s1 <= e2 && e1 >= s2;
 *
 *    WHAT FUNCTIONALITY THIS AFFECTS IN THE APP:
 *    Hotels use half-open stay intervals `[checkIn, checkOut)` so Guest B can check in
 *    at 2:00 PM on the same day Guest A checks out at 11:00 AM. Changing `<` to `<=`
 *    falsely marks back-to-back bookings as a double-booking conflict, blocking valid rooms!
 *    Run `npm test -- priyanshu` -> TC-03 immediately FAILS.
 *
 * -> STEP 2 (ALTERNATIVE FAIL - SEARCH CITY DETECTION):
 *    Open `src/lib/search/locationFilter.ts` around line 18:
 *      Temporarily remove `'amritsar'` from `KNOWN_INDIAN_CITIES`.
 *
 *    WHAT FUNCTIONALITY THIS AFFECTS IN THE APP:
 *    Searching "Golden Temple, Amritsar, India" stops identifying Amritsar as a city,
 *    causing the `/hotels` search page to fail strict city matching and miss properties.
 *    TC-04 immediately FAILS (`identifiedCity` becomes `null` instead of `'amritsar'`).
 *
 * -> STEP 3 (PASS THE TEST AGAIN):
 *    Restore `return s1 < e2 && e1 > s2;` in `src/utils/date.ts` (or `'amritsar'` in
 *    `locationFilter.ts`), save, and run `npm test -- priyanshu`.
 *    All 5 test cases will PASS again.
 * ============================================================================
 */

import { describe, it, expect } from '@jest/globals';
import {
  parseDateOnly,
  calculateNights,
  areIntervalsOverlapping,
  formatDateYYYYMMDD,
} from '@/utils/date';
import {
  buildLocationSearchFilter,
  rankHotelsBySearchRelevance,
} from '@/lib/search/locationFilter';

describe('Priyanshu — Stay Date Intervals & Location Search Engine', () => {
  // TEST CASE 1: Date normalization across formats + invalid input guards
  it('TC-01: parses DD-MM-YYYY and YYYY-MM-DD dates to UTC midnight and rejects empty/invalid inputs', () => {
    const isoDate = parseDateOnly('2026-11-10');
    const indianDate = parseDateOnly('10-11-2026');

    expect(formatDateYYYYMMDD(isoDate)).toBe('2026-11-10');
    expect(formatDateYYYYMMDD(indianDate)).toBe('2026-11-10');
    expect(() => parseDateOnly('')).toThrow('Empty date string');
    expect(() => parseDateOnly('not-a-valid-date')).toThrow();
  });

  // TEST CASE 2: Night calculation between check-in and check-out
  it('TC-02: calculates stay nights accurately and returns 0 when checkOut <= checkIn', () => {
    expect(calculateNights('2026-12-01', '2026-12-05')).toBe(4);
    expect(calculateNights('2026-12-05', '2026-12-05')).toBe(0);
    expect(calculateNights('2026-12-10', '2026-12-05')).toBe(0);
  });

  // TEST CASE 3: Half-open interval [checkIn, checkOut) double-booking check
  it('TC-03: detects overlapping stays while allowing same-day checkout and check-in turnover', () => {
    // Overlapping stays: Oct 1-5 and Oct 3-7 share Oct 3 & 4
    expect(
      areIntervalsOverlapping('2026-10-01', '2026-10-05', '2026-10-03', '2026-10-07')
    ).toBe(true);

    // Back-to-back stays: Guest A leaves Oct 5 morning, Guest B arrives Oct 5 afternoon (NO overlap)
    expect(
      areIntervalsOverlapping('2026-10-01', '2026-10-05', '2026-10-05', '2026-10-08')
    ).toBe(false);
  });

  // TEST CASE 4: Intelligent city extraction from composite location strings
  it('TC-04: extracts known Indian city from composite landmark search queries', () => {
    const result = buildLocationSearchFilter('Golden Temple, Amritsar, Punjab, India');

    expect(result.identifiedCity).toBe('amritsar');
    expect(result.primaryDisplayCity).toBe('Amritsar');
    expect(result.filter).toHaveProperty('city');
  });

  // TEST CASE 5: Relevance ranking puts exact city matches on top
  it('TC-05: ranks hotels matching city ahead of locality-only or non-matching hotels', () => {
    const hotels = [
      { name: 'Mountain Retreat', city: 'Manali', locality: 'Mall Road' },
      { name: 'Heritage Haveli', city: 'Jaipur', locality: 'Pink City' },
      { name: 'Fort View Inn', city: 'Udaipur', locality: 'Amer Road' },
    ];

    const ranked = rankHotelsBySearchRelevance(hotels, 'Amer Road, Jaipur');

    // City match ('Jaipur') scores 100, locality match ('Amer Road') scores 50, unrelated scores 0
    expect(ranked[0].name).toBe('Heritage Haveli');
    expect(ranked[1].name).toBe('Fort View Inn');
    expect(ranked[2].name).toBe('Mountain Retreat');
  });
});
