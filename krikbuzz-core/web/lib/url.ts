export const apiUrl = (path: string) => (process.env.NEXT_PUBLIC_API_URL ?? `http://${location.hostname}:4000`) + path;
