import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  EmailAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  linkWithCredential,
  updatePassword,
  signOut,
  updateProfile,
  type User
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  getDocs,
  onSnapshot,
  getDocFromServer,
  limit,
  writeBatch
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import {
  hashEmailForLookup,
  maskEmailForHint,
  normalizeDisplayNameKey
} from './utils/authValidation';

export const PRIMARY_ADMIN_EMAIL = 'somtochidi75@gmail.com';
export const INITIAL_ADMIN_PHONE = '09122936643';
export const INITIAL_ADMIN_PHONE_NORMALIZED = '+2349122936643';
export const INITIAL_ADMIN_PASSWORD = 'somto12345';
export const ADMIN_EMAILS = ['somtochidi75@gmail.com'];
export const ADMIN_EMAIL = PRIMARY_ADMIN_EMAIL; // Alias for backward compatibility

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase();
}

export function normalizePhoneNumber(raw: string): string {
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('234') && digits.length >= 13) return `+${digits}`;
  if (digits.startsWith('0') && digits.length === 11) return `+234${digits.slice(1)}`;
  if (digits.length === 10) return `+234${digits}`;
  return raw.startsWith('+') ? raw : `+${digits}`;
}

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId || '';
export const auth = getAuth(app);
/* CRITICAL: Must pass firestoreDatabaseId explicitly as instructed by Firebase integration skill */
let dbInstance: ReturnType<typeof getFirestore>;
try {
  dbInstance = initializeFirestore(
    app,
    {
      experimentalAutoDetectLongPolling: true,
      ignoreUndefinedProperties: true,
    },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  dbInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}
export const db = dbInstance;

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Test connection on boot to catch client offline issues early
export async function testConnection(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firebase Firestore client is offline. Check network configuration.');
    }
  }
}
testConnection();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export type UserAccountStatus = 'pending_setup' | 'pending_otp' | 'active' | 'deactivated' | 'blocked';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  phoneNumber?: string | null;
  role: 'admin' | 'user';
  status?: UserAccountStatus;
  hasLocalPassword?: boolean;
  otpVerified?: boolean;
  authProvider?: 'password' | 'google';
  termsAccepted?: boolean;
  termsAcceptedAt?: string | null;
  lastOtpVerifiedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SiteThemeSettings {
  primaryColor: string; // e.g. #10b981 (Emerald)
  accentColor: string; // e.g. #06b6d4 (Cyan)
  backgroundColor: string; // e.g. #09090b
  cardColor: string; // e.g. #18181b
  headerBg: string; // e.g. #09090b
  footerBg: string; // e.g. #09090b
  textColor: string; // e.g. #f4f4f5
}

export interface SiteHeaderSettings {
  brandName: string;
  showAnnouncement: boolean;
  announcementText: string;
  navLabels: {
    liveCentre: string;
    fixtures: string;
    oddsBuilder: string;
    ticketGenerator: string;
    sofascore: string;
    predictions: string;
    diagnostic: string;
  };
}

export interface SiteHeroSettings {
  headline: string;
  subheadline: string;
  badgeText: string;
  primaryCtaText: string;
  primaryCtaTab: 'ticket-generator' | 'live-centre' | 'fixtures';
  secondaryCtaText: string;
  secondaryCtaTab: 'live-centre' | 'fixtures' | 'predictions' | 'sofascore-live';
  bgImageUrl: string;
}

export interface SiteLandingSectionsSettings {
  showHeroBanner: boolean;
  showStatsBar: boolean;
  showFeatureHighlights: boolean;
  sectionTitle: string;
  sectionDescription: string;
  feature1Title: string;
  feature1Desc: string;
  feature2Title: string;
  feature2Desc: string;
  feature3Title: string;
  feature3Desc: string;
}

export interface SiteFooterSettings {
  brandDescription: string;
  copyrightText: string;
  disclaimerText: string;
  contactEmail: string;
  twitterUrl: string;
  telegramUrl: string;
}

export interface SiteSettingsData {
  theme: SiteThemeSettings;
  header: SiteHeaderSettings;
  hero: SiteHeroSettings;
  landingSections: SiteLandingSectionsSettings;
  footer: SiteFooterSettings;
  updatedAt: string;
  updatedBy: string;
}

export const DEFAULT_SITE_SETTINGS: SiteSettingsData = {
  theme: {
    primaryColor: '#10b981',
    accentColor: '#06b6d4',
    backgroundColor: '#09090b',
    cardColor: '#18181b',
    headerBg: '#09090b',
    footerBg: '#09090b',
    textColor: '#f4f4f5',
  },
  header: {
    brandName: 'GLOBAL FOOTBALL INTELLIGENCE',
    showAnnouncement: true,
    announcementText: '⚡ Live Odds & AI Match Intelligence - Real-Time ESPN & DraftKings Data in Africa/Lagos (WAT)',
    navLabels: {
      liveCentre: 'Live Match Centre',
      fixtures: 'Fixtures & Live Scores',
      oddsBuilder: 'Live Odds & Slip Builder',
      ticketGenerator: 'Odds & Game Ticket Generator',
      sofascore: 'Match Centre',
      predictions: 'Autonomous Match Reports',
      diagnostic: 'Source Diagnostic Panel',
    },
  },
  hero: {
    headline: 'Global Football Intelligence Platform',
    subheadline:
      'Autonomous Poisson modeling, live DraftKings market odds, verified match momentum, and custom target odds bet ticket generation across all major football competitions.',
    badgeText: 'Africa/Lagos (WAT) • Live Match Feeds',
    primaryCtaText: 'Generate Game Ticket',
    primaryCtaTab: 'ticket-generator',
    secondaryCtaText: 'View Live Match Centre',
    secondaryCtaTab: 'live-centre',
    bgImageUrl: '',
  },
  landingSections: {
    showHeroBanner: true,
    showStatsBar: true,
    showFeatureHighlights: true,
    sectionTitle: 'Football Analytics & Live Odds Architecture',
    sectionDescription:
      'Engineered for serious football intelligence with live feeds, mathematically derived odds, and automated match predictions.',
    feature1Title: 'Live Odds & Ticket Generator',
    feature1Desc: 'Generate custom game tickets targeting 1.5x up to 10x+ total odds with configurable win success rates (90%+, 80%, 70%).',
    feature2Title: 'Autonomous Poisson Engine',
    feature2Desc: 'Zero external prompts needed. Calculations run directly on match data incorporating form, sample size, and expected goals.',
    feature3Title: 'Official Widget & Data Feeds',
    feature3Desc: 'Live ESPN scorepanels, validated DraftKings moneyline & spread odds, and Sofascore embed status diagnostics.',
  },
  footer: {
    brandDescription:
      'Global Football Intelligence provides real-time football data, live bookmaker odds, Poisson statistical predictions, and automated betting accumulator ticket creation.',
    copyrightText: '© 2026 Global Football Intelligence. All rights reserved.',
    disclaimerText:
      'Odds, probabilities, and ticket generations are statistical estimates for informational and entertainment purposes only. Please gamble responsibly.',
    contactEmail: 'admin@globalfootballintelligence.com',
    twitterUrl: 'https://twitter.com',
    telegramUrl: 'https://telegram.org',
  },
  updatedAt: new Date().toISOString(),
  updatedBy: 'system',
};

export interface AdminProfileData {
  primaryEmail: string;
  primaryPhone: string;
  recoveryEmail: string | null;
  recoveryPhone: string | null;
  updatedAt: string;
  updatedBy: string;
}

export const DEFAULT_ADMIN_PROFILE: AdminProfileData = {
  primaryEmail: PRIMARY_ADMIN_EMAIL,
  primaryPhone: INITIAL_ADMIN_PHONE_NORMALIZED,
  recoveryEmail: null,
  recoveryPhone: null,
  updatedAt: new Date().toISOString(),
  updatedBy: 'system',
};

// Sync or fetch user profile from Firestore
export async function syncUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const isUserAdmin = isAdminEmail(user.email);
  const hasPasswordProvider = Boolean(
    user.providerData?.some((p) => p.providerId === 'password')
  );
  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    const now = new Date().toISOString();

    if (snap.exists()) {
      const data = snap.data() as UserProfile;
      // Preserve explicit defaults for legacy user profiles without overwriting blocked/deactivated status
      const normalized: UserProfile = {
        ...data,
        status: data.status || (isUserAdmin ? 'active' : hasPasswordProvider ? 'active' : 'pending_setup'),
        hasLocalPassword: typeof data.hasLocalPassword === 'boolean' ? data.hasLocalPassword : (isUserAdmin || hasPasswordProvider),
        otpVerified: typeof data.otpVerified === 'boolean' ? data.otpVerified : isUserAdmin,
        authProvider: data.authProvider || (hasPasswordProvider ? 'password' : 'google'),
        termsAccepted: typeof data.termsAccepted === 'boolean' ? data.termsAccepted : isUserAdmin,
      };
      if (isUserAdmin && data.role !== 'admin') {
        const updated: UserProfile = {
          ...normalized,
          role: 'admin',
          status: 'active',
          hasLocalPassword: true,
          otpVerified: true,
          updatedAt: now,
        };
        await setDoc(userRef, updated, { merge: true });
        return updated;
      }
      if (!isUserAdmin && normalized.role === 'admin') {
        return {
          ...normalized,
          role: 'user',
        };
      }
      return normalized;
    } else {
      const authProvider: 'password' | 'google' = hasPasswordProvider ? 'password' : 'google';
      const initialHasLocalPassword = isUserAdmin || hasPasswordProvider;
      const initialStatus: UserAccountStatus = isUserAdmin
        ? 'active'
        : initialHasLocalPassword
          ? 'pending_otp'
          : 'pending_setup';

      const newProfile: UserProfile = {
        uid: user.uid,
        email: (user.email || '').trim().toLowerCase(),
        displayName: user.displayName || user.email?.split('@')[0] || (isUserAdmin ? 'System Admin' : 'Football Fan'),
        phoneNumber: user.phoneNumber || null,
        role: isUserAdmin ? 'admin' : 'user',
        status: initialStatus,
        hasLocalPassword: initialHasLocalPassword,
        otpVerified: isUserAdmin,
        authProvider,
        termsAccepted: isUserAdmin,
        termsAcceptedAt: isUserAdmin ? now : null,
        lastOtpVerifiedAt: isUserAdmin ? now : null,
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(userRef, newProfile);

      // If admin, also create admin lookup doc and bootstrap initial profile
      if (isUserAdmin) {
        await setDoc(doc(db, 'admins', user.uid), {
          email: user.email,
          addedAt: now,
        }).catch((e) => console.warn('Could not write admin marker:', e));

        const adminDoc = await getDoc(doc(db, 'admin_config', 'profile'));
        if (!adminDoc.exists()) {
          await setDoc(doc(db, 'admin_config', 'profile'), {
            primaryEmail: user.email || PRIMARY_ADMIN_EMAIL,
            primaryPhone: INITIAL_ADMIN_PHONE_NORMALIZED,
            recoveryEmail: null,
            recoveryPhone: null,
            updatedAt: now,
            updatedBy: user.email || 'system',
          }).catch((e) => console.warn('Could not bootstrap admin_config:', e));
        }
      }
      return newProfile;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function checkEmailBlocked(email: string): Promise<{ blocked: boolean; reason: string | null }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return { blocked: false, reason: null };
  const emailHash = await hashEmailForLookup(cleanEmail);
  const path = `blocked_emails/${emailHash}`;
  try {
    const snap = await getDoc(doc(db, 'blocked_emails', emailHash));
    if (!snap.exists()) return { blocked: false, reason: null };
    const data = snap.data() as { reason?: string };
    return { blocked: true, reason: data.reason || 'This email address has been blocked by an administrator.' };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function checkDuplicateRegistration(
  email: string,
  displayName: string
): Promise<{ emailTaken: boolean; nameTaken: boolean }> {
  const cleanEmail = email.trim().toLowerCase();
  const nameKey = normalizeDisplayNameKey(displayName);
  const emailHash = cleanEmail ? await hashEmailForLookup(cleanEmail) : '';

  let emailTaken = false;
  let nameTaken = false;

  if (emailHash) {
    const emailPath = `registered_emails/${emailHash}`;
    try {
      const emailSnap = await getDoc(doc(db, 'registered_emails', emailHash));
      emailTaken = emailSnap.exists();
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, emailPath);
    }
  }

  if (nameKey) {
    const namePath = `public_usernames/${nameKey}`;
    try {
      const nameSnap = await getDoc(doc(db, 'public_usernames', nameKey));
      nameTaken = nameSnap.exists();
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, namePath);
    }
  }

  return { emailTaken, nameTaken };
}

export async function claimUserRegistryRecords(
  uid: string,
  email: string,
  displayName: string,
  hasLocalPassword: boolean,
  provider: 'password' | 'google'
): Promise<void> {
  const now = new Date().toISOString();
  const cleanEmail = email.trim().toLowerCase();
  if (cleanEmail) {
    const emailHash = await hashEmailForLookup(cleanEmail);
    const emailPath = `registered_emails/${emailHash}`;
    try {
      const emailRef = doc(db, 'registered_emails', emailHash);
      const existing = await getDoc(emailRef);
      if (!existing.exists()) {
        await setDoc(emailRef, {
          uid,
          hasLocalPassword,
          provider,
          createdAt: now,
        });
      } else if (existing.data()?.uid === uid) {
        await updateDoc(emailRef, { hasLocalPassword, provider });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, emailPath);
    }
  }

  const nameKey = normalizeDisplayNameKey(displayName);
  if (nameKey) {
    const namePath = `public_usernames/${nameKey}`;
    try {
      const nameRef = doc(db, 'public_usernames', nameKey);
      const existing = await getDoc(nameRef);
      if (!existing.exists()) {
        await setDoc(nameRef, {
          uid,
          displayName: displayName.trim().slice(0, 128),
          createdAt: now,
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, namePath);
    }
  }
}

export async function linkLocalPasswordToCurrentUser(password: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('No active authenticated user email found.');
  }
  const hasPasswordProvider = user.providerData?.some((p) => p.providerId === 'password');
  if (hasPasswordProvider) {
    await updatePassword(user, password);
    return;
  }
  try {
    const cred = EmailAuthProvider.credential(user.email, password);
    await linkWithCredential(user, cred);
  } catch (err: any) {
    if (err?.code === 'auth/provider-already-linked') {
      await updatePassword(user, password);
      return;
    }
    throw err;
  }
}

export async function markUserPasswordCreated(
  uid: string,
  termsAccepted: boolean,
  displayName?: string | null,
  phoneNumber?: string | null
): Promise<void> {
  const now = new Date().toISOString();
  const path = `users/${uid}`;
  try {
    const payload: Record<string, any> = {
      hasLocalPassword: true,
      status: 'pending_otp',
      otpVerified: false,
      termsAccepted,
      termsAcceptedAt: termsAccepted ? now : null,
      updatedAt: now,
    };
    if (displayName && displayName.trim()) {
      payload.displayName = displayName.trim().slice(0, 128);
    }
    if (phoneNumber && phoneNumber.trim()) {
      payload.phoneNumber = normalizePhoneNumber(phoneNumber.trim());
    }
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function completeUserSetupAndOtp(params: {
  uid: string;
  email: string;
  displayName: string;
  phoneNumber?: string | null;
  authProvider: 'password' | 'google';
}): Promise<UserProfile> {
  const now = new Date().toISOString();
  const path = `users/${params.uid}`;
  try {
    const userRef = doc(db, 'users', params.uid);
    const updatePayload: Partial<UserProfile> = {
      hasLocalPassword: true,
      otpVerified: true,
      status: 'active',
      termsAccepted: true,
      termsAcceptedAt: now,
      lastOtpVerifiedAt: now,
      updatedAt: now,
    };
    if (params.phoneNumber) {
      updatePayload.phoneNumber = normalizePhoneNumber(params.phoneNumber);
    }
    await updateDoc(userRef, updatePayload);

    await claimUserRegistryRecords(
      params.uid,
      params.email,
      params.displayName,
      true,
      params.authProvider
    );

    const updatedSnap = await getDoc(userRef);
    return updatedSnap.data() as UserProfile;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listAllUsers(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const q = query(collection(db, 'users'), limit(150));
    const snap = await getDocs(q);
    const list: UserProfile[] = [];
    snap.forEach((d) => list.push(d.data() as UserProfile));
    return list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export interface BlockedEmailRecord {
  id: string;
  emailHint: string;
  reason: string;
  blockedAt: string;
  blockedBy: string;
}

export async function listBlockedEmails(): Promise<BlockedEmailRecord[]> {
  const path = 'blocked_emails';
  try {
    const snap = await getDocs(query(collection(db, 'blocked_emails'), limit(150)));
    const list: BlockedEmailRecord[] = [];
    snap.forEach((d) => {
      const data = d.data() as Omit<BlockedEmailRecord, 'id'>;
      list.push({ id: d.id, ...data });
    });
    return list.sort((a, b) => (b.blockedAt || '').localeCompare(a.blockedAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function blockEmailAddress(email: string, reason: string, adminEmail: string): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  const emailHash = await hashEmailForLookup(cleanEmail);
  const path = `blocked_emails/${emailHash}`;
  try {
    await setDoc(doc(db, 'blocked_emails', emailHash), {
      emailHint: maskEmailForHint(cleanEmail),
      reason: reason.trim().slice(0, 250) || 'Blocked by administrator',
      blockedAt: new Date().toISOString(),
      blockedBy: adminEmail,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function unblockEmailAddress(emailOrHashId: string, isRawEmail = false): Promise<void> {
  const docId = isRawEmail ? await hashEmailForLookup(emailOrHashId.trim().toLowerCase()) : emailOrHashId;
  const path = `blocked_emails/${docId}`;
  try {
    await deleteDoc(doc(db, 'blocked_emails', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function setUserAccountStatus(
  targetUid: string,
  targetEmail: string,
  newStatus: 'active' | 'deactivated' | 'blocked',
  reason: string,
  adminEmail: string
): Promise<void> {
  const userPath = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      status: newStatus,
      updatedAt: new Date().toISOString(),
    });
    if (newStatus === 'blocked' && targetEmail) {
      await blockEmailAddress(targetEmail, reason || 'Account blocked by administrator', adminEmail);
    } else if (newStatus === 'active' && targetEmail) {
      await unblockEmailAddress(targetEmail, true).catch(() => {});
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, userPath);
  }
}

// Subscribe to admin profile
export function subscribeAdminProfile(
  onUpdate: (profile: AdminProfileData) => void,
  onError?: (err: Error) => void
): () => void {
  const docRef = doc(db, 'admin_config', 'profile');
  return onSnapshot(
    docRef,
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as Partial<AdminProfileData>;
        onUpdate({
          primaryEmail: data.primaryEmail || PRIMARY_ADMIN_EMAIL,
          primaryPhone: data.primaryPhone || INITIAL_ADMIN_PHONE_NORMALIZED,
          recoveryEmail: data.recoveryEmail || null,
          recoveryPhone: data.recoveryPhone || null,
          updatedAt: data.updatedAt || new Date().toISOString(),
          updatedBy: data.updatedBy || 'admin',
        });
      } else {
        onUpdate(DEFAULT_ADMIN_PROFILE);
      }
    },
    (err) => {
      console.warn('Admin profile subscription notice:', err?.message);
      if (onError) onError(err);
    }
  );
}

// Save admin profile
export async function saveAdminProfile(profile: Partial<AdminProfileData>, userEmail: string): Promise<void> {
  const path = 'admin_config/profile';
  try {
    const docRef = doc(db, 'admin_config', 'profile');
    const payload: AdminProfileData = {
      primaryEmail: profile.primaryEmail || PRIMARY_ADMIN_EMAIL,
      primaryPhone: profile.primaryPhone ? normalizePhoneNumber(profile.primaryPhone) : INITIAL_ADMIN_PHONE_NORMALIZED,
      recoveryEmail: profile.recoveryEmail ? profile.recoveryEmail.trim().toLowerCase() : null,
      recoveryPhone: profile.recoveryPhone ? normalizePhoneNumber(profile.recoveryPhone) : null,
      updatedAt: new Date().toISOString(),
      updatedBy: userEmail,
    };
    await setDoc(docRef, payload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// Sign in or auto-bootstrap initial admin account
export async function signInOrBootstrapAdmin(email: string, pass: string): Promise<User> {
  const normEmail = email.trim().toLowerCase();
  try {
    const cred = await signInWithEmailAndPassword(auth, normEmail, pass);
    return cred.user;
  } catch (err: any) {
    if (
      (err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential') &&
      normEmail === PRIMARY_ADMIN_EMAIL.toLowerCase() &&
      pass === INITIAL_ADMIN_PASSWORD
    ) {
      console.log('Bootstrapping initial admin account in Firebase Auth...');
      const newCred = await createUserWithEmailAndPassword(auth, normEmail, pass);
      await updateProfile(newCred.user, { displayName: 'Primary Administrator' });
      await syncUserProfile(newCred.user);
      await saveAdminProfile(DEFAULT_ADMIN_PROFILE, normEmail);
      return newCred.user;
    }
    throw err;
  }
}

// Subscribe to site settings
export function subscribeSiteSettings(
  onUpdate: (settings: SiteSettingsData) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'site_settings/main';
  const docRef = doc(db, 'site_settings', 'main');

  return onSnapshot(
    docRef,
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as Partial<SiteSettingsData>;
        const rawSofascoreLabel = data.header?.navLabels?.sofascore;
        const normalizedSofascoreLabel =
          !rawSofascoreLabel ||
          rawSofascoreLabel.trim().toLowerCase() === 'sofascore live centre'
            ? 'Match Centre'
            : rawSofascoreLabel;
        onUpdate({
          theme: { ...DEFAULT_SITE_SETTINGS.theme, ...(data.theme || {}) },
          header: {
            ...DEFAULT_SITE_SETTINGS.header,
            ...(data.header || {}),
            navLabels: {
              ...DEFAULT_SITE_SETTINGS.header.navLabels,
              ...(data.header?.navLabels || {}),
              sofascore: normalizedSofascoreLabel,
            },
          },
          hero: { ...DEFAULT_SITE_SETTINGS.hero, ...(data.hero || {}) },
          landingSections: { ...DEFAULT_SITE_SETTINGS.landingSections, ...(data.landingSections || {}) },
          footer: { ...DEFAULT_SITE_SETTINGS.footer, ...(data.footer || {}) },
          updatedAt: data.updatedAt || new Date().toISOString(),
          updatedBy: data.updatedBy || 'admin',
        });
      } else {
        onUpdate(DEFAULT_SITE_SETTINGS);
      }
    },
    (error) => {
      console.warn('Site settings listener notice:', error?.message);
      if (onError) onError(error);
    }
  );
}

// Save site settings (Admin only)
export async function saveSiteSettings(settings: Partial<SiteSettingsData>, userEmail: string): Promise<void> {
  const path = 'site_settings/main';
  try {
    const docRef = doc(db, 'site_settings', 'main');
    const fullPayload: SiteSettingsData = {
      theme: { ...DEFAULT_SITE_SETTINGS.theme, ...(settings.theme || {}) },
      header: {
        ...DEFAULT_SITE_SETTINGS.header,
        ...(settings.header || {}),
        navLabels: {
          ...DEFAULT_SITE_SETTINGS.header.navLabels,
          ...(settings.header?.navLabels || {}),
        },
      },
      hero: { ...DEFAULT_SITE_SETTINGS.hero, ...(settings.hero || {}) },
      landingSections: { ...DEFAULT_SITE_SETTINGS.landingSections, ...(settings.landingSections || {}) },
      footer: { ...DEFAULT_SITE_SETTINGS.footer, ...(settings.footer || {}) },
      updatedAt: new Date().toISOString(),
      updatedBy: userEmail,
    };
    await setDoc(docRef, fullPayload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// Save user game ticket
export async function saveUserTicket(ticket: any, userId: string): Promise<string> {
  const ticketId = ticket.ticketId || `TKT-${Date.now().toString(36).toUpperCase()}`;
  const path = `saved_tickets/${ticketId}`;
  try {
    const docRef = doc(db, 'saved_tickets', ticketId);
    const targetSuccessRate =
      ticket.targetSuccessRate !== undefined
        ? Number(ticket.targetSuccessRate)
        : ticket.minSuccessRate !== undefined
          ? Number(ticket.minSuccessRate)
          : Number(ticket.estimatedTicketSuccessPct) || 70;
    await setDoc(docRef, {
      ticketId,
      userId,
      ticketMode: ticket.ticketMode || 'combined',
      modeLabel: ticket.modeLabel || 'Estimated Ticket Success',
      targetOdds: Number(ticket.targetOdds) || 2,
      actualCombinedOdds: Number(ticket.actualCombinedOdds) || 1,
      targetSuccessRate,
      estimatedTicketSuccessPct: Number(ticket.estimatedTicketSuccessPct) || 0,
      averageLegSuccessPct: Number(ticket.averageLegSuccessPct) || 0,
      minLegSuccessPct: ticket.minLegSuccessPct !== undefined ? Number(ticket.minLegSuccessPct) : null,
      scheduleScope:
        ticket.scheduleScope === 'today' ||
        ticket.scheduleScope === 'tomorrow' ||
        (typeof ticket.scheduleScope === 'string' &&
          /^\d{4}-\d{2}-\d{2}(,\d{4}-\d{2}-\d{2})*$/.test(ticket.scheduleScope))
          ? ticket.scheduleScope
          : 'all',
      legCount: Number(ticket.legCount) || ticket.legs?.length || 0,
      legs: ticket.legs || [],
      createdAt: ticket.createdAt || new Date().toISOString(),
    });
    return ticketId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// Fetch user saved tickets
export async function getUserTickets(userId: string): Promise<any[]> {
  const path = 'saved_tickets';
  try {
    const q = query(collection(db, path), where('userId', '==', userId), limit(50));
    const snap = await getDocs(q);
    const results: any[] = [];
    snap.forEach((d) => results.push({ id: d.id, ...d.data() }));
    return results.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// Delete user saved ticket
export async function deleteUserTicket(ticketId: string): Promise<void> {
  const path = `saved_tickets/${ticketId}`;
  try {
    await deleteDoc(doc(db, 'saved_tickets', ticketId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// Delete ALL saved tickets for a user across cloud storage
export async function deleteAllUserTickets(userId: string): Promise<number> {
  const path = 'saved_tickets';
  if (!userId) return 0;
  try {
    const q = query(collection(db, path), where('userId', '==', userId), limit(250));
    const snap = await getDocs(q);
    if (snap.empty) return 0;
    const batch = writeBatch(db);
    snap.forEach((d) => {
      batch.delete(d.ref);
    });
    await batch.commit();
    return snap.size;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// Create a SurePredict share code (SP-XXXX) in Firestore for exact-code lookup
export async function createShareCodeForTicket(
  ticket: any,
  userId: string,
  sport: 'football' | 'basketball' = 'football',
): Promise<string> {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  const code = `SP-${suffix}`;
  const path = `share_codes/${code}`;
  try {
    const rawLegs = Array.isArray(ticket?.legs) ? ticket.legs.slice(0, 30) : [];
    const safeLegs = rawLegs.map((leg: any) => ({
      match: `${leg.homeTeam || ''} vs ${leg.awayTeam || ''}`.trim().slice(0, 120),
      homeTeam: String(leg.homeTeam || '').slice(0, 60),
      awayTeam: String(leg.awayTeam || '').slice(0, 60),
      competition: String(leg.competition || '').slice(0, 80),
      market: String(leg.marketLabel || leg.market || '').slice(0, 60),
      selection: String(leg.predictionLabel || leg.shortPick || '').slice(0, 80),
      odds: Number.isFinite(Number(leg.decimalOdds)) ? Number(Number(leg.decimalOdds).toFixed(2)) : null,
      mirroredMarketStyle: leg.mirroredMarketStyle ? String(leg.mirroredMarketStyle).slice(0, 40) : null,
    }));
    const allowedMarketStyles = Array.isArray(ticket?.mirroredMarketStyles)
      ? ticket.mirroredMarketStyles.slice(0, 25).map((s: any) => String(s).slice(0, 40))
      : [];
    const combinedOdds = Math.max(1, Math.min(10000, Number(ticket?.actualCombinedOdds) || 1));

    await setDoc(doc(db, 'share_codes', code), {
      code,
      createdByUid: userId,
      sport: sport === 'basketball' ? 'basketball' : 'football',
      ticketMode: String(ticket?.ticketMode || 'combined').slice(0, 32),
      modeLabel: String(ticket?.modeLabel || 'SurePredict Slip').slice(0, 80),
      actualCombinedOdds: Number(combinedOdds.toFixed(2)),
      legCount: safeLegs.length,
      allowedMarketStyles,
      legs: safeLegs,
      createdAt: new Date().toISOString(),
    });
    return code;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// Look up a SurePredict share code (SP-XXXX) — omits createdByUid from returned object
export async function lookupShareCode(rawCode: string): Promise<{
  code: string;
  sport: 'football' | 'basketball';
  ticketMode: string;
  modeLabel: string;
  actualCombinedOdds: number;
  legCount: number;
  allowedMarketStyles: string[];
  legs: any[];
  createdAt: string;
} | null> {
  const code = String(rawCode || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').trim();
  if (!/^SP-[A-Z0-9]{4,12}$/.test(code)) return null;
  const path = `share_codes/${code}`;
  try {
    const snap = await getDoc(doc(db, 'share_codes', code));
    if (!snap.exists()) return null;
    const data = snap.data() as any;
    return {
      code: String(data.code || code),
      sport: data.sport === 'basketball' ? 'basketball' : 'football',
      ticketMode: String(data.ticketMode || 'combined'),
      modeLabel: String(data.modeLabel || 'SurePredict Slip'),
      actualCombinedOdds: Number(data.actualCombinedOdds) || 1,
      legCount: Number(data.legCount) || (Array.isArray(data.legs) ? data.legs.length : 0),
      allowedMarketStyles: Array.isArray(data.allowedMarketStyles) ? data.allowedMarketStyles : [],
      legs: Array.isArray(data.legs) ? data.legs : [],
      createdAt: String(data.createdAt || ''),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export {
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  updateProfile,
};
