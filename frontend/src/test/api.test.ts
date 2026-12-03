import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api, setAuthToken } from "@/lib/api";

describe("typed API client", () => {
  afterEach(() => {
    setAuthToken(null);
    vi.restoreAllMocks();
  });

  it("unwraps data envelope and sends bearer token when set", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ data: [{ id: "1", code: "CS101", name: "Intro", credits: 3, doctorIds: [] }], error: null }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    setAuthToken("secret-token");

    const courses = await api.courses();
    expect(courses).toHaveLength(1);
    expect(courses[0]?.code).toBe("CS101");
    const init = fetchMock.mock.calls[0]?.[1];
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer secret-token");
  });

  it("throws ApiError with HTTP status and message on error response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ data: null, error: { message: "Room already booked" } }), {
        status: 422,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(api.freeRooms(0, 0)).rejects.toEqual(
      expect.objectContaining<Partial<ApiError>>({
        status: 422,
        detail: "Room already booked",
      }),
    );
  });

  it("posts credentials to /auth/login and returns typed session payload", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            token: "jwt-123",
            user: { id: "u1", fullName: "Sara Ali", email: "sara@uni.edu", role: "student" },
          },
          error: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const auth = await api.login({ email: "sara@uni.edu", password: "password123" });
    expect(auth.token).toBe("jwt-123");
    expect(auth.user.role).toBe("student");
    expect(fetchMock.mock.calls[0]?.[0]).toMatch(/\/auth\/login$/);
  });
});