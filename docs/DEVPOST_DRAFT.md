# EvidenceDesk — Devpost Submission Draft

## Project Name
EvidenceDesk

## Tagline
Deterministic compliance checks and audit evidence packs for Jira and Confluence, available through Rovo Chat and the Forge MCP server.

## Category
Apps for Specialized Industries

## Bonus Prizes
- Best Agents - Rovo/Assignable agents: EvidenceDesk is a Forge app with a rovo:agent module whose actions (check-control, run-audit, generate-evidence-pack) are deterministic functions the agent calls.
- Best app with Atlassian MCP: the same three actions are exposed through a rovo:mcp module (Preview). We connected VS Code (GitHub Copilot, Agent mode) to the app's Forge MCP endpoint, signed in with Atlassian OAuth, and ran run-audit on a Jira project successfully.

## The Problem and Who It Is For
Preparing for audits such as SOC 2 or ISO 27001 means proving that controls were followed, and teams spend days clicking through Jira tickets and Confluence pages to collect that proof. EvidenceDesk is built for security, compliance and engineering leads in regulated industries such as fintech, where changes need an owner, a resolution, traceability and a second pair of eyes. It answers "are we audit ready?" in seconds, with a link to the evidence for every result.

## What It Does
EvidenceDesk automates compliance evidence collection across Jira and Confluence by pairing conversational AI interfaces (**Rovo Chat** and **Forge MCP**) with deterministic Node.js compliance controls running on Atlassian Forge.

Instead of letting an LLM guess whether a project is audit-ready, EvidenceDesk executes five fixed controls (**C1–C5**) against live Jira and Confluence REST APIs in the invoking user's context (`api.asUser()`):

- **C1 — Done issues have assignee and resolution:** Verifies every Jira issue in `statusCategory = Done` has an `assignee` and a `resolution`.
- **C2 — Policy review freshness:** Queries Confluence pages labeled `policy` (`label = "policy" AND type = page`) and verifies their latest `content.version.when` timestamp is within 365 days; pages with a missing version date (`Latest version date is missing`), an unparseable date (`unparseable date`), or an age over 365 days are reported as failures.
- **C3 — Traceability links:** Verifies Done `Change`, `Task`, and `Story` Jira issues have at least one Jira issue link or remote link, explicitly flagging remote-link API failures as unverifiable rather than falsely reporting missing links.
- **C4 — Segregation of duties:** Verifies assigned Done `Change` issues have distinct `assignee` and `reporter` `accountId` values.
- **C5 — Bug resolution timeliness:** Verifies resolved `Highest` or `Critical` `Bug` issues were resolved within 7 days of creation (unparseable dates fail).

Users can:
1. Check a single control (`check-control`), optionally scoped to a Jira `projectKey`.
2. Run all five controls in parallel (`run-audit`) with per-control error isolation and a 12-second timeout budget.
3. Publish a formatted **Audit Evidence Pack** page in Confluence (`generate-evidence-pack`) with an executive summary, per-control sections, clickable links, and 5-minute deduplication backed by Forge Key-Value Storage (`@forge/kvs`).

---

## How We Built It
- **Platform & Runtime:** Built on Atlassian Forge (`nodejs24.x`) using `@forge/api` and `@forge/kvs`.
- **Manifest & AI Surfaces (`manifest.yml`):**
  - Configured `app.rovo` metadata (`tag`, `description`, `keywords`).
  - Defined a `rovo:agent` (`EvidenceDesk`) with strict grounding instructions so it invokes actions once and quotes structured JSON without inventing keys, users, dates, or URLs.
  - Defined a `rovo:mcp` module (`evidencedesk-mcp`) exposing the same three `action` modules (`check-control`, `run-audit`, `generate-evidence-pack`) as MCP tools.
- **Modular Controls (`src/controls/`):** Implemented each control in its own module registered in `src/controls/registry.js`, sharing paginated Jira JQL search (`src/controls/jira-client.js`), normalized `ControlResult` output (`src/controls/types.js`), and error sanitization (`sanitizeErrorReason`) so responses never leak stack traces, tokens, or raw API bodies.
- **Audit Orchestrator & Evidence Pack (`src/audit.js`, `src/evidence-pack.js`):**
  - `executeAudit` runs all controls concurrently with `Promise.race` 12s per-control timeouts and clean error handling for invalid `projectKey` inputs.
  - `createEvidencePackPage` builds escaped Confluence XHTML storage bodies (capping tables at 25 rows with a `showing 25 of N` note), retries duplicate titles with a short suffix, and uses `@forge/kvs` (`pack:<site>:<projectKey>`) for 5-minute deduplication.
- **Testing & Seed Tooling:** Added a 39-test unit suite using Node's built-in `node --test` runner with mocked `@forge/api` and `@forge/kvs`, plus a zero-dependency demo seed script (`scripts/seed-demo.js`).

---

## How It Meets the Main Technology Requirement
EvidenceDesk is built natively on the **Atlassian Forge** Cloud platform (`nodejs24.x` runtime) and integrates directly with:

- **Jira Cloud REST API v3:** Searches issues via `POST /rest/api/3/search/jql` with `nextPageToken` pagination, reads issue remote links via `GET /rest/api/3/issue/{issueKey}/remotelink`, and resolves site URLs via `GET /rest/api/3/serverInfo`.
- **Confluence Cloud REST API (v1 CQL & v2):** Queries labeled policy pages via `GET /wiki/rest/api/search`, resolves spaces via `GET /wiki/api/v2/spaces`, and creates Audit Evidence Pack pages via `POST /wiki/api/v2/pages`.
- **Atlassian Rovo (`rovo:agent` & `action`):** Integrates a grounded Rovo compliance assistant backed by deterministic Forge action functions.
- **Atlassian Forge MCP (`rovo:mcp`):** Exposes all three compliance actions to external OAuth-authenticated MCP clients (verified in VS Code GitHub Copilot Agent mode via `https://mcp.atlassian.com/forge/<appId>`).
- **Forge Key-Value Storage (`@forge/kvs`):** Stores 5-minute deduplication metadata (`pack:<site>:<projectKey>`) in `storage:app` without sending data to any external servers. The app uses no external servers; all data stays inside Atlassian.

---

## How to Test
1. Install EvidenceDesk on a Jira + Confluence site with the installation link in the submission form (choose both products). Installing in both products shows two EvidenceDesk agent entries, one per product; both run the same actions.
2. Open Ask Rovo, choose EvidenceDesk, and send: "Are we audit ready for project <KEY>?" using the key of any Jira project.
3. To generate the Confluence page, send: "Generate the audit evidence pack in space <SPACE> for project <KEY>" and confirm the action when Rovo asks.
4. A control reports missing_evidence when the project has nothing to check. For a quick demo dataset, create a few Done issues (some unassigned, one Change issue assigned to its reporter) and a Confluence page labelled "policy". Our demo video shows the full flow on such a dataset.
Results depend on the invoking user's permissions, and each control reads up to 300 issues.

---

## Challenges We Ran Into
- **Preventing AI hallucination on audit checks:** Ensuring Rovo never fabricates compliance status when data is missing required introducing an explicit `missing_evidence` status and strict agent prompt rules.
- **Distinguishing missing links from API failures:** In C3, treating failed `/remotelink` requests as `false` would falsely accuse compliant issues of missing links; we refactored C3 to track unverifiable items separately and escalate status to `error` (or `fail` with an unverifiable count).
- **Safe error boundaries and idempotency:** Wrapping all three action handlers with `sanitizeErrorReason` and friendly error objects ensured missing Confluence spaces, invalid `projectKey` inputs, or upstream 500s return concise reasons instead of uncaught exceptions, raw payloads, or duplicate pages.
- **Preview MCP verification:** Confirming external MCP access required enabling per-installation exposure in Atlassian Administration and verifying OAuth sign-in end-to-end from VS Code.

---

## What We Learned
- Combining deterministic Forge code for evaluation with Rovo for natural-language interaction and formatting gives auditors both strict repeatability and conversational speed.
- Reusing the exact same `action` handlers across both `rovo:agent` and `rovo:mcp` keeps behavior identical whether a user runs checks in Jira Rovo Chat or an external IDE over MCP.
- Explicitly modeling `missing_evidence` and `error` alongside `pass` and `fail` makes compliance tooling trustworthy.

---

## What's Next
- Additional deterministic controls (such as branch/PR review checks or broader Confluence space coverage).
- Configurable control thresholds and project-level policy configuration.
- Teamwork Graph integration for richer cross-product compliance relationships.
