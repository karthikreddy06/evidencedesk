import { executeAudit, runControlWithBudget } from './audit.js';
import { getSiteBaseUrl, normalizeProjectKey } from './controls/jira-client.js';
import { getControl, listControlIds } from './controls/registry.js';
import { buildControlResult, sanitizeErrorReason } from './controls/types.js';
import { createEvidencePackPage, getRecentEvidencePack } from './evidence-pack.js';

/**
 * Rovo action handler for `check-control`.
 * Runs a single deterministic compliance control and returns structured JSON.
 *
 * @param {{ controlId?: string, projectKey?: string }} payload
 * @param {object} context
 */
export async function checkControl(payload, context) {
  const requestedId = payload?.controlId || 'C1';
  const control = getControl(requestedId);

  if (!control) {
    return buildControlResult({
      controlId: String(requestedId),
      title: 'Unknown control',
      status: 'missing_evidence',
      checked: 0,
      reason: `Unknown control "${requestedId}". Available controls: ${listControlIds().join(', ')}.`,
      failures: [],
      evidence: [],
    });
  }

  let projectKey = null;
  try {
    projectKey = normalizeProjectKey(payload?.projectKey);
  } catch (err) {
    return buildControlResult({
      controlId: control.id,
      title: control.title || control.id,
      status: 'error',
      checked: 0,
      reason: sanitizeErrorReason(err, 'Invalid projectKey.'),
      failures: [],
      evidence: [],
    });
  }

  try {
    const result = await runControlWithBudget(control, { ...context, projectKey });
    console.log(
      `[check-control] ${result.controlId} project=${projectKey || 'ALL'} -> ${result.status} (checked=${result.checked}, failures=${result.failures.length})`
    );
    return result;
  } catch (err) {
    return buildControlResult({
      controlId: control.id,
      title: control.title || control.id,
      status: 'error',
      checked: 0,
      reason: sanitizeErrorReason(err, 'Unexpected error while checking control.'),
      failures: [],
      evidence: [],
    });
  }
}

/**
 * Rovo action handler for `run-audit`.
 * Runs all registered controls in parallel and returns an aggregated summary.
 *
 * @param {{ projectKey?: string }} payload
 * @param {object} context
 */
export async function runAudit(payload, context) {
  try {
    const output = await executeAudit({ ...context, projectKey: payload?.projectKey });
    const { summary } = output;
    console.log(
      `[run-audit] project=${output.projectKey || 'ALL'} pass=${summary.pass} fail=${summary.fail} missing_evidence=${summary.missing_evidence} error=${summary.error}`
    );
    return output;
  } catch (err) {
    return {
      generatedAt: new Date().toISOString(),
      site: context?.siteUrl || '',
      projectKey: payload?.projectKey ?? null,
      status: 'error',
      reason: sanitizeErrorReason(err, 'Unexpected error while running audit.'),
      summary: { pass: 0, fail: 0, missing_evidence: 0, error: 1 },
      results: [],
    };
  }
}

/**
 * Rovo action handler for `generate-evidence-pack`.
 * Runs the full audit and publishes a Confluence Audit Evidence Pack page.
 *
 * @param {{ spaceKey?: string, projectKey?: string }} payload
 * @param {object} context
 */
export async function generateEvidencePack(payload, context) {
  let projectKey = null;
  try {
    projectKey = normalizeProjectKey(payload?.projectKey);
  } catch (err) {
    return {
      status: 'error',
      reason: sanitizeErrorReason(err, 'Invalid projectKey.'),
    };
  }

  const site = await getSiteBaseUrl(context).catch(() => context?.siteUrl || '');

  const cached = await getRecentEvidencePack(site, projectKey);
  if (cached) {
    console.log(
      `[generate-evidence-pack] deduped pageId=${cached.pageId} space=${cached.spaceKey} project=${projectKey || 'ALL'}`
    );
    return cached;
  }

  try {
    const audit = await executeAudit({ ...context, projectKey });
    if (audit.status === 'error') {
      return {
        status: 'error',
        reason: sanitizeErrorReason(audit.reason, 'Audit execution failed.'),
      };
    }
    const result = await createEvidencePackPage(audit, payload?.spaceKey);
    console.log(
      `[generate-evidence-pack] pageId=${result.pageId} space=${result.spaceKey} project=${audit.projectKey || 'ALL'} url=${result.pageUrl}`
    );
    return result;
  } catch (err) {
    return {
      status: 'error',
      reason: sanitizeErrorReason(err, 'Unable to generate Confluence evidence pack.'),
    };
  }
}
