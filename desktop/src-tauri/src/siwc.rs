//! Sign in with ChatGPT — usage de l'abonnement ChatGPT (ChatGPT plan usage).
//!
//! Flux OAuth public (sans secret client) réservé aux applications open-source
//! / locales : enregistrement dynamique d'un client par compte, PKCE S256,
//! callback loopback sur `127.0.0.1`, validation de l'ID token (JWKS OpenAI),
//! stockage local des jetons (jamais exposés à la WebView ni au serveur Luna)
//! puis appels de l'API Responses avec `store: false` et `stream: true`.
//!
//! Référence : <https://developers.openai.com/siwc/token-sharing-open-source>

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex as StdMutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::{oneshot, Mutex as AsyncMutex};
use uuid::Uuid;

const AUTH_ISSUER: &str = "https://auth.openai.com";
const AUTHORIZE_ENDPOINT: &str = "https://auth.openai.com/api/accounts/authorize";
const TOKEN_ENDPOINT: &str = "https://auth.openai.com/api/accounts/oauth/token";
const REVOCATION_ENDPOINT: &str = "https://auth.openai.com/api/accounts/oauth/revoke";
const JWKS_URI: &str = "https://auth.openai.com/.well-known/jwks.json";
const API_BASE: &str = "https://api.openai.com/v1";
const RESOURCE: &str = "https://api.openai.com/v1";
const REDIRECT_PATH: &str = "/auth/callback";
const AGENT_NAME: &str = "Luna Desktop";
const DYNAMIC_CLIENT_ID: &str = "dynamic_agent_client";
const PLAN_SCOPE: &str = "chatgpt.tokens.use.direct";
const SCOPE: &str = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const CALLBACK_TIMEOUT: Duration = Duration::from_secs(300);
const ACCESS_REFRESH_MARGIN_SECS: u64 = 90;

static STORE_LOCK: OnceLock<AsyncMutex<()>> = OnceLock::new();
static REFRESH_LOCK: OnceLock<AsyncMutex<()>> = OnceLock::new();
static SIGN_IN_CANCEL: OnceLock<StdMutex<Option<oneshot::Sender<()>>>> = OnceLock::new();
static SIGN_IN_ACTIVE: OnceLock<AtomicBool> = OnceLock::new();

fn store_lock() -> &'static AsyncMutex<()> {
    STORE_LOCK.get_or_init(|| AsyncMutex::new(()))
}

fn refresh_lock() -> &'static AsyncMutex<()> {
    REFRESH_LOCK.get_or_init(|| AsyncMutex::new(()))
}

fn sign_in_cancel_slot() -> &'static StdMutex<Option<oneshot::Sender<()>>> {
    SIGN_IN_CANCEL.get_or_init(|| StdMutex::new(None))
}

fn sign_in_active_flag() -> &'static AtomicBool {
    SIGN_IN_ACTIVE.get_or_init(|| AtomicBool::new(false))
}

/* ------------------------------------------------------------------ */
/* Modèles publics (jamais de jetons)                                  */
/* ------------------------------------------------------------------ */

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ChatGptAccountPublic {
    pub key: String,
    pub email: Option<String>,
    pub label: String,
    pub plan_enabled: bool,
    pub connected: bool,
    pub expires_at: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ChatGptStatus {
    pub accounts: Vec<ChatGptAccountPublic>,
    pub active_key: Option<String>,
    pub sign_in_active: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChatGptModel {
    pub slug: String,
    pub label: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SignInOutcome {
    pub account: ChatGptAccountPublic,
    pub models: Vec<ChatGptModel>,
    pub warning: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CompletionOutcome {
    pub content: String,
    pub served_model: Option<String>,
}

/* ------------------------------------------------------------------ */
/* Stockage local chiffré par les permissions du profil utilisateur    */
/* ------------------------------------------------------------------ */

#[derive(Serialize, Deserialize, Clone, Debug)]
struct StoredAccount {
    key: String,
    label: String,
    email: Option<String>,
    issuer: String,
    subject: String,
    client_id: String,
    ext_agent_host_id: String,
    #[serde(default)]
    id_token: String,
    #[serde(default)]
    access_token: String,
    #[serde(default)]
    refresh_token: String,
    #[serde(default)]
    token_type: String,
    #[serde(default)]
    expires_in: u64,
    #[serde(default)]
    scopes: Vec<String>,
    #[serde(default)]
    saved_at: u64,
}

impl StoredAccount {
    fn plan_enabled(&self) -> bool {
        self.scopes.iter().any(|scope| scope == PLAN_SCOPE)
    }

    fn connected(&self) -> bool {
        !self.access_token.is_empty() || !self.refresh_token.is_empty()
    }

    fn expires_at(&self) -> u64 {
        self.saved_at.saturating_add(self.expires_in)
    }

    fn public(&self) -> ChatGptAccountPublic {
        ChatGptAccountPublic {
            key: self.key.clone(),
            email: self.email.clone(),
            label: self.label.clone(),
            plan_enabled: self.plan_enabled(),
            connected: self.connected(),
            expires_at: self.expires_at(),
        }
    }

    fn clear_tokens(&mut self) {
        self.id_token.clear();
        self.access_token.clear();
        self.refresh_token.clear();
        self.token_type.clear();
        self.expires_in = 0;
        self.saved_at = 0;
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
struct Store {
    #[serde(default)]
    host_id: String,
    #[serde(default)]
    active: Option<String>,
    #[serde(default)]
    accounts: Vec<StoredAccount>,
}

impl Store {
    fn ensure_host_id(&mut self) {
        let valid = self.host_id.starts_with("urn:uuid:")
            || self.host_id.starts_with("urn:ietf:params:oauth:jwk-thumbprint:")
            || self.host_id.starts_with("did:key:");
        if !valid {
            self.host_id = format!("urn:uuid:{}", Uuid::new_v4());
        }
    }
}

pub fn auth_store_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("chatgpt-auth.json")
}

fn load_store(path: &Path) -> Result<Store, String> {
    if !path.exists() {
        let mut store = Store::default();
        store.ensure_host_id();
        return Ok(store);
    }
    let raw = std::fs::read_to_string(path)
        .map_err(|error| format!("Impossible de lire les identifiants ChatGPT : {error}"))?;
    let mut store: Store = serde_json::from_str(&raw)
        .map_err(|error| format!("Identifiants ChatGPT illisibles : {error}"))?;
    store.ensure_host_id();
    Ok(store)
}

fn save_store(path: &Path, store: &Store) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("Impossible de créer le dossier des identifiants : {error}"))?;
    }
    let serialized = serde_json::to_string_pretty(store)
        .map_err(|error| format!("Impossible de sérialiser les identifiants ChatGPT : {error}"))?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, serialized)
        .map_err(|error| format!("Impossible d'écrire les identifiants ChatGPT : {error}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600));
    }
    std::fs::rename(&tmp, path)
        .map_err(|error| format!("Impossible d'enregistrer les identifiants ChatGPT : {error}"))
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0)
}

/* ------------------------------------------------------------------ */
/* PKCE / aide OAuth                                                   */
/* ------------------------------------------------------------------ */

fn b64url(bytes: &[u8]) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

fn random_token() -> String {
    format!(
        "{}{}",
        Uuid::new_v4().simple(),
        Uuid::new_v4().simple()
    )
}

fn pkce_challenge(verifier: &str) -> String {
    let digest = Sha256::digest(verifier.as_bytes());
    b64url(&digest)
}

fn build_authorize_url(
    client_id: &str,
    agent_name_hint: Option<&str>,
    host_id: &str,
    id_token_hint: Option<&str>,
    login_hint: Option<&str>,
    redirect_uri: &str,
    state: &str,
    nonce: &str,
    code_challenge: &str,
    prompt: Option<&str>,
) -> String {
    let mut url = url::Url::parse(AUTHORIZE_ENDPOINT).expect("URL d'autorisation OpenAI valide");
    {
        let mut query = url.query_pairs_mut();
        query.append_pair("client_id", client_id);
        if let Some(hint) = agent_name_hint {
            query.append_pair("agent_name_hint", hint);
        }
        query.append_pair("ext_agent_host_id", host_id);
        if let Some(hint) = id_token_hint.filter(|value| !value.is_empty()) {
            query.append_pair("id_token_hint", hint);
        }
        if let Some(hint) = login_hint.filter(|value| !value.is_empty()) {
            query.append_pair("login_hint", hint);
        }
        query.append_pair("response_type", "code");
        query.append_pair("redirect_uri", redirect_uri);
        query.append_pair("scope", SCOPE);
        query.append_pair("resource", RESOURCE);
        query.append_pair("state", state);
        query.append_pair("nonce", nonce);
        query.append_pair("code_challenge_method", "S256");
        query.append_pair("code_challenge", code_challenge);
        if let Some(value) = prompt {
            query.append_pair("prompt", value);
        }
    }
    url.to_string()
}

fn parse_callback_target(target: &str) -> (String, HashMap<String, String>) {
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    let pairs = url::form_urlencoded::parse(query.as_bytes())
        .into_owned()
        .collect::<HashMap<String, String>>();
    (path.to_string(), pairs)
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(format!("LunaDesktop/{}", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(45))
        .build()
        .map_err(|error| format!("Client HTTP indisponible : {error}"))
}

/* ------------------------------------------------------------------ */
/* Loopback callback                                                   */
/* ------------------------------------------------------------------ */

async fn wait_for_callback(
    listener: TcpListener,
    expected_path: &str,
    timeout: Duration,
    cancel: oneshot::Receiver<()>,
) -> Result<HashMap<String, String>, String> {
    let deadline = tokio::time::Instant::now() + timeout;
    tokio::pin!(cancel);
    loop {
        let accepted = tokio::select! {
            _ = &mut cancel => return Err("Connexion ChatGPT annulée.".into()),
            result = tokio::time::timeout_at(deadline, listener.accept()) => result,
        };
        let (mut stream, _) = match accepted {
            Ok(Ok(pair)) => pair,
            Ok(Err(error)) => return Err(format!("Impossible d'écouter la connexion locale : {error}")),
            Err(_) => return Err("Délai dépassé : la fenêtre de connexion ChatGPT n'a pas répondu.".into()),
        };
        let mut buffer = vec![0u8; 16 * 1024];
        let mut total = 0usize;
        let read = tokio::time::timeout(Duration::from_secs(5), async {
            loop {
                if total >= buffer.len() {
                    break Ok::<usize, std::io::Error>(total);
                }
                let count = stream.read(&mut buffer[total..]).await?;
                if count == 0 {
                    break Ok(total);
                }
                total += count;
                if buffer[..total].windows(4).any(|window| window == b"\r\n\r\n") {
                    break Ok(total);
                }
            }
        })
        .await;
        let head = match read {
            Ok(Ok(count)) if count > 0 => String::from_utf8_lossy(&buffer[..count]).into_owned(),
            _ => {
                let _ = write_http(&mut stream, 400, "Requête invalide.").await;
                continue;
            }
        };
        let request_line = head.lines().next().unwrap_or("");
        let target = request_line.split_whitespace().nth(1).unwrap_or("");
        let (path, params) = parse_callback_target(target);
        if path != expected_path {
            let _ = write_http(&mut stream, 404, "Chemin inconnu.").await;
            continue;
        }
        let body = if params.contains_key("error") {
            "<!doctype html><html lang=\"fr\"><meta charset=\"utf-8\"><title>Luna Desktop</title><body style=\"font-family:system-ui,sans-serif;background:#0c0c15;color:#e4e4e7;display:flex;align-items:center;justify-content:center;height:100vh;margin:0\"><div style=\"max-width:420px;text-align:center\"><h1 style=\"font-size:20px\">Connexion ChatGPT interrompue</h1><p>Tu peux fermer cet onglet et revenir dans Luna Desktop.</p></div></body></html>"
        } else {
            "<!doctype html><html lang=\"fr\"><meta charset=\"utf-8\"><title>Luna Desktop</title><body style=\"font-family:system-ui,sans-serif;background:#0c0c15;color:#e4e4e7;display:flex;align-items:center;justify-content:center;height:100vh;margin:0\"><div style=\"max-width:420px;text-align:center\"><h1 style=\"font-size:20px\">Connexion ChatGPT réussie</h1><p>Tu peux fermer cet onglet et revenir dans Luna Desktop.</p></div></body></html>"
        };
        let _ = write_http(&mut stream, 200, body).await;
        return Ok(params);
    }
}

async fn write_http(
    stream: &mut tokio::net::TcpStream,
    status: u16,
    body: &str,
) -> Result<(), std::io::Error> {
    let reason = if status == 200 { "OK" } else { "Bad Request" };
    let response = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(response.as_bytes()).await?;
    stream.flush().await
}

/* ------------------------------------------------------------------ */
/* Requêtes OAuth et validation de l'ID token                          */
/* ------------------------------------------------------------------ */

#[derive(Deserialize, Debug, Clone)]
struct TokenResponse {
    access_token: String,
    #[serde(default)]
    id_token: Option<String>,
    #[serde(default)]
    refresh_token: Option<String>,
    #[serde(default)]
    token_type: Option<String>,
    #[serde(default)]
    expires_in: Option<u64>,
    #[serde(default)]
    scope: Option<String>,
}

#[derive(Deserialize, Debug, Default)]
struct OAuthErrorBody {
    #[serde(default)]
    error: Option<String>,
    #[serde(default)]
    error_description: Option<String>,
    #[serde(default)]
    detail: Option<String>,
    #[serde(default)]
    message: Option<String>,
}

async fn read_oauth_error(response: reqwest::Response) -> (u16, String, String) {
    let status = response.status().as_u16();
    let body = response.text().await.unwrap_or_default();
    let parsed: OAuthErrorBody = serde_json::from_str(&body).unwrap_or_default();
    let code = parsed.error.unwrap_or_default();
    let message = parsed
        .error_description
        .or(parsed.detail)
        .or(parsed.message)
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| format!("Le serveur d'authentification a répondu {status}."));
    (status, code, message)
}

async fn validate_id_token(
    http: &reqwest::Client,
    id_token: &str,
    client_id: &str,
    expected_nonce: &str,
) -> Result<(String, Option<String>), String> {
    let header = jsonwebtoken::decode_header(id_token)
        .map_err(|_| "ID token ChatGPT invalide.".to_string())?;
    if header.alg != jsonwebtoken::Algorithm::RS256 {
        return Err("Algorithme de signature de l'ID token non pris en charge.".into());
    }
    let kid = header
        .kid
        .ok_or_else(|| "ID token sans identifiant de clé.".to_string())?;
    let jwks: jsonwebtoken::jwk::JwkSet = http
        .get(JWKS_URI)
        .send()
        .await
        .map_err(|error| format!("Impossible de récupérer les clés OpenAI : {error}"))?
        .json()
        .await
        .map_err(|error| format!("Clés OpenAI illisibles : {error}"))?;
    let jwk = jwks
        .find(&kid)
        .ok_or_else(|| "Clé de signature OpenAI introuvable.".to_string())?;
    let decoding_key = jsonwebtoken::DecodingKey::from_jwk(jwk)
        .map_err(|_| "Clé de signature OpenAI invalide.".to_string())?;
    let mut validation = jsonwebtoken::Validation::new(jsonwebtoken::Algorithm::RS256);
    validation.set_issuer(&[AUTH_ISSUER]);
    validation.set_audience(&[client_id]);
    validation.leeway = 60;
    let data = jsonwebtoken::decode::<serde_json::Value>(id_token, &decoding_key, &validation)
        .map_err(|_| "Signature ou validité de l'ID token ChatGPT refusée.".to_string())?;
    let claims = data.claims;
    let nonce = claims
        .get("nonce")
        .and_then(|value| value.as_str())
        .ok_or_else(|| "ID token ChatGPT sans nonce.".to_string())?;
    if nonce != expected_nonce {
        return Err("Nonce de connexion ChatGPT invalide.".into());
    }
    let subject = claims
        .get("sub")
        .and_then(|value| value.as_str())
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| "ID token ChatGPT sans identifiant de compte.".to_string())?
        .to_string();
    let email = claims
        .get("email")
        .and_then(|value| value.as_str())
        .map(|value| value.to_string());
    Ok((subject, email))
}

fn parse_scopes(scope: Option<&str>) -> Vec<String> {
    scope
        .unwrap_or_default()
        .split_whitespace()
        .map(|value| value.to_string())
        .collect()
}

/* ------------------------------------------------------------------ */
/* Connexion / réautorisation                                          */
/* ------------------------------------------------------------------ */

pub fn status(app_data_dir: &Path) -> Result<ChatGptStatus, String> {
    let path = auth_store_path(app_data_dir);
    let store = load_store(&path)?;
    Ok(ChatGptStatus {
        accounts: store.accounts.iter().map(StoredAccount::public).collect(),
        active_key: store.active.clone(),
        sign_in_active: sign_in_active_flag().load(Ordering::SeqCst),
    })
}

pub fn cancel_sign_in() {
    if let Ok(mut slot) = sign_in_cancel_slot().lock() {
        if let Some(sender) = slot.take() {
            let _ = sender.send(());
        }
    }
}

pub fn set_active(app_data_dir: &Path, key: &str) -> Result<ChatGptStatus, String> {
    let path = auth_store_path(app_data_dir);
    let mut store = load_store(&path)?;
    if !store.accounts.iter().any(|account| account.key == key) {
        return Err("Compte ChatGPT introuvable.".into());
    }
    store.active = Some(key.to_string());
    save_store(&path, &store)?;
    status(app_data_dir)
}

pub async fn sign_out(app_data_dir: &Path, key: &str) -> Result<ChatGptStatus, String> {
    let path = auth_store_path(app_data_dir);
    // Le verrou de stockage reste tenu pendant la révocation : un
    // rafraîchissement concurrent ne peut pas réécrire des jetons révoqués.
    let guard = store_lock().lock().await;
    let mut store = load_store(&path)?;
    let account = store
        .accounts
        .iter()
        .find(|account| account.key == key)
        .ok_or_else(|| "Compte ChatGPT introuvable.".to_string())?;
    let client_id = account.client_id.clone();
    let refresh_token = account.refresh_token.clone();
    let mut revocation_confirmed = true;
    if !refresh_token.is_empty() {
        let http = client()?;
        let response = http
            .post(REVOCATION_ENDPOINT)
            .form(&[
                ("token", refresh_token.as_str()),
                ("token_type_hint", "refresh_token"),
                ("client_id", client_id.as_str()),
            ])
            .send()
            .await;
        match response {
            Ok(res) if res.status().is_success() => {}
            _ => revocation_confirmed = false,
        }
    }
    if let Some(account) = store.accounts.iter_mut().find(|account| account.key == key) {
        account.clear_tokens();
    }
    if store.active.as_deref() == Some(key) {
        store.active = None;
    }
    save_store(&path, &store)?;
    drop(guard);
    if !revocation_confirmed {
        return Err(
            "Déconnecté localement, mais la révocation à distance n'a pas été confirmée. Tu peux retirer l'application dans les paramètres ChatGPT."
                .into(),
        );
    }
    status(app_data_dir)
}

pub async fn sign_in(
    app_data_dir: &Path,
    account_key: Option<String>,
) -> Result<SignInOutcome, String> {
    if sign_in_active_flag().swap(true, Ordering::SeqCst) {
        return Err("Une connexion ChatGPT est déjà en cours.".into());
    }
    let result = sign_in_inner(app_data_dir, account_key).await;
    sign_in_active_flag().store(false, Ordering::SeqCst);
    if let Ok(mut slot) = sign_in_cancel_slot().lock() {
        slot.take();
    }
    result
}

async fn sign_in_inner(
    app_data_dir: &Path,
    account_key: Option<String>,
) -> Result<SignInOutcome, String> {
    let path = auth_store_path(app_data_dir);
    let (host_id, existing) = {
        let store = load_store(&path)?;
        let existing = match account_key.as_deref() {
            Some(key) => Some(
                store
                    .accounts
                    .iter()
                    .find(|account| account.key == key)
                    .cloned()
                    .ok_or_else(|| "Compte ChatGPT introuvable.".to_string())?,
            ),
            None => None,
        };
        (store.host_id.clone(), existing)
    };

    let listener = TcpListener::bind(("127.0.0.1", 0))
        .await
        .map_err(|error| format!("Impossible d'ouvrir le port local de connexion : {error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| format!("Port local indisponible : {error}"))?
        .port();
    let redirect_uri = format!("http://127.0.0.1:{port}{REDIRECT_PATH}");

    let state = random_token();
    let nonce = random_token();
    let verifier = random_token();
    let challenge = pkce_challenge(&verifier);

    let (client_id, agent_hint, id_token_hint, login_hint, prompt) = match &existing {
        Some(account) => (
            account.client_id.clone(),
            None,
            if account.id_token.is_empty() {
                None
            } else {
                Some(account.id_token.clone())
            },
            account.email.clone(),
            if account.plan_enabled() {
                None
            } else {
                Some("consent".to_string())
            },
        ),
        None => (
            DYNAMIC_CLIENT_ID.to_string(),
            Some(AGENT_NAME.to_string()),
            None,
            None,
            None,
        ),
    };

    let authorize_url = build_authorize_url(
        &client_id,
        agent_hint.as_deref(),
        &host_id,
        id_token_hint.as_deref(),
        login_hint.as_deref(),
        &redirect_uri,
        &state,
        &nonce,
        &challenge,
        prompt.as_deref(),
    );

    let (cancel_tx, cancel_rx) = oneshot::channel();
    if let Ok(mut slot) = sign_in_cancel_slot().lock() {
        *slot = Some(cancel_tx);
    }

    crate::open_url_in_browser(&authorize_url)?;

    let params = wait_for_callback(listener, REDIRECT_PATH, CALLBACK_TIMEOUT, cancel_rx).await?;

    // 1. Validation du state avant tout échange, y compris pour un refus OAuth.
    let returned_state = params
        .get("state")
        .ok_or_else(|| "Réponse ChatGPT sans paramètre d'état.".to_string())?;
    if returned_state != &state {
        return Err("État de connexion ChatGPT invalide. Relance la connexion.".into());
    }
    if let Some(error) = params.get("error") {
        return Err(match error.as_str() {
            "access_denied" => "Connexion ChatGPT refusée. Tu peux réessayer quand tu veux.".into(),
            other => format!("Connexion ChatGPT refusée ({other})."),
        });
    }
    let code = params
        .get("code")
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| "Réponse ChatGPT sans code d'autorisation.".to_string())?
        .clone();

    // 2. Identifiant client émis (nouvelle inscription) ou conservé (réautorisation).
    let issued_client_id = match &existing {
        Some(account) => {
            if let Some(returned) = params.get("client_id") {
                if returned != &account.client_id {
                    return Err(
                        "L'identifiant client renvoyé par ChatGPT ne correspond pas à ce compte."
                            .into(),
                    );
                }
            }
            account.client_id.clone()
        }
        None => params
            .get("client_id")
            .filter(|value| !value.is_empty() && *value != DYNAMIC_CLIENT_ID)
            .cloned()
            .ok_or_else(|| {
                "Inscription ChatGPT incomplète : identifiant client manquant.".to_string()
            })?,
    };

    let http = client()?;

    // 3. Échange du code contre les jetons.
    let token_response = http
        .post(TOKEN_ENDPOINT)
        .form(&[
            ("grant_type", "authorization_code"),
            ("client_id", issued_client_id.as_str()),
            ("code", code.as_str()),
            ("code_verifier", verifier.as_str()),
            ("redirect_uri", redirect_uri.as_str()),
            ("resource", RESOURCE),
        ])
        .send()
        .await
        .map_err(|error| format!("Impossible de joindre le serveur de jetons OpenAI : {error}"))?;
    if !token_response.status().is_success() {
        let (status, error_code, message) = read_oauth_error(token_response).await;
        if error_code == "invalid_grant" {
            return Err(
                "Le code d'autorisation ChatGPT a expiré ou a déjà été utilisé. Relance la connexion."
                    .into(),
            );
        }
        return Err(format!(
            "Échange du code ChatGPT refusé ({status}{}): {message}",
            if error_code.is_empty() {
                String::new()
            } else {
                format!(" {error_code}")
            }
        ));
    }
    let tokens: TokenResponse = token_response
        .json()
        .await
        .map_err(|error| format!("Réponse de jetons OpenAI illisible : {error}"))?;
    if tokens.access_token.trim().is_empty() {
        return Err("Réponse OpenAI sans jeton d'accès.".into());
    }
    let id_token = tokens
        .id_token
        .clone()
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| "Réponse OpenAI sans ID token.".to_string())?;
    let scopes = parse_scopes(tokens.scope.as_deref());

    // 4. Validation de l'ID token et de l'identité.
    let (subject, email) = validate_id_token(&http, &id_token, &issued_client_id, &nonce).await?;
    if let Some(account) = &existing {
        if account.subject != subject {
            return Err(
                "Ce compte ChatGPT ne correspond pas au compte sélectionné. Utilise « Se connecter avec un autre compte »."
                    .into(),
            );
        }
    }

    // 5. Enregistrement local du compte et des jetons.
    let _guard = store_lock().lock().await;
    let mut store = load_store(&path)?;
    store.ensure_host_id();
    let saved_at = now_unix();
    let label = match &email {
        Some(mail) if !mail.trim().is_empty() => mail.clone(),
        _ => format!("Compte ChatGPT {}", &subject.chars().take(8).collect::<String>()),
    };
    let account_key = match &existing {
        Some(account) => account.key.clone(),
        None => Uuid::new_v4().to_string(),
    };
    let record = StoredAccount {
        key: account_key.clone(),
        label,
        email,
        issuer: AUTH_ISSUER.to_string(),
        subject,
        client_id: issued_client_id,
        ext_agent_host_id: host_id,
        id_token,
        access_token: tokens.access_token.clone(),
        refresh_token: tokens.refresh_token.clone().unwrap_or_default(),
        token_type: tokens.token_type.clone().unwrap_or_else(|| "Bearer".into()),
        expires_in: tokens.expires_in.unwrap_or(3600),
        scopes,
        saved_at,
    };
    if let Some(position) = store
        .accounts
        .iter()
        .position(|account| account.key == account_key)
    {
        store.accounts[position] = record.clone();
    } else {
        store.accounts.push(record.clone());
    }
    store.active = Some(account_key);
    save_store(&path, &store)?;
    drop(_guard);

    let public = record.public();
    let mut warning = None;
    let models = if !record.plan_enabled() {
        warning = Some(
            "Ton compte ChatGPT est connecté, mais l'utilisation de ton abonnement n'a pas été autorisée. Relance la connexion pour l'activer."
                .into(),
        );
        Vec::new()
    } else {
        match list_models_with_token(&http, &record.access_token).await {
            Ok(models) => models,
            Err(error) => {
                warning = Some(format!(
                    "Compte connecté, mais la liste des modèles n'a pas pu être chargée : {error}"
                ));
                Vec::new()
            }
        }
    };
    Ok(SignInOutcome {
        account: public,
        models,
        warning,
    })
}

/* ------------------------------------------------------------------ */
/* Rafraîchissement d'accès                                            */
/* ------------------------------------------------------------------ */

async fn refresh_account(
    path: &Path,
    key: &str,
    force: bool,
) -> Result<StoredAccount, String> {
    let _refresh_guard = refresh_lock().lock().await;
    // Sérialise avec la connexion/déconnexion : les jetons tournés ne peuvent
    // pas ressusciter un compte déconnecté pendant l'appel réseau.
    let _store_guard = store_lock().lock().await;
    let mut store = load_store(path)?;
    let index = store
        .accounts
        .iter()
        .position(|account| account.key == key)
        .ok_or_else(|| "Compte ChatGPT introuvable.".to_string())?;
    {
        let account = &store.accounts[index];
        if !account.plan_enabled() {
            return Err(
                "L'autorisation d'utiliser ton abonnement ChatGPT n'est pas active. Reconnecte ton compte dans Paramètres."
                    .into(),
            );
        }
        let fresh_enough = !force
            && !account.access_token.is_empty()
            && now_unix().saturating_add(ACCESS_REFRESH_MARGIN_SECS) < account.expires_at();
        if fresh_enough {
            return Ok(account.clone());
        }
    }
    let account = store.accounts[index].clone();
    if account.refresh_token.is_empty() {
        let account = &mut store.accounts[index];
        account.clear_tokens();
        save_store(path, &store)?;
        return Err(
            "Session ChatGPT expirée. Reconnecte ton compte ChatGPT dans Paramètres → Fournisseurs IA."
                .into(),
        );
    }
    let http = client()?;
    let response = http
        .post(TOKEN_ENDPOINT)
        .form(&[
            ("grant_type", "refresh_token"),
            ("client_id", account.client_id.as_str()),
            ("refresh_token", account.refresh_token.as_str()),
            ("resource", RESOURCE),
        ])
        .send()
        .await;
    let response = match response {
        Ok(value) => value,
        Err(error) => {
            return Err(format!(
                "Impossible de rafraîchir la session ChatGPT (réseau) : {error}"
            ))
        }
    };
    if !response.status().is_success() {
        let (status, error_code, message) = read_oauth_error(response).await;
        let terminal = matches!(
            error_code.as_str(),
            "invalid_grant"
                | "invalid_refresh_token"
                | "token_expired"
                | "refresh_token_expired"
                | "refresh_token_invalidated"
                | "refresh_token_reused"
        ) || status == 400;
        if terminal {
            let account = &mut store.accounts[index];
            account.clear_tokens();
            save_store(path, &store)?;
            return Err(
                "Session ChatGPT expirée ou révoquée. Reconnecte ton compte ChatGPT dans Paramètres → Fournisseurs IA."
                    .into(),
            );
        }
        return Err(format!(
            "Rafraîchissement de la session ChatGPT refusé ({status}): {message}"
        ));
    }
    let tokens: TokenResponse = response
        .json()
        .await
        .map_err(|error| format!("Réponse de rafraîchissement illisible : {error}"))?;
    if tokens.access_token.trim().is_empty() {
        return Err("Réponse de rafraîchissement sans jeton d'accès.".into());
    }
    {
        let account = &mut store.accounts[index];
        account.access_token = tokens.access_token;
        if let Some(refresh) = tokens.refresh_token.filter(|value| !value.is_empty()) {
            account.refresh_token = refresh;
        }
        if let Some(id_token) = tokens.id_token.filter(|value| !value.is_empty()) {
            account.id_token = id_token;
        }
        if let Some(scope) = tokens.scope.as_deref() {
            account.scopes = parse_scopes(Some(scope));
        }
        account.token_type = tokens.token_type.unwrap_or_else(|| "Bearer".into());
        account.expires_in = tokens.expires_in.unwrap_or(3600);
        account.saved_at = now_unix();
    }
    save_store(path, &store)?;
    Ok(store.accounts[index].clone())
}

async fn ensure_access_token(
    path: &Path,
    key: Option<&str>,
    force: bool,
) -> Result<StoredAccount, String> {
    let store = load_store(path)?;
    let target_key = match key {
        Some(value) => value.to_string(),
        None => store
            .active
            .clone()
            .ok_or_else(|| "Aucun compte ChatGPT actif. Connecte ton compte dans Paramètres.".to_string())?,
    };
    refresh_account(path, &target_key, force).await
}

/* ------------------------------------------------------------------ */
/* Catalogue de modèles                                                */
/* ------------------------------------------------------------------ */

#[derive(Deserialize)]
struct ModelsResponse {
    #[serde(default)]
    models: Vec<ModelEntry>,
}

#[derive(Deserialize)]
struct ModelEntry {
    #[serde(default)]
    slug: String,
    #[serde(default)]
    display_name: Option<String>,
    #[serde(default)]
    visibility: Option<String>,
}

async fn list_models_with_token(
    http: &reqwest::Client,
    access_token: &str,
) -> Result<Vec<ChatGptModel>, String> {
    let response = http
        .get(format!("{API_BASE}/models"))
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|error| format!("Impossible de joindre l'API OpenAI : {error}"))?;
    if !response.status().is_success() {
        let (status, code, message) = read_oauth_error(response).await;
        return Err(format!(
            "Liste des modèles ChatGPT refusée ({status}{}): {message}",
            if code.is_empty() {
                String::new()
            } else {
                format!(" {code}")
            }
        ));
    }
    let data: ModelsResponse = response
        .json()
        .await
        .map_err(|error| format!("Liste des modèles OpenAI illisible : {error}"))?;
    Ok(parse_model_catalog(data))
}

fn parse_model_catalog(data: ModelsResponse) -> Vec<ChatGptModel> {
    data.models
        .into_iter()
        .filter(|entry| entry.visibility.as_deref() == Some("list"))
        .filter(|entry| !entry.slug.trim().is_empty())
        .map(|entry| {
            let label = entry
                .display_name
                .filter(|value| !value.trim().is_empty())
                .unwrap_or_else(|| entry.slug.clone());
            ChatGptModel {
                slug: entry.slug,
                label,
            }
        })
        .collect()
}

pub async fn list_models(
    app_data_dir: &Path,
    account_key: Option<String>,
) -> Result<Vec<ChatGptModel>, String> {
    let path = auth_store_path(app_data_dir);
    let account = ensure_access_token(&path, account_key.as_deref(), false).await?;
    let http = client()?;
    match list_models_with_token(&http, &account.access_token).await {
        Ok(models) => Ok(models),
        Err(error) if error.contains("(401") => {
            let refreshed = refresh_account(&path, &account.key, true).await?;
            list_models_with_token(&http, &refreshed.access_token).await
        }
        Err(error) => Err(error),
    }
}

/* ------------------------------------------------------------------ */
/* Inférence Responses API (stream SSE consommé localement)            */
/* ------------------------------------------------------------------ */

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ChatGptMessage {
    pub role: String,
    pub content: String,
    /// Images jointes (data URL PNG/JPEG/WEBP/GIF) pour les messages utilisateur.
    #[serde(default)]
    pub images: Vec<String>,
}

fn is_image_data_url(value: &str) -> bool {
    let prefix_ok = value.starts_with("data:image/png;base64,")
        || value.starts_with("data:image/jpeg;base64,")
        || value.starts_with("data:image/jpg;base64,")
        || value.starts_with("data:image/webp;base64,")
        || value.starts_with("data:image/gif;base64,");
    prefix_ok && value.len() <= 3_600_000
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct CompletionRequest {
    pub model: String,
    #[serde(default)]
    pub system: String,
    #[serde(default)]
    pub messages: Vec<ChatGptMessage>,
    #[serde(default)]
    pub thinking_mode: Option<String>,
    #[serde(default)]
    pub account_key: Option<String>,
}

fn valid_model_slug(slug: &str) -> bool {
    let mut chars = slug.chars();
    match chars.next() {
        Some(first) if first.is_ascii_alphanumeric() => {}
        _ => return false,
    }
    slug.len() <= 100
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | ':' | '/' | '-'))
}

fn build_responses_body(request: &CompletionRequest) -> serde_json::Value {
    let mut body = serde_json::Map::new();
    body.insert("model".into(), serde_json::Value::String(request.model.clone()));
    if !request.system.trim().is_empty() {
        body.insert(
            "instructions".into(),
            serde_json::Value::String(request.system.clone()),
        );
    }
    let input: Vec<serde_json::Value> = request
        .messages
        .iter()
        .map(|message| {
            let role = if message.role == "assistant" {
                "assistant"
            } else {
                "user"
            };
            if role == "user" {
                let images: Vec<&String> = message
                    .images
                    .iter()
                    .filter(|url| is_image_data_url(url))
                    .collect();
                if !images.is_empty() {
                    let mut parts: Vec<serde_json::Value> = Vec::new();
                    if !message.content.trim().is_empty() {
                        parts.push(serde_json::json!({
                            "type": "input_text",
                            "text": message.content
                        }));
                    }
                    for url in images {
                        parts.push(serde_json::json!({
                            "type": "input_image",
                            "image_url": url
                        }));
                    }
                    return serde_json::json!({ "role": role, "content": parts });
                }
            }
            serde_json::json!({ "role": role, "content": message.content })
        })
        .collect();
    body.insert("input".into(), serde_json::Value::Array(input));
    body.insert("store".into(), serde_json::Value::Bool(false));
    body.insert("stream".into(), serde_json::Value::Bool(true));
    let effort = match request.thinking_mode.as_deref() {
        Some("balanced") => Some("medium"),
        Some("thinking") => Some("high"),
        _ => None,
    };
    if let Some(effort) = effort {
        body.insert(
            "reasoning".into(),
            serde_json::json!({ "effort": effort }),
        );
    }
    serde_json::Value::Object(body)
}

fn friendly_responses_error(status: u16, code: &str, param: Option<&str>, message: &str) -> String {
    match code {
        "subscription_sharing_usage_limit_exceeded" => {
            "Limite d'utilisation de ton abonnement ChatGPT atteinte. Gère ton utilisation dans ChatGPT (https://chatgpt.com/settings/usage)."
                .into()
        }
        "subscription_sharing_usage_unavailable" | "subscription_sharing_user_unavailable" => {
            "Le service de ton abonnement ChatGPT est momentanément indisponible. Réessaie dans quelques instants.".into()
        }
        "subscription_sharing_user_not_eligible" => {
            "Ton compte, ton espace de travail ou ta région n'est pas éligible à l'utilisation de l'abonnement ChatGPT dans cette application.".into()
        }
        "subscription_sharing_unsupported_capability" => format!(
            "Ce modèle ou cette option n'est pas pris en charge par ton abonnement ChatGPT{}.",
            param.map(|value| format!(" ({value})")).unwrap_or_default()
        ),
        "subscription_sharing_invalid_user" => {
            "Session ChatGPT invalide. Reconnecte ton compte ChatGPT dans Paramètres.".into()
        }
        "chatpass_v2_scope_not_authorized" | "chatpass_v2_invalid_authorization_context" => {
            "L'autorisation d'utiliser ton abonnement ChatGPT n'est plus valide. Reconnecte ton compte dans Paramètres.".into()
        }
        _ if status == 401 => {
            "Session ChatGPT refusée. Reconnecte ton compte ChatGPT dans Paramètres.".into()
        }
        _ if status == 403 => {
            "ChatGPT a refusé cette requête pour ton compte ou ta région.".into()
        }
        _ if status == 429 => {
            "Trop de requêtes ChatGPT. Réessaie dans quelques instants.".into()
        }
        _ if status >= 500 => {
            "OpenAI est momentanément indisponible. Réessaie dans quelques instants.".into()
        }
        _ => {
            if message.trim().is_empty() {
                format!("ChatGPT a répondu {status}.")
            } else {
                format!("ChatGPT a répondu {status} : {message}")
            }
        }
    }
}

async fn read_responses_error(response: reqwest::Response) -> (u16, String, Option<String>, String) {
    let status = response.status().as_u16();
    let raw = response.text().await.unwrap_or_default();
    let parsed: serde_json::Value = serde_json::from_str(&raw).unwrap_or(serde_json::Value::Null);
    let code = parsed
        .pointer("/error/code")
        .and_then(|value| value.as_str())
        .unwrap_or_default()
        .to_string();
    let param = parsed
        .pointer("/error/param")
        .and_then(|value| value.as_str())
        .map(|value| value.to_string());
    let message = parsed
        .pointer("/error/message")
        .and_then(|value| value.as_str())
        .or_else(|| parsed.get("detail").and_then(|value| value.as_str()))
        .or_else(|| parsed.get("message").and_then(|value| value.as_str()))
        .unwrap_or_default()
        .to_string();
    (status, code, param, message)
}

fn parse_stream_text(body: &str) -> Result<(String, Option<String>), (String, Option<String>, Option<String>)> {
    let mut content = String::new();
    let mut served_model: Option<String> = None;
    let mut completed = false;
    for line in body.lines() {
        let line = line.trim_end_matches('\r');
        let Some(payload) = line.strip_prefix("data:") else {
            continue;
        };
        let payload = payload.trim();
        if payload.is_empty() || payload == "[DONE]" {
            continue;
        }
        let Ok(event) = serde_json::from_str::<serde_json::Value>(payload) else {
            continue;
        };
        let event_type = event
            .get("type")
            .and_then(|value| value.as_str())
            .unwrap_or_default();
        match event_type {
            "response.output_text.delta" => {
                if let Some(delta) = event.get("delta").and_then(|value| value.as_str()) {
                    content.push_str(delta);
                }
            }
            "response.completed" => {
                completed = true;
                if let Some(model) = event
                    .pointer("/response/model")
                    .and_then(|value| value.as_str())
                {
                    served_model = Some(model.to_string());
                }
            }
            "response.failed" | "response.incomplete" => {
                let code = event
                    .pointer("/response/error/code")
                    .and_then(|value| value.as_str())
                    .or_else(|| event.get("code").and_then(|value| value.as_str()))
                    .unwrap_or("response_failed")
                    .to_string();
                let param = event
                    .pointer("/response/error/param")
                    .and_then(|value| value.as_str())
                    .map(|value| value.to_string());
                let message = event
                    .pointer("/response/error/message")
                    .and_then(|value| value.as_str())
                    .or_else(|| event.get("message").and_then(|value| value.as_str()))
                    .unwrap_or_default()
                    .to_string();
                return Err((code, param, Some(message)));
            }
            "error" => {
                let code = event
                    .pointer("/error/code")
                    .and_then(|value| value.as_str())
                    .or_else(|| event.get("code").and_then(|value| value.as_str()))
                    .unwrap_or("stream_error")
                    .to_string();
                let param = event
                    .pointer("/error/param")
                    .and_then(|value| value.as_str())
                    .map(|value| value.to_string());
                let message = event
                    .pointer("/error/message")
                    .and_then(|value| value.as_str())
                    .or_else(|| event.get("message").and_then(|value| value.as_str()))
                    .unwrap_or_default()
                    .to_string();
                return Err((code, param, Some(message)));
            }
            _ => {}
        }
    }
    if !completed {
        return Err((
            "incomplete_stream".into(),
            None,
            Some("Le flux ChatGPT s'est interrompu avant la fin de la réponse.".into()),
        ));
    }
    Ok((content, served_model))
}

pub async fn complete(
    app_data_dir: &Path,
    request: CompletionRequest,
) -> Result<CompletionOutcome, String> {
    if !valid_model_slug(&request.model) {
        return Err("Identifiant de modèle ChatGPT invalide.".into());
    }
    let path = auth_store_path(app_data_dir);
    let http = client()?;
    for attempt in 0..2 {
        let account = ensure_access_token(&path, request.account_key.as_deref(), attempt > 0).await?;
        let response = http
            .post(format!("{API_BASE}/responses"))
            .bearer_auth(&account.access_token)
            .timeout(Duration::from_secs(240))
            .json(&build_responses_body(&request))
            .send()
            .await
            .map_err(|error| format!("Impossible de joindre l'API OpenAI : {error}"))?;
        if response.status().as_u16() == 401 && attempt == 0 {
            continue;
        }
        if !response.status().is_success() {
            let (status, code, param, message) = read_responses_error(response).await;
            return Err(friendly_responses_error(
                status,
                &code,
                param.as_deref(),
                &message,
            ));
        }
        let body = response
            .text()
            .await
            .map_err(|error| format!("Lecture du flux ChatGPT impossible : {error}"))?;
        return match parse_stream_text(&body) {
            Ok((content, served_model)) => {
                if content.trim().is_empty() {
                    Err("ChatGPT a renvoyé une réponse vide.".into())
                } else {
                    Ok(CompletionOutcome {
                        content,
                        served_model,
                    })
                }
            }
            Err((code, param, message)) => Err(friendly_responses_error(
                502,
                &code,
                param.as_deref(),
                &message.unwrap_or_default(),
            )),
        };
    }
    Err("ChatGPT n'a pas pu répondre.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_matches_rfc7636_vector() {
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        assert_eq!(
            pkce_challenge(verifier),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
    }

    #[test]
    fn authorize_url_contains_required_parameters() {
        let url = build_authorize_url(
            "dynamic_agent_client",
            Some("Luna Desktop"),
            "urn:uuid:11111111-1111-4111-8111-111111111111",
            None,
            None,
            "http://127.0.0.1:1455/auth/callback",
            "state-1",
            "nonce-1",
            "challenge-1",
            None,
        );
        let parsed = url::Url::parse(&url).unwrap();
        let pairs: HashMap<String, String> = parsed.query_pairs().into_owned().collect();
        assert_eq!(pairs.get("client_id").unwrap(), "dynamic_agent_client");
        assert_eq!(pairs.get("agent_name_hint").unwrap(), "Luna Desktop");
        assert_eq!(pairs.get("response_type").unwrap(), "code");
        assert_eq!(pairs.get("redirect_uri").unwrap(), "http://127.0.0.1:1455/auth/callback");
        assert_eq!(pairs.get("resource").unwrap(), RESOURCE);
        assert_eq!(pairs.get("code_challenge_method").unwrap(), "S256");
        assert!(pairs.get("scope").unwrap().contains(PLAN_SCOPE));
        assert!(!pairs.contains_key("id_token_hint"));
        assert!(!pairs.contains_key("prompt"));
    }

    #[test]
    fn callback_target_parses_query() {
        let (path, params) =
            parse_callback_target("/auth/callback?code=abc&state=xyz&client_id=oaiapp_1");
        assert_eq!(path, "/auth/callback");
        assert_eq!(params.get("code").unwrap(), "abc");
        assert_eq!(params.get("state").unwrap(), "xyz");
        assert_eq!(params.get("client_id").unwrap(), "oaiapp_1");
    }

    #[test]
    fn model_catalog_filters_visibility() {
        let data: ModelsResponse = serde_json::from_str(
            r#"{"models":[
                {"slug":"gpt-6-astra","display_name":"GPT-6 Astra","visibility":"list"},
                {"slug":"internal-model","display_name":"Internal","visibility":"hidden"},
                {"slug":"gpt-6-sol","visibility":"list"}
            ]}"#,
        )
        .unwrap();
        let models = parse_model_catalog(data);
        assert_eq!(models.len(), 2);
        assert_eq!(models[0], ChatGptModel { slug: "gpt-6-astra".into(), label: "GPT-6 Astra".into() });
        assert_eq!(models[1], ChatGptModel { slug: "gpt-6-sol".into(), label: "gpt-6-sol".into() });
    }

    #[test]
    fn stream_parser_collects_deltas_until_completed() {
        let body = "data: {\"type\":\"response.output_text.delta\",\"delta\":\"Bonjour\"}\n\n\
                    data: {\"type\":\"response.output_text.delta\",\"delta\":\" !\"}\n\n\
                    data: {\"type\":\"response.completed\",\"response\":{\"model\":\"gpt-6-astra\"}}\n\n";
        let (content, model) = parse_stream_text(body).unwrap();
        assert_eq!(content, "Bonjour !");
        assert_eq!(model.as_deref(), Some("gpt-6-astra"));
    }

    #[test]
    fn stream_parser_rejects_missing_completion_and_failed_events() {
        let partial = "data: {\"type\":\"response.output_text.delta\",\"delta\":\"Salut\"}\n\n";
        let error = parse_stream_text(partial).unwrap_err();
        assert_eq!(error.0, "incomplete_stream");
        let failed = "data: {\"type\":\"response.failed\",\"response\":{\"error\":{\"code\":\"subscription_sharing_usage_limit_exceeded\",\"message\":\"limit\"}}}\n\n";
        let error = parse_stream_text(failed).unwrap_err();
        assert_eq!(error.0, "subscription_sharing_usage_limit_exceeded");
    }

    #[test]
    fn responses_body_respects_preview_limitations() {
        let body = build_responses_body(&CompletionRequest {
            model: "gpt-6-astra".into(),
            system: "Tu es Luna.".into(),
            messages: vec![
                ChatGptMessage { role: "user".into(), content: "Salut".into(), images: vec![] },
                ChatGptMessage { role: "assistant".into(), content: "Hello".into(), images: vec![] },
            ],
            thinking_mode: Some("thinking".into()),
            account_key: None,
        });
        assert_eq!(body["model"], "gpt-6-astra");
        assert_eq!(body["instructions"], "Tu es Luna.");
        assert_eq!(body["store"], false);
        assert_eq!(body["stream"], true);
        assert_eq!(body["input"][0]["role"], "user");
        assert_eq!(body["input"][1]["role"], "assistant");
        assert_eq!(body["reasoning"]["effort"], "high");
        assert!(body.get("temperature").is_none());
        assert!(body.get("max_output_tokens").is_none());
        assert!(body.get("previous_response_id").is_none());
    }

    #[test]
    fn responses_body_sends_user_images_as_input_image_parts() {
        let image = format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode([137u8, 80, 78, 71])
        );
        let body = build_responses_body(&CompletionRequest {
            model: "gpt-6-astra".into(),
            system: String::new(),
            messages: vec![
                ChatGptMessage {
                    role: "user".into(),
                    content: "Regarde cette capture".into(),
                    images: vec![image.clone(), "data:text/html;base64,AAAA".into()],
                },
                ChatGptMessage {
                    role: "assistant".into(),
                    content: "Je regarde.".into(),
                    images: vec![image.clone()],
                },
            ],
            thinking_mode: None,
            account_key: None,
        });
        let parts = body["input"][0]["content"].as_array().unwrap();
        assert_eq!(parts.len(), 2);
        assert_eq!(parts[0]["type"], "input_text");
        assert_eq!(parts[1]["type"], "input_image");
        assert_eq!(parts[1]["image_url"], image);
        // Les images d'un message assistant ne sont jamais transmises.
        assert_eq!(body["input"][1]["content"], "Je regarde.");
    }

    #[test]
    fn friendly_error_maps_subscription_usage_limit() {
        let message = friendly_responses_error(
            429,
            "subscription_sharing_usage_limit_exceeded",
            None,
            "limit",
        );
        assert!(message.contains("https://chatgpt.com/settings/usage"));
        let not_eligible = friendly_responses_error(
            403,
            "subscription_sharing_user_not_eligible",
            None,
            "",
        );
        assert!(not_eligible.contains("éligible"));
    }

    #[test]
    fn store_roundtrip_persists_host_id_and_accounts() {
        let dir = std::env::temp_dir().join(format!("luna-siwc-test-{}", Uuid::new_v4()));
        let path = auth_store_path(&dir);
        let mut store = load_store(&path).unwrap();
        assert!(store.host_id.starts_with("urn:uuid:"));
        store.accounts.push(StoredAccount {
            key: "k1".into(),
            label: "user@example.com".into(),
            email: Some("user@example.com".into()),
            issuer: AUTH_ISSUER.into(),
            subject: "sub-1".into(),
            client_id: "oaiapp_1".into(),
            ext_agent_host_id: store.host_id.clone(),
            id_token: "id".into(),
            access_token: "access".into(),
            refresh_token: "refresh".into(),
            token_type: "Bearer".into(),
            expires_in: 3600,
            scopes: vec![PLAN_SCOPE.into()],
            saved_at: 100,
        });
        store.active = Some("k1".into());
        save_store(&path, &store).unwrap();
        let reloaded = load_store(&path).unwrap();
        assert_eq!(reloaded.host_id, store.host_id);
        assert_eq!(reloaded.accounts.len(), 1);
        assert!(reloaded.accounts[0].plan_enabled());
        assert_eq!(reloaded.accounts[0].expires_at(), 3700);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn model_slug_validation_matches_server_rules() {
        assert!(valid_model_slug("gpt-6-astra"));
        assert!(valid_model_slug("gpt-6.1-sol"));
        assert!(!valid_model_slug(""));
        assert!(!valid_model_slug("gpt 6"));
        assert!(!valid_model_slug("-bad"));
    }
}
