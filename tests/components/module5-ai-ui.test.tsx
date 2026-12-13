import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AIInsightsPanel } from "@/features/complaints/components/ai-insights-panel";
import { AIRecommendationActions } from "@/features/complaints/components/ai-recommendation-actions";
import { ComplaintForm } from "@/features/complaints/components/complaint-form";

const mockPush = vi.fn();
const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
  }),
}));

const CATEGORIES_PAYLOAD = {
  success: true,
  data: {
    categories: [
      {
        id: "cat-road",
        code: "ROAD_DAMAGE",
        name: "Road Damage",
        description: "Potholes and road damage",
        defaultPriority: "MEDIUM",
        defaultSlaHours: 48,
        department: {
          id: "dept-road",
          code: "ROAD_INFRA",
          name: "Roads & Civil Infrastructure",
        },
      },
      {
        id: "cat-water",
        code: "WATER_SUPPLY",
        name: "Water Supply",
        description: "Water pipe leaks",
        defaultPriority: "HIGH",
        defaultSlaHours: 24,
        department: {
          id: "dept-water",
          code: "WATER_SANITATION",
          name: "Water Supply & Sanitation",
        },
      },
    ],
  },
};

const LOCATIONS_PAYLOAD = {
  success: true,
  data: {
    states: [
      {
        id: "state-ka",
        code: "KA",
        name: "Karnataka",
        districts: [
          {
            id: "dist-blr",
            code: "KA-BLR",
            name: "Bengaluru Urban",
            cities: [],
            municipalities: [],
          },
        ],
      },
    ],
  },
};

const SAMPLE_ANALYSES = [
  {
    id: "ana-1",
    provider: "gemini",
    modelName: "gemini-2.5-flash",
    predictedCategoryCode: "WATER_SUPPLY",
    predictedCategoryName: "Water Supply",
    predictedDepartmentCode: "WATER_SANITATION",
    predictedDepartmentName: "Water Supply & Sanitation",
    predictedPriority: "CRITICAL" as const,
    confidenceScore: 0.93,
    sentimentScore: -0.78,
    summary: "Burst drinking water main causing severe roadway flooding.",
    keywords: ["water main burst", "flooding"],
    analyzedAt: "2026-12-13T04:00:00.000Z",
  },
];

const SAMPLE_RECOMMENDATIONS = [
  {
    id: "rec-1",
    recommendedDepartmentId: "dept-water",
    recommendedDepartment: {
      id: "dept-water",
      code: "WATER_SANITATION",
      name: "Water Supply & Sanitation",
    },
    recommendedPriority: "CRITICAL" as const,
    suggestedAction: "Dispatch emergency valve isolation crew immediately.",
    confidenceScore: 0.93,
    isAccepted: null,
    createdAt: "2026-12-13T04:00:00.000Z",
  },
];

describe("Module 5 Step 5: Frontend AI UI Integration", () => {
  beforeEach(() => {
    mockPush.mockReset();
    mockRefresh.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("displays draft AI suggestions on ComplaintForm without auto-overwriting citizen inputs, and allows manual apply or submission when AI is unavailable", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === "/api/complaints/categories") {
        return new Response(JSON.stringify(CATEGORIES_PAYLOAD), { status: 200 });
      }
      if (url === "/api/locations/options") {
        return new Response(JSON.stringify(LOCATIONS_PAYLOAD), { status: 200 });
      }
      if (url === "/api/ai/analyze-draft") {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              suggestedCategoryCode: "WATER_SUPPLY",
              suggestedCategoryName: "Water Supply",
              suggestedDepartmentCode: "WATER_SANITATION",
              suggestedDepartmentName: "Water Supply & Sanitation",
              suggestedPriority: "CRITICAL",
              confidenceScore: 0.94,
              summary: "Potable water pipeline rupture flooding main junction.",
              keywords: ["water pipeline", "flooding"],
              suggestedAction: "Dispatch water isolation valve crew immediately.",
            },
          }),
          { status: 200 }
        );
      }
      if (url === "/api/complaints") {
        return new Response(
          JSON.stringify({
            success: true,
            data: { id: "cmp-created-1", complaintNumber: "CP-2026-000010" },
          }),
          { status: 201 }
        );
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    vi.stubGlobal("fetch", fetchMock);

    render(<ComplaintForm />);

    await waitFor(() => {
      expect(
        screen.getByRole("option", { name: /Road Damage/ })
      ).toBeInTheDocument();
    });

    const categorySelect = screen.getByLabelText(
      /Complaint Category/
    ) as HTMLSelectElement;
    const prioritySelect = screen.getByLabelText(
      /Priority Level/
    ) as HTMLSelectElement;

    fireEvent.change(categorySelect, { target: { value: "cat-road" } });
    fireEvent.change(prioritySelect, { target: { value: "LOW" } });

    fireEvent.change(screen.getByLabelText(/Complaint Title/), {
      target: { value: "Broken water main flooding MG Road" },
    });
    fireEvent.change(screen.getByLabelText(/Detailed Description/), {
      target: {
        value:
          "Clean drinking water has been flooding the main carriageway for 3 hours.",
      },
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Get AI Triage Suggestion" })
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Potable water pipeline rupture flooding main junction/)
      ).toBeInTheDocument();
    });

    expect(screen.getByText(/Category: Water Supply/)).toBeInTheDocument();
    expect(
      screen.getByText(/Dept: Water Supply & Sanitation/)
    ).toBeInTheDocument();
    expect(screen.getByText(/94% confidence/)).toBeInTheDocument();

    // Must NOT automatically overwrite citizen selections
    expect(categorySelect.value).toBe("cat-road");
    expect(prioritySelect.value).toBe("LOW");

    // Clicking Apply explicitly updates citizen selections
    fireEvent.click(
      screen.getByRole("button", { name: "Apply Suggested Category & Priority" })
    );
    expect(categorySelect.value).toBe("cat-water");
    expect(prioritySelect.value).toBe("CRITICAL");

    // Select location and submit normally
    fireEvent.change(screen.getByLabelText(/State \/ UT/), {
      target: { value: "state-ka" },
    });
    fireEvent.change(screen.getByLabelText(/District/), {
      target: { value: "dist-blr" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit Complaint" }));

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith("/complaints/cmp-created-1");
    });
  });

  it("handles unavailable AI draft endpoint gracefully without blocking submission", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (input) => {
        const url = String(input);
        if (url === "/api/complaints/categories") {
          return new Response(JSON.stringify(CATEGORIES_PAYLOAD), { status: 200 });
        }
        if (url === "/api/locations/options") {
          return new Response(JSON.stringify(LOCATIONS_PAYLOAD), { status: 200 });
        }
        if (url === "/api/ai/analyze-draft") {
          return new Response(
            JSON.stringify({
              success: false,
              error: {
                code: "EXTERNAL_SERVICE_ERROR",
                message: "AI triage service is currently unavailable. Please try again later.",
              },
            }),
            { status: 503 }
          );
        }
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      })
    );

    render(<ComplaintForm />);

    await waitFor(() => {
      expect(
        screen.getByRole("option", { name: /Road Damage/ })
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Complaint Title/), {
      target: { value: "Deep pothole near bus bay" },
    });
    fireEvent.change(screen.getByLabelText(/Detailed Description/), {
      target: {
        value: "Large pothole obstructing traffic flow near the central bus bay.",
      },
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Get AI Triage Suggestion" })
    );

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "AI triage service is currently unavailable"
      );
    });
    expect(
      screen.getByRole("button", { name: "Submit Complaint" })
    ).not.toBeDisabled();
  });

  it("enforces role-based UI visibility on AIInsightsPanel for CITIZEN, OFFICER, and ADMIN", () => {
    // 1) Citizen sees analysis summary/keywords, NO Run button, NO Accept/Reject actions
    const { rerender } = render(
      <AIInsightsPanel
        complaintId="cmp-1"
        viewerRole="CITIZEN"
        analyses={SAMPLE_ANALYSES}
        recommendations={[]}
      />
    );

    expect(
      screen.getByText(/Burst drinking water main causing severe roadway flooding/)
    ).toBeInTheDocument();
    expect(screen.getByText("93% confidence")).toBeInTheDocument();
    expect(screen.getByText("High Urgency / Distress")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /AI Analysis/ })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Accept" })
    ).not.toBeInTheDocument();

    // 2) Officer sees Run/Re-run button and read-only recommendation insights, NO Accept/Reject
    rerender(
      <AIInsightsPanel
        complaintId="cmp-1"
        viewerRole="OFFICER"
        analyses={SAMPLE_ANALYSES}
        recommendations={SAMPLE_RECOMMENDATIONS}
      />
    );

    expect(
      screen.getByRole("button", { name: "Re-run AI Analysis" })
    ).toBeInTheDocument();
    expect(screen.getByText("Pending Admin Review")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Accept" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Reject" })
    ).not.toBeInTheDocument();

    // 3) Admin sees Run/Re-run button AND Accept/Reject buttons
    rerender(
      <AIInsightsPanel
        complaintId="cmp-1"
        viewerRole="ADMIN"
        analyses={SAMPLE_ANALYSES}
        recommendations={SAMPLE_RECOMMENDATIONS}
      />
    );

    expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reject" })).toBeInTheDocument();
  });

  it("requires confirmation before Accept/Reject on AIRecommendationActions and refreshes data", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: {} }), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AIRecommendationActions
        complaintId="cmp-1"
        recommendationId="rec-1"
        recommendedDepartmentName="Water Supply & Sanitation"
        recommendedPriority="CRITICAL"
      />
    );

    // Click Accept -> shows confirmation prompt first (does NOT call API yet)
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      screen.getByText(/Confirm accepting AI recommendation\?/)
    ).toBeInTheDocument();

    // Cancel works cleanly
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(
      screen.queryByText(/Confirm accepting AI recommendation\?/)
    ).not.toBeInTheDocument();

    // Confirm Reject calls PATCH /recommendations/rec-1 and refreshes
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    fireEvent.change(screen.getByLabelText("Optional review notes"), {
      target: { value: "Keep current assignment." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm Reject" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/complaints/cmp-1/recommendations/rec-1",
        expect.objectContaining({
          method: "PATCH",
        })
      );
    });
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Recommendation rejected; complaint fields unchanged."
    );
  });
});
