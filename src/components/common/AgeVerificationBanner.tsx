import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { ShieldCheck, ChevronDown, ChevronUp, Loader2 } from 'lucide-react';
import {
  getRedirectResult,
  GoogleAuthProvider,
  reauthenticateWithPopup,
  reauthenticateWithRedirect,
} from 'firebase/auth';
import { auth, googleProvider } from '../../services/firebase/firebaseConfig';
import {
  verifyGoogleAccountAge,
  VerifiedAgeBand,
} from '../../services/firebase/ageVerificationService';
import { openUrlInChrome } from '../../utils/capacitorBridge';
import { useRedcover } from '../../contexts/RedcoverContext';

const BAND_LABEL: Record<VerifiedAgeBand, string> = {
  under12: 'Under 12',
  '12plus': '12+',
  '16plus': '16+',
  '18plus': '18+',
};

export const AgeVerificationBanner: React.FC = () => {
  const { firebaseUser, addToast } = useRedcover();
  const [checked, setChecked] = useState(false);
  const [ageBand, setAgeBand] = useState<VerifiedAgeBand | ''>('');
  const [expanded, setExpanded] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    if (!firebaseUser) {
      setAgeBand('');
      setChecked(false);
      return;
    }

    getRedirectResult(auth)
      .then(async (res) => {
        if (!res || !active) return;
        const credential = GoogleAuthProvider.credentialFromResult(res);
        if (credential?.accessToken) {
          setVerifying(true);
          try {
            const band = await verifyGoogleAccountAge(credential.accessToken);
            await res.user.getIdToken(true);
            if (active) {
              setAgeBand(band);
              addToast(`Age verified (${BAND_LABEL[band]})!`, 'success');
            }
          } catch (err) {
            if (active) {
              setError(err instanceof Error ? err.message : 'Age verification failed.');
            }
          } finally {
            if (active) setVerifying(false);
          }
        }
      })
      .catch(() => {});

    const refreshClaim = async (forceRefresh = false) => {
      try {
        if (forceRefresh) {
          await firebaseUser.getIdToken(true);
        }
        const { claims } = await firebaseUser.getIdTokenResult();
        if (!active) return;
        const claim = claims.redcoverAgeBand;
        if (claim === 'under12' || claim === '12plus' || claim === '16plus' || claim === '18plus') {
          setAgeBand(claim);
        } else {
          setAgeBand('');
        }
      } catch {
        // Ignore transient token refresh failures
      } finally {
        if (active) setChecked(true);
      }
    };

    void refreshClaim(false);

    const handleResumeRefresh = () => {
      void refreshClaim(true);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshClaim(true);
      }
    };
    window.addEventListener('redcover:age-verified', handleResumeRefresh);
    window.addEventListener('redcover:app-resumed', handleResumeRefresh);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      active = false;
      window.removeEventListener('redcover:age-verified', handleResumeRefresh);
      window.removeEventListener('redcover:app-resumed', handleResumeRefresh);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [firebaseUser, addToast]);

  const handleVerify = async () => {
    if (!firebaseUser || verifying) return;
    if (Capacitor.isNativePlatform()) {
      setError('');
      await openUrlInChrome('https://redcover.app/verify-age?returnTo=app');
      return;
    }
    setVerifying(true);
    setError('');
    try {
      const result = await reauthenticateWithPopup(firebaseUser, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const band = await verifyGoogleAccountAge(credential?.accessToken || '');
      await firebaseUser.getIdToken(true);
      setAgeBand(band);
      addToast(`Age verified (${BAND_LABEL[band]})! You won't be asked again.`, 'success');
    } catch (err) {
      const code = (err as { code?: string } | null)?.code || '';
      if (code === 'auth/popup-blocked' || code === 'auth/popup-closed-by-user') {
        try {
          await reauthenticateWithRedirect(firebaseUser, googleProvider);
          return;
        } catch (redirectErr) {
          setError(
            redirectErr instanceof Error
              ? redirectErr.message
              : 'Could not start age verification redirect.'
          );
          setVerifying(false);
          return;
        }
      }
      setError(
        err instanceof Error ? err.message : 'Age verification could not be completed.'
      );
      addToast('Could not verify age. Please allow Google birthday access and try again.', 'error');
    } finally {
      setVerifying(false);
    }
  };

  // Hide once already verified (or before checking token)
  if (!firebaseUser || !checked || ageBand) return null;

  return (
    <div className="rounded-xl sm:rounded-2xl border border-[#E43136]/30 bg-white dark:bg-[#16161A] overflow-hidden shadow-xs">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 sm:px-4 sm:py-3 text-left cursor-pointer hover:bg-[#FFF8F8] dark:hover:bg-[#1D1517] transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#E43136]/10 text-[#E43136]">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold text-[#202020] dark:text-[#F4F4F6] truncate">
              Verify your age once
            </p>
            <p className="text-[10px] sm:text-[11px] text-[#777780] dark:text-[#9E9EA9] truncate">
              Unlock 12+, 16+, and 18+ books &amp; comics permanently
            </p>
          </div>
        </div>
        <span className="shrink-0 text-[#777780] dark:text-[#9E9EA9]">
          {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </span>
      </button>

      {expanded && (
        <div className="border-t border-[#F1F1F4] dark:border-[#2C2C35] px-3.5 py-3 sm:px-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11px] sm:text-xs text-[#60606A] dark:text-[#A4A4AE] max-w-md">
            Redcover checks your Google birthday once and saves only your age band (12+, 16+, or 18+). You won&apos;t be asked again on any book.
          </p>
          <button
            type="button"
            disabled={verifying}
            onClick={() => void handleVerify()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#E43136] hover:bg-[#B9272D] px-4 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-60 cursor-pointer shrink-0"
          >
            {verifying ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Verifying…</span>
              </>
            ) : (
              <>
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Verify Age</span>
              </>
            )}
          </button>
          {error && (
            <p className="w-full text-[11px] text-red-500 break-words">{error}</p>
          )}
        </div>
      )}
    </div>
  );
};
