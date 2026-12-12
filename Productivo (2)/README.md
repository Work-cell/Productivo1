# Productivo

## Run locally

Prerequisites: Node.js 24+ and pnpm.

```sh
pnpm install
pnpm dev
```

Open [http://localhost:5173](http://localhost:5173). By default the app runs
without account authentication and saves planner data in this browser. To use
the API, configure PostgreSQL and start the API server as described in
`replit.md`. For local Clerk sign-in, set `VITE_CLERK_PUBLISHABLE_KEY` in
`artifacts/productivio/.env.local`; the frontend does not read the API server's
`.env.local`. Keep `CLERK_SECRET_KEY` in `artifacts/api-server/.env.local` only,
and restart the frontend after changing its environment file.

Task reminders use browser notifications and fire only while Productivio is
open in that browser. Allow notifications when prompted and keep the page open
until the reminder time; reminders are saved with the planner and restored
when it is opened again.

## Desktop app releases

The Windows desktop installer and macOS desktop ZIP bundle the frontend and
can open the local planner without Vercel. Sign-in and server syncing still
require an internet connection. Releases are built from version tags (`v*`) by
GitHub Actions and published to GitHub Releases. Before building, configure the
repository Actions variable `VITE_CLERK_PUBLISHABLE_KEY` with the frontend's
Clerk publishable key. This public key enables account sign-in in the desktop
build; never use the API's `CLERK_SECRET_KEY` here. The packaged files are
explicitly allowlisted; local `.env` files and secret keys are not included.

The project is licensed under PolyForm Noncommercial 1.0.0. Personal
experimentation and non-commercial sharing are permitted under its terms;
commercial use and resale are not. This replaces the repository's previous
MIT declaration for future distributions and does not revoke rights already
granted to earlier copies.

### Windows auto-updates

The first updater-enabled release is v1.0.5. Existing installs must run that
installer once; install it over the current Productivio installation without
uninstalling first. Afterward, the app checks GitHub Releases on startup and
daily, downloads updates in the background, and offers a restart button to
apply them. Release assets must include the installer, `latest.yml`, and its
`.blockmap`; the release workflow uploads all three. macOS remains a manual ZIP
update until code signing is configured.

## Vercel planner sync

Import `Work-cell/Productivo1` from GitHub when creating a Vercel project. In
Project Settings, use these values so Vercel builds the frontend and discovers
the API function from the same directory:

- Root Directory: `Productivo (2)`
- Framework Preset: `Vite`
- Install Command: `pnpm install --frozen-lockfile`
- Build Command: `pnpm --filter @workspace/productivio run build`
- Output Directory: `artifacts/productivio/dist/public`

Keep the `api` directory included under the Root Directory; Vercel deploys
`api/[...path].ts` as the serverless API function. Add the environment variables
below in Project Settings → Environment Variables, then deploy:

- `VITE_CLERK_PUBLISHABLE_KEY` for the frontend sign-in flow.
- `CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` for the API's Clerk
  authentication middleware.
- `DATABASE_URL` for the PostgreSQL database used to store planner copies.

Keep the Clerk secret and database URL server-side; do not use `VITE_` prefixes
for either. Apply the database schema with
`pnpm --filter @workspace/db push` using the same database URL before syncing
planners. Redeploy after setting these values. The desktop release workflow
uses `https://productivio-nine.vercel.app` as its API base URL; browser builds
use their own Vercel origin.
