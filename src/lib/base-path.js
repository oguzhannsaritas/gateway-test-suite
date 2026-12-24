/** Where the panel lives: "" at the root of a site, "/test-suite" below another one (see PANEL_URL). */
export const BASE_PATH = String(import.meta.env?.BASE_URL || "").replace(/\/+$/u, "");
