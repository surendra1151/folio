# Repository automation

## Pilot a migration

In **Migrations**, enter the repository in owner/project form. Add one row per legacy named export and the final replacement package and export. Download the policy into the target repository and review it in source control. The checked-in policy uses a fictional legacy package to demonstrate the format. A zero count only covers configured mappings.

From a Folio checkout with dependencies installed, run either command. The second compares the proposed checkout to a separate checkout of its base with the same policy, limiting the proposed patch to five files.

```sh
npm run automation -- ../product ../product/folio.policy.json .folio
npm run automation -- ../product ../product/folio.policy.json .folio ../product-base 5
```

The default batch is 20 files and the maximum is 100. Use a dedicated output directory. Each invocation replaces the following three artifacts.

- **inventory.json** opens in Sources for metadata review and selected catalog imports.
- **report.json** opens in Migrations for workspace history. Editors and administrators with imports enabled can upload up to 4 MB and 10,000 findings. Workspace members can read reports. Checks shows the latest imported comparison. The history compares counts for the same repository and ordered mapping list in upload order, skipping runs with warnings. Local reports are labeled local unless FOLIO_REVISION supplies a commit SHA.
- **migration.patch** contains proposed source edits including surrounding code. Keep it within the repository's approved audience. The scanner never applies edits. Review it against the same clean checkout, then check applicability from the product root with `git apply --check /absolute/path/to/migration.patch`. Apply approved changes on a separate branch, run the project's build, tests and visual checks, then rescan. A patch proposal alone establishes no compatibility.

## Advisory PR checks

The workflow in `.github/workflows/folio.yml` is for a repository containing Folio tooling, dependencies and policy. Land tooling on the base branch before the first pilot comparison. For another repository use the CLI with a trusted Folio checkout and a separate target checkout. The workflow reads the base branch policy and scanner on pull requests and evaluates the PR merge checkout against the base SHA. Pushes to main and manual runs produce full reports. GitHub supplies the repository label and revision. The job annotates up to 50 findings, prints totals and retains artifacts for seven days. Findings are advisory. Broken tooling or invalid configuration can fail the job. No repository write token or Folio credentials are needed. Review artifact visibility before enabling in private projects.

The analyzer uses static JS and TS named imports. It preserves local aliases. Counts are compared per file and rule, so moving lines alone produces no increase. Renames can look new and the exact added occurrence among repeated imports is approximate. Default, namespace, type-only, dynamic and CommonJS imports, re-exports, stories and tests are outside this first mapping pass. Mixed clauses, multiple destinations and syntax errors require manual review. Check inventory warnings and unresolved references before interpreting results. The report is user-supplied metadata and cannot serve as proof of a passing build.
