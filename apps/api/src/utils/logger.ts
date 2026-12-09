export function logInfo(event: string, meta?: Record<string, unknown>): void {
  const entry = {
    level: "info",
    ts: new Date().toISOString(),
    event,
    ...(meta ?? {})
  };
  console.log(JSON.stringify(entry));
}

export function logWarn(event: string, meta?: Record<string, unknown>): void {
  const entry = {
    level: "warn",
    ts: new Date().toISOString(),
    event,
    ...(meta ?? {})
  };
  console.warn(JSON.stringify(entry));
}

export function logError(event: string, error: unknown, meta?: Record<string, unknown>): void {
  const errObj =
    error instanceof Error
      ? { message: error.message, name: error.name }
      : { message: String(error) };
  const entry = {
    level: "error",
    ts: new Date().toISOString(),
    event,
    error: errObj,
    ...(meta ?? {})
  };
  console.error(JSON.stringify(entry));
}
