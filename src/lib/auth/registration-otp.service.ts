import { User } from '@/models/User';
import { EmailOtp } from '@/models/EmailOtp';
import { hashPassword } from '@/lib/auth/password';
import {
  generateNumericOtp,
  hashOtp,
  sendRegistrationOtpEmail,
  sendPasswordResetOtpEmail,
  sendPasswordChangedAlertEmail,
} from '@/lib/email/mailer';

export class OtpServiceError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'OtpServiceError';
    this.statusCode = statusCode;
  }
}

const OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds backend rate limit
const MAX_OTP_ATTEMPTS = 5;

async function enforceResendCooldown(key: string): Promise<void> {
  const existing = await EmailOtp.findOne({ email: key });
  if (existing && existing.updatedAt) {
    const elapsedMs = Date.now() - existing.updatedAt.getTime();
    if (elapsedMs < RESEND_COOLDOWN_MS) {
      const waitSeconds = Math.ceil((RESEND_COOLDOWN_MS - elapsedMs) / 1000);
      throw new OtpServiceError(
        `Please wait ${waitSeconds} second(s) before requesting another OTP.`,
        429
      );
    }
  }
}

function handleSmtpError(err: unknown): never {
  const msg = err instanceof Error ? err.message : String(err);
  const code = (err as { code?: string; responseCode?: number })?.code;
  const responseCode = (err as { responseCode?: number })?.responseCode;

  if (code === 'EAUTH' || responseCode === 535) {
    throw new OtpServiceError(
      'Gmail SMTP authentication failed (535). Please update SMTP_PASSWORD in .env.local with a 16-character Google App Password.',
      502
    );
  }

  throw new OtpServiceError(`Failed to send verification email: ${msg}`, 502);
}

/**
 * Generates a 6-digit OTP, stores its SHA-256 hash in MongoDB with a 5-minute TTL,
 * enforces a 60-second resend cooldown, and sends it to the user's email via Nodemailer.
 */
export async function issueRegistrationOtp(params: {
  name: string;
  email: string;
}): Promise<{ expiresInSeconds: number }> {
  const normalizedEmail = params.email.toLowerCase().trim();

  const existingUser = await User.findOne({ email: normalizedEmail });
  if (existingUser) {
    throw new OtpServiceError('An account with this email address already exists', 409);
  }

  await enforceResendCooldown(normalizedEmail);

  const otp = generateNumericOtp();
  const otpHash = hashOtp(normalizedEmail, otp);
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_MS);

  await EmailOtp.findOneAndUpdate(
    { email: normalizedEmail },
    {
      email: normalizedEmail,
      otpHash,
      attempts: 0,
      expiresAt,
    },
    { upsert: true, new: true }
  );

  try {
    await sendRegistrationOtpEmail(normalizedEmail, params.name.trim(), otp);
  } catch (err: unknown) {
    handleSmtpError(err);
  }

  return { expiresInSeconds: OTP_EXPIRY_MS / 1000 };
}

/**
 * Verifies the submitted 6-digit OTP for a registration email and consumes it on success.
 */
export async function verifyAndConsumeRegistrationOtp(
  email: string,
  otp: string
): Promise<void> {
  const normalizedEmail = email.toLowerCase().trim();
  const record = await EmailOtp.findOne({ email: normalizedEmail });

  if (!record || record.expiresAt.getTime() < Date.now()) {
    if (record) {
      await EmailOtp.deleteOne({ _id: record._id });
    }
    throw new OtpServiceError(
      'OTP has expired or was not requested. Please request a new OTP.',
      400
    );
  }

  if (record.attempts >= MAX_OTP_ATTEMPTS) {
    throw new OtpServiceError(
      'Too many incorrect OTP attempts. Please request a fresh OTP.',
      429
    );
  }

  const submittedHash = hashOtp(normalizedEmail, otp);
  if (submittedHash !== record.otpHash) {
    record.attempts += 1;
    await record.save();
    throw new OtpServiceError(
      `Invalid verification OTP. ${Math.max(0, MAX_OTP_ATTEMPTS - record.attempts)} attempt(s) remaining.`,
      400
    );
  }

  await EmailOtp.deleteOne({ _id: record._id });
}

/**
 * Issues a 6-digit password reset OTP for an existing account with 60s cooldown.
 */
export async function issuePasswordResetOtp(
  email: string
): Promise<{ expiresInSeconds: number }> {
  const normalizedEmail = email.toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail });

  if (!user) {
    throw new OtpServiceError('No account found with this email address.', 404);
  }

  const resetKey = `reset:${normalizedEmail}`;
  await enforceResendCooldown(resetKey);

  const otp = generateNumericOtp();
  const otpHash = hashOtp(resetKey, otp);
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_MS);

  await EmailOtp.findOneAndUpdate(
    { email: resetKey },
    {
      email: resetKey,
      otpHash,
      attempts: 0,
      expiresAt,
    },
    { upsert: true, new: true }
  );

  try {
    await sendPasswordResetOtpEmail(normalizedEmail, user.name, otp);
  } catch (err: unknown) {
    handleSmtpError(err);
  }

  return { expiresInSeconds: OTP_EXPIRY_MS / 1000 };
}

/**
 * Verifies the password reset OTP and updates the user's passwordHash using bcrypt.
 */
export async function verifyAndResetPassword(params: {
  email: string;
  otp: string;
  newPassword: string;
}): Promise<void> {
  const normalizedEmail = params.email.toLowerCase().trim();
  const resetKey = `reset:${normalizedEmail}`;
  const record = await EmailOtp.findOne({ email: resetKey });

  if (!record || record.expiresAt.getTime() < Date.now()) {
    if (record) {
      await EmailOtp.deleteOne({ _id: record._id });
    }
    throw new OtpServiceError(
      'OTP has expired or was not requested. Please request a new OTP.',
      400
    );
  }

  if (record.attempts >= MAX_OTP_ATTEMPTS) {
    throw new OtpServiceError(
      'Too many incorrect OTP attempts. Please request a fresh OTP.',
      429
    );
  }

  const submittedHash = hashOtp(resetKey, params.otp);
  if (submittedHash !== record.otpHash) {
    record.attempts += 1;
    await record.save();
    throw new OtpServiceError(
      `Invalid reset OTP. ${Math.max(0, MAX_OTP_ATTEMPTS - record.attempts)} attempt(s) remaining.`,
      400
    );
  }

  const user = await User.findOne({ email: normalizedEmail });
  if (!user) {
    throw new OtpServiceError('Account not found.', 404);
  }

  user.passwordHash = await hashPassword(params.newPassword);
  await user.save();
  await EmailOtp.deleteOne({ _id: record._id });

  sendPasswordChangedAlertEmail(normalizedEmail, user.name).catch((err) => {
    console.warn('[IndiStay Email] Password change alert email skipped:', err instanceof Error ? err.message : err);
  });
}
