import { LoginForm } from "@/features/authentication/components/login-form";

export default function AdminLoginPage() {
  return (
    <LoginForm
      portal="admin"
      badgeText="Admin & Super Admin"
      title="Administration Command Sign In"
      subtitle="Restricted portal for verified CivicPulse AI Administrators and Super Administrators."
    />
  );
}
