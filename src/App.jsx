import React, { Suspense, useEffect, useState } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { api } from './services/api';
import NetworkStatusBar from './components/NetworkStatusBar';

// Core components - No lazy loading for these to ensure immediate availability
import Login from './components/Login';
import Layout from './components/Layout';
import LandingPage from './components/LandingPage';
import AboutPage from './components/AboutPage';

// Page components - Regular imports for maximum stability during debugging
import Dashboard from './components/Dashboard';
import Customers from './components/Customers';
import Vehicles from './components/Vehicles';
import Repairs from './components/Repairs';
import Inventory from './components/Inventory';
import Billing from './components/Billing';
import Staff from './components/Staff';
import Appointments from './components/Appointments';
import Settings from './components/Settings';
import MapTracker from './components/MapTracker';
import Backup from './components/Backup';
import SuperAdminPortal from './components/SuperAdminPortal';
import ActivityLogs from './components/ActivityLogs';
import MaterialRequests from './components/MaterialRequests';
import Bonus from './components/Bonus';
import Attendance from './components/Attendance';
import AttendanceLayout from './components/AttendanceLayout';
import AttendanceHistory from './components/AttendanceHistory';
import AttendanceReports from './components/AttendanceReports';
import AttendanceEmployeeSummary from './components/AttendanceEmployeeSummary';
import GarageLocationSettings from './components/GarageLocationSettings';
import Salary from './components/Salary';
import Messaging from './components/Messaging';
import Profile from './components/Profile';
import ErrorBoundary from './components/ErrorBoundary';
import SubscriptionRequired from './components/SubscriptionRequired';
import SubscriptionPage from './components/SubscriptionPage';
import InternalMessaging from './components/InternalMessaging';
import LoadingOverlay from './components/LoadingOverlay';
import CustomerRepairs from './components/CustomerRepairs';
import CustomerVehicles from './components/CustomerVehicles';
import Revenue from './components/Revenue';
import GarageSelection from './components/GarageSelection';

// Role-based guard
const ProtectedRoute = ({ children, allowedRoles }) => {
  const { currentUser } = useAuth();
  if (!currentUser) return <Navigate to="/login" replace />;
  const role = currentUser?.role?.toLowerCase() || '';

  // Coder (platform owner) lives exclusively in their portal — no app Layout
  if (!allowedRoles && role === 'coder') {
    return <Navigate to="/coder-portal" replace />;
  }
  if (allowedRoles && !allowedRoles.some(r => r.toLowerCase() === role)) {
    return <Navigate to="/dashboard" replace />;
  }
  return children;
};

function App() {
  const { currentUser, globalLoading, initializing, needsGarageSelection, logout } = useAuth();
  const { pathname } = useLocation();
  const [maintenanceState, setMaintenanceState] = useState(null);

  const isPlatformOwner = ['coder', 'superadmin'].includes(String(currentUser?.role || '').toLowerCase());
  const isPublicPath = pathname === '/' || pathname === '/about' || pathname === '/login';

  useEffect(() => {
    let active = true;
    const checkMaintenance = async () => {
      try {
        const settings = await api.getSettings();
        if (!active) return;
        if (settings?.maintenanceMode) {
          setMaintenanceState({
            maintenanceMode: true,
            maintenanceMessage: settings.maintenanceMessage || 'MechPro is currently undergoing scheduled maintenance. Please check back shortly.',
            maintenanceEta: settings.maintenanceEta || '',
          });
        } else {
          setMaintenanceState(null);
        }
      } catch {
        // Ignore transient network errors on initial check
      }
    };
    checkMaintenance();

    const onMaint = (e) => {
      if (e?.detail?.maintenanceMode) {
        setMaintenanceState({
          maintenanceMode: true,
          maintenanceMessage: e.detail.maintenanceMessage || 'MechPro is currently undergoing scheduled maintenance.',
          maintenanceEta: e.detail.maintenanceEta || '',
        });
      }
    };
    window.addEventListener('mechpro:maintenance', onMaint);
    return () => {
      active = false;
      window.removeEventListener('mechpro:maintenance', onMaint);
    };
  }, [pathname, currentUser?.id]);

  // Keep public pages (/ and /about) indexable while preventing login/private routes from being indexed
  useEffect(() => {
    const isHome = pathname === '/';
    const isAbout = pathname === '/about';
    const isPublicIndexable = isHome || isAbout;

    const metaByRoute = isHome
      ? {
          title: 'MechPro — Ethiopian Garage Management Software Platform | MechPro Ethiopia',
          description:
            'MechPro (mech.pro.et) is an Ethiopian garage management software platform for auto repair shops. Manage vehicle repairs, spare parts inventory, staff attendance, billing, and live roadside tracking.',
          canonical: 'https://mech.pro.et/',
        }
      : isAbout
        ? {
            title: 'About MechPro — Ethiopian Garage Management Software Platform',
            description:
              'Learn about MechPro (mech.pro.et), an Ethiopian garage management software platform built for auto repair shops, mechanics, inventory managers, and vehicle owners in Ethiopia.',
            canonical: 'https://mech.pro.et/about',
          }
        : pathname === '/login'
          ? {
              title: 'Sign In — MechPro',
              description: 'Sign in to MechPro, the Ethiopian garage management software platform.',
              canonical: 'https://mech.pro.et/login',
            }
          : {
              title: 'MechPro — Garage Management Software',
              description: 'MechPro Ethiopian garage management software platform.',
              canonical: `https://mech.pro.et${pathname}`,
            };

    document.title = metaByRoute.title;

    const setMeta = (selector, attr, value) => {
      const el = document.querySelector(selector);
      if (el) el.setAttribute(attr, value);
    };

    setMeta('meta[name="robots"]', 'content', isPublicIndexable ? 'index, follow' : 'noindex, nofollow');
    setMeta('meta[name="description"]', 'content', metaByRoute.description);
    setMeta('link[rel="canonical"]', 'href', metaByRoute.canonical);
    setMeta('meta[property="og:title"]', 'content', metaByRoute.title);
    setMeta('meta[property="og:description"]', 'content', metaByRoute.description);
    setMeta('meta[property="og:url"]', 'content', metaByRoute.canonical);
    setMeta('meta[name="twitter:title"]', 'content', metaByRoute.title);
    setMeta('meta[name="twitter:description"]', 'content', metaByRoute.description);
  }, [pathname]);

  // ── Safety net: if initializing is still true after 10s, force it false.
  // This protects against any edge-case where the AuthContext cleanup doesn't fire.
  const [forceReady, setForceReady] = useState(false);
  useEffect(() => {
    if (!initializing) return;
    const t = setTimeout(() => setForceReady(true), 10000);
    // Block normal garage app access when Maintenance Mode is enabled (Platform Owner retains full access)
  if (maintenanceState?.maintenanceMode && !isPlatformOwner && !isPublicPath) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        background: '#0b1120',
        color: '#f8fafc',
      }}>
        <div style={{
          maxWidth: 520,
          width: '100%',
          background: '#111827',
          border: '1px solid rgba(245, 158, 11, 0.35)',
          borderRadius: 18,
          padding: 32,
          textAlign: 'center',
          boxShadow: '0 20px 60px rgba(0, 0, 0, 0.45)',
        }}>
          <div style={{
            width: 56,
            height: 56,
            borderRadius: 14,
            margin: '0 auto 16px',
            background: 'rgba(245, 158, 11, 0.15)',
            color: '#f59e0b',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 26,
            fontWeight: 800,
          }}>
            🛠️
          </div>
          <h1 style={{ margin: '0 0 10px', fontSize: '1.45rem' }}>Scheduled Maintenance</h1>
          <p style={{ margin: '0 0 16px', color: '#cbd5e1', lineHeight: 1.6 }}>
            {maintenanceState.maintenanceMessage}
          </p>
          {maintenanceState.maintenanceEta && (
            <div style={{
              display: 'inline-block',
              padding: '6px 14px',
              borderRadius: 999,
              background: 'rgba(59, 130, 246, 0.14)',
              color: '#60a5fa',
              fontSize: '0.85rem',
              fontWeight: 600,
              marginBottom: 20,
            }}>
              Estimated Restoration: {maintenanceState.maintenanceEta}
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: '10px 18px',
                borderRadius: 10,
                border: 'none',
                background: '#4361ee',
                color: '#fff',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Check Status
            </button>
            {currentUser && (
              <button
                type="button"
                onClick={logout}
                style={{
                  padding: '10px 18px',
                  borderRadius: 10,
                  border: '1px solid rgba(255,255,255,0.2)',
                  background: 'transparent',
                  color: '#e2e8f0',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Sign Out
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return () => clearTimeout(t);
  }, [initializing]);

  // Block protected/auth routes until the session check (JWT validation) is complete,
  // while allowing public pages (/ and /about) to render immediately for visitors & crawlers.
  if (initializing && !forceReady && pathname !== '/' && pathname !== '/about') {
    // Block normal garage app access when Maintenance Mode is enabled (Platform Owner retains full access)
  if (maintenanceState?.maintenanceMode && !isPlatformOwner && !isPublicPath) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        background: '#0b1120',
        color: '#f8fafc',
      }}>
        <div style={{
          maxWidth: 520,
          width: '100%',
          background: '#111827',
          border: '1px solid rgba(245, 158, 11, 0.35)',
          borderRadius: 18,
          padding: 32,
          textAlign: 'center',
          boxShadow: '0 20px 60px rgba(0, 0, 0, 0.45)',
        }}>
          <div style={{
            width: 56,
            height: 56,
            borderRadius: 14,
            margin: '0 auto 16px',
            background: 'rgba(245, 158, 11, 0.15)',
            color: '#f59e0b',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 26,
            fontWeight: 800,
          }}>
            🛠️
          </div>
          <h1 style={{ margin: '0 0 10px', fontSize: '1.45rem' }}>Scheduled Maintenance</h1>
          <p style={{ margin: '0 0 16px', color: '#cbd5e1', lineHeight: 1.6 }}>
            {maintenanceState.maintenanceMessage}
          </p>
          {maintenanceState.maintenanceEta && (
            <div style={{
              display: 'inline-block',
              padding: '6px 14px',
              borderRadius: 999,
              background: 'rgba(59, 130, 246, 0.14)',
              color: '#60a5fa',
              fontSize: '0.85rem',
              fontWeight: 600,
              marginBottom: 20,
            }}>
              Estimated Restoration: {maintenanceState.maintenanceEta}
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: '10px 18px',
                borderRadius: 10,
                border: 'none',
                background: '#4361ee',
                color: '#fff',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Check Status
            </button>
            {currentUser && (
              <button
                type="button"
                onClick={logout}
                style={{
                  padding: '10px 18px',
                  borderRadius: 10,
                  border: '1px solid rgba(255,255,255,0.2)',
                  background: 'transparent',
                  color: '#e2e8f0',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Sign Out
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
      <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 16, background: 'var(--bg-main, #f4f7fe)' }}>
        <div className="loader-spinner" style={{ width: 48, height: 48 }} />
        <p style={{ color: 'var(--text-secondary, #6b7280)', fontSize: '0.9rem', margin: 0 }}>Loading your session...</p>
      </div>
    );
  }

  // Block normal garage app access when Maintenance Mode is enabled (Platform Owner retains full access)
  if (maintenanceState?.maintenanceMode && !isPlatformOwner && !isPublicPath) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        background: '#0b1120',
        color: '#f8fafc',
      }}>
        <div style={{
          maxWidth: 520,
          width: '100%',
          background: '#111827',
          border: '1px solid rgba(245, 158, 11, 0.35)',
          borderRadius: 18,
          padding: 32,
          textAlign: 'center',
          boxShadow: '0 20px 60px rgba(0, 0, 0, 0.45)',
        }}>
          <div style={{
            width: 56,
            height: 56,
            borderRadius: 14,
            margin: '0 auto 16px',
            background: 'rgba(245, 158, 11, 0.15)',
            color: '#f59e0b',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 26,
            fontWeight: 800,
          }}>
            🛠️
          </div>
          <h1 style={{ margin: '0 0 10px', fontSize: '1.45rem' }}>Scheduled Maintenance</h1>
          <p style={{ margin: '0 0 16px', color: '#cbd5e1', lineHeight: 1.6 }}>
            {maintenanceState.maintenanceMessage}
          </p>
          {maintenanceState.maintenanceEta && (
            <div style={{
              display: 'inline-block',
              padding: '6px 14px',
              borderRadius: 999,
              background: 'rgba(59, 130, 246, 0.14)',
              color: '#60a5fa',
              fontSize: '0.85rem',
              fontWeight: 600,
              marginBottom: 20,
            }}>
              Estimated Restoration: {maintenanceState.maintenanceEta}
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: '10px 18px',
                borderRadius: 10,
                border: 'none',
                background: '#4361ee',
                color: '#fff',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Check Status
            </button>
            {currentUser && (
              <button
                type="button"
                onClick={logout}
                style={{
                  padding: '10px 18px',
                  borderRadius: 10,
                  border: '1px solid rgba(255,255,255,0.2)',
                  background: 'transparent',
                  color: '#e2e8f0',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Sign Out
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <Suspense fallback={
      <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f4f7fe' }}>
        <div className="loader-spinner"></div>
      </div>
    }>
      <NetworkStatusBar />
      <LoadingOverlay visible={globalLoading} message="Please wait" />
      <Routes>
        {/* Auth route */}
        <Route
          path="/login"
          element={currentUser
            ? <Navigate to={
                currentUser.role === 'coder'
                  ? '/coder-portal'
                  : (currentUser.role === 'customer' && (needsGarageSelection || !currentUser.garageId)
                      ? '/select-garage'
                      : '/dashboard')
              } replace />
            : <Login />}
        />

        {/* Customer Garage Selection Page */}
        <Route
          path="/select-garage"
          element={
            <ProtectedRoute>
              <GarageSelection />
            </ProtectedRoute>
          }
        />

        {/* Public Landing & About Pages */}
        <Route path="/" element={<LandingPage />} />
        <Route path="/about" element={<AboutPage />} />

        {/* Protected app routes */}
        <Route
          element={
            <ProtectedRoute>
              {currentUser?.role === 'customer' && (needsGarageSelection || !currentUser?.garageId)
                ? <Navigate to="/select-garage" replace />
                : <Layout />}
            </ProtectedRoute>
          }
        >
          {/* Shared by All Roles */}
          <Route path="dashboard"    element={<Dashboard />} />
          <Route path="subscription" element={<SubscriptionPage />} />
          <Route path="messages"     element={<Messaging />} />
          <Route path="messaging"    element={<Messaging />} />
          <Route path="profile"      element={<Profile />} />
          <Route path="profile/:userId" element={<Profile />} />
          <Route path="tracker"      element={<MapTracker />} />
          <Route path="settings"     element={<Settings />} />
          <Route path="support"      element={<ProtectedRoute allowedRoles={['admin']}><InternalMessaging /></ProtectedRoute>} />
          <Route path="bonus"        element={<ProtectedRoute allowedRoles={['mechanic', 'coder']}><Bonus /></ProtectedRoute>} />

          {/* Role-Specific Areas */}
          <Route path="appointments" element={<ProtectedRoute allowedRoles={['admin', 'receptionist', 'customer', 'manager', 'coder']}><Appointments /></ProtectedRoute>} />
          <Route path="billing"      element={<ProtectedRoute allowedRoles={['admin', 'cashier', 'customer', 'manager', 'inventoryManager', 'storekeeper', 'coder']}><Billing /></ProtectedRoute>} />
          <Route path="vehicles"     element={<ProtectedRoute allowedRoles={['admin', 'mechanic', 'receptionist', 'manager', 'coder']}><Vehicles /></ProtectedRoute>} />
          <Route path="repairs"      element={<ProtectedRoute allowedRoles={['admin', 'mechanic', 'receptionist', 'manager', 'coder', 'cashier']}><Repairs /></ProtectedRoute>} />
          <Route path="my-vehicles"  element={<ProtectedRoute allowedRoles={['customer']}><CustomerVehicles /></ProtectedRoute>} />
          <Route path="my-repairs"   element={<ProtectedRoute allowedRoles={['customer']}><CustomerRepairs /></ProtectedRoute>} />
          <Route path="attendance" element={<ProtectedRoute allowedRoles={['admin', 'manager', 'hr', 'coder', 'mechanic', 'cashier', 'receptionist']}><Attendance /></ProtectedRoute>} />
          <Route path="settings/garage-location" element={<ProtectedRoute allowedRoles={['admin', 'coder']}><GarageLocationSettings /></ProtectedRoute>} />
          <Route path="inventory"    element={<ProtectedRoute allowedRoles={['admin', 'storekeeper', 'mechanic', 'inventoryManager', 'manager', 'coder']}><Inventory /></ProtectedRoute>} />
          <Route path="material-requests" element={<ProtectedRoute allowedRoles={['admin', 'storekeeper', 'inventoryManager', 'manager', 'mechanic', 'coder']}><MaterialRequests /></ProtectedRoute>} />
          <Route path="customers"    element={<ProtectedRoute allowedRoles={['admin', 'receptionist', 'manager', 'cashier', 'coder']}><Customers /></ProtectedRoute>} />
          <Route path="salary"       element={<ProtectedRoute allowedRoles={['admin', 'mechanic', 'cashier', 'receptionist', 'storekeeper', 'manager', 'inventoryManager', 'coder']}><Salary /></ProtectedRoute>} />

          {/* Admin/Owner Only */}
          <Route path="revenue"      element={<ProtectedRoute allowedRoles={['admin', 'manager', 'coder', 'storekeeper', 'inventoryManager']}><Revenue /></ProtectedRoute>} />
          <Route path="staff"        element={<ProtectedRoute allowedRoles={['admin', 'coder']}><ErrorBoundary><Staff /></ErrorBoundary></ProtectedRoute>} />
          <Route path="activity"     element={<ProtectedRoute allowedRoles={['coder']}><ActivityLogs /></ProtectedRoute>} />
          <Route path="backup"       element={<ProtectedRoute allowedRoles={['admin', 'coder']}><Backup /></ProtectedRoute>} />
        </Route>

        {/* Subscription Gate — standalone, no app Layout/Sidebar */}
        <Route path="/subscription-required" element={<SubscriptionRequired />} />

        {/* Platform Owner Portal — standalone, no app Layout/Sidebar */}
        <Route
          path="/coder-portal"
          element={<ProtectedRoute allowedRoles={['coder']}><SuperAdminPortal /></ProtectedRoute>}
        />

        {/* Catch-all */}
        <Route path="*" element={<Navigate to={currentUser ? "/dashboard" : "/"} replace />} />
      </Routes>
    </Suspense>
  );
}

export default App;
