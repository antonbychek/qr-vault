use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::extract::{ConnectInfo, Query, State};
use axum::http::{header, HeaderMap, HeaderName, HeaderValue, StatusCode, Uri};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_server::tls_rustls::RustlsConfig;
use axum_server::Handle;
use base64::engine::general_purpose::STANDARD;
use base64::Engine as _;
use rcgen::{
    BasicConstraints, CertificateParams, DnType, ExtendedKeyUsagePurpose, IsCa, KeyPair,
    KeyUsagePurpose, SanType,
};
use rust_embed::RustEmbed;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::Manager;
use time::{Duration as TimeDuration, OffsetDateTime};
use tokio::sync::watch;

const HTTPS_PORT: u16 = 47813;
const HTTP_PORT: u16 = 47814;

#[derive(RustEmbed)]
#[folder = "../dist"]
struct Assets;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostInfo {
    pub ips: Vec<String>,
    pub primary_ip: String,
    pub https_port: u16,
    pub http_port: u16,
    pub https_origin: String,
    pub ca_fingerprint: String,
    pub ca_fingerprint_short: String,
}

pub struct HostState {
    pub info: HostInfo,
    pub token: String,
    pub ca_pem: String,
    pub ca_der: Vec<u8>,
    pub csp: String,
    pub shutdown: watch::Sender<bool>,
    pub data_dir: PathBuf,
}

fn ip_priority(ip: &str) -> u8 {
    if ip.starts_with("192.168.") {
        0
    } else if ip.starts_with("10.") {
        1
    } else if ip.starts_with("172.") {
        2
    } else {
        3
    }
}

fn append_log(dir: &Path, message: &str) {
    use std::io::Write;
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(dir.join("startup.log"))
    {
        let _ = writeln!(file, "{message}");
    }
}

fn lan_ips() -> Vec<String> {
    let mut ips = Vec::new();
    if let Ok(interfaces) = if_addrs::get_if_addrs() {
        for interface in interfaces {
            if interface.is_loopback() {
                continue;
            }
            if let IpAddr::V4(ip) = interface.ip() {
                ips.push(ip.to_string());
            }
        }
    }
    ips.sort_by(|left, right| {
        ip_priority(left)
            .cmp(&ip_priority(right))
            .then_with(|| left.cmp(right))
    });
    ips.dedup();
    ips
}

fn fingerprint(der: &[u8]) -> String {
    let digest = Sha256::digest(der);
    digest
        .iter()
        .map(|byte| format!("{byte:02X}"))
        .collect::<Vec<_>>()
        .join(":")
}

fn generate_ca(dir: &Path) -> Result<(String, String), String> {
    let key = KeyPair::generate().map_err(|error| error.to_string())?;
    let mut params =
        CertificateParams::new(Vec::<String>::new()).map_err(|error| error.to_string())?;
    params.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    params
        .distinguished_name
        .push(DnType::CommonName, "qr-vault local CA");
    params
        .distinguished_name
        .push(DnType::OrganizationName, "qr-vault");
    params.key_usages = vec![
        KeyUsagePurpose::KeyCertSign,
        KeyUsagePurpose::CrlSign,
        KeyUsagePurpose::DigitalSignature,
    ];
    params.not_before = OffsetDateTime::now_utc() - TimeDuration::days(1);
    params.not_after = OffsetDateTime::now_utc() + TimeDuration::days(3650);

    let cert = params.self_signed(&key).map_err(|error| error.to_string())?;
    let cert_pem = cert.pem();
    let key_pem = key.serialize_pem();
    std::fs::write(dir.join("ca-cert.pem"), &cert_pem).map_err(|error| error.to_string())?;
    std::fs::write(dir.join("ca-key.pem"), &key_pem).map_err(|error| error.to_string())?;
    Ok((cert_pem, key_pem))
}

fn generate_leaf(
    dir: &Path,
    ca_pem: &str,
    ca_key_pem: &str,
    ips: &[String],
) -> Result<(String, String), String> {
    let ca_key = KeyPair::from_pem(ca_key_pem).map_err(|error| error.to_string())?;
    let ca_params =
        CertificateParams::from_ca_cert_pem(ca_pem).map_err(|error| error.to_string())?;
    let ca_cert = ca_params
        .self_signed(&ca_key)
        .map_err(|error| error.to_string())?;

    let mut params =
        CertificateParams::new(vec!["localhost".to_string()]).map_err(|error| error.to_string())?;
    params
        .distinguished_name
        .push(DnType::CommonName, "qr-vault local");
    params
        .distinguished_name
        .push(DnType::OrganizationName, "qr-vault");
    params.is_ca = IsCa::ExplicitNoCa;
    params.key_usages = vec![
        KeyUsagePurpose::DigitalSignature,
        KeyUsagePurpose::KeyEncipherment,
    ];
    params.extended_key_usages = vec![ExtendedKeyUsagePurpose::ServerAuth];
    params.not_before = OffsetDateTime::now_utc() - TimeDuration::days(1);
    params.not_after = OffsetDateTime::now_utc() + TimeDuration::days(90);
    params
        .subject_alt_names
        .push(SanType::IpAddress(IpAddr::V4(Ipv4Addr::LOCALHOST)));
    for ip in ips {
        if let Ok(address) = ip.parse::<IpAddr>() {
            params.subject_alt_names.push(SanType::IpAddress(address));
        }
    }

    let leaf_key = KeyPair::generate().map_err(|error| error.to_string())?;
    let leaf = params
        .signed_by(&leaf_key, &ca_cert, &ca_key)
        .map_err(|error| error.to_string())?;
    let leaf_pem = leaf.pem();
    let leaf_key_pem = leaf_key.serialize_pem();
    std::fs::write(dir.join("leaf-cert.pem"), &leaf_pem).map_err(|error| error.to_string())?;
    std::fs::write(dir.join("leaf-key.pem"), &leaf_key_pem)
        .map_err(|error| error.to_string())?;
    Ok((leaf_pem, leaf_key_pem))
}

fn ensure_tls(
    dir: &Path,
    ips: &[String],
) -> Result<(String, Vec<u8>, String, String, String), String> {
    let ca_cert_path = dir.join("ca-cert.pem");
    let ca_key_path = dir.join("ca-key.pem");

    let (ca_pem, ca_key_pem) = if ca_cert_path.exists() && ca_key_path.exists() {
        (
            std::fs::read_to_string(&ca_cert_path).map_err(|error| error.to_string())?,
            std::fs::read_to_string(&ca_key_path).map_err(|error| error.to_string())?,
        )
    } else {
        generate_ca(dir)?
    };

    let ca_der = pem::parse(&ca_pem)
        .map_err(|error| error.to_string())?
        .contents()
        .to_vec();
    let ca_fingerprint = fingerprint(&ca_der);
    let (leaf_pem, leaf_key_pem) = generate_leaf(dir, &ca_pem, &ca_key_pem, ips)?;

    Ok((ca_pem, ca_der, ca_fingerprint, leaf_pem, leaf_key_pem))
}

fn inline_script_hashes(html: &str) -> Vec<String> {
    let mut hashes = Vec::new();
    let mut rest = html;
    while let Some(start) = rest.find("<script") {
        let after = &rest[start..];
        let Some(tag_end) = after.find('>') else {
            break;
        };
        let tag = &after[..tag_end];
        if tag.contains("src=") {
            rest = &after[tag_end + 1..];
            continue;
        }
        let body_start = tag_end + 1;
        let Some(body_end_rel) = after[body_start..].find("</script>") else {
            break;
        };
        let body_end = body_start + body_end_rel;
        let body = &after[body_start..body_end];
        if !body.trim().is_empty() {
            let digest = Sha256::digest(body.as_bytes());
            hashes.push(format!("'sha256-{}'", STANDARD.encode(digest)));
        }
        rest = &after[body_end + "</script>".len()..];
    }
    hashes
}

fn build_csp() -> String {
    let mut hashes = Vec::new();
    if let Some(index) = Assets::get("index.html") {
        hashes = inline_script_hashes(&String::from_utf8_lossy(&index.data));
    }
    let script = if hashes.is_empty() {
        "'self' 'wasm-unsafe-eval'".to_string()
    } else {
        format!("'self' 'wasm-unsafe-eval' {}", hashes.join(" "))
    };
    format!(
        "default-src 'self'; script-src {script}; style-src 'self' 'unsafe-inline'; \
         img-src 'self' data:; font-src 'self'; connect-src 'self'; \
         worker-src 'self' blob:; object-src 'none'; base-uri 'none'; \
         frame-ancestors 'none'; form-action 'self'"
    )
}

fn asset_response(path: &str, data: Vec<u8>, csp: &str) -> Response {
    let mime = mime_guess::from_path(path).first_or_octet_stream();
    let mut response = Response::new(Body::from(data));
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_str(mime.as_ref())
            .unwrap_or_else(|_| HeaderValue::from_static("application/octet-stream")),
    );
    response.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    response.headers_mut().insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    if path.ends_with(".html") {
        if let Ok(value) = HeaderValue::from_str(csp) {
            response.headers_mut().insert(
                HeaderName::from_static("content-security-policy"),
                value,
            );
        }
        response
            .headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    if path == "sw.js" {
        response
            .headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    }
    response
}

async fn static_handler(State(state): State<Arc<HostState>>, uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    let path = if path.is_empty() { "index.html" } else { path };

    if let Some(content) = Assets::get(path) {
        return asset_response(path, content.data.into_owned(), &state.csp);
    }
    if !path.contains('.') {
        if let Some(index) = Assets::get("index.html") {
            return asset_response("index.html", index.data.into_owned(), &state.csp);
        }
    }
    (StatusCode::NOT_FOUND, "not found").into_response()
}

async fn info(State(state): State<Arc<HostState>>) -> Response {
    let mut response = Json(state.info.clone()).into_response();
    response.headers_mut().insert(
        HeaderName::from_static("access-control-allow-origin"),
        HeaderValue::from_static("*"),
    );
    response
}

async fn ca_crt(State(state): State<Arc<HostState>>) -> Response {
    let mut response = Response::new(Body::from(state.ca_der.clone()));
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/x-x509-ca-cert"),
    );
    response.headers_mut().insert(
        header::CONTENT_DISPOSITION,
        HeaderValue::from_static("attachment; filename=\"qr-vault-ca.crt\""),
    );
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

async fn ca_pem(State(state): State<Arc<HostState>>) -> Response {
    let mut response = Response::new(Body::from(state.ca_pem.clone()));
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/x-pem-file"),
    );
    response.headers_mut().insert(
        header::CONTENT_DISPOSITION,
        HeaderValue::from_static("attachment; filename=\"qr-vault-ca.pem\""),
    );
    response
}

async fn shutdown(
    State(state): State<Arc<HostState>>,
    ConnectInfo(address): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> StatusCode {
    let token = headers
        .get("x-shutdown-token")
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();
    if !address.ip().is_loopback() || token != state.token {
        return StatusCode::FORBIDDEN;
    }
    let _ = state.shutdown.send(true);
    StatusCode::ACCEPTED
}

async fn install_page(
    State(state): State<Arc<HostState>>,
    Query(query): Query<HashMap<String, String>>,
) -> Html<String> {
    let info = &state.info;
    let ru = query.get("lang").map(|value| value == "ru").unwrap_or(false);
    let style = r#"
:root{color-scheme:dark}body{margin:0;background:#0f1115;color:#e7e9ee;font:16px system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;line-height:1.55}
main{max-width:560px;margin:0 auto;padding:24px}h1{font-size:25px;margin:0 0 6px}.muted{color:#9aa3b2}
.card{background:#171a21;border:1px solid #262b36;border-radius:14px;padding:18px;margin:14px 0}
a.button{display:inline-block;background:#5b8cff;color:#fff;text-decoration:none;border-radius:10px;padding:10px 14px;font-weight:600}
.fp{background:#0b0d12;border:1px solid #262b36;border-radius:10px;padding:10px;margin-top:8px;font-family:ui-monospace,Consolas,monospace;font-size:12px;word-break:break-all}
.warn{background:#2a2213;border:1px solid #5c4a1f;border-radius:10px;padding:12px;color:#f0d9a8}
ol{padding-left:20px}li{margin:7px 0}
"#;

    let page = if ru {
        format!(
            r#"<!doctype html>
<html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Установка qr-vault</title>
<style>{style}</style></head><body><main>
<h1>qr-vault на телефон</h1>
<p class="muted">Локальная установка. Интернет не нужен.</p>
<div class="card"><b>Отпечаток CA</b><div class="fp">{fingerprint}</div>
<p class="muted">Сверьте с отпечатком на компьютере.</p></div>
<div class="warn">Эта страница открыта по HTTP — Chrome покажет «Не защищено», это нормально.
Устанавливайте сертификат именно как <b>«Сертификат CA»</b>, не как Wi-Fi.</div>
<div class="card"><b>1. Сертификат</b>
<p><a class="button" href="http://{ip}:{http_port}/ca.crt">Скачать CA (.crt)</a>
<a class="button" href="http://{ip}:{http_port}/ca.pem">.pem</a></p>
<ol>
<li>Настройки → Конфиденциальность и безопасность → Шифрование и учётные данные.</li>
<li>Установить сертификат → <b>Сертификат CA</b>.</li>
<li>Введите PIN и выберите файл qr-vault-ca.crt.</li>
<li>Проверьте: Доверенные сертификаты → Пользователь → qr-vault local CA.</li>
</ol></div>
<div class="card"><b>2. Приложение</b>
<p><a class="button" href="{https_origin}/">Открыть qr-vault (HTTPS)</a></p>
<p class="muted">Chrome → «Добавить на главный экран». Полностью закройте Chrome и откройте ссылку снова, если HTTPS ещё «Не защищено».</p></div>
<div class="card"><b>3. Данные</b>
<p class="muted">Если на телефоне уже есть пароли, сначала экспортируйте vault.qrv. Перенос с компьютера:
«Синхронизация» → «Хранилище на новое устройство» → отсканируйте QR на телефоне.</p></div>
<div class="card"><b>Диагностика</b>
<p><a href="http://{ip}:{http_port}/diag?lang=ru">Открыть проверку сети</a></p></div>
</main></body></html>"#,
            style = style,
            fingerprint = info.ca_fingerprint,
            ip = info.primary_ip,
            http_port = info.http_port,
            https_origin = info.https_origin,
        )
    } else {
        format!(
            r#"<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Install qr-vault</title>
<style>{style}</style></head><body><main>
<h1>qr-vault on your phone</h1>
<p class="muted">Local install. No internet needed.</p>
<div class="card"><b>CA fingerprint</b><div class="fp">{fingerprint}</div>
<p class="muted">Compare it with the fingerprint on the computer.</p></div>
<div class="warn">This page is opened over HTTP — Chrome will show “Not secure”, which is normal.
Install the certificate specifically as a <b>CA certificate</b>, not as Wi-Fi.</div>
<div class="card"><b>1. Certificate</b>
<p><a class="button" href="http://{ip}:{http_port}/ca.crt">Download CA (.crt)</a>
<a class="button" href="http://{ip}:{http_port}/ca.pem">.pem</a></p>
<ol>
<li>Settings → Privacy and security → Encryption &amp; credentials.</li>
<li>Install a certificate → <b>CA certificate</b>.</li>
<li>Enter your PIN and select qr-vault-ca.crt.</li>
<li>Verify: Trusted certificates → User → qr-vault local CA.</li>
</ol></div>
<div class="card"><b>2. App</b>
<p><a class="button" href="{https_origin}/">Open qr-vault (HTTPS)</a></p>
<p class="muted">Chrome → “Add to Home screen”. Fully close Chrome and open the link again if HTTPS still says “Not secure”.</p></div>
<div class="card"><b>3. Data</b>
<p class="muted">If the phone already has passwords, export vault.qrv first. To transfer from the computer:
“Sync” → “Vault to a new device” → scan the QR on the phone.</p></div>
<div class="card"><b>Diagnostics</b>
<p><a href="http://{ip}:{http_port}/diag?lang=en">Open network check</a></p></div>
</main></body></html>"#,
            style = style,
            fingerprint = info.ca_fingerprint,
            ip = info.primary_ip,
            http_port = info.http_port,
            https_origin = info.https_origin,
        )
    };
    Html(page)
}

async fn diag_page(
    State(state): State<Arc<HostState>>,
    Query(query): Query<HashMap<String, String>>,
) -> Html<String> {
    let info = &state.info;
    let ru = query.get("lang").map(|value| value == "ru").unwrap_or(false);
    let style = r#"
body{background:#0f1115;color:#e7e9ee;font:16px system-ui;padding:24px}
pre{background:#0b0d12;padding:12px;border-radius:10px;white-space:pre-wrap}.muted{color:#9aa3b2}
.fp{font-family:ui-monospace,Consolas,monospace;font-size:12px;word-break:break-all}
"#;
    let script = r#"const out=document.getElementById('out');const lines=[];
function log(...a){lines.push(a.join(' '));out.textContent=lines.join('\n')}
log('origin:',location.origin,'online:',navigator.onLine);
fetch('/api/info',{cache:'no-store'}).then(r=>log('HTTP API:',r.status)).catch(e=>log('HTTP API FAIL:',e.name));
fetch('{HTTPS_ORIGIN}/api/info',{mode:'no-cors',cache:'no-store'}).then(r=>log('HTTPS: OK',r.type)).catch(e=>log('HTTPS FAIL:',e.name,e.message));
"#
    .replace("{HTTPS_ORIGIN}", &info.https_origin);
    let page = if ru {
        format!(
            r#"<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>qr-vault диагностика</title>
<style>{style}</style>
</head><body><h1>qr-vault диагностика</h1>
<p class="muted">IP: {ip} · HTTP {http_port} · HTTPS {https_port}</p>
<div class="fp">{fingerprint}</div>
<pre id="out">Проверяем…</pre>
<p><a href="{https_origin}/">Открыть HTTPS-приложение</a></p>
<script>{script}</script></body></html>"#,
            style = style,
            script = script,
            ip = info.primary_ip,
            http_port = info.http_port,
            https_port = info.https_port,
            fingerprint = info.ca_fingerprint,
            https_origin = info.https_origin,
        )
    } else {
        format!(
            r#"<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>qr-vault diagnostics</title>
<style>{style}</style>
</head><body><h1>qr-vault diagnostics</h1>
<p class="muted">IP: {ip} · HTTP {http_port} · HTTPS {https_port}</p>
<div class="fp">{fingerprint}</div>
<pre id="out">Checking…</pre>
<p><a href="{https_origin}/">Open the HTTPS app</a></p>
<script>{script}</script></body></html>"#,
            style = style,
            script = script,
            ip = info.primary_ip,
            http_port = info.http_port,
            https_port = info.https_port,
            fingerprint = info.ca_fingerprint,
            https_origin = info.https_origin,
        )
    };
    Html(page)
}

fn http_router(state: Arc<HostState>) -> Router {
    Router::new()
        .route("/install", get(install_page))
        .route("/ca.crt", get(ca_crt))
        .route("/ca.pem", get(ca_pem))
        .route("/diag", get(diag_page))
        .route("/api/info", get(info))
        .route("/api/shutdown", post(shutdown))
        .fallback(static_handler)
        .with_state(state)
}

fn https_router(state: Arc<HostState>) -> Router {
    Router::new()
        .route("/diag", get(diag_page))
        .route("/api/info", get(info))
        .route("/api/shutdown", post(shutdown))
        .fallback(static_handler)
        .with_state(state)
}

async fn run_servers(state: Arc<HostState>, leaf_pem: String, leaf_key_pem: String) {
    append_log(&state.data_dir, "run_servers: start");
    let tls = match RustlsConfig::from_pem(leaf_pem.into_bytes(), leaf_key_pem.into_bytes()).await {
        Ok(config) => config,
        Err(error) => {
            append_log(&state.data_dir, &format!("run_servers: TLS config failed: {error}"));
            log::error!("TLS config failed: {error}");
            return;
        }
    };
    append_log(&state.data_dir, "run_servers: TLS config ok");

    let http_handle = Handle::new();
    let https_handle = Handle::new();
    let http_addr = SocketAddr::from(([0, 0, 0, 0], HTTP_PORT));
    let https_addr = SocketAddr::from(([0, 0, 0, 0], HTTPS_PORT));

    let mut http = Box::pin(
        axum_server::bind(http_addr)
            .handle(http_handle.clone())
            .serve(http_router(state.clone()).into_make_service_with_connect_info::<SocketAddr>()),
    );
    let mut https = Box::pin(
        axum_server::bind_rustls(https_addr, tls)
            .handle(https_handle.clone())
            .serve(https_router(state.clone()).into_make_service_with_connect_info::<SocketAddr>()),
    );

    log::info!("HTTP {} and HTTPS {} started", HTTP_PORT, HTTPS_PORT);
    append_log(
        &state.data_dir,
        &format!("run_servers: serving HTTP {HTTP_PORT} and HTTPS {HTTPS_PORT}"),
    );

    let mut shutdown_rx = state.shutdown.subscribe();
    tokio::select! {
        _ = async {
            let _ = shutdown_rx.changed().await;
        } => {
            append_log(&state.data_dir, "run_servers: shutdown requested");
            log::info!("shutdown requested");
            http_handle.graceful_shutdown(Some(Duration::from_secs(2)));
            https_handle.graceful_shutdown(Some(Duration::from_secs(2)));
            let _ = tokio::time::timeout(Duration::from_secs(3), async {
                let _ = (&mut http).await;
                let _ = (&mut https).await;
            }).await;
        }
        result = &mut http => {
            if let Err(error) = result {
                append_log(&state.data_dir, &format!("run_servers: HTTP error: {error}"));
                log::error!("HTTP server error: {error}");
            }
        }
        result = &mut https => {
            if let Err(error) = result {
                append_log(&state.data_dir, &format!("run_servers: HTTPS error: {error}"));
                log::error!("HTTPS server error: {error}");
            }
        }
    }

    let _ = std::fs::remove_file(state.data_dir.join("shutdown.token"));
    append_log(&state.data_dir, "run_servers: finished");
}

pub fn start_host(app: &tauri::AppHandle) -> Result<Arc<HostState>, String> {
    // axum-server with rustls needs an explicitly installed crypto provider.
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();

    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("host");
    std::fs::create_dir_all(&data_dir).map_err(|error| error.to_string())?;
    append_log(&data_dir, "start_host: begin");

    let ips = lan_ips();
    let primary_ip = ips
        .first()
        .cloned()
        .unwrap_or_else(|| "127.0.0.1".to_string());

    // Fail early with a clear error if something already occupies the ports.
    for port in [HTTP_PORT, HTTPS_PORT] {
        let probe = match std::net::TcpListener::bind(("0.0.0.0", port)) {
            Ok(probe) => probe,
            Err(error) => {
                append_log(&data_dir, &format!("start_host: port {port} busy: {error}"));
                return Err(format!("port {port} is busy: {error}"));
            }
        };
        drop(probe);
    }
    append_log(&data_dir, "start_host: ports free");

    let (ca_pem, ca_der, ca_fingerprint, leaf_pem, leaf_key_pem) = ensure_tls(&data_dir, &ips)?;
    append_log(&data_dir, "start_host: TLS files ready");
    let token = hex::encode(rand::random::<[u8; 24]>());
    std::fs::write(data_dir.join("shutdown.token"), &token)
        .map_err(|error| error.to_string())?;

    let info = HostInfo {
        ips: ips.clone(),
        primary_ip: primary_ip.clone(),
        https_port: HTTPS_PORT,
        http_port: HTTP_PORT,
        https_origin: format!("https://{primary_ip}:{HTTPS_PORT}"),
        ca_fingerprint: ca_fingerprint.clone(),
        ca_fingerprint_short: ca_fingerprint.replace(':', "").chars().take(16).collect(),
    };

    let (shutdown_tx, _) = watch::channel(false);
    let state = Arc::new(HostState {
        info,
        token,
        ca_pem,
        ca_der,
        csp: build_csp(),
        shutdown: shutdown_tx,
        data_dir: data_dir.clone(),
    });

    let server_state = state.clone();
    append_log(&data_dir, "start_host: spawning server task");
    tauri::async_runtime::spawn(async move {
        run_servers(server_state, leaf_pem, leaf_key_pem).await;
    });

    Ok(state)
}

pub fn stop_host(state: &HostState) {
    let _ = state.shutdown.send(true);
}

/// Signals shutdown and waits until the server task has released the ports.
pub async fn stop_host_and_wait(state: &HostState) {
    let _ = state.shutdown.send(true);
    let token = state.data_dir.join("shutdown.token");
    for _ in 0..40 {
        if !token.exists() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

pub fn host_info(state: &HostState) -> HostInfo {
    state.info.clone()
}
