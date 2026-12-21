import 'server-only';

import { normalizeApiBaseUrl } from './config';

export function getServerApiBaseUrl(): string {
  const serverUrl = process.env.BACKEND_API_URL;
  return normalizeApiBaseUrl(serverUrl || 'http://localhost:5000');
}
