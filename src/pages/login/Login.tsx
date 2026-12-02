import { useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../../auth/useAuth";
import type { AuthError } from "../../auth/types";
import { getPostLoginPath } from "../../auth/post-login-redirect";
import { useGoogleIdentity } from "../../auth/useGoogleIdentity";
import loginHeroWebp from "../../login-hero.webp";
import loginHeroPng from "../../login-hero.png";
import "./login.css";

/**
 * Trang đăng nhập.
 *
 * ⚠️ Chỉ hỗ trợ **Google Sign-In** — backend (`POST /api/Auth/google`) chỉ
 * nhận `idToken` từ Google Identity Services. Không có endpoint
 * email/password thật, nên form email + mật khẩu cũ chỉ là mock localStorage
 * (`verifyCredentials`) → đã bỏ hoàn toàn khỏi UI.
 *
 * Flow:
 *  - Bấm nút Google **chính thủc** (renderButton của GIS) → Google tự mở
 *    popup OAuth → trả `idToken` → `useAuth().loginWithGoogle(idToken)`.
 *  - Ok → điều hướng tới trang đích (`from` > Landing > Dashboard).
 *  - Lỗi → hiện alert rõ ràng, không leak lý do kỹ thuật.
 *
 * ⚠️ Không tự vẽ nút Google "giả" rồi forward click vào nút thật: forward
 *    vào iframe cross-origin không mở được popup → login "lúc được lúc không".
 *
 * Sau khi đăng ký thành công, Register redirect về /login với query
 * `?registered=1` để hiện banner "Đăng ký thành công".
 *
 * Visual: split-screen 2 cột trong 1 khung card (mẫu tham khảo):
 *   trái = visual panel (logo, quote, dots) · phải = form panel.
 *   Toàn bộ bám DESIGN.md: hairline chrome, single green accent, không shadow.
 */
export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { loginWithGoogle, isNewUser } = useAuth();

  const registeredFlag = searchParams.get("registered") === "1";
  const [error, setError] = useState<string | null>(null);
  const [googleLoading, setGoogleLoading] = useState(false);
  // Banner chỉ hiện 1 lần rồi user dismiss / navigate đi thì xoá khỏi URL
  // để tránh F5 lại vẫn thấy.
  //
  // Banner derive trực tiếp từ URL (`?registered=1`) + cờ `dismissed` nội bộ
  // → không cần effect đồng bộ (tránh cascading render).
  const [dismissedBanner, setDismissedBanner] = useState(false);
  const showSuccessBanner = registeredFlag && !dismissedBanner;

  const from = (location.state as { from?: string } | null)?.from;

  /*
   * Google Identity Services (GIS) — dùng `accounts.id` (Sign In With Google)
   * vì BE cần idToken (JWT), còn `initTokenClient` chỉ trả access_token.
   *
   * Hook tự lo: nạp script, render nút, và **bắt lỗi 403 từ Google** (origin
   * chưa whitelist / Client ID sai) → trả về `status` + `message` để hiện
   * hướng dẫn thay vì im lặng.
   */
  const google = useGoogleIdentity({
    onCredential: async (idToken: string) => {
      setGoogleLoading(true);
      const res = await loginWithGoogle(idToken);
      setGoogleLoading(false);
      if (res.ok) {
        /*
         * `isNewUser = true` → tài khoản vừa được tạo (hoặc vừa được nhận
         * từ Admin) → chưa có onboarding → đưa thẳng vào màn onboarding.
         * Admin vẫn vào /admin (đã xử lý trong `getPostLoginPath`).
         *
         * Spec: `FE_CHANGES.md` mục 1.1 + 1.3.
         */
        const target = isNewUser
          ? "/onboarding"
          : getPostLoginPath(from, res.session.user);
        navigate(target, { replace: true });
      } else {
        setError(mapError(res.error));
      }
    },
  });

  /** Google lỗi → không có đường đăng nhập thay thế → hiện hướng dẫn. */
  const googleBroken =
    google.status === "failed" || google.status === "unconfigured";

  function dismissSuccessBanner() {
    setDismissedBanner(true);
    // Xoá query khỏi URL nhưng giữ nguyên trang.
    const next = new URLSearchParams(searchParams);
    next.delete("registered");
    setSearchParams(next, { replace: true });
  }

  return (
    <div className="login">
      {/* ================= Split card ================= */}
      <div className="login-split">
        {/* ---------- LEFT: visual panel ---------- */}
        <aside className="login-visual" aria-hidden="true">
          {/* Ảnh minh hoạ sản phẩm — chiếm phần "trống" của panel.
              • WebP làm src chính (54KB), PNG fallback (1.2MB) cho browser cũ.
              • `object-position: left` để khi panel hẹp (thiếu chỗ) ảnh lấy
                từ phía BÊN TRÁI, không lấy ở giữa. */}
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

          {/* Dot-grid depth cue — hairline mờ, mask fade ra rìa. */}
          <div className="login-visual-bg" />

          {/* Scram tối trên/dưới → logo ảnh nổi bật hơn. */}
          <div className="login-visual-scrim" />
        </aside>

        {/* ---------- RIGHT: form panel ---------- */}
        <main className="login-form-panel">
          {/* Thanh trên — nút "Back to website" ở góc phải */}
          <div className="login-panel-top">
            <Link to="/" className="login-visual-back">
              <span className="material-symbols-outlined">arrow_back</span>
              <span>Back to website</span>
            </Link>
          </div>

          {/* Header — chỉ eyebrow (đã bỏ tiêu đề "Đăng nhập") */}
          <header className="login-header">
            <span className="login-eyebrow">SIGN-IN PORTAL</span>
          </header>

          {/* Success banner: hiện sau khi đăng ký thành công */}
          {showSuccessBanner && (
            <div className="login-banner login-banner--success" role="status">
              <span className="material-symbols-outlined login-banner-icon">
                check_circle
              </span>
              <div className="login-banner-body">
                <strong className="login-banner-title">Signed up successfully!</strong>
                <span className="login-banner-text">
                  Your account is ready. Please sign in to continue.
                </span>
              </div>
              <button
                type="button"
                onClick={dismissSuccessBanner}
                className="login-banner-close"
                aria-label="Close notification"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
          )}

          {/* Google SSO */}
          <div className="login-sso">
            {/*
              ⚠️ Host `google-signin-host` PHẢI luôn tồn tại trong DOM — hook
              renderButton vào đó. Nếu ẩn luôn host, hook sẽ báo nhầm "không tìm
              thấy nút" thay vì lỗi thật (403 / thiếu Client ID).

              Nút Google **chính thủc** nằm trong host này và user bấm trực
              tiếp vào nó. Trước đây app ẩn host + tự vẽ nút riêng rồi forward
              click — cách đó không ổn định (forward vào iframe cross-origin
              không mở được popup → "lúc được lúc không").

              `hidden` chỉ dùng khi Google **lỗi** (để không để lộ khoảng
              trống); lúc đang load thì host vẫn hiện (nút sẽ tự xuất hiện).
            */}
            <div
              id="google-signin-host"
              className="login-google-gis-host"
              hidden={googleBroken}
            />
            {!googleBroken && (
              <div className="login-sso-hint">
                <span className="login-sso-dot" aria-hidden="true" />
                <span>
                  {googleLoading
                    ? "Signing you in..."
                    : "Instant Google Calendar sync"}
                </span>
              </div>
            )}

            {/* Cảnh báo khi Google không dùng được → hướng dẫn cụ thể. */}
            {googleBroken && (
              <div className="login-banner login-banner--warning" role="status">
                <span className="material-symbols-outlined login-banner-icon">
                  info
                </span>
                <div className="login-banner-body">
                  <strong>Google Sign-In is currently unavailable</strong>
                  <span className="login-banner-text">
                    {google.message ??
                      "Google Sign-In is not configured on this environment."}
                  </span>
                  {/*
                    Nút "Retry" — lỗi mạng / cache hỏng (`ERR_CACHE_READ_FAILURE`)
                    là tạm thời → nạp lại script GIS không cần F5.
                  */}
                  {google.status === "failed" && (
                    <button
                      type="button"
                      className="login-banner-action"
                      onClick={google.reload}
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        refresh
                      </span>
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Alert lỗi chung */}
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
            <span className="login-divider-text">HOẶC</span>
            <div className="login-divider-line" />
          </div>

          {/* CTA đăng ký */}
          <Link to="/register" className="login-register">
            <span className="material-symbols-outlined" aria-hidden="true">
              person_add
            </span>
            <span className="login-register-text">Create a new account</span>
            <span
              className="material-symbols-outlined login-register-arrow"
              aria-hidden="true"
            >
              arrow_forward
            </span>
          </Link>

          {/* Link đăng nhập (desktop) — đã có sẵn ở topbar của AuthLayout */}
          <p className="login-switch">
            <Link to="/login" className="login-link login-link--strong">
              Sign in with a different account
            </Link>
          </p>
        </main>
      </div>
    </div>
  );
}

/* ---------- error mapping ---------- */

function mapError(code: AuthError): string {
  switch (code) {
    case "google_auth_failed":
      return "Google Sign-In failed. Please try again.";
    case "session_expired":
      return "Your session has expired. Please sign in again.";
    default:
      return "Sign-in failed. Please try again.";
  }
}
