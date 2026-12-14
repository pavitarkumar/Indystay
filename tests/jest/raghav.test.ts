/**
 * ============================================================================
 * TEAM MEMBER 4: RAGHAV
 * MODULE OWNED : Platform Chat Safety Filter & Zod Input Validation Schemas
 * SOURCE FILES : src/utils/phone-filter.ts           -> containsPhoneNumber
 *                src/lib/validation/auth.schema.ts    -> registerSchema
 *                src/lib/validation/booking.schema.ts -> createBookingSchema
 * RUN COMMAND  : npm test -- raghav
 * ============================================================================
 *
 * HOW TO EXPLAIN TO SIR (RUBRIC OVERVIEW):
 * This test suite checks IndiStay's anti-bypass chat safety filter & form schemas:
 *   1. Blocks formatted & spaced-out phone numbers in guest-hotel chat (prevents off-platform fraud).
 *   2. Blocks evasive spelled-out digit words (e.g., "nine eight seven six five four three two").
 *   3. Allows legitimate hotel chat messages (check-in time, room number, guest count).
 *   4. Validates user registration payload (`registerSchema`) and rejects weak passwords (< 8 chars).
 *   5. Validates hotel booking payloads (`createBookingSchema`) and rejects `checkOutDate <= checkInDate`.
 *
 * ============================================================================
 * HOW TO INTENTIONALLY FAIL & RECOVER THIS TEST SUITE (DEMO FOR SIR):
 *
 * -> STEP 1 (FAIL CHAT SAFETY FILTER TEST):
 *    Open `src/utils/phone-filter.ts` around line 33:
 *      Original : if (wordMatches && wordMatches.length >= 7) {
 *      Change to: if (wordMatches && wordMatches.length >= 20) {
 *
 *    WHAT FUNCTIONALITY THIS AFFECTS IN THE APP:
 *    Users trying to bypass platform moderation by typing phone numbers in words
 *    (like "call me on nine eight seven six five four three two one zero") slip through
 *    the chat filter undetected!
 *    Run `npm test -- raghav` -> TC-02 immediately FAILS because `containsPhoneNumber` returns `false`.
 *
 * -> STEP 2 (ALTERNATIVE FAIL - PASSWORD LENGTH POLICY):
 *    Open `src/lib/validation/auth.schema.ts` around line 8:
 *      Original : .min(8, 'Password must be at least 8 characters')
 *      Change to: .min(20, 'Password must be at least 20 characters')
 *
 *    WHAT FUNCTIONALITY THIS AFFECTS IN THE APP:
 *    Standard 8-to-19 character user passwords get rejected on the Register page!
 *    TC-04 immediately FAILS because a valid 12-char password fails `registerSchema`.
 *
 * -> STEP 3 (PASS THE TEST AGAIN):
 *    Restore `>= 7` in `src/utils/phone-filter.ts` (and `.min(8, ...)` in
 *    `src/lib/validation/auth.schema.ts`), save, and run `npm test -- raghav`.
 *    All 5 test cases will PASS again.
 * ============================================================================
 */

import { describe, it, expect } from '@jest/globals';
import { containsPhoneNumber } from '@/utils/phone-filter';
import { registerSchema } from '@/lib/validation/auth.schema';
import { createBookingSchema } from '@/lib/validation/booking.schema';

describe('Raghav — Chat Phone Safety Filter & Zod Request Validation', () => {
  // TEST CASE 1: Detect standard, country-coded, and spaced-out digits
  it('TC-01: detects standard and spaced-out phone numbers in chat messages', () => {
    expect(containsPhoneNumber('Call me at +91 98765 43210')).toBe(true);
    expect(containsPhoneNumber('My number is 9 8 7 6 5 4 3 2 1 0')).toBe(true);
    expect(containsPhoneNumber('Reach on 98765-43210 please')).toBe(true);
  });

  // TEST CASE 2: Detect evasive spelled-out digit words
  it('TC-02: detects spelled-out English digit phone numbers to stop filter bypass', () => {
    expect(
      containsPhoneNumber('ping me nine eight seven six five four three two one zero')
    ).toBe(true);
  });

  // TEST CASE 3: Allow safe hospitality chat messages without false positives
  it('TC-03: allows normal guest check-in and room inquiry messages without false blocking', () => {
    expect(containsPhoneNumber('We will arrive at 11:30 AM for Room 204, 2 adults.')).toBe(false);
    expect(containsPhoneNumber('Please arrange extra pillows and early breakfast.')).toBe(false);
  });

  // TEST CASE 4: User registration schema validation & email normalization
  it('TC-04: validates user registration input, normalizes email, and rejects short passwords', () => {
    const valid = registerSchema.safeParse({
      name: 'Raghav Verma',
      email: 'RAGHAV@Example.COM',
      password: 'SecurePass#2026',
    });

    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.email).toBe('raghav@example.com');
      expect(valid.data.role).toBe('CUSTOMER'); // default role
    }

    const weakPassword = registerSchema.safeParse({
      name: 'Raghav Verma',
      email: 'raghav@example.com',
      password: '123',
    });
    expect(weakPassword.success).toBe(false);
  });

  // TEST CASE 5: Booking creation schema & checkOut > checkIn date rule
  it('TC-05: validates booking payload and rejects checkOutDate <= checkInDate', () => {
    const validBooking = createBookingSchema.safeParse({
      hotelId: '65f1a2b3c4d5e6f7a8b9c0d1',
      roomTypeId: '65f1a2b3c4d5e6f7a8b9c0d2',
      checkInDate: '2026-12-20',
      checkOutDate: '2026-12-23',
      adults: 2,
      numberOfRooms: 1,
      guestDetails: {
        fullName: 'Raghav Verma',
        email: 'raghav@indystay.com',
        phone: '9876543210',
      },
    });
    expect(validBooking.success).toBe(true);

    const invalidDateBooking = createBookingSchema.safeParse({
      hotelId: '65f1a2b3c4d5e6f7a8b9c0d1',
      roomTypeId: '65f1a2b3c4d5e6f7a8b9c0d2',
      checkInDate: '2026-12-23',
      checkOutDate: '2026-12-20', // checkOut before checkIn
      adults: 2,
      numberOfRooms: 1,
      guestDetails: {
        fullName: 'Raghav Verma',
        email: 'raghav@indystay.com',
        phone: '9876543210',
      },
    });
    expect(invalidDateBooking.success).toBe(false);
  });
});
