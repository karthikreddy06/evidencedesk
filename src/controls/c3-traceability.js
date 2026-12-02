import api, { route } from '@forge/api';
import { getSiteBaseUrl, normalizeProjectKey, scopeJql, searchJiraIssues } from './jira-client.js';
import { buildControlResult, sanitizeErrorReason } from './types.js';

const TITLE = 'Done Change, Task, and Story issues have traceability links';
const TARGET_ISSUE_TYPES = new Set(['Change', 'Task', 'Story']);
const MAX_REMOTE_LINK_CALLS = 50;
const REMOTE_LINK_BATCH_SIZE = 10;

/**
 * Checks whether a Jira issue has at least one remote link.
 * Distinguishes a verified absence of links from an HTTP/network failure.
 *
 * @param {string} issueKey
 * @returns {Promise<{ ok: true, linked: boolean } | { ok: false, error: string }>}
 */
async function checkRemoteLink(issueKey) {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`);
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const links = await res.json();
    return { ok: true, linked: Array.isArray(links) && links.length > 0 };
  } catch (err) {
    return { ok: false, error: sanitizeErrorReason(err, 'request failed') };
  }
}

/**
 * C3: Done issues of type Change, Task, or Story must have at least one
 * issue link or remote link.
 */
export const controlC3 = {
  id: 'C3',
  title: TITLE,
  description: 'Done Change, Task, and Story issues must have at least one issue link or remote link.',

  /**
   * @param {object} [context]
   * @returns {Promise<import('./types.js').ControlResult>}
   */
  async run(context) {
    const projectKey = normalizeProjectKey(context?.projectKey);
    const jql = scopeJql('statusCategory = Done', projectKey);

    const [baseUrl, searchResult] = await Promise.all([
      getSiteBaseUrl(context),
      searchJiraIssues(jql, ['summary', 'issuetype', 'issuelinks']),
    ]);

    if (searchResult.jqlError) {
      return buildControlResult({
        controlId: 'C3',
        title: TITLE,
        status: 'missing_evidence',
        checked: 0,
        reason: `Unable to query Jira issues on this site: ${searchResult.jqlError}`,
        failures: [],
        evidence: [],
      });
    }

    const matchingIssues = searchResult.issues.filter((issue) =>
      TARGET_ISSUE_TYPES.has(issue.fields?.issuetype?.name)
    );

    if (matchingIssues.length === 0) {
      return buildControlResult({
        controlId: 'C3',
        title: TITLE,
        status: 'missing_evidence',
        checked: 0,
        reason: 'No Done issues of type Change, Task, or Story found.',
        failures: [],
        evidence: [],
      });
    }

    const needsRemoteCheck = matchingIssues.filter(
      (issue) => !Array.isArray(issue.fields?.issuelinks) || issue.fields.issuelinks.length === 0
    );

    const toCheckRemote = needsRemoteCheck.slice(0, MAX_REMOTE_LINK_CALLS);
    const skippedRemoteCount = Math.max(0, needsRemoteCheck.length - toCheckRemote.length);
    const remoteLinkMap = new Map();

    for (let i = 0; i < toCheckRemote.length; i += REMOTE_LINK_BATCH_SIZE) {
      const batch = toCheckRemote.slice(i, i + REMOTE_LINK_BATCH_SIZE);
      const batchResults = await Promise.all(
        batch.map(async (issue) => [issue.key, await checkRemoteLink(issue.key)])
      );
      for (const [key, remoteResult] of batchResults) {
        remoteLinkMap.set(key, remoteResult);
      }
    }

    const failures = [];
    const evidence = [];
    let unverifiableCount = 0;

    for (const issue of matchingIssues) {
      const key = issue.key;
      const fields = issue.fields || {};
      const url = baseUrl ? `${baseUrl}/browse/${key}` : key;
      const issueLinks = Array.isArray(fields.issuelinks) ? fields.issuelinks : [];
      const hasJiraLink = issueLinks.length > 0;
      const wasRemoteChecked = remoteLinkMap.has(key);
      const remoteResult = wasRemoteChecked ? remoteLinkMap.get(key) : null;

      let statusSuffix = '';
      if (!hasJiraLink && wasRemoteChecked) {
        if (!remoteResult.ok) {
          unverifiableCount += 1;
          statusSuffix = ` (could not verify remote links: ${remoteResult.error})`;
        } else if (!remoteResult.linked) {
          failures.push({
            issueKey: key,
            reason: `${fields.issuetype?.name || 'Issue'} has no issue links or remote links`,
            url,
          });
        }
      } else if (!hasJiraLink && !wasRemoteChecked) {
        statusSuffix = ' (remote-link check skipped: cap reached)';
      }

      evidence.push({
        issueKey: key,
        url,
        summary: `${fields.issuetype?.name || 'Issue'}: ${fields.summary || ''}${statusSuffix}`,
      });
    }

    let status = 'pass';
    let baseReason = `All ${matchingIssues.length} Done Change/Task/Story issue(s) have at least one issue or remote link.`;
    if (failures.length > 0) {
      status = 'fail';
      baseReason = `${failures.length} of ${matchingIssues.length} Done Change/Task/Story issue(s) have no issue or remote links.`;
    } else if (unverifiableCount > 0) {
      status = 'error';
      baseReason = `${unverifiableCount} of ${matchingIssues.length} Done Change/Task/Story issue(s) could not be verified due to remote-link request errors.`;
    }

    const unverifiableNote =
      failures.length > 0 && unverifiableCount > 0
        ? ` (${unverifiableCount} issue(s) could not be verified due to remote-link request errors.)`
        : '';
    const capNote = searchResult.truncated
      ? ` (Safety cap of ${searchResult.cap} issues reached; remaining issues were not evaluated.)`
      : '';
    const remoteCapNote =
      skippedRemoteCount > 0
        ? ` (${skippedRemoteCount} issue(s) without Jira issue links were skipped after hitting the ${MAX_REMOTE_LINK_CALLS}-call remote-link cap.)`
        : '';

    return buildControlResult({
      controlId: 'C3',
      title: TITLE,
      status,
      checked: matchingIssues.length,
      reason: `${baseReason}${unverifiableNote}${capNote}${remoteCapNote}`,
      failures,
      evidence,
    });
  },
};
