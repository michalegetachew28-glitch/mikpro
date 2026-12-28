import React, { useState, useEffect, useCallback } from 'react';
import {
  User, Lock, Shield, ShieldCheck, KeyRound, Smartphone, Monitor,
  Globe, Bell, Sliders, RefreshCw, LogOut, Trash2,
  AlertTriangle, Copy, Eye, EyeOff, Mail
} from 'lucide-react';
import { api } from '../services/api';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { evaluatePasswordStrength } from '../utils/passwordPolicy';
import PasswordStrengthIndicator from './PasswordStrengthIndicator';

const DEFAULT_QUESTIONS = [
  'What was the name of your first vehicle or garage?',
  'In what city did you start your first business?',
  'What is the name of your childhood best friend?'
];

const PlatformOwnerSecurityPanel = () => {
  const { showToast } = useAppContext();
  const { currentUser, setCurrentUser } = useAuth();

  const [subTab, setSubTab] = useState('profile');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [profile, setProfile] = useState({
    name: '', email: '', phone: '', title: '', bio: '', avatarUrl: '', emailVerified: false, passwordChangedAt: null
  });
  const [profilePassword, setProfilePassword] = useState('');

  const [security, setSecurity] = useState({
    twoFactorEnabled: false, twoFactorMethod: 'totp', securityQuestions: [], securityQuestionsCount: 0
  });
  const [loginProtection, setLoginProtection] = useState({
    maxLoginAttempts: 5,
    lockoutDurationMinutes: 15,
    suspiciousLoginAlertEnabled: true,
    require2FAForSensitiveActions: false,
    sessionTimeoutMinutes: 10080,
    failedLoginAttempts: 0,
    lockedUntil: null,
  });
  const [protectionPassword, setProtectionPassword] = useState('');

  const [preferences, setPreferences] = useState({
    language: 'en',
    appearance: 'midnight',
    notificationPreferences: {
      emailAlerts: true,
      suspiciousLoginAlerts: true,
      newGarageAlerts: true,
      paymentAlerts: true,
      supportTicketAlerts: true,
    }
  });

  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtpCode, setEmailOtpCode] = useState('');
  const [emailDevOtp, setEmailDevOtp] = useState('');

  const [pwdForm, setPwdForm] = useState({
    currentPassword: '', newPassword: '', confirmPassword: '', twoFactorCode: '', revokeOtherSessions: true
  });
  const [showPwd, setShowPwd] = useState(false);

  const [twoFaPassword, setTwoFaPassword] = useState('');
  const [twoFaMethod, setTwoFaMethod] = useState('totp');
  const [twoFaSetupData, setTwoFaSetupData] = useState(null);
  const [twoFaVerifyCode, setTwoFaVerifyCode] = useState('');
  const [twoFaDisableCode, setTwoFaDisableCode] = useState('');

  const [sqPassword, setSqPassword] = useState('');
  const [sqList, setSqList] = useState([
    { question: DEFAULT_QUESTIONS[0], answer: '' },
    { question: DEFAULT_QUESTIONS[1], answer: '' },
    { question: DEFAULT_QUESTIONS[2], answer: '' },
  ]);

  const [sessions, setSessions] = useState([]);
  const [loginLogs, setLoginLogs] = useState([]);
  const [revokePassword, setRevokePassword] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, sess] = await Promise.all([
        api.getOwnerSecurityOverview(),
        api.getOwnerSessions()
      ]);
      if (ov?.profile) setProfile(ov.profile);
      if (ov?.security) {
        setSecurity(ov.security);
        setTwoFaMethod(ov.security.twoFactorMethod || 'totp');
        if (Array.isArray(ov.security.securityQuestions) && ov.security.securityQuestions.length > 0) {
          setSqList(ov.security.securityQuestions.map(q => ({ question: q.question, answer: '' })));
        }
      }
      if (ov?.loginProtection) setLoginProtection(ov.loginProtection);
      if (ov?.preferences) setPreferences(ov.preferences);
      setSessions(sess?.sessions || []);
      setLoginLogs(sess?.loginLogs || []);
    } catch (err) {
      showToast(err.message || 'Failed to load security settings', 'danger');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateOwnerProfile({
        ...profile,
        currentPassword: profilePassword || undefined,
      });
      if (res?.profile) {
        setProfile(res.profile);
        setProfilePassword('');
        const updatedUser = {
          ...currentUser,
          name: res.profile.name,
          email: res.profile.email,
          phone: res.profile.phone,
          title: res.profile.title,
          bio: res.profile.bio,
          avatarUrl: res.profile.avatarUrl,
        };
        setCurrentUser(updatedUser);
        localStorage.setItem('garage_current_user', JSON.stringify(updatedUser));
        showToast('Platform Owner profile updated.', 'success');
      }
    } catch (err) {
      showToast(err.message || 'Failed to update profile', 'danger');
    } finally {
      setSaving(false);
    }
  };

  const handleSendEmailOtp = async () => {
    try {
      const res = await api.sendOwnerEmailOtp('verify_email');
      setEmailOtpSent(true);
      setEmailDevOtp(res?.devOtpPreview || '');
      showToast(`Verification code sent to ${res?.maskedTarget || profile.email}`, 'success');
    } catch (err) {
      showToast(err.message || 'Failed to send verification code', 'danger');
    }
  };

  const handleVerifyEmailOtp = async () => {
    try {
      const res = await api.verifyOwnerEmailOtp(emailOtpCode);
      if (res?.profile) setProfile(res.profile);
      setEmailOtpSent(false);
      setEmailOtpCode('');
      setEmailDevOtp('');
      showToast('Email verified successfully!', 'success');
    } catch (err) {
      showToast(err.message || 'Invalid verification code', 'danger');
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    const strength = evaluatePasswordStrength(pwdForm.newPassword);
    if (!strength.isValid) {
      showToast('New password does not meet strength requirements.', 'danger');
      return;
    }
    if (pwdForm.newPassword !== pwdForm.confirmPassword) {
      showToast('New password and confirm password do not match.', 'danger');
      return;
    }
    setSaving(true);
    try {
      const res = await api.changeOwnerPassword(pwdForm);
      if (res?.success) {
        showToast(res.message || 'Password changed successfully.', 'success');
        setPwdForm({ currentPassword: '', newPassword: '', confirmPassword: '', twoFactorCode: '', revokeOtherSessions: true });
        loadOverview();
      }
    } catch (err) {
      showToast(err.message || 'Failed to change password', 'danger');
    } finally {
      setSaving(false);
    }
  };

  const handleStart2FASetup = async () => {
    setSaving(true);
    try {
      const res = await api.setupOwner2FA({ currentPassword: twoFaPassword, method: twoFaMethod });
      setTwoFaSetupData(res);
      showToast(
        twoFaMethod === 'totp'
          ? 'Scan the QR code or enter the secret in your authenticator app.'
          : `Verification code sent to ${res?.maskedTarget}`,
        'success'
      );
    } catch (err) {
      showToast(err.message || 'Failed to start 2FA setup', 'danger');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirm2FASetup = async () => {
    setSaving(true);
    try {
      const res = await api.verifyOwner2FASetup({
        method: twoFaSetupData?.method || twoFaMethod,
        code: twoFaVerifyCode,
      });
      if (res?.security) setSecurity(res.security);
      setTwoFaSetupData(null);
      setTwoFaVerifyCode('');
      setTwoFaPassword('');
      showToast('Two-Factor Authentication (2FA) is now enabled!', 'success');
    } catch (err) {
      showToast(err.message || 'Invalid 2FA verification code', 'danger');
    } finally {
      setSaving(false);
    }
  };

  const handleDisable2FA = async () => {
    setSaving(true);
    try {
      const res = await api.disableOwner2FA({ currentPassword: twoFaPassword, code: twoFaDisableCode });
      if (res?.security) setSecurity(res.security);
      setTwoFaPassword('');
      setTwoFaDisableCode('');
      showToast('Two-Factor Authentication disabled.', 'success');
    } catch (err) {
      showToast(err.message || 'Failed to disable 2FA', 'danger');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSecurityQuestions = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateOwnerSecurityQuestions({
        currentPassword: sqPassword,
        questions: sqList.filter(q => q.question.trim() && q.answer.trim()),
      });
      if (res?.security) setSecurity(res.security);
      setSqPassword('');
      setSqList(prev => prev.map(q => ({ ...q, answer: '' })));
      showToast('Security questions saved and securely hashed.', 'success');
    } catch (err) {
      showToast(err.message || 'Failed to save security questions', 'danger');
    } finally {
      setSaving(false);
    }
  };

  const handleRevokeSession = async (sessionId) => {
    try {
      await api.revokeOwnerSession(sessionId);
      showToast('Session revoked.', 'success');
      loadOverview();
    } catch (err) {
      showToast(err.message || 'Failed to revoke session', 'danger');
    }
  };

  const handleRevokeOtherSessions = async () => {
    try {
      const res = await api.revokeOtherOwnerSessions(revokePassword);
      setRevokePassword('');
      showToast(`Signed out ${res?.revokedCount || 0} other session(s).`, 'success');
      loadOverview();
    } catch (err) {
      showToast(err.message || 'Failed to sign out other devices', 'danger');
    }
  };

  const handleSaveLoginProtection = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateOwnerPreferences({
        ...loginProtection,
        currentPassword: protectionPassword,
      });
      if (res?.loginProtection) setLoginProtection(res.loginProtection);
      setProtectionPassword('');
      showToast('Login protection policies updated.', 'success');
    } catch (err) {
      showToast(err.message || 'Failed to update login protection', 'danger');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSystemPreferences = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateOwnerPreferences(preferences);
      if (res?.preferences) setPreferences(res.preferences);
      showToast('Platform Owner preferences saved.', 'success');
    } catch (err) {
      showToast(err.message || 'Failed to save preferences', 'danger');
    } finally {
      setSaving(false);
    }
  };

  const tabs = [
    { id: 'profile', label: 'Profile Settings', icon: User },
    { id: 'password', label: 'Change Password', icon: Lock },
    { id: 'security', label: '2FA & Security Questions', icon: ShieldCheck },
    { id: 'sessions', label: 'Sessions & Login History', icon: Monitor },
    { id: 'protection', label: 'Login Protection', icon: Shield },
    { id: 'preferences', label: 'Preferences', icon: Sliders },
  ];

  if (loading) {
    return (
      <div className="sap-panel">
        <div style={{ padding: 40, textAlign: 'center', color: 'var(--sap-text-muted)' }}>
          Loading Platform Owner Security Center...
        </div>
      </div>
    );
  }

  return (
    <div className="sap-panel">
      <div className="sap-panel-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2>Platform Owner Settings &amp; Security Center</h2>
          <p className="sap-panel-sub">
            Manage credentials, 2FA, security questions, active sessions, login protection, and preferences
          </p>
        </div>
        <button type="button" className="sap-btn-ghost" onClick={loadOverview}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      <div className="sap-sec-tabs">
        {tabs.map(t => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              className={`sap-sec-tab ${subTab === t.id ? 'active' : ''}`}
              onClick={() => setSubTab(t.id)}
            >
              <Icon size={15} /> {t.label}
            </button>
          );
        })}
      </div>

      {subTab === 'profile' && (
        <div className="sap-sec-grid">
          <form className="sap-sec-card" onSubmit={handleSaveProfile}>
            <h4><User size={17} /> Platform Owner Profile</h4>
            <p className="sap-sec-card-sub">
              Update your display name, email, phone number, and title. Changing email or phone requires your current password.
            </p>
            <div className="sap-form-group">
              <label className="sap-form-label">Full Name</label>
              <input className="sap-form-input" value={profile.name} onChange={e => setProfile({ ...profile, name: e.target.value })} required />
            </div>
            <div className="sap-form-group">
              <label className="sap-form-label">Email Address</label>
              <input type="email" className="sap-form-input" value={profile.email} onChange={e => setProfile({ ...profile, email: e.target.value })} required />
            </div>
            <div className="sap-form-group">
              <label className="sap-form-label">Phone Number</label>
              <input className="sap-form-input" value={profile.phone} onChange={e => setProfile({ ...profile, phone: e.target.value })} required />
            </div>
            <div className="sap-form-group">
              <label className="sap-form-label">Role Title</label>
              <input className="sap-form-input" value={profile.title} onChange={e => setProfile({ ...profile, title: e.target.value })} />
            </div>
            <div className="sap-form-group">
              <label className="sap-form-label">Profile Bio / Notes</label>
              <textarea className="sap-form-input" rows={2} value={profile.bio || ''} onChange={e => setProfile({ ...profile, bio: e.target.value })} />
            </div>
            <div className="sap-form-group">
              <label className="sap-form-label">Current Password (required if changing email/phone)</label>
              <input type="password" className="sap-form-input" value={profilePassword} onChange={e => setProfilePassword(e.target.value)} placeholder="Enter current password" />
            </div>
            <button type="submit" className="sap-btn-primary" disabled={saving}>
              {saving ? 'Saving...' : 'Save Profile'}
            </button>
          </form>

          <div className="sap-sec-card">
            <h4><Mail size={17} /> Email Verification (OTP)</h4>
            <p className="sap-sec-card-sub">
              Verify your Platform Owner email address for OTP alerts and account recovery.
            </p>
            <div style={{ marginBottom: 14 }}>
              Status:{' '}
              <span className={`sap-badge ${profile.emailVerified ? 'badge-active' : 'badge-pending'}`}>
                {profile.emailVerified ? 'Verified' : 'Unverified'}
              </span>
            </div>
            {!profile.emailVerified && (
              <>
                <button type="button" className="sap-btn-primary" onClick={handleSendEmailOtp}>
                  Send Email OTP
                </button>
                {emailOtpSent && (
                  <div style={{ marginTop: 14 }}>
                    {emailDevOtp && (
                      <div style={{ fontSize: '0.78rem', color: '#fbbf24', marginBottom: 8 }}>
                        Local Dev Preview Code: <strong>{emailDevOtp}</strong>
                      </div>
                    )}
                    <div className="sap-form-group">
                      <label className="sap-form-label">Enter 6-Digit OTP</label>
                      <input className="sap-form-input" value={emailOtpCode} onChange={e => setEmailOtpCode(e.target.value)} placeholder="123456" maxLength={6} />
                    </div>
                    <button type="button" className="sap-btn-primary" onClick={handleVerifyEmailOtp}>
                      Verify Email
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {subTab === 'password' && (
        <form className="sap-sec-card" style={{ maxWidth: 560 }} onSubmit={handleChangePassword}>
          <h4><Lock size={17} /> Change Platform Owner Password</h4>
          <p className="sap-sec-card-sub">
            Last changed: {profile.passwordChangedAt ? new Date(profile.passwordChangedAt).toLocaleString() : 'N/A'}. All passwords are hashed with bcrypt.
          </p>
          <div className="sap-form-group">
            <label className="sap-form-label">Current Password</label>
            <div style={{ position: 'relative' }}>
              <input
                type={showPwd ? 'text' : 'password'}
                className="sap-form-input"
                value={pwdForm.currentPassword}
                onChange={e => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
                required
              />
              <button
                type="button"
                onClick={() => setShowPwd(!showPwd)}
                style={{ position: 'absolute', right: 10, top: 10, background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}
              >
                {showPwd ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>
          <div className="sap-form-group">
            <label className="sap-form-label">New Password</label>
            <input
              type={showPwd ? 'text' : 'password'}
              className="sap-form-input"
              value={pwdForm.newPassword}
              onChange={e => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
              required
            />
            <PasswordStrengthIndicator password={pwdForm.newPassword} />
          </div>
          <div className="sap-form-group">
            <label className="sap-form-label">Confirm New Password</label>
            <input
              type={showPwd ? 'text' : 'password'}
              className="sap-form-input"
              value={pwdForm.confirmPassword}
              onChange={e => setPwdForm({ ...pwdForm, confirmPassword: e.target.value })}
              required
            />
          </div>
          {loginProtection.require2FAForSensitiveActions && security.twoFactorEnabled && (
            <div className="sap-form-group">
              <label className="sap-form-label">2FA Verification Code</label>
              <input
                className="sap-form-input"
                value={pwdForm.twoFactorCode}
                onChange={e => setPwdForm({ ...pwdForm, twoFactorCode: e.target.value })}
                placeholder="6-digit code"
                maxLength={6}
                required
              />
            </div>
          )}
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, fontSize: '0.85rem', color: '#cbd5e1', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={pwdForm.revokeOtherSessions}
              onChange={e => setPwdForm({ ...pwdForm, revokeOtherSessions: e.target.checked })}
            />
            Sign out all other active devices after changing password
          </label>
          <button type="submit" className="sap-btn-primary" disabled={saving}>
            {saving ? 'Updating...' : 'Update Password'}
          </button>
        </form>
      )}

      {subTab === 'security' && (
        <div className="sap-sec-grid">
          <div className="sap-sec-card">
            <h4><Smartphone size={17} /> Two-Factor Authentication (2FA)</h4>
            <p className="sap-sec-card-sub">
              Protect your Platform Owner sign-in with an Authenticator App (TOTP) or Email OTP.
            </p>
            <div style={{ marginBottom: 14 }}>
              Status:{' '}
              <span className={`sap-badge ${security.twoFactorEnabled ? 'badge-active' : 'badge-suspended'}`}>
                {security.twoFactorEnabled ? `Enabled (${security.twoFactorMethod?.toUpperCase()})` : 'Disabled'}
              </span>
            </div>

            {!security.twoFactorEnabled ? (
              <>
                <div className="sap-form-group">
                  <label className="sap-form-label">2FA Method</label>
                  <select className="sap-form-input" value={twoFaMethod} onChange={e => setTwoFaMethod(e.target.value)}>
                    <option value="totp">Authenticator App (Google Authenticator / Authy)</option>
                    <option value="email_otp">Email One-Time Passcode (OTP)</option>
                  </select>
                </div>
                <div className="sap-form-group">
                  <label className="sap-form-label">Current Password (Required)</label>
                  <input type="password" className="sap-form-input" value={twoFaPassword} onChange={e => setTwoFaPassword(e.target.value)} placeholder="Confirm your password" />
                </div>
                <button type="button" className="sap-btn-primary" onClick={handleStart2FASetup} disabled={saving || !twoFaPassword}>
                  Start 2FA Setup
                </button>

                {twoFaSetupData && (
                  <div style={{ marginTop: 16, padding: 14, borderRadius: 12, background: 'rgba(30,41,59,0.75)', border: '1px solid rgba(99,102,241,0.35)' }}>
                    {twoFaSetupData.method === 'totp' && (
                      <>
                        <div style={{ textAlign: 'center', marginBottom: 10 }}>
                          <img
                            src={`https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(twoFaSetupData.otpauthUrl)}`}
                            alt="2FA QR Code"
                            style={{ borderRadius: 8, background: '#fff', padding: 6 }}
                          />
                        </div>
                        <div style={{ fontSize: '0.78rem', color: '#cbd5e1', marginBottom: 10, wordBreak: 'break-all' }}>
                          Manual Secret: <code>{twoFaSetupData.secret}</code>{' '}
                          <button
                            type="button"
                            className="sap-btn-xs sap-btn-ghost"
                            onClick={() => { navigator.clipboard?.writeText(twoFaSetupData.secret); showToast('Secret copied!', 'success'); }}
                          >
                            <Copy size={12} /> Copy
                          </button>
                        </div>
                      </>
                    )}
                    {twoFaSetupData.devOtpPreview && (
                      <div style={{ fontSize: '0.78rem', color: '#fbbf24', marginBottom: 8 }}>
                        Local Dev Preview Code: <strong>{twoFaSetupData.devOtpPreview}</strong>
                      </div>
                    )}
                    <div className="sap-form-group">
                      <label className="sap-form-label">Enter 6-Digit Verification Code</label>
                      <input className="sap-form-input" value={twoFaVerifyCode} onChange={e => setTwoFaVerifyCode(e.target.value)} maxLength={6} placeholder="123456" />
                    </div>
                    <button type="button" className="sap-btn-primary" onClick={handleConfirm2FASetup} disabled={saving}>
                      Verify &amp; Enable 2FA
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="sap-form-group">
                  <label className="sap-form-label">Current Password</label>
                  <input type="password" className="sap-form-input" value={twoFaPassword} onChange={e => setTwoFaPassword(e.target.value)} />
                </div>
                {security.twoFactorMethod === 'totp' && (
                  <div className="sap-form-group">
                    <label className="sap-form-label">Authenticator 6-Digit Code</label>
                    <input className="sap-form-input" value={twoFaDisableCode} onChange={e => setTwoFaDisableCode(e.target.value)} maxLength={6} placeholder="123456" />
                  </div>
                )}
                <button type="button" className="sap-btn-danger" onClick={handleDisable2FA} disabled={saving || !twoFaPassword}>
                  Disable 2FA
                </button>
              </>
            )}
          </div>

          <form className="sap-sec-card" onSubmit={handleSaveSecurityQuestions}>
            <h4><KeyRound size={17} /> Security Questions ({security.securityQuestionsCount} configured)</h4>
            <p className="sap-sec-card-sub">
              Used for Platform Owner account recovery. Answers are irreversibly hashed with bcrypt and never stored as plain text.
            </p>
            {sqList.map((sq, idx) => (
              <div key={idx} style={{ marginBottom: 12, paddingBottom: 10, borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                <div className="sap-form-group">
                  <label className="sap-form-label">Question #{idx + 1}</label>
                  <input
                    className="sap-form-input"
                    value={sq.question}
                    onChange={e => {
                      const next = [...sqList];
                      next[idx] = { ...next[idx], question: e.target.value };
                      setSqList(next);
                    }}
                    required={idx < 2}
                  />
                </div>
                <div className="sap-form-group">
                  <label className="sap-form-label">Answer #{idx + 1}</label>
                  <input
                    type="password"
                    className="sap-form-input"
                    value={sq.answer}
                    placeholder="Enter new answer"
                    onChange={e => {
                      const next = [...sqList];
                      next[idx] = { ...next[idx], answer: e.target.value };
                      setSqList(next);
                    }}
                    required={idx < 2}
                  />
                </div>
              </div>
            ))}
            <div className="sap-form-group">
              <label className="sap-form-label">Current Password (Required)</label>
              <input type="password" className="sap-form-input" value={sqPassword} onChange={e => setSqPassword(e.target.value)} required />
            </div>
            <button type="submit" className="sap-btn-primary" disabled={saving}>
              Save Security Questions
            </button>
          </form>
        </div>
      )}

      {subTab === 'sessions' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="sap-sec-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
              <div>
                <h4><Monitor size={17} /> Active Sessions ({sessions.length})</h4>
                <p className="sap-sec-card-sub" style={{ marginBottom: 0 }}>
                  Devices currently signed into your Platform Owner account.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  type="password"
                  className="sap-form-input"
                  style={{ width: 180 }}
                  placeholder="Current password..."
                  value={revokePassword}
                  onChange={e => setRevokePassword(e.target.value)}
                />
                <button
                  type="button"
                  className="sap-btn-danger"
                  disabled={!revokePassword}
                  onClick={handleRevokeOtherSessions}
                >
                  <LogOut size={14} /> Logout Other Devices
                </button>
              </div>
            </div>

            {sessions.length === 0 ? (
              <div style={{ padding: 16, opacity: 0.7 }}>No active tracked sessions yet.</div>
            ) : (
              sessions.map(s => (
                <div key={s.id} className="sap-sec-session-item">
                  <div>
                    <div style={{ fontWeight: 700, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: 8 }}>
                      {s.deviceName || 'Unknown Device'}
                      {s.isCurrent && <span className="sap-badge badge-active">Current Session</span>}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--sap-text-muted)', marginTop: 3 }}>
                      IP: {s.ipAddress || 'Unknown'} • Location: {s.location || 'Unknown'} • Last active: {new Date(s.lastActiveAt).toLocaleString()}
                    </div>
                  </div>
                  {!s.isCurrent && (
                    <button type="button" className="sap-btn-xs sap-btn-danger" onClick={() => handleRevokeSession(s.id)}>
                      <Trash2 size={12} /> Revoke
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="sap-sec-card">
            <h4><Globe size={17} /> Recent Login History</h4>
            <p className="sap-sec-card-sub">
              Last 30 sign-in, lockout, and recovery events for your Platform Owner account.
            </p>
            <div style={{ overflowX: 'auto' }}>
              <table className="sap-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Status</th>
                    <th>Device</th>
                    <th>IP Address</th>
                    <th>Location</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {loginLogs.map(log => (
                    <tr key={log.id}>
                      <td>{new Date(log.createdAt).toLocaleString()}</td>
                      <td>
                        <span className={`sap-badge ${log.status === 'success' ? 'badge-active' : log.status === 'recovered' ? 'badge-pending' : 'badge-suspended'}`}>
                          {log.status}
                        </span>
                        {log.isSuspicious && (
                          <span className="sap-badge badge-suspended" style={{ marginLeft: 6 }}>
                            <AlertTriangle size={11} /> Suspicious
                          </span>
                        )}
                      </td>
                      <td>{log.deviceName || 'Unknown'}</td>
                      <td className="sap-mono">{log.ipAddress || '—'}</td>
                      <td>{log.location || '—'}</td>
                      <td>{log.reason || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === 'protection' && (
        <form className="sap-sec-card" style={{ maxWidth: 640 }} onSubmit={handleSaveLoginProtection}>
          <h4><Shield size={17} /> Login Protection &amp; Lockout Policy</h4>
          <p className="sap-sec-card-sub">
            Configure brute-force attempt limits, lockout duration, suspicious-login alerts, and sensitive action 2FA enforcement.
          </p>
          <div className="sap-form-group">
            <label className="sap-form-label">Max Failed Login Attempts (3–20)</label>
            <input
              type="number"
              min={3}
              max={20}
              className="sap-form-input"
              value={loginProtection.maxLoginAttempts}
              onChange={e => setLoginProtection({ ...loginProtection, maxLoginAttempts: Number(e.target.value) })}
            />
          </div>
          <div className="sap-form-group">
            <label className="sap-form-label">Lockout Duration (minutes)</label>
            <input
              type="number"
              min={1}
              max={1440}
              className="sap-form-input"
              value={loginProtection.lockoutDurationMinutes}
              onChange={e => setLoginProtection({ ...loginProtection, lockoutDurationMinutes: Number(e.target.value) })}
            />
          </div>
          <div className="sap-form-group">
            <label className="sap-form-label">Session Timeout (minutes)</label>
            <input
              type="number"
              min={15}
              max={43200}
              className="sap-form-input"
              value={loginProtection.sessionTimeoutMinutes}
              onChange={e => setLoginProtection({ ...loginProtection, sessionTimeoutMinutes: Number(e.target.value) })}
            />
          </div>
          <div className="sap-sec-toggle-row">
            <div>
              <div style={{ fontWeight: 600, color: '#f8fafc' }}>Suspicious Login Alerts</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--sap-text-muted)' }}>Create a security alert on new IP/device sign-in or lockouts</div>
            </div>
            <input
              type="checkbox"
              checked={loginProtection.suspiciousLoginAlertEnabled}
              onChange={e => setLoginProtection({ ...loginProtection, suspiciousLoginAlertEnabled: e.target.checked })}
            />
          </div>
          <div className="sap-sec-toggle-row">
            <div>
              <div style={{ fontWeight: 600, color: '#f8fafc' }}>Require 2FA for Password Changes</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--sap-text-muted)' }}>Enforce 2FA code verification when changing password</div>
            </div>
            <input
              type="checkbox"
              checked={loginProtection.require2FAForSensitiveActions}
              onChange={e => setLoginProtection({ ...loginProtection, require2FAForSensitiveActions: e.target.checked })}
            />
          </div>
          <div className="sap-form-group" style={{ marginTop: 14 }}>
            <label className="sap-form-label">Current Password (Required to update protection policy)</label>
            <input type="password" className="sap-form-input" value={protectionPassword} onChange={e => setProtectionPassword(e.target.value)} required />
          </div>
          <button type="submit" className="sap-btn-primary" disabled={saving}>
            {saving ? 'Saving...' : 'Save Protection Policy'}
          </button>
        </form>
      )}

      {subTab === 'preferences' && (
        <form className="sap-sec-card" style={{ maxWidth: 640 }} onSubmit={handleSaveSystemPreferences}>
          <h4><Bell size={17} /> System &amp; Notification Preferences</h4>
          <p className="sap-sec-card-sub">
            Customize Platform Owner language, portal appearance, and real-time notification preferences.
          </p>
          <div className="sap-form-group">
            <label className="sap-form-label">Preferred Language</label>
            <select className="sap-form-input" value={preferences.language} onChange={e => setPreferences({ ...preferences, language: e.target.value })}>
              <option value="en">English</option>
              <option value="am">Amharic (አማርኛ)</option>
            </select>
          </div>
          <div className="sap-form-group">
            <label className="sap-form-label">Portal Appearance</label>
            <select className="sap-form-input" value={preferences.appearance} onChange={e => setPreferences({ ...preferences, appearance: e.target.value })}>
              <option value="midnight">Midnight Indigo (Default)</option>
              <option value="slate">Dark Slate</option>
              <option value="obsidian">Obsidian Black</option>
            </select>
          </div>
          {[
            { key: 'emailAlerts', label: 'Email Security Alerts' },
            { key: 'suspiciousLoginAlerts', label: 'Suspicious Login Notifications' },
            { key: 'newGarageAlerts', label: 'New Garage Registration Alerts' },
            { key: 'paymentAlerts', label: 'Subscription & Payment Alerts' },
            { key: 'supportTicketAlerts', label: 'Support Ticket & Message Alerts' },
          ].map(item => (
            <div key={item.key} className="sap-sec-toggle-row">
              <span style={{ fontWeight: 500, color: '#f8fafc' }}>{item.label}</span>
              <input
                type="checkbox"
                checked={Boolean(preferences.notificationPreferences?.[item.key])}
                onChange={e => setPreferences({
                  ...preferences,
                  notificationPreferences: {
                    ...(preferences.notificationPreferences || {}),
                    [item.key]: e.target.checked
                  }
                })}
              />
            </div>
          ))}
          <button type="submit" className="sap-btn-primary" style={{ marginTop: 14 }} disabled={saving}>
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
        </form>
      )}
    </div>
  );
};

export default PlatformOwnerSecurityPanel;
