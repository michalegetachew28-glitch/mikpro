import React, { useState, useEffect, useCallback } from 'react';
import { toEthiopian, toGregorian, getDaysInMonth, ETHIOPIAN_MONTHS } from '../utils/ethiopianDate';

const EthiopianSelector = ({ value, onChange, label, size = 'large', language = 'en', fullWidth = false }) => {
  // Helper to parse "YYYY-MM-DD" as local date to avoid UTC shift
  const parseLocalISO = useCallback((s) => {
    if (!s) return new Date();
    const [y, m, d] = s.split('-').map(Number);
    if (!y || !m || !d) return new Date();
    return new Date(y, m - 1, d);
  }, []);

  // Isolated internal state to prevent "fighting" between parent and child during selection
  const [localEC, setLocalEC] = useState(() => toEthiopian(parseLocalISO(value)));

  // Sync local state ONLY when external value changes (e.g. filter cleared)
  useEffect(() => {
    const synched = toEthiopian(parseLocalISO(value));
    if (synched.year !== localEC.year || synched.month !== localEC.month || synched.day !== localEC.day) {
      setLocalEC(synched);
    }
  }, [value, parseLocalISO, localEC.year, localEC.month, localEC.day]);

  const handleECChange = (field, newVal) => {
    const parsed = parseInt(newVal, 10);
    if (field === 'year' && (isNaN(parsed) || parsed < 1900 || parsed > 2100)) {
      setLocalEC(prev => ({ ...prev, year: isNaN(parsed) ? '' : parsed }));
      return;
    }

    const baseYear = typeof localEC.year === 'number' ? localEC.year : toEthiopian(new Date()).year;
    const nextEC = {
      day: field === 'day' ? parsed : localEC.day,
      month: field === 'month' ? parsed : localEC.month,
      year: field === 'year' ? parsed : baseYear
    };

    // Defensive adjustment: prevent invalid days (like Pagume 6 on non-leap years)
    const maxDays = getDaysInMonth(nextEC.year, nextEC.month);
    if (nextEC.day > maxDays) nextEC.day = maxDays;

    // Update local state immediately for a smooth UI feel
    setLocalEC(nextEC);

    const greg = toGregorian(nextEC.year, nextEC.month, nextEC.day);
    const y = greg.getFullYear();
    const m = String(greg.getMonth() + 1).padStart(2, '0');
    const d = String(greg.getDate()).padStart(2, '0');
    onChange(`${y}-${m}-${d}`);
  };

  const safeYear = typeof localEC.year === 'number' ? localEC.year : toEthiopian(new Date()).year;
  const daysInMonth = getDaysInMonth(safeYear, localEC.month);

  return (
    <div className="ethiopian-datepicker" style={{ width: fullWidth ? '100%' : undefined }}>
      {label && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
          <label>{label}</label>
        </div>
      )}
      <div
        className="ethiopian-selector-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: '0.7fr 1.5fr 0.9fr',
          gap: 6,
          width: '100%',
          maxWidth: fullWidth ? '100%' : '280px'
        }}
      >
        <select
          aria-label="Ethiopian Day"
          className="auth-input"
          style={{ padding: '0 6px', height: size === 'large' ? '40px' : '34px', fontSize: '0.85rem', fontWeight: 600 }}
          value={localEC.day}
          onChange={(e) => handleECChange('day', e.target.value)}
        >
          {[...Array(daysInMonth).keys()].map(i => (
            <option key={i + 1} value={i + 1}>{i + 1}</option>
          ))}
        </select>
        <select
          aria-label="Ethiopian Month"
          className="auth-input"
          style={{ padding: '0 6px', height: size === 'large' ? '40px' : '34px', fontSize: '0.85rem', fontWeight: 600 }}
          value={localEC.month}
          onChange={(e) => handleECChange('month', e.target.value)}
        >
          {ETHIOPIAN_MONTHS.map((m, i) => (
            <option key={i + 1} value={i + 1}>
              {language === 'am' ? m.am : `${m.en} (${m.am})`}
            </option>
          ))}
        </select>
        <input
          aria-label="Ethiopian Year"
          type="number"
          min={1900}
          max={2100}
          className="auth-input"
          style={{ padding: '0 6px', height: size === 'large' ? '40px' : '34px', fontSize: '0.85rem', fontWeight: 600 }}
          value={localEC.year}
          onChange={(e) => handleECChange('year', e.target.value)}
        />
      </div>
    </div>
  );
};

export default EthiopianSelector;
