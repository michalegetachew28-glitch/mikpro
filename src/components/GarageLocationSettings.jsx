import React, { useState, useEffect, useRef, useMemo } from 'react';
import { api } from '../services/api';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import {
  MapContainer, TileLayer, Marker, Circle, useMap, useMapEvents
} from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import {
  MapPin, Navigation, Search, Save, ShieldCheck, CheckCircle2,
  AlertTriangle, RefreshCw, Layers, Clock, Camera, Compass, Sliders
} from 'lucide-react';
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

export default function GarageLocationSettings() {
  const { showToast, t } = useAppContext();
  const { currentUser } = useAuth();
  const isAdmin = ['admin', 'coder', 'superadmin'].includes(currentUser?.role);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [detectingGps, setDetectingGps] = useState(false);

  // Settings State
  const [settings, setSettings] = useState({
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
  });

  const [mapCenter, setMapCenter] = useState([9.0227, 38.7469]);

  // Load existing garage location and attendance settings
  useEffect(() => {
    loadSettings();
  }, []);

  const loadSettings = async () => {
    try {
      setLoading(true);
      const data = await api.getAttendanceSettings();
      if (data) {
        const lat = data.latitude ? parseFloat(data.latitude) : 9.0227;
        const lng = data.longitude ? parseFloat(data.longitude) : 38.7469;
        setSettings({
          latitude: lat,
          longitude: lng,
          address: data.address || data.garageAddress || '',
          geofenceRadius: data.geofenceRadius || 100,
          geofenceEnabled: data.geofenceEnabled !== false,
          workStartTime: data.workStartTime || '08:00',
          workEndTime: data.workEndTime || '17:00',
          gracePeriodMinutes: data.gracePeriodMinutes ?? 15,
          requireFaceVerification: data.requireFaceVerification !== false,
          requireLiveness: data.requireLiveness !== false,
          requireGps: data.requireGps !== false,
          allowSelfRegistration: Boolean(data.allowSelfRegistration),
          garageName: data.garageName || ''
        });
        setMapCenter([lat, lng]);
      }
    } catch (err) {
      showToast('Error loading garage location settings: ' + err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  // Move location pin
  const handleLocationSelect = (lat, lng) => {
    setSettings(prev => ({
      ...prev,
      latitude: parseFloat(lat.toFixed(6)),
      longitude: parseFloat(lng.toFixed(6))
    }));
    setMapCenter([lat, lng]);
  };

  // Detect current GPS position
  const handleDetectGps = () => {
    if (!navigator.geolocation) {
      showToast('Geolocation is not supported by your browser', 'error');
      return;
    }
    setDetectingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        handleLocationSelect(latitude, longitude);
        showToast(`Garage coordinates detected via GPS (accuracy: ±${Math.round(accuracy)}m)`, 'success');
        setDetectingGps(false);
      },
      (err) => {
        showToast('GPS Detection failed: ' + err.message, 'error');
        setDetectingGps(false);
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
        showToast('Address located on map!', 'success');
      } else {
        showToast('No matching address found. Try adjusting query or click map directly.', 'info');
      }
    } catch (err) {
      showToast('Address search error: ' + err.message, 'error');
    } finally {
      setSearching(false);
    }
  };

  // Save Settings
  const handleSave = async (e) => {
    e.preventDefault();
    if (!isAdmin) {
      showToast('Only authorized administrators can modify garage attendance settings', 'error');
      return;
    }
    setSaving(true);
    try {
      await api.updateAttendanceSettings({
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
      showToast('Official garage location & attendance rules updated successfully!', 'success');
    } catch (err) {
      showToast('Failed to save settings: ' + err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="loc-loading-card">
        <RefreshCw className="loc-spin" size={32} />
        <p>Loading garage location & geofence configuration...</p>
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
            <span>Attendance Settings</span>
          </div>
          <h1>Garage Location & Geofencing</h1>
          <p className="loc-subtitle">
            Configure the official physical coordinates and allowed attendance radius for MECHPRO biometric & GPS clock-ins.
          </p>
        </div>
        <button
          className="loc-btn-primary"
          onClick={handleSave}
          disabled={saving || !isAdmin}
        >
          {saving ? <RefreshCw className="loc-spin" size={18} /> : <Save size={18} />}
          <span>{saving ? 'Saving Changes...' : 'Save Garage Location'}</span>
        </button>
      </div>

      {!isAdmin && (
        <div className="loc-alert-warning">
          <AlertTriangle size={20} />
          <span>You are viewing this configuration in Read-Only mode. Only Administrators can update official garage coordinates.</span>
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
                placeholder="Search address (e.g. Bole Road, Addis Ababa)..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <button type="submit" disabled={searching} className="loc-btn-search">
                {searching ? <RefreshCw className="loc-spin" size={14} /> : 'Search'}
              </button>
            </form>

            <button
              type="button"
              className="loc-btn-gps"
              onClick={handleDetectGps}
              disabled={detectingGps}
              title="Detect current device GPS coordinates"
            >
              <Navigation size={16} className={detectingGps ? 'loc-spin' : ''} />
              <span>{detectingGps ? 'Detecting...' : 'Use Current GPS'}</span>
            </button>
          </div>

          {/* Interactive Leaflet Map */}
          <div className="loc-map-wrapper">
            <MapContainer
              center={mapCenter}
              zoom={16}
              scrollWheelZoom={true}
              className="loc-leaflet-container"
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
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
              <span>Click anywhere on the map or drag the pin to set the exact garage center.</span>
            </div>
          </div>

          {/* Live Coordinates Pill */}
          <div className="loc-coords-bar">
            <div className="loc-coord-item">
              <span className="loc-coord-label">Latitude</span>
              <span className="loc-coord-val">{settings.latitude?.toFixed(6) || '—'}</span>
            </div>
            <div className="loc-coord-item">
              <span className="loc-coord-label">Longitude</span>
              <span className="loc-coord-val">{settings.longitude?.toFixed(6) || '—'}</span>
            </div>
            <div className="loc-coord-item">
              <span className="loc-coord-label">Geofence Radius</span>
              <span className="loc-coord-val">{settings.geofenceRadius} meters</span>
            </div>
          </div>
        </div>

        {/* Right Column: Settings Form & Rules */}
        <div className="loc-sidebar-settings">
          {/* Section: Garage Coordinates & Address */}
          <div className="loc-card">
            <h3><MapPin size={18} /> Official Garage Coordinates</h3>
            <p className="loc-card-desc">Fine-tune coordinates or enter descriptive address.</p>

            <div className="loc-form-group">
              <label>Garage Physical Address</label>
              <textarea
                rows={2}
                value={settings.address}
                onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                placeholder="e.g. 123 Industrial Park, Bole Sub-City, Addis Ababa"
                disabled={!isAdmin}
              />
            </div>

            <div className="loc-form-row">
              <div className="loc-form-group">
                <label>Latitude (DD)</label>
                <input
                  type="number"
                  step="any"
                  value={settings.latitude ?? ''}
                  onChange={(e) => handleLocationSelect(parseFloat(e.target.value) || 0, settings.longitude)}
                  disabled={!isAdmin}
                />
              </div>
              <div className="loc-form-group">
                <label>Longitude (DD)</label>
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
                <h3><Sliders size={18} /> Geofence Radius</h3>
                <p className="loc-card-desc">Maximum distance allowed from garage pin during clock-in.</p>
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
                <span>meters</span>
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
            <h3><Clock size={18} /> Working Hours & Shift Rules</h3>
            <p className="loc-card-desc">Shifts, grace periods, and late arrival calculations.</p>

            <div className="loc-form-row">
              <div className="loc-form-group">
                <label>Work Start Time</label>
                <input
                  type="time"
                  value={settings.workStartTime}
                  onChange={(e) => setSettings({ ...settings, workStartTime: e.target.value })}
                  disabled={!isAdmin}
                />
              </div>
              <div className="loc-form-group">
                <label>Work End Time</label>
                <input
                  type="time"
                  value={settings.workEndTime}
                  onChange={(e) => setSettings({ ...settings, workEndTime: e.target.value })}
                  disabled={!isAdmin}
                />
              </div>
            </div>

            <div className="loc-form-group">
              <label>Grace Period (minutes)</label>
              <div className="loc-input-addon">
                <input
                  type="number"
                  min="0"
                  max="60"
                  value={settings.gracePeriodMinutes}
                  onChange={(e) => setSettings({ ...settings, gracePeriodMinutes: parseInt(e.target.value) || 0 })}
                  disabled={!isAdmin}
                />
                <span>mins allowed after shift start</span>
              </div>
            </div>
          </div>

          {/* Section: Biometric & Security Toggles */}
          <div className="loc-card">
            <h3><ShieldCheck size={18} /> Biometric & GPS Enforcement</h3>
            <p className="loc-card-desc">Security checks enforced during attendance verification.</p>

            <div className="loc-toggle-list">
              <label className="loc-toggle-item">
                <div className="loc-toggle-text">
                  <strong>Face Recognition Verification</strong>
                  <span>Verify live face matches employee 128-d biometric descriptor</span>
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
                  <strong>Liveness Detection (Anti-Spoofing)</strong>
                  <span>Require natural action (blinking, smiling, turning) to reject photos/screens</span>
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
                  <strong>Enforce GPS Location</strong>
                  <span>Reject or flag attendance recorded outside permitted geofence</span>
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
