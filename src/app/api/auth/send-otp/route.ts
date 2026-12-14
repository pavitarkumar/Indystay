import { NextRequest, NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db/connection';
import { registerSchema } from '@/lib/validation/auth.schema';
import {
  issueRegistrationOtp,
  OtpServiceError,
} from '@/lib/auth/registration-otp.service';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = registerSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid registration details' },
        { status: 400 }
      );
    }

    await connectToDatabase();

    const { expiresInSeconds } = await issueRegistrationOtp({
      name: parsed.data.name,
      email: parsed.data.email,
    });

    return NextResponse.json({
      success: true,
      message: `Verification OTP sent to ${parsed.data.email}`,
      expiresInSeconds,
    });
  } catch (error) {
    if (error instanceof OtpServiceError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.statusCode }
      );
    }

    console.error('Send OTP error:', error);
    return NextResponse.json(
      { success: false, error: 'Could not send verification OTP. Please try again later.' },
      { status: 500 }
    );
  }
}
