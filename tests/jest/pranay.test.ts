/**
 * ============================================================================
 * TEAM MEMBER 2: PRANAY
 * MODULE OWNED : Role-Based Access Control (RBAC) & Password Hashing Security
 * SOURCE FILES : src/lib/auth/rbac.ts     -> requireAuth, requireRole, requireSuperAdmin
 *                src/lib/auth/password.ts -> hashPassword, verifyPassword
 * RUN COMMAND  : npm test -- pranay
 * ============================================================================
 *
 * HOW TO EXPLAIN TO SIR (RUBRIC OVERVIEW):
 * This test suite validates IndiStay's authentication & authorization layer:
 *   1. `requireAuth` rejects unauthenticated (`null`) visitors with `UnauthorizedError`.
 *   2. `requireAuth` allows logged-in users and returns their verified session object.
 *   3. `requireRole` blocks a `CUSTOMER` from accessing `HOTEL_ADMIN` / `SUPER_ADMIN` routes.
 *   4. `requireSuperAdmin` restricts Super Admin operations strictly to `SUPER_ADMIN`.
 *   5. `hashPassword` & `verifyPassword` securely hash passwords using bcrypt and verify matches.
 *
 * ============================================================================
 * HOW TO INTENTIONALLY FAIL & RECOVER THIS TEST SUITE (DEMO FOR SIR):
 *
 * -> STEP 1 (FAIL RBAC TEST):
 *    Open `src/lib/auth/rbac.ts` around line 36:
 *      Original : return requireRole(user, ['SUPER_ADMIN']);
 *      Change to: return requireRole(user, ['SUPER_ADMIN', 'CUSTOMER']);
 *
 *    WHAT FUNCTIONALITY THIS AFFECTS IN THE APP:
 *    Any normal CUSTOMER would suddenly gain Super Admin privileges (able to
 *    approve/suspend hotels and edit all platform users — a critical security breach!).
 *    Run `npm test -- pranay` -> TC-04 immediately FAILS because `customerUser`
 *    no longer throws `ForbiddenError`.
 *
 * -> STEP 2 (ALTERNATIVE FAIL - PASSWORD VERIFICATION):
 *    Open `src/lib/auth/password.ts` around line 10:
 *      Original : return bcrypt.compare(password, hash);
 *      Change to: return false;
 *
 *    WHAT FUNCTIONALITY THIS AFFECTS IN THE APP:
 *    All users are locked out and nobody can sign in even with the correct password!
 *    TC-05 immediately FAILS because `verifyPassword` returns `false` for the right password.
 *
 * -> STEP 3 (PASS THE TEST AGAIN):
 *    Restore `['SUPER_ADMIN']` in `src/lib/auth/rbac.ts` (and `bcrypt.compare(password, hash)`
 *    in `src/lib/auth/password.ts`), save, and run `npm test -- pranay`.
 *    All 5 test cases will PASS again.
 * ============================================================================
 */

import { describe, it, expect } from '@jest/globals';
import {
  requireAuth,
  requireRole,
  requireSuperAdmin,
  UnauthorizedError,
  ForbiddenError,
} from '@/lib/auth/rbac';
import { hashPassword, verifyPassword } from '@/lib/auth/password';
import type { SessionUser } from '@/lib/auth/session';

describe('Pranay — RBAC Authorization & Bcrypt Password Security', () => {
  const customerUser: SessionUser = {
    id: 'cust_001',
    email: 'guest@indystay.com',
    name: 'Aarav Sharma',
    role: 'CUSTOMER',
  };

  const hotelAdminUser: SessionUser = {
    id: 'hotel_002',
    email: 'manager@royalpalace.com',
    name: 'Vikram Singh',
    role: 'HOTEL_ADMIN',
    assignedHotelId: '65f1a2b3c4d5e6f7a8b9c0d1',
  };

  const superAdminUser: SessionUser = {
    id: 'admin_003',
    email: 'admin@indistay.com',
    name: 'Platform Super Admin',
    role: 'SUPER_ADMIN',
  };

  // TEST CASE 1: Block unauthenticated requests
  it('TC-01: throws UnauthorizedError when session user is null', () => {
    // Assert: Visiting protected route without login cookie throws UnauthorizedError
    expect(() => requireAuth(null)).toThrow(UnauthorizedError);
  });

  // TEST CASE 2: Allow authenticated user session
  it('TC-02: allows authenticated user through requireAuth and preserves identity', () => {
    // Act & Assert: Logged-in user passes authentication guard intact
    const authed = requireAuth(customerUser);
    expect(authed.id).toBe('cust_001');
    expect(authed.role).toBe('CUSTOMER');
  });

  // TEST CASE 3: Prevent privilege escalation from Customer to Hotel Admin
  it('TC-03: blocks CUSTOMER from accessing HOTEL_ADMIN or SUPER_ADMIN endpoints', () => {
    // Assert: Customer trying to access hotel admin dashboard triggers ForbiddenError
    expect(() => requireRole(customerUser, ['HOTEL_ADMIN', 'SUPER_ADMIN'])).toThrow(
      ForbiddenError
    );
    // Hotel Admin IS allowed on the same check
    expect(requireRole(hotelAdminUser, ['HOTEL_ADMIN', 'SUPER_ADMIN'])).toEqual(hotelAdminUser);
  });

  // TEST CASE 4: Strictly isolate Super Admin privileges
  it('TC-04: restricts requireSuperAdmin exclusively to SUPER_ADMIN role', () => {
    // Assert: Both Customer and Hotel Admin are denied; only Super Admin succeeds
    expect(() => requireSuperAdmin(customerUser)).toThrow(ForbiddenError);
    expect(() => requireSuperAdmin(hotelAdminUser)).toThrow(ForbiddenError);
    expect(requireSuperAdmin(superAdminUser)).toEqual(superAdminUser);
  });

  // TEST CASE 5: Bcrypt password hashing & verification
  it('TC-05: hashes plain passwords with bcrypt and verifies correct vs wrong passwords', async () => {
    const plainPassword = 'IndiStay#Secure2026';

    // Act: Hash password and check verification
    const hashed = await hashPassword(plainPassword);
    const isMatch = await verifyPassword(plainPassword, hashed);
    const isWrongMatch = await verifyPassword('WrongPassword123', hashed);

    // Assert: Hash differs from plain text, valid password matches, wrong password fails
    expect(hashed).not.toBe(plainPassword);
    expect(hashed.startsWith('$2')).toBe(true);
    expect(isMatch).toBe(true);
    expect(isWrongMatch).toBe(false);
  });
});
