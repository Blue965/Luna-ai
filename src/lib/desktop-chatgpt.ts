/**
 * Pont entre le site Luna (dans la WebView Tauri) et le backend Rust local
 * « Sign in with ChatGPT ».
 *
 * Les jetons ChatGPT restent dans le stockage local de Luna Desktop ; seul le
 * résultat texte des requêtes traverse l'IPC Tauri.
 */
import {
  getDesktopInvoke,
  isLunaDesktop,
  normalizeDesktopError,
  openExternalUrl,
} from "@/lib/desktop-bridge";

export const CHATGPT_USAGE_URL = "https://chatgpt.com/settings/usage";
/** Événement fenêtre émis quand les comptes/modèles ChatGPT changent. */
export const CHATGPT_STATUS_EVENT = "luna:chatgpt-status";

export class DesktopUpdateRequired extends Error {
  constructor() {
    super("Mets Luna Desktop à jour pour utiliser ton abonnement ChatGPT.");
  }
}

export interface ChatGptAccount {
  key: string;
  email: string | null;
  label: string;
  planEnabled: boolean;
  connected: boolean;
  expiresAt: number;
}

export interface ChatGptStatus {
  accounts: ChatGptAccount[];
  activeKey: string | null;
  signInActive: boolean;
}

export interface ChatGptModel {
  slug: string;
  label: string;
}

export interface ChatGptSignInOutcome {
  account: ChatGptAccount;
  models: ChatGptModel[];
  warning: string | null;
}

export interface ChatGptCompletionMessage {
  role: "user" | "assistant";
  content: string;
  /** Images jointes (data URL PNG/JPEG/WEBP/GIF), messages utilisateur uniquement. */
  images?: string[];
}

export interface ChatGptCompletionRequest {
  model: string;
  system: string;
  messages: ChatGptCompletionMessage[];
  thinkingMode?: string;
  accountKey?: string;
}

export interface ChatGptCompletionOutcome {
  content: string;
  servedModel: string | null;
}

export function chatGptDesktopAvailable(): boolean {
  return isLunaDesktop();
}

function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const call = getDesktopInvoke();
  if (!call) {
    return Promise.reject(
      new Error(
        "L'abonnement ChatGPT est disponible uniquement dans Luna Desktop.",
      ),
    );
  }
  return call<T>(command, args).catch((error: unknown) => {
    const message = normalizeDesktopError(error);
    if (/chatgpt_\w+/i.test(message) && /not allowed|not found|unknown command/i.test(message)) {
      throw new DesktopUpdateRequired();
    }
    throw error;
  });
}

export function chatGptStatus(): Promise<ChatGptStatus | null> {
  if (!isLunaDesktop()) return Promise.resolve(null);
  return invoke<ChatGptStatus>("chatgpt_status");
}

export function chatGptSignIn(
  accountKey?: string,
): Promise<ChatGptSignInOutcome> {
  return invoke<ChatGptSignInOutcome>("chatgpt_sign_in", {
    accountKey: accountKey ?? null,
  });
}

export function cancelChatGptSignIn(): Promise<void> {
  return invoke<void>("chatgpt_cancel_sign_in");
}

export function chatGptSetActive(accountKey: string): Promise<ChatGptStatus> {
  return invoke<ChatGptStatus>("chatgpt_set_active", { accountKey });
}

export function chatGptSignOut(accountKey: string): Promise<ChatGptStatus> {
  return invoke<ChatGptStatus>("chatgpt_sign_out", { accountKey });
}

export function chatGptListModels(
  accountKey?: string,
): Promise<ChatGptModel[]> {
  return invoke<ChatGptModel[]>("chatgpt_list_models", {
    accountKey: accountKey ?? null,
  });
}

const IMAGE_DATA_URL = /^data:image\/(png|jpe?g|webp|gif);base64,/i;

export function chatGptComplete(
  request: ChatGptCompletionRequest,
): Promise<ChatGptCompletionOutcome> {
  const messages = request.messages.map((message) => ({
    role: message.role,
    content: message.content,
    images:
      message.role === "user"
        ? (message.images ?? [])
            .filter(
              (url) => typeof url === "string" && IMAGE_DATA_URL.test(url) && url.length <= 3_600_000,
            )
            .slice(0, 4)
        : [],
  }));
  return invoke<ChatGptCompletionOutcome>("chatgpt_complete", {
    request: {
      model: request.model,
      system: request.system,
      messages,
      thinkingMode: request.thinkingMode ?? null,
      accountKey: request.accountKey ?? null,
    },
  });
}

export function notifyChatGptStatusChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CHATGPT_STATUS_EVENT));
  }
}

/** Ouvre les paramètres d'utilisation ChatGPT dans le navigateur système. */
export function openChatGptUsage(): Promise<void> {
  return openExternalUrl(CHATGPT_USAGE_URL);
}

/** Vrai si l'erreur renvoyée par le backend correspond à une limite d'usage. */
export function isChatGptUsageLimitError(message: string): boolean {
  return /subscription_sharing_usage_limit_exceeded|limite d'utilisation de ton abonnement/i.test(
    message,
  );
}
