import { LoginForm } from "@/features/authentication/components/login-form";

export default function CitizenLoginPage() {
  return (
    <LoginForm
      portal="citizen"
      badgeText="Citizen Portal"
      title="Citizen Sign In"
      subtitle="Access your CivicPulse AI citizen dashboard and track your submitted complaints."
    />
  );
}
