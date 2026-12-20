import { getToken } from "@clerk/tanstack-react-start";

/** fetch vers /api avec le jeton de session de l'utilisateur connecté. */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = await getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return fetch(input, { ...init, headers });
}
