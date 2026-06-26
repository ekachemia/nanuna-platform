/**
 * Administrator — single GitHub writer for the V2 SDLC pipeline.
 *
 * THIS SERVICE IS THE ONLY WRITER TO GITHUB.
 * Every other agent POSTs a transition request here; this service executes
 * the corresponding `gh` sequence.
 *
 * Runtime: Node 20 stdlib only (`http`, `child_process`). Zero npm deps.
 * Auth:    Authorization: Bearer <ADMIN_TOKEN> required on POST /transition.
 * Config:  Load from environment (see .env.example).
 */

import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

// ── Config ────────────────────────────────────────────────────────────────────

const PORT        = parseInt(process.env.ADMIN_PORT    || '8787', 10);
const GH_OWNER    = process.env.GH_OWNER               || '';
// PROJECT_NUM is `let` (not const): the create_project op can create a fresh board
// at runtime and update it for the life of the process. Persist it to .env afterwards.
let   PROJECT_NUM = process.env.PROJECT_NUMBER          || '';
const ADMIN_TOKEN = process.env.ADMIN_TOKEN             || '';
const MAX_ROUNDS  = parseInt(process.env.MAX_ROUNDS     || '3', 10);

if (!ADMIN_TOKEN) {
  console.error('[administrator] FATAL: ADMIN_TOKEN is not set. Refusing to start.');
  process.exit(1);
}

// ── Per-op required field map (lightweight, no npm JSON-Schema validator) ─────

const REQUIRED_FIELDS = {
  register_epic:    ['epic_id', 'requester'],
  register_story:   ['story_id', 'epic_id', 'requester'],
  advance:          ['story_id', 'from', 'to', 'requester'],
  set_lane:         ['story_id', 'lane', 'requester'],
  flag_security:    ['story_id', 'sensitive', 'requester'],
  gate_merge:       ['story_id', 'pr_link', 'requester'],
  epic_close_check: ['epic_id', 'requester'],
  register_context: ['requester'],
  update_context:   ['section', 'summary', 'requester'],
  set_mvp_wave:     ['epic_id', 'wave', 'requester'],
  create_project:   ['repo', 'requester'],
};

const KNOWN_OPS = new Set(Object.keys(REQUIRED_FIELDS));

const VALID_STAGES = new Set([
  'prd','epic','ba','stack','ux','tech','dev','test','security','blocked','done',
]);

const VALID_LANES = new Set(['be', 'fe']);

// MVP roadmap waves the Scorer assigns to epics via set_mvp_wave.
const VALID_WAVES = new Set(['mvp', 'wave-2', 'wave-3']);

// The canonical context-issue sections update_context may target. Keeps the
// auto-updated "📋 Project Context" issue's structure stable across callers.
const CONTEXT_SECTIONS = new Set([
  'Problem', 'Capabilities', 'Stack', 'Epics', 'MVP roadmap', 'Decisions',
]);

// Title of the single pinned context issue the Administrator owns per project.
const CONTEXT_ISSUE_TITLE = '📋 Project Context';

// Canonical label set seeded by create_project. MUST stay in sync with
// docs/v2_board_setup.md §3. Service labels are project-specific and added later.
const CANONICAL_LABELS = [
  { name: 'stage:prd',      color: '5B8DB8', desc: 'Raw product idea, not yet groomed' },
  { name: 'stage:epic',     color: '4A7FA5', desc: 'Epic defined, stories awaiting BA' },
  { name: 'stage:ba',       color: '3A7CA5', desc: 'Business analysis in progress' },
  { name: 'stage:stack',    color: '35708F', desc: 'Stack decision in progress (gate before UX)' },
  { name: 'stage:ux',       color: '2D6E92', desc: 'UX design in progress' },
  { name: 'stage:tech',     color: '1F607F', desc: 'Technical architecture in progress' },
  { name: 'stage:dev',      color: '12516C', desc: 'Implementation in progress' },
  { name: 'stage:test',     color: '0A3D52', desc: 'QA / tester agent running' },
  { name: 'stage:security', color: '063045', desc: 'Security review in progress' },
  { name: 'stage:blocked',  color: 'D93F0B', desc: 'Loop-escalation: blocked, needs human input' },
  { name: 'stage:done',     color: '0E8A16', desc: 'All stages complete' },
  { name: 'lane:be',        color: '0075CA', desc: 'Back-end work' },
  { name: 'lane:fe',        color: '00B4D8', desc: 'Front-end work' },
  { name: 'type:epic',      color: '6F42C1', desc: 'Groups a set of user stories' },
  { name: 'type:user-story',color: '9B59B6', desc: 'Single deliverable feature or behaviour' },
  { name: 'type:context',   color: '5319E7', desc: 'The pinned auto-maintained project context issue' },
  { name: 'mvp:mvp',        color: '0E8A16', desc: 'MVP roadmap: ships in the MVP wave' },
  { name: 'mvp:wave-2',     color: 'FBCA04', desc: 'MVP roadmap: second release wave' },
  { name: 'mvp:wave-3',     color: 'D4C5F9', desc: 'MVP roadmap: third release wave' },
  { name: 'dropped',        color: 'E4A400', desc: 'Removed from scope; ignored in epic-close check' },
  { name: 'security-required', color: 'E99700', desc: 'Story must pass security review before done' },
];

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Run `gh` with the given arguments. Returns { stdout, stderr }. */
async function gh(...args) {
  try {
    const { stdout, stderr } = await execFileAsync('gh', args, { encoding: 'utf8' });
    return { stdout: stdout.trim(), stderr: stderr.trim(), ok: true };
  } catch (err) {
    return {
      stdout: (err.stdout || '').trim(),
      stderr: (err.stderr || err.message || '').trim(),
      ok: false,
      code: err.code,
    };
  }
}

/** Parse the JSON output of a gh command, returning null on failure. */
function parseJSON(str) {
  try { return JSON.parse(str); }
  catch { return null; }
}

/**
 * Discover project field ids and option ids for Status.
 * Returns { projectId, statusFieldId, todoOptionId, doneOptionId,
 *           inProgressOptionId } or throws on failure.
 * Results are cached in memory for the life of the process.
 */
let _projectMeta = null;
async function getProjectMeta() {
  if (_projectMeta) return _projectMeta;

  const r = await gh(
    'project', 'field-list', PROJECT_NUM,
    '--owner', GH_OWNER,
    '--format', 'json',
  );
  if (!r.ok) throw new Error(`gh project field-list failed: ${r.stderr}`);

  const data = parseJSON(r.stdout);
  if (!data) throw new Error('gh project field-list: unparseable JSON');

  const fields = data.fields || [];
  const statusField = fields.find(f => f.name === 'Status');
  if (!statusField) throw new Error('Status field not found on project board. Run the board-setup commands first.');

  const optionByName = {};
  for (const opt of (statusField.options || [])) {
    optionByName[opt.name] = opt.id;
  }
  if (!optionByName['Todo'])        throw new Error('Status field missing "Todo" option.');
  if (!optionByName['Done'])        throw new Error('Status field missing "Done" option.');
  if (!optionByName['In Progress']) throw new Error('Status field missing "In Progress" option.');

  // Also need the numeric project id (not the project number)
  const projR = await gh(
    'project', 'list',
    '--owner', GH_OWNER,
    '--format', 'json',
  );
  if (!projR.ok) throw new Error(`gh project list failed: ${projR.stderr}`);
  const projData = parseJSON(projR.stdout);
  const proj = (projData?.projects || []).find(p => String(p.number) === String(PROJECT_NUM));
  if (!proj) throw new Error(`Project #${PROJECT_NUM} not found for owner ${GH_OWNER}.`);

  _projectMeta = {
    projectId:        proj.id,
    statusFieldId:    statusField.id,
    todoOptionId:     optionByName['Todo'],
    doneOptionId:     optionByName['Done'],
    inProgressOptionId: optionByName['In Progress'],
  };
  return _projectMeta;
}

/**
 * Add an issue to the project and return the item id.
 */
async function projectItemAdd(issueUrl) {
  const meta = await getProjectMeta();
  const r = await gh(
    'project', 'item-add', PROJECT_NUM,
    '--owner', GH_OWNER,
    '--url', issueUrl,
    '--format', 'json',
  );
  if (!r.ok) throw new Error(`gh project item-add failed: ${r.stderr}`);
  const data = parseJSON(r.stdout);
  return data?.id ?? data?.item?.id ?? null;
}

/**
 * Set the Status field on a project item.
 * statusKey must be one of: 'todo' | 'done' | 'inProgress'
 */
async function setProjectStatus(itemId, statusKey) {
  const meta = await getProjectMeta();
  const optionId = {
    todo:       meta.todoOptionId,
    done:       meta.doneOptionId,
    inProgress: meta.inProgressOptionId,
  }[statusKey];
  if (!optionId) throw new Error(`Unknown statusKey: ${statusKey}`);

  const r = await gh(
    'project', 'item-edit',
    '--project-id', meta.projectId,
    '--id', itemId,
    '--field-id', meta.statusFieldId,
    '--single-select-option-id', optionId,
  );
  if (!r.ok) throw new Error(`gh project item-edit (Status) failed: ${r.stderr}`);
}

/**
 * Fetch issue JSON by number. Includes labels, assignees, body.
 */
async function getIssue(issueNumber) {
  const r = await gh(
    'issue', 'view', String(issueNumber),
    '--repo', `${GH_OWNER}/${repoName()}`,
    '--json', 'number,title,body,labels,assignees,state,url',
  );
  if (!r.ok) return null;
  return parseJSON(r.stdout);
}

/** Extract the repo name from the git remote. Cached. */
let _repoName = null;
function repoName() {
  if (_repoName) return _repoName;
  // Try to extract from gh context (best effort; falls back to env)
  _repoName = process.env.GH_REPO || 'unknown-repo';
  return _repoName;
}

/**
 * Resolve the repo name. Prefers the explicit GH_REPO env var (interpolated as
 * ${GH_OWNER}/${GH_REPO} everywhere) and only falls back to `gh repo view` when
 * GH_REPO is unset. Resolved once and cached.
 *
 * NOTE: `gh repo view` resolves against the service's *current working directory's*
 * git remote, which is the SDLC-template repo — NOT the product repo. So when
 * GH_REPO is set it MUST win; otherwise every op would target the template repo
 * and fail (e.g. "label 'type:context' not found").
 */
async function ensureRepoName() {
  if (_repoName && _repoName !== 'unknown-repo') return _repoName;
  if (process.env.GH_REPO) {
    _repoName = process.env.GH_REPO.trim();
    return _repoName;
  }
  const r = await gh('repo', 'view', '--json', 'name', '--jq', '.name');
  if (r.ok && r.stdout) _repoName = r.stdout.trim();
  return _repoName;
}

/**
 * Given an issue, extract the current stage label value (the part after "stage:").
 * Returns null if none found.
 */
function currentStage(issue) {
  const labels = (issue?.labels || []).map(l => (typeof l === 'string' ? l : l.name));
  const sl = labels.find(l => l.startsWith('stage:'));
  return sl ? sl.slice('stage:'.length) : null;
}

/**
 * Given an issue, return the current assignee login or null.
 */
function currentAssignee(issue) {
  const assignees = issue?.assignees || [];
  if (!assignees.length) return null;
  const a = assignees[0];
  return typeof a === 'string' ? a : (a.login ?? null);
}

/**
 * Given an issue, return the issue number extracted from its URL or number field.
 */
function issueNumber(issue) {
  return issue?.number ?? null;
}

/**
 * Find the GitHub issue number for a story/epic by searching labels.
 * For register_story sub-issue linking we need the epic issue number.
 * Returns the issue number (integer) or null.
 */
async function findIssueByLabel(labelFilter) {
  await ensureRepoName();
  const r = await gh(
    'issue', 'list',
    '--repo', `${GH_OWNER}/${repoName()}`,
    '--label', labelFilter,
    '--json', 'number,title,labels,assignees,body,state,url',
    '--limit', '1',
  );
  if (!r.ok) return null;
  const arr = parseJSON(r.stdout);
  return (arr && arr.length > 0) ? arr[0] : null;
}

/**
 * Find an epic issue. Epics are identified by type:epic and a body/title
 * containing the epic_id.  We search by the epic_id in the title (convention:
 * title starts with the epic_id slug) or by a dedicated label.
 * Returns issue object or null.
 */
async function findEpicIssue(epicId) {
  await ensureRepoName();
  const r = await gh(
    'issue', 'list',
    '--repo', `${GH_OWNER}/${repoName()}`,
    '--label', 'type:epic',
    '--search', epicId,
    '--json', 'number,title,labels,assignees,body,state,url',
    '--limit', '10',
  );
  if (!r.ok) return null;
  const arr = parseJSON(r.stdout);
  if (!arr || !arr.length) return null;
  // Prefer exact match on title prefix
  return arr.find(i => i.title === epicId || i.title.startsWith(epicId)) || arr[0];
}

/**
 * Find a story issue by story_id (searched in title).
 */
async function findStoryIssue(storyId) {
  await ensureRepoName();
  const r = await gh(
    'issue', 'list',
    '--repo', `${GH_OWNER}/${repoName()}`,
    '--label', 'type:user-story',
    '--search', storyId,
    '--json', 'number,title,labels,assignees,body,state,url',
    '--limit', '10',
  );
  if (!r.ok) return null;
  const arr = parseJSON(r.stdout);
  if (!arr || !arr.length) return null;
  return arr.find(i => i.title === storyId || i.title.startsWith(storyId)) || arr[0];
}

/**
 * Resolve an issue's GraphQL node id (e.g. "I_kw…") by issue number or URL.
 * The addSubIssue mutation needs node ids, not issue numbers.
 * Returns { id, number } or null.
 */
async function getIssueNode(ref) {
  await ensureRepoName();
  const r = await gh(
    'issue', 'view', String(ref),
    '--repo', `${GH_OWNER}/${repoName()}`,
    '--json', 'id,number',
  );
  if (!r.ok) return null;
  return parseJSON(r.stdout);
}

/**
 * Link a child issue as a native GitHub sub-issue of a parent, via GraphQL.
 * Both arguments are GraphQL node ids. Returns the gh() result { ok, stdout, stderr }.
 */
async function linkSubIssue(parentNodeId, childNodeId) {
  return await gh(
    'api', 'graphql',
    '-f', 'query=mutation($p:ID!,$c:ID!){addSubIssue(input:{issueId:$p,subIssueId:$c}){subIssue{number}}}',
    '-f', `p=${parentNodeId}`,
    '-f', `c=${childNodeId}`,
  );
}

/**
 * Read the loop counter for an issue from its comments (parses "loop:<n>" comments).
 * Returns the current round count as recorded in the MOST RECENT loop:<n> comment.
 *
 * We intentionally use the last (most-recent) match rather than the maximum so
 * that posting a `loop:0` reset comment during a lane change genuinely lowers the
 * effective count back to 0.  Using max would make resets impossible.
 */
async function readLoopCounter(issueNum) {
  await ensureRepoName();
  const r = await gh(
    'issue', 'view', String(issueNum),
    '--repo', `${GH_OWNER}/${repoName()}`,
    '--json', 'comments',
  );
  if (!r.ok) return 0;
  const data = parseJSON(r.stdout);
  const comments = data?.comments || [];
  let last = 0;
  for (const c of comments) {
    const body = c.body || '';
    const m = body.match(/^loop:(\d+)$/m);
    if (m) {
      last = parseInt(m[1], 10);
    }
  }
  return last;
}

/**
 * Append a loop counter comment to an issue.
 */
async function postLoopComment(issueNum, round) {
  await ensureRepoName();
  await gh(
    'issue', 'comment', String(issueNum),
    '--repo', `${GH_OWNER}/${repoName()}`,
    '--body', `loop:${round}`,
  );
}

/**
 * Replace a stage label on an issue (remove old, add new).
 */
async function flipStageLabel(issueNum, fromStage, toStage) {
  await ensureRepoName();
  const r = await gh(
    'issue', 'edit', String(issueNum),
    '--repo', `${GH_OWNER}/${repoName()}`,
    '--remove-label', `stage:${fromStage}`,
    '--add-label', `stage:${toStage}`,
  );
  if (!r.ok) throw new Error(`Failed to flip stage label: ${r.stderr}`);
}

/**
 * Append text to a named section (## Section name) in an issue body.
 * If the section heading is not found, the text is appended at the end.
 */
function appendToSection(body, sectionHeading, text) {
  if (!text) return body;
  const heading = `## ${sectionHeading}`;
  const idx = body.indexOf(heading);
  if (idx === -1) {
    return `${body}\n\n${heading}\n${text}`;
  }
  // Find end of section (next ## heading or end of string)
  const afterHeading = idx + heading.length;
  const nextSection = body.indexOf('\n## ', afterHeading);
  const insertPos = nextSection === -1 ? body.length : nextSection;
  return body.slice(0, insertPos) + '\n' + text + body.slice(insertPos);
}

/**
 * Replace the body of a named section (## Section name) in an issue body with `text`.
 * Unlike appendToSection, this overwrites the section's existing content (everything
 * between this heading and the next `## ` heading). If the heading is not found, the
 * section is appended at the end. Used by update_context so re-running a stage refreshes
 * its section rather than stacking duplicates.
 */
function replaceSection(body, sectionHeading, text) {
  const heading = `## ${sectionHeading}`;
  const idx = body.indexOf(heading);
  if (idx === -1) {
    return `${body.replace(/\s+$/, '')}\n\n${heading}\n\n${text}\n`;
  }
  const afterHeading = idx + heading.length;
  const nextSection = body.indexOf('\n## ', afterHeading);
  const tail = nextSection === -1 ? '' : body.slice(nextSection);
  return `${body.slice(0, afterHeading)}\n\n${text}\n${tail}`;
}

/**
 * Find the single pinned context issue (label `type:context`). Returns the issue
 * object (number, body, url, …) or null if none exists yet.
 */
async function findContextIssue() {
  await ensureRepoName();
  const r = await gh(
    'issue', 'list',
    '--repo', `${GH_OWNER}/${repoName()}`,
    '--label', 'type:context',
    '--json', 'number,title,body,labels,url',
    '--limit', '1',
  );
  if (!r.ok) return null;
  const arr = parseJSON(r.stdout);
  return (arr && arr.length > 0) ? arr[0] : null;
}

/**
 * Update the body of an issue.
 */
async function updateIssueBody(issueNum, body) {
  await ensureRepoName();
  const r = await gh(
    'issue', 'edit', String(issueNum),
    '--repo', `${GH_OWNER}/${repoName()}`,
    '--body', body,
  );
  if (!r.ok) throw new Error(`Failed to update issue body: ${r.stderr}`);
}

/**
 * Post a comment on an issue.
 */
async function postComment(issueNum, comment) {
  await ensureRepoName();
  const r = await gh(
    'issue', 'comment', String(issueNum),
    '--repo', `${GH_OWNER}/${repoName()}`,
    '--body', comment,
  );
  if (!r.ok) throw new Error(`Failed to post comment: ${r.stderr}`);
}

/**
 * Map a stage to a project Status option key.
 */
function stageToStatus(stage) {
  if (stage === 'done') return 'done';
  if (stage === 'blocked') return 'inProgress';
  return 'inProgress';
}

// ── Single-driver guard ───────────────────────────────────────────────────────

/**
 * Check that the requester is the current assignee on an issue.
 * Returns null if ok; returns an error message string if refused.
 */
function singleDriverCheck(issue, requester) {
  const assignee = currentAssignee(issue);
  if (!assignee) return null; // no assignee yet — allow (shouldn't happen for existing issues)
  if (assignee.toLowerCase() !== requester.toLowerCase()) {
    return `Single-driver violation: issue is assigned to ${assignee}, but requester is ${requester}.`;
  }
  return null;
}

// ── Operations ────────────────────────────────────────────────────────────────

async function opRegisterEpic(body) {
  const { epic_id, requester, summary } = body;
  await ensureRepoName();

  // Determine service label from request body if present (optional extension)
  const serviceLabel = body.service ? `service:${body.service}` : null;

  const issueBody = [
    `## Epic: ${epic_id}`,
    '',
    summary || '',
  ].join('\n');

  const labels = ['type:epic', 'stage:epic'];
  if (serviceLabel) labels.push(serviceLabel);

  const args = [
    'issue', 'create',
    '--repo', `${GH_OWNER}/${repoName()}`,
    '--title', epic_id,
    '--body', issueBody,
    '--assignee', '@me',
    '--label', labels.join(','),
  ];

  const r = await gh(...args);
  if (!r.ok) {
    if (r.stderr.includes('Label') && r.stderr.includes("doesn't exist")) {
      throw Object.assign(new Error(`Missing label: ${r.stderr}`), { kind: 'missing_label' });
    }
    throw new Error(`gh issue create (epic) failed: ${r.stderr}`);
  }

  const issueUrl = r.stdout.trim();
  const itemId = await projectItemAdd(issueUrl);
  if (itemId) await setProjectStatus(itemId, 'todo');

  return { status: 'created', issue_url: issueUrl };
}

async function opRegisterStory(body) {
  const { story_id, epic_id, requester, summary } = body;
  await ensureRepoName();

  const issueBody = [
    `## Story: ${story_id}`,
    `Parent epic: ${epic_id}`,
    '',
    summary || '',
    '',
    '## BA spec',
    '',
    '## Tech design',
    '',
  ].join('\n');

  const labels = ['type:user-story', 'stage:ba'];

  const r = await gh(
    'issue', 'create',
    '--repo', `${GH_OWNER}/${repoName()}`,
    '--title', story_id,
    '--body', issueBody,
    '--assignee', '@me',
    '--label', labels.join(','),
  );
  if (!r.ok) {
    if (r.stderr.includes('Label') && r.stderr.includes("doesn't exist")) {
      throw Object.assign(new Error(`Missing label: ${r.stderr}`), { kind: 'missing_label' });
    }
    throw new Error(`gh issue create (story) failed: ${r.stderr}`);
  }

  const issueUrl = r.stdout.trim();
  const itemId = await projectItemAdd(issueUrl);
  if (itemId) await setProjectStatus(itemId, 'todo');

  // Nest the story as a native GitHub sub-issue of its parent epic.
  // addSubIssue needs GraphQL node ids (not issue numbers) for both parent and child.
  let nested = false;
  const epicIssue = await findEpicIssue(epic_id);
  if (epicIssue) {
    const parentNode = await getIssueNode(epicIssue.number);
    const childNode  = await getIssueNode(issueUrl);
    if (parentNode?.id && childNode?.id) {
      const linkR = await linkSubIssue(parentNode.id, childNode.id);
      if (linkR.ok) nested = true;
      else console.warn(`[administrator] addSubIssue failed for ${story_id}: ${linkR.stderr}`);
    }
    if (!nested) {
      // Graceful fallback: record the relationship via a comment so it is not lost.
      await gh(
        'issue', 'comment', String(epicIssue.number),
        '--repo', `${GH_OWNER}/${repoName()}`,
        '--body', `Sub-story registered: ${issueUrl} (${story_id})`,
      );
    }
  }

  return { status: 'created', issue_url: issueUrl, nested };
}

async function opAdvance(body) {
  const { story_id, from: fromStage, to: toStage, requester, summary, artifact_link, pr_link } = body;
  await ensureRepoName();

  const issue = await findStoryIssue(story_id);
  if (!issue) throw new Error(`Story issue not found for: ${story_id}`);

  const num = issueNumber(issue);

  // Single-driver check
  const driverErr = singleDriverCheck(issue, requester);
  if (driverErr) throw Object.assign(new Error(driverErr), { kind: 'single_driver' });

  // Read-before-write idempotency
  const stage = currentStage(issue);
  if (stage === toStage) {
    return { status: 'noop', detail: `Issue already at stage:${toStage}` };
  }

  // Loop guard: if this is a feedback-loop transition (from test/security → dev)
  const isLoopback = (fromStage === 'test' || fromStage === 'security') && toStage === 'dev';
  if (isLoopback) {
    const currentRound = await readLoopCounter(num);
    const newRound = currentRound + 1;
    if (newRound > MAX_ROUNDS) {
      // Escalate: flip to blocked instead of dev
      await flipStageLabel(num, stage || fromStage, 'blocked');
      await postComment(num, `Escalated to human: completing round ${newRound} would exceed MAX_ROUNDS (${MAX_ROUNDS}). Manual intervention required before the pipeline can continue.`);

      // Update project Status
      const itemR = await gh(
        'project', 'item-list', PROJECT_NUM,
        '--owner', GH_OWNER,
        '--format', 'json',
        '--limit', '100',
      );
      if (itemR.ok) {
        const items = parseJSON(itemR.stdout);
        const found = (items?.items || []).find(i => i.content?.url === issue.url);
        if (found) await setProjectStatus(found.id, 'inProgress');
      }

      return { status: 'escalated', detail: `Escalated to human: completing round ${newRound} would exceed MAX_ROUNDS (${MAX_ROUNDS}).` };
    }
    // Record the new round
    await postLoopComment(num, newRound);
  }

  // Flip the stage label
  await flipStageLabel(num, stage || fromStage, toStage);

  // Update issue body — append summary to the right section
  if (summary) {
    const sectionMap = {
      ba:   'BA spec',
      tech: 'Tech design',
    };
    const section = sectionMap[toStage];
    if (section) {
      const newBody = appendToSection(issue.body || '', section, summary);
      await updateIssueBody(num, newBody);
    }
  }

  // Post a comment with artifact/PR links
  const commentParts = [`Stage advanced: \`stage:${fromStage}\` → \`stage:${toStage}\``];
  if (artifact_link) commentParts.push(`Artifact: ${artifact_link}`);
  if (pr_link)       commentParts.push(`PR: ${pr_link}`);
  await postComment(num, commentParts.join('\n'));

  // Update project Status
  const targetStatus = stageToStatus(toStage);
  const itemR = await gh(
    'project', 'item-list', PROJECT_NUM,
    '--owner', GH_OWNER,
    '--format', 'json',
    '--limit', '100',
  );
  if (itemR.ok) {
    const items = parseJSON(itemR.stdout);
    const found = (items?.items || []).find(i => i.content?.url === issue.url);
    if (found) await setProjectStatus(found.id, targetStatus);
  }

  return { status: 'ok', from: fromStage, to: toStage };
}

async function opSetLane(body) {
  const { story_id, lane, requester } = body;
  await ensureRepoName();

  const issue = await findStoryIssue(story_id);
  if (!issue) throw new Error(`Story issue not found for: ${story_id}`);

  const driverErr = singleDriverCheck(issue, requester);
  if (driverErr) throw Object.assign(new Error(driverErr), { kind: 'single_driver' });

  const num = issueNumber(issue);
  const labels = (issue.labels || []).map(l => (typeof l === 'string' ? l : l.name));

  // Determine the current lane (if any) before we flip the label.
  const currentLaneLabel = labels.find(l => l.startsWith('lane:'));
  const currentLane = currentLaneLabel ? currentLaneLabel.slice('lane:'.length) : null;

  const otherLane = lane === 'be' ? 'fe' : 'be';
  const removeArgs = [];
  if (labels.includes(`lane:${otherLane}`)) removeArgs.push('--remove-label', `lane:${otherLane}`);

  const editArgs = [
    'issue', 'edit', String(num),
    '--repo', `${GH_OWNER}/${repoName()}`,
    '--add-label', `lane:${lane}`,
    ...removeArgs,
  ];

  const r = await gh(...editArgs);
  if (!r.ok) {
    if (r.stderr.includes('Label') && r.stderr.includes("doesn't exist")) {
      throw Object.assign(new Error(`Missing label: ${r.stderr}`), { kind: 'missing_label' });
    }
    throw new Error(`gh issue edit (set_lane) failed: ${r.stderr}`);
  }

  // Loop-counter reset on lane CHANGE.
  // If the lane is actually changing (be→fe or fe→be), the new lane begins a fresh
  // dev/verify cycle and the retry counter must restart at 0.  We post a `loop:0`
  // comment; readLoopCounter uses the most-recent match so this genuinely resets
  // the effective count.
  //
  // If the same lane is re-set (e.g. build engine re-runs within a lane after a
  // within-lane verify→dev failure), we must NOT reset — that would defeat the
  // per-lane loop guard.
  //
  // We also do NOT reset when there is no prior lane label (first-ever set_lane
  // call): the counter is already 0, so posting loop:0 would be harmless but
  // unnecessary; skipping keeps the comment history cleaner.
  const isLaneChange = currentLane !== null && currentLane !== lane;
  if (isLaneChange) {
    await postLoopComment(num, 0);
  }

  return { status: 'ok', lane, loop_reset: isLaneChange };
}

async function opFlagSecurity(body) {
  const { story_id, sensitive, requester } = body;
  await ensureRepoName();

  const issue = await findStoryIssue(story_id);
  if (!issue) throw new Error(`Story issue not found for: ${story_id}`);

  const driverErr = singleDriverCheck(issue, requester);
  if (driverErr) throw Object.assign(new Error(driverErr), { kind: 'single_driver' });

  const num = issueNumber(issue);
  const op = sensitive ? '--add-label' : '--remove-label';

  const r = await gh(
    'issue', 'edit', String(num),
    '--repo', `${GH_OWNER}/${repoName()}`,
    op, 'security-required',
  );
  if (!r.ok) {
    if (r.stderr.includes('Label') && r.stderr.includes("doesn't exist")) {
      throw Object.assign(new Error(`Missing label: ${r.stderr}`), { kind: 'missing_label' });
    }
    // For --remove-label on a label that isn't there, gh may succeed silently or error
    if (!sensitive) return { status: 'ok', sensitive: false }; // idempotent removal
    throw new Error(`gh issue edit (flag_security) failed: ${r.stderr}`);
  }

  return { status: 'ok', sensitive };
}

async function opGateMerge(body) {
  const { story_id, pr_link, requester } = body;
  await ensureRepoName();

  const issue = await findStoryIssue(story_id);
  if (!issue) throw new Error(`Story issue not found for: ${story_id}`);

  const driverErr = singleDriverCheck(issue, requester);
  if (driverErr) throw Object.assign(new Error(driverErr), { kind: 'single_driver' });

  // Prefer structured JSON output — stable across gh versions, unlike the
  // tab-delimited plain output. Note: `gh pr checks` exits NON-ZERO when any
  // check is failing/pending, so we parse stdout regardless of exit code and
  // only treat genuinely empty/unparseable output as an error.
  const jr = await gh('pr', 'checks', pr_link, '--json', 'name,state,bucket');
  const data = parseJSON(jr.stdout);
  if (Array.isArray(data)) {
    // `bucket` is gh's normalized category: pass | fail | pending | skipping | cancel.
    // Green-only policy: allow merge only when every check is in the "pass" bucket.
    const failing = data
      .filter(c => String(c.bucket || '').toLowerCase() !== 'pass')
      .map(c => ({ name: c.name, state: String(c.bucket || c.state || 'unknown').toLowerCase() }));
    if (failing.length > 0) return { allowed: false, failing };
    if (data.length === 0) return { allowed: false, failing: [], detail: 'No checks reported on the PR.' };
    return { allowed: true };
  }

  // Fallback: older gh without `--json`. Parse the tab-delimited plain output.
  // Each line is "<check-name>\t<state>\t<link>"; pass/success = green.
  const tr = jr.stdout ? jr : await gh('pr', 'checks', pr_link);
  if (!tr.stdout) {
    return { allowed: false, failing: [], detail: `gh pr checks produced no parseable output: ${tr.stderr}` };
  }
  const lines = tr.stdout.split('\n').filter(Boolean);
  const failing = [];
  for (const line of lines) {
    const parts = line.split('\t');
    if (parts.length < 2) continue;
    const name  = parts[0].trim();
    const state = parts[1].trim().toLowerCase();
    if (!['pass', 'success'].includes(state)) {
      failing.push({ name, state });
    }
  }

  if (failing.length > 0) {
    return { allowed: false, failing };
  }
  return { allowed: true };
}

async function opEpicCloseCheck(body) {
  const { epic_id, requester } = body;
  await ensureRepoName();

  const epicIssue = await findEpicIssue(epic_id);
  if (!epicIssue) throw new Error(`Epic issue not found for: ${epic_id}`);

  // single-driver applies to the epic issue
  const driverErr = singleDriverCheck(epicIssue, requester);
  if (driverErr) throw Object.assign(new Error(driverErr), { kind: 'single_driver' });

  // Find sibling stories — search for issues that reference this epic
  // Convention: sub-story issues have a comment from this service linking back.
  // We list all user-story issues and check if their body mentions epic_id.
  const r = await gh(
    'issue', 'list',
    '--repo', `${GH_OWNER}/${repoName()}`,
    '--label', 'type:user-story',
    '--search', epic_id,
    '--json', 'number,title,labels,state,url',
    '--limit', '100',
  );
  if (!r.ok) throw new Error(`gh issue list (epic siblings) failed: ${r.stderr}`);

  const siblings = parseJSON(r.stdout) || [];

  const remaining = [];
  for (const sib of siblings) {
    const sibLabels = (sib.labels || []).map(l => (typeof l === 'string' ? l : l.name));
    const isDone    = sibLabels.includes('stage:done');
    const isDropped = sibLabels.includes('dropped');
    if (!isDone && !isDropped) {
      remaining.push({ number: sib.number, title: sib.title, url: sib.url });
    }
  }

  if (remaining.length > 0) {
    return { status: 'open', remaining };
  }

  // All siblings done or dropped — close the epic
  const closeR = await gh(
    'issue', 'close', String(epicIssue.number),
    '--repo', `${GH_OWNER}/${repoName()}`,
  );
  if (!closeR.ok) throw new Error(`gh issue close (epic) failed: ${closeR.stderr}`);

  // Flip epic stage label to done
  const epicStage = currentStage(epicIssue);
  if (epicStage && epicStage !== 'done') {
    await gh(
      'issue', 'edit', String(epicIssue.number),
      '--repo', `${GH_OWNER}/${repoName()}`,
      '--remove-label', `stage:${epicStage}`,
      '--add-label', 'stage:done',
    );
  }

  // Update project Status to Done
  const itemR = await gh(
    'project', 'item-list', PROJECT_NUM,
    '--owner', GH_OWNER,
    '--format', 'json',
    '--limit', '100',
  );
  if (itemR.ok) {
    const items = parseJSON(itemR.stdout);
    const found = (items?.items || []).find(i => i.content?.url === epicIssue.url);
    if (found) await setProjectStatus(found.id, 'done');
  }

  return { status: 'closed', epic_id };
}

/**
 * register_context — create the single pinned "📋 Project Context" issue.
 * Idempotent: if one already exists (label type:context), returns it as a noop.
 * The issue mirrors the durable project context (problem, capabilities, stack,
 * epics, roadmap, decisions) and is kept fresh by update_context calls.
 */
async function opRegisterContext(body) {
  const { requester, summary } = body;
  await ensureRepoName();

  const existing = await findContextIssue();
  if (existing) {
    return { status: 'noop', detail: 'Context issue already exists', issue_url: existing.url };
  }

  const issueBody = [
    `# ${CONTEXT_ISSUE_TITLE}`,
    '',
    '> Auto-maintained by the Administrator. Mirrors the durable project context.',
    '> Updated automatically by the PRD, Epic Curator, Stack Picker, Scorer, and Tech agents.',
    '',
    '## Problem',
    '',
    summary || '_pending PRD_',
    '',
    '## Capabilities',
    '',
    '_pending PRD_',
    '',
    '## Stack',
    '',
    '_pending /sdlc-stack_',
    '',
    '## Epics',
    '',
    '_pending epic curation_',
    '',
    '## MVP roadmap',
    '',
    '_pending /sdlc-score_',
    '',
    '## Decisions',
    '',
    '_none yet_',
  ].join('\n');

  const r = await gh(
    'issue', 'create',
    '--repo', `${GH_OWNER}/${repoName()}`,
    '--title', CONTEXT_ISSUE_TITLE,
    '--body', issueBody,
    '--assignee', '@me',
    '--label', 'type:context',
  );
  if (!r.ok) {
    if (r.stderr.includes('Label') && r.stderr.includes("doesn't exist")) {
      throw Object.assign(new Error(`Missing label: ${r.stderr}`), { kind: 'missing_label' });
    }
    throw new Error(`gh issue create (context) failed: ${r.stderr}`);
  }

  const issueUrl = r.stdout.trim();

  // Pin it so it stays discoverable; pinning is best-effort (repos cap pins at 3).
  const node = await getIssueNode(issueUrl);
  if (node?.number) {
    await gh('issue', 'pin', String(node.number), '--repo', `${GH_OWNER}/${repoName()}`);
  }

  // Add to the board for visibility.
  const itemId = await projectItemAdd(issueUrl);
  if (itemId) await setProjectStatus(itemId, 'todo');

  return { status: 'created', issue_url: issueUrl };
}

/**
 * update_context — overwrite one named section of the context issue body.
 * Creates the context issue first if it does not exist yet (so callers don't
 * have to order register_context before their first update).
 */
async function opUpdateContext(body) {
  const { section, summary, requester } = body;
  await ensureRepoName();

  let issue = await findContextIssue();
  if (!issue) {
    await opRegisterContext({ requester });
    issue = await findContextIssue();
    if (!issue) throw new Error('Failed to create context issue before update.');
  }

  const newBody = replaceSection(issue.body || `# ${CONTEXT_ISSUE_TITLE}\n`, section, summary);
  await updateIssueBody(issue.number, newBody);

  return { status: 'ok', section, issue_url: issue.url };
}

/**
 * set_mvp_wave — tag an epic issue with exactly one mvp:<wave> label
 * (mvp:mvp | mvp:wave-2 | mvp:wave-3), removing any other mvp:* label first.
 * Emitted by the Scorer when it writes docs/mvp_roadmap.md.
 */
async function opSetMvpWave(body) {
  const { epic_id, wave, requester } = body;
  await ensureRepoName();

  const epicIssue = await findEpicIssue(epic_id);
  if (!epicIssue) throw new Error(`Epic issue not found for: ${epic_id}`);

  const driverErr = singleDriverCheck(epicIssue, requester);
  if (driverErr) throw Object.assign(new Error(driverErr), { kind: 'single_driver' });

  const num = issueNumber(epicIssue);
  const labels = (epicIssue.labels || []).map(l => (typeof l === 'string' ? l : l.name));
  const targetLabel = `mvp:${wave}`;

  if (labels.includes(targetLabel)) {
    return { status: 'noop', detail: `Epic already tagged ${targetLabel}` };
  }

  const removeArgs = [];
  for (const w of VALID_WAVES) {
    const lbl = `mvp:${w}`;
    if (lbl !== targetLabel && labels.includes(lbl)) removeArgs.push('--remove-label', lbl);
  }

  const r = await gh(
    'issue', 'edit', String(num),
    '--repo', `${GH_OWNER}/${repoName()}`,
    '--add-label', targetLabel,
    ...removeArgs,
  );
  if (!r.ok) {
    if (r.stderr.includes('Label') && r.stderr.includes("doesn't exist")) {
      throw Object.assign(new Error(`Missing label: ${r.stderr}`), { kind: 'missing_label' });
    }
    throw new Error(`gh issue edit (set_mvp_wave) failed: ${r.stderr}`);
  }

  return { status: 'ok', epic_id, wave };
}

/**
 * create_project — bootstrap a brand-new product repo + board for a new project.
 * Runs `gh repo create`, creates a Projects v2 board, and seeds the canonical
 * labels + Status/Stage/Lane fields. Only for genuinely new products (an
 * improvement to an existing platform reuses its repo and never calls this).
 *
 * Returns repo_url + project_number. The operator (or /sdlc-init) must persist
 * GH_REPO and PROJECT_NUMBER into administrator/.env; this op also updates them
 * in memory so subsequent ops in this process target the new repo/board.
 */
async function opCreateProject(body) {
  const { repo, requester, description, private: isPrivate } = body;
  if (!GH_OWNER) throw new Error('GH_OWNER must be set to create a project repo.');

  // Strip any owner/ prefix — we always create under GH_OWNER.
  const repoName_ = repo.includes('/') ? repo.split('/').pop() : repo;
  const fullRepo  = `${GH_OWNER}/${repoName_}`;

  // 1. Create the repository (private by default).
  const visibility = isPrivate === false ? '--public' : '--private';
  const createArgs = ['repo', 'create', fullRepo, visibility];
  if (description) createArgs.push('--description', description);
  const repoR = await gh(...createArgs);
  if (!repoR.ok) {
    if (repoR.stderr.includes('Name already exists') || repoR.stderr.includes('already exists')) {
      throw new Error(`Repo ${fullRepo} already exists — refusing to recreate. Use the existing repo.`);
    }
    throw new Error(`gh repo create failed: ${repoR.stderr}`);
  }
  const repoUrl = `https://github.com/${fullRepo}`;

  // 2. Create the Projects v2 board.
  const projR = await gh(
    'project', 'create',
    '--owner', GH_OWNER,
    '--title', `${repoName_} pipeline`,
    '--format', 'json',
  );
  if (!projR.ok) throw new Error(`gh project create failed: ${projR.stderr}`);
  const projData = parseJSON(projR.stdout);
  const projectNumber = projData?.number ?? null;

  // 3. Seed the canonical labels (idempotent — "already exists" is success).
  const labelMisses = [];
  for (const { name, color, desc } of CANONICAL_LABELS) {
    const lr = await gh(
      'label', 'create', name,
      '--repo', fullRepo,
      '--color', color,
      '--description', desc,
    );
    if (!lr.ok && !lr.stderr.includes('already exists')) labelMisses.push(name);
  }

  // 4. Create Status / Stage / Lane single-select fields.
  if (projectNumber) {
    await gh('project', 'field-create', String(projectNumber), '--owner', GH_OWNER,
      '--name', 'Status', '--data-type', 'SINGLE_SELECT',
      '--single-select-options', 'Todo,In Progress,Done');
    await gh('project', 'field-create', String(projectNumber), '--owner', GH_OWNER,
      '--name', 'Stage', '--data-type', 'SINGLE_SELECT',
      '--single-select-options', 'prd,epic,ba,stack,ux,tech,dev,test,security,blocked,done');
    await gh('project', 'field-create', String(projectNumber), '--owner', GH_OWNER,
      '--name', 'Lane', '--data-type', 'SINGLE_SELECT',
      '--single-select-options', 'be,fe');
  }

  // 5. Point this process at the new repo/board so following ops target it.
  _repoName   = repoName_;
  _projectMeta = null;            // force re-discovery against the new board
  if (projectNumber) PROJECT_NUM = String(projectNumber);

  return {
    status: 'created',
    repo_url: repoUrl,
    project_number: projectNumber,
    labels_failed: labelMisses,
    note: 'Persist GH_REPO and PROJECT_NUMBER into administrator/.env, then restart the service.',
  };
}

// ── Op dispatcher ─────────────────────────────────────────────────────────────

async function dispatch(body) {
  switch (body.op) {
    case 'register_epic':    return await opRegisterEpic(body);
    case 'register_story':   return await opRegisterStory(body);
    case 'advance':          return await opAdvance(body);
    case 'set_lane':         return await opSetLane(body);
    case 'flag_security':    return await opFlagSecurity(body);
    case 'gate_merge':       return await opGateMerge(body);
    case 'epic_close_check': return await opEpicCloseCheck(body);
    case 'register_context': return await opRegisterContext(body);
    case 'update_context':   return await opUpdateContext(body);
    case 'set_mvp_wave':     return await opSetMvpWave(body);
    case 'create_project':   return await opCreateProject(body);
    default: throw new Error(`Unknown op: ${body.op}`);
  }
}

// ── Validation ────────────────────────────────────────────────────────────────

/**
 * Validate the request body. Returns an array of error strings (empty = valid).
 */
function validate(body) {
  const errors = [];

  if (!body || typeof body !== 'object') {
    return ['Request body must be a JSON object.'];
  }

  if (!body.op) {
    errors.push('Missing required field: op');
  } else if (!KNOWN_OPS.has(body.op)) {
    errors.push(`Unknown op: "${body.op}". Must be one of: ${[...KNOWN_OPS].join(', ')}`);
  }

  if (!body.idempotency_key) {
    errors.push('Missing required field: idempotency_key');
    // NOTE: presence-validated only; request-level dedup not implemented (see README Known limitations)
  }

  if (errors.length > 0) return errors; // can't check per-op fields without a valid op

  const required = REQUIRED_FIELDS[body.op] || [];
  for (const field of required) {
    if (body[field] === undefined || body[field] === null || body[field] === '') {
      errors.push(`Missing required field for op "${body.op}": ${field}`);
    }
  }

  // Stage value validation
  if (body.from && !VALID_STAGES.has(body.from)) {
    errors.push(`Invalid "from" stage: "${body.from}"`);
  }
  if (body.to && !VALID_STAGES.has(body.to)) {
    errors.push(`Invalid "to" stage: "${body.to}"`);
  }

  // Lane value validation
  if (body.lane && !VALID_LANES.has(body.lane)) {
    errors.push(`Invalid "lane": "${body.lane}". Must be one of: ${[...VALID_LANES].join(', ')}`);
  }

  // MVP wave validation (set_mvp_wave)
  if (body.wave && !VALID_WAVES.has(body.wave)) {
    errors.push(`Invalid "wave": "${body.wave}". Must be one of: ${[...VALID_WAVES].join(', ')}`);
  }

  // Context section validation (update_context)
  if (body.section && body.op === 'update_context' && !CONTEXT_SECTIONS.has(body.section)) {
    errors.push(`Invalid "section": "${body.section}". Must be one of: ${[...CONTEXT_SECTIONS].join(', ')}`);
  }

  return errors;
}

// ── HTTP server ───────────────────────────────────────────────────────────────

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => { data += chunk; });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function json(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const { method, url } = req;

  // Health check — no auth required
  if (method === 'GET' && url === '/healthz') {
    return json(res, 200, { status: 'ok' });
  }

  // Transition endpoint
  if (method === 'POST' && url === '/transition') {
    // Auth
    const auth = req.headers['authorization'] || '';
    if (!auth.startsWith('Bearer ') || auth.slice('Bearer '.length) !== ADMIN_TOKEN) {
      return json(res, 401, { status: 'error', detail: 'Unauthorized: missing or invalid Bearer token.' });
    }

    // Parse body
    let rawBody;
    try { rawBody = await readBody(req); }
    catch (e) {
      return json(res, 400, { status: 'error', detail: `Failed to read request body: ${e.message}` });
    }

    let body;
    try { body = JSON.parse(rawBody); }
    catch (e) {
      return json(res, 400, { status: 'error', detail: `Invalid JSON: ${e.message}` });
    }

    // Validate
    const errors = validate(body);
    if (errors.length > 0) {
      return json(res, 400, { status: 'error', detail: errors.join('; ') });
    }

    // Check env config for ops that need board access.
    // create_project is the exception: it CREATES the board, so it needs only GH_OWNER
    // (PROJECT_NUMBER is intentionally blank for a new product until this op returns it).
    if (body.op === 'create_project') {
      if (!GH_OWNER) {
        return json(res, 503, {
          status: 'error',
          detail: 'GH_OWNER must be set in the environment before using create_project.',
        });
      }
    } else if (!GH_OWNER || !PROJECT_NUM) {
      return json(res, 503, {
        status: 'error',
        detail: 'GH_OWNER and PROJECT_NUMBER must be set in the environment before using this op.',
      });
    }

    // Dispatch
    try {
      const result = await dispatch(body);
      return json(res, 200, result);
    } catch (err) {
      if (err.kind === 'single_driver') {
        return json(res, 409, { status: 'error', detail: err.message });
      }
      if (err.kind === 'missing_label') {
        return json(res, 502, { status: 'error', detail: err.message });
      }
      console.error(`[administrator] op=${body.op} error:`, err.message);
      return json(res, 502, { status: 'error', detail: err.message });
    }
  }

  // 404 for everything else
  return json(res, 404, { status: 'error', detail: `Not found: ${method} ${url}` });
});

server.listen(PORT, () => {
  console.log(`[administrator] Listening on port ${PORT}`);
  if (GH_OWNER) console.log(`[administrator] GH_OWNER=${GH_OWNER}  PROJECT_NUMBER=${PROJECT_NUM}`);
});

server.on('error', err => {
  console.error('[administrator] Server error:', err);
  process.exit(1);
});

process.on('SIGINT',  () => { console.log('\n[administrator] Shutting down.'); server.close(); process.exit(0); });
process.on('SIGTERM', () => { console.log('\n[administrator] Shutting down.'); server.close(); process.exit(0); });
