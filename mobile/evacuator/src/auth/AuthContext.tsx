import { createContext, useContext } from 'react';
import type { EvakUser } from '../api/client';

export type AuthContextValue = {
  user: EvakUser | null;
  loading: boolean;
  signIn: (token: string, user: EvakUser) => Promise<void>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
};

export const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  signIn: async () => {},
  signOut: async () => {},
  refreshUser: async () => {},
});

export const useAuth = () => useContext(AuthContext);
