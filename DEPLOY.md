# DEPLOY.md — Running R-Files on a Home Server

Plain language first. R-Files is a static website — HTML, CSS, and JavaScript files.
There is no backend, no database server, and no user accounts.

## What Gets Deployed

The `dist/` folder after `npm run build`. That's it. Copy those files to any web server.

## Where Your Files Live

Each browser profile has its own separate storage (IndexedDB). Your files are NOT on the
server. They live in whatever browser you use to open R-Files. This means:

- Different browsers = different file collections
- Clearing browser data = losing your R-Files data
- Changing the domain or port = starting with empty storage

## Build (Debian/Ubuntu)

```bash
# Install Node.js 18+
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs

# Get the code and build
cd r-files
npm install
npm run build
# Output is in dist/
```

## Option A: Simplest (Local Testing)

```bash
cd dist
npx serve .
# Or: python3 -m http.server 8080
```

Open `http://localhost:8080` in your browser.

## Option B: Caddy (Recommended for Home Server)

Install Caddy, then create a Caddyfile:

```
files.example.com {
    root * /var/www/r-files
    encode gzip zstd
    try_files {path} /index.html
    file_server
}
```

Copy `dist/` contents to `/var/www/r-files/`. Caddy handles HTTPS automatically.

## Option C: Nginx

```nginx
server {
    listen 80;
    server_name files.example.com;
    root /var/www/r-files;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

Copy `dist/` contents to `/var/www/r-files/`.

## HTTPS and Secure Context

Some features require a **secure context** (HTTPS or localhost):

- File fingerprinting (SHA-256 hash)
- Service worker (offline support)
- Storage estimation

On a LAN IP like `http://192.168.1.10`, the app loads but fingerprinting and offline
support may not work. Use localhost, an SSH tunnel, a real domain with HTTPS, or a
trusted local certificate. Do not ignore certificate warnings as the normal path.

## Updating

1. Rebuild: `npm run build`
2. Replace files in the web root with new `dist/` contents
3. Your browser data (IndexedDB) survives because the origin stays the same

**Warning:** Changing the domain, subdomain, or port creates a completely separate
empty file manager. This surprises everyone exactly once.

## Backup

- Export important imported files before clearing browser data
- R-Files data lives in your browser's IndexedDB
- Clearing site data deletes your R-Files collection

## Troubleshooting

| Problem | Cause | Fix |
|---------|-------|-----|
| Blank page | SPA routing not configured | Add `try_files` / SPA fallback |
| Old version cached | Service worker cache | Hard refresh (Ctrl+Shift+R) |
| Empty file manager | Changed domain or port | Use same origin as before |
| Fingerprint unavailable | Insecure context (HTTP on LAN) | Use HTTPS or localhost |

## Limitations

- Each browser has separate data — no sync between devices yet
- Clearing browser data deletes your files
- Offline support works only after a successful online visit from a secure context
- Archive formats 7Z/RAR/BZIP2 are identify-only in the browser beta
