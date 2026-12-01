# EvidenceDesk Privacy Policy

**Last updated:** 2026-12-01

## Data Access and Processing

EvidenceDesk reads Jira issue data and Confluence page metadata through Atlassian APIs using the permissions listed in the app manifest (`read:jira-work`, `search:confluence`, `read:page:confluence`, `read:space:confluence`, `write:page:confluence`, and `storage:app`), only to compute compliance control results.

All Atlassian API calls run in the user's context (`api.asUser()`).

## Data Written to Confluence

On the user's request, EvidenceDesk creates an **Audit Evidence Pack** page in Confluence containing:

- An executive summary (generation timestamp, site URL, Jira project scope, Confluence space key, and pass/fail/missing_evidence/error counts).
- Per-control results (control ID, title, status, checked count, summary reason, and up to 25 failure or evidence rows with item links and details).

**Personal data notice:** When control **C4** (Segregation of duties on Done Change issues) detects a failure where a Done `Change` issue has the same assignee and reporter, the failure details written into the Confluence Audit Evidence Pack page include that user's Jira display name (or Jira `accountId` if the display name is not available).

## Data Stored in Forge Storage

EvidenceDesk stores only the following metadata in Atlassian Forge Key-Value Storage (`@forge/kvs`), for 5-minute deduplication of evidence-pack page creation, and nothing else:

- **Key:** `pack:<site>:<projectKey>` (truncated to 450 characters)
- **Value fields:** `pageUrl`, `pageId`, `spaceKey`, `summary` (`pass`, `fail`, `missing_evidence`, and `error` counts), and `createdAtMs` (epoch timestamp in milliseconds)

No user names, email addresses, account IDs, or other personal data are stored in Forge storage.

## External Network Calls

EvidenceDesk sends no data to external servers. It communicates only with Atlassian Jira and Confluence APIs and Atlassian Forge storage.

## Contact

For questions or privacy concerns, please open an issue at:
https://github.com/karthikreddy06/evidencedesk/issues
