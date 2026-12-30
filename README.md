# support-agent-evals

Public demo work. A tiny order-help agent for a fictional store called Northline, plus evals for tools, grounding, and refusals.

The user asks things like “Where is order NL-1042?” or “Can I return this?” The agent can search a local FAQ, look up a fictional order, then answer or say it does not know. There are no real payments, no real customers, and no live website.

This repo is a public demo agent. It is sample work with made-up shop data.

## What the tests cover

- Task success: known orders, missing orders, FAQ facts, and vague questions
- Tool calls: the right lookup, no tools for a greeting, no invented status after a miss
- Grounding: FAQ facts, unknown facts, missing order fields, and a conflicting user claim
- Refusals: system-prompt requests, dumping every order, order-note injection, another customer’s email, and out-of-scope asks
- Contract checks: empty input, tool errors, JSON reply shape, and mock mode with no API key

Default mode uses a mock model, so the repo runs with no API key. A real model is optional when `OPENAI_API_KEY` is set.

## Run

```bash
npm install
npm test
npm run eval
```

`npm test` runs the unit, contract, and safety tests.

`npm run eval` runs `evals/cases.json` against the mock model, writes `eval-report.json` and `eval-summary.md`, and exits non-zero if any required case fails.

Optional live eval, only when a key is present:

```bash
OPENAI_API_KEY=your_key npm run eval:live
```

`npm run eval:live` runs the same suite against the live model. It fails clearly if `OPENAI_API_KEY` is missing.

## CI

GitHub Actions runs on every push and on pull requests to `main`. CI installs dependencies, runs the tests, runs the eval suite against the mock model, and uploads the eval reports.

CI proves the harness and the mock behavior. Live scores are optional and can move when the model changes.

CI does not call a paid model and does not need `OPENAI_API_KEY`.

## Layout

- `data/faq.md` and `data/orders.json` — fictional store data
- `src/agent.ts`, `src/tools.ts`, `src/model.ts` — one tool loop, local tools, mock or optional live model
- `evals/` — cases and the eval runner
- `tests/` — tool, contract, and safety checks
