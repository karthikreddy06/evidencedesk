# EvidenceDesk

A deterministic compliance evidence assistant for Jira and Confluence, powered by Atlassian Forge and Rovo.

## Problem & What It Does

Audit evidence collection across Jira and Confluence is manual, repetitive, and error-prone. Teams spend hours querying tickets, verifying required fields, checking policy review dates, and assembling links for SOC 2 and ISO 27001 audits.

EvidenceDesk pairs an Atlassian Rovo agent (`rovo:agent`) and an experimental Forge MCP server (`rovo:mcp`) with deterministic Node.js action handlers:

- The Rovo agent invokes Forge actions rather than guessing compliance status.
- Each control evaluates live Jira or Confluence data in code and returns a structured result with:
  - `status`: `pass`, `fail`, `missing_evidence`, or `error`
  - `checked`: count of items evaluated
  - `reason`: deterministic summary of the outcome
  - `failures`: non-compliant items with keys/titles, reasons, and direct URLs
  - `evidence`: evaluated items with clickable links
- On request, `generate-evidence-pack` publishes a formatted **Audit Evidence Pack** page in Confluence with an executive summary and per-control tables.

## Controls

Registered in [`src/controls/registry.js`](src/controls/registry.js):

- **C1** ([`src/controls/c1-done-assignee-resolution.js`](src/controls/c1-done-assignee-resolution.js)): Every Jira issue in `statusCategory = Done` has both an `assignee` and a `resolution`.
- **C2** ([`src/controls/c2-policy-review-date.js`](src/controls/c2-policy-review-date.js)): Confluence pages labeled `policy` (`label = "policy" AND type = page`) have a valid latest version date within 365 days (missing or unparseable dates fail).
- **C3** ([`src/controls/c3-traceability.js`](src/controls/c3-traceability.js)): Done Jira issues of type `Change`, `Task`, or `Story` have at least one Jira issue link or remote link. If a remote-link API call fails or throws, the issue is recorded as unverifiable rather than missing links (`error` if no real failures exist, or `fail` with the unverifiable count stated).
- **C4** ([`src/controls/c4-segregation-of-duties.js`](src/controls/c4-segregation-of-duties.js)): Assigned Done Jira issues of type `Change` have distinct `assignee` and `reporter` `accountId` values.
- **C5** ([`src/controls/c5-timeliness.js`](src/controls/c5-timeliness.js)): Resolved Jira `Bug` issues with priority `Highest` or `Critical` were resolved within 7 days of creation (unparseable dates fail).

## Architecture

- **Manifest & Rovo modules** ([`manifest.yml`](manifest.yml)):
  - `app.rovo`: app-level Rovo metadata (`tag`, `description`, `keywords`).
  - `rovo:agent` (`evidencedesk-hello-world-agent`): Rovo assistant instructed to call the Forge actions and quote results verbatim without inventing values.
  - `rovo:mcp` (`evidencedesk-mcp`): exposes the three actions as MCP tools (`check-control`, `run-audit`, `generate-evidence-pack`).
  - `action` & `function` modules: `check-control` (`checkControl`), `run-audit` (`runAudit`), and `generate-evidence-pack` (`generateEvidencePack`) in [`src/index.js`](src/index.js).
- **Audit runner & controls** ([`src/audit.js`](src/audit.js), [`src/controls/`](src/controls/registry.js)):
  - [`src/controls/registry.js`](src/controls/registry.js) registers C1–C5 (`getControl`, `listControlIds`, `listControls`).
  - [`src/audit.js`](src/audit.js) runs all controls in parallel with per-control error isolation and a 12-second per-control timeout budget, and returns a clean `error` object on invalid `projectKey`.
  - [`src/controls/jira-client.js`](src/controls/jira-client.js) handles JQL scoping, `nextPageToken` pagination (up to 3 pages / 300 issues), and site base URL lookup.
  - [`src/controls/types.js`](src/controls/types.js) defines `buildControlResult` and `sanitizeErrorReason` so action error responses return short single-line reasons without stack traces, tokens, or raw API bodies.
- **Confluence evidence pack & KVS dedupe** ([`src/evidence-pack.js`](src/evidence-pack.js)):
  - Generates a timestamped Confluence XHTML storage-format page (`Audit Evidence Pack - <PROJECT|ALL> - <UTC timestamp>`), escaping special characters and capping displayed table rows at 25 per control with a `showing 25 of N` note.
  - Uses Forge Key-Value Storage (`@forge/kvs`) with key `pack:<site>:<projectKey>` to deduplicate repeated `generate-evidence-pack` calls for 5 minutes.
  - Retries once with a short random suffix if Confluence reports a duplicate page title, and returns a friendly `{ status: "error", reason }` object if no writable space is available or the requested `spaceKey` is missing.

## Permissions & Scopes

Declared in [`manifest.yml`](manifest.yml) using `api.asUser()`:

- `read:jira-work`: query Jira issues, fields, issue links, remote links, and site metadata for C1, C3, C4, and C5.
- `search:confluence`: run CQL searches (`label = "policy" AND type = page`) for C2.
- `read:page:confluence`: read Confluence page metadata and version timestamps for C2.
- `read:space:confluence`: look up target or accessible Confluence spaces before creating an evidence pack.
- `write:page:confluence`: create the Audit Evidence Pack page in Confluence when requested.
- `storage:app`: store 5-minute deduplication metadata in Forge Key-Value Storage (`@forge/kvs`).

## Privacy

See [PRIVACY.md](PRIVACY.md) for the full privacy policy. In brief: EvidenceDesk reads Jira and Confluence data in the user's context only to evaluate controls, sends no data to external servers, stores only evidence-pack page IDs/URLs/space keys/summary counts/timestamps in `@forge/kvs` for 5-minute deduplication, and may write a user's Jira display name (or `accountId`) into the Confluence evidence pack when C4 detects the same assignee and reporter.

## How to Install

### Option A: Developer Console Install Link

If you are evaluating this project via **Atlassian Codegeist 2026**, use the Forge installation link provided in the Devpost submission to install EvidenceDesk onto a Jira + Confluence Cloud site.

### Option B: Install from Source with Forge CLI

Prerequisites: Node.js, `@forge/cli`, and an Atlassian Cloud site with Jira, Confluence, and Rovo enabled.

```bash
npm install
npm install -g @forge/cli
forge login
forge deploy --non-interactive -e development
forge install --non-interactive --site <your-site>.atlassian.net --product jira -e development
```

## Try It

Open **Rovo Chat** on your Jira site, select **EvidenceDesk**, and try these exact prompts:

```text
Are we audit ready for project <KEY>?
```

```text
Run compliance check C1 for project <KEY>
```

```text
Generate the audit evidence pack in space <SPACE> for project <KEY>
```

## Demo Dataset

When a site has no matching Jira issues or Confluence `policy` pages for a control, EvidenceDesk deterministically reports `missing_evidence` rather than guessing or faking a pass.

To populate a sample dataset, [`scripts/seed-demo.js`](scripts/seed-demo.js) (plain Node.js, zero dependencies) uses the Jira and Confluence REST APIs to reuse or create project `PAY`, create up to 8 demo issues (a mix of assigned and unassigned `Done` issues plus an open issue), create issue links, and create 3 Confluence pages labeled `policy` in space `EO`.

- **Token handling:** Reads `SITE_URL`, `ATLASSIAN_EMAIL`, and `ATLASSIAN_API_TOKEN` exclusively from environment variables (never from files), refuses to run if any is missing, prints the creation plan, asks for `y/n` confirmation, and skips items that already exist.
- **What the script cannot do:**
  - **Backdate timestamps:** Jira Cloud does not allow setting `created` or `resolutiondate` in the past, and Confluence does not allow backdating `version.when`, so the script cannot simulate stale (>365-day) C2 policy pages or overdue (>7-day) C5 bugs.
  - **Create Confluence space `EO`:** Space `EO` must already exist and be writable by your user.
  - **Guarantee `Change` issue type:** Falls back to `Task` if `Change` is not enabled in `PAY`'s issue type scheme.
  - **Use a second user account:** Uses your single authenticated account for reporter and assigned issues.
  - **Force Jira `resolution`:** Setting `resolution` on `Done` depends on the project's workflow configuration.

## MCP & How to Connect an MCP Client

MCP verification status (Preview): the three actions are exposed through a rovo:mcp module. External exposure is enabled per installation in Atlassian Administration (Apps > Sites > Connected apps). The endpoint https://mcp.atlassian.com/forge/<appId> answers an unauthenticated request with 401 and a WWW-Authenticate header (OAuth required). An external MCP client (VS Code with GitHub Copilot, Agent mode) connected after Atlassian sign-in and ran the run-audit tool for project PAY successfully; the call was recorded in the Forge logs.

### Connect an MCP client

1. In VS Code, open the Command Palette and run `MCP: Add Server`.
2. Choose `HTTP`.
3. Paste the endpoint URL: `https://mcp.atlassian.com/forge/6e91cdf2-96d1-48a2-ac13-4eace341769d`.
4. Sign in with Atlassian when prompted.
5. Open GitHub Copilot in **Agent** mode and invoke the EvidenceDesk MCP tools.

## Known Limitations

- **Preview features:** `rovo:mcp` and external MCP client access are Forge Preview capabilities and require external exposure to be enabled per installation by a site admin in Atlassian Administration.
- **Two agent entries per install:** Depending on site configuration and installed environments, installations that declare both `rovo:agent` and `rovo:mcp` can display two agent entries in the site experience.
- **User-scoped permissions:** All Atlassian API calls use `api.asUser()`, so audit results and Confluence page creation depend on the invoking user's Jira and Confluence permissions.
- **Evaluation and display caps:** Jira queries evaluate at most 300 issues per control (`DEFAULT_MAX_PAGES = 3` x `PAGE_SIZE = 100`), C3 checks at most 50 remote-link endpoints, and Confluence evidence-pack tables show up to 25 rows per control.
- **Deterministic checks only:** Controls are fixed in code (`C1`–`C5`); Rovo only invokes the actions and explains the structured JSON results.

## Testing

Run the unit test suite (Node's built-in `node --test` runner with mocked `@forge/api` and `@forge/kvs`):

```bash
npm test
```

Inspect runtime logs on a deployed environment with:

```bash
forge logs -e development
```

## Hackathon & License

Built for **Atlassian Codegeist 2026** — Category: **Apps for Specialized Industries**.

Licensed under [MIT](LICENSE).
