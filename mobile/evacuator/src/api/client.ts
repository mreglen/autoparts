import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';

const TOKEN_KEY = 'evak_token';

const resolveBaseUrl = (): string => {
  const fromConfig = (Constants.expoConfig?.extra as { apiBaseUrl?: string } | undefined)?.apiBaseUrl;
  return (fromConfig || 'https://svoygarage.ru/server/api').replace(/\/+$/, '');
};

export const apiBaseUrl = (): string => resolveBaseUrl();

export const getToken = async (): Promise<string> => {
  try {
    return (await SecureStore.getItemAsync(TOKEN_KEY)) || '';
  } catch {
    return '';
  }
};

export const setToken = async (token: string): Promise<void> => {
  try {
    if (token) {
      await SecureStore.setItemAsync(TOKEN_KEY, token);
    } else {
      await SecureStore.deleteItemAsync(TOKEN_KEY);
    }
  } catch {
    // ignore
  }
};

export type ApiError = Error & { status?: number };

export async function api<T = unknown>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {},
): Promise<T> {
  const { method = 'GET', body, auth = true } = options;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth) {
    const token = await getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  const resp = await fetch(`${resolveBaseUrl()}/evak${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data: unknown = null;
  try {
    data = await resp.json();
  } catch {
    data = null;
  }
  if (!resp.ok) {
    const detail = (data as { detail?: string } | null)?.detail;
    const error: ApiError = new Error(typeof detail === 'string' ? detail : `Ошибка ${resp.status}`);
    error.status = resp.status;
    if (resp.status === 401 && auth) {
      await setToken('');
    }
    throw error;
  }
  return data as T;
}

export type EvakUser = {
  id: number;
  company_id: number;
  company_name?: string | null;
  username: string;
  first_name?: string | null;
  last_name?: string | null;
  phone?: string | null;
  role: 'admin' | 'driver';
  is_active: boolean;
};

export type LoginResponse = {
  access_token: string;
  user: EvakUser;
};
