//! Clients MCP locaux pour Roblox Studio et Blender.
//!
//! Les deux serveurs sont lancés en transport `stdio` : le client échange des
//! messages JSON-RPC 2.0 délimités par des retours à la ligne sur
//! `stdin`/`stdout`. Chaque serveur garde sa propre session persistante :
//! `StudioMCP.exe` d'un côté, `blender-mcp` (ou une commande configurée) de
//! l'autre. Aucun outil n'est exécuté par la sonde `probe_*`.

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
const BLENDER_INITIALIZE_TIMEOUT: Duration = Duration::from_secs(60);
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

/// Alias sémantique : le même format de sonde sert à Blender.
pub type BlenderSnapshot = StudioSnapshot;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioToolResult {
    pub text: String,
    pub is_error: bool,
    pub structured: Option<Value>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum McpKind {
    Studio,
    Blender,
}

impl McpKind {
    fn display_name(self) -> &'static str {
        match self {
            McpKind::Studio => "Roblox Studio",
            McpKind::Blender => "Blender",
        }
    }

    fn short_name(self) -> &'static str {
        match self {
            McpKind::Studio => "Studio",
            McpKind::Blender => "Blender",
        }
    }

    fn initialize_timeout(self) -> Duration {
        match self {
            McpKind::Studio => INITIALIZE_TIMEOUT,
            McpKind::Blender => BLENDER_INITIALIZE_TIMEOUT,
        }
    }

    fn exited_error(self) -> &'static str {
        match self {
            McpKind::Studio => {
                "Le pont MCP de Studio s'est arrêté avant de répondre. Ouvre un lieu dans Roblox Studio et vérifie que le serveur MCP est activé (Assistant → … → Manage MCP Servers → Enable Studio as MCP server)."
            }
            McpKind::Blender => {
                "Le serveur MCP Blender s'est arrêté avant de répondre. Vérifie que `blender-mcp` est installé (ou définis LUNA_BLENDER_MCP_COMMAND), que Blender est ouvert et que l'add-on MCP Blender est activé sur le port 9876."
            }
        }
    }

    fn timeout_message(self) -> String {
        match self {
            McpKind::Studio => {
                "Roblox Studio n'a pas répondu dans le délai imparti. Vérifie qu'un lieu est ouvert et que le serveur MCP est activé dans Studio (Assistant → … → Manage MCP Servers → Enable Studio as MCP server)."
                    .to_string()
            }
            McpKind::Blender => {
                "Blender MCP n'a pas répondu dans le délai imparti. Vérifie que Blender est ouvert, que l'add-on MCP Blender est activé sur le port 9876 et que le serveur `blender-mcp` fonctionne."
                    .to_string()
            }
        }
    }
}

#[derive(Debug, Clone)]
struct McpLaunch {
    program: String,
    args: Vec<String>,
    display: String,
}

impl McpLaunch {
    fn from_path(path: PathBuf) -> Self {
        let display = path.to_string_lossy().into_owned();
        Self {
            program: display.clone(),
            args: Vec::new(),
            display,
        }
    }

    fn from_parts(program: String, args: Vec<String>) -> Self {
        let display = if args.is_empty() {
            program.clone()
        } else {
            format!(
                "{} {}",
                program,
                args.iter()
                    .map(|arg| {
                        if arg.chars().any(char::is_whitespace) {
                            format!("\"{arg}\"")
                        } else {
                            arg.clone()
                        }
                    })
                    .collect::<Vec<_>>()
                    .join(" ")
            )
        };
        Self {
            program,
            args,
            display,
        }
    }
}

struct PersistentSession {
    client: StudioMcpClient,
    server: ServerInfo,
    launcher_path: String,
    tools: Vec<ToolInfo>,
}

static STUDIO_SESSION: OnceLock<AsyncMutex<Option<PersistentSession>>> = OnceLock::new();
static BLENDER_SESSION: OnceLock<AsyncMutex<Option<PersistentSession>>> = OnceLock::new();

fn session_lock(kind: McpKind) -> &'static AsyncMutex<Option<PersistentSession>> {
    match kind {
        McpKind::Studio => STUDIO_SESSION.get_or_init(|| AsyncMutex::new(None)),
        McpKind::Blender => BLENDER_SESSION.get_or_init(|| AsyncMutex::new(None)),
    }
}

struct ServerInfo {
    name: String,
    version: Option<String>,
    protocol_version: String,
}

struct StudioMcpClient {
    kind: McpKind,
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    stderr_tail: Arc<StdMutex<Vec<String>>>,
    next_id: u64,
}

impl StudioMcpClient {
    async fn spawn(kind: McpKind, launch: &McpLaunch) -> Result<Self, String> {
        let mut command = Command::new(&launch.program);
        command
            .args(&launch.args)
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
                "Impossible de lancer le pont MCP de {} ({}): {error}",
                kind.display_name(),
                launch.display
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
            kind,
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
        let mut message = self.kind.exited_error().to_string();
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
            return Err(self.io_failure(
                &format!("Écriture vers {} MCP impossible", self.kind.short_name()),
                error,
            ));
        }
        if let Err(error) = self.stdin.flush().await {
            return Err(self.io_failure(
                &format!("Envoi vers {} MCP impossible", self.kind.short_name()),
                error,
            ));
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
                return Err(self.kind.timeout_message());
            }

            let mut line = String::new();
            let read = tokio::time::timeout(remaining, self.stdout.read_line(&mut line)).await;

            let bytes = match read {
                Ok(Ok(bytes)) => bytes,
                Ok(Err(error)) => {
                    return Err(self.io_failure("Lecture de la réponse MCP impossible", error));
                }
                Err(_) => return Err(self.kind.timeout_message()),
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
                        "Réponse MCP non JSON reçue de {}: {error} (début: « {} »)",
                        self.kind.short_name(),
                        truncate(trimmed, 180)
                    ));
                }
            };

            let id = value.get("id").cloned().filter(|id| !id.is_null());
            if id.as_ref() == Some(&Value::from(expected_id)) {
                if let Some(error) = value.get("error") {
                    return Err(format!(
                        "Erreur MCP de {}: {}",
                        self.kind.short_name(),
                        jsonrpc_error(error)
                    ));
                }
                return Ok(value.get("result").cloned().unwrap_or(Value::Null));
            }

            // Requête initiée par le serveur (ex. sampling, roots) : on refuse
            // proprement pour ne jamais bloquer le pont.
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
                self.kind.initialize_timeout(),
            )
            .await?;

        let protocol_version = result
            .get("protocolVersion")
            .and_then(Value::as_str)
            .unwrap_or(PROTOCOL_VERSION)
            .to_string();
        let server_info = result.get("serverInfo").cloned().unwrap_or(Value::Null);
        let default_name = match self.kind {
            McpKind::Studio => "Roblox Studio MCP",
            McpKind::Blender => "Blender MCP",
        };
        let name = server_info
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or(default_name)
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

async fn spawn_session(kind: McpKind, launcher: McpLaunch) -> Result<PersistentSession, String> {
    let launcher_path = launcher.display.clone();
    let mut client = StudioMcpClient::spawn(kind, &launcher).await?;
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

async fn probe_kind(kind: McpKind) -> Result<StudioSnapshot, String> {
    let mutex = session_lock(kind);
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
        let launcher = match kind {
            McpKind::Studio => resolve_studio_mcp()?,
            McpKind::Blender => resolve_blender_mcp()?,
        };
        *guard = Some(spawn_session(kind, launcher).await?);
    }
    let session = guard
        .as_ref()
        .ok_or_else(|| format!("Pont MCP {} indisponible.", kind.display_name()))?;
    Ok(snapshot_of(session))
}

async fn call_tool_kind(
    kind: McpKind,
    name: &str,
    arguments: Value,
    timeout: Duration,
) -> Result<StudioToolResult, String> {
    let mutex = session_lock(kind);
    let mut guard = mutex.lock().await;
    if guard.is_none() {
        let launcher = match kind {
            McpKind::Studio => resolve_studio_mcp()?,
            McpKind::Blender => resolve_blender_mcp()?,
        };
        *guard = Some(spawn_session(kind, launcher).await?);
    }
    let attempt = {
        let session = guard
            .as_mut()
            .ok_or_else(|| format!("Pont MCP {} indisponible.", kind.display_name()))?;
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

/// Lance une session MCP Studio, vérifie la liste des outils, puis la garde
/// pour les appels suivants. Aucun outil n'est exécuté par cette sonde.
pub async fn probe_studio() -> Result<StudioSnapshot, String> {
    probe_kind(McpKind::Studio).await
}

/// Sonde le serveur MCP Blender configuré (`blender-mcp` par défaut).
pub async fn probe_blender() -> Result<BlenderSnapshot, String> {
    probe_kind(McpKind::Blender).await
}

/// Exécute un outil MCP nommé sur la session persistante de Roblox Studio.
/// En cas d'échec du transport, la session est refermée et l'erreur remonte
/// sans rejouer automatiquement l'outil (aucun doublon d'effet de bord).
pub async fn call_tool(
    name: &str,
    arguments: Value,
    timeout: Duration,
) -> Result<StudioToolResult, String> {
    call_tool_kind(McpKind::Studio, name, arguments, timeout).await
}

/// Exécute un outil MCP nommé sur la session persistante de Blender.
/// Même politique que Studio : aucun rejeu automatique après une erreur.
pub async fn blender_call_tool(
    name: &str,
    arguments: Value,
    timeout: Duration,
) -> Result<StudioToolResult, String> {
    call_tool_kind(McpKind::Blender, name, arguments, timeout).await
}

/// Résout le lanceur officiel du serveur MCP de Roblox Studio.
///
/// `LUNA_STUDIO_MCP_PATH` permet de forcer un chemin précis (utile en test).
fn resolve_studio_mcp() -> Result<McpLaunch, String> {
    if let Some(override_path) = std::env::var_os("LUNA_STUDIO_MCP_PATH") {
        let path = PathBuf::from(override_path);
        if path.is_file() {
            return Ok(McpLaunch::from_path(path));
        }
        return Err(format!(
            "LUNA_STUDIO_MCP_PATH pointe vers un fichier introuvable: {}",
            path.display()
        ));
    }

    #[cfg(target_os = "windows")]
    {
        resolve_windows_studio_mcp().map(McpLaunch::from_path)
    }

    #[cfg(target_os = "macos")]
    {
        resolve_macos_studio_mcp().map(McpLaunch::from_path)
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        Err(
            "Roblox Studio n'est pas officiellement pris en charge sur Linux. Lance Luna Desktop sur Windows ou macOS."
                .to_string(),
        )
    }
}

/// Résout le lanceur du serveur MCP Blender.
///
/// Ordre : `LUNA_BLENDER_MCP_PATH` (exécutable), `LUNA_BLENDER_MCP_COMMAND`
/// (ligne de commande, ex. `uvx blender-mcp`), `blender-mcp` dans le PATH,
/// puis `uvx blender-mcp` et `uv tool run blender-mcp`.
fn resolve_blender_mcp() -> Result<McpLaunch, String> {
    if let Some(override_path) = std::env::var_os("LUNA_BLENDER_MCP_PATH") {
        let path = PathBuf::from(override_path);
        if path.is_file() {
            return Ok(McpLaunch::from_path(path));
        }
        return Err(format!(
            "LUNA_BLENDER_MCP_PATH pointe vers un fichier introuvable: {}",
            path.display()
        ));
    }

    if let Ok(command) = std::env::var("LUNA_BLENDER_MCP_COMMAND") {
        let trimmed = command.trim();
        if !trimmed.is_empty() {
            let parts = split_command_line(trimmed)?;
            let Some((program, args)) = parts.split_first() else {
                return Err("LUNA_BLENDER_MCP_COMMAND est vide.".to_string());
            };
            return Ok(McpLaunch::from_parts(program.clone(), args.to_vec()));
        }
    }

    if let Some(path) = find_in_path("blender-mcp") {
        return Ok(McpLaunch::from_path(path));
    }
    if let Some(uvx) = find_in_path("uvx") {
        return Ok(McpLaunch::from_parts(
            uvx.to_string_lossy().into_owned(),
            vec!["blender-mcp".to_string()],
        ));
    }
    if let Some(uv) = find_in_path("uv") {
        return Ok(McpLaunch::from_parts(
            uv.to_string_lossy().into_owned(),
            vec![
                "tool".to_string(),
                "run".to_string(),
                "blender-mcp".to_string(),
            ],
        ));
    }

    Err(
        "Lanceur MCP Blender introuvable. Installe uv (https://docs.astral.sh/uv/) puis exécute `uvx blender-mcp`, ou définis LUNA_BLENDER_MCP_COMMAND (ex. `uvx blender-mcp` ou `uvx mcp-for-blender`) ou LUNA_BLENDER_MCP_PATH."
            .to_string(),
    )
}

fn split_command_line(input: &str) -> Result<Vec<String>, String> {
    let mut parts = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;
    let mut has_token = false;
    for ch in input.chars() {
        match quote {
            Some(active) if ch == active => {
                quote = None;
            }
            Some(_) => current.push(ch),
            None if ch == '"' || ch == '\'' => {
                quote = Some(ch);
                has_token = true;
            }
            None if ch.is_whitespace() => {
                if has_token {
                    parts.push(std::mem::take(&mut current));
                    has_token = false;
                }
            }
            None => {
                current.push(ch);
                has_token = true;
            }
        }
    }
    if quote.is_some() {
        return Err("LUNA_BLENDER_MCP_COMMAND contient une guillemet non fermée.".to_string());
    }
    if has_token {
        parts.push(current);
    }
    if parts.is_empty() {
        return Err("LUNA_BLENDER_MCP_COMMAND est vide.".to_string());
    }
    Ok(parts)
}

fn find_in_path(executable: &str) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    let has_extension = Path::new(executable).extension().is_some();
    #[cfg(target_os = "windows")]
    let extensions: Vec<String> = {
        let raw = std::env::var("PATHEXT").unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".to_string());
        raw.split(';')
            .map(str::trim)
            .filter(|ext| !ext.is_empty())
            .map(|ext| ext.to_ascii_lowercase())
            .collect()
    };
    for directory in std::env::split_paths(&path_var) {
        let base = directory.join(executable);
        if has_extension && base.is_file() {
            return Some(base);
        }
        #[cfg(target_os = "windows")]
        {
            for ext in &extensions {
                let candidate = directory.join(format!("{executable}{ext}"));
                if candidate.is_file() {
                    let lower = ext.to_ascii_lowercase();
                    // Évite de lancer un script .cmd/.bat sans shell : les
                    // lanceurs uv/pipx sont des .exe.
                    if matches!(lower.as_str(), ".exe" | ".com") {
                        return Some(candidate);
                    }
                }
            }
        }
        #[cfg(not(target_os = "windows"))]
        {
            if !has_extension && base.is_file() {
                return Some(base);
            }
        }
    }
    None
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
    fn parse_tool_result_keeps_text_and_structured_content() {
        let result = json!({
            "content": [{ "type": "text", "text": "ok" }],
            "structuredContent": { "succes": true }
        });
        let parsed = parse_tool_result(&result);
        assert_eq!(parsed.text, "ok");
        assert!(!parsed.is_error);
        assert_eq!(parsed.structured, Some(json!({ "succes": true })));
    }

    #[test]
    fn split_command_line_handles_quotes_and_spaces() {
        assert_eq!(
            split_command_line("uvx blender-mcp").unwrap(),
            vec!["uvx".to_string(), "blender-mcp".to_string()]
        );
        assert_eq!(
            split_command_line("\"C:\\Program Files\\uv\\uvx.exe\" blender-mcp").unwrap(),
            vec![
                "C:\\Program Files\\uv\\uvx.exe".to_string(),
                "blender-mcp".to_string()
            ]
        );
        assert!(split_command_line("uvx \"blender-mcp").is_err());
        assert!(split_command_line("   ").is_err());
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
