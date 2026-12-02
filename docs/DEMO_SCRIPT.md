# EvidenceDesk Demo Video Script (4:30)

## Pre-Recording Checklist

- [ ] Deploy the latest code (`forge deploy --non-interactive -e development` or `production`) and ensure it is installed on your Jira + Confluence Cloud site.
- [ ] Verify the `PAY` demo project contains issues producing **2 passes, 2 fails, and 1 `missing_evidence`** (for example: C1 failing on unassigned Done issues, C2 passing on recent `policy` pages in space `EO`, C3 failing on unlinked Done Task/Story issues, C4 passing or `missing_evidence` depending on `Change` issues, C5 `missing_evidence` or passing).
- [ ] Confirm Confluence space `EO` exists and is writable by the recording user, and clear/wait past the 5-minute KVS dedupe window before recording `generate-evidence-pack`.
- [ ] Verify external MCP exposure is enabled in **Atlassian Administration > Apps > Sites > Connected apps** for EvidenceDesk, and VS Code has the HTTP MCP server added and signed in.
- [ ] Close unrelated browser tabs, hide personal notifications/emails, and set browser zoom to 110%–125% for readability.
- [ ] Keep `manifest.yml` and `src/controls/registry.js` open in an editor tab for the 20-second architecture walkthrough.

---

## Script & Shot List

### 0:00 – 0:30 | The Problem: Audit Evidence Is Manual (0:30)
**On screen:**
- Start on the Jira `PAY` project board showing Done issues, then briefly switch to Confluence space `EO`.

**Say:**
> "Every SOC 2 or ISO 27001 audit starts the same way: hours spent digging through Jira tickets and Confluence pages by hand—checking whether Done issues have assignees and resolutions, whether policies were reviewed in the last year, and whether changes link back to work items. One missed field or stale policy slows down the whole audit.
>
> That's why we built **EvidenceDesk**—a deterministic compliance evidence assistant built on Atlassian Forge, Rovo, and Forge MCP."

---

### 0:30 – 1:30 | Agent Run on Project `PAY` (2 Pass, 2 Fail, 1 Missing Evidence) (1:00)
**On screen:**
- Open **Rovo Chat** inside Jira, select the **EvidenceDesk** agent.
- Type and send: `Are we audit ready for project PAY?`
- Wait for `run-audit` to return the structured summary showing 2 passes, 2 fails, and 1 `missing_evidence`.

**Say:**
> "Let's ask EvidenceDesk directly in Rovo Chat: *'Are we audit ready for project PAY?'*
>
> Instead of letting an LLM guess compliance status, the Rovo agent invokes our `run-audit` Forge action. Under the hood, EvidenceDesk runs five deterministic controls—C1 through C5—in parallel with per-control error isolation and a 12-second timeout budget.
>
> Here is the live result for project `PAY`: two controls pass, two controls fail, and one reports `missing_evidence` because there is no matching data—never a fabricated pass."

---

### 1:30 – 2:10 | Drill Into a Failing Control with Issue Links (0:40)
**On screen:**
- Scroll to the failing control details in the Rovo Chat response (for example, C1 or C3).
- Click one of the failing Jira issue links (e.g., `PAY-2`) to open the ticket in Jira and show the missing field or missing link.

**Say:**
> "Look at how actionable the failures are. For C1—Done issues with assignee and resolution—EvidenceDesk returns the exact failing issue keys, the deterministic failure reason, and clickable Jira links.
>
> If we click straight into `PAY-2`, we can confirm right in Jira that this Done issue is missing its assignee. EvidenceDesk only reports facts returned by the code."

---

### 2:10 – 3:05 | Generate & Open the Confluence Evidence Pack (0:55)
**On screen:**
- Return to Rovo Chat and send: `Generate the audit evidence pack in space EO for project PAY`
- When `generate-evidence-pack` completes, click the returned Confluence `pageUrl`.
- Scroll through the generated **Audit Evidence Pack** page: Executive Summary table, pass/fail counts, per-control sections, and failure/evidence tables.

**Say:**
> "Now let's turn those audit results into an auditor-ready artifact. I'll ask EvidenceDesk: *'Generate the audit evidence pack in space EO for project PAY.'*
>
> The `generate-evidence-pack` action runs the full audit, formats an XHTML storage-format report, escapes all text safely, caps each control table at 25 rows with a full count note, and publishes a timestamped page in Confluence—with 5-minute deduplication backed by `@forge/kvs` so accidental retries don't spam your space.
>
> Clicking the returned link opens the Audit Evidence Pack page directly in Confluence, complete with the executive summary and clickable links for every control."

---

### 3:05 – 3:50 | External MCP Call from VS Code (0:45)
**On screen:**
- Switch to **VS Code**. Briefly show the configured HTTP MCP server (`https://mcp.atlassian.com/forge/6e91cdf2-96d1-48a2-ac13-4eace341769d`) or GitHub Copilot in **Agent** mode.
- Prompt Copilot Agent mode to run EvidenceDesk's `run-audit` tool for project `PAY`.
- Show the structured tool output returned inside VS Code.

**Say:**
> "EvidenceDesk isn't limited to Rovo Chat. Because `manifest.yml` exposes our three actions through a `rovo:mcp` module, the same compliance checks are available over Atlassian's Forge MCP endpoint using OAuth sign-in.
>
> Here in VS Code, after adding the HTTP MCP server and signing in with Atlassian, GitHub Copilot in Agent mode invokes `run-audit` for project `PAY` and receives the exact same deterministic compliance JSON—authorized under my Atlassian user permissions."

---

### 3:50 – 4:10 | Architecture in 20 Seconds (0:20)
**On screen:**
- Briefly show `manifest.yml` (`app.rovo`, `rovo:agent`, `rovo:mcp`, `action`, `permissions.scopes`) and `src/controls/registry.js` side by side.

**Say:**
> "In twenty seconds, here is the architecture: one `manifest.yml` wires up `rovo:agent`, `rovo:mcp`, and three Forge actions backed by modular controls in `src/controls/`. Everything runs `api.asUser()` with six minimal Jira, Confluence, and `@forge/kvs` scopes—and zero external servers."

---

### 4:10 – 4:30 | Impact & What's Next (0:20)
**On screen:**
- Return to the Confluence Audit Evidence Pack page or project README summary.

**Say:**
> "EvidenceDesk cuts hours of manual audit sampling down to seconds, keeps every control deterministic and verifiable, and meets teams both inside Jira/Confluence and in MCP-enabled developer tools.
>
> Next, we plan to expand control coverage, add configurable control thresholds, and explore Teamwork Graph integration. Thanks for watching!"
