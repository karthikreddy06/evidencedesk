import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

const PROJECT_KEY = 'PAY';
const PROJECT_NAME = 'Payroll Demo';
const SPACE_KEY = 'EO';

const DEMO_ISSUES = [
  {
    summary: '[Demo] Payroll reconciliation service',
    preferredType: 'Task',
    assignToMe: true,
    transitionToDone: true,
    priority: 'Medium',
  },
  {
    summary: '[Demo] Quarterly tax export job',
    preferredType: 'Task',
    assignToMe: false,
    transitionToDone: true,
    priority: 'Medium',
  },
  {
    summary: '[Demo] Audit log retention check',
    preferredType: 'Story',
    assignToMe: true,
    transitionToDone: true,
    priority: 'Medium',
  },
  {
    summary: '[Demo] Vendor payout approval flow',
    preferredType: 'Story',
    assignToMe: false,
    transitionToDone: true,
    priority: 'Medium',
  },
  {
    summary: '[Demo] Ledger rounding discrepancy',
    preferredType: 'Bug',
    assignToMe: true,
    transitionToDone: true,
    priority: 'Highest',
  },
  {
    summary: '[Demo] Duplicate webhook retry',
    preferredType: 'Bug',
    assignToMe: false,
    transitionToDone: true,
    priority: 'High',
  },
  {
    summary: '[Demo] Production payment gateway config',
    preferredType: 'Change',
    assignToMe: true,
    transitionToDone: true,
    priority: 'Medium',
  },
  {
    summary: '[Demo] Implement ISO 27001 export',
    preferredType: 'Task',
    assignToMe: true,
    transitionToDone: false,
    priority: 'Low',
  },
];

const DEMO_LINKS = [
  {
    inwardSummary: '[Demo] Payroll reconciliation service',
    outwardSummary: '[Demo] Audit log retention check',
  },
  {
    inwardSummary: '[Demo] Audit log retention check',
    outwardSummary: '[Demo] Production payment gateway config',
  },
];

const DEMO_PAGES = [
  {
    title: 'Access Control Policy (Demo)',
    body: '<p>Demo policy page for EvidenceDesk compliance control C2.</p>',
  },
  {
    title: 'Change Management Policy (Demo)',
    body: '<p>Demo policy page covering change approvals and traceability.</p>',
  },
  {
    title: 'Incident Response Policy (Demo)',
    body: '<p>Demo policy page covering bug triage and SLA targets.</p>',
  },
];

function getRequiredEnv() {
  const siteUrl = process.env.SITE_URL?.trim();
  const email = process.env.ATLASSIAN_EMAIL?.trim();
  const token = process.env.ATLASSIAN_API_TOKEN?.trim();

  const missing = [];
  if (!siteUrl) missing.push('SITE_URL');
  if (!email) missing.push('ATLASSIAN_EMAIL');
  if (!token) missing.push('ATLASSIAN_API_TOKEN');

  if (missing.length > 0) {
    console.error(`Error: Missing required environment variable(s): ${missing.join(', ')}`);
    console.error('Refusing to run. Set SITE_URL, ATLASSIAN_EMAIL, and ATLASSIAN_API_TOKEN.');
    process.exit(1);
  }

  return {
    siteUrl: siteUrl.replace(/\/$/, ''),
    authHeader: `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`,
  };
}

async function apiRequest(siteUrl, authHeader, path, options = {}) {
  const res = await fetch(`${siteUrl}${path}`, {
    ...options,
    headers: {
      Accept: 'application/json',
      Authorization: authHeader,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  return { ok: res.ok, status: res.status, json, text };
}

function printPlan(siteUrl) {
  console.log(`\nTarget site: ${siteUrl}`);
  console.log('The script will check for and create (skipping anything that already exists):');
  console.log(`  1. Jira project: ${PROJECT_KEY} ("${PROJECT_NAME}")`);
  console.log(`  2. ${DEMO_ISSUES.length} Jira issues in ${PROJECT_KEY} (mix of assigned/unassigned Done issues)`);
  for (const item of DEMO_ISSUES) {
    const state = item.transitionToDone ? 'Done' : 'Open';
    const who = item.assignToMe ? 'assigned' : 'unassigned';
    console.log(`     - ${item.summary} [${item.preferredType}, ${state}, ${who}]`);
  }
  console.log(`  3. ${DEMO_LINKS.length} Jira issue links between demo issues`);
  console.log(`  4. ${DEMO_PAGES.length} Confluence pages labeled "policy" in space ${SPACE_KEY}:`);
  for (const page of DEMO_PAGES) {
    console.log(`     - ${page.title}`);
  }
  console.log('');
}

async function confirmProceed() {
  const rl = createInterface({ input, output });
  try {
    const answer = await rl.question('Proceed? (y/n): ');
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    rl.close();
  }
}

async function ensureProject(siteUrl, authHeader, myAccountId) {
  const existing = await apiRequest(siteUrl, authHeader, `/rest/api/3/project/${PROJECT_KEY}`);
  if (existing.ok) {
    console.log(`[Jira] Project ${PROJECT_KEY} already exists; reusing it.`);
    return existing.json;
  }

  const created = await apiRequest(siteUrl, authHeader, '/rest/api/3/project', {
    method: 'POST',
    body: JSON.stringify({
      key: PROJECT_KEY,
      name: PROJECT_NAME,
      projectTypeKey: 'software',
      projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic',
      leadAccountId: myAccountId,
    }),
  });

  if (!created.ok) {
    throw new Error(`Failed to create project ${PROJECT_KEY} (${created.status}): ${created.text}`);
  }

  console.log(`[Jira] Created project ${PROJECT_KEY}.`);
  return created.json;
}

async function getProjectIssueTypes(siteUrl, authHeader) {
  const res = await apiRequest(
    siteUrl,
    authHeader,
    `/rest/api/3/issue/createmeta/${PROJECT_KEY}/issuetypes`
  );
  if (!res.ok) {
    return new Map();
  }
  const list = Array.isArray(res.json?.issueTypes) ? res.json.issueTypes : [];
  const map = new Map();
  for (const t of list) {
    if (t.name && !t.subtask) {
      map.set(t.name, t.name);
    }
  }
  return map;
}

async function findExistingIssues(siteUrl, authHeader) {
  const res = await apiRequest(siteUrl, authHeader, '/rest/api/3/search/jql', {
    method: 'POST',
    body: JSON.stringify({
      jql: `project = "${PROJECT_KEY}"`,
      fields: ['summary', 'status', 'issuelinks'],
      maxResults: 100,
    }),
  });

  if (!res.ok) {
    throw new Error(`Failed to search issues in ${PROJECT_KEY} (${res.status}): ${res.text}`);
  }

  const bySummary = new Map();
  for (const issue of res.json?.issues || []) {
    const summary = issue.fields?.summary;
    if (summary) {
      bySummary.set(summary, issue);
    }
  }
  return bySummary;
}

async function transitionIssueToDone(siteUrl, authHeader, issueKey) {
  const res = await apiRequest(siteUrl, authHeader, `/rest/api/3/issue/${issueKey}/transitions`);
  if (!res.ok) {
    console.warn(`[Jira] Could not fetch transitions for ${issueKey} (${res.status}).`);
    return;
  }
  const doneTransition = (res.json?.transitions || []).find(
    (t) => t.to?.statusCategory?.key === 'done'
  );
  if (!doneTransition) {
    console.warn(`[Jira] No Done transition available for ${issueKey}.`);
    return;
  }

  const apply = await apiRequest(siteUrl, authHeader, `/rest/api/3/issue/${issueKey}/transitions`, {
    method: 'POST',
    body: JSON.stringify({ transition: { id: doneTransition.id } }),
  });
  if (!apply.ok) {
    console.warn(`[Jira] Failed to transition ${issueKey} to Done (${apply.status}): ${apply.text}`);
  }
}

async function ensureIssues(siteUrl, authHeader, myAccountId) {
  const issueTypes = await getProjectIssueTypes(siteUrl, authHeader);
  const fallbackType = issueTypes.get('Task') || Array.from(issueTypes.values())[0] || 'Task';
  const existingBySummary = await findExistingIssues(siteUrl, authHeader);
  const keyBySummary = new Map();

  for (const spec of DEMO_ISSUES) {
    const existing = existingBySummary.get(spec.summary);
    if (existing) {
      console.log(`[Jira] Skipping existing issue ${existing.key}: ${spec.summary}`);
      keyBySummary.set(spec.summary, existing);
      continue;
    }

    const chosenType = issueTypes.get(spec.preferredType) || fallbackType;
    const fields = {
      project: { key: PROJECT_KEY },
      summary: spec.summary,
      issuetype: { name: chosenType },
      ...(spec.assignToMe ? { assignee: { accountId: myAccountId } } : {}),
    };

    const created = await apiRequest(siteUrl, authHeader, '/rest/api/3/issue', {
      method: 'POST',
      body: JSON.stringify({ fields }),
    });

    if (!created.ok) {
      throw new Error(`Failed to create issue "${spec.summary}" (${created.status}): ${created.text}`);
    }

    const issueKey = created.json.key;
    console.log(`[Jira] Created ${issueKey} (${chosenType}): ${spec.summary}`);

    if (spec.transitionToDone) {
      await transitionIssueToDone(siteUrl, authHeader, issueKey);
    }

    keyBySummary.set(spec.summary, { key: issueKey, fields: { issuelinks: [] } });
  }

  return keyBySummary;
}

async function ensureLinks(siteUrl, authHeader, keyBySummary) {
  const linkTypesRes = await apiRequest(siteUrl, authHeader, '/rest/api/3/issueLinkType');
  const linkTypes = linkTypesRes.json?.issueLinkTypes || [];
  const chosenType = linkTypes.find((t) => t.name === 'Relates') || linkTypes[0];
  if (!chosenType) {
    console.warn('[Jira] No issue link types found; skipping links.');
    return;
  }

  for (const link of DEMO_LINKS) {
    const inward = keyBySummary.get(link.inwardSummary);
    const outward = keyBySummary.get(link.outwardSummary);
    if (!inward || !outward) continue;

    const alreadyLinked = (inward.fields?.issuelinks || []).some(
      (l) => l.outwardIssue?.key === outward.key || l.inwardIssue?.key === outward.key
    );
    if (alreadyLinked) {
      console.log(`[Jira] Link ${inward.key} <-> ${outward.key} already exists; skipping.`);
      continue;
    }

    const res = await apiRequest(siteUrl, authHeader, '/rest/api/3/issueLink', {
      method: 'POST',
      body: JSON.stringify({
        type: { name: chosenType.name },
        inwardIssue: { key: inward.key },
        outwardIssue: { key: outward.key },
      }),
    });

    if (!res.ok) {
      console.warn(`[Jira] Failed to link ${inward.key} -> ${outward.key} (${res.status}): ${res.text}`);
    } else {
      console.log(`[Jira] Linked ${inward.key} -> ${outward.key} (${chosenType.name}).`);
    }
  }
}

async function ensureConfluencePages(siteUrl, authHeader) {
  const spaceRes = await apiRequest(siteUrl, authHeader, `/wiki/api/v2/spaces?keys=${SPACE_KEY}&limit=1`);
  if (!spaceRes.ok || !spaceRes.json?.results?.length) {
    throw new Error(`Confluence space "${SPACE_KEY}" not found or inaccessible (${spaceRes.status}).`);
  }
  const spaceId = spaceRes.json.results[0].id;

  for (const pageSpec of DEMO_PAGES) {
    const searchRes = await apiRequest(
      siteUrl,
      authHeader,
      `/wiki/api/v2/pages?spaceId=${spaceId}&title=${encodeURIComponent(pageSpec.title)}&limit=1`
    );
    let pageId = searchRes.json?.results?.[0]?.id;

    if (pageId) {
      console.log(`[Confluence] Skipping existing page "${pageSpec.title}" (id=${pageId}).`);
    } else {
      const created = await apiRequest(siteUrl, authHeader, '/wiki/api/v2/pages', {
        method: 'POST',
        body: JSON.stringify({
          spaceId,
          status: 'current',
          title: pageSpec.title,
          body: { representation: 'storage', value: pageSpec.body },
        }),
      });

      if (!created.ok) {
        throw new Error(`Failed to create page "${pageSpec.title}" (${created.status}): ${created.text}`);
      }
      pageId = created.json.id;
      console.log(`[Confluence] Created page "${pageSpec.title}" (id=${pageId}).`);
    }

    const labelRes = await apiRequest(siteUrl, authHeader, `/wiki/rest/api/content/${pageId}/label`, {
      method: 'POST',
      body: JSON.stringify([{ prefix: 'global', name: 'policy' }]),
    });
    if (!labelRes.ok) {
      console.warn(`[Confluence] Failed to label page ${pageId} as "policy" (${labelRes.status}).`);
    }
  }
}

async function main() {
  const { siteUrl, authHeader } = getRequiredEnv();
  printPlan(siteUrl);

  const confirmed = await confirmProceed();
  if (!confirmed) {
    console.log('Aborted by user.');
    return;
  }

  const myself = await apiRequest(siteUrl, authHeader, '/rest/api/3/myself');
  if (!myself.ok || !myself.json?.accountId) {
    throw new Error(`Failed to authenticate against Jira (${myself.status}): ${myself.text}`);
  }

  await ensureProject(siteUrl, authHeader, myself.json.accountId);
  const keyBySummary = await ensureIssues(siteUrl, authHeader, myself.json.accountId);
  await ensureLinks(siteUrl, authHeader, keyBySummary);
  await ensureConfluencePages(siteUrl, authHeader);

  console.log('\nDemo dataset seeding complete.');
}

main().catch((err) => {
  console.error(`\nSeed failed: ${err.message}`);
  process.exit(1);
});
