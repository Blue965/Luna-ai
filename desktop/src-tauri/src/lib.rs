pub mod capture;
pub mod mcp;
pub mod siwc;

use serde::Serialize;
use serde_json::Value;
use std::path::PathBuf;
use std::time::Duration;
use tauri::Manager;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    name: &'static str,
    version: &'static str,
}

#[tauri::command]
fn app_info() -> AppInfo {
    AppInfo {
        name: "Luna Desktop",
        version: env!("CARGO_PKG_VERSION"),
    }
}

/// N'autorise que des URL http(s) strictes, sans espaces ni caractères de
/// contrôle, avant de les confier au navigateur système.
fn validate_external_url(url: &str) -> Result<&str, String> {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.len() > 2048 {
        return Err("URL invalide.".into());
    }
    let lower = trimmed.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://")) {
        return Err("Seules les URL http(s) sont autorisées.".into());
    }
    let allowed = |c: char| {
        c.is_ascii_alphanumeric()
            || matches!(
                c,
                '-' | '.'
                    | '_'
                    | '~'
                    | ':'
                    | '/'
                    | '?'
                    | '#'
                    | '['
                    | ']'
                    | '@'
                    | '!'
                    | '$'
                    | '&'
                    | '\''
                    | '('
                    | ')'
                    | '*'
                    | '+'
                    | ','
                    | ';'
                    | '='
                    | '%'
            )
    };
    if !trimmed.chars().all(allowed) {
        return Err("URL invalide.".into());
    }
    Ok(trimmed)
}

/// Ouvre une URL http(s) déjà validée dans le navigateur système.
pub(crate) fn open_url_in_browser(target: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", target])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map(|_| ())
            .map_err(|error| format!("Impossible d'ouvrir le navigateur : {error}"))
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(target)
            .spawn()
            .map(|_| ())
            .map_err(|error| format!("Impossible d'ouvrir le navigateur : {error}"))
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(target)
            .spawn()
            .map(|_| ())
            .map_err(|error| format!("Impossible d'ouvrir le navigateur : {error}"))
    }
}

/// Ouvre une URL http(s) dans le navigateur système, hors de la WebView.
/// Indispensable pour la connexion Roblox (passkeys / 2FA navigateur).
#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let target = validate_external_url(&url)?;
    open_url_in_browser(target)
}

fn chatgpt_data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|error| format!("Dossier de données Luna Desktop introuvable : {error}"))
}

/// Comptes ChatGPT enregistrés localement (aucun jeton n'est renvoyé).
#[tauri::command]
fn chatgpt_status(app: tauri::AppHandle) -> Result<siwc::ChatGptStatus, String> {
    siwc::status(&chatgpt_data_dir(&app)?)
}

/// Lance « Continue with ChatGPT » (nouvelle inscription) ou réautorise un compte.
#[tauri::command]
async fn chatgpt_sign_in(
    app: tauri::AppHandle,
    account_key: Option<String>,
) -> Result<siwc::SignInOutcome, String> {
    siwc::sign_in(&chatgpt_data_dir(&app)?, account_key).await
}

#[tauri::command]
fn chatgpt_cancel_sign_in() {
    siwc::cancel_sign_in();
}

/// Change le compte ChatGPT actif.
#[tauri::command]
fn chatgpt_set_active(
    app: tauri::AppHandle,
    account_key: String,
) -> Result<siwc::ChatGptStatus, String> {
    siwc::set_active(&chatgpt_data_dir(&app)?, &account_key)
}

/// Déconnecte un compte (révocation de la session renouvelable + jetons effacés).
#[tauri::command]
async fn chatgpt_sign_out(
    app: tauri::AppHandle,
    account_key: String,
) -> Result<siwc::ChatGptStatus, String> {
    siwc::sign_out(&chatgpt_data_dir(&app)?, &account_key).await
}

/// Charge automatiquement les modèles inclus dans l'abonnement ChatGPT.
#[tauri::command]
async fn chatgpt_list_models(
    app: tauri::AppHandle,
    account_key: Option<String>,
) -> Result<Vec<siwc::ChatGptModel>, String> {
    siwc::list_models(&chatgpt_data_dir(&app)?, account_key).await
}

/// Exécute une requête Responses API avec l'abonnement ChatGPT (jetons locaux).
#[tauri::command]
async fn chatgpt_complete(
    app: tauri::AppHandle,
    request: siwc::CompletionRequest,
) -> Result<siwc::CompletionOutcome, String> {
    siwc::complete(&chatgpt_data_dir(&app)?, request).await
}

/// Prend une capture d'écran locale (fenêtre de jeu Roblox, Studio ou écran).
#[tauri::command]
fn screen_capture(cible: Option<String>) -> Result<capture::CaptureResult, String> {
    capture::capture(cible.as_deref())
}

/// Ouvre brièvement le pont MCP de Studio, récupère la liste des outils,
/// puis referme le processus. Aucun outil n'est exécuté.
#[tauri::command]
async fn studio_probe() -> Result<mcp::StudioSnapshot, String> {
    mcp::probe_studio().await
}

/// Exécute un outil MCP nommé sur la session persistante de Roblox Studio.
/// Le délai est borné pour ne pas laisser un appel bloquer indéfiniment le pont.
#[tauri::command]
async fn studio_call_tool(
    name: String,
    arguments: Value,
    timeout_ms: Option<u64>,
) -> Result<mcp::StudioToolResult, String> {
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(30_000).clamp(1_000, 950_000));
    mcp::call_tool(&name, arguments, timeout).await
}

/// Sonde le serveur MCP local de Blender et renvoie ses outils. Aucun outil
/// n'est exécuté : seul `initialize` + `tools/list` sont envoyés.
#[tauri::command]
async fn blender_probe() -> Result<mcp::BlenderSnapshot, String> {
    mcp::probe_blender().await
}

/// Exécute un outil MCP nommé sur la session persistante de Blender.
#[tauri::command]
async fn blender_call_tool(
    name: String,
    arguments: Value,
    timeout_ms: Option<u64>,
) -> Result<mcp::StudioToolResult, String> {
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(45_000).clamp(1_000, 950_000));
    mcp::blender_call_tool(&name, arguments, timeout).await
}

pub fn run() {
    tauri::Builder::default()
        .on_page_load(|webview, payload| {
            let url = payload.url();
            let is_luna = url.origin().ascii_serialization() == "https://luna-studio-ai.vercel.app";
            match payload.event() {
                tauri::webview::PageLoadEvent::Started => {
                    let _ = webview.window().set_decorations(!is_luna);
                }
                tauri::webview::PageLoadEvent::Finished if is_luna => {
                    if webview.eval(include_str!("caption.js")).is_err() {
                        let _ = webview.window().set_decorations(true);
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            open_external_url,
            chatgpt_status,
            chatgpt_sign_in,
            chatgpt_cancel_sign_in,
            chatgpt_set_active,
            chatgpt_sign_out,
            chatgpt_list_models,
            chatgpt_complete,
            screen_capture,
            studio_probe,
            studio_call_tool,
            blender_probe,
            blender_call_tool
        ])
        .run(tauri::generate_context!())
        .expect("Erreur au lancement de Luna Desktop");
}

#[cfg(test)]
mod tests {
    use super::validate_external_url;

    #[test]
    fn acl_allows_chatgpt_commands_from_luna_origin() {
        let mut context: tauri::Context<tauri::Wry> = tauri::generate_context!();
        let authority = context.runtime_authority_mut();
        let origin = tauri::ipc::Origin::Remote {
            url: url::Url::parse("https://luna-studio-ai.vercel.app/desktop").unwrap(),
        };
        for command in [
            "app_info",
            "open_external_url",
            "chatgpt_status",
            "chatgpt_sign_in",
            "chatgpt_cancel_sign_in",
            "chatgpt_set_active",
            "chatgpt_sign_out",
            "chatgpt_list_models",
            "chatgpt_complete",
            "screen_capture",
            "studio_probe",
            "studio_call_tool",
            "blender_probe",
            "blender_call_tool",
        ] {
            assert!(
                authority
                    .resolve_access(command, "main", "main", &origin)
                    .is_some(),
                "commande refusée par l'ACL : {command}"
            );
        }
    }

    #[test]
    fn accepts_https_urls_with_query() {
        let url = "https://luna-studio-ai.vercel.app/api/auth/roblox/start?desktop=abc_123-XYZ";
        assert_eq!(validate_external_url(url), Ok(url));
    }

    #[test]
    fn rejects_non_http_and_shell_characters() {
        assert!(validate_external_url("javascript:alert(1)").is_err());
        assert!(validate_external_url("file:///C:/Windows/System32/cmd.exe").is_err());
        assert!(validate_external_url("https://luna.test/a b").is_err());
        assert!(validate_external_url("https://luna.test/\"&calc").is_err());
        assert!(validate_external_url("https://luna.test/`calc`").is_err());
        assert!(validate_external_url("").is_err());
    }
}
