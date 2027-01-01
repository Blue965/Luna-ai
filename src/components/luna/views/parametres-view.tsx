
/**
 * Paramètres — profil Roblox associé, informations du compte,
 * préférences d'interface, utilisation, déconnexion et suppression du compte.
 */
import { apiFetch } from "@/lib/api-client";
import { useClerk } from "@clerk/tanstack-react-start";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BrainCircuit,
  Check,
  Loader2,
  LogOut,
  Plus,
  Settings,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { UserAvatar } from "@/components/luna/user-avatar";
import { DemoBadge } from "@/components/luna/demo-badge";
import { ProvidersSettings } from "@/components/luna/providers-settings";
import { DesktopAppearanceCard, isDesktopAppearanceContext } from "@/components/luna/desktop-appearance-card";
import { useLunaStore } from "@/hooks/use-luna-store";
import { toast } from "sonner";
import { AVATAR_COLORS, preferencesSchema, profileUpdateSchema } from "@/lib/validation";
import {
  LUNA_LESSON_MAX_LENGTH,
  LUNA_MAX_LESSONS,
  type LunaLearning,
  type ScriptFocus,
  type ScriptLevel,
  type ScriptType,
  type UserPreferences,
  type UserStats,
} from "@/lib/types";

export function ParametresView() {
  const { signOut } = useClerk();
  const user = useLunaStore((s) => s.user);
  const setUser = useLunaStore((s) => s.setUser);
  const setView = useLunaStore((s) => s.setView);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [lessonInput, setLessonInput] = useState("");
  const [learningBusy, setLearningBusy] = useState<string | null>(null);
  const initializedUserId = useRef<string | null>(null);

  // Édition du profil personnalisé (pseudo, bio, couleur d'avatar).
  const [pseudoInput, setPseudoInput] = useState("");
  const [bioInput, setBioInput] = useState("");
  const [colorInput, setColorInput] = useState<string>("violet");
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    if (!user) {
      initializedUserId.current = null;
      return;
    }
    if (initializedUserId.current !== user.id) {
      initializedUserId.current = user.id;
      setPreferences(user.preferences);
      setPseudoInput(user.username);
      setBioInput(user.bio ?? "");
      setColorInput(user.avatarColor ?? "violet");
      void (async () => {
        try {
          const response = await apiFetch("/api/stats");
          if (response.ok) setStats((await response.json()) as UserStats);
        } catch {
          setStats(null);
        }
      })();
    } else {
      // Synchronise uniquement les préférences (ex. apprentissage) sans
      // écraser une édition de profil en cours.
      setPreferences(user.preferences);
    }
  }, [user]);

  const savePreferences = useCallback(
    async (next: UserPreferences) => {
      const parsed = preferencesSchema.safeParse(next);
      if (!parsed.success || !user) return;
      setPreferences(next);
      setSaving(true);
      try {
        const response = await apiFetch("/api/user/preferences", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(parsed.data),
        });
        const data = (await response.json().catch(() => null)) as {
          preferences?: UserPreferences;
        } | null;
        if (!response.ok) {
          toast.error("Impossible d'enregistrer les préférences.");
          return;
        }
        setUser({ ...user, preferences: data?.preferences ?? next });
        setSavedFlash(true);
        setTimeout(() => setSavedFlash(false), 1500);
      } finally {
        setSaving(false);
      }
    },
    [user, setUser]
  );

  const applyLearning = useCallback(
    (updated: LunaLearning) => {
      setPreferences((prev) => (prev ? { ...prev, lunaLearning: updated } : prev));
      const latest = useLunaStore.getState().user;
      if (latest) {
        setUser({
          ...latest,
          preferences: { ...latest.preferences, lunaLearning: updated },
        });
      }
    },
    [setUser]
  );

  const runLearningAction = useCallback(
    async (payload: Record<string, unknown>, busyKey: string): Promise<LunaLearning | null> => {
      setLearningBusy(busyKey);
      try {
        const response = await apiFetch("/api/user/learning", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = (await response.json().catch(() => null)) as {
          learning?: LunaLearning;
          error?: string;
        } | null;
        if (!response.ok || !data?.learning) {
          toast.error(data?.error ?? "Impossible de mettre à jour l'apprentissage.");
          return null;
        }
        applyLearning(data.learning);
        return data.learning;
      } catch {
        toast.error("Erreur réseau pendant l'apprentissage.");
        return null;
      } finally {
        setLearningBusy(null);
      }
    },
    [applyLearning]
  );

  const learning: LunaLearning = preferences?.lunaLearning ?? {
    lessons: [],
    useful: 0,
    notUseful: 0,
  };

  const addLesson = async (rawText: string) => {
    const text = rawText.trim();
    if (text.length < 3) {
      toast.error("Écris une consigne d'au moins 3 caractères.");
      return;
    }
    const before = learning.lessons.length;
    const updated = await runLearningAction({ action: "teach", text }, "add");
    if (!updated) return;
    setLessonInput("");
    toast.success(
      updated.lessons.length > before
        ? "Luna a appris cette consigne."
        : "Luna connaît déjà cette consigne."
    );
  };

  const removeLesson = async (id: string) => {
    const updated = await runLearningAction({ action: "remove", id }, `remove:${id}`);
    if (updated) toast.success("Consigne oubliée.");
  };

  const logout = async () => {
    try {
      await signOut({ redirectUrl: "/" });
      useLunaStore.getState().setUser(null);
    } catch {
      toast.error("Échec de la déconnexion.");
    }
  };

  const deleteAccount = async () => {
    setDeleting(true);
    try {
      const response = await apiFetch("/api/user/account", { method: "DELETE" });
      if (!response.ok) {
        toast.error("La suppression a échoué. Réessaie.");
        return;
      }
      toast.success("Compte et données supprimés. À bientôt !");
      await signOut({ redirectUrl: "/" });
      useLunaStore.getState().setUser(null);
    } catch {
      toast.error("Erreur réseau pendant la suppression.");
    } finally {
      setDeleting(false);
    }
  };

  if (!user || !preferences) {
    return (
      <div className="flex min-h-[50dvh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-violet-500" aria-label="Chargement" />
      </div>
    );
  }

  const profileDirty =
    pseudoInput !== user.username || bioInput !== (user.bio ?? "") || colorInput !== (user.avatarColor ?? "violet");

  const saveProfile = async () => {
    const parsed = profileUpdateSchema.safeParse({
      pseudo: pseudoInput !== user.username ? pseudoInput : undefined,
      bio: bioInput,
      avatarColor: colorInput !== (user.avatarColor ?? "violet") ? colorInput : undefined,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Profil invalide.");
      return;
    }
    setSavingProfile(true);
    try {
      const response = await apiFetch("/api/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = (await response.json().catch(() => null)) as
        | { error?: string; profile?: typeof user }
        | null;
      if (!response.ok || !data?.profile) {
        toast.error(data?.error ?? "La mise à jour du profil a échoué.");
        return;
      }
      setUser({ ...user, ...data.profile });
      setPseudoInput(data.profile.username);
      toast.success("Profil mis à jour.");
    } catch {
      toast.error("Erreur réseau pendant la mise à jour du profil.");
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-5 py-8 sm:px-8">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-700/70 bg-zinc-900">
          <Settings className="h-5 w-5 text-zinc-300" aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-50">Paramètres</h1>
          <p className="text-[13px] text-zinc-400">Profil, préférences et gestion du compte.</p>
        </div>
      </div>

      {/* Profil */}
      <section aria-labelledby="profile-heading" className="mt-8 rounded-xl border border-zinc-800 bg-zinc-925 p-5">
        <h2 id="profile-heading" className="flex items-center gap-2 text-[15px] font-semibold text-zinc-100">
          <UserRound className="h-4 w-4 text-violet-400" aria-hidden="true" />
          Profil
        </h2>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <UserAvatar username={user.username} avatarUrl={user.avatarUrl} avatarColor={user.avatarColor} size={56} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[15px] font-semibold text-zinc-100">{user.username}</p>
              {user.isDemo ? <DemoBadge compact /> : null}
            </div>
            <p className="mt-0.5 text-[12.5px] text-zinc-500">
              {user.email
                ? user.email
                : user.displayName
                  ? `${user.displayName} · `
                  : ""}
              {!user.email &&
                (user.robloxUserId ? `Roblox ID : ${user.robloxUserId}` : "Compte de démonstration (sans Roblox ID)")}
            </p>
            <p className="text-[12px] text-zinc-500">
              Membre depuis le {new Date(user.createdAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}
            </p>
          </div>
        </div>

        {/* Personnalisation — disponible pour tous les comptes. */}
        <div className="mt-5 space-y-4 border-t border-zinc-800 pt-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="profile-pseudo" className="text-[13px] text-zinc-300">
                Pseudo
              </Label>
              <Input
                id="profile-pseudo"
                value={pseudoInput}
                onChange={(e) => setPseudoInput(e.target.value)}
                maxLength={24}
                className="mt-1.5 h-10 border-zinc-800 bg-zinc-950/70 text-sm"
              />
            </div>
            <div>
              <Label htmlFor="profile-bio" className="text-[13px] text-zinc-300">
                Bio <span className="text-zinc-600">(160 caractères max)</span>
              </Label>
              <Input
                id="profile-bio"
                value={bioInput}
                onChange={(e) => setBioInput(e.target.value)}
                maxLength={160}
                placeholder="Dev Roblox Studio — fan de tycoons"
                className="mt-1.5 h-10 border-zinc-800 bg-zinc-950/70 text-sm"
              />
            </div>
          </div>

          <div>
            <Label className="text-[13px] text-zinc-300">Couleur d&apos;avatar</Label>
            <div className="mt-2 flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Couleur de l'avatar">
              {AVATAR_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  role="radio"
                  aria-checked={colorInput === color}
                  aria-label={`Couleur ${color}`}
                  onClick={() => setColorInput(color)}
                  className={`h-8 w-8 rounded-full border-2 transition-transform ${
                    colorInput === color ? "scale-110 border-zinc-100" : "border-transparent hover:scale-105"
                  }`}
                  style={{
                    background:
                      color === "violet"
                        ? "linear-gradient(135deg,#7c3aed,#4c1d95)"
                        : color === "sky"
                          ? "linear-gradient(135deg,#0284c7,#0c4a6e)"
                          : color === "emerald"
                            ? "linear-gradient(135deg,#059669,#064e3b)"
                            : color === "amber"
                              ? "linear-gradient(135deg,#d97706,#78350f)"
                              : color === "rose"
                                ? "linear-gradient(135deg,#e11d48,#881337)"
                                : "linear-gradient(135deg,#0891b2,#164e63)",
                  }}
                />
              ))}
              <span className="ml-1 inline-block">
                <UserAvatar username={user.username} avatarColor={colorInput} size={32} />
              </span>
            </div>
          </div>

          {profileDirty || savingProfile ? (
            <div className="flex justify-end">
              <Button
                onClick={() => void saveProfile()}
                disabled={savingProfile}
                size="sm"
                className="h-9 gap-2 bg-violet-600 font-medium text-white hover:bg-violet-500"
              >
                {savingProfile ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                Enregistrer le profil
              </Button>
            </div>
          ) : null}
        </div>

        <div className="mt-4 flex items-start gap-2 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-[12.5px] leading-relaxed text-zinc-400">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          {user.isDemo
            ? "Ce compte est fictif : aucune authentification Roblox n'a été effectuée. Connecte-toi avec Roblox ou par email pour un compte réel."
            : user.email
              ? "Ce compte est protégé par Clerk. Tes identifiants restent gérés par Clerk."
              : "Ce compte est lié à ton profil Roblox via l'authentification officielle OAuth (PKCE). Aucun mot de passe n'est stocké par Luna AI."}
        </div>
      </section>

      {/* Préférences */}
      <section aria-labelledby="prefs-heading" className="mt-5 rounded-xl border border-zinc-800 bg-zinc-925 p-5">
        <div className="flex items-center justify-between">
          <h2 id="prefs-heading" className="text-[15px] font-semibold text-zinc-100">
            Préférences d&apos;interface
          </h2>
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin text-zinc-500" aria-hidden="true" />
          ) : savedFlash ? (
            <span className="flex items-center gap-1 text-[12px] text-emerald-400">
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Enregistré
            </span>
          ) : null}
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <Label className="text-[13px] text-zinc-300">Type de script par défaut</Label>
            <Select
              value={preferences.defaultScriptType}
              onValueChange={(v) => void savePreferences({ ...preferences, defaultScriptType: v as ScriptType })}
            >
              <SelectTrigger className="mt-2 border-zinc-800 bg-zinc-950/70">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-zinc-800 bg-zinc-900">
                <SelectItem value="Script">Script (serveur)</SelectItem>
                <SelectItem value="LocalScript">LocalScript (client)</SelectItem>
                <SelectItem value="ModuleScript">ModuleScript (module)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-[13px] text-zinc-300">Niveau par défaut</Label>
            <Select
              value={preferences.defaultLevel}
              onValueChange={(v) => void savePreferences({ ...preferences, defaultLevel: v as ScriptLevel })}
            >
              <SelectTrigger className="mt-2 border-zinc-800 bg-zinc-950/70">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-zinc-800 bg-zinc-900">
                <SelectItem value="debutant">Débutant</SelectItem>
                <SelectItem value="intermediaire">Intermédiaire</SelectItem>
                <SelectItem value="avance">Avancé</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-[13px] text-zinc-300">Priorité par défaut</Label>
            <Select
              value={preferences.defaultFocus}
              onValueChange={(v) => void savePreferences({ ...preferences, defaultFocus: v as ScriptFocus })}
            >
              <SelectTrigger className="mt-2 border-zinc-800 bg-zinc-950/70">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-zinc-800 bg-zinc-900">
                <SelectItem value="general">Général</SelectItem>
                <SelectItem value="securite">Sécurité</SelectItem>
                <SelectItem value="performance">Performance</SelectItem>
                <SelectItem value="pedagogique">Pédagogique</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-[13px] text-zinc-300">Détail des explications</Label>
            <Select
              value={preferences.detailLevel}
              onValueChange={(v) => void savePreferences({ ...preferences, detailLevel: v as UserPreferences["detailLevel"] })}
            >
              <SelectTrigger className="mt-2 border-zinc-800 bg-zinc-950/70">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-zinc-800 bg-zinc-900">
                <SelectItem value="concis">Concis</SelectItem>
                <SelectItem value="detaille">Détaillé</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950/60 px-4 py-3 sm:col-span-2">
            <div>
              <p className="text-[13px] font-medium text-zinc-200">Réduire les animations</p>
              <p className="text-[12px] text-zinc-500">Utile pour l&apos;accessibilité et les machines modestes.</p>
            </div>
            <Switch
              checked={preferences.reduceMotion}
              onCheckedChange={(checked) => void savePreferences({ ...preferences, reduceMotion: checked })}
              aria-label="Réduire les animations"
            />
          </div>
        </div>
      </section>

      {isDesktopAppearanceContext() ? <DesktopAppearanceCard /> : null}

      {/* Fournisseurs IA personnels (BYOK) */}
      <ProvidersSettings />

      {/* Apprentissage personnalisé */}
      <section aria-labelledby="learning-heading" className="mt-5 rounded-xl border border-violet-500/25 bg-zinc-925 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="learning-heading" className="flex items-center gap-2 text-[15px] font-semibold text-zinc-100">
            <BrainCircuit className="h-4 w-4 text-violet-400" aria-hidden="true" />
            Entraînement de Luna
          </h2>
          <span className="rounded-full border border-zinc-700/70 bg-zinc-950/60 px-2.5 py-1 text-[11.5px] tabular-nums text-zinc-400">
            {learning.lessons.length}/{LUNA_MAX_LESSONS} consignes
          </span>
        </div>
        <p className="mt-2 text-[12.5px] leading-relaxed text-zinc-400">
          Apprends à Luna tes règles, ton style et tes préférences. Elles sont appliquées à chaque
          réponse de l&apos;Agent Luna, de l&apos;Atelier Luau et de la Clinique du code. Les
          règles de sécurité et les formats de sortie gardent toujours la priorité.
        </p>

        <form
          className="mt-4 flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            void addLesson(lessonInput);
          }}
        >
          <Input
            value={lessonInput}
            onChange={(e) => setLessonInput(e.target.value)}
            maxLength={LUNA_LESSON_MAX_LENGTH}
            placeholder="Ex. : utilise toujours task.wait et explique en 3 phrases maximum."
            aria-label="Nouvelle consigne à apprendre à Luna"
            disabled={learningBusy === "add" || learning.lessons.length >= LUNA_MAX_LESSONS}
            className="h-10 flex-1 border-zinc-800 bg-zinc-950/70 text-sm"
          />
          <Button
            type="submit"
            disabled={
              learningBusy === "add" ||
              lessonInput.trim().length < 3 ||
              learning.lessons.length >= LUNA_MAX_LESSONS
            }
            className="h-10 gap-2 bg-violet-600 font-medium text-white hover:bg-violet-500"
          >
            {learningBusy === "add" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Apprendre
          </Button>
        </form>

        {learning.lessons.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-zinc-800 bg-zinc-950/50 p-4 text-[12.5px] text-zinc-500">
            Aucune consigne pour le moment. Essaie par exemple :
            <div className="mt-2 flex flex-wrap gap-2">
              {[
                "Toujours utiliser task.wait, jamais wait().",
                "Explique en 3 phrases maximum après le code.",
                "Ajoute des commentaires en français dans chaque script.",
              ].map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => setLessonInput(example)}
                  className="rounded-full border border-zinc-700/70 bg-zinc-900 px-3 py-1 text-[11.5px] text-zinc-300 transition-colors hover:border-violet-500/50 hover:text-violet-200"
                >
                  {example}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ul className="mt-4 space-y-2">
            {learning.lessons.map((lesson) => (
              <li
                key={lesson.id}
                className="flex items-start justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950/60 px-3.5 py-2.5"
              >
                <p className="min-w-0 flex-1 break-words text-[13px] leading-relaxed text-zinc-200">
                  {lesson.text}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => void removeLesson(lesson.id)}
                  disabled={learningBusy === `remove:${lesson.id}`}
                  aria-label={`Supprimer la consigne « ${lesson.text} »`}
                  className="h-7 w-7 shrink-0 text-zinc-500 hover:bg-red-500/10 hover:text-red-400"
                >
                  {learningBusy === `remove:${lesson.id}` ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </Button>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-zinc-800 pt-3 text-[12px] text-zinc-500">
          <span className="flex items-center gap-1.5">
            <ThumbsUp className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            Réponses utiles : <strong className="text-zinc-300">{learning.useful}</strong>
          </span>
          <span className="flex items-center gap-1.5">
            <ThumbsDown className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
            À améliorer : <strong className="text-zinc-300">{learning.notUseful}</strong>
          </span>
          <span className="text-zinc-600">·</span>
          <span>Note les réponses dans le Chat Luna pour nourrir l&apos;apprentissage.</span>
        </div>
      </section>

      {/* Utilisation */}
      <section aria-labelledby="usage-heading" className="mt-5 rounded-xl border border-zinc-800 bg-zinc-925 p-5">
        <h2 id="usage-heading" className="text-[15px] font-semibold text-zinc-100">
          Utilisation de Luna AI
        </h2>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: "Générations", value: stats?.generations },
            { label: "Bugs analysés", value: stats?.bugs },
            { label: "Missions", value: stats?.missions },
            { label: "Total", value: stats?.total },
          ].map((item) => (
            <div key={item.label} className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-center">
              <p className="text-2xl font-bold tabular-nums text-zinc-50">{item.value ?? "—"}</p>
              <p className="mt-0.5 text-[11.5px] text-zinc-500">{item.label}</p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[12px] text-zinc-500">
          Limite actuelle : 12 requêtes IA toutes les 5 minutes, par assistant.
        </p>
      </section>

      <Separator className="my-6" />

      {/* Session / danger zone */}
      <section aria-labelledby="account-heading" className="rounded-xl border border-zinc-800 bg-zinc-925 p-5">
        <h2 id="account-heading" className="text-[15px] font-semibold text-zinc-100">
          Compte et session
        </h2>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button
            variant="outline"
            onClick={() => window.location.assign("/user-profile")}
            className="gap-2 border-violet-500/40 text-violet-300 hover:bg-violet-500/10 hover:text-violet-200"
          >
            <UserRound className="h-4 w-4" />
            Gérer mon compte Clerk
          </Button>

          <Button
            variant="outline"
            onClick={logout}
            className="gap-2 border-zinc-700 text-zinc-200 hover:bg-zinc-800"
            aria-label="Se déconnecter"
          >
            <LogOut className="h-4 w-4" />
            Se déconnecter
          </Button>

          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" className="gap-2 border-red-500/40 text-red-400 hover:bg-red-500/10 hover:text-red-300" aria-label="Supprimer le compte">
                <Trash2 className="h-4 w-4" />
                Supprimer mon compte
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent className="border-zinc-800 bg-zinc-900">
              <AlertDialogHeader>
                <AlertDialogTitle className="text-zinc-100">Supprimer définitivement ton compte ?</AlertDialogTitle>
                <AlertDialogDescription className="text-[13.5px] leading-relaxed text-zinc-400">
                  Toutes tes données seront effacées : profil, sessions, conversations et messages.
                  Cette action est irréversible. Si ton compte est réellement connecté à Roblox,
                  tu pourras en recréer un en te reconnectant, mais l&apos;historique sera perdu.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel className="border-zinc-700 bg-transparent text-zinc-300 hover:bg-zinc-800">
                  Annuler
                </AlertDialogCancel>
                <AlertDialogAction
                  onClick={(e) => {
                    e.preventDefault();
                    void deleteAccount();
                  }}
                  className="bg-red-600 text-white hover:bg-red-500"
                >
                  {deleting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Supprimer mon compte
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </section>

      <div className="mt-6">
        <Button variant="ghost" size="sm" onClick={() => setView("dashboard")} className="text-[13px] text-zinc-400 hover:text-zinc-200">
          Retour à la vue d&apos;ensemble
        </Button>
      </div>
    </div>
  );
}
