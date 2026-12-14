import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { connectToDatabase } from '@/lib/db/connection';
import { issuePasswordResetOtp, OtpServiceError } from '@/lib/auth/registration-otp.service';

const forgotSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = forgotSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid email address' },
        { status: 400 }
      );
    }

    await connectToDatabase();
    const { expiresInSeconds } = await issuePasswordResetOtp(parsed.data.email);

    return NextResponse.json({
      success: true,
      message: `Password reset OTP sent to ${parsed.data.email}`,
      expiresInSeconds,
    });
  } catch (error) {
    if (error instanceof OtpServiceError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.statusCode }
      );
    }
    console.error('Forgot password error:', error);
    return NextResponse.json(
      { success: false, error: 'Could not send password reset OTP. Please try again.' },
      { status: 500 }
    );
  }
}
