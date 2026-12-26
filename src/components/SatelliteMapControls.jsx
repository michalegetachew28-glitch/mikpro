import React, { useState, useEffect, useCallback, useRef } from 'react';
import { TileLayer, Marker, Circle, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import {
  Map as MapIcon,
  Satellite,
  Plus,
  Minus,
  Maximize2,
  Minimize2,
  Compass,
  LocateFixed,
} from 'lucide-react';
import './SatelliteMapControls.css';

const currentUserPinIcon = new L.DivIcon({
  className: 'sat-user-pulse-wrapper',
  html: '<div class="sat-user-pulse-dot"></div><div class="sat-user-pulse-ring"></div>',
  iconSize: [24, 24],
  iconAnchor: [12, 12],
});

/**
 * Renders either the Street (OpenStreetMap) or Satellite (Google Hybrid / Mapbox Satellite Streets)
 * tile layer inside a react-leaflet MapContainer.
 */
export function SatelliteTileLayer({ mapType = 'street' }) {
  const mapboxToken = import.meta.env.VITE_MAPBOX_TOKEN;

  if (mapType === 'satellite') {
    if (mapboxToken) {
      return (
        <TileLayer
          key="mapbox-satellite"
          attribution='&copy; Mapbox &copy; OpenStreetMap'
          url={`https://api.mapbox.com/styles/v1/mapbox/satellite-streets-v12/tiles/256/{z}/{x}/{y}@2x?access_token=${mapboxToken}`}
          maxZoom={20}
        />
      );
    }

    // Google Maps Hybrid Satellite (lyrs=y): realistic satellite imagery + roads, streets & labels
    return (
      <TileLayer
        key="google-satellite-hybrid"
        attribution='&copy; Google Satellite'
        url="https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}"
        subdomains={['0', '1', '2', '3']}
        maxZoom={21}
      />
    );
  }

  return (
    <TileLayer
      key="osm-street"
      attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      maxZoom={19}
    />
  );
}

/**
 * Floating Street / Satellite layer switcher + Zoom, Fullscreen, Compass, and Current Location controls.
 * Must be rendered as a child of react-leaflet <MapContainer>.
 */
export function SatelliteMapControls({
  mapType,
  onMapTypeChange,
  containerRef,
  defaultCenter = [9.03, 38.74],
  defaultZoom = 14,
  onLocationDetected,
  t = (k) => k,
}) {
  const map = useMap();
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [myLocation, setMyLocation] = useState(null);
  const switcherRef = useRef(null);
  const stackRef = useRef(null);

  useEffect(() => {
    if (switcherRef.current) {
      L.DomEvent.disableClickPropagation(switcherRef.current);
      L.DomEvent.disableScrollPropagation(switcherRef.current);
    }
    if (stackRef.current) {
      L.DomEvent.disableClickPropagation(stackRef.current);
      L.DomEvent.disableScrollPropagation(stackRef.current);
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      setTimeout(() => map.invalidateSize(), 150);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [map]);

  // Ensure Leaflet recalculates dimensions when switching layers
  useEffect(() => {
    const timer = setTimeout(() => map.invalidateSize(), 80);
    return () => clearTimeout(timer);
  }, [mapType, map]);

  const handleZoomIn = useCallback((e) => {
    e?.stopPropagation?.();
    map.zoomIn();
  }, [map]);

  const handleZoomOut = useCallback((e) => {
    e?.stopPropagation?.();
    map.zoomOut();
  }, [map]);

  const handleResetCompass = useCallback((e) => {
    e?.stopPropagation?.();
    if (defaultCenter && defaultCenter.length === 2) {
      map.flyTo(defaultCenter, defaultZoom, { duration: 0.7 });
    }
  }, [map, defaultCenter, defaultZoom]);

  const handleToggleFullscreen = useCallback(async (e) => {
    e?.stopPropagation?.();
    const target = containerRef?.current || map.getContainer();
    if (!target) return;
    try {
      if (!document.fullscreenElement) {
        await target.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      setIsFullscreen((prev) => !prev);
    }
  }, [containerRef, map]);

  const handleLocateMe = useCallback((e) => {
    e?.stopPropagation?.();
    if (!('geolocation' in navigator)) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = [pos.coords.latitude, pos.coords.longitude];
        const acc = Math.round(pos.coords.accuracy || 0);
        setMyLocation({
          coords,
          accuracy: acc,
        });
        map.flyTo(coords, Math.max(map.getZoom(), 17), { duration: 0.9 });
        if (typeof onLocationDetected === 'function') {
          onLocationDetected(coords[0], coords[1], acc);
        }
        setLocating(false);
      },
      () => {
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }, [map, onLocationDetected]);

  return (
    <>
      {/* Layer Toggle: Street Map vs Satellite View */}
      <div ref={switcherRef} className="sat-layer-switcher" role="group" aria-label={t('Map Layer')}>
        <button
          type="button"
          className={`sat-layer-btn ${mapType === 'street' ? 'active' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            onMapTypeChange('street');
          }}
          title={t('Street Map')}
        >
          <MapIcon size={15} />
          <span>{t('Street Map')}</span>
        </button>
        <button
          type="button"
          className={`sat-layer-btn ${mapType === 'satellite' ? 'active' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            onMapTypeChange('satellite');
          }}
          title={t('Satellite View')}
        >
          <Satellite size={15} />
          <span>{t('Satellite View')}</span>
        </button>
      </div>

      {/* Map Controls Stack: Zoom In/Out, Compass, Current Location, Fullscreen */}
      <div ref={stackRef} className="sat-controls-stack">
        <button
          type="button"
          className="sat-ctrl-btn"
          onClick={handleZoomIn}
          title={t('Zoom In')}
          aria-label={t('Zoom In')}
        >
          <Plus size={17} />
        </button>
        <button
          type="button"
          className="sat-ctrl-btn"
          onClick={handleZoomOut}
          title={t('Zoom Out')}
          aria-label={t('Zoom Out')}
        >
          <Minus size={17} />
        </button>
        <div className="sat-ctrl-divider" />
        <button
          type="button"
          className="sat-ctrl-btn"
          onClick={handleResetCompass}
          title={t('Compass / Center Map')}
          aria-label={t('Compass / Center Map')}
        >
          <Compass size={17} />
        </button>
        <button
          type="button"
          className={`sat-ctrl-btn ${locating ? 'is-locating' : ''}`}
          onClick={handleLocateMe}
          title={t('My Current Location')}
          aria-label={t('My Current Location')}
        >
          <LocateFixed size={17} />
        </button>
        <button
          type="button"
          className="sat-ctrl-btn"
          onClick={handleToggleFullscreen}
          title={isFullscreen ? t('Exit Fullscreen') : t('Fullscreen')}
          aria-label={isFullscreen ? t('Exit Fullscreen') : t('Fullscreen')}
        >
          {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
        </button>
      </div>

      {/* Current User GPS Marker + Accuracy Circle */}
      {myLocation && (
        <>
          <Circle
            center={myLocation.coords}
            radius={Math.max(myLocation.accuracy, 15)}
            pathOptions={{
              color: '#3b82f6',
              fillColor: '#60a5fa',
              fillOpacity: 0.16,
              weight: 1.5,
            }}
          />
          <Marker position={myLocation.coords} icon={currentUserPinIcon}>
            <Popup>
              <div className="sat-my-loc-popup">
                <strong>{t('Your Current Location')}</strong>
                <div>
                  {myLocation.coords[0].toFixed(6)}, {myLocation.coords[1].toFixed(6)}
                </div>
                {myLocation.accuracy > 0 && (
                  <small>{t('GPS Accuracy')}: ±{myLocation.accuracy}m</small>
                )}
              </div>
            </Popup>
          </Marker>
        </>
      )}
    </>
  );
}
