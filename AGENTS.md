<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

- Luna API lives in TanStack server routes under src/routes/api (logic in src/server/handlers.ts, loaded by dynamic import) — keeps the old /api contract the views call via apiFetch (bearer token).
- Roblox Studio plugin endpoints live under /api/public/studio/* and authenticate by pairing code — Studio cannot send a user session.
- Creation playbooks live in a typed server-only catalog, selected from the request and recent context with verification always included; preserve assistant formats and plan authorization while bounding prompt size.
- Keep the vector logo geometry shared between the React logo and public SVG/favicon assets; use semantic CSS tokens in the app and fixed export colors in standalone files so both remain consistent.
- Mission Thinking is a validated per-request mode carried through chat and plan execution; use SDK-native reasoning effort while preserving the selected model and never expose private reasoning.
- Studio mutations require an accepted plan owned by the caller; arbitrary Luau also requires exact-code local plugin approval and a persisted execution receipt to prevent replay after lost replies, since execution is not sandboxed.
- Multi-edit stages exact unique replacements before writing, checks current editor source, and attempts rollback with one undo recording; never overwrite ambiguous or concurrently changed code.
- Step audio is synthesized locally after a user gesture and derived from plan status transitions outside React state updaters; history and unchanged polls remain silent.
- Persist mission tool start/result activities and poll them through the owner-verified plans endpoint; stateless server memory cannot provide reliable live progress.
- Export Roblox places as validated XML .rbxlx with complete scripts and primitives, never invented external asset IDs; downloads must authenticate and match the export owner.
- Batch Studio insertions preflight paths and current sources, use one Undo recording, and explicitly roll back failures without overwriting concurrent edits.
