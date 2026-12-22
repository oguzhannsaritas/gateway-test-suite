import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import * as api from "../../lib/api";

const AuthContext = createContext(null);

/** Holds the signed-in user, the active workspace and its permissions. */
export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [status, setStatus] = useState(api.hasSessionToken() ? "loading" : "signed-out");

  const adopt = useCallback((payload) => {
    if (payload?.token) api.setSessionToken(payload.token);
    const { token: _token, ...next } = payload || {};
    setSession(next);
    setStatus("signed-in");
    return next;
  }, []);

  const clear = useCallback(() => {
    api.setSessionToken(null);
    setSession(null);
    setStatus("signed-out");
  }, []);

  const [attempt, setAttempt] = useState(0);
  const retrySession = useCallback(() => {
    setStatus("loading");
    setAttempt((previous) => previous + 1);
  }, []);

  useEffect(() => {
    api.onSessionExpired(clear);
    if (!api.hasSessionToken()) return;
    let active = true;
    api.getSession().then((payload) => {
      if (active) adopt(payload);
    }).catch((error) => {
      if (!active) return;
      if (error?.response?.status === 401) clear();
      else setStatus("unavailable");
    });
    return () => { active = false; };
  }, [adopt, clear, attempt]);

  const value = useMemo(() => ({
    status, retrySession,
    user: session?.user || null,
    workspace: session?.workspace || null,
    workspaces: session?.workspaces || [],
    systemAdmin: Boolean(session?.permissions?.systemAdmin),
    adminWorkspace: session?.permissions?.systemAdmin ? api.getAdminWorkspace() : "",
    canWrite: Boolean(session?.permissions?.canWrite || (session?.permissions?.systemAdmin && api.getAdminWorkspace())),
    canManage: Boolean(session?.permissions?.canManage),
    login: async (payload) => adopt(await api.login(payload)),
    register: async (payload) => adopt(await api.register(payload)),
    logout: async () => { await api.logout().catch(() => {}); clear(); },
    refresh: async () => adopt(await api.getSession()),
    adopt,
  }), [status, session, adopt, clear, retrySession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
