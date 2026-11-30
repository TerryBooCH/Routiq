export const env = {
  get authSecret() {
    const s = process.env.AUTH_SECRET;
    if (!s || s.length < 16) {
      if (process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET must be set (>=16 chars)");
      return "dev-only-insecure-secret-change-me";
    }
    return s;
  },
  get registrationDisabled() { return process.env.REGISTRATION_DISABLED === "true"; },
  get aiServiceUrl() { return process.env.AI_SERVICE_URL || ""; },
  get aiServiceToken() { return process.env.AI_SERVICE_TOKEN || ""; },
};
