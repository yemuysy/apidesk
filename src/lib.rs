//! One manual HTTP/1.1 exchange per workspace. No history, cookies or redirects.
use bytes::Bytes;
use http_body_util::{BodyExt, Full};
use hyper::{
    body::Incoming,
    client::conn::http1,
    header::{HeaderName, HeaderValue},
    Method, Request, Response,
};
use hyper_util::rt::TokioIo;
use serde::{Deserialize, Serialize};
use std::{
    sync::Mutex,
    time::{Duration, Instant},
};
use tokio::{
    io::{AsyncRead, AsyncWrite},
    net::TcpStream,
    sync::oneshot,
};
use tokio_rustls::{
    rustls::{pki_types::ServerName, ClientConfig, RootCertStore},
    TlsConnector,
};
use url::{Host, Position, Url};

mod trust;
pub type Result<T> = std::result::Result<T, &'static str>;
pub const MAX_BODY: usize = 256 * 1024;
pub const MAX_RESPONSE: usize = 1024 * 1024;
const MAX_URL: usize = 8192;
const MAX_HEADERS: usize = 16384;
const MAX_PREVIEW: usize = 128 * 1024;

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Draft {
    pub method: String,
    pub url: String,
    pub params: Vec<[String; 2]>,
    pub headers: Vec<[String; 2]>,
    pub body: String,
    pub timeout_ms: u32,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reply {
    pub status: u16,
    pub elapsed_ms: u64,
    pub headers: Vec<(String, Option<String>)>,
    pub bytes: usize,
    pub preview: String,
    pub truncated: bool,
    pub binary: bool,
    pub formatted: bool,
    pub raw: Option<String>,
}

struct Flight {
    id: u32,
    cancel: Option<oneshot::Sender<()>>,
}
#[derive(Default)]
pub struct Desk(Mutex<Option<Flight>>);
struct Guard<'a>(&'a Mutex<Option<Flight>>);
impl Drop for Guard<'_> {
    fn drop(&mut self) {
        if let Ok(mut active) = self.0.lock() {
            *active = None
        }
    }
}
impl Desk {
    pub fn cancel(&self, id: u32) -> Result<()> {
        let mut active = self.0.lock().map_err(|_| "failed")?;
        if let Some(flight) = active.as_mut().filter(|f| f.id == id) {
            if let Some(ch) = flight.cancel.take() {
                let _ = ch.send(());
            }
        }
        Ok(())
    }
    pub async fn send(&self, id: u32, draft: Draft) -> Result<Reply> {
        let (tx, mut rx) = oneshot::channel();
        {
            let mut slot = self.0.lock().map_err(|_| "failed")?;
            if slot.is_some() {
                return Err("busy");
            }
            *slot = Some(Flight {
                id,
                cancel: Some(tx),
            });
        }
        let _guard = Guard(&self.0);
        let started = Instant::now();
        if !(100..=60000).contains(&draft.timeout_ms) {
            return Err("badTimeout");
        }
        let timeout = Duration::from_millis(u64::from(draft.timeout_ms));
        tokio::select! {biased;
            _=&mut rx=>Err("cancelled"),
            result=tokio::time::timeout(timeout,execute(draft,started))=>result.map_err(|_|"timeout")?
        }
    }
}

struct Prepared {
    host: String,
    port: u16,
    https: bool,
    wire: Request<Full<Bytes>>,
}
fn prepare(draft: Draft) -> Result<Prepared> {
    let Draft {
        method,
        url: raw,
        params,
        headers,
        body,
        ..
    } = draft;
    if !matches!(
        method.as_str(),
        "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS"
    ) {
        return Err("badMethod");
    }
    let method = Method::from_bytes(method.as_bytes()).map_err(|_| "badMethod")?;
    if raw.len() > MAX_URL
        || raw.contains(['#', '\\'])
        || raw.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return Err("badUrl");
    }
    let (scheme, rest) = raw.split_once("://").ok_or("badUrl")?;
    let authority = rest.split(['/', '?']).next().ok_or("badUrl")?;
    if !matches!(scheme, "http" | "https") || authority.is_empty() || authority.contains('@') {
        return Err("badUrl");
    }
    let mut url = Url::parse(&raw).map_err(|_| "badUrl")?;
    let https = url.scheme() == "https";
    let (host, local) = match url.host().ok_or("badUrl")? {
        Host::Ipv4(ip) => (ip.to_string(), ip.is_loopback()),
        Host::Ipv6(ip) => (ip.to_string(), ip.is_loopback()),
        Host::Domain("localhost") => ("localhost".to_owned(), true),
        Host::Domain(name) => (name.to_owned(), false),
    };
    if !https && !local {
        return Err("localHttpOnly");
    }
    let port = url
        .port_or_known_default()
        .filter(|p| *p != 0)
        .ok_or("badUrl")?;
    if params.len() > 32 || headers.len() > 32 {
        return Err("tooMany");
    }
    for [k, v] in params {
        if k.is_empty() || k.len() + v.len() > MAX_URL {
            return Err("badParam");
        }
        url.query_pairs_mut().append_pair(&k, &v);
        if url.as_str().len() > MAX_URL {
            return Err("badUrl");
        }
    }
    if url.as_str().len() > MAX_URL {
        return Err("badUrl");
    }
    if body.len() > MAX_BODY {
        return Err("bodyLarge");
    }
    if !body.is_empty() {
        if method == Method::GET || method == Method::HEAD {
            return Err("bodyNotAllowed");
        }
        serde_json::from_str::<serde_json::Value>(&body).map_err(|_| "invalidJson")?;
    }
    let has_body = !body.is_empty();
    let mut wire = Request::builder()
        .method(method)
        .uri(&url[Position::BeforePath..])
        .header("host", &url[Position::BeforeHost..Position::AfterPort])
        .header("connection", "close")
        .header("accept-encoding", "identity")
        .body(Full::new(Bytes::from(body)))
        .map_err(|_| "badUrl")?;
    let map = wire.headers_mut();
    let mut total = 0;
    for [k, v] in headers {
        total += k.len() + v.len() + 4;
        if total > MAX_HEADERS {
            return Err("headersLarge");
        }
        let name = HeaderName::from_bytes(k.as_bytes()).map_err(|_| "badHeader")?;
        if map.contains_key(&name)
            || matches!(
                name.as_str(),
                "content-length"
                    | "transfer-encoding"
                    | "trailer"
                    | "te"
                    | "expect"
                    | "upgrade"
                    | "proxy-authorization"
                    | "proxy-connection"
                    | "keep-alive"
                    | "http2-settings"
            )
        {
            return Err("managedHeader");
        }
        let mut value = HeaderValue::from_str(&v).map_err(|_| "badHeader")?;
        value.set_sensitive(true);
        map.insert(name, value);
    }
    if has_body && !map.contains_key("content-type") {
        map.insert("content-type", HeaderValue::from_static("application/json"));
    }
    Ok(Prepared {
        host,
        port,
        https,
        wire,
    })
}

async fn execute(draft: Draft, started: Instant) -> Result<Reply> {
    let Prepared {
        host,
        port,
        https,
        wire,
    } = prepare(draft)?;
    let roots = if https {
        Some(
            tokio::task::spawn_blocking(trust::roots)
                .await
                .map_err(|_| "tls")??,
        )
    } else {
        None
    };
    let direct = if host == "localhost" {
        "127.0.0.1"
    } else {
        &host
    };
    let stream = TcpStream::connect((direct, port))
        .await
        .map_err(|_| "connectError")?;
    if let Some(roots) = roots {
        let stream = secure(stream, &host, roots).await?;
        exchange(stream, wire, started).await
    } else {
        exchange(stream, wire, started).await
    }
}
// Use a per-client provider. An embedding application's global TLS defaults
// must not change this workspace's selected implementation.
fn provider() -> std::sync::Arc<tokio_rustls::rustls::crypto::CryptoProvider> {
    // ring is the existing locked backend. Reassess its lack of post-quantum
    // algorithms when the backend is migrated and retested on both targets.
    #[expect(
        deprecated,
        reason = "rustls 0.23.49 deprecates the pinned ring factory"
    )]
    let ring = tokio_rustls::rustls::crypto::ring::default_provider();
    std::sync::Arc::new(ring)
}

async fn secure(
    stream: TcpStream,
    host: &str,
    roots: RootCertStore,
) -> Result<tokio_rustls::client::TlsStream<TcpStream>> {
    if roots.is_empty() {
        return Err("tls");
    }
    let config = ClientConfig::builder_with_provider(provider())
        .with_safe_default_protocol_versions()
        .map_err(|_| "tls")?
        .with_root_certificates(roots)
        .with_no_client_auth();
    let name = ServerName::try_from(host.to_owned()).map_err(|_| "tls")?;
    TlsConnector::from(std::sync::Arc::new(config))
        .connect(name, stream)
        .await
        .map_err(|_| "tls")
}

async fn exchange<S: AsyncRead + AsyncWrite + Send + Unpin + 'static>(
    stream: S,
    wire: Request<Full<Bytes>>,
    started: Instant,
) -> Result<Reply> {
    let (mut client, connection) = http1::Builder::new()
        .max_headers(96)
        .max_buf_size(32768)
        .handshake(TokioIo::new(stream))
        .await
        .map_err(|_| "protocol")?;
    // Drive the socket inside this future. Dropping it cancels connect/read/write too.
    let request = async move {
        let response = client.send_request(wire).await.map_err(|_| "protocol")?;
        receive(response, started).await
    };
    tokio::pin!(request);
    tokio::select! {
        result=&mut request=>result,
        _=connection=>request.await,
    }
}

async fn receive(response: Response<Incoming>, started: Instant) -> Result<Reply> {
    let status = response.status().as_u16();
    let mut headers = Vec::new();
    let mut size = 0;
    for (name, value) in response.headers() {
        size += name.as_str().len() + value.len() + 4;
        if size > MAX_HEADERS {
            return Err("headersLarge");
        }
        let visible = matches!(
            name.as_str(),
            "content-type"
                | "content-length"
                | "content-encoding"
                | "date"
                | "cache-control"
                | "transfer-encoding"
                | "allow"
        );
        headers.push((
            name.to_string(),
            if visible {
                value.to_str().ok().map(str::to_owned)
            } else {
                None
            },
        ));
    }
    let encoded = response
        .headers()
        .get("content-encoding")
        .is_some_and(|s| s != "identity");
    let mut stream = response.into_body();
    let mut bytes = 0;
    let mut preview = Vec::new();
    while let Some(frame) = stream.frame().await {
        if let Ok(data) = frame.map_err(|_| "protocol")?.into_data() {
            bytes += data.len();
            if bytes > MAX_RESPONSE {
                return Err("responseLarge");
            }
            let keep = (MAX_PREVIEW - preview.len()).min(data.len());
            preview.extend_from_slice(&data[..keep]);
        }
    }
    let truncated = bytes > preview.len();
    let mut binary = encoded || preview.contains(&0);
    let mut formatted = false;
    let mut raw = None;
    let mut text = match String::from_utf8(preview) {
        Ok(text) => text,
        Err(e) if truncated && e.utf8_error().error_len().is_none() => {
            String::from_utf8_lossy(&e.as_bytes()[..e.utf8_error().valid_up_to()]).into_owned()
        }
        Err(_) => {
            binary = true;
            String::new()
        }
    };
    if binary {
        text.clear()
    }
    if !truncated && text.len() <= 32768 && !binary {
        if let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) {
            let mut buf = Vec::new();
            if serde_json::to_writer_pretty(Capped(&mut buf), &value).is_ok() {
                if let Ok(s) = String::from_utf8(buf) {
                    raw = Some(text);
                    text = s;
                    formatted = true
                }
            }
        }
    }
    Ok(Reply {
        status,
        elapsed_ms: started.elapsed().as_millis() as u64,
        bytes,
        headers,
        preview: text,
        truncated,
        binary,
        formatted,
        raw,
    })
}
struct Capped<'a>(&'a mut Vec<u8>);
impl std::io::Write for Capped<'_> {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        if self.0.len() + buf.len() > MAX_PREVIEW {
            return Err(std::io::Error::other("limit"));
        }
        self.0.extend_from_slice(buf);
        Ok(buf.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[cfg(test)]
mod tests;
