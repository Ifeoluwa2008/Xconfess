"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { authApi } from "@/app/lib/api/authService";
import { Button } from "@/app/components/ui/button";

type VerificationState = "verifying" | "verified" | "failed";

export default function VerifyEmailPage() {
  const router = useRouter();
  const [state, setState] = useState<VerificationState>("verifying");
  const verificationStarted = useRef(false);

  useEffect(() => {
    if (verificationStarted.current) return;
    verificationStarted.current = true;

    const token = new URLSearchParams(window.location.search).get("token");
    if (!token) {
      setState("failed");
      return;
    }

    window.history.replaceState({}, "", window.location.pathname);
    authApi
      .verifyRegistrationEmail(token)
      .then(() => setState("verified"))
      .catch(() => setState("failed"));
  }, []);

  return (
    <main className="editorial-shell flex min-h-screen items-center justify-center px-4 py-10">
      <section className="luxury-panel w-full max-w-lg space-y-5 rounded-2xl p-8 text-center">
        <h1 className="font-editorial text-4xl text-[var(--foreground)]">
          {state === "verified"
            ? "Email verified"
            : state === "failed"
              ? "Verification link unavailable"
              : "Verifying your email"}
        </h1>
        <p className="text-sm leading-7 text-[var(--secondary)]" role="status">
          {state === "verified"
            ? "Your account is ready. Sign in to continue."
            : state === "failed"
              ? "This link is invalid or expired. You can request a new verification email from registration."
              : "Please wait while we confirm your address."}
        </p>
        {state === "verified" && (
          <Button className="w-full" onClick={() => router.push("/login")}>
            Sign in
          </Button>
        )}
        {state === "failed" && (
          <Button
            variant="outline"
            className="w-full"
            onClick={() => router.push("/register")}
          >
            Return to registration
          </Button>
        )}
      </section>
    </main>
  );
}
