import { User } from '@/models/User';
import { EmailOtp } from '@/models/EmailOtp';
import {
  generateNumericOtp,
  hashOtp,
  sendRegistrationOtpEmail,
} from '@/lib/email/mailer';

export class OtpServiceError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'OtpServiceError';
    this.statusCode = statusCode;
  }
}

const OTP_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
const MAX_OTP_ATTEMPTS = 5;

/**
 * Generates a 6-digit OTP, stores its SHA-256 hash in MongoDB with a 10-minute TTL,
 * and sends it to the user's email via Nodemailer.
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
