import type { Argon2Params } from "@blackcloud/shared";
import type { LoginMetaDetaResponse } from "@/types/encryption.types";

export interface User {
  _id: string;
  name: string;
  email: string;
  isVerified: boolean;
}

interface ResendEmailResponse {
  success: boolean;
  retryAfter?: number;
}

export interface AuthStateActions {
  setMessage: (message: string | null) => void;
  setError: (error: string | null) => void;
  signup: (
    name: string,
    email: string,
    authToken: Uint8Array,
    protectedDEK: string,
    argon2Salt: Uint8Array,
    argon2Params: Argon2Params,
  ) => Promise<boolean>;
  // Resolves to the protected DEK, or undefined if sign-in failed.
  login: (email: string, authToken: Uint8Array) => Promise<string | undefined>;
  getLoginMetadata: (
    email: string,
  ) => Promise<LoginMetaDetaResponse | undefined>;
  getProtectedDEK: () => Promise<string | undefined>;
  verifyEmail: (verificationCode: string) => Promise<boolean>;
  resendVerificationEmail: (email: string) => Promise<ResendEmailResponse>;
  checkAuth: () => Promise<void>;
  logout: () => Promise<void>;
  forgotPassword: (email: string) => Promise<ResendEmailResponse>;
  resetPassword: (
    token: string,
    newAuthToken: string,
    newProtectedDEK: string,
    newArgon2Salt: string,
    Argon2Params: Argon2Params,
  ) => Promise<boolean>;
  changePassword: (
    currentAuthToken: string,
    newAuthToken: string,
    newProtectedDEK: string,
    newArgon2Salt: string,
    argon2Params: Argon2Params,
  ) => Promise<{ success: boolean; error?: string }>;
  updateUser: (updates: Partial<{ name: string }>) => Promise<boolean>;
  deleteAccount: (authToken: Uint8Array) => Promise<boolean>;
  wipeVault: (
    authToken: Uint8Array,
  ) => Promise<{ success: boolean; error?: string }>;
}

export interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  // Delete message later if unused. Leaving it here for now just in case
  message: string | null;
  error: string | null;
  isLoading: boolean;
  isCheckingAuth: boolean;
  actions: AuthStateActions;
}

export type AuthStoreState = Omit<AuthState, "actions">;
