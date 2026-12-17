use ratatui::{
    Frame,
    layout::Rect,
    style::Style,
    text::{Line, Span},
    widgets::Paragraph,
};

use super::{Palette, single_line};
use crate::app::App;

pub(super) fn render(frame: &mut Frame<'_>, app: &App, area: Rect, colors: Palette) {
    let mut keys = Vec::new();
    let mut secondary = Vec::new();
    let wide = area.width >= 60;
    if app.chat.is_some() {
        key(&mut keys, "Enter", "Send", colors);
        key(&mut keys, "Esc", "Chats", colors);
        let (scroll, label) = if wide {
            ("PgUp/PgDn", "Scroll")
        } else if area.width >= 35 {
            ("Pg↑/↓", "Scroll")
        } else {
            ("Pg↑", "")
        };
        key(&mut keys, scroll, label, colors);
        key(&mut secondary, "^X", "Stop", colors);
        key(
            &mut secondary,
            "^R",
            if area.width < 34 { "Link" } else { "Reconnect" },
            colors,
        );
    } else {
        key(&mut keys, "↑↓", "Select", colors);
        key(&mut keys, "Enter", "Open", colors);
        key(&mut keys, "N", "New", colors);
        key(&mut secondary, "^R", "Refresh", colors);
    }
    key(&mut secondary, "^Q", "Quit", colors);
    let status = if app.status.starts_with("No chats") {
        ""
    } else {
        &app.status
    };
    frame.render_widget(
        Paragraph::new(vec![
            Line::styled(single_line(status), Style::default().fg(colors.muted)),
            Line::from(keys),
            Line::from(secondary),
        ]),
        area,
    );
}

fn key<'a>(line: &mut Vec<Span<'a>>, key: &'static str, action: &'static str, colors: Palette) {
    if !line.is_empty() {
        line.push(Span::raw(" "));
    }
    line.push(Span::styled(
        key,
        colors.bold(colors.ink).bg(colors.selected),
    ));
    if !action.is_empty() {
        line.push(Span::styled(
            format!(" {action}"),
            Style::default().fg(colors.muted),
        ));
    }
}
