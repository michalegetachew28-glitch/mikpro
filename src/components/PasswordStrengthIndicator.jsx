import React from 'react';
import { Check, Circle } from 'lucide-react';
import { evaluatePasswordStrength, PASSWORD_REQUIREMENTS } from '../utils/passwordPolicy';
import './PasswordStrengthIndicator.css';

const PasswordStrengthIndicator = ({
  password = '',
  t = (key) => key,
  showWhenEmpty = true,
  className = '',
}) => {
  if (!showWhenEmpty && !password) {
    return null;
  }

  const { checks, level, label, color, percent } = evaluatePasswordStrength(password);
  const hasInput = password.length > 0;

  return (
    <div className={`psi-container ${className}`.trim()} aria-live="polite">
      <div className="psi-header">
        <span className="psi-title">{t('Password Strength')}</span>
        {hasInput && (
          <span
            className={`psi-badge psi-badge--${level}`}
            style={{ color, borderColor: `${color}55`, backgroundColor: `${color}18` }}
          >
            {t(label)}
          </span>
        )}
      </div>

      <div className="psi-bar-track" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <div
          className={`psi-bar-fill psi-bar-fill--${level}`}
          style={{
            width: `${percent}%`,
            backgroundColor: hasInput ? color : 'transparent',
          }}
        />
      </div>

      <ul className="psi-requirements">
        {PASSWORD_REQUIREMENTS.map((req) => {
          const met = checks[req.key];
          return (
            <li key={req.key} className={`psi-req-item ${met ? 'met' : 'unmet'}`}>
              <span className="psi-req-icon" aria-hidden="true">
                {met ? <Check size={13} strokeWidth={3} /> : <Circle size={11} strokeWidth={2} />}
              </span>
              <span className="psi-req-text">{t(req.label)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default PasswordStrengthIndicator;
