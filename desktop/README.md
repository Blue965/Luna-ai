# Luna Desktop (v0.2.0 — chat Luna + pont MCP Roblox Studio)

Application Windows **Rust + Tauri 2** qui ouvre le vrai site Luna dans une
fenêtre native et le relie au serveur **MCP local de Roblox Studio**.

## Ce que fait l'application

- la fenêtre Tauri charge l'application Luna complète
  (`https://luna-studio-ai.vercel.app`) : chat, agent, plans, modèles,
  historique et compte Luna existant ;
- un widget **Luna Desktop** en bas à droite lance le pont `StudioMCP` local de
  Roblox Studio, fait le handshake MCP (`initialize`), lit les outils avec
  `tools/list` et affiche l'état de connexion + les 50 outils ;
- le pont est toujours **en lecture seule** : aucun `tools/call` n'est envoyé,
  aucun outil n'est exécuté dans Studio ;
- aucune clé API ni secret n'est embarqué dans l'application ; l'IA et les
  modèles restent côté serveur Luna ;
- l'origine distante autorisée par l'ACL Tauri est uniquement
  `https://luna-studio-ai.vercel.app/*`, pour deux commandes locales en lecture
  seule (`app_info` et `studio_probe`).

La connexion au compte se fait via la fenêtre Clerk intégrée (Google, Discord
ou e-mail/mot de passe), comme sur le site. La session est ensuite conservée par
WebView2. L'échange de jeton avec le navigateur système pour éviter toute
connexion au premier lancement viendra dans une étape suivante.

## Prérequis

- Windows 10/11 avec **WebView2** (déjà présent sur Windows 11) ;
- la dernière version de **Roblox Studio** ;
- Roblox Studio ouvert avec un lieu chargé ;
- dans Studio : **Assistant → … → Manage MCP Servers → Enable Studio as MCP server**.

Roblox Studio n'est pas officiellement disponible sur Linux ; le pont cible
Windows (macOS est prévu dans le code de résolution du lanceur).

## Télécharger / lancer

Version compilée Windows (GitHub Releases) :

<https://github.com/Blue965/Luna-ai/releases/download/desktop-v0.2.0/Luna-Desktop-0.2.0-windows-x64.exe>

Depuis la racine du dépôt :

```powershell
cargo run --manifest-path desktop/src-tauri/Cargo.toml
```

Pour reconstruire l'exécutable release :

```powershell
cargo build --release --manifest-path desktop/src-tauri/Cargo.toml
```

Le binaire est produit dans `desktop/src-tauri/target/release/luna-desktop.exe`.

Pour tester uniquement le pont MCP en ligne de commande (sans interface) :

```powershell
cargo run --manifest-path desktop/src-tauri/Cargo.toml --example probe
```

Pour vérifier le backend Rust :

```powershell
cargo test --manifest-path desktop/src-tauri/Cargo.toml
```

## Comment le lanceur MCP est trouvé

L'app résout directement `StudioMCP.exe` (sans passer par une fenêtre de
console `cmd.exe`) :

1. variable d'environnement `LUNA_STUDIO_MCP_PATH` si définie ;
2. sous Windows : valeur `ContentFolder` de
   `HKCU\Software\Roblox\RobloxStudio` → `StudioMCP.exe` du même dossier ;
3. secours : dossier `%LOCALAPPDATA%\Roblox\Versions\version-*\StudioMCP.exe`
   le plus récent ;
4. sous macOS : `/Applications/RobloxStudio.app/Contents/MacOS/StudioMCP`.

## Structure

```text
desktop/
├── ui/                     # écran HTML local de secours (Tauri frontendDist)
└── src-tauri/
    ├── Cargo.toml
    ├── build.rs            # manifeste ACL des commandes app_info / studio_probe
    ├── tauri.conf.json     # fenêtre Tauri pointant vers l'app Luna
    ├── capabilities/default.json # origine Luna distante + permissions
    ├── examples/probe.rs   # test CLI du pont MCP
    └── src/
        ├── main.rs
        ├── lib.rs          # commandes Tauri studio_probe / app_info
        └── mcp.rs          # client MCP stdio (JSON-RPC 2.0)

src/lib/desktop-bridge.ts               # détection Tauri + invoke côté site
src/components/luna/desktop-studio-widget.tsx # widget Studio MCP (Tauri only)
```

## Sécurité

- transport **stdio local** uniquement : aucun port réseau n'est ouvert par le
  pont MCP ;
- l'ACL Tauri n'autorise que `app_info` et `studio_probe` pour l'origine Luna,
  et ces commandes sont en lecture seule ;
- seule la liste des outils est lue ; aucune action n'est envoyée à Studio ;
- les métadonnées des outils sont affichées via React (pas de HTML injecté) ;
- aucun secret, aucune clé API et aucun jeton n'est écrit dans le dépôt.

## Suite prévue

1. session MCP persistante + premier `tools/call` pour exécuter les plans Luna
   acceptés dans Studio (avec confirmation locale pour les actions sensibles) ;
2. authentification automatique via le navigateur système + jeton appareil dans
   le gestionnaire d'identifiants Windows (même compte Luna, pas de compte
   séparé) ;
3. conservation de l'ancien plugin pour les utilisateurs du site uniquement.
