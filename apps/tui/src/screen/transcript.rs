use ratatui::{
    Frame,
    layout::Rect,
    style::Style,
    text::{Line, Span, Text},
    widgets::{Block, BorderType, Borders},
};

use super::{Palette, clean, render_tail};
use crate::{app::App, wire::View};

pub(super) fn composer(frame: &mut Frame<'_>, app: &App, area: Rect, colors: Palette) {
    let answering = app.view.as_ref().and_then(View::question).is_some();
    let panel = Block::default()
        .borders(Borders::ALL)
        .border_type(BorderType::Rounded)
        .border_style(Style::default().fg(colors.line))
        .title(if answering { " Answer " } else { " Message " })
        .title_style(colors.bold(colors.ink))
        .style(colors.foreground().bg(colors.surface));
    let inner = panel.inner(area);
    frame.render_widget(panel, area);
    let content = Rect::new(
        inner.x + 1,
        inner.y,
        inner.width.saturating_sub(2),
        inner.height,
    );
    let (text, style) = if app.draft.is_empty() {
        (
            Text::from(if answering {
                "▏ Type your answer"
            } else {
                "▏ Write to Bob"
            }),
            Style::default().fg(colors.muted),
        )
    } else {
        (
            Text::from(format!("{}▏", clean(&app.draft))),
            colors.foreground(),
        )
    };
    render_tail(frame, content, text, 0, style.bg(colors.surface));
}

pub(super) fn render(frame: &mut Frame<'_>, app: &App, area: Rect, colors: Palette) {
    let Some(view) = &app.view else { return };
    let mut lines = Vec::new();
    let columns = usize::from(area.width.saturating_sub(2));
    for (who, text) in view.committed() {
        heading(&mut lines, who, colors);
        if who == "Bob" {
            reply(&mut lines, text, colors, columns);
        } else {
            lines.extend(
                clean(text)
                    .split('\n')
                    .map(|line| Line::raw(line.to_owned())),
            );
        }
    }
    let mut live = view.streaming().peekable();
    if live.peek().is_some() {
        heading(&mut lines, "Bob · writing", colors);
        for text in live {
            reply(&mut lines, text, colors, columns);
        }
    }
    if let Some(question) = view.question() {
        heading(&mut lines, "Bob asks", colors);
        lines.extend(
            clean(&question.text)
                .split('\n')
                .map(|line| Line::raw(line.to_owned())),
        );
        if !question.options.is_empty() {
            lines.push(Line::default());
        }
        for option in &question.options {
            lines.push(Line::from(vec![
                Span::styled("  ◦  ", colors.bold(colors.accent)),
                Span::raw(clean(option).replace('\n', " ")),
            ]));
        }
    }
    if lines.is_empty() {
        let y = area.y + area.height.saturating_sub(2) / 2;
        let rows = [
            Line::styled("No messages yet", colors.bold(colors.ink)),
            Line::styled(
                "Send your first message below.",
                Style::default().fg(colors.muted),
            ),
        ];
        frame.render_widget(
            ratatui::widgets::Paragraph::new(rows.to_vec()).centered(),
            Rect::new(
                area.x,
                y,
                area.width,
                area.height.saturating_sub(y - area.y),
            ),
        );
        return;
    }
    let inner = Rect::new(
        area.x + 1,
        area.y,
        area.width.saturating_sub(2),
        area.height,
    );
    lines.insert(0, Line::default());
    lines.push(Line::default());
    render_tail(
        frame,
        inner,
        Text::from(lines),
        app.scroll,
        colors.foreground(),
    );
}

fn heading(lines: &mut Vec<Line<'_>>, who: &'static str, colors: Palette) {
    if lines.last().is_some_and(|line| line.width() != 0) {
        lines.push(Line::default());
    }
    let (mark, color) = match who {
        "You" => ("○  ", colors.muted),
        "Bob · writing" => ("◆  ", colors.working),
        _ => ("◆  ", colors.accent),
    };
    lines.push(Line::from(vec![
        Span::styled(mark, colors.bold(color)),
        Span::styled(who, colors.bold(colors.ink)),
    ]));
}

fn reply(lines: &mut Vec<Line<'_>>, text: &str, colors: Palette, columns: usize) {
    let cleaned = clean(text);
    let mut fence = None;
    // shortcut: style simple headings, quotes and backtick fences; preserve other Markdown as text.
    for line in cleaned.split('\n') {
        let leading = line.trim_start();
        let ticks = leading.bytes().take_while(|byte| *byte == b'`').count();
        if let Some((open_ticks, start)) = fence {
            if ticks >= open_ticks
                && leading
                    .get(ticks..)
                    .is_some_and(|rest| rest.trim().is_empty())
            {
                align_code(&mut lines[start..], columns);
                fence = None;
                continue;
            }
            lines.push(Line::styled(
                format!("  {line}"),
                colors.foreground().bg(colors.surface),
            ));
        } else if ticks >= 3 && leading.get(ticks..).is_some_and(|rest| !rest.contains('`')) {
            fence = Some((ticks, lines.len()));
            let language = leading.get(ticks..).unwrap_or_default().trim();
            let label = if language.is_empty() {
                " Code ".into()
            } else {
                format!(" Code · {language} ")
            };
            lines.push(Line::styled(
                label,
                colors.bold(colors.working).bg(colors.surface),
            ));
        } else if let Some(quote) = line.strip_prefix("> ") {
            lines.push(Line::from(vec![
                Span::styled("│ ", Style::default().fg(colors.line)),
                Span::styled(quote.to_owned(), Style::default().fg(colors.muted)),
            ]));
        } else {
            let hashes = line.bytes().take_while(|byte| *byte == b'#').count();
            if let Some(title) = line
                .get(hashes..)
                .and_then(|part| part.strip_prefix(' '))
                .filter(|_| (1..=6).contains(&hashes))
            {
                lines.push(Line::styled(title.to_owned(), colors.bold(colors.ink)));
            } else {
                lines.push(Line::raw(line.to_owned()));
            }
        }
    }
    if let Some((_, start)) = fence {
        align_code(&mut lines[start..], columns);
    }
}

fn align_code(lines: &mut [Line<'_>], columns: usize) {
    let width = lines
        .iter()
        .map(Line::width)
        .max()
        .unwrap_or(0)
        .min(columns);
    for line in lines {
        let pad = width.saturating_sub(line.width());
        if pad != 0 {
            line.spans.push(Span::raw(" ".repeat(pad)));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fenced_source_is_not_rewritten_as_prose() {
        let mut lines = Vec::new();
        reply(
            &mut lines,
            "## Example\n````sh\n# literal comment\n```\n````\n> Afterward",
            Palette::new(false),
            80,
        );
        assert_eq!(
            lines
                .iter()
                .map(|line| line.to_string().trim_end().to_owned())
                .collect::<Vec<_>>(),
            [
                "Example",
                " Code · sh",
                "  # literal comment",
                "  ```",
                "│ Afterward"
            ]
        );
        assert!(
            lines[1..4]
                .iter()
                .all(|line| line.width() == lines[2].width())
        );
    }
}
