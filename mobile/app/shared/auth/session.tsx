import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import {
  apiGet,
  apiSend,
  bootstrapAccessToken,
  onSessionExpired,
  setAccessToken,
  type SessionEndReason,
} from "../api/client";
import { queryClient } from "../api/queryClient";
import { describeError } from "../api/errors";
import { disconnect as disconnectChatSocket } from "../realtime/chatSocket";
import { getCacheStore } from "../offline";
import { deviceInfo, USER_AGENT } from "../app/appIdentity";
import { readJson, writeJson } from "../storage/kv";
import { LAST_LOGIN_KEY } from "../storage/keys";
import { clearTokens, readTokens, saveTokens } from "./tokenStore";

export type SessionStatus = "loading" | "signedOut" | "signedIn";
export type SessionNotice = "rights" | "expired" | null;

export interface SessionUser {
  id: number;
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  patronymic?: string | null;
  phone?: string | null;
  avatarUrl?: string | null;
  isServiceExecutor: boolean;
  mustChangePassword: boolean;
  isAdmin: boolean;
  isDirector: boolean;
  isSeller: boolean;
  isEmployee: boolean;
  organizationId?: string | null;
  organizationName?: string | null;
  organizationIsAutoservice: boolean;
  organizationIsSellerBusiness: boolean;
  cabinetSellerEnabled: boolean;
  cabinetAutoserviceEnabled: boolean;
}

interface SessionContextValue {
  status: SessionStatus;
  user: SessionUser | null;
  notice: SessionNotice;
  lastLogin: string;
  signIn: (login: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  changePassword: (
    currentPassword: string,
    newPassword: string,
  ) => Promise<void>;
  refreshProfile: () => Promise<void>;
  clearNotice: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

/** Колбэки перед выходом из аккаунта (снять push-подписку и т.п.), пока auth-токен ещё валиден. */
const beforeSignOutListeners = new Set<() => void | Promise<void>>();

export function onBeforeSignOut(listener: () => void | Promise<void>): () => void {
  beforeSignOutListeners.add(listener);
  return () => {
    beforeSignOutListeners.delete(listener);
  };
}

/** Стираем локальные данные прошлой сессии: React Query и офлайн-кэш SQLite.
 *  Без этого на общем устройстве следующий пользователь/организация в офлайне
 *  увидел бы кэшированные заказы, клиентов и финансы чужого аккаунта. */
function clearClientCaches(): void {
  queryClient.clear();
  void getCacheStore()
    .clear()
    .catch(() => {});
}

interface LoginResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  user?: {
    email?: string;
    first_name?: string | null;
    last_name?: string | null;
    patronymic?: string | null;
    phone?: string | null;
    avatar_url?: string | null;
    is_service_executor?: boolean;
    must_change_password?: boolean;
    is_admin?: boolean;
    is_director?: boolean;
    is_seller?: boolean;
    is_employee?: boolean;
    can_see_rossko_sales_report?: boolean;
    organization_id?: string | null;
    organization_name?: string | null;
    organization_is_autoservice?: boolean;
    organization_is_seller_business?: boolean;
    cabinet_seller_enabled?: boolean;
    cabinet_autoservice_enabled?: boolean;
  } | null;
}

interface ProfileResponse {
  id?: number;
  email?: string;
  first_name?: string | null;
  last_name?: string | null;
  patronymic?: string | null;
  phone?: string | null;
  avatar_url?: string | null;
  is_service_executor?: boolean;
  must_change_password?: boolean;
  is_admin?: boolean;
  is_director?: boolean;
  is_seller?: boolean;
  is_employee?: boolean;
  can_see_rossko_sales_report?: boolean;
  organization_id?: string | null;
  organization_name?: string | null;
  organization_is_autoservice?: boolean;
  organization_is_seller_business?: boolean;
  cabinet_seller_enabled?: boolean;
  cabinet_autoservice_enabled?: boolean;
}

function toSessionUser(
  profile: ProfileResponse | null | undefined,
): SessionUser | null {
  if (!profile?.email) return null;
  return {
    id: profile.id ?? 0,
    email: profile.email,
    firstName: profile.first_name ?? null,
    lastName: profile.last_name ?? null,
    patronymic: profile.patronymic ?? null,
    phone: profile.phone ?? null,
    avatarUrl: profile.avatar_url ?? null,
    isServiceExecutor: Boolean(profile.is_service_executor),
    mustChangePassword: Boolean(profile.must_change_password),
    isAdmin: Boolean(profile.is_admin),
    isDirector: Boolean(profile.is_director),
    isSeller: Boolean(profile.is_seller),
    isEmployee: Boolean(profile.is_employee),
    organizationId: profile.organization_id ?? null,
    organizationName: profile.organization_name ?? null,
    organizationIsAutoservice: Boolean(profile.organization_is_autoservice),
    organizationIsSellerBusiness: Boolean(
      profile.organization_is_seller_business,
    ),
    cabinetSellerEnabled: Boolean(profile.cabinet_seller_enabled),
    cabinetAutoserviceEnabled: Boolean(profile.cabinet_autoservice_enabled),
  };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [user, setUser] = useState<SessionUser | null>(null);
  const [notice, setNotice] = useState<SessionNotice>(null);
  const [lastLogin, setLastLogin] = useState("");

  const refreshProfile = useCallback(async () => {
    try {
      const profile = await apiGet<ProfileResponse>("/auth/profile");
      setUser(toSessionUser(profile));
    } catch {
      // Сеть/сервер недоступны — остаёмся в текущем состоянии.
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [tokens, savedLogin] = await Promise.all([
        readTokens(),
        readJson<string>(LAST_LOGIN_KEY, ""),
      ]);
      if (!alive) return;
      setLastLogin(savedLogin);
      await bootstrapAccessToken();
      if (!alive) return;
      if (tokens.access) {
        setStatus("signedIn");
        // Профиль догружаем отдельно: при офлайне вход всё равно сохраняется.
        void refreshProfile();
      } else {
        setStatus("signedOut");
      }
    })();
    const unsubscribe = onSessionExpired((reason: SessionEndReason) => {
      clearClientCaches();
      setUser(null);
      setNotice(reason === "session" ? "rights" : "expired");
      setStatus("signedOut");
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [refreshProfile]);

  const signIn = useCallback(async (login: string, password: string) => {
    const trimmed = login.trim();
    const data = await apiSend<LoginResponse>("POST", "/auth/login", {
      form: {
        username: trimmed,
        password,
        user_agent: USER_AGENT,
        device_info: deviceInfo(),
      },
      auth: false,
      retryOnUnauthorized: false,
    });
    await saveTokens({
      access: data.access_token,
      refresh: data.refresh_token,
    });
    setAccessToken(data.access_token);
    clearClientCaches();
    setUser(toSessionUser(data.user));
    setNotice(null);
    setStatus("signedIn");
    void writeJson(LAST_LOGIN_KEY, trimmed);
    setLastLogin(trimmed);
  }, []);

  const signOut = useCallback(async () => {
    await Promise.allSettled(
      [...beforeSignOutListeners].map((listener) => listener()),
    );
    try {
      await apiSend("POST", "/auth/logout", {
        auth: true,
        retryOnUnauthorized: false,
      });
    } catch {
      // Выход локальный в любом случае: токены стираем и на ошибке сети.
    }
    await clearTokens();
    setAccessToken(null);
    disconnectChatSocket();
    clearClientCaches();
    setUser(null);
    setNotice(null);
    setStatus("signedOut");
  }, []);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      await apiSend("POST", "/auth/change-password", {
        body: { current_password: currentPassword, new_password: newPassword },
      });
      setUser((prev) => (prev ? { ...prev, mustChangePassword: false } : prev));
    },
    [],
  );

  const clearNotice = useCallback(() => setNotice(null), []);

  const value = useMemo(
    () => ({
      status,
      user,
      notice,
      lastLogin,
      signIn,
      signOut,
      changePassword,
      refreshProfile,
      clearNotice,
    }),
    [
      status,
      user,
      notice,
      lastLogin,
      signIn,
      signOut,
      changePassword,
      refreshProfile,
      clearNotice,
    ],
  );
  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession вне SessionProvider");
  return ctx;
}

export { describeError };
