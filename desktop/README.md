# Luna Desktop (v0.4.2 — expérience dédiée + ponts MCP Studio & Blender)

Application Windows **Rust + Tauri 2** qui ouvre l'expérience dédiée
**Luna Desktop** (`https://luna-studio-ai.vercel.app/desktop`) dans une fenêtre
native et la relie aux serveurs **MCP locaux de Roblox Studio et de Blender**.

## Ce que fait l'application

- la fenêtre Tauri charge l'expérience dédiée `https://luna-studio-ai.vercel.app/desktop` :
  sidebar type Claude Desktop (nouvelle conversation, historique groupé par
  date, suppression), chat Luna, créations, atelier, clinique et paramètres,
  dans le thème Luna sombre violet/cyan ;
- comme la page reste servie par le site Luna, elle partage le même compte
  Clerk et la même session que le web : connexion Clerk (Google, Discord,
  e-mail) ou bouton officiel **Continuer avec Roblox** (OAuth + PKCE) ;
- un widget **Luna Desktop** en bas à droite sonde les ponts MCP locaux
  (`StudioMCP` pour Roblox Studio, `blender-mcp` pour Blender) et les connecte
  à la session Luna de l'utilisateur. Un seul cœur du pont peut fonctionner :
  Studio seul, Blender seul, ou les deux ;
- le pont desktop joue le rôle d'un transport plugin : il envoie le heartbeat
  (`/api/public/poll`), reçoit les commandes du chat Luna, les exécute dans
  Studio via les outils MCP locaux (`search_game_tree`, `script_read`,
  `multi_edit`, `execute_luau`, `start_stop_play`, etc.) et renvoie les
  résultats + la console (`/api/public/result`, logs) ;
- les commandes de mutation Studio et Blender du chat restent protégées par
  les plans acceptés côté serveur ; `execute_luau` (Studio) et l'exécution
  Python libre dans Blender affichent toujours le **code exact** dans le widget
  avec **Autoriser et exécuter / Refuser**, et enregistrent un reçu persistant
  anti-rejeu avant toute exécution ;
- côté Blender, le chat dispose d'outils en lecture seule (`blender_statut`,
  `blender_scene`, `blender_inspecter`, `blender_lister_outils`), d'une
  création d'objets validée par schéma (`blender_creer_objets`), d'un appel
  d'outil MCP générique après plan (`blender_outil`, qui refuse
  `execute_blender_code*`) et de `blender_executer_python` pour le code Python
  libre après plan + confirmation locale ;
- si l'ancien plugin Lua `LunaStudio.lua` sonde le même code de jumelage,
  Luna Desktop a priorité et le serveur refuse le plugin pour éviter toute
  double exécution ;
- aucune clé API ni secret n'est embarqué dans l'application ; l'IA et les
  modèles restent côté serveur Luna ;
- l'origine distante autorisée par l'ACL Tauri est uniquement
  `https://luna-studio-ai.vercel.app/*`, avec les commandes locales
  `app_info`, `studio_probe`, `studio_call_tool`, `blender_probe` et
  `blender_call_tool`.

La connexion au compte se fait directement dans l'écran d'accueil de Luna
Desktop : bouton Roblox ou formulaire Clerk intégré. La session est ensuite
conservée par WebView2.

## Prérequis

- Windows 10/11 avec **WebView2** (déjà présent sur Windows 11) ;
- la dernière version de **Roblox Studio** ;
- Roblox Studio ouvert avec un lieu chargé ;
- dans Studio : **Assistant → … → Manage MCP Servers → Enable Studio as MCP server** ;
- pour Blender (optionnel) : [uv](https://docs.astral.sh/uv/) installé, Blender
  ouvert avec l'add-on **Blender MCP** activé sur le port **9876**, et le
  serveur MCP lancé par le pont desktop via `uvx blender-mcp` (ou
  `uvx mcp-for-blender`, ou la commande définie ci-dessous).

Roblox Studio n'est pas officiellement disponible sur Linux ; le pont cible
Windows (macOS est prévu dans le code de résolution du lanceur).

## Télécharger / lancer

Version compilée Windows (GitHub Releases) :

<https://github.com/Blue965/Luna-ai/releases/download/desktop-v0.4.2/Luna-Desktop-0.4.2-windows-x64.exe>

Depuis la racine du dépôt :

```powershell
cargo run --manifest-path desktop/src-tauri/Cargo.toml
```

Pour reconstruire l'exécutable release :

```powershell
cargo build --release --manifest-path desktop/src-tauri/Cargo.toml
```

Le binaire est produit dans `desktop/src-tauri/target/release/luna-desktop.exe`.

Pour tester uniquement les ponts MCP en ligne de commande (sans interface) :

```powershell
cargo run --manifest-path desktop/src-tauri/Cargo.toml --example probe
cargo run --manifest-path desktop/src-tauri/Cargo.toml --example probe -- blender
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

Pour Blender, le lanceur du serveur MCP est résolu dans cet ordre :

1. variable d'environnement `LUNA_BLENDER_MCP_PATH` (chemin d'un exécutable) ;
2. variable d'environnement `LUNA_BLENDER_MCP_COMMAND` (ligne de commande,
   guillemets acceptés, ex. `uvx blender-mcp` ou `uvx mcp-for-blender`) ;
3. exécutable `blender-mcp` trouvé dans le `PATH` ;
4. `uvx blender-mcp` si `uvx` est dans le `PATH` ;
5. `uv tool run blender-mcp` si `uv` est dans le `PATH`.

Les sessions MCP Studio et Blender sont persistantes et séparées. La sonde
`blender_probe` n'exécute aucun outil : elle envoie uniquement `initialize` et
`tools/list`. Un appel d'outil Blender échoue sans être rejoué si le transport
se coupe, pour éviter tout doublon d'effet de bord.

## Structure

```text
desktop/
├── ui/                     # écran HTML local de secours (Tauri frontendDist)
├── src-tauri/
│   ├── Cargo.toml
│   ├── build.rs            # manifeste ACL app_info / studio_* / blender_*
│   ├── tauri.conf.json     # fenêtre Tauri pointant vers /desktop
│   ├── capabilities/default.json # origine Luna distante + permissions
│   ├── examples/probe.rs   # test CLI des ponts MCP (studio | blender)
│   └── src/
│       ├── main.rs
│       ├── lib.rs          # commandes Tauri studio_* / blender_* / app_info
│       └── mcp.rs          # client MCP stdio persistant Studio + Blender
│
src/lib/desktop-bridge.ts               # détection Tauri + invoke côté site
src/lib/desktop-studio-bridge.ts        # pont polling/commandes/confirmations Luau + Python
src/lib/blender-rules.ts                # outils MCP Blender interdits au détournement
src/lib/blender-tool-validation.ts      # schémas Zod Blender
src/components/luna/desktop-studio-widget.tsx # widget MCP Studio + Blender (Tauri only)
```
