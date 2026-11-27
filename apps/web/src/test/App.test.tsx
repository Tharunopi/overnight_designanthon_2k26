import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StatusBadge, ConfidenceMeter } from "../components/StatusBadge";
import { VoiceAssistantWidget } from "../components/VoiceAssistantWidget";
import { LoginPage } from "../pages/LoginPage";
import { AuthProvider } from "../context/AuthContext";
import { AppRoutes } from "../App";

function wrapWithProviders(ui: React.ReactElement, initialRoute = "/") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <MemoryRouter initialEntries={[initialRoute]}>{ui}</MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

describe("Claims Copilot Frontend Core Tests", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("renders accessible status badges and confidence meters", () => {
    render(
      <div>
        <StatusBadge value="READY_FOR_REVIEW" />
        <ConfidenceMeter label="Overall Confidence" value={0.84} tooltip="Test tooltip" />
      </div>
    );
    expect(screen.getByText("READY FOR REVIEW")).toBeInTheDocument();
    expect(screen.getByText("84%")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "84");
  });

  it("validates login form and submits credentials", async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/auth/login")) {
        return new Response(
          JSON.stringify({
            access_token: "mock-jwt-token",
            token_type: "bearer",
            user: {
              id: "u-rev",
              email: "reviewer@claimscopilot.ai",
              full_name: "Dr. Aditi Rao",
              role: "reviewer",
              is_active: true,
              is_seeded: true,
            },
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ items: [], total: 0 }), { status: 200 });
    });
    vi.stubGlobal("fetch", mockFetch);

    wrapWithProviders(<LoginPage />, "/login");
    const submitBtn = screen.getByRole("button", { name: /sign in/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText(/enter a valid email address/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: "reviewer@claimscopilot.ai" },
    });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: "Claims@2026!" },
    });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringMatching(/\/auth\/login$/),
        expect.objectContaining({ method: "POST" })
      );
    });
  });

  it("redirects unauthenticated users to login", async () => {
    wrapWithProviders(<AppRoutes />, "/queue");
    await waitFor(() => {
      expect(screen.getByText(/sign in to claims copilot/i)).toBeInTheDocument();
    });
  });

  it("renders claim workspace with policy citations and reviewer confirmation dialog", async () => {
    localStorage.setItem("claims_copilot_token", "mock-jwt-token");
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/auth/me")) {
        return new Response(
          JSON.stringify({
            id: "u-rev",
            email: "reviewer@claimscopilot.ai",
            full_name: "Dr. Aditi Rao",
            role: "reviewer",
            is_active: true,
            is_seeded: true,
          }),
          { status: 200 }
        );
      }
      if (url.includes("/users")) {
        return new Response(JSON.stringify([{ id: "u-rev", full_name: "Dr. Aditi Rao", role: "reviewer" }]), { status: 200 });
      }
      if (url.includes("/claims/c-1")) {
        return new Response(
          JSON.stringify({
            claim: {
              id: "c-1",
              claim_number: "CLM-2026-1001",
              status: "READY_FOR_REVIEW",
              claim_type: "CASHLESS_SURGICAL",
              patient_id: "p-1",
              patient_name: "Ananya Sharma",
              patient_member_masked: "****1001",
              hospital_id: "h-1",
              hospital_name: "Sankara Care Hospital",
              hospital_is_network: true,
              insurer_name: "Meridian Health Insurance Ltd.",
              policy_number: "POL-SYNTH-2026-101",
              admission_date: "2026-11-10",
              discharge_date: "2026-11-13",
              diagnosis: "Acute Appendicitis",
              procedure_name: "Laparoscopic Appendectomy",
              room_category: "Single Private AC",
              claimed_amount: "88000.00",
              approved_amount: null,
              estimated_insurer_pay: "74700.00",
              estimated_patient_pay: "13300.00",
              overall_confidence: 0.91,
              recommended_action: "POSSIBLE_APPROVAL",
              anomaly_risk_score: 0.05,
              current_owner_id: "u-rev",
              current_owner_name: "Dr. Aditi Rao",
              current_queue: "Claims Reviewer Queue",
              pending_action: "Human reviewer decision required",
              delay_reason: "Awaiting reviewer sign-off",
              time_in_stage_hours: 3.2,
              submitted_at: "2026-11-10T10:00:00Z",
              updated_at: "2026-11-10T12:00:00Z",
              sla_target_at: "2026-11-11T10:00:00Z",
              scenario_tag: "01_COMPLETE_COVERED",
              is_seeded: true,
            },
            documents: [],
            extracted_fields: [],
            bills: [],
            completeness: [
              {
                id: "comp-1",
                is_complete: true,
                missing_item: "All mandatory claim documents verified",
                severity: "LOW",
                why_required: "Verified",
                responsible_party: "None",
                recommended_action: "Proceed",
                resolved: true,
              },
            ],
            coverage_evaluations: [
              {
                id: "cov-1",
                rule_code: "INITIAL_WAITING_PERIOD",
                rule_name: "30-Day Initial Waiting Period",
                result: "PASS",
                explanation: "Policy active > 30 days.",
                clause_id: "POL-2026-SEC-3.1",
                clause_text: "Benefits shall not be payable within 30 days...",
                policy_page_number: 4,
                claim_evidence: "Inception 2023-04-01",
                confidence: 0.98,
                calculation_details: {},
                human_review_required: false,
              },
            ],
            anomalies: [],
            ai_recommendation: {
              id: "rec-1",
              provider_name: "mock",
              recommended_action: "POSSIBLE_APPROVAL",
              completeness_score: 1.0,
              coverage_confidence: 0.96,
              extraction_confidence: 0.95,
              anomaly_risk_score: 0.05,
              overall_confidence: 0.91,
              rationale: "All mandatory documents verified.",
              supporting_evidence: [],
              policy_citations: [],
              unresolved_questions: [],
              required_human_actions: [],
              routing_reasons: [],
              requires_human_review: true,
              patient_summary_en: "Preliminary estimate ready.",
              patient_summary_hi: "",
              created_at: "2026-11-10T12:00:00Z",
            },
            queries: [],
            status_history: [
              {
                id: "sh-1",
                from_status: null,
                to_status: "READY_FOR_REVIEW",
                owner_name: "Dr. Aditi Rao",
                reason: "Routed",
                created_at: "2026-11-10T12:00:00Z",
              },
            ],
            decisions: [],
            audit_events: [],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", mockFetch);

    wrapWithProviders(<AppRoutes />, "/claims/c-1");

    await waitFor(() => {
      expect(screen.getByText("CLM-2026-1001")).toBeInTheDocument();
    });

    // Open Policy Coverage tab and check exact clause citation + coverage scorecard
    fireEvent.click(screen.getByRole("button", { name: /policy coverage/i }));
    expect(screen.getByText(/POL-2026-SEC-3.1/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /run policy coverage check/i })).toBeInTheDocument();

    // Open Journey Timeline tab
    fireEvent.click(screen.getByRole("button", { name: /journey timeline/i }));
    expect(screen.getByText(/Claim Journey & Ownership History/i)).toBeInTheDocument();

    // Return to Overview and open confirmation modal before Reviewer Action
    fireEvent.click(screen.getByRole("button", { name: /overview & reviewer decision/i }));
    fireEvent.click(screen.getByRole("button", { name: /submit approve/i }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("submits multilingual voice query and displays cited clauses", async () => {
    localStorage.setItem("claims_copilot_token", "mock-jwt-token");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            claim_id: "c-1",
            claim_number: "CLM-2026-1001",
            transcript: "What is covered?",
            language: "hi",
            tts_locale: "hi-IN",
            intent: "COVERAGE_BREAKDOWN",
            answer_text: "दावा CLM-2026-1001 के लिए पॉलिसी नियम जांच पूरी हुई।",
            cited_clauses: ["POL-2026-SEC-3.1"],
            provider_name: "mock-voice",
            disclaimer: "Preliminary only.",
          }),
          { status: 200 }
        )
      )
    );

    wrapWithProviders(<VoiceAssistantWidget claimId="c-1" claimNumber="CLM-2026-1001" />);
    fireEvent.change(screen.getByLabelText(/voice assistant language/i), { target: { value: "hi" } });
    fireEvent.change(screen.getByLabelText(/voice query text/i), { target: { value: "What is covered?" } });
    fireEvent.click(screen.getByRole("button", { name: /^ask$/i }));

    await waitFor(() => {
      expect(screen.getByText(/COVERAGE_BREAKDOWN/)).toBeInTheDocument();
      expect(screen.getByText(/POL-2026-SEC-3\.1/)).toBeInTheDocument();
    });
  });

  it("handles MediaRecorder microphone recording fallback and audio upload", async () => {
    localStorage.setItem("claims_copilot_token", "mock-jwt-token");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            claim_id: "c-1",
            claim_number: "CLM-2026-1001",
            transcript: "Voice recording (1.0 KB, audio/webm)",
            language: "en",
            tts_locale: "en-IN",
            intent: "STATUS_CHECK",
            answer_text: "Claim CLM-2026-1001 is READY FOR REVIEW.",
            cited_clauses: ["POL-2026-SEC-2.1"],
            provider_name: "mock-voice",
            disclaimer: "Preliminary only.",
          }),
          { status: 200 }
        )
      )
    );

    const stopTrack = vi.fn();
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }] })),
      },
    });
    class MockMediaRecorder {
      state = "inactive";
      mimeType = "audio/webm";
      ondataavailable: ((ev: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      static isTypeSupported() {
        return true;
      }
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["mock-audio"], { type: "audio/webm" }) });
        this.onstop?.();
      }
    }
    vi.stubGlobal("MediaRecorder", MockMediaRecorder);

    wrapWithProviders(<VoiceAssistantWidget claimId="c-1" claimNumber="CLM-2026-1001" />);
    fireEvent.click(screen.getByRole("button", { name: /start voice microphone/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /stop voice microphone/i })).toHaveTextContent(/Stop & Send/i);
    });

    fireEvent.click(screen.getByRole("button", { name: /stop voice microphone/i }));

    await waitFor(() => {
      expect(screen.getByText(/STATUS_CHECK/)).toBeInTheDocument();
      expect(stopTrack).toHaveBeenCalled();
    });
  });
});
