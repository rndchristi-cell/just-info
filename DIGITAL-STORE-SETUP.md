# Digital Store — setup notes

This implementation is being developed on `feature/digital-store`. Do not merge to `main` or enable production sales until the setup and security checks below are complete.

## Existing bindings

In Cloudflare Pages → Settings → Functions → Bindings, keep these bindings:

- D1: `DB` → `just-info-store`
- R2: `PRODUCTS_BUCKET` → `just-info-products`

Keep the R2 bucket private. Do not enable public `r2.dev` access or a public bucket domain.

## Database migration

The original store tables (`orders`, `entitlements`, `download_logs`) were created earlier. Run the SQL in `migrations/0002_digital_products.sql` once in the D1 Console for `just-info-store`.

This creates a separate `digital_products` table. It does not replace the existing affiliate/recommendation `products` collection or Decap CMS configuration.

## Pages environment variables

Set these under Cloudflare Pages → Settings → Environment variables for the production and preview environments as appropriate:

- `ACCESS_TEAM_DOMAIN`: full Cloudflare Access team issuer URL, for example `https://your-team.cloudflareaccess.com` (use the actual team domain shown in Zero Trust).
- `ACCESS_API_AUD`: Application Audience (AUD) tag for the Access application protecting `/api/store-admin/*`.
- `ADMIN_EMAIL`: exact email address allowed to administer the store.

Do not put the AUD tag or email into source code. The API validates the Access JWT signature using Cloudflare's published JWKS and checks issuer, audience, expiry, not-before, and the configured admin email. Cloudflare Access should continue to protect both `/admin-store/*` and `/api/store-admin/*`.

The dashboard and API are separate Access applications, so use the API application's AUD for `ACCESS_API_AUD`. Do not use the dashboard application's AUD here.

## Routes

- Admin dashboard: `/admin-store/`
- Admin API: `/api/store-admin/*`
- Buyer page: `/akses/<token>`
- Private download endpoint: `/api/download/<token>`

The buyer token is random, 256-bit, and only its SHA-256 hash is stored in D1. A token expires seven days after activation and permits at most three downloads. Reading the buyer page does not consume a download. File bytes are streamed from the private R2 bucket only after entitlement validation.

## Before production

1. Apply the D1 migration.
2. Confirm D1 and R2 bindings on the Pages project.
3. Add the three environment variables above; keep values private.
4. Verify the Cloudflare Access apps use the exact hostname and paths.
5. Test that an unauthenticated visitor is blocked from the admin dashboard and API.
6. Test creating a draft product, uploading a small file, publishing it, creating an order, and activating a test entitlement.
7. Confirm an invalid token is rejected, a valid buyer page works, the fourth download is blocked, and revoked/expired links stop working.
8. Test the live production domain only after the preview/branch build passes.

Do not use real customer information or distribute test links during testing.
