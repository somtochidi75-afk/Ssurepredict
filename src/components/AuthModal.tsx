import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Lock,
  Mail,
  User,
  AlertCircle,
  CheckCircle2,
  Loader2,
  KeyRound,
  ShieldCheck,
  Phone,
  Smartphone,
  Send,
  ArrowLeft,
  Check,
  ExternalLink
} from 'lucide-react';
import {
  auth,
  googleProvider,
  signInWithPopup,
  signInWithRedirect,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  signOut,
  signInOrBootstrapAdmin,
  syncUserProfile,
  checkEmailBlocked,
  checkDuplicateRegistration,
  claimUserRegistryRecords,
  linkLocalPasswordToCurrentUser,
  markUserPasswordCreated,
  completeUserSetupAndOtp,
  PRIMARY_ADMIN_EMAIL,
  FIREBASE_PROJECT_ID,
  type UserProfile
} from '../firebase';
import {
  validatePasswordStrength,
  validateEmailAddress,
  validateOtpCode
} from '../utils/authValidation';
import TermsModal from './TermsModal';

export type AuthModalTab = 'signin' | 'signup' | 'forgot';
export type AuthModalStep = 'auth' | 'create-password' | 'otp';

export const OTP_SESSION_PREFIX = 'gfi_otp_session_';
export const GOOGLE_REDIRECT_PENDING_KEY = 'gfi_google_redirect_pending';

export function markGoogleRedirectPending(): void {
  try {
    sessionStorage.setItem(GOOGLE_REDIRECT_PENDING_KEY, '1');
  } catch {
    // ignore storage restriction
  }
}

export function clearGoogleRedirectPending(): void {
  try {
    sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
  } catch {
    // ignore
  }
}

export function isGoogleRedirectPending(): boolean {
  try {
    return sessionStorage.getItem(GOOGLE_REDIRECT_PENDING_KEY) === '1';
  } catch {
    return false;
  }
}

export function markOtpSessionVerified(uid: string): void {
  try {
    sessionStorage.setItem(`${OTP_SESSION_PREFIX}${uid}`, '1');
  } catch {
    // ignore storage restriction
  }
}

export function clearOtpSessionVerified(uid?: string): void {
  try {
    if (uid) {
      sessionStorage.removeItem(`${OTP_SESSION_PREFIX}${uid}`);
    }
  } catch {
    // ignore
  }
}

export function hasOtpSessionVerified(uid: string): boolean {
  try {
    return sessionStorage.getItem(`${OTP_SESSION_PREFIX}${uid}`) === '1';
  } catch {
    return false;
  }
}

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (profile?: UserProfile) => void;
  initialTab?: AuthModalTab;
  initialStep?: AuthModalStep;
  pendingProfile?: UserProfile | null;
  externalError?: string | null;
}

export default function AuthModal({
  isOpen,
  onClose,
  onSuccess,
  initialTab = 'signin',
  initialStep = 'auth',
  pendingProfile = null,
  externalError = null,
}: AuthModalProps) {
  const [tab, setTab] = useState<AuthModalTab>(initialTab);
  const [step, setStep] = useState<AuthModalStep>(initialStep);

  // Standard auth inputs
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [isTermsModalOpen, setIsTermsModalOpen] = useState(false);

  // Active onboarding / OTP target info
  const [activeUid, setActiveUid] = useState('');
  const [activeEmail, setActiveEmail] = useState('');
  const [activeDisplayName, setActiveDisplayName] = useState('');
  const [activeProvider, setActiveProvider] = useState<'password' | 'google'>('password');

  // Create-password inputs (for Google users missing local password)
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');

  // OTP Verification state
  const [otpChannel, setOtpChannel] = useState<'email' | 'phone'>('email');
  const [otpPhone, setOtpPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpDeliveryMsg, setOtpDeliveryMsg] = useState<string | null>(null);
  const [otpPreviewCode, setOtpPreviewCode] = useState<string | null>(null);
  const [resendSeconds, setResendSeconds] = useState(0);

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [popupBlockedRetry, setPopupBlockedRetry] = useState(false);
  const [emailExistsPrompt, setEmailExistsPrompt] = useState(false);
  const [emailProviderDisabled, setEmailProviderDisabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const wasOpenRef = React.useRef(false);

  // Countdown timer for OTP resend
  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = setInterval(() => {
      setResendSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendSeconds]);

  const isInPreviewIframe =
    typeof window !== 'undefined' && window.self !== window.top;

  const requestOtpForUser = useCallback(
    async (channel: 'email' | 'phone', targetEmail: string, targetPhone: string, uid: string) => {
      const recipient = channel === 'email' ? targetEmail.trim().toLowerCase() : targetPhone.trim();
      if (!recipient) {
        setError(
          channel === 'phone'
            ? 'Please enter your phone number before requesting an SMS OTP.'
            : 'Email address is required for Gmail OTP.'
        );
        return false;
      }

      setOtpSending(true);
      setError(null);
      setOtpDeliveryMsg(null);
      setOtpPreviewCode(null);

      try {
        const res = await fetch('/api/auth/request-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ channel, recipient, uid }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (data?.cooldownSecondsRemaining) {
            setResendSeconds(Number(data.cooldownSecondsRemaining));
          }
          throw new Error(data?.error || 'Could not send OTP verification code.');
        }

        setOtpDeliveryMsg(data.deliveryStatus || `6-digit code sent to ${recipient}.`);
        if (data.verificationCodePreview) {
          setOtpPreviewCode(String(data.verificationCodePreview));
        }
        setResendSeconds(Number(data.resendAvailableInSeconds || 60));
        return true;
      } catch (err: any) {
        setError(err?.message || 'Unable to dispatch OTP code.');
        return false;
      } finally {
        setOtpSending(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }

    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;

    if (!justOpened) {
      if (externalError) {
        setError(externalError);
        if (/popup|redirect|iframe|third-party/i.test(externalError)) {
          setPopupBlockedRetry(true);
        }
      }
      return;
    }

    setTab(initialTab);
    setStep(initialStep);
    setError(externalError || null);
    setSuccessMessage(null);
    setPopupBlockedRetry(Boolean(externalError && /popup|redirect|iframe|third-party/i.test(externalError)));
    setEmailExistsPrompt(false);
    setEmailProviderDisabled(false);
    setOtpCode('');
    setOtpDeliveryMsg(null);
    setOtpPreviewCode(null);
    setResendSeconds(0);

    if (pendingProfile && (initialStep === 'create-password' || initialStep === 'otp')) {
      setActiveUid(pendingProfile.uid);
      setActiveEmail(pendingProfile.email);
      setActiveDisplayName(pendingProfile.displayName || pendingProfile.email.split('@')[0]);
      setActiveProvider(pendingProfile.authProvider || 'google');
      setOtpPhone(pendingProfile.phoneNumber || '');
      setTermsAccepted(Boolean(pendingProfile.termsAccepted));
      if (initialStep === 'otp' && pendingProfile.email) {
        setOtpChannel('email');
        void requestOtpForUser('email', pendingProfile.email, pendingProfile.phoneNumber || '', pendingProfile.uid);
      }
    } else {
      setEmail('');
      setPassword('');
      setConfirmPassword('');
      setDisplayName('');
      setPhoneInput('');
      setSetupPassword('');
      setSetupConfirmPassword('');
      setTermsAccepted(false);
      setActiveUid('');
      setActiveEmail('');
      setActiveDisplayName('');
      setOtpPhone('');
    }
  }, [isOpen, initialTab, initialStep, pendingProfile, externalError, requestOtpForUser]);

  if (!isOpen) return null;

  const resetForm = () => {
    setError(null);
    setSuccessMessage(null);
    setPopupBlockedRetry(false);
    setEmailExistsPrompt(false);
    setEmailProviderDisabled(false);
  };

  const handleCloseSafely = async () => {
    // If user closes modal mid-onboarding or before OTP verification, sign out incomplete session
    if (step === 'create-password' || step === 'otp') {
      const uid = auth.currentUser?.uid;
      clearOtpSessionVerified(uid);
      await signOut(auth).catch(() => {});
    }
    onClose();
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);
    setEmailProviderDisabled(false);

    const cleanEmail = email.trim().toLowerCase();
    if (!validateEmailAddress(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setLoading(true);
    try {
      const blockStatus = await checkEmailBlocked(cleanEmail);
      if (blockStatus.blocked) {
        setError(`Account blocked: ${blockStatus.reason || 'Access denied by administrator.'}`);
        setLoading(false);
        return;
      }

      const authedUser =
        cleanEmail === PRIMARY_ADMIN_EMAIL.toLowerCase()
          ? await signInOrBootstrapAdmin(cleanEmail, password)
          : (await signInWithEmailAndPassword(auth, cleanEmail, password)).user;

      clearOtpSessionVerified(authedUser.uid);
      const profile = await syncUserProfile(authedUser);

      if (profile.status === 'blocked' || profile.status === 'deactivated') {
        clearOtpSessionVerified(authedUser.uid);
        await signOut(auth);
        setError(
          profile.status === 'blocked'
            ? 'This account has been blocked by an administrator.'
            : 'This account has been deactivated. Contact an administrator to reactivate.'
        );
        setLoading(false);
        return;
      }

      // Standard website flow: always require OTP verification after credential sign-in
      setActiveUid(authedUser.uid);
      setActiveEmail(profile.email || cleanEmail);
      setActiveDisplayName(profile.displayName || cleanEmail.split('@')[0]);
      setActiveProvider(profile.authProvider || 'password');
      setOtpPhone(profile.phoneNumber || '');
      setOtpChannel('email');
      setOtpCode('');
      setStep('otp');
      await requestOtpForUser('email', profile.email || cleanEmail, profile.phoneNumber || '', authedUser.uid);
    } catch (err: any) {
      const code = err?.code || '';
      const rawMsg = String(err?.message || '');
      const isOfflineErr = /offline|unavailable|network-request-failed/i.test(rawMsg) || code === 'auth/network-request-failed';
      if (
        isOfflineErr ||
        code === 'auth/operation-not-allowed' ||
        code === 'auth/user-not-found' ||
        code === 'auth/wrong-password' ||
        code === 'auth/invalid-credential' ||
        code === 'auth/invalid-email' ||
        code === 'auth/too-many-requests'
      ) {
        console.warn('Sign in notice:', code || rawMsg);
      } else {
        console.error('Sign in error:', err);
      }
      let msg = 'Failed to sign in. Please verify your email and password.';
      if (isOfflineErr) {
        msg = 'Cannot reach Firebase right now. Please check your internet connection and try again.';
      } else if (code === 'auth/operation-not-allowed') {
        setEmailProviderDisabled(true);
        msg =
          'Email/Password sign-in is not yet enabled in Firebase Authentication for this project. Enable "Email/Password" in Firebase Console (Authentication → Sign-in method) or use Continue with Google below.';
      } else if (
        code === 'auth/user-not-found' ||
        code === 'auth/wrong-password' ||
        code === 'auth/invalid-credential'
      ) {
        msg = 'Invalid email or password.';
      } else if (code === 'auth/invalid-email') {
        msg = 'Please enter a valid email address.';
      } else if (code === 'auth/too-many-requests') {
        msg = 'Too many failed attempts. Please try again later or reset password.';
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);
    setEmailExistsPrompt(false);
    setEmailProviderDisabled(false);

    const cleanName = displayName.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanName.length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (!validateEmailAddress(cleanEmail)) {
      setError('Please enter a valid Gmail or email address.');
      return;
    }
    const pwdCheck = validatePasswordStrength(password);
    if (!pwdCheck.valid) {
      setError(pwdCheck.errors[0]);
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match. Please ensure Password and Confirm Password match.');
      return;
    }
    if (!termsAccepted) {
      setError('You must accept the Terms & Conditions before creating an account.');
      return;
    }

    setLoading(true);
    try {
      const blockStatus = await checkEmailBlocked(cleanEmail);
      if (blockStatus.blocked) {
        setError(`Registration denied: ${blockStatus.reason || 'This email address is blocked.'}`);
        setLoading(false);
        return;
      }

      const dupCheck = await checkDuplicateRegistration(cleanEmail, cleanName);
      if (dupCheck.emailTaken) {
        setEmailExistsPrompt(true);
        setError('An account with this email is already registered. Please sign in with your password (or Google), or reset your password.');
        setLoading(false);
        return;
      }
      if (dupCheck.nameTaken) {
        setError('This display name is already taken. Please choose a different name.');
        setLoading(false);
        return;
      }

      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
      if (cred.user) {
        clearOtpSessionVerified(cred.user.uid);
        await updateProfile(cred.user, { displayName: cleanName });
        await syncUserProfile(cred.user);
        await markUserPasswordCreated(cred.user.uid, true, cleanName, phoneInput);
        await claimUserRegistryRecords(cred.user.uid, cleanEmail, cleanName, true, 'password');

        setActiveUid(cred.user.uid);
        setActiveEmail(cleanEmail);
        setActiveDisplayName(cleanName);
        setActiveProvider('password');
        setOtpPhone(phoneInput.trim());
        setOtpChannel('email');
        setOtpCode('');
        setStep('otp');
        await requestOtpForUser('email', cleanEmail, phoneInput.trim(), cred.user.uid);
      }
    } catch (err: any) {
      const code = err?.code || '';
      const rawMsg = String(err?.message || '');
      const isOfflineErr = /offline|unavailable|network-request-failed/i.test(rawMsg) || code === 'auth/network-request-failed';
      if (
        isOfflineErr ||
        code === 'auth/operation-not-allowed' ||
        code === 'auth/email-already-in-use' ||
        code === 'auth/weak-password' ||
        code === 'auth/invalid-email'
      ) {
        console.warn('Sign up notice:', code || rawMsg);
      } else {
        console.error('Sign up error:', err);
      }

      let msg = 'Failed to create account.';
      if (isOfflineErr) {
        msg = 'Cannot reach Firebase right now. Please check your internet connection and try again.';
      } else if (code === 'auth/operation-not-allowed') {
        setEmailProviderDisabled(true);
        msg =
          'Email/Password sign-up is not yet enabled in Firebase Authentication for this project. Enable "Email/Password" in Firebase Console (Authentication → Sign-in method) or register with Google above.';
      } else if (code === 'auth/email-already-in-use') {
        setEmailExistsPrompt(true);
        msg = 'An account already exists with this email. Please sign in with your password (or Google), or reset your password if needed.';
      } else if (code === 'auth/weak-password') {
        msg = 'Password is too weak. Use at least 8 characters with letters and numbers.';
      } else if (code === 'auth/invalid-email') {
        msg = 'Please enter a valid email address.';
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleRedirectFallback = async () => {
    setError(null);
    setSuccessMessage(null);
    setGoogleLoading(true);
    try {
      markGoogleRedirectPending();
      await signInWithRedirect(auth, googleProvider);
    } catch (err: any) {
      clearGoogleRedirectPending();
      console.warn('Google sign-in redirect notice:', err?.code || err?.message);
      setPopupBlockedRetry(true);
      setError(
        isInPreviewIframe
          ? 'This preview iframe blocked third-party Google sign-in redirects. Please open the app in a full browser tab, or sign in / sign up directly with your Gmail & Password below.'
          : err?.message || 'Unable to redirect to Google sign-in. Please use Gmail & Password below.'
      );
      setGoogleLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setSuccessMessage(null);
    setPopupBlockedRetry(false);
    setGoogleLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const user = cred.user;
      const cleanEmail = (user.email || '').trim().toLowerCase();

      const blockStatus = await checkEmailBlocked(cleanEmail);
      if (blockStatus.blocked) {
        clearOtpSessionVerified(user.uid);
        await signOut(auth);
        setError(`Account blocked: ${blockStatus.reason || 'This Gmail address is blocked by an administrator.'}`);
        setGoogleLoading(false);
        return;
      }

      clearOtpSessionVerified(user.uid);
      const profile = await syncUserProfile(user);
      if (profile.status === 'blocked' || profile.status === 'deactivated') {
        clearOtpSessionVerified(user.uid);
        await signOut(auth);
        setError(
          profile.status === 'blocked'
            ? 'This account has been blocked by an administrator.'
            : 'This account has been deactivated by an administrator.'
        );
        setGoogleLoading(false);
        return;
      }

      setActiveUid(user.uid);
      setActiveEmail(cleanEmail);
      setActiveDisplayName(profile.displayName || user.displayName || cleanEmail.split('@')[0]);
      setActiveProvider(profile.authProvider || 'google');
      setOtpPhone(profile.phoneNumber || '');
      setTermsAccepted(Boolean(profile.termsAccepted));

      // MANDATORY PASSWORD CREATION ON GOOGLE SIGN-IN when hasLocalPassword !== true
      if (profile.hasLocalPassword !== true) {
        setSetupPassword('');
        setSetupConfirmPassword('');
        setStep('create-password');
        return;
      }

      // Google users with app password still complete OTP verification cleanly before entering the app
      setOtpChannel('email');
      setOtpCode('');
      setStep('otp');
      await requestOtpForUser('email', cleanEmail, profile.phoneNumber || '', user.uid);
    } catch (err: any) {
      const code = err?.code || '';
      const isPopupFailure =
        code === 'auth/popup-blocked' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        code === 'auth/web-storage-unsupported';

      if (
        isPopupFailure ||
        code === 'auth/popup-closed-by-user'
      ) {
        console.warn('Google sign-in popup notice:', code);
      } else {
        console.error('Google sign in error:', err);
      }

      if (isPopupFailure) {
        // Outside an embedded iframe (mobile/standalone tab), automatically fall back to signInWithRedirect
        if (!isInPreviewIframe) {
          try {
            markGoogleRedirectPending();
            await signInWithRedirect(auth, googleProvider);
            return;
          } catch (redirectErr: any) {
            clearGoogleRedirectPending();
            console.warn('Automatic Google redirect fallback notice:', redirectErr?.code || redirectErr);
          }
        }

        setPopupBlockedRetry(true);
        setError(
          isInPreviewIframe
            ? 'Your browser or preview iframe blocked the Google sign-in popup (third-party Google sign-in is often blocked inside embedded frames). Tap "Continue with Redirect", open this app in a full browser tab, or use Gmail & Password directly inside the preview.'
            : 'Your browser blocked the Google sign-in popup window. Tap "Continue with Redirect" below, allow popups for this site and retry, or use Gmail & Password.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        setPopupBlockedRetry(true);
        setError(
          'This preview domain is restricted for third-party Google popup sign-in. Open the app in a full browser tab or use Gmail & Password directly inside the preview.'
        );
      } else if (code === 'auth/network-request-failed') {
        setError('Network connection error while contacting Google. Please check your connection and try again.');
      } else if (code !== 'auth/popup-closed-by-user') {
        setError(err?.message || 'Failed to sign in with Google.');
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleCreateAppPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const pwdCheck = validatePasswordStrength(setupPassword);
    if (!pwdCheck.valid) {
      setError(pwdCheck.errors[0]);
      return;
    }
    if (setupPassword !== setupConfirmPassword) {
      setError('Passwords do not match. Please enter the same password twice.');
      return;
    }
    if (!termsAccepted) {
      setError('Please accept the Terms & Conditions to continue.');
      return;
    }

    setLoading(true);
    try {
      const uid = auth.currentUser?.uid || activeUid;
      const targetEmail = (auth.currentUser?.email || activeEmail).trim().toLowerCase();
      const targetName = activeDisplayName || auth.currentUser?.displayName || targetEmail.split('@')[0];

      await linkLocalPasswordToCurrentUser(setupPassword);
      await markUserPasswordCreated(uid, true);
      await claimUserRegistryRecords(uid, targetEmail, targetName, true, activeProvider);

      setStep('otp');
      setOtpChannel('email');
      await requestOtpForUser('email', targetEmail, otpPhone, uid);
    } catch (err: any) {
      const code = err?.code || '';
      if (
        code === 'auth/operation-not-allowed' ||
        code === 'auth/requires-recent-login' ||
        code === 'auth/weak-password'
      ) {
        console.warn('Create password notice:', code);
      } else {
        console.error('Create password error:', err);
      }
      let msg = err?.message || 'Unable to set your app password.';
      if (code === 'auth/operation-not-allowed') {
        setEmailProviderDisabled(true);
        msg =
          'Linking a local password requires enabling "Email/Password" in Firebase Console (Authentication → Sign-in method).';
      } else if (code === 'auth/requires-recent-login') {
        msg = 'For security, please click Back and sign in with Google again before setting your password.';
      } else if (code === 'auth/weak-password') {
        msg = 'Password is too weak. Use at least 8 characters with letters and numbers.';
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!validateOtpCode(otpCode)) {
      setError('Please enter the complete 6-digit verification code.');
      return;
    }

    const uid = auth.currentUser?.uid || activeUid;
    const recipient = otpChannel === 'email' ? activeEmail : otpPhone.trim();
    if (!recipient) {
      setError('Please enter a valid contact recipient and request an OTP.');
      return;
    }

    setOtpVerifying(true);
    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: otpChannel,
          recipient,
          uid,
          code: otpCode.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Invalid or expired OTP code.');
      }

      const activeProfile = await completeUserSetupAndOtp({
        uid,
        email: activeEmail,
        displayName: activeDisplayName,
        phoneNumber: otpChannel === 'phone' ? otpPhone.trim() : otpPhone.trim() || null,
        authProvider: activeProvider,
      });

      markOtpSessionVerified(uid);
      if (onSuccess) onSuccess(activeProfile);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'OTP verification failed.');
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);
    if (!validateEmailAddress(email)) {
      setError('Please enter a valid account email to receive a password reset link.');
      return;
    }
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, email.trim().toLowerCase());
      setSuccessMessage('Password reset link sent! Check your Gmail/inbox to set a new password.');
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/user-not-found' || code === 'auth/invalid-email' || code === 'auth/operation-not-allowed') {
        console.warn('Password reset notice:', code);
      } else {
        console.error('Password reset error:', err);
      }
      setError('Unable to send password reset email. Please verify your registered email address.');
    } finally {
      setLoading(false);
    }
  };

  const activePasswordChecks =
    step === 'create-password'
      ? validatePasswordStrength(setupPassword).checks
      : validatePasswordStrength(password).checks;

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
        <div className="relative w-full max-w-md max-h-[92vh] overflow-y-auto bg-zinc-950 border border-zinc-800 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5">
          <button
            type="button"
            onClick={handleCloseSafely}
            className="absolute top-5 right-5 p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-900 transition"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>

          {/* Modal Header */}
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl flex items-center justify-center mx-auto shadow-lg bg-gradient-to-tr from-emerald-500 to-cyan-500 shadow-emerald-500/20">
              {step === 'otp' ? (
                <ShieldCheck className="w-6 h-6 text-zinc-950 font-bold" />
              ) : (
                <Lock className="w-6 h-6 text-zinc-950 font-bold" />
              )}
            </div>

            <h2 className="text-xl font-extrabold text-white tracking-tight">
              {step === 'create-password' && 'Create App Password'}
              {step === 'otp' && 'OTP Verification'}
              {step === 'auth' && tab === 'signin' && 'Sign In to Your Account'}
              {step === 'auth' && tab === 'signup' && 'Create Your Account'}
              {step === 'auth' && tab === 'forgot' && 'Reset Your Password'}
            </h2>

            <p className="text-xs text-zinc-400">
              {step === 'create-password' &&
                'Set a strong local app password for your Google account before verifying your OTP.'}
              {step === 'otp' &&
                'Verify your 6-digit One-Time Password via Gmail or Phone Number to enter the app.'}
              {step === 'auth' && tab === 'signin' && 'Sign in with Email + Password or Google, followed by OTP verification.'}
              {step === 'auth' && tab === 'signup' && 'Register with a unique name and Gmail, set a strong password, and verify via OTP.'}
              {step === 'auth' && tab === 'forgot' && 'Enter your registered email address to receive a password reset link.'}
            </p>
          </div>

          {/* Feedback Messages */}
          {error && (
            <div className="bg-rose-500/10 border border-rose-500/30 rounded-2xl px-4 py-3 text-xs text-rose-300 space-y-2">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                <span>{error}</span>
              </div>
              {popupBlockedRetry && step === 'auth' && (tab === 'signin' || tab === 'signup') && (
                <div className="pl-6 flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleGoogleRedirectFallback}
                    disabled={googleLoading}
                    className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-extrabold text-[11px] transition disabled:opacity-60"
                  >
                    {googleLoading ? 'Redirecting...' : 'Continue with Redirect'}
                  </button>
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={googleLoading}
                    className="px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-white font-bold text-[11px] transition disabled:opacity-60"
                  >
                    Retry Popup
                  </button>
                  {isInPreviewIframe && typeof window !== 'undefined' && (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-cyan-300 font-bold text-[11px] transition"
                    >
                      <span>Open Full Tab</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}
              {emailExistsPrompt && step === 'auth' && tab === 'signup' && (
                <div className="pl-6 flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setTab('signin');
                      resetForm();
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-extrabold text-[11px] transition"
                  >
                    Switch to Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('forgot');
                      resetForm();
                    }}
                    className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-cyan-300 font-bold text-[11px] transition"
                  >
                    Forgot Password?
                  </button>
                </div>
              )}
              {emailProviderDisabled && (
                <div className="pl-6 flex flex-wrap items-center gap-2 pt-1">
                  {FIREBASE_PROJECT_ID && (
                    <a
                      href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-extrabold text-[11px] transition"
                    >
                      <span>Enable Email/Password in Firebase</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {step === 'auth' && (tab === 'signin' || tab === 'signup') && (
                    <button
                      type="button"
                      onClick={handleGoogleSignIn}
                      disabled={googleLoading}
                      className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-emerald-300 font-bold text-[11px] transition disabled:opacity-60"
                    >
                      Continue with Google
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {successMessage && (
            <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl px-4 py-3 text-xs text-emerald-300 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* STEP 2A: MANDATORY CREATE APP PASSWORD (GOOGLE SIGN-IN) */}
          {step === 'create-password' && (
            <form onSubmit={handleCreateAppPasswordSubmit} className="space-y-4">
              <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl px-4 py-3 space-y-1">
                <div className="text-[11px] text-zinc-400 uppercase font-semibold">Connected Google Email</div>
                <div className="text-xs font-mono font-bold text-emerald-400 break-all">{activeEmail}</div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Create Local App Password</span>
                </label>
                <input
                  type="password"
                  required
                  value={setupPassword}
                  onChange={(e) => setSetupPassword(e.target.value)}
                  placeholder="At least 8 chars (letters & numbers)"
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500 font-mono"
                />
                <div className="grid grid-cols-3 gap-1.5 text-[10px] pt-1">
                  <span className={activePasswordChecks.minLength ? 'text-emerald-400 flex items-center gap-1' : 'text-zinc-500 flex items-center gap-1'}>
                    <Check className="w-3 h-3" /> 8+ chars
                  </span>
                  <span className={activePasswordChecks.hasLetter ? 'text-emerald-400 flex items-center gap-1' : 'text-zinc-500 flex items-center gap-1'}>
                    <Check className="w-3 h-3" /> Letter
                  </span>
                  <span className={activePasswordChecks.hasNumber ? 'text-emerald-400 flex items-center gap-1' : 'text-zinc-500 flex items-center gap-1'}>
                    <Check className="w-3 h-3" /> Number
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Confirm App Password</span>
                </label>
                <input
                  type="password"
                  required
                  value={setupConfirmPassword}
                  onChange={(e) => setSetupConfirmPassword(e.target.value)}
                  placeholder="Re-enter your app password"
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500 font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Phone Number (Optional, for SMS OTP)</span>
                </label>
                <input
                  type="tel"
                  value={otpPhone}
                  onChange={(e) => setOtpPhone(e.target.value)}
                  placeholder="e.g. 08012345678 or +2348012345678"
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500 font-mono"
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs text-zinc-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                  className="mt-0.5 rounded border-zinc-700 bg-zinc-900 text-emerald-500 focus:ring-emerald-500"
                />
                <span>
                  I agree to the{' '}
                  <button
                    type="button"
                    onClick={() => setIsTermsModalOpen(true)}
                    className="text-emerald-400 hover:underline font-semibold"
                  >
                    Terms &amp; Conditions
                  </button>
                  .
                </span>
              </label>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-extrabold py-3 px-4 rounded-2xl text-xs transition shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Save Password &amp; Continue to OTP</span>}
              </button>

              <button
                type="button"
                onClick={async () => {
                  await signOut(auth).catch(() => {});
                  setStep('auth');
                  setError(null);
                }}
                className="w-full text-xs text-zinc-400 hover:text-white flex items-center justify-center gap-1.5 py-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Cancel &amp; Use Different Account</span>
              </button>
            </form>
          )}

          {/* STEP 2B: OTP VERIFICATION (GMAIL OR PHONE NUMBER) */}
          {step === 'otp' && (
            <form onSubmit={handleVerifyOtpSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-2 p-1 bg-zinc-900 border border-zinc-800 rounded-2xl text-xs font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setOtpChannel('email');
                    setError(null);
                    setOtpDeliveryMsg(null);
                    setOtpPreviewCode(null);
                    setOtpCode('');
                    setResendSeconds(0);
                  }}
                  className={`py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 transition ${
                    otpChannel === 'email'
                      ? 'bg-emerald-500 text-zinc-950 shadow-md'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Gmail OTP</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOtpChannel('phone');
                    setError(null);
                    setOtpDeliveryMsg(null);
                    setOtpPreviewCode(null);
                    setOtpCode('');
                    setResendSeconds(0);
                  }}
                  className={`py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 transition ${
                    otpChannel === 'phone'
                      ? 'bg-cyan-500 text-zinc-950 shadow-md'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Phone OTP</span>
                </button>
              </div>

              {otpChannel === 'email' ? (
                <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl px-4 py-3 space-y-1">
                  <div className="text-[11px] text-zinc-400">Gmail Verification Recipient</div>
                  <div className="text-xs font-mono font-bold text-white break-all">{activeEmail}</div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-zinc-300">Phone Number for SMS OTP</label>
                  <input
                    type="tel"
                    value={otpPhone}
                    onChange={(e) => setOtpPhone(e.target.value)}
                    placeholder="e.g. 08012345678 or +2348012345678"
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-cyan-500 font-mono"
                  />
                </div>
              )}

              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => requestOtpForUser(otpChannel, activeEmail, otpPhone, activeUid || auth.currentUser?.uid || '')}
                  disabled={otpSending || resendSeconds > 0}
                  className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-white transition flex items-center gap-2 disabled:opacity-50"
                >
                  {otpSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5 text-emerald-400" />}
                  <span>
                    {resendSeconds > 0
                      ? `Resend in ${resendSeconds}s`
                      : otpDeliveryMsg
                        ? 'Resend 6-Digit Code'
                        : 'Send 6-Digit OTP'}
                  </span>
                </button>
                {otpDeliveryMsg && (
                  <span className="text-[11px] text-emerald-400 font-medium text-right">{otpDeliveryMsg}</span>
                )}
              </div>

              {otpPreviewCode && (
                <div className="bg-cyan-950/40 border border-cyan-500/40 rounded-2xl p-3 text-xs text-cyan-200 flex items-center justify-between">
                  <div>
                    <span className="font-semibold text-zinc-200">Verification Code: </span>
                    <span className="font-mono text-base font-extrabold tracking-widest text-cyan-300 ml-1">
                      {otpPreviewCode}
                    </span>
                  </div>
                  <span className="text-[10px] text-zinc-400">Expires 10m</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-300">Enter 6-Digit Verification Code</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-3 text-center font-mono text-lg font-extrabold tracking-[0.4em] text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <button
                type="submit"
                disabled={otpVerifying || otpCode.length !== 6}
                className="w-full bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 font-extrabold py-3 px-4 rounded-2xl text-xs transition shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2"
              >
                {otpVerifying ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>Verify Code &amp; Unlock Account</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  clearOtpSessionVerified(auth.currentUser?.uid);
                  await signOut(auth).catch(() => {});
                  setStep('auth');
                  setError(null);
                }}
                className="w-full text-xs text-zinc-400 hover:text-white flex items-center justify-center gap-1.5 py-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Sign In</span>
              </button>
            </form>
          )}

          {/* STEP 1: STANDARD SIGN IN / SIGN UP / FORGOT */}
          {step === 'auth' && (
            <>
              {tab !== 'forgot' && (
                <div className="grid grid-cols-2 p-1 bg-zinc-900 border border-zinc-800 rounded-2xl text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setTab('signin');
                      resetForm();
                    }}
                    className={`py-2 rounded-xl transition ${
                      tab === 'signin'
                        ? 'bg-emerald-500 text-zinc-950 shadow-md shadow-emerald-500/20'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('signup');
                      resetForm();
                    }}
                    className={`py-2 rounded-xl transition ${
                      tab === 'signup'
                        ? 'bg-emerald-500 text-zinc-950 shadow-md shadow-emerald-500/20'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Sign Up
                  </button>
                </div>
              )}

              {(tab === 'signin' || tab === 'signup') && (
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={googleLoading || loading}
                    className="w-full flex items-center justify-center gap-3 bg-zinc-900 hover:bg-zinc-800/90 border border-zinc-800 hover:border-zinc-700 text-white font-semibold py-3 px-4 rounded-2xl text-xs transition shadow-sm disabled:opacity-60"
                  >
                    {googleLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                    ) : (
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                        <path
                          fill="#4285F4"
                          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                        />
                      </svg>
                    )}
                    <span>{tab === 'signup' ? 'Register with Google' : 'Continue with Google'}</span>
                  </button>

                  <div className="relative flex items-center justify-center">
                    <div className="border-t border-zinc-800 w-full" />
                    <span className="bg-zinc-950 px-3 text-[11px] text-zinc-500 uppercase tracking-wider font-semibold">
                      or email
                    </span>
                    <div className="border-t border-zinc-800 w-full" />
                  </div>
                </div>
              )}

              <form
                onSubmit={
                  tab === 'signin'
                    ? handleSignIn
                    : tab === 'signup'
                      ? handleSignUp
                      : handleForgotPassword
                }
                className="space-y-3"
              >
                {tab === 'signup' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-zinc-400" />
                      <span>Full Name (Unique)</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g. Victor Osimhen"
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-zinc-400" />
                    <span>Gmail / Email Address</span>
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@gmail.com"
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500 font-mono"
                  />
                </div>

                {tab === 'signup' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-zinc-400" />
                      <span>Phone Number (Optional, for SMS OTP)</span>
                    </label>
                    <input
                      type="tel"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="e.g. 08012345678"
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500 font-mono"
                    />
                  </div>
                )}

                {tab !== 'forgot' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-zinc-400" />
                        <span>Password</span>
                      </label>
                      {tab === 'signin' && (
                        <button
                          type="button"
                          onClick={() => {
                            setTab('forgot');
                            resetForm();
                          }}
                          className="text-[11px] text-cyan-400 hover:underline"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={tab === 'signup' ? '8+ chars with letters & numbers' : '••••••••'}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500 font-mono"
                    />
                    {tab === 'signup' && (
                      <div className="grid grid-cols-3 gap-1.5 text-[10px] pt-1">
                        <span className={activePasswordChecks.minLength ? 'text-emerald-400 flex items-center gap-1' : 'text-zinc-500 flex items-center gap-1'}>
                          <Check className="w-3 h-3" /> 8+ chars
                        </span>
                        <span className={activePasswordChecks.hasLetter ? 'text-emerald-400 flex items-center gap-1' : 'text-zinc-500 flex items-center gap-1'}>
                          <Check className="w-3 h-3" /> Letter
                        </span>
                        <span className={activePasswordChecks.hasNumber ? 'text-emerald-400 flex items-center gap-1' : 'text-zinc-500 flex items-center gap-1'}>
                          <Check className="w-3 h-3" /> Number
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {tab === 'signup' && (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-zinc-400" />
                        <span>Confirm Password</span>
                      </label>
                      <input
                        type="password"
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500 font-mono"
                      />
                      {password && confirmPassword && password !== confirmPassword && (
                        <p className="text-[11px] text-rose-400 font-medium">Passwords do not match.</p>
                      )}
                    </div>

                    <label className="flex items-start gap-2.5 text-xs text-zinc-300 cursor-pointer select-none pt-1">
                      <input
                        type="checkbox"
                        checked={termsAccepted}
                        onChange={(e) => setTermsAccepted(e.target.checked)}
                        className="mt-0.5 rounded border-zinc-700 bg-zinc-900 text-emerald-500 focus:ring-emerald-500"
                      />
                      <span>
                        I accept the{' '}
                        <button
                          type="button"
                          onClick={() => setIsTermsModalOpen(true)}
                          className="text-emerald-400 hover:underline font-semibold"
                        >
                          Terms &amp; Conditions
                        </button>{' '}
                        and Responsible Analytics Policy.
                      </span>
                    </label>
                  </>
                )}

                <button
                  type="submit"
                  disabled={loading || googleLoading}
                  className="w-full font-extrabold py-3 px-4 rounded-2xl text-xs transition shadow-lg flex items-center justify-center gap-2 disabled:opacity-60 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 shadow-emerald-500/20"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      {tab === 'signin' && <span>Continue to OTP Verification</span>}
                      {tab === 'signup' && <span>Create Account &amp; Verify OTP</span>}
                      {tab === 'forgot' && <span>Send Password Reset Email</span>}
                    </>
                  )}
                </button>
              </form>

              <div className="pt-2 border-t border-zinc-900 text-center">
                {tab === 'forgot' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setTab('signin');
                      resetForm();
                    }}
                    className="text-xs text-zinc-400 hover:text-white transition"
                  >
                    ← Back to Sign In
                  </button>
                ) : (
                  <div className="flex items-center justify-center gap-3 text-xs text-zinc-500">
                    <button
                      type="button"
                      onClick={() => {
                        setTab('forgot');
                        resetForm();
                      }}
                      className="text-zinc-400 hover:text-white"
                    >
                      Forgot Password?
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <TermsModal
        isOpen={isTermsModalOpen}
        onClose={() => setIsTermsModalOpen(false)}
        showAcceptButton={tab === 'signup' || step === 'create-password'}
        onAccept={() => setTermsAccepted(true)}
      />
    </>
  );
}
