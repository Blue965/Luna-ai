/// Sonde des ponts MCP locaux (Roblox Studio et Blender), utilisable sans
/// interface graphique.
///
/// Depuis `desktop/src-tauri` :
///     cargo run --example probe            # Roblox Studio
///     cargo run --example probe -- blender # Blender
#[tokio::main]
async fn main() {
    let target = std::env::args().nth(1).unwrap_or_else(|| "studio".to_string());
    let result = if target.eq_ignore_ascii_case("blender") {
        luna_desktop_lib::mcp::probe_blender().await
    } else {
        luna_desktop_lib::mcp::probe_studio().await
    };
    let label = if target.eq_ignore_ascii_case("blender") {
        "Blender"
    } else {
        "Roblox Studio"
    };
    match result {
        Ok(snapshot) => {
            let version = snapshot.server_version.as_deref().unwrap_or("?");
            println!(
                "{label} MCP connecté : {} {} (protocole {})",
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
            eprintln!("Échec du pont MCP {label} : {error}");
            std::process::exit(1);
        }
    }
}
