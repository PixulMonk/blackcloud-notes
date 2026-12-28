import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import { useEffect, lazy, Suspense } from "react";
import { Loader } from "lucide-react";

import { updateFavicon } from "./lib/utils";
import { SidebarProvider } from "@/components/ui/sidebar";
import { Toaster } from "@/components/ui/sonner";
import { AppSidebar } from "./components/AppSidebar";
import Header from "./components/Header";
import { useIsDarkVariant } from "./store/useThemeStore";
import { useAuth, useAuthActions } from "./store/useAuthStore";
import { useDataEncryptionKey } from "./store/useVaultStore";
import useSyncTabs from "./hooks/useSyncTabs";
import AiChatDock from "./components/ai/AiChatDock";

// Lazy-loaded pages
const HomePage = lazy(() => import("./pages/HomePage"));
const SignupPage = lazy(() => import("./pages/SignupPage"));
const LoginPage = lazy(() => import("./pages/LoginPage"));
const SettingsDialog = lazy(() => import("./components/dialog/SettingsDialog"));
const ForgotPasswordPage = lazy(() => import("./pages/ForgotPasswordPage"));
const VerifyEmailPage = lazy(() => import("./pages/VerifyEmailPage"));
const ResetPasswordPage = lazy(() => import("./pages/ResetPasswordPage"));
const UnlockVaultPage = lazy(() => import("./pages/UnlockVaultPage"));

function App() {
  const { user, isCheckingAuth, isAuthenticated } = useAuth();
  const { checkAuth } = useAuthActions();
  const dataEncryptionKey = useDataEncryptionKey();
  useSyncTabs();

  const isDarkVariant = useIsDarkVariant();
  useEffect(() => {
    updateFavicon(isDarkVariant);
  }, [isDarkVariant]);

  const location = useLocation();

  const authRoutes = [
    "/login",
    "/signup",
    "/verify-email",
    "/forgot-password",
    "/unlock-vault",
  ];

  const hideSidebar =
    authRoutes.includes(location.pathname) ||
    location.pathname.startsWith("/reset-password/");

  // Favicon sync based on active theme variant
  useEffect(() => {
    updateFavicon(isDarkVariant);
  }, [isDarkVariant]);

  useEffect(() => {
    checkAuth();
  }, []);

  if (isCheckingAuth) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Loader className="h-10 w-10 animate-spin text-gray-500" />
      </div>
    );
  }

  const fallback = (
    <div className="flex h-screen items-center justify-center">
      <Loader className="h-10 w-10 animate-spin text-gray-500" />
    </div>
  );

  // vault lock guard — authenticated but DEK is missing
  const vaultLocked =
    isAuthenticated && user?.isVerified && !dataEncryptionKey && !hideSidebar;

  if (vaultLocked) {
    return (
      <Suspense fallback={fallback}>
        <UnlockVaultPage />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={fallback}>
      <SidebarProvider>
        {!hideSidebar && <AppSidebar />}
        <main className="flex-1 min-w-0 h-screen">
          {!hideSidebar && <Header />}
          <Routes>
            <Route
              path="/"
              element={
                user && isAuthenticated && user.isVerified ? (
                  <HomePage />
                ) : user && isAuthenticated && !user.isVerified ? (
                  <Navigate to="/verify-email" />
                ) : (
                  <Navigate to="/login" />
                )
              }
            />
            <Route
              path="/signup"
              element={
                !user && !isAuthenticated ? <SignupPage /> : <Navigate to="/" />
              }
            />
            <Route
              path="/login"
              element={
                !user && !isAuthenticated ? <LoginPage /> : <Navigate to="/" />
              }
            />
            <Route
              path="/verify-email"
              element={
                user && !user.isVerified ? (
                  <VerifyEmailPage />
                ) : (
                  <Navigate to={user ? "/" : "/login"} />
                )
              }
            />
            <Route
              path="/forgot-password"
              element={
                isAuthenticated ? <Navigate to="/" /> : <ForgotPasswordPage />
              }
            />
            <Route
              path="/reset-password/:token"
              element={<ResetPasswordPage />}
            />
            <Route
              path="/unlock-vault"
              element={
                isAuthenticated ? <UnlockVaultPage /> : <Navigate to="/login" />
              }
            />
          </Routes>
        </main>
        {!hideSidebar && <AiChatDock />}
        {!hideSidebar && <SettingsDialog />}
      </SidebarProvider>
      <Toaster position="bottom-right" richColors />
    </Suspense>
  );
}

export default App;
