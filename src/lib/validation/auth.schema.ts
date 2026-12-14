import { z } from 'zod';

export const registerSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().email('Please provide a valid email address').toLowerCase().trim(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(100),
  phone: z.string().optional(),
  role: z.enum(['CUSTOMER', 'HOTEL_ADMIN']).default('CUSTOMER'),
});

export const registerWithOtpSchema = registerSchema.extend({
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Please enter a valid 6-digit verification OTP'),
});

export const loginSchema = z.object({
  email: z.string().email('Please provide a valid email address').toLowerCase().trim(),
  password: z.string().min(1, 'Password is required'),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type RegisterWithOtpInput = z.infer<typeof registerWithOtpSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
