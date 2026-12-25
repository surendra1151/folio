# GitHub App for Folio

## Local developer registration

Start Folio with `npm run dev`. In a second terminal from the repository root run `cd server && python3 -m app.github_setup` with the server dependencies installed. Visit http://127.0.0.1:3850 in a trusted browser on this machine. The single-use registration helper listens on loopback for 30 minutes and exits after saving. Do not reload it mid-registration. It requests a private GitHub App with Actions read and automatic Metadata read access. Choose the correct account on GitHub. App credentials are encrypted in server/data/github-app.enc using Folio's existing local master key. Keep both the master key and encrypted configuration outside version control.

Install the App on selected repositories. Sign in to Folio with an owner or admin account. In Sources enter owner/repository and optionally an exact branch. Authorize with a GitHub account that administers the repository. Check the destination workspace before connecting. All members will be able to review the latest scan and report history. For the private pilot use surendra1151/folio-enterprise-demo and leave branch blank to include PRs.

Click Sync now, then Review scan. Inspect results under Migrations and Checks. Use Sources to explicitly import selected components. The workflow must be named .github/workflows/folio.yml and produce the folio-reports artifact with inventory.json and report.json. If reports expired, rerun the GitHub workflow. The importer checks the latest ten successful runs per selection, skips expired artifacts, and uses increasing run IDs. Re-running an already imported ID does not replace history. The PR report revision can be a synthetic merge SHA. Reports are advisory and repository-controlled. No patch is applied and no contents are pushed. Disconnect removes the connection and cached scan. Prior migration history and imported library items remain. Remove the installation in GitHub to withdraw provider access.

## Hosted setup

Use a separate GitHub App per deployment. Set FOLIO_WEB_ORIGIN to the HTTPS origin and configure the callback at /api/catalog/github/callback. Provide GITHUB_APP_SLUG, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET and GITHUB_PRIVATE_KEY_PATH from server-side secret storage. Limit key file access to the service account. Keep registration credentials out of the browser. Use a read-only Actions permission and subscribe to Workflow run events. Enable a JSON webhook at /api/catalog/github/webhook with a strong random secret matching GITHUB_WEBHOOK_SECRET. Route raw request bytes and signature headers through ingress. Avoid logging OAuth query strings or request bodies.

Local registration leaves webhooks disabled. GitHub needs a reachable HTTPS endpoint for automatic deliveries. After signature validation and workspace matching the receiver queues in-process sync for successful completions, rechecking the connecting user's admin role and import entitlement. An administrator can use Sync now to recover missed deliveries. Before production use durable jobs, retry monitoring, rate controls, pagination and retention policies. App authorization, live webhook delivery and GitHub permission removal still need acceptance testing.

See [GitHub App manifest registration](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-from-a-manifest) and [GitHub App user authorization](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app).

### Local automatic sync and optional source capture

The local dev server polls connected repositories on startup and every five minutes unless GITHUB_WEBHOOK_SECRET is set. Set FOLIO_GITHUB_POLL=0 to disable it. Use a single worker for polling. Refresh Sources to see new runs. Sync updates scan history and inventory only. Library imports remain explicit.

For trusted repositories, update the workflow and scanner together and set the repository Actions variable FOLIO_CAPTURE_SOURCE to 1. For a local scan use `FOLIO_CAPTURE_SOURCE=1 npm run --silent scan -- ../my-project --json > inventory.json`. The artifact and cached scan will contain component declarations from components/ui directories, visible to artifact readers and workspace members. Review for sensitive content before enabling. Keep capture off for metadata-only scans.

Select Include source during import. Static JSX samples preserve supported HTML elements and literal classes, with placeholders for dynamic values. Imports and surrounding dependencies are not bundled. Only untouched references with identical metadata can be filled. New systems map recognized root CSS variables and body colors (six-digit hex and supported spacing units), using defaults for missing tokens. Existing system tokens stay unchanged on repeat imports.
