use ratatui::style::{Color, Modifier, Style};

#[derive(Clone, Copy)]
pub(super) struct Palette {
    pub canvas: Color,
    pub surface: Color,
    pub selected: Color,
    pub ink: Color,
    pub muted: Color,
    pub line: Color,
    pub accent: Color,
    pub ready: Color,
    pub working: Color,
    pub danger: Color,
}

impl Palette {
    pub const fn new(light: bool) -> Self {
        if light {
            Self {
                canvas: Color::Rgb(232, 223, 208),
                surface: Color::Rgb(247, 239, 227),
                selected: Color::Rgb(220, 207, 187),
                ink: Color::Rgb(41, 39, 32),
                muted: Color::Rgb(96, 87, 73),
                line: Color::Rgb(131, 116, 95),
                accent: Color::Rgb(121, 66, 30),
                ready: Color::Rgb(52, 94, 66),
                working: Color::Rgb(42, 84, 121),
                danger: Color::Rgb(144, 64, 52),
            }
        } else {
            Self {
                canvas: Color::Rgb(27, 28, 29),
                surface: Color::Rgb(43, 42, 41),
                selected: Color::Rgb(62, 54, 46),
                ink: Color::Rgb(232, 224, 210),
                muted: Color::Rgb(182, 175, 164),
                line: Color::Rgb(128, 118, 104),
                accent: Color::Rgb(246, 198, 146),
                ready: Color::Rgb(169, 201, 177),
                working: Color::Rgb(173, 203, 227),
                danger: Color::Rgb(239, 181, 171),
            }
        }
    }

    pub fn foreground(self) -> Style {
        Style::default().fg(self.ink)
    }

    pub fn bold(self, color: Color) -> Style {
        Style::default().fg(color).add_modifier(Modifier::BOLD)
    }
}
