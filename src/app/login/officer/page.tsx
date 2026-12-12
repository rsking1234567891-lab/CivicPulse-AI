import { LoginForm } from "@/features/authentication/components/login-form";

export default function OfficerLoginPage() {
  return (
    <LoginForm
      portal="officer"
      badgeText="Officer Portal"
      title="Department Officer Sign In"
      subtitle="Authorized field and ward officers only. Sign in with your verified department credentials."
    />
  );
}
