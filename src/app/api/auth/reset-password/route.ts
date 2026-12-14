import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { connectToDatabase } from '@/lib/db/connection';
import { verifyAndResetPassword, OtpServiceError } from '@/lib/auth/registration-otp.service';

const resetSchema = z.object({
  email: z.string().email('Invalid email address'),
  otp: z.string().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters'),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = resetSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid reset details' },
        { status: 400 }
      );
    }

    await connectToDatabase();
    await verifyAndResetPassword(parsed.data);

    return NextResponse.json({
      success: true,
      message: 'Password has been reset successfully. You can now sign in.',
    });
  } catch (error) {
    if (error instanceof OtpServiceError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.statusCode }
      );
    }
    console.error('Reset password error:', error);
    return NextResponse.json(
      { success: false, error: 'Could not reset password. Please try again.' },
      { status: 500 }
    );
  }
}
