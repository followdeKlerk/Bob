# Using Bob

Bob lets you work with AI agents on your own Linux machines from an Android phone. Your machine runs the work; the phone is where you chat, follow progress and manage conversations. Available features depend on your backend configuration, model and Android permissions.

For setup, see [Install Bob](INSTALL.md).

## App navigation

A fresh launch opens **Sessions**. Returning to Bob while it is still running keeps your current screen. In chat, **Back to Sessions** returns to the list. Open **Menu** on the Sessions list to switch between:

- **Terminal** — an experimental Mosh terminal for the selected main conversation on a Linux workstation. It requires the native arm64 Android client and host Mosh/tmux prerequisites described below.
- **Notes** — a notebook shared across conversations on the selected machine.
- **Workstations** — your paired machines. Each keeps its own conversations and configuration. Workstations show truthful connection status for the selected machine (distinguishing saved pairing, live backend stream, and background Keep connected attention) without probing or claiming unselected workstations are reachable.
- **Agents and Sessions** — opens the compact **Sessions** screen on the selected workstation. Search loaded conversations and helpers above the list; one **Active ▾** selector in the bottom controls opens Active, Archived and Trash choices. Conversation titles come first, with Bob, session IDs and real status below. Main conversations are compact, unboxed rows; up to four helpers, including completed helpers, are shown underneath with indented branch lines. A chevron beside the fourth reveals the rest. A ring around the main conversation’s dot marks the current session. Tap a main row to open its chat or a helper to open its view-only transcript. Each main row’s **⋯** menu (also available by long press) provides rename, pin/unpin, archive/unarchive, move to Trash or restore. A single in-flow bottom toolbar keeps the filter selector, **Schedules**, the **+** New session action and **Menu** available without covering list content; the list scrolls behind the floating controls without fades or full-width backdrops.
- **Tools** — **Extensions** for this conversation, **MCP** servers for the selected workstation, and **Skills** (when the conversation is writable). Compact cards keep versions and setup details behind a tap.
- **Settings** — a searchable index with separate **Appearance**, **Notifications**, **Voice**, **Phone & location**, **Connection**, **Storage & cache** and **App & updates** pages, plus **Schedules**. Each submenu has Back; opening a category does not toggle its settings.

On **Sessions**, tap **Menu → Search destinations** to open the searchable command palette and jump directly to workspace screens, Tools tabs, Settings subpages, **Search loaded messages**, or **Work & queue**. Sessions search still filters loaded session titles, IDs and owners, and when you enter a query offers both a one-tap handoff to the command palette and an explicit **Search messages across sessions** action. Cross-session message search runs only when explicitly requested (never on every keystroke), scans visible user and assistant messages across already-listed main conversations in the current workstation and filter in small bounded round-robin batches with **Continue** and **Stop**, keeps no stored index, reports unloaded sessions, unscanned sessions, older unsearched history and per-session errors truthfully, and opens the matching conversation with **Open chat** without promising direct jumps to unloaded messages. Disabled or read-only destinations stay clearly marked and cannot be invoked.

Select a session or choose **Back to chat** from the Sessions drawer to return to your conversation. The Skills page and model catalog briefly reuse recent reads in memory to avoid fetching the same lists every time. **Refresh library** reloads Skills; model configuration and tool/terminal permissions remain freshly checked.

Switching sections keeps your chat draft and reading position. **Settings → Appearance** offers Light, Dark and System themes for chat and menus. Light-mode menu and settings windows use a beige canvas (`#e8dfd0`); Dark mode keeps dark menus, and System follows the phone’s current appearance. Both palettes use coordinated readable controls. Text follows Android's text-size setting. The light theme uses a warm beige background with deeper beige chat bubbles: a richer shade for assistant replies and a slightly lighter shade for owner messages. The selected Menu destination uses a quiet rounded outline and checkmark. Non-chat action buttons share outlined circular icons or matching text pills with a slightly stronger soft shadow, as do existing raised composer and pop-up surfaces; message bubbles and tool rows stay flat. Nunito is bundled offline for chat text, inputs, menus, settings, pickers, editors and app-owned native controls. These surfaces share compact rounded headings, consistent spacing and soft header/footer fades. Search boxes stay directly below page headings; Back/Cancel stays left and primary actions sit before Menu in the bottom controls. Code, raw technical payloads and the terminal retain Nordwand Mono for alignment.

The **Codex usage limits** button below the agent carousel in Sessions reads subscription limits from the Codex CLI account on the selected workstation. It is separate from your Bob login and API billing. The CLI must be on the Bob backend service’s PATH and signed in with ChatGPT under the same workstation user. Two green rings show the remaining five-hour (inner) and weekly (outer) quotas. Tap the rings for percentages and reset times. Bob keeps the last known limits on the phone for that workstation and refreshes them while you’re in Sessions; the details show when they were last checked. If the CLI or limits are unavailable, Bob says so.

## Conversation controls

Write a message and send it as normal. While Bob is working and you have a draft, compact controls above the composer offer an explicit choice between **Steer now** (redirects Bob after the current step), **Queue after reply** (sends as a follow-up once this reply finishes), and **BTW · Side chat**. Tap the search icon in the chat header to search loaded messages, or the agent portrait for **Work & queue**.

- **Search loaded messages** searches only the currently loaded messages in the active conversation, shows plain-text excerpts and honest loaded coverage, offers **Load older messages** when more stored history is available, and jumps straight to the selected message without touching your draft.
- **Work & queue** (also opened from the compact status pill above the composer when work or queued messages are active) inspects authoritative run status, read-only conversation **Context usage**, active helpers, and per-message queue states (`Local · sending`, `Local · retrying`, `Local · not sent`, `Delivery unconfirmed`, and `Accepted · queued`). **Context usage** shows the **last recorded** completed model turn's prompt/context token footprint (and the model's context window when the recorded turn verifiably matches the conversation's current model), explicitly marked as last recorded rather than live and separate from workstation provider quota; after compaction or a model switch, stale pre-compaction numbers and mismatched window percentages are omitted until the next model turn completes. **Check delivery** performs a read-only receipt check without resending.
- **Workstation follow-ups** in **Work & queue** loads the follow-ups still queued in Pi Durable for this chat and pairing. A follow-up can be cancelled only before Pi Durable places it in the transcript. This does not stop the current turn, change another device's queue, or affect steering. Older Bob backends may not support this action.

- **Stop Bob** stops the main agent.
- **Stop Bob and subagents** also stops its helpers and other work included in that conversation's stop-all action.
- Leaving the chat or minimising the app does not cancel work on your machine.
- Stopping cannot undo a file change, calendar edit or other action already completed.

Text-only messages can continue sending in the background. Keep Bob open for attachment uploads. If delivery is unconfirmed, check the existing message before sending a duplicate.

Your messages appear on the right and Bob's replies on the left. Received text appears immediately, without a typing-effect delay. The animated Bob shows factual activity rather than rotating jokes; reduced-motion and screen-reader settings disable decorative chat animations. Expand a tool row to see what Bob called, its result or an error. Small link footers show the reply's existing labels and destination domains without fetching web previews. Code blocks have a copy button; wide tables and code can be scrolled sideways.

### BTW: ask without interrupting

Type **`/btw <question>`** to ask a side question while the main task continues. Bare **`/btw`** opens the side workspace. Follow-up questions stay there; nothing is automatically sent back to the main conversation. Side questions are text-only.

A new thread uses the current model and thinking level with a bounded snapshot of recent saved chat text. It does not include live output, tool payloads, attachments or private reasoning, and does not refresh itself as the main task progresses. **New side chat** discards the old thread and captures a fresh snapshot. The side model has no tools. Each question makes an additional provider request and incurs normal model usage.

Closing the workspace does not stop its answer. Use **Stop side response** to cancel that response independently; the main agent's Stop button is separate. Unknown delivery is checked by receipt rather than automatically resent. Side history is temporary, not saved across app/backend restarts, and expires thirty minutes after thread creation; thread and provider-call limits apply. **Clear temporary side chats** discards all side threads for this paired device on this backend, including hidden conversations, after confirmation; it can reclaim slots after an app restart. Main conversations are untouched. Keep important answers elsewhere before discarding a thread.

## Multi-runtime chats (Pi Durable, OMP, AGY)

Each main conversation can run on **Pi Durable** (built-in), **Oh My Pi (OMP)**, or **Antigravity (AGY)** over ACP. Tap the agent portrait or name in the chat header to switch runtimes and pick that runtime's model and thinking effort (verified before each prompt).

- **Same-chat continuity:** Pi Durable remains the authoritative transcript. Switching runtimes or starting a fresh external session passes a bounded, redacted handoff of recent messages and work steps so you can pick up where you left off.
- **Bob tools & skills in ACP sessions:** OMP and AGY chats automatically attach to Bob's per-chat local MCP bridge, giving them access to Bob's tools, shared skills, and local agent messaging while enforcing paired-device authority.
- **Live chain of thought & Activity sheet:** While running, the collapsed inline row focuses on actual work (active tool steps, plan items, or reasoning) without redundant runtime prefixes or boilerplate. Tap it to open the **Activity** sheet with full step details, plans, session origin, and reported context usage.
- **AGY context rollover:** When AGY reports context usage at or above 80% of its model window (or when you manually rotate the session), Bob opens a fresh AGY session with a bounded handoff on the next turn.

### Agent profiles & pixel mascots

Bob and custom saved agents can use either an uploaded **Photo** or a customizable **24×24 animated pixel mascot**. In the agent creation and edit screens, choose between **Pixel mascot** (6 bodies, 5 eye styles, 7 hats/accessories, 6 palettes including auto-inverting 1-bit Ink, plus Shuffle and a live 8-state preview bar) and **Photo**. Mascots render borderless without a circular background and animate live across idle, thinking, working, writing, listening, waiting, done, and error states with randomized per-agent behaviors (respecting reduced-motion settings).

## Models and conversation settings

Tap the agent portrait or name in the chat header, then **Model** under **Model & thinking**. In Pi, favourites appear first; search across all providers (with live match counts and one-tap **Clear search** when empty) or filter with the compact provider selector showing available model counts, choose a model, adjust **Thinking effort** if supported, then tap **Apply**. Star models to keep favourites handy. Availability and cost depend on your provider account.

The **Conversation settings** and **Instructions & templates** pages are no longer available in the app. Existing conversation instructions, working folders, default instructions and message templates remain stored; removing these pages does not delete that data or remove backend support.

Previously created local-model conversations and uploaded files remain available as read-only history. They cannot send messages, change models, enable tools or become normal Bob conversations. Start a new ordinary conversation to continue with Bob; a separately running model/server is unaffected.

#### OpenAI-compatible local models

A backend owner can add text models to the normal picker using `local-models.json` in that backend's private state directory. This is independent of retired chats. Each entry needs a unique ID, display name, server model ID, loopback base URL, context window and maximum output tokens.

Restart the backend through its supported update/maintenance process after changing the file. Entries are limited to loopback HTTP endpoints; a remote server requires an independently managed, authenticated tunnel to loopback. The model server and tunnel must already be running; Bob does not start either or confirm a model is online just because it appears in the picker. Configured local servers receive conversation context and enabled tool descriptions, and normal Bob tools can run when the model calls them. Only connect servers you trust. Tool calling, context limits, and thinking support vary by model; this adapter currently exposes text and thinking-off only. The connection is keyless and requires an OpenAI-compatible streaming chat-completions endpoint. Protect the private state directory and tunnel: a local process able to impersonate the endpoint can receive conversation data.

## Tools and integrations

Open **Menu → Tools**. **Extensions** lists the capabilities supplied by the selected workstation's authoritative catalog, including installed custom extensions; it does not scan arbitrary host folders or expose internal runtime wrappers. In an ordinary conversation, its controls change that conversation only; installation, running registration and new-conversation defaults remain separate facts in each extension’s details. With no conversation selected, you can inspect the workstation catalog without pretending to enable anything for a chat. Read-only conversations remain inspect-only.

**MCP** manages explicitly configured MCP servers on that workstation. Add or edit the endpoint and exact allowed tool names, then deliberately enable the server. Credentials stay on the backend and use the existing secure-input CLI flow; changing an endpoint or removing a server removes its saved credential. An enabled server is not a successful connection test, and listing MCP servers does not probe external endpoints. MCP use also requires the Interactive tools extension in the conversation.

Newly activated extensions and newly configured MCP servers appear automatically when you reopen Tools, return to Bob, or about every 30 seconds while Tools stays open in the foreground, without automatically enabling them. Automatic refresh pauses while a change is pending or unconfirmed, while a confirmation is open, and (for MCP) while editing an existing server; explicit refresh remains required to reconcile uncertain writes. Refresh and loading errors do not silently change settings. A failed save may have reached the backend: inspect the saved state rather than repeatedly resubmitting. Related controls stay locked while a request is pending, even after leaving and reopening Tools; refresh can reconcile them only after that request settles. This protection belongs to the current app process, not simultaneous edits from another device. Backend work must settle before changing a conversation’s extensions; the app does not stop it automatically.

The optional setup help explains which extension mechanism fits. Guided setup opens a suggested message in your current chat, preserving any existing draft; it does not send, install or enable anything automatically. Ask Bob to use the **bob-tool-extension-development** skill where installed. For authoring, the [extension guide](EXTENSIONS.md) includes a tested starter, exact compatibility requirements and the backed-up offline import workflow. Ordinary supported MCP setup does not require an app update; new trusted backend modules need their separate installation/activation process.

## Terminal (Linux / arm64 Android prototype)

Open **Menu → Terminal** to connect directly inside Bob, with the workstation and starting folder in a compact header. There is no separate terminal window or launcher page. The host needs `mosh-server`, `tmux` and Python 3 in `/usr/bin`, with Linux/Python pidfd support for safely stopping only the owned process; the phone needs an arm64 build with the packaged native Mosh client. Unsupported builds show an availability message instead of pretending to connect. New shells use the conversation's configured working folder, not a temporary `cd` inside an agent tool command. This is your own interactive shell under the backend OS account, with access to the same files as the agent—not a sandbox and not the agent's running command.

Terminal keys stay on one row at normal phone text sizes and wrap as whole, equally sized keys with larger text. On very short keyboard-reduced screens, the keys remain available in Terminal controls instead of covering the terminal.

New sessions prefer `/usr/bin/zsh`, with a spaced two-line prompt showing the last two current-folder components (`~` for home), shortened to the terminal width, above a simple prompt. Use `pwd` for the full path. When the distro's `zsh-syntax-highlighting` package is installed, commands are coloured as you type, using the terminal theme's standard ANSI colours. Bob uses a private startup file under its backend terminal directory, not your `~/.zshrc`, and does not change your login shell. User and global zshrc files are skipped; zsh's system `zshenv` is unavoidable. Missing optional dependencies do not disable Terminal: zsh works without the highlighter, or Bob falls back to isolated bash with a current-folder prompt, then plain sh where necessary.

**Existing shells are not upgraded in place.** Reconnect and backend updates preserve their processes and current folder. To get the new prompt and highlighting, finish any running work, explicitly choose **End terminal session**, then connect again to create a new shell. Bob never injects shell setup into a live pane. The redundant tmux status strip is hidden only for the exact Bob-owned session on each connect, including reconnects; other tmux sessions are not restyled.

The terminal uses Mosh over UDP on the workstation's bound Tailscale address (ports **60020–60027**). A successful HTTPS pairing does not prove this UDP range is reachable; host firewall and Tailscale access rules must permit it. Bob does not open firewall rules automatically. Bootstrap uses the existing authenticated Bob connection rather than separate SSH credentials. Terminal text and session keys are not appended to AI chat, although normal host shell/program behaviour can still write files or history.

A dedicated tmux session keeps the shell available after leaving the terminal or after Android closes Bob. **Reconnect** establishes a new Mosh connection to the same tmux shell; it does not restore a killed Mosh client. Reattachment preserves the shell's current directory. Leaving the embedded terminal or backgrounding Bob closes the local client; it does not run an always-on terminal service. Reopening the Terminal menu reattaches; after backgrounding, tap **Reconnect**. The terminal uses Bob’s colours and bundled typeface, with its normal Back/Menu controls. Host reboot, shell exit or **End terminal session** ends the shell. End requires confirmation because it can stop programs inside the session. Revoking the paired device also closes its terminal sessions when the backend's cleanup loop runs.

The compact key row offers Ctrl, Esc, Tab and arrow keys. **Terminal controls** (the three-dot button) contains copy/paste, **History** (tmux copy mode; press `q` to leave), Reconnect and End session. Mosh's screen synchronization alone is not complete scrollback. One device owns a conversation's terminal at a time, with up to eight host sessions. Connection retries are explicit and use a request identity to avoid duplicate launches after an uncertain HTTP result; if a receipt expires, explicitly reconnect. Main conversations only: helper views, Trash and retired read-only chats cannot start terminals.

This prototype requires physical-device acceptance for keyboard behaviour, network changes and app-kill recovery; compilation and component tests alone do not establish those behaviours. Bundled components retain their own licences; see [third-party notices](THIRD_PARTY_NOTICES.md).

## Files and web

Use **+** to attach photos, browse files or make a drawing. The default file limit is 25 MiB; model support varies by format. If a drawing fails to attach, it stays available to retry. Consecutive uploaded photos appear as overlapping image cards in chat. Swipe horizontally, or use Previous/Next, to bring another image forward; tap the front card to open the original. Info follows the current image; no numeric counter is shown beneath the photos. Reduced-motion settings disable the animated transition, and vertical swipes still scroll the conversation. Draft attachments keep their individual removal controls.

Bob can read and edit files, run commands, search the web and use a browser on your machine. The browser does not automatically share your personal browser's sign-ins.

**The working folder is not a sandbox.** Tools have the permissions of the backend's OS account, including access outside that folder. Review consequential actions and use a machine/account you trust with that access.

### Sending files to the phone

Ask Bob to send you a file. Generated files settle beneath the answer that produced them when Bob has a verified reply association; older or unproven outputs remain in their original place. Your own uploads stay with your message. File-type icons identify documents, packages, audio and video; photos use rounded image previews, and the small info button opens a theme-aware details sheet with the full filename, type and size. Images from the same verified answer can share a stack; unrelated replies and intervening non-image attachments remain separate. For files sent by Bob, the matching small download icon sits beside Info beneath the preview and saves the currently selected image.

PDF previews support pinch-to-zoom, dragging to pan, and double-tapping to zoom or fit the page. Swipe left or right to change pages. When zoomed, pan to a page edge, then start a new outward swipe to turn the page; panning into an edge or lifting a finger after a pinch does not skip pages. A compact bottom toolbar keeps Close, page arrows, the page count and Fit page available, including screen-reader actions. The viewer redraws zoomed detail in bounded background work and preserves the page and zoom when the screen rotates. PDF paper keeps its original colours in either app theme. Previewing does not change the original file or save a copy outside Bob.

Tap **Play** on audio or video to stream through the paired connection, with play/pause and seeking. The player distinguishes connecting, loading, playing, paused, seeking and buffering, with an elapsed-time display and actual received-byte count—not a guessed buffering percentage. Playback uses a small bounded in-memory range cache rather than requiring a complete download first, and stops when hidden or backgrounded. Video also has a **Full view** button; closing it stops playback and keeps a resume position for the next explicit Play. Unsupported media or a disconnected backend produces an error with retry and external-open options. **Save** remains separate; Android asks where to save a copy. A file appearing in chat does not mean it has already been saved on your phone.

App updates use **Build & install**, not ordinary file attachments.

## Notes

Open **Notes** to create, search, categorise, pin and edit notes. Swipe the category filters sideways; Trash and Categories are in the bottom toolbar beside Sync and Create. Edit Markdown directly; the eye-shaped Preview control is in the editor’s bottom toolbar. Markdown and checklists are supported. **Insert table** opens a native cell grid with a header row, editable plain-text cells, and row/column controls; swipe horizontally for wide tables. **Done table** applies it to the draft at a nearby complete Markdown block, while **Cancel table** (or Back) leaves the note unchanged. **Edit table** reopens supported tables from text or Preview mode; rich-formatted or uneven tables remain editable in Markdown without conversion. Tables stay interoperable Markdown and render as real grids in Preview. You can also ask Bob to manage notes in chat.

Notes belong to the selected workstation and are shared across its conversations. They are your documents, not automatic instructions to the agent. While viewing a note, tap **Add to chat draft** (available when a writable main conversation on the same workstation is active and the note fits within the 16,000-character draft insertion limit) to copy its text into your current message draft without overwriting existing draft text or attached files and without auto-sending.

Edits queue locally for syncing. Keep Bob open to finish synchronisation and check any pending/error indicator before assuming a note is saved on the backend. Conflicting edits preserve a separate copy rather than silently discarding your work. Trash is recoverable.

## Information and instructions

Bob keeps different kinds of information separate:

| Kind | What it is for |
| --- | --- |
| Notes | Documents you want to find and manage yourself |
| Skills | Reusable ways of doing a task, including your task-specific preferences |
| User/environment memory | Short facts useful across conversations |
| Hindsight memory | Optional long-term recall and conversation saving |
| Todos | A checklist for the current conversation, not a reminder service |
| Conversation instructions | Guidance for one chat |

Ask Bob to clarify where something should be saved if the distinction matters. Saving a note does not automatically save the same text to long-term memory.

### Your own soul.md

Each backend has a private `soul.md` in its state directory. It controls Bob's identity and standing behaviour. Changes take effect on the next model request without rebuilding; requests already sent are unchanged. Other skills, feature instructions and enforced permissions still apply.

The repository contains only a generic starting template. Keep your personalised file private and back it up separately; do not publish it in Git.

### Skills and automatic learning

Type `/` in an empty chat draft to find available commands and enabled skills. Selecting one inserts an editable draft; you still choose when to send it.

- `/learn` turns a completed workflow or supplied material into a reusable skill.
- `/refine` asks Bob to review the conversation for useful memory and skill improvements.
- `/bro` simplifies the latest reply, if that optional skill is installed. Add text after it to simplify something else.

Automatic review is enabled by default, checking memory about every 10 user turns and skills every 10 tool-calling steps. Ask Bob to inspect or change those settings. Skill changes appear in chat; a review with nothing to save stays quiet. Learning updates memory and skills, not Bob's application code.

You can inspect, pin, archive and restore skills through chat. Pinning protects a skill from automatic ageing. Optional skill-library consolidation runs only when requested. Proposed background edits/removals to existing memory can be approved or rejected with the specific `/memory approve <id>` or `/memory reject <id>` command Bob provides.

### Memory

Optional Hindsight memory recalls useful historical context and saves ordinary conversation text for future recall. Ask “what do you remember about…”, “check memory status”, or “turn memory off in this conversation”. See [memory setup](packages/memory/README.md) if you run that service.

Saving can take time: **queued** or **saving** is not yet **saved**. Failures remain visible for an explicit retry. Existing Hermes memories can be recalled without Bob writing to that bank.

Add `#nomem` or `#skip` to a message to exclude that turn from automatic recall, retention and learning. This does not remove the message from your chat history or undo information already sent. Memory processing may use an external model even when the memory database runs locally.

## History and connected agents

Ask Bob to find an older conversation or consult an existing agent on another paired machine. A history search can cover only part of the available history; Bob should say when its results are incomplete.

Agents in other conversations are independent. Contacting one does not grant control over it or make it a helper owned by the current task.

## Subagents

Bob can split suitable work between helpers, such as a researcher, an implementation worker and a reviewer. **Agents and Sessions** groups helpers beneath their conversation, with pinned sessions first, then running sessions. Each parent shows up to four helpers with names and status. If there are more, the chevron beside the fourth expands or collapses that group. Search still matches loaded helpers outside the preview. Each helper is individually virtualized so large groups remain scrollable without mounting every row at once. Empty helper groups are omitted. The screen shares the compact Nunito hierarchy used by the other menus; chat prose also uses Nunito while code remains monospaced. Status labels reflect known execution state; it does not invent activity times, previews or failure states. One bottom filter selector switches between Active, Archived and Trash; the choices appear only while selecting. The overview refreshes while visible; **More sessions** loads older groups, and search filters the groups already loaded. A helper opens in a view-only transcript, with **Back to agent list** returning to the tree. Opening it never starts or stops work or changes an unsent message in the main chat. Unknown or failed refreshes are shown explicitly rather than treated as idle. This overview covers the selected workstation, not every paired machine at once.

Completed helper reports appear as expandable **Agent report** activity as soon as the backend receives them, even while Bob is still working. The same report stays in place rather than appearing again after the final reply. This is a report-ready indication, not a claim that Bob has already reviewed it or that the helper's conclusions are correct; model delivery still follows the normal reply queue.

Failed helper notices identify the native run or input and warn that partial work may remain. Proven duplicate reports of one failed run are suppressed; separate failures remain visible. A failure notice does not mean its provider cause is known or that completed actions were undone. Inspect the helper's work before retrying.

With automatic delegation enabled, verified helper reports can continue the current owner-authorized task, including an implementation-to-review handoff. Reports themselves never grant new authority; newer owner instructions, Stop/revoke and helper limits still apply.

Use `/delegation` to inspect available routing choices. With configured profiles, `/delegation auto on` allows Bob to choose helpers for suitable tasks; `/delegation auto off` disables that automatic permission. It is off by default. Helpers can incur additional model costs, and simple work should stay with Bob rather than creating unnecessary agents.

## Switching live sessions

Bob keeps your **two most recently opened conversations mounted and live while the app is in the foreground**, including conversations on different workstations. Switching back preserves each retained transcript, reading position, draft input and mounted controls instead of rebuilding the chat. Workstation selection returns to that workstation’s last selected conversation when one is known. Session identity includes both the workstation and conversation number.

Opening menus or a workstation’s session browser does not use a conversation slot. Opening a third conversation replaces the least recently selected mounted conversation view; its history can reload from local cache and the backend. Draft text, staged attachments and conversation-settings drafts have separate ownership. There is no battery-saving or idle-time rule that unloads the two retained conversations.

Backgrounding Bob keeps these views in memory while Android permits the process to live, but foreground chat sockets suspend and reconnect on return. Process termination, extended offline gaps and Android memory reclamation still require recovery; this is not a promise that every conversation is completely available offline. Hidden chats cannot operate phone tools, steal navigation or play media merely because their transcript remains live. Notes remains one notebook/editor per workstation, independent of which conversation is selected.

## Storage & cache

**Settings → Storage & cache** manages downloaded chat copies on this phone, across all paired workstations:

- Turn conversation-list and conversation-history caching on or off independently. Turning a category off asks for confirmation, removes its downloaded copies and stops saving new ones until re-enabled.
- Choose how many conversations to keep in the offline cache: 10, 25, 50, 100, 200 or 500, with 50 as the default. Snapshots and older downloaded pages count together as one conversation. The cache favors recently opened conversations and also has a 128 MiB history-data ceiling; this does not download complete conversations in advance.
- Inspect downloaded list/history usage, refresh the measurement, or explicitly clear downloaded chat copies. Enabled caches may refill with new activity. Storage errors are shown rather than reported as successful cleanup.

The offline limit is **separate from the two live conversations**. Clearing or disabling caches leaves open transcripts, scroll positions, drafts and live connections intact. It does not delete workstation history, unsent messages, staged attachments, Notes recovery, pairings or APK downloads. Images and file previews are not managed by these controls.

Usage measures managed cached-data bytes, not total app storage or space immediately reclaimed by Android. These controls add no application-level encryption, and clearing is not secure erasure.

## Keep connected

Enable **Settings → Connection → Keep connected** for a workstation to keep the selected chat's actual live stream running when you switch apps or lock the phone. **Settings → Connection** also summarizes the selected workstation's live backend connection separately from Android Keep connected and Terminal Mosh UDP prerequisites, with opt-in safe diagnostic categories when attention is needed. Android shows a persistent notification with **Open** and **Turn off** controls. Returning to Bob reads the latest state already received by the native service: it does not deliberately disconnect, reload the chat or open another stream just because the app resumes. Other retained conversations use the ordinary foreground connection.

This mode keeps the CPU awake with a screen-off wake lock and uses more battery. The screen can still turn off. The service keeps a bounded latest chat state in memory, not an ever-growing backlog, and uses incremental updates and small idle heartbeats. Turning it off releases the wake lock and restores ordinary foreground streaming; it does not stop backend work. Without Keep connected, the normal connection still pauses in the background.

Android restrictions, an interrupted Tailscale connection, offline networks and force-stop can still interrupt it. Actual connection failures reconnect and recover the authoritative chat state. Reopen Bob after a process restart. For better reliability, allow unrestricted background battery use for Bob and Tailscale. There is no guarantee of an uninterrupted connection.

Keep connected does not enable phone control or location access. The streaming service only reads chat state; it never executes phone actions or sends messages.

## Phone tools

Enable **Settings → Phone & location → Phone tools** for the workstation, grant the Android permissions you want, and keep Bob open on the conversation making the request. The **Readiness** summary separates the phone toggle, workstation availability acknowledgement, and Calendar/Contacts/Camera Android permissions so partial permission setups remain clear.

You can ask Bob to:

- Read calendars and create, edit or delete supported non-recurring events.
- Look up contacts; contact access is read-only.
- Find and launch apps, set alarms or timers through the clock app, and report basic device/battery information.
- Change music volume, toggle the flashlight or copy text to the clipboard.
- Open the dialer, an SMS composer, a share chooser or an Android settings page.

Opening another app is a hand-off—not proof that a call was placed, a message sent or an alarm saved. Recurring calendar-series edits, general screen control and private cross-app inbox access are not supported by this feature. A timeout is not a reason to repeat a potentially completed action; ask Bob to check its recorded result first.

Phone data used by Bob reaches the paired backend and configured model and remains in chat history.

## Phone location

Enable **Settings → Phone & location → Automatic location** and grant Android location permission if you want nearby-place or other location-based answers. Bob asks the source phone for a fresh fix when needed, not the backend computer's location.

This is on-demand, not continuous route tracking. Permission, signal, connectivity and Android battery restrictions affect availability and accuracy. Requested locations become part of the conversation and are shared with its model.

## Interactive views

Bob can show interactive cards, diagrams and small workspaces in chat. Ordinary cards grow with their content; wider or denser views can be opened full-screen. Ask Bob to update a saved card's data as the conversation develops.

A card is not an independent live feed: fresh external information or recurring checks need to be requested separately. Reopening restores saved content, but temporary local inputs may reset.

Map and website buttons open their displayed destination only when you tap them. Generated cards cannot silently access your files, credentials, network or backend tools. Optional connected MCP tools and mini-apps need their own backend configuration and granted access.

## Voice Chat

Tap the **headphones beside Send** to start Voice Chat deliberately. Speak once: when Android recognition finishes, Bob **automatically sends those final words as their own message into the current chat**, then **automatically reads that turn’s completed assistant reply**. There is no extra Send or speaker tap. Tap the headphones again for the next turn; the microphone never restarts itself. The separate microphone button is draft dictation, not Voice Chat.

The Voice Chat panel is icon-only during normal capture, waiting and playback: no live heading, provider name or partial words cover the chat. A ringed microphone marks listening, a clock marks setup/waiting, and a speaker marks reply playback. State and partial words remain available to screen readers. The 48dp **Stop voice** (square), **Speech options** (sliders) and **Exit Voice Chat** (cross) controls keep their accessible labels. Provider names, languages and approval controls are in the existing **Speech options** dialog; usage and timing guidance is also under **Settings → Voice → Recognition & Voice Chat**. Errors remain visible and can be tapped to open the complete error and recovery steps. With a large font, keyboard and existing files, the decorative avatar and attachment previews collapse to a retained-file count; exiting Voice Chat restores previews without resetting the draft or attachments. Stop voice cancels capture or automatic reading; Exit Voice Chat closes the voice session. These controls do not cancel an already admitted backend task or resend a message. Use ordinary **Stop Bob** to stop backend work. You can interrupt playback by deliberately tapping to speak again. If capture or potentially audible playback cleanup fails, **Retry Stop** stays available outside reply rows, and microphone admission remains blocked until cleanup succeeds; a broken provider may require closing Bob completely.

Your existing typed draft, attachments and editor stay untouched: they are not combined with the spoken message. Voice turns use the existing device-bound outbox and receipt recovery, with a distinct follow-up submission rather than implicitly steering an in-progress turn. Delivery is not completion. Voice checks that exact request’s authenticated completion receipt and fetches the full recorded answer, including when it has scrolled outside loaded history. Only that answer’s public assistant text is read—never old history, tool arguments/results, hidden reasoning, images, status updates, or a later helper follow-up. A shared answer is read once per voice session. **Reading starts only after the exact completed answer is verified; it does not speak sentences while Bob generates a reply.**

Leaving Chat, changing conversation/connection/pairing, sending text, backgrounding Bob or unmounting the session revokes automatic reading. Returning or reconnecting never arms historical/outbox replies for playback. Voice’s read-only completion checks stop on revocation and are bounded to ten minutes per turn; outbox delivery/recovery remains independent. A delivery uncertainty is never a reason for Voice Chat to create another request.

### Speech providers and privacy

**Automatic Voice Chat replies can optionally use OpenAI’s Ash voice at 1.2× on `gpt-realtime-2.1-mini`.** Android offline reading remains the default. In **Speech options**, change **Voice Chat replies: Android offline** and explicitly approve **Enable Ash**. This opt-in is saved for this phone and paired backend, not globally. It affects only Voice Chat’s automatic reply playback: manual speaker buttons still use Android, and this is not GPT-Live or a live microphone conversation.

Ash sends the verified completed answer’s public text to OpenAI for **billed** audio generation; this playback feature sends **no microphone audio**, tool calls/results or hidden reasoning. It streams generated audio to the phone only after verifying the exact stored answer, without saving audio files on the backend or phone. Failures show an error rather than automatically replaying a possibly audible reply. Cancelling playback closes the audio request; an attempted generation is not automatically retried, even after reconnecting.

The backend reads its speech-only key at request time from `~/.config/bob-secrets/openai-speech-key`. It must be an owner-owned regular **0600** file, not a symlink, containing the literal key or a single `OPENAI_API_KEY=...` or `OPENAI_SPEECH_KEY=...` assignment. Missing or unsafe files fail closed. The key is not sent to the phone; the phone uses its current paired-device credential to request its own exact answer’s audio. Enabling Ash does not change Android recognition-provider permissions or their separate privacy disclosures below.

Microphone access still requires Android’s **RECORD_AUDIO** permission. Bob now requests **English (UK), en-GB**, rather than inheriting Android’s system locale. Where installed, Google’s speech service is the default instead of the separate on-device route; an explicitly selected non-Google Android provider or a saved Bob choice takes priority. **Speech options** offers installed providers and exact regional language tags. A deliberate choice is remembered on this phone for both dictation and Voice Chat. Bob previously kept recognition choices only for the current chat visit, so there is no old persisted system-locale choice to migrate. Android settings are not rewritten. If a saved provider disappears, choose another explicitly; Bob does not silently replace it.

For a network-capable recognizer, Bob names the provider/language and asks **Allow & remember** once. The disclosure explains that the provider may send microphone audio over the network, even with offline recognition preferred. Approval is stored on this phone for that exact provider, version, language and Android recognition configuration. A changed configuration requires review again; **Speech options → Forget network speech approval** revokes saved approvals without forgetting your chosen language/provider. Native admission rechecks the configuration and microphone permission. Cancelling, Stop, changing scope or backgrounding invalidates pending Allow/capture callbacks. Bob itself neither saves microphone audio nor uploads it to the backend; only final text enters the normal chat pipeline.

Bob requests **about three seconds of silence** before recognition finishes. Android engines may ignore these timing hints and end sooner. Bob never secretly restarts the microphone to emulate a longer pause: tap for each new capture. Service capture remains bounded to 20 seconds plus five seconds for finalization after readiness. A deliberately opened provider speech screen has its own 60-second result deadline and only delivers final words back to focused Bob. Cancelling, changing scope or expiry revokes that handoff; process recreation cannot restore it. Missing exact-language models expose Speech options; Bob does not silently substitute another region or download models.

Reading requests Google’s installed **offline en-GB** voice by default, where supported, while retaining a deliberately configured non-Google Android engine. **Speech options → Android voice & speed** (also **Settings → Voice → Voice & speed**) opts into Android’s saved engine, voice and speed; that choice is remembered. **Use Google UK voice** returns to Bob’s UK-language default. An old Android-only language preference has no Bob-specific record of intent; use Android voice & speed to keep it deliberately. If no suitable offline voice is installed, Bob shows an error instead of choosing a different English region or a network-required voice. **Android reading does not silently switch to network TTS; the separately approved Ash option above applies only to automatic Voice Chat replies.** Android’s public TTS constructor can bind another installed engine if the requested one fails, so requesting Google is not proof of the actual recipient. Preference equality does not attest the engine; the offline-support flag is not a guarantee that every installed provider is trustworthy or offline.

## Dictate a message

Tap the **microphone** beside Send, allow Android microphone access, and speak one short utterance. Tap **Finish dictation** to finish, or hold the button to cancel without adding text. Only final words are appended to the current draft; **you decide when to press Send**. Partial words never become draft edits. Setup, listening and finalization have separate deadlines, so a slow first-use permission/consent dialog does not consume speaking time.

Dictation uses the same explicitly disclosed Android provider selection and owned speech-screen fallback described above. Leaving Chat, switching conversations, sending or backgrounding Bob cancels dictation and discards late results (apart from the deliberately opened, bounded provider-screen handoff). Denied permission or unavailable recognition does not prevent typing. Recognition and playback do not overlap.

## Read aloud

Tap the speaker beside a saved reply to read it aloud, then **Stop reading** to stop. Manual Read aloud uses Android’s speech engine and an installed voice reporting offline support; install voice data if needed. Voice Chat’s automatic reading is separately scoped to its own spoken turns.

One reply plays at a time. Stop and module invalidation revoke native playback admission synchronously, so an already queued initialization callback cannot start speech afterward. An engine that never attempted speech can retire after successful shutdown even when pre-connection Stop reports an error; any speech attempt is conservatively treated as potentially audible. Leaving Chat, minimising the app or losing audio focus stops playback. The playback owner is independent of virtualized reply rows for Voice Chat. Code blocks are omitted; links use their visible labels and literal mathematics is preserved. Copy still copies the original text unchanged. Pause/seek and audio export are not supported.

## Notifications

Allow Android notifications if you want alerts for replies, questions, schedules and completed or failed builds. General attention alerts share one **Bob needs your attention** notice, without chat previews or Reply actions. Tap it to reopen Bob.

Prompt push alerts require Firebase configuration and Google Play services; otherwise Bob uses background polling, which may be delayed. Network conditions, Android restrictions and force-stop can prevent delivery. An alert is not proof that every pending conversation has been read.

Location, Keep connected and app-update downloads have separate notifications.

## Scheduling

Ask Bob to create a reminder or a recurring read-only check. Give the time, timezone and task; recurring checks also need a run limit and stopping condition. For example: “Remind me tomorrow at 9am to call the dentist.”

Open **Schedules** from the clock in **Agents and Sessions** or **Settings → Schedules** to inspect, pause, resume or cancel saved jobs. Creation and editing happen through chat.

- Reminders save your message without model inference. Checks can use the model and incur costs.
- Checks can read permitted information or search the web; they cannot run shell commands, drive a browser, write files or perform arbitrary external actions.
- Read-only GMX email searches require explicit permission and a defined search window and scope. They do not send mail, change flags or open attachments.
- Unchanged checks stay silent. A match alerts you; a failed check pauses and reports the failure rather than claiming nothing changed.
- Fixed intervals are elapsed time, not calendar recurrence. Daylight-saving changes can shift their local display time.
- The backend must be running. After downtime, one overdue run catches up; missed interval slots are not all replayed.

A saved reminder is not an exact-time Android alarm. Phone delivery is best-effort. Todos do not schedule anything.

## App diagnostics

If something breaks, ask Bob to request a diagnostic report. The phone asks you to **Approve and send** or **Decline** before uploading it. You can also use **Settings → App & updates → Copy app diagnostics** and share the report yourself.

Reports contain build/device software versions and limited technical events, not chat text, screenshots, location, credentials or raw Android logs. Approved reports are shared with this conversation and its model. Older crash records may still appear; check their app versions when troubleshooting.

## Updates

Ask Bob to update the app, backend or both on a deployment configured for supervised updates. A small circle at the top right of Chat shows update activity or attention. It starts collapsed; tap it for the current status and next action. Closing the bubble does not cancel a build or background download, move your draft, or jump the conversation. Terminal notices can be dismissed; **Settings → App & updates → Build & install** still opens explicit build management. A failed build leaves the running version alone; Bob can inspect the failure without automatically retrying it.

For app-only updates, Bob can automatically use a **fast UI-only build** when a saved, fully validated source baseline proves that only supported presentation files changed. It still checks mobile TypeScript, runs the mobile tests, and builds and verifies the signed APK, but skips unrelated backend tests and backend packaging. The backend stays running unchanged. Missing baselines, unsupported changes, and backend or combined updates use full validation instead; this is not a general “skip tests” switch. The first build after enabling this feature establishes the baseline. Ask for a combined app-and-backend update when a batch is finished to run full validation again. Android building and owner-approved installation are still required; this is not hot reload.

When a signed APK is ready, use **Build & install**. Downloads can continue while Bob is minimised; an **Install** notification appears when the verified update is ready. If notifications are disabled, return to the update circle in Chat. Android still asks you to approve installation. Older installed versions may require keeping Bob open until you install a release with background downloading.

Backend activation, APK availability and phone installation are separate steps. Keep the existing Android app installed to preserve its data. A compatible code rollback should retain current chat data, not restore an older conversation database.


## Managed external AGY agent

The resources tool `managed_agy` can run an existing signed-in **AGY ACP** installation on the selected workstation (discovered in that workstation's `~/.local/bin` or absolute PATH entries). It is an external agent, not a native Bob helper. Worker defaults to Neon medium; reviewer defaults to Opus medium. No AGY release version is pinned; required ACP protocol, capability and configuration schemas still fail closed. This is not a claim that all versions are compatible. AGY authenticates using its own local sign-in; Bob does not read or import its credentials, run an authentication flow, or fall back to another provider.

Send the initiating request from the paired phone with delegation allowed. The external task consumes the same delegation limits as native helpers. An owner-authorized invocation starts automatically, without a separate launch-approval card. Routine, task-scoped ACP permission requests are assessed by Bob using the initiating model in a bounded no-tools review (capped per run; secrets in action details are redacted before review/persistence) without flashing an owner prompt while Bob reviews. Beyond-scope, unusually destructive, uncertain, unavailable, or review-budget-exhausted requests escalate to the paired source phone with the exact offered one-time choices and a concise unsandboxed-agent disclosure. Persistent/blanket approvals are disabled. While a run is active, a compact cancel control remains reachable; terminal/historical runs leave no persistent status card. Text and details are untrusted plain text; no ACP action is approved on arrival or remount.

**This is not a sandbox or read-only reviewer.** AGY keeps its existing workstation account, filesystem/network access and permission settings; reads and some actions may not generate permission requests. cwd is not containment. By default in production, `managed_agy` runs with owner-authorized auto-approval (`--dangerously-skip-permissions`); when approval review is enabled, Bob reviews routine one-time choices and escalates beyond-scope or budget-exhausted requests to the paired source phone. Do not launch it for work that requires OS-enforced isolation. (Note: `managed_agy` is a delegated tool invoked from a chat, separate from running a conversation directly on the foreground **AGY** chat runtime described above.)

Status updates appear during the run. Bob checks the assembled final response for recognized credential formats before saving or publishing it; partial replies are not saved. Cancel AGY on its card, or stop the initiating native work; cancellation cannot undo effects. A newer owner scope, delegation revocation, permission expiry, process death or backend restart interrupts work conservatively. Unknown effects are never automatically replayed. After inspecting them, an explicit follow-up can resume a retained session with a **new prompt and fresh source-phone delegation authority**; Bob reapplies model/effort before sending it. Recent run IDs are displayed on cards and returned to the model. Bob retains eight bounded receipts, caps generated text at 32,000 characters, limits permission waits to three minutes and the complete operation to fifteen minutes (individual prompts at most ten minutes).
