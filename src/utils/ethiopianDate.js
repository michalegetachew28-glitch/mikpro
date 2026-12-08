/**
 * Reliable Ethiopian Calendar Utility
 */

const ETHIOPIAN_MONTHS = [
  { en: "Meskerem", am: "መስከረም" },
  { en: "Tikimt", am: "ጥቅምት" },
  { en: "Hidar", am: "ህዳር" },
  { en: "Tahsas", am: "ታህሳስ" },
  { en: "Tir", am: "ጥር" },
  { en: "Yekatit", am: "የካቲት" },
  { en: "Megabit", am: "መጋቢት" },
  { en: "Miazia", am: "ሚያዝያ" },
  { en: "Ginbot", am: "ግንቦት" },
  { en: "Sene", am: "ሰኔ" },
  { en: "Hamle", am: "ሐምሌ" },
  { en: "Nehasse", am: "ነሐሴ" },
  { en: "Pagume", am: "ጳጉሜ" }
];

function getJDN(year, month, day) {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
}

function fromJDN(jdn) {
  const l = jdn + 68569;
  const n = Math.floor((4 * l) / 146097);
  const l1 = l - Math.floor((146097 * n + 3) / 4);
  const i = Math.floor((4000 * (l1 + 1)) / 1461001);
  const l2 = l1 - Math.floor((1461 * i) / 4) + 31;
  const j = Math.floor((80 * l2) / 2447);
  const d = l2 - Math.floor((2447 * j) / 80);
  const l3 = Math.floor(j / 11);
  const m = j + 2 - 12 * l3;
  const y = 100 * (n - 49) + i + l3;
  return new Date(y, m - 1, d);
}

function parseInputDate(date) {
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
    const [y, m, d] = date.trim().split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  return new Date(date);
}

/**
 * Converts Gregorian Date to Ethiopian Date
 */
export function toEthiopian(date) {
  const gDate = parseInputDate(date);
  const jdn = getJDN(gDate.getFullYear(), gDate.getMonth() + 1, gDate.getDate());

  const era = 1724221;
  const n = jdn - era;

  const cycle = Math.floor(n / 1461);
  const r = ((n % 1461) + 1461) % 1461;

  let yearInCycle;
  let dayOfYear;
  if (r < 365) {
    yearInCycle = 1;
    dayOfYear = r;
  } else if (r < 730) {
    yearInCycle = 2;
    dayOfYear = r - 365;
  } else if (r < 1096) {
    yearInCycle = 3; // Ethiopian leap year (366 days, Pagume has 6 days)
    dayOfYear = r - 730;
  } else {
    yearInCycle = 4;
    dayOfYear = r - 1096;
  }

  const year = cycle * 4 + yearInCycle;
  const month = Math.floor(dayOfYear / 30) + 1;
  const day = (dayOfYear % 30) + 1;

  return {
    year,
    month,
    day,
    monthName: ETHIOPIAN_MONTHS[month - 1]
  };
}

/**
 * Converts Ethiopian Date to Gregorian Date
 */
export function toGregorian(year, month, day) {
  const era = 1724221;
  const jdn = (year - 1) * 365 + Math.floor(year / 4) + (month - 1) * 30 + day + era - 1;
  return fromJDN(jdn);
}

/**
 * Returns days in an Ethiopian month
 */
export function getDaysInMonth(year, month) {
  if (month < 13) return 30;
  return (year % 4 === 3) ? 6 : 5;
}

/**
 * Formats a date for display
 */
export function formatEthiopianDate(date, language = 'en') {
  if (!date) return '';
  const ec = toEthiopian(date);
  const monthName = language === 'am' ? ec.monthName.am : ec.monthName.en;
  return language === 'am' ? `${monthName} ${ec.day}፣ ${ec.year}` : `${monthName} ${ec.day}, ${ec.year}`;
}

export { ETHIOPIAN_MONTHS };
