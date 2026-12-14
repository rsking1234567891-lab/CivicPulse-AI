import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Navbar } from "@/components/layout/navbar";
import {
  NotificationBell,
  NotificationInbox,
  NotificationPreferencesForm,
} from "@/features/notifications";

vi.mock("next/navigation", () => ({
  usePathname: () => "/notifications",
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}));

function getRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const SAMPLE_NOTIFICATIONS = [
  {
    id: "cnotif0000000000000000001",
    complaintId: "ccomp0000000000000000001",
    channel: "IN_APP",
    status: "SENT",
    title: "Officer Assigned to CP-2026-000042",
    message: "Your complaint has been assigned to Officer Kavitha.",
    metadata: {
      complaintNumber: "CP-2026-000042",
      eventType: "COMPLAINT_ASSIGNED",
    },
    sentAt: "2026-12-13T10:00:00.000Z",
    readAt: null,
    createdAt: "2026-12-13T10:00:00.000Z",
  },
  {
    id: "cnotif0000000000000000002",
    complaintId: "ccomp0000000000000000001",
    channel: "IN_APP",
    status: "READ",
    title: "Complaint CP-2026-000042 Submitted",
    message: "Your complaint has been registered.",
    metadata: {
      complaintNumber: "CP-2026-000042",
      eventType: "COMPLAINT_SUBMITTED",
    },
    sentAt: "2026-12-13T09:00:00.000Z",
    readAt: "2026-12-13T09:30:00.000Z",
    createdAt: "2026-12-13T09:00:00.000Z",
  },
];

describe("Module 7 Step 4: Frontend Notification UI", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("hides notification bell when unauthenticated and renders unread count + 99+ overflow on authenticated Navbar", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = getRequestUrl(input);
      if (url.includes("/api/notifications/unread-count")) {
        return jsonResponse({ success: true, data: { unreadCount: 120 }, meta: { requestId: "r1", timestamp: "" } });
      }
      return jsonResponse({ success: true, data: {} });
    });

    const { rerender } = render(<Navbar userRole={null} />);
    expect(
      screen.queryByRole("button", { name: /Notifications/i })
    ).not.toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();

    rerender(<Navbar userRole="CITIZEN" />);
    const bellButton = await screen.findByRole("button", {
      name: /Notifications \(120 unread\)/i,
    });
    expect(bellButton).toBeInTheDocument();
    expect(screen.getByTestId("notification-unread-badge")).toHaveTextContent(
      "99+"
    );
  });

  it("opens NotificationBell dropdown, marks selected unread notification as read, navigates to inbox, and closes on Escape", async () => {
    let unreadCount = 1;
    let items = [...SAMPLE_NOTIFICATIONS];

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? "GET";

      if (url.includes("/api/notifications/unread-count")) {
        return jsonResponse({
          success: true,
          data: { unreadCount },
          meta: { requestId: "req-count", timestamp: new Date().toISOString() },
        });
      }

      if (url.includes(`/api/notifications/${SAMPLE_NOTIFICATIONS[0].id}/read`) && method === "PATCH") {
        unreadCount = 0;
        const updated = {
          ...items[0],
          status: "READ",
          readAt: "2026-12-13T10:15:00.000Z",
        };
        items = [updated, items[1]];
        return jsonResponse({
          success: true,
          data: { notification: updated },
          meta: { requestId: "req-read", timestamp: new Date().toISOString() },
        });
      }

      if (url.includes("/api/notifications")) {
        return jsonResponse({
          success: true,
          data: { notifications: items },
          meta: {
            requestId: "req-list",
            timestamp: new Date().toISOString(),
            pagination: {
              page: 1,
              pageSize: 6,
              totalItems: 2,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
          },
        });
      }

      return jsonResponse({ success: false, error: { code: "NOT_FOUND", message: "Unknown route" } }, 404);
    });

    render(<NotificationBell />);

    const bell = await screen.findByRole("button", {
      name: /Notifications \(1 unread\)/i,
    });
    fireEvent.click(bell);

    expect(
      await screen.findByRole("dialog", { name: "Recent Notifications" })
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Officer Assigned to CP-2026-000042")
    ).toBeInTheDocument();

    const inboxLink = screen.getByRole("link", {
      name: /View All Notifications/i,
    });
    expect(inboxLink).toHaveAttribute("href", "/notifications");
    expect(
      screen.getByRole("link", { name: /Notification preferences/i })
    ).toHaveAttribute("href", "/notifications/preferences");

    fireEvent.click(
      screen.getByRole("button", {
        name: /Officer Assigned to CP-2026-000042/i,
      })
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        `/api/notifications/${SAMPLE_NOTIFICATIONS[0].id}/read`,
        expect.objectContaining({ method: "PATCH", credentials: "same-origin" })
      );
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("notification-unread-badge")
      ).not.toBeInTheDocument();
    });

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Recent Notifications" })
      ).not.toBeInTheDocument();
    });
  });

  it("supports NotificationInbox loading, error recovery, empty state, filters, pagination, mark-as-read, and mark-all-as-read", async () => {
    let failInitial = true;
    let emptyMode = false;
    let unreadCount = 2;
    let page1Items = [
      ...SAMPLE_NOTIFICATIONS,
      {
        ...SAMPLE_NOTIFICATIONS[0],
        id: "cnotif0000000000000000009",
        title: "Priority Updated on CP-2026-000042",
      },
    ];
    const requestedUrls: string[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? "GET";
      requestedUrls.push(`${method} ${url}`);

      if (failInitial) {
        return jsonResponse(
          {
            success: false,
            error: {
              code: "INTERNAL_SERVER_ERROR",
              message: "Temporary notification outage",
              statusCode: 500,
              requestId: "r-err",
              timestamp: new Date().toISOString(),
            },
          },
          500
        );
      }

      if (url.includes("/api/notifications/unread-count")) {
        return jsonResponse({
          success: true,
          data: { unreadCount },
          meta: { requestId: "r-cnt", timestamp: new Date().toISOString() },
        });
      }

      if (url.includes("/api/notifications/read-all") && method === "PATCH") {
        unreadCount = 0;
        const readAt = "2026-12-13T11:00:00.000Z";
        page1Items = page1Items.map((i) => ({ ...i, status: "READ", readAt }));
        return jsonResponse({
          success: true,
          data: { updatedCount: 1, readAt },
          meta: { requestId: "r-all", timestamp: new Date().toISOString() },
        });
      }

      if (
        url.includes(`/api/notifications/${SAMPLE_NOTIFICATIONS[0].id}/read`) &&
        method === "PATCH"
      ) {
        unreadCount = Math.max(0, unreadCount - 1);
        const updated = {
          ...page1Items[0],
          status: "READ",
          readAt: "2026-12-13T10:20:00.000Z",
        };
        page1Items = page1Items.map((entry, idx) => (idx === 0 ? updated : entry));
        return jsonResponse({
          success: true,
          data: { notification: updated },
          meta: { requestId: "r-one", timestamp: new Date().toISOString() },
        });
      }

      const parsedUrl = new URL(url, "http://localhost:3000");
      const page = Number(parsedUrl.searchParams.get("page") ?? "1");

      if (emptyMode) {
        return jsonResponse({
          success: true,
          data: { notifications: [] },
          meta: {
            requestId: "r-empty",
            timestamp: new Date().toISOString(),
            pagination: {
              page: 1,
              pageSize: 15,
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
        data: {
          notifications:
            page === 2
              ? [
                  {
                    ...SAMPLE_NOTIFICATIONS[1],
                    id: "cnotif0000000000000000003",
                    title: "Page 2 Historical Alert",
                  },
                ]
              : page1Items,
        },
        meta: {
          requestId: "r-list",
          timestamp: new Date().toISOString(),
          pagination: {
            page,
            pageSize: 15,
            totalItems: 16,
            totalPages: 2,
            hasNextPage: page === 1,
            hasPreviousPage: page === 2,
          },
        },
      });
    });

    render(<NotificationInbox />);

    // Loading state first, then Error state
    expect(screen.getByText(/Loading notifications/i)).toBeInTheDocument();
    expect(
      await screen.findByText(/Could not load notifications/i)
    ).toBeInTheDocument();

    // Retry succeeds
    failInitial = false;
    fireEvent.click(screen.getByRole("button", { name: /Try again/i }));

    expect(
      await screen.findByText("Officer Assigned to CP-2026-000042")
    ).toBeInTheDocument();
    expect(screen.getByText("2 unread")).toBeInTheDocument();

    // Mark individual notification as read
    const markReadButtons = screen.getAllByRole("button", { name: /Mark as read/i });
    fireEvent.click(markReadButtons[0]);
    expect(
      await screen.findByText("Notification marked as read.")
    ).toBeInTheDocument();
    expect(screen.getByText("1 unread")).toBeInTheDocument();

    // Filter unreadOnly=true
    fireEvent.change(screen.getByLabelText("Status Filter"), {
      target: { value: "UNREAD" },
    });
    await waitFor(() => {
      expect(
        requestedUrls.some((u) => u.includes("unreadOnly=true"))
      ).toBe(true);
    });

    // Reset back to ALL and test Mark All as Read
    fireEvent.change(screen.getByLabelText("Status Filter"), {
      target: { value: "ALL" },
    });
    await screen.findByText("Officer Assigned to CP-2026-000042");

    fireEvent.click(screen.getByRole("button", { name: /Mark All as Read/i }));
    expect(
      await screen.findByText(/Marked 1 notification as read/i)
    ).toBeInTheDocument();
    expect(screen.getByText("0 unread")).toBeInTheDocument();

    // Pagination Next -> Page 2
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(
      await screen.findByText("Page 2 Historical Alert")
    ).toBeInTheDocument();

    // Empty filtered state
    emptyMode = true;
    fireEvent.change(screen.getByLabelText("Channel Filter"), {
      target: { value: "EMAIL" },
    });
    expect(
      await screen.findByText(/No notifications match these filters/i)
    ).toBeInTheDocument();
  });

  it("loads NotificationPreferencesForm, disables/prevents empty submission, updates changed preferences, and surfaces API errors", async () => {
    let savedPrefs = {
      emailEnabled: true,
      smsEnabled: true,
      inAppEnabled: true,
      pushEnabled: false,
      digestFrequency: "IMMEDIATE",
      updatedAt: "2026-12-13T10:00:00.000Z",
    };
    let failNextPatch = true;
    const patchBodies: unknown[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = init?.method ?? "GET";

      if (url.includes("/api/notifications/preferences") && method === "GET") {
        return jsonResponse({
          success: true,
          data: { preferences: savedPrefs },
          meta: { requestId: "p-get", timestamp: new Date().toISOString() },
        });
      }

      if (url.includes("/api/notifications/preferences") && method === "PATCH") {
        const parsed = JSON.parse(String(init?.body ?? "{}"));
        patchBodies.push(parsed);

        if (failNextPatch) {
          return jsonResponse(
            {
              success: false,
              error: {
                code: "RATE_LIMIT_EXCEEDED",
                message: "Too many attempts. Please wait before trying again.",
                statusCode: 429,
                requestId: "p-429",
                timestamp: new Date().toISOString(),
              },
            },
            429
          );
        }

        savedPrefs = {
          ...savedPrefs,
          ...parsed,
          updatedAt: "2026-12-13T11:05:00.000Z",
        };
        return jsonResponse({
          success: true,
          data: { preferences: savedPrefs },
          meta: { requestId: "p-patch", timestamp: new Date().toISOString() },
        });
      }

      return jsonResponse({ success: false }, 404);
    });

    render(<NotificationPreferencesForm />);

    const emailSwitch = await screen.findByRole("switch", {
      name: "Email Notifications",
    });
    expect(emailSwitch).toHaveAttribute("aria-checked", "true");
    expect(screen.getAllByText(/Provider Inactive/i)).toHaveLength(2);

    const saveButton = screen.getByRole("button", { name: /Save Preferences/i });
    expect(saveButton).toBeDisabled();

    // Prevent empty submit even if form submit event fires directly
    const form = saveButton.closest("form")!;
    fireEvent.submit(form);
    expect(
      await screen.findByText(/No preference changes detected to save/i)
    ).toBeInTheDocument();
    expect(patchBodies).toHaveLength(0);

    // Toggle Email and change digest frequency
    fireEvent.click(emailSwitch);
    expect(emailSwitch).toHaveAttribute("aria-checked", "false");
    fireEvent.change(screen.getByLabelText("Digest Frequency"), {
      target: { value: "DAILY" },
    });

    expect(saveButton).toBeEnabled();

    // First save fails with 429 -> shows friendly rate-limit error & keeps edited UI values
    fireEvent.click(saveButton);
    expect(
      await screen.findByText(/Too many notification requests/i)
    ).toBeInTheDocument();
    expect(emailSwitch).toHaveAttribute("aria-checked", "false");

    // Second save succeeds
    failNextPatch = false;
    fireEvent.click(saveButton);
    expect(
      await screen.findByText(/Notification preferences saved successfully/i)
    ).toBeInTheDocument();
    expect(patchBodies[1]).toEqual({
      emailEnabled: false,
      digestFrequency: "DAILY",
    });
    expect(saveButton).toBeDisabled();
  });
});
