use std::time::Duration;

use anyhow::{Context, Result, bail, ensure};
use eventsource_stream::Eventsource;
use futures_util::StreamExt;
use reqwest::{Client, Method, RequestBuilder, Response, Url};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use tokio::sync::mpsc::Sender;
use uuid::Uuid;

use crate::wire::{Chat, ChatId, Snapshot, View};

const REQUEST_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Invitation {
    protocol: u32,
    backend_id: Uuid,
    endpoint: String,
    invitation: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Pairing {
    protocol: u32,
    backend_id: Uuid,
    credential: String,
}

#[derive(Deserialize, Serialize)]
pub struct Config {
    endpoint: String,
    loopback: bool,
    pairing: Pairing,
}

fn origin(endpoint: &str, loopback: bool) -> Result<Url> {
    let url = Url::parse(endpoint).context("Invalid Bob endpoint")?;
    let trusted = url.scheme() == "https"
        || (loopback && url.scheme() == "http" && url.host_str() == Some("127.0.0.1"));
    ensure!(
        trusted
            && url.host_str().is_some()
            && url.username().is_empty()
            && url.password().is_none()
            && url.path() == "/"
            && url.query().is_none()
            && url.fragment().is_none(),
        "Expected an HTTPS origin (loopback HTTP is only for local testing)"
    );
    Ok(url)
}

fn client() -> Result<Client> {
    Ok(Client::builder()
        .connect_timeout(Duration::from_secs(5))
        .read_timeout(REQUEST_TIMEOUT)
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .build()?)
}

pub async fn pair(invite: Invitation, loopback: bool) -> Result<Config> {
    ensure!(invite.protocol == 1, "Unsupported Bob pairing protocol");
    let endpoint = origin(&invite.endpoint, loopback)?;
    let request = client()?
        .post(endpoint.join("/v1/pair")?)
        .json(&serde_json::json!({
            "backendId": invite.backend_id,
            "invitation": invite.invitation,
            "name": "Bob TUI",
        }));
    let pairing: Pairing = json_response(request).await?;
    ensure!(
        pairing.protocol == 1 && pairing.backend_id == invite.backend_id,
        "Bob returned an unexpected backend identity"
    );
    Ok(Config {
        endpoint: endpoint.into(),
        loopback,
        pairing,
    })
}

pub struct Api {
    client: Client,
    endpoint: Url,
    identity: Pairing,
}

impl Api {
    pub fn new(config: Config) -> Result<Self> {
        ensure!(
            config.pairing.protocol == 1,
            "Unsupported Bob pairing protocol"
        );
        Ok(Self {
            client: client()?,
            endpoint: origin(&config.endpoint, config.loopback)?,
            identity: config.pairing,
        })
    }

    fn request(&self, method: Method, path: &str) -> Result<RequestBuilder> {
        Ok(self
            .client
            .request(method, self.endpoint.join(path)?)
            .bearer_auth(&self.identity.credential)
            .header("x-bob-backend", self.identity.backend_id.to_string()))
    }

    pub async fn chats(&self) -> Result<Vec<Chat>> {
        #[derive(Deserialize)]
        struct Page {
            items: Vec<Chat>,
        }
        let page: Page = json_response(self.request(Method::GET, "/v1/chats")?).await?;
        // shortcut: latest page only; add cursor navigation when users need older chats.
        Ok(page
            .items
            .into_iter()
            .filter(|chat| !chat.meta.trashed)
            .collect())
    }

    pub async fn create(&self) -> Result<Chat> {
        let chat: Chat = json_response(
            self.request(Method::POST, "/v1/chats")?
                .json(&serde_json::json!({ "title": "New chat" })),
        )
        .await?;
        Ok(chat)
    }

    pub async fn send(&self, id: ChatId, message: &Message) -> Result<()> {
        checked(
            self.request(Method::POST, &format!("/v1/chats/{id}/messages"))?
                .timeout(REQUEST_TIMEOUT)
                .json(message)
                .send()
                .await?,
        )
        .await?;
        Ok(())
    }

    pub async fn stop(&self, id: ChatId) -> Result<()> {
        checked(
            self.request(Method::POST, &format!("/v1/chats/{id}/stop"))?
                .timeout(REQUEST_TIMEOUT)
                .json(&serde_json::json!({ "scope": "root" }))
                .send()
                .await?,
        )
        .await?;
        Ok(())
    }

    pub async fn watch(&self, id: ChatId, output: &Sender<View>) -> Result<()> {
        let response = checked(
            self.request(Method::GET, &format!("/v1/chats/{id}/events?heartbeats=1"))?
                .header("accept", "text/event-stream")
                .send()
                .await?,
        )
        .await?;
        let mut events = response.bytes_stream().eventsource();
        while let Some(event) = events.next().await {
            let event = event?;
            if event.event != "snapshot" {
                continue;
            }
            let snapshot: Snapshot =
                serde_json::from_str(&event.data).context("Invalid Bob snapshot")?;
            ensure!(
                snapshot.backend_id == self.identity.backend_id && snapshot.conversation_id == id,
                "Unexpected Bob snapshot identity"
            );
            if output.send(snapshot.view).await.is_err() {
                return Ok(());
            }
        }
        bail!("Connection closed")
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub request_id: Uuid,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub question_id: Option<String>,
    mode: &'static str,
}

impl Message {
    pub fn from_draft(previous: Option<&Self>, text: &str, question_id: Option<String>) -> Self {
        // A lost response can race a new question snapshot. Retry the original request.
        match previous {
            Some(message) if message.text == text => message.clone(),
            _ => Self {
                request_id: Uuid::new_v4(),
                text: text.into(),
                question_id,
                mode: "followUp",
            },
        }
    }
}

async fn json_response<T: DeserializeOwned>(request: RequestBuilder) -> Result<T> {
    let response = checked(request.timeout(REQUEST_TIMEOUT).send().await?).await?;
    response.json().await.context("Invalid Bob response")
}

async fn checked(response: Response) -> Result<Response> {
    let status = response.status();
    if status.is_success() {
        return Ok(response);
    }
    let hint = match status.as_u16() {
        401 | 403 => "Authorization rejected",
        409 => "Backend identity or request conflict",
        412 => "Configure a model and provider credential in Bob",
        503 => "Backend unavailable or updating",
        _ => "Bob refused the request",
    };
    bail!("{hint} (HTTP {})", status.as_u16())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_uncertain_retry_keeps_its_original_request_and_question() {
        let original = Message::from_draft(None, "Blue", Some("first-question".into()));
        let retry = Message::from_draft(Some(&original), "Blue", Some("next-question".into()));
        assert_eq!(retry.request_id, original.request_id);
        assert_eq!(retry.question_id.as_deref(), Some("first-question"));
        let edited = Message::from_draft(Some(&original), "Red", Some("next-question".into()));
        assert_ne!(edited.request_id, original.request_id);
        assert_eq!(edited.question_id.as_deref(), Some("next-question"));
    }

    #[test]
    fn only_send_pairing_material_to_a_trusted_origin() {
        for endpoint in [
            "http://example.test/",
            "https://bob.test/invites",
            "https://bob.test@other.test/",
            "https://bob.test/?next=other.test",
            "http://127.0.0.1.other.test/",
        ] {
            assert!(origin(endpoint, true).is_err(), "{endpoint}");
        }
        assert!(origin("https://bob.test:443", false).is_ok());
        assert!(origin("http://127.0.0.1:49158", false).is_err());
        assert!(origin("http://127.0.0.1:49158", true).is_ok());
    }
}
