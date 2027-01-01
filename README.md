# Framebox

Anyone can submit one JPEG, PNG or WebP with a required caption. The public gallery shows photos and captions published through the new form. Legacy uploads remain private. GET /api/gallery returns 12 items per page with an optional before cursor. GET /api/gallery/:id serves public WebP images. View documents in MongoDB Compass, in the uploads collection of the database named in your URI. The image field contains WebP binary data. Original files and filenames are discarded.

## Local setup

Use Node.js 22.12 or newer and run npm install on a fresh checkout. On Windows PowerShell use npm.cmd if script execution is disabled. Run npm test for the offline HTTP tests.

Run npm run demo and open http://127.0.0.1:3100 to try validation without persistence.

For real uploads, copy .env.example to .env, set MONGODB_URI privately with an explicit database name, then run npm start. Open http://127.0.0.1:3000. The example uses a local MongoDB instance. For Atlas use its TLS connection string and restrict access to your server. The app does not start without MongoDB in normal mode.

## Before opening to the public

- Set NODE_ENV=production and APP_ORIGIN to the exact HTTPS origin without a trailing slash. Put the app behind an HTTPS reverse proxy preserving the Host header, and prevent direct access to the backend port.
- Limit request bodies to 5 MiB at the proxy. Enforce per-client limits there. The app allows 10 attempts per minute per socket IP per process, so clients behind a proxy share a bucket. It ignores forwarded IP headers. Configure storage quotas, monitoring and retention before accepting anonymous traffic.
- Give the app a dedicated MongoDB user with find, insert and remove permissions on the uploads collection. Create the collection first. Use a separate account for reviewing submissions. Never commit .env.
- Run npm install with registry access to generate a complete platform-specific lockfile, audit dependencies and keep image codecs updated. Treat captions as plain text in any future viewer.
- The app resizes to fit 2560 × 2560, rejects images above 25 megapixels or 12000 pixels per side, and strips image metadata. Content moderation and spam challenges are not included.

Open a new public photo in its original browser to delete it. Clearing cookies or letting the one-year cookie expire removes deletion access. Older photos without ownership records require manual moderation in MongoDB.
