# Luna Desktop (v0.4.6)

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
- l'ancien plugin Lua `LunaStudio.lua` a été retiré : Luna Desktop est le
  seul transport accepté pour piloter Roblox Studio et Blender ;
- aucune clé API ni secret n'est embarqué dans l'application ; l'IA et les
  modèles restent côté serveur Luna, sauf les modèles de l'abonnement ChatGPT
  décrits ci-dessous dont l'inférence est faite localement ;
- l'origine distante autorisée par l'ACL Tauri est uniquement
  `https://luna-studio-ai.vercel.app/*`, avec les commandes locales
  `app_info`, `studio_probe`, `studio_call_tool`, `blender_probe`,
  `blender_call_tool`, `screen_capture` et les commandes `chatgpt_*` ;
- l'outil `screen_capture` prend une capture d'écran locale (fenêtre de jeu
  Roblox, Roblox Studio ou écran principal) encodée en PNG et l'affiche dans
  la réponse ; le chat accepte aussi les fichiers texte/code et les images
  joints, ainsi qu'un sélecteur d'effort de réflexion Rapide / Équilibré /
  Approfondi.

## Sign in with ChatGPT (sans clé API)

Dans **Paramètres → Fournisseurs IA**, la carte « Utiliser ton abonnement
ChatGPT » permet de connecter un compte ChatGPT (ChatGPT Plus/Pro ou crédits
ChatGPT) sans clé API :

- bouton **Continue with ChatGPT** : ouvre le navigateur système vers
  l'autorisation OpenAI avec PKCE S256, `state` et `nonce` à usage unique, puis
  reçoit le retour sur une boucle locale `127.0.0.1` (`/auth/callback`) ;
- l'identité est vérifiée localement avec les clés JWKS RS256 d'OpenAI
  (`issuer` et `nonce` contrôlés) ;
- les jetons (accès, rafraîchissement, identité) sont stockés uniquement dans
  le dossier de données de l'application (`chatgpt-auth.json`, permissions
  restreintes), jamais dans le navigateur ni envoyés au serveur Luna ;
- les modèles éligibles de l'abonnement sont chargés via `GET /v1/models`
  (`visibility: "list"`) et apparaissent dans la palette sous « Mon abonnement
  ChatGPT » (`chatgpt/<slug>`) ;
- les requêtes sont envoyées localement à `POST /v1/responses` avec
  `store: false` et `stream: true` ; le serveur Luna ne reçoit que l'état du
  tour et le texte produit pour exécuter les outils et gérer les crédits ;
- l'usage de l'abonnement se suit sur
  <https://chatgpt.com/settings/usage> (**Manage usage**). En cas de limite
  d'usage, Luna propose **Manage usage** en action principale et de continuer
  avec les crédits Luna en option secondaire ;
- plusieurs comptes peuvent être enregistrés ; un compte actif peut être
  changé, reconnecté ou déconnecté (révocation du jeton de rafraîchissement).

Cette intégration ne fonctionne que dans Luna Desktop et pour le chat Luna.
Les autres assistants (Atelier, Clinique, Gameplay) affichent une erreur claire
si un modèle `chatgpt/…` est sélectionné ; la version web et BYOK restent
disponibles comme avant.

## Licence

Luna et Luna Desktop sont distribués sous licence MIT : voir
[`LICENSE`](../LICENSE) à la racine du dépôt.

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

<https://github.com/Blue965/Luna-ai/releases/download/desktop-v0.4.6/Luna-Desktop-0.4.6-windows-x64.exe>

Pour publier une nouvelle version, joindre le build Windows à la release
`desktop-v<VERSION>` sous le nom `Luna-Desktop-<VERSION>-windows-x64.exe`.
Avant de changer le téléchargement proposé sur le site, lancer depuis la racine :

```powershell
.\desktop\verify-release.ps1 -Version 0.4.6 -Promote
```

Le script vérifie la version Windows du binaire local, télécharge le fichier
public sans authentification et compare les deux empreintes SHA-256. Il met
à jour `src/lib/desktop-release.json` uniquement si tout correspond. Sans
`-Promote`, il vérifie la release sans modifier le site.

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
│   ├── build.rs            # manifeste ACL app_info / studio_* / blender_* / chatgpt_*
│   ├── tauri.conf.json     # fenêtre Tauri pointant vers /desktop
│   ├── capabilities/default.json # origine Luna distante + permissions
│   ├── examples/probe.rs   # test CLI des ponts MCP (studio | blender)
│   └── src/
│       ├── main.rs
│       ├── lib.rs          # commandes Tauri studio_* / blender_* / app_info / chatgpt_*
│       ├── mcp.rs          # client MCP stdio persistant Studio + Blender
│       └── siwc.rs         # Sign in with ChatGPT : OAuth local, jetons, modèles, Responses API
│
src/lib/desktop-bridge.ts               # détection Tauri + invoke côté site
src/lib/desktop-chatgpt.ts              # appels Tauri Sign in with ChatGPT
src/lib/chatgpt-models.ts               # identifiants chatgpt/<slug> et cache catalogue
src/lib/desktop-studio-bridge.ts        # pont polling/commandes/confirmations Luau + Python
src/lib/blender-rules.ts                # outils MCP Blender interdits au détournement
src/lib/blender-tool-validation.ts      # schémas Zod Blender
src/components/luna/chatgpt-plan-card.tsx # carte de connexion ChatGPT + modale d'accueil
src/components/luna/desktop-studio-widget.tsx # widget MCP Studio + Blender (Tauri only)
```
