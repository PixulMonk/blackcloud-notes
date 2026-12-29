import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";
import axios from "axios";
import { toast } from "sonner";
import { axiosInstance } from "@/lib/axios";

import type {
  AuthState,
  AuthStateActions,
  AuthStoreState,
} from "@/types/auth.types";
import type { LoginMetaDetaResponse } from "@/types/encryption.types";
import { toBase64 } from "@/lib/crypto/crypto-utils";
import { getVaultActions } from "@/store/useVaultStore";
import { getDataActions } from "@/store/useDataStore";

// Leaving must also lock the vault: drop the keys and everything decrypted
// with them, so nothing readable stays in memory.
const forgetDecryptedData = () => {
  getVaultActions().clearKeys();
  getDataActions().resetData();
};

const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isAuthenticated: false,
  message: null,
  error: null,
  isLoading: false,
  isCheckingAuth: true,
  actions: {
    setMessage: (message) => set({ message }),
    setError: (error) => set({ error }),
    signup: async (
      name,
      email,
      authToken,
      protectedDEK,
      argon2Salt,
      argon2Params,
    ) => {
      set({ isLoading: true, error: null });
      try {
        const payload = {
          name,
          email,
          authToken: toBase64(authToken),
          protectedDEK, // already in Base64
          argon2Salt: toBase64(argon2Salt),
          argon2Params,
        };

        const response = await axiosInstance.post(`auth/signup`, payload);

        set({
          user: response.data.user,
          isAuthenticated: true,
          isLoading: false,
        });
        return true;
      } catch (error: unknown) {
        if (axios.isAxiosError(error)) {
          set({
            error: error.response?.data?.message || "Error signing up",
            isLoading: false,
          });
        } else {
          set({ error: "An unexpected error occurred", isLoading: false });
        }
        return false;
      }
    },
    login: async (email, authToken) => {
      set({ isLoading: true, error: null });
      try {
        const payload = {
          email,
          authToken: toBase64(authToken),
        };
        const response = await axiosInstance.post(`auth/login`, payload);
        set({
          user: response.data.user,
          isAuthenticated: true,
          isLoading: false,
        });
        return response.data.protectedDEK as string;
      } catch (error) {
        if (axios.isAxiosError(error)) {
          set({
            error: error.response?.data?.message || "Error signing in",
            isLoading: false,
          });
        } else {
          set({ error: "An unexpected error occurred", isLoading: false });
        }
        return;
      }
    },

    getLoginMetadata: async (email) => {
      set({ isLoading: true, error: null });
      try {
        const response = await axiosInstance.post<LoginMetaDetaResponse>(
          `auth/getLoginMetadata`,
          {
            email,
          },
        );
        const { argon2Salt, argon2Params } = response.data;
        set({ isLoading: false, error: null });

        return {
          argon2Salt,
          argon2Params,
        };
      } catch (error) {
        if (axios.isAxiosError(error)) {
          set({
            error: error.response?.data?.message || "Error signing in",
            isLoading: false,
          });
        } else {
          set({ error: "An unexpected error occurred", isLoading: false });
        }
        return;
      }
    },

    getProtectedDEK: async () => {
      try {
        const response = await axiosInstance.get<{ protectedDEK: string }>(
          `auth/protected-dek`,
        );
        return response.data.protectedDEK;
      } catch {
        return;
      }
    },

    verifyEmail: async (verificationCode) => {
      set({ isLoading: true, error: null });
      try {
        const response = await axiosInstance.post(`auth/verify-email`, {
          code: verificationCode,
        });
        set({
          user: response.data.user,
          isAuthenticated: true,
          isLoading: false,
        });
        return true;
      } catch (error: unknown) {
        if (axios.isAxiosError(error)) {
          set({
            error: error.response?.data?.message || "Error verifying email",
            isLoading: false,
          });
        } else {
          set({ error: "An unexpected error occurred", isLoading: false });
        }
        return false;
      }
    },
    resendVerificationEmail: async (email) => {
      set({ isLoading: true, error: null });

      try {
        const response = await axiosInstance.post("auth/resend-verification", {
          email,
        });

        set({
          message: response.data.message,
          isLoading: false,
        });

        return {
          success: true,
          retryAfter: response.data.retryAfter,
        };
      } catch (error) {
        if (axios.isAxiosError(error)) {
          const retryAfter = error.response?.data?.retryAfter;

          set({
            error:
              error.response?.data?.message ||
              "Error sending verification email",
            isLoading: false,
          });

          return {
            success: false,
            retryAfter: retryAfter,
          };
        } else {
          set({
            error: "An unexpected error occurred",
            isLoading: false,
          });

          return { success: false };
        }
      }
    },
    checkAuth: async () => {
      const state = useAuthStore.getState();
      if (state.isAuthenticated) return;
      set({ isCheckingAuth: true, error: null });
      try {
        const response = await axiosInstance.get(`auth/check-auth`);
        set({
          user: response.data.user,
          isAuthenticated: true,
          isCheckingAuth: false,
        });
      } catch (error) {
        set({ error: null, isCheckingAuth: false, isAuthenticated: false });
      }
    },
    logout: async () => {
      set({ isLoading: true, error: null });

      try {
        await axiosInstance.post(`auth/logout`);
        forgetDecryptedData();
        set({
          user: null,
          isAuthenticated: false,
          isLoading: false,
        });
      } catch (error) {
        if (axios.isAxiosError(error)) {
          set({
            error: error.response?.data?.message || "Error logging out",
            isLoading: false,
          });
          throw error;
        } else {
          set({ error: "An unexpected error occurred", isLoading: false });
          throw error;
        }
      }
    },
    forgotPassword: async (email) => {
      set({ isLoading: true, error: null, message: null });

      try {
        const response = await axiosInstance.post("auth/forgot-password", {
          email,
        });

        set({
          message: response.data.message,
          isLoading: false,
        });

        return {
          success: true,
          retryAfter: response.data.retryAfter, // may be undefined
        };
      } catch (error) {
        if (axios.isAxiosError(error)) {
          const retryAfter = error.response?.data?.retryAfter;

          set({
            error:
              error.response?.data?.message ||
              "Error sending password reset email",
            isLoading: false,
          });

          return {
            success: false,
            retryAfter,
          };
        } else {
          set({
            error: "An unexpected error occurred",
            isLoading: false,
          });

          return {
            success: false,
            retryAfter: undefined,
          };
        }
      }
    },
    resetPassword: async (
      token,
      newAuthToken,
      newProtectedDEK,
      newArgon2Salt,
      argon2Params,
    ) => {
      set({ isLoading: true, error: null });
      try {
        await axiosInstance.post(`auth/reset-password/${token}`, {
          newAuthToken,
          newProtectedDEK,
          newArgon2Salt,
          argon2Params,
        });
        set({ isLoading: false });
        return true;
      } catch (error) {
        if (axios.isAxiosError(error)) {
          set({
            error: error.response?.data?.message || "Error resetting password",
            isLoading: false,
          });
        } else {
          set({ error: "An unexpected error occurred", isLoading: false });
        }
        return false;
      }
    },
    changePassword: async (
      currentAuthToken,
      newAuthToken,
      newProtectedDEK,
      newArgon2Salt,
      argon2Params,
    ) => {
      set({ isLoading: true, error: null });
      try {
        await axiosInstance.post("auth/change-password", {
          currentAuthToken,
          newAuthToken,
          newProtectedDEK,
          newArgon2Salt,
          argon2Params,
        });
        set({ isLoading: false });
        return { success: true };
      } catch (error) {
        const message = axios.isAxiosError(error)
          ? error.response?.data?.message || "Error changing password"
          : "An unexpected error occurred";
        set({ error: message, isLoading: false });
        return { success: false, error: message };
      }
    },
    updateUser: async (updates: Partial<{ name: string }>) => {
      set({ isLoading: true, error: null });
      try {
        const response = await axiosInstance.patch(`users/me`, updates);
        set({
          user: response.data.user,
          isLoading: false,
        });
        return true;
      } catch (error) {
        if (axios.isAxiosError(error)) {
          set({
            error: error.response?.data?.message || "Error updating account",
            isLoading: false,
          });
        } else {
          set({ error: "An unexpected error occurred", isLoading: false });
        }
        return false;
      }
    },
    deleteAccount: async (authToken: Uint8Array) => {
      set({ isLoading: true, error: null });
      try {
        await axiosInstance.delete(`users/me`, {
          data: { authToken: toBase64(authToken) }, // axios needs `data` for DELETE bodies
        });
        set({ user: null, isAuthenticated: false, isLoading: false });
        return true;
      } catch (error) {
        if (axios.isAxiosError(error)) {
          set({
            error: error.response?.data?.message || "Incorrect password",
            isLoading: false,
          });
        } else {
          set({ error: "An unexpected error occurred", isLoading: false });
        }
        return false;
      }
    },

    wipeVault: async (authToken: Uint8Array) => {
      set({ isLoading: true, error: null });
      try {
        await axiosInstance.delete(`users/me/vault`, {
          data: { authToken: toBase64(authToken) },
        });
        set({ isLoading: false });
        return { success: true };
      } catch (error) {
        const message = axios.isAxiosError(error)
          ? error.response?.data?.message || "Error wiping vault"
          : "An unexpected error occurred";
        set({ error: message, isLoading: false });
        return { success: false, error: message };
      }
    },
  },
}));

// The server answers 401 only when it no longer accepts the session, for
// example after the password was changed on another device.
axiosInstance.interceptors.response.use(undefined, (error) => {
  if (
    axios.isAxiosError(error) &&
    error.response?.status === 401 &&
    useAuthStore.getState().isAuthenticated
  ) {
    forgetDecryptedData();
    useAuthStore.setState({ user: null, isAuthenticated: false });
    toast.error("You were signed out. Please sign in again.");
  }
  return Promise.reject(error);
});

export const useAuth = (): AuthStoreState =>
  useAuthStore(
    useShallow((s) => ({
      user: s.user,
      isAuthenticated: s.isAuthenticated,
      message: s.message,
      error: s.error,
      isLoading: s.isLoading,
      isCheckingAuth: s.isCheckingAuth,
    })),
  );

export const useAuthActions = (): AuthStateActions =>
  useAuthStore((s) => s.actions);

export const getAuthActions = (): AuthStateActions =>
  useAuthStore.getState().actions;

export const subscribeToUserId = (
  callback: (userId: string | null) => void,
): (() => void) => {
  return useAuthStore.subscribe((state, prevState) => {
    const userId = state.user?._id ?? null;
    const prevUserId = prevState.user?._id ?? null;
    if (userId !== prevUserId) {
      callback(userId);
    }
  });
};
