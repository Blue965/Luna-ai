pub mod mcp;

use serde::Serialize;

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

/// Ouvre brièvement le pont MCP de Studio, récupère la liste des outils en
/// lecture seule, puis referme le processus. Aucun outil n'est exécuté.
#[tauri::command]
async fn studio_probe() -> Result<mcp::StudioSnapshot, String> {
    mcp::probe_studio().await
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![app_info, studio_probe])
        .run(tauri::generate_context!())
        .expect("Erreur au lancement de Luna Desktop");
}
