import { createAdminClient } from "@/lib/supabase/admin";
import { payload, type GoogleOauthRow } from "@/lib/rows";

/**
 * Google Drive, read only, through your own OAuth client.
 *
 * One consent gives a refresh token that is stored once and reused forever.
 * The scope is drive.readonly, so the app can read the three working folders
 * and can never change or delete anything in Drive.
 */
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const DRIVE_API = "https://www.googleapis.com/drive/v3";

export function googleCredentials(): { clientId: string; clientSecret: string } {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not set on this deployment.");
  }
  return { clientId, clientSecret };
}

export function consentUrl(redirectUri: string, state: string): string {
  const { clientId } = googleCredentials();
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: DRIVE_SCOPE,
    access_type: "offline",   // ask for a refresh token
    prompt: "consent",        // force one even on a repeat connect
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q.toString()}`;
}

type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string };

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
  });
  const json = (await res.json()) as TokenResponse;
  if (!res.ok || json.error) {
    throw new Error(json.error_description || json.error || `Google refused the token request (${res.status}).`);
  }
  return json;
}

export async function exchangeCode(code: string, redirectUri: string): Promise<TokenResponse> {
  const { clientId, clientSecret } = googleCredentials();
  return tokenRequest({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" });
}

/** Who the refresh token belongs to, for showing in Settings. */
export async function whoAmI(accessToken: string): Promise<string | null> {
  const res = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { email?: string };
  return json.email ?? null;
}

export async function saveConnection(refreshToken: string, email: string | null): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin.from("google_oauth").upsert(
    payload({ id: 1, refresh_token: refreshToken, connected_email: email, connected_at: new Date().toISOString() }),
    { onConflict: "id" },
  );
  if (error) throw new Error(error.message);
}

export async function readConnection(): Promise<GoogleOauthRow | null> {
  const admin = createAdminClient();
  const { data } = await admin.from("google_oauth").select("*").eq("id", 1).maybeSingle();
  return (data as GoogleOauthRow | null) ?? null;
}

let cached: { token: string; expiresAt: number } | null = null;

/** A short-lived access token, minted from the stored refresh token. */
export async function accessToken(): Promise<string> {
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const connection = await readConnection();
  if (!connection?.refresh_token) {
    throw new Error("Google Drive is not connected. Open Settings and press Connect Google Drive.");
  }
  const { clientId, clientSecret } = googleCredentials();
  const json = await tokenRequest({
    refresh_token: connection.refresh_token,
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "refresh_token",
  });
  if (!json.access_token) throw new Error("Google did not return an access token.");
  cached = { token: json.access_token, expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return cached.token;
}

export type DriveFile = {
  id: string; name: string; mimeType: string;
  modifiedTime?: string; size?: string; parents?: string[];
};

export const FOLDER_MIME = "application/vnd.google-apps.folder";

async function driveFetch(path: string, init?: RequestInit): Promise<Response> {
  const token = await accessToken();
  const res = await fetch(`${DRIVE_API}${path}`, {
    ...init,
    headers: { ...(init?.headers ?? {}), authorization: `Bearer ${token}` },
  });
  if (res.status === 401) {
    cached = null; // token went stale mid-run; mint a fresh one and retry once
    const retryToken = await accessToken();
    return fetch(`${DRIVE_API}${path}`, {
      ...init,
      headers: { ...(init?.headers ?? {}), authorization: `Bearer ${retryToken}` },
    });
  }
  return res;
}

/**
 * A raw Drive query with the caller's own field list, following pagination.
 * Used where the default fields are not enough — the photo gallery needs
 * thumbnailLink, and the folder index needs parents.
 */
export async function driveQuery<T>(q: string, fields: string): Promise<T[]> {
  const out: T[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({
      q,
      fields: `nextPageToken, files(${fields})`,
      pageSize: "1000",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const res = await driveFetch(`/files?${params.toString()}`);
    if (!res.ok) throw new Error(`Drive query failed (${res.status}): ${await res.text()}`);
    const json = (await res.json()) as { files?: T[]; nextPageToken?: string };
    out.push(...(json.files ?? []));
    pageToken = json.nextPageToken;
  } while (pageToken);
  return out;
}

/** Every file or folder directly inside a folder, following pagination. */
export async function listChildren(folderId: string, extraQuery = ""): Promise<DriveFile[]> {
  const out: DriveFile[] = [];
  let pageToken: string | undefined;
  do {
    const q = `'${folderId}' in parents and trashed = false${extraQuery ? ` and ${extraQuery}` : ""}`;
    const params = new URLSearchParams({
      q,
      fields: "nextPageToken, files(id,name,mimeType,modifiedTime,size)",
      pageSize: "1000",
      orderBy: "name",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const res = await driveFetch(`/files?${params.toString()}`);
    if (!res.ok) throw new Error(`Drive list failed (${res.status}): ${await res.text()}`);
    const json = (await res.json()) as { files?: DriveFile[]; nextPageToken?: string };
    out.push(...(json.files ?? []));
    pageToken = json.nextPageToken;
  } while (pageToken);
  return out;
}

export async function listFolders(folderId: string): Promise<DriveFile[]> {
  return listChildren(folderId, `mimeType = '${FOLDER_MIME}'`);
}

/** Find a top-level folder by name, e.g. "ORDER DATA". */
/** Case, runs of spaces, a trailing plural S and stray padding all ignored. */
const folderKey = (s: string) =>
  s.toLowerCase().replace(/\s+/g, " ").trim().replace(/^payments\b/, "payment");

async function folderSearch(clause: string): Promise<DriveFile[]> {
  const params = new URLSearchParams({
    q: `mimeType = '${FOLDER_MIME}' and ${clause} and trashed = false`,
    fields: "files(id,name,mimeType,modifiedTime)",
    pageSize: "25",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  const res = await driveFetch(`/files?${params.toString()}`);
  if (!res.ok) throw new Error(`Drive search failed (${res.status}): ${await res.text()}`);
  const json = (await res.json()) as { files?: DriveFile[] };
  return json.files ?? [];
}

/**
 * Drive keeps a folder's name exactly as it was typed, trailing spaces and all,
 * and an exact search then misses it: PAYMENT DATA is stored with fifty-odd
 * spaces after it. So an exact match is tried first and a contains search
 * second, compared on a key that ignores padding, case and a plural S.
 */
export async function findFolderByName(name: string): Promise<DriveFile | null> {
  const quoted = (v: string) => v.replace(/'/g, "\\'");
  const exact = await folderSearch(`name = '${quoted(name)}'`);
  if (exact.length) return exact[0];

  const want = folderKey(name);
  const loose = await folderSearch(`name contains '${quoted(name.trim())}'`);
  return loose.find((f) => folderKey(f.name) === want) ?? null;
}

export async function downloadFile(fileId: string): Promise<ArrayBuffer> {
  const res = await driveFetch(`/files/${fileId}?alt=media&supportsAllDrives=true`);
  if (!res.ok) throw new Error(`Drive download failed (${res.status})`);
  return res.arrayBuffer();
}
