const ADMIN_PASSWORD_ERROR =
  'Password must be at least 8 characters and include uppercase, lowercase, a number, and a special symbol.';

/**
 * Validates that an Admin password meets all strong password policy requirements.
 * @param {string} password
 * @returns {{ valid: boolean, message: string }}
 */
function validateStrongPassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    return { valid: false, message: ADMIN_PASSWORD_ERROR };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, message: ADMIN_PASSWORD_ERROR };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, message: ADMIN_PASSWORD_ERROR };
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, message: ADMIN_PASSWORD_ERROR };
  }
  if (!/[^A-Za-z0-9\s]/.test(password)) {
    return { valid: false, message: ADMIN_PASSWORD_ERROR };
  }
  return { valid: true, message: '' };
}

module.exports = {
  ADMIN_PASSWORD_ERROR,
  validateStrongPassword,
};
