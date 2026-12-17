use std::{future, sync::Arc};

use anyhow::{Result, bail};
use crossterm::event::{Event, EventStream, KeyCode, KeyEvent, KeyEventKind, KeyModifiers};
use futures_util::StreamExt;
use ratatui::DefaultTerminal;
use tokio::{sync::mpsc, task::JoinHandle};

use crate::{
    api::{Api, Message},
    screen,
    wire::{Chat, View},
};

#[derive(Default)]
pub struct App {
    pub chats: Vec<Chat>,
    pub selected: usize,
    pub chat: Option<Chat>,
    pub view: Option<View>,
    pub draft: String,
    pub scroll: u16,
    pub status: String,
    retry: Option<Message>,
}

enum Change {
    List(Result<Vec<Chat>>),
    Create(Result<Chat>),
    Send(Result<()>),
    Stop(Result<()>),
}

struct Watch {
    task: JoinHandle<Result<()>>,
    rx: mpsc::Receiver<View>,
}

impl Drop for Watch {
    fn drop(&mut self) {
        self.task.abort();
    }
}

fn watch(api: Arc<Api>, chat: &Chat) -> Watch {
    let (tx, rx) = mpsc::channel(2);
    let id = chat.id;
    let task = tokio::spawn(async move { api.watch(id, &tx).await });
    Watch { task, rx }
}

fn list(api: Arc<Api>) -> JoinHandle<Change> {
    tokio::spawn(async move { Change::List(api.chats().await) })
}

enum Next {
    Terminal(Option<std::io::Result<Event>>),
    Snapshot(Option<View>),
    Change(Result<Change, tokio::task::JoinError>),
}

pub async fn run(terminal: &mut DefaultTerminal, api: Api, light: bool) -> Result<()> {
    let api = Arc::new(api);
    let mut app = App {
        status: "Loading chats…".into(),
        ..App::default()
    };
    let mut input = EventStream::new();
    let mut stream = None::<Watch>;
    let mut action = Some(list(api.clone()));

    loop {
        terminal.draw(|frame| screen::render(frame, &app, light, stream.is_some()))?;
        let next = tokio::select! {
            event = input.next() => Next::Terminal(event),
            view = async { match &mut stream {
                Some(watch) => watch.rx.recv().await,
                None => future::pending().await,
            }} => Next::Snapshot(view),
            result = async { match &mut action {
                Some(action) => action.await,
                None => future::pending().await,
            }} => Next::Change(result),
        };
        match next {
            Next::Snapshot(Some(view)) => {
                if app.view.is_none() {
                    app.status.clear();
                }
                app.view = Some(view);
            }
            Next::Snapshot(None) => {
                if let Some(mut watch) = stream.take() {
                    let error = (&mut watch.task).await?.err();
                    app.status = error.map_or_else(
                        || "Disconnected · Ctrl+R to reconnect".into(),
                        |error| format!("{error} · Ctrl+R to reconnect"),
                    );
                }
            }
            Next::Change(result) => {
                action = None;
                match result? {
                    Change::List(Ok(chats)) => {
                        app.chats = chats;
                        app.selected = app.selected.min(app.chats.len().saturating_sub(1));
                        app.status = if app.chats.is_empty() {
                            "No chats · N to create one".into()
                        } else {
                            String::new()
                        };
                    }
                    Change::Create(Ok(chat)) => open(&mut app, &mut stream, api.clone(), chat),
                    Change::Send(Ok(())) => {
                        app.status = "Message accepted".into();
                        app.draft.clear();
                        app.retry = None;
                        app.scroll = 0;
                    }
                    Change::Stop(Ok(())) => app.status = "Stop acknowledged".into(),
                    Change::List(Err(error)) => app.status = format!("{error} · Ctrl+R to refresh"),
                    Change::Create(Err(error)) => {
                        app.status = format!("{error} · refresh before creating again")
                    }
                    Change::Send(Err(error)) => {
                        app.status = format!("{error} · Enter retries this draft")
                    }
                    Change::Stop(Err(error)) => {
                        app.status = format!("{error} · Stop not confirmed")
                    }
                }
            }
            Next::Terminal(None) => bail!("Terminal input closed"),
            Next::Terminal(Some(Err(error))) => return Err(error.into()),
            Next::Terminal(Some(Ok(Event::Paste(text))))
                if app.chat.is_some() && action.is_none() =>
            {
                if app.draft.len().saturating_add(text.len()) <= 200_000 {
                    app.draft.push_str(&screen::clean(&text));
                } else {
                    app.status = "Paste exceeds the 200 KB draft limit".into();
                }
            }
            Next::Terminal(Some(Ok(Event::Key(key)))) if key.kind != KeyEventKind::Release => {
                if ctrl(key, 'q') || ctrl(key, 'c') {
                    if let Some(action) = &action {
                        action.abort();
                    }
                    return Ok(());
                }
                if action.is_some() {
                    continue;
                }
                if app.chat.is_none() {
                    match key.code {
                        KeyCode::Up => app.selected = app.selected.saturating_sub(1),
                        KeyCode::Down => {
                            app.selected = (app.selected + 1).min(app.chats.len().saturating_sub(1))
                        }
                        KeyCode::Enter => {
                            if app.selected < app.chats.len() {
                                let chat = app.chats.remove(app.selected);
                                open(&mut app, &mut stream, api.clone(), chat);
                            }
                        }
                        KeyCode::Char('n') if key.modifiers.is_empty() => {
                            app.status = "Creating chat…".into();
                            let api = api.clone();
                            action =
                                Some(tokio::spawn(
                                    async move { Change::Create(api.create().await) },
                                ));
                        }
                        _ if ctrl(key, 'r') => {
                            app.status = "Refreshing chats…".into();
                            action = Some(list(api.clone()));
                        }
                        _ => {}
                    }
                    continue;
                }
                let Some(chat) = app.chat.as_ref() else {
                    continue;
                };
                let id = chat.id;
                match key.code {
                    KeyCode::Esc if app.draft.is_empty() => {
                        stream = None;
                        app.chat = None;
                        app.view = None;
                        app.status = "Loading chats…".into();
                        action = Some(list(api.clone()));
                    }
                    KeyCode::Esc => {
                        app.status = "Draft kept · Ctrl+U to clear before leaving".into()
                    }
                    KeyCode::PageUp => app.scroll = app.scroll.saturating_add(8),
                    KeyCode::PageDown => app.scroll = app.scroll.saturating_sub(8),
                    KeyCode::End => app.scroll = 0,
                    KeyCode::Backspace => {
                        app.draft.pop();
                    }
                    _ if ctrl(key, 'u') => {
                        app.draft.clear();
                        app.retry = None;
                    }
                    _ if ctrl(key, 'r') => {
                        app.status = "Reconnecting…".into();
                        app.view = None;
                        stream = Some(watch(api.clone(), chat));
                    }
                    _ if ctrl(key, 'x') => {
                        app.status = "Stopping…".into();
                        let api = api.clone();
                        action = Some(tokio::spawn(
                            async move { Change::Stop(api.stop(id).await) },
                        ));
                    }
                    KeyCode::Enter
                        if !app.draft.trim().is_empty()
                            && app.view.is_some()
                            && stream.is_some() =>
                    {
                        let question_id = app
                            .view
                            .as_ref()
                            .and_then(View::question)
                            .map(|question| question.id.clone());
                        let draft =
                            Message::from_draft(app.retry.as_ref(), app.draft.trim(), question_id);
                        app.retry = Some(draft.clone());
                        app.status = "Sending…".into();
                        let api = api.clone();
                        action = Some(tokio::spawn(async move {
                            Change::Send(api.send(id, &draft).await)
                        }));
                    }
                    KeyCode::Enter if !app.draft.trim().is_empty() => {
                        app.status = "Wait for chat or Ctrl+R to reconnect · draft kept".into()
                    }
                    KeyCode::Char(ch)
                        if !key
                            .modifiers
                            .intersects(KeyModifiers::CONTROL | KeyModifiers::ALT)
                            && !ch.is_control()
                            && app.draft.len() + ch.len_utf8() <= 200_000 =>
                    {
                        app.draft.push(ch);
                    }
                    _ => {}
                }
            }
            Next::Terminal(Some(Ok(_))) => {}
        }
    }
}

fn ctrl(key: KeyEvent, ch: char) -> bool {
    key.code == KeyCode::Char(ch) && key.modifiers.contains(KeyModifiers::CONTROL)
}

fn open(app: &mut App, stream: &mut Option<Watch>, api: Arc<Api>, chat: Chat) {
    *stream = Some(watch(api, &chat));
    app.chat = Some(chat);
    app.view = None;
    app.scroll = 0;
    app.status = "Loading conversation…".into();
}
