"use client";

import * as React from "react";
import { ChevronDown, ChevronUp, RefreshCw, ScrollText, Shield } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  PaginationBar,
  Select,
} from "@/components/ui";
import { useDebounce } from "@/hooks";
import { formatIndianDateTime } from "@/utils";
import { getFriendlyApiErrorMessage, listAuditLogsApi } from "../api";
import type { AuditLogEntry, PaginationMeta } from "../module6-types";

const ENTITY_TYPE_OPTIONS = [
  { label: "All Entity Types", value: "" },
  { label: "Department", value: "Department" },
  { label: "DepartmentOfficer", value: "DepartmentOfficer" },
  { label: "OfficerProfile", value: "OfficerProfile" },
  { label: "User", value: "User" },
  { label: "Complaint", value: "Complaint" },
];

const COMMON_ACTION_OPTIONS = [
  { label: "All Actions", value: "" },
  { label: "DEPARTMENT_CREATED", value: "DEPARTMENT_CREATED" },
  { label: "DEPARTMENT_UPDATED", value: "DEPARTMENT_UPDATED" },
  { label: "DEPARTMENT_DEACTIVATED", value: "DEPARTMENT_DEACTIVATED" },
  { label: "DEPARTMENT_ACTIVATED", value: "DEPARTMENT_ACTIVATED" },
  { label: "DEPARTMENT_OFFICER_ASSIGNED", value: "DEPARTMENT_OFFICER_ASSIGNED" },
  { label: "DEPARTMENT_OFFICER_UNASSIGNED", value: "DEPARTMENT_OFFICER_UNASSIGNED" },
  { label: "DEPARTMENT_OFFICER_PRIMARY_UPDATED", value: "DEPARTMENT_OFFICER_PRIMARY_UPDATED" },
  { label: "OFFICER_REGISTERED", value: "OFFICER_REGISTERED" },
  { label: "OFFICER_PROFILE_UPDATED", value: "OFFICER_PROFILE_UPDATED" },
  { label: "OFFICER_SELF_PROFILE_UPDATED", value: "OFFICER_SELF_PROFILE_UPDATED" },
  { label: "OFFICER_DEACTIVATED", value: "OFFICER_DEACTIVATED" },
  { label: "OFFICER_ACTIVATED", value: "OFFICER_ACTIVATED" },
];

function formatSnapshot(value: unknown): string {
  if (value === null || value === undefined) return "—";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return "Unavailable";
  }
}

export function AuditLogsViewer() {
  const [logs, setLogs] = React.useState<AuditLogEntry[]>([]);
  const [pagination, setPagination] = React.useState<PaginationMeta | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [actionFilter, setActionFilter] = React.useState("");
  const [entityTypeFilter, setEntityTypeFilter] = React.useState("");
  const [actorIdInput, setActorIdInput] = React.useState("");
  const debouncedActorId = useDebounce(actorIdInput, 250);
  const [fromDate, setFromDate] = React.useState("");
  const [toDate, setToDate] = React.useState("");
  const [page, setPage] = React.useState(1);

  const [expandedLogIds, setExpandedLogIds] = React.useState<Record<string, boolean>>(
    {}
  );

  const dateValidationError =
    fromDate && toDate && fromDate > toDate
      ? '"From" date must be earlier than or equal to "To" date.'
      : null;

  const loadLogs = React.useCallback(async () => {
    if (dateValidationError) {
      return;
    }

    setIsLoading(true);
    setLoadError(null);
    try {
      const fromIso = fromDate ? `${fromDate}T00:00:00.000Z` : undefined;
      const toIso = toDate ? `${toDate}T23:59:59.999Z` : undefined;

      const res = await listAuditLogsApi({
        action: actionFilter.trim() || undefined,
        entityType: entityTypeFilter || undefined,
        actorId: debouncedActorId.trim() || undefined,
        from: fromIso,
        to: toIso,
        page,
        pageSize: 15,
      });
      setLogs(res.data.items);
      setPagination(res.pagination ?? null);
    } catch (error) {
      setLoadError(getFriendlyApiErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, [
    actionFilter,
    dateValidationError,
    debouncedActorId,
    entityTypeFilter,
    fromDate,
    page,
    toDate,
  ]);

  React.useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadLogs();
    });
    return () => {
      active = false;
    };
  }, [loadLogs]);

  function toggleExpand(id: string) {
    setExpandedLogIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <ScrollText className="h-5 w-5 text-cyan-700" aria-hidden="true" />
            <span>Administrative Audit Trail</span>
          </CardTitle>
          <CardDescription>
            Immutable, sanitized record of governance, officer, and department state changes.
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="navy">
            <Shield className="h-3 w-3" aria-hidden="true" />
            Read-Only Log
          </Badge>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isLoading}
            onClick={() => void loadLogs()}
            leftIcon={<RefreshCw className="h-4 w-4" />}
          >
            Refresh
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {/* Filters */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <FormField id="audit-action-filter" label="Action">
            <Select
              id="audit-action-filter"
              value={actionFilter}
              onChange={(e) => {
                setActionFilter(e.target.value);
                setPage(1);
              }}
              options={COMMON_ACTION_OPTIONS}
            />
          </FormField>

          <FormField id="audit-entity-filter" label="Entity Type">
            <Select
              id="audit-entity-filter"
              value={entityTypeFilter}
              onChange={(e) => {
                setEntityTypeFilter(e.target.value);
                setPage(1);
              }}
              options={ENTITY_TYPE_OPTIONS}
            />
          </FormField>

          <FormField id="audit-actor-filter" label="Actor ID">
            <Input
              id="audit-actor-filter"
              value={actorIdInput}
              onChange={(e) => {
                setActorIdInput(e.target.value);
                setPage(1);
              }}
              placeholder="Filter by exact Actor ID"
              className="font-mono text-xs"
            />
          </FormField>

          <FormField
            id="audit-from-date"
            label="From Date"
            error={dateValidationError ?? undefined}
          >
            <Input
              id="audit-from-date"
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              hasError={Boolean(dateValidationError)}
            />
          </FormField>

          <FormField id="audit-to-date" label="To Date">
            <Input
              id="audit-to-date"
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              hasError={Boolean(dateValidationError)}
            />
          </FormField>
        </div>

        {isLoading ? (
          <LoadingState
            title="Loading Audit Logs"
            description="Fetching sanitized audit log snapshots..."
          />
        ) : loadError ? (
          <ErrorState
            title="Unable to load audit logs"
            message={loadError}
            onRetry={() => void loadLogs()}
          />
        ) : logs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-grey-300 bg-grey-50/60 px-6 py-10 text-center space-y-3">
            <ScrollText className="mx-auto h-9 w-9 text-grey-400" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-navy-900">
                No audit events match your filter criteria
              </p>
              <p className="mt-1 text-xs text-grey-500">
                Adjust the action, entity type, actor ID, or date window to see matching records.
              </p>
            </div>
            {(actionFilter ||
              entityTypeFilter ||
              actorIdInput ||
              fromDate ||
              toDate) ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setActionFilter("");
                  setEntityTypeFilter("");
                  setActorIdInput("");
                  setFromDate("");
                  setToDate("");
                  setPage(1);
                }}
              >
                Reset Filters
              </Button>
            ) : null}
          </div>
        ) : (
          <>
            <div className="space-y-3">
              {logs.map((entry) => {
                const isExpanded = Boolean(expandedLogIds[entry.id]);
                const hasDetails =
                  entry.previousData !== null && entry.previousData !== undefined
                    ? true
                    : entry.newData !== null && entry.newData !== undefined;

                return (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-grey-200 bg-white p-4 space-y-2.5"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="navy" className="font-mono">
                            {entry.action}
                          </Badge>
                          <Badge variant="cyan">{entry.entityType}</Badge>
                          <span className="font-mono text-xs text-grey-600">
                            ID: {entry.entityId}
                          </span>
                        </div>
                        <p className="text-xs text-grey-700">
                          Actor:{" "}
                          <span className="font-semibold text-navy-900">
                            {entry.actor?.fullName ?? "System / Automated"}
                          </span>
                          {entry.actor?.role ? ` (${entry.actor.role})` : ""}
                          {entry.actorId ? ` • Actor ID: ${entry.actorId}` : ""}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs text-grey-500">
                          {formatIndianDateTime(entry.createdAt)}
                        </span>
                        {hasDetails ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-expanded={isExpanded}
                            onClick={() => toggleExpand(entry.id)}
                            rightIcon={
                              isExpanded ? (
                                <ChevronUp className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" />
                              )
                            }
                          >
                            {isExpanded ? "Hide Details" : "Inspect Details"}
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    {isExpanded && hasDetails ? (
                      <div className="grid gap-3 border-t border-grey-100 pt-3 md:grid-cols-2">
                        <div>
                          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-grey-500">
                            Previous Snapshot
                          </p>
                          <pre className="max-h-56 overflow-auto rounded-lg bg-grey-50 p-3 font-mono text-xs text-navy-900">
                            {formatSnapshot(entry.previousData)}
                          </pre>
                        </div>
                        <div>
                          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-grey-500">
                            New Snapshot (Sanitized)
                          </p>
                          <pre className="max-h-56 overflow-auto rounded-lg bg-grey-50 p-3 font-mono text-xs text-navy-900">
                            {formatSnapshot(entry.newData)}
                          </pre>
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>

            <PaginationBar
              pagination={pagination}
              onPageChange={setPage}
              isLoading={isLoading}
              itemLabel="audit logs"
            />
          </>
        )}
      </CardContent>
    </Card>
  );
}
