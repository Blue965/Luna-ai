/// Sonde du pont MCP Roblox Studio, utilisable sans interface graphique.
///
/// Depuis `desktop/src-tauri` :
///     cargo run --example probe
#[tokio::main]
async fn main() {
    match luna_desktop_lib::mcp::probe_studio().await {
        Ok(snapshot) => {
            let version = snapshot.server_version.as_deref().unwrap_or("?");
            println!(
                "Studio MCP connecté : {} {} (protocole {})",
                snapshot.server_name, version, snapshot.protocol_version
            );
            println!("Lanceur : {}", snapshot.launcher_path);
            println!(
                "{} outils disponibles (lecture seule) :",
                snapshot.tools.len()
            );
            for tool in &snapshot.tools {
                let kind = if tool.read_only {
                    "lecture"
                } else if tool.destructive {
                    "destructif"
                } else {
                    "action"
                };
                let title = tool.title.as_deref().unwrap_or("");
                println!("  - {:<28} [{:<9}] {}", tool.name, kind, title);
            }
        }
        Err(error) => {
            eprintln!("Échec du pont MCP Roblox Studio : {error}");
            std::process::exit(1);
        }
    }
}
