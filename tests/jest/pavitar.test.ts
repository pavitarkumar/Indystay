/**
 * ============================================================================
 * TEAM MEMBER 1: PAVITAR
 * MODULE OWNED : Booking Pricing, GST Tax & Loyalty Discount Engine
 * SOURCE FILE  : src/utils/pricing.ts -> calculateBookingPrice()
 * RUN COMMAND  : npm test -- pavitar
 * ============================================================================
 *
 * HOW TO EXPLAIN TO SIR (RUBRIC OVERVIEW):
 * This test suite verifies 5 core financial behaviors of IndiStay's booking
 * billing engine (`calculateBookingPrice` in `src/utils/pricing.ts`):
 *   1. Single-night, single-room billing with 12% GST (6% CGST + 6% SGST).
 *   2. Multi-night, multi-room total calculation & tax splitting.
 *   3. 100% Free Night Loyalty reward on a 1-night stay (total = Rs 0, tax = Rs 0).
 *   4. Loyalty Free Night discount applied to exactly 1 night in a multi-night stay.
 *   5. Validation guards rejecting invalid inputs (negative price, 0 nights, 0 rooms).
 *
 * ============================================================================
 * HOW TO INTENTIONALLY FAIL & RECOVER THIS TEST SUITE (DEMO FOR SIR):
 *
 * -> STEP 1 (FAIL THE TEST):
 *    Open `src/utils/pricing.ts` around line 57:
 *      Original : const taxRatePercent = 12;
 *      Change to: const taxRatePercent = 18;
 *
 *    WHAT FUNCTIONALITY THIS AFFECTS IN THE APP:
 *    Hotels under Rs 7,500/night legally charge 12% GST (6% CGST + 6% SGST) in India.
 *    Changing `taxRatePercent` to 18% overcharges every customer by 6% extra tax
 *    on checkout and breaks invoice CGST/SGST tax breakdown.
 *
 *    Run `npm test -- pavitar` -> Tests 1, 2, and 4 immediately FAIL because
 *    `taxesAndFees`, `totalPrice`, `cgstAmount`, and `sgstAmount` no longer match.
 *
 * -> STEP 2 (ALTERNATIVE FAIL - LOYALTY DISCOUNT):
 *    Open `src/utils/pricing.ts` around line 51:
 *      Original : const loyaltyDiscountAmount = applyLoyaltyFreeNight ? Math.min(baseTotal, Math.round(basePricePerNight * 1)) : 0;
 *      Change to: const loyaltyDiscountAmount = 0;
 *
 *    WHAT FUNCTIONALITY THIS AFFECTS IN THE APP:
 *    Royalty Club members who unlocked a 1-Day Free Stay voucher would still
 *    be charged full price! Tests 3 and 4 immediately FAIL.
 *
 * -> STEP 3 (PASS THE TEST AGAIN):
 *    Restore `taxRatePercent = 12` (and original loyalty discount line) in
 *    `src/utils/pricing.ts`, save the file, and run `npm test -- pavitar`.
 *    All 5 test cases will PASS again.
 * ============================================================================
 */

import { describe, it, expect } from '@jest/globals';
import { calculateBookingPrice } from '@/utils/pricing';

describe('Pavitar — Booking Pricing, GST & Loyalty Billing Engine', () => {
  // TEST CASE 1: Single room, single night + 12% GST (6% CGST + 6% SGST)
  it('TC-01: calculates single night single room total with 12% GST (6% CGST + 6% SGST)', () => {
    // Arrange: Base rate Rs 3,000 for 1 night, 1 room, no loyalty discount
    const result = calculateBookingPrice(3000, 1, 1, '2026-12-15', false);

    // Assert: Base = 3000, 12% GST = 360 (180 CGST + 180 SGST), Final Total = 3360
    expect(result.baseTotal).toBe(3000);
    expect(result.taxRatePercent).toBe(12);
    expect(result.taxesAndFees).toBe(360);
    expect(result.cgstAmount).toBe(180);
    expect(result.sgstAmount).toBe(180);
    expect(result.totalPrice).toBe(3360);
  });

  // TEST CASE 2: Multi-night, multi-room booking math
  it('TC-02: calculates multi-night and multi-room pricing accurately', () => {
    // Arrange: Rs 2,500/night * 3 nights * 2 rooms = Rs 15,000 base
    const result = calculateBookingPrice(2500, 3, 2, '2026-12-20', false);

    // Assert: 12% GST on 15,000 = 1,800 -> Total = 16,800; daily breakdown has 3 nights
    expect(result.baseTotal).toBe(15000);
    expect(result.taxesAndFees).toBe(1800);
    expect(result.totalPrice).toBe(16800);
    expect(result.dailyBreakdown).toHaveLength(3);
  });

  // TEST CASE 3: 5-Slice Royalty 1-Day Free Night on a 1-night stay
  it('TC-03: applies 100% free night loyalty discount with Rs 0 total on 1-night stay', () => {
    // Arrange: Guest applies unlocked Royalty Free Night on a Rs 4,000 room for 1 night
    const result = calculateBookingPrice(4000, 1, 1, '2026-12-22', true);

    // Assert: Full Rs 4,000 discounted, net base = 0, GST = 0, total payable = Rs 0
    expect(result.appliedLoyaltyFreeNight).toBe(true);
    expect(result.loyaltyDiscountAmount).toBe(4000);
    expect(result.discountedBaseTotal).toBe(0);
    expect(result.taxesAndFees).toBe(0);
    expect(result.totalPrice).toBe(0);
    expect(result.dailyBreakdown[0].isLoyaltyFreeNight).toBe(true);
  });

  // TEST CASE 4: Loyalty reward discounts exactly 1 night on multi-night stay
  it('TC-04: discounts exactly 1 night on a multi-night stay when Royalty reward is applied', () => {
    // Arrange: Rs 4,000/night * 3 nights = Rs 12,000 base; 1 night free (-4,000) -> Rs 8,000 taxable
    const result = calculateBookingPrice(4000, 3, 1, '2026-12-25', true);

    // Assert: Net base = 8,000, 12% GST = 960, Total = 8,960; Night 1 = Rs 0, Night 2 = Rs 4,000
    expect(result.baseTotal).toBe(12000);
    expect(result.loyaltyDiscountAmount).toBe(4000);
    expect(result.discountedBaseTotal).toBe(8000);
    expect(result.taxesAndFees).toBe(960);
    expect(result.totalPrice).toBe(8960);
    expect(result.dailyBreakdown[0].amount).toBe(0);
    expect(result.dailyBreakdown[1].amount).toBe(4000);
  });

  // TEST CASE 5: Input boundary guards prevent invalid billing states
  it('TC-05: throws validation errors for negative base price, zero nights, or zero rooms', () => {
    // Assert: Each invalid argument triggers its protective domain error
    expect(() => calculateBookingPrice(-500, 1, 1)).toThrow('Base price cannot be negative');
    expect(() => calculateBookingPrice(2000, 0, 1)).toThrow('Stay must be at least 1 night');
    expect(() => calculateBookingPrice(2000, 2, 0)).toThrow('Must book at least 1 room');
  });
});
