"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ImagePlus,
  LocateFixed,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  FormField,
  Input,
  Select,
  Textarea,
} from "@/components/ui";
import { useDebounce } from "@/hooks";
import type { ComplaintPriority } from "@/types";
import { formatConfidencePercent } from "./ai-formatters";
import { ComplaintPriorityBadge } from "./status-badge";

interface CategoryOption {
  id: string;
  code: string;
  name: string;
  description: string | null;
  defaultPriority: string;
  defaultSlaHours: number;
  department: { id: string; code: string; name: string };
}

interface LocalityOption {
  id: string;
  code: string;
  name: string;
  pinCode: string | null;
}

interface WardOption {
  id: string;
  code: string;
  name: string;
  wardNumber: number | null;
  localities: LocalityOption[];
}

interface MunicipalityOption {
  id: string;
  code: string;
  name: string;
  type: string;
  cityId: string | null;
  wards: WardOption[];
}

interface CityOption {
  id: string;
  code: string;
  name: string;
}

interface DistrictOption {
  id: string;
  code: string;
  name: string;
  cities: CityOption[];
  municipalities: MunicipalityOption[];
}

interface StateOption {
  id: string;
  code: string;
  name: string;
  districts: DistrictOption[];
}

interface DuplicatePreview {
  complaintId: string;
  complaintNumber: string;
  title: string;
  status: string;
  similarityScore: number;
  matchReasons: string[];
}

interface SelectedImage {
  file: File;
  previewUrl: string;
}

interface DraftAiSuggestion {
  suggestedCategoryCode: string;
  suggestedCategoryName: string | null;
  suggestedDepartmentCode: string;
  suggestedDepartmentName: string | null;
  suggestedPriority: ComplaintPriority;
  confidenceScore: number;
  summary: string;
  keywords: string[];
  suggestedAction: string;
}

const ACCEPTED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGES = 5;

export function ComplaintForm() {
  const router = useRouter();
  const [categories, setCategories] = React.useState<CategoryOption[]>([]);
  const [states, setStates] = React.useState<StateOption[]>([]);
  const [loadingOptions, setLoadingOptions] = React.useState(true);

  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [categoryId, setCategoryId] = React.useState("");
  const [priority, setPriority] = React.useState("MEDIUM");

  const [stateId, setStateId] = React.useState("");
  const [districtId, setDistrictId] = React.useState("");
  const [cityId, setCityId] = React.useState("");
  const [municipalityId, setMunicipalityId] = React.useState("");
  const [wardId, setWardId] = React.useState("");
  const [localityId, setLocalityId] = React.useState("");
  const [pinCode, setPinCode] = React.useState("");
  const [addressLine, setAddressLine] = React.useState("");
  const [latitude, setLatitude] = React.useState<string>("");
  const [longitude, setLongitude] = React.useState<string>("");
  const [gpsStatus, setGpsStatus] = React.useState<string | null>(null);

  const [images, setImages] = React.useState<SelectedImage[]>([]);
  const [duplicates, setDuplicates] = React.useState<DuplicatePreview[]>([]);
  const [aiSuggestion, setAiSuggestion] = React.useState<DraftAiSuggestion | null>(
    null
  );
  const [aiLoading, setAiLoading] = React.useState(false);
  const [aiError, setAiError] = React.useState<string | null>(null);
  const [aiApplied, setAiApplied] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});

  React.useEffect(() => {
    let active = true;
    async function loadFormData() {
      try {
        const [catRes, locRes] = await Promise.all([
          fetch("/api/complaints/categories"),
          fetch("/api/locations/options"),
        ]);

        const catPayload = (await catRes.json()) as {
          success: boolean;
          data?: { categories: CategoryOption[] };
        };
        const locPayload = (await locRes.json()) as {
          success: boolean;
          data?: { states: StateOption[] };
        };

        if (!active) return;
        if (catPayload.success && catPayload.data) {
          setCategories(catPayload.data.categories);
        }
        if (locPayload.success && locPayload.data) {
          setStates(locPayload.data.states);
        }
      } catch {
        if (active) {
          setError("Unable to load categories and locations. Please refresh.");
        }
      } finally {
        if (active) {
          setLoadingOptions(false);
        }
      }
    }

    loadFormData();
    return () => {
      active = false;
    };
  }, []);

  React.useEffect(() => {
    return () => {
      for (const item of images) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, [images]);

  const debouncedTitle = useDebounce(title, 500);
  const debouncedDescription = useDebounce(description, 500);
  const canCheckDuplicates =
    debouncedTitle.trim().length >= 5 &&
    debouncedDescription.trim().length >= 15 &&
    Boolean(categoryId && stateId && districtId);

  React.useEffect(() => {
    if (!canCheckDuplicates) {
      return;
    }

    let active = true;
    async function checkDuplicates() {
      try {
        const latNum = latitude ? Number(latitude) : undefined;
        const lngNum = longitude ? Number(longitude) : undefined;
        const res = await fetch("/api/complaints/check-duplicates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: debouncedTitle,
            description: debouncedDescription,
            categoryId,
            stateId,
            districtId,
            cityId: cityId || undefined,
            wardId: wardId || undefined,
            localityId: localityId || undefined,
            pinCode: pinCode || undefined,
            latitude: Number.isFinite(latNum) ? latNum : undefined,
            longitude: Number.isFinite(lngNum) ? lngNum : undefined,
          }),
        });
        if (!res.ok) return;
        const payload = (await res.json()) as {
          success: boolean;
          data?: { potentialDuplicates: DuplicatePreview[] };
        };
        if (active && payload.success && payload.data) {
          setDuplicates(payload.data.potentialDuplicates);
        }
      } catch {
        // Non-blocking duplicate preview check
      }
    }

    checkDuplicates();
    return () => {
      active = false;
    };
  }, [
    canCheckDuplicates,
    debouncedTitle,
    debouncedDescription,
    categoryId,
    stateId,
    districtId,
    cityId,
    wardId,
    localityId,
    pinCode,
    latitude,
    longitude,
  ]);

  const visibleDuplicates = canCheckDuplicates ? duplicates : [];
  const selectedState = states.find((s) => s.id === stateId);
  const districts = selectedState?.districts ?? [];
  const selectedDistrict = districts.find((d) => d.id === districtId);
  const cities = selectedDistrict?.cities ?? [];
  const municipalities = selectedDistrict?.municipalities ?? [];
  const selectedMunicipality = municipalities.find((m) => m.id === municipalityId);
  const wards = selectedMunicipality?.wards ?? [];
  const selectedWard = wards.find((w) => w.id === wardId);
  const localities = selectedWard?.localities ?? [];
  const selectedCategory = categories.find((c) => c.id === categoryId);

  function handleDetectGps() {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setGpsStatus("Geolocation is not supported in this browser.");
      return;
    }

    setGpsStatus("Requesting GPS coordinates...");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLatitude(position.coords.latitude.toFixed(6));
        setLongitude(position.coords.longitude.toFixed(6));
        setGpsStatus(
          `GPS captured (±${Math.round(position.coords.accuracy)}m accuracy).`
        );
      },
      (geoErr) => {
        setGpsStatus(
          geoErr.code === geoErr.PERMISSION_DENIED
            ? "Location permission denied. You can still submit using address details."
            : "Unable to determine GPS position. Please provide your address."
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  function handleFileSelection(event: React.ChangeEvent<HTMLInputElement>) {
    setError(null);
    const selectedFiles = Array.from(event.target.files ?? []);
    event.target.value = "";

    if (selectedFiles.length === 0) return;

    if (images.length + selectedFiles.length > MAX_IMAGES) {
      setError(`You can attach up to ${MAX_IMAGES} images per complaint.`);
      return;
    }

    const nextImages: SelectedImage[] = [];
    for (const file of selectedFiles) {
      if (!ACCEPTED_MIME_TYPES.has(file.type.toLowerCase())) {
        setError(`"${file.name}" is not a supported JPG, PNG, or WebP image.`);
        return;
      }
      if (file.size > MAX_IMAGE_SIZE_BYTES) {
        setError(`"${file.name}" exceeds the 5 MB per-image size limit.`);
        return;
      }
      nextImages.push({
        file,
        previewUrl: URL.createObjectURL(file),
      });
    }

    setImages((prev) => [...prev, ...nextImages]);
  }

  function removeImage(index: number) {
    setImages((prev) => {
      const target = prev[index];
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((_, i) => i !== index);
    });
  }

  async function handleRequestAiTriage() {
    setAiError(null);

    if (title.trim().length < 5 || description.trim().length < 15) {
      setAiError(
        "Enter a title (min 5 characters) and description (min 15 characters) before requesting AI triage suggestions."
      );
      return;
    }

    setAiLoading(true);
    setAiApplied(false);

    try {
      const res = await fetch("/api/ai/analyze-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description,
          categoryHint: selectedCategory?.name,
          stateCode: selectedState?.code,
          districtCode: selectedDistrict?.code,
          addressLine: addressLine || undefined,
        }),
      });

      const payload = (await res.json()) as {
        success: boolean;
        data?: DraftAiSuggestion;
        error?: { message: string };
      };

      if (!res.ok || !payload.success || !payload.data) {
        setAiError(
          payload.error?.message ??
            "AI triage suggestion is currently unavailable. Please select category and priority manually."
        );
        return;
      }

      setAiSuggestion(payload.data);
    } catch {
      setAiError(
        "Unable to reach AI triage service. You can still submit your complaint manually."
      );
    } finally {
      setAiLoading(false);
    }
  }

  function handleApplyAiSuggestion() {
    if (!aiSuggestion) return;

    const matchedCategory = categories.find(
      (cat) => cat.code === aiSuggestion.suggestedCategoryCode
    );
    if (matchedCategory) {
      setCategoryId(matchedCategory.id);
    }
    setPriority(aiSuggestion.suggestedPriority);
    setAiApplied(true);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    setSubmitting(true);

    try {
      const latNum = latitude ? Number(latitude) : undefined;
      const lngNum = longitude ? Number(longitude) : undefined;

      const createRes = await fetch("/api/complaints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description,
          categoryId,
          priority,
          stateId,
          districtId,
          cityId: cityId || undefined,
          municipalityId: municipalityId || undefined,
          wardId: wardId || undefined,
          localityId: localityId || undefined,
          pinCode: pinCode || undefined,
          addressLine: addressLine || undefined,
          latitude: Number.isFinite(latNum) ? latNum : undefined,
          longitude: Number.isFinite(lngNum) ? lngNum : undefined,
        }),
      });

      const createPayload = (await createRes.json()) as {
        success: boolean;
        data?: { id: string; complaintNumber: string };
        error?: {
          message: string;
          details?: Array<{ field?: string; message: string }>;
        };
      };

      if (!createRes.ok || !createPayload.success || !createPayload.data) {
        if (createPayload.error?.details) {
          const nextFieldErrors: Record<string, string> = {};
          for (const item of createPayload.error.details) {
            if (item.field && !nextFieldErrors[item.field]) {
              nextFieldErrors[item.field] = item.message;
            }
          }
          setFieldErrors(nextFieldErrors);
        }
        setError(createPayload.error?.message ?? "Could not submit complaint.");
        return;
      }

      const createdId = createPayload.data.id;

      if (images.length > 0) {
        const formData = new FormData();
        formData.set("purpose", "SUBMISSION_EVIDENCE");
        for (const item of images) {
          formData.append("files", item.file);
        }

        const uploadRes = await fetch(`/api/complaints/${createdId}/media`, {
          method: "POST",
          body: formData,
        });

        if (!uploadRes.ok) {
          const uploadErr = (await uploadRes.json()) as { error?: { message: string } };
          setError(
            `Complaint ${createPayload.data.complaintNumber} was created, but image upload failed: ${
              uploadErr.error?.message ?? "Invalid media"
            }. You can upload evidence on the complaint page.`
          );
          router.push(`/complaints/${createdId}`);
          return;
        }
      }

      router.push(`/complaints/${createdId}`);
      router.refresh();
    } catch {
      setError("Network error while submitting complaint. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card className="border-grey-200 shadow-sm">
      <CardHeader className="bg-navy-900 text-white rounded-t-xl border-b-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge variant="cyan" className="bg-navy-800 text-cyan-400 border-cyan-400/30">
            Citizen Grievance Filing
          </Badge>
          {selectedCategory ? (
            <Badge variant="navy" className="bg-navy-800 text-grey-200 border-navy-700">
              Routed to: {selectedCategory.department.name}
            </Badge>
          ) : null}
        </div>
        <CardTitle className="mt-3 text-2xl text-white">
          Report a Public Civic Issue
        </CardTitle>
        <CardDescription className="text-grey-200">
          Provide accurate location details and photographic evidence so the responsible municipal department can act swiftly.
        </CardDescription>
      </CardHeader>

      <form onSubmit={handleSubmit} noValidate>
        <CardContent className="space-y-6">
          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-xs font-medium text-red-800"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-red-700 mt-0.5" />
              <span>{error}</span>
            </div>
          ) : null}

          {/* Core Details */}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="cmp-category"
              label="Complaint Category"
              required
              error={fieldErrors.categoryId}
            >
              <Select
                id="cmp-category"
                disabled={loadingOptions}
                value={categoryId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setCategoryId(nextId);
                  const cat = categories.find((c) => c.id === nextId);
                  if (cat) {
                    setPriority(cat.defaultPriority);
                  }
                }}
                placeholder={loadingOptions ? "Loading categories..." : "Select category"}
                options={categories.map((c) => ({
                  label: `${c.name} (${c.department.name})`,
                  value: c.id,
                }))}
                hasError={Boolean(fieldErrors.categoryId)}
                required
              />
            </FormField>

            <FormField id="cmp-priority" label="Priority Level" required>
              <Select
                id="cmp-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                options={[
                  { label: "Low — Routine maintenance", value: "LOW" },
                  { label: "Medium — Standard civic issue", value: "MEDIUM" },
                  { label: "High — Safety or service disruption", value: "HIGH" },
                  { label: "Critical — Immediate hazard", value: "CRITICAL" },
                ]}
              />
            </FormField>
          </div>

          <FormField
            id="cmp-title"
            label="Complaint Title"
            required
            hint="Concise summary of the issue (minimum 5 characters)"
            error={fieldErrors.title}
          >
            <Input
              id="cmp-title"
              placeholder="e.g. Deep pothole blocking left lane near Ward 14 bus stop"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              hasError={Boolean(fieldErrors.title)}
              maxLength={160}
              required
            />
          </FormField>

          <FormField
            id="cmp-description"
            label="Detailed Description"
            required
            hint="Describe severity, landmarks, and duration (minimum 15 characters)"
            error={fieldErrors.description}
          >
            <Textarea
              id="cmp-description"
              rows={4}
              placeholder="Describe the exact issue, impact on residents/commuters, and nearby landmarks..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              hasError={Boolean(fieldErrors.description)}
              maxLength={4000}
              required
            />
          </FormField>

          {/* Advisory Draft AI Triage Assistant */}
          <div className="rounded-xl border border-cyan-500/30 bg-cyan-50/40 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-navy-900">
                  <Sparkles className="h-4 w-4 text-cyan-700" />
                  <span>AI Triage Assistant (Advisory)</span>
                </h3>
                <p className="text-xs text-grey-600">
                  Preview suggested category, department, priority, and next actions from your description. Your selected fields will not change unless you apply the suggestion.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                isLoading={aiLoading}
                leftIcon={<Sparkles className="h-3.5 w-3.5 text-cyan-700" />}
                onClick={handleRequestAiTriage}
              >
                Get AI Triage Suggestion
              </Button>
            </div>

            {aiError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
                <span>{aiError}</span>
              </div>
            ) : null}

            {aiSuggestion ? (
              <div className="rounded-lg border border-grey-200 bg-white p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="navy">
                      Category:{" "}
                      {aiSuggestion.suggestedCategoryName ??
                        aiSuggestion.suggestedCategoryCode}
                    </Badge>
                    <Badge variant="neutral">
                      Dept:{" "}
                      {aiSuggestion.suggestedDepartmentName ??
                        aiSuggestion.suggestedDepartmentCode}
                    </Badge>
                    <ComplaintPriorityBadge
                      priority={aiSuggestion.suggestedPriority}
                    />
                    <Badge variant="cyan">
                      {formatConfidencePercent(aiSuggestion.confidenceScore)}{" "}
                      confidence
                    </Badge>
                  </div>

                  {aiApplied ? (
                    <Badge variant="success">Applied to Form</Badge>
                  ) : null}
                </div>

                <div className="space-y-1.5 text-xs text-navy-900">
                  <p>
                    <span className="font-semibold text-grey-600">AI Summary:</span>{" "}
                    {aiSuggestion.summary}
                  </p>
                  <p>
                    <span className="font-semibold text-grey-600">
                      Suggested Action:
                    </span>{" "}
                    {aiSuggestion.suggestedAction}
                  </p>
                </div>

                {aiSuggestion.keywords.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {aiSuggestion.keywords.map((kw) => (
                      <Badge key={kw} variant="neutral">
                        {kw}
                      </Badge>
                    ))}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="accent"
                    disabled={aiApplied}
                    onClick={handleApplyAiSuggestion}
                  >
                    {aiApplied
                      ? "Suggestion Applied"
                      : "Apply Suggested Category & Priority"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setAiSuggestion(null);
                      setAiApplied(false);
                    }}
                  >
                    Dismiss
                  </Button>
                </div>
              </div>
            ) : null}
          </div>

          {/* Potential Duplicate Notice (non-blocking) */}
          {visibleDuplicates.length > 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                <AlertTriangle className="h-4 w-4 text-amber-700" />
                <span>Similar Recent Complaints Detected Nearby</span>
              </div>
              <p className="text-xs text-amber-800">
                Your submission will still be accepted without automatic merging, or you may review existing complaints:
              </p>
              <ul className="space-y-1.5">
                {visibleDuplicates.map((dup) => (
                  <li
                    key={dup.complaintId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/80 px-3 py-2 text-xs border border-amber-200/80"
                  >
                    <div>
                      <span className="font-mono font-bold text-navy-900">
                        {dup.complaintNumber}
                      </span>{" "}
                      <span className="text-grey-700">{dup.title}</span>
                    </div>
                    <Badge variant="warning">
                      {Math.round(dup.similarityScore * 100)}% match
                    </Badge>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* India Location Hierarchy */}
          <div className="space-y-4 rounded-xl border border-grey-200 bg-grey-50/70 p-4">
            <h3 className="text-sm font-bold text-navy-900">
              Location &amp; Administrative Jurisdiction
            </h3>

            <div className="grid gap-4 sm:grid-cols-3">
              <FormField
                id="cmp-state"
                label="State / UT"
                required
                error={fieldErrors.stateId}
              >
                <Select
                  id="cmp-state"
                  disabled={loadingOptions}
                  value={stateId}
                  onChange={(e) => {
                    setStateId(e.target.value);
                    setDistrictId("");
                    setCityId("");
                    setMunicipalityId("");
                    setWardId("");
                    setLocalityId("");
                  }}
                  placeholder="Select State"
                  options={states.map((s) => ({ label: s.name, value: s.id }))}
                  hasError={Boolean(fieldErrors.stateId)}
                  required
                />
              </FormField>

              <FormField
                id="cmp-district"
                label="District"
                required
                error={fieldErrors.districtId}
              >
                <Select
                  id="cmp-district"
                  disabled={!stateId}
                  value={districtId}
                  onChange={(e) => {
                    setDistrictId(e.target.value);
                    setCityId("");
                    setMunicipalityId("");
                    setWardId("");
                    setLocalityId("");
                  }}
                  placeholder="Select District"
                  options={districts.map((d) => ({ label: d.name, value: d.id }))}
                  hasError={Boolean(fieldErrors.districtId)}
                  required
                />
              </FormField>

              <FormField id="cmp-city" label="City">
                <Select
                  id="cmp-city"
                  disabled={!districtId || cities.length === 0}
                  value={cityId}
                  onChange={(e) => setCityId(e.target.value)}
                  placeholder={cities.length === 0 ? "N/A" : "Select City"}
                  options={cities.map((c) => ({ label: c.name, value: c.id }))}
                />
              </FormField>

              <FormField id="cmp-municipality" label="Municipality / Local Body">
                <Select
                  id="cmp-municipality"
                  disabled={!districtId || municipalities.length === 0}
                  value={municipalityId}
                  onChange={(e) => {
                    setMunicipalityId(e.target.value);
                    setWardId("");
                    setLocalityId("");
                  }}
                  placeholder={municipalities.length === 0 ? "N/A" : "Select Municipality"}
                  options={municipalities.map((m) => ({ label: m.name, value: m.id }))}
                />
              </FormField>

              <FormField id="cmp-ward" label="Ward">
                <Select
                  id="cmp-ward"
                  disabled={!municipalityId || wards.length === 0}
                  value={wardId}
                  onChange={(e) => {
                    setWardId(e.target.value);
                    setLocalityId("");
                  }}
                  placeholder={wards.length === 0 ? "N/A" : "Select Ward"}
                  options={wards.map((w) => ({ label: w.name, value: w.id }))}
                />
              </FormField>

              <FormField id="cmp-locality" label="Locality">
                <Select
                  id="cmp-locality"
                  disabled={!wardId || localities.length === 0}
                  value={localityId}
                  onChange={(e) => {
                    const nextLocId = e.target.value;
                    setLocalityId(nextLocId);
                    const loc = localities.find((l) => l.id === nextLocId);
                    if (loc?.pinCode) {
                      setPinCode(loc.pinCode);
                    }
                  }}
                  placeholder={localities.length === 0 ? "N/A" : "Select Locality"}
                  options={localities.map((l) => ({ label: l.name, value: l.id }))}
                />
              </FormField>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <FormField
                id="cmp-pin"
                label="PIN Code"
                error={fieldErrors.pinCode}
              >
                <Input
                  id="cmp-pin"
                  maxLength={6}
                  placeholder="e.g. 560001"
                  value={pinCode}
                  onChange={(e) => setPinCode(e.target.value)}
                  hasError={Boolean(fieldErrors.pinCode)}
                />
              </FormField>

              <FormField
                id="cmp-address"
                label="Exact Address / Landmark"
                className="sm:col-span-2"
                error={fieldErrors.addressLine}
              >
                <Input
                  id="cmp-address"
                  placeholder="Street name, pole/building number, and nearest landmark"
                  value={addressLine}
                  onChange={(e) => setAddressLine(e.target.value)}
                  hasError={Boolean(fieldErrors.addressLine)}
                />
              </FormField>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <FormField id="cmp-lat" label="Latitude (Optional)" className="flex-1">
                <Input
                  id="cmp-lat"
                  type="number"
                  step="any"
                  placeholder="e.g. 12.9716"
                  value={latitude}
                  onChange={(e) => setLatitude(e.target.value)}
                />
              </FormField>
              <FormField id="cmp-lng" label="Longitude (Optional)" className="flex-1">
                <Input
                  id="cmp-lng"
                  type="number"
                  step="any"
                  placeholder="e.g. 77.5946"
                  value={longitude}
                  onChange={(e) => setLongitude(e.target.value)}
                />
              </FormField>
              <Button
                type="button"
                variant="outline"
                onClick={handleDetectGps}
                leftIcon={<LocateFixed className="h-4 w-4 text-cyan-700" />}
              >
                Use Current GPS
              </Button>
            </div>
            {gpsStatus ? (
              <p className="text-xs text-grey-600 flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-cyan-700" />
                {gpsStatus}
              </p>
            ) : null}
          </div>

          {/* Photographic Evidence Upload */}
          <div className="space-y-3 rounded-xl border border-grey-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-navy-900">
                  Photographic Evidence (Optional)
                </h3>
                <p className="text-xs text-grey-500">
                  Upload up to {MAX_IMAGES} images (JPG, PNG, WebP • max 5 MB each).
                </p>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-grey-300 bg-grey-50 px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-grey-100 transition-colors">
                <ImagePlus className="h-4 w-4 text-cyan-700" />
                <span>Add Images</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={handleFileSelection}
                  className="sr-only"
                />
              </label>
            </div>

            {images.length > 0 ? (
              <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 md:grid-cols-5">
                {images.map((item, idx) => (
                  <div
                    key={`${item.file.name}-${idx}`}
                    className="relative overflow-hidden rounded-lg border border-grey-200 bg-grey-50"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.previewUrl}
                      alt={`Evidence preview ${idx + 1}`}
                      className="h-28 w-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removeImage(idx)}
                      aria-label={`Remove ${item.file.name}`}
                      className="absolute right-1.5 top-1.5 rounded-full bg-navy-900/80 p-1 text-white hover:bg-red-700 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                    <p className="truncate px-2 py-1 text-[11px] text-grey-600">
                      {item.file.name}
                    </p>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div className="flex justify-end">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              isLoading={submitting}
              leftIcon={<Send className="h-4 w-4" />}
            >
              Submit Complaint
            </Button>
          </div>
        </CardContent>
      </form>
    </Card>
  );
}
