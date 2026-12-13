import { Suspense } from "react";
import Link from "next/link";
import { FilePlus2, MapPin, Search } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  LoadingState,
} from "@/components/ui";
import {
  ComplaintPriorityBadge,
  ComplaintStatusBadge,
} from "@/features/complaints/components/status-badge";
import { requirePageAuth } from "@/lib/auth";
import { ComplaintService } from "@/services";
import { formatIndianDateTime } from "@/utils";

async function ComplaintsListContent({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string }>;
}) {
  const session = await requirePageAuth();
  const params = await searchParams;
  const complaintService = new ComplaintService();

  const roleFilter =
    session.user.role === "CITIZEN"
      ? { citizenId: session.user.id }
      : session.user.role === "OFFICER"
        ? { assignedOfficerId: session.user.id }
        : {};

  const result = await complaintService.list({
    ...roleFilter,
    ...(params.status ? { status: params.status as never } : {}),
    ...(params.q ? { search: params.q } : {}),
    page: 1,
    pageSize: 30,
  });

  const canCreate =
    session.user.role === "CITIZEN" || session.user.role === "SUPER_ADMIN";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">
            {session.user.role === "CITIZEN"
              ? "My Civic Complaints"
              : session.user.role === "OFFICER"
                ? "Assigned Field Complaints"
                : "All Civic Complaints"}
          </h1>
          <p className="text-sm text-grey-500">
            Track live resolution status, assigned department, and full audit history.
          </p>
        </div>

        {canCreate ? (
          <Link href="/complaints/new">
            <Button variant="primary" leftIcon={<FilePlus2 className="h-4 w-4" />}>
              Submit New Complaint
            </Button>
          </Link>
        ) : null}
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
          <form method="GET" action="/complaints" className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-grey-500" />
              <input
                type="search"
                name="q"
                defaultValue={params.q ?? ""}
                placeholder="Search ticket CP-2026-... or title"
                className="h-9 w-64 rounded-lg border border-grey-300 bg-white pl-9 pr-3 text-sm text-navy-900 focus:border-cyan-600 focus:outline-none"
              />
            </div>
            <select
              name="status"
              defaultValue={params.status ?? ""}
              className="h-9 rounded-lg border border-grey-300 bg-white px-3 text-sm text-navy-900 focus:border-cyan-600 focus:outline-none"
            >
              <option value="">All Statuses</option>
              <option value="SUBMITTED">Submitted</option>
              <option value="UNDER_REVIEW">Under Review</option>
              <option value="ASSIGNED">Assigned</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="RESOLVED">Resolved</option>
              <option value="REOPENED">Reopened</option>
              <option value="REJECTED">Rejected</option>
            </select>
            <Button type="submit" variant="outline" size="sm">
              Filter
            </Button>
          </form>

          <Badge variant="neutral">
            {result.totalItems} complaint{result.totalItems === 1 ? "" : "s"}
          </Badge>
        </CardContent>
      </Card>

      {result.items.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <p className="text-base font-bold text-navy-900">No complaints found</p>
            <p className="text-sm text-grey-500">
              {canCreate
                ? "You have no matching complaints yet. Submit a new civic issue to get started."
                : "No complaints currently match your filter criteria."}
            </p>
            {canCreate ? (
              <div className="pt-2">
                <Link href="/complaints/new">
                  <Button variant="accent">Report a Civic Issue</Button>
                </Link>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {result.items.map((complaint) => (
            <Link key={complaint.id} href={`/complaints/${complaint.id}`}>
              <Card className="transition-all hover:border-cyan-500 hover:shadow-sm">
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-cyan-700 bg-cyan-50 px-2.5 py-1 rounded-md border border-cyan-400/30">
                        {complaint.complaintNumber}
                      </span>
                      <ComplaintStatusBadge status={complaint.status} />
                      <ComplaintPriorityBadge priority={complaint.priority} />
                    </div>
                    <span className="text-xs text-grey-500">
                      {formatIndianDateTime(complaint.submittedAt)}
                    </span>
                  </div>
                  <CardTitle className="mt-2 text-lg">{complaint.title}</CardTitle>
                  <CardDescription className="flex flex-wrap items-center gap-3 text-xs">
                    <span>{complaint.category.name}</span>
                    {complaint.department ? (
                      <>
                        <span aria-hidden="true">•</span>
                        <span>Dept: {complaint.department.name}</span>
                      </>
                    ) : null}
                    <span aria-hidden="true">•</span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3 w-3" />
                      {complaint.district.name}, {complaint.state.name}
                    </span>
                  </CardDescription>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ComplaintsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string }>;
}) {
  return (
    <Suspense fallback={<LoadingState title="Loading Complaints" />}>
      <ComplaintsListContent searchParams={searchParams} />
    </Suspense>
  );
}
