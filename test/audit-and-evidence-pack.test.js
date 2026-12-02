import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import api from '@forge/api';
import { kvs } from '@forge/kvs';

import { executeAudit } from '../src/audit.js';
import { buildStorageBody } from '../src/evidence-pack.js';
import { checkControl, generateEvidencePack, runAudit } from '../src/index.js';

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

afterEach(() => {
  mock.restoreAll();
});

describe('executeAudit (run-audit aggregation)', () => {
  it('aggregates pass, fail, missing_evidence, and error counts without breaking other controls', async () => {
    mock.method(api, 'asUser', () => ({
      // Confluence fails with 500 -> C2 returns status: 'error'
      requestConfluence: async () => makeResponse(500, 'Confluence down'),
      requestJira: async (_routeArg, options) => {
        const parsed = options?.body ? JSON.parse(options.body) : {};
        const jql = parsed.jql || '';

        // C4: Change issues -> 1 fail (same assignee & reporter)
        if (jql.includes('issuetype = "Change"')) {
          return makeResponse(200, {
            isLast: true,
            issues: [
              {
                key: 'PAY-4',
                fields: {
                  summary: 'Self-approved change',
                  assignee: { accountId: 'u1', displayName: 'Alice' },
                  reporter: { accountId: 'u1', displayName: 'Alice' },
                },
              },
            ],
          });
        }

        // C5: Bugs -> empty -> missing_evidence
        if (jql.includes('issuetype = "Bug"')) {
          return makeResponse(200, { isLast: true, issues: [] });
        }

        // C1 and C3 both query statusCategory = Done -> return a Done Task with assignee, resolution, and issuelinks
        return makeResponse(200, {
          isLast: true,
          issues: [
            {
              key: 'PAY-1',
              fields: {
                summary: 'Done task',
                issuetype: { name: 'Task' },
                assignee: { accountId: 'u1', displayName: 'Alice' },
                resolution: { name: 'Done' },
                issuelinks: [{ id: 'link-1' }],
              },
            },
          ],
        });
      },
    }));

    const report = await executeAudit({ siteUrl: 'https://example.atlassian.net', projectKey: 'PAY' });

    assert.equal(report.projectKey, 'PAY');
    assert.equal(report.results.length, 5);
    assert.deepEqual(report.summary, {
      pass: 2, // C1, C3
      fail: 1, // C4
      missing_evidence: 1, // C5
      error: 1, // C2
    });
  });

  it('returns a clean error result object when projectKey is invalid instead of throwing', async () => {
    const report = await executeAudit({
      siteUrl: 'https://example.atlassian.net',
      projectKey: '123-bad!',
    });

    assert.equal(report.status, 'error');
    assert.match(report.reason, /Invalid projectKey/);
    assert.deepEqual(report.summary, {
      pass: 0,
      fail: 0,
      missing_evidence: 0,
      error: 1,
    });
    assert.deepEqual(report.results, []);
  });
});

describe('buildStorageBody (evidence-pack body builder)', () => {
  it('escapes special HTML characters in titles, reasons, links, and details', () => {
    const audit = {
      generatedAt: '2026-12-01T00:00:00.000Z',
      site: 'https://example.atlassian.net',
      projectKey: 'PAY',
      summary: { pass: 0, fail: 1, missing_evidence: 0, error: 0 },
      results: [
        {
          controlId: 'C1',
          title: 'Check <script> & "quotes" \'single\'',
          status: 'fail',
          checked: 1,
          reason: 'Found <bad> & "unsafe" \'chars\'',
          failures: [
            {
              issueKey: 'PAY-1<script>',
              url: 'https://example.atlassian.net/browse/PAY-1?a=1&b=2',
              reason: 'Missing <assignee> & "resolution" \'now\'',
            },
          ],
          evidence: [],
        },
      ],
    };

    const html = buildStorageBody(audit, 'EO');

    assert.doesNotMatch(html, /<script>/);
    assert.match(html, /Check &lt;script&gt; &amp; &quot;quotes&quot; &#39;single&#39;/);
    assert.match(html, /Found &lt;bad&gt; &amp; &quot;unsafe&quot; &#39;chars&#39;/);
    assert.match(
      html,
      /<a href="https:\/\/example\.atlassian\.net\/browse\/PAY-1\?a=1&amp;b=2">PAY-1&lt;script&gt;<\/a>/
    );
    assert.match(html, /Missing &lt;assignee&gt; &amp; &quot;resolution&quot; &#39;now&#39;/);
  });

  it('caps failure/evidence tables at 25 rows and includes the "showing 25 of N" note', () => {
    const failures = Array.from({ length: 30 }, (_, idx) => ({
      issueKey: `PAY-${idx + 1}`,
      url: `https://example.atlassian.net/browse/PAY-${idx + 1}`,
      reason: `Failure ${idx + 1}`,
    }));

    const audit = {
      generatedAt: '2026-12-01T00:00:00.000Z',
      site: 'https://example.atlassian.net',
      projectKey: null,
      summary: { pass: 0, fail: 1, missing_evidence: 0, error: 0 },
      results: [
        {
          controlId: 'C1',
          title: 'Done issues have assignee and resolution',
          status: 'fail',
          checked: 30,
          reason: '30 issues failed',
          failures,
          evidence: [],
        },
      ],
    };

    const html = buildStorageBody(audit, 'EO');

    assert.match(html, /Failures \(showing 25 of 30\)/);
    assert.match(html, /PAY-25/);
    assert.doesNotMatch(html, /PAY-26/);
  });
});

describe('generateEvidencePack hardening', () => {
  it('returns an error object when spaceKey is omitted and user has no writable Confluence space', async () => {
    mock.method(kvs, 'get', async () => null);
    mock.method(api, 'asUser', () => ({
      requestJira: async () => makeResponse(200, { isLast: true, issues: [] }),
      requestConfluence: async (routeArg, options) => {
        const path = routeArg?.value_ || String(routeArg || '');
        if (path.includes('/wiki/api/v2/spaces')) {
          return makeResponse(200, { results: [{ id: '1', key: 'RO', name: 'Read Only' }] });
        }
        if (path.includes('/wiki/api/v2/pages') && options?.method === 'POST') {
          return makeResponse(403, { message: 'Forbidden raw internal payload' });
        }
        return makeResponse(200, { results: [] });
      },
    }));

    const result = await generateEvidencePack(
      { projectKey: 'PAY' },
      { siteUrl: 'https://example.atlassian.net' }
    );

    assert.equal(result.status, 'error');
    assert.equal(result.reason, 'No writable Confluence space found for the current user.');
  });

  it('returns an error object when requested spaceKey does not exist', async () => {
    mock.method(kvs, 'get', async () => null);
    mock.method(api, 'asUser', () => ({
      requestJira: async () => makeResponse(200, { isLast: true, issues: [] }),
      requestConfluence: async (routeArg) => {
        const path = routeArg?.value_ || String(routeArg || '');
        if (path.includes('/wiki/api/v2/spaces')) {
          return makeResponse(200, { results: [] });
        }
        return makeResponse(200, { results: [] });
      },
    }));

    const result = await generateEvidencePack(
      { projectKey: 'PAY', spaceKey: 'NOPE' },
      { siteUrl: 'https://example.atlassian.net' }
    );

    assert.equal(result.status, 'error');
    assert.equal(result.reason, 'Confluence space "NOPE" was not found or is not accessible.');
  });

  it('preserves 5-minute KVS dedupe idempotency', async () => {
    const cachedPack = {
      pageUrl: 'https://example.atlassian.net/wiki/spaces/EO/pages/999',
      pageId: '999',
      spaceKey: 'EO',
      summary: { pass: 5, fail: 0, missing_evidence: 0, error: 0 },
      createdAtMs: Date.now(),
    };
    mock.method(kvs, 'get', async () => cachedPack);
    const asUserSpy = mock.method(api, 'asUser');

    const result = await generateEvidencePack(
      { projectKey: 'PAY', spaceKey: 'EO' },
      { siteUrl: 'https://example.atlassian.net' }
    );

    assert.equal(asUserSpy.mock.callCount(), 0);
    assert.equal(result.pageId, '999');
    assert.equal(result.spaceKey, 'EO');
  });
});

describe('Action error sanitization across all three actions', () => {
  it('checkControl strips raw API bodies, tokens, and stack lines from error reasons', async () => {
    mock.method(api, 'asUser', () => ({
      requestJira: async () =>
        makeResponse(500, '{"error":"secret_raw_body","token":"Bearer abc.123"}'),
    }));

    const res500 = await checkControl({ controlId: 'C1', projectKey: 'PAY' }, { siteUrl: 'https://example.atlassian.net' });
    assert.equal(res500.status, 'error');
    assert.doesNotMatch(res500.reason, /secret_raw_body|Bearer/);

    mock.restoreAll();
    mock.method(api, 'asUser', () => ({
      requestJira: async () => {
        const err = new Error('Boom Bearer super-secret-token ATATT3xFakeToken123\n    at secretFn (/app/src/index.js:10:5)');
        throw err;
      },
    }));

    const resThrow = await checkControl({ controlId: 'C1', projectKey: 'PAY' }, { siteUrl: 'https://example.atlassian.net' });
    assert.equal(resThrow.status, 'error');
    assert.doesNotMatch(resThrow.reason, /super-secret-token|ATATT3xFakeToken123|\/app\/src\/index\.js/);
    assert.match(resThrow.reason, /\[REDACTED\]/);
  });

  it('runAudit strips raw API bodies and stack traces from per-control errors', async () => {
    mock.method(api, 'asUser', () => ({
      requestConfluence: async () =>
        makeResponse(502, '<html>RAW_UPSTREAM_BODY_LEAK</html>'),
      requestJira: async () =>
        makeResponse(400, '{"errorMessages":["RAW_JQL_INTERNAL_BODY"]}'),
    }));

    const report = await runAudit({ projectKey: 'PAY' }, { siteUrl: 'https://example.atlassian.net' });
    const serialized = JSON.stringify(report);
    assert.doesNotMatch(serialized, /RAW_UPSTREAM_BODY_LEAK|RAW_JQL_INTERNAL_BODY|stack/);
  });

  it('generateEvidencePack strips raw API bodies and tokens on Confluence failure', async () => {
    mock.method(kvs, 'get', async () => null);
    mock.method(api, 'asUser', () => ({
      requestJira: async () => makeResponse(200, { isLast: true, issues: [] }),
      requestConfluence: async () =>
        makeResponse(500, '{"internal":"RAW_CONFLUENCE_BODY","auth":"Basic dXNlcjpwYXNz"}'),
    }));

    const result = await generateEvidencePack(
      { projectKey: 'PAY', spaceKey: 'EO' },
      { siteUrl: 'https://example.atlassian.net' }
    );

    assert.equal(result.status, 'error');
    assert.doesNotMatch(result.reason, /RAW_CONFLUENCE_BODY|dXNlcjpwYXNz/);
  });
});
