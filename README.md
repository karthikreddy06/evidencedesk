# EvidenceDesk

A deterministic compliance evidence assistant for Jira, powered by Atlassian Forge and Rovo.

## Problem

Audit evidence collection across Jira, Confluence, and Bitbucket is manual, time-consuming, and error-prone. Teams often spend hours sampling tickets, checking fields, and assembling links for SOC 2 and ISO 27001 audits.

## What It Does

EvidenceDesk pairs an Atlassian Rovo agent with deterministic Forge action handlers:

- The Rovo agent invokes the `check-control` Forge action rather than guessing compliance status.
- Each control evaluates live product data in code and returns a structured result containing:
  - `status`: `pass`, `fail`, `missing_evidence`, or `error`
  - `checked`: number of items evaluated
  - `reason`: deterministic summary of the outcome
  - `failures`: non-compliant items with issue keys, reasons, and direct URLs
  - `evidence`: evaluated items with clickable evidence links
- The Rovo agent explains the structured result in plain language with issue links, without inventing data.

## Controls

### Implemented

Registered in [`src/controls/registry.js`](src/controls/registry.js):

- **C1** ([`src/controls/c1-done-assignee-resolution.js`](src/controls/c1-done-assignee-resolution.js)): Every Jira issue in `statusCategory = Done` has an assignee and a resolution.
- **C2** ([`src/controls/c2-policy-review-date.js`](src/controls/c2-policy-review-date.js)): Confluence pages labeled `policy` (queried via CQL `label = "policy" AND type = page`) have a latest version date within 365 days.
- **C3** ([`src/controls/c3-traceability.js`](src/controls/c3-traceability.js)): Done Jira issues of type `Change`, `Task`, or `Story` have at least one issue link or remote link.
- **C4** ([`src/controls/c4-segregation-of-duties.js`](src/controls/c4-segregation-of-duties.js)): Assigned Done Jira issues of type `Change` have distinct assignee and reporter accounts.
- **C5** ([`src/controls/c5-timeliness.js`](src/controls/c5-timeliness.js)): Resolved Jira `Bug` issues with priority `Highest` or `Critical` are resolved within 7 days.

### Implemented Features

- Single-control compliance check (`check-control`)
- Full parallel compliance audit (`run-audit`) with per-control error isolation and 12s per-control timeout
- Timestamped Confluence Audit Evidence Pack page generation (`generate-evidence-pack`) with 5-minute deduplication
- `rovo:mcp` module (`evidencedesk-mcp`) declared in `manifest.yml` for `check-control`, `run-audit`, and `generate-evidence-pack` (Preview; see MCP section below)

### Planned

- Teamwork Graph write-back

## MCP

MCP verification status (Preview): the three actions are exposed through a rovo:mcp module. External exposure is enabled per installation in Atlassian Administration (Apps > Sites > Connected apps). The endpoint https://mcp.atlassian.com/forge/<appId> answers an unauthenticated request with 401 and a WWW-Authenticate header (OAuth required). An external MCP client (VS Code with GitHub Copilot, Agent mode) connected after Atlassian sign-in and ran the run-audit tool for project PAY successfully; the call was recorded in the Forge logs.

### Connect an MCP client

1. In VS Code, open the Command Palette and run `MCP: Add Server`.
2. Choose `HTTP`.
3. Paste the endpoint URL: `https://mcp.atlassian.com/forge/6e91cdf2-96d1-48a2-ac13-4eace341769d`.
4. Sign in with Atlassian when prompted.
5. Open GitHub Copilot in **Agent** mode and invoke the EvidenceDesk MCP tools.

## Architecture

- **Forge app** (`manifest.yml`):
  - `rovo:agent` module (`EvidenceDesk`) with instructions to call `check-control` for single controls, `run-audit` for full audit readiness checks, or `generate-evidence-pack` to publish a Confluence evidence pack
  - `action` modules: `check-control` (`checkControl`), `run-audit` (`runAudit`), and `generate-evidence-pack` (`generateEvidencePack`) in `src/index.js`
  - Shared audit runner (`src/audit.js`) and Confluence evidence pack builder (`src/evidence-pack.js`)
  - Minimal scopes: `read:jira-work`, `search:confluence`, `read:page:confluence`, `read:space:confluence`, `write:page:confluence`, `storage:app`
- **Modular controls** (`src/controls/`):
  - `src/controls/types.js`: shared result shape (`ControlResult`) and `buildControlResult` helper
  - `src/controls/jira-client.js`: shared Jira REST API v3 search/pagination and site URL helper
  - `src/controls/registry.js`: control lookup registry (`getControl`, `listControlIds`, `listControls`)
  - One file per control under `src/controls/` (`C1`–`C5`)

## Tech

- Atlassian Forge (`@forge/api`, `@forge/kvs`)
- Atlassian Rovo (`rovo:agent`)
- Jira Cloud REST API v3 (`/rest/api/3/search/jql`, `/rest/api/3/serverInfo`, `/rest/api/3/issue/{key}/remotelink`)
- Confluence Cloud REST API (`/wiki/rest/api/search` CQL, `/wiki/api/v2/spaces`, `/wiki/api/v2/pages`)
- Node.js

## Setup

Prerequisites: Node.js and an Atlassian Cloud site with Jira and Rovo enabled.

```bash
# 1. Install dependencies
npm install

# 2. Install Forge CLI and log in
npm install -g @forge/cli
forge login

# 3. Deploy and install to your Jira site
forge deploy -e development
forge install --site <your-site>.atlassian.net --product jira -e development
```

## How to Test

Run the local unit tests (using Node's built-in test runner with mocked Atlassian APIs):

```bash
npm test
```

On a deployed Jira site, open Rovo Chat, select the **EvidenceDesk** agent, and send:

```text
Run compliance check C1 on Jira Done issues
```

You can inspect function logs with:

```bash
forge logs -e development
```

## Demo Data Seed Script

`scripts/seed-demo.js` seeds a small demo dataset on your Atlassian Cloud site (project `PAY` with 8 issues, issue links, and 3 Confluence pages labeled `policy` in space `EO`) using `SITE_URL`, `ATLASSIAN_EMAIL`, and `ATLASSIAN_API_TOKEN` environment variables.

**What the script cannot do:**

- **Backdate timestamps:** Jira Cloud does not allow setting `created` or `resolutiondate` in the past, and Confluence does not allow backdating `version.when`. As a result, the script cannot simulate stale (>365-day) policy pages for C2 or overdue (>7-day) bugs for C5.
- **Create Confluence space `EO`:** Space `EO` must already exist and be writable by your user.
- **Guarantee `Change` issue type:** If `Change` is not enabled in the `PAY` project's issue type scheme, the script falls back to `Task`.
- **Use a second user account:** All created issues have your authenticated account as reporter, and assigned issues are assigned to that same account.
- **Force Jira `resolution`:** Whether transitioning an issue to `Done` sets a `resolution` depends on the project's Jira workflow configuration.

## Hackathon

Built for **Atlassian Codegeist 2026** — Category: **Apps for Specialized Industries**.

## License

[MIT](LICENSE)
