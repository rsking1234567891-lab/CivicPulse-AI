import { Suspense } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button, LoadingState } from "@/components/ui";
import { ComplaintForm } from "@/features/complaints/components/complaint-form";
import { requirePageAuth } from "@/lib/auth";

async function NewComplaintContent() {
  await requirePageAuth(["CITIZEN", "SUPER_ADMIN"]);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between">
        <Link href="/complaints">
          <Button variant="ghost" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />}>
            Back to Complaints
          </Button>
        </Link>
      </div>
      <ComplaintForm />
    </div>
  );
}

export default function NewComplaintPage() {
  return (
    <Suspense fallback={<LoadingState title="Loading Complaint Form" />}>
      <NewComplaintContent />
    </Suspense>
  );
}
