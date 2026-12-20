<div align="center">

<img src="assets/bob-logo.png" width="144" alt="Bob">

# Bob

**Run AI agents on your own Linux machines from your Android phone.**

[Install](INSTALL.md) · [Features](FEATURES.md) · [Architecture](ARCHITECTURE.md) · [Extensions](EXTENSIONS.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

</div>

---

I built Bob because I wanted to hand real work to agents on my own Linux boxes from my phone, lock the screen, and come back later—without babysitting a remote terminal or routing everything through someone else's cloud.

There is no hosted Bob service. The backend runs on your machine, keeps your conversations in [Pi Durable](https://www.npmjs.com/package/@earendil-works/pi-durable), runs multiple agent runtimes (**Pi Durable**, **Oh My Pi**, and **Antigravity** over ACP) against your own accounts, and pairs directly with the Android app over Tailscale HTTPS.

## Multiple runtimes, one conversation

Switch runtimes per chat without losing your thread—Bob persists canonical history in Pi Durable and bridges your Bob tools, skills, and agent mailbox into external ACP sessions automatically:

| Runtime | How it runs |
|---|---|
| **Pi Durable** (built-in) | Bob's native durable runtime with full provider/model picker, thinking effort, tools, subagents, schedules, and background recovery. |
| **Oh My Pi (OMP)** | Direct `omp` CLI over ACP with per-chat model & thinking selection, live activity/plan streaming, and Bob MCP tools. |
| **Antigravity (AGY)** | Direct `agy` CLI over ACP with per-chat model & thinking selection, reported context tracking, automatic session rollover, and Bob MCP tools. |

## What Bob does

| Area | What's in there |
|---|---|
| **Durable multi-runtime chats** | Start work on a Linux machine, switch apps or lock your phone, and pick up the live stream later—across multiple paired workstations. Run conversations on **Pi Durable**, **Oh My Pi (OMP)**, or **Antigravity (AGY)** over ACP with per-chat model & thinking pickers, same-chat handoffs, reported context tracking, and `/btw` side chats. |
| **Agents, pixel mascots & delegation** | Switch between Bob and saved Agent profiles, give each agent an uploaded photo or a customizable **24×24 animated pixel mascot** (mix-and-match characters, eyes, hats, and palettes including auto-inverting 1-bit Ink with live state animations), message other local agents, and delegate to bounded helpers or a managed AGY agent. |
| **Live activity & search** | Concise inline chain-of-thought progress with an expandable Activity sheet (tool calls, reasoning, plans, and context reports), Work & queue status, and loaded + cross-session message search. |
| **Tools, MCP, skills & memory** | File, shell, web, browser, and native Android phone tools (location, attachments, diagnostics), plus MCP servers with OAuth, codemode tool execution, reusable native skills, and optional Hindsight long-term memory. |
| **Voice & terminal** | Push-to-talk dictation with live waveform, local Android TTS (including downloadable on-device Kokoro voice models), and an embedded Mosh/tmux **Terminal** (Linux + arm64 Android). |
| **Schedules, notes & self-updates** | Recurring cron jobs on your backend, a shared Markdown notebook synced across chats and the app, and supervised backend updates + signed Android APK builds right from **Settings → App & updates**. |
| **Keep connected** | Optional Android foreground service with a screen-off wake lock so returning to a chat reuses the live stream instead of reloading. |

> [!NOTE]
> **Honest boundaries:** Bob is a personal project that changes as I need things. Agents run under your Linux user account—the working directory is **not** an OS sandbox. Prompts and context still go to whichever model providers or local CLI runtimes you configure. Android + Linux `x86_64` (systemd user session) only; no iOS support.

## How it's wired

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="assets/architecture-light.svg">
    <img src="assets/architecture-light.svg" alt="Bob architecture: Android phone connects over authenticated Tailscale HTTPS to your Linux machine running the Bob backend" width="100%">
  </picture>
</p>

## Quick start

### 1. Backend (Linux `x86_64`)

Run one command as your normal user (not `sudo`):

```sh
curl -fsSL https://raw.githubusercontent.com/followdeKlerk/Bob/main/install.sh | bash
```

That installs `bob`, walks you through picking an AI provider, connects Tailscale, and pops up a QR code for your phone. Afterward, run `bob extras` anytime to grab optional add-ons (Android APK QR/download, Mosh, Playwright browser, Bob modules, AGY).

<details>
<summary>Prefer to inspect the script first, or see what it does?</summary>

```sh
curl --proto '=https' --tlsv1.2 -fL \
  https://raw.githubusercontent.com/followdeKlerk/Bob/main/install.sh \
  -o bob-install.sh
less bob-install.sh
bash bob-install.sh --check
bash bob-install.sh
```

- Checks existing tools and reuses a compatible Node 24 runtime (`>=24.22.1 <25`)—or offers a private, SHA256-verified Node 24 install without touching your system Node.
- Prompts before installing system packages, downloading binaries, building, or touching systemd user services.
- Walks through provider login, Tailscale HTTPS, and a standalone background user service, then shows a single-use pairing QR code.
- Preserves existing state and credentials; never silently replaces a running backend.

Everyday commands: `bob` (menu), `bob setup`, `bob pair`, `bob runtimes`, `bob extras`, `bob status`, `bob start`/`stop`/`restart`, `bob doctor`, and `bob advanced` for power-user plumbing. If you'd rather have an agent handle setup, hand it [SETUP-AGENT.md](SETUP-AGENT.md).

</details>

### 2. Android app

Install Tailscale on your phone and sign in to the same tailnet, then grab a signed APK from [GitHub Releases](https://github.com/followdeKlerk/Bob/releases) or [build it yourself](INSTALL.md#android-installation). Once paired, you can also trigger supervised backend updates and signed APK builds directly from **Settings → App & updates** (or via `npm run ship:apk` from a configured checkout). Ordinary backend setup does not install Java, the Android SDK, or the NDK.

For terminal chat, build and pair the optional [Rust TUI](apps/tui/README.md) to the same backend.

## Repository layout

| Path | Contents |
|---|---|
| `src/` | Backend CLI, HTTP/SSE server, Pi Durable runtime, OMP/AGY ACP transport & local MCP bridge, agent profiles/mascots, delegation, MCP OAuth, schedules, and self-update builder. |
| `packages/` | Workspace modules (`core`, `coding`, `resources`, `subagents`, `web`, `interactive`, `peers`, `memory`). |
| `apps/mobile/` | React Native Android app, 24×24 animated pixel mascots, native Kotlin modules (voice/Kokoro TTS, speech, files, Mosh terminal, foreground service), and Jest tests. |
| `apps/interactive/` | Sandboxed interactive visual host bundle shipped into the Android app. |
| `apps/tui/` | Rust terminal client for Bob conversations. |
| `tools/` | Release and maintenance scripts (`ship-apk.sh`, icon generation, and evaluation tools). |
| `test/` | Backend integration and unit tests (`npm test`). |

## Bugs, PRs & license

If something breaks or gets in your way, open an issue or send a small, focused PR. For larger changes, open an issue first so we can talk it through. Please keep tokens, credentials, and private chat transcripts out of issues and screenshots—for security reports, see [SECURITY.md](SECURITY.md).

MIT licensed ([LICENSE](LICENSE)). Third-party code and assets keep their own licenses—see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
