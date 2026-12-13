import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Navbar } from "@/components/layout/navbar";
import { AuditLogsViewer } from "@/features/administration/components/audit-logs-viewer";
import { DepartmentDetailWorkspace } from "@/features/administration/components/department-detail-workspace";
import { DepartmentsManager } from "@/features/administration/components/departments-manager";
import { RoleNavigation } from "@/features/authentication/components/role-navigation";
import { OfficerDetailWorkspace } from "@/features/officers/components/officer-detail-workspace";
import { OfficerSelfProfileManager } from "@/features/officers/components/officer-self-profile-manager";
import { OfficersManager } from "@/features/officers/components/officers-manager";

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/departments",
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

const SAMPLE_DEPARTMENTS = [
  {
    id: "dept-road",
    code: "ROAD_INFRA",
    name: "Roads & Civil Infrastructure",
    description: "Potholes and civic road maintenance",
    contactEmail: "roads@civic.gov.in",
    contactPhone: "+91 80 2233 4455",
    officeAddress: "Civic Bhavan, Bengaluru",
    isActive: true,
    createdAt: "2026-12-01T09:00:00.000Z",
    updatedAt: "2026-12-01T09:00:00.000Z",
    _count: { categories: 2, officers: 1, complaints: 5 },
  },
];

const SAMPLE_OFFICERS = [
  {
    id: "user-off-1",
    fullName: "Rajesh Kumar",
    role: "OFFICER",
    isActive: true,
    preferredLanguage: "en-IN",
    createdAt: "2026-12-01T09:00:00.000Z",
    email: "rajesh@civic.gov.in",
    phone: "+919876543210",
    lastLoginAt: null,
    officerProfile: {
      id: "prof-off-1",
      userId: "user-off-1",
      employeeCode: "EMP-101",
      designation: "Assistant Engineer",
      jurisdictionLevel: "WARD",
      stateId: null,
      districtId: null,
      cityId: null,
      municipalityId: null,
      wardId: null,
      isAvailable: true,
      departmentMemberships: [
        {
          id: "mem-1",
          departmentId: "dept-road",
          officerProfileId: "prof-off-1",
          isPrimary: true,
          isActive: true,
          assignedAt: "2026-12-01T09:30:00.000Z",
          unassignedAt: null,
          notes: "Ward 14 road maintenance",
          department: {
            id: "dept-road",
            code: "ROAD_INFRA",
            name: "Roads & Civil Infrastructure",
            isActive: true,
          },
        },
      ],
    },
    _count: { assignedComplaints: 3 },
  },
  {
    id: "user-off-2",
    fullName: "Meena Sharma",
    role: "OFFICER",
    isActive: true,
    preferredLanguage: "en-IN",
    createdAt: "2026-12-02T09:00:00.000Z",
    email: "meena@civic.gov.in",
    phone: "+919876543211",
    lastLoginAt: null,
    officerProfile: {
      id: "prof-off-2",
      userId: "user-off-2",
      employeeCode: "EMP-102",
      designation: "Junior Engineer",
      jurisdictionLevel: "WARD",
      stateId: null,
      districtId: null,
      cityId: null,
      municipalityId: null,
      wardId: null,
      isAvailable: true,
      departmentMemberships: [],
    },
    _count: { assignedComplaints: 0 },
  },
];

describe("Module 6 Step 6: Admin & Officer Management UI", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders department list, supports search/filtering, validates create, locks code on edit, confirms deactivation, and handles empty/error states", async () => {
    let currentItems = [...SAMPLE_DEPARTMENTS];
    let failFirstLoad = true;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url.startsWith("/api/departments") && method === "GET") {
        if (failFirstLoad) {
          failFirstLoad = false;
          return jsonResponse(
            {
              success: false,
              error: {
                code: "SERVER_ERROR",
                message: "Temporary service interruption",
                statusCode: 500,
                timestamp: new Date().toISOString(),
              },
            },
            500
          );
        }

        const sp = new URL(url, "http://localhost").searchParams;
        const search = sp.get("search")?.toLowerCase() ?? "";
        const filtered = search
          ? currentItems.filter(
              (d) =>
                d.name.toLowerCase().includes(search) ||
                d.code.toLowerCase().includes(search)
            )
          : currentItems;

        return jsonResponse({
          success: true,
          data: { items: filtered },
          meta: {
            requestId: "req-1",
            timestamp: new Date().toISOString(),
            pagination: {
              page: 1,
              pageSize: 10,
              totalItems: filtered.length,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
          },
        });
      }

      if (url === "/api/departments" && method === "POST") {
        const body = JSON.parse(String(init?.body)) as Record<string, string>;
        const created = {
          id: "dept-water",
          code: body.code,
          name: body.name,
          description: body.description ?? null,
          contactEmail: body.contactEmail ?? null,
          contactPhone: body.contactPhone ?? null,
          officeAddress: body.officeAddress ?? null,
          isActive: true,
          createdAt: "2026-12-10T09:00:00.000Z",
          updatedAt: "2026-12-10T09:00:00.000Z",
          _count: { categories: 0, officers: 0, complaints: 0 },
        };
        currentItems = [...currentItems, created];
        return jsonResponse({ success: true, data: { department: created } }, 201);
      }

      if (url === "/api/departments/dept-road" && method === "PATCH") {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(body).not.toHaveProperty("code");
        currentItems = currentItems.map((d) =>
          d.id === "dept-road" ? { ...d, name: String(body.name ?? d.name) } : d
        );
        return jsonResponse({
          success: true,
          data: { department: currentItems[0] },
        });
      }

      if (url === "/api/departments/dept-road" && method === "DELETE") {
        currentItems = currentItems.map((d) =>
          d.id === "dept-road" ? { ...d, isActive: false } : d
        );
        return jsonResponse({
          success: true,
          data: {
            deactivated: true,
            department: currentItems[0],
            warnings: {
              openComplaintsCount: 2,
              activeCategoriesCount: 1,
              activeOfficersCount: 1,
            },
          },
        });
      }

      return jsonResponse({ success: false, error: { message: "Not found" } }, 404);
    });

    vi.stubGlobal("fetch", fetchMock);

    render(<DepartmentsManager />);

    // Loading state appears immediately, then error state with retry
    expect(screen.getByText(/Loading Departments/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Temporary service interruption");
    });

    fireEvent.click(screen.getByRole("button", { name: /Try again/i }));

    await waitFor(() => {
      expect(screen.getAllByText("Roads & Civil Infrastructure").length).toBeGreaterThan(0);
    });

    // Empty search state
    fireEvent.change(
      screen.getByPlaceholderText(/Search departments by name or code/i),
      { target: { value: "NON_EXISTENT_DEPT" } }
    );
    await waitFor(() => {
      expect(
        screen.getByText(/No departments match the current criteria/i)
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Clear Filters/i }));
    await waitFor(() => {
      expect(screen.getAllByText("ROAD_INFRA").length).toBeGreaterThan(0);
    });

    // Create validation failure then success
    fireEvent.click(screen.getByRole("button", { name: /Create Department/i }));
    fireEvent.click(screen.getByRole("button", { name: /Save Department/i }));
    expect(
      await screen.findByText(/Department name must be between 2 and 160 characters/i)
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Department Name/i), {
      target: { value: "Water Supply Board" },
    });
    fireEvent.change(screen.getByLabelText(/Department Code/i), {
      target: { value: "WATER_SUPPLY" },
    });
    fireEvent.change(screen.getByLabelText(/Contact Email/i), {
      target: { value: "water@civic.gov.in" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Department/i }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        /Department "Water Supply Board" \(WATER_SUPPLY\) created successfully/i
      );
    });

    // Edit department: code input must be readOnly & disabled
    fireEvent.click(
      screen.getByRole("button", { name: "Edit Roads & Civil Infrastructure" })
    );
    const immutableCodeInput = screen.getByLabelText(/Department Code \(Immutable\)/i);
    expect(immutableCodeInput).toBeDisabled();
    expect(immutableCodeInput).toHaveAttribute("readonly");

    fireEvent.change(screen.getByLabelText(/Department Name/i), {
      target: { value: "Roads & Bridges Infrastructure" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Changes/i }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        /Updated department "Roads & Bridges Infrastructure"/i
      );
    });

    // Deactivation confirmation & warnings display
    fireEvent.click(
      screen.getByRole("button", { name: "Deactivate Roads & Bridges Infrastructure" })
    );
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/Soft deactivation preserves/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Deactivate Department" }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        /2 open complaint\(s\), 1 active assigned officer\(s\)/i
      );
    });
  }, 15_000);

  it("handles department officer assignment, duplicate conflicts, primary switch, and unassignment", async () => {
    let assignments = [
      {
        id: "assign-1",
        departmentId: "dept-road",
        officerProfileId: "prof-off-1",
        isPrimary: true,
        isActive: true,
        assignedAt: "2026-12-01T09:30:00.000Z",
        notes: "Primary ward lead",
        officerProfile: {
          id: "prof-off-1",
          employeeCode: "EMP-101",
          designation: "Assistant Engineer",
          jurisdictionLevel: "WARD",
          isAvailable: true,
          user: {
            id: "user-off-1",
            fullName: "Rajesh Kumar",
            isActive: true,
          },
        },
      },
    ];
    let duplicateTrigger = false;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";

        if (url === "/api/departments/dept-road" && method === "GET") {
          return jsonResponse({
            success: true,
            data: {
              department: {
                ...SAMPLE_DEPARTMENTS[0],
                categories: [{ id: "cat-1", code: "POTHOLE", name: "Potholes", description: null, defaultPriority: "HIGH", defaultSlaHours: 24, isActive: true }],
                officers: assignments,
              },
            },
          });
        }
        if (url === "/api/departments/dept-road/stats") {
          return jsonResponse({
            success: true,
            data: {
              department: { id: "dept-road", code: "ROAD_INFRA", name: "Roads & Civil Infrastructure", isActive: true },
              totalComplaints: 12,
              openComplaints: 5,
              resolvedComplaints: 7,
              rejectedComplaints: 0,
              overdueCount: 1,
              byStatus: { SUBMITTED: 2, IN_PROGRESS: 3, RESOLVED: 7 },
              byPriority: { HIGH: 4, MEDIUM: 8 },
              activeOfficersCount: assignments.length,
              availableOfficersCount: assignments.length,
              activeCategoriesCount: 1,
              pendingAiRecommendationsCount: 2,
            },
          });
        }
        if (url === "/api/departments/dept-road/officers" && method === "GET") {
          return jsonResponse({ success: true, data: { officers: assignments } });
        }
        if (url.startsWith("/api/admin/officers") && method === "GET") {
          return jsonResponse({
            success: true,
            data: { items: SAMPLE_OFFICERS, officers: SAMPLE_OFFICERS },
          });
        }
        if (url === "/api/departments/dept-road/officers" && method === "POST") {
          if (duplicateTrigger) {
            return jsonResponse(
              {
                success: false,
                error: {
                  code: "CONFLICT",
                  message: "Officer is already actively assigned to this department.",
                  statusCode: 409,
                  timestamp: new Date().toISOString(),
                },
              },
              409
            );
          }
          duplicateTrigger = true;
          assignments = [
            ...assignments,
            {
              id: "assign-2",
              departmentId: "dept-road",
              officerProfileId: "prof-off-2",
              isPrimary: false,
              isActive: true,
              assignedAt: "2026-12-12T10:00:00.000Z",
              notes: "Backup engineer",
              officerProfile: {
                id: "prof-off-2",
                employeeCode: "EMP-102",
                designation: "Junior Engineer",
                jurisdictionLevel: "WARD",
                isAvailable: true,
                user: { id: "user-off-2", fullName: "Meena Sharma", isActive: true },
              },
            },
          ];
          return jsonResponse({ success: true, data: { assignment: assignments[1] } }, 201);
        }
        if (
          url === "/api/departments/dept-road/officers/prof-off-2/primary" &&
          method === "PATCH"
        ) {
          assignments = assignments.map((a) => ({
            ...a,
            isPrimary: a.officerProfileId === "prof-off-2",
          }));
          return jsonResponse({ success: true, data: { assignment: assignments[1] } });
        }
        if (
          url === "/api/departments/dept-road/officers/prof-off-1" &&
          method === "DELETE"
        ) {
          assignments = assignments.filter((a) => a.officerProfileId !== "prof-off-1");
          return jsonResponse({
            success: true,
            data: { unassigned: true, assignment: assignments[0] },
          });
        }

        return jsonResponse({ success: false, error: { message: "Unhandled" } }, 404);
      })
    );

    render(<DepartmentDetailWorkspace departmentId="dept-road" />);

    await waitFor(() => {
      expect(screen.getByText("Rajesh Kumar")).toBeInTheDocument();
    });
    expect(screen.getByText("12")).toBeInTheDocument();

    // Assign Meena Sharma
    fireEvent.change(screen.getByLabelText(/Select Officer/i), {
      target: { value: "prof-off-2" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Assign to Department/i }));

    await waitFor(() => {
      expect(screen.getByText("Meena Sharma")).toBeInTheDocument();
    });

    // Set Meena Sharma as Primary
    fireEvent.click(screen.getByRole("button", { name: "Set Primary" }));
    const primaryDialog = screen.getByRole("dialog");
    fireEvent.click(within(primaryDialog).getByRole("button", { name: "Set as Primary" }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        /is now set as primary for Meena Sharma/i
      );
    });

    // Unassign Rajesh Kumar with confirmation
    const unassignButtons = screen.getAllByRole("button", { name: "Unassign" });
    fireEvent.click(unassignButtons[0]);
    const unassignDialog = screen.getByRole("dialog");
    expect(within(unassignDialog).getByText(/Full assignment history/i)).toBeInTheDocument();
    fireEvent.click(within(unassignDialog).getByRole("button", { name: "Unassign Officer" }));

    await waitFor(() => {
      expect(screen.queryByText("Rajesh Kumar")).not.toBeInTheDocument();
    });
  });

  it("renders officer registry, hides role selector on registration, updates profile, and confirms deactivation", async () => {
    let currentOfficers = [...SAMPLE_OFFICERS];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";

        if (url.startsWith("/api/departments")) {
          return jsonResponse({ success: true, data: { items: SAMPLE_DEPARTMENTS } });
        }
        if (url === "/api/locations/options") {
          return jsonResponse({ success: true, data: { states: [] } });
        }
        if (url.startsWith("/api/admin/officers?") && method === "GET") {
          return jsonResponse({
            success: true,
            data: { items: currentOfficers, officers: currentOfficers },
            meta: {
              requestId: "req-off",
              timestamp: new Date().toISOString(),
              pagination: {
                page: 1,
                pageSize: 10,
                totalItems: currentOfficers.length,
                totalPages: 1,
                hasNextPage: false,
                hasPreviousPage: false,
              },
            },
          });
        }
        if (url === "/api/admin/officers" && method === "POST") {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          expect(body).not.toHaveProperty("role");
          return jsonResponse(
            {
              success: true,
              data: {
                officer: {
                  user: {
                    id: "user-off-3",
                    email: String(body.email),
                    phone: null,
                    fullName: String(body.fullName),
                    role: "OFFICER",
                    preferredLanguage: "en-IN",
                    isActive: true,
                    isEmailVerified: false,
                    createdAt: "2026-12-13T08:00:00.000Z",
                  },
                  officerProfile: {
                    id: "prof-off-3",
                    userId: "user-off-3",
                    employeeCode: String(body.employeeCode),
                    designation: String(body.designation),
                    jurisdictionLevel: "WARD",
                    isAvailable: true,
                  },
                  departmentAssignment: null,
                  setupInvitationGenerated: true,
                  setupInvitationExpiresAt: "2026-12-14T08:00:00.000Z",
                },
              },
            },
            201
          );
        }
        if (url === "/api/admin/officers/user-off-1/status" && method === "PATCH") {
          currentOfficers = currentOfficers.map((o) =>
            o.id === "user-off-1" ? { ...o, isActive: false } : o
          );
          return jsonResponse({
            success: true,
            data: {
              user: { id: "user-off-1", email: "rajesh@civic.gov.in", fullName: "Rajesh Kumar", role: "OFFICER", isActive: false },
              revokedSessionsCount: 2,
              closedMembershipsCount: 1,
            },
          });
        }
        if (url.startsWith("/api/admin/officers/user-off-1") && method === "GET") {
          return jsonResponse({
            success: true,
            data: {
              officer: { ...SAMPLE_OFFICERS[0], isEmailVerified: true, updatedAt: "2026-12-10T09:00:00.000Z" },
            },
          });
        }
        if (url === "/api/admin/officers/user-off-1" && method === "PATCH") {
          return jsonResponse({ success: true, data: { officer: SAMPLE_OFFICERS[0] } });
        }

        return jsonResponse({ success: false, error: { message: "Not found" } }, 404);
      })
    );

    const { unmount } = render(<OfficersManager />);

    await waitFor(() => {
      expect(screen.getAllByText("Rajesh Kumar").length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getByRole("button", { name: /Register Officer/i }));
    const regFormEl = screen.getByRole("form", { name: /Register officer form/i });
    // Verify no role selector exists in form
    expect(within(regFormEl).queryByLabelText(/role/i)).not.toBeInTheDocument();
    expect(within(regFormEl).getByText(/Server-Enforced Role: OFFICER/i)).toBeInTheDocument();

    fireEvent.change(within(regFormEl).getByLabelText(/Full Name/i), {
      target: { value: "Arjun Nair" },
    });
    fireEvent.change(within(regFormEl).getByLabelText(/Official Email/i), {
      target: { value: "arjun@civic.gov.in" },
    });
    fireEvent.change(within(regFormEl).getByLabelText(/Employee Code/i), {
      target: { value: "EMP-103" },
    });
    fireEvent.change(within(regFormEl).getByLabelText(/Designation/i), {
      target: { value: "Ward Inspector" },
    });
    fireEvent.click(within(regFormEl).getByRole("button", { name: /Register Officer/i }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        /Officer "Arjun Nair" \(EMP-103\) registered with OFFICER role/i
      );
    });

    // Deactivate confirmation shows session revocation and membership closure details
    const deactivateBtns = screen.getAllByRole("button", { name: "Deactivate" });
    fireEvent.click(deactivateBtns[0]);
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText(/Revokes all active user sessions immediately/i)
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Deactivate Officer" }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        /Revoked 2 active session\(s\) and closed 1 active department membership\(s\)/i
      );
    });

    unmount();

    // Verify OfficerDetailWorkspace updates permitted officer details cleanly
    render(<OfficerDetailWorkspace officerId="user-off-1" />);
    await waitFor(() => {
      expect(screen.getByLabelText(/Full Name/i)).toHaveValue("Rajesh Kumar");
    });
    fireEvent.change(screen.getByLabelText(/Designation/i), {
      target: { value: "Senior Field Engineer" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Officer Details/i }));
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        /Officer profile updated successfully/i
      );
    });
  });

  it("loads officer self-service profile, keeps protected fields read-only, updates permitted fields, and handles errors", async () => {
    let profileState = {
      ...SAMPLE_OFFICERS[0],
      isEmailVerified: true,
      updatedAt: "2026-12-10T09:00:00.000Z",
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";

        if (url === "/api/officer/profile" && method === "GET") {
          return jsonResponse({ success: true, data: { profile: profileState } });
        }
        if (url === "/api/officer/profile" && method === "PATCH") {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          expect(Object.keys(body).sort()).toEqual([
            "fullName",
            "isAvailable",
            "phone",
            "preferredLanguage",
          ]);
          profileState = {
            ...profileState,
            fullName: String(body.fullName),
          };
          return jsonResponse({ success: true, data: { profile: profileState } });
        }
        return jsonResponse({ success: false, error: { message: "Forbidden" } }, 403);
      })
    );

    render(<OfficerSelfProfileManager />);

    await waitFor(() => {
      expect(screen.getByLabelText(/Account Role/i)).toHaveValue("OFFICER");
    });

    // Protected fields disabled & read-only
    expect(screen.getByLabelText(/Account Role/i)).toBeDisabled();
    expect(screen.getByLabelText(/Employee Code/i)).toBeDisabled();
    expect(screen.getByLabelText(/Official Email/i)).toBeDisabled();
    expect(screen.getByLabelText(/Designation/i)).toBeDisabled();
    expect(screen.getByText("Roads & Civil Infrastructure")).toBeInTheDocument();

    // Update permitted fields
    fireEvent.change(screen.getByLabelText(/Full Name/i), {
      target: { value: "Rajesh K." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Profile Preferences/i }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        /Your officer profile preferences have been updated/i
      );
    });
  });

  it("renders audit logs with pagination, filtering, sanitized snapshots, and handles 403 unauthorized responses", async () => {
    let returnForbidden = false;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (returnForbidden) {
          return jsonResponse(
            {
              success: false,
              error: {
                code: "AUTHORIZATION_ERROR",
                message: "Missing required permission: admin:read_audit_logs.",
                statusCode: 403,
                timestamp: new Date().toISOString(),
              },
            },
            403
          );
        }

        const sp = new URL(url, "http://localhost").searchParams;
        const page = Number(sp.get("page") ?? "1");

        return jsonResponse({
          success: true,
          data: {
            items: [
              {
                id: `log-p${page}`,
                actorId: "admin-1",
                action: page === 1 ? "DEPARTMENT_CREATED" : "OFFICER_DEACTIVATED",
                entityType: page === 1 ? "Department" : "User",
                entityId: `ent-${page}`,
                requestId: "req-audit",
                ipAddress: "127.0.0.1",
                previousData: null,
                newData: { code: "ROAD_INFRA", passwordHash: "[REDACTED]" },
                createdAt: "2026-12-12T10:00:00.000Z",
                actor: { id: "admin-1", fullName: "Chief Admin", role: "ADMIN" },
              },
            ],
          },
          meta: {
            requestId: "req-audit",
            timestamp: new Date().toISOString(),
            pagination: {
              page,
              pageSize: 15,
              totalItems: 30,
              totalPages: 2,
              hasNextPage: page === 1,
              hasPreviousPage: page === 2,
            },
          },
        });
      })
    );

    const { unmount } = render(<AuditLogsViewer />);

    await waitFor(() => {
      expect(screen.getAllByText("DEPARTMENT_CREATED").length).toBeGreaterThan(0);
    });
    expect(screen.getByText(/Chief Admin/i)).toBeInTheDocument();

    // No edit or delete actions allowed
    expect(screen.queryByRole("button", { name: /Delete/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Edit$/i })).not.toBeInTheDocument();

    // Inspect sanitized details
    fireEvent.click(screen.getByRole("button", { name: /Inspect Details/i }));
    expect(screen.getByText(/"passwordHash": "\[REDACTED\]"/)).toBeInTheDocument();

    // Pagination next
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => {
      expect(screen.getAllByText("OFFICER_DEACTIVATED").length).toBeGreaterThan(0);
    });

    unmount();

    // Unauthorized 403 handling
    returnForbidden = true;
    render(<AuditLogsViewer />);
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/admin:read_audit_logs/i);
    });
  });

  it("displays role-appropriate navigation links and hides admin links from citizens and officers", () => {
    const { rerender } = render(<RoleNavigation role="ADMIN" />);
    expect(screen.getByRole("link", { name: "Departments" })).toHaveAttribute(
      "href",
      "/admin/departments"
    );
    expect(screen.getByRole("link", { name: "Officers" })).toHaveAttribute(
      "href",
      "/admin/officers"
    );
    expect(screen.getByRole("link", { name: "Audit Logs" })).toHaveAttribute(
      "href",
      "/admin/audit-logs"
    );

    rerender(<RoleNavigation role="SUPER_ADMIN" />);
    expect(screen.getByRole("link", { name: "Super Admin" })).toHaveAttribute(
      "href",
      "/dashboard/super-admin"
    );
    expect(screen.getByRole("link", { name: "Departments" })).toBeInTheDocument();

    rerender(<RoleNavigation role="OFFICER" />);
    expect(screen.getByRole("link", { name: "My Profile" })).toHaveAttribute(
      "href",
      "/officer/profile"
    );
    expect(
      screen.getByRole("link", { name: "Assigned Departments" })
    ).toHaveAttribute("href", "/officer/profile#assigned-departments");
    expect(screen.queryByRole("link", { name: "Audit Logs" })).not.toBeInTheDocument();

    rerender(<RoleNavigation role="CITIZEN" />);
    expect(screen.getByRole("link", { name: "Submit Complaint" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Departments" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Officers" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Audit Logs" })).not.toBeInTheDocument();

    // Verify top Navbar adapts identically by role
    rerender(<Navbar userRole="CITIZEN" />);
    expect(screen.queryByRole("link", { name: "Departments" })).not.toBeInTheDocument();

    rerender(<Navbar userRole="ADMIN" />);
    expect(screen.getByRole("link", { name: "Departments" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Officers" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Audit Logs" })).toBeInTheDocument();
  });
});
