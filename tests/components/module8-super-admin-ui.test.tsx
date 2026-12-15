import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Navbar } from "@/components/layout/navbar";
import { AdminDetailWorkspace } from "@/features/administration/components/admin-detail-workspace";
import { AdminsManager } from "@/features/administration/components/admins-manager";
import type { AdminAccountDto } from "@/features/administration/admin-management-types";
import { RoleNavigation } from "@/features/authentication/components/role-navigation";

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard/super-admin/admins",
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeSampleAdmins(): AdminAccountDto[] {
  return [
    {
      id: "cadminuser000000000000001",
      email: "priya.nair@civicpulse.in",
      phone: "+919876543210",
      fullName: "Priya Nair",
      role: "ADMIN",
      preferredLanguage: "en-IN",
      isActive: true,
      isEmailVerified: true,
      emailVerifiedAt: "2026-12-01T10:00:00.000Z",
      lastLoginAt: "2026-12-10T08:30:00.000Z",
      passwordUpdatedAt: "2026-12-01T10:00:00.000Z",
      createdAt: "2026-12-01T09:00:00.000Z",
      updatedAt: "2026-12-10T08:30:00.000Z",
    },
    {
      id: "cadminuser000000000000002",
      email: "rohan.verma@civicpulse.in",
      phone: null,
      fullName: "Rohan Verma",
      role: "ADMIN",
      preferredLanguage: "hi-IN",
      isActive: false,
      isEmailVerified: false,
      emailVerifiedAt: null,
      lastLoginAt: null,
      passwordUpdatedAt: null,
      createdAt: "2026-12-02T09:00:00.000Z",
      updatedAt: "2026-12-03T11:00:00.000Z",
    },
  ];
}

describe("Module 8 Step 4: SUPER_ADMIN Admin Management UI", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("shows Admin Management links strictly to SUPER_ADMIN in RoleNavigation and Navbar", () => {
    const { rerender } = render(<RoleNavigation role="SUPER_ADMIN" />);
    expect(
      screen.getByRole("link", { name: "Admin Management" })
    ).toHaveAttribute("href", "/dashboard/super-admin/admins");

    for (const otherRole of ["ADMIN", "OFFICER", "CITIZEN"] as const) {
      rerender(<RoleNavigation role={otherRole} />);
      expect(
        screen.queryByRole("link", { name: "Admin Management" })
      ).not.toBeInTheDocument();
    }

    rerender(<Navbar userRole="SUPER_ADMIN" />);
    expect(
      screen.getByRole("link", { name: "Admin Management" })
    ).toHaveAttribute("href", "/dashboard/super-admin/admins");

    for (const otherRole of ["ADMIN", "OFFICER", "CITIZEN"] as const) {
      rerender(<Navbar userRole={otherRole} />);
      expect(
        screen.queryByRole("link", { name: "Admin Management" })
      ).not.toBeInTheDocument();
    }
  });

  it("renders KPI counts, search/filter/pagination, honest invitation onboarding, and session-revocation confirmation", async () => {
    let records = makeSampleAdmins();
    let failInitialFetch = true;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.startsWith("/api/super-admin/admins/") && url.endsWith("/status") && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          isActive: boolean;
          reason?: string;
        };
        const id = url.split("/")[4];
        records = records.map((item) =>
          item.id === id ? { ...item, isActive: body.isActive } : item
        );
        const updated = records.find((item) => item.id === id)!;
        return jsonResponse({
          success: true,
          data: {
            admin: updated,
            revokedSessionsCount: body.isActive ? 0 : 2,
          },
          meta: { requestId: "req-status", timestamp: new Date().toISOString() },
        });
      }

      if (url === "/api/super-admin/admins" && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          fullName: string;
          email: string;
          phone?: string;
          preferredLanguage?: string;
          password?: string;
        };
        const created: AdminAccountDto = {
          id: "cadminuser000000000000003",
          email: body.email.toLowerCase(),
          phone: body.phone ?? null,
          fullName: body.fullName,
          role: "ADMIN",
          preferredLanguage: body.preferredLanguage ?? "en-IN",
          isActive: true,
          isEmailVerified: Boolean(body.password),
          emailVerifiedAt: body.password ? "2026-12-14T10:00:00.000Z" : null,
          lastLoginAt: null,
          passwordUpdatedAt: body.password ? "2026-12-14T10:00:00.000Z" : null,
          createdAt: "2026-12-14T10:00:00.000Z",
          updatedAt: "2026-12-14T10:00:00.000Z",
        };
        records = [created, ...records];
        return jsonResponse(
          {
            success: true,
            data: {
              admin: created,
              invitationSent: !body.password,
              emailDelivered: false,
              deliveryProvider: body.password ? "none" : "dev-outbox",
              setupInvitationExpiresAt: body.password
                ? null
                : "2026-12-15T10:00:00.000Z",
            },
            meta: { requestId: "req-create", timestamp: new Date().toISOString() },
          },
          201
        );
      }

      if (url.startsWith("/api/super-admin/admins") && method === "GET") {
        const parsedUrl = new URL(url, "http://localhost:3000");
        const isActiveParam = parsedUrl.searchParams.get("isActive");
        const pageParam = Number(parsedUrl.searchParams.get("page") ?? "1");
        const pageSizeParam = Number(parsedUrl.searchParams.get("pageSize") ?? "10");
        const searchParam = parsedUrl.searchParams.get("search")?.toLowerCase() ?? "";

        if (failInitialFetch && pageSizeParam === 10) {
          failInitialFetch = false;
          return jsonResponse(
            {
              success: false,
              error: {
                code: "INTERNAL_SERVER_ERROR",
                message: "Temporary upstream database timeout.",
                statusCode: 500,
              },
            },
            500
          );
        }

        const filtered = records.filter((item) => {
          if (isActiveParam === "true" && !item.isActive) return false;
          if (isActiveParam === "false" && item.isActive) return false;
          if (
            searchParam &&
            !item.fullName.toLowerCase().includes(searchParam) &&
            !item.email.toLowerCase().includes(searchParam)
          ) {
            return false;
          }
          return true;
        });

        const totalItems = filtered.length;
        const paged = pageSizeParam === 1 ? filtered.slice(0, 1) : filtered;
        return jsonResponse({
          success: true,
          data: { admins: paged },
          meta: {
            requestId: "req-list",
            timestamp: new Date().toISOString(),
            pagination: {
              page: pageParam,
              pageSize: pageSizeParam,
              totalItems,
              totalPages: Math.max(1, Math.ceil(totalItems / pageSizeParam)),
              hasNextPage: false,
              hasPreviousPage: pageParam > 1,
            },
          },
        });
      }

      return jsonResponse({ success: false, error: { message: "Unhandled" } }, 404);
    });

    vi.stubGlobal("fetch", fetchMock);

    render(<AdminsManager currentUserId="csuperadmin00000000000001" />);

    // Error state & retry recovery
    await waitFor(() => {
      expect(
        screen.getByText(/Temporary upstream database timeout/i)
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Try again/i }));

    await waitFor(() => {
      expect(screen.getAllByText("Priya Nair").length).toBeGreaterThan(0);
    });
    expect(screen.getAllByText("Rohan Verma").length).toBeGreaterThan(0);

    // KPI counts reflect 2 total, 1 active, 1 inactive
    expect(screen.getByText("Total Admins").closest("div")?.textContent).toContain("2");
    expect(screen.getByText("Active Admins").closest("div")?.textContent).toContain("1");
    expect(screen.getByText("Inactive Admins").closest("div")?.textContent).toContain("1");

    // Open Create Admin form -> ensure no role selector exists
    fireEvent.click(screen.getByRole("button", { name: /Create Admin/i }));
    expect(screen.queryByLabelText(/Role/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Server Role: ADMIN/i)).toBeInTheDocument();

    // Client validation catches invalid inputs before POST
    fireEvent.click(screen.getByRole("button", { name: /Create & Send Invitation/i }));
    await waitFor(() => {
      expect(
        screen.getByText(/Full name must be between 2 and 120 characters/i)
      ).toBeInTheDocument();
    });

    // Submit valid invitation onboarding
    fireEvent.change(screen.getByLabelText(/Full Name/i), {
      target: { value: "Kavita Iyer" },
    });
    fireEvent.change(screen.getByLabelText(/Official Email Address/i), {
      target: { value: "kavita.iyer@civicpulse.in" },
    });
    fireEvent.change(screen.getByLabelText(/Mobile \/ Contact Phone/i), {
      target: { value: "+919876501234" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Create & Send Invitation/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/queued in the development outbox/i)
      ).toBeInTheDocument();
      expect(screen.getAllByText("Kavita Iyer").length).toBeGreaterThan(0);
    });
    expect(screen.queryByText(/token=/i)).not.toBeInTheDocument();

    // Filter by Active Only
    fireEvent.change(screen.getByLabelText(/Filter administrators by status/i), {
      target: { value: "active" },
    });
    await waitFor(() => {
      expect(screen.queryByText("Rohan Verma")).not.toBeInTheDocument();
    });

    // Deactivate Priya Nair via ConfirmDialog explaining session revocation
    const deactivateButtons = screen.getAllByRole("button", { name: /^Deactivate$/i });
    fireEvent.click(deactivateButtons[0]);

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(/revokes all active user sessions immediately/i)
    ).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/Administrative Reason/i), {
      target: { value: "Routine rotation" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Deactivate Admin/i }));

    await waitFor(() => {
      expect(screen.getByText(/2 active session\(s\) revoked/i)).toBeInTheDocument();
    });
  });

  it("supports direct strong password validation on Create Admin and displays empty search state cleanly", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("search=noone")) {
        return jsonResponse({
          success: true,
          data: { admins: [] },
          meta: {
            requestId: "req-empty",
            timestamp: new Date().toISOString(),
            pagination: {
              page: 1,
              pageSize: 10,
              totalItems: 0,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
          },
        });
      }

      return jsonResponse({
        success: true,
        data: { admins: makeSampleAdmins() },
        meta: {
          requestId: "req-list",
          timestamp: new Date().toISOString(),
          pagination: {
            page: 1,
            pageSize: 10,
            totalItems: 2,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        },
      });
    });

    vi.stubGlobal("fetch", fetchMock);

    render(
      <AdminsManager
        currentUserId="csuperadmin00000000000001"
        initialCounts={{ total: 2, active: 1, inactive: 1 }}
      />
    );

    await waitFor(() => {
      expect(screen.getAllByText("Priya Nair").length).toBeGreaterThan(0);
    });

    // Direct password mode checks strength and mismatch
    fireEvent.click(screen.getByRole("button", { name: /Create Admin/i }));
    fireEvent.click(
      screen.getByLabelText(/Set Initial Strong Password Directly/i)
    );
    fireEvent.change(screen.getByLabelText(/Full Name/i), {
      target: { value: "Direct Admin" },
    });
    fireEvent.change(screen.getByLabelText(/Official Email Address/i), {
      target: { value: "direct@civicpulse.in" },
    });
    fireEvent.change(screen.getByLabelText(/^Initial Strong Password/i), {
      target: { value: "weak" },
    });
    fireEvent.change(screen.getByLabelText(/^Confirm Password/i), {
      target: { value: "different" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Create Admin Account/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Password must be at least 8 characters long/i)
      ).toBeInTheDocument();
      expect(screen.getByText(/Passwords do not match/i)).toBeInTheDocument();
    });

    // Search producing empty state + Clear Filters
    fireEvent.change(
      screen.getByLabelText(/Search administrators by name, email, or phone/i),
      { target: { value: "noone" } }
    );
    await waitFor(() => {
      expect(screen.getByText(/No administrator accounts found/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Clear Filters/i }));
    await waitFor(() => {
      expect(screen.getAllByText("Priya Nair").length).toBeGreaterThan(0);
    });
  });

  it("renders AdminDetailWorkspace with read-only email/role, editable metadata updates, and self-deactivation protection", async () => {
    let record = makeSampleAdmins()[0];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();

      if (url === `/api/super-admin/admins/${record.id}` && method === "GET") {
        return jsonResponse({
          success: true,
          data: { admin: record },
          meta: { requestId: "req-detail", timestamp: new Date().toISOString() },
        });
      }

      if (url === `/api/super-admin/admins/${record.id}` && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          fullName?: string;
          phone?: string | null;
          preferredLanguage?: string;
        };
        record = {
          ...record,
          fullName: body.fullName ?? record.fullName,
          phone: body.phone === undefined ? record.phone : body.phone,
          preferredLanguage: body.preferredLanguage ?? record.preferredLanguage,
        };
        return jsonResponse({
          success: true,
          data: { admin: record },
          meta: { requestId: "req-patch", timestamp: new Date().toISOString() },
        });
      }

      return jsonResponse({ success: false, error: { message: "Not found" } }, 404);
    });

    vi.stubGlobal("fetch", fetchMock);

    const { rerender } = render(
      <AdminDetailWorkspace
        adminId={record.id}
        currentUserId="csuperadmin00000000000001"
      />
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Priya Nair" })
      ).toBeInTheDocument();
    });

    // Email and Role are read-only / disabled
    expect(screen.getByLabelText(/Official Email \(Read-Only\)/i)).toBeDisabled();
    expect(screen.getByLabelText(/Assigned Role \(Locked\)/i)).toBeDisabled();

    // Update editable fields only
    fireEvent.change(screen.getByLabelText(/^Full Name/i), {
      target: { value: "Priya N. Nair" },
    });
    fireEvent.change(screen.getByLabelText(/^Contact Phone/i), {
      target: { value: "" },
    });
    fireEvent.change(screen.getByLabelText(/^Preferred Language/i), {
      target: { value: "ta-IN" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Save Changes/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Administrator metadata updated successfully/i)
      ).toBeInTheDocument();
    });

    const patchCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        typeof url === "string" &&
        url === `/api/super-admin/admins/${record.id}` &&
        init?.method === "PATCH"
    );
    expect(patchCall).toBeTruthy();
    const sentBody = JSON.parse(String(patchCall![1]?.body)) as Record<
      string,
      unknown
    >;
    expect(sentBody).toEqual({
      fullName: "Priya N. Nair",
      phone: null,
      preferredLanguage: "ta-IN",
    });
    expect("role" in sentBody).toBe(false);
    expect("passwordHash" in sentBody).toBe(false);

    // Self-deactivation disabled guard when viewing own ID
    rerender(
      <AdminDetailWorkspace adminId={record.id} currentUserId={record.id} />
    );
    await waitFor(() => {
      expect(
        screen.getByText(/You cannot deactivate your own active account/i)
      ).toBeInTheDocument();
    });
    expect(
      screen.getByRole("button", { name: /Deactivate Administrator/i })
    ).toBeDisabled();
  });
});
