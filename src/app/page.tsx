import Link from "next/link";
import {
  Activity,
  Bot,
  Database,
  Layers,
  MapPin,
  ShieldCheck,
} from "lucide-react";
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
  Select,
  StatCard,
  Textarea,
} from "@/components/ui";

const ARCHITECTURE_LAYERS = [
  {
    title: "App Router & UI Shell",
    path: "src/app & src/components",
    description:
      "Responsive layout, brand color system, reusable form controls, dashboard cards, and error/loading boundaries.",
    icon: Layers,
    accent: "navy" as const,
  },
  {
    title: "Feature Domain Modules",
    path: "src/features/*",
    description:
      "Isolated domain contracts for authentication, citizens, complaints, officers, administration, and analytics.",
    icon: ShieldCheck,
    accent: "cyan" as const,
  },
  {
    title: "India-Scale Data Schema",
    path: "prisma/schema.prisma",
    description:
      "Hierarchical model spanning State/UT, District, Local Body, Ward, Citizens, Officers, and Complaint Audit Logs.",
    icon: Database,
    accent: "navy" as const,
  },
  {
    title: "AI, Location & Notifications",
    path: "src/services/*",
    description:
      "Provider-agnostic service boundaries for AI triage, Indian PIN/geo validation, and multi-channel notifications.",
    icon: Bot,
    accent: "cyan" as const,
  },
];

export default function HomePage() {
  return (
    <div className="space-y-10">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-2xl bg-navy-900 px-6 py-10 text-white shadow-sm sm:px-10 sm:py-12">
        <div className="max-w-3xl space-y-4">
          <Badge variant="cyan" className="bg-navy-800 text-cyan-400 border-cyan-400/30">
            Module 1 • Technical Foundation
          </Badge>
          <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
            CivicPulse AI — India-Wide Civic Issue Reporting &amp; Resolution
          </h1>
          <p className="text-base leading-relaxed text-grey-200">
            Architectural foundation built with Next.js App Router, React, TypeScript,
            Tailwind CSS, Prisma, structured logging, and typed API error handling.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link href="/api/health">
              <Button variant="accent" leftIcon={<Activity className="h-4 w-4" />}>
                Inspect Health Endpoint
              </Button>
            </Link>
            <a href="#ui-foundation">
              <Button
                variant="outline"
                className="border-navy-700 bg-navy-800 text-white hover:bg-navy-700 hover:border-cyan-400"
              >
                View UI Foundation
              </Button>
            </a>
          </div>
        </div>
      </section>

      {/* Architecture Overview */}
      <section id="architecture" className="space-y-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-xl font-bold text-navy-900">
              Platform Architecture
            </h2>
            <p className="text-sm text-grey-500">
              Clean separation across presentation, domain features, services, and persistence.
            </p>
          </div>
          <Badge variant="navy">Hierarchy: State → District → ULB → Ward</Badge>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {ARCHITECTURE_LAYERS.map((layer) => {
            const Icon = layer.icon;
            return (
              <StatCard
                key={layer.title}
                title={layer.path}
                value={layer.title}
                subtitle={layer.description}
                accent={layer.accent}
                icon={<Icon className="h-5 w-5" />}
              />
            );
          })}
        </div>
      </section>

      {/* UI Foundation Showcase */}
      <section id="ui-foundation" className="space-y-6">
        <div>
          <h2 className="text-xl font-bold text-navy-900">
            UI Component Foundation
          </h2>
          <p className="text-sm text-grey-500">
            Reusable primitives styled with the Navy Blue, White, Cyan, and Light Grey design tokens.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Buttons &amp; Badges</CardTitle>
              <CardDescription>
                Accessible interactive actions and status indicators.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="flex flex-wrap gap-2.5">
                <Button variant="primary">Primary Action</Button>
                <Button variant="accent">AI Triage</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="outline">Outline</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="danger" size="sm">
                  Escalate
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-grey-100">
                <Badge variant="navy">Navy Authority</Badge>
                <Badge variant="cyan">AI Verified</Badge>
                <Badge variant="neutral">Pending</Badge>
                <Badge variant="success">Resolved</Badge>
                <Badge variant="warning">SLA Alert</Badge>
                <Badge variant="danger">Critical</Badge>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Form Field Primitives</CardTitle>
              <CardDescription>
                Structured inputs ready for citizen grievance and officer workflows.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  id="demo-pin"
                  label="PIN Code"
                  hint="6-digit Indian Postal Code"
                >
                  <Input id="demo-pin" placeholder="e.g. 560001" maxLength={6} />
                </FormField>
                <FormField id="demo-tier" label="Administrative Tier">
                  <Select
                    id="demo-tier"
                    defaultValue=""
                    placeholder="Select local body type"
                    options={[
                      {
                        label: "Municipal Corporation",
                        value: "MUNICIPAL_CORPORATION",
                      },
                      { label: "Municipal Council", value: "MUNICIPAL_COUNCIL" },
                      { label: "Gram Panchayat", value: "GRAM_PANCHAYAT" },
                    ]}
                  />
                </FormField>
              </div>
              <FormField id="demo-notes" label="Issue Summary">
                <Textarea
                  id="demo-notes"
                  rows={2}
                  placeholder="Reusable textarea component..."
                />
              </FormField>
            </CardContent>
          </Card>

          <LoadingState
            title="Loading State Component"
            description="Standardized async feedback container for dashboard widgets and route transitions."
          />

          <ErrorState
            title="Error State Component"
            message="Standardized operational error presentation with optional reference code and recovery action."
            code="ERR_SUBSYSTEM_TEMPLATE"
          />
        </div>

        <Card>
          <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-navy-100 text-navy-900">
                <MapPin className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-bold text-navy-900">
                  Ready for Module 2 Implementation
                </p>
                <p className="text-xs text-grey-500">
                  Database schema, authentication, and live complaint workflows will connect to these verified foundations.
                </p>
              </div>
            </div>
            <Badge variant="neutral">No Fake Production Data</Badge>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
