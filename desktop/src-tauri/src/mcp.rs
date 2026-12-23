//! Client MCP local pour le serveur intégré de Roblox Studio.
//!
//! Roblox Studio expose un serveur MCP en transport `stdio` : le client lance
//! `StudioMCP.exe` (Windows) ou `StudioMCP` (macOS), puis échange des messages
//! JSON-RPC 2.0 délimités par des retours à la ligne sur `stdin`/`stdout`.
//!
//! Cette première étape du POC est volontairement en lecture seule : on fait
//! uniquement `initialize`, `notifications/initialized` et `tools/list`.
//! Aucun `tools/call` n'est envoyé au lieu ouvert dans Studio.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex as StdMutex, OnceLock};
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::Mutex as AsyncMutex;
use tokio::time::Instant;

const CLIENT_NAME: &str = "luna-desktop";
const PROTOCOL_VERSION: &str = "2025-06-18";
const INITIALIZE_TIMEOUT: Duration = Duration::from_secs(25);
const TOOLS_TIMEOUT: Duration = Duration::from_secs(20);
const MAX_TOOL_PAGES: usize = 25;
const MAX_STDERR_LINES: usize = 12;
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ToolParameter {
    pub name: String,
    pub required: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolInfo {
    pub name: String,
    pub title: Option<String>,
    pub description: Option<String>,
    pub read_only: bool,
    pub destructive: bool,
    pub parameters: Vec<ToolParameter>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioSnapshot {
    pub connected: bool,
    pub read_only: bool,
    pub server_name: String,
    pub server_version: Option<String>,
    pub protocol_version: String,
    pub launcher_path: String,
    pub tools: Vec<ToolInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioToolResult {
    pub text: String,
    pub is_error: bool,
    pub structured: Option<Value>,
}

struct PersistentSession {
    client: StudioMcpClient,
    server: ServerInfo,
    launcher_path: String,
    tools: Vec<ToolInfo>,
}

static SESSION: OnceLock<AsyncMutex<Option<PersistentSession>>> = OnceLock::new();

fn session_lock() -> &'static AsyncMutex<Option<PersistentSession>> {
    SESSION.get_or_init(|| AsyncMutex::new(None))
}

struct ServerInfo {
    name: String,
    version: Option<String>,
    protocol_version: String,
}

struct StudioMcpClient {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    stderr_tail: Arc<StdMutex<Vec<String>>>,
    next_id: u64,
}

impl StudioMcpClient {
    async fn spawn(launcher: &Path) -> Result<Self, String> {
        let mut command = Command::new(launcher);
        command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        #[cfg(windows)]
        {
            command.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = command.spawn().map_err(|error| {
            format!(
                "Impossible de lancer le pont MCP de Studio ({}): {error}",
                launcher.display()
            )
        })?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "Le flux stdin du pont MCP est indisponible.".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Le flux stdout du pont MCP est indisponible.".to_string())?;
        let stderr = child.stderr.take();
        let stderr_tail = Arc::new(StdMutex::new(Vec::new()));

        if let Some(stderr) = stderr {
            let tail = Arc::clone(&stderr_tail);
            tokio::spawn(async move {
                let mut reader = BufReader::new(stderr);
                let mut line = String::new();
                loop {
                    line.clear();
                    match reader.read_line(&mut line).await {
                        Ok(0) | Err(_) => break,
                        Ok(_) => {
                            let trimmed = line.trim();
                            if trimmed.is_empty() {
                                continue;
                            }
                            if let Ok(mut guard) = tail.lock() {
                                if guard.len() >= MAX_STDERR_LINES {
                                    guard.remove(0);
                                }
                                guard.push(truncate(trimmed, 500));
                            }
                        }
                    }
                }
            });
        }

        Ok(Self {
            child,
            stdin,
            stdout: BufReader::new(stdout),
            stderr_tail,
            next_id: 0,
        })
    }

    async fn shutdown(mut self) {
        let _ = self.child.kill().await;
        let _ = self.child.wait().await;
    }

    fn stderr_summary(&self) -> String {
        self.stderr_tail
            .lock()
            .map(|lines| lines.join(" | "))
            .unwrap_or_default()
    }

    fn io_failure(&self, context: &str, error: impl std::fmt::Display) -> String {
        let mut message = format!("{context}: {error}");
        let stderr = self.stderr_summary();
        if !stderr.is_empty() {
            message.push_str(&format!(" — stderr: {}", truncate(&stderr, 320)));
        }
        message
    }

    fn exited_error(&mut self) -> String {
        let status = self
            .child
            .try_wait()
            .ok()
            .flatten()
            .map(|status| status.to_string());
        let stderr = self.stderr_summary();
        let mut message = String::from(
            "Le pont MCP de Studio s'est arrêté avant de répondre. Ouvre un lieu dans Roblox Studio et vérifie que le serveur MCP est activé (Assistant → … → Manage MCP Servers → Enable Studio as MCP server).",
        );
        if let Some(status) = status {
            message.push_str(&format!(" (processus: {status})"));
        }
        if !stderr.is_empty() {
            message.push_str(&format!(" — stderr: {}", truncate(&stderr, 320)));
        }
        message
    }

    async fn send_json(&mut self, message: &Value) -> Result<(), String> {
        let mut line = serde_json::to_vec(message)
            .map_err(|error| format!("Sérialisation MCP impossible: {error}"))?;
        line.push(b'\n');
        if let Err(error) = self.stdin.write_all(&line).await {
            return Err(self.io_failure("Écriture vers Studio MCP impossible", error));
        }
        if let Err(error) = self.stdin.flush().await {
            return Err(self.io_failure("Envoi vers Studio MCP impossible", error));
        }
        Ok(())
    }

    async fn request(
        &mut self,
        method: &str,
        params: Option<Value>,
        timeout: Duration,
    ) -> Result<Value, String> {
        self.next_id += 1;
        let id = self.next_id;
        let mut message = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
        });
        if let Some(params) = params {
            message["params"] = params;
        }
        self.send_json(&message).await?;
        self.wait_response(id, timeout).await
    }

    async fn wait_response(
        &mut self,
        expected_id: u64,
        timeout: Duration,
    ) -> Result<Value, String> {
        let deadline = Instant::now() + timeout;
        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Err(timeout_message());
            }

            let mut line = String::new();
            let read = tokio::time::timeout(remaining, self.stdout.read_line(&mut line)).await;

            let bytes = match read {
                Ok(Ok(bytes)) => bytes,
                Ok(Err(error)) => {
                    return Err(self.io_failure("Lecture de la réponse MCP impossible", error));
                }
                Err(_) => return Err(timeout_message()),
            };

            if bytes == 0 {
                return Err(self.exited_error());
            }

            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }

            let value: Value = match serde_json::from_str(trimmed) {
                Ok(value) => value,
                Err(error) => {
                    return Err(format!(
                        "Réponse MCP non JSON reçue de Studio: {error} (début: « {} »)",
                        truncate(trimmed, 180)
                    ));
                }
            };

            let id = value.get("id").cloned().filter(|id| !id.is_null());
            if id.as_ref() == Some(&Value::from(expected_id)) {
                if let Some(error) = value.get("error") {
                    return Err(format!("Erreur MCP de Studio: {}", jsonrpc_error(error)));
                }
                return Ok(value.get("result").cloned().unwrap_or(Value::Null));
            }

            // Requête initiée par le serveur (ex. sampling, roots) : on refuse
            // proprement pour ne jamais bloquer le pont pendant ce POC.
            if let Some(method) = value.get("method").and_then(Value::as_str) {
                if let Some(request_id) = id {
                    let response = json!({
                        "jsonrpc": "2.0",
                        "id": request_id,
                        "error": {
                            "code": -32601,
                            "message": format!("Méthode non prise en charge par Luna Desktop: {method}"),
                        },
                    });
                    self.send_json(&response).await?;
                }
                continue;
            }

            // Notification ou réponse à un autre identifiant : ignorée.
        }
    }

    async fn initialize(&mut self) -> Result<ServerInfo, String> {
        let result = self
            .request(
                "initialize",
                Some(json!({
                    "protocolVersion": PROTOCOL_VERSION,
                    "capabilities": {},
                    "clientInfo": {
                        "name": CLIENT_NAME,
                        "version": env!("CARGO_PKG_VERSION"),
                    },
                })),
                INITIALIZE_TIMEOUT,
            )
            .await?;

        let protocol_version = result
            .get("protocolVersion")
            .and_then(Value::as_str)
            .unwrap_or(PROTOCOL_VERSION)
            .to_string();
        let server_info = result.get("serverInfo").cloned().unwrap_or(Value::Null);
        let name = server_info
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("Roblox Studio MCP")
            .to_string();
        let version = server_info
            .get("version")
            .and_then(Value::as_str)
            .map(ToOwned::to_owned);

        self.send_json(&json!({
            "jsonrpc": "2.0",
            "method": "notifications/initialized",
        }))
        .await?;

        Ok(ServerInfo {
            name,
            version,
            protocol_version,
        })
    }

    async fn list_tools(&mut self) -> Result<Vec<ToolInfo>, String> {
        let mut tools = Vec::new();
        let mut cursor: Option<String> = None;
        let mut seen_cursors = HashSet::new();

        for _page in 0..MAX_TOOL_PAGES {
            let params = match &cursor {
                Some(cursor) => json!({ "cursor": cursor }),
                None => json!({}),
            };
            let result = self
                .request("tools/list", Some(params), TOOLS_TIMEOUT)
                .await?;
            let page = result
                .get("tools")
                .and_then(Value::as_array)
                .ok_or_else(|| {
                    "Réponse tools/list invalide: liste d'outils absente.".to_string()
                })?;

            for tool in page {
                if let Some(parsed) = parse_tool(tool) {
                    tools.push(parsed);
                }
            }

            let next = result
                .get("nextCursor")
                .and_then(Value::as_str)
                .filter(|cursor| !cursor.is_empty())
                .map(ToOwned::to_owned);

            match next {
                Some(next_cursor) => {
                    if !seen_cursors.insert(next_cursor.clone()) {
                        return Err("Pagination MCP invalide: curseur répété.".to_string());
                    }
                    cursor = Some(next_cursor);
                }
                None => break,
            }
        }

        tools.sort_by(|left, right| {
            left.name
                .to_lowercase()
                .cmp(&right.name.to_lowercase())
                .then_with(|| left.name.cmp(&right.name))
        });
        Ok(tools)
    }

    async fn call_tool(
        &mut self,
        name: &str,
        arguments: Value,
        timeout: Duration,
    ) -> Result<StudioToolResult, String> {
        let result = self
            .request(
                "tools/call",
                Some(json!({ "name": name, "arguments": arguments })),
                timeout,
            )
            .await?;
        Ok(parse_tool_result(&result))
    }
}

fn parse_tool_result(result: &Value) -> StudioToolResult {
    let mut parts = Vec::new();
    if let Some(content) = result.get("content").and_then(Value::as_array) {
        for item in content {
            if item.get("type").and_then(Value::as_str) == Some("text") {
                if let Some(text) = item.get("text").and_then(Value::as_str) {
                    parts.push(text.to_string());
                }
            }
        }
    }
    let mut text = parts.join("\n");
    if text.is_empty() {
        if let Some(raw) = result.as_str() {
            text = raw.to_string();
        }
    }
    StudioToolResult {
        text,
        is_error: result
            .get("isError")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        structured: result
            .get("structuredContent")
            .cloned()
            .filter(|value| !value.is_null()),
    }
}

async fn spawn_session() -> Result<PersistentSession, String> {
    let launcher = resolve_studio_mcp()?;
    let launcher_path = launcher.to_string_lossy().into_owned();
    let mut client = StudioMcpClient::spawn(&launcher).await?;
    let server = match client.initialize().await {
        Ok(server) => server,
        Err(error) => {
            client.shutdown().await;
            return Err(error);
        }
    };
    let tools = match client.list_tools().await {
        Ok(tools) => tools,
        Err(error) => {
            client.shutdown().await;
            return Err(error);
        }
    };
    Ok(PersistentSession {
        client,
        server,
        launcher_path,
        tools,
    })
}

fn snapshot_of(session: &PersistentSession) -> StudioSnapshot {
    StudioSnapshot {
        connected: true,
        read_only: true,
        server_name: session.server.name.clone(),
        server_version: session.server.version.clone(),
        protocol_version: session.server.protocol_version.clone(),
        launcher_path: session.launcher_path.clone(),
        tools: session.tools.clone(),
    }
}

async fn close_session(session: PersistentSession) {
    let PersistentSession { client, .. } = session;
    client.shutdown().await;
}

/// Lance une session MCP, vérifie la liste des outils, puis la garde pour les
/// appels suivants. Aucun outil n'est exécuté par cette sonde.
pub async fn probe_studio() -> Result<StudioSnapshot, String> {
    let mutex = session_lock();
    let mut guard = mutex.lock().await;

    if let Some(session) = guard.as_mut() {
        match session.client.list_tools().await {
            Ok(tools) => session.tools = tools,
            Err(_) => {
                if let Some(stale) = guard.take() {
                    close_session(stale).await;
                }
            }
        }
    }
    if guard.is_none() {
        *guard = Some(spawn_session().await?);
    }
    let session = guard
        .as_ref()
        .ok_or_else(|| "Pont MCP Studio indisponible.".to_string())?;
    Ok(snapshot_of(session))
}

/// Exécute un outil MCP nommé sur la session persistante déjà initialisée.
/// En cas d'échec du transport, la session est refermée et l'erreur remonte
/// sans rejouer automatiquement l'outil (aucun doublon d'effet de bord).
pub async fn call_tool(
    name: &str,
    arguments: Value,
    timeout: Duration,
) -> Result<StudioToolResult, String> {
    let mutex = session_lock();
    let mut guard = mutex.lock().await;
    if guard.is_none() {
        *guard = Some(spawn_session().await?);
    }
    let attempt = {
        let session = guard
            .as_mut()
            .ok_or_else(|| "Pont MCP Studio indisponible.".to_string())?;
        session.client.call_tool(name, arguments, timeout).await
    };
    match attempt {
        Ok(result) => Ok(result),
        Err(error) => {
            if let Some(session) = guard.take() {
                close_session(session).await;
            }
            Err(error)
        }
    }
}

/// Résout le lanceur officiel du serveur MCP de Roblox Studio.
///
/// `LUNA_STUDIO_MCP_PATH` permet de forcer un chemin précis (utile en test).
pub fn resolve_studio_mcp() -> Result<PathBuf, String> {
    if let Some(override_path) = std::env::var_os("LUNA_STUDIO_MCP_PATH") {
        let path = PathBuf::from(override_path);
        if path.is_file() {
            return Ok(path);
        }
        return Err(format!(
            "LUNA_STUDIO_MCP_PATH pointe vers un fichier introuvable: {}",
            path.display()
        ));
    }

    #[cfg(target_os = "windows")]
    {
        resolve_windows_studio_mcp()
    }

    #[cfg(target_os = "macos")]
    {
        resolve_macos_studio_mcp()
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        Err(
            "Roblox Studio n'est pas officiellement pris en charge sur Linux. Lance Luna Desktop sur Windows ou macOS."
                .to_string(),
        )
    }
}

#[cfg(target_os = "windows")]
fn resolve_windows_studio_mcp() -> Result<PathBuf, String> {
    if let Some(path) = studio_mcp_from_registry() {
        return Ok(path);
    }
    if let Some(path) = studio_mcp_from_versions() {
        return Ok(path);
    }
    Err(
        "StudioMCP.exe est introuvable. Installe la dernière version de Roblox Studio, ouvre-la au moins une fois, ou définis LUNA_STUDIO_MCP_PATH."
            .to_string(),
    )
}

#[cfg(target_os = "windows")]
fn studio_mcp_from_registry() -> Option<PathBuf> {
    let output = std::process::Command::new("reg")
        .args([
            "query",
            r"HKCU\Software\Roblox\RobloxStudio",
            "/v",
            "ContentFolder",
        ])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    for line in stdout.lines() {
        let Some(index) = line.find("REG_SZ") else {
            continue;
        };
        let content_folder = line[index + "REG_SZ".len()..].trim();
        if content_folder.is_empty() {
            continue;
        }
        let version_dir = Path::new(content_folder).parent()?;
        let candidate = version_dir.join("StudioMCP.exe");
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn studio_mcp_from_versions() -> Option<PathBuf> {
    let local_app_data = std::env::var_os("LOCALAPPDATA")?;
    let versions_dir = PathBuf::from(local_app_data)
        .join("Roblox")
        .join("Versions");
    let entries = std::fs::read_dir(versions_dir).ok()?;

    let mut best: Option<(std::time::SystemTime, PathBuf)> = None;
    for entry in entries.flatten() {
        let candidate = entry.path().join("StudioMCP.exe");
        if !candidate.is_file() {
            continue;
        }
        let modified = std::fs::metadata(&candidate)
            .and_then(|metadata| metadata.modified())
            .unwrap_or(std::time::UNIX_EPOCH);
        if best
            .as_ref()
            .map(|(best_time, _)| modified > *best_time)
            .unwrap_or(true)
        {
            best = Some((modified, candidate));
        }
    }
    best.map(|(_, path)| path)
}

#[cfg(target_os = "macos")]
fn resolve_macos_studio_mcp() -> Result<PathBuf, String> {
    let mut candidates = vec![PathBuf::from(
        "/Applications/RobloxStudio.app/Contents/MacOS/StudioMCP",
    )];
    if let Some(home) = std::env::var_os("HOME") {
        candidates.push(
            PathBuf::from(home)
                .join("Applications")
                .join("RobloxStudio.app")
                .join("Contents")
                .join("MacOS")
                .join("StudioMCP"),
        );
    }
    candidates
        .into_iter()
        .find(|path| path.is_file())
        .ok_or_else(|| {
            "StudioMCP est introuvable. Installe la dernière version de Roblox Studio dans /Applications, ou définis LUNA_STUDIO_MCP_PATH."
                .to_string()
        })
}

fn parse_tool(value: &Value) -> Option<ToolInfo> {
    let name = value.get("name")?.as_str()?.trim().to_string();
    if name.is_empty() {
        return None;
    }

    let title = value
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(ToOwned::to_owned);
    let description = value
        .get("description")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(ToOwned::to_owned);

    let annotations = value.get("annotations");
    let read_only = annotations
        .and_then(|annotations| annotations.get("readOnlyHint"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let destructive = annotations
        .and_then(|annotations| annotations.get("destructiveHint"))
        .and_then(Value::as_bool)
        .unwrap_or(false);

    let schema = value.get("inputSchema");
    let required: HashSet<&str> = schema
        .and_then(|schema| schema.get("required"))
        .and_then(Value::as_array)
        .map(|items| items.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();

    let mut parameters: Vec<ToolParameter> = schema
        .and_then(|schema| schema.get("properties"))
        .and_then(Value::as_object)
        .map(|properties| {
            properties
                .keys()
                .map(|key| ToolParameter {
                    name: key.clone(),
                    required: required.contains(key.as_str()),
                })
                .collect()
        })
        .unwrap_or_default();
    parameters.sort_by(|left, right| {
        right
            .required
            .cmp(&left.required)
            .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
            .then_with(|| left.name.cmp(&right.name))
    });

    Some(ToolInfo {
        name,
        title,
        description,
        read_only,
        destructive,
        parameters,
    })
}

fn jsonrpc_error(error: &Value) -> String {
    let message = error
        .get("message")
        .and_then(Value::as_str)
        .unwrap_or("erreur inconnue");
    match error.get("code").and_then(Value::as_i64) {
        Some(code) => format!("{message} (code {code})"),
        None => message.to_string(),
    }
}

fn timeout_message() -> String {
    "Roblox Studio n'a pas répondu dans le délai imparti. Vérifie qu'un lieu est ouvert et que le serveur MCP est activé dans Studio (Assistant → … → Manage MCP Servers → Enable Studio as MCP server)."
        .to_string()
}

fn truncate(text: &str, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        return text.to_string();
    }
    let mut result: String = text.chars().take(max_chars).collect();
    result.push('…');
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_tool_extracts_metadata_and_required_parameters() {
        let tool = json!({
            "name": "script_read",
            "title": "Lire un script",
            "description": "Lit le code source d'un script.",
            "annotations": {
                "readOnlyHint": true,
                "destructiveHint": false
            },
            "inputSchema": {
                "type": "object",
                "properties": {
                    "studio_id": { "type": "string" },
                    "chemin": { "type": "string" },
                    "profondeur": { "type": "number" }
                },
                "required": ["chemin"]
            }
        });

        let parsed = parse_tool(&tool).expect("l'outil doit être valide");
        assert_eq!(parsed.name, "script_read");
        assert_eq!(parsed.title.as_deref(), Some("Lire un script"));
        assert!(parsed.read_only);
        assert!(!parsed.destructive);
        assert_eq!(
            parsed.parameters,
            vec![
                ToolParameter {
                    name: "chemin".to_string(),
                    required: true,
                },
                ToolParameter {
                    name: "profondeur".to_string(),
                    required: false,
                },
                ToolParameter {
                    name: "studio_id".to_string(),
                    required: false,
                },
            ]
        );
    }

    #[test]
    fn parse_tool_without_annotations_is_not_marked_read_only() {
        let tool = json!({
            "name": "execute_luau",
            "description": "Exécute du code Luau.",
            "inputSchema": { "type": "object" }
        });

        let parsed = parse_tool(&tool).expect("l'outil doit être valide");
        assert!(!parsed.read_only);
        assert!(!parsed.destructive);
        assert!(parsed.parameters.is_empty());
        assert_eq!(parsed.title, None);
    }

    #[test]
    fn parse_tool_rejects_empty_name() {
        assert!(parse_tool(&json!({ "name": "   " })).is_none());
        assert!(parse_tool(&json!({ "title": "Sans nom" })).is_none());
    }

    #[test]
    fn jsonrpc_error_formats_code_and_message() {
        let error = json!({ "code": -32601, "message": "Method not found" });
        assert_eq!(jsonrpc_error(&error), "Method not found (code -32601)");
        assert_eq!(jsonrpc_error(&json!({ "message": "Boom" })), "Boom");
        assert_eq!(jsonrpc_error(&json!({})), "erreur inconnue");
    }

    #[test]
    fn truncate_respects_unicode_char_boundaries() {
        assert_eq!(truncate("bonjour", 10), "bonjour");
        assert_eq!(truncate("éàüö", 2), "éà…");
    }
}
