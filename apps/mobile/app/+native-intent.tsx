export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  // The open browser session consumes the callback on Android. Keep the current screen mounted.
  if (/^xtracash:\/\/google-sign-in(?:\?|$)/.test(path)) return initial ? '/' : null;
  return path;
}
