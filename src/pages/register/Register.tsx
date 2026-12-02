import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../auth/useAuth";
import type { AuthError } from "../../auth/types";
import { getPostLoginPath } from "../../auth/post-login-redirect";
import { useGoogleIdentity } from "../../auth/useGoogleIdentity";
import loginHeroWebp from "../../login-hero.webp";
import loginHeroPng from "../../login-hero.png";
// Register dùng CHUNG stylesheet với Login để 2 trang hiển thị giống hệt.
import "../login/login.css";

/**
 * Sign-up page.
 *
 * ⚠️ Google-only — from now on every account is created through Google
 * Identity Services. The old email/password form (name / email / password /
 * confirm) was removed: the backend has no real email+password endpoint, so
 * the form was only a localStorage mock.
 *
 * Flow:
 *  - Click the official Google button → GIS returns an `idToken` →
 *    `useAuth().loginWithGoogle(idToken)`.
 *  - Brand-new account (`isNewUser`) → straight to /onboarding.
 *  - Existing account → normal post-login destination (admin → /admin).
 *  - Failure → inline alert, no technical details leaked.
 *
 * Visual: identical split-screen to /login (hero image left, form right).
 */
export function RegisterPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { loginWithGoogle } = useAuth();

  const [error, setError] = useState<string | null>(null);
  const [googleLoading, setGoogleLoading] = useState(false);

  const from = (location.state as { from?: string } | null)?.from;

  /**
   * Google Identity Services (GIS) — shared hook with the Login page.
   * `accounts.id` is used (Sign In With Google) because the backend needs the
   * idToken (JWT), while `initTokenClient` only returns an access_token.
   */
  const google = useGoogleIdentity({
    hostId: "register-google-signin-host",
    onCredential: async (idToken: string) => {
      setGoogleLoading(true);
      const res = await loginWithGoogle(idToken);
      setGoogleLoading(false);
      if (res.ok) {
        /*
         * A brand-new account has `onboardingCompleted === false` → send the
         * user straight to onboarding. Otherwise use the regular post-login
         * destination (admin → /admin).
         */
        const target =
          res.session.user.onboardingCompleted === false
            ? "/onboarding"
            : getPostLoginPath(from, res.session.user);
        navigate(target, { replace: true });
      } else {
        setError(mapError(res.error));
      }
    },
  });

  /** Google unavailable (403 / missing Client ID) → no button, clear guidance. */
  const googleBroken =
    google.status === "failed" || google.status === "unconfigured";

  return (
    <div className="login">
      {/* ================= Split card ================= */}
      <div className="login-split">
        {/* ---------- LEFT: visual panel ---------- */}
        <aside className="login-visual" aria-hidden="true">
          <picture>
            <source srcSet={loginHeroWebp} type="image/webp" />
            <img
              className="login-visual-image"
              src={loginHeroPng}
              alt=""
              loading="eager"
              decoding="async"
              fetchPriority="high"
            />
          </picture>

          {/* Dot-grid depth cue — hairline, fading out at the edges. */}
          <div className="login-visual-bg" />

          {/* Dark scrim on top → the logo in the image stays readable. */}
          <div className="login-visual-scrim" />
        </aside>

        {/* ---------- RIGHT: form panel ---------- */}
        <main className="login-form-panel">
          {/* Top bar — "Back to website" in the top-right corner */}
          <div className="login-panel-top">
            <Link to="/" className="login-visual-back">
              <span className="material-symbols-outlined">arrow_back</span>
              <span>Back to website</span>
            </Link>
          </div>

          {/* Header — eyebrow only (mirrors /login) */}
          <header className="login-header">
            <span className="login-eyebrow">SIGN-UP PORTAL</span>
          </header>

          {/* Google SSO — the only sign-up method */}
          <div className="login-sso">
            {/*
              ⚠️ The host `register-google-signin-host` MUST always exist in the
              DOM — the hook renders the official button into it. Hiding it
              entirely would surface a misleading "button not found" error
              instead of the real cause (403 / missing Client ID).

              The official Google button lives here and the user clicks it
              directly. Drawing a custom button and forwarding the click into
              the cross-origin iframe was unreliable (popup sometimes did not
              open at all).
            */}
            <div
              id="register-google-signin-host"
              className="login-google-gis-host"
              hidden={googleBroken}
            />
            {!googleBroken && (
              <div className="login-sso-hint">
                <span className="login-sso-dot" aria-hidden="true" />
                <span>
                  {googleLoading
                    ? "Signing you up..."
                    : "Instant Google Calendar sync"}
                </span>
              </div>
            )}

            {/* Warning when Google cannot be used → explicit guidance. */}
            {googleBroken && (
              <div className="login-banner login-banner--warning" role="status">
                <span className="material-symbols-outlined login-banner-icon">
                  info
                </span>
                <div className="login-banner-body">
                  <strong>Google Sign-Up is currently unavailable</strong>
                  <span className="login-banner-text">
                    {google.message ??
                      "Google Sign-Up is not configured on this environment."}
                  </span>
                  {/* Retry — lỗi mạng / cache hỏng là tạm thời. */}
                  {google.status === "failed" && (
                    <button
                      type="button"
                      className="login-banner-action"
                      onClick={google.reload}
                    >
                      <span
                        className="material-symbols-outlined"
                        aria-hidden="true"
                      >
                        refresh
                      </span>
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Shared error alert */}
          {error && (
            <div className="login-alert" role="alert">
              <span
                className="material-symbols-outlined login-alert-icon"
                aria-hidden="true"
              >
                error
              </span>
              <span>{error}</span>
            </div>
          )}

          {/* Divider */}
          <div className="login-divider">
            <div className="login-divider-line" />
            <span className="login-divider-text">OR</span>
            <div className="login-divider-line" />
          </div>

          {/* CTA — already have an account */}
          <Link to="/login" className="login-register">
            <span className="material-symbols-outlined" aria-hidden="true">
              login
            </span>
            <span className="login-register-text">Sign in to your account</span>
            <span
              className="material-symbols-outlined login-register-arrow"
              aria-hidden="true"
            >
              arrow_forward
            </span>
          </Link>
        </main>
      </div>
    </div>
  );
}

/* ---------- error mapping ---------- */

function mapError(code: AuthError): string {
  switch (code) {
    case "google_auth_failed":
      return "Google Sign-Up failed. Please try again.";
    case "session_expired":
      return "Your session has expired. Please sign in again.";
    case "email_exists":
      return "This email is already registered. Please sign in instead.";
    default:
      return "Sign-up failed. Please try again.";
  }
}
