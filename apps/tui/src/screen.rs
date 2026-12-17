mod keys;
mod palette;
mod transcript;

use std::borrow::Cow;

use ratatui::{
    Frame,
    layout::{Constraint, Layout, Rect},
    style::Style,
    text::{Line, Span, Text},
    widgets::{Block, Paragraph, Wrap},
};

use crate::app::App;
use palette::Palette;

pub fn clean(text: &str) -> Cow<'_, str> {
    if !text.chars().any(|ch| ch != '\n' && ch.is_control()) {
        return Cow::Borrowed(text);
    }
    Cow::Owned(
        text.chars()
            .filter_map(|ch| match ch {
                '\t' => Some(' '),
                ch if ch != '\n' && ch.is_control() => None,
                ch => Some(ch),
            })
            .collect(),
    )
}

pub fn render(frame: &mut Frame<'_>, app: &App, light: bool, connected: bool) {
    let area = frame.area();
    let colors = Palette::new(light);
    frame.render_widget(
        Block::default().style(colors.foreground().bg(colors.canvas)),
        area,
    );
    if area.height < 10 || area.width < 26 {
        frame.render_widget(Paragraph::new("Resize to use Bob"), area);
        return;
    }
    let gutter = if area.width >= 42 { 2 } else { 1 };
    let width = area.width.saturating_sub(gutter * 2).min(86);
    let content = Rect::new(
        area.x + (area.width - width) / 2,
        area.y,
        width,
        area.height,
    );
    let chat = app.chat.is_some();
    let composer_height = if !chat {
        0
    } else if area.height >= 20 {
        5
    } else {
        4
    };
    let regions = Layout::vertical([
        Constraint::Length(if area.height >= 15 { 3 } else { 2 }),
        Constraint::Min(1),
        Constraint::Length(composer_height),
        Constraint::Length(3),
    ])
    .split(content);
    let [header, body, compose, footer] = regions.as_ref() else {
        return;
    };
    header_view(frame, app, *header, colors, connected);
    if chat {
        transcript::render(frame, app, *body, colors);
        transcript::composer(frame, app, *compose, colors);
    } else {
        conversations(frame, app, *body, colors);
    }
    keys::render(frame, app, *footer, colors);
}

fn header_view(frame: &mut Frame<'_>, app: &App, area: Rect, colors: Palette, connected: bool) {
    let (title, state) = match &app.chat {
        None => ("Conversations", None),
        Some(chat) => {
            let title = app
                .view
                .as_ref()
                .and_then(|view| view.docs.chat.as_ref())
                .and_then(|meta| meta.title.as_deref())
                .or(chat.meta.title.as_deref())
                .unwrap_or("New chat");
            let state = match (connected, app.view.as_ref()) {
                (false, _) => ("Offline", colors.danger),
                (true, None) => ("Connecting", colors.muted),
                (true, Some(view)) if view.question().is_some() => ("Question", colors.accent),
                (true, Some(view)) if view.busy() => ("Working", colors.working),
                (true, Some(_)) => ("Ready", colors.ready),
            };
            (title, Some(state))
        }
    };
    let y = area.y + area.height.saturating_sub(2);
    let state_width = state.map_or(0, |(label, _)| u16::try_from(label.len() + 3).unwrap_or(0));
    let title_area = Rect::new(area.x, y, area.width.saturating_sub(state_width), 1);
    frame.render_widget(
        Paragraph::new(Line::from(vec![
            Span::styled("◆ Bob", colors.bold(colors.accent)),
            Span::styled("  /  ", Style::default().fg(colors.line)),
            Span::styled(
                fit_title(title, title_area.width.saturating_sub(12)),
                colors.bold(colors.ink),
            ),
        ])),
        title_area,
    );
    if let Some((label, color)) = state {
        let badge_area = Rect::new(area.right() - state_width, y, state_width, 1);
        frame.render_widget(
            Paragraph::new(Line::styled(format!("● {label}"), colors.bold(color)).right_aligned()),
            badge_area,
        );
    }
    frame.render_widget(
        Paragraph::new(Line::styled(
            "─".repeat(usize::from(area.width)),
            Style::default().fg(colors.line),
        )),
        Rect::new(area.x, area.bottom() - 1, area.width, 1),
    );
}

fn conversations(frame: &mut Frame<'_>, app: &App, area: Rect, colors: Palette) {
    if app.chats.is_empty() {
        if app.status.starts_with("No chats") {
            let rows = vec![
                Line::styled("No chats yet", colors.bold(colors.ink)),
                Line::styled(
                    "Press N to start a conversation.",
                    Style::default().fg(colors.muted),
                ),
            ];
            let y = area.y + area.height.saturating_sub(2) / 2;
            frame.render_widget(
                Paragraph::new(rows).centered(),
                Rect::new(
                    area.x,
                    y,
                    area.width,
                    area.height.saturating_sub(y - area.y),
                ),
            );
        }
        return;
    }
    let stride: u16 = if area.height >= 12 { 2 } else { 1 };
    let inset: u16 = if area.height >= 8 { 1 } else { 0 };
    let visible = usize::from(area.height.saturating_sub(inset).div_ceil(stride));
    let start = (app.selected + 1).saturating_sub(visible);
    for (row, (index, chat)) in app
        .chats
        .iter()
        .enumerate()
        .skip(start)
        .take(visible)
        .enumerate()
    {
        let Ok(row) = u16::try_from(row) else { break };
        let is_selected = index == app.selected;
        let y = area.y + inset + row * stride;
        let id = format!("#{}  ", chat.id);
        let id_width = u16::try_from(id.len()).unwrap_or(0);
        let style = if is_selected {
            colors.bold(colors.ink).bg(colors.selected)
        } else {
            colors.foreground()
        };
        frame.render_widget(
            Block::default().style(style),
            Rect::new(area.x, y, area.width, 1),
        );
        frame.render_widget(
            Paragraph::new(Line::from(vec![
                Span::styled(
                    if is_selected { "  ›  " } else { "     " },
                    colors.bold(colors.accent),
                ),
                Span::raw(fit_title(
                    chat.meta.title.as_deref().unwrap_or("Untitled"),
                    area.width.saturating_sub(id_width + 6),
                )),
            ]))
            .style(style),
            Rect::new(area.x, y, area.width.saturating_sub(id_width + 1), 1),
        );
        frame.render_widget(
            Paragraph::new(Line::styled(id, Style::default().fg(colors.muted)).right_aligned())
                .style(style),
            Rect::new(area.right().saturating_sub(id_width), y, id_width, 1),
        );
    }
}

fn single_line(text: &str) -> String {
    clean(text).replace('\n', " ")
}

fn fit_title(text: &str, width: u16) -> String {
    let mut text = single_line(text);
    let width = usize::from(width);
    if Span::raw(text.as_str()).width() <= width {
        return text;
    }
    if width == 0 {
        return String::new();
    }
    let mut used = 0;
    let end = text
        .char_indices()
        .find_map(|(index, ch)| {
            used += Span::raw(ch.encode_utf8(&mut [0; 4]) as &str).width();
            (used >= width).then_some(index)
        })
        .unwrap_or(text.len());
    text.truncate(end);
    text.push('…');
    text
}

fn render_tail(frame: &mut Frame<'_>, area: Rect, text: Text<'_>, up: u16, style: Style) {
    let paragraph = Paragraph::new(text).wrap(Wrap { trim: false }).style(style);
    let tail = paragraph
        .line_count(area.width)
        .saturating_sub(usize::from(area.height));
    let start = u16::try_from(tail).unwrap_or(u16::MAX).saturating_sub(up);
    frame.render_widget(paragraph.scroll((start, 0)), area);
}
