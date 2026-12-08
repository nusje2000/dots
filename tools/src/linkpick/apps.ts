const APP_SCHEMES: Record<string, (url: URL) => string> = {
  "linear.app": (url) => `linear://${url.pathname.slice(1)}${url.search}${url.hash}`,
  "app.clickup.com": (url) => `clickup://${url.host}${url.pathname}${url.search}${url.hash}`,
};

const parse = (url: string) => {
  try {
    return new URL(url);
  } catch {
    return null;
  }
};

export const appUrl = (url: string): string | null => {
  const parsed = parse(url);
  const toApp = parsed && parsed.protocol === "https:" ? APP_SCHEMES[parsed.host] : undefined;
  return parsed && toApp ? toApp(parsed) : null;
};
