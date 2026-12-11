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
