import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { Toaster } from "sonner";
import App from "./app";
import { BASE_PATH } from "./lib/base-path";
import { StepsProvider } from "./components/dashboard-page/stepsContext";
import { UiPreferencesProvider, useUiPreferences } from "./components/ui/ui-preferences";
import { AuthProvider, useAuth } from "./components/account/auth-context";
import "./tailwind.css";
import "./trace-deck.css";
import "./account.css";
import "./backend.css";
import "./gateway-theme.css";

/**
 * Unsaved manual and recorded steps belong to one user in one workspace. Keying
 * the provider on both drops them on sign-out, on another sign-in in the same
 * tab and on a workspace change, so typed values never carry over.
 */
function SessionSteps({ children }) {
  const { user, workspace } = useAuth();
  return <StepsProvider key={`${user?.id || "signed-out"}:${workspace?.id || ""}`}>{children}</StepsProvider>;
}

function PanelToaster() {
  const { t } = useUiPreferences();
  return (
    <Toaster
      position="bottom-right"
      closeButton
      containerAriaLabel={t("Bildirimler")}
      toastOptions={{ className: "control-toast", closeButtonAriaLabel: t("Bildirimi kapat") }}
    />
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter basename={BASE_PATH || "/"}>
      <MotionConfig reducedMotion="user">
        <UiPreferencesProvider>
          <AuthProvider>
          <SessionSteps>
            <App />
            <PanelToaster />
          </SessionSteps>
          </AuthProvider>
        </UiPreferencesProvider>
      </MotionConfig>
    </BrowserRouter>
  </StrictMode>,
);
