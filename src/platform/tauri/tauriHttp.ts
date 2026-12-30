import { invoke } from '@tauri-apps/api/core';
import type { PlatformHttp, PlatformHttpRequest, PlatformHttpResponse } from '../types';

interface TauriHttpResponse {
  status: number;
  ok: boolean;
  headers: Record<string, string>;
  bodyBase64: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  if (!b64) {
    return new Uint8Array(0);
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/**
 * Tauri v2 native HTTP adapter routing requests through Rust reqwest (zero CORS).
 */
export class TauriHttp implements PlatformHttp {
  async request(req: PlatformHttpRequest): Promise<PlatformHttpResponse> {
    let bodyBase64: string | undefined;
    if (typeof req.body === 'string') {
      bodyBase64 = bytesToBase64(new TextEncoder().encode(req.body));
    } else if (req.body instanceof Uint8Array) {
      bodyBase64 = bytesToBase64(req.body);
    }

    const res = await invoke<TauriHttpResponse>('linguae_http_request', {
      request: {
        method: req.method,
        url: req.url,
        headers: req.headers ?? {},
        bodyBase64,
      },
    });

    const rawBytes = base64ToBytes(res.bodyBase64);
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(res.headers)) {
      headers[k.toLowerCase()] = v;
    }

    return {
      status: res.status,
      ok: res.ok,
      headers,
      text: async () => new TextDecoder('utf-8').decode(rawBytes),
      arrayBuffer: async () => {
        const copy = new Uint8Array(rawBytes.byteLength);
        copy.set(rawBytes);
        return copy.buffer;
      },
    };
  }
}
