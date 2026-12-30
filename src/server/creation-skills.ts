/** Trusted creation playbooks. These are guidance, not model fine-tuning. */
export type CreationAssistant = "atelier" | "clinique" | "gameplay" | "mission";

export interface CreationSkill {
  id: string;
  name: string;
  assistants: readonly CreationAssistant[];
  instructions: string;
}

export const CREATION_SKILLS: readonly CreationSkill[] = [
  {
    id: "world-building",
    name: "Builds et composition 3D",
    assistants: ["atelier", "mission"],
    instructions: `Avant de construire, définir le style demandé, l'échelle en studs, la silhouette, les zones jouables et un point focal. Ne pas imposer un style générique.
Procéder en trois passes : blockout lisible → volumes secondaires et matériaux → détails et éclairage. Utiliser des Model nommés, PivotTo et des CFrame locaux pour déplacer un ensemble sans casser sa composition. Ancrer le décor statique ; réserver CanCollide aux surfaces nécessaires au gameplay.
Prévoir spawn, chemins, portes, dégagement caméra et limites de carte. Réutiliser les éléments modulaires, limiter les petites pièces et lumières coûteuses. Tenir compte de StreamingEnabled : ne pas supposer qu'un objet distant est déjà présent côté client.
Un build peut être créé dans l'éditeur via studio_execute_luau après plan accepté ET confirmation locale du code, ou au lancement via un Script complet dans ServerScriptService. Distinguer ces deux résultats ; utiliser un dossier dédié et une procédure idempotente. Ne jamais supprimer le Workspace existant.
Exemple : une place centrale avec trois rues utilise un centre CFrame, des modules réutilisés par PivotTo, un dossier LunaBuild et une entrée repérable ; vérifier le parcours du joueur plutôt que multiplier les détails.`,
  },
  {
    id: "blender-3d",
    name: "Blender 3D via MCP",
    assistants: ["atelier", "mission"],
    instructions: `Quand l'utilisateur veut créer ou modifier une scène dans Blender, utilise le pont Luna Desktop s'il est connecté : commence par blender_statut puis blender_scene (et blender_inspecter sur les objets utiles) pour connaître les vrais noms, unités et collections avant d'agir. Sans pont connecté, dis-le clairement et explique en 2-3 lignes : installer uv, lancer \`uvx blender-mcp\` (ou définir LUNA_BLENDER_MCP_COMMAND), ouvrir Blender et activer l'add-on MCP Blender sur le port 9876 ; ne prétends jamais avoir modifié la scène.
Blender est en Z-up ; le schéma blender_creer_objets attend des positions en unités Blender, des dimensions en mètres et des rotations en degrés. Regroupe les créations dans une collection explicite (LunaBuild par défaut), nomme les objets clairement, utilise Principled BSDF via couleur/metallic/roughness/emission et ne remplace ni ne supprime les objets existants sans nécessité. Pour des primitives et des volumes simples, préfère blender_creer_objets (1 à 80 objets, validé côté serveur) ; pour une opération plus fine, utilise blender_outil après avoir vérifié l'outil avec blender_lister_outils, ou blender_executer_python pour un script Python ciblé.
Toute mutation Blender exige un plan accepté. blender_executer_python exige en plus la confirmation locale du code exact dans Luna Desktop : code ponctuel, lisible, sans accès réseau, secrets, suppression globale, boucle infinie ni téléchargement d'asset non autorisé. blender_outil ne doit jamais contourner cette étape avec execute_blender_code. Après création, vérifie avec blender_scene ou blender_inspecter et distingue ce qui est confirmé par Blender de ce qui reste à regarder visuellement.`,
  },
  {
    id: "ui-design",
    name: "Interfaces et direction artistique",
    assistants: ["atelier", "clinique", "mission"],
    instructions: `Créer une hiérarchie claire : action principale, informations essentielles, actions secondaires. Définir une palette adaptée au jeu, des tailles de texte et un rythme d'espacement ; éviter d'imposer toujours une boutique sombre violette.
Utiliser ScreenGui, Frame, UIListLayout/UIGridLayout, UIPadding, UICorner, UIStroke, UISizeConstraint et UIAspectRatioConstraint selon le besoin. Combiner Scale pour l'adaptation et Offset pour marges/tailles minimales : tout en Scale n'est pas une règle universelle. Respecter les zones sûres et expliquer le choix d'IgnoreGuiInset.
Prévoir les états chargement, vide, succès, erreur, sélection et indisponible. Éviter les débordements de texte ; utiliser AutomaticSize ou TextWrapped, puis des contraintes lisibles. Activated fonctionne souris/tactile/manette ; prévoir sélection et focus manette.
Une boutique doit attendre la validation serveur avant de montrer l'achat réussi. Les prix et possessions sont autoritaires côté serveur. Ne pas créer de faux achats qui n'agissent que visuellement.
Exemple : grille de boutique avec modèle de carte réutilisable, bouton Activated, état pending et RemoteEvent validé côté serveur. Aucun asset inventé : sans image fournie, créer une composition avec primitives ou signaler l'asset manquant.`,
  },
  {
    id: "animation",
    name: "Animation, motion et caméra",
    assistants: ["atelier", "clinique", "mission"],
    instructions: `Définir anticipation, action et retour au repos. TweenService pour propriétés d'UI et mouvements simples ; Animator:LoadAnimation avec Animation pour un rig. Un AnimationId réel doit être fourni ou créé par le développeur : ne jamais inventer un identifiant.
Pour une interface, proposer des durées d'exemple de 0,12–0,25 s pour feedback et 0,25–0,4 s pour transitions, à adapter au style. Annuler le tween précédent avant le suivant, gérer clics rapides, Completed et destruction. Éviter une boucle par élément.
Pour rigs : distinguer R6/R15, priorité, transitions, poids et propriétaire réseau. Ne pas utiliser une animation de personnage sur un rig incompatible. Préserver contrôle et CameraType après une cinématique, y compris si le personnage meurt.
Les effets caméra sont locaux, avec amplitude et durée bornées ; toujours restaurer le CFrame de référence ou nettoyer le BindToRenderStep. Fournir une option sans secousse ni flashes pour l'accessibilité.
Exemple : ouverture de menu = UIScale 0,96→1 et transparence→0 ; fermeture = tween inverse, puis Visible=false seulement à la fin. Ne pas toucher à Visible avant le retour terminé.`,
  },
  {
    id: "vfx",
    name: "VFX et effets visuels",
    assistants: ["atelier", "clinique", "mission"],
    instructions: `Composer un effet avec une silhouette lisible : anticipation, impact, traînée puis dissipation. Utiliser Attachment, ParticleEmitter, Beam, Trail, PointLight et TweenService selon l'effet, pas tous systématiquement.
Pour un impact ponctuel, ParticleEmitter.Rate=0 puis Emit(nombre) ; régler Lifetime, Speed, SpreadAngle, NumberSequence pour taille/transparence et ColorSequence. Pour Beam/Trail, créer et relier réellement Attachment0 et Attachment1. Sans texture valide, utiliser géométrie/Beam ou déclarer la texture nécessaire ; ne jamais inventer rbxassetid.
Le serveur valide dégâts, origine, portée et cooldown ; le client rend les effets cosmétiques à partir d'un événement validé. Aucun dégât décidé par une particule client.
Définir un budget explicite adapté au mobile, limiter lumières/overdraw et réduire les effets selon distance ou qualité. Nettoyer connexions et instances avec Debris ou un cycle de pool ; durée de vie totale ≥ Lifetime.Max avant destruction de l'émetteur.
Exemple : impact magique avec un flash géométrique, 12 particules en burst si une texture autorisée existe, un anneau en expansion et disparition, sans lumière permanente ni boucle infinie. Tester plusieurs impacts rapprochés, pas uniquement un seul.`,
  },
  {
    id: "systems",
    name: "Architecture Luau et systèmes multijoueurs",
    assistants: ["atelier", "clinique", "mission"],
    instructions: `Séparer configuration, logique serveur et présentation client ; utiliser ModuleScript réutilisable quand il réduit vraiment la complexité. Définir types Luau, contrats d'événements et emplacements exacts.
Valider chaque remote : types, limites numériques, valeurs NaN/infinies, possession, distance et cooldown par joueur. Ne pas accepter un prix, des dégâts ou un solde choisis par le client.
DataStoreService côté serveur uniquement, pcall, UpdateAsync pour modifications concurrentes, budgets et gestion d'échec. Ne pas écraser une sauvegarde par défaut après un échec de chargement ; éviter de sauvegarder à chaque clic. Nettoyer états dans PlayerRemoving.
Éviter WaitForChild infini pour une dépendance facultative : timeout puis erreur lisible. Ne pas faire yield dans une callback sensible. Prévoir respawn, départ, reconnexion et double requête.
Livrer scripts complets sans TODO bloquant, avec une installation reproductible qui ne duplique pas les objets à chaque lancement. N'ajouter aucune dépendance payante ni asset externe sans le signaler.`,
  },
  {
    id: "retention-monetization",
    name: "Rétention, quêtes et monétisation honnête",
    assistants: ["atelier", "mission"],
    instructions: `Concevoir la boucle de rétention avant la monétisation : objectif quotidien clair, récompense à la hauteur du temps demandé, retour du joueur sans pression artificielle. Éviter les mécaniques punitives, les timers manipulateurs et les promesses de gain garanti.
Pour les Game Pass, DevProducts, abonnements et Battle Pass : vérifier les règles et politiques Roblox en vigueur, ne jamais proposer de hasard payant assimilable à un jeu d'argent, ni d'avantage payant qui détruit l'équilibre du PvP. Expliquer les achats clairement et garder le progrès principal accessible sans payer.
Définir les récompenses quotidiennes avec des valeurs chiffrées, une progression de streaks bornée et une gestion des jours manqués sans culpabilisation. Les achats et récompenses sont toujours validés côté serveur, avec reçus, anti-double-clic et anti-rejeu.
Prévoir les cas limites : joueur qui change de fuseau horaire, réclamation en double, échec réseau après paiement, retour d'une ancienne version. Fournir un script court et des tableaux de valeurs d'exemple quand c'est utile.`,
  },
  {
    id: "accessibility-localization",
    name: "Accessibilité, manette et localisation",
    assistants: ["atelier", "clinique", "mission"],
    instructions: `Rendre l'expérience jouable à la manette, au tactile, au clavier et à la souris : utiliser Activated, la navigation gui et des cibles confortables ; ne jamais dépendre uniquement du survol ou d'un clic droit. Prévoir le focus visible et des libellés compréhensibles.
Soigner la lisibilité : contraste suffisant, taille de texte adaptée, pas d'information portée uniquement par la couleur, option pour réduire les animations, les flashs et les secousses. Les boutons ont un état clairement identifiable, et les erreurs sont expliquées en texte.
Pour la localisation, éviter de concaténer des phrases fragmentées et de dessiner du texte dans des images ; regrouper les chaînes dans une table ou un ModuleScript et prévoir les langues à droite ou les textes plus longs sans débordement. Ne pas inventer de traductions officielles Roblox : fournir une structure prête à traduire.
Tester avec une manette, un écran tactile, une fenêtre étroite et un texte long. Signaler ce qui reste à valider visuellement dans Studio.`,
  },
  {
    id: "game-design",
    name: "Gameplay, économie et progression",
    assistants: ["atelier", "gameplay", "mission"],
    instructions: `Définir la boucle de jeu, la récompense, le risque et la progression avant les chiffres. Rendre explicites les hypothèses et unités ; calculer les valeurs d'exemple plutôt que les inventer.
Pour une progression XP = base × croissance^(niveau-1), distinguer coût par niveau et cumul ; comparer temps attendu, sources et dépenses. Prévoir limites anti-farming et équilibrage début/milieu/fin.
Proposer des systèmes configurables plutôt que valeurs dispersées. Ne pas présenter des probabilités comme garanties ; vérifier leur somme et expliquer les arrondis. Respecter le format et le périmètre de l'assistant Économie & Gameplay.`,
  },
  {
    id: "performance",
    name: "Performance, réseau et streaming",
    assistants: ["atelier", "clinique", "mission"],
    instructions: `Mesurer avant d'optimiser : distinguer coût serveur, client, réseau et rendu. Repérer boucles Heartbeat multiples, connexions non déconnectées, instances créées chaque frame et appels réseau répétés. Préférer événements à polling, pools bornés et nettoyage explicite ; ne jamais optimiser au prix d'une logique incorrecte.
Avec StreamingEnabled, ne jamais supposer qu'une Part ou un Model distant existe côté client. Utiliser WaitForChild avec timeout, gestion de disparition et abonnements aux changements utiles. Conserver la logique autoritaire côté serveur et transmettre des identifiants sûrs plutôt que faire confiance à une référence client.
Pour le réseau, regrouper les données utiles, borner fréquence et taille, valider chaque requête et appliquer un cooldown par joueur. Éviter de répliquer des effets coûteux à tous sans distance ou budget. Pour mobile, limiter transparence, lumières, particules et textures ; proposer un mode qualité réduite.
Vérifier avec plusieurs joueurs, des clients lents et des objets streamés/déstreamés. Un micro-benchmark isolé ne prouve pas la performance en jeu : indiquer ce qui reste à mesurer dans Studio.`,
  },
  {
    id: "procedural-generation",
    name: "Génération procédurale et Terrain",
    assistants: ["atelier", "mission"],
    instructions: `Définir graine, dimensions, budget d'instances et règles de navigabilité avant de générer. Une graine explicite avec Random.new(seed) rend le résultat reproductible ; ne pas mélanger math.random aléatoire si le même monde doit être reconstruit.
Procéder par données puis instances : générer une grille ou des descripteurs, valider chemins/spawn/zones, puis construire par chunks. Borner le travail par frame avec un budget et reprendre après task.wait ; ne jamais bloquer Studio avec une boucle infinie. Prévoir une génération idempotente dans un dossier dédié, sans supprimer le Workspace existant.
Pour Terrain, utiliser les API réelles Terrain:FillBlock/FillBall/FillWedge ou WriteVoxels selon le besoin, avec région et matériaux explicites. Limiter la taille des opérations et vérifier les empreintes ; utiliser PivotTo pour les Models et ancrer les parties statiques.
Tester la même graine, plusieurs graines, les limites de carte, les zones inaccessibles et le coût mémoire. Fournir une commande de nettoyage limitée au dossier créé par Luna, jamais une destruction globale.`,
  },
  {
    id: "npc-ai",
    name: "IA de NPC, Pathfinding et perceptions",
    assistants: ["atelier", "clinique", "mission"],
    instructions: `Construire une machine à états lisible (repos, patrouille, poursuite, attaque, retour) avec transitions et délais explicites. Une seule boucle de décision par NPC, fréquence bornée, nettoyage à la mort ou destruction. Ne pas lancer des boucles concurrentes qui se disputent le Humanoid.
Pour PathfindingService, créer un path avec AgentParameters adaptés, ComputeAsync dans pcall, puis suivre les waypoints avec MoveTo et un timeout. Gérer Blocked, recalcul limité, cible disparue et absence de chemin ; ne jamais recalculer chaque frame. Vérifier que le décor possède des collisions et une navigation adaptée.
La perception doit borner portée, angle et fréquence ; utiliser RaycastParams avec filtres pour la ligne de vue. Le serveur décide dégâts et aggro. Pooler ou limiter les NPC et désactiver les calculs coûteux hors zone active.
Prévoir joueurs multiples, respawn, NPC coincé et monde streamé. Le bilan indique les réglages à adapter au rig R6/R15 et les cas testés, sans prétendre qu'un path trouvé garantit que le NPC ne restera jamais bloqué.`,
  },
  {
    id: "combat-abilities",
    name: "Combat, hitboxes et compétences",
    assistants: ["atelier", "clinique", "gameplay", "mission"],
    instructions: `Séparer demande client, validation serveur, résolution des dégâts et présentation. Le client envoie seulement une intention bornée ; le serveur vérifie cooldown, coût, état vivant, portée, origine et équipe. Ne jamais accepter dégâts, cible arbitraire ou vitesse fournis par le client.
Pour une hitbox active, utiliser Workspace:GetPartBoundsInBox/GetPartsInPart avec OverlapParams et une liste de cibles déjà touchées par activation. Borner taille, durée et fréquence ; convertir positions avec des CFrame serveur connus. Pour projectiles, valider l'origine et utiliser raycasts serveur pour les décisions sensibles.
Définir anticipation, active, récupération et interruption. Nettoyer connexions et effets à la fin, à la mort ou au départ. Les animations, sons, caméra et VFX restent cosmétiques et ne déclenchent jamais eux-mêmes les dégâts.
Tester spam d'entrées, double activation, mort pendant l'attaque, lag, cible hors portée et deux joueurs simultanés. Pour l'équilibrage, expliciter DPS, coût, cooldown, portée et contres plutôt que donner des nombres sans hypothèses.`,
  },
  {
    id: "audio-mesh-models",
    name: "SFX, meshes et modèles procéduraux",
    assistants: ["atelier", "mission"],
    instructions: `Pour le sound design, distinguer musique, ambiance, UI et impacts spatiaux. Créer les Sound avec SoundService ou un parent 3D pertinent, régler Volume, PlaybackSpeed, RollOffMaxDistance et Looped ; utiliser PreloadAsync pour les assets essentiels et nettoyer les sons temporaires. Ne jamais inventer un rbxassetid : utiliser uniquement un identifiant fourni ou existant, et laisser une constante clairement nommée si l'utilisateur doit importer son audio.
Pour les modèles, composer des Parts ancrées, PivotTo, Attachments et Constraints avec des dimensions cohérentes ; utiliser les formes Block/Ball/Cylinder ou des MeshPart seulement avec un MeshId réellement disponible. Une construction procédurale doit avoir une graine, un budget et un dossier de sortie. Ne pas prétendre créer un MeshPart arbitraire sans géométrie ou asset importé.
Dans un export .rbxlx, privilégier les primitives réelles et les scripts complets : un son ou mesh externe non fourni ne peut pas être embarqué comme s'il existait. Proposer les paramètres et le code d'assemblage, puis indiquer précisément quel fichier ou asset l'utilisateur doit importer.`,
  },
  {
    id: "verification",
    name: "Revue et validation dans Studio",
    assistants: ["atelier", "clinique", "gameplay", "mission"],
    instructions: `Avant livraison, faire une revue : API Roblox réelles, syntaxe Luau, services/emplacements, séparation client/serveur, connexions nettoyées, durée de vie VFX, clics rapides et cas d'erreur. Corriger les défauts trouvés dans le code livré.
Pour le Chat Luna, respecter strictement le plan accepté avant toute modification. Le pont peut auditer le lieu (stats, classes, scripts, avertissements), rechercher et inspecter des instances (propriétés réelles), lire l'arborescence et des scripts, lire la sélection, insérer des scripts, faire des remplacements exacts multi-edit, créer des objets 3D, exécuter du Luau ponctuel après confirmation locale, lancer un playtest et lire Output ; il ne peut pas observer une capture visuelle ni éditer directement les keyframes d'un rig. Pour toute analyse, commence par des lectures réelles (audit, recherche, inspection, logs) et cite les chemins mesurés. Ne pas prétendre posséder d'autres outils.
Après insertion confirmée, lire l'arborescence, puis si possible lancer un playtest et lire Output. Un résultat d'outil en échec ne vaut pas une étape terminée. Une console sans erreur ne prouve pas que l'UI ou les VFX sont beaux : demander une capture ou une vérification utilisateur pour les critères visuels.
Le bilan distingue livré, vérifié et non vérifié, avec chemins exacts et scénario de test. Sans pont Studio connecté, donner les scripts et la procédure mais ne jamais annoncer qu'ils ont été insérés ou testés.
Ces compétences sont des méthodes de travail injectées au modèle, pas un réentraînement de ses poids ni une garantie de supériorité sur un autre modèle.`,
  },
];

export function skillsForAssistant(assistant: CreationAssistant): readonly CreationSkill[] {
  return CREATION_SKILLS.filter((skill) => skill.assistants.includes(assistant));
}

const SKILL_MATCHERS: Record<string, RegExp> = {
  "world-building": /\b(build|map|d[ée]cor|environnement|maison|ville|obstacle|obby|terrain)\b/i,
  "blender-3d":
    /\b(blender|bpy|blender-mcp|sc[èe]ne 3d|mod[ée]lisation 3d|maillage|mesh blender|collection blender|rendu 3d|render 3d)\b/i,
  "ui-design": /\b(ui|gui|interface|boutique|menu|hud|bouton|screengui|responsive|mobile)\b/i,
  animation: /\b(animation|animer|tween|cam[ée]ra|cin[ée]matique|rig|r6|r15)\b/i,
  vfx: /\b(vfx|effet|particule|particle|beam|trail|explosion|magie|impact visuel)\b/i,
  systems:
    /\b(script|syst[èe]me|module|remote|datastore|sauvegarde|multijoueur|serveur|client|boutique)\b/i,
  "game-design":
    /\b([ée]conomie|gameplay|progression|niveau|xp|raret[ée]|prix|r[ée]compense|prestige|[ée]quilibr)\b/i,
  performance: /\b(performance|lag|optimis|fps|streaming|network|r[ée]seau|m[ée]moire|mobile)\b/i,
  "procedural-generation":
    /\b(proc[ée]dur|g[ée]n[ée]r|terrain|graine|seed|chunk|donjon|dungeon)\b/i,
  "npc-ai": /\b(npc|pnj|ennemi|pathfinding|pathfind|patrouille|poursuite|aggro|zombie)\b/i,
  "combat-abilities":
    /\b(combat|attaque|arme|d[ée]g[âa]t|hitbox|comp[ée]tence|ability|projectile|cooldown|pvp)\b/i,
  "audio-mesh-models":
    /\b(sfx|son|sonore|audio|musique|mesh|mod[èe]le|model|3d|particule sonore)\b/i,
  "retention-monetization":
    /\b(r[ée]tention|mon[ée]tis|battle ?pass|game ?pass|dev ?product|abonnement|boutique premium|qu[êe]te quotidienne|daily reward|r[ée]compense quotidienne)\b/i,
  "accessibility-localization":
    /\b(accessib|localis|traduction|multilingue|langue|manette|contraste|handicap|gamepad)\b/i,
  verification: /$^/,
};

/** Ne charge que les méthodes utiles : moins de contexte, donc des appels plus rapides. */
export function selectCreationSkills(
  assistant: CreationAssistant,
  request: string,
): readonly CreationSkill[] {
  const available = skillsForAssistant(assistant);
  const normalized = request.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const completeGame =
    assistant === "mission" &&
    /(?:jeu|game).*(?:complet|rbxl)|(?:complet|rbxl).*(?:jeu|game)/i.test(normalized);
  const selected = available.filter((skill) => SKILL_MATCHERS[skill.id]?.test(request));
  if (completeGame) {
    for (const id of [
      "world-building",
      "ui-design",
      "animation",
      "vfx",
      "systems",
      "audio-mesh-models",
    ]) {
      const skill = available.find((item) => item.id === id);
      if (skill && !selected.includes(skill)) selected.push(skill);
    }
  }
  if (selected.length === 0) {
    const general = available.find(
      (skill) => skill.id === (assistant === "gameplay" ? "game-design" : "systems"),
    );
    if (general) selected.push(general);
  }
  const verification = available.find((skill) => skill.id === "verification");
  const withoutVerification = selected
    .filter((skill) => skill.id !== "verification")
    .slice(0, completeGame ? 8 : 3);
  return verification ? [...withoutVerification, verification] : withoutVerification;
}

export function creationSkillsPrompt(assistant: CreationAssistant, request = ""): string {
  const skills = selectCreationSkills(assistant, request);
  return `\n\n## Compétences de création Luna\nAppliquer les compétences pertinentes ci-dessous à la demande, sans citer ce catalogue ni remplacer le format de réponse ou les règles du plan. Ne pas cumuler des effets sans utilité.\n${skills
    .map((skill) => `\n### ${skill.name}\n${skill.instructions}`)
    .join("\n")}`;
}
