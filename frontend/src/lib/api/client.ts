import type {
  AuthResponse,
  ClashInfo,
  CommandResult,
  Course,
  Day,
  Doctor,
  Entity,
  EntityKind,
  EntityPayload,
  ExportFormat,
  GenerateRequest,
  ImportResult,
  LoginRequest,
  RegisterRequest,
  Room,
  Timetable,
} from "@/types";

export const API_BASE_URL = (process.env["NEXT_PUBLIC_API_URL"] || "http://localhost:8000").replace(
  /\/$/,
  "",
);

const REQUEST_TIMEOUT_MS = 20_000;
let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly detail: string,
  ) {
    super(detail);
    this.name = "ApiError";
  }
}

interface Envelope<T> {
  data: T;
  error: string | { message: string } | null;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const headers = new Headers(options.headers);
    if (options.body && !(options.body instanceof FormData)) {
      headers.set("Content-Type", "application/json");
    }
    if (authToken) {
      headers.set("Authorization", `Bearer ${authToken}`);
    }
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
      signal: controller.signal,
    });
    if (!response.ok) {
      let detail = "";
      try {
        const body: Envelope<unknown> = await response.json();
        detail = typeof body.error === "string" ? body.error : body.error?.message || "";
      } catch {
        /* Non-JSON HTTP failures use localized status messages. */
      }
      throw new ApiError(response.status, detail);
    }
    if (response.status === 204) return undefined as T;
    const body: Envelope<T> = await response.json();
    if (body.error) {
      throw new ApiError(422, typeof body.error === "string" ? body.error : body.error.message);
    }
    return body.data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(error instanceof DOMException && error.name === "AbortError" ? 408 : 0, "");
  } finally {
    clearTimeout(timer);
  }
}

async function exportFile(format: ExportFormat): Promise<Blob> {
  const headers = new Headers();
  if (authToken) headers.set("Authorization", `Bearer ${authToken}`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${API_BASE_URL}/export/${format}`, {
      headers,
      signal: controller.signal,
    });
    if (!response.ok) throw new ApiError(response.status, "");
    return await response.blob();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(error instanceof DOMException && error.name === "AbortError" ? 408 : 0, "");
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  courses: () => request<Course[]>("/courses"),
  doctors: () => request<Doctor[]>("/doctors"),
  rooms: () => request<Room[]>("/rooms"),
  timetable: () => request<Timetable>("/timetable"),
  save: (kind: EntityKind, data: EntityPayload, id?: string) =>
    request<Entity>(`/${kind}${id ? `/${encodeURIComponent(id)}` : ""}`, {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(data),
    }),
  delete: (kind: EntityKind, id: string) =>
    request<null>(`/${kind}/${encodeURIComponent(id)}`, { method: "DELETE" }),
  generate: (data: GenerateRequest) =>
    request<Timetable[]>("/timetable/generate", { method: "POST", body: JSON.stringify(data) }),
  move: (lectureId: string, day: Day, slot: number) =>
    request<ClashInfo>("/timetable/move", {
      method: "POST",
      body: JSON.stringify({ lectureId, day, slot }),
    }),
  freeRooms: (day: Day, slot: number) => request<Room[]>(`/rooms/free?day=${day}&slot=${slot}`),
  import: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<ImportResult>("/import", { method: "POST", body: form });
  },
  command: (command: string) =>
    request<CommandResult>("/ai/command", { method: "POST", body: JSON.stringify({ command }) }),
  login: (data: LoginRequest) =>
    request<AuthResponse>("/auth/login", { method: "POST", body: JSON.stringify(data) }),
  register: (data: RegisterRequest) =>
    request<AuthResponse>("/auth/register", { method: "POST", body: JSON.stringify(data) }),
  exportFile,
};