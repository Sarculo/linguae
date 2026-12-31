# Private Home Screen PWA Hosting Guide (iPhone / iOS)

**Linguae** supports iPhone **without a paid Apple Developer account**, **without 7-day sideload expiry**, and **without any public web server** (`DEC-016`).

Build the static PWA bundle (`dist/`) with `npm run build` (or download `linguae-pwa-dist.tar.gz` from the GitHub Actions Release workflow) and serve it privately alongside your WebDAV server over HTTPS.

## 1. Recommended Setup: Same Origin as WebDAV (Zero CORS)

Serving the static `dist/` folder from the **same origin** as your WebDAV endpoint avoids all CORS configuration.

### Example: Caddy (LAN / Tailscale / private HTTPS)

```caddyfile
linguae.your-tailnet.ts.net {
    handle_path /webdav/* {
        reverse_proxy 127.0.0.1:8080
    }

    handle {
        root * /srv/linguae/dist
        try_files {path} /index.html
        file_server
    }
}
```

### Example: Nginx

```nginx
server {
    listen 443 ssl;
    server_name linguae.internal;

    ssl_certificate     /etc/ssl/private/linguae.crt;
    ssl_certificate_key /etc/ssl/private/linguae.key;

    location /webdav/ {
        proxy_pass http://127.0.0.1:8080/;
        proxy_set_header Host $host;
    }

    location / {
        root /srv/linguae/dist;
        try_files $uri /index.html;
    }
}
```

## 2. Alternative: Separate Origin with CORS

If the PWA and WebDAV live on different origins, configure your WebDAV server to allow:

- `Access-Control-Allow-Origin: https://<your-pwa-origin>`
- `Access-Control-Allow-Methods: OPTIONS, GET, PUT, DELETE, MKCOL, PROPFIND`
- `Access-Control-Allow-Headers: Authorization, Content-Type, Depth, If-Match`
- `Access-Control-Expose-Headers: ETag`
- Handle `OPTIONS` preflight requests with HTTP `204`.

## 3. Private HTTPS Without a Public Server

Two easy options:
- **Tailscale HTTPS**: `tailscale serve` automatically provisions a trusted TLS certificate accessible **only** to devices on your tailnet.
- **Local CA (mkcert / Caddy internal CA)**: Install the root cert on your iPhone (Settings → General → VPN & Device Management + Certificate Trust Settings) for pure LAN HTTPS.

## 4. Install on iPhone (Never Expires)

1. Open your private HTTPS URL in **Safari** on iPhone.
2. Tap **Share → Add to Home Screen → Add**.
3. Open **Linguae** from the Home Screen icon.
   - Runs full-screen without browser chrome.
   - Cached offline via Service Worker (`sw.js`) and IndexedDB (`linguae_v1`).
   - Requests durable storage via `navigator.storage.persist()` automatically.
4. Go to **Settings**, enter your WebDAV URL, root path (`/linguae/`), username, and password, then tap **Test connection** → **Sync now**.
