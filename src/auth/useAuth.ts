import { createContext, useContext } from "react";
import type { AuthError, AuthSession, User } from "./types";

export interface AuthContextValue {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isReady: boolean;
  /**
   * User **vừa được tạo** (hoặc vừa được nhận từ Admin) → cần onboarding.
   *
   * Lấy từ `isNewUser` của `POST /api/auth/google`. Đăng nhập thường và
   * `POST /api/auth/refresh` luôn trả `false`.
   *
   * Spec: `FE_CHANGES.md` mục 1.1.
   */
  isNewUser: boolean;
  /**
   * User đã hoàn tất onboarding chưa (`GET /api/me` → `onboardingCompleted`).
   *
   * `undefined` = chưa biết (đang tải). `false` = phải làm onboarding.
   */
  onboardingCompleted: boolean | undefined;
  /**
   * Đánh dấu onboarding đã hoàn tất — gọi sau khi `POST /api/me/onboarding`
   * thành công để cỡng cổng gate ngay (không phải chờ refetch `/api/me`).
   */
  markOnboardingCompleted: () => void;
  /**
   * Refetch `GET /api/me` để đồng bộ lại profile (tên, role, gói, onboarding).
   *
   * Dùng sau khi BE trả dữ liệu mới ở endpoint khác (VD: onboarding, đổi
   * gói, admin sửa user) → tránh phải F5 để thấy.
   */
  refreshProfile: () => Promise<void>;
  login: (
    email: string,
    password: string,
  ) => Promise<{ ok: true; session: AuthSession } | { ok: false; error: AuthError }>;
  register: (
    name: string,
    email: string,
    password: string,
  ) => Promise<{ ok: true; session: AuthSession } | { ok: false; error: AuthError }>;
  /**
   * Tạo tài khoản mới KHÔNG auto-login.
   * Dùng cho flow "đăng ký xong phải đăng nhập lại" — tránh bị ProtectedRoute
   * đẩy sang /onboarding giữa chừng vì user vừa tạo lại authenticated.
   * Trả về user (đã normalize email) để Register có thể prefill vào form Login.
   *
   * @deprecated Không còn dùng — /register giờ đăng ký bằng Google (GIS) nên
   * không còn form email/mật khẩu. Giữ lại để không vỡ API cũ.
   */
  createAccount: (
    name: string,
    email: string,
    password: string,
  ) => Promise<{ ok: true; user: User } | { ok: false; error: AuthError }>;
  loginWithGoogle: (idToken: string) => Promise<
    { ok: true; session: AuthSession } | { ok: false; error: AuthError }
  >;
  logout: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an <AuthProvider>");
  }
  return ctx;
}
