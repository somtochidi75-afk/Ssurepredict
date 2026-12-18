import React, { useState, useEffect } from 'react';
import {
  Palette,
  Layout,
  Tv,
  Layers,
  FileText,
  Sparkles,
  Save,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  ShieldCheck,
  Sliders,
  ExternalLink,
  KeyRound,
  Mail,
  Phone,
  Smartphone,
  ShieldAlert,
  Loader2,
  Trash2,
  Lock,
  Send,
  Users,
  Ban,
  UserCheck,
  UserX,
  RefreshCw
} from 'lucide-react';
import { updatePassword, updateEmail } from 'firebase/auth';
import {
  auth,
  SiteSettingsData,
  DEFAULT_SITE_SETTINGS,
  saveSiteSettings,
  AdminProfileData,
  DEFAULT_ADMIN_PROFILE,
  subscribeAdminProfile,
  saveAdminProfile,
  normalizePhoneNumber,
  PRIMARY_ADMIN_EMAIL,
  INITIAL_ADMIN_PHONE,
  INITIAL_ADMIN_PHONE_NORMALIZED,
  listAllUsers,
  listBlockedEmails,
  setUserAccountStatus,
  blockEmailAddress,
  unblockEmailAddress,
  type UserProfile,
  type BlockedEmailRecord
} from '../firebase';

interface AdminDashboardProps {
  settings: SiteSettingsData;
  onSettingsSaved: (newSettings: SiteSettingsData) => void;
  userEmail: string;
}

export default function AdminDashboard({ settings, onSettingsSaved, userEmail }: AdminDashboardProps) {
  const [activeSubTab, setActiveSubTab] = useState<
    'theme' | 'header' | 'hero' | 'landing' | 'footer' | 'users' | 'account' | 'ai-helper'
  >('theme');
  const [formData, setFormData] = useState<SiteSettingsData>({ ...settings });
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Admin Profile & Recovery Contacts state
  const [adminProfile, setAdminProfile] = useState<AdminProfileData>(DEFAULT_ADMIN_PROFILE);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminPhone, setNewAdminPhone] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [newAdminPasswordConfirm, setNewAdminPasswordConfirm] = useState('');
  const [recoveryEmailInput, setRecoveryEmailInput] = useState('');
  const [recoveryPhoneInput, setRecoveryPhoneInput] = useState('');

  // OTP Verification state
  const [otpAction, setOtpAction] = useState<'email' | 'phone' | 'password' | 'recovery' | null>(null);
  const [otpChannel, setOtpChannel] = useState<'email' | 'phone'>('email');
  const [otpCode, setOtpCode] = useState('');
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpDeliveryMessage, setOtpDeliveryMessage] = useState<string | null>(null);
  const [otpDebugCode, setOtpDebugCode] = useState<string | null>(null);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [accountSuccess, setAccountSuccess] = useState<string | null>(null);

  // User & Blocked Email Access Control state
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [blockedEmailsList, setBlockedEmailsList] = useState<BlockedEmailRecord[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userActionBusy, setUserActionBusy] = useState<string | null>(null);
  const [manualBlockEmail, setManualBlockEmail] = useState('');
  const [manualBlockReason, setManualBlockReason] = useState('');
  const [userControlError, setUserControlError] = useState<string | null>(null);

  // AI Studio Helper state
  const [featureRequest, setFeatureRequest] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const loadUsersAndBlocked = async () => {
    setLoadingUsers(true);
    setUserControlError(null);
    try {
      const [uList, bList] = await Promise.all([listAllUsers(), listBlockedEmails()]);
      setUsersList(uList);
      setBlockedEmailsList(bList);
    } catch (err: any) {
      setUserControlError(err?.message || 'Failed to load user records.');
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    if (activeSubTab === 'users') {
      loadUsersAndBlocked();
    }
  }, [activeSubTab]);

  useEffect(() => {
    const unsubscribe = subscribeAdminProfile((profile) => {
      setAdminProfile(profile);
      setRecoveryEmailInput(profile.recoveryEmail || '');
      setRecoveryPhoneInput(profile.recoveryPhone || '');
    });
    return () => unsubscribe();
  }, []);

  const handleUpdateUserStatus = async (
    targetUser: UserProfile,
    newStatus: 'active' | 'deactivated' | 'blocked'
  ) => {
    setUserActionBusy(targetUser.uid);
    setUserControlError(null);
    try {
      const reason = newStatus === 'blocked' ? 'Blocked via Admin User Control' : '';
      await setUserAccountStatus(targetUser.uid, targetUser.email, newStatus, reason, userEmail);
      await loadUsersAndBlocked();
      setAccountSuccess(`Updated ${targetUser.email} status to ${newStatus.toUpperCase()}.`);
      setTimeout(() => setAccountSuccess(null), 4000);
    } catch (err: any) {
      setUserControlError(err?.message || 'Unable to update user status.');
    } finally {
      setUserActionBusy(null);
    }
  };

  const handleManualBlockEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualBlockEmail.trim() || !manualBlockEmail.includes('@')) {
      setUserControlError('Please enter a valid Gmail or email address to block.');
      return;
    }
    setUserActionBusy('manual-block');
    setUserControlError(null);
    try {
      await blockEmailAddress(manualBlockEmail.trim(), manualBlockReason.trim(), userEmail);
      setManualBlockEmail('');
      setManualBlockReason('');
      await loadUsersAndBlocked();
      setAccountSuccess('Email address added to blocked list.');
      setTimeout(() => setAccountSuccess(null), 4000);
    } catch (err: any) {
      setUserControlError(err?.message || 'Unable to block email address.');
    } finally {
      setUserActionBusy(null);
    }
  };

  const handleUnblockRecord = async (docId: string) => {
    setUserActionBusy(docId);
    setUserControlError(null);
    try {
      await unblockEmailAddress(docId, false);
      await loadUsersAndBlocked();
    } catch (err: any) {
      setUserControlError(err?.message || 'Unable to unblock email.');
    } finally {
      setUserActionBusy(null);
    }
  };

  const handleColorChange = (key: keyof SiteSettingsData['theme'], val: string) => {
    setFormData((prev) => ({
      ...prev,
      theme: { ...prev.theme, [key]: val },
    }));
  };

  const handleResetColors = () => {
    setFormData((prev) => ({
      ...prev,
      theme: { ...DEFAULT_SITE_SETTINGS.theme },
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(false);
    try {
      await saveSiteSettings(formData, userEmail);
      onSettingsSaved(formData);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 4000);
    } catch (err: any) {
      console.error('Save settings error:', err);
      setSaveError(err?.message || 'Failed to save settings to Firestore.');
    } finally {
      setSaving(false);
    }
  };

  // --- OTP Verification Logic for Sensitive Admin Changes ---
  const handleRequestOtp = async (action: 'email' | 'phone' | 'password' | 'recovery') => {
    setOtpAction(action);
    setOtpError(null);
    setOtpDeliveryMessage(null);
    setOtpDebugCode(null);
    setOtpCode('');
    setOtpSending(true);

    const recipient =
      otpChannel === 'email'
        ? adminProfile.primaryEmail || PRIMARY_ADMIN_EMAIL
        : adminProfile.primaryPhone || INITIAL_ADMIN_PHONE_NORMALIZED;

    try {
      const res = await fetch('/api/admin/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          channel: otpChannel,
          recipient,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to request OTP code.');

      setOtpDeliveryMessage(data.deliveryStatus);
      if (data.debugCode) {
        setOtpDebugCode(data.debugCode);
      }
    } catch (err: any) {
      console.error('OTP request error:', err);
      setOtpError(err?.message || 'Unable to dispatch verification OTP.');
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyAndCommitChange = async () => {
    if (!otpAction) return;
    if (otpCode.trim().length !== 6) {
      setOtpError('Please enter the complete 6-digit verification code.');
      return;
    }

    setOtpVerifying(true);
    setOtpError(null);

    try {
      const res = await fetch('/api/admin/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: otpAction,
          channel: otpChannel,
          code: otpCode.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Invalid or expired OTP code.');

      // OTP Verified! Apply requested change
      if (otpAction === 'password') {
        if (!newAdminPassword || newAdminPassword.length < 6) {
          throw new Error('New password must be at least 6 characters long.');
        }
        if (newAdminPassword !== newAdminPasswordConfirm) {
          throw new Error('New passwords do not match.');
        }
        if (auth.currentUser) {
          await updatePassword(auth.currentUser, newAdminPassword);
        }
        setAccountSuccess('Admin password updated successfully in Firebase Auth.');
        setNewAdminPassword('');
        setNewAdminPasswordConfirm('');
      } else if (otpAction === 'email') {
        const normEmail = newAdminEmail.trim().toLowerCase();
        if (!normEmail || !normEmail.includes('@')) {
          throw new Error('Please enter a valid email address.');
        }
        if (auth.currentUser) {
          try {
            await updateEmail(auth.currentUser, normEmail);
          } catch (e: any) {
            console.warn('Firebase Auth updateEmail notice (requires recent sign-in):', e?.message);
          }
        }
        await saveAdminProfile({ primaryEmail: normEmail }, userEmail);
        setAccountSuccess(`Admin Gmail updated to ${normEmail}.`);
        setNewAdminEmail('');
      } else if (otpAction === 'phone') {
        const normPhone = normalizePhoneNumber(newAdminPhone);
        if (!normPhone || normPhone.length < 10) {
          throw new Error('Please enter a valid phone number (e.g. 09122936643 or +2349122936643).');
        }
        await saveAdminProfile({ primaryPhone: normPhone }, userEmail);
        setAccountSuccess(`Admin phone number updated to ${normPhone}.`);
        setNewAdminPhone('');
      } else if (otpAction === 'recovery') {
        const normRecEmail = recoveryEmailInput.trim().toLowerCase() || null;
        const normRecPhone = recoveryPhoneInput ? normalizePhoneNumber(recoveryPhoneInput) : null;
        await saveAdminProfile({ recoveryEmail: normRecEmail, recoveryPhone: normRecPhone }, userEmail);
        setAccountSuccess('Recovery contacts updated successfully in Cloud Firestore.');
      }

      setOtpAction(null);
      setOtpCode('');
      setOtpDeliveryMessage(null);
      setOtpDebugCode(null);
      setTimeout(() => setAccountSuccess(null), 5000);
    } catch (err: any) {
      console.error('Verify error:', err);
      setOtpError(err?.message || 'Verification failed. Please check the code and try again.');
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleRemoveRecovery = async (field: 'email' | 'phone') => {
    try {
      if (field === 'email') {
        await saveAdminProfile({ recoveryEmail: null }, userEmail);
        setRecoveryEmailInput('');
      } else {
        await saveAdminProfile({ recoveryPhone: null }, userEmail);
        setRecoveryPhoneInput('');
      }
      setAccountSuccess(`Recovery ${field} removed.`);
      setTimeout(() => setAccountSuccess(null), 4000);
    } catch (err: any) {
      setOtpError(err?.message || 'Failed to remove recovery contact.');
    }
  };

  const generateAIStudioPrompt = () => {
    const themeSummary = `
Theme & Live Configuration:
- Primary Color: ${formData.theme.primaryColor}
- Accent Color: ${formData.theme.accentColor}
- Background: ${formData.theme.backgroundColor}
- Card Surface: ${formData.theme.cardColor}
- Brand Name: "${formData.header.brandName}"
- Timezone: Africa/Lagos (WAT)
- Admin Contact: ${adminProfile.primaryEmail} (${adminProfile.primaryPhone})
- Connected Providers: ESPN Scorepanel, DraftKings Live Odds, Sofascore Embeds, Firebase Auth, Cloud Firestore
`.trim();

    return `Do NOT change, redesign, delete, or break any existing sports features, odds generators, API connections, user authentication, or working pages in this app. Keep everything intact.

### CURRENT SITE CONFIGURATION:
${themeSummary}

### REQUESTED NEW FEATURE / CODE CHANGE:
${featureRequest.trim() || 'Describe your requested update here'}

### IMPLEMENTATION REQUIREMENTS:
1. Preserve all existing live match feeds, odds builder calculations, ticket generation, user authentication (Firebase Auth), and role-protected Admin Dashboard.
2. Ensure any new data or configuration remains compatible with Africa/Lagos (WAT) timezone and current theme styling.
3. Verify compilation with compile_applet and lint_applet before concluding.`;
  };

  const handleCopyPrompt = () => {
    const text = generateAIStudioPrompt();
    navigator.clipboard.writeText(text);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2500);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-emerald-950/60 via-zinc-900 to-cyan-950/60 border border-emerald-500/30 rounded-3xl p-6 shadow-2xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-[10px] font-bold tracking-wider uppercase flex items-center gap-1">
              <ShieldCheck className="w-3 h-3" />
              Role: Admin Verified
            </span>
            <span className="text-xs font-mono text-zinc-400">{adminProfile.primaryEmail}</span>
          </div>
          <h2 className="text-2xl font-extrabold text-white tracking-tight flex items-center gap-2.5">
            <Sliders className="w-6 h-6 text-emerald-400" />
            <span>Admin Live Site Customizer</span>
          </h2>
          <p className="text-xs text-zinc-400">
            Settings persist to Cloud Firestore (<code>site_settings/main</code> and <code>admin_config/profile</code>) and apply live across all visitor sessions.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-2 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 font-extrabold px-6 py-3 rounded-2xl text-xs transition shadow-lg shadow-emerald-500/25"
          >
            <Save className={`w-4 h-4 ${saving ? 'animate-spin' : ''}`} />
            <span>{saving ? 'Saving Live...' : 'Publish Live Settings'}</span>
          </button>
        </div>
      </div>

      {/* Notifications */}
      {saveSuccess && (
        <div className="bg-emerald-500/10 border border-emerald-500/40 rounded-2xl px-5 py-3.5 text-xs text-emerald-300 flex items-center gap-2.5 animate-in fade-in">
          <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-400" />
          <span>Site settings saved to Cloud Firestore! All changes are now live across the platform.</span>
        </div>
      )}

      {saveError && (
        <div className="bg-rose-500/10 border border-rose-500/40 rounded-2xl px-5 py-3.5 text-xs text-rose-300 flex items-center gap-2.5 animate-in fade-in">
          <AlertCircle className="w-5 h-5 shrink-0 text-rose-400" />
          <span>{saveError}</span>
        </div>
      )}

      {accountSuccess && (
        <div className="bg-emerald-500/10 border border-emerald-500/40 rounded-2xl px-5 py-3.5 text-xs text-emerald-300 flex items-center gap-2.5 animate-in fade-in">
          <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-400" />
          <span>{accountSuccess}</span>
        </div>
      )}

      {/* Sub Tabs Navigation */}
      <div className="flex flex-wrap gap-2 p-1.5 bg-zinc-950/80 border border-zinc-800 rounded-2xl">
        {[
          { id: 'theme', label: 'Theme & Colors', icon: Palette },
          { id: 'header', label: 'Header & Navigation', icon: Layout },
          { id: 'hero', label: 'Hero Section', icon: Tv },
          { id: 'landing', label: 'Landing Sections', icon: Layers },
          { id: 'footer', label: 'Footer & Disclaimer', icon: FileText },
          { id: 'users', label: 'Users & Access Control', icon: Users },
          { id: 'account', label: 'Account & Recovery (OTP)', icon: KeyRound },
          { id: 'ai-helper', label: 'Update via Google AI Studio', icon: Sparkles },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id as any)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition ${
                active
                  ? 'bg-emerald-500 text-zinc-950 shadow-md shadow-emerald-500/20'
                  : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Theme & Colors */}
      {activeSubTab === 'theme' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-zinc-900/80 border border-zinc-800 rounded-3xl p-6 space-y-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
              <div>
                <h3 className="text-sm font-extrabold text-white">Live Color Palette &amp; Variables</h3>
                <p className="text-xs text-zinc-400">Controls CSS styling and theme accents across the entire application.</p>
              </div>
              <button
                type="button"
                onClick={handleResetColors}
                className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white px-3 py-1.5 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-zinc-700 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset to Default</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {[
                { label: 'Primary Brand Color', key: 'primaryColor', desc: 'Buttons, badges, highlights' },
                { label: 'Secondary / Accent Color', key: 'accentColor', desc: 'Subheadings, live tags, cyan glow' },
                { label: 'Background Color', key: 'backgroundColor', desc: 'Overall site base background' },
                { label: 'Card & Surface Color', key: 'cardColor', desc: 'Panels, modals, fixture blocks' },
                { label: 'Header Background', key: 'headerBg', desc: 'Top navigation bar background' },
                { label: 'Footer Background', key: 'footerBg', desc: 'Bottom footer section background' },
                { label: 'Primary Text Color', key: 'textColor', desc: 'Main typography and headings' },
              ].map((item) => {
                const colorVal = (formData.theme as any)[item.key];
                return (
                  <div key={item.key} className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-4 space-y-2.5">
                    <div>
                      <div className="text-xs font-bold text-white">{item.label}</div>
                      <div className="text-[11px] text-zinc-500">{item.desc}</div>
                    </div>
                    <div className="flex items-center gap-3">
                      <input
                        type="color"
                        value={colorVal}
                        onChange={(e) => handleColorChange(item.key as any, e.target.value)}
                        className="w-10 h-10 rounded-xl cursor-pointer bg-transparent border-0"
                      />
                      <input
                        type="text"
                        value={colorVal}
                        onChange={(e) => handleColorChange(item.key as any, e.target.value)}
                        className="flex-1 bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs font-mono font-bold text-white focus:outline-none focus:border-emerald-500 uppercase"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live Preview Column */}
          <div className="lg:col-span-4 space-y-5">
            <div className="bg-zinc-900/80 border border-zinc-800 rounded-3xl p-6 space-y-4 shadow-xl">
              <h3 className="text-xs font-bold text-emerald-400 uppercase tracking-wider">Live Preview Simulation</h3>
              <div
                style={{
                  backgroundColor: formData.theme.backgroundColor,
                  color: formData.theme.textColor,
                }}
                className="p-5 rounded-2xl border border-zinc-800 space-y-4 shadow-inner"
              >
                <div
                  style={{ backgroundColor: formData.theme.headerBg }}
                  className="p-3 rounded-xl border border-zinc-800 flex items-center justify-between text-xs"
                >
                  <span className="font-extrabold truncate" style={{ color: formData.theme.primaryColor }}>
                    {formData.header.brandName}
                  </span>
                  <span
                    className="text-[10px] px-2 py-0.5 rounded-full"
                    style={{ backgroundColor: `${formData.theme.accentColor}25`, color: formData.theme.accentColor }}
                  >
                    LIVE
                  </span>
                </div>

                <div
                  style={{ backgroundColor: formData.theme.cardColor }}
                  className="p-4 rounded-xl border border-zinc-800 space-y-2"
                >
                  <div className="text-xs font-bold" style={{ color: formData.theme.textColor }}>
                    Card Surface Preview
                  </div>
                  <p className="text-[11px] text-zinc-400">Match fixture statistics and live odds display.</p>
                  <button
                    type="button"
                    style={{ backgroundColor: formData.theme.primaryColor }}
                    className="w-full text-zinc-950 font-extrabold py-2 rounded-xl text-xs shadow-md"
                  >
                    Primary Action Button
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Header & Navigation */}
      {activeSubTab === 'header' && (
        <div className="bg-zinc-900/80 border border-zinc-800 rounded-3xl p-6 space-y-6 shadow-xl">
          <div className="border-b border-zinc-800 pb-4">
            <h3 className="text-sm font-extrabold text-white">Header &amp; Navigation Customization</h3>
            <p className="text-xs text-zinc-400">Brand text, announcement ticker, and navigation labels.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-1.5 md:col-span-2">
              <label className="text-xs font-bold text-zinc-300">Site Brand Name / Logo Text</label>
              <input
                type="text"
                value={formData.header.brandName}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    header: { ...prev.header, brandName: e.target.value },
                  }))
                }
                className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500 font-bold"
              />
            </div>

            <div className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-4 md:col-span-2 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-white">Top Announcement Banner</div>
                  <div className="text-[11px] text-zinc-400">Display global notice ticker at top of page</div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setFormData((prev) => ({
                      ...prev,
                      header: { ...prev.header, showAnnouncement: !prev.header.showAnnouncement },
                    }))
                  }
                  className={`w-12 h-7 rounded-full transition-colors p-1 flex items-center ${
                    formData.header.showAnnouncement ? 'bg-emerald-500' : 'bg-zinc-800'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white transition-transform ${
                      formData.header.showAnnouncement ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {formData.header.showAnnouncement && (
                <input
                  type="text"
                  value={formData.header.announcementText}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      header: { ...prev.header, announcementText: e.target.value },
                    }))
                  }
                  placeholder="Banner announcement message..."
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              )}
            </div>

            {/* Navigation Labels */}
            <div className="md:col-span-2 pt-2 border-t border-zinc-800/80 space-y-4">
              <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider">Navigation Link Labels</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {[
                  { key: 'liveCentre', label: 'Live Match Centre Label' },
                  { key: 'fixtures', label: 'Fixtures & Scores Label' },
                  { key: 'ticketGenerator', label: 'Game Ticket Generator Label' },
                  { key: 'sofascore', label: 'Match Centre Label' },
                  { key: 'predictions', label: 'AI Reports Label' },
                  { key: 'diagnostic', label: 'Diagnostics Panel Label' },
                ].map((item) => (
                  <div key={item.key} className="space-y-1">
                    <label className="text-[11px] text-zinc-400">{item.label}</label>
                    <input
                      type="text"
                      value={(formData.header.navLabels as any)[item.key] || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormData((prev) => ({
                          ...prev,
                          header: {
                            ...prev.header,
                            navLabels: { ...prev.header.navLabels, [item.key]: val },
                          },
                        }));
                      }}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Hero Section */}
      {activeSubTab === 'hero' && (
        <div className="bg-zinc-900/80 border border-zinc-800 rounded-3xl p-6 space-y-6 shadow-xl">
          <div className="border-b border-zinc-800 pb-4">
            <h3 className="text-sm font-extrabold text-white">Hero Section Live Customizer</h3>
            <p className="text-xs text-zinc-400">Headlines, call-to-action buttons, badge, and hero artwork.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-1.5 md:col-span-2">
              <label className="text-xs font-bold text-zinc-300">Hero Headline</label>
              <input
                type="text"
                value={formData.hero.headline}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    hero: { ...prev.hero, headline: e.target.value },
                  }))
                }
                className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500 font-bold"
              />
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label className="text-xs font-bold text-zinc-300">Hero Subheadline</label>
              <textarea
                rows={2}
                value={formData.hero.subheadline}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    hero: { ...prev.hero, subheadline: e.target.value },
                  }))
                }
                className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-zinc-300">Badge Text</label>
              <input
                type="text"
                value={formData.hero.badgeText}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    hero: { ...prev.hero, badgeText: e.target.value },
                  }))
                }
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-zinc-300">Optional Hero Background Image URL</label>
              <input
                type="text"
                value={formData.hero.bgImageUrl}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    hero: { ...prev.hero, bgImageUrl: e.target.value },
                  }))
                }
                placeholder="https://example.com/stadium.jpg"
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-zinc-300">Primary CTA Button Text</label>
              <input
                type="text"
                value={formData.hero.primaryCtaText}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    hero: { ...prev.hero, primaryCtaText: e.target.value },
                  }))
                }
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-zinc-300">Secondary CTA Button Text</label>
              <input
                type="text"
                value={formData.hero.secondaryCtaText}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    hero: { ...prev.hero, secondaryCtaText: e.target.value },
                  }))
                }
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Landing Page Sections */}
      {activeSubTab === 'landing' && (
        <div className="bg-zinc-900/80 border border-zinc-800 rounded-3xl p-6 space-y-6 shadow-xl">
          <div className="border-b border-zinc-800 pb-4">
            <h3 className="text-sm font-extrabold text-white">Landing Page Blocks &amp; Feature Highlights</h3>
            <p className="text-xs text-zinc-400">Toggle sections on/off and edit feature cards while keeping existing functionality intact.</p>
          </div>

          {/* Section Visibility Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[
              { label: 'Hero Banner Section', key: 'showHeroBanner' },
              { label: 'Quick Stats Counter Bar', key: 'showStatsBar' },
              { label: 'Feature Highlights Cards', key: 'showFeatureHighlights' },
            ].map((t) => {
              const active = (formData.landingSections as any)[t.key];
              return (
                <div key={t.key} className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-4 flex items-center justify-between">
                  <span className="text-xs font-bold text-white">{t.label}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setFormData((prev) => ({
                        ...prev,
                        landingSections: { ...prev.landingSections, [t.key]: !active },
                      }))
                    }
                    className={`w-11 h-6 rounded-full transition-colors p-1 flex items-center ${
                      active ? 'bg-emerald-500' : 'bg-zinc-800'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full bg-white transition-transform ${
                        active ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="space-y-4 pt-3 border-t border-zinc-800">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-300">Feature Section Title</label>
                <input
                  type="text"
                  value={formData.landingSections.sectionTitle}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      landingSections: { ...prev.landingSections, sectionTitle: e.target.value },
                    }))
                  }
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-zinc-300">Feature Section Description</label>
                <input
                  type="text"
                  value={formData.landingSections.sectionDescription}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      landingSections: { ...prev.landingSections, sectionDescription: e.target.value },
                    }))
                  }
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            {/* 3 Feature Highlights */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
              {[
                { titleKey: 'feature1Title', descKey: 'feature1Desc', num: '1' },
                { titleKey: 'feature2Title', descKey: 'feature2Desc', num: '2' },
                { titleKey: 'feature3Title', descKey: 'feature3Desc', num: '3' },
              ].map((card) => (
                <div key={card.num} className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-4 space-y-2.5">
                  <div className="text-[11px] font-bold text-emerald-400 uppercase">Card #{card.num}</div>
                  <input
                    type="text"
                    value={(formData.landingSections as any)[card.titleKey]}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        landingSections: { ...prev.landingSections, [card.titleKey]: e.target.value },
                      }))
                    }
                    placeholder="Card title..."
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs font-bold text-white focus:outline-none focus:border-emerald-500"
                  />
                  <textarea
                    rows={3}
                    value={(formData.landingSections as any)[card.descKey]}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        landingSections: { ...prev.landingSections, [card.descKey]: e.target.value },
                      }))
                    }
                    placeholder="Card description..."
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs text-zinc-300 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab 5: Footer & Disclaimer */}
      {activeSubTab === 'footer' && (
        <div className="bg-zinc-900/80 border border-zinc-800 rounded-3xl p-6 space-y-6 shadow-xl">
          <div className="border-b border-zinc-800 pb-4">
            <h3 className="text-sm font-extrabold text-white">Footer, Disclaimers &amp; Social Links</h3>
            <p className="text-xs text-zinc-400">Configure public site footer notice, contact address, and disclaimers.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-1.5 md:col-span-2">
              <label className="text-xs font-bold text-zinc-300">Footer Brand Description</label>
              <textarea
                rows={2}
                value={formData.footer.brandDescription}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    footer: { ...prev.footer, brandDescription: e.target.value },
                  }))
                }
                className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label className="text-xs font-bold text-zinc-300">Disclaimer Text</label>
              <textarea
                rows={2}
                value={formData.footer.disclaimerText}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    footer: { ...prev.footer, disclaimerText: e.target.value },
                  }))
                }
                className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-zinc-300">Copyright Notice</label>
              <input
                type="text"
                value={formData.footer.copyrightText}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    footer: { ...prev.footer, copyrightText: e.target.value },
                  }))
                }
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-zinc-300">Contact Email</label>
              <input
                type="email"
                value={formData.footer.contactEmail}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    footer: { ...prev.footer, contactEmail: e.target.value },
                  }))
                }
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-zinc-300">Twitter / X Link</label>
              <input
                type="text"
                value={formData.footer.twitterUrl}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    footer: { ...prev.footer, twitterUrl: e.target.value },
                  }))
                }
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-zinc-300">Telegram Link</label>
              <input
                type="text"
                value={formData.footer.telegramUrl}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    footer: { ...prev.footer, telegramUrl: e.target.value },
                  }))
                }
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>
        </div>
      )}

      {/* Tab 5B: Users & Access Control */}
      {activeSubTab === 'users' && (
        <div className="space-y-6">
          <div className="bg-zinc-900/80 border border-zinc-800 rounded-3xl p-6 space-y-5 shadow-xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800 pb-4">
              <div>
                <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-emerald-400" />
                  <span>Registered Users &amp; Account Status Control</span>
                </h3>
                <p className="text-xs text-zinc-400">
                  Review user onboarding status (local password + OTP) and activate, deactivate, or block user Gmail access.
                </p>
              </div>
              <button
                type="button"
                onClick={loadUsersAndBlocked}
                disabled={loadingUsers}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-zinc-700 text-xs font-bold text-zinc-200 transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 ${loadingUsers ? 'animate-spin' : ''}`} />
                <span>Refresh Users</span>
              </button>
            </div>

            {userControlError && (
              <div className="bg-rose-500/10 border border-rose-500/30 rounded-2xl px-4 py-3 text-xs text-rose-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{userControlError}</span>
              </div>
            )}

            {loadingUsers ? (
              <div className="py-10 text-center text-xs text-zinc-400 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                <span>Loading registered accounts...</span>
              </div>
            ) : usersList.length === 0 ? (
              <div className="py-8 text-center text-xs text-zinc-500">
                No user profiles registered yet.
              </div>
            ) : (
              <div className="space-y-3">
                {usersList.map((u) => {
                  const status = u.status || 'active';
                  const isRowAdmin = u.role === 'admin';
                  return (
                    <div
                      key={u.uid}
                      className="bg-zinc-950/90 border border-zinc-800 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-extrabold text-white">{u.displayName || 'User'}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                              status === 'active'
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                : status === 'blocked'
                                  ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                  : status === 'deactivated'
                                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                    : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                            }`}
                          >
                            {status}
                          </span>
                          {isRowAdmin && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-500/20 text-amber-300 border border-amber-500/40">
                              Admin
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-mono text-zinc-400 truncate">{u.email}</div>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-500">
                          <span>Provider: <strong className="text-zinc-300">{u.authProvider || 'password'}</strong></span>
                          <span>Local Password: <strong className={u.hasLocalPassword ? 'text-emerald-400' : 'text-amber-400'}>{u.hasLocalPassword ? 'Set' : 'Pending'}</strong></span>
                          <span>OTP: <strong className={u.otpVerified ? 'text-emerald-400' : 'text-amber-400'}>{u.otpVerified ? 'Verified' : 'Pending'}</strong></span>
                          {u.phoneNumber && <span>Phone: <strong className="text-zinc-300">{u.phoneNumber}</strong></span>}
                        </div>
                      </div>

                      {!isRowAdmin && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={userActionBusy === u.uid || status === 'active'}
                            onClick={() => handleUpdateUserStatus(u, 'active')}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-bold transition disabled:opacity-40"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Activate</span>
                          </button>
                          <button
                            type="button"
                            disabled={userActionBusy === u.uid || status === 'deactivated'}
                            onClick={() => handleUpdateUserStatus(u, 'deactivated')}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-bold transition disabled:opacity-40"
                          >
                            <UserX className="w-3.5 h-3.5" />
                            <span>Deactivate</span>
                          </button>
                          <button
                            type="button"
                            disabled={userActionBusy === u.uid || status === 'blocked'}
                            onClick={() => handleUpdateUserStatus(u, 'blocked')}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-bold transition disabled:opacity-40"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>Block Gmail</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Manual Blocked Gmail Controls */}
          <div className="bg-zinc-900/80 border border-zinc-800 rounded-3xl p-6 space-y-5 shadow-xl">
            <div className="border-b border-zinc-800 pb-4">
              <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                <Ban className="w-4 h-4 text-rose-400" />
                <span>Blocked Gmail Addresses</span>
              </h3>
              <p className="text-xs text-zinc-400">
                Block specific Gmail addresses from signing up or signing in, or remove existing blocks.
              </p>
            </div>

            <form onSubmit={handleManualBlockEmail} className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <input
                type="email"
                value={manualBlockEmail}
                onChange={(e) => setManualBlockEmail(e.target.value)}
                placeholder="user@gmail.com"
                className="md:col-span-5 bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2.5 text-xs text-white font-mono focus:outline-none focus:border-rose-500"
              />
              <input
                type="text"
                value={manualBlockReason}
                onChange={(e) => setManualBlockReason(e.target.value)}
                placeholder="Reason (optional)"
                className="md:col-span-5 bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-rose-500"
              />
              <button
                type="submit"
                disabled={userActionBusy === 'manual-block'}
                className="md:col-span-2 bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 font-bold rounded-xl px-4 py-2.5 text-xs transition"
              >
                Block Email
              </button>
            </form>

            {blockedEmailsList.length > 0 && (
              <div className="space-y-2">
                {blockedEmailsList.map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-wrap items-center justify-between gap-3 bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-xs"
                  >
                    <div>
                      <div className="font-mono font-bold text-rose-300">{b.emailHint}</div>
                      <div className="text-[11px] text-zinc-400">
                        {b.reason} • Blocked by {b.blockedBy}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={userActionBusy === b.id}
                      onClick={() => handleUnblockRecord(b.id)}
                      className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-emerald-300 font-bold text-xs transition"
                    >
                      Unblock
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 6: Account & Recovery (OTP Protected) */}
      {activeSubTab === 'account' && (
        <div className="space-y-6">
          <div className="bg-zinc-900/80 border border-zinc-800 rounded-3xl p-6 space-y-6 shadow-xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800 pb-4">
              <div>
                <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-emerald-400" />
                  <span>Admin Credentials &amp; 6-Digit OTP Security</span>
                </h3>
                <p className="text-xs text-zinc-400">
                  Changing primary Admin Gmail, Phone Number, or Password strictly mandates a 6-digit verification OTP sent to your registered Gmail or Phone.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs font-mono bg-zinc-950 border border-zinc-800 px-3 py-1.5 rounded-xl text-emerald-400">
                <ShieldCheck className="w-4 h-4" />
                <span>Primary: {adminProfile.primaryEmail}</span>
              </div>
            </div>

            {/* Current Admin Contact Status Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Current Admin Gmail</span>
                  </span>
                  <span className="text-[10px] font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                    Active
                  </span>
                </div>
                <div className="font-mono text-sm font-bold text-white">{adminProfile.primaryEmail}</div>
              </div>

              <div className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Current Admin Phone Number</span>
                  </span>
                  <span className="text-[10px] font-bold text-cyan-400 bg-cyan-500/10 px-2 py-0.5 rounded-full border border-cyan-500/20">
                    {adminProfile.primaryPhone}
                  </span>
                </div>
                <div className="font-mono text-sm font-bold text-white">
                  {adminProfile.primaryPhone || INITIAL_ADMIN_PHONE_NORMALIZED}{' '}
                  <span className="text-xs text-zinc-400 font-normal">({INITIAL_ADMIN_PHONE})</span>
                </div>
              </div>
            </div>

            {/* OTP Verification Modal / Flow Panel */}
            {otpAction && (
              <div className="bg-emerald-950/30 border border-emerald-500/40 rounded-2xl p-5 space-y-4 animate-in fade-in">
                <div className="flex items-center justify-between border-b border-emerald-500/30 pb-3">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-5 h-5 text-emerald-400" />
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                      Security Verification Required for {otpAction.toUpperCase()}
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setOtpAction(null);
                      setOtpDeliveryMessage(null);
                      setOtpDebugCode(null);
                      setOtpError(null);
                    }}
                    className="text-xs text-zinc-400 hover:text-white"
                  >
                    Cancel
                  </button>
                </div>

                <div className="space-y-3">
                  <div className="text-xs text-zinc-300">
                    Select where you would like to receive your 6-digit security OTP code:
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setOtpChannel('email')}
                      className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 transition ${
                        otpChannel === 'email'
                          ? 'bg-emerald-500 text-zinc-950 border-emerald-400 shadow-md'
                          : 'bg-zinc-950 text-zinc-300 border-zinc-800 hover:text-white'
                      }`}
                    >
                      <Mail className="w-4 h-4" />
                      <span>Email OTP ({adminProfile.primaryEmail})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setOtpChannel('phone')}
                      className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 transition ${
                        otpChannel === 'phone'
                          ? 'bg-cyan-500 text-zinc-950 border-cyan-400 shadow-md'
                          : 'bg-zinc-950 text-zinc-300 border-zinc-800 hover:text-white'
                      }`}
                    >
                      <Smartphone className="w-4 h-4" />
                      <span>Phone OTP ({adminProfile.primaryPhone || INITIAL_ADMIN_PHONE})</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => handleRequestOtp(otpAction)}
                      disabled={otpSending}
                      className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-white transition flex items-center gap-2"
                    >
                      {otpSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      <span>{otpDeliveryMessage ? 'Resend 6-Digit OTP' : 'Send 6-Digit OTP'}</span>
                    </button>
                    {otpDeliveryMessage && (
                      <span className="text-xs text-emerald-400 font-medium">{otpDeliveryMessage}</span>
                    )}
                  </div>

                  {/* Delivery Status & SMS Gateway Notice */}
                  {otpDebugCode && (
                    <div className="bg-cyan-950/40 border border-cyan-500/40 rounded-xl p-3 text-xs text-cyan-200 flex items-center justify-between">
                      <div>
                        <span className="font-bold text-white">Live OTP Verification Code: </span>
                        <span className="font-mono text-base font-extrabold tracking-widest text-cyan-300 ml-2">
                          {otpDebugCode}
                        </span>
                      </div>
                      <span className="text-[11px] text-zinc-400">Valid for 10 minutes</span>
                    </div>
                  )}

                  {/* Code Input & Verification Action */}
                  <div className="flex items-center gap-3 pt-2">
                    <input
                      type="text"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="Enter 6-digit OTP"
                      className="w-48 bg-zinc-950 border border-zinc-700 rounded-xl px-4 py-2.5 text-center font-mono text-base font-extrabold tracking-widest text-white focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={handleVerifyAndCommitChange}
                      disabled={otpVerifying || otpCode.length !== 6}
                      className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 font-extrabold text-xs transition shadow-md flex items-center gap-2"
                    >
                      {otpVerifying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                      <span>Verify &amp; Apply Change</span>
                    </button>
                  </div>

                  {otpError && (
                    <div className="text-xs text-rose-400 flex items-center gap-1.5 font-medium">
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>{otpError}</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Change Admin Gmail */}
            <div className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-5 space-y-4">
              <h4 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <Mail className="w-4 h-4 text-emerald-400" />
                <span>Change Primary Admin Gmail</span>
              </h4>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="email"
                  value={newAdminEmail}
                  onChange={(e) => setNewAdminEmail(e.target.value)}
                  placeholder="Enter new admin email..."
                  className="flex-1 bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
                />
                <button
                  type="button"
                  onClick={() => handleRequestOtp('email')}
                  disabled={!newAdminEmail || !newAdminEmail.includes('@')}
                  className="px-4 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-bold text-xs transition disabled:opacity-50"
                >
                  Verify via OTP &amp; Update Email
                </button>
              </div>
            </div>

            {/* Change Admin Phone Number */}
            <div className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-5 space-y-4">
              <h4 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <Phone className="w-4 h-4 text-cyan-400" />
                <span>Change Primary Admin Phone Number</span>
              </h4>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  value={newAdminPhone}
                  onChange={(e) => setNewAdminPhone(e.target.value)}
                  placeholder="e.g. 09122936643 or +2349122936643"
                  className="flex-1 bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
                />
                <button
                  type="button"
                  onClick={() => handleRequestOtp('phone')}
                  disabled={!newAdminPhone || newAdminPhone.length < 8}
                  className="px-4 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 font-bold text-xs transition disabled:opacity-50"
                >
                  Verify via OTP &amp; Update Phone
                </button>
              </div>
            </div>

            {/* Change Admin Password */}
            <div className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-5 space-y-4">
              <h4 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-400" />
                <span>Change Admin Password</span>
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="password"
                  value={newAdminPassword}
                  onChange={(e) => setNewAdminPassword(e.target.value)}
                  placeholder="New password (min 6 characters)"
                  className="bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
                />
                <input
                  type="password"
                  value={newAdminPasswordConfirm}
                  onChange={(e) => setNewAdminPasswordConfirm(e.target.value)}
                  placeholder="Confirm new password"
                  className="bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => handleRequestOtp('password')}
                  disabled={!newAdminPassword || newAdminPassword.length < 6 || newAdminPassword !== newAdminPasswordConfirm}
                  className="px-4 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-bold text-xs transition disabled:opacity-50"
                >
                  Verify via OTP &amp; Update Password
                </button>
              </div>
            </div>

            {/* Recovery Contacts Management */}
            <div className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>Recovery Contacts (Gmail &amp; Phone)</span>
                  </h4>
                  <p className="text-[11px] text-zinc-400">
                    Backup verification channels if you lose access to your primary Gmail or Phone.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-xs font-bold text-zinc-300">Recovery Gmail Address</label>
                  <div className="flex gap-2">
                    <input
                      type="email"
                      value={recoveryEmailInput}
                      onChange={(e) => setRecoveryEmailInput(e.target.value)}
                      placeholder="backup@example.com"
                      className="flex-1 bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
                    />
                    {adminProfile.recoveryEmail && (
                      <button
                        type="button"
                        onClick={() => handleRemoveRecovery('email')}
                        className="p-2 rounded-xl bg-zinc-900 hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400 border border-zinc-800 transition"
                        title="Remove recovery email"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-zinc-300">Recovery Phone Number</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={recoveryPhoneInput}
                      onChange={(e) => setRecoveryPhoneInput(e.target.value)}
                      placeholder="+234..."
                      className="flex-1 bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
                    />
                    {adminProfile.recoveryPhone && (
                      <button
                        type="button"
                        onClick={() => handleRemoveRecovery('phone')}
                        className="p-2 rounded-xl bg-zinc-900 hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400 border border-zinc-800 transition"
                        title="Remove recovery phone"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => handleRequestOtp('recovery')}
                  className="px-5 py-2.5 rounded-xl bg-emerald-500 text-zinc-950 font-extrabold text-xs shadow-md shadow-emerald-500/20 hover:bg-emerald-400 transition"
                >
                  Verify via OTP &amp; Save Recovery Contacts
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 7: AI Studio Update Helper */}
      {activeSubTab === 'ai-helper' && (
        <div className="bg-zinc-900/80 border border-zinc-800 rounded-3xl p-6 space-y-6 shadow-xl">
          <div className="border-b border-zinc-800 pb-4">
            <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-400" />
              <span>Google AI Studio Recode &amp; Update Helper</span>
            </h3>
            <p className="text-xs text-zinc-400">
              Type what you want to recode or expand in the app. It generates a formatted, ready-to-paste prompt with your current theme, data connections, and safety constraints that you can paste straight into Google AI Studio Build mode.
            </p>
          </div>

          <div className="space-y-3">
            <label className="text-xs font-bold text-zinc-200">
              What new feature or modification would you like to request?
            </label>
            <textarea
              rows={3}
              value={featureRequest}
              onChange={(e) => setFeatureRequest(e.target.value)}
              placeholder="e.g. Add a match comparison head-to-head table with corner averages, or add an export ticket to PDF button..."
              className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl p-4 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                Generated Google AI Studio Update Prompt:
              </label>
              <button
                type="button"
                onClick={handleCopyPrompt}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-500 text-zinc-950 font-extrabold text-xs shadow-md shadow-emerald-500/20 hover:bg-emerald-400 transition"
              >
                {copiedPrompt ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedPrompt ? 'Copied Prompt!' : 'Copy AI Studio Prompt'}</span>
              </button>
            </div>
            <pre className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 text-xs font-mono text-zinc-300 overflow-x-auto whitespace-pre-wrap leading-relaxed max-h-80">
              {generateAIStudioPrompt()}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
