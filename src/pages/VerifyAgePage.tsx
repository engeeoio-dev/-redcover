import React, { useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { ShieldCheck, Loader2, ExternalLink, CheckCircle2, ArrowLeft } from 'lucide-react';
import {
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
} from 'firebase/auth';
import { auth, googleProvider } from '../services/firebase/firebaseConfig';
import {
  verifyGoogleAccountAge,
  VerifiedAgeBand,
} from '../services/firebase/ageVerificationService';

const BAND_LABEL: Record<VerifiedAgeBand, string> = {
  under12: 'Under 12',
  '12plus': '12+',
  '16plus': '16+',
  '18plus': '18+',
};

export const VerifyAgePage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const returnToApp = searchParams.get('returnTo') === 'app';

  const [verifying, setVerifying] = useState(false);
  const [verifiedBand, setVerifiedBand] = useState<VerifiedAgeBand | ''>('');
  const [error, setError] = useState('');

  const buildAppRedirectUrl = (band: VerifiedAgeBand) =>
    `redcover://age-verified?status=success&band=${encodeURIComponent(band)}`;

  const redirectToApp = (band: VerifiedAgeBand) => {
    const appUrl = buildAppRedirectUrl(band);
    window.location.replace(appUrl);
  };

  useEffect(() => {
    let active = true;
    getRedirectResult(auth)
      .then(async (res) => {
        if (!res || !active) return;
        const credential = GoogleAuthProvider.credentialFromResult(res);
        if (!credential?.accessToken) return;
        setVerifying(true);
        try {
          const band = await verifyGoogleAccountAge(credential.accessToken);
          await res.user.getIdToken(true);
          if (!active) return;
          setVerifiedBand(band);
          if (returnToApp) {
            redirectToApp(band);
          }
        } catch (err) {
          if (active) {
            setError(err instanceof Error ? err.message : 'Age verification failed.');
          }
        } finally {
          if (active) setVerifying(false);
        }
      })
      .catch((err) => {
        if (active && err instanceof Error) {
          setError(err.message);
        }
      });
    return () => {
      active = false;
    };
  }, [returnToApp]);

  const handleStartVerification = async () => {
    if (verifying) return;
    setVerifying(true);
    setError('');
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const band = await verifyGoogleAccountAge(credential?.accessToken || '');
      await result.user.getIdToken(true);
      setVerifiedBand(band);
      if (returnToApp) {
        redirectToApp(band);
      }
    } catch (err) {
      const code = (err as { code?: string } | null)?.code || '';
      if (code === 'auth/popup-blocked' || code === 'auth/popup-closed-by-user') {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          setError(
            redirectErr instanceof Error
              ? redirectErr.message
              : 'Could not open Google verification.'
          );
          setVerifying(false);
          return;
        }
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Age verification could not be completed. Please allow Google birthday access.'
      );
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-[#E8E8EC] dark:border-[#292930] bg-white dark:bg-[#141418] p-6 sm:p-8 shadow-sm text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E43136]/10 text-[#E43136]">
          {verifiedBand ? <CheckCircle2 className="h-6 w-6 text-emerald-500" /> : <ShieldCheck className="h-6 w-6" />}
        </div>

        {verifiedBand ? (
          <>
            <h1 className="mt-4 text-xl font-bold text-[#202020] dark:text-[#F4F4F6]">
              Age Verified ({BAND_LABEL[verifiedBand]})
            </h1>
            <p className="mt-2 text-xs sm:text-sm text-[#60606A] dark:text-[#A4A4AE]">
              {returnToApp
                ? 'Verification complete! Redirecting you back to the Redcover app…'
                : 'Your account age band has been saved permanently.'}
            </p>
            {returnToApp ? (
              <a
                href={buildAppRedirectUrl(verifiedBand)}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#E43136] hover:bg-[#B9272D] px-5 py-3 text-sm font-semibold text-white transition-colors"
              >
                <ExternalLink className="h-4 w-4" />
                <span>Return to Redcover App</span>
              </a>
            ) : (
              <button
                type="button"
                onClick={() => navigate('/', { replace: true })}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#E43136] hover:bg-[#B9272D] px-5 py-3 text-sm font-semibold text-white transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Continue to Redcover</span>
              </button>
            )}
          </>
        ) : (
          <>
            <h1 className="mt-4 text-xl font-bold text-[#202020] dark:text-[#F4F4F6]">
              Verify your age once
            </h1>
            <p className="mt-2 text-xs sm:text-sm text-[#60606A] dark:text-[#A4A4AE]">
              Sign in with the same Google account you use in Redcover and allow birthday access so we can unlock 12+, 16+, and 18+ books.
            </p>
            <button
              type="button"
              disabled={verifying}
              onClick={() => void handleStartVerification()}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#E43136] hover:bg-[#B9272D] px-5 py-3 text-sm font-semibold text-white transition-colors disabled:opacity-60 cursor-pointer"
            >
              {verifying ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Verifying with Google…</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4" />
                  <span>Continue with Google</span>
                </>
              )}
            </button>
            {error && (
              <p className="mt-3 text-xs text-red-500 break-words">{error}</p>
            )}
          </>
        )}
      </div>
    </div>
  );
};
