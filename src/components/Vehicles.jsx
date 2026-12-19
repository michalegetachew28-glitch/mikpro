import React, { useState } from 'react';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { Car, Search, Plus, Edit2, Trash2, Calendar, Hash, Wrench, User, Navigation, MessageSquare, MapPin } from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { SkeletonListPage } from './SkeletonLoader';
import { isCustomerVehicle } from '../utils/customerScope';
import {
  EthiopianPlate,
  PLATE_COLORS,
  NATIONAL_PLATE_COLORS,
  VEHICLE_TYPES,
  VehicleSilhouette,
  getVehicleTypeLabel,
  normalizePlateColor,
} from './EthiopianPlate';
import './Vehicles.css';

const APPROVED_REGIONS = [
  { name: 'Addis Ababa',      abbreviation: 'AA', amharic: 'አአ'  },
  { name: 'Oromia',           abbreviation: 'OR', amharic: 'ኦሮ'  },
  { name: 'Amhara',           abbreviation: 'AM', amharic: 'አማ'  },
  { name: 'Tigray',           abbreviation: 'TG', amharic: 'ትግ'  },
  { name: 'Sidama',           abbreviation: 'SD', amharic: 'ሲዳ' },
  { name: 'South Ethiopia',   abbreviation: 'SE', amharic: 'ደኢ'  },
  { name: 'Somali',           abbreviation: 'SM', amharic: 'ሶማ' },
  { name: 'Afar',             abbreviation: 'AF', amharic: 'አፋ'  },
  { name: 'Benishangul-Gumuz',abbreviation: 'BG', amharic: 'ቤጉ'  },
  { name: 'Gambela',          abbreviation: 'GB', amharic: 'ጋም'  },
  { name: 'Harari',           abbreviation: 'HR', amharic: 'ሐረ'  },
  { name: 'Dire Dawa',        abbreviation: 'DR', amharic: 'ድሬ'  },
];

const CODES = [1, 2, 3, 4, 5];

const Vehicles = () => {
  const { vehicles, repairs, customers, deleteItem, addItem, updateItem, t, language, requestConfirmation, openChatWith, isSyncing, isInitialLoadComplete } = useAppContext();
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchTerm, setSearchTerm] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formData, setFormData] = useState({ 
    customerId: '', make: '', model: '', year: new Date().getFullYear(), plate: '', mileage: '',
    type: 'car', color: 'black', plateFormat: 'regional', plateLetters: 'AAA',
    regionName: 'Addis Ababa', regionAbbreviation: 'AA', regionCode: 1, amharicLetters: 'አአ', vehicleNumber: ''
  });

  React.useEffect(() => {
    if (location.state?.showAddModal) {
      handleOpenModal();
      window.history.replaceState({}, document.title);
    }

    const handleSidebarAction = (e) => {
      if (e.detail?.type === 'add-vehicle') {
        handleOpenModal();
      }
    };
    window.addEventListener('sidebar-action', handleSidebarAction);
    return () => window.removeEventListener('sidebar-action', handleSidebarAction);
  }, [location.state]);

  const permissions = currentUser?.permissions || [];
  const canManage = permissions.includes('all') || permissions.includes('vehicles_manage');
  const canDelete = permissions.includes('all');

  const filteredVehicles = (vehicles || []).filter(v => {
    if (currentUser?.role === 'mechanic') {
      const hasAssignedRepair = (repairs || []).some(r => r.vehicleId === v.id && r.mechanicId === currentUser.id);
      if (!hasAssignedRepair) return false;
    }
    if (currentUser?.role === 'customer') {
      if (!isCustomerVehicle(v, currentUser.id)) return false;
    }

    const owner = (customers || []).find(c => c.id === v.customerId);
    const ownerName = owner ? owner.name.toLowerCase() : '';
    const query = searchTerm.toLowerCase();

    return (v.make || '').toLowerCase().includes(query) || 
           (v.model || '').toLowerCase().includes(query) ||
           (v.plate || v.plateNumber || '').toLowerCase().includes(query) ||
           (v.regionName || '').toLowerCase().includes(query) ||
           (v.regionAbbreviation || '').toLowerCase().includes(query) ||
           (v.amharicLetters || '').toLowerCase().includes(query) ||
           (v.vehicleNumber || '').toLowerCase().includes(query) ||
           String(v.regionCode || '').includes(query) ||
           ownerName.includes(query);
  });

  const handleOpenModal = (vehicle = null) => {
    setErrorMsg('');
    if (vehicle) {
      const rawPlate = (vehicle.plate || vehicle.plateNumber || '').trim();
      const isNational =
        String(vehicle.regionAbbreviation || '').toUpperCase() === 'ETH' ||
        /^ETH\b/i.test(rawPlate);

      if (isNational) {
        const parts = rawPlate.split(/\s+/);
        const letters = (vehicle.amharicLetters || (parts[0]?.toUpperCase() === 'ETH' ? parts[1] : '') || 'AAA').toUpperCase();
        const num = vehicle.vehicleNumber || (parts[0]?.toUpperCase() === 'ETH' ? parts.slice(2).join('') : '') || '';
        const rawColor = normalizePlateColor(vehicle.color || vehicle.plateColor);
        setFormData({
          customerId: vehicle.customerId,
          make: vehicle.make,
          model: vehicle.model,
          year: vehicle.year,
          plate: rawPlate || `ETH ${letters} ${num}`,
          mileage: vehicle.mileage,
          type: vehicle.type || 'car',
          color: (rawColor === 'black' || rawColor === 'green') ? rawColor : 'black',
          plateFormat: 'national',
          plateLetters: letters,
          regionName: 'National (ETH)',
          regionAbbreviation: 'ETH',
          regionCode: null,
          amharicLetters: letters,
          vehicleNumber: num
        });
      } else {
        const fixedAbbrev = vehicle.regionAbbreviation === 'DD' ? 'DR' : (vehicle.regionAbbreviation || 'AA');
        const regionMatch = APPROVED_REGIONS.find(r => r.abbreviation === fixedAbbrev);
        setFormData({ 
          customerId: vehicle.customerId, 
          make: vehicle.make, 
          model: vehicle.model, 
          year: vehicle.year, 
          plate: vehicle.plate || vehicle.plateNumber || '', 
          mileage: vehicle.mileage,
          type: vehicle.type || 'car',
          color: normalizePlateColor(vehicle.color || vehicle.plateColor),
          plateFormat: 'regional',
          plateLetters: 'AAA',
          regionName: regionMatch ? regionMatch.name : (vehicle.regionName || 'Addis Ababa'),
          regionAbbreviation: fixedAbbrev,
          regionCode: vehicle.regionCode || 1,
          amharicLetters: vehicle.amharicLetters || (regionMatch ? regionMatch.amharic : 'አአ'),
          vehicleNumber: vehicle.vehicleNumber || ''
        });
      }
      setEditingId(vehicle.id);
    } else {
      const defaultRegion = APPROVED_REGIONS[0]; // Addis Ababa
      setFormData({ 
        customerId: customers[0]?.id || '', 
        make: '', 
        model: '', 
        year: new Date().getFullYear(), 
        plate: '', 
        mileage: '',
        type: 'car',
        color: 'black',
        plateFormat: 'regional',
        plateLetters: 'AAA',
        regionName: defaultRegion.name,
        regionAbbreviation: defaultRegion.abbreviation,
        regionCode: 1,
        amharicLetters: defaultRegion.amharic,
        vehicleNumber: ''
      });
      setEditingId(null);
    }
    setShowModal(true);
  };

  const getDefaultFormData = () => {
    const defaultRegion = APPROVED_REGIONS[0];
    return {
      customerId: customers[0]?.id || '',
      make: '',
      model: '',
      year: new Date().getFullYear(),
      plate: '',
      mileage: '',
      type: 'car',
      color: 'black',
      plateFormat: 'regional',
      plateLetters: 'AAA',
      regionName: defaultRegion.name,
      regionAbbreviation: defaultRegion.abbreviation,
      regionCode: 1,
      amharicLetters: defaultRegion.amharic,
      vehicleNumber: ''
    };
  };

  const resetForm = () => {
    setFormData(getDefaultFormData());
    setEditingId(null);
    setErrorMsg('');
  };

  const handleCloseModal = () => {
    setShowModal(false);
    resetForm();
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    // --- Validation ---
    if (!formData.customerId) {
      setErrorMsg('Please select a customer.');
      return;
    }

    if (!formData.model || !formData.model.trim()) {
      setErrorMsg('Vehicle model is required.');
      return;
    }

    let constructedPlate = '';
    let platePayloadFields = {};

    if (formData.plateFormat === 'national') {
      const letters = (formData.plateLetters || '').trim().toUpperCase();
      if (!letters || !/^[A-Z]{2,5}$/.test(letters)) {
        setErrorMsg('Plate letters must be 2–5 English letters (e.g. AAA).');
        return;
      }
      if (!formData.vehicleNumber || !/^\d+$/.test(formData.vehicleNumber.trim())) {
        setErrorMsg('Vehicle number is required and must contain only digits.');
        return;
      }
      const num = formData.vehicleNumber.trim();
      constructedPlate = `ETH ${letters} ${num}`;
      const safeColor = (formData.color === 'black' || formData.color === 'green') ? formData.color : 'black';
      platePayloadFields = {
        plateFormat: 'national',
        color: safeColor,
        regionAbbreviation: 'ETH',
        regionName: 'National (ETH)',
        regionCode: null,
        amharicLetters: letters,
        vehicleNumber: num,
        plate: constructedPlate,
      };
    } else {
      const targetAbbrev = formData.regionAbbreviation === 'DD' ? 'DR' : formData.regionAbbreviation;
      const regionMatch = APPROVED_REGIONS.find(r => r.abbreviation === targetAbbrev);
      if (!regionMatch) {
        setErrorMsg('Please select a valid region.');
        return;
      }

      const codeVal = parseInt(formData.regionCode, 10);
      if (isNaN(codeVal) || codeVal < 1 || codeVal > 5) {
        setErrorMsg('Region code must be between 1 and 5.');
        return;
      }

      if (!formData.vehicleNumber || !/^\d+$/.test(formData.vehicleNumber.trim())) {
        setErrorMsg('Vehicle number is required and must contain only digits.');
        return;
      }

      const amharic = formData.amharicLetters || regionMatch.amharic;
      const num = formData.vehicleNumber.trim();
      constructedPlate = `${regionMatch.abbreviation} ${codeVal} ${amharic} ${num}`;
      platePayloadFields = {
        plateFormat: 'regional',
        color: normalizePlateColor(formData.color),
        regionAbbreviation: regionMatch.abbreviation,
        regionName: regionMatch.name,
        regionCode: codeVal,
        amharicLetters: amharic,
        vehicleNumber: num,
        plate: constructedPlate,
      };
    }

    // Front-end duplicate check (handles both plate and plateNumber fields)
    const duplicate = (vehicles || []).some(v => {
      if (v.id === editingId) return false;
      const vPlate = (v.plate || v.plateNumber || '').toUpperCase().replace(/\s+/g, '');
      return vPlate === constructedPlate.toUpperCase().replace(/\s+/g, '');
    });

    if (duplicate) {
      setErrorMsg('A vehicle with this plate number already exists.');
      return;
    }

    const updatedFormData = {
      ...formData,
      type: formData.type || 'car',
      ...platePayloadFields,
      year: parseInt(formData.year),
      mileage: parseInt(formData.mileage) || 0
    };

    try {
      setSubmitting(true);
      if (editingId) {
        await updateItem('vehicles', editingId, updatedFormData);
      } else {
        const newVehicle = {
          id: `v${Date.now()}`,
          ...updatedFormData
        };
        const saved = await addItem('vehicles', newVehicle);
        if (!saved) {
          setErrorMsg(t('failedToSyncDatabase'));
          return;
        }
      }
      resetForm();
      handleCloseModal();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to save vehicle. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (isSyncing && !isInitialLoadComplete) {
    return <SkeletonListPage rows={6} cols={5} />;
  }

  return (
    <div className="page-content vehicles-page">
      <div className="page-header">
        <div className="header-title">
          <div className="icon-wrapper"><Car size={28} /></div>
          <div>
            <h1>{t("Vehicle Details & History")}</h1>
            <p className="subtitle">{t("Manage customer vehicles and view service history.")}</p>
          </div>
        </div>
        <div className="vehicles-header-actions">
          {(permissions.includes('all') || permissions.includes('repairs_view')) && (
            <button className="btn-outline" onClick={() => navigate('/tracker')}>
              <Navigation size={18} /> {t("Live Map Tracking")}
            </button>
          )}
          {canManage && (
            <button className="btn-primary" onClick={() => handleOpenModal()}>
              <Plus size={18} /> {t("Add New Vehicle")}
            </button>
          )}
        </div>
      </div>

      <div className="controls-bar">
        <div className="search-box">
          <Search size={18} className="search-icon" />
          <input 
            type="text" 
            placeholder={t("Search by make, model, or plate number...")} 
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      <div className="vehicles-grid">
        {filteredVehicles.length === 0 ? (
          <div className="vehicles-empty-state">
            <Car size={40} style={{ opacity: 0.35 }} />
            <p>{t("No vehicles found.")}</p>
          </div>
        ) : (
          filteredVehicles.map(vehicle => {
            const owner = (customers || []).find(c => c.id === vehicle.customerId);
            const vehicleImage = vehicle.image || vehicle.photoUrl || vehicle.imageUrl;
            const registeredDate = vehicle.createdAt
              ? new Date(vehicle.createdAt).toLocaleDateString()
              : '—';

            return (
              <div className="vehicle-card" key={vehicle.id}>
                <div className="vehicle-card-media">
                  {vehicleImage ? (
                    <img
                      src={vehicleImage}
                      alt={`${vehicle.make || ''} ${vehicle.model || ''}`.trim() || 'Vehicle'}
                      className="vehicle-card-photo"
                    />
                  ) : (
                    <VehicleSilhouette type={vehicle.type} className="vehicle-card-silhouette" />
                  )}
                  <div className="vehicle-card-badges">
                    <span className="vehicle-type-badge">
                      <Car size={12} />
                      {getVehicleTypeLabel(vehicle.type)}
                    </span>
                    {vehicle.year && (
                      <span className="vehicle-year-badge">{vehicle.year}</span>
                    )}
                  </div>
                </div>

                <div className="vehicle-card-body">
                  <div className="vehicle-card-plate-row">
                    <EthiopianPlate
                      plate={vehicle.plate || vehicle.plateNumber}
                      regionAbbreviation={vehicle.regionAbbreviation}
                      regionCode={vehicle.regionCode}
                      amharicLetters={vehicle.amharicLetters}
                      vehicleNumber={vehicle.vehicleNumber}
                      color={vehicle.color || vehicle.plateColor}
                      size="md"
                    />
                  </div>

                  <div className="vehicle-card-title-block">
                    <h3 className="vehicle-card-title">
                      {[vehicle.make, vehicle.model].filter(Boolean).join(' ') || t('Vehicle')}
                    </h3>
                    <div className="vehicle-card-owner">
                      <User size={14} />
                      <span>{owner ? owner.name : t("Unknown Owner")}</span>
                    </div>
                  </div>

                  <div className="vehicle-card-details">
                    <div className="vehicle-detail-item">
                      <span className="vehicle-detail-label">{t('Region')}</span>
                      <span className="vehicle-detail-value">
                        {vehicle.regionName || vehicle.regionAbbreviation || '—'}
                      </span>
                    </div>
                    <div className="vehicle-detail-item">
                      <span className="vehicle-detail-label">{t('Mileage')}</span>
                      <span className="vehicle-detail-value">
                        {(vehicle.mileage || 0).toLocaleString()} {t('kilometersShort')}
                      </span>
                    </div>
                    <div className="vehicle-detail-item">
                      <span className="vehicle-detail-label">{t('Vehicle Type')}</span>
                      <span className="vehicle-detail-value">
                        {getVehicleTypeLabel(vehicle.type)}
                      </span>
                    </div>
                    <div className="vehicle-detail-item">
                      <span className="vehicle-detail-label">{t('Registered')}</span>
                      <span className="vehicle-detail-value">{registeredDate}</span>
                    </div>
                  </div>
                </div>

                <div className="vehicle-card-actions">
                  <button
                    className="icon-btn-small"
                    onClick={() => navigate('/tracker')}
                    title={t("Live Track")}
                  >
                    <Navigation size={15} />
                  </button>
                  <div className="action-buttons">
                    <button
                      className="icon-btn-small chat-btn"
                      style={{ color: 'white', background: 'var(--primary)' }}
                      onClick={() => owner && openChatWith(owner)}
                      title={t('chat')}
                    >
                      <MessageSquare size={15} />
                    </button>
                    {canManage && (
                      <button
                        className="icon-btn-small"
                        onClick={() => handleOpenModal(vehicle)}
                        title={t('edit')}
                      >
                        <Edit2 size={15} />
                      </button>
                    )}
                    <button
                      className="icon-btn-small"
                      onClick={() => navigate('/repairs')}
                      title={t("History")}
                    >
                      <Wrench size={15} />
                    </button>
                    {canDelete && (
                      <button
                        className="icon-btn-small delete-btn"
                        onClick={() => requestConfirmation(t('confirmDeleteVehicle'), () => deleteItem('vehicles', vehicle.id))}
                        title={t('deleteBtn')}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {showModal && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h2>{editingId ? (t("Edit Vehicle")) : (t("Register Vehicle"))}</h2>
              <button className="close-btn" onClick={handleCloseModal}>&times;</button>
            </div>
            <form onSubmit={handleSubmit} className="modal-form">
              <div className="form-group grid-2-col">
                <div>
                  <label>{t('make')} *</label>
                  <input type="text" name="make" value={formData.make} onChange={handleChange} required placeholder={t("Toyota, Honda, etc.")} />
                </div>
                <div>
                  <label>{t('model')} *</label>
                  <input type="text" name="model" value={formData.model} onChange={handleChange} required placeholder={t("Camry, Civic, etc.")} />
                </div>
              </div>
              <div className="form-group grid-2-col">
                <div>
                  <label>{t('year')} *</label>
                  <input type="number" name="year" value={formData.year} onChange={handleChange} required min="1900" max={new Date().getFullYear() + 1} />
                </div>
                <div>
                  <label>{t("Mileage")}</label>
                  <input type="number" name="mileage" value={formData.mileage} onChange={handleChange} placeholder={t("e.g. 45000")} />
                </div>
              </div>

              <div className="form-group">
                <label>{t("Vehicle Type")}</label>
                <select name="type" value={formData.type} onChange={handleChange}>
                  {VEHICLE_TYPES.map(vt => (
                    <option key={vt.id} value={vt.id}>{vt.label}</option>
                  ))}
                </select>
              </div>

              <div className="plate-section-box">
                <h3 style={{ fontSize: '0.9rem', marginBottom: '12px', fontWeight: 'bold', color: 'var(--text-primary)' }}>
                  {t("Ethiopian Plate Details")}
                </h3>

                {/* Plate Format Selector: Old Regional vs New ETH National */}
                <div className="plate-format-selector" role="group" aria-label={t("Plate Format")}>
                  <button
                    type="button"
                    className={`plate-format-btn ${formData.plateFormat === 'regional' ? 'active' : ''}`}
                    onClick={() => setFormData(prev => {
                      const regionMatch = APPROVED_REGIONS.find(r => r.abbreviation === prev.regionAbbreviation) || APPROVED_REGIONS[0];
                      const code = prev.regionCode || 1;
                      const amharic = regionMatch.amharic;
                      return {
                        ...prev,
                        plateFormat: 'regional',
                        regionAbbreviation: regionMatch.abbreviation,
                        regionName: regionMatch.name,
                        regionCode: code,
                        amharicLetters: amharic,
                        plate: `${regionMatch.abbreviation} ${code} ${amharic} ${prev.vehicleNumber}`
                      };
                    })}
                  >
                    {t("Old Regional Plate")}
                  </button>
                  <button
                    type="button"
                    className={`plate-format-btn ${formData.plateFormat === 'national' ? 'active' : ''}`}
                    onClick={() => setFormData(prev => {
                      const letters = (prev.plateLetters || 'AAA').toUpperCase();
                      const nextColor = (prev.color === 'black' || prev.color === 'green') ? prev.color : 'black';
                      return {
                        ...prev,
                        plateFormat: 'national',
                        plateLetters: letters,
                        color: nextColor,
                        plate: `ETH ${letters} ${prev.vehicleNumber}`
                      };
                    })}
                  >
                    {t("New ETH National Plate")}
                  </button>
                </div>
                
                {errorMsg && (
                  <div className="error-message" style={{ color: 'var(--danger)', marginBottom: '12px', fontSize: '0.85rem' }}>
                    {errorMsg}
                  </div>
                )}

                {formData.plateFormat === 'national' ? (
                  <div className="form-group grid-2-col" style={{ marginBottom: '12px' }}>
                    <div>
                      <label>{t("Letter Series")} *</label>
                      <input
                        type="text"
                        maxLength={5}
                        className="uppercase-input"
                        value={formData.plateLetters}
                        onChange={(e) => {
                          const letters = e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase();
                          setFormData(prev => ({
                            ...prev,
                            plateLetters: letters,
                            plate: `ETH ${letters} ${prev.vehicleNumber}`
                          }));
                        }}
                        placeholder="AAA"
                        required
                      />
                    </div>
                    <div>
                      <label>{t("Registration Number")} *</label>
                      <input
                        type="text"
                        value={formData.vehicleNumber}
                        onChange={(e) => {
                          const num = e.target.value.replace(/\D/g, '');
                          setFormData(prev => ({
                            ...prev,
                            vehicleNumber: num,
                            plate: `ETH ${prev.plateLetters} ${num}`
                          }));
                        }}
                        placeholder="e.g. 12345"
                        required
                      />
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="form-group grid-2-col" style={{ marginBottom: '12px' }}>
                      <div>
                        <label>Region *</label>
                        <select 
                          value={formData.regionAbbreviation} 
                          onChange={(e) => {
                            const abbrev = e.target.value;
                            const match = APPROVED_REGIONS.find(r => r.abbreviation === abbrev);
                            if (match) {
                              setFormData(prev => {
                                const newAmharic = match.amharic;
                                const plate = `${match.abbreviation} ${prev.regionCode} ${newAmharic} ${prev.vehicleNumber}`;
                                return { ...prev, regionAbbreviation: match.abbreviation, regionName: match.name, amharicLetters: newAmharic, plate };
                              });
                            }
                          }}
                          required
                        >
                          {APPROVED_REGIONS.map(r => (
                            <option key={r.abbreviation} value={r.abbreviation}>{r.name} ({r.abbreviation})</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label>Code (1-5) *</label>
                        <select 
                          value={formData.regionCode || 1} 
                          onChange={(e) => {
                            const codeVal = parseInt(e.target.value, 10);
                            setFormData(prev => {
                              const plate = `${prev.regionAbbreviation} ${codeVal} ${prev.amharicLetters} ${prev.vehicleNumber}`;
                              return { ...prev, regionCode: codeVal, plate };
                            });
                          }}
                          required
                        >
                          {CODES.map(c => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="form-group grid-2-col" style={{ marginBottom: '12px' }}>
                      <div>
                        <label>Amharic Abbreviation</label>
                        <input 
                          type="text" 
                          value={formData.amharicLetters} 
                          readOnly
                          style={{ background: 'var(--bg-main)', cursor: 'not-allowed', opacity: 0.8, fontFamily: 'inherit', fontSize: '1.05rem', letterSpacing: '0.04em' }}
                          title="Auto-filled when you select a region"
                        />
                      </div>
                      <div>
                        <label>Vehicle Number *</label>
                        <input 
                          type="text" 
                          value={formData.vehicleNumber} 
                          onChange={(e) => {
                            const num = e.target.value.replace(/\D/g, ''); // Digits only
                            setFormData(prev => {
                              const plate = `${prev.regionAbbreviation} ${prev.regionCode} ${prev.amharicLetters} ${num}`;
                              return { ...prev, vehicleNumber: num, plate };
                            });
                          }}
                          placeholder="e.g. 12345"
                          required
                        />
                      </div>
                    </div>
                  </>
                )}

                <div className="form-group" style={{ marginBottom: '12px' }}>
                  <label>{t("Plate Color")} *</label>
                  <div className="plate-color-picker">
                    {(formData.plateFormat === 'national' ? NATIONAL_PLATE_COLORS : PLATE_COLORS).map(pc => (
                      <button
                        key={pc.id}
                        type="button"
                        className={`plate-color-option ${formData.color === pc.id ? 'active' : ''}`}
                        style={{ '--swatch-color': pc.hex }}
                        onClick={() => setFormData(prev => ({ ...prev, color: pc.id }))}
                      >
                        <span className="plate-color-dot" />
                        <span>{pc.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Live Plate Preview Box */}
                <div className="plate-preview-container">
                  <div className="plate-preview-title">{t("Live Plate Preview")}</div>
                  <EthiopianPlate
                    plate={formData.plate}
                    plateFormat={formData.plateFormat}
                    regionAbbreviation={formData.plateFormat === 'national' ? 'ETH' : formData.regionAbbreviation}
                    regionCode={formData.regionCode}
                    amharicLetters={formData.plateFormat === 'national' ? formData.plateLetters : formData.amharicLetters}
                    plateLetters={formData.plateLetters}
                    vehicleNumber={formData.vehicleNumber}
                    color={formData.color}
                    size="lg"
                  />
                </div>
              </div>

              <div className="form-group">
                <label>{t('owner')} ({t('customer')}) *</label>
                <select name="customerId" value={formData.customerId} onChange={handleChange} required>
                  <option value="" disabled>{t("Select a customer")}</option>
                  {(customers || []).map(c => (
                    <option key={c.id} value={c.id}>{c.name} ({c.phone})</option>
                  ))}
                </select>
              </div>
              
              <div className="modal-actions">
                <button type="button" className="btn-text" onClick={handleCloseModal} disabled={submitting}>{t('cancel')}</button>
                <button type="submit" className="btn-primary" disabled={submitting}>
                  {submitting ? 'Saving...' : (editingId ? t('save') : t("Register Vehicle"))}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Vehicles;
