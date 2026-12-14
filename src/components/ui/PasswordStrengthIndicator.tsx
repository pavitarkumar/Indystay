'use client';

import React from 'react';

interface PasswordStrengthIndicatorProps {
  password: string;
}

export function PasswordStrengthIndicator({ password }: PasswordStrengthIndicatorProps) {
  if (!password) return null;

  const checks = [
    password.length >= 8,
    /[A-Z]/.test(password) && /[a-z]/.test(password),
    /\d/.test(password),
    /[^A-Za-z0-9]/.test(password),
  ];

  const score = checks.filter(Boolean).length;

  const strength =
    score <= 1
      ? { label: 'Weak', barClass: 'bg-rose-500', textClass: 'text-rose-600', bars: 1 }
      : score <= 3
      ? { label: 'Medium', barClass: 'bg-amber-500', textClass: 'text-amber-600', bars: 2 }
      : { label: 'Strong', barClass: 'bg-emerald-500', textClass: 'text-emerald-600', bars: 3 };

  return (
    <div className="mt-2 space-y-1.5">
      <div className="flex items-center gap-1.5">
        {[1, 2, 3].map((step) => (
          <div
            key={step}
            className={`h-1.5 flex-1 rounded-full transition-all duration-200 ${
              step <= strength.bars ? strength.barClass : 'bg-slate-200'
            }`}
          />
        ))}
        <span className={`text-[11px] font-bold ml-1.5 ${strength.textClass}`}>
          {strength.label}
        </span>
      </div>
      <p className="text-[11px] text-slate-400">
        Use 8+ chars with uppercase, number &amp; symbol for a strong password.
      </p>
    </div>
  );
}
