import { NextRequest, NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db/connection';
import { User } from '@/models/User';
import { hashPassword } from '@/lib/auth/password';
import { setSessionCookie } from '@/lib/auth/session';
import { registerWithOtpSchema } from '@/lib/validation/auth.schema';
import {
  verifyAndConsumeRegistrationOtp,
  OtpServiceError,
} from '@/lib/auth/registration-otp.service';
import { sendWelcomeCongratulationEmail } from '@/lib/email/mailer';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = registerWithOtpSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid input data' },
        { status: 400 }
      );
    }

    const { name, email, password, phone, role, otp } = parsed.data;

    await connectToDatabase();

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return NextResponse.json(
        { success: false, error: 'An account with this email address already exists' },
        { status: 409 }
      );
    }

    // Verify 6-digit email OTP before creating account
    await verifyAndConsumeRegistrationOtp(email, otp);

    const passwordHash = await hashPassword(password);
    const assignedRole = role === 'HOTEL_ADMIN' ? 'HOTEL_ADMIN' : 'CUSTOMER';

    const user = await User.create({
      name,
      email,
      passwordHash,
      phone,
      role: assignedRole,
      accountStatus: 'ACTIVE',
      emailVerifiedAt: new Date(),
    });

    await setSessionCookie({
      id: user._id.toString(),
      email: user.email,
      name: user.name,
      role: user.role,
      assignedHotelId: user.assignedHotelId?.toString() || null,
    });

    // Send Congratulations Welcome Email via Nodemailer
    let welcomeEmailSent = false;
    try {
      await sendWelcomeCongratulationEmail(user.email, user.name, assignedRole);
      welcomeEmailSent = true;
    } catch (mailError) {
      console.error('Welcome email delivery failed after account creation:', mailError);
    }

    return NextResponse.json({
      success: true,
      message: 'Account verified and created successfully',
      welcomeEmailSent,
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        assignedHotelId: user.assignedHotelId?.toString() || null,
      },
    });
  } catch (error) {
    if (error instanceof OtpServiceError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.statusCode }
      );
    }

    console.error('Registration error:', error);
    return NextResponse.json(
      { success: false, error: 'Registration failed. Please try again later.' },
      { status: 500 }
    );
  }
}
