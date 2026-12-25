# In-app assistant

A side panel where a signed-in practitioner asks about their own screening work
and how to use the app. It is being built in stages, and each section below says
how far to trust it. Where this page and the code differ, the code wins.

## In this tree

- `lib/assistant/config.server.ts`: `assistantConfiguration()` returns
  `undefined` (off) unless all four variables are valid.

| Variable | Value |
|---|---|
| `POSTURE_ASSISTANT_ENABLED` | exactly `1` to enable; off by default |
| `POSTURE_ASSISTANT_PROVIDER` | `openrouter` or `deepseek` |
| `POSTURE_ASSISTANT_API_KEY` | server-only secret, non-blank |
| `POSTURE_ASSISTANT_MODEL` | provider model id, non-blank |

  The variables are separate from the workout builder's, so configuring one
  never enables the other.
- `lib/assistant/contracts.ts`: strict Zod wire schemas for
  `POST /api/assistant`. Request: `message` (1 to 2000 characters after
  trimming), `history` (at most 12 messages of up to 4000 characters) and
  `page.pathname`. Response: `reply` (up to 6000), `sources` (at most 8) and
  `proposals` (at most 3), each with a relative `href` that starts with `/`
  (the schema checks only that first character).

## Server (check that these files exist in your tree)

This section was written from the server implementation before it was merged
with this page. `lib/assistant/handler.server.ts` and its neighbours are the
authority; if they are missing, read this as the contract.

- `app/api/assistant/route.ts` calls `lib/assistant/handler.server.ts`. In
  order: 404 when off, 401 signed out, `practitionerGate`, strict rate limits
  (20 a minute, 200 a day per practitioner), schema check. Responses are
  `no-store`, message content is not logged, the deadline is 25 seconds.
- **Server-built context** (`context.server.ts`): the browser sends only typed
  text, history and pathname. Records are read with the signed-in user's RLS
  client, not the service role (used only for rate limiting), filtered by
  `practitioner_id`. Archived and deleted clients never resolve.
- **Read-only tools** (`tools.server.ts`), at most 4 tool rounds. No tool
  writes. A proposal is a link built by the server from a fixed list of kinds;
  model text never becomes a URL.
- **Reply guard** (`agent.server.ts`): links and markup are stripped, and a
  reply that breaks screening vocabulary is replaced with a fixed one.

## What the provider receives

- Record names, record ids and notes are not put in the context. Records appear
  as per-request aliases such as `client_1`.
- **Sent:** screening data the tools read (assessment dates, status, measured
  findings and scores, workout metadata) and the practitioner's typed text and
  history.
- `privacy.ts` replaces the practitioner's own client names, email addresses,
  dates, phone numbers, ids and long tokens in typed text. **Everything else
  typed is sent as written**: a symptom, a nickname, a misspelled name, the name
  of someone not on the client list. The UI must say so.

## UI (contract, not yet seen in code)

A side panel that posts to `POST /api/assistant`, shows the reply, sources and
proposals, never acts on a proposal by itself, says what typed text is sent, and
uses screening vocabulary. Proposals open existing screens, where the
practitioner confirms under that screen's own gates.

## Owner checklist before enabling

1. Review the chosen provider's terms and data handling: retention, training
   use, processing region, subprocessors, and whether a BAA or equivalent is
   available. With OpenRouter, review the routed model provider too (the request
   asks for `data_collection: 'deny'`; DeepSeek has no such flag).
2. Approve legal text covering it (privacy notice and subprocessor list, the
   screening data listed above, and the notice that typed text is sent).
3. Set a spend cap at the provider on a key used only here. Rate limits bound
   each practitioner, not the total bill.
4. Confirm the assistant tests pass on the exact revision.
5. Set the four variables server-side on Vercel (never `NEXT_PUBLIC_`), release
   by the RUNBOOK, and verify. To turn it off, unset `POSTURE_ASSISTANT_ENABLED`
   and redeploy.

## Adding a tool

1. Add it to `TOOLS` in `lib/assistant/tools.server.ts` with `tool(usage,
   strictZodSchema, run)`. It must only read. The usage string is shown to the
   model.
2. Query through `context.db` (never the service role), filter by
   `context.practitionerId`, and resolve records from aliases with the existing
   helpers so archived and deleted clients stay invisible. Never accept an id or
   other authority from the model.
3. Return aliases and the minimum fields. No names, ids, notes or practitioner
   free text; pass database strings through the existing `code()` filter.
4. Extend `lib/assistant/handler.test.ts`: owner scoping, archived and deleted
   clients, the exact provider-bound payload (no forbidden fields), bad input,
   and no write calls.
5. Run `npx vitest run lib/assistant lib/ui-vocabulary.test.ts`.
