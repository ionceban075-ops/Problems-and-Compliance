# Fils Compliance Desk

The desk tracks compliance requirements, urgent follow-ups, broker restrictions and supporting evidence. Records live in Cloudflare D1. Uploaded screenshots and documents live in a private R2 bucket. This source starts with an empty workspace. The team’s existing records, evidence, deployment credentials and hosting identifiers are kept separately.

## Local development

Install Node.js 22.13 or later and run the following from this directory.

```sh
npm ci
npm run build
npm run db:local
npm run dev
```

Open the loopback address Wrangler prints. This starts a local database and bucket. The local command builds a separate development entry point with an identity shortcut limited to loopback hostnames. Production always uses `dist/worker.mjs`.

## Separate team deployment

1. Provision a new Worker, D1 database and private R2 bucket in your own Cloudflare account. Copy `wrangler.example.jsonc` to `wrangler.jsonc`. Set the Worker name, database name and ID, and bucket name to those new resources. The source has no connection to an existing deployment.
2. Configure a Cloudflare Access application for the Worker and a policy allowing only your team’s emails or identity-provider group. Use your own hostname and the application’s audience tag as `ACCESS_AUD`. Keep the alternate Workers development and preview URLs off. The example leaves the route unspecified until an operator configures it.
3. Run `npm run build`, apply the schema with `npx wrangler d1 migrations apply DB --remote --config wrangler.jsonc`, and deploy using the production configuration. The Worker checks the platform-authenticated Access context, its audience, and the signed-in email before serving any route. Without that context the request is denied. This worker serves its UI directly so that the trusted Access context reaches the handler.
4. Verify that a signed-out browser cannot open the workspace, API or uploaded files. Sign in as an allowed team member and create a test record with an attachment. All admitted members can read and update this shared desk.

The external source repository and the deployed service have separate access controls. Publishing the source does not publish records or grant team access. GitHub Pages serves static files and cannot run the shared database, upload or identity endpoints in this app.

[Cloudflare Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) · [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/)
