use super::*;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
};

fn draft(url: String) -> Draft {
    Draft {
        method: "GET".into(),
        url,
        params: vec![],
        headers: vec![],
        body: String::new(),
        timeout_ms: 3000,
    }
}
async fn local() -> (TcpListener, String) {
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/manual", l.local_addr().unwrap());
    (l, url)
}
async fn read(stream: &mut TcpStream) -> String {
    let mut buf = vec![];
    loop {
        let mut block = [0; 1024];
        let n = stream.read(&mut block).await.unwrap();
        if n == 0 {
            break;
        }
        buf.extend_from_slice(&block[..n]);
        assert!(buf.len() < 8192);
        if let Some(head) = buf.windows(4).position(|s| s == b"\r\n\r\n") {
            let len = String::from_utf8_lossy(&buf[..head])
                .lines()
                .find_map(|s| s.strip_prefix("content-length: ")?.parse::<usize>().ok())
                .unwrap_or(0);
            if buf.len() >= head + 4 + len {
                break;
            }
        }
    }
    String::from_utf8(buf).unwrap()
}
async fn reply(response: Vec<u8>) -> Result<Reply> {
    let (l, url) = local().await;
    let server = tokio::spawn(async move {
        let (mut socket, _) = l.accept().await.unwrap();
        read(&mut socket).await;
        let _ = socket.write_all(&response).await;
    });
    let result = Desk::default().send(1, draft(url)).await;
    server.await.unwrap();
    result
}
#[test]
fn known_methods_and_body_rules() {
    for method in ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] {
        let mut d = draft("http://[::1]:8888/".into());
        d.method = method.into();
        assert!(prepare(d.clone()).is_ok());
        d.body = "{}".into();
        assert_eq!(prepare(d).is_ok(), !matches!(method, "GET" | "HEAD"));
    }
}
#[test]
fn malformed_urls_or_privileged_framing_fail_before_io() {
    for url in [
        "http://user:secret@localhost/",
        "file:///tmp",
        "ftp://localhost",
        "http://localhost/#secret",
        "http://localhost/\r\nx:example",
        "http://192.0.2.1/",
        "http://localhost:0",
        "http://localhost\\test",
        "//localhost",
        "http:///localhost",
    ] {
        assert!(prepare(draft(url.into())).is_err());
    }
    let d = draft("http://127.0.0.1/".into());
    for (header, value) in [
        ("Host", "other"),
        ("connection", "keep-alive"),
        ("CONTENT-Length", "4"),
        ("Transfer-Encoding", "chunked"),
        ("Proxy-Authorization", "test"),
        ("accept-encoding", "gzip"),
        ("invalid name", "x"),
        ("header", "abc\r\nx:hidden"),
    ] {
        let mut x = d.clone();
        x.headers.push([header.into(), value.into()]);
        assert!(prepare(x).is_err());
    }
    let mut x = d.clone();
    x.method = "CONNECT".into();
    assert!(prepare(x).is_err());
    let mut x = d.clone();
    x.params = vec![["x".into(), "a".into()]; 33];
    assert!(prepare(x).is_err());
    let mut x = d.clone();
    x.method = "POST".into();
    x.body = " ".repeat(MAX_BODY + 1);
    assert_eq!(prepare(x).err(), Some("bodyLarge"));
    let mut x = d.clone();
    x.method = "POST".into();
    x.body = r#"{"secret":}"#.into();
    assert_eq!(prepare(x).err(), Some("invalidJson"));
    let mut x = d;
    x.headers.push(["x".into(), "z".repeat(MAX_HEADERS)]);
    assert_eq!(prepare(x).err(), Some("headersLarge"));
}
#[tokio::test]
async fn encoded_parameters_headers_json_and_status() {
    let (l, url) = local().await;
    let server = tokio::spawn(async move {
        let (mut socket, _) = l.accept().await.unwrap();
        let text = read(&mut socket).await;
        assert!(text.starts_with("POST /manual?from=1&q=a+b%26c&q=%E4%B8%AD HTTP/1.1"));
        assert!(text.contains("authorization: Bearer synthetic"));
        assert!(text.contains("content-type: application/json"));
        assert!(text.ends_with(r#"{"test":true}"#));
        socket.write_all(b"HTTP/1.1 201 Created\r\nContent-Type: application/json\r\nSet-Cookie: sensitive\r\nTransfer-Encoding: chunked\r\n\r\n4\r\n{\"n\"\r\n3\r\n:2}\r\n0\r\n\r\n").await.unwrap();
    });
    let mut d = draft(format!("{url}?from=1"));
    d.method = "POST".into();
    d.body = r#"{"test":true}"#.into();
    d.params = vec![["q".into(), "a b&c".into()], ["q".into(), "中".into()]];
    d.headers
        .push(["Authorization".into(), "Bearer synthetic".into()]);
    let result = Desk::default().send(42, d).await.unwrap();
    server.await.unwrap();
    assert_eq!((result.status, result.bytes), (201, 7));
    assert_eq!(result.raw.as_deref(), Some(r#"{"n":2}"#));
    assert!(result.formatted && result.preview.contains("\"n\": 2"));
    assert!(result.headers.contains(&("set-cookie".into(), None)));
    let wire = serde_json::to_string(&result).unwrap();
    assert!(!wire.contains("synthetic") && !wire.contains("sensitive"));
}
#[tokio::test]
async fn redirect_does_not_replay_headers_or_body() {
    let (sink, dst) = local().await;
    let (l, url) = local().await;
    let server = tokio::spawn(async move {
        let (mut socket, _) = l.accept().await.unwrap();
        read(&mut socket).await;
        socket.write_all(format!("HTTP/1.1 307 Temporary Redirect\r\nLocation: {dst}?secret=fake\r\nContent-Length: 0\r\n\r\n").as_bytes()).await.unwrap();
    });
    let mut d = draft(url);
    d.method = "POST".into();
    d.body = "[]".into();
    d.headers
        .push(["Authorization".into(), "Bearer fixture".into()]);
    let response = Desk::default().send(1, d).await.unwrap();
    server.await.unwrap();
    assert_eq!(response.status, 307);
    assert!(response.headers.contains(&("location".into(), None)));
    assert!(
        tokio::time::timeout(Duration::from_millis(60), sink.accept())
            .await
            .is_err()
    );
}
#[tokio::test]
async fn bounded_preview_and_chunked_body() {
    for size in [MAX_PREVIEW + 1, MAX_RESPONSE, MAX_RESPONSE + 1] {
        let mut wire = format!("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n{size:x}\r\n")
            .into_bytes();
        wire.extend(std::iter::repeat_n(b'Z', size));
        wire.extend_from_slice(b"\r\n0\r\n\r\n");
        let result = reply(wire).await;
        if size > MAX_RESPONSE {
            assert_eq!(result.err(), Some("responseLarge"))
        } else {
            let ok = result.unwrap();
            assert_eq!(ok.bytes, size);
            assert_eq!(ok.preview.len(), MAX_PREVIEW);
            assert!(ok.truncated)
        }
    }
    let binary = reply(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n\0\xff".to_vec())
        .await
        .unwrap();
    assert!(binary.binary && binary.preview.is_empty());
    let broken = reply(b"HTTP/1.1 200 OK\r\nContent-Length: 12\r\n\r\nshort".to_vec()).await;
    assert_eq!(broken.err(), Some("protocol"));
    let huge = reply(
        format!(
            "HTTP/1.1 200 OK\r\nX-Demo: {}\r\nContent-Length: 0\r\n\r\n",
            "a".repeat(MAX_HEADERS)
        )
        .into_bytes(),
    )
    .await;
    assert_eq!(huge.err(), Some("headersLarge"));
}
#[tokio::test]
async fn cancel_timeout_release_socket_and_allow_retry() {
    let desk = Desk::default();
    for cancel in [true, false] {
        let (listener, url) = local().await;
        let mut d = draft(url.clone());
        if !cancel {
            d.timeout_ms = 150
        }
        let task = desk.send(17, d);
        let server = async {
            let (mut socket, _) = listener.accept().await.unwrap();
            read(&mut socket).await;
            socket
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 10000\r\n\r\nsample")
                .await
                .unwrap();
            assert_eq!(desk.send(99, draft(url)).await.err(), Some("busy"));
            desk.cancel(99).unwrap();
            if cancel {
                desk.cancel(17).unwrap()
            }
            let mut byte = [0u8];
            let closed = tokio::time::timeout(Duration::from_secs(1), socket.read(&mut byte))
                .await
                .unwrap();
            assert!(!matches!(closed,Ok(n) if n>0));
        };
        let (result, _) = tokio::join!(task, server);
        assert_eq!(
            result.err(),
            Some(if cancel { "cancelled" } else { "timeout" })
        );
        assert!(desk.0.lock().unwrap().is_none());
    }
    let mut d = draft("http://127.0.0.1".into());
    d.timeout_ms = 10;
    assert_eq!(desk.send(2, d).await.err(), Some("badTimeout"));
}
#[tokio::test]
async fn synthetic_tls_requires_both_trusted_issuer_and_right_name() {
    use tokio_rustls::{
        rustls::{pki_types::PrivatePkcs8KeyDer, ServerConfig},
        TlsAcceptor,
    };
    for (expected, trusted, host) in [
        (true, true, "localhost"),
        (false, false, "localhost"),
        (false, true, "127.0.0.1"),
    ] {
        let (l, _) = local().await;
        let addr = l.local_addr().unwrap();
        let make = || rcgen::generate_simple_self_signed(vec!["localhost".into()]).unwrap();
        let pair = make();
        let mut roots = RootCertStore::empty();
        roots
            .add(if trusted {
                pair.cert.der().clone()
            } else {
                make().cert.der().clone()
            })
            .unwrap();
        let server = ServerConfig::builder_with_provider(provider())
            .with_safe_default_protocol_versions()
            .unwrap()
            .with_no_client_auth()
            .with_single_cert(
                vec![pair.cert.der().clone()],
                PrivatePkcs8KeyDer::from(pair.signing_key.serialize_der()).into(),
            )
            .unwrap();
        let acceptor = TlsAcceptor::from(std::sync::Arc::new(server));
        let task = tokio::spawn(async move {
            let (sock, _) = l.accept().await.unwrap();
            let _ = acceptor.accept(sock).await;
        });
        let result = secure(TcpStream::connect(addr).await.unwrap(), host, roots).await;
        assert_eq!(result.is_ok(), expected);
        drop(result);
        task.await.unwrap();
    }
}
#[tokio::test]
async fn profile_local_roundtrips() {
    let mut samples = Vec::new();
    for _ in 0..31 {
        let start = Instant::now();
        let r = reply(b"HTTP/1.1 404 Not Found\r\nContent-Length: 5\r\n\r\ncheck".to_vec())
            .await
            .unwrap();
        samples.push(start.elapsed().as_micros());
        assert_eq!(r.status, 404);
        assert_eq!(r.preview, "check");
    }
    samples.remove(0);
    samples.sort_unstable();
    println!(
        "30 synthetic 404 responses in microseconds, P95 {} max {}",
        samples[28], samples[29]
    );
}
