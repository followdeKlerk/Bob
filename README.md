<div align="center">

<img src="assets/bob-logo.png" width="144" alt="Bob">

# Bob

**Run AI agents on your own Linux machines from your Android phone.**

[Install](INSTALL.md) · [Features](FEATURES.md) · [Architecture](ARCHITECTURE.md) · [Extensions](EXTENSIONS.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

</div>

---

I built Bob because I wanted to hand real work to agents on my own Linux boxes from my phone, lock the screen, and come back later—without babysitting a remote terminal or routing everything through someone else's cloud.

There is no hosted Bob service. The backend runs on your machine, keeps your conversations in [Pi Durable](https://www.npmjs.com/package/@earendil-works/pi-durable), talks to your own model accounts, and pairs directly with the Android app over Tailscale HTTPS.

## What Bob does

| Area | What's in there |
|---|---|
| **Durable sessions** | Start work on a Linux machine, switch apps or lock your phone, and pick up the live stream later—across multiple machines without mixing up their chats. |
| **Agents & delegation** | Switch between Bob and saved Agent profiles, follow subagent runs in real time, and optionally delegate to bounded helpers or a managed external AGY workstation agent. |
| **Tools, MCP & code mode** | File, shell, web, and native Android phone tools (location, attachments, diagnostics), plus MCP servers with OAuth and codemode tool execution. |
| **Voice on-device** | Push-to-talk dictation with live waveform and local Android TTS (including downloadable on-device Kokoro voice models). |
| **Schedules & notes** | Recurring cron jobs that run on your backend and a shared notebook synced across chats and the app. |
| **Keep connected** | Optional Android foreground service with a screen-off wake lock so returning to a chat reuses the live stream instead of reloading. |

> [!NOTE]
> **Honest boundaries:** Bob is a personal project that changes as I need things. Agents run under your Linux user account—the working directory is **not** an OS sandbox. Prompts and context still go to whichever model providers you configure. Android + Linux `x86_64` (systemd user session) only; no iOS support.

## How it's wired

```text
┌─────────────────────────┐          HTTPS over Tailscale          ┌───────────────────────────────────────┐
│     Android phone       │ ◄────────────────────────────────────► │            Linux machine              │
│                         │      authenticated device pairing      │                                       │
│  • Chat, Agents, Notes  │                                        │  • Bob backend (Pi Durable runtime)   │
│  • On-device voice/TTS  │                                        │  • Files, shell, web, MCP, schedules  │
│  • Keep-connected sync  │                                        │  • Your model providers & local LLMs  │
└─────────────────────────┘                                        └───────────────────────────────────────┘
```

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

- Checks existing tools and reuses a compatible Node runtime—or offers a private, SHA256-verified Node 24 install without touching your system Node.
- Prompts before installing system packages, downloading binaries, building, or touching systemd user services.
- Walks through provider login, Tailscale HTTPS, and a standalone background user service, then shows a single-use pairing QR code.
- Preserves existing state and credentials; never silently replaces a running backend.

Everyday commands: `bob` (menu), `bob setup`, `bob pair`, `bob status`, `bob start`/`stop`/`restart`, `bob extras`, `bob update`, and `bob advanced` for power-user plumbing. If you'd rather have an agent handle setup, hand it [SETUP-AGENT.md](SETUP-AGENT.md).

</details>

### 2. Android app

Install Tailscale on your phone and sign in to the same tailnet, then grab a signed APK from [GitHub Releases](https://github.com/followdeKlerk/Bob/releases) or [build it yourself](INSTALL.md#android-installation). Ordinary backend setup does not install Java, the Android SDK, or the NDK.

## Repository layout

| Path | Contents |
|---|---|
| [`src/`](src/) | Backend CLI, HTTP/SSE server, Pi Durable runtime, delegation, MCP OAuth, schedules, and self-update builder. |
| [`packages/`](packages/) | Workspace modules (`core`, `coding`, `resources`, `subagents`, `web`, `interactive`, `peers`, `memory`). |
| [`apps/mobile/`](apps/mobile/) | React Native Android app, native Kotlin modules (voice/Kokoro TTS, speech, files, foreground service), and Jest tests. |
| [`test/`](test/) | Backend integration and unit tests (`npm test`). |

## Bugs, PRs & license

If something breaks or gets in your way, open an issue or send a small, focused PR. For larger changes, open an issue first so we can talk it through. Please keep tokens, credentials, and private chat transcripts out of issues and screenshots—for security reports, see [SECURITY.md](SECURITY.md).

MIT licensed ([LICENSE](LICENSE)). Third-party code and assets keep their own licenses—see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
