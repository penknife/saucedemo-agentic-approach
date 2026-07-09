# QA Workflow Triage

This repo already has a pipeline for turning requirements into reviewed Playwright
tests (`/run-qa-pipeline`, backed by `.claude/agents/01-04-*.md`). This rule covers
**when to use it** and where to route work it doesn't handle.

## First Action: Triage

Classify the request before touching any file:

1. **Trivial** (typo, single locator fix, one assertion message, config value) →
   handle directly. No pipeline needed.
2. **New test coverage from requirements/acceptance criteria** → run
   `/run-qa-pipeline "<requirements text>"`. Do not hand-write the test-cases file
   or spec yourself — the pipeline's reviewer stages (Stage 2, Stage 4) enforce
   the coverage rules (happy/negative/edge/role-based cases, TC ID format,
   `data-test` locator conventions) that a one-off write would skip.
3. **Bug in an existing spec or page object** → diagnose directly: read the
   failing test output, find the root cause, apply the minimal fix, rerun the
   affected spec. There's no dedicated `debugger` agent in this repo — if the
   failure is in unfamiliar code, dispatch the `Explore` subagent to locate the
   relevant page object/component first, then fix it yourself.
4. **CI / Docker workflow changes** (`.github/workflows/playwright.yml`,
   `package.json` Playwright version bumps) → handle directly per CLAUDE.md's CI
   section (image tag must match `@playwright/test` in `package-lock.json`), then
   run `/code-review` on the diff before treating it as done.
5. **Reviewing an already-written diff** (not going through the pipeline) →
   `/code-review`. Add `/security-review` if the change touches auth, secrets, or
   `tests/fixture/env.ts`.
6. **Confirming a fix/feature actually works** (not just passes typecheck) →
   `/verify` or the `run` skill to launch the suite/app and observe behavior.
7. **Requirements ambiguous** → ask ONE round of clarifying questions before
   invoking Stage 1 of the pipeline.

## Routing Table

| Need | Use |
|------|-----|
| New test cases from requirements | `/run-qa-pipeline` |
| Review a current diff for bugs | `/code-review` |
| Security review before merge | `/security-review` |
| Verify a fix/feature manually | `/verify` |
| Run the app/suite to see it working | `run` skill |
| Investigate unfamiliar code before fixing | `Explore` subagent |
| Reuse/simplification cleanup (not bug hunting) | `/simplify` |
| Deep multi-agent review of the whole branch | `/code-review ultra` |

## Notes on the Existing Pipeline

- Stages and rejection loops are defined in `.claude/commands/run-qa-pipeline.md`;
  don't duplicate that logic here — this file only decides *whether* to invoke it.
- Default mode pauses for approval between stages; pass `--auto` in the
  requirements text to run all four stages without pausing (still stops on a hard
  blocker or exhausted retries).
- This repo has no `TeamCreate`/parallel-teammate primitive available — the
  pipeline's "quality gate" is the sequential reviewer stages (2 and 4), not a
  spawned team. Don't introduce team-based phrasing when extending this pipeline.
