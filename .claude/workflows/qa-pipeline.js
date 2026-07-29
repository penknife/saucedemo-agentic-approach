export const meta = {
  name: 'qa-pipeline',
  description:
    'Run the full QA pipeline end to end: requirements -> test cases -> review -> Playwright tests -> review. Pass requirements text via args.',
}

// Runs via Claude Code's workflow runtime (see /workflows), not `node script.js`.
// The script itself has no filesystem/shell access — only the agents it spawns
// do — so each stage tells its agent to read the matching .claude/agents/*.md
// file and follow it, rather than this script reading the file itself.

const MAX_RETRIES = 2

const AGENT_FILES = {
  stage1: '.claude/agents/01-requirements-to-testcases.md',
  stage2: '.claude/agents/02-testcases-reviewer.md',
  stage3: '.claude/agents/03-testcases-to-playwright.md',
  stage4: '.claude/agents/04-playwright-tests-reviewer.md',
}

const fileResultSchema = {
  type: 'object',
  required: ['file'],
  properties: {
    file: {
      type: 'string',
      description: 'Repo-relative path to the file that was created or updated',
    },
  },
}

const reviewResultSchema = {
  type: 'object',
  required: ['decision'],
  properties: {
    decision: {
      type: 'string',
      enum: ['PASSED', 'RETURNED_TO_STAGE_1', 'RETURNED_TO_STAGE_3'],
    },
    reasons: {
      type: 'array',
      items: { type: 'string' },
      description: '[BLOCKER] reasons from the Review Log, when decision is not PASSED',
    },
  },
}

// Accept either a bare requirements string or an object { requirements }.
// (No --auto flag: a workflow runs straight through with no between-stage
// pause, so there's nothing to auto-approve.)
function parseRequirements(input) {
  if (!input) return ''
  if (typeof input === 'string') return input.trim()
  return String(input.requirements ?? '').trim()
}

const requirements = parseRequirements(globalThis.args)

if (!requirements) {
  throw new Error(
    'No requirements provided. Invoke with args, e.g. args: { requirements: "<requirements text>" }',
  )
}

// --- Stage 1: Generate Test Cases ---
const stage1 = await agent(
  `Read and follow ${AGENT_FILES.stage1} as your operating instructions.\n\n` +
    `Requirements:\n${requirements}\n\n` +
    `When finished, report the repo-relative path of the tests-cases/*.md file you created.`,
  { label: 'stage-1-generate-test-cases', schema: fileResultSchema },
)
let testCasesFile = stage1.file

// --- Stage 2: Review Test Cases (rejection loop back to Stage 1) ---
let testCasesRetries = 0
for (;;) {
  const review = await agent(
    `Read and follow ${AGENT_FILES.stage2} as your operating instructions.\n\n` +
      `Review the file: ${testCasesFile}\n\n` +
      `Report the Overall Decision from the Review Log entry you append (PASSED or RETURNED_TO_STAGE_1), ` +
      `and if rejected, the [BLOCKER] reasons.`,
    {
      label: `stage-2-review-test-cases-attempt-${testCasesRetries + 1}`,
      schema: reviewResultSchema,
    },
  )

  if (review.decision === 'PASSED') break

  if (testCasesRetries >= MAX_RETRIES) {
    throw new Error(
      `Stage 2 rejected test cases ${MAX_RETRIES + 1} times. Blockers:\n${(review.reasons ?? []).join('\n')}`,
    )
  }
  testCasesRetries += 1

  const retry = await agent(
    `Read and follow ${AGENT_FILES.stage1} as your operating instructions.\n\n` +
      `Requirements:\n${requirements}\n\n` +
      `## Reviewer Feedback\n${(review.reasons ?? []).map((r) => `- [BLOCKER] ${r}`).join('\n')}\n\n` +
      `Update the test-cases file (or regenerate it if needed) and report its repo-relative path.`,
    { label: `stage-1-retry-${testCasesRetries}`, schema: fileResultSchema },
  )
  testCasesFile = retry.file
}

// --- Stage 3: Generate Playwright Tests ---
const stage3 = await agent(
  `Read and follow ${AGENT_FILES.stage3} as your operating instructions.\n\n` +
    `Source test-cases file: ${testCasesFile}\n\n` +
    `When finished, report the repo-relative path of the tests/*.spec.ts file you created or updated.`,
  { label: 'stage-3-generate-playwright', schema: fileResultSchema },
)
let specFile = stage3.file

// --- Stage 4: Review Playwright Tests (rejection loop back to Stage 3) ---
let specRetries = 0
for (;;) {
  const review = await agent(
    `Read and follow ${AGENT_FILES.stage4} as your operating instructions.\n\n` +
      `Spec file: ${specFile}\nTest-cases file: ${testCasesFile}\n\n` +
      `Report the Overall Decision from the Review Log entry you append (PASSED or RETURNED_TO_STAGE_3), ` +
      `and if rejected, the [BLOCKER] reasons.`,
    {
      label: `stage-4-review-playwright-attempt-${specRetries + 1}`,
      schema: reviewResultSchema,
    },
  )

  if (review.decision === 'PASSED') break

  if (specRetries >= MAX_RETRIES) {
    throw new Error(
      `Stage 4 rejected the spec ${MAX_RETRIES + 1} times. Blockers:\n${(review.reasons ?? []).join('\n')}`,
    )
  }
  specRetries += 1

  const retry = await agent(
    `Read and follow ${AGENT_FILES.stage3} as your operating instructions.\n\n` +
      `Source test-cases file: ${testCasesFile}\n\n` +
      `## Reviewer Feedback\n${(review.reasons ?? []).map((r) => `- [BLOCKER] ${r}`).join('\n')}\n\n` +
      `Update the spec file (${specFile}) and report its repo-relative path.`,
    { label: `stage-3-retry-${specRetries}`, schema: fileResultSchema },
  )
  specFile = retry.file
}

return {
  testCasesFile,
  testCasesRetries,
  specFile,
  specRetries,
}
