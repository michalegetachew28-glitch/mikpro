export const PASSWORD_REQUIREMENTS = [
  { key: 'minLength', label: 'At least 8 characters' },
  { key: 'uppercase', label: 'At least one uppercase letter (A-Z)' },
  { key: 'lowercase', label: 'At least one lowercase letter (a-z)' },
  { key: 'number', label: 'At least one number (0-9)' },
  { key: 'special', label: 'At least one special symbol (!@#$...)' },
];

export const ADMIN_PASSWORD_ERROR =
  'Password must be at least 8 characters and include uppercase, lowercase, a number, and a special symbol.';

/**
 * Evaluates a password against the Admin strong password policy.
 * @param {string} password
 */
export function evaluatePasswordStrength(password = '') {
  const value = typeof password === 'string' ? password : '';

  const checks = {
    minLength: value.length >= 8,
    uppercase: /[A-Z]/.test(value),
    lowercase: /[a-z]/.test(value),
    number: /[0-9]/.test(value),
    special: /[^A-Za-z0-9\s]/.test(value),
  };

  const score = Object.values(checks).filter(Boolean).length;
  const isValid = score === 5;

  let level = 'weak';
  let label = 'Weak';
  let color = '#ef4444'; // Red

  if (isValid) {
    level = 'strong';
    label = 'Strong';
    color = '#22c55e'; // Green
  } else if (score >= 3) {
    level = 'medium';
    label = 'Medium';
    color = '#f97316'; // Orange
  }

  return {
    checks,
    score,
    isValid,
    level,
    label,
    color,
    percent: value.length === 0 ? 0 : Math.round((score / 5) * 100),
  };
}
