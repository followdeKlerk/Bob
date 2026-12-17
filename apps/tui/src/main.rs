mod api;
mod app;
mod screen;
mod wire;

use std::fs::{self, File, OpenOptions};
use std::io::{self, IsTerminal, Read, Write};
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::PathBuf;

use anyhow::{Context, Result, bail, ensure};
use crossterm::{event, execute};

const HELP: &str = "\
Bob terminal chat

  bob-tui                    Open your paired Bob backend
  bob-tui --light            Use the warm paper palette
  bob-tui --pair             Read a Bob invitation JSON from stdin
  bob-tui --pair-loopback    Pair to a disposable local HTTP fixture
  bob-tui --version          Print the client version
";

fn main() -> Result<()> {
    let mut args = std::env::args_os().skip(1);
    let command = args.next();
    ensure!(args.next().is_none(), "{HELP}");
    match command.as_deref().and_then(std::ffi::OsStr::to_str) {
        Some("--help" | "-h") => print!("{HELP}"),
        Some("--version" | "-V") => println!("bob-tui {}", env!("CARGO_PKG_VERSION")),
        Some("--pair") => runtime()?.block_on(persist_pairing(false))?,
        Some("--pair-loopback") => runtime()?.block_on(persist_pairing(true))?,
        Some("--light") => runtime()?.block_on(terminal(true))?,
        None if command.is_none() => runtime()?.block_on(terminal(false))?,
        _ => bail!("{HELP}"),
    }
    Ok(())
}

fn runtime() -> io::Result<tokio::runtime::Runtime> {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
}

fn config_path() -> Result<PathBuf> {
    let dir = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from);
    let root = match dir.filter(|path| path.is_absolute()) {
        Some(path) => path,
        None => PathBuf::from(std::env::var_os("HOME").context("HOME is unset")?).join(".config"),
    };
    Ok(root.join("bob/tui.json"))
}

async fn persist_pairing(loopback: bool) -> Result<()> {
    let path = config_path()?;
    ensure!(
        !path.try_exists()?,
        "Bob TUI is already paired; see the README to replace its pairing"
    );
    ensure!(
        !io::stdin().is_terminal(),
        "Pipe a Bob invitation to this command; do not paste it as an argument"
    );
    let mut input = Vec::new();
    io::stdin().lock().take(8193).read_to_end(&mut input)?;
    ensure!(input.len() <= 8192, "Bob invitation is too large");
    let invite = serde_json::from_slice(&input)
        .map_err(|_| anyhow::anyhow!("Invalid Bob invitation JSON"))?;
    fs::create_dir_all(path.parent().context("Missing config parent")?)?;
    let config = api::pair(invite, loopback).await?;
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&path)?;
    let write = (|| -> Result<()> {
        serde_json::to_writer(&mut file, &config)?;
        file.flush()?;
        Ok(())
    })();
    if let Err(error) = write {
        if let Err(cleanup) = fs::remove_file(&path) {
            bail!("Writing pairing failed: {error}; could not remove incomplete config: {cleanup}");
        }
        return Err(error);
    }
    println!("Paired Bob TUI. Run `bob-tui` to open it.");
    Ok(())
}

async fn terminal(light: bool) -> Result<()> {
    let path = config_path()?;
    let metadata = fs::symlink_metadata(&path)
        .context("Bob TUI is not paired; use `bob pair --local --json | bob-tui --pair`")?;
    ensure!(
        metadata.is_file() && metadata.permissions().mode() & 0o077 == 0,
        "Bob TUI pairing must be a private regular file (mode 0600)"
    );
    let config = serde_json::from_reader(File::open(path)?.take(8193))
        .map_err(|_| anyhow::anyhow!("Invalid Bob TUI pairing file"))?;
    let client = api::Api::new(config)?;
    ensure!(
        io::stdin().is_terminal() && io::stdout().is_terminal(),
        "Bob TUI needs an interactive terminal"
    );
    let mut terminal = ratatui::try_init()?;
    let result = match execute!(io::stdout(), event::EnableBracketedPaste) {
        Ok(()) => app::run(&mut terminal, client, light).await,
        Err(error) => Err(error.into()),
    };
    let paste = execute!(io::stdout(), event::DisableBracketedPaste);
    let restore = ratatui::try_restore();
    result?;
    paste?;
    restore?;
    Ok(())
}
