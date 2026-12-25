# In-app assistant

A side panel where a signed-in practitioner asks about their own screening work
and how to use the app. It is being built in stages. This page separates what is
**in this tree** from the **contract** the remaining work must meet. Move items
up only after reading the code that implements them.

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

## Contract (check the code before relying on any of this)

- **Server-built context.** The browser sends only the typed text, history and
  current path. The server rebuilds any record context from the database under
  the signed-in practitioner: authentication, `practitionerGate`,
  `practitioner_id` and deleted and archived rules, as in `AGENTS.md`. The path
  and history are untrusted input, never authority.
- **Read-only tools, no writes.** No tool inserts, updates or deletes records,
  sends messages or creates share links. A proposal is a link to an existing
  screen where the practitioner reviews and confirms under that screen's gates.
- **What the provider receives.** No client names, dates of birth, notes or
  record ids in server-built context. **Text the practitioner types is sent to
  the provider as written**, including any name or detail in it, and so is
  chat history. The UI must say so.
- Replies use screening vocabulary and make no clinical claims.
- When off, the endpoint does not call any provider.

## Owner checklist before enabling

1. Review the chosen provider's terms and data handling: retention, training
   use, processing region, subprocessors, and whether a BAA or equivalent is
   available. With OpenRouter, review the routed model provider too.
2. Approve legal text covering it (privacy notice and subprocessor list, and
   the notice that typed text is sent). Legal changes follow the governed
   document process.
3. Set a spend cap on the provider key, at the provider, on a key used only here.
4. Confirm the privacy and vocabulary tests pass on the exact revision.
5. Set the four variables server-side on Vercel (never `NEXT_PUBLIC_`), release
   by the RUNBOOK, and verify. To turn it off, unset `POSTURE_ASSISTANT_ENABLED`
   and redeploy.

## Adding a tool

1. Confirm it only reads. Give it a strict Zod input schema; never take a
   practitioner id or other authority from the model.
2. Scope every query to the signed-in practitioner and exclude deleted (and,
   where it applies, archived) clients.
3. Return the minimum fields, with no names, dates of birth, notes or ids.
4. Register it with the assistant's tool list and add tests next to it under
   `lib/assistant/` for: owner scoping (another practitioner's record is not
   returned), deleted and archived clients, the exact provider-bound payload
   (no forbidden fields), bad input, and no write calls.
5. Run `npx vitest run lib/assistant lib/ui-vocabulary.test.ts`.
