export const OTHER_OPTION = '__OTHER__';

export const EMPTY_ETHIOPIA_ADDRESS = {
  region: '',
  customRegion: '',
  city: '',
  customCity: '',
  subCity: '',
  customSubCity: '',
  woreda: '',
  customWoreda: '',
  street: '',
};

const makeWoredas = (count) =>
  Array.from({ length: count }, (_, i) => `Woreda ${String(i + 1).padStart(2, '0')}`);

export const ETHIOPIA_REGIONS = [
  {
    name: 'Addis Ababa',
    cities: [
      {
        name: 'Addis Ababa',
        subCities: [
          { name: 'Addis Ketema', woredas: makeWoredas(14) },
          { name: 'Akaki Kality', woredas: makeWoredas(13) },
          { name: 'Arada', woredas: makeWoredas(10) },
          { name: 'Bole', woredas: makeWoredas(15) },
          { name: 'Gullele', woredas: makeWoredas(10) },
          { name: 'Kirkos', woredas: makeWoredas(11) },
          { name: 'Kolfe Keranio', woredas: makeWoredas(15) },
          { name: 'Lemi Kura', woredas: makeWoredas(14) },
          { name: 'Lideta', woredas: makeWoredas(10) },
          { name: 'Nifas Silk-Lafto', woredas: makeWoredas(15) },
          { name: 'Yeka', woredas: makeWoredas(14) },
        ],
      },
    ],
  },
  {
    name: 'Dire Dawa',
    cities: [
      {
        name: 'Dire Dawa',
        subCities: [
          { name: 'Kezira', woredas: ['Kebele 01', 'Kebele 02', 'Kebele 03', 'Kebele 04'] },
          { name: 'Sabian', woredas: ['Kebele 01', 'Kebele 02', 'Kebele 03', 'Kebele 04', 'Kebele 05'] },
          { name: 'Megala', woredas: ['Kebele 05', 'Kebele 06', 'Kebele 07'] },
          { name: 'Legehare', woredas: ['Kebele 08', 'Kebele 09'] },
          { name: 'Melka Jebdu', woredas: ['Woreda 01', 'Woreda 02'] },
        ],
      },
    ],
  },
  {
    name: 'Oromia',
    cities: [
      {
        name: 'Adama',
        subCities: [
          { name: 'Aba Geda', woredas: makeWoredas(6) },
          { name: 'Boku', woredas: makeWoredas(6) },
          { name: 'Dabe', woredas: makeWoredas(6) },
          { name: 'Denkaka', woredas: makeWoredas(5) },
          { name: 'Lugo', woredas: makeWoredas(6) },
          { name: 'Bole (Adama)', woredas: makeWoredas(5) },
        ],
      },
      {
        name: 'Bishoftu',
        subCities: [
          { name: 'Bishoftu Center', woredas: makeWoredas(9) },
          { name: 'Hora', woredas: makeWoredas(5) },
          { name: 'Babogaya', woredas: makeWoredas(4) },
        ],
      },
      {
        name: 'Jimma',
        subCities: [
          { name: 'Bosa Addis Ketema', woredas: makeWoredas(5) },
          { name: 'Ginjo Guduru', woredas: makeWoredas(5) },
          { name: 'Hermata Mentina', woredas: makeWoredas(5) },
          { name: 'Jiren', woredas: makeWoredas(5) },
        ],
      },
      {
        name: 'Shashamane',
        subCities: [
          { name: 'Abosto', woredas: makeWoredas(5) },
          { name: 'Alelu', woredas: makeWoredas(5) },
          { name: 'Arada (Shashamane)', woredas: makeWoredas(5) },
          { name: 'Awasho', woredas: makeWoredas(5) },
          { name: 'Bulchana', woredas: makeWoredas(5) },
        ],
      },
      {
        name: 'Sheger City (Burayu / Sebeta / Sululta / Gelan)',
        subCities: [
          { name: 'Burayu', woredas: makeWoredas(6) },
          { name: 'Sebeta', woredas: makeWoredas(6) },
          { name: 'Sululta', woredas: makeWoredas(5) },
          { name: 'Gelan', woredas: makeWoredas(5) },
          { name: 'Lega Tafo', woredas: makeWoredas(5) },
          { name: 'Koye Feche', woredas: makeWoredas(5) },
        ],
      },
      { name: 'Nekemte', subCities: [{ name: 'Main Town', woredas: makeWoredas(8) }] },
      { name: 'Ambo', subCities: [{ name: 'Main Town', woredas: makeWoredas(6) }] },
      { name: 'Asella', subCities: [{ name: 'Main Town', woredas: makeWoredas(8) }] },
      { name: 'Bale Robe', subCities: [{ name: 'Main Town', woredas: makeWoredas(6) }] },
      { name: 'Dukem', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Modjo', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Ziway (Batu)', subCities: [{ name: 'Main Town', woredas: makeWoredas(6) }] },
      { name: 'Holeta', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Chiro', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Metu', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
    ],
  },
  {
    name: 'Amhara',
    cities: [
      {
        name: 'Bahir Dar',
        subCities: [
          { name: 'Atse Tewodros', woredas: makeWoredas(6) },
          { name: 'Belay Zeleke', woredas: makeWoredas(6) },
          { name: 'Dagmawi Menelik', woredas: makeWoredas(6) },
          { name: 'Fasilo', woredas: makeWoredas(6) },
          { name: 'Gish Abay', woredas: makeWoredas(6) },
          { name: 'Tana', woredas: makeWoredas(6) },
        ],
      },
      {
        name: 'Gondar',
        subCities: [
          { name: 'Arada (Gondar)', woredas: makeWoredas(6) },
          { name: 'Azezo', woredas: makeWoredas(6) },
          { name: 'Fasil', woredas: makeWoredas(6) },
          { name: 'Jantekel', woredas: makeWoredas(6) },
          { name: 'Maraki', woredas: makeWoredas(6) },
          { name: 'Zobel', woredas: makeWoredas(6) },
        ],
      },
      {
        name: 'Dessie',
        subCities: [
          { name: 'Arada (Dessie)', woredas: makeWoredas(5) },
          { name: 'Buanbua Wuha', woredas: makeWoredas(5) },
          { name: 'Hotie', woredas: makeWoredas(5) },
          { name: 'Menafesha', woredas: makeWoredas(5) },
          { name: 'Segno Gebeya', woredas: makeWoredas(5) },
        ],
      },
      { name: 'Kombolcha', subCities: [{ name: 'Main Town', woredas: makeWoredas(8) }] },
      { name: 'Debre Birhan', subCities: [{ name: 'Main Town', woredas: makeWoredas(9) }] },
      { name: 'Debre Markos', subCities: [{ name: 'Main Town', woredas: makeWoredas(8) }] },
      { name: 'Woldia', subCities: [{ name: 'Main Town', woredas: makeWoredas(6) }] },
      { name: 'Debre Tabor', subCities: [{ name: 'Main Town', woredas: makeWoredas(6) }] },
      { name: 'Injibara', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Finote Selam', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
    ],
  },
  {
    name: 'Tigray',
    cities: [
      {
        name: 'Mekelle',
        subCities: [
          { name: 'Adi Haki', woredas: makeWoredas(5) },
          { name: 'Ayder', woredas: makeWoredas(5) },
          { name: 'Hadnet', woredas: makeWoredas(5) },
          { name: 'Hawelti', woredas: makeWoredas(5) },
          { name: 'Kedamay Weyane', woredas: makeWoredas(5) },
          { name: 'Quiha', woredas: makeWoredas(5) },
          { name: 'Semien', woredas: makeWoredas(5) },
        ],
      },
      { name: 'Adigrat', subCities: [{ name: 'Main Town', woredas: makeWoredas(6) }] },
      { name: 'Axum', subCities: [{ name: 'Main Town', woredas: makeWoredas(6) }] },
      { name: 'Shire (Inda Selassie)', subCities: [{ name: 'Main Town', woredas: makeWoredas(6) }] },
      { name: 'Adwa', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Wukro', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Alamata', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Humera', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
    ],
  },
  {
    name: 'Sidama',
    cities: [
      {
        name: 'Hawassa',
        subCities: [
          { name: 'Addis Ketema (Hawassa)', woredas: makeWoredas(5) },
          { name: 'Bahil Adarash', woredas: makeWoredas(5) },
          { name: 'Hayek Dar', woredas: makeWoredas(5) },
          { name: 'Mehal Ketema', woredas: makeWoredas(5) },
          { name: 'Menaheria', woredas: makeWoredas(5) },
          { name: 'Misrak', woredas: makeWoredas(5) },
          { name: 'Tabor', woredas: makeWoredas(5) },
          { name: 'Tula', woredas: makeWoredas(5) },
        ],
      },
      { name: 'Yirgalem', subCities: [{ name: 'Main Town', woredas: makeWoredas(6) }] },
      { name: 'Aleta Wendo', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Bensa (Daye)', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Leku', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
    ],
  },
  {
    name: 'Central Ethiopia',
    cities: [
      { name: 'Hossana', subCities: [{ name: 'Main Town', woredas: makeWoredas(8) }] },
      { name: 'Wolkite', subCities: [{ name: 'Main Town', woredas: makeWoredas(6) }] },
      { name: 'Worabe', subCities: [{ name: 'Main Town', woredas: makeWoredas(6) }] },
      { name: 'Butajira', subCities: [{ name: 'Main Town', woredas: makeWoredas(6) }] },
      { name: 'Durame', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Halaba Kulito', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
    ],
  },
  {
    name: 'South Ethiopia',
    cities: [
      {
        name: 'Arba Minch',
        subCities: [
          { name: 'Secha', woredas: makeWoredas(5) },
          { name: 'Sikela', woredas: makeWoredas(5) },
          { name: 'Abaya', woredas: makeWoredas(4) },
          { name: 'Nech Sar', woredas: makeWoredas(4) },
        ],
      },
      { name: 'Wolaita Sodo', subCities: [{ name: 'Main Town', woredas: makeWoredas(8) }] },
      { name: 'Dilla', subCities: [{ name: 'Main Town', woredas: makeWoredas(6) }] },
      { name: 'Jinka', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Sawla', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Karat (Konso)', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
    ],
  },
  {
    name: "South West Ethiopia Peoples'",
    cities: [
      { name: 'Bonga', subCities: [{ name: 'Main Town', woredas: makeWoredas(6) }] },
      { name: 'Mizan Aman', subCities: [{ name: 'Main Town', woredas: makeWoredas(6) }] },
      { name: 'Tepi', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Tercha', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Masha', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
    ],
  },
  {
    name: 'Somali',
    cities: [
      { name: 'Jigjiga', subCities: [{ name: 'Main Town', woredas: makeWoredas(10) }] },
      { name: 'Gode', subCities: [{ name: 'Main Town', woredas: makeWoredas(6) }] },
      { name: 'Kebri Dehar', subCities: [{ name: 'Main Town', woredas: makeWoredas(6) }] },
      { name: 'Degehabur', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Moyale', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
    ],
  },
  {
    name: 'Afar',
    cities: [
      { name: 'Semera', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Logiya', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Asaita', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Awash', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Dubti', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
    ],
  },
  {
    name: 'Benishangul-Gumuz',
    cities: [
      { name: 'Assosa', subCities: [{ name: 'Main Town', woredas: makeWoredas(6) }] },
      { name: 'Gilgel Beles', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Bambasi', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
      { name: 'Kamashi', subCities: [{ name: 'Main Town', woredas: makeWoredas(5) }] },
    ],
  },
  {
    name: 'Gambela',
    cities: [
      { name: 'Gambela', subCities: [{ name: 'Main Town', woredas: makeWoredas(6) }] },
      { name: 'Abobo', subCities: [{ name: 'Main Town', woredas: makeWoredas(4) }] },
      { name: 'Itang', subCities: [{ name: 'Main Town', woredas: makeWoredas(4) }] },
      { name: 'Lare', subCities: [{ name: 'Main Town', woredas: makeWoredas(4) }] },
    ],
  },
  {
    name: 'Harari',
    cities: [
      {
        name: 'Harar',
        subCities: [
          { name: 'Abadir', woredas: makeWoredas(4) },
          { name: 'Aboker', woredas: makeWoredas(4) },
          { name: 'Amir Nur', woredas: makeWoredas(4) },
          { name: 'Hakim', woredas: makeWoredas(4) },
          { name: "Jin'ela", woredas: makeWoredas(4) },
          { name: 'Shenkor', woredas: makeWoredas(4) },
          { name: 'Dire Teyara', woredas: makeWoredas(4) },
          { name: 'Erer', woredas: makeWoredas(4) },
          { name: 'Sofi', woredas: makeWoredas(4) },
        ],
      },
    ],
  },
];

export const DEFAULT_WOREDAS = makeWoredas(15);

/**
 * Resolves the final value for a field that supports OTHER_OPTION.
 */
export const resolveField = (selected, custom) =>
  selected === OTHER_OPTION ? (custom || '').trim() : (selected || '').trim();

/**
 * Validates that all 5 Ethiopian address fields are filled.
 */
export function isEthiopiaAddressComplete(addr) {
  if (!addr) return false;
  const region = resolveField(addr.region, addr.customRegion);
  const city = resolveField(addr.city, addr.customCity);
  const subCity = resolveField(addr.subCity, addr.customSubCity);
  const woreda = resolveField(addr.woreda, addr.customWoreda);
  const street = (addr.street || '').trim();
  return Boolean(region && city && subCity && woreda && street);
}

/**
 * Formats a complete Ethiopian address into a clean, readable string for storage.
 */
export function formatEthiopiaAddress(addr) {
  if (!addr) return '';
  const region = resolveField(addr.region, addr.customRegion);
  const city = resolveField(addr.city, addr.customCity);
  const subCity = resolveField(addr.subCity, addr.customSubCity);
  const woreda = resolveField(addr.woreda, addr.customWoreda);
  const street = (addr.street || '').trim();

  const parts = [street, woreda, subCity, city];
  if (region && region.toLowerCase() !== city.toLowerCase()) {
    parts.push(region);
  }
  return parts.filter(Boolean).join(', ');
}
