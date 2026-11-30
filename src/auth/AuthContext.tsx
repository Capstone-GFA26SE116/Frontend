import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { AuthContext, type AuthContextValue } from "./useAuth";
import type { AuthError, User } from "./types";
import {
  clearSession,
  createUser,
  findUserByEmail,
  normalizeEmail,
  readSession,
  saveSession,
  verifyCredentials,
} from "./storage";
import {
  loginWithGoogle as loginWithGoogleApi,
  logoutApi,
  getMe,
  clearTokens,
  getAccessToken,
  type AuthResponseDto,
} from "../lib/api-client";



const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateEmail(email: string): boolean {
  return EMAIL_RE.test(email.trim());
}

function validatePassword(password: string): boolean {
  // Demo: tối thiểu 8 ký tự. Backend thật sẽ có rule mạnh hơn.
  return password.length >= 8;
}

function generateToken(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `demo_${crypto.randomUUID()}`;
  }
  return `demo_${Math.random().toString(36).slice(2)}_${Date.now()}`;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  // isReady = true sau khi đã đọc xong localStorage (tránh flash redirect).
  const [isReady, setIsReady] = useState(false);
  /**
   * `true` khi đăng nhập Google vừa tạo/nhận tài khoản → cần onboarding.
   * Chỉ set 1 lần rồi xoá sau khi dùng (xem `consumeNewUser`).
   */
  const [isNewUser, setIsNewUser] = useState(false);
  /** `GET /api/me` → `onboardingCompleted`. `undefined` = chưa biết. */
  const [onboardingCompleted, setOnboardingCompleted] = useState<
    boolean | undefined
  >(undefined);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      controller.abort();
      if (active) setIsReady(true);
    }, 10_000);

    void (async () => {
      try {
        const session = readSession();
        if (getAccessToken()) {
          const res = await getMe(controller.signal);
          if (!active || controller.signal.aborted) return;
          if (res.ok && res.data?.id) {
            setUser({
              id: res.data.id,
              email: res.data.email ?? "",
              name: res.data.fullName ?? "Người dùng",
              createdAt: new Date().toISOString(),
              avatarUrl: res.data.avatarUrl ?? undefined,
              role: res.data.role ?? null,
              onboardingCompleted: res.data.onboardingCompleted,
            });
            setToken(getAccessToken());
            setOnboardingCompleted(res.data.onboardingCompleted);
          }
        } else {
          await Promise.resolve();
          if (!active || controller.signal.aborted) return;
          if (session) {
            const localUser = findUserByEmail(session.email);
            if (localUser) {
              setUser(localUser);
              setToken(session.token);
            } else {
              clearSession();
            }
          }
        }
      } catch (error) {
        console.warn("Session restore failed", error);
      } finally {
        window.clearTimeout(timeout);
        if (active) setIsReady(true);
      }
    })();
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, []);

  const markOnboardingCompleted = useCallback(() => {
    setOnboardingCompleted(true);
    setUser((prev) => (prev ? { ...prev, onboardingCompleted: true } : prev));
  }, []);

  /** Refetch `/api/me` → cập nhật user + cờ onboarding. */
  const refreshProfile = useCallback(async () => {
    const res = await getMe();
    if (!res.ok) return;
    const u: User = {
      id: res.data.id,
      email: res.data.email ?? "",
      name: res.data.fullName ?? "Người dùng",
      createdAt: new Date().toISOString(),
      avatarUrl: res.data.avatarUrl ?? undefined,
      role: res.data.role ?? null,
      onboardingCompleted: res.data.onboardingCompleted,
    };
    setUser(u);
    setOnboardingCompleted(res.data.onboardingCompleted);
  }, []);

  const loginWithGoogle = useCallback(async (idToken: string) => {
    const res = await loginWithGoogleApi(idToken);
    if (!res.ok) {
      return { ok: false as const, error: "google_auth_failed" as AuthError };
    }
    const dto: AuthResponseDto = res.data;

    /*
     * `AuthResponseDto` KHÔNG có field `onboardingCompleted` (xem Swagger) →
     * không suy ra được user cũ đã onboarding hay chưa.
     *
     * ⚠️ Vì sao quan trọng: `ProtectedRoute` gate dựa trên cờ này. Nếu để
     * `undefined` (chưa biết) thì fallback localStorage quyết định → màn
     * onboarding cũ đã bị thay bằng contract BE nên localStorage luôn rỗng →
     * user cũ bị đẩy về `/onboarding` vô hạn.
     *
     * → Gọi `GET /api/me` để lấy `onboardingCompleted` thật.
     *   - `isNewUser === true`  → chắc chắn chưa onboarding → `false`.
     *   - ngược lại            → hỏi BE (fallback `true` = cho qua gate).
     */
    let onboardingDone: boolean;
    if (dto.isNewUser) {
      onboardingDone = false;
    } else {
      const me = await getMe();
      onboardingDone = me.ok ? me.data.onboardingCompleted : true;
    }

    const u: User = {
      id: dto.userId,
      email: dto.email ?? "",
      name: dto.fullName ?? "Người dùng",
      createdAt: new Date().toISOString(),
      avatarUrl: dto.avatarUrl ?? undefined,
      role: dto.role ?? null,
      onboardingCompleted: onboardingDone,
    };
    const accessToken = getAccessToken();
    if (!accessToken) {
      return { ok: false as const, error: "google_auth_failed" as AuthError };
    }
    saveSession({ token: accessToken, email: u.email });
    setUser(u);
    setToken(accessToken);
    setOnboardingCompleted(onboardingDone);
    if (dto.isNewUser) {
      setIsNewUser(true);
    }
    return { ok: true as const, session: { user: u, token: accessToken } };
  }, []);

  const login = useCallback<AuthContextValue["login"]>(async (email, password) => {
    if (!validateEmail(email)) return { ok: false, error: "invalid_email" };
    if (!validatePassword(password)) return { ok: false, error: "weak_password" };
    const result = verifyCredentials(email, password);
    if (!result.ok || !result.user) {
      return { ok: false, error: result.reason ?? "unknown" };
    }
    const t = generateToken();
    saveSession({ token: t, email: result.user.email });
    setUser(result.user);
    setToken(t);
    return { ok: true as const, session: { user: result.user, token: t } };
  }, []);

  const register = useCallback<AuthContextValue["register"]>(
    async (name, email, password) => {
      if (!name.trim()) return { ok: false, error: "unknown" };
      if (!validateEmail(email)) return { ok: false, error: "invalid_email" };
      if (!validatePassword(password)) return { ok: false, error: "weak_password" };
      const normalized = normalizeEmail(email);
      if (findUserByEmail(normalized)) {
        return { ok: false, error: "email_exists" };
      }
      try {
        const u = createUser({ name, email, password });
        const t = generateToken();
        saveSession({ token: t, email: u.email });
        setUser(u);
        setToken(t);
        return { ok: true as const, session: { user: u, token: t } };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "unknown";
        return { ok: false, error: msg as AuthError };
      }
    },
    [],
  );

  const logout = useCallback(() => {
    // Gọi BE logout (fire-and-forget), rồi xoá local state
    logoutApi().catch(() => {
      // ignore
    });
    clearSession();
    clearTokens();
    setUser(null);
    setToken(null);
    setIsNewUser(false);
    setOnboardingCompleted(undefined);
  }, []);

  /**
   * Tạo tài khoản mới nhưng KHÔNG set user/token/session.
   * Vì vậy ProtectedRoute sẽ thấy user vẫn null => không redirect đi đâu.
   * Hữu ích cho flow: tạo xong -> navigate /login để user đăng nhập thủ công.
   */
  const createAccount = useCallback<AuthContextValue["createAccount"]>(
    async (name, email, password) => {
      if (!name.trim()) return { ok: false, error: "unknown" };
      if (!validateEmail(email)) return { ok: false, error: "invalid_email" };
      if (!validatePassword(password)) {
        return { ok: false, error: "weak_password" };
      }
      const normalized = normalizeEmail(email);
      if (findUserByEmail(normalized)) {
        return { ok: false, error: "email_exists" };
      }
      try {
        const u = createUser({ name, email, password });
        return { ok: true as const, user: u };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "unknown";
        return { ok: false, error: msg as AuthError };
      }
    },
    [],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      isAuthenticated: user !== null,
      isReady,
      isNewUser,
      onboardingCompleted,
      markOnboardingCompleted,
      refreshProfile,
      login,
      register,
      createAccount,
      loginWithGoogle,
      logout,
    }),
    [
      user,
      token,
      isReady,
      isNewUser,
      onboardingCompleted,
      markOnboardingCompleted,
      refreshProfile,
      login,
      register,
      createAccount,
      loginWithGoogle,
      logout,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
