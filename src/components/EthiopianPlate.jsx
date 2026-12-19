import React from 'react';
import './EthiopianPlate.css';

export const PLATE_COLORS = [
  { id: 'black', label: 'Black', hex: '#111827' },
  { id: 'green', label: 'Green', hex: '#15803d' },
  { id: 'orange', label: 'Orange', hex: '#ea580c' },
  { id: 'blue', label: 'Blue', hex: '#1d4ed8' },
];

export const NATIONAL_PLATE_COLORS = [
  { id: 'black', label: 'Black', hex: '#111827' },
  { id: 'green', label: 'Green', hex: '#15803d' },
];

export const VEHICLE_TYPES = [
  { id: 'car', label: 'Sedan / Car' },
  { id: 'suv', label: 'SUV / 4x4' },
  { id: 'truck', label: 'Pickup / Truck' },
  { id: 'van', label: 'Van / Minibus' },
  { id: 'bus', label: 'Bus / Coaster' },
  { id: 'motorcycle', label: 'Motorcycle' },
];

export function getVehicleTypeLabel(type) {
  const normalized = (type || 'car').toLowerCase();
  const match = VEHICLE_TYPES.find((vt) => vt.id === normalized);
  return match ? match.label : (type || 'Car');
}

export function normalizePlateColor(color) {
  const val = String(color || 'black').trim().toLowerCase();
  return PLATE_COLORS.some((c) => c.id === val) ? val : 'black';
}

export function parsePlateParts({
  plate,
  plateNumber,
  plateFormat,
  regionAbbreviation,
  regionCode,
  amharicLetters,
  plateLetters,
  vehicleNumber,
}) {
  const raw = (plate || plateNumber || '').trim();
  const parts = raw ? raw.split(/\s+/) : [];

  const isNational =
    plateFormat === 'national' ||
    String(regionAbbreviation || '').toUpperCase() === 'ETH' ||
    (parts[0] || '').toUpperCase() === 'ETH';

  if (isNational) {
    const letters = (plateLetters || amharicLetters || (parts[0]?.toUpperCase() === 'ETH' ? parts[1] : '') || 'AAA').toUpperCase();
    const number = vehicleNumber || (parts[0]?.toUpperCase() === 'ETH' ? parts.slice(2).join('') : parts[parts.length - 1]) || '—————';
    return { isNational: true, region: 'ETH', letters, number };
  }

  const region = (regionAbbreviation || parts[0] || 'AA').toUpperCase();
  const code = regionCode || parts[1] || '1';
  const amharic = amharicLetters || (parts.length >= 4 ? parts[2] : 'አአ');
  const number = vehicleNumber || (parts.length >= 4 ? parts.slice(3).join('') : parts[parts.length - 1] || '—————');

  return { isNational: false, region, code, amharic, number };
}

/**
 * Realistic Ethiopian License Plate component.
 * Supports both Old Regional Plates and New ETH National Plates.
 * Background is always WHITE; text/number/border ink uses the selected plate color.
 */
export function EthiopianPlate({
  plate,
  plateNumber,
  plateFormat,
  regionAbbreviation,
  regionCode,
  amharicLetters,
  plateLetters,
  vehicleNumber,
  color = 'black',
  size = 'md',
  className = '',
}) {
  const parsed = parsePlateParts({
    plate,
    plateNumber,
    plateFormat,
    regionAbbreviation,
    regionCode,
    amharicLetters,
    plateLetters,
    vehicleNumber,
  });

  let safeColor = normalizePlateColor(color);
  if (parsed.isNational && safeColor !== 'black' && safeColor !== 'green') {
    safeColor = 'black';
  }

  if (parsed.isNational) {
    const displayNum = parsed.number === '—————' ? '0000' : parsed.number;
    return (
      <div
        className={`et-plate et-plate--national et-plate--${safeColor} et-plate--${size} ${className}`.trim()}
        aria-label={`Ethiopian national license plate ETH ${parsed.letters}${displayNum}`}
      >
        <div className="et-plate__body">
          <div className="et-plate__eth-col">
            <span className="et-plate__eth-am">ኢት</span>
            <span className="et-plate__eth-pill">ETH</span>
            <svg className="et-plate__qr" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M3 3h7v7H3V3zm2 2v3h3V5H5zm9-2h7v7h-7V3zm2 2v3h3V5h-3zM3 14h7v7H3v-7zm2 2v3h3v-3H5zm9-2h2v2h-2v-2zm3 0h4v2h-4v-2zm-3 3h2v4h-2v-4zm3 2h2v2h-2v-2zm2-1h2v3h-2v-3zm-5 3h3v2h-3v-2z" />
            </svg>
          </div>
          <span className="et-plate__national-code">
            {parsed.letters || 'AAA'}{displayNum}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`et-plate et-plate--${safeColor} et-plate--${size} ${className}`.trim()}
      aria-label={`License plate ${parsed.region} ${parsed.code} ${parsed.amharic} ${parsed.number}`}
    >
      <span className="et-plate__rivet" aria-hidden="true" />
      <div className="et-plate__body">
        <div className="et-plate__region-group">
          <span className="et-plate__amharic">{parsed.amharic || '—'}</span>
          <span className="et-plate__region">{parsed.region === 'DD' ? 'DR' : parsed.region}</span>
        </div>
        <span className="et-plate__code">{parsed.code}</span>
        <span className="et-plate__number">{parsed.number}</span>
      </div>
      <span className="et-plate__rivet" aria-hidden="true" />
    </div>
  );
}

/**
 * Clean, modern SVG vehicle silhouette for vehicle cards (supports car, suv, truck, van, bus, motorcycle).
 */
export function VehicleSilhouette({ type = 'car', className = '' }) {
  const kind = (type || 'car').toLowerCase();

  if (kind === 'motorcycle') {
    return (
      <svg viewBox="0 0 120 60" className={className} fill="none" aria-hidden="true">
        <circle cx="28" cy="42" r="11" stroke="currentColor" strokeWidth="3.2" />
        <circle cx="92" cy="42" r="11" stroke="currentColor" strokeWidth="3.2" />
        <path d="M28 42 L48 26 L70 26 L84 18 L92 42" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M44 22 L62 22 L74 34 H46 Z" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
        <path d="M78 14 L88 14" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
    );
  }

  if (kind === 'truck') {
    return (
      <svg viewBox="0 0 140 64" className={className} fill="none" aria-hidden="true">
        <path
          d="M14 42 V28 H54 L68 16 H98 L108 28 H124 V42 H112 M44 42 H92"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M58 28 L69 19 H94 L102 28 Z" fill="currentColor" fillOpacity="0.15" />
        <circle cx="32" cy="44" r="10" fill="var(--bg-card, #fff)" stroke="currentColor" strokeWidth="3.2" />
        <circle cx="102" cy="44" r="10" fill="var(--bg-card, #fff)" stroke="currentColor" strokeWidth="3.2" />
      </svg>
    );
  }

  if (kind === 'van' || kind === 'bus') {
    return (
      <svg viewBox="0 0 140 64" className={className} fill="none" aria-hidden="true">
        <path
          d="M16 44 V20 C16 16 19 14 24 14 H104 C112 14 120 22 123 30 L125 44 H110 M46 44 H94"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="24" y="20" width="22" height="11" rx="2" fill="currentColor" fillOpacity="0.15" stroke="currentColor" strokeWidth="2" />
        <rect x="52" y="20" width="24" height="11" rx="2" fill="currentColor" fillOpacity="0.15" stroke="currentColor" strokeWidth="2" />
        <path d="M82 20 H102 L113 31 H82 Z" fill="currentColor" fillOpacity="0.15" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        <circle cx="36" cy="45" r="9.5" fill="var(--bg-card, #fff)" stroke="currentColor" strokeWidth="3.2" />
        <circle cx="103" cy="45" r="9.5" fill="var(--bg-card, #fff)" stroke="currentColor" strokeWidth="3.2" />
      </svg>
    );
  }

  if (kind === 'suv') {
    return (
      <svg viewBox="0 0 140 64" className={className} fill="none" aria-hidden="true">
        <path
          d="M16 43 V28 L26 16 H88 L104 26 L124 30 V43 H110 M46 43 H94"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M31 27 L38 19 H84 L96 27 Z" fill="currentColor" fillOpacity="0.15" />
        <circle cx="36" cy="44" r="10" fill="var(--bg-card, #fff)" stroke="currentColor" strokeWidth="3.2" />
        <circle cx="102" cy="44" r="10" fill="var(--bg-card, #fff)" stroke="currentColor" strokeWidth="3.2" />
      </svg>
    );
  }

  // Default: Sedan / Car
  return (
    <svg viewBox="0 0 140 64" className={className} fill="none" aria-hidden="true">
      <path
        d="M16 43 V32 L30 27 L46 16 H88 L106 27 L124 31 V43 H110 M46 43 H94"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M49 27 L55 19 H84 L97 27 Z" fill="currentColor" fillOpacity="0.15" />
      <circle cx="36" cy="44" r="9.5" fill="var(--bg-card, #fff)" stroke="currentColor" strokeWidth="3.2" />
      <circle cx="102" cy="44" r="9.5" fill="var(--bg-card, #fff)" stroke="currentColor" strokeWidth="3.2" />
    </svg>
  );
}
