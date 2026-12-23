pub mod mcp;

use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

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

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            app_info,
            studio_probe,
            studio_call_tool
        ])
        .run(tauri::generate_context!())
        .expect("Erreur au lancement de Luna Desktop");
}
