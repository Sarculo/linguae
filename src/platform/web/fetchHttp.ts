import type { PlatformHttp, PlatformHttpRequest, PlatformHttpResponse } from '../types';

/**
 * Browser/PWA HTTP adapter implementing PlatformHttp over global fetch.
 */
export class FetchHttp implements PlatformHttp {
  async request(req: PlatformHttpRequest): Promise<PlatformHttpResponse> {
    const init: RequestInit = {
      method: req.method,
      headers: req.headers,
      signal: req.signal,
    };

    if (req.body !== undefined) {
      if (typeof req.body === 'string') {
        init.body = req.body;
      } else {
        // Copy into a standard ArrayBuffer to satisfy strict DOM BodyInit typing
        const copy = new Uint8Array(req.body.byteLength);
        copy.set(req.body);
        init.body = copy;
      }
    }

    const res = await fetch(req.url, init);
    const headers: Record<string, string> = {};
    res.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });

    return {
      status: res.status,
      ok: res.ok,
      headers,
      text: () => res.text(),
      arrayBuffer: () => res.arrayBuffer(),
    };
  }
}
