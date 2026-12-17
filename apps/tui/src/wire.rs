use std::fmt;

use serde::Deserialize;
use uuid::Uuid;

#[derive(Clone, Copy, Deserialize, Eq, PartialEq)]
#[serde(transparent)]
pub struct ChatId(u64);

impl fmt::Display for ChatId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(f)
    }
}

#[derive(Deserialize)]
pub struct Chat {
    pub id: ChatId,
    #[serde(default)]
    pub meta: ChatMeta,
}

#[derive(Default, Deserialize)]
pub struct ChatMeta {
    pub title: Option<String>,
    #[serde(default)]
    pub trashed: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub backend_id: Uuid,
    pub conversation_id: ChatId,
    pub view: View,
}

#[derive(Deserialize)]
pub struct View {
    entries: Vec<Entry>,
    pub docs: Docs,
}

#[derive(Deserialize)]
struct Entry {
    kind: String,
    data: Option<EntryData>,
    #[serde(default)]
    model: Vec<ModelMessage>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum EntryData {
    Owner { text: String },
    Other(serde::de::IgnoredAny),
}

#[derive(Deserialize)]
struct ModelMessage {
    role: String,
    content: Content,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Content {
    Text(String),
    Blocks(Vec<Block>),
}

#[derive(Deserialize)]
#[serde(tag = "type")]
enum Block {
    #[serde(rename = "text")]
    Text { text: String },
    #[serde(other)]
    Other,
}

impl Content {
    fn text(&self) -> impl Iterator<Item = &str> {
        let (text, blocks) = match self {
            Self::Text(text) => (Some(text.as_str()), &[][..]),
            Self::Blocks(blocks) => (None, blocks.as_slice()),
        };
        text.into_iter()
            .chain(blocks.iter().filter_map(|block| match block {
                Block::Text { text } => Some(text.as_str()),
                Block::Other => None,
            }))
    }
}

#[derive(Deserialize)]
pub struct Docs {
    #[serde(rename = "bob.chat")]
    pub chat: Option<ChatMeta>,
    #[serde(rename = "pi.live")]
    live: Option<Live>,
    #[serde(rename = "bob.questions")]
    questions: Option<Questions>,
}

#[derive(Deserialize)]
struct Live {
    run: Option<serde::de::IgnoredAny>,
    generation: Option<Generation>,
}

#[derive(Deserialize)]
struct Generation {
    message: Option<ModelMessage>,
}

#[derive(Deserialize)]
struct Questions {
    pending: Option<Question>,
}

#[derive(Deserialize)]
pub struct Question {
    pub id: String,
    pub text: String,
    #[serde(default)]
    pub options: Vec<String>,
}

impl View {
    pub fn busy(&self) -> bool {
        self.docs
            .live
            .as_ref()
            .is_some_and(|live| live.run.is_some())
    }

    pub fn question(&self) -> Option<&Question> {
        self.docs.questions.as_ref()?.pending.as_ref()
    }

    pub fn committed(&self) -> impl Iterator<Item = (&'static str, &str)> {
        self.entries.iter().flat_map(|entry| {
            let owner = match &entry.data {
                Some(EntryData::Owner { text }) if entry.kind == "bob.user" => {
                    Some(("You", text.as_str()))
                }
                _ => None,
            };
            owner.into_iter().chain(
                entry
                    .model
                    .iter()
                    .filter(|message| message.role == "assistant")
                    .flat_map(|message| message.content.text().map(|text| ("Bob", text))),
            )
        })
    }

    pub fn streaming(&self) -> impl Iterator<Item = &str> {
        self.docs
            .live
            .iter()
            .flat_map(|live| &live.generation)
            .flat_map(|generation| &generation.message)
            .filter(|message| message.role == "assistant")
            .flat_map(|message| message.content.text())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn projects_only_owner_text_and_visible_assistant_content() {
        let view: View = serde_json::from_value(serde_json::json!({
            "entries": [
                {"kind":"bob.user","data":{"text":"Hello"}},
                {"kind":"pi.user","data":["not an owner input"]},
                {"kind":"pi.assistant","model":[{"role":"assistant","content":[
                    {"type":"thinking","thinking":"private"},
                    {"type":"toolCall","id":"a","name":"read","arguments":{}},
                    {"type":"text","text":"Hello back"}
                ]}]}
            ],
            "docs": {"pi.live":{"run":{},"generation":{"message":{"role":"assistant","content":[
                {"type":"text","text":"Still typing"}
            ]}}},"bob.questions":{"pending":{"id":"question","text":"Pick one","options":["A","B"]}}}
        })).expect("Bob snapshot shape");
        assert_eq!(
            view.committed().collect::<Vec<_>>(),
            [("You", "Hello"), ("Bob", "Hello back")]
        );
        assert_eq!(view.streaming().collect::<Vec<_>>(), ["Still typing"]);
        assert!(view.busy());
        assert_eq!(view.question().map(|q| q.id.as_str()), Some("question"));
    }
}
