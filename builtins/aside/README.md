# Aside built-in

Pages beside the chat on web and desktop. The desktop bridge adds embedded websites and local terminals. Documents use the existing Page records, ownership, versions, sharing and live notifications. No database migration or provider configuration is required.

## Feature code

| Runtime                             | Directory                                 |
| ----------------------------------- | ----------------------------------------- |
| Web and Electron UI                 | `apps/web/src/builtins/aside/`            |
| Electron main and terminal worker   | `apps/desktop/src/main/builtins/aside/`   |
| Native build preparation            | `apps/desktop/scripts/builtins/aside.mjs` |
| API routes and document persistence | `apps/api/src/builtins/aside/`            |
| Contracts                           | `packages/contracts/src/builtins/aside/`  |
| Document source and reader          | `packages/core/src/builtins/aside/`       |
| Bot tool fields                     | `packages/adapters/src/builtins/aside/`   |

The shared packages expose this module through `@rakazo/contracts/builtins/aside` and `@rakazo/core/builtins/aside`, keeping its exports out of their main barrels.

Saved pages open directly in the aside from the chat's cards and page lists. Expand the panel for more room, then restore it beside the chat. Explicit full-screen links still offer **Open in side panel**. Both sizes use the shared Page reader and toolbar, including sharing, review, reader state and interactive page actions. Editable documents can switch between reading and editing in the same tab.

JSX Pages also offer **Edit page**. Users select rendered text and save it without changing the layout or editing code. Web and Electron edit in the same tab; mobile uses a native screen with a Save action. Saves check ownership and the current version, preserve pictures and publish the existing Page change signal.

Text edits live in a `rakazo-text-edits:1` comment at the end of the source. The compiler carries them into the viewer; previews, sharing and exports use the same runtime. Each edit names a text node's position and original text, so a changed data value is never replaced with an edit meant for a different value. The authored JSX stays intact. Action controls and SVG chart labels are not text-editing targets.

## Bot browser control

The owner's own chat runs use a paired desktop's panel browser when that desktop advertises the capability. The existing native computer consent still applies. Browser tools navigate, read, click and type in the same tab opened with **Enter a URL**, and open the panel when its bot is active. A run keeps its chosen device across approval resumes. Disconnecting it reports an error instead of continuing in another browser.

Other clients keep using the bot computer when no capable desktop is paired. Helpers and messages that cannot use the owner's computer cannot use its panel browser either. Uploads from the bot computer and automatic secure payment fields without an element ref are refused explicitly; they do not gain access to local files or unrelated browser windows.

The desktop keeps CDP inside its own embedded view, with no debugging listener. Page helpers run in isolated worlds. Purchase checks reuse the sandbox browser's policy script, copied by the desktop build.

## Upstream integration points

The chat shell calls `useAsideBuiltin` and supplies its header action, side panel extension and page actions to small render slots. Those slots contain no feature implementation. The API and RPC contract compose the document routes through object spreads. The existing `save_page` tool reads and writes editable documents while keeping its normal ownership and approval checks.

Electron registers the native implementation from `main.ts`. Its channels stay in the required central IPC map, and its methods stay in the sandboxed preload, which cannot import other local modules. The desktop build calls `buildDesktopAside`; terminal native code runs in its own utility process.

The desktop's native add-ons use N-API. Packaging keeps their installed binaries instead of rebuilding them against an Electron-specific ABI. Dependency installation still runs their normal build steps.

When rebasing a fork, keep these integration points and dependency entries, then carry the feature directories as a unit. Do not copy the surrounding upstream shell, routes, preload or tool implementation over newer versions.

## Verification

Feature unit tests live beside the modules. Web UI coverage is in `apps/web/e2e/shell/aside-pages.spec.ts`; native browser coverage is in `apps/desktop/e2e/browser-panel.spec.ts`, and native terminal coverage is in the desktop smoke suite. Leave the full browser and Electron E2E suites to CI as described in `AGENTS.md`.
