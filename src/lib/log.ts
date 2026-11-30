type Level = "info" | "warn" | "error";
export function log(level: Level, msg: string, meta?: Record<string, unknown>) {
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...meta });
  (level === "error" ? console.error : level === "warn" ? console.warn : console.log)(line);
}
