import axios from "axios";
import { BASE_PATH } from "./base-path.js";

export const API_BASE_URL = (import.meta.env?.VITE_API_URL || "").replace(/\/+$/u, "") || BASE_PATH;

/**
 * How to load a stored evidence address. Our own API needs the session token,
 * so it goes through apiClient as `{ path }`; data:, blob: and any other host
 * come back as `{ direct }` and are used as-is, so the token never leaves for
 * a foreign origin (with no VITE_API_URL every address "starts with" "").
 */
export function evidenceRequest(raw) {
  const value = String(raw || "");
  if (!value) return null;
  if (/^(?:data|blob):/iu.test(value)) return { direct: value };
  if (!/^(?:[a-z][a-z\d+.-]*:|\/\/)/iu.test(value)) return { path: `/${value.replace(/^\/+/u, "")}` };
  let url;
  try { url = new URL(value, window.location.href); } catch { return { direct: value }; }
  const api = new URL(API_BASE_URL || "/", window.location.href);
  const basePath = API_BASE_URL ? api.pathname.replace(/\/+$/u, "") : "";
  if (url.origin === api.origin && (!basePath || url.pathname.startsWith(`${basePath}/`))) {
    return { path: `${url.pathname.slice(basePath.length)}${url.search}` };
  }
  return { direct: value };
}
const SESSION_KEY = "gts:session";
const ADMIN_WORKSPACE_KEY = "gts:admin-workspace";

export const apiClient = axios.create({
  baseURL: API_BASE_URL || undefined,
  timeout: 15_000,
  headers: { "Content-Type": "application/json" },
});

let sessionToken = null;
try { sessionToken = window.localStorage.getItem(SESSION_KEY); } catch { /* storage unavailable */ }
let adminWorkspace = "";
try { adminWorkspace = window.sessionStorage.getItem(ADMIN_WORKSPACE_KEY) || ""; } catch { /* storage unavailable */ }
let onUnauthorized = null;

export function setSessionToken(token) {
  if (token !== sessionToken) {
    adminWorkspace = "";
    try { window.sessionStorage.removeItem(ADMIN_WORKSPACE_KEY); } catch { /* storage unavailable */ }
  }
  sessionToken = token || null;
  try {
    if (sessionToken) window.localStorage.setItem(SESSION_KEY, sessionToken);
    else window.localStorage.removeItem(SESSION_KEY);
  } catch { /* storage unavailable */ }
}
export const hasSessionToken = () => Boolean(sessionToken);
export const getAdminWorkspace = () => adminWorkspace;
export function openAdminWorkspace(workspaceId, destination = "/admin") {
  // Keep the current document's requests pinned to its original workspace.
  window.sessionStorage.setItem(ADMIN_WORKSPACE_KEY, workspaceId);
  window.location.assign(`${BASE_PATH}${destination}`);
}
/** Called once by the auth provider; fires when the server rejects the session. */
export function onSessionExpired(handler) { onUnauthorized = handler; }

apiClient.interceptors.request.use((config) => {
  if (sessionToken) config.headers.Authorization = `Bearer ${sessionToken}`;
  if (adminWorkspace && !config.headers.has("X-Admin-Workspace")) config.headers["X-Admin-Workspace"] = adminWorkspace;
  return config;
});
apiClient.interceptors.response.use((response) => response, (error) => {
  if (error?.response?.status === 401 && sessionToken && !String(error.config?.url || "").includes("/api/auth/")) {
    setSessionToken(null);
    onUnauthorized?.();
  }
  return Promise.reject(error);
});

const data = async (request) => (await request).data;
const get = (url, config) => data(apiClient.get(url, config));
const post = (url, body, config) => data(apiClient.post(url, body, config));

function compactConfig(parts) {
  return parts.filter((value) => value !== null && value !== undefined && value !== "").join(" · ");
}

export function scenarioToPreflightSteps(scenario) {
  if (Array.isArray(scenario)) return scenario;
  const type = String(scenario?.type || "e2e").toLowerCase();
  if (type === "mixed") {
    return (scenario?.flow || []).flatMap((item) => {
      let steps = [];
      if (item.kind === "e2e") steps = scenarioToPreflightSteps({ type: "e2e", steps: [item.step] });
      if (item.kind === "api") steps = scenarioToPreflightSteps({ type: "api", apiConfig: { requests: [item.request] } });
      if (item.kind === "api-observe") steps = scenarioToPreflightSteps({ type: "api-observe", observation: item.observation });
      if (item.kind === "system") steps = scenarioToPreflightSteps({ type: "system", systemConfig: { checks: [item.check] } });
      if (item.kind === "speed") steps = scenarioToPreflightSteps({ type: "speed", speedConfig: item.config });
      if (item.kind === "stress") steps = scenarioToPreflightSteps({ type: "stress", stressConfig: item.config });
      return steps.map((step) => ({ ...step, id: item.id || step.id }));
    });
  }
  if (type === "e2e") return Array.isArray(scenario?.steps) ? scenario.steps : [];

  if (type === "api-observe") {
    const observation = scenario?.observation;
    if (!observation?.url) return [];
    const method = String(observation.method || "GET").toUpperCase();
    return [{
      id: observation.id || "api-observation",
      testButton: `${method} API trafiğini gözlemle`,
      selectedStep: observation.url,
      value: observation.capture === "payload" ? "Payload verisini yakala" : "Response verisini yakala",
    }];
  }

  if (type === "api") {
    return (scenario?.apiConfig?.requests || []).map((request, index) => {
      const assertions = request.assertions || {};
      return {
        id: request.id || `api-request-${index + 1}`,
        testButton: `${String(request.method || "GET").toUpperCase()} Request`,
        selectedStep: request.url || "",
        value: compactConfig([
          assertions.status !== undefined ? `HTTP ${assertions.status}` : null,
          assertions.bodyContains ? `body: ${assertions.bodyContains}` : null,
          assertions.maxResponseMs !== undefined ? `≤ ${assertions.maxResponseMs} ms` : null,
        ]),
      };
    });
  }

  if (type === "speed") {
    const config = scenario?.speedConfig;
    if (!config?.url) return [];
    const thresholds = config.thresholds || {};
    return [{
      id: "speed-config",
      testButton: "Speed Measurement",
      selectedStep: config.url,
      value: compactConfig([
        `${config.runs ?? 5} ölçüm`,
        thresholds.loadMs !== undefined ? `load ≤ ${thresholds.loadMs} ms` : null,
        thresholds.ttfbMs !== undefined ? `TTFB ≤ ${thresholds.ttfbMs} ms` : null,
        thresholds.fcpMs !== undefined ? `FCP ≤ ${thresholds.fcpMs} ms` : null,
      ]),
    }];
  }

  if (type === "system") {
    return (scenario?.systemConfig?.checks || []).map((check, index) => ({
      id: check.id || `system-check-${index + 1}`,
      testButton: "System Check",
      selectedStep: check.url || "",
      value: compactConfig([check.name, `HTTP ${check.expectStatus ?? 200}`]),
    }));
  }

  if (type === "stress") {
    const config = scenario?.stressConfig;
    if (!config?.url) return [];
    const thresholds = config.thresholds || {};
    return [{
      id: "stress-config",
      testButton: "Stress Load",
      selectedStep: config.url,
      value: compactConfig([
        `${config.concurrency ?? 1} eşzamanlı`,
        `${config.durationSec ?? 0} sn`,
        config.rampUpSec !== undefined ? `ramp ${config.rampUpSec} sn` : null,
        thresholds.errorRatePct !== undefined ? `hata ≤ %${thresholds.errorRatePct}` : null,
        thresholds.p95Ms !== undefined ? `p95 ≤ ${thresholds.p95Ms} ms` : null,
      ]),
    }];
  }

  return Array.isArray(scenario?.steps) ? scenario.steps : [];
}

// ── Session ────────────────────────────────────────────────────────────
export const getConfig = () => get("/api/config");
export const getAdminDirectory = () => get("/api/admin/directory");
export const setRemoteRecorder = (userId, allowed) => data(apiClient.put(`/api/admin/users/${encodeURIComponent(userId)}/remote-recorder`, { allowed }));
export const getAdminOverview = (workspace) => get("/api/admin/overview", { params: { workspace } });
export const getAdminCatalog = (catalog, workspace, page) => get(`/api/admin/${catalog}`, { params: { workspace, page } });
export const getHealth = () => get("/api/health", { timeout: 4_500 });
export const register = (payload) => post("/api/auth/register", payload);
export const login = (payload) => post("/api/auth/login", payload);
export const logout = () => post("/api/auth/logout");
export const getSession = () => get("/api/auth/me");
export const switchWorkspace = (workspaceId) => post("/api/auth/workspace", { workspaceId });
export const previewInvite = (code) => get(`/api/auth/invite/${encodeURIComponent(code)}`);

// ── Account ────────────────────────────────────────────────────────────
export const updateProfile = (payload) => data(apiClient.patch("/api/account/profile", payload));
export const changePassword = (payload) => post("/api/account/password", payload);
export const deleteAccount = (password) => data(apiClient.delete("/api/account", { data: { password } }));
export const getMembers = () => get("/api/account/members");
export const updateMemberRole = (userId, role) => data(apiClient.patch(`/api/account/members/${userId}`, { role }));
export const removeMember = (userId) => data(apiClient.delete(`/api/account/members/${userId}`));
export const getInvites = () => get("/api/account/invites");
export const createInvite = (payload) => post("/api/account/invites", payload);
export const revokeInvite = (id) => data(apiClient.delete(`/api/account/invites/${id}`));
export const getInvitations = () => get("/api/account/invitations");
export const acceptInvitation = (payload) => post("/api/account/invitations/accept", payload);
export const declineInvitation = (id) => post(`/api/account/invitations/${id}/decline`);
export const getConnections = () => get("/api/account/connections");
export const saveSlackConnection = (payload) => data(apiClient.put("/api/account/connections/slack", payload));
export const testSlackConnection = () => post("/api/account/connections/slack/test");
export const saveGitHubConnection = (payload) => data(apiClient.put("/api/account/connections/github", payload));
export const removeGitHubConnection = () => data(apiClient.delete("/api/account/connections/github"));
export const getGitHubBranches = () => get("/api/account/connections/github/branches");
export const getGitHubWorkflows = () => get("/api/account/connections/github/workflows");
export const removeSlackConnection = () => data(apiClient.delete("/api/account/connections/slack"));

// ── Scenarios ──────────────────────────────────────────────────────────
export const getTests = () => get("/api/tests");
export const getTestScenario = (name) => get(`/api/tests/${encodeURIComponent(name)}`);
export const saveTest = (payload) => post("/api/tests", payload);
export const saveTestAutomation = (name, automation) => data(apiClient.put(`/api/tests/${encodeURIComponent(name)}/automation`, automation));
export const saveTestNotify = (name, notify) => data(apiClient.put(`/api/tests/${encodeURIComponent(name)}/notify`, notify));
export const saveTestSchedule = (name, schedule) => data(apiClient.put(`/api/tests/${encodeURIComponent(name)}/schedule`, schedule));
export const deleteTest = (name) => data(apiClient.delete(`/api/tests/${encodeURIComponent(name)}`));

// ── Backend area ───────────────────────────────────────────────────────
export const getBackendTests = () => get("/api/tests", { params: { scope: "backend" } });
/** environment: undefined runs on the test's saved default, "" or null runs without an environment. */
export const runBackendTest = (name, environment) => post("/api/runs", { name, ...(environment === undefined ? {} : { environment: environment || null }) }, { timeout: 0 });
export const tryBackendDraft = (payload) => post("/api/backend/try", payload, { timeout: 0 });
export const loadOpenApi = (url) => post("/api/backend/openapi", { url }, { timeout: 30_000 });
export const getEnvironments = () => get("/api/backend/environments");
export const createEnvironment = (payload) => post("/api/backend/environments", payload);
export const updateEnvironment = (id, payload) => data(apiClient.put(`/api/backend/environments/${encodeURIComponent(id)}`, payload));
export const deleteEnvironment = (id) => data(apiClient.delete(`/api/backend/environments/${encodeURIComponent(id)}`));

// ── Recorder ───────────────────────────────────────────────────────────
export const getRecorder = () => get("/api/recorder", { timeout: 4_500 });
export const getLiveSteps = async () => (await getRecorder()).steps || [];
export const startRecording = (url, { language, theme } = {}) => post("/api/recorder/start", { url: url || undefined, language, theme }, { timeout: 60_000 });
export const stopRecording = () => post("/api/recorder/stop", undefined, { timeout: 30_000 });
export const pauseRecording = () => post("/api/recorder/pause");
export const resumeRecording = () => post("/api/recorder/resume");
/** The recorder browser's picture, as one response that stays open. */
export const openRecorderScreen = (signal) => get("/api/recorder/screen", { adapter: "fetch", responseType: "stream", timeout: 0, signal });
export const sendRecorderInput = (events) => post("/api/recorder/input", { events });
export const removeLiveStep = (value) => post("/api/recorder/remove-step", typeof value === "number" ? { index: value } : { id: value });

// ── Runs, evidence and dashboard ───────────────────────────────────────
export const runTest = (name) => post("/api/runs", { name }, { timeout: 0 });
export const startTrackedTest = (name) => post("/api/runs?follow=true", { name });
export const getActiveBackendRuns = () => get("/api/runs/active", { params: { scope: "backend" } });
export const getActiveRun = (name, plan = false) => get("/api/runs/active", { params: { name, plan }, timeout: 5_000 });
export const getRun = (runId, workspace) => get(`/api/runs/${encodeURIComponent(runId)}`, workspace ? { headers: { "X-Admin-Workspace": workspace } } : undefined);
export const getRunComparison = (runId) => get(`/api/runs/${encodeURIComponent(runId)}/compare`);
export const getLastTests = (limit = 10) => get("/api/runs", { params: { limit } });
export const shareRunToSlack = (runId, payload) => post(`/api/runs/${encodeURIComponent(runId)}/share/slack`, payload, { timeout: 180_000 });
export const getBuildTrend = () => get("/api/dashboard/trend");
export const getTodayStats = () => get("/api/dashboard/today");
export const getMostRunTests = () => get("/api/dashboard/most-run");
export const getTestMediaRuns = (limit = 500) => get("/api/media", { params: { limit } });
/** Delete one or many media files: items are `{ kind, id }`. */
export const deleteTestMedia = (items) => post("/api/media/delete", { items }, { timeout: 120_000 });
export const getNotifications = () => get("/api/notifications");
export const deleteNotification = (id) => data(apiClient.delete(`/api/notifications/${id}`));

export default apiClient;
