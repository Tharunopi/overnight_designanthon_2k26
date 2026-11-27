import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { AlertCircle, FilePlus2, Sparkles, UploadCloud } from "lucide-react";
import { apiRequest, ClaimSummary } from "../api/client";
import { SpotlightCard } from "../components/SpotlightCard";

const claimSchema = z.object({
  patient_id: z.string().optional(),
  patient_name: z.string().min(2, "Patient name is required"),
  policy_number: z.string().min(3, "Policy number is required"),
  hospital_id: z.string().optional(),
  claim_type: z.string().default("CASHLESS_SURGICAL"),
  admission_date: z.string().min(1, "Admission date is required"),
  discharge_date: z.string().optional(),
  diagnosis: z.string().min(2, "Diagnosis is required"),
  procedure_name: z.string().min(2, "Procedure is required"),
  room_category: z.string().default("Single Private AC"),
  claimed_amount: z.string().min(1, "Claimed amount is required"),
  is_emergency: z.boolean().default(false),
});

type ClaimFormValues = z.infer<typeof claimSchema>;

export const NewClaimWizardPage: React.FC = () => {
  const navigate = useNavigate();
  const [files, setFiles] = useState<Array<{ docType: string; file: File }>>([]);
  const [selectedDocType, setSelectedDocType] = useState("HOSPITAL_BILL");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittingStatus, setSubmittingStatus] = useState<string | null>(null);

  const refQuery = useQuery({
    queryKey: ["reference-data"],
    queryFn: () =>
      apiRequest<{
        hospitals: Array<{ id: string; name: string; is_network: boolean }>;
        patients: Array<{ id: string; member_id: string; full_name: string }>;
      }>("/reference-data"),
  });

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<ClaimFormValues>({
    resolver: zodResolver(claimSchema),
    defaultValues: {
      patient_name: "Ananya Sharma (Demo)",
      policy_number: "POL-SYNTH-2026-101",
      claim_type: "CASHLESS_SURGICAL",
      admission_date: "2026-11-22",
      discharge_date: "2026-11-25",
      diagnosis: "Acute Appendicitis",
      procedure_name: "Laparoscopic Appendectomy",
      room_category: "Single Private AC",
      claimed_amount: "85000",
      is_emergency: false,
    },
  });

  const onFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
    const allowed = [".pdf", ".png", ".jpg", ".jpeg", ".txt", ".json"];
    if (!allowed.includes(ext)) {
      setErrorMsg(`Unsupported file type '${ext}'. Allowed: ${allowed.join(", ")}`);
      e.target.value = "";
      return;
    }
    if (file.size <= 0 || file.size > 10 * 1024 * 1024) {
      setErrorMsg("File must be non-empty and under 10 MB.");
      e.target.value = "";
      return;
    }
    setErrorMsg(null);
    setFiles((prev) => [...prev, { docType: selectedDocType, file }]);
    e.target.value = "";
  };

  const onSubmit = async (values: ClaimFormValues) => {
    setErrorMsg(null);
    try {
      setSubmittingStatus("Creating claim record...");
      const created = await apiRequest<ClaimSummary>("/claims", {
        method: "POST",
        body: JSON.stringify(values),
      });

      for (const item of files) {
        setSubmittingStatus(`Uploading ${item.file.name}...`);
        const formData = new FormData();
        formData.append("document_type", item.docType);
        formData.append("file", item.file);
        await apiRequest(`/claims/${created.id}/documents`, {
          method: "POST",
          body: formData,
        });
      }

      setSubmittingStatus("Running AI extraction, policy rules & anomaly audit...");
      await apiRequest(`/claims/${created.id}/process`, { method: "POST" });

      navigate(`/claims/${created.id}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create claim");
      setSubmittingStatus(null);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-500/10 border border-teal-500/20 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-teal-800 mb-1.5">
          <FilePlus2 className="h-3 w-3" /> Guided Intake
        </span>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">New Cashless Claim Wizard</h1>
        <p className="text-sm text-slate-500">
          Submit a synthetic claim packet, upload supporting documents (PDF, PNG, JPG, TXT, JSON), and run automated AI extraction and deterministic policy checks.
        </p>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50/90 backdrop-blur-md p-3.5 text-sm text-rose-800 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <SpotlightCard interactive={false} className="p-6 md:p-7">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Select Existing Demo Patient (Optional)</label>
              <select
                onChange={(e) => {
                  if (!e.target.value) {
                    setValue("patient_id", undefined);
                    return;
                  }
                  const p = refQuery.data?.patients.find((x) => x.id === e.target.value);
                  if (p) {
                    setValue("patient_id", p.id);
                    setValue("patient_name", p.full_name);
                  }
                }}
                className="w-full glass-input px-3 py-2 text-sm"
              >
                <option value="">-- Custom / New Patient --</option>
                {(refQuery.data?.patients || []).map((p) => (
                  <option key={p.id} value={p.id}>{p.full_name} ({p.member_id})</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Patient Full Name *</label>
              <input {...register("patient_name")} className="w-full glass-input px-3 py-2 text-sm" />
              {errors.patient_name && <p className="text-xs text-rose-600 mt-1">{errors.patient_name.message}</p>}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Policy Number *</label>
              <input {...register("policy_number")} className="w-full glass-input px-3 py-2 text-sm font-mono" />
              {errors.policy_number && <p className="text-xs text-rose-600 mt-1">{errors.policy_number.message}</p>}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Hospital</label>
              <select {...register("hospital_id")} className="w-full glass-input px-3 py-2 text-sm">
                <option value="">Default / Linked Hospital</option>
                {(refQuery.data?.hospitals || []).map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} ({h.is_network ? "Network" : "Non-Network"})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Admission Date *</label>
              <input type="date" {...register("admission_date")} className="w-full glass-input px-3 py-2 text-sm" />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Discharge Date</label>
              <input type="date" {...register("discharge_date")} className="w-full glass-input px-3 py-2 text-sm" />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Primary Diagnosis *</label>
              <input {...register("diagnosis")} className="w-full glass-input px-3 py-2 text-sm" />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Procedure / Surgery *</label>
              <input {...register("procedure_name")} className="w-full glass-input px-3 py-2 text-sm" />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Room Category</label>
              <select {...register("room_category")} className="w-full glass-input px-3 py-2 text-sm">
                <option value="General Ward">General Ward</option>
                <option value="Twin Sharing">Twin Sharing</option>
                <option value="Single Private AC">Single Private AC</option>
                <option value="Deluxe Suite">Deluxe Suite</option>
                <option value="ICU">ICU</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Claimed Amount (INR) *</label>
              <input type="number" step="0.01" {...register("claimed_amount")} className="w-full glass-input px-3 py-2 text-sm font-mono" />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700">
            <input type="checkbox" {...register("is_emergency")} className="rounded border-slate-300 text-teal-600 focus:ring-teal-500" />
            Emergency / Accident Hospitalization
          </label>

          {/* Document Upload Section */}
          <div className="rounded-2xl border border-dashed border-teal-500/40 bg-teal-500/[0.04] p-5 space-y-3">
            <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <UploadCloud className="h-4 w-4 text-teal-700" />
              Attach Claim Packet Documents (PDF, PNG, JPG, TXT, JSON; max 10 MB)
            </div>
            <div className="flex flex-wrap gap-3 items-center">
              <select
                aria-label="Document type"
                value={selectedDocType}
                onChange={(e) => setSelectedDocType(e.target.value)}
                className="glass-input px-3 py-2 text-sm"
              >
                <option value="HOSPITAL_BILL">Hospital Bill</option>
                <option value="DISCHARGE_SUMMARY">Discharge Summary</option>
                <option value="POLICY_DOCUMENT">Policy Document</option>
                <option value="PRESCRIPTION">Prescription</option>
                <option value="DIAGNOSTIC_REPORT">Diagnostic Report</option>
                <option value="IDENTITY">Identity / Membership Card</option>
                <option value="OTHER">Other Supporting Document</option>
              </select>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.txt,.json"
                onChange={onFileSelect}
                className="text-sm text-slate-600"
              />
            </div>

            {files.length > 0 && (
              <ul className="divide-y divide-slate-200/70 rounded-xl border border-white/80 bg-white/80">
                {files.map((item, idx) => (
                  <li key={`${item.file.name}-${idx}`} className="px-3.5 py-2.5 text-xs flex items-center justify-between">
                    <span>
                      <strong className="text-teal-800">{item.docType}</strong>: {item.file.name} ({Math.round(item.file.size / 1024)} KB)
                    </span>
                    <button
                      type="button"
                      onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-rose-600 font-semibold hover:underline"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full btn-luminous py-3 text-sm inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <Sparkles className="h-4 w-4" />
            {submittingStatus || "Create Claim & Run Copilot Analysis"}
          </button>
        </form>
      </SpotlightCard>
    </div>
  );
};
