import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CitizenRegisterPage from "@/app/register/page";
import { ComplaintForm } from "@/features/complaints/components/complaint-form";
import { OfficerDetailWorkspace } from "@/features/officers/components/officer-detail-workspace";
import { OfficersManager } from "@/features/officers/components/officers-manager";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => "/register",
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const SAMPLE_STATES = [
  { id: "st-dl", code: "DL", name: "Delhi", divisionType: "UNION_TERRITORY" },
  { id: "st-ka", code: "KA", name: "Karnataka", divisionType: "STATE" },
  { id: "st-tn", code: "TN", name: "Tamil Nadu", divisionType: "STATE" },
];

const DISTRICTS_BY_STATE: Record<string, Array<{ id: string; code: string; name: string }>> = {
  "st-dl": [{ id: "dist-nd", code: "DL-ND", name: "New Delhi" }],
  "st-ka": [{ id: "dist-blr", code: "KA-BLR", name: "Bengaluru Urban" }],
  "st-tn": [
    { id: "dist-che", code: "TN-CHE", name: "Chennai" },
    { id: "dist-mdu", code: "TN-MDU", name: "Madurai" },
  ],
};

const CITIES_BY_DISTRICT: Record<string, Array<{ id: string; code: string; name: string }>> = {
  "dist-nd": [{ id: "city-ndmc", code: "DL-ND-CITY", name: "New Delhi Municipal Council" }],
  "dist-blr": [{ id: "city-blr", code: "KA-BLR-CITY", name: "Bengaluru" }],
  "dist-che": [{ id: "city-gcc", code: "TN-CHE-CITY", name: "Greater Chennai Corporation" }],
  "dist-mdu": [],
};

function installCascadingLocationFetchMock(extraHandler?: (url: string, init?: RequestInit) => Response | null) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();

    if (extraHandler) {
      const custom = extraHandler(url, init);
      if (custom) return custom;
    }

    if (url === "/api/locations/states") {
      return jsonResponse({ success: true, data: { states: SAMPLE_STATES } });
    }
    if (url.startsWith("/api/locations/districts")) {
      const stateId = new URL(url, "http://localhost").searchParams.get("stateId") ?? "";
      return jsonResponse({
        success: true,
        data: { stateId, districts: DISTRICTS_BY_STATE[stateId] ?? [] },
      });
    }
    if (url.startsWith("/api/locations/cities")) {
      const districtId = new URL(url, "http://localhost").searchParams.get("districtId") ?? "";
      return jsonResponse({
        success: true,
        data: { districtId, cities: CITIES_BY_DISTRICT[districtId] ?? [] },
      });
    }
    if (url.startsWith("/api/locations/municipalities")) {
      return jsonResponse({ success: true, data: { municipalities: [] } });
    }
    if (url.startsWith("/api/locations/wards")) {
      return jsonResponse({ success: true, data: { wards: [] } });
    }
    if (url.startsWith("/api/locations/localities")) {
      return jsonResponse({ success: true, data: { localities: [] } });
    }

    return jsonResponse({ success: true, data: {} });
  });

  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("Frontend Cascading India Location Dropdowns", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("Citizen Registration page groups States and UTs, loads only matching districts, and resets city on change", async () => {
    installCascadingLocationFetchMock();
    render(<CitizenRegisterPage />);

    await waitFor(() => {
      expect(screen.getByRole("option", { name: "Tamil Nadu" })).toBeInTheDocument();
      expect(screen.getByRole("option", { name: "Delhi (UT)" })).toBeInTheDocument();
    });

    // Select Tamil Nadu -> should show Chennai and Madurai, NOT Bengaluru Urban
    fireEvent.change(screen.getByLabelText(/State \/ UT/), {
      target: { value: "st-tn" },
    });

    await waitFor(() => {
      expect(screen.getByRole("option", { name: "Chennai" })).toBeInTheDocument();
      expect(screen.getByRole("option", { name: "Madurai" })).toBeInTheDocument();
    });
    expect(screen.queryByRole("option", { name: "Bengaluru Urban" })).not.toBeInTheDocument();

    // Select Chennai -> loads Greater Chennai Corporation
    fireEvent.change(screen.getByLabelText(/District/), {
      target: { value: "dist-che" },
    });
    await waitFor(() => {
      expect(
        screen.getByRole("option", { name: "Greater Chennai Corporation" })
      ).toBeInTheDocument();
    });

    // Select Madurai (0 cities) -> city select stays optional / disabled
    fireEvent.change(screen.getByLabelText(/District/), {
      target: { value: "dist-mdu" },
    });
    await waitFor(() => {
      expect(screen.getByLabelText(/City \/ Town/)).toBeDisabled();
    });

    // Switch State to Delhi (UT) -> Tamil Nadu districts vanish
    fireEvent.change(screen.getByLabelText(/State \/ UT/), {
      target: { value: "st-dl" },
    });
    await waitFor(() => {
      expect(screen.getByRole("option", { name: "New Delhi" })).toBeInTheDocument();
    });
    expect(screen.queryByRole("option", { name: "Chennai" })).not.toBeInTheDocument();
  });

  it("Complaint Creation Form cascades State/UT -> District -> City while preserving optional fields and GPS", async () => {
    installCascadingLocationFetchMock((url) => {
      if (url === "/api/complaints/categories") {
        return jsonResponse({
          success: true,
          data: {
            categories: [
              {
                id: "cat-1",
                code: "ROAD_DAMAGE",
                name: "Road Damage",
                description: null,
                defaultPriority: "HIGH",
                defaultSlaHours: 48,
                department: { id: "dept-1", code: "ROAD_INFRA", name: "Roads" },
              },
            ],
          },
        });
      }
      return null;
    });

    render(<ComplaintForm />);

    await waitFor(() => {
      expect(screen.getByRole("option", { name: "Delhi (UT)" })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/State \/ UT/), {
      target: { value: "st-dl" },
    });
    await waitFor(() => {
      expect(screen.getByRole("option", { name: "New Delhi" })).toBeInTheDocument();
    });
    expect(screen.queryByRole("option", { name: "Chennai" })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/District/), {
      target: { value: "dist-nd" },
    });
    await waitFor(() => {
      expect(
        screen.getByRole("option", { name: "New Delhi Municipal Council" })
      ).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /Use Current GPS/i })).toBeInTheDocument();
  });

  it("Officer Management cascades State/UT -> District -> City/Town during officer registration", async () => {
    installCascadingLocationFetchMock((url) => {
      if (url.startsWith("/api/departments")) {
        return jsonResponse({ success: true, data: { items: [] } });
      }
      if (url.startsWith("/api/admin/officers")) {
        return jsonResponse({
          success: true,
          data: { items: [] },
          meta: {
            requestId: "req-1",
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
      return null;
    });

    render(<OfficersManager />);

    await waitFor(() => {
      expect(
        screen.getAllByRole("button", { name: /Register Officer/i }).length
      ).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getAllByRole("button", { name: /Register Officer/i })[0]);

    await waitFor(() => {
      expect(screen.getByLabelText(/State \/ UT/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/State \/ UT/i), {
      target: { value: "st-ka" },
    });
    await waitFor(() => {
      expect(screen.getByRole("option", { name: "Bengaluru Urban" })).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/District/i), {
      target: { value: "dist-blr" },
    });
    await waitFor(() => {
      expect(screen.getByRole("option", { name: "Bengaluru" })).toBeInTheDocument();
    });
  });

  it("Officer Jurisdiction Editing cascades State/UT -> District -> City/Town and submits updated cityId", async () => {
    let patchedBody: Record<string, unknown> | null = null;
    installCascadingLocationFetchMock((url, init) => {
      if (url.startsWith("/api/admin/officers/user-off-1") && (!init?.method || init.method === "GET")) {
        return jsonResponse({
          success: true,
          data: {
            officer: {
              id: "user-off-1",
              fullName: "Meena Sundaram",
              email: "meena@civic.gov.in",
              phone: "+919876543210",
              role: "OFFICER",
              isActive: true,
              isEmailVerified: true,
              preferredLanguage: "en-IN",
              lastLoginAt: null,
              createdAt: "2026-12-01T09:00:00.000Z",
              officerProfile: {
                id: "op-1",
                employeeCode: "TN-OFF-001",
                designation: "Zonal Engineer",
                jurisdictionLevel: "CITY",
                stateId: "st-tn",
                districtId: "dist-che",
                cityId: "city-gcc",
                municipalityId: null,
                wardId: null,
                isAvailable: true,
                state: { id: "st-tn", code: "TN", name: "Tamil Nadu" },
                district: { id: "dist-che", code: "TN-CHE", name: "Chennai" },
                city: { id: "city-gcc", code: "TN-CHE-CITY", name: "Greater Chennai Corporation" },
                municipality: null,
                ward: null,
                departmentMemberships: [],
              },
            },
          },
        });
      }
      if (url === "/api/admin/officers/user-off-1" && init?.method === "PATCH") {
        patchedBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        return jsonResponse({ success: true, data: { officer: {} } });
      }
      return null;
    });

    render(<OfficerDetailWorkspace officerId="user-off-1" />);

    await waitFor(() => {
      expect(screen.getByDisplayValue("TN-OFF-001")).toBeInTheDocument();
      expect(
        screen.getByRole("option", { name: "Greater Chennai Corporation" })
      ).toBeInTheDocument();
    });

    // Change jurisdiction from Tamil Nadu to Karnataka -> Bengaluru Urban -> Bengaluru
    fireEvent.change(screen.getByLabelText(/State \/ UT/i), {
      target: { value: "st-ka" },
    });
    await waitFor(() => {
      expect(screen.getByRole("option", { name: "Bengaluru Urban" })).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/^District$/i), {
      target: { value: "dist-blr" },
    });
    await waitFor(() => {
      expect(screen.getByRole("option", { name: "Bengaluru" })).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/City \/ Town/i), {
      target: { value: "city-blr" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Save Officer Details/i }));

    await waitFor(() => {
      expect(patchedBody).toEqual(
        expect.objectContaining({
          stateId: "st-ka",
          districtId: "dist-blr",
          cityId: "city-blr",
        })
      );
    });
  });
});
