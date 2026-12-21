import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import * as SecureStore from 'expo-secure-store';

const TOKEN_KEY = 'evak_token';
const TOKEN_FILE = `${FileSystem.documentDirectory ?? ''}${TOKEN_KEY}.txt`;

const resolveBaseUrl = (): string => {
  const fromConfig = (Constants.expoConfig?.extra as { apiBaseUrl?: string } | undefined)?.apiBaseUrl;
  return (fromConfig || 'https://svoygarage.ru/server/api').replace(/\/+$/, '');
};

export const apiBaseUrl = (): string => resolveBaseUrl();

// SecureStore капризен там, где нет аппаратного keystore (эмуляторы, часть
// прошивок): запись может молча теряться, чтение — бросать исключение. Поэтому
// токен дополнительно дублируем в приватный файл приложения и в память, иначе
// приложение ходит без Authorization и показывает пустые экраны.
let memoryToken = '';
let fileTokenLoaded = false;

const fileGetToken = async (): Promise<string> => {
  if (fileTokenLoaded) return memoryToken;
  try {
    const info = await FileSystem.getInfoAsync(TOKEN_FILE);
    if (!info.exists) return '';
    memoryToken = (await FileSystem.readAsStringAsync(TOKEN_FILE)).trim();
    fileTokenLoaded = true;
    return memoryToken;
  } catch {
    return '';
  }
};

const fileSetToken = async (token: string): Promise<void> => {
  memoryToken = token;
  fileTokenLoaded = true;
  try {
    if (token) {
      await FileSystem.writeAsStringAsync(TOKEN_FILE, token);
    } else {
      await FileSystem.deleteAsync(TOKEN_FILE, { idempotent: true });
    }
  } catch {
    // ignore
  }
};

export const getToken = async (): Promise<string> => {
  if (memoryToken) return memoryToken;
  try {
    const token = await SecureStore.getItemAsync(TOKEN_KEY);
    if (token) {
      memoryToken = token;
      return token;
    }
  } catch {
    // SecureStore недоступен — читаем файловый фолбэк
  }
  return fileGetToken();
};

export const setToken = async (token: string): Promise<void> => {
  await fileSetToken(token);
  try {
    if (token) {
      await SecureStore.setItemAsync(TOKEN_KEY, token);
    } else {
      await SecureStore.deleteItemAsync(TOKEN_KEY);
    }
  } catch {
    // SecureStore недоступен — файлового фолбэка достаточно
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
