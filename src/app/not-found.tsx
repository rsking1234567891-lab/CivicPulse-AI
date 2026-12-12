import Link from "next/link";
import { Card, CardContent, Button } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="py-12">
      <Card className="mx-auto max-w-lg text-center">
        <CardContent className="py-10 space-y-4">
          <p className="font-mono text-xs font-semibold uppercase tracking-widest text-cyan-700">
            404 • Route Not Found
          </p>
          <h1 className="text-2xl font-bold text-navy-900">
            Page not available
          </h1>
          <p className="text-sm text-grey-500">
            The requested CivicPulse AI route does not exist or belongs to a module not yet enabled.
          </p>
          <div className="pt-2">
            <Link href="/">
              <Button variant="primary">Return to Overview</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
