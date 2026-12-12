import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { Badge, Button, Card, CardContent } from "@/components/ui";

export default function AccessDeniedPage() {
  return (
    <div className="py-10">
      <Card className="mx-auto max-w-lg text-center border-red-200 shadow-sm">
        <CardContent className="py-10 space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-700">
            <ShieldAlert className="h-7 w-7" aria-hidden="true" />
          </div>
          <Badge variant="danger">403 • Access Denied</Badge>
          <h1 className="text-2xl font-bold text-navy-900">
            Insufficient Role Permissions
          </h1>
          <p className="text-sm text-grey-500 leading-relaxed">
            Your account is authenticated, but your assigned role does not have authorization to view this portal or administrative module.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link href="/">
              <Button variant="primary">Return Home</Button>
            </Link>
            <Link href="/login">
              <Button variant="outline">Switch Account</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
