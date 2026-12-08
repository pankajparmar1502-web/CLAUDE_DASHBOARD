# Gardenium Dispatch Desk

Order, catalog, inventory and settlement operations for the Gardenium group
(Evergreen Agro And Gardening Mall, Vrikshaaa, Krishivanta, Baghban Mart, Vanyora Hub)
across Meesho, Flipkart and Amazon.

Rebuilt on Next.js + Supabase, with no dependency on any third-party app builder.

## Stack

| Layer | Choice |
|---|---|
| Framework | Next.js 15, App Router, React 19 |
| Styling | Tailwind CSS v4, hand-built UI primitives (no component library to go stale) |
| Database | Supabase Postgres, row-level security, staff-only policies |
| Auth | Supabase email + password. No sign-up, no OAuth sign-in. |
| Files | Google Drive, read-only, via your own OAuth client |
| AI | OpenAI - unreadable PDF layouts and the Ask AI assistant |
| Hosting | Vercel |

## Environment variables

Set these in Vercel (Project -> Settings -> Environment Variables).
The Supabase integration usually fills the first three for you.

```
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
OPENAI_API_KEY
```

Google OAuth redirect URI, added to the same OAuth client in Google Cloud Console:

```
https://<your-vercel-domain>/api/google/callback
```

## Running locally

```bash
npm install
cp .env.example .env.local   # fill in the values
npm run dev
```

`npm run typecheck` checks types without building.

## How the code is laid out

```
app/
  (app)/            every signed-in screen, wrapped by the sidebar shell
  login/            email + password sign-in
  punch/            public staff attendance page
  api/              Drive sync, Google OAuth callback
lib/
  risk.ts           risk scoring - pure, advisory only, never declares fraud
  parcels.ts        duplicate AWB rules: one parcel per tracking number
  dispatch-scope.ts date prefilter so a 26,000-row history stays fast
  dashboard-stats.ts IST day maths, risk mix, duplicate and related groups
  orders.ts         paged, date-scoped reads
  ist.ts            every date in the app is an IST calendar day
components/         shell, shared controls, UI primitives
```

Business rules live in pure functions under `lib/` with no framework imports,
so they can be read and checked on their own.

## Rules the code must keep

1. Drive sync is manual only. No cron, no background job.
2. A dispatch date comes only from the Drive folder path
   (`ORDER DATA/Year/Month/Platform/Firm/DD-MM-YYYY`).
3. Orders are never hard-deleted. Cancellations go to `order_exclusions`,
   returns to `order_returns`, both with `restored_at` for undo.
4. One order number with several tracking numbers is several dispatched
   parcels. A return removes only its own parcel.
5. Risk is advisory: GREEN, REVIEW, or HIGH RISK - MANUAL REVIEW.
   The word "fraud" is never used, and nothing is auto-rejected.
6. SKU matching ignores letter case and cosmetic spacing everywhere.
7. Green Hub Garden Store is retired. Its data is never imported again.
8. Money is handled in whole paise when it is aggregated.

## Build status

Done: database schema and data, design system, sign-in and staff gate,
app shell, Dashboard.

Next: Drive OAuth and the sync reader, Order Details & Reporting, the catalog
screens, Finance, Team screens, and the Ask AI assistant.
