import type { Metadata } from "next";
import { AuthShell } from "@/components/AuthShell";
import { AuthAside } from "@/components/AuthAside";
import { LoginForm } from "@/components/LoginForm";

export const metadata: Metadata = {
  title: "Log in — Savaant",
  description: "Sign in to your Savaant workspace.",
};

export default function LoginPage() {
  return (
    <AuthShell aside={<AuthAside />}>
      <LoginForm />
    </AuthShell>
  );
}
