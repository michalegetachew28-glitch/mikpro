import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { api } from '../services/api';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import {
  MapContainer, Marker, Circle, useMap, useMapEvents
} from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import {
  MapPin, Navigation, Search, Save, ShieldCheck, CheckCircle2,
  AlertTriangle, RefreshCw, Layers, Clock, Camera, Compass, Sliders
} from 'lucide-react';
import { SatelliteTileLayer, SatelliteMapControls } from './SatelliteMapControls';
import './GarageLocationSettings.css';

// Fix Leaflet icons
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

// Custom Garage Marker Icon
const garagePinIcon = new L.Icon({
  iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-violet.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
  iconSize: [32, 50],
  iconAnchor: [16, 50],
  popupAnchor: [1, -40],
  shadowSize: [41, 41]
});

// Map View Controller
function MapViewController({ center, zoom }) {
  const map = useMap();
  useEffect(() => {
    if (center && center[0] && center[1]) {
      map.flyTo(center, zoom || 16, { duration: 1.2 });
    }
  }, [center, zoom, map]);
  return null;
}

// Map Click Handler to drop/move pin
function MapClickHandler({ onLocationSelect }) {
  useMapEvents({
    click(e) {
      onLocationSelect(e.latlng.lat, e.latlng.lng);
    }
  });
  return null;
}

const DEFAULT_LOCATION_SETTINGS = {
  latitude: 9.0227, // Default Addis Ababa center if unset
  longitude: 38.7469,
  address: '',
  geofenceRadius: 100,
  geofenceEnabled: true,
  workStartTime: '08:00',
  workEndTime: '17:00',
  gracePeriodMinutes: 15,
  requireFaceVerification: true,
  requireLiveness: true,
  requireGps: true,
  allowSelfRegistration: false,
  garageName: ''
};

export default function GarageLocationSettings() {
  const { showToast, t } = useAppContext();
  const { currentUser } = useAuth();
  const isAdmin = ['admin', 'coder', 'superadmin', 'manager'].includes((currentUser?.role || '').toLowerCase());
  const cacheKey = `mechpro_garage_location_${currentUser?.garageId || currentUser?.ownerId || 'default'}`;

  const readCachedSettings = () => {
    try {
      const raw = localStorage.getItem(cacheKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };

  const writeCachedSettings = (next) => {
    try {
      localStorage.setItem(cacheKey, JSON.stringify(next));
    } catch {}
  };

  const initialCached = readCachedSettings();

  const [loading, setLoading] = useState(!initialCached);
  const [loadFailed, setLoadFailed] = useState(false);
  const [userEditedCoords, setUserEditedCoords] = useState(false);
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [detectingGps, setDetectingGps] = useState(false);
  const locMapWrapperRef = useRef(null);
  const userEditedRef = useRef(false);
  const gpsWatchRef = useRef(null);
  const [mapType, setMapType] = useState(() => {
    try { return localStorage.getItem('mechpro_map_layer') || 'street'; } catch { return 'street'; }
  });

  const handleMapTypeChange = useCallback((nextType) => {
    setMapType(nextType);
    try { localStorage.setItem('mechpro_map_layer', nextType); } catch {}
  }, []);

  // Settings State — hydrate from localStorage cache immediately if available
  const [settings, setSettings] = useState(initialCached || DEFAULT_LOCATION_SETTINGS);

  const [mapCenter, setMapCenter] = useState([
    initialCached?.latitude ?? 9.0227,
    initialCached?.longitude ?? 38.7469
  ]);

  // Load existing garage location and attendance settings (with automatic cold-start retry)
  useEffect(() => {
    loadSettings();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey]);

  const loadSettings = async () => {
    const cached = readCachedSettings();
    if (cached) {
      setSettings(cached);
      setMapCenter([cached.latitude ?? 9.0227, cached.longitude ?? 38.7469]);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setLoadFailed(false);

    const maxAttempts = 3;
    let lastErr = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const data = await api.getAttendanceSettings();
        if (data) {
          const hasLat = data.latitude != null && Number.isFinite(parseFloat(data.latitude));
          const hasLng = data.longitude != null && Number.isFinite(parseFloat(data.longitude));
          const lat = hasLat ? parseFloat(data.latitude) : (cached?.latitude ?? 9.0227);
          const lng = hasLng ? parseFloat(data.longitude) : (cached?.longitude ?? 38.7469);
          const next = {
            latitude: userEditedRef.current ? undefined : lat,
            longitude: userEditedRef.current ? undefined : lng,
            address: data.address || data.garageAddress || cached?.address || '',
            geofenceRadius: data.geofenceRadius || cached?.geofenceRadius || 100,
            geofenceEnabled: data.geofenceEnabled !== false,
            workStartTime: data.workStartTime || '08:00',
            workEndTime: data.workEndTime || '17:00',
            gracePeriodMinutes: data.gracePeriodMinutes ?? 15,
            requireFaceVerification: data.requireFaceVerification !== false,
            requireLiveness: data.requireLiveness !== false,
            requireGps: data.requireGps !== false,
            allowSelfRegistration: Boolean(data.allowSelfRegistration),
            garageName: data.garageName || ''
          };
          setSettings(prev => ({
            ...next,
            latitude: userEditedRef.current ? prev.latitude : lat,
            longitude: userEditedRef.current ? prev.longitude : lng,
          }));
          if (!userEditedRef.current) {
            setMapCenter([lat, lng]);
          }
          // Cache only if backend actually had saved coords or we didn't regress cached coords
          if ((data.hasSavedLocation !== false || !cached) && !userEditedRef.current) {
            writeCachedSettings({ ...next, latitude: lat, longitude: lng });
          }
          setLoading(false);
          setLoadFailed(false);
          return;
        }
      } catch (err) {
        lastErr = err;
        if (attempt < maxAttempts) {
          await new Promise(r => setTimeout(r, attempt * 2000));
        }
      }
    }

    setLoading(false);
    if (!cached) {
      setLoadFailed(true);
      showToast(`${t('Error loading garage location settings')}: ${lastErr?.message || ''}`, 'error');
    }
  };

  // Move location pin
  const handleLocationSelect = useCallback((lat, lng) => {
    userEditedRef.current = true;
    setUserEditedCoords(true);
    setLoadFailed(false);
    const fixedLat = parseFloat(Number(lat).toFixed(6));
    const fixedLng = parseFloat(Number(lng).toFixed(6));
    setSettings(prev => ({
      ...prev,
      latitude: fixedLat,
      longitude: fixedLng
    }));
    setMapCenter([fixedLat, fixedLng]);
  }, []);

  // Cleanup any active GPS watch on unmount
  useEffect(() => {
    return () => {
      if (gpsWatchRef.current != null && navigator.geolocation) {
        navigator.geolocation.clearWatch(gpsWatchRef.current);
        gpsWatchRef.current = null;
      }
    };
  }, []);

  // Detect current GPS position using high-accuracy refinement
  const handleDetectGps = () => {
    if (!navigator.geolocation) {
      showToast(t('Geolocation is not supported by your browser'), 'error');
      return;
    }
    if (gpsWatchRef.current != null) {
      navigator.geolocation.clearWatch(gpsWatchRef.current);
      gpsWatchRef.current = null;
    }
    setDetectingGps(true);

    let bestPos = null;
    let settled = false;

    const finish = (finalPos, err) => {
      if (settled) return;
      settled = true;
      if (gpsWatchRef.current != null) {
        navigator.geolocation.clearWatch(gpsWatchRef.current);
        gpsWatchRef.current = null;
      }
      setDetectingGps(false);
      if (finalPos) {
        const { latitude, longitude, accuracy } = finalPos.coords;
        handleLocationSelect(latitude, longitude);
        showToast(
          `${t('Garage coordinates detected via GPS (accuracy')}: ±${Math.round(accuracy)}m). ${t('Click Save Settings to persist.')}`,
          'success'
        );
      } else if (err) {
        showToast(`${t('GPS Detection failed')}: ${err.message}`, 'error');
      }
    };

    const timeoutId = setTimeout(() => {
      finish(bestPos, bestPos ? null : { message: 'GPS timeout' });
    }, 6500);

    gpsWatchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        if (!bestPos || pos.coords.accuracy < bestPos.coords.accuracy) {
          bestPos = pos;
          handleLocationSelect(pos.coords.latitude, pos.coords.longitude);
        }
        // Stop early once we have a high-precision lock (<= 25m)
        if (pos.coords.accuracy <= 25) {
          clearTimeout(timeoutId);
          finish(pos, null);
        }
      },
      (err) => {
        if (!bestPos) {
          clearTimeout(timeoutId);
          finish(null, err);
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  // Search Address via OpenStreetMap Nominatim
  const handleSearchAddress = async (e) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(searchQuery)}`
      );
      const data = await res.json();
      if (data && data.length > 0) {
        const first = data[0];
        const lat = parseFloat(first.lat);
        const lon = parseFloat(first.lon);
        handleLocationSelect(lat, lon);
        setSettings(prev => ({
          ...prev,
          address: first.display_name
        }));
        showToast(t('Address located on map!'), 'success');
      } else {
        showToast(t('No matching address found. Try adjusting query or click map directly.'), 'info');
      }
    } catch (err) {
      showToast(`${t('Address search error')}: ${err.message}`, 'error');
    } finally {
      setSearching(false);
    }
  };

  // Save Settings
  const handleSave = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    if (!isAdmin) {
      showToast(t('Only authorized administrators can modify garage attendance settings'), 'error');
      return;
    }
    if (loadFailed && !userEditedCoords) {
      showToast(t('Cannot save before saved location loads. Please retry loading or choose a new pin on the map.'), 'error');
      return;
    }
    setSaving(true);
    try {
      const saved = await api.updateAttendanceSettings({
        latitude: settings.latitude,
        longitude: settings.longitude,
        address: settings.address,
        geofenceRadius: settings.geofenceRadius,
        geofenceEnabled: settings.geofenceEnabled,
        workStartTime: settings.workStartTime,
        workEndTime: settings.workEndTime,
        gracePeriodMinutes: settings.gracePeriodMinutes,
        requireFaceVerification: settings.requireFaceVerification,
        requireLiveness: settings.requireLiveness,
        requireGps: settings.requireGps,
        allowSelfRegistration: settings.allowSelfRegistration
      });
      const persisted = {
        ...settings,
        latitude: saved?.latitude != null ? parseFloat(saved.latitude) : settings.latitude,
        longitude: saved?.longitude != null ? parseFloat(saved.longitude) : settings.longitude,
        address: saved?.address ?? settings.address,
        geofenceRadius: saved?.geofenceRadius ?? settings.geofenceRadius
      };
      setSettings(persisted);
      setMapCenter([persisted.latitude, persisted.longitude]);
      writeCachedSettings(persisted);
      setLoadFailed(false);
      setUserEditedCoords(false);
      userEditedRef.current = false;
      showToast(t('Official garage location & attendance rules updated successfully!'), 'success');
    } catch (err) {
      showToast(`${t('Failed to save settings')}: ${err.message}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="loc-loading-card">
        <RefreshCw className="loc-spin" size={32} />
        <p>{t('Loading garage location & geofence configuration...')}</p>
      </div>
    );
  }

  const markerPosition = [settings.latitude || 9.0227, settings.longitude || 38.7469];

  return (
    <div className="loc-page-container">
      {/* Header */}
      <div className="loc-header">
        <div>
          <div className="loc-badge">
            <Compass size={14} />
            <span>{t('Attendance Settings')}</span>
          </div>
          <h1>{t('Garage Location & Geofencing')}</h1>
          <p className="loc-subtitle">
            {t('Configure the official physical coordinates and allowed attendance radius for MECHPRO biometric & GPS clock-ins.')}
          </p>
        </div>
        <button
          className="loc-btn-primary"
          onClick={handleSave}
          disabled={saving || !isAdmin || (loadFailed && !userEditedCoords)}
        >
          {saving ? <RefreshCw className="loc-spin" size={18} /> : <Save size={18} />}
          <span>{saving ? t('Saving Changes...') : t('Save Garage Location')}</span>
        </button>
      </div>

      {loadFailed && !userEditedCoords && (
        <div className="loc-alert-warning" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <AlertTriangle size={20} />
            <span>{t('Could not load saved location from server (connection waking up). Click Retry so you do not overwrite saved coordinates.')}</span>
          </div>
          <button type="button" className="loc-btn-gps" onClick={loadSettings}>
            <RefreshCw size={15} />
            <span>{t('Retry')}</span>
          </button>
        </div>
      )}

      {!isAdmin && (
        <div className="loc-alert-warning">
          <AlertTriangle size={20} />
          <span>{t('You are viewing this configuration in Read-Only mode. Only Administrators can update official garage coordinates.')}</span>
        </div>
      )}

      {/* Main Grid: Map on Left/Top, Controls on Right */}
      <div className="loc-content-grid">
        {/* Left Column: Interactive Map */}
        <div className="loc-map-card">
          {/* Map Toolbar / Address Search */}
          <div className="loc-map-toolbar">
            <form className="loc-search-box" onSubmit={handleSearchAddress}>
              <Search size={18} className="loc-search-icon" />
              <input
                type="text"
                placeholder={t('Search address (e.g. Bole Road, Addis Ababa)...')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <button type="submit" disabled={searching} className="loc-btn-search">
                {searching ? <RefreshCw className="loc-spin" size={14} /> : t('Search')}
              </button>
            </form>

            <button
              type="button"
              className="loc-btn-gps"
              onClick={handleDetectGps}
              disabled={detectingGps}
              title={t('Detect current device GPS coordinates')}
            >
              <Navigation size={16} className={detectingGps ? 'loc-spin' : ''} />
              <span>{detectingGps ? t('Detecting...') : t('Use Current GPS')}</span>
            </button>
          </div>

          {/* Interactive Leaflet Map */}
          <div ref={locMapWrapperRef} className="loc-map-wrapper" data-map-type={mapType}>
            <MapContainer
              center={mapCenter}
              zoom={16}
              zoomControl={false}
              scrollWheelZoom={true}
              className="loc-leaflet-container"
            >
              <SatelliteTileLayer mapType={mapType} />
              <SatelliteMapControls
                mapType={mapType}
                onMapTypeChange={handleMapTypeChange}
                containerRef={locMapWrapperRef}
                defaultCenter={mapCenter}
                defaultZoom={16}
                onLocationDetected={(lat, lng, acc) => {
                  handleLocationSelect(lat, lng);
                  showToast(
                    `${t('Garage coordinates detected via GPS (accuracy')}: ±${acc}m). ${t('Click Save Settings to persist.')}`,
                    'success'
                  );
                }}
                t={t}
              />
              <MapViewController center={mapCenter} zoom={16} />
              <MapClickHandler onLocationSelect={handleLocationSelect} />

              {/* Garage Marker Pin (Draggable) */}
              <Marker
                position={markerPosition}
                icon={garagePinIcon}
                draggable={isAdmin}
                eventHandlers={{
                  dragend: (e) => {
                    const marker = e.target;
                    const pos = marker.getLatLng();
                    handleLocationSelect(pos.lat, pos.lng);
                  }
                }}
              />

              {/* Geofence Radius Circle */}
              {settings.geofenceEnabled && (
                <Circle
                  center={markerPosition}
                  radius={settings.geofenceRadius || 100}
                  pathOptions={{
                    color: '#6366f1',
                    fillColor: '#818cf8',
                    fillOpacity: 0.22,
                    weight: 2,
                    dashArray: '4, 4'
                  }}
                />
              )}
            </MapContainer>

            <div className="loc-map-hint">
              <MapPin size={14} />
              <span>{t('Click anywhere on the map or drag the pin to set the exact garage center.')}</span>
            </div>
          </div>

          {/* Live Coordinates Pill */}
          <div className="loc-coords-bar">
            <div className="loc-coord-item">
              <span className="loc-coord-label">{t('Latitude')}</span>
              <span className="loc-coord-val">{settings.latitude?.toFixed(6) || '—'}</span>
            </div>
            <div className="loc-coord-item">
              <span className="loc-coord-label">{t('Longitude')}</span>
              <span className="loc-coord-val">{settings.longitude?.toFixed(6) || '—'}</span>
            </div>
            <div className="loc-coord-item">
              <span className="loc-coord-label">{t('Geofence Radius')}</span>
              <span className="loc-coord-val">{settings.geofenceRadius} {t('meters')}</span>
            </div>
          </div>
        </div>

        {/* Right Column: Settings Form & Rules */}
        <div className="loc-sidebar-settings">
          {/* Section: Garage Coordinates & Address */}
          <div className="loc-card">
            <h3><MapPin size={18} /> {t('Official Garage Coordinates')}</h3>
            <p className="loc-card-desc">{t('Fine-tune coordinates or enter descriptive address.')}</p>

            <div className="loc-form-group">
              <label>{t('Garage Physical Address')}</label>
              <textarea
                rows={2}
                value={settings.address}
                onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                placeholder={t('e.g. 123 Industrial Park, Bole Sub-City, Addis Ababa')}
                disabled={!isAdmin}
              />
            </div>

            <div className="loc-form-row">
              <div className="loc-form-group">
                <label>{t('Latitude (DD)')}</label>
                <input
                  type="number"
                  step="any"
                  value={settings.latitude ?? ''}
                  onChange={(e) => handleLocationSelect(parseFloat(e.target.value) || 0, settings.longitude)}
                  disabled={!isAdmin}
                />
              </div>
              <div className="loc-form-group">
                <label>{t('Longitude (DD)')}</label>
                <input
                  type="number"
                  step="any"
                  value={settings.longitude ?? ''}
                  onChange={(e) => handleLocationSelect(settings.latitude, parseFloat(e.target.value) || 0)}
                  disabled={!isAdmin}
                />
              </div>
            </div>
          </div>

          {/* Section: Geofence Radius */}
          <div className="loc-card">
            <div className="loc-card-header-flex">
              <div>
                <h3><Sliders size={18} /> {t('Geofence Radius')}</h3>
                <p className="loc-card-desc">{t('Maximum distance allowed from garage pin during clock-in.')}</p>
              </div>
              <label className="loc-switch">
                <input
                  type="checkbox"
                  checked={settings.geofenceEnabled}
                  onChange={(e) => setSettings({ ...settings, geofenceEnabled: e.target.checked })}
                  disabled={!isAdmin}
                />
                <span className="loc-slider round"></span>
              </label>
            </div>

            <div className="loc-radius-controls">
              <input
                type="range"
                min="20"
                max="1000"
                step="10"
                value={settings.geofenceRadius}
                onChange={(e) => setSettings({ ...settings, geofenceRadius: parseInt(e.target.value) || 100 })}
                disabled={!isAdmin || !settings.geofenceEnabled}
                className="loc-range-slider"
              />
              <div className="loc-radius-input-box">
                <input
                  type="number"
                  min="20"
                  max="5000"
                  value={settings.geofenceRadius}
                  onChange={(e) => setSettings({ ...settings, geofenceRadius: Math.max(10, parseInt(e.target.value) || 100) })}
                  disabled={!isAdmin || !settings.geofenceEnabled}
                />
                <span>{t('meters')}</span>
              </div>
            </div>

            <div className="loc-preset-pills">
              {[50, 100, 150, 250, 500].map(r => (
                <button
                  key={r}
                  type="button"
                  className={`loc-preset-pill ${settings.geofenceRadius === r ? 'active' : ''}`}
                  onClick={() => setSettings({ ...settings, geofenceRadius: r })}
                  disabled={!isAdmin || !settings.geofenceEnabled}
                >
                  {r}m
                </button>
              ))}
            </div>
          </div>

          {/* Section: Working Hours & Grace Period */}
          <div className="loc-card">
            <h3><Clock size={18} /> {t('Working Hours & Shift Rules')}</h3>
            <p className="loc-card-desc">{t('Shifts, grace periods, and late arrival calculations.')}</p>

            <div className="loc-form-row">
              <div className="loc-form-group">
                <label>{t('Work Start Time')}</label>
                <input
                  type="time"
                  value={settings.workStartTime}
                  onChange={(e) => setSettings({ ...settings, workStartTime: e.target.value })}
                  disabled={!isAdmin}
                />
              </div>
              <div className="loc-form-group">
                <label>{t('Work End Time')}</label>
                <input
                  type="time"
                  value={settings.workEndTime}
                  onChange={(e) => setSettings({ ...settings, workEndTime: e.target.value })}
                  disabled={!isAdmin}
                />
              </div>
            </div>

            <div className="loc-form-group">
              <label>{t('Grace Period (minutes)')}</label>
              <div className="loc-input-addon">
                <input
                  type="number"
                  min="0"
                  max="60"
                  value={settings.gracePeriodMinutes}
                  onChange={(e) => setSettings({ ...settings, gracePeriodMinutes: parseInt(e.target.value) || 0 })}
                  disabled={!isAdmin}
                />
                <span>{t('mins allowed after shift start')}</span>
              </div>
            </div>
          </div>

          {/* Section: Biometric & Security Toggles */}
          <div className="loc-card">
            <h3><ShieldCheck size={18} /> {t('Biometric & GPS Enforcement')}</h3>
            <p className="loc-card-desc">{t('Security checks enforced during attendance verification.')}</p>

            <div className="loc-toggle-list">
              <label className="loc-toggle-item">
                <div className="loc-toggle-text">
                  <strong>{t('Face Recognition Verification')}</strong>
                  <span>{t('Verify live face matches employee 128-d biometric descriptor')}</span>
                </div>
                <input
                  type="checkbox"
                  checked={settings.requireFaceVerification}
                  onChange={(e) => setSettings({ ...settings, requireFaceVerification: e.target.checked })}
                  disabled={!isAdmin}
                />
              </label>

              <label className="loc-toggle-item">
                <div className="loc-toggle-text">
                  <strong>{t('Liveness Detection (Anti-Spoofing)')}</strong>
                  <span>{t('Require natural action (blinking, smiling, turning) to reject photos/screens')}</span>
                </div>
                <input
                  type="checkbox"
                  checked={settings.requireLiveness}
                  onChange={(e) => setSettings({ ...settings, requireLiveness: e.target.checked })}
                  disabled={!isAdmin}
                />
              </label>

              <label className="loc-toggle-item">
                <div className="loc-toggle-text">
                  <strong>{t('Enforce GPS Location')}</strong>
                  <span>{t('Reject or flag attendance recorded outside permitted geofence')}</span>
                </div>
                <input
                  type="checkbox"
                  checked={settings.requireGps}
                  onChange={(e) => setSettings({ ...settings, requireGps: e.target.checked })}
                  disabled={!isAdmin}
                />
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
