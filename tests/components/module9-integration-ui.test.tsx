import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Navbar } from "@/components/layout/navbar";
import { CitizenProfileCard } from "@/features/citizen/components/citizen-profile-card";
import { ComplaintCommunicationPanel } from "@/features/complaints/components/complaint-communication-panel";
import { ComplaintDetailActions } from "@/features/complaints/components/complaint-detail-client";
import { NotificationItem } from "@/features/notifications/components/notification-item";

const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: refreshMock,
  }),
  usePathname: () => "/complaints/cmp_1",
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Module 9: Feature Integration & Communication UI", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    refreshMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders comments, enforces citizen vs staff controls, and submits resolution feedback cleanly", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/comments")) {
        return jsonResponse({ success: true, data: { comment: { id: "c_new" } } }, 201);
      }
      if (url.endsWith("/feedback")) {
        return jsonResponse({ success: true, data: { feedback: { id: "f_new" } } }, 201);
      }
      return jsonResponse({ success: false, error: { message: "Not found" } }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const { rerender } = render(
      <ComplaintCommunicationPanel
        complaintId="cmp_1"
        currentStatus="RESOLVED"
        viewerRole="CITIZEN"
        isOwner={true}
        comments={[
          {
            id: "c_1",
            body: "Field team completed resurfacing.",
            isInternal: false,
            createdAt: "2026-12-15T10:00:00.000Z",
            author: { id: "off_1", fullName: "Officer Rao", role: "OFFICER" },
          },
        ]}
        feedback={null}
      />
    );

    expect(screen.getByText("Field team completed resurfacing.")).toBeInTheDocument();
    expect(
      screen.queryByLabelText(/Internal staff note only/i)
    ).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Add Comment \/ Update/i), {
      target: { value: "Thank you, the road is clear now." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Post Comment/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Comment posted and stakeholders notified/i)
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Additional Feedback/i), {
      target: { value: "Prompt municipal action." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Submit Feedback/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/your resolution feedback has been recorded/i)
      ).toBeInTheDocument();
    });
    expect(refreshMock).toHaveBeenCalledTimes(2);

    // Officer/Admin sees internal note checkbox + submitted feedback display
    rerender(
      <ComplaintCommunicationPanel
        complaintId="cmp_1"
        currentStatus="RESOLVED"
        viewerRole="OFFICER"
        isOwner={false}
        comments={[
          {
            id: "c_2",
            body: "Internal verification check.",
            isInternal: true,
            createdAt: "2026-12-15T11:00:00.000Z",
            author: { id: "adm_1", fullName: "Chief Admin", role: "ADMIN" },
          },
        ]}
        feedback={{
          id: "f_1",
          rating: 5,
          isSatisfied: true,
          comment: "Prompt municipal action.",
          createdAt: "2026-12-15T12:00:00.000Z",
        }}
      />
    );

    expect(screen.getByLabelText(/Internal staff note only/i)).toBeInTheDocument();
    expect(screen.getByText("Internal Staff Note")).toBeInTheDocument();
    expect(screen.getByText("Rating: 5 / 5")).toBeInTheDocument();
  });

  it("prioritizes department member officers inside Admin ComplaintDetailActions assignment dropdown", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          success: true,
          data: {
            departments: [
              { id: "dept_water", code: "WATER", name: "Water Supply" },
              { id: "dept_roads", code: "ROADS", name: "Roads Dept" },
            ],
            officers: [
              {
                id: "off_roads",
                fullName: "Arun Roads",
                role: "OFFICER",
                officerProfile: {
                  employeeCode: "E-1",
                  designation: "Road Inspector",
                  departmentMemberships: [{ departmentId: "dept_roads", isPrimary: true }],
                },
              },
              {
                id: "off_water",
                fullName: "Meena Water",
                role: "OFFICER",
                officerProfile: {
                  employeeCode: "E-2",
                  designation: "Water Engineer",
                  departmentMemberships: [{ departmentId: "dept_water", isPrimary: true }],
                },
              },
            ],
          },
        })
      )
    );

    render(
      <ComplaintDetailActions
        complaintId="cmp_1"
        currentStatus="SUBMITTED"
        currentDepartmentId="dept_water"
        viewerRole="ADMIN"
        isOwner={false}
      />
    );

    await waitFor(() => {
      expect(
        screen.getByText("Meena Water (Water Engineer) • Primary Dept")
      ).toBeInTheDocument();
    });

    const officerSelect = screen.getByLabelText(/^Officer/i) as HTMLSelectElement;
    const optionLabels = Array.from(officerSelect.options).map((o) => o.text);
    // Matched department officer appears first before unmatched officers
    expect(optionLabels[1]).toContain("Meena Water (Water Engineer) • Primary Dept");
    expect(optionLabels[2]).toBe("Arun Roads (Road Inspector)");
  });

  it("displays honest email delivery status in NotificationItem and Citizen Portal CTA in unauthenticated mobile Navbar", () => {
    render(
      <NotificationItem
        notification={{
          id: "n_email_fail",
          complaintId: "cmp_1",
          channel: "EMAIL",
          status: "FAILED",
          title: "Complaint CP-2026-000001 Submitted",
          message: "Your complaint has been registered.",
          metadata: { complaintNumber: "CP-2026-000001" },
          sentAt: null,
          readAt: null,
          createdAt: "2026-12-15T09:00:00.000Z",
        }}
      />
    );

    expect(
      screen.getByText(/Email could not be delivered externally/i)
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /View Complaint/i })).toHaveAttribute(
      "href",
      "/complaints/cmp_1"
    );

    render(<Navbar userRole={null} />);
    fireEvent.click(screen.getByRole("button", { name: /Open navigation menu/i }));
    const mobileNav = screen.getByRole("navigation", { name: "Mobile Navigation" });
    expect(mobileNav).toHaveTextContent("Citizen Portal");
  });

  it("loads and updates CitizenProfileCard via /api/citizen/profile with PIN validation", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        return jsonResponse({ success: true, data: { updated: true } });
      }
      return jsonResponse({
        success: true,
        data: {
          id: "cit_1",
          email: "citizen@civicpulse.in",
          fullName: "Ravi Kumar",
          phone: "+919876543210",
          preferredLanguage: "en-IN",
          citizenProfile: {
            addressLine: "12 Gandhi Nagar",
            pinCode: "600001",
          },
        },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<CitizenProfileCard />);

    await waitFor(() => {
      expect(screen.getByDisplayValue("Ravi Kumar")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/PIN Code/i), {
      target: { value: "00012" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Profile/i }));
    expect(
      screen.getByText(/Enter a valid 6-digit Indian PIN code/i)
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/PIN Code/i), {
      target: { value: "600020" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Profile/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Citizen profile preferences saved/i)
      ).toBeInTheDocument();
    });
  });
});
