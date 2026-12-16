import pino from "pino";

/** Structured JSON logger. Never log secrets, OTP codes or full card/MoMo details. */
export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === "test" ? "silent" : "info"),
  base: { app: "fabra" },
  redact: {
    paths: ["*.otp", "*.code", "*.token", "*.authorization", "*.password", "headers.authorization"],
    censor: "[redacted]",
  },
});
