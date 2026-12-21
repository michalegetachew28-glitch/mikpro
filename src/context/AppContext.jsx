import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useAuth } from './AuthContext';
import { api } from '../services/api';
import { db, rtdb } from '../services/firebase';
import {
  collection, query, where, onSnapshot, addDoc,
  orderBy, updateDoc, doc
} from 'firebase/firestore';
import { ref, set, onValue, onDisconnect, off, update, serverTimestamp as rtdbServerTimestamp } from 'firebase/database';
import { translations } from '../data/translations';
import { formatEthiopianDate } from '../utils/ethiopianDate';

const AppContext = createContext();
const DIAG = '[AppContext]';

export const useAppContext = () => useContext(AppContext);

// ── IndexedDB Media Store ──────────────────────────────────────────────────
const DB_NAME = 'GarageMediaDB';
const DB_VERSION = 1;
const STORE_NAME = 'media';

const openDB = () => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = (e) => resolve(e.target.result);
    request.onerror = (e) => reject(e.target.error);
  });
};

const saveMedia = async (id, data) => {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(data, id);
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.error("IndexedDB Save Failed", err);
  }
};

const getMedia = async (id) => {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const request = tx.objectStore(STORE_NAME).get(id);
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    console.warn("IndexedDB Get Failed", id, err);
    return null;
  }
};

/** Keeps list collections as arrays of plain objects; logs and repairs corruption. */
function ensureEntityArray(data, label = 'collection') {
  if (!Array.isArray(data)) {
    console.error(`${DIAG} Invalid ${label}: expected array, got`, typeof data, data);
    return [];
  }
  const cleaned = [];
  for (let i = 0; i < data.length; i++) {
    const item = data[i];
    if (item != null && typeof item === 'object' && !Array.isArray(item)) {
      cleaned.push(item);
    } else if (item != null) {
      console.warn(`${DIAG} Dropped invalid entry in ${label} at index ${i}`);
    }
  }
  return cleaned;
}

export const AppProvider = ({ children }) => {
  const { currentUser, updateAccountInfo } = useAuth();

  const [customers, setCustomers] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [repairs, setRepairs] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [staff, setStaff] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [messages, setMessages] = useState([]);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const pendingAckTimersRef = useRef(new Map());
  const [groups, setGroups] = useState([]);
  const [activeTrackers, setActiveTrackers] = useState([]);
  const [invoices, _setInvoices] = useState([]);
  const [adminPaymentDetails, _setAdminPaymentDetails] = useState([]);
  const [mechanicPaymentDetails, setMechanicPaymentDetails] = useState([]);
  const [bonuses, _setBonuses] = useState([]);
  const [billingSettings, _setBillingSettings] = useState({
    currency: 'ETB',
    taxRate: 15,
    exchangeRate: 55 // ETB per USD (Mock)
  });
  const [activityLogs, setActivityLogs] = useState([]);
  const [materialRequests, setMaterialRequests] = useState([]);
  const [attendance, setAttendance] = useState([]);
  const [language, setLanguage] = useState('en');
  const [dataLoaded, setDataLoaded] = useState(false);
  const [isInitialLoadComplete, setIsInitialLoadComplete] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isBillingLoading, setIsBillingLoading] = useState(false);
  const [salaryPayments, setSalaryPayments] = useState([]);
  const [salaries, setSalaries] = useState([]);
  const [internalMessages, setInternalMessages] = useState([]);
  const [supportUnreadCount, setSupportUnreadCount] = useState(0);
  const [activeChatContact, setActiveChatContact] = useState(null);
  const [callState, setCallState] = useState('idle'); // idle, calling, incoming, connected
  const [activeCall, setActiveCall] = useState(null); // { contact, startTime, isOutgoing, id, type }
  const [callSubStatus, setCallSubStatus] = useState('idle'); // calling, delivered, ringing
  const [confirmingAction, setConfirmingAction] = useState(null); // { label, onConfirm }
  const [darkMode, setDarkMode] = useState(localStorage.getItem('garage_darkMode') === 'true');
  const [typingStatus, setTypingStatus] = useState({}); // recipientId -> { isTyping, senderName }
  const [userPresence, setUserPresence] = useState({}); // userId -> { online: boolean, lastSeen: timestamp }
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [showNotifs, setShowNotifs] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [blockedUsers, setBlockedUsers] = useState([]);
  const [privacySettings, setPrivacySettings] = useState({
    lastSeen: 'everyone', // everyone, contacts, nobody
    readReceipts: true
  });
  const [deferredPrompt, setDeferredPrompt] = useState(() => (
    typeof window !== 'undefined' ? (window.__deferredInstallPrompt || null) : null
  ));
  const [toasts, setToasts] = useState([]);
  const [groupCalls, setGroupCalls] = useState({}); // groupId -> { type, participants: [], startTime, activeSpeakers: [] }
  const [callHistory, setCallHistory] = useState([]);
  // All active users in this garage fetched from backend (cross-device user visibility fix)
  const [garageUsers, setGarageUsers] = useState([]);

  const refreshSupportUnreadCount = useCallback(async () => {
    if (!currentUser) {
      setSupportUnreadCount(0);
      return;
    }
    const role = String(currentUser.role || '').toLowerCase();
    const isEligible = currentUser.id === 'devroot' || ['coder', 'superadmin', 'admin', 'manager', 'mechanic', 'receptionist', 'cashier', 'storekeeper', 'inventorymanager'].includes(role);
    if (!isEligible) return;
    try {
      const res = await api.getSupportUnreadCount();
      if (typeof res?.unreadCount === 'number') {
        setSupportUnreadCount(res.unreadCount);
      }
    } catch {
      // ignore if offline
    }
  }, [currentUser]);

  const requestSupportNotificationPermission = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';
    try {
      return await Notification.requestPermission();
    } catch {
      return 'default';
    }
  }, []);

  useEffect(() => {
    refreshSupportUnreadCount();
  }, [refreshSupportUnreadCount]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (event) => {
      if (event.data?.type === 'NAVIGATE_TO' && event.data?.url) {
        window.location.href = event.data.url;
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, []);

  const setInvoices = useCallback(async (valOrFunc) => {
    let next;
    if (typeof valOrFunc === 'function') {
      next = valOrFunc(invoices);
    } else {
      next = valOrFunc;
    }
    _setInvoices(next);

    if (!currentUser || !isInitialLoadComplete) return;

    try {
      if (next.length > invoices.length) {
        const added = next.find(n => !invoices.some(i => i.id === n.id));
        if (added) {
          // Prevent double-post if InvoiceForm already successfully created it and assigned a real INV- ID.
          if (String(added.id).startsWith('INV-TEMP')) {
            const resp = await api.createInvoice(added);
            _setInvoices(prev => prev.map(inv => inv.id === added.id ? resp : inv));
          }
        }
      } else if (next.length < invoices.length) {
        const deleted = invoices.find(i => !next.some(n => n.id === i.id));
        if (deleted) {
          await api.deleteInvoice(deleted.id);
        }
      } else {
        const updated = next.find(n => {
          const orig = invoices.find(i => i.id === n.id);
          return orig && JSON.stringify(orig) !== JSON.stringify(n);
        });
        if (updated) {
          const orig = invoices.find(i => i.id === updated.id);
          if (orig.status !== updated.status && updated.status !== 'payment-submitted') {
            await api.updateInvoiceStatus(updated.id, updated.status, updated.paymentMethod);
          }
          if (updated.hasProof && (!orig.hasProof || JSON.stringify(updated.proofDetails) !== JSON.stringify(orig.proofDetails))) {
            try {
              const savedProof = await api.submitInvoiceProof(updated.id, updated.proofDetails);
              if (savedProof && savedProof.id) {
                _setInvoices(curr => curr.map(inv => String(inv.id) === String(savedProof.id) ? { ...inv, ...savedProof } : inv));
              }
            } catch (err) {
              console.error("Proof upload failed:", err);
              _setInvoices(invoices);
              throw err;
            }
          }
        }
      }
    } catch (err) {
      console.error("Invoice sync error", err);
      throw err;
    }
  }, [invoices, currentUser, isInitialLoadComplete]);

  const setAdminPaymentDetails = useCallback(async (valOrFunc) => {
    let next;
    if (typeof valOrFunc === 'function') {
      next = valOrFunc(adminPaymentDetails);
    } else {
      next = valOrFunc;
    }
    _setAdminPaymentDetails(next);

    if (!currentUser || !isInitialLoadComplete) return;

    try {
      if (next.length > adminPaymentDetails.length) {
        const added = next.find(n => !adminPaymentDetails.some(a => a.id === n.id));
        if (added) {
          const resp = await api.createPaymentAccount(added);
          _setAdminPaymentDetails(prev => prev.map(a => a.id === added.id ? resp : a));
        }
      } else if (next.length < adminPaymentDetails.length) {
        const deleted = adminPaymentDetails.find(i => !next.some(n => n.id === i.id));
        if (deleted) {
          await api.deletePaymentAccount(deleted.id);
        }
      } else {
        const updated = next.find(n => {
          const orig = adminPaymentDetails.find(a => a.id === n.id);
          return orig && JSON.stringify(orig) !== JSON.stringify(n);
        });
        if (updated) {
          await api.updatePaymentAccount(updated.id, updated);
        }
      }
    } catch (err) {
      console.error("Payment details sync error", err);
    }
  }, [adminPaymentDetails, currentUser, isInitialLoadComplete]);

  const setBonuses = useCallback(async (valOrFunc) => {
    let next;
    if (typeof valOrFunc === 'function') {
      next = valOrFunc(bonuses);
    } else {
      next = valOrFunc;
    }
    _setBonuses(next);

    if (!currentUser || !isInitialLoadComplete) return;

    try {
      if (next.length > bonuses.length) {
        const added = next.find(n => !bonuses.some(b => b.id === n.id));
        if (added) {
          const resp = await api.createBonus(added);
          _setBonuses(prev => prev.map(b => b.id === added.id ? resp : b));
        }
      }
    } catch (err) {
      console.error("Bonuses sync error", err);
    }
  }, [bonuses, currentUser, isInitialLoadComplete]);

  const setBillingSettings = useCallback(async (valOrFunc) => {
    let next;
    if (typeof valOrFunc === 'function') {
      next = valOrFunc(billingSettings);
    } else {
      next = valOrFunc;
    }
    _setBillingSettings(next);

    if (!currentUser || !isInitialLoadComplete) return;

    try {
      await api.updateBillingSettings(next);
    } catch (err) {
      console.error("Billing settings sync error", err);
    }
  }, [billingSettings, currentUser, isInitialLoadComplete]);

  // Real-time Broadcast Channel for cross-tab 'socket-like' synchronization
  const syncChannel = useMemo(() => {
    try {
      if (typeof window !== 'undefined' && window.BroadcastChannel) {
        return new window.BroadcastChannel('garage_sync_channel');
      }
    } catch (err) {
      console.warn("BroadcastChannel initialization failed", err);
    }
    return null;
  }, []);

  // Custom wrapper to prevent Channel is closed errors
  const broadcastData = useCallback((payload) => {
    try {
      if (syncChannel) syncChannel.postMessage(payload);
    } catch (e) {
      console.warn("[Sync] Broadcast failed (channel might be closed)", e);
    }
  }, [syncChannel]);

  const showToast = useCallback((message, type = 'info', link = null) => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, message, type, link }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 5000);
  }, []);

  useEffect(() => {
    if (window.__deferredInstallPrompt && !deferredPrompt) {
      setDeferredPrompt(window.__deferredInstallPrompt);
    }
    const handleBeforeInstallPrompt = (e) => {
      e.preventDefault();
      try { localStorage.removeItem('mechpro_pwa_installed'); } catch {}
      window.__deferredInstallPrompt = e;
      setDeferredPrompt(e);
    };
    const handleAppInstalled = () => {
      try { localStorage.setItem('mechpro_pwa_installed', '1'); } catch {}
      window.__deferredInstallPrompt = null;
      setDeferredPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);



  // Memoized prefix to ensure stability (scoped by garageId so multi-garage switching never leaks cache)
  const userPrefix = useMemo(() => {
    const scopeId = currentUser?.garageId || currentUser?.ownerId;
    if (!currentUser || !scopeId) return 'garage_guest_';
    return `garage_${scopeId}_`;
  }, [currentUser?.garageId, currentUser?.ownerId]);

  // Debug logging system
  const logDataOp = useCallback((op, key, details) => {
    const logs = JSON.parse(localStorage.getItem('garage_debug_logs') || '[]');
    const newLog = {
      time: new Date().toISOString(),
      user: currentUser?.id,
      op,
      key,
      details
    };
    localStorage.setItem('garage_debug_logs', JSON.stringify([newLog, ...logs].slice(0, 50)));
  }, [currentUser?.id, currentUser?.garageId]);

  const safeSave = (key, data, force = false) => {
    if (!currentUser || !isInitialLoadComplete) return;

    if (!Array.isArray(data)) {
      logDataOp('SAVE_ERROR', key, `Aborted: Data for ${key} is not an array.`);
      console.error(`SafeSave: Aborted. Data for ${key} must be an array.`);
      return;
    }

    let cleanData = data.filter(item => item && typeof item === 'object');
    if (cleanData.length !== data.length) {
      logDataOp('SAVE_WARNING', key, `Filtered out ${data.length - cleanData.length} invalid items.`);
    }

    // Strip heavy media fileData before saving to localStorage — stored in IndexedDB instead
    if (key === 'messages') {
      cleanData = cleanData.map(m => {
        if (m.type && m.type !== 'text' && m.fileData) {
          const { fileData, ...rest } = m;
          return rest;
        }
        return m;
      });
    }

    const fullKey = userPrefix + key;
    try {
      const existing = localStorage.getItem(fullKey);

      let dataToSave = cleanData;
      if (key === 'notifications' && cleanData.length > 50) {
        dataToSave = cleanData.slice(0, 50);
      }

      if (!force && dataToSave.length === 0 && existing && existing !== '[]' && existing !== 'null') {
        logDataOp('SAVE_REJECTED', key, `Refused to wipe ${fullKey}. Existing data preserved.`);
        console.warn(`SafeSave: Prevented overwriting ${fullKey} with empty array.`);
        return;
      }

      if (existing && existing !== 'null' && existing !== 'undefined' && existing !== '[]') {
        localStorage.setItem(fullKey + '_backup', existing);
      }

      const payload = JSON.stringify(dataToSave);
      localStorage.setItem(fullKey, payload);
      logDataOp('SAVE_SUCCESS', key, `Saved ${dataToSave.length} items to ${fullKey}`);
    } catch (e) {
      logDataOp('SAVE_FAIL_STORAGE', key, `Critical Storage Failure: ${e.message}`);
      console.error(`SafeSave: Failed to write ${fullKey}`, e);
    }
  };

  const safeLoad = (key, defaultValue = []) => {
    const fullKey = userPrefix + key;
    const saved = localStorage.getItem(fullKey);
    const backup = localStorage.getItem(fullKey + '_backup');

    if (!saved) {
      logDataOp('LOAD_MISSING', key, `No data at ${fullKey}`);
      return defaultValue;
    }

    try {
      const parsed = JSON.parse(saved);
      if (parsed === null || parsed === undefined) return defaultValue;
      if (!Array.isArray(parsed) && Array.isArray(defaultValue)) return defaultValue; // enforce array type
      return parsed;
    } catch (e) {
      logDataOp('LOAD_ERROR', key, `Corruption in ${fullKey}. Attempting backup.`);
      // Attempt recovery from backup
      if (backup) {
        try {
          const parsedBackup = JSON.parse(backup);
          logDataOp('RECOVERY_SUCCESS', key, `Recovered ${key} from backup`);
          return parsedBackup;
        } catch (be) {
          logDataOp('RECOVERY_FAILED', key, `Backup for ${key} also corrupted`);
        }
      }
      return defaultValue;
    }
  };

  // Load data whenever user changes
  useEffect(() => {
    setIsInitialLoadComplete(false);
    setDataLoaded(false);

    if (!currentUser) {
      setCustomers([]);
      setVehicles([]);
      setRepairs([]);
      setInventory([]);
      setStaff([]);
      setAppointments([]);
      setNotifications([]);
      setMessages([]);
      setGroups([]);
      setBlockedUsers([]);
      setActiveTrackers([]);
      setInvoices([]);
      setAdminPaymentDetails([]);
      setMechanicPaymentDetails([]);
      setBonuses([]);
      setSalaries([]);
      setSalaryPayments([]);
      setLanguage(localStorage.getItem('garage_language') || 'en');
      return;
    }

    // --- Legacy Data Bridge: 000001 to 0001 migration ---
    if (currentUser.ownerId === '0001' && !localStorage.getItem('garage_0001_customers')) {
      const legacyPrefix = 'garage_000001_';
      const keys = ['customers', 'vehicles', 'repairs', 'inventory', 'staff', 'appointments', 'notifications', 'messages', 'trackers', 'invoices', 'adminPaymentDetails', 'billingSettings', 'metadata', 'materialRequests'];
      keys.forEach(k => {
        const oldVal = localStorage.getItem(legacyPrefix + k);
        if (oldVal) {
          localStorage.setItem('garage_0001_' + k, oldVal);
          localStorage.setItem('garage_0001_' + k + '_backup', oldVal);
          logDataOp('LEGACY_MIGRATION', k, 'Migrated from 000001 to 0001');
        }
      });
    }

    logDataOp('INIT_LOAD_START', 'all', `Loading data for user ${currentUser.id}`);

    // Load everything synchronously to avoid state update races
    const loadedCustomers = safeLoad('customers');
    const loadedVehicles = safeLoad('vehicles');
    const loadedRepairs = safeLoad('repairs');
    const loadedInventory = safeLoad('inventory');
    const loadedStaff = safeLoad('staff');
    const loadedAppointments = safeLoad('appointments');
    const loadedNotifications = safeLoad('notifications');
    const loadedMessages = safeLoad('messages');
    const loadedGroups = safeLoad('groups');
    const loadedBlocked = safeLoad('blockedUsers');
    const loadedTrackers = safeLoad('trackers');
    const loadedInvoices = safeLoad('invoices');
    const loadedPaymentDetails = safeLoad('adminPaymentDetails');
    const loadedMechanicPaymentDetails = safeLoad('mechanicPaymentDetails');
    const loadedBonuses = safeLoad('bonuses');
    const loadedBillingSettingsRaw = safeLoad('billingSettings', [{ currency: 'ETB', taxRate: 15, exchangeRate: 55 }]);
    const loadedBillingSettings = Array.isArray(loadedBillingSettingsRaw) ? loadedBillingSettingsRaw[0] : loadedBillingSettingsRaw;
    const loadedActivityLogs = safeLoad('activityLogs');
    const loadedMaterialRequests = safeLoad('materialRequests');
    const loadedAttendance = safeLoad('attendance');
    const loadedSalaries = safeLoad('salaries');
    const loadedSalaryPayments = safeLoad('salaryPayments');

    setCustomers(ensureEntityArray(loadedCustomers, 'customers'));
    setVehicles(ensureEntityArray(loadedVehicles, 'vehicles'));
    setRepairs(ensureEntityArray(loadedRepairs, 'repairs'));
    setInventory(ensureEntityArray(loadedInventory, 'inventory'));
    setStaff(ensureEntityArray(loadedStaff, 'staff'));
    setAppointments(ensureEntityArray(loadedAppointments, 'appointments'));
    setNotifications(
      ensureEntityArray(loadedNotifications, 'notifications').filter(n =>
        !currentUser?.garageId || currentUser?.role?.toLowerCase() === 'coder' || (n.garageId && String(n.garageId) === String(currentUser.garageId))
      )
    );
    // Load messages scoped to the current user (prevent cross-account leakage on shared browser)
    const rawMsgs = ensureEntityArray(loadedMessages, 'messages').filter(m =>
      String(m.senderId) === String(currentUser.id) ||
      String(m.recipientId) === String(currentUser.id) ||
      m.groupId
    );
    setMessages(rawMsgs); // Set immediately so UI doesn't wait
    Promise.all(rawMsgs.map(async m => {
      if (m.type && m.type !== 'text' && !m.fileUrl && !m.fileData) {
        const data = await getMedia(m.id);
        if (data) return { ...m, fileData: data };
      }
      return m;
    })).then(enriched => setMessages(enriched)).catch(() => { });
    setGroups(ensureEntityArray(loadedGroups, 'groups'));

    setInvoices(ensureEntityArray(loadedInvoices, 'invoices'));
    setAdminPaymentDetails(ensureEntityArray(loadedPaymentDetails, 'adminPaymentDetails'));
    setMechanicPaymentDetails(ensureEntityArray(loadedMechanicPaymentDetails, 'mechanicPaymentDetails'));
    setBonuses(ensureEntityArray(loadedBonuses, 'bonuses'));
    setBillingSettings(loadedBillingSettings);
    setActivityLogs(ensureEntityArray(loadedActivityLogs, 'activityLogs'));
    setMaterialRequests(ensureEntityArray(loadedMaterialRequests, 'materialRequests'));
    setAttendance(ensureEntityArray(loadedAttendance, 'attendance'));
    setSalaries(ensureEntityArray(loadedSalaries, 'salaries'));
    setSalaryPayments(ensureEntityArray(loadedSalaryPayments, 'salaryPayments'));

    // Load internal messages from a global key (not prefixed by garage ownerId)
    try {
      const globalInternal = JSON.parse(localStorage.getItem('garage_internal_comms') || '[]');
      setInternalMessages(ensureEntityArray(globalInternal, 'internalMessages'));
    } catch (err) {
      console.warn(`${DIAG} Failed to load internal messages`, err);
    }

    setLanguage(localStorage.getItem('garage_language') || 'en');

    // Recovery Logic: Ensure the Garage Name is preserved from metadata if missing in currentUser
    const metaKey = `garage_${currentUser.ownerId}_metadata`;
    let savedMeta = {};
    try {
      savedMeta = JSON.parse(localStorage.getItem(metaKey) || '{}') || {};
      if (typeof savedMeta !== 'object' || Array.isArray(savedMeta)) {
        console.warn(`${DIAG} Metadata at ${metaKey} was not an object; ignoring.`);
        savedMeta = {};
      }
    } catch (metaErr) {
      console.error(`${DIAG} Corrupt metadata JSON at ${metaKey}; skipping sync.`, metaErr);
    }
    if (savedMeta.garageName && currentUser.garageName !== savedMeta.garageName) {
      try {
        updateAccountInfo({ garageName: savedMeta.garageName });
      } catch (syncErr) {
        console.error(`${DIAG} updateAccountInfo after metadata read failed`, syncErr);
      }
    }

    // Finalize initialization
    setDataLoaded(true);
    setIsInitialLoadComplete(true);
    logDataOp('INIT_LOAD_COMPLETE', 'all', `Session ready for ${userPrefix}`);

    // --- Firebase Real-time Messaging ---
    let unsubscribeMessages = null;
    if (currentUser && db) {
      try {
        console.log(`${DIAG} Initializing Firestore listeners...`);
        const q = query(
          collection(db, "internalMessages"),
          where("participants", "array-contains", currentUser.id),
          orderBy("time", "asc")
        );

        unsubscribeMessages = onSnapshot(q, (snapshot) => {
          const msgs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
          setInternalMessages(msgs);
          console.log(`${DIAG} Firestore: Received ${msgs.length} messages`);
        }, (err) => {
          console.warn(`${DIAG} Firestore listener error:`, err?.message || err);
        });
      } catch (err) {
        console.warn(`${DIAG} Firestore init skipped:`, err?.message || err);
      }

      try {
        // Presence Logic (RTDB)
        const presenceRef = ref(rtdb, `presence/${currentUser.id}`);
        set(presenceRef, { online: true, lastSeen: rtdbServerTimestamp(), name: currentUser.name });
        onDisconnect(presenceRef).set({ online: false, lastSeen: rtdbServerTimestamp(), name: currentUser.name });

        // Listen for other users' presence
        const allPresenceRef = ref(rtdb, 'presence');
        onValue(allPresenceRef, (snapshot) => {
          const data = snapshot.val() || {};
          setUserPresence(data);
        });
      } catch (err) {
        console.warn(`${DIAG} RTDB presence init skipped:`, err?.message || err);
      }

      // ── Firebase RTDB: Live Tracker real-time sync ────────────────────────
      // Customer writes location to rtdb/liveTrackers/{trackerId}
      // Admin / Mechanic reads from here in real time — no WebSocket needed
      const liveTrackersRef = ref(rtdb, 'liveTrackers');
      const handleLiveTrackerUpdate = (snapshot) => {
        const data = snapshot.val();
        if (!data) return;

        setActiveTrackers(prev => {
          let updated = [...prev];
          const activeGarageId = currentUser?.garageId ? String(currentUser.garageId) : null;
          const isCoderUser = currentUser?.role?.toLowerCase() === 'coder';

          Object.entries(data).forEach(([trackerId, liveData]) => {
            const ftGarageId = liveData.garageId || liveData.fullTracker?.garageId || null;
            if (!isCoderUser && activeGarageId && ftGarageId && String(ftGarageId) !== activeGarageId) {
              return;
            }
            const idx = updated.findIndex(t => t.id === trackerId);
            if (idx !== -1) {
              // Merge live GPS & assignment into existing tracker
              updated[idx] = {
                ...updated[idx],
                customerLocation: liveData.lat != null ? [liveData.lat, liveData.lng] : updated[idx].customerLocation,
                mechanicLocation: liveData.mechanicLat != null ? [liveData.mechanicLat, liveData.mechanicLng] : updated[idx].mechanicLocation,
                status: liveData.status || updated[idx].status,
                mechanicId: liveData.mechanicId !== undefined ? liveData.mechanicId : updated[idx].mechanicId,
                timestamp: liveData.timestamp || updated[idx].timestamp,
              };
            } else if (liveData.fullTracker) {
              // New tracker pushed by customer or assigned to mechanic — add to list with latest RTDB fields
              const ft = liveData.fullTracker;
              const custLat = liveData.lat ?? ft.customerLat;
              const custLng = liveData.lng ?? ft.customerLng;
              const mechLat = liveData.mechanicLat ?? ft.mechanicLat;
              const mechLng = liveData.mechanicLng ?? ft.mechanicLng;
              const nextStatus = liveData.status || ft.status;
              const nextMechId = liveData.mechanicId !== undefined ? liveData.mechanicId : ft.mechanicId;
              updated.push({
                ...ft,
                id: trackerId,
                status: nextStatus,
                mechanicId: nextMechId,
                timestamp: liveData.timestamp || ft.timestamp,
                customerLocation: custLat != null ? [custLat, custLng] : null,
                mechanicLocation: mechLat != null ? [mechLat, mechLng] : null,
              });
              const r = currentUser?.role?.toLowerCase();
              if (['admin', 'manager', 'coder', 'receptionist'].includes(r) && nextStatus === 'pending') {
                addNotification('🚨 New roadside assistance request!', 'danger', null, '/tracker');
              } else if (r === 'mechanic' && String(nextMechId) === String(currentUser?.id) && nextStatus === 'assigned') {
                addNotification('🔧 You have been assigned a new roadside assistance job!', 'info', currentUser.id, '/tracker');
              }
            }
          });
          return updated;
        });
      };

      onValue(liveTrackersRef, handleLiveTrackerUpdate);
    }

    const fetchAllData = async () => {
      if (!currentUser) return;
      if (!currentUser.garageId && currentUser.role !== 'coder') {
        setVehicles([]);
        setCustomers([]);
        setRepairs([]);
        setInventory([]);
        setStaff([]);
        setAppointments([]);
        _setInvoices([]);
        setDataLoaded(true);
        setIsInitialLoadComplete(true);
        return;
      }
      setIsSyncing(true);
      setIsBillingLoading(true);
      try {
        console.log(`${DIAG} Syncing core data with backend...`);
        const role = String(currentUser.role || '').toLowerCase();
        const isCustomer = role === 'customer';
        const isStaffRole = ['admin', 'manager', 'coder'].includes(role);
        const needCustomers = !isCustomer;
        const needInventory = isStaffRole || ['mechanic', 'storekeeper', 'inventorymanager'].includes(role);
        const needStaff = isStaffRole || ['mechanic', 'receptionist', 'cashier', 'storekeeper', 'inventorymanager'].includes(role);
        const needMaterialReq = isStaffRole || ['mechanic', 'storekeeper', 'inventorymanager'].includes(role);
        const needBonuses = isStaffRole || role === 'mechanic';
        const needPayAccounts = isStaffRole || ['cashier', 'customer', 'inventorymanager', 'storekeeper', 'mechanic'].includes(role);

        const [v, c, r, i, s, a, st, mr, tr, invs, accounts, bSettings, bns] = await Promise.all([
          api.getVehicles().catch(err => { console.error(`${DIAG} getVehicles failed`, err); return null; }),
          needCustomers ? api.getCustomers().catch(err => { console.error(`${DIAG} getCustomers failed`, err); return null; }) : Promise.resolve(null),
          api.getRepairs().catch(() => []),
          needInventory ? api.getInventory().catch(() => []) : Promise.resolve([]),
          needStaff ? api.getStaff().catch(() => []) : Promise.resolve([]),
          api.getAppointments().catch(err => { console.error(`${DIAG} getAppointments failed`, err); return null; }),
          api.getSettings().catch(() => null),
          needMaterialReq ? api.getMaterialRequests().catch(err => { console.error(`${DIAG} getMaterialRequests failed`, err); return null; }) : Promise.resolve(null),
          api.getTrackers().catch(() => []),
          api.getInvoices().catch(() => []),
          needPayAccounts ? api.getPaymentAccounts().catch(() => []) : Promise.resolve([]),
          api.getBillingSettings().catch(() => null),
          needBonuses ? api.getBonuses().catch(() => []) : Promise.resolve([])
        ]);

        // Only update state when the fetch succeeded (non-null) to avoid wiping existing data
        if (v !== null) {
          setVehicles((v || []).map(item => ({
            ...item,
            plate: item.plate || item.plateNumber || ''
          })));
        }
        if (c !== null) setCustomers(c);
        const newRepairs = (r || []).map(item => ({
          ...item,
          notes: item.description || item.notes || '',
          dateIn: item.entryDate ? item.entryDate.split('T')[0] : item.dateIn
        }));
        setRepairs(prev => {
          try {
            if (prev.length === newRepairs.length && JSON.stringify(prev) === JSON.stringify(newRepairs)) return prev;
          } catch (e) { }
          return newRepairs;
        });
        setInventory((i || []).map(item => ({
          ...item,
          name: item.partName || item.name || '',
          threshold: item.minStock !== undefined ? item.minStock : (item.threshold || 5)
        })));
        setStaff(s || []);
        if (a !== null) {
          setAppointments((a || []).map(apt => ({
            ...apt,
            reason: apt.type || apt.reason || '',
            customerName: apt.customer?.name || apt.customerName || '',
            vehicle: apt.vehicle ? { ...apt.vehicle, plate: apt.vehicle.plate || apt.vehicle.plateNumber || '' } : apt.vehicle
          })));
        }
        if (mr !== null) setMaterialRequests(mr);

        _setInvoices(invs || []);
        const allAccounts = Array.isArray(accounts) ? accounts : [];
        _setAdminPaymentDetails(allAccounts.filter(a => a.managerRole !== 'mechanic'));
        setMechanicPaymentDetails(
          allAccounts
            .filter(a => a.managerRole === 'mechanic')
            .map(a => ({ ...a, mechanicId: a.mechanicId || a.managerId }))
        );
        _setBonuses(bns || []);
        setIsBillingLoading(false);

        // Load active trackers from backend database
        if (Array.isArray(tr)) {
          setActiveTrackers(tr.map(t => ({
            ...t,
            customerLocation: t.customerLat != null ? [t.customerLat, t.customerLng] : null,
            mechanicLocation: t.mechanicLat != null ? [t.mechanicLat, t.mechanicLng] : null,
          })));
        }
        if (st) {
          _setBillingSettings(prev => ({
            ...prev,
            plans: st.plans || prev.plans,
            paymentMethods: st.paymentMethods || prev.paymentMethods,
            taxRate: st.taxRate !== undefined ? st.taxRate : prev.taxRate,
            platformFees: st.platformFees !== undefined ? st.platformFees : prev.platformFees,
          }));
        }
        if (bSettings) {
          _setBillingSettings(prev => ({
            ...prev,
            taxRate: bSettings.taxRate !== undefined ? bSettings.taxRate : prev.taxRate,
            currency: bSettings.currency || prev.currency
          }));
        }

        // Unblock dashboard immediately — load contacts & message history in background
        setIsSyncing(false);
        setIsInitialLoadComplete(true);
        setDataLoaded(true);
        console.log(`${DIAG} Core data sync complete.`);

        // ── Background: Garage contacts & conversation history ───────────────
        void (async () => {
          try {
            const contacts = await api.getGarageContacts();
            if (Array.isArray(contacts)) setGarageUsers(contacts);
          } catch (err) {
            console.warn(`${DIAG} garageUsers fetch failed (non-critical)`, err);
            setGarageUsers((s || []).map(u => ({ ...u, type: u.role === 'customer' ? 'customer' : 'staff' })));
          }

          try {
            const convData = await api.getConversations().catch(() => null);
            if (convData?.conversations?.length > 0) {
              const topContacts = convData.conversations.slice(0, 5);
              const msgArrays = await Promise.all(
                topContacts.map(conv =>
                  api.getMessages(conv.contactId, 1, 50).catch(() => null)
                )
              );
              const allMsgs = msgArrays
                .filter(Boolean)
                .flatMap(res => res.messages || [])
                .map(m => ({
                  ...m,
                  time: m.createdAt || m.time,
                  senderId: String(m.senderId),
                  recipientId: String(m.recipientId),
                  read: m.status === 'read',
                  deleted: m.isDeleted || false,
                  edited: m.isEdited || false,
                  fileData: null,
                  text: m.fileUrl ? (m.fileName || m.type) : (m.text || ''),
                  fileUrl: m.fileUrl || null
                }));

              if (allMsgs.length > 0) {
                setMessages(prev => {
                  const existing = ensureEntityArray(prev, 'messages');
                  const serverMap = new Map(allMsgs.map(m => [m.id, m]));
                  const localOnly = existing.filter(m => !serverMap.has(m.id));
                  return [...Array.from(serverMap.values()), ...localOnly]
                    .sort((a, b) => new Date(a.createdAt || a.time) - new Date(b.createdAt || b.time));
                });
              }
            }
          } catch (msgErr) {
            console.warn(`${DIAG} Message history load failed (non-critical):`, msgErr);
          }
        })();
      } catch (err) {
        console.error(`${DIAG} Core data sync failed`, err);
      } finally {
        setIsSyncing(false);
        setIsBillingLoading(false);
        setIsInitialLoadComplete(true);
        setDataLoaded(true);
      }
    };

    fetchAllData();

    // ── Silent Polling for Repairs ─────────────────────────────────────────────
    // To solve cross-device sync issues (e.g. mechanic on phone, admin on PC), 
    // fetch repairs every 15 seconds silently, only updating state if data changed.
    const pollInterval = setInterval(async () => {
      try {
        const r = await api.getRepairs().catch(() => null);
        if (r && Array.isArray(r)) {
          const mapped = r.map(item => ({
            ...item,
            notes: item.description || item.notes || '',
            dateIn: item.entryDate ? item.entryDate.split('T')[0] : item.dateIn
          }));
          setRepairs(prev => {
            try {
              if (prev.length === mapped.length && JSON.stringify(prev) === JSON.stringify(mapped)) {
                return prev; // Return exact same reference if content unchanged
              }
            } catch (e) { }
            return mapped;
          });
        }
      } catch (e) { }
    }, 15000);

    // ── Silent Polling for Material Requests ───────────────────────────────────
    // Inventory Managers need to see mechanic requests immediately without refresh.
    // Poll every 15 seconds so new 'pending' requests appear instantly on their page.
    const mrPollInterval = setInterval(async () => {
      try {
        const mr = await api.getMaterialRequests().catch(() => null);
        if (mr && Array.isArray(mr)) {
          setMaterialRequests(prev => {
            try {
              if (prev.length === mr.length && JSON.stringify(prev) === JSON.stringify(mr)) {
                return prev; // No change, skip re-render
              }
            } catch (e) { }
            return mr;
          });
        }
      } catch (e) { }
    }, 15000);

    return () => {
      if (unsubscribeMessages) unsubscribeMessages();
      if (currentUser) {
        const liveTrackersRef = ref(rtdb, 'liveTrackers');
        off(liveTrackersRef, 'value');
      }
      clearInterval(pollInterval);
      clearInterval(mrPollInterval);
    };
  }, [currentUser?.id, currentUser?.garageId, userPrefix]);

  const refreshBillingData = useCallback(async () => {
    if (!currentUser) return;
    setIsBillingLoading(true);
    try {
      console.log(`${DIAG} Manually refreshing billing data...`);
      const [invs, accounts, bSettings, bns] = await Promise.all([
        api.getInvoices().catch(() => []),
        api.getPaymentAccounts().catch(() => []),
        api.getBillingSettings().catch(() => null),
        api.getBonuses().catch(() => [])
      ]);
      _setInvoices(invs || []);
      const allAccounts = Array.isArray(accounts) ? accounts : [];
      _setAdminPaymentDetails(allAccounts.filter(a => a.managerRole !== 'mechanic'));
      setMechanicPaymentDetails(
        allAccounts
          .filter(a => a.managerRole === 'mechanic')
          .map(a => ({ ...a, mechanicId: a.mechanicId || a.managerId }))
      );
      _setBonuses(bns || []);
      if (bSettings) {
        _setBillingSettings(prev => ({
          ...prev,
          taxRate: bSettings.taxRate !== undefined ? bSettings.taxRate : prev.taxRate,
          currency: bSettings.currency || prev.currency
        }));
      }
    } catch (err) {
      console.error(`${DIAG} Manual billing refresh failed`, err);
    } finally {
      setIsBillingLoading(false);
    }
  }, [currentUser?.id, currentUser?.garageId, userPrefix]);


  // ── WebSocket real-time live tracker, messaging & call sync ────────────────
  const wsRef = useRef(null);
  const wsReconnectTimer = useRef(null);

  useEffect(() => {
    if (!currentUser) return;

    const token = localStorage.getItem('garage_token');
    if (!token) return;

    const defaultApi = typeof window !== 'undefined' && window.location.hostname !== 'localhost'
      ? `${window.location.protocol}//${window.location.hostname}:5000/api`
      : 'http://localhost:5000/api';
    const apiBase = (import.meta.env.VITE_API_URL || defaultApi).trim();
    const wsBase = apiBase.replace(/^http/, 'ws').replace(/\/api\/?$/, '');
    const wsUrl = `${wsBase}?token=${encodeURIComponent(token)}`;

    let ws;
    let closed = false;
    let reconnectAttempts = 0;
    let hasConnectedBefore = false;
    let heartbeatInterval = null;
    let pongTimeout = null;

    const clearTimers = () => {
      if (wsReconnectTimer.current) {
        clearTimeout(wsReconnectTimer.current);
        wsReconnectTimer.current = null;
      }
      if (heartbeatInterval) {
        clearInterval(heartbeatInterval);
        heartbeatInterval = null;
      }
      if (pongTimeout) {
        clearTimeout(pongTimeout);
        pongTimeout = null;
      }
    };

    const scheduleReconnect = () => {
      if (closed || wsReconnectTimer.current) return;
      const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), 15000);
      reconnectAttempts += 1;
      console.log(`[WS Client] Disconnected. Reconnecting in ${Math.round(delay / 1000)}s...`);
      wsReconnectTimer.current = setTimeout(connect, delay);
    };

    const connect = () => {
      if (closed) return;
      if (ws && (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN)) return;

      clearTimers();
      ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        console.log('[WS Client] Connected to live server');
        reconnectAttempts = 0;
        clearTimers();

        if (hasConnectedBefore) {
          window.dispatchEvent(new CustomEvent('garage:ws_reconnected'));
        }
        hasConnectedBefore = true;

        // Application-level heartbeat every 20s to detect silent mobile/proxy drops
        heartbeatInterval = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(JSON.stringify({ type: 'ping' }));
              if (pongTimeout) clearTimeout(pongTimeout);
              pongTimeout = setTimeout(() => {
                console.warn('[WS Client] Pong timeout, forcing reconnect...');
                try { ws.close(); } catch (e) { /* ignore */ }
              }, 10000);
            } catch (e) { /* ignore */ }
          }
        }, 20000);
      };

      ws.onmessage = (event) => {
        if (pongTimeout) {
          clearTimeout(pongTimeout);
          pongTimeout = null;
        }
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'pong') return;

          // Dispatch WebRTC & Call signals to AppContext and useWebRTC hook
          if (msg.type?.startsWith('call_') || msg.type?.startsWith('WEBRTC_') || msg.signalType?.startsWith('CALL_') || msg.signalType?.startsWith('WEBRTC_')) {
            if (msg.type === 'call_user_offline') {
              setCallSubStatus(prev => (prev === 'calling' ? 'offline' : prev));
              return;
            }
            window.dispatchEvent(new CustomEvent('garage:webrtc_signal', { detail: msg }));
            if (typeof handleCallSignalRef.current === 'function') {
              handleCallSignalRef.current(msg);
            }
          }

          // ── Typing indicator via WebSocket ────────────────────────────────
          if ((msg.type === 'typing_start' || msg.type === 'typing_stop') && msg.from) {
            const fromKey = String(msg.from);
            const isTyping = msg.type === 'typing_start';
            setTypingStatus(prev => ({
              ...prev,
              [fromKey]: { isTyping, name: msg.fromName, timestamp: Date.now() }
            }));
          }

          // ── Real-time message delivery (recipient receives a new message) ──
          if (msg.type === 'new_message' && msg.message) {
            const incoming = {
              ...msg.message,
              time: msg.message.createdAt || msg.message.time,
              senderId: String(msg.message.senderId),
              recipientId: String(msg.message.recipientId),
              read: false,
              deleted: msg.message.isDeleted || false,
              edited: msg.message.isEdited || false,
              fileData: null,
              fileUrl: msg.message.fileUrl || null,
              waveform: msg.message.waveform || [],
              duration: msg.message.duration || null,
              text: msg.message.fileUrl ? (msg.message.fileName || msg.message.type) : (msg.message.text || ''),
            };
            setMessages(prev => {
              const list = ensureEntityArray(prev, 'messages');
              if (list.some(m => m.id === incoming.id)) return list;
              return [...list, incoming];
            });
            // Instant WS delivery ack (server also persists deliveredAt in PostgreSQL)
            if (msg.message.id) {
              if (ws.readyState === WebSocket.OPEN) {
                try {
                  ws.send(JSON.stringify({
                    type: 'message_delivered',
                    to: msg.message.senderId,
                    messageId: msg.message.id
                  }));
                } catch (e) {
                  api.updateMessageStatus(msg.message.id, 'delivered').catch(() => { });
                }
              } else {
                api.updateMessageStatus(msg.message.id, 'delivered').catch(() => { });
              }
            }
          }

          // ── Fast WS send acknowledgement (sender) ─────────────────────────
          if (msg.type === 'message_sent_ack' && msg.message) {
            const clientId = msg.clientId || msg.message.id;
            const timer = pendingAckTimersRef.current.get(clientId);
            if (timer) {
              clearTimeout(timer);
              pendingAckTimersRef.current.delete(clientId);
            }
            const serverMsg = msg.message;
            setMessages(prev => {
              const list = ensureEntityArray(prev, 'messages');
              const exists = list.some(m => m.id === clientId || m.id === serverMsg.id);
              if (!exists) {
                return [...list, {
                  ...serverMsg,
                  time: serverMsg.createdAt || serverMsg.time,
                  senderId: String(serverMsg.senderId),
                  recipientId: String(serverMsg.recipientId),
                  status: serverMsg.status || 'sent'
                }];
              }
              return list.map(m => (m.id === clientId || m.id === serverMsg.id) ? {
                ...m,
                ...serverMsg,
                senderId: String(serverMsg.senderId || m.senderId),
                recipientId: String(serverMsg.recipientId || m.recipientId),
                time: serverMsg.createdAt || m.time,
                status: (m.status === 'delivered' || m.status === 'read' || m.status === 'seen')
                  ? m.status
                  : (serverMsg.status || 'sent')
              } : m);
            });
          }

          // ── Sender's other devices: message was sent from another device ──
          if (msg.type === 'message_sent' && msg.message) {
            const outgoing = {
              ...msg.message,
              time: msg.message.createdAt || msg.message.time,
              senderId: String(msg.message.senderId),
              recipientId: String(msg.message.recipientId),
              fileUrl: msg.message.fileUrl || null,
              waveform: msg.message.waveform || [],
              duration: msg.message.duration || null,
              text: msg.message.fileUrl ? (msg.message.fileName || msg.message.type) : (msg.message.text || ''),
              status: msg.message.status || 'sent'
            };
            setMessages(prev => {
              const list = ensureEntityArray(prev, 'messages');
              if (list.some(m => m.id === outgoing.id)) return list;
              return [...list, outgoing];
            });
          }

          // ── Status updates (delivered, read) ─────────────────────────────
          if (msg.type === 'message_status_update' && msg.messageId) {
            setMessages(prev => prev.map(m =>
              m.id === msg.messageId
                ? {
                    ...m,
                    status: (m.status === 'read' || m.status === 'seen') && msg.status === 'delivered'
                      ? m.status
                      : msg.status,
                    read: msg.status === 'read' ? true : m.read
                  }
                : m
            ));
          }

          // ── Bulk delivered receipt (when recipient loads chat history) ──
          if (msg.type === 'messages_delivered' && msg.byUserId) {
            const idSet = Array.isArray(msg.messageIds) ? new Set(msg.messageIds) : null;
            setMessages(prev => prev.map(m => {
              if (
                String(m.senderId) === String(currentUser?.id) &&
                String(m.recipientId) === String(msg.byUserId) &&
                (m.status === 'sent' || m.status === 'sending') &&
                (!idSet || idSet.has(m.id))
              ) {
                return { ...m, status: 'delivered' };
              }
              return m;
            }));
          }

          // ── Bulk read receipt ─────────────────────────────────────────────
          if (msg.type === 'messages_read' && msg.byUserId) {
            setMessages(prev => prev.map(m => {
              if (
                String(m.senderId) === String(currentUser?.id) &&
                String(m.recipientId) === String(msg.byUserId) &&
                m.status !== 'read'
              ) {
                return { ...m, status: 'read', read: true };
              }
              return m;
            }));
          }

          // ── Support Messaging Real-Time Events ────────────────────────────
          if (msg.type && msg.type.startsWith('support_')) {
            window.dispatchEvent(new CustomEvent('garage:support_event', { detail: msg }));

            if (msg.type === 'support_new_message' && msg.message) {
              const incoming = msg.message;
              const isFromSelf = String(incoming.senderId) === String(currentUser?.id);
              if (!isFromSelf) {
                // Acknowledge instant delivery over WS
                if (ws.readyState === WebSocket.OPEN) {
                  try {
                    ws.send(JSON.stringify({
                      type: 'support_message_delivered',
                      conversationId: msg.conversationId,
                      messageId: incoming.id,
                      senderId: incoming.senderId
                    }));
                  } catch (e) { /* ignore */ }
                }

                setSupportUnreadCount(prev => prev + 1);

                const isSuperAdminUser = currentUser?.id === 'devroot' || ['coder', 'superadmin'].includes(String(currentUser?.role || '').toLowerCase());
                const targetPath = isSuperAdminUser ? '/coder-portal' : '/support';
                const preview = incoming.type === 'text'
                  ? (incoming.text || '')
                  : (incoming.type === 'image' ? '📷 Sent an image' : incoming.type === 'audio' ? '🎤 Sent a voice message' : `📎 ${incoming.fileName || 'Sent a document'}`);
                const senderLabel = incoming.garageName && isSuperAdminUser
                  ? `${incoming.senderName} (${incoming.garageName})`
                  : incoming.senderName || 'Support';

                addNotification(`💬 Support: ${senderLabel} — ${preview.slice(0, 80)}`, 'info', currentUser?.id, targetPath);

                // Background / Desktop Notification when tab is hidden or minimized
                if (typeof document !== 'undefined' && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
                  const title = `Mech Pro Support • ${senderLabel}`;
                  const options = {
                    body: preview.slice(0, 120),
                    icon: '/logo192.png',
                    badge: '/logo64.png',
                    tag: `support-${msg.conversationId}`,
                    renotify: true,
                    data: { url: targetPath }
                  };
                  if ('serviceWorker' in navigator) {
                    navigator.serviceWorker.ready
                      .then(reg => reg.showNotification(title, options))
                      .catch(() => { try { new Notification(title, options); } catch (e) { /* ignore */ } });
                  } else {
                    try { new Notification(title, options); } catch (e) { /* ignore */ }
                  }
                }
              }
            } else if (msg.type === 'support_messages_read') {
              if (String(msg.readBy) === String(currentUser?.id)) {
                api.getSupportUnreadCount()
                  .then(res => { if (typeof res?.unreadCount === 'number') setSupportUnreadCount(res.unreadCount); })
                  .catch(() => {});
              }
            }
          }

          // ── Message deleted by other party ────────────────────────────────
          if (msg.type === 'message_deleted' && msg.messageId) {
            setMessages(prev => prev.map(m =>
              m.id === msg.messageId ? { ...m, isDeleted: true, deleted: true, text: null } : m
            ));
          }

          const normalizeTracker = (tr) => ({
            ...tr,
            customerLocation: tr.customerLat != null ? [tr.customerLat, tr.customerLng] : null,
            mechanicLocation: tr.mechanicLat != null ? [tr.mechanicLat, tr.mechanicLng] : null,
          });

          if (msg.type === 'tracker_update' && msg.tracker) {
            const normalized = normalizeTracker(msg.tracker);
            const isCoderUser = currentUser?.role?.toLowerCase() === 'coder';
            if (!isCoderUser && currentUser?.garageId && normalized.garageId && String(normalized.garageId) !== String(currentUser.garageId)) {
              return;
            }
            setActiveTrackers(prev => {
              const exists = prev.find(t => t.id === normalized.id);
              if (exists) return prev.map(t => t.id === normalized.id ? { ...t, ...normalized } : t);
              return [...prev, normalized];
            });
            if (
              currentUser?.role?.toLowerCase() === 'mechanic' &&
              normalized.mechanicId &&
              String(normalized.mechanicId) === String(currentUser.id) &&
              normalized.status === 'assigned'
            ) {
              addNotification('🔧 You have been assigned a new roadside assistance job!', 'info', currentUser.id, '/tracker');
            }
          }

          // New tracker created by customer — add to admin/manager list immediately
          if (msg.type === 'new_tracker' && msg.tracker) {
            const normalized = normalizeTracker(msg.tracker);
            const isCoderUser = currentUser?.role?.toLowerCase() === 'coder';
            if (!isCoderUser && currentUser?.garageId && normalized.garageId && String(normalized.garageId) !== String(currentUser.garageId)) {
              return;
            }
            setActiveTrackers(prev => {
              const exists = prev.find(t => t.id === normalized.id);
              if (exists) return prev;
              return [...prev, normalized];
            });
            addNotification(`🚨 New roadside assistance request!`, 'danger', null, '/tracker');
          }
        } catch (e) {
          console.warn('[WS Client] Failed to parse message', e);
        }
      };

      ws.onclose = () => {
        clearTimers();
        if (!closed) {
          scheduleReconnect();
        }
      };

      ws.onerror = (err) => {
        console.warn('[WS Client] Error:', err);
      };
    };

    const handleOnline = () => {
      if (!closed && (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN)) {
        reconnectAttempts = 0;
        connect();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !closed) {
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          reconnectAttempts = 0;
          connect();
        } else {
          // Verify socket is still alive after mobile backgrounding
          try {
            wsRef.current.send(JSON.stringify({ type: 'ping' }));
          } catch (e) {
            connect();
          }
        }
      }
    };

    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    connect();

    return () => {
      closed = true;
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearTimers();
      if (wsRef.current) wsRef.current.close();
    };
  }, [currentUser?.id, currentUser?.garageId]);

  const sendCallWS = useCallback((payload) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify(payload));
        return true;
      } catch (e) {
        console.warn('[WS Send Error]', e);
      }
    }
    return false;
  }, []);

  // Unified persistence effect - prevents fragmented saves and race conditions
  useEffect(() => {
    if (isInitialLoadComplete && currentUser) {
      // Debounce logic could go here if needed, but for now we just save
      safeSave('customers', customers);
      safeSave('vehicles', vehicles);
      safeSave('repairs', repairs);
      safeSave('inventory', inventory);
      safeSave('staff', staff);
      safeSave('appointments', appointments);
      safeSave('notifications', notifications);
      safeSave('groups', groups);
      safeSave('blockedUsers', blockedUsers);
      safeSave('trackers', activeTrackers);
      console.log(`[DEBUG Sync] Saved activeTrackers to localStorage:`, activeTrackers?.length || 0);
      safeSave('invoices', invoices);
      safeSave('adminPaymentDetails', adminPaymentDetails);
      safeSave('mechanicPaymentDetails', mechanicPaymentDetails);
      safeSave('bonuses', bonuses);
      safeSave('billingSettings', [billingSettings]); // Wrap in array for safeSave
      safeSave('activityLogs', activityLogs);
      safeSave('materialRequests', materialRequests);
      safeSave('attendance', attendance);
      safeSave('salaries', salaries);
      safeSave('salaryPayments', salaryPayments);

      // Save internal messages to global key
      localStorage.setItem('garage_internal_comms', JSON.stringify(internalMessages));
    }
  }, [
    customers, vehicles, repairs, inventory, staff,
    appointments, notifications, groups, activeTrackers,
    invoices, adminPaymentDetails, mechanicPaymentDetails, bonuses, billingSettings, activityLogs, materialRequests, attendance, salaries, salaryPayments,
    internalMessages,
    isInitialLoadComplete, currentUser
  ]);

  // Dedicated persistence for messages so message updates don't re-serialize all 21 other collections
  useEffect(() => {
    if (isInitialLoadComplete && currentUser) {
      safeSave('messages', messages);
    }
  }, [messages, isInitialLoadComplete, currentUser]);



  const t = useCallback((key, replacements) => {
    const langDict = translations[language] || translations['en'];
    let text = langDict[key] || translations['en']?.[key] || key;
    if (replacements && typeof replacements === 'object') {
      Object.keys(replacements).forEach(k => {
        text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), replacements[k]);
      });
    }
    return text;
  }, [language]);

  const formatDate = useCallback((dateStr) => {
    if (!dateStr) return '';
    try {
      const date = new Date(dateStr);
      if (isNaN(date.getTime())) return dateStr;

      const options = { day: 'numeric', month: 'long', year: 'numeric' };
      if (language === 'am') {
        return formatEthiopianDate(dateStr, 'am');
      }
      return new Intl.DateTimeFormat('en-US', options).format(date);
    } catch (e) {
      return dateStr;
    }
  }, [language]);

  const formatTime = useCallback((dateStr) => {
    if (!dateStr) return '';
    try {
      const date = new Date(dateStr);
      if (isNaN(date.getTime())) return dateStr;
      return date.toLocaleTimeString(language === 'am' ? 'am-ET' : 'en-US', { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return dateStr;
    }
  }, [language]);

  const toggleDarkMode = useCallback(() => setDarkMode(prev => !prev), []);

  const getSetterMap = useCallback(() => {
    return {
      customers: setCustomers,
      vehicles: setVehicles,
      repairs: setRepairs,
      inventory: setInventory,
      staff: setStaff,
      appointments: setAppointments,
      notifications: setNotifications,
      messages: setMessages,
      groups: setGroups,
      trackers: setActiveTrackers,
      invoices: setInvoices,
      adminPaymentDetails: setAdminPaymentDetails,
      mechanicPaymentDetails: setMechanicPaymentDetails,
      bonuses: setBonuses,
      billingSettings: setBillingSettings,
      activityLogs: setActivityLogs,
      materialRequests: setMaterialRequests,
      attendance: setAttendance,
      salaries: setSalaries,
      salaryPayments: setSalaryPayments
    };
  }, []);

  // Sync data across tabs (Real-time simulation)
  useEffect(() => {
    const handleStorageChange = (e) => {
      if (!e.key || !currentUser || e.newValue === e.oldValue) return; // Prevent local loop

      const keys = ['customers', 'vehicles', 'repairs', 'inventory', 'staff', 'appointments', 'notifications', 'messages', 'groups', 'trackers', 'invoices', 'adminPaymentDetails', 'mechanicPaymentDetails', 'bonuses', 'billingSettings', 'activityLogs', 'materialRequests', 'attendance', 'salaries', 'salaryPayments'];
      keys.forEach(k => {
        if (e.key === userPrefix + k) {
          const setterMap = getSetterMap();
          if (setterMap[k]) {
            try {
              if (k === 'billingSettings') {
                const val = JSON.parse(e.newValue || '[{}]');
                setterMap[k](Array.isArray(val) ? val[0] : val);
              } else {
                const parsedData = JSON.parse(e.newValue || '[]');
                const normalized = ensureEntityArray(parsedData, k);
                if (normalized.length === 0 && parsedData != null && !Array.isArray(parsedData)) {
                  console.error(`${DIAG} Cross-tab sync rejected non-array for ${k}`);
                }
                if (k === 'trackers') {
                  console.log("[DEBUG Sync] Received storage event for trackers. Updating state to:", normalized);
                }
                setterMap[k](normalized);
              }
            } catch (err) {
              console.warn(`[Sync] Failed to parse cross-tab data for ${k}`);
            }
          }
        }
      });

      if (e.key === 'garage_language') {
        setLanguage(e.newValue || 'en');
      }

      if (e.key === 'garage_internal_comms') {
        try {
          const parsed = JSON.parse(e.newValue || '[]');
          setInternalMessages(ensureEntityArray(parsed, 'internalMessages'));
        } catch (err) { }
      }

      // Real-time Chat Signals (Typing, Seen, Presence)
      if (e.key === 'garage_realtime_signal' && e.newValue) {
        try {
          const signal = JSON.parse(e.newValue);
          if (blockedUsers.includes(String(signal.from))) return; // Ignore blocked users

          if (signal.type === 'TYPING' && signal.to === currentUser?.id) {
            setTypingStatus(prev => ({
              ...prev,
              [signal.from]: { isTyping: signal.value, senderName: signal.senderName, timestamp: Date.now() }
            }));
            if (signal.value) {
              setTimeout(() => {
                setTypingStatus(prev => {
                  const current = prev[signal.from];
                  if (current && Date.now() - current.timestamp >= 4500) {
                    const newState = { ...prev };
                    delete newState[signal.from];
                    return newState;
                  }
                  return prev;
                });
              }, 5000);
            }
          }
          if (signal.type === 'SEEN') {
            console.log(`${DIAG} SEEN Signal Received:`, signal);
            const isTargetedToMe = signal.isGroup
              ? groups.some(g => String(g.id) === String(signal.to))
              : signal.to === currentUser?.id;

            if (isTargetedToMe) {
              setMessages(prev => {
                let changed = false;
                const newList = prev.map(m => {
                  const belongsToConv = signal.isGroup
                    ? String(m.recipientId) === String(signal.to)
                    : (m.senderId === currentUser.id && m.recipientId === signal.from);

                  const isMyMessageSeenByOther = belongsToConv && m.senderId === currentUser.id && m.status !== 'seen';

                  if (isMyMessageSeenByOther) {
                    changed = true;
                    return { ...m, status: 'seen', read: true, seen_at: signal.time };
                  }
                  return m;
                });
                if (changed) console.log(`${DIAG} Updated messages to SEEN via localStorage signal`);
                return newList;
              });
            }
          }
          if (signal.type === 'MARK_READ_SIGNAL') {
            const { fromId, toId, isGroup } = signal;
            setMessages(prev => prev.map(m => {
              const matchesRecipient = isGroup ? String(m.recipientId) === String(toId) : (String(m.senderId) === String(toId) && String(m.recipientId) === String(fromId));
              if (matchesRecipient && String(m.senderId) !== String(fromId) && m.status !== 'seen') {
                return { ...m, status: 'seen', read: true, seen_at: new Date().toISOString() };
              }
              return m;
            }));
          }
          if (signal.type === 'PRESENCE') {
            setUserPresence(prev => ({
              ...prev,
              [signal.from]: { online: true, lastSeen: signal.time }
            }));
          }
          if (signal.type === 'OFFLINE') {
            setUserPresence(prev => ({
              ...prev,
              [signal.from]: { online: false, lastSeen: signal.time }
            }));
          }
          if (
            signal.type === 'NOTIFICATION' &&
            (signal.to === 'ALL' || signal.to === currentUser?.id) &&
            (!signal.garageId || !currentUser?.garageId || String(signal.garageId) === String(currentUser.garageId))
          ) {
            showToast(signal.message, signal.notifType || 'info', signal.link || '/live-tracking');
            // Play a standard alert sound for urgent requests
            if (signal.notifType === 'danger') {
              try {
                const AudioCtxClass = window.AudioContext || window.webkitAudioContext;
                if (!AudioCtxClass) return;
                const audioCtx = new AudioCtxClass();
                const oscillator = audioCtx.createOscillator();
                const gainNode = audioCtx.createGain();
                oscillator.connect(gainNode);
                gainNode.connect(audioCtx.destination);
                oscillator.type = 'sine';
                oscillator.frequency.setValueAtTime(880, audioCtx.currentTime); // A5
                gainNode.gain.setValueAtTime(0.1, audioCtx.currentTime);
                oscillator.start();
                oscillator.stop(audioCtx.currentTime + 0.5);
              } catch (e) {
                console.warn("Audio alert failed", e);
              }
            }
          }

          // --- Group Call Signaling ---
          if (signal.type === 'GROUP_CALL_STARTED') {
            setGroupCalls(prev => ({
              ...prev,
              [signal.groupId]: {
                type: signal.callType,
                startTime: signal.startTime,
                participants: signal.participants || [signal.from],
                activeSpeakers: []
              }
            }));
            addNotification(
              `Group Call started in ${signal.groupName}`,
              'info',
              'ALL',
              `/chat/${signal.groupId}`,
              signal.from
            );
          }

          if (signal.type === 'GROUP_CALL_JOINED') {
            setGroupCalls(prev => {
              const call = prev[signal.groupId];
              if (!call) return prev;
              if (call.participants.includes(signal.from)) return prev;
              return {
                ...prev,
                [signal.groupId]: {
                  ...call,
                  participants: [...call.participants, signal.from]
                }
              };
            });
          }

          if (signal.type === 'GROUP_CALL_LEFT') {
            setGroupCalls(prev => {
              const call = prev[signal.groupId];
              if (!call) return prev;
              const newParticipants = call.participants.filter(p => p !== signal.from);
              if (newParticipants.length === 0) {
                const newState = { ...prev };
                delete newState[signal.groupId];
                return newState;
              }
              return {
                ...prev,
                [signal.groupId]: { ...call, participants: newParticipants }
              };
            });
          }

          if (signal.type === 'GROUP_MODERATION' && signal.targetId === currentUser?.id) {
            if (signal.action === 'MUTE') {
              showToast("You have been muted by an admin", "warning");
              // Logic to actually mute local track will be in the hook/overlay
            }
            if (signal.action === 'KICK') {
              showToast("You have been removed from the call", "danger");
              leaveGroupCall(signal.groupId);
            }
          }

        } catch (err) { }
      }

      // Forced Sync Signal from bypassing batching
      if (e.key === 'garage_force_sync' && e.newValue) {
        try {
          const sync = JSON.parse(e.newValue);
          if (sync.collection) {
            const raw = localStorage.getItem(userPrefix + sync.collection);
            const setterMap = getSetterMap();
            if (raw && setterMap[sync.collection]) {
              console.log(`[DEBUG Sync] FORCED SYNC applied to ${sync.collection}`);
              try {
                setterMap[sync.collection](ensureEntityArray(JSON.parse(raw), sync.collection));
              } catch (fe) {
                console.error(`${DIAG} Forced sync failed`, fe);
              }
            }
          }
        } catch (e) {
          console.error('Forced sync parse error', e);
        }
      }
    };

    window.addEventListener('storage', handleStorageChange);

    // Broadcast Presence
    if (currentUser) {
      localStorage.setItem('garage_realtime_signal', JSON.stringify({ type: 'PRESENCE', from: currentUser.id, time: Date.now() }));

      // Cleanup offline signal
      const handleUnload = () => {
        localStorage.setItem('garage_realtime_signal', JSON.stringify({ type: 'OFFLINE', from: currentUser.id, time: Date.now() }));
      };
      window.addEventListener('beforeunload', handleUnload);
      window.addEventListener('unload', handleUnload); // Fallback
      return () => {
        window.removeEventListener('storage', handleStorageChange);
        window.removeEventListener('beforeunload', handleUnload);
        window.removeEventListener('unload', handleUnload);
      };
    }

    return () => window.removeEventListener('storage', handleStorageChange);
  }, [userPrefix, currentUser]);

  // Broadcast Channel Listener
  useEffect(() => {
    const handleBroadcast = (event) => {
      const { type, collection, data, id, updates, ownerId: senderOwnerId } = event.data;

      // Security: Only sync data from the same garage (ownerId)
      // Exception: Allow trackers to sync even if sender ownerId is missing (Guest requests)
      const isRoadsideSync = collection === 'trackers';
      if (senderOwnerId && currentUser?.ownerId && senderOwnerId !== currentUser.ownerId && !isRoadsideSync) {
        console.log(`[Sync] Ignored ${type} for ${collection} due to ownerId mismatch: ${senderOwnerId} vs ${currentUser.ownerId}`);
        return;
      }

      const setterMap = getSetterMap();
      if (!setterMap[collection]) return;

      if (type === 'ADD') {
        if (!data || typeof data !== 'object') {
          console.error(`${DIAG} Broadcast ADD ignored: invalid payload for ${collection}`, data);
          return;
        }

        if (collection === 'messages' && data.type && data.type !== 'text' && !data.fileData) {
          // Media message received without fileData — fetch from shared IndexedDB
          // Retry logic to handle race condition where message arrives before IDB save completes
          const fetchMediaWithRetry = async (id, retries = 5) => {
            for (let i = 0; i < retries; i++) {
              const mediaData = await getMedia(id);
              if (mediaData) return mediaData;
              await new Promise(r => setTimeout(r, 200 * (i + 1))); // Exponential backoff
            }
            return null;
          };

          fetchMediaWithRetry(data.id).then(mediaData => {
            const msgWithMedia = mediaData ? { ...data, fileData: mediaData } : data;
            setterMap[collection](prev => {
              const list = ensureEntityArray(prev, collection);
              if (list.some(item => String(item?.id) === String(msgWithMedia.id))) {
                // Update existing if found
                return list.map(item => String(item?.id) === String(msgWithMedia.id) ? msgWithMedia : item);
              }
              return [...list, msgWithMedia];
            });
          }).catch(() => {
            setterMap[collection](prev => {
              const list = ensureEntityArray(prev, collection);
              if (list.some(item => String(item?.id) === String(data.id))) return list;
              return [...list, data];
            });
          });
        } else {
          setterMap[collection](prev => {
            const list = ensureEntityArray(prev, collection);
            if (list.some(item => String(item?.id) === String(data.id))) return list;
            return [...list, data];
          });
        }

        // --- NEW: Trigger notification for Recipient ---
        if (collection === 'messages') {
          const isTargetedToMe = String(data?.recipientId) === String(currentUser?.id);
          const isInMyGroup = groups.some(g => String(g.id) === String(data?.recipientId) && g.members?.includes(currentUser?.id));

          if (isTargetedToMe || isInMyGroup) {
            // Only notify if not from me (might happen in groups)
            if (String(data.senderId) !== String(currentUser?.id)) {
              // Send DELIVERED signal back to sender
              syncChannel.postMessage({
                type: 'STATUS_UPDATE',
                collection: 'messages',
                id: data.id,
                updates: { status: 'delivered', time: new Date().toISOString() },
                ownerId: currentUser?.ownerId
              });

              let notifText = '';
              if (data.type === 'audio') notifText = `🎤 ${data.senderName} sent a voice message`;
              else if (data.type === 'image') notifText = `📷 ${data.senderName} sent a photo`;
              else if (data.type === 'video') notifText = `🎥 ${data.senderName} sent a video`;
              else notifText = `${data.senderName}: ${data.text?.substring(0, 30)}${data.text?.length > 30 ? '...' : ''}`;

              // senderId for notification should be the person TO CLEAR (sender or group)
              const clearId = isInMyGroup ? data.recipientId : data.senderId;
              addNotification(notifText, 'message', clearId, '/dashboard', clearId);
            }
          }
        }
      } else if (type === 'UPDATE') {
        setterMap[collection](prev => {
          const list = ensureEntityArray(prev, collection);
          return list.map(item =>
            String(item?.id) === String(id) ? { ...item, ...(updates && typeof updates === 'object' ? updates : {}) } : item
          );
        });
      } else if (type === 'REFRESH') {
        // Full collection refresh
        const raw = localStorage.getItem(userPrefix + collection);
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            setterMap[collection](ensureEntityArray(parsed, collection));
          } catch (parseErr) {
            console.error(`${DIAG} Broadcast REFRESH parse failed for ${collection}`, parseErr);
          }
        }
      } else if (type === 'STATUS_UPDATE' && collection === 'messages') {
        const statusOrder = { sending: 0, sent: 1, delivered: 2, seen: 3 };
        setterMap[collection](prev => {
          const list = ensureEntityArray(prev, collection);
          const newStatusVal = statusOrder[updates.status] ?? -1;

          if (id) {
            return list.map(item => {
              if (String(item.id) !== String(id)) return item;
              const currentStatusVal = statusOrder[item.status] ?? -1;
              if (newStatusVal <= currentStatusVal) return item;
              console.log(`${DIAG} Status Transition [${item.id}]: ${item.status} -> ${updates.status}`);
              return { ...item, status: updates.status, read: updates.status === 'seen', seen_at: updates.status === 'seen' ? (updates.time || new Date().toISOString()) : item.seen_at };
            });
          } else if (updates.senderId && updates.recipientId) {
            let updatedCount = 0;
            const newList = list.map(item => {
              const matchesContact = updates.isGroup
                ? String(item.recipientId) === String(updates.senderId)
                : (String(item.senderId) === String(updates.senderId) && String(item.recipientId) === String(updates.recipientId)) ||
                (String(item.senderId) === String(updates.recipientId) && String(item.recipientId) === String(updates.senderId));

              if (!matchesContact) return item;

              const isTargetOfAction = updates.isGroup
                ? (String(item.senderId) !== String(updates.userId))
                : (String(item.recipientId) === String(updates.userId || updates.senderId));

              if (!isTargetOfAction && updates.status === 'seen') return item;

              const currentStatusVal = statusOrder[item.status] ?? -1;
              if (newStatusVal <= currentStatusVal) return item;
              updatedCount++;
              return { ...item, status: updates.status, read: updates.status === 'seen', seen_at: updates.status === 'seen' ? (updates.time || new Date().toISOString()) : item.seen_at };
            });
            if (updatedCount > 0) console.log(`${DIAG} Bulk Status Transition: ${updatedCount} messages to ${updates.status}`);
            return newList;
          }
          return list;
        });
      }

      // Automatically acknowledge delivery for messages sent to me or my groups
      if (type === 'ADD' && collection === 'messages') {
        const isTargetedToMe = String(data?.recipientId) === String(currentUser?.id);
        const isGroupIMemberOf = groups.some(g => String(g.id) === String(data?.recipientId) && g.members?.includes(currentUser?.id));

        if ((isTargetedToMe || isGroupIMemberOf) && String(data.senderId) !== String(currentUser?.id)) {
          setTimeout(() => {
            syncChannel.postMessage({
              type: 'STATUS_UPDATE',
              collection: 'messages',
              id: data.id,
              updates: { status: 'delivered' },
              ownerId: currentUser?.ownerId
            });
          }, 800);
        }
      }
    };

    syncChannel.onmessage = handleBroadcast;
  }, [syncChannel, currentUser?.ownerId, userPrefix, getSetterMap]);

  useEffect(() => { localStorage.setItem('garage_language', language); }, [language]);

  useEffect(() => {
    localStorage.setItem('garage_darkMode', darkMode);
    if (darkMode) {
      document.body.classList.add('dark-theme');
    } else {
      document.body.classList.remove('dark-theme');
    }
  }, [darkMode]);

  const logActivity = useCallback((action, details) => {
    if (!currentUser) return;
    const newLog = {
      id: `log_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      timestamp: new Date().toISOString(),
      userId: currentUser.id,
      userName: currentUser.name,
      userRole: currentUser.role,
      action,
      details
    };
    setActivityLogs(prev => [newLog, ...prev].slice(0, 500)); // Keep last 500 logs
  }, [currentUser]);

  const addNotification = useCallback((message, type = 'info', recipientId = null, link = null, senderId = null) => {
    setNotifications(prev => {
      // Deduplication: Don't add if same message to same recipient was added in last 5 seconds
      const isDuplicate = prev.some(n =>
        n.message === message &&
        String(n.recipientId) === String(recipientId) &&
        (Date.now() - new Date(n.time).getTime() < 5000)
      );
      if (isDuplicate) return prev;

      const newNotif = {
        id: `n${Date.now()}`,
        message,
        type,
        recipientId: recipientId ? String(recipientId) : null,
        garageId: currentUser?.garageId ? String(currentUser.garageId) : null,
        time: new Date().toISOString(),
        read: false,
        link,
        senderId: senderId ? String(senderId) : null
      };

      // Real-time broadcast for notification toast
      if (type !== 'message') {
        localStorage.setItem('garage_realtime_signal', JSON.stringify({
          type: 'NOTIFICATION',
          to: recipientId ? String(recipientId) : 'ALL',
          garageId: currentUser?.garageId ? String(currentUser.garageId) : null,
          message,
          notifType: type,
          link,
          time: Date.now()
        }));
      }

      return [newNotif, ...prev];
    });
  }, [currentUser?.garageId, showToast]);

  const handleRepairStatusChange = useCallback((repair, newStatus, mId) => {
    if (!repair || typeof repair !== 'object') {
      console.warn(`${DIAG} handleRepairStatusChange: invalid repair`, repair);
      return;
    }
    const vlist = ensureEntityArray(vehicles, 'vehicles');
    const vehicle = vlist.find(v => v && (v.id === repair.id || v.id === repair.vehicleId)); // Robust matching
    const ownerId = vehicle?.customerId;
    const vehicleName = vehicle ? `${vehicle.year} ${vehicle.make} ${vehicle.model}` : 'Vehicle';
    const link = '/repairs';

    if (mId) {
      if (newStatus !== 'completed') {
        addNotification(`${t('newJobAssigned')}: ${vehicleName}`, 'info', mId, link);
      }
    }

    const staffList = ensureEntityArray(staff, 'staff');

    if (newStatus === 'in-progress') {
      if (ownerId) addNotification(`${t('repairInProgress')}: ${vehicleName}`, 'success', ownerId, link);

      const admins = staffList.filter(s => s.role === 'admin');
      const notifyIds = new Set(
        [...admins.map(a => a?.id).filter(Boolean), currentUser?.ownerId].map(v => (v != null ? String(v) : '')).filter(Boolean)
      );

      notifyIds.forEach(id => {
        if (id && id !== String(mId ?? '')) {
          addNotification(`Job Accepted by Mechanic: ${vehicleName}`, 'info', id, link);
        }
      });
    } else if (newStatus === 'completed') {
      if (ownerId) addNotification(`🎉 ${t('repairCompleted')}: ${vehicleName}`, 'success', ownerId, link);

      const admins = staffList.filter(s => s.role === 'admin');
      const notifyIds = new Set(
        [...admins.map(a => a?.id).filter(Boolean), currentUser?.ownerId].map(v => (v != null ? String(v) : '')).filter(Boolean)
      );

      notifyIds.forEach(id => {
        if (id) addNotification(`✅ Repair Completed: ${vehicleName}`, 'success', id, link);
      });
    }
  }, [vehicles, staff, currentUser?.ownerId, t, addNotification]);

  const updateItem = useCallback(async (collectionName, id, newData) => {
    const setterMap = getSetterMap();
    if (!setterMap[collectionName]) {
      console.error(`${DIAG} updateItem: unknown collection "${collectionName}"`);
      return;
    }
    if (id == null || id === '') {
      console.error(`${DIAG} updateItem: invalid id for ${collectionName}`);
      return;
    }
    if (!newData || typeof newData !== 'object' || Array.isArray(newData)) {
      console.error(`${DIAG} updateItem: newData must be a plain object`, newData);
      return;
    }


    // Security Check: Role-Based Access Control
    const permissions = currentUser?.permissions || [];
    const isManagerOrAdmin = permissions.includes('all') || permissions.includes('repairs_manage');

    // Allow mechanics to update status even without repairs_manage if they have repairs_view
    const isMechanicWithView = currentUser?.role === 'mechanic' && permissions.includes('repairs_view');

    if (collectionName === 'repairs' && !isManagerOrAdmin && !isMechanicWithView) {
      console.error(`${DIAG} Security Denied: Role "${currentUser?.role}" cannot update repairs.`);
      showToast(t("securityDeniedRepairUpdate"), 'danger');
      return;
    }

    try {
      let finalUpdates = { ...newData };

      // API synchronization for backend
      let prevMaterialRequestSnapshot = null;
      if (collectionName === 'materialRequests') {
        setMaterialRequests(prev => {
          const list = ensureEntityArray(prev, 'materialRequests');
          prevMaterialRequestSnapshot = list.find(item => item && String(item.id) === String(id)) || null;
          if (!prevMaterialRequestSnapshot) return list;
          return list.map(item => (item && String(item.id) === String(id) ? { ...item, ...finalUpdates } : item));
        });
      }

      if (currentUser && ['customers', 'vehicles', 'repairs', 'inventory', 'materialRequests', 'appointments', 'bonuses', 'paymentAccounts', 'mechanicPaymentDetails'].includes(collectionName)) {
        setIsSyncing(true);
        try {
          let response;
          if (collectionName === 'customers') {
            response = await api.updateCustomer(id, {
              name: newData.name,
              phone: newData.phone,
              email: newData.email,
              address: newData.address,
              password: newData.password
            });
          } else if (collectionName === 'vehicles') {
            response = await api.updateVehicle(id, {
              customerId: newData.customerId,
              plateNumber: newData.plate,
              make: newData.make,
              model: newData.model,
              year: newData.year,
              vin: newData.vin,
              color: newData.color,
              type: newData.type,
              regionName: newData.regionName,
              regionAbbreviation: newData.regionAbbreviation,
              regionCode: newData.regionCode,
              amharicLetters: newData.amharicLetters,
              vehicleNumber: newData.vehicleNumber
            });
          } else if (collectionName === 'repairs') {
            const repairPayload = {};
            if (newData.vehicleId !== undefined) repairPayload.vehicleId = newData.vehicleId;
            if (newData.mechanicId !== undefined) repairPayload.mechanicId = newData.mechanicId;
            if (newData.notes !== undefined || newData.description !== undefined) {
              repairPayload.description = newData.notes !== undefined ? newData.notes : newData.description;
            }
            if (newData.laborCost !== undefined) repairPayload.laborCost = parseFloat(newData.laborCost || 0);
            if (newData.mileage !== undefined) repairPayload.mileage = newData.mileage;
            if (newData.status !== undefined) repairPayload.status = newData.status;
            if (newData.parts !== undefined) repairPayload.parts = newData.parts;
            if (newData.assignmentStatus !== undefined) repairPayload.assignmentStatus = newData.assignmentStatus;
            if (newData.declineReason !== undefined) repairPayload.declineReason = newData.declineReason;
            if (newData.declineVoice !== undefined) repairPayload.declineVoice = newData.declineVoice;
            if (newData.completionNotes !== undefined) repairPayload.completionNotes = newData.completionNotes;

            response = await api.updateRepair(id, repairPayload);
          } else if (collectionName === 'inventory') {
            const currentItem = inventory.find(i => String(i.id) === String(id)) || {};
            response = await api.updateInventoryItem(id, {
              partName: newData.name !== undefined ? newData.name : (currentItem.name || currentItem.partName),
              quantity: newData.quantity !== undefined ? parseInt(newData.quantity) : currentItem.quantity,
              price: newData.price !== undefined ? parseFloat(newData.price) : currentItem.price,
              minStock: newData.threshold !== undefined ? parseInt(newData.threshold) : (currentItem.threshold !== undefined ? currentItem.threshold : currentItem.minStock),
              category: newData.category !== undefined ? newData.category : currentItem.category,
              managerId: newData.managerId !== undefined ? newData.managerId : currentItem.managerId,
              image: newData.image !== undefined ? newData.image : currentItem.image
            });
          } else if (collectionName === 'materialRequests') {
            const currentItem = materialRequests.find(m => String(m.id) === String(id)) || {};
            response = await api.updateMaterialRequest(id, {
              status: newData.status !== undefined ? newData.status : currentItem.status,
              approvedQty: newData.approvedQty !== undefined ? parseInt(newData.approvedQty) : currentItem.approvedQty,
              notes: newData.notes !== undefined ? newData.notes : currentItem.notes
            });
          } else if (collectionName === 'appointments') {
            const apptPayload = {};
            if (newData.vehicleId !== undefined) apptPayload.vehicleId = newData.vehicleId;
            if (newData.customerId !== undefined) apptPayload.customerId = newData.customerId;
            if (newData.date !== undefined) apptPayload.date = newData.date;
            if (newData.time !== undefined) apptPayload.time = newData.time;
            if (newData.reason !== undefined || newData.type !== undefined) {
              apptPayload.reason = newData.reason !== undefined ? newData.reason : newData.type;
            }
            if (newData.status !== undefined) apptPayload.status = newData.status;
            response = await api.updateAppointment(id, apptPayload);
          } else if (collectionName === 'bonuses') {
            response = await api.updateBonusStatus(id, newData.status);
          } else if (collectionName === 'paymentAccounts' || collectionName === 'mechanicPaymentDetails') {
            response = await api.updatePaymentAccount(id, newData);
          }

          if (response) {
            if (collectionName === 'inventory') {
              response.name = response.partName || response.name;
              response.threshold = response.minStock !== undefined ? response.minStock : response.threshold;
              if (!response.image && newData.image) response.image = newData.image;
              if (!response.managerId && newData.managerId) response.managerId = newData.managerId;
            } else if (collectionName === 'materialRequests') {
              response.requestedQty = response.requestedQty || response.quantity;
              if (newData.status === 'picked-up') {
                api.getInventory().then(inv => {
                  if (Array.isArray(inv)) {
                    setInventory(inv.map(item => ({
                      ...item,
                      name: item.partName || item.name || '',
                      threshold: item.minStock !== undefined ? item.minStock : (item.threshold ?? 5)
                    })));
                  }
                }).catch(err => console.error("Error refreshing inventory on pickup:", err));
                api.getRepairs().then(rep => {
                  if (Array.isArray(rep)) {
                    setRepairs(rep.map(item => ({
                      ...item,
                      notes: item.description || item.notes || '',
                      dateIn: item.entryDate ? item.entryDate.split('T')[0] : (item.dateIn || '')
                    })));
                  }
                }).catch(err => console.error("Error refreshing repairs on pickup:", err));
              }
            }
            finalUpdates = { ...finalUpdates, ...response };
            if (response.plateNumber && !response.plate) {
              finalUpdates.plate = response.plateNumber;
            }
            if (collectionName === 'appointments') {
              finalUpdates.reason = response.type || finalUpdates.reason || '';
              finalUpdates.customerName = response.customer?.name || finalUpdates.customerName || '';
              if (response.vehicle) {
                finalUpdates.vehicle = { ...response.vehicle, plate: response.vehicle.plate || response.vehicle.plateNumber || '' };
              }
            }
            if (collectionName === 'repairs') {
              finalUpdates.notes = response.description || finalUpdates.notes || '';
              if (response.entryDate) {
                finalUpdates.dateIn = response.entryDate.split('T')[0];
              }
              if (newData.status === 'completed') {
                api.getMaterialRequests().then(mr => {
                  setMaterialRequests(mr || []);
                }).catch(err => console.error("Error refreshing material requests on completion:", err));
              }
            }
          }
        } catch (apiErr) {
          if (collectionName === 'materialRequests' && prevMaterialRequestSnapshot) {
            setMaterialRequests(prev => {
              const list = ensureEntityArray(prev, 'materialRequests');
              return list.map(item => (item && String(item.id) === String(id) ? prevMaterialRequestSnapshot : item));
            });
          }
          console.error(`[API Update Error] Failed to update ${collectionName}`, apiErr);
          showToast(t("failedToSyncDatabase") + ": " + apiErr.message, 'danger');
          return;
        } finally {
          setIsSyncing(false);
        }
      }

      // Intercept assignment or status changes for notifications
      if (collectionName === 'repairs') {
        const oldRepair = repairs.find(r => r && String(r.id) === String(id));
        if (oldRepair) {
          const isStatusChange = finalUpdates.status && finalUpdates.status !== oldRepair.status;
          const isMechanicAssignment = finalUpdates.mechanicId && finalUpdates.mechanicId !== oldRepair.mechanicId;

          if (isStatusChange || isMechanicAssignment) {
            handleRepairStatusChange(
              { ...oldRepair, ...finalUpdates },
              finalUpdates.status || oldRepair.status,
              finalUpdates.mechanicId || oldRepair.mechanicId
            );
          }

          // Sync with Live Tracker if it's a roadside job
          if (oldRepair.isRoadside || finalUpdates.isRoadside) {
            setActiveTrackers(prev => {
              const list = ensureEntityArray(prev, 'trackers');
              return list.map(t => {
                if (t && String(t.repairId) === String(id)) {
                  return {
                    ...t,
                    mechanicId: finalUpdates.mechanicId !== undefined ? finalUpdates.mechanicId : t.mechanicId,
                    status: (isMechanicAssignment && finalUpdates.mechanicId) ? 'assigned' : t.status
                  };
                }
                return t;
              });
            });
          }
        }
      }

      // Map plateNumber to plate for frontend consistency
      if (collectionName === 'vehicles' && finalUpdates.plateNumber && !finalUpdates.plate) {
        finalUpdates.plate = finalUpdates.plateNumber;
      }

      setterMap[collectionName](prev => {
        const list = ensureEntityArray(prev, collectionName);
        const idx = list.findIndex(item => item && String(item.id) === String(id));
        if (idx === -1) {
          console.warn(`${DIAG} updateItem: no row with id "${id}" in ${collectionName}; state unchanged.`);
          return list;
        }
        return list.map(item => (item && String(item.id) === String(id) ? { ...item, ...finalUpdates } : item));
      });

      broadcastData({
        type: 'UPDATE',
        collection: collectionName,
        id: id,
        updates: finalUpdates,
        ownerId: currentUser?.ownerId
      });

      // Show success toast for key entity updates
      if (collectionName === 'customers') {
        showToast('Customer updated successfully!', 'success');
      } else if (collectionName === 'vehicles') {
        showToast('Vehicle updated successfully!', 'success');
      } else if (collectionName === 'repairs') {
        showToast('Repair order updated!', 'success');
      }

      // Log activity for significant updates
      if (['staff', 'repairs', 'inventory', 'billing', 'customers', 'vehicles'].includes(collectionName)) {
        logActivity(`Updated ${collectionName}`, `ID: ${id}`);
      }
    } catch (err) {
      console.error(`${DIAG} updateItem fatal error (${collectionName}, ${id})`, err);
    }
  }, [getSetterMap, repairs, handleRepairStatusChange, logActivity, syncChannel, currentUser, showToast, t]);

  const generateSequentialId = (collection) => {
    const list = ensureEntityArray(collection, 'idGeneration');
    const maxId = list.reduce((max, item) => {
      if (!item || item.id == null) return max;
      const num = parseInt(String(item.id).replace(/\D/g, '') || '0', 10);
      return Math.max(max, Number.isFinite(num) ? num : 0);
    }, 0);
    return String(maxId + 1).padStart(5, '0');
  };

  const addItem = useCallback(async (collectionName, item) => {
    const setterMap = getSetterMap();
    if (!setterMap[collectionName]) {
      console.error(`${DIAG} addItem: unknown collection "${collectionName}"`);
      return;
    }
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      console.error(`${DIAG} addItem: item must be a plain object`, item);
      return;
    }


    // Security Check: Role-Based Access Control
    const permissions = currentUser?.permissions || [];
    const isManagerOrAdmin = permissions.includes('all') || permissions.includes('repairs_manage') || ['admin', 'manager', 'receptionist', 'coder'].includes(currentUser?.role);

    if (collectionName === 'repairs' && !isManagerOrAdmin) {
      console.error(`${DIAG} Security Denied: Role "${currentUser?.role}" cannot create repairs.`);
      showToast(t("securityDeniedRepairCreate"), 'danger');
      return;
    }

    try {
      let finalItem = { ...item };

      // API synchronization for backend
      if (currentUser && ['customers', 'vehicles', 'repairs', 'inventory', 'materialRequests', 'appointments', 'bonuses', 'paymentAccounts', 'mechanicPaymentDetails'].includes(collectionName)) {
        setIsSyncing(true);
        try {
          let response;
          if (collectionName === 'customers') {
            response = await api.createCustomer({
              name: item.name,
              phone: item.phone,
              email: item.email || '',
              address: item.address || '',
              password: item.password || 'cust123'
            });
          } else if (collectionName === 'vehicles') {
            response = await api.createVehicle({
              customerId: item.customerId,
              make: item.make || '',
              model: item.model,
              year: String(item.year),
              vin: item.vin || '',
              color: item.color || '',
              type: item.type || 'car',
              regionName: item.regionName,
              regionAbbreviation: item.regionAbbreviation,
              regionCode: item.regionCode,
              amharicLetters: item.amharicLetters,
              vehicleNumber: item.vehicleNumber
            });
          } else if (collectionName === 'repairs') {
            response = await api.createRepair({
              vehicleId: item.vehicleId,
              mechanicId: item.mechanicId,
              description: item.notes || item.description || '',
              laborCost: item.laborCost,
              mileage: item.mileage || '',
              parts: item.parts || []
            });
          } else if (collectionName === 'inventory') {
            response = await api.createInventoryItem({
              partName: item.name || item.partName,
              quantity: parseInt(item.quantity) || 0,
              price: parseFloat(item.price) || 0,
              minStock: parseInt(item.threshold !== undefined ? item.threshold : item.minStock) || 5,
              category: item.category || '',
              managerId: (item.managerId && item.managerId.trim()) ? item.managerId.trim() : null,
              image: item.image || null
            });
          } else if (collectionName === 'materialRequests') {
            response = await api.createMaterialRequest({
              partId: item.partId,
              repairId: item.repairId,
              managerId: item.managerId || null,
              requestedQty: parseInt(item.requestedQty || item.quantity || 1, 10),
              notes: item.notes || ''
            });
          } else if (collectionName === 'appointments') {
            response = await api.createAppointment({
              customerId: item.customerId,
              vehicleId: item.vehicleId,
              date: item.date,
              time: item.time,
              reason: item.reason ?? item.type ?? '',
              status: item.status
            });
          } else if (collectionName === 'bonuses') {
            response = await api.createBonus(item);
          } else if (collectionName === 'paymentAccounts' || collectionName === 'mechanicPaymentDetails') {
            response = await api.createPaymentAccount(item);
          }

          if (response) {
            if (collectionName === 'inventory') {
              response.name = response.partName || response.name;
              response.threshold = response.minStock !== undefined ? response.minStock : response.threshold;
              response.managerId = response.managerId || item.managerId || '';
              response.image = response.image || item.image || null;
            } else if (collectionName === 'materialRequests') {
              response.requestedQty = response.requestedQty || response.quantity;
            } else if (collectionName === 'mechanicPaymentDetails') {
              response.mechanicId = response.mechanicId || response.managerId || item.mechanicId || currentUser?.id;
            }
            finalItem = { ...finalItem, ...response };
            if (response.plateNumber && !response.plate) {
              finalItem.plate = response.plateNumber;
            }
            if (collectionName === 'appointments') {
              finalItem.reason = response.type || finalItem.reason || '';
              finalItem.customerName = response.customer?.name || finalItem.customerName || '';
              if (response.vehicle) {
                finalItem.vehicle = { ...response.vehicle, plate: response.vehicle.plate || response.vehicle.plateNumber || '' };
              }
            }
            if (collectionName === 'repairs') {
              finalItem.notes = response.description || finalItem.notes || '';
              if (response.entryDate) {
                finalItem.dateIn = response.entryDate.split('T')[0];
              }
            }
          }
        } catch (apiErr) {
          console.error(`[API Save Error] Failed to create ${collectionName}`, apiErr);
          showToast(t("failedToSyncDatabase") + ": " + apiErr.message, 'danger');
          return null;
        } finally {
          setIsSyncing(false);
        }
      } else {
        // Auto-generate sequential ID if not present
        if (!finalItem.id) {
          // Map collection names to their state variables
          const collectionMap = {
            customers, vehicles, repairs, inventory, staff, appointments,
            notifications, messages, groups, trackers: activeTrackers, invoices,
            adminPaymentDetails, mechanicPaymentDetails, bonuses,
            billingSettings: [billingSettings], activityLogs, materialRequests, attendance
          };

          const currentCollection = collectionMap[collectionName] || [];
          if (['attendance', 'activityLogs', 'messages', 'notifications'].includes(collectionName)) {
            finalItem.id = `${collectionName.slice(0, 3)}_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
          } else {
            finalItem.id = generateSequentialId(ensureEntityArray(currentCollection, collectionName));
          }
        }
      }

      // Map plateNumber to plate for frontend consistency
      if (collectionName === 'vehicles' && finalItem.plateNumber && !finalItem.plate) {
        finalItem.plate = finalItem.plateNumber;
      }

      // Intercept initial repair assignment
      if (collectionName === 'repairs' && finalItem.mechanicId && finalItem.status === 'pending') {
        handleRepairStatusChange(finalItem, 'pending', finalItem.mechanicId);
      }

      setterMap[collectionName](prev => {
        const list = ensureEntityArray(prev, collectionName);
        if (list.some(row => row && String(row.id) === String(finalItem.id))) {
          console.warn(`${DIAG} addItem: duplicate id "${finalItem.id}" in ${collectionName}; merge-update instead.`);
          return list.map(row => (row && String(row.id) === String(finalItem.id) ? { ...row, ...finalItem } : row));
        }
        return [...list, finalItem];
      });

      broadcastData({
        type: 'ADD',
        collection: collectionName,
        data: finalItem,
        ownerId: currentUser?.ownerId
      });

      // URGENT: Roadside Assistance Signal for real-time dashboard notification
      if (collectionName === 'trackers' && finalItem.status === 'pending') {
        localStorage.setItem('garage_realtime_signal', JSON.stringify({
          type: 'NOTIFICATION',
          to: 'ALL',
          message: `🚨 URGENT: New Roadside Assistance Request!`,
          notifType: 'danger',
          time: Date.now()
        }));
      }

      // Show success toast for key entities
      if (collectionName === 'customers') {
        showToast('Customer saved successfully!', 'success');
      } else if (collectionName === 'vehicles') {
        showToast('Vehicle registered successfully!', 'success');
      } else if (collectionName === 'repairs') {
        showToast('Repair order created!', 'success');
      }

      // Log activity
      if (['staff', 'repairs', 'inventory', 'customers', 'vehicles'].includes(collectionName)) {
        logActivity(`Added ${collectionName}`, `ID: ${finalItem.id}, Name: ${finalItem.name || finalItem.plate || ''}`);
      }
      return finalItem;
    } catch (err) {
      console.error(`${DIAG} addItem fatal error (${collectionName})`, err);
      return null;
    }
  }, [
    getSetterMap, repairs, customers, staff, inventory, vehicles, appointments,
    notifications, messages, groups, activeTrackers, invoices, adminPaymentDetails,
    mechanicPaymentDetails, bonuses, billingSettings, activityLogs, materialRequests,
    handleRepairStatusChange, logActivity, syncChannel, currentUser, showToast, t
  ]);

  const deleteItem = useCallback(async (collectionName, id) => {
    const setterMap = getSetterMap();
    if (!setterMap[collectionName]) {
      console.error(`${DIAG} deleteItem: unknown collection "${collectionName}"`);
      return;
    }
    if (id == null || id === '') {
      console.error(`${DIAG} deleteItem: invalid id`);
      return;
    }

    // Security Check: Role-Based Access Control
    const permissions = currentUser?.permissions || [];
    const isManagerOrAdmin = permissions.includes('all') || permissions.includes('repairs_manage');

    if (collectionName === 'repairs' && !isManagerOrAdmin) {
      console.error(`${DIAG} Security Denied: Role "${currentUser?.role}" cannot delete repairs.`);
      showToast(t("securityDeniedRepairDelete"), 'danger');
      return;
    }

    try {
      if (currentUser && ['customers', 'vehicles', 'repairs', 'inventory', 'materialRequests', 'appointments', 'paymentAccounts', 'mechanicPaymentDetails'].includes(collectionName)) {
        setIsSyncing(true);
        try {
          if (collectionName === 'customers') {
            await api.deleteCustomer(id);
          } else if (collectionName === 'vehicles') {
            await api.deleteVehicle(id);
          } else if (collectionName === 'repairs') {
            await api.deleteRepair(id);
          } else if (collectionName === 'inventory') {
            await api.deleteInventoryItem(id);
          } else if (collectionName === 'materialRequests') {
            await api.deleteMaterialRequest(id);
          } else if (collectionName === 'appointments') {
            await api.deleteAppointment(id);
          } else if (collectionName === 'paymentAccounts' || collectionName === 'mechanicPaymentDetails') {
            await api.deletePaymentAccount(id);
          }
        } catch (apiErr) {
          console.error(`[API Delete Error] Failed to delete ${collectionName}`, apiErr);
          showToast(t("failedToSyncDatabase") + ": " + apiErr.message, 'danger');
          return;
        } finally {
          setIsSyncing(false);
        }
      }

      setterMap[collectionName](prev => ensureEntityArray(prev, collectionName).filter(item => item && String(item.id) !== String(id)));
      logActivity(`Deleted from ${collectionName}`, `ID: ${id}`);
    } catch (err) {
      console.error(`${DIAG} deleteItem failed`, err);
    }
  }, [getSetterMap, logActivity, currentUser, showToast, t]);

  const clearAllData = useCallback(() => {
    logDataOp('CLEAR_ALL_DATA', 'all', 'User requested data clear');
    const keys = ['customers', 'vehicles', 'repairs', 'inventory', 'staff', 'appointments', 'notifications', 'messages', 'trackers', 'materialRequests'];

    // Clear state
    setCustomers([]);
    setVehicles([]);
    setRepairs([]);
    setInventory([]);
    setStaff([]);
    setAppointments([]);
    setNotifications([]);
    setMessages([]);
    setActiveTrackers([]);
    setMaterialRequests([]);

    // Force clear from localStorage to bypass safeSave rejection
    keys.forEach(k => {
      localStorage.removeItem(userPrefix + k);
      localStorage.removeItem(userPrefix + k + '_backup');
    });

    // Briefly reset initialization to prevent immediately re-saving empty state if any effect is lingering
    setIsInitialLoadComplete(false);
    setTimeout(() => setIsInitialLoadComplete(true), 100);
  }, [logDataOp, userPrefix]);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
    localStorage.setItem(userPrefix + 'notifications', '[]');
  }, [userPrefix]);

  const markNotifRead = useCallback((id) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
  }, []);

  const markNotificationsReadForContact = useCallback((contactId) => {
    if (!currentUser || !contactId) return;
    setNotifications(prev => prev.filter(n =>
      !(n.type === 'message' && String(n.senderId) === String(contactId))
    ));
  }, [currentUser]);

  // BACKEND-LEVEL FILTERING (Simulating a secure API response)
  const backendFilteredInvoices = useMemo(() => {
    if (!currentUser) return [];
    const list = ensureEntityArray(invoices, 'invoices');

    return list.filter(inv => {
      // Legacy data migration for invoice_type
      const type = inv.invoice_type || (inv.materialRequestId ? 'inventory' : 'repair');

      if (currentUser.role === 'customer') {
        return inv.customerId === currentUser.id;
      }

      if (currentUser.role === 'admin' || currentUser.role === 'cashier') {
        return type === 'repair';
      }

      if (currentUser.role === 'inventoryManager' || currentUser.role === 'storekeeper') {
        return type === 'inventory' && String(inv.owner_id || inv.managerId) === String(currentUser.id);
      }

      // Default fallback for other roles (e.g. mechanic, coder)
      return true;
    });
  }, [invoices, currentUser]);

  const generateInvoice = useCallback(async (req, customer, part, vehicle) => {
    if (!currentUser || !req || !customer) return null;

    // STRICTOR IDEMPOTENCY: Prevent duplicate invoices for the same material request
    const existing = invoices.find(inv => String(inv.materialRequestId) === String(req.id));
    if (existing) {
      console.log(`[Billing] Invoice already exists for request ${req.id}. ID: ${existing.id}`);
      return existing;
    }

    // Determine line items: multi-item request or single part
    let items = [];
    if (Array.isArray(req.items) && req.items.length > 0) {
      items = req.items.map(it => ({
        description: it.name || it.partName || it.description || 'Material',
        quantity: parseInt(it.approvedQty ?? it.requestedQty ?? it.quantity ?? 1, 10),
        price: parseFloat(it.price || 0)
      }));
    } else {
      const qty = parseInt(req.approvedQty ?? req.requestedQty ?? 1, 10);
      const unitPrice = parseFloat(part?.price || req.partPrice || req.unitPrice || 0);
      items = [
        {
          description: part?.name || part?.partName || req.partName || 'Material',
          quantity: qty,
          price: unitPrice
        }
      ];
    }

    // Auto-calculate financial totals
    const subtotal = items.reduce((sum, item) => sum + (item.quantity * item.price), 0);
    const taxRate = parseFloat(billingSettings?.taxRate ?? 15);
    const tax = subtotal * (taxRate / 100);
    const discount = parseFloat(req.discount || 0);
    const total = subtotal + tax - discount;
    const formatCurrency = (val) => `${billingSettings?.currency || 'ETB'} ${Number(val || 0).toLocaleString()}`;

    const tempId = `INV-TEMP-${Date.now().toString().slice(-6)}`;
    const newInvoice = {
      id: tempId,
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      customerAddress: customer.address || '',
      vehicleId: vehicle?.id || null,
      vehicleInfo: vehicle ? `${vehicle.year || ''} ${vehicle.make || ''} ${vehicle.model || ''}`.trim() : 'N/A',
      vehiclePlate: vehicle ? vehicle.plate || vehicle.plateNumber || 'N/A' : 'N/A',
      date: new Date().toISOString().split('T')[0],
      dueDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().split('T')[0], // 3 days due
      items,
      partsList: items,
      laborCost: 0,
      partsCost: subtotal,
      subtotal,
      tax,
      taxRate,
      discount,
      total,
      status: 'unpaid',
      materialRequestId: req.id,
      repairId: req.repairId,
      mechanicId: req.mechanicId || (repairs.find(r => String(r.id) === String(req.repairId))?.mechanicId),
      mechanicName: ensureEntityArray(staff, 'staff').find(s => String(s.id) === String(req.mechanicId || repairs.find(r => String(r.id) === String(req.repairId))?.mechanicId))?.name || '',
      ownerId: currentUser.ownerId,
      owner_id: currentUser.id,
      invoice_type: 'inventory',
      managerId: currentUser.id,
      managerName: currentUser.name,
      createdAt: new Date().toISOString()
    };

    setInvoices(prev => [newInvoice, ...prev]);

    try {
      const created = await api.createInvoice({
        ...newInvoice,
        orderId: newInvoice.id
      });
      const finalInv = (created && created.id)
        ? { ...newInvoice, ...created, materialRequestId: created.materialRequestId || req.id, items: created.items || items }
        : newInvoice;

      if (created && created.id) {
        _setInvoices(prev => prev.map(inv => inv.id === tempId ? finalInv : inv));
      }

      addNotification(
        `${t('newInvoice')} #${finalInv.id}: ${formatCurrency(finalInv.total ?? total)}`,
        'info',
        customer.id,
        '/billing'
      );
      return finalInv;
    } catch (err) {
      console.error("[generateInvoice] API createInvoice failed:", err);
      _setInvoices(prev => prev.filter(inv => inv.id !== tempId));
      throw err;
    }
  }, [_setInvoices, setInvoices, currentUser, billingSettings, addNotification, t, repairs, invoices, staff]);

  const sendMessage = useCallback(async (recipientId, text, type = 'text', fileName = null, replyToId = null, id = null, thumbnail = null, status = null, metadata = null) => {
    if (!currentUser || !recipientId) return;
    if (type === 'text' && (!text || !text.trim())) return;

    if (blockedUsers.includes(String(recipientId))) {
      addNotification("You cannot message a blocked user", "warning");
      return;
    }

    try {
      const msgId = id || String(Date.now()) + Math.random().toString(36).substr(2, 9);
      const isMedia = type !== 'text';
      const rawBlob = metadata?.fileBlob || null;
      const onProgress = typeof metadata?.onProgress === 'function' ? metadata.onProgress : null;
      const cleanMetadata = metadata ? { ...metadata } : null;
      if (cleanMetadata) {
        delete cleanMetadata.fileBlob;
        delete cleanMetadata.onProgress;
      }

      const fileData = (isMedia && typeof text === 'string' && (text.startsWith('data:') || text.startsWith('blob:'))) ? text : null;
      const initialStatus = isMedia && (rawBlob || fileData) ? 'uploading' : 'sending';

      // ── Optimistic UI update (immediate) ─────────────────────────────
      const optimisticMsg = {
        id: msgId,
        senderId: String(currentUser.id),
        senderName: currentUser.name,
        recipientId: String(recipientId),
        text: fileData ? (fileName || type) : (text || ''),
        type,
        fileName: fileName || null,
        fileSize: rawBlob?.size || null,
        mimeType: rawBlob?.type || null,
        fileData,          // keep in memory for this tab so sender sees media while uploading
        thumbnail: type === 'video' ? (thumbnail || null) : null,
        replyToId: replyToId || null,
        time: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        status: initialStatus,
        read: false,
        deleted: false,
        edited: false,
        ...cleanMetadata
      };

      setMessages(prev => {
        const list = ensureEntityArray(prev, 'messages');
        const idx = list.findIndex(m => m.id === msgId);
        if (idx !== -1) return list.map(m => m.id === msgId ? { ...m, status: initialStatus, uploadError: null } : m);
        return [...list, optimisticMsg];
      });

      // Save media to IndexedDB in background (non-blocking) for offline/retry fallback
      if (fileData && !fileData.startsWith('blob:')) {
        saveMedia(msgId, fileData).catch(() => { });
      }

      // ── Upload file to backend persistent storage if it's media ───────
      let serverFileUrl = null;
      let uploadedMeta = {};
      if ((rawBlob || fileData) && type !== 'text') {
        try {
          let blob = rawBlob;
          if (!blob) {
            const fetchRes = await fetch(fileData);
            blob = await fetchRes.blob();
          }
          const mime = (blob.type || '').toLowerCase();
          let ext = 'bin';
          if (type === 'video') {
            ext = mime.includes('webm') ? 'webm' : mime.includes('quicktime') ? 'mov' : 'mp4';
          } else if (type === 'image') {
            ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : mime.includes('gif') ? 'gif' : 'jpg';
          } else {
            ext = mime.includes('mp4') || mime.includes('m4a') ? 'm4a'
              : mime.includes('ogg') ? 'ogg'
                : mime.includes('webm') ? 'webm'
                  : mime.includes('mpeg') ? 'mp3'
                    : 'webm';
          }
          const uploadName = fileName || `${type}_${msgId}.${ext}`;
          const form = new FormData();
          form.append('file', blob, uploadName);
          const uploadResult = await api.uploadMessageFile(form, onProgress);
          serverFileUrl = uploadResult?.fileUrl || null;
          if (!serverFileUrl) throw new Error('Server did not return a media URL');
          uploadedMeta = {
            fileName: uploadResult.fileName || uploadName,
            fileSize: uploadResult.fileSize || blob.size || null,
            mimeType: uploadResult.mimeType || mime || null
          };
          // Persist fileUrl on the optimistic message immediately before POST /api/messages
          setMessages(prev => prev.map(m => m.id === msgId ? {
            ...m,
            fileUrl: serverFileUrl,
            fileName: uploadedMeta.fileName || m.fileName,
            fileSize: uploadedMeta.fileSize || m.fileSize,
            mimeType: uploadedMeta.mimeType || m.mimeType,
            status: 'sending'
          } : m));
        } catch (uploadErr) {
          console.warn('[sendMessage] File upload failed:', uploadErr);
          setMessages(prev => prev.map(m => m.id === msgId ? { ...m, status: 'failed', uploadError: uploadErr?.message || 'Upload failed' } : m));
          addNotification(uploadErr?.message || 'Media upload failed. Tap Retry to try again.', 'danger');
          return false;
        }
      }

      // ── Group messages: local + cross-tab sync (no 1-to-1 User recipient) ─
      const isGroupTarget = groups.some(g => String(g.id) === String(recipientId));
      if (isGroupTarget) {
        setMessages(prev => prev.map(m => m.id === msgId ? { ...m, status: 'sent', fileUrl: serverFileUrl || m.fileUrl } : m));
        broadcastData({
          type: 'ADD',
          collection: 'messages',
          data: { ...optimisticMsg, status: 'sent', fileUrl: serverFileUrl || null, fileData: fileData?.length > 500000 ? null : fileData },
          ownerId: currentUser?.ownerId
        });
        return true;
      }

      // ── Persist to PostgreSQL (WebSocket fast-path for text, REST fallback) ──
      let serverMsg = null;
      const payload = {
        id: msgId,
        recipientId: String(recipientId),
        text: fileData ? (uploadedMeta.fileName || fileName || type) : (text?.trim() || ''),
        type,
        fileName: uploadedMeta.fileName || fileName || null,
        fileUrl: serverFileUrl,
        fileSize: uploadedMeta.fileSize || rawBlob?.size || null,
        mimeType: uploadedMeta.mimeType || rawBlob?.type || null,
        thumbnail: type === 'video' ? (thumbnail || null) : null,
        replyToId: replyToId || null,
        metadata: cleanMetadata || null,
        ...(type === 'audio' ? { waveform: cleanMetadata?.waveform || [], duration: cleanMetadata?.duration || null } : {})
      };

      const sendViaRest = async () => {
        try {
          const result = await api.sendMessage(payload);
          return result?.message || null;
        } catch (apiErr) {
          const isClientErr = /400|401|403|404|required|authorised|not found/i.test(apiErr?.message || '');
          if (!isClientErr) {
            await new Promise(r => setTimeout(r, 1200));
            const retryResult = await api.sendMessage(payload);
            return retryResult?.message || null;
          }
          throw apiErr;
        }
      };

      // Fast WebSocket path for text messages when socket is open
      if (type === 'text' && !serverFileUrl && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({
            type: 'send_message',
            id: msgId,
            recipientId: String(recipientId),
            text: text?.trim() || '',
            messageType: 'text',
            replyToId: replyToId || null,
            metadata: cleanMetadata || null
          }));

          // Fallback to REST if WS ack doesn't arrive within 4s
          const ackTimer = setTimeout(async () => {
            pendingAckTimersRef.current.delete(msgId);
            const current = messagesRef.current.find(m => m.id === msgId);
            if (current && current.status === 'sending') {
              try {
                const restMsg = await sendViaRest();
                if (restMsg) {
                  setMessages(prev => prev.map(m => m.id === msgId ? {
                    ...m,
                    ...restMsg,
                    senderId: String(restMsg.senderId || m.senderId),
                    recipientId: String(restMsg.recipientId || m.recipientId),
                    status: (m.status === 'delivered' || m.status === 'read' || m.status === 'seen') ? m.status : (restMsg.status || 'sent')
                  } : m));
                }
              } catch (e) {
                setMessages(prev => prev.map(m => m.id === msgId ? { ...m, status: 'failed' } : m));
              }
            }
          }, 4000);
          pendingAckTimersRef.current.set(msgId, ackTimer);

          return true;
        } catch (wsErr) {
          console.warn('[sendMessage] WS send failed, falling back to REST:', wsErr);
        }
      }

      try {
        serverMsg = await sendViaRest();
      } catch (apiErr) {
        console.warn('[sendMessage] Backend save failed:', apiErr);
        setMessages(prev => prev.map(m => m.id === msgId ? { ...m, status: 'failed' } : m));
        return false;
      }

      // ── Update optimistic message with server response ─────────────────
      if (serverMsg) {
        const resolvedUrl = serverMsg.fileUrl || serverFileUrl || null;
        setMessages(prev => prev.map(m => m.id === msgId ? {
          ...m,
          ...serverMsg,
          senderId: String(serverMsg.senderId || m.senderId),
          recipientId: String(serverMsg.recipientId || m.recipientId),
          fileData: resolvedUrl ? null : fileData,
          fileUrl: resolvedUrl || m.fileUrl,
          uploadError: null,
          waveform: serverMsg.waveform?.length ? serverMsg.waveform : (m.waveform || []),
          duration: serverMsg.duration || m.duration || null,
          status: (m.status === 'delivered' || m.status === 'read' || m.status === 'seen')
            ? m.status
            : (serverMsg.status || 'sent')
        } : m));
      } else {
        setMessages(prev => prev.map(m => m.id === msgId ? {
          ...m,
          status: (m.status === 'delivered' || m.status === 'read' || m.status === 'seen') ? m.status : 'sent'
        } : m));
      }

      // ── Cross-tab broadcast (same device, other tabs) ─────────────────
      broadcastData({
        type: 'ADD',
        collection: 'messages',
        data: { ...(serverMsg || optimisticMsg), status: 'sent', fileData: fileData?.length > 500000 ? null : fileData },
        ownerId: currentUser?.ownerId
      });

      return true;
    } catch (err) {
      console.error("Critical error in sendMessage:", err);
      return false;
    }
  }, [currentUser, groups, addNotification, setMessages, blockedUsers, broadcastData]);

  /**
   * Load (or refresh) message history for a specific contact from the backend.
   * Called when the user opens a conversation for the first time or pulls to load older messages.
   */
  const loadMessagesForContact = useCallback(async (contactId, page = 1) => {
    if (!currentUser || !contactId) return;
    try {
      const result = await api.getMessages(String(contactId), page, 50);
      const serverMsgs = (result?.messages || []).map(m => ({
        ...m,
        time: m.createdAt || m.time,
        senderId: String(m.senderId),
        recipientId: String(m.recipientId),
        read: m.status === 'read',
        deleted: m.isDeleted || false,
        edited: m.isEdited || false,
        text: m.fileUrl ? (m.fileName || m.type) : (m.text || ''),
        fileUrl: m.fileUrl || null,
        fileData: null // media served from server URL
      }));
      if (serverMsgs.length > 0) {
        setMessages(prev => {
          const list = ensureEntityArray(prev, 'messages');
          const serverMap = new Map(serverMsgs.map(m => [m.id, m]));
          // Replace server messages (fresher) and keep local-only ones
          const localOnly = list.filter(m => !serverMap.has(m.id));
          return [...Array.from(serverMap.values()), ...localOnly]
            .sort((a, b) => new Date(a.createdAt || a.time) - new Date(b.createdAt || b.time));
        });
      }
      return result?.pagination;
    } catch (err) {
      console.warn('[loadMessagesForContact] Failed:', err);
      return null;
    }
  }, [currentUser, setMessages]);

  // Auto-retry failed/pending messages and sync missed messages on reconnect or online
  useEffect(() => {
    if (!currentUser?.id) return;

    const retryFailedAndSync = async () => {
      const list = ensureEntityArray(messagesRef.current, 'messages');
      const now = Date.now();
      const pending = list.filter(m =>
        String(m.senderId) === String(currentUser.id) &&
        (m.status === 'failed' || (m.status === 'sending' && now - new Date(m.createdAt || m.time).getTime() > 5000))
      );

      for (const m of pending) {
        if (!m.recipientId) continue;
        await sendMessage(
          m.recipientId,
          m.fileData || m.text,
          m.type || 'text',
          m.fileName || null,
          m.replyToId || null,
          m.id,
          m.thumbnail || null,
          null,
          { waveform: m.waveform, duration: m.duration }
        );
      }

      // Sync latest conversations so messages received while offline appear immediately
      try {
        const convData = await api.getConversations().catch(() => null);
        if (convData?.conversations?.length > 0) {
          const top = convData.conversations.slice(0, 5);
          await Promise.all(top.map(c => loadMessagesForContact(c.contactId, 1)));
        }
      } catch (e) { /* ignore */ }
    };

    window.addEventListener('garage:ws_reconnected', retryFailedAndSync);
    window.addEventListener('online', retryFailedAndSync);
    return () => {
      window.removeEventListener('garage:ws_reconnected', retryFailedAndSync);
      window.removeEventListener('online', retryFailedAndSync);
    };
  }, [currentUser?.id, sendMessage, loadMessagesForContact]);

  const sendInternalMessage = useCallback(async (recipientId, text, type = 'text', fileName = null, garageId = null) => {
    if (!currentUser || !recipientId || !db) return false;
    try {
      const fileData = (type !== 'text' && typeof text === 'string' && (text.startsWith('data:') || text.startsWith('blob:'))) ? text : null;
      const msgText = fileData ? (fileName || type) : text;
      const newMessage = {
        senderId: String(currentUser.id),
        senderName: currentUser.name,
        recipientId: String(recipientId),
        participants: [String(currentUser.id), String(recipientId)],
        text: msgText,
        type,
        fileName: fileName || null,
        fileData: fileData || null,
        garageId: garageId || currentUser.garageId || currentUser.ownerId || null,
        time: new Date().toISOString(),
        read: false,
        status: 'sent'
      };

      // Save file media to Firestore (base64 inline for now; Supabase upgrade when key is available)
      await addDoc(collection(db, 'internalMessages'), newMessage);
      return true;
    } catch (err) {
      console.error('Error in sendInternalMessage (Firebase):', err);
      return false;
    }
  }, [currentUser]);

  const markInternalMessagesRead = useCallback(async (otherUserId) => {
    if (!currentUser || !db) return;
    const unreadMsgs = internalMessages.filter(m =>
      m.recipientId === currentUser.id && m.senderId === otherUserId && !m.read
    );
    if (unreadMsgs.length === 0) return;
    try {
      await Promise.all(
        unreadMsgs.map(m =>
          updateDoc(doc(db, 'internalMessages', m.id), {
            read: true,
            status: 'seen',
            seen_at: new Date().toISOString()
          })
        )
      );
    } catch (err) {
      console.error('markInternalMessagesRead (Firebase) error:', err);
    }
  }, [currentUser, internalMessages]);

  // Automated System Messages Triggers
  useEffect(() => {
    if (!currentUser || !isInitialLoadComplete || currentUser.role !== 'admin') return;

    const checkSystemTriggers = async () => {
      const gId = currentUser.ownerId;
      const sentTriggers = JSON.parse(localStorage.getItem(`garage_sent_system_msgs_${gId}`) || '{}');

      // 1. Welcome / Trial Start Message
      if (!sentTriggers.welcome && currentUser.subscription?.type === 'trial') {
        const welcomeText = `Welcome to MechPro! Your 14-day trial has started. You can use all premium features until ${formatDate(currentUser.subscription.expiryDate)}. Let us know if you need help!`;
        const success = await sendInternalMessage(currentUser.id, welcomeText, 'text', null, 'system');
        if (success) {
          sentTriggers.welcome = true;
          localStorage.setItem(`garage_sent_system_msgs_${gId}`, JSON.stringify(sentTriggers));
        }
      }

      // 2. Expiry Reminder (2 days before)
      if (!sentTriggers.expiryWarning && currentUser.subscription?.expiryDate) {
        const expiry = new Date(currentUser.subscription.expiryDate);
        const diffDays = Math.ceil((expiry - new Date()) / (1000 * 60 * 60 * 24));
        if (diffDays <= 2 && diffDays > 0) {
          const warningText = `Heads up! Your MechPro subscription/trial expires in ${diffDays} days. Please renew to avoid service interruption.`;
          const success = await sendInternalMessage(currentUser.id, warningText, 'text', null, 'system');
          if (success) {
            sentTriggers.expiryWarning = true;
            localStorage.setItem(`garage_sent_system_msgs_${gId}`, JSON.stringify(sentTriggers));
          }
        }
      }
    };

    checkSystemTriggers();
  }, [currentUser, isInitialLoadComplete, sendInternalMessage, formatDate]);

  const createGroup = useCallback((name, memberIds, image = null, description = '') => {
    if (!currentUser) return;
    const newGroup = {
      id: `group_${Date.now()}`,
      name: name.trim(),
      description: description || '',
      members: [...new Set([currentUser.id, ...memberIds])],
      admins: [currentUser.id],
      createdBy: currentUser.id,
      ownerId: currentUser.id,
      createdAt: new Date().toISOString(),
      type: 'group',
      image,
      settings: {
        isPublic: false,
        slowMode: 0, // seconds
        readOnly: false,
        hideMembers: false,
        requireJoinApproval: false,
        blockedWords: []
      },
      permissions: {
        member: {
          sendMessages: true,
          sendMedia: true,
          addMembers: true,
          pinMessages: false,
          changeInfo: false,
          startCalls: true
        }
      },
      pins: [],
      joinRequests: [],
      invitations: [],
      mutedUsers: [],
      bannedUsers: [],
      auditLog: [{
        id: `audit_${Date.now()}`,
        action: 'CREATED_GROUP',
        userId: currentUser.id,
        userName: currentUser.name,
        timestamp: new Date().toISOString()
      }]
    };

    setGroups(prev => [newGroup, ...ensureEntityArray(prev, 'groups')]);

    broadcastData({
      type: 'ADD',
      collection: 'groups',
      data: newGroup,
      ownerId: currentUser?.ownerId
    });

    addNotification(`Group "${name}" created`, 'info');
    return newGroup;
  }, [currentUser, addNotification, setGroups, broadcastData]);

  const updateGroup = useCallback((groupId, updates) => {
    setGroups(prev => prev.map(g => g.id === groupId ? { ...g, ...updates } : g));
    broadcastData({ type: 'UPDATE', collection: 'groups', id: groupId, updates, ownerId: currentUser?.ownerId });
  }, [setGroups, broadcastData, currentUser?.ownerId]);

  const addMembersToGroup = useCallback((groupId, memberIds) => {
    setGroups(prev => prev.map(g => {
      if (g.id === groupId) {
        const newMembers = [...new Set([...g.members, ...memberIds])];
        const updates = { members: newMembers };
        broadcastData({ type: 'UPDATE', collection: 'groups', id: groupId, updates, ownerId: currentUser?.ownerId });
        return { ...g, ...updates };
      }
      return g;
    }));
  }, [setGroups, broadcastData, currentUser?.ownerId]);

  const removeMemberFromGroup = useCallback((groupId, memberId) => {
    setGroups(prev => prev.map(g => {
      if (g.id === groupId) {
        const newMembers = g.members.filter(m => String(m) !== String(memberId));
        const newAdmins = (g.admins || []).filter(m => String(m) !== String(memberId));
        const updates = { members: newMembers, admins: newAdmins };
        broadcastData({ type: 'UPDATE', collection: 'groups', id: groupId, updates, ownerId: currentUser?.ownerId });
        return { ...g, ...updates };
      }
      return g;
    }));
  }, [setGroups, broadcastData, currentUser?.ownerId]);

  const promoteMember = useCallback((groupId, memberId) => {
    setGroups(prev => prev.map(g => {
      if (g.id === groupId) {
        const newAdmins = [...new Set([...(g.admins || []), String(memberId)])];
        const updates = { admins: newAdmins };
        broadcastData({ type: 'UPDATE', collection: 'groups', id: groupId, updates, ownerId: currentUser?.ownerId });
        return { ...g, ...updates };
      }
      return g;
    }));
  }, [setGroups, broadcastData, currentUser?.ownerId]);

  const demoteAdmin = useCallback((groupId, memberId) => {
    setGroups(prev => prev.map(g => {
      if (g.id === groupId) {
        const newAdmins = (g.admins || []).filter(m => String(m) !== String(memberId));
        const updates = { admins: newAdmins };
        broadcastData({ type: 'UPDATE', collection: 'groups', id: groupId, updates, ownerId: currentUser?.ownerId });
        return { ...g, ...updates };
      }
      return g;
    }));
  }, [setGroups, broadcastData, currentUser?.ownerId]);

  const leaveGroup = useCallback((groupId) => {
    if (!currentUser) return;
    removeMemberFromGroup(groupId, currentUser.id);
  }, [currentUser, removeMemberFromGroup]);

  const deleteGroup = useCallback((groupId) => {
    setGroups(prev => prev.filter(g => g.id !== groupId));
    broadcastData({ type: 'REFRESH', collection: 'groups', ownerId: currentUser?.ownerId });
  }, [setGroups, broadcastData, currentUser?.ownerId]);

  const deleteMessage = useCallback((id) => {
    // Soft-delete locally immediately
    setMessages(prev => prev.filter(m => m.id !== id));
    // Persist deletion to backend
    api.deleteMessage(id).catch(err =>
      console.warn('[deleteMessage] Backend delete failed (non-critical):', err)
    );
  }, []);

  const clearMessages = useCallback((contactId) => {
    if (!contactId) return;
    const contactIdStr = String(contactId);
    setMessages(prev => prev.filter(m =>
      !(String(m.senderId) === contactIdStr && String(m.recipientId) === String(currentUser?.id)) &&
      !(String(m.senderId) === String(currentUser?.id) && String(m.recipientId) === contactIdStr) &&
      !(String(m.recipientId) === contactIdStr) // For groups
    ));
    addNotification(`Chat cleared`, 'info');
  }, [currentUser?.id, addNotification]);

  const pinMessage = useCallback((groupId, messageId) => {
    setGroups(prev => prev.map(g => {
      if (g.id === groupId) {
        const newPins = [...(g.pins || []), messageId];
        const updates = { pins: newPins };
        broadcastData({ type: 'UPDATE', collection: 'groups', id: groupId, updates, ownerId: currentUser?.ownerId });
        return { ...g, ...updates };
      }
      return g;
    }));
  }, [setGroups, broadcastData, currentUser?.ownerId]);

  const unpinMessage = useCallback((groupId, messageId) => {
    setGroups(prev => prev.map(g => {
      if (g.id === groupId) {
        const newPins = (g.pins || []).filter(id => id !== messageId);
        const updates = { pins: newPins };
        broadcastData({ type: 'UPDATE', collection: 'groups', id: groupId, updates, ownerId: currentUser?.ownerId });
        return { ...g, ...updates };
      }
      return g;
    }));
  }, [setGroups, broadcastData, currentUser?.ownerId]);

  const moderateGroupMember = useCallback((groupId, memberId, action) => {
    // action: mute, unmute, ban, unban
    setGroups(prev => prev.map(g => {
      if (g.id === groupId) {
        let updates = {};
        if (action === 'mute') updates.mutedUsers = [...new Set([...(g.mutedUsers || []), String(memberId)])];
        if (action === 'unmute') updates.mutedUsers = (g.mutedUsers || []).filter(id => String(id) !== String(memberId));
        if (action === 'ban') {
          updates.bannedUsers = [...new Set([...(g.bannedUsers || []), String(memberId)])];
          updates.members = g.members.filter(id => String(id) !== String(memberId));
          updates.admins = (g.admins || []).filter(id => String(id) !== String(memberId));
        }
        if (action === 'unban') updates.bannedUsers = (g.bannedUsers || []).filter(id => String(id) !== String(memberId));

        broadcastData({ type: 'UPDATE', collection: 'groups', id: groupId, updates, ownerId: currentUser?.ownerId });
        return { ...g, ...updates };
      }
      return g;
    }));
  }, [setGroups, broadcastData, currentUser?.ownerId]);

  const editMessage = useCallback((id, newText) => {
    if (!newText.trim()) return;
    setMessages(prev => prev.map(m => m.id === id ? { ...m, text: newText, edited: true } : m));
  }, []);

  // openChatWith: accepts a full contact object OR a contactId string.
  // Navigate to messaging page with the contact pre-selected.
  // Uses a custom DOM event so Layout.jsx can call React Router navigate()
  // without causing a full page reload (which re-triggers the data init).
  const openChatWith = useCallback((contactOrId) => {
    if (contactOrId == null || contactOrId === '') return;
    if (typeof contactOrId === 'object' && contactOrId.id) {
      // Full contact object passed (e.g., from Repairs card)
      setActiveChatContact(contactOrId);
    } else {
      // Legacy: contactId string passed
      const merged = [...ensureEntityArray(staff, 'staff'), ...ensureEntityArray(customers, 'customers')];
      const contact = merged.find(c => c && String(c.id) === String(contactOrId));
      if (contact) {
        setActiveChatContact(contact);
      } else {
        console.warn(`${DIAG} openChatWith: no contact for id`, contactOrId);
      }
    }
    // Dispatch a custom event that Layout.jsx will intercept and handle via
    // React Router navigate() — avoids a full page reload.
    window.dispatchEvent(new CustomEvent('garage:navigate', { detail: { path: '/messaging' } }));
  }, [staff, customers]);

  const markMessagesRead = useCallback((senderId) => {
    if (!currentUser || !senderId) return;
    const senderIdStr = String(senderId);
    const isGroup = groups.some(g => String(g.id) === senderIdStr);
    console.log(`${DIAG} markMessagesRead:`, { senderIdStr, isGroup });

    setMessages(prev => {
      let changed = false;
      const list = ensureEntityArray(prev, 'markMessagesRead');
      const newList = list.map(m => {
        const matchesContact = isGroup
          ? (String(m.recipientId) === senderIdStr)
          : (String(m.senderId) === senderIdStr && String(m.recipientId) === String(currentUser.id));

        const shouldMarkSeen = matchesContact && String(m.senderId) !== String(currentUser.id) && m.status !== 'read' && m.status !== 'seen';

        if (shouldMarkSeen) {
          changed = true;
          return { ...m, status: 'read', read: true, seen_at: new Date().toISOString() };
        }
        return m;
      });
      if (changed) console.log(`${DIAG} Local state updated: marked messages as read`);
      return newList;
    });
    markNotificationsReadForContact(senderIdStr);

    // ── Persist read status to backend & notify via WS (non-blocking) ────
    if (!isGroup) {
      sendCallWS({
        type: 'messages_read',
        to: senderIdStr,
        byUserId: currentUser.id
      });
      api.markMessagesRead(senderIdStr).catch(err =>
        console.warn(`${DIAG} markMessagesRead backend call failed:`, err)
      );
    }

    try {
      const now = new Date().toISOString();
      const bulkSignal = {
        type: 'MARK_READ_SIGNAL',
        fromId: String(currentUser.id),
        toId: senderIdStr,
        isGroup: !!isGroup,
        time: now
      };

      syncChannel.postMessage(bulkSignal);

      localStorage.setItem('garage_realtime_signal', JSON.stringify({
        ...bulkSignal,
        from: String(currentUser.id)
      }));
      // Force change to trigger storage event if same value
      localStorage.removeItem('garage_realtime_signal');
    } catch (err) {
      console.warn(`${DIAG} Broadcast failed`, err);
    }
  }, [currentUser, groups, markNotificationsReadForContact, syncChannel]);

  // Handle window focus to re-sync seen status
  useEffect(() => {
    const handleFocus = () => {
      if (activeChatContact && isChatOpen) {
        console.log(`${DIAG} Window focused, re-syncing seen status for ${activeChatContact.id}`);
        markMessagesRead(activeChatContact.id);
      }
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [activeChatContact, isChatOpen, markMessagesRead]);

  const setTypingSignal = useCallback((recipientId, isTyping) => {
    if (!currentUser || !recipientId) return;
    sendCallWS({
      type: isTyping ? 'typing_start' : 'typing_stop',
      to: String(recipientId)
    });
    const signal = {
      type: 'TYPING',
      from: currentUser.id,
      senderName: currentUser.name,
      to: String(recipientId),
      value: isTyping,
      time: Date.now()
    };
    try {
      localStorage.setItem('garage_realtime_signal', JSON.stringify(signal));
      // Clear immediately to allow re-triggering same signal
      localStorage.removeItem('garage_realtime_signal');
    } catch (e) { /* ignore */ }
  }, [currentUser, sendCallWS]);

  const reactToMessage = useCallback((messageId, emoji) => {
    if (!currentUser) return;
    setMessages(prev => prev.map(m => {
      if (m.id === messageId) {
        const reactions = { ...(m.reactions || {}) };
        if (reactions[currentUser.id] === emoji) {
          delete reactions[currentUser.id];
        } else {
          reactions[currentUser.id] = emoji;
        }
        const updatedMsg = { ...m, reactions };
        // Sync the reaction
        broadcastData({ type: 'UPDATE', collection: 'messages', id: messageId, updates: { reactions }, ownerId: currentUser.ownerId });
        return updatedMsg;
      }
      return m;
    }));
  }, [currentUser, broadcastData]);

  const leaveGroupCall = useCallback((groupId) => {
    if (!currentUser || !groupId) return;

    setGroupCalls(prev => {
      const call = prev[groupId];
      if (!call) return prev;
      const newParticipants = call.participants.filter(p => String(p) !== String(currentUser.id));
      if (newParticipants.length === 0) {
        const newState = { ...prev };
        delete newState[groupId];
        return newState;
      }
      return {
        ...prev,
        [groupId]: { ...call, participants: newParticipants }
      };
    });

    // Broadcast signal
    localStorage.setItem('garage_realtime_signal', JSON.stringify({
      type: 'GROUP_CALL_LEFT',
      from: currentUser.id,
      groupId
    }));
    localStorage.removeItem('garage_realtime_signal');

    setCallState('idle');
    setActiveCall(null);
  }, [currentUser]);

  const joinGroupCall = useCallback((groupId) => {
    if (!currentUser || !groupId) return;
    const call = groupCalls[groupId];
    if (!call) return;

    setCallState('connected');
    setActiveCall({
      id: `group_call_${Date.now()}`,
      groupId,
      groupName: call.groupName || "Group Call",
      type: call.type,
      isOutgoing: false,
      startTime: call.startTime,
      contact: { id: groupId, name: call.groupName || "Group", type: 'group' }
    });

    localStorage.setItem('garage_realtime_signal', JSON.stringify({
      type: 'GROUP_CALL_JOINED',
      from: currentUser.id,
      groupId
    }));
    localStorage.removeItem('garage_realtime_signal');
  }, [currentUser, groupCalls]);

  const startGroupCall = useCallback((groupId, type = 'voice') => {
    if (!currentUser || !groupId) return;
    const group = groups.find(g => String(g.id) === String(groupId));
    if (!group) return;

    const startTime = Date.now();
    setGroupCalls(prev => ({
      ...prev,
      [groupId]: {
        type,
        startTime,
        participants: [currentUser.id],
        activeSpeakers: [],
        groupName: group.name
      }
    }));

    setCallState('connected');
    setActiveCall({
      id: `group_call_${Date.now()}`,
      groupId,
      groupName: group.name,
      type,
      isOutgoing: true,
      startTime,
      contact: { id: groupId, name: group.name, type: 'group' }
    });

    localStorage.setItem('garage_realtime_signal', JSON.stringify({
      type: 'GROUP_CALL_STARTED',
      from: currentUser.id,
      groupId,
      groupName: group.name,
      callType: type,
      startTime,
      participants: [currentUser.id]
    }));
    localStorage.removeItem('garage_realtime_signal');
  }, [currentUser, groups]);

  // ── Ringtone Synthesizer Helpers ─────────────────────────────────────
  const startRingtone = useCallback(() => {
    if (ringtoneIntervalRef.current) return;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      const ctx = new AudioContextClass();
      ringtoneCtxRef.current = ctx;

      const playBeepPair = () => {
        if (!ringtoneCtxRef.current || ringtoneCtxRef.current.state === 'closed') return;
        try {
          const osc1 = ctx.createOscillator();
          const osc2 = ctx.createOscillator();
          const gain = ctx.createGain();

          osc1.type = 'sine';
          osc2.type = 'sine';
          osc1.frequency.setValueAtTime(440, ctx.currentTime);
          osc2.frequency.setValueAtTime(480, ctx.currentTime);

          gain.gain.setValueAtTime(0.15, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.8);

          osc1.connect(gain);
          osc2.connect(gain);
          gain.connect(ctx.destination);

          osc1.start(ctx.currentTime);
          osc2.start(ctx.currentTime);
          osc1.stop(ctx.currentTime + 1.8);
          osc2.stop(ctx.currentTime + 1.8);
        } catch (e) { }
      };

      playBeepPair();
      ringtoneIntervalRef.current = setInterval(playBeepPair, 2500);
    } catch (e) {
      console.warn('[Ringtone] Failed to start audio ringtone', e);
    }
  }, []);

  const stopRingtone = useCallback(() => {
    if (ringtoneIntervalRef.current) {
      clearInterval(ringtoneIntervalRef.current);
      ringtoneIntervalRef.current = null;
    }
    if (ringtoneCtxRef.current) {
      try {
        ringtoneCtxRef.current.close();
      } catch (e) { }
      ringtoneCtxRef.current = null;
    }
  }, []);

  const endCall = useCallback((reason = 'ended') => {
    if (!currentUser) return;
    const cleanReason = typeof reason === 'string' ? reason : 'ended';

    // Stop audio ringtone immediately
    stopRingtone();

    const callSnap = activeCall;
    const stateSnap = callState;

    // Clear all pending timers immediately
    if (ringingTimerRef.current) {
      clearTimeout(ringingTimerRef.current);
      ringingTimerRef.current = null;
    }
    if (callTimeoutRef.current) {
      clearTimeout(callTimeoutRef.current);
      callTimeoutRef.current = null;
    }

    // Immediately reset UI call states so overlays disappear without delay
    setCallState('idle');
    setCallSubStatus('idle');
    setActiveCall(null);

    // Early exit if we have NO call context at all
    if (!callSnap) return;

    if (callSnap.groupId) {
      leaveGroupCall(callSnap.groupId);
      return;
    }

    const currentCallId = callSnap.id;
    if (!currentCallId) return;

    // ── Cross-tab & Peer Deduplication Helpers ──────────────────────────
    const isLogProcessed = (id) => {
      try {
        const processed = JSON.parse(localStorage.getItem('garage_processed_call_logs') || '[]');
        return processed.includes(id);
      } catch (e) { return false; }
    };
    const markLogProcessed = (id) => {
      try {
        const processed = JSON.parse(localStorage.getItem('garage_processed_call_logs') || '[]');
        if (!processed.includes(id)) {
          localStorage.setItem('garage_processed_call_logs', JSON.stringify([...processed, id].slice(-50)));
        }
      } catch (e) { }
    };

    // Determine if we should log a system message for this end event
    const isActuallyCanceled = (cleanReason === 'ended' && callSnap.isOutgoing && stateSnap === 'calling') || cleanReason === 'canceled' || cleanReason === 'canceled_remote';
    const isActuallyMissed = cleanReason === 'timeout' || cleanReason === 'timeout_remote';
    const isActuallyDeclined = cleanReason === 'declined' || cleanReason === 'declined_remote';

    console.log('[App] endCall Logic:', { reason: cleanReason, isActuallyMissed, isActuallyDeclined, isActuallyCanceled, currentCallId });

    const shouldLog = (isActuallyMissed || isActuallyCanceled || isActuallyDeclined) && !isLogProcessed(currentCallId);

    if (shouldLog) {
      const usersList = [...ensureEntityArray(customers, 'customers'), ...ensureEntityArray(staff, 'staff')];
      const targetContact = callSnap.contact || usersList.find(c => String(c.id) === String(callSnap.isOutgoing ? callSnap.recipientId : (callSnap.senderId || callSnap.contact?.id)));

      if (targetContact) {
        markLogProcessed(currentCallId);

        let logText = '';
        let logType = 'missed_call';

        let logSenderId = callSnap.isOutgoing ? (currentUser.id) : targetContact.id;
        let logSenderName = callSnap.isOutgoing ? (currentUser?.name || 'You') : targetContact.name;

        if (isActuallyMissed) {
          logText = `Missed ${callSnap.type || 'voice'} call`;
          logType = 'missed_call';
        } else if (isActuallyCanceled) {
          logText = `Canceled ${callSnap.type || 'voice'} call`;
          logType = 'missed_call';
        } else if (isActuallyDeclined) {
          logText = `Declined ${callSnap.type || 'voice'} call`;
          logType = 'declined_call';
          if (cleanReason === 'declined') {
            logSenderId = currentUser.id;
            logSenderName = currentUser.name;
          } else {
            logSenderId = targetContact.id;
            logSenderName = targetContact.name;
          }
        }

        const logMsg = {
          id: `call_log_${currentCallId}`,
          senderId: String(logSenderId),
          senderName: logSenderName,
          recipientId: String(logSenderId === String(currentUser.id) ? targetContact.id : currentUser.id),
          text: logText,
          type: logType,
          callType: callSnap.type || 'audio',
          time: new Date().toISOString(),
          read: false,
          status: 'sent'
        };

        setMessages(prev => {
          if (prev.some(m => m.id === logMsg.id)) return prev;
          return [...prev, logMsg];
        });
        syncChannel.postMessage({ type: 'ADD', collection: 'messages', data: logMsg, ownerId: currentUser.ownerId });
      }
    }

    // Send RTC signaling cleanup over WebSocket and localStorage
    try {
      let finalSignalType = 'CALL_ENDED';
      let wsType = 'call_end';
      if (cleanReason === 'declined') { finalSignalType = 'CALL_REJECTED'; wsType = 'call_reject'; }
      else if (cleanReason === 'timeout') { finalSignalType = 'CALL_MISSED'; wsType = 'call_timeout'; }
      else if (cleanReason === 'canceled' || (cleanReason === 'ended' && callSnap.isOutgoing && stateSnap === 'calling')) { finalSignalType = 'CALL_CANCELLED'; wsType = 'call_cancel'; }

      const targetPeerId = callSnap.contact?.id || (callSnap.isOutgoing ? (callSnap.recipientId || callSnap.to) : (callSnap.senderId || callSnap.from));

      const cleanupSignal = {
        id: `end_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
        signalType: finalSignalType,
        type: wsType,
        from: currentUser.id,
        to: targetPeerId,
        timestamp: Date.now(),
        callId: currentCallId,
        reason: cleanReason
      };

      sendCallWS(cleanupSignal);

      const queueKey = 'garage_call_queue';
      const q = JSON.parse(localStorage.getItem(queueKey) || '[]');
      localStorage.setItem(queueKey, JSON.stringify([...q, cleanupSignal].slice(-20)));
      localStorage.setItem('garage_call_signal', JSON.stringify(cleanupSignal));
    } catch (e) { }
  }, [currentUser, activeCall, callState, stopRingtone, syncChannel, leaveGroupCall, sendCallWS]);

  const initiateCall = useCallback((contact, callType = 'audio') => {
    if (!currentUser || !contact) return;

    // Clear any existing timers just in case
    if (callTimeoutRef.current) clearTimeout(callTimeoutRef.current);

    setCallState('calling');
    setCallSubStatus('calling');
    const callId = `call_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    const signal = {
      id: callId,
      callId: callId,
      type: 'call_invite',
      signalType: 'CALL_INITIATED',
      callType: callType,
      from: currentUser.id,
      fromName: currentUser.name,
      fromPic: currentUser.profilePic || currentUser.image,
      to: contact.id,
      timestamp: Date.now()
    };

    setActiveCall({ contact, isOutgoing: true, type: callType, id: callId });

    // Send over WebSocket immediately
    sendCallWS(signal);

    // Use the ref to ensure we can clear this if call is answered/ended early
    callTimeoutRef.current = setTimeout(() => {
      endCall('timeout');
      callTimeoutRef.current = null;
    }, 60 * 1000);

    try {
      const queueKey = 'garage_call_queue';
      const queue = JSON.parse(localStorage.getItem(queueKey) || '[]');
      localStorage.setItem(queueKey, JSON.stringify([...queue, signal].slice(-20)));
      localStorage.setItem('garage_call_signal', JSON.stringify(signal));
    } catch (e) { }
  }, [currentUser, endCall, sendCallWS]);

  const acceptCall = useCallback(() => {
    if (!currentUser || !activeCall) return;

    // Stop ringtone audio immediately
    stopRingtone();

    // CRITICAL: Stop all pending missed call timers when call is answered
    if (ringingTimerRef.current) {
      clearTimeout(ringingTimerRef.current);
      ringingTimerRef.current = null;
    }
    if (callTimeoutRef.current) {
      clearTimeout(callTimeoutRef.current);
      callTimeoutRef.current = null;
    }

    setCallState('connected');
    setActiveCall(prev => ({ ...prev, startTime: Date.now() }));

    const signal = {
      id: `acc_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      callId: activeCall.id,
      type: 'call_accept',
      signalType: 'CALL_ACCEPTED',
      from: currentUser.id,
      to: activeCall.contact.id,
      timestamp: Date.now()
    };

    sendCallWS(signal);

    try {
      const queueKey = 'garage_call_queue';
      const queue = JSON.parse(localStorage.getItem(queueKey) || '[]');
      localStorage.setItem(queueKey, JSON.stringify([...queue, signal].slice(-20)));
      localStorage.setItem('garage_call_signal', JSON.stringify(signal));
    } catch (e) { }
  }, [currentUser, activeCall, stopRingtone, sendCallWS]);

  const blockUser = useCallback((userId) => {
    if (!userId) return;
    setBlockedUsers(prev => [...new Set([...prev, String(userId)])]);
    addNotification(`User blocked`, 'info');
  }, [addNotification]);

  const unblockUser = useCallback((userId) => {
    if (!userId) return;
    setBlockedUsers(prev => prev.filter(id => id !== String(userId)));
    addNotification(`User unblocked`, 'success');
  }, [addNotification]);

  // Keep activeChatContact in sync with data changes (e.g., profile pic updates)
  useEffect(() => {
    if (!activeChatContact) return;
    const all = [...ensureEntityArray(staff, 'staff'), ...ensureEntityArray(customers, 'customers'), ...ensureEntityArray(groups, 'groups')];
    const latest = all.find(c => String(c.id) === String(activeChatContact.id));
    if (latest) {
      const hasChanged = latest.profilePic !== activeChatContact.profilePic ||
        latest.image !== activeChatContact.image ||
        latest.name !== activeChatContact.name ||
        (latest.type === 'group' && latest.members?.length !== activeChatContact.members?.length);
      if (hasChanged) {
        setActiveChatContact(prev => ({ ...prev, ...latest }));
      }
    }
  }, [staff, customers, groups, activeChatContact?.id]);

  const processedCallSignals = useRef(new Set()); // Fallback for rapid local events

  // Shared registry to prevent multi-tab race conditions
  const checkSignalProcessed = (id) => {
    try {
      const processed = JSON.parse(localStorage.getItem('garage_processed_signals') || '[]');
      return processed.includes(id);
    } catch (e) { return false; }
  };
  const markSignalProcessed = (id) => {
    try {
      const processed = JSON.parse(localStorage.getItem('garage_processed_signals') || '[]');
      localStorage.setItem('garage_processed_signals', JSON.stringify([...processed, id].slice(-50)));
    } catch (e) { }
  };
  const ringingTimerRef = useRef(null);
  const callTimeoutRef = useRef(null);
  const handleCallSignalRef = useRef(null);

  // Ringtone synthesizer loop
  const ringtoneCtxRef = useRef(null);
  const ringtoneIntervalRef = useRef(null);

  useEffect(() => {
    if (callState === 'incoming') {
      startRingtone();
    } else {
      stopRingtone();
    }
    return () => stopRingtone();
  }, [callState, startRingtone, stopRingtone]);

  useEffect(() => {
    if (!currentUser) return;

    const handleCallSignal = (signal, fromStorageQueue = false) => {
      const sigType = signal.signalType || (signal.type === 'call_invite' ? 'CALL_INITIATED' :
        (signal.type === 'call_delivered' ? 'CALL_DELIVERED' :
          (signal.type === 'call_ringing' ? 'CALL_RINGING' :
            (signal.type === 'call_accept' ? 'CALL_ACCEPTED' :
              (signal.type === 'call_reject' ? 'CALL_REJECTED' :
                (signal.type === 'call_end' ? 'CALL_ENDED' : null))))));

      if (!sigType) return;
      if (checkSignalProcessed(signal.id)) return;
      if (String(signal.to) !== String(currentUser.id)) return;

      // Only apply stale-timestamp check to localStorage queue (same-device clock);
      // never drop live WebSocket signals due to cross-device clock skew.
      if (fromStorageQueue && signal.timestamp && (Date.now() - signal.timestamp > 60000)) {
        markSignalProcessed(signal.id);
        return;
      }

      markSignalProcessed(signal.id);
      console.log('[App] Processing Signal:', sigType, signal.id);

      if (sigType === 'CALL_INITIATED') {
        // If already in a call, send reject
        if (callState !== 'idle') {
          sendCallWS({
            type: 'call_reject',
            signalType: 'CALL_REJECTED',
            callId: signal.callId || signal.id,
            reason: 'busy',
            from: currentUser.id,
            to: signal.from,
            timestamp: Date.now()
          });
          return;
        }

        const usersList = [...ensureEntityArray(customers, 'customers'), ...ensureEntityArray(staff, 'staff')];
        const sender = usersList.find(u => String(u.id) === String(signal.from)) || {
          id: signal.from,
          name: signal.fromName || 'Unknown Caller',
          profilePic: signal.fromPic,
          isPlaceholder: true
        };

        setCallState('incoming');
        setCallSubStatus('incoming');
        setActiveCall({
          contact: sender,
          isOutgoing: false,
          type: signal.callType || 'audio',
          id: signal.callId || signal.id
        });

        // Auto-terminate incoming call if not answered in 60s
        if (callTimeoutRef.current) clearTimeout(callTimeoutRef.current);
        callTimeoutRef.current = setTimeout(() => {
          endCall('timeout');
          callTimeoutRef.current = null;
        }, 60 * 1000);

        // Acknowledge delivery immediately
        const ack = {
          id: `ack_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
          callId: signal.callId || signal.id,
          type: 'call_delivered',
          signalType: 'CALL_DELIVERED',
          from: currentUser.id,
          to: signal.from,
          timestamp: Date.now()
        };
        sendCallWS(ack);
        try {
          const queueKey = 'garage_call_queue';
          const q = JSON.parse(localStorage.getItem(queueKey) || '[]');
          localStorage.setItem(queueKey, JSON.stringify([...q, ack].slice(-20)));
          localStorage.setItem('garage_call_signal', JSON.stringify(ack));
        } catch (e) { }

        // Send RINGING signal after 1 second (Store ref to allow cleanup)
        if (ringingTimerRef.current) clearTimeout(ringingTimerRef.current);
        ringingTimerRef.current = setTimeout(() => {
          const ring = {
            id: `ring_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            callId: signal.callId || signal.id,
            type: 'call_ringing',
            signalType: 'CALL_RINGING',
            from: currentUser.id,
            to: signal.from,
            timestamp: Date.now()
          };
          sendCallWS(ring);
          try {
            const queueKey = 'garage_call_queue';
            const q = JSON.parse(localStorage.getItem(queueKey) || '[]');
            localStorage.setItem(queueKey, JSON.stringify([...q, ring].slice(-20)));
            localStorage.setItem('garage_call_signal', JSON.stringify(ring));
          } catch (e) { }
          ringingTimerRef.current = null;
        }, 1000);

      } else if (sigType === 'CALL_DELIVERED') {
        // Caller sees the call reached the receiver
        if (callState === 'calling' && String(signal.to) === String(currentUser.id)) {
          setCallSubStatus('delivered');
        }
      } else if (sigType === 'CALL_RINGING') {
        // Caller sees the receiver's device is ringing
        if (callState === 'calling' && String(signal.to) === String(currentUser.id)) {
          setCallSubStatus('ringing');
        }
      } else if (sigType === 'CALL_ACCEPTED') {
        if (callTimeoutRef.current) {
          clearTimeout(callTimeoutRef.current);
          callTimeoutRef.current = null;
        }
        if (ringingTimerRef.current) {
          clearTimeout(ringingTimerRef.current);
          ringingTimerRef.current = null;
        }
        stopRingtone();
        setCallState('connected');
        setCallSubStatus('connected');
        setActiveCall(prev => prev ? { ...prev, startTime: Date.now() } : null);
      } else if (sigType === 'CALL_ENDED' || sigType === 'CALL_CANCELLED' || sigType === 'CALL_REJECTED' || sigType === 'CALL_MISSED') {
        const currentUserId = currentUser?.id;
        if (!currentUserId) return;

        const isParticipant =
          String(signal.from) === String(currentUserId) ||
          String(signal.to) === String(currentUserId);

        if (isParticipant) {
          // Ignore late reject/cancel/missed signals if call is ALREADY connected
          if (callState === 'connected' && sigType !== 'CALL_ENDED') {
            console.log('[App] Ignoring late signal on connected call:', sigType);
            return;
          }

          // Ignore signals for mismatched call IDs
          if (activeCall?.id && signal.callId && String(signal.callId) !== String(activeCall.id)) {
            console.log('[App] Ignoring signal for mismatched callId:', signal.callId, 'active:', activeCall.id);
            return;
          }

          const reason = sigType === 'CALL_CANCELLED' ? 'canceled_remote' :
            (sigType === 'CALL_REJECTED' ? 'declined_remote' :
              (sigType === 'CALL_MISSED' ? 'timeout_remote' : 'ended'));
          endCall(reason);
        }
      }
    };

    handleCallSignalRef.current = handleCallSignal;

    const pollQueue = () => {
      try {
        const queue = JSON.parse(localStorage.getItem('garage_call_queue') || '[]');
        queue.forEach(sig => handleCallSignal(sig, true));
      } catch (e) { }
    };

    const handleStorage = (e) => {
      if (e.key === 'garage_call_signal' || e.key === 'garage_call_queue') {
        pollQueue();
      }
    };

    window.addEventListener('storage', handleStorage);
    pollQueue(); // Initial check

    // Periodic cleanup of stale signals from localStorage (every 1 minute)
    const cleanupInterval = setInterval(() => {
      try {
        const queueKey = 'garage_call_queue';
        const queue = JSON.parse(localStorage.getItem(queueKey) || '[]');
        const now = Date.now();
        const filtered = queue.filter(sig => sig.timestamp && (now - sig.timestamp < 60000));
        if (filtered.length !== queue.length) {
          localStorage.setItem(queueKey, JSON.stringify(filtered));
        }
      } catch (e) { }
    }, 60000);

    return () => {
      window.removeEventListener('storage', handleStorage);
      clearInterval(cleanupInterval);
    };
  }, [currentUser, customers, staff, callState, activeCall, endCall, initiateCall, sendCallWS]);

  const requestConfirmation = useCallback((label, onConfirm) => {
    setConfirmingAction({ label, onConfirm });
  }, []);

  const value = useMemo(() => ({
    customers, vehicles, repairs, inventory, staff, appointments, notifications, messages, activeTrackers, language, activeChatContact,
    callState, activeCall, callSubStatus, activityLogs, groupCalls,
    setCustomers, setVehicles, setRepairs, setInventory, setStaff, setAppointments, setNotifications, setMessages, setActiveTrackers, setLanguage, setActiveChatContact, setGroupCalls,
    updateItem, addItem, deleteItem, clearAllData, t, formatDate, formatTime, logActivity, generateInvoice, ensureEntityArray,
    addNotification, sendMessage, deleteMessage, editMessage, clearMessages, markMessagesRead, loadMessagesForContact, openChatWith, clearNotifications, markNotifRead, markNotificationsReadForContact, dataLoaded, isInitialLoadComplete,
    invoices, adminPaymentDetails, billingSettings, setInvoices, setAdminPaymentDetails, setBillingSettings, setActivityLogs,
    bonuses, mechanicPaymentDetails, setBonuses, setMechanicPaymentDetails,
    isBillingLoading,
    isSyncing,
    refreshBillingData,
    materialRequests, setMaterialRequests,
    attendance, setAttendance,
    salaries, setSalaries,
    salaryPayments, setSalaryPayments,
    internalMessages, setInternalMessages, sendInternalMessage, markInternalMessagesRead,
    supportUnreadCount, setSupportUnreadCount, refreshSupportUnreadCount, requestSupportNotificationPermission,
    darkMode, toggleDarkMode,
    isSidebarOpen, setIsSidebarOpen,
    showNotifs, setShowNotifs,
    isChatOpen, setIsChatOpen,
    initiateCall, acceptCall, endCall, handleRepairStatusChange, sendCallWS,
    confirmingAction, setConfirmingAction, requestConfirmation,
    typingStatus, setTypingSignal, reactToMessage, userPresence,
    groups, setGroups, createGroup, updateGroup, addMembersToGroup, removeMemberFromGroup, promoteMember, demoteAdmin, leaveGroup, deleteGroup,
    pinMessage, unpinMessage, moderateGroupMember, startGroupCall, joinGroupCall, leaveGroupCall,
    blockedUsers, setBlockedUsers, blockUser, unblockUser,
    privacySettings, setPrivacySettings,
    deferredPrompt, setDeferredPrompt,
    toasts, showToast,
    wsRef,
    garageUsers
  }), [
    customers, vehicles, repairs, inventory, staff, appointments, notifications, messages, activeTrackers, language, activeChatContact,
    callState, activeCall, callSubStatus, activityLogs, groupCalls,
    updateItem, addItem, deleteItem, clearAllData, t, formatDate, formatTime, logActivity, generateInvoice, ensureEntityArray,
    addNotification, sendMessage, deleteMessage, editMessage, markMessagesRead, loadMessagesForContact, openChatWith, clearNotifications, markNotifRead, markNotificationsReadForContact, dataLoaded,
    invoices, adminPaymentDetails, billingSettings, materialRequests, bonuses, mechanicPaymentDetails, isBillingLoading, isSyncing, refreshBillingData,
    darkMode, toggleDarkMode,
    isSidebarOpen,
    showNotifs,
    isChatOpen,
    initiateCall, acceptCall, endCall, handleRepairStatusChange, sendCallWS,
    confirmingAction, requestConfirmation,
    typingStatus, setTypingSignal, reactToMessage, userPresence, deferredPrompt,
    groups, createGroup, updateGroup, addMembersToGroup, removeMemberFromGroup, promoteMember, demoteAdmin, leaveGroup, deleteGroup,
    pinMessage, unpinMessage, moderateGroupMember, startGroupCall, joinGroupCall, leaveGroupCall,
    blockedUsers, blockUser, unblockUser, privacySettings,
    toasts, showToast,
    salaries, salaryPayments, isInitialLoadComplete,
    attendance, internalMessages, sendInternalMessage, markInternalMessagesRead,
    supportUnreadCount, refreshSupportUnreadCount, requestSupportNotificationPermission, garageUsers
  ]);

  return (
    <AppContext.Provider value={value}>
      {children}
    </AppContext.Provider>
  );
};
