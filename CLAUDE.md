# Ouroboros: notes for coding agents and contributors

Ouroboros watches a Cloudflare account for runaway usage, explains it, and proposes a fix that runs only after a human approves. See `README.md` for the overview and `docs/FINDINGS.md` for what Cloudflare's analytics actually return.

## Layout

- `src/core/`: plain TypeScript with no Workers APIs: the collector (GraphQL + REST), detectors, pricing, fix requests, the Workers AI stream parser. Unit tests live next to the code (`*.test.ts`).
- `src/monitor.ts`: `Monitor` agent, one per watched account. Holds incidents and scans, and accepts approvals.
- `src/chat.ts`: `Chat` agent, one per visitor. Reads from `Monitor` and can't change anything.
- `src/workflows.ts`: `ScanWorkflow` (collect, detect, record) and `IncidentWorkflow` (explain, wait for approval, apply, re-check).
- `src/app.tsx`: React UI.
- `demo/`: a deliberately broken Worker used to show detection. Every bug has a hard stop.

## Commands

```sh
npm run dev      # local dev server, needs .dev.vars (see README)
npm test         # unit tests (node --test)
npm run check    # oxfmt --check, oxlint, tsc
npm run types    # regenerate env.d.ts after editing wrangler.jsonc
npm run deploy
```

## Rules

- **Detection is rules, not the model.** The LLM only explains a finding that the rules already made, and it never sees or quotes costs.
- **Never change a user's account without an approval.** New fix types go through `fixRequest()` in `src/core/fixes.ts`, so they show the exact request and support dry runs.
- **Tokens are secrets.** Don't log them, put them in errors, or return them to the client.
- **Check field names against the live GraphQL schema** (introspection) before using them. `docs/FINDINGS.md` lists the ones verified so far.
- **Check the installed Agents SDK types** before using an API. The SDK changes quickly.
- **Plain writing** in UI text and docs. Costs are always labelled as estimates.
