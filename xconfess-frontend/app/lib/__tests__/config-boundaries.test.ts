jest.mock('server-only', () => ({}), { virtual: true });

import { getApiBaseUrl } from '../config';
import { getServerApiBaseUrl } from '../server-config';

describe('frontend API configuration boundaries', () => {
  const originalPublicUrl = process.env.NEXT_PUBLIC_API_URL;
  const originalServerUrl = process.env.BACKEND_API_URL;

  afterEach(() => {
    if (originalPublicUrl === undefined) {
      delete process.env.NEXT_PUBLIC_API_URL;
    } else {
      process.env.NEXT_PUBLIC_API_URL = originalPublicUrl;
    }
    if (originalServerUrl === undefined) {
      delete process.env.BACKEND_API_URL;
    } else {
      process.env.BACKEND_API_URL = originalServerUrl;
    }
  });

  it('keeps private backend configuration out of the browser-safe resolver', () => {
    process.env.NEXT_PUBLIC_API_URL = 'https://public.example/api';
    process.env.BACKEND_API_URL = 'https://private.example/api';

    expect(getApiBaseUrl()).toBe('https://public.example/api');
    expect(getServerApiBaseUrl()).toBe('https://private.example/api');
  });

  it('normalizes public and private URLs consistently', () => {
    process.env.NEXT_PUBLIC_API_URL = 'https://public.example/';
    process.env.BACKEND_API_URL = 'https://private.example';

    expect(getApiBaseUrl()).toBe('https://public.example/api');
    expect(getServerApiBaseUrl()).toBe('https://private.example/api');
  });
});
