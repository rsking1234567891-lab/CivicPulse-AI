import Link from "next/link";
import { LockKeyhole } from "lucide-react";
import { Badge, Button, Card, CardContent } from "@/components/ui";

export default function UnauthorizedPage() {
  return (
    <div className="py-10">
      <Card className="mx-auto max-w-lg text-center border-grey-200 shadow-sm">
        <CardContent className="py-10 space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-navy-100 text-navy-900">
            <LockKeyhole className="h-7 w-7" aria-hidden="true" />
          </div>
          <Badge variant="navy">401 • Authentication Required</Badge>
          <h1 className="text-2xl font-bold text-navy-900">
            Sign In Required
          </h1>
          <p className="text-sm text-grey-500 leading-relaxed">
            Your session is missing, expired, or has been signed out. Please sign in through the appropriate CivicPulse AI portal to continue.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link href="/login">
              <Button variant="primary">Citizen Sign In</Button>
            </Link>
            <Link href="/login/officer">
              <Button variant="outline">Officer Portal</Button>
            </Link>
            <Link href="/login/admin">
              <Button variant="ghost">Admin Portal</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
