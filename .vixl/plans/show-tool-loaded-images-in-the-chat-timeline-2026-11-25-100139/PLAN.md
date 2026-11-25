---
id: show-tool-loaded-images-in-the-chat-timeline-2026-11-25-100139
title: "Show tool-loaded images in the chat timeline"
createdAt: 2026-11-25T17:01:39.333Z
mode: plan
sourceChatId: 734c4bd6-478a-4ba5-971c-8bfe8650ba42
sourceChatSlug: vixl
builtAt: 2026-11-25T17:10:36.051Z
lastBuildChatId: 734c4bd6-478a-4ba5-971c-8bfe8650ba42
lastBuildChatSlug: vixl
lastBuildModel: "gateway::alibaba/qwen4-max"
todos:
  - id: tag-staging
    content: "Tag staged images with toolCallId at the three staging call sites"
    status: in_progress
  - id: rust-store
    content: "Add Rust chat image save/read/copy commands under the chat directory"
    status: in_progress
  - id: stage-persist
    content: "Save normalized bytes in stage.ts and keep imageId on staged images"
    status: in_progress
  - id: toolrun-refs
    content: "Carry ToolRunImage refs through tool-result event, persistence, live store, and hydration"
    status: in_progress
  - id: ui
    content: "Build ChatToolRunImages thumbnails and dialog, wire into ChatToolRun (shadcn MCP first)"
    status: pending
  - id: tests
    content: "Add vitest and Rust tests for the image pipeline"
    status: pending
  - id: ci
    content: "Run npm run ci and cargo test, fix findings"
    status: pending
---

# Show tool-loaded images in the chat timeline

## Summary

When a tool loads an image into the model's context (read_file on an image, web_fetch on an image URL, call_mcp_tool returning image content such as firefox `screenshot_page`), the user currently sees only a text placeholder like `[image loaded into context]` or `loadedIntoContext: true`. The image bytes go to the model and are then dropped. This plan surfaces those same images in the timeline on the tool run that loaded them, live and after reload.

Scope: parent-turn tools only. Subagents run with `stageImage: undefined` (`src/services/harness/subagent/run-generate.ts:126`), so they never see images and have nothing to show.

## Context

Current flow, verified on disk:

1. **Staging.** Vision-capable parent turns get `ctx.stageImage` wired in `src/services/harness/orchestrator/prepare-stream.ts:239`. Three tools call it:
   - `src/services/harness/read/file.ts:127` (source = file path, result keeps `loadedIntoContext: true`, no bytes)
   - `src/services/harness/web/fetch.ts:134` (source = URL)
   - `src/services/harness/mcp/call-tool.ts:90` via `drainMcpToolImages`, which lifts image content out of MCP results with `src/services/mcp/lift-mcp-tool-images.ts` and replaces `data` with `[image loaded into context]`
2. **Store.** `src/services/harness/image-stage/stage.ts` validates and normalizes (max 3.75MB raw, 2000px edge, via `src/utils/normalize-image-data-url.ts`), then keeps `StagedImage { dataUrl, mediaType, source }` in an in-memory per-(chatId, turnId) map (`store.ts`). Nothing is persisted.
3. **Model delivery.** `src/services/harness/orchestrator/prepare-image-step.ts` drains the store between steps and appends a synthetic user message with file parts. This message is model-only; it never reaches the UI timeline.
4. **Persistence.** `src/services/harness/orchestrator/stream-steps.ts` `emitToolResult` runs `truncateToolResult` (strips `imageParts`, redacts MCP image data) before emitting the `tool-result` event and calling `persistToolRun`. `capToolRunPayload` clips every string at 32k chars, and the code comment in `truncate-tool-result.ts` states base64 never belongs in persisted tool results. So image bytes cannot ride the existing tool-run row.
5. **UI.** `src/components/chat/ChatToolRun.vue` renders each `ToolRun` (label, collapsible input/output/diffs). `ToolRun` (`src/types/harness/tool-run.ts`) has no image field. Live events apply in `src/composables/agent-harness/events.ts:124`; reload hydration parses the persisted `tool-run` row in `src/composables/chat-store/hydrate-harness.ts:233`.
6. **Chat storage on disk.** Each chat has a directory `~/.../chats/<projectSlug>/<chatId>/` (`src-tauri/src/commands/chat/paths.rs`) holding meta.json, messages.jsonl, file-checkpoints. `delete_chat` removes the whole directory; `move_chat_to_workspace` renames it; `fork_chat` copies message rows plus file-checkpoints (`src-tauri/src/commands/chat/fork.rs`). `sha2` and `base64` crates are already dependencies.

User-attached images already render via `Attachments`/`AttachmentPreview` in `ChatMessageTurn.vue`, but they persist as data URLs inside message parts. Tool images are larger and more frequent (screenshot loops), so they get a disk-backed store instead of SQLite blobs, consistent with the existing cap rationale (multi-MB rows held the shared SQLite lock).

## Architecture

```mermaid
flowchart TD
  T[Tool execute: read_file / web_fetch / call_mcp_tool] -->|stageImage with toolCallId| S[stage.ts: normalize + save bytes]
  S -->|save_chat_image| D[(chat dir / images / sha256.ext)]
  S --> M[image-stage store per turn]
  M -->|drain, unchanged| P[prepare-image-step: file parts to model]
  E[stream-steps emitToolResult] -->|peek staged refs by toolCallId| M
  E -->|tool-result event + images refs| L[agent-harness events.ts: live ToolRun]
  E -->|persistToolRun with images refs| R[(chat_messages tool-run row)]
  R -->|hydrate-harness.ts| H[hydrated ToolRun]
  L --> C[ChatToolRun.vue]
  H --> C
  C --> I[ChatToolRunImages.vue thumbnails]
  I -->|read_chat_image, cached| D
  I -->|click| Z[Dialog full-size preview]
```

## Approach

### Phase 1: Tag staged images with their tool call

- Extend `StagedImage` (`src/types/harness/staged-image.ts`) with optional `toolCallId?: string` and `imageId?: string` (filled in phase 2).
- Pass `toolCallId` at the three staging call sites. `read_file` and `call_mcp_tool` already have it in execute options; add the options param to `web_fetch`'s execute and thread it through `drainMcpToolImages` in `call-tool.ts`.
- `image-stage/store.ts`: add a peek helper `getForTool(chatId, turnId, toolCallId)` filtering the turn's images. Drain behavior unchanged.

### Phase 2: Persist bytes to the chat directory

- New Rust module `src-tauri/src/commands/chat/images/` with `mod.rs` barrel:
  - `save.rs`: `save_chat_image(project_slug, chat_id, media_type, base64) -> { id }`. Decode, sha256 the bytes, write `<chat_dir>/images/<sha256>.<ext>` (ext from a media-type allowlist: png, jpeg, webp, gif), skip write when the file exists (dedups repeated screenshots). Reject unknown media types and oversize payloads (5MB base64 ceiling matches the normalizer budget).
  - `read.rs`: `read_chat_image(project_slug, chat_id, id) -> { base64, mediaType }`. Validate `id` as hex plus allowlisted extension so it cannot escape the images directory.
  - `copy.rs`: `copy_chat_images(app, slug, source_id, new_id)` mirroring `copy_file_checkpoints`; call from `fork_chat` with the same warn-on-failure behavior.
  - Register commands in `chat/mod.rs` and the invoke handler.
- `stage.ts`: after normalization, call the save service and keep `imageId` on the stored image. Needs `projectSlug`; extend the `stageImage` closure in `prepare-stream.ts` to pass `workspace.projectSlug`. On save failure the model path must not break: keep the staged image without `imageId` and `toast.error` (non-critical feature, no console logging).
- TS service wrappers `src/services/chat/images/save.ts`, `read.ts`, `index.ts` barrel, one export per file, explicit imports.
- Deletion and move come free with the chat directory. Truncate/rewind leaves orphan files until chat deletion; acceptable, note in code comment. Import (`import_chats_dir`) keeps the same chat id, so refs resolve.

### Phase 3: Carry image refs on ToolRun

- New type `src/types/harness/tool-run-image.ts`: `ToolRunImage { id, mediaType, source }` (refs only, no bytes). Add `images?: ToolRunImage[]` to `ToolRun` and to the `tool-result` variant of `HarnessEvent`.
- `stream-steps.ts`: add `turnId` to `StepControllerOptions` (pass `assistantId` from `prepare-stream.ts`). In `emitToolResult`, peek `getForTool`, map staged images with an `imageId` to `ToolRunImage[]`, include on the event and pass to `persistToolRun`.
- `persistence.ts` `persistToolRun`: new optional `images` param written into the `harnessEvent` (small refs, safe under `capToolRunPayload`).
- Live path: `agent-harness/events.ts` tool-result handler copies `event.images` onto the run.
- Hydration: `hydrate-harness.ts` tool-run branch parses `images` with shape validation (array of objects with string id/mediaType/source).
- Subagent paths (`apply-subagent-tool-event`, `queue-subagent-persist`) need no change since subagents never stage; verify the shared event type compiles cleanly.

### Phase 4: Timeline UI

- Consult the shadcn Vue MCP before building the UI (project rule).
- New composable `src/composables/use-chat-image.ts` (default export, auto-imported): resolves `projectSlug`/`chatId` from `useChatStore().meta`, loads bytes via the read service in `onMounted`-driven calls, caches object URLs in a module-level Map keyed `slug/chat/id`, returns `dataUrl`, `pending`, `error`, `refresh`. try/catch with `toast.error` on failure.
- New component `src/components/chat/ChatToolRunImages.vue` (auto-imported, script-setup-first, Tailwind only, under 300 lines): props `images: ToolRunImage[]`. Renders a horizontal thumbnail strip (rounded, bordered, `h-24`, object-cover) with a skeleton while pending and a small inline error state. Each thumbnail is a button with `aria-label` and tooltip showing `source`; click opens a shadcn `Dialog` with the full image (`max-h-[80vh] object-contain`) and the source as caption. Dialog title `sr-only` per icons-first rule.
- `ChatToolRun.vue`: render `<ChatToolRunImages v-if="run.images?.length" :images="run.images" />` directly under the trigger row, outside `CollapsibleContent`, so screenshots are visible without expanding. Include `run.images` in `hasCollapsibleContent` so image-only runs still render the collapsible branch. Keep the file under the 300-line limit; the strip and dialog live in the new component.
- Non-vision models: unchanged. Only images actually staged into context are shown, which matches "if the agent sees it, I see it".

## Test plan

- Vitest (mirror paths under `spec/src/`):
  - `image-stage/stage` keeps `toolCallId` and `imageId`; save failure still stages for the model.
  - `store.getForTool` filters by tool call; drain unchanged.
  - `stream-steps.emitToolResult` attaches image refs to the event and persistence (extend existing orchestrator specs).
  - `hydrate-harness` parses valid `images` and drops malformed entries.
  - `events.ts` live tool-result carries images onto the run.
  - Component spec: `ChatToolRunImages` renders thumbnails, opens the dialog, shows error state; `ChatToolRun` shows the strip for runs with images.
- Rust tests in `src-tauri/src/commands/chat/tests.rs`: save/read roundtrip, dedup on identical bytes, id validation rejects path traversal, fork copies images, delete removes them.
- Manual smoke: firefox MCP `screenshot_page` in a vision chat shows the screenshot inline live and after app reload; `read_file` on a PNG shows the image; fork shows images in the forked chat; non-vision model run is unchanged.
- Final validation per project rule: run `npm run ci` and `cargo test --manifest-path src-tauri/Cargo.toml`; fix or report failures before marking complete.