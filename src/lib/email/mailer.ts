import nodemailer from 'nodemailer';
import crypto from 'crypto';

function getSmtpConfig() {
  const user = process.env.SMTP_EMAIL?.trim();
  const pass = process.env.SMTP_PASSWORD?.trim();
  const fromEmail = process.env.EMAIL_FROM?.trim() || user;

  if (!user || !pass) {
    throw new Error(
      'Email service is not configured. Please set SMTP_EMAIL and SMTP_PASSWORD in environment variables.'
    );
  }

  return { user, pass, fromEmail };
}

export function createMailTransporter() {
  const { user, pass } = getSmtpConfig();

  return nodemailer.createTransport({
    service: 'gmail',
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: {
      user,
      pass,
    },
  });
}

export function generateNumericOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

export function hashOtp(email: string, otp: string): string {
  return crypto
    .createHash('sha256')
    .update(`${email.toLowerCase().trim()}:${otp.trim()}`)
    .digest('hex');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendRegistrationOtpEmail(
  toEmail: string,
  recipientName: string,
  otp: string
): Promise<void> {
  const { fromEmail } = getSmtpConfig();
  const transporter = createMailTransporter();
  const safeName = escapeHtml(recipientName || 'Guest');

  const html = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; background-color: #f8fafc; padding: 32px 16px;">
      <div style="max-width: 560px; margin: 0 auto; background: #ffffff; border-radius: 20px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 10px 25px rgba(15, 23, 42, 0.06);">
        <div style="background: linear-gradient(135deg, #1e1b4b, #4338ca); padding: 28px 32px; text-align: center; color: #ffffff;">
          <h1 style="margin: 0; font-size: 24px; font-weight: 800; letter-spacing: -0.5px;">IndiStay</h1>
          <p style="margin: 6px 0 0; font-size: 13px; color: #c7d2fe;">Handpicked Luxury Stays &amp; Verified Hospitality</p>
        </div>
        <div style="padding: 32px;">
          <h2 style="margin: 0 0 12px; font-size: 20px; color: #0f172a;">Verify Your Email Address</h2>
          <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.6; color: #475569;">
            Namaste <strong>${safeName}</strong>,<br/>
            Thank you for creating an account with <strong>IndiStay</strong>. Use the One-Time Password (OTP) below to complete your account verification:
          </p>
          <div style="margin: 24px 0; padding: 20px; background: #eef2ff; border: 2px dashed #6366f1; border-radius: 16px; text-align: center;">
            <span style="display: block; font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #4f46e5; font-weight: 700; margin-bottom: 8px;">Your 6-Digit Verification OTP</span>
            <span style="font-family: 'Courier New', monospace; font-size: 34px; font-weight: 900; letter-spacing: 8px; color: #1e1b4b;">${otp}</span>
          </div>
          <p style="margin: 0 0 12px; font-size: 13px; color: #64748b;">
            This OTP is valid for <strong>10 minutes</strong>. For your security, please do not share this code with anyone.
          </p>
          <p style="margin: 0; font-size: 12px; color: #94a3b8;">
            If you did not request this registration, you can safely ignore this email.
          </p>
        </div>
        <div style="background: #f1f5f9; padding: 16px 32px; text-align: center; font-size: 11px; color: #64748b;">
          &copy; ${new Date().getFullYear()} IndiStay Hospitality Network. All rights reserved.
        </div>
      </div>
    </div>
  `;

  await transporter.sendMail({
    from: `"IndiStay Verification" <${fromEmail}>`,
    to: toEmail,
    subject: `${otp} is your IndiStay Account Verification OTP`,
    text: `Namaste ${recipientName || 'Guest'}, your IndiStay verification OTP is ${otp}. It is valid for 10 minutes. Do not share it with anyone.`,
    html,
  });
}

export async function sendWelcomeCongratulationEmail(
  toEmail: string,
  recipientName: string,
  role: 'CUSTOMER' | 'HOTEL_ADMIN'
): Promise<void> {
  const { fromEmail } = getSmtpConfig();
  const transporter = createMailTransporter();
  const safeName = escapeHtml(recipientName || 'Guest');
  const appUrl = process.env.APP_URL || 'https://indystay.vercel.app';
  const isPartner = role === 'HOTEL_ADMIN';

  const html = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; background-color: #f8fafc; padding: 32px 16px;">
      <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 20px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 10px 25px rgba(15, 23, 42, 0.06);">
        <div style="background: linear-gradient(135deg, #065f46, #047857); padding: 30px 32px; text-align: center; color: #ffffff;">
          <div style="font-size: 32px; margin-bottom: 6px;">🎉</div>
          <h1 style="margin: 0; font-size: 24px; font-weight: 800;">Congratulations, ${safeName}!</h1>
          <p style="margin: 8px 0 0; font-size: 14px; color: #d1fae5;">Your IndiStay Account Has Been Successfully Created</p>
        </div>
        <div style="padding: 32px;">
          <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.65; color: #334155;">
            Welcome to <strong>IndiStay</strong>! Your email <strong>${escapeHtml(toEmail)}</strong> is verified and your ${
    isPartner ? '<strong>Hotel Partner Console</strong>' : '<strong>Traveller &amp; Royalty Club</strong>'
  } account is now active.
          </p>
          <div style="background: #f8fafc; border-left: 4px solid #4f46e5; border-radius: 10px; padding: 16px 20px; margin: 20px 0;">
            <h3 style="margin: 0 0 8px; font-size: 14px; color: #0f172a;">What you can do next:</h3>
            <ul style="margin: 0; padding-left: 18px; font-size: 13px; color: #475569; line-height: 1.7;">
              ${
                isPartner
                  ? `
                <li>List and verify your hotel property, suites, and physical room inventory</li>
                <li>Accept or manage incoming guest booking requests in real time</li>
                <li>Chat directly with confirmed guests via the front-desk concierge desk</li>
              `
                  : `
                <li>Discover verified luxury hotels, heritage havelis, and resorts across India</li>
                <li>Chat directly with hotel managers with zero hidden platform fees</li>
                <li>Earn <strong>1 Day 100% Free Stay</strong> on every 5th stay in the IndiStay Royalty Club</li>
              `
              }
            </ul>
          </div>
          <div style="text-align: center; margin: 28px 0 12px;">
            <a href="${appUrl}/${isPartner ? 'hotel-admin' : 'hotels'}" style="display: inline-block; background: #4f46e5; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 14px; padding: 14px 28px; border-radius: 12px;">
              ${isPartner ? 'Open Hotel Partner Dashboard' : 'Explore Handpicked Stays'}
            </a>
          </div>
        </div>
        <div style="background: #f1f5f9; padding: 16px 32px; text-align: center; font-size: 11px; color: #64748b;">
          &copy; ${new Date().getFullYear()} IndiStay Hospitality Network. Thank you for joining us!
        </div>
      </div>
    </div>
  `;

  await transporter.sendMail({
    from: `"IndiStay Welcome" <${fromEmail}>`,
    to: toEmail,
    subject: `Congratulations ${recipientName || 'Guest'}! Welcome to IndiStay 🎉`,
    text: `Congratulations ${recipientName || 'Guest'}! Your IndiStay account (${toEmail}) has been successfully created and verified. Visit ${appUrl} to get started.`,
    html,
  });
}
