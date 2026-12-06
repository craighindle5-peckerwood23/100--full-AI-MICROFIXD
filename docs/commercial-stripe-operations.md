# Commercial Stripe operations

## Required environment
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `STRIPE_PRICE_SINGLE_CASE`
- `STRIPE_PRICE_TECHNICIAN`
- `STRIPE_PRICE_SHOP`
- `STRIPE_PRICE_PRIORITY`
- `STRIPE_PRICE_LIVE_CONSULT`

## Required server wiring
Call `mountPublicCommercialWebhooks(app)` after security headers/CORS but before global `express.json()` and RBAC. Call `mountProtectedCommercialApi(app)` after global RBAC. The first ordering is mandatory because Stripe signature validation uses the unmodified raw body.

## Webhook event selection
- `checkout.session.completed`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.payment_failed`

## Deployment gates
1. Apply `database/migrations/20261206_commercial_diagnostics.sql`.
2. Create Stripe products/prices and inject their IDs.
3. Register the public HTTPS webhook URL.
4. Run `node --import tsx --test tests/commercial.test.ts`.
5. Run one Stripe test-mode single-case checkout and one subscription checkout.
6. Confirm duplicate delivery does not duplicate entitlement.
7. Give the accounting export to the accountant for reconciliation; it is operational data, not tax advice or a general ledger.

## Upsells
Priority review and live consultation are separate offers. Intake records interest; a separate paid order must be created before fulfillment. Never treat a checked intake box as a paid entitlement.
