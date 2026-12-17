# Bob TUI

A native Rust terminal client for an existing Bob backend. It uses Bob's authenticated chat API and live snapshot stream. Pi Durable still owns conversations and runs on the server. The TUI does not launch a backend or open Bob's databases.

## Run locally

From the Bob repository:

```sh
cargo build --release --locked --manifest-path apps/tui/Cargo.toml
bob pair --local --json | apps/tui/target/release/bob-tui --pair
apps/tui/target/release/bob-tui
```

Pairing is a one-time step. The invitation is single-use and private; don't paste it into a command argument or log. The TUI is a separately authorized device and stores its credential at `$XDG_CONFIG_HOME/bob/tui.json` (default `~/.config/bob/tui.json`) with mode `0600`. To replace the pairing, revoke the old **Bob TUI** device in Bob and move the old config out of the way before pairing again.

Bob uses a warm charcoal palette by default. Launch with `bob-tui --light` for the paper palette; no extra font, terminal theme, or configuration is required.

Normal pairing requires trusted HTTPS. `--pair-loopback` is only for disposable test servers on `127.0.0.1`. It does not accept other HTTP origins. The client never follows redirects.

| Key | Action |
|---|---|
| Up / Down, Enter | Select and open a conversation |
| N | Create a conversation |
| Enter | Send a message; if Bob is busy, submit it as a follow-up |
| PgUp / PgDn, End | Scroll the transcript or return to live output |
| Ctrl+X | Stop the current conversation's foreground run |
| Esc | Return to conversations; keeps a nonempty draft in place |
| Ctrl+U | Clear the draft |
| Ctrl+R | Refresh the list or reconnect the live stream |
| Ctrl+Q or Ctrl+C | Quit without stopping backend work |

Reply to a pending question by typing your answer into the composer. If a submission response is lost, the TUI keeps the draft; retrying unchanged text while the TUI is open reuses the original request ID instead of starting duplicate work. Drafts are not saved when the client quits.

The TUI shows the latest page of conversations and the selected chat's active transcript, with live replies and styling for simple headings, quotes, and fenced code. It does not yet expose older pages, phone permissions, attachments, visual surfaces, or the Android settings screens.

```sh
cargo test --locked --manifest-path apps/tui/Cargo.toml
```
