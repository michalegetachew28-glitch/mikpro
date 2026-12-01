import React, { useMemo } from 'react';
import {
  ETHIOPIA_REGIONS,
  DEFAULT_WOREDAS,
  OTHER_OPTION,
  EMPTY_ETHIOPIA_ADDRESS,
} from '../data/ethiopiaAddresses';
import './EthiopiaAddressSelector.css';

const EthiopiaAddressSelector = ({
  value = EMPTY_ETHIOPIA_ADDRESS,
  onChange,
  t = (k) => k,
  required = true,
  inputClassName = 'lp-input',
}) => {
  const selectedRegionObj = useMemo(
    () => ETHIOPIA_REGIONS.find((r) => r.name === value.region) || null,
    [value.region]
  );

  const cityOptions = useMemo(
    () => (selectedRegionObj ? selectedRegionObj.cities : []),
    [selectedRegionObj]
  );

  const selectedCityObj = useMemo(
    () => cityOptions.find((c) => c.name === value.city) || null,
    [cityOptions, value.city]
  );

  const subCityOptions = useMemo(
    () => (selectedCityObj ? selectedCityObj.subCities : []),
    [selectedCityObj]
  );

  const selectedSubCityObj = useMemo(
    () => subCityOptions.find((s) => s.name === value.subCity) || null,
    [subCityOptions, value.subCity]
  );

  const woredaOptions = useMemo(() => {
    if (selectedSubCityObj?.woredas?.length) {
      return selectedSubCityObj.woredas;
    }
    if (value.subCity) {
      return DEFAULT_WOREDAS;
    }
    return [];
  }, [selectedSubCityObj, value.subCity]);

  const handleRegionChange = (newRegion) => {
    const regionObj = ETHIOPIA_REGIONS.find((r) => r.name === newRegion);
    const autoCity = regionObj && regionObj.cities.length === 1 ? regionObj.cities[0].name : '';
    const autoSubCity =
      regionObj &&
      regionObj.cities.length === 1 &&
      regionObj.cities[0].subCities.length === 1
        ? regionObj.cities[0].subCities[0].name
        : '';

    onChange({
      ...value,
      region: newRegion,
      customRegion: newRegion === OTHER_OPTION ? value.customRegion : '',
      city: newRegion === OTHER_OPTION ? OTHER_OPTION : autoCity,
      customCity: '',
      subCity: newRegion === OTHER_OPTION ? OTHER_OPTION : autoSubCity,
      customSubCity: '',
      woreda: newRegion === OTHER_OPTION ? OTHER_OPTION : '',
      customWoreda: '',
    });
  };

  const handleCityChange = (newCity) => {
    const cityObj = cityOptions.find((c) => c.name === newCity);
    const autoSubCity = cityObj && cityObj.subCities.length === 1 ? cityObj.subCities[0].name : '';

    onChange({
      ...value,
      city: newCity,
      customCity: newCity === OTHER_OPTION ? value.customCity : '',
      subCity: newCity === OTHER_OPTION ? OTHER_OPTION : autoSubCity,
      customSubCity: '',
      woreda: newCity === OTHER_OPTION ? OTHER_OPTION : '',
      customWoreda: '',
    });
  };

  const handleSubCityChange = (newSubCity) => {
    onChange({
      ...value,
      subCity: newSubCity,
      customSubCity: newSubCity === OTHER_OPTION ? value.customSubCity : '',
      woreda: newSubCity === OTHER_OPTION ? OTHER_OPTION : '',
      customWoreda: '',
    });
  };

  const handleWoredaChange = (newWoreda) => {
    onChange({
      ...value,
      woreda: newWoreda,
      customWoreda: newWoreda === OTHER_OPTION ? value.customWoreda : '',
    });
  };

  const isRegionOther = value.region === OTHER_OPTION;
  const isCityOther = value.city === OTHER_OPTION;
  const isSubCityOther = value.subCity === OTHER_OPTION;
  const isWoredaOther = value.woreda === OTHER_OPTION;

  return (
    <div className="et-addr-group">
      {/* Row 1: Region & City */}
      <div className="et-addr-grid">
        <div className="lp-field">
          <label>
            {t('Region')} {required && `(${t('required')})`}
          </label>
          <select
            className={inputClassName}
            value={value.region}
            onChange={(e) => handleRegionChange(e.target.value)}
            required={required}
          >
            <option value="">{t('Select Region')}</option>
            {ETHIOPIA_REGIONS.map((r) => (
              <option key={r.name} value={r.name}>
                {t(r.name)}
              </option>
            ))}
            <option value={OTHER_OPTION}>{t('Other / Not Listed')}</option>
          </select>
          {isRegionOther && (
            <input
              type="text"
              className={`${inputClassName} et-addr-custom-input`}
              value={value.customRegion}
              onChange={(e) => onChange({ ...value, customRegion: e.target.value })}
              placeholder={t('Enter Region name')}
              required={required}
            />
          )}
        </div>

        <div className="lp-field">
          <label>
            {t('City')} {required && `(${t('required')})`}
          </label>
          {isRegionOther ? (
            <input
              type="text"
              className={inputClassName}
              value={value.customCity}
              onChange={(e) => onChange({ ...value, customCity: e.target.value })}
              placeholder={t('Enter City name')}
              required={required}
            />
          ) : (
            <>
              <select
                className={inputClassName}
                value={value.city}
                onChange={(e) => handleCityChange(e.target.value)}
                disabled={!value.region}
                required={required}
              >
                <option value="">{t('Select City')}</option>
                {cityOptions.map((c) => (
                  <option key={c.name} value={c.name}>
                    {t(c.name)}
                  </option>
                ))}
                <option value={OTHER_OPTION}>{t('Other / Not Listed')}</option>
              </select>
              {isCityOther && (
                <input
                  type="text"
                  className={`${inputClassName} et-addr-custom-input`}
                  value={value.customCity}
                  onChange={(e) => onChange({ ...value, customCity: e.target.value })}
                  placeholder={t('Enter City name')}
                  required={required}
                />
              )}
            </>
          )}
        </div>
      </div>

      {/* Row 2: Sub-city & Woreda */}
      <div className="et-addr-grid">
        <div className="lp-field">
          <label>
            {t('Sub-city')} {required && `(${t('required')})`}
          </label>
          {isRegionOther || isCityOther ? (
            <input
              type="text"
              className={inputClassName}
              value={value.customSubCity}
              onChange={(e) => onChange({ ...value, customSubCity: e.target.value })}
              placeholder={t('Enter Sub-city / Zone')}
              required={required}
            />
          ) : (
            <>
              <select
                className={inputClassName}
                value={value.subCity}
                onChange={(e) => handleSubCityChange(e.target.value)}
                disabled={!value.city}
                required={required}
              >
                <option value="">{t('Select Sub-city')}</option>
                {subCityOptions.map((s) => (
                  <option key={s.name} value={s.name}>
                    {t(s.name)}
                  </option>
                ))}
                <option value={OTHER_OPTION}>{t('Other / Not Listed')}</option>
              </select>
              {isSubCityOther && (
                <input
                  type="text"
                  className={`${inputClassName} et-addr-custom-input`}
                  value={value.customSubCity}
                  onChange={(e) => onChange({ ...value, customSubCity: e.target.value })}
                  placeholder={t('Enter Sub-city / Zone')}
                  required={required}
                />
              )}
            </>
          )}
        </div>

        <div className="lp-field">
          <label>
            {t('Woreda')} {required && `(${t('required')})`}
          </label>
          {isRegionOther || isCityOther || isSubCityOther ? (
            <input
              type="text"
              className={inputClassName}
              value={value.customWoreda}
              onChange={(e) => onChange({ ...value, customWoreda: e.target.value })}
              placeholder={t('Enter Woreda / Kebele')}
              required={required}
            />
          ) : (
            <>
              <select
                className={inputClassName}
                value={value.woreda}
                onChange={(e) => handleWoredaChange(e.target.value)}
                disabled={!value.subCity}
                required={required}
              >
                <option value="">{t('Select Woreda')}</option>
                {woredaOptions.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
                <option value={OTHER_OPTION}>{t('Other / Not Listed')}</option>
              </select>
              {isWoredaOther && (
                <input
                  type="text"
                  className={`${inputClassName} et-addr-custom-input`}
                  value={value.customWoreda}
                  onChange={(e) => onChange({ ...value, customWoreda: e.target.value })}
                  placeholder={t('Enter Woreda / Kebele')}
                  required={required}
                />
              )}
            </>
          )}
        </div>
      </div>

      {/* Row 3: Specific Location / Street Address */}
      <div className="lp-field">
        <label>
          {t('Specific Location / Street Address')} {required && `(${t('required')})`}
        </label>
        <input
          type="text"
          className={inputClassName}
          value={value.street}
          onChange={(e) => onChange({ ...value, street: e.target.value })}
          placeholder={t('e.g. Near Edna Mall, Bole Medhanialem, House No. 12')}
          required={required}
        />
      </div>
    </div>
  );
};

export default EthiopiaAddressSelector;
