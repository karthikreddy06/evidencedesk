import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import api from '@forge/api';

import { CONTROL_TIMEOUT_MS, runControlWithBudget } from '../src/audit.js';
import { controlC1 } from '../src/controls/c1-done-assignee-resolution.js';
import { controlC2 } from '../src/controls/c2-policy-review-date.js';
import { controlC3 } from '../src/controls/c3-traceability.js';
import { controlC4 } from '../src/controls/c4-segregation-of-duties.js';
import { controlC5 } from '../src/controls/c5-timeliness.js';

/**
 * Creates a minimal Response-like object for mocked Forge API calls.
 *
 * @param {number} status
 * @param {unknown} body
 * @returns {{ ok: boolean, status: number, statusText: string, json: () => Promise<unknown>, text: () => Promise<string> }}
 */
function makeResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status >= 200 && status < 300 ? 'OK' : 'Error',
    async json() {
      return body;
    },
    async text() {
      return typeof body === 'string' ? body : JSON.stringify(body);
    },
  };
}

/**
 * Extracts a string path from a Forge route object or string.
 *
 * @param {unknown} routeArg
 * @returns {string}
 */
function routeToString(routeArg) {
  if (typeof routeArg === 'string') {
    return routeArg;
  }
  if (routeArg && typeof routeArg === 'object' && typeof routeArg.value_ === 'string') {
    return routeArg.value_;
  }
  return String(routeArg ?? '');
}

const CONTEXT = { siteUrl: 'https://example.atlassian.net', projectKey: 'PAY' };

afterEach(() => {
  mock.restoreAll();
  mock.timers.reset();
});

describe('C1: Done issues have assignee and resolution', () => {
  it('passes when all Done issues have assignee and resolution', async () => {
    mock.method(api, 'asUser', () => ({
      requestJira: async () =>
        makeResponse(200, {
          isLast: true,
          issues: [
            {
              key: 'PAY-1',
              fields: {
                summary: 'Complete payroll',
                assignee: { displayName: 'Alice' },
                resolution: { name: 'Done' },
              },
            },
          ],
        }),
    }));

    const result = await controlC1.run(CONTEXT);
    assert.equal(result.controlId, 'C1');
    assert.equal(result.status, 'pass');
    assert.equal(result.checked, 1);
    assert.equal(result.failures.length, 0);
    assert.equal(result.evidence[0].url, 'https://example.atlassian.net/browse/PAY-1');
  });

  it('fails when a Done issue is missing assignee or resolution', async () => {
    mock.method(api, 'asUser', () => ({
      requestJira: async () =>
        makeResponse(200, {
          isLast: true,
          issues: [
            {
              key: 'PAY-2',
              fields: {
                summary: 'Unassigned task',
                assignee: null,
                resolution: null,
              },
            },
          ],
        }),
    }));

    const result = await controlC1.run(CONTEXT);
    assert.equal(result.status, 'fail');
    assert.equal(result.checked, 1);
    assert.equal(result.failures.length, 1);
    assert.equal(result.failures[0].issueKey, 'PAY-2');
    assert.match(result.failures[0].reason, /Missing assignee and resolution/);
  });

  it('returns missing_evidence when no Done issues exist', async () => {
    mock.method(api, 'asUser', () => ({
      requestJira: async () => makeResponse(200, { isLast: true, issues: [] }),
    }));

    const result = await controlC1.run(CONTEXT);
    assert.equal(result.status, 'missing_evidence');
    assert.equal(result.checked, 0);
  });

  it('returns error status via budget runner on Jira 500 error', async () => {
    mock.method(api, 'asUser', () => ({
      requestJira: async () => makeResponse(500, 'Internal Server Error'),
    }));

    const result = await runControlWithBudget(controlC1, CONTEXT);
    assert.equal(result.controlId, 'C1');
    assert.equal(result.status, 'error');
    assert.match(result.reason, /Jira search failed \(500\)/);
  });

  it('returns timed out error when exceeding time budget', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    mock.method(api, 'asUser', () => ({
      requestJira: () => new Promise(() => {}),
    }));

    const pending = runControlWithBudget(controlC1, CONTEXT);
    mock.timers.tick(CONTROL_TIMEOUT_MS);
    const result = await pending;

    assert.equal(result.controlId, 'C1');
    assert.equal(result.status, 'error');
    assert.equal(result.reason, 'timed out after 12s');
  });
});

describe('C2: Confluence policy pages reviewed within 365 days', () => {
  it('passes when all policy pages were updated within 365 days', async () => {
    const recentIso = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    mock.method(api, 'asUser', () => ({
      requestConfluence: async () =>
        makeResponse(200, {
          _links: { base: 'https://example.atlassian.net/wiki' },
          results: [
            {
              content: {
                id: '101',
                title: 'Access Control Policy',
                status: 'current',
                version: { when: recentIso },
                _links: { webui: '/spaces/EO/pages/101' },
              },
            },
          ],
        }),
    }));

    const result = await controlC2.run(CONTEXT);
    assert.equal(result.controlId, 'C2');
    assert.equal(result.status, 'pass');
    assert.equal(result.checked, 1);
    assert.equal(result.failures.length, 0);
  });

  it('fails when a policy page is older than 365 days', async () => {
    const staleIso = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000).toISOString();
    mock.method(api, 'asUser', () => ({
      requestConfluence: async () =>
        makeResponse(200, {
          _links: { base: 'https://example.atlassian.net/wiki' },
          results: [
            {
              content: {
                id: '102',
                title: 'Old Security Policy',
                status: 'current',
                version: { when: staleIso },
                _links: { webui: '/spaces/EO/pages/102' },
              },
            },
          ],
        }),
    }));

    const result = await controlC2.run(CONTEXT);
    assert.equal(result.status, 'fail');
    assert.equal(result.failures.length, 1);
    assert.equal(result.failures[0].pageTitle, 'Old Security Policy');
  });

  it('fails with "unparseable date" when version date is invalid', async () => {
    mock.method(api, 'asUser', () => ({
      requestConfluence: async () =>
        makeResponse(200, {
          _links: { base: 'https://example.atlassian.net/wiki' },
          results: [
            {
              content: {
                id: '103',
                title: 'Corrupt Date Policy',
                status: 'current',
                version: { when: 'not-a-date' },
                _links: { webui: '/spaces/EO/pages/103' },
              },
            },
          ],
        }),
    }));

    const result = await controlC2.run(CONTEXT);
    assert.equal(result.status, 'fail');
    assert.equal(result.failures.length, 1);
    assert.equal(result.failures[0].reason, 'unparseable date');
  });

  it('returns missing_evidence when no policy pages exist', async () => {
    mock.method(api, 'asUser', () => ({
      requestConfluence: async () => makeResponse(200, { results: [] }),
    }));

    const result = await controlC2.run(CONTEXT);
    assert.equal(result.status, 'missing_evidence');
    assert.equal(result.checked, 0);
  });

  it('returns error status via budget runner on Confluence 500 error', async () => {
    mock.method(api, 'asUser', () => ({
      requestConfluence: async () => makeResponse(500, 'Confluence unavailable'),
    }));

    const result = await runControlWithBudget(controlC2, CONTEXT);
    assert.equal(result.controlId, 'C2');
    assert.equal(result.status, 'error');
    assert.match(result.reason, /Confluence CQL search failed \(500\)/);
  });

  it('returns timed out error when exceeding time budget', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    mock.method(api, 'asUser', () => ({
      requestConfluence: () => new Promise(() => {}),
    }));

    const pending = runControlWithBudget(controlC2, CONTEXT);
    mock.timers.tick(CONTROL_TIMEOUT_MS);
    const result = await pending;

    assert.equal(result.controlId, 'C2');
    assert.equal(result.status, 'error');
    assert.equal(result.reason, 'timed out after 12s');
  });
});

describe('C3: Done Change, Task, and Story issues have traceability links', () => {
  it('passes when target issues have issue links or remote links', async () => {
    mock.method(api, 'asUser', () => ({
      requestJira: async (routeArg) => {
        const path = routeToString(routeArg);
        if (path.includes('/remotelink')) {
          return makeResponse(200, [{ id: 1, object: { url: 'https://github.com/org/repo/pull/1' } }]);
        }
        return makeResponse(200, {
          isLast: true,
          issues: [
            {
              key: 'PAY-10',
              fields: { summary: 'Task with issue link', issuetype: { name: 'Task' }, issuelinks: [{ id: '1' }] },
            },
            {
              key: 'PAY-11',
              fields: { summary: 'Story with remote link', issuetype: { name: 'Story' }, issuelinks: [] },
            },
          ],
        });
      },
    }));

    const result = await controlC3.run(CONTEXT);
    assert.equal(result.controlId, 'C3');
    assert.equal(result.status, 'pass');
    assert.equal(result.checked, 2);
    assert.equal(result.failures.length, 0);
  });

  it('fails when a target issue has neither issue links nor remote links', async () => {
    mock.method(api, 'asUser', () => ({
      requestJira: async (routeArg) => {
        const path = routeToString(routeArg);
        if (path.includes('/remotelink')) {
          return makeResponse(200, []);
        }
        return makeResponse(200, {
          isLast: true,
          issues: [
            {
              key: 'PAY-12',
              fields: { summary: 'Unlinked change', issuetype: { name: 'Change' }, issuelinks: [] },
            },
          ],
        });
      },
    }));

    const result = await controlC3.run(CONTEXT);
    assert.equal(result.status, 'fail');
    assert.equal(result.failures.length, 1);
    assert.equal(result.failures[0].issueKey, 'PAY-12');
  });

  it('returns error with "could not verify" when remote-link request fails and no failures exist', async () => {
    mock.method(api, 'asUser', () => ({
      requestJira: async (routeArg) => {
        const path = routeToString(routeArg);
        if (path.includes('/remotelink')) {
          return makeResponse(500, 'Upstream error');
        }
        return makeResponse(200, {
          isLast: true,
          issues: [
            {
              key: 'PAY-14',
              fields: { summary: 'Task needing remote check', issuetype: { name: 'Task' }, issuelinks: [] },
            },
          ],
        });
      },
    }));

    const result = await controlC3.run(CONTEXT);
    assert.equal(result.status, 'error');
    assert.equal(result.failures.length, 0);
    assert.match(result.reason, /1 of 1.*could not be verified/);
    assert.match(result.evidence[0].summary, /could not verify/);
  });

  it('returns fail and states unverifiable count when real failures and remote-link errors both occur', async () => {
    mock.method(api, 'asUser', () => ({
      requestJira: async (routeArg) => {
        const path = routeToString(routeArg);
        if (path.includes('/PAY-15/remotelink')) {
          throw new Error('network reset');
        }
        if (path.includes('/PAY-16/remotelink')) {
          return makeResponse(200, []);
        }
        return makeResponse(200, {
          isLast: true,
          issues: [
            {
              key: 'PAY-15',
              fields: { summary: 'Remote check throws', issuetype: { name: 'Task' }, issuelinks: [] },
            },
            {
              key: 'PAY-16',
              fields: { summary: 'No links at all', issuetype: { name: 'Story' }, issuelinks: [] },
            },
          ],
        });
      },
    }));

    const result = await controlC3.run(CONTEXT);
    assert.equal(result.status, 'fail');
    assert.equal(result.failures.length, 1);
    assert.equal(result.failures[0].issueKey, 'PAY-16');
    assert.match(result.reason, /1 issue\(s\) could not be verified/);
  });

  it('returns missing_evidence when no matching Change/Task/Story Done issues exist', async () => {
    mock.method(api, 'asUser', () => ({
      requestJira: async () =>
        makeResponse(200, {
          isLast: true,
          issues: [{ key: 'PAY-13', fields: { summary: 'Bug', issuetype: { name: 'Bug' }, issuelinks: [] } }],
        }),
    }));

    const result = await controlC3.run(CONTEXT);
    assert.equal(result.status, 'missing_evidence');
    assert.equal(result.checked, 0);
  });

  it('returns error status via budget runner on Jira 500 error', async () => {
    mock.method(api, 'asUser', () => ({
      requestJira: async () => makeResponse(500, 'Jira error'),
    }));

    const result = await runControlWithBudget(controlC3, CONTEXT);
    assert.equal(result.controlId, 'C3');
    assert.equal(result.status, 'error');
    assert.match(result.reason, /Jira search failed \(500\)/);
  });

  it('returns timed out error when exceeding time budget', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    mock.method(api, 'asUser', () => ({
      requestJira: () => new Promise(() => {}),
    }));

    const pending = runControlWithBudget(controlC3, CONTEXT);
    mock.timers.tick(CONTROL_TIMEOUT_MS);
    const result = await pending;

    assert.equal(result.controlId, 'C3');
    assert.equal(result.status, 'error');
    assert.equal(result.reason, 'timed out after 12s');
  });
});

describe('C4: Segregation of duties on Done Change issues', () => {
  it('passes when assignee and reporter have distinct accountIds', async () => {
    mock.method(api, 'asUser', () => ({
      requestJira: async () =>
        makeResponse(200, {
          isLast: true,
          issues: [
            {
              key: 'PAY-20',
              fields: {
                summary: 'Prod deploy',
                assignee: { accountId: 'acc-1', displayName: 'Alice' },
                reporter: { accountId: 'acc-2', displayName: 'Bob' },
              },
            },
          ],
        }),
    }));

    const result = await controlC4.run(CONTEXT);
    assert.equal(result.controlId, 'C4');
    assert.equal(result.status, 'pass');
    assert.equal(result.checked, 1);
  });

  it('fails when assignee and reporter share the same accountId', async () => {
    mock.method(api, 'asUser', () => ({
      requestJira: async () =>
        makeResponse(200, {
          isLast: true,
          issues: [
            {
              key: 'PAY-21',
              fields: {
                summary: 'Self-approved change',
                assignee: { accountId: 'acc-1', displayName: 'Alice' },
                reporter: { accountId: 'acc-1', displayName: 'Alice' },
              },
            },
          ],
        }),
    }));

    const result = await controlC4.run(CONTEXT);
    assert.equal(result.status, 'fail');
    assert.equal(result.failures.length, 1);
    assert.equal(result.failures[0].issueKey, 'PAY-21');
    assert.match(result.failures[0].reason, /Alice/);
  });

  it('returns missing_evidence when no assigned Done Change issues exist', async () => {
    mock.method(api, 'asUser', () => ({
      requestJira: async () => makeResponse(200, { isLast: true, issues: [] }),
    }));

    const result = await controlC4.run(CONTEXT);
    assert.equal(result.status, 'missing_evidence');
    assert.equal(result.checked, 0);
  });

  it('returns error status via budget runner on Jira 500 error', async () => {
    mock.method(api, 'asUser', () => ({
      requestJira: async () => makeResponse(500, 'Jira down'),
    }));

    const result = await runControlWithBudget(controlC4, CONTEXT);
    assert.equal(result.controlId, 'C4');
    assert.equal(result.status, 'error');
    assert.match(result.reason, /Jira search failed \(500\)/);
  });

  it('returns timed out error when exceeding time budget', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    mock.method(api, 'asUser', () => ({
      requestJira: () => new Promise(() => {}),
    }));

    const pending = runControlWithBudget(controlC4, CONTEXT);
    mock.timers.tick(CONTROL_TIMEOUT_MS);
    const result = await pending;

    assert.equal(result.controlId, 'C4');
    assert.equal(result.status, 'error');
    assert.equal(result.reason, 'timed out after 12s');
  });
});

describe('C5: Highest/Critical bugs resolved within 7 days', () => {
  it('passes when Highest/Critical bugs are resolved within 7 days', async () => {
    const created = '2026-11-01T00:00:00.000Z';
    const resolved = '2026-11-03T00:00:00.000Z';
    mock.method(api, 'asUser', () => ({
      requestJira: async () =>
        makeResponse(200, {
          isLast: true,
          issues: [
            {
              key: 'PAY-30',
              fields: {
                summary: 'Payment timeout',
                priority: { name: 'Critical' },
                created,
                resolutiondate: resolved,
              },
            },
          ],
        }),
    }));

    const result = await controlC5.run(CONTEXT);
    assert.equal(result.controlId, 'C5');
    assert.equal(result.status, 'pass');
    assert.equal(result.checked, 1);
  });

  it('fails when a Highest/Critical bug takes more than 7 days to resolve', async () => {
    const created = '2026-11-01T00:00:00.000Z';
    const resolved = '2026-11-12T00:00:00.000Z';
    mock.method(api, 'asUser', () => ({
      requestJira: async () =>
        makeResponse(200, {
          isLast: true,
          issues: [
            {
              key: 'PAY-31',
              fields: {
                summary: 'Slow bug fix',
                priority: { name: 'Highest' },
                created,
                resolutiondate: resolved,
              },
            },
          ],
        }),
    }));

    const result = await controlC5.run(CONTEXT);
    assert.equal(result.status, 'fail');
    assert.equal(result.failures.length, 1);
    assert.equal(result.failures[0].issueKey, 'PAY-31');
    assert.match(result.failures[0].reason, /11\.0 days/);
  });

  it('fails with "unparseable date" when created or resolutiondate is invalid', async () => {
    mock.method(api, 'asUser', () => ({
      requestJira: async () =>
        makeResponse(200, {
          isLast: true,
          issues: [
            {
              key: 'PAY-33',
              fields: {
                summary: 'Corrupt dates bug',
                priority: { name: 'Critical' },
                created: 'not-a-date',
                resolutiondate: '2026-11-03T00:00:00.000Z',
              },
            },
          ],
        }),
    }));

    const result = await controlC5.run(CONTEXT);
    assert.equal(result.status, 'fail');
    assert.equal(result.failures.length, 1);
    assert.equal(result.failures[0].issueKey, 'PAY-33');
    assert.equal(result.failures[0].reason, 'unparseable date');
  });

  it('returns missing_evidence when no Highest/Critical resolved bugs exist', async () => {
    mock.method(api, 'asUser', () => ({
      requestJira: async () =>
        makeResponse(200, {
          isLast: true,
          issues: [
            {
              key: 'PAY-32',
              fields: {
                summary: 'Low priority bug',
                priority: { name: 'Low' },
                created: '2026-11-01T00:00:00.000Z',
                resolutiondate: '2026-11-20T00:00:00.000Z',
              },
            },
          ],
        }),
    }));

    const result = await controlC5.run(CONTEXT);
    assert.equal(result.status, 'missing_evidence');
    assert.equal(result.checked, 0);
  });

  it('returns error status via budget runner on Jira 500 error', async () => {
    mock.method(api, 'asUser', () => ({
      requestJira: async () => makeResponse(500, 'Jira 500'),
    }));

    const result = await runControlWithBudget(controlC5, CONTEXT);
    assert.equal(result.controlId, 'C5');
    assert.equal(result.status, 'error');
    assert.match(result.reason, /Jira search failed \(500\)/);
  });

  it('returns timed out error when exceeding time budget', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    mock.method(api, 'asUser', () => ({
      requestJira: () => new Promise(() => {}),
    }));

    const pending = runControlWithBudget(controlC5, CONTEXT);
    mock.timers.tick(CONTROL_TIMEOUT_MS);
    const result = await pending;

    assert.equal(result.controlId, 'C5');
    assert.equal(result.status, 'error');
    assert.equal(result.reason, 'timed out after 12s');
  });
});
