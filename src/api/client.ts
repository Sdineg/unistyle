import { saveAs } from 'file-saver';
import {
  AdminStats,
  BibSource,
  BibSourceRecord,
  FileTextPreview,
  GeneratedFileItem,
  LintMessage,
  ProjectAssetItem,
  ProjectDetail,
  ProjectSummary,
  TitlePageConfig,
  TokenPairResponse,
  UserProfile,
} from '../types/document';

const API_BASE = '/api/v1';
const ACCESS_KEY = 'sniudoc_access_token';
const REFRESH_KEY = 'sniudoc_refresh_token';

/** Dispatched when a session cannot be refreshed and tokens were cleared. */
export const AUTH_EXPIRED_EVENT = 'sniudoc:auth-expired';

// Entry points where a 401 means "wrong credentials", not "session expired".
const AUTH_ENTRY_PATHS = ['/auth/login', '/auth/register', '/auth/token'];

function isAuthEntryPath(path: string): boolean {
  const cleanPath = path.split('?')[0];
  return AUTH_ENTRY_PATHS.includes(cleanPath);
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_KEY);
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_KEY);
}

export function storeTokens(access: string, refresh: string): void {
  localStorage.setItem(ACCESS_KEY, access);
  localStorage.setItem(REFRESH_KEY, refresh);
}

export function clearTokens(): void {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

/**
 * Clear an unrecoverable session and let the UI react (AuthContext resets the user).
 * Must never be called for bad login/register credentials.
 */
function notifyAuthExpired(): void {
  clearTokens();
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
  }
}

let refreshPromise: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  const refresh = getRefreshToken();
  if (!refresh) return null;

  refreshPromise = (async () => {
    try {
      const resp = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refresh }),
      });
      if (!resp.ok) {
        // Only an authentication/validation failure means the refresh token is dead.
        // 5xx/429 are transient: keep tokens so the client can retry later.
        if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
          notifyAuthExpired();
        }
        return null;
      }
      const data: TokenPairResponse = await resp.json();
      storeTokens(data.access_token, data.refresh_token);
      return data.access_token;
    } catch {
      // Network failure/offline: keep tokens so a transient outage does not log the user out.
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

async function apiFetch(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const headers = new Headers(init.headers || {});
  const token = getAccessToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const resp = await fetch(`${API_BASE}${path}`, { ...init, headers });

  // Login/register failures are credential errors, not expired sessions.
  if (resp.status === 401 && !isAuthEntryPath(path)) {
    if (retry && getRefreshToken()) {
      const newAccess = await refreshAccessToken();
      if (newAccess) {
        const retryHeaders = new Headers(init.headers || {});
        retryHeaders.set('Authorization', `Bearer ${newAccess}`);
        const retried = await fetch(`${API_BASE}${path}`, { ...init, headers: retryHeaders });
        // Refresh succeeded but the resource still rejects the token.
        if (retried.status === 401) notifyAuthExpired();
        return retried;
      }
      // refreshAccessToken() cleared tokens/dispatched only for an invalid refresh token;
      // transient 5xx/429 responses keep the session for a later retry.
    } else {
      // Protected request without a refresh token: the session is gone.
      notifyAuthExpired();
    }
  }

  return resp;
}

async function parseErrorDetail(resp: Response): Promise<string> {
  try {
    const data = await resp.json();
    if (typeof data.detail === 'string') return data.detail;
    if (Array.isArray(data.detail)) return data.detail.map((d: any) => d.msg).join('; ');
    return `Ошибка сервера (${resp.status})`;
  } catch {
    return `Ошибка сервера (${resp.status})`;
  }
}

async function apiJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const resp = await apiFetch(path, init);
  if (!resp.ok) {
    throw new ApiError(await parseErrorDetail(resp), resp.status);
  }
  return resp.json() as Promise<T>;
}

// ---------- Auth API ----------

export async function apiLogin(email: string, password: string): Promise<TokenPairResponse> {
  const data = await apiJson<TokenPairResponse>('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  storeTokens(data.access_token, data.refresh_token);
  return data;
}

export async function apiRegister(payload: {
  email: string;
  password: string;
  full_name: string;
  student_group?: string;
  institute?: string;
  faculty?: string;
  department?: string;
}): Promise<TokenPairResponse> {
  const data = await apiJson<TokenPairResponse>('/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  storeTokens(data.access_token, data.refresh_token);
  return data;
}

export async function apiLogout(): Promise<void> {
  const refresh = getRefreshToken();
  try {
    await apiFetch('/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refresh }),
    });
  } catch {
    // Offline or expired server session must not block local logout
  } finally {
    clearTokens();
  }
}

export async function apiGetMe(): Promise<UserProfile> {
  return apiJson<UserProfile>('/auth/me');
}

export async function apiUpdateMe(payload: {
  full_name?: string;
  student_group?: string;
  institute?: string;
  faculty?: string;
  department?: string;
}): Promise<UserProfile> {
  return apiJson<UserProfile>('/auth/me', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function apiChangePassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const resp = await apiFetch('/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      current_password: currentPassword,
      new_password: newPassword,
    }),
  });
  if (!resp.ok) {
    throw new ApiError(await parseErrorDetail(resp), resp.status);
  }
}

// ---------- Projects API ----------

export async function apiListProjects(search?: string): Promise<ProjectSummary[]> {
  const qs = search ? `?search=${encodeURIComponent(search)}` : '';
  return apiJson<ProjectSummary[]>(`/projects${qs}`);
}

export async function apiCreateProject(payload: {
  title: string;
  work_type: string;
  markdown_content?: string;
  title_page_config?: TitlePageConfig;
}): Promise<ProjectDetail> {
  return apiJson<ProjectDetail>('/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function apiImportGuestDraft(payload: {
  title: string;
  work_type: string;
  markdown_content: string;
  title_page_config: TitlePageConfig;
}): Promise<ProjectDetail> {
  const cleanCfg = { ...payload.title_page_config, uploadedDocxData: undefined };
  return apiJson<ProjectDetail>('/projects/import-draft', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, title_page_config: cleanCfg }),
  });
}

export async function apiGetProject(projectId: string): Promise<ProjectDetail> {
  return apiJson<ProjectDetail>(`/projects/${projectId}`);
}

export interface ProjectUpdatePayload {
  title?: string;
  work_type?: string;
  markdown_content?: string;
  title_page_config?: TitlePageConfig;
  use_uploaded_title?: boolean;
  expected_updated_at?: string;
}

function prepareProjectUpdateBody(payload: ProjectUpdatePayload): ProjectUpdatePayload {
  const body: ProjectUpdatePayload = { ...payload };
  if (body.title_page_config) {
    body.title_page_config = { ...body.title_page_config, uploadedDocxData: undefined };
  }
  return body;
}

export async function apiUpdateProject(
  projectId: string,
  payload: ProjectUpdatePayload
): Promise<ProjectDetail> {
  return apiJson<ProjectDetail>(`/projects/${projectId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(prepareProjectUpdateBody(payload)),
  });
}

/**
 * Best-effort save on page unload. Uses `fetch(..., { keepalive: true })` with the
 * current access token directly (no refresh round-trip), so tab closing does not
 * lose the latest edits. Browsers cap keepalive payloads (~64 KB), hence best effort.
 * Returns the refreshed project detail when the browser still delivers the response.
 */
export async function apiUpdateProjectKeepalive(
  projectId: string,
  payload: ProjectUpdatePayload
): Promise<ProjectDetail | null> {
  const token = getAccessToken();
  if (!token) return null;
  try {
    const resp = await fetch(`${API_BASE}/projects/${projectId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(prepareProjectUpdateBody(payload)),
      keepalive: true,
    });
    if (!resp.ok) return null;
    return (await resp.json()) as ProjectDetail;
  } catch {
    // Best effort only: the page may already be unloading.
    return null;
  }
}

export async function apiDeleteProject(projectId: string): Promise<void> {
  await apiJson(`/projects/${projectId}`, { method: 'DELETE' });
}

// ---------- Assets API ----------

export async function apiUploadProjectImage(
  projectId: string,
  file: File,
  caption?: string
): Promise<ProjectAssetItem> {
  const form = new FormData();
  form.append('file', file);
  if (caption) form.append('caption', caption);
  return apiJson<ProjectAssetItem>(`/projects/${projectId}/assets/image`, {
    method: 'POST',
    body: form,
  });
}

export async function apiUploadTitleDocx(
  projectId: string,
  file: File
): Promise<ProjectAssetItem> {
  const form = new FormData();
  form.append('file', file);
  return apiJson<ProjectAssetItem>(`/projects/${projectId}/assets/title-docx`, {
    method: 'POST',
    body: form,
  });
}

export async function apiDeleteAsset(assetId: string): Promise<void> {
  await apiJson(`/assets/${assetId}`, { method: 'DELETE' });
}

export async function apiFetchAssetBlobUrl(assetId: string): Promise<string> {
  const resp = await apiFetch(`/assets/${assetId}`);
  if (!resp.ok) throw new Error('Не удалось загрузить изображение');
  const blob = await resp.blob();
  return URL.createObjectURL(blob);
}

// ---------- Documents & Export & Cabinet Files API ----------

export async function apiLintDocument(markdown: string): Promise<{ issues: LintMessage[] }> {
  return apiJson<{ issues: LintMessage[] }>('/documents/lint', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ markdown }),
  });
}

export async function apiAutofixDocument(
  markdown: string
): Promise<{ new_markdown: string; changes_count: number }> {
  return apiJson<{ new_markdown: string; changes_count: number }>('/documents/autofix', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ markdown }),
  });
}

export async function apiExportProject(
  projectId: string,
  format: 'docx' | 'pdf' | 'zip' | 'md_base64'
): Promise<GeneratedFileItem> {
  return apiJson<GeneratedFileItem>(`/projects/${projectId}/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ format }),
  });
}

export async function apiListGeneratedFiles(params?: {
  file_format?: string;
  search?: string;
}): Promise<GeneratedFileItem[]> {
  const searchParams = new URLSearchParams();
  if (params?.file_format) searchParams.set('file_format', params.file_format);
  if (params?.search) searchParams.set('search', params.search);
  const qs = searchParams.toString() ? `?${searchParams.toString()}` : '';
  return apiJson<GeneratedFileItem[]>(`/files${qs}`);
}

export async function apiDownloadGeneratedFile(fileId: string, fileName: string): Promise<void> {
  const resp = await apiFetch(`/files/${fileId}/download`);
  if (!resp.ok) throw new Error(await parseErrorDetail(resp));
  const blob = await resp.blob();
  saveAs(blob, fileName);
}

export async function apiPreviewGeneratedFile(
  fileId: string
): Promise<{ kind: 'pdf'; blobUrl: string } | { kind: 'text'; data: FileTextPreview }> {
  const resp = await apiFetch(`/files/${fileId}/preview`);
  if (!resp.ok) throw new Error(await parseErrorDetail(resp));
  const contentType = resp.headers.get('content-type') || '';
  if (contentType.includes('application/pdf')) {
    const blob = await resp.blob();
    return { kind: 'pdf', blobUrl: URL.createObjectURL(blob) };
  }
  const data = (await resp.json()) as FileTextPreview;
  return { kind: 'text', data };
}

export async function apiDeleteGeneratedFile(fileId: string): Promise<void> {
  await apiJson(`/files/${fileId}`, { method: 'DELETE' });
}

// ---------- Bibliography API ----------

export async function apiListBibSources(): Promise<BibSourceRecord[]> {
  return apiJson<BibSourceRecord[]>('/bibliography');
}

export async function apiCreateBibSource(source: {
  cite_key: string;
  source_type: BibSource['type'];
  authors?: string;
  title: string;
  year?: string;
  city?: string;
  publisher?: string;
  pages?: string;
  url?: string;
  access_date?: string;
  journal?: string;
  volume?: string;
  issue?: string;
  gost_number?: string;
}): Promise<BibSourceRecord> {
  return apiJson<BibSourceRecord>('/bibliography', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(source),
  });
}

export async function apiDeleteBibSource(sourceId: string): Promise<void> {
  await apiJson(`/bibliography/${sourceId}`, { method: 'DELETE' });
}

// ---------- Admin RBAC API ----------

export async function apiAdminStats(): Promise<AdminStats> {
  return apiJson<AdminStats>('/admin/stats');
}

export async function apiAdminUsers(): Promise<UserProfile[]> {
  return apiJson<UserProfile[]>('/admin/users');
}

export async function apiAdminUpdateUser(
  userId: string,
  payload: { is_active?: boolean; role_code?: string }
): Promise<UserProfile> {
  return apiJson<UserProfile>(`/admin/users/${userId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}
