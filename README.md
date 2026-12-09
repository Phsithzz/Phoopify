# Phoopify

An online store with real payments, built as one deployable app: a React storefront and an
Express API in TypeScript on PostgreSQL. Customers sign in, check out with Polar in Thai baht,
and can chat or video-call support about a paid order. Admins manage the catalog and its images.

**Live demo:** https://phoopify.vercel.app (the web app is on Vercel and the API on a free Render instance: after 15 idle minutes the API takes about a minute to wake up, and the page says so while it waits)

## Screenshots

![Product catalog](docs/screenshots/catalog.png)

<!--
More screenshots go in docs/screenshots/; uncomment the ones you add:
![Product](docs/screenshots/product.png)
![Cart and checkout](docs/screenshots/cart.png)
![Order support chat](docs/screenshots/order-chat.png)
![Admin products](docs/screenshots/admin-products.png)
-->

## Features

- **Storefront:** catalog by category, product pages, a cart kept with Zustand, prices in THB
- **Checkout with Polar:** the server prices the cart from the database and opens a Polar checkout; the order is created by Polar's signed `order.paid` webhook
- **Accounts and roles:** Clerk sign-in; a signed Clerk webhook syncs users into Postgres with a role of customer, support or admin
- **Orders:** customers see their own orders; support and admin staff see all of them
- **Support per order:** a Stream chat channel and a Stream video call for each paid order, open only to the buyer and staff
- **Admin:** create, edit, hide and delete products, with images uploaded straight from the browser to ImageKit
- **Monitoring:** Sentry on both the React app and the API, tagged with the signed-in user

## How a payment becomes an order

1. The browser sends only product ids and quantities to `POST /api/checkout`.
2. The API loads those products, rejects unknown or hidden ones, computes the total in satang, stores a checkout session, and creates a Polar checkout for that exact amount.
3. After payment Polar calls `POST /webhooks/polar`. The handler verifies the Standard Webhooks signature on the raw body before reading it.
4. Fulfilment runs in one transaction: it locks the checkout session row (`SELECT ... FOR UPDATE`), writes the paid order and its items, and deletes the session. A retried delivery finds the order already paid and changes nothing, so a webhook can arrive twice without creating two orders.

## Tech stack

| Part | Technology |
|---|---|
| Web | React 19, React Router, TanStack Query, Zustand, Tailwind CSS 4, Vite |
| API | Express 5, TypeScript, Drizzle ORM, PostgreSQL, Zod (environment and request validation) |
| Services | Clerk (auth), Polar (payments), Stream (chat and video), ImageKit (images), Sentry (errors) |
| Delivery | Multi-stage Dockerfile: builds the web app and the API, and Express serves both from one container |

## Run it locally

You need Node 22, a PostgreSQL database, and accounts for Clerk, Polar (sandbox works), Stream and ImageKit.

```bash
# API (http://localhost:3001)
cd phoopify-api
cp .env.example .env        # fill in the keys
npm install
npm run db:push             # create the tables
npm run db:seed             # optional sample products
npm run dev

# Web (http://localhost:5173), in a second terminal
cd phoopify-web
cp .env.example .env        # VITE_API_URL=http://localhost:3001
npm install
npm run dev
```

Webhooks need a public URL: point Clerk at `/webhooks/clerk` and Polar at `/webhooks/polar`
(for local work, use a tunnel such as ngrok). Give a user the admin role by setting
`{"role": "admin"}` in their Clerk public metadata.

## Tests

```bash
cd phoopify-api
npm test
```

The tests run against a real Postgres engine in memory (PGlite), so they never touch your database. They cover:

- the Polar webhook: forged signatures are rejected, a paid checkout becomes exactly one order with its items, and a retried event does not create a second order
- order access: the buyer and staff can open an order, another customer gets 404, malformed ids get 404
- the admin area: customers and accounts not yet synced from Clerk are refused
- checkout: the total comes from database prices, not the browser, and carts under the ฿20 Polar minimum are refused

## Deploy

```bash
docker build --build-arg VITE_CLERK_PUBLISHABLE_KEY=pk_live_... --build-arg VITE_SENTRY_DSN=https://... -t phoopify .
docker run -p 3001:3001 --env-file phoopify-api/.env phoopify
```

The live site is split: the web app is deployed to Vercel from `phoopify-web/` (`vercel.json` sends
every path to `index.html`) with `VITE_API_URL` pointing at the API, and the API runs from this image
on Render with `FRONTEND_URL` set to the Vercel site. CORS only allows that origin. The image still
serves a copy of the web app on the API's own origin, so the old link keeps working.

A keep-alive cron job that calls the API's `/health` every 14 minutes is off by default; set `KEEP_ALIVE=true` (production only) to
stop a free-tier host from putting the app to sleep. On Render it uses about 744 of the
workspace's 750 free instance hours a month, so turn it on only when it is needed.

## Project layout

```
phoopify-api/   Express API: routes, controllers, webhooks (Clerk, Polar), Drizzle schema, tests
phoopify-web/   React app: pages, per-page hooks, components, cart store
Dockerfile      Builds both and runs them as one container
```

`phoopify-api/BACKEND_WORKFLOW.md` and `phoopify-web/FRONTEND_WORKFLOW.md` explain the code step by step,
and `docs/DEPLOYMENT.md` explains how the live app is deployed (all in Thai).
