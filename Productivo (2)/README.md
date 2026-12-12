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
