import React, { useState, useMemo } from 'react';
import { Bell, CheckCheck, Trash2, Clock, ArrowUpRight, AlertTriangle, CreditCard, Wrench, MessageSquare } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';

export default function NotificationsPage() {
  const { notifications, markNotifRead, clearNotifications, t, formatDate, formatTime } = useAppContext();
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const [filter, setFilter] = useState('all'); // 'all' | 'unread'

  const userRole = String(currentUser?.role || '').toLowerCase();

  const myNotifs = useMemo(() => {
    return (notifications || [])
      .filter(n =>
        (!n.recipientId || String(n.recipientId) === String(currentUser?.id)) &&
        (!currentUser?.garageId || userRole === 'coder' || (n.garageId && String(n.garageId) === String(currentUser.garageId)))
      )
      .sort((a, b) => new Date(b.time || b.createdAt || 0) - new Date(a.time || a.createdAt || 0));
  }, [notifications, currentUser, userRole]);

  const visibleNotifs = useMemo(() => {
    if (filter === 'unread') return myNotifs.filter(n => !n.read);
    return myNotifs;
  }, [myNotifs, filter]);

  const unreadCount = useMemo(() => myNotifs.filter(n => !n.read).length, [myNotifs]);

  const resolveSafeTarget = (n) => {
    const link = n?.link || '';
    if (userRole === 'cashier') {
      if (link.startsWith('/salary') || link.startsWith('/staff') || link.startsWith('/inventory') || link.startsWith('/coder-portal')) {
        return '/billing#invoices';
      }
    }
    if (link) return link;
    const msg = String(n?.message || '').toLowerCase();
    if (n?.type === 'payment' || msg.includes('payment') || msg.includes('invoice')) return '/billing#payments';
    if (msg.includes('appointment')) return '/appointments';
    if (msg.includes('repair') || msg.includes('order')) return '/repairs';
    if (msg.includes('vehicle')) return '/vehicles';
    if (msg.includes('customer')) return '/customers';
    return '/dashboard';
  };

  const getIcon = (n) => {
    if (n.type === 'payment') return <CreditCard size={18} style={{ color: '#10b981' }} />;
    if (n.type === 'warning' || n.type === 'alert') return <AlertTriangle size={18} style={{ color: '#f59e0b' }} />;
    if (n.type === 'message') return <MessageSquare size={18} style={{ color: '#6366f1' }} />;
    if (n.type === 'repair') return <Wrench size={18} style={{ color: '#3b82f6' }} />;
    return <Bell size={18} style={{ color: 'var(--primary, #6366f1)' }} />;
  };

  return (
    <div className="page-container" style={{ maxWidth: 960, margin: '0 auto', padding: '20px 16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.5rem', display: 'flex', alignItems: 'center', gap: 10 }}>
            <Bell size={22} /> {t('Notifications')}
          </h1>
          <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
            {unreadCount > 0 ? `${unreadCount} ${t('unread notification(s)')}` : t('You are all caught up')}
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn-secondary ${filter === 'all' ? 'active' : ''}`}
            onClick={() => setFilter('all')}
          >
            {t('All')} ({myNotifs.length})
          </button>
          <button
            type="button"
            className={`btn-secondary ${filter === 'unread' ? 'active' : ''}`}
            onClick={() => setFilter('unread')}
          >
            {t('Unread')} ({unreadCount})
          </button>
          {myNotifs.length > 0 && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                myNotifs.filter(n => !n.read).forEach(n => markNotifRead(n.id));
              }}
            >
              <CheckCheck size={15} /> {t('Mark All Read')}
            </button>
          )}
          {myNotifs.length > 0 && (
            <button type="button" className="btn-secondary" onClick={clearNotifications}>
              <Trash2 size={15} /> {t('Clear All')}
            </button>
          )}
        </div>
      </div>

      {visibleNotifs.length === 0 ? (
        <div className="glass-card" style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
          <Bell size={40} style={{ opacity: 0.4, marginBottom: 10 }} />
          <div style={{ fontWeight: 600 }}>{t('No notifications to show')}</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {visibleNotifs.map(n => {
            const ts = n.time || n.createdAt;
            return (
              <div
                key={n.id}
                className="glass-card"
                onClick={() => {
                  if (!n.read) markNotifRead(n.id);
                  navigate(resolveSafeTarget(n));
                }}
                style={{
                  padding: '14px 16px',
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 14,
                  cursor: 'pointer',
                  borderLeft: n.read ? '3px solid transparent' : '3px solid var(--primary, #6366f1)',
                  opacity: n.read ? 0.78 : 1
                }}
              >
                <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', minWidth: 0 }}>
                  <div style={{ marginTop: 2 }}>{getIcon(n)}</div>
                  <div style={{ minWidth: 0 }}>
                    {n.title && <div style={{ fontWeight: 700, marginBottom: 3 }}>{n.title}</div>}
                    <div style={{ fontSize: '0.92rem', lineHeight: 1.45 }}>{n.message}</div>
                    {ts && (
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 5, display: 'flex', alignItems: 'center', gap: 5 }}>
                        <Clock size={12} /> {formatDate ? formatDate(ts) : new Date(ts).toLocaleDateString()} {formatTime ? formatTime(ts) : ''}
                      </div>
                    )}
                  </div>
                </div>
                <ArrowUpRight size={16} style={{ flexShrink: 0, opacity: 0.6, marginTop: 4 }} />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
