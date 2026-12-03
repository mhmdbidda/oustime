"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useApp, useErrorText } from "@/hooks/use-app";
import { api } from "@/lib/api";
import type { Role } from "@/types";
import { BrandMark } from "./app-shell";

export type AuthMode = "login" | "signup";

interface AuthFormValues {
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
  role: Role;
}

export function AuthPage({
  mode,
  redirectTo,
  onModeChange,
}: {
  mode: AuthMode;
  redirectTo?: string;
  onModeChange: (next: AuthMode) => void;
}) {
  const { t, setSession } = useApp();
  const errorText = useErrorText();
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);

  const schema = z
    .object({
      fullName: z.string(),
      email: z.string().trim().min(1, t("required")).email(t("invalidEmail")),
      password: z.string().min(8, t("passwordMin")),
      confirmPassword: z.string(),
      role: z.enum(["student", "admin"]),
    })
    .superRefine((data, ctx) => {
      if (mode === "signup") {
        if (!data.fullName.trim()) {
          ctx.addIssue({ code: "custom", path: ["fullName"], message: t("required") });
        }
        if (data.password !== data.confirmPassword) {
          ctx.addIssue({ code: "custom", path: ["confirmPassword"], message: t("passwordMismatch") });
        }
      }
    });

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    clearErrors,
    formState: { errors },
  } = useForm<AuthFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      fullName: "",
      email: "",
      password: "",
      confirmPassword: "",
      role: "student",
    },
  });

  const selectedRole = watch("role");

  const mutation = useMutation({
    mutationFn: (values: AuthFormValues) =>
      mode === "login"
        ? api.login({ email: values.email.trim(), password: values.password })
        : api.register({
            fullName: values.fullName.trim(),
            email: values.email.trim(),
            password: values.password,
            role: values.role,
          }),
    onSuccess: (auth) => {
      setSession(auth);
      toast.success(t(mode === "login" ? "loginSuccess" : "signupSuccess"));
      router.push(redirectTo && redirectTo.startsWith("/") ? redirectTo : "/data");
    },
  });

  const switchMode = (next: AuthMode) => {
    mutation.reset();
    clearErrors();
    onModeChange(next);
  };

  return (
    <div className="auth-shell">
      <section className="auth-card">
        <div className="auth-header">
          <BrandMark large />
          <h1>{t(mode === "login" ? "authLoginTitle" : "authSignupTitle")}</h1>
          <p>{t(mode === "login" ? "authLoginSubtitle" : "authSignupSubtitle")}</p>
        </div>

        <div className="segmented auth-mode-switch" role="tablist" aria-label={t("appName")}>
          {(["login", "signup"] as const).map((tab) => (
            <Button
              key={tab}
              type="button"
              role="tab"
              aria-selected={mode === tab}
              variant="segment"
              data-active={mode === tab}
              onClick={() => switchMode(tab)}
            >
              {t(tab === "login" ? "signIn" : "signUp")}
            </Button>
          ))}
        </div>

        {mutation.isError && (
          <div className="error-state compact" role="alert">
            <AlertCircle size={18} />
            <div>
              <h3>{t("errorTitle")}</h3>
              <p>{errorText(mutation.error)}</p>
            </div>
          </div>
        )}

        <form
          className="auth-form"
          noValidate
          onSubmit={handleSubmit((values) => mutation.mutate(values))}
        >
          {mode === "signup" && (
            <label className="form-field">
              <span>{t("fullName")}</span>
              <input
                autoComplete="name"
                {...register("fullName")}
                aria-invalid={!!errors.fullName}
              />
              {errors.fullName && <span className="form-error">{errors.fullName.message}</span>}
            </label>
          )}

          <label className="form-field">
            <span>{t("email")}</span>
            <input
              type="email"
              autoComplete="email"
              {...register("email")}
              aria-invalid={!!errors.email}
            />
            {errors.email && <span className="form-error">{errors.email.message}</span>}
          </label>

          {mode === "signup" && (
            <div className="form-field">
              <span>{t("accountRole")}</span>
              <div className="segmented auth-mode-switch">
                {(["student", "admin"] as const).map((r) => (
                  <Button
                    key={r}
                    type="button"
                    variant="segment"
                    data-active={selectedRole === r}
                    aria-pressed={selectedRole === r}
                    onClick={() => setValue("role", r)}
                  >
                    {t(r)}
                  </Button>
                ))}
              </div>
            </div>
          )}

          <label className="form-field">
            <span>{t("password")}</span>
            <div className="password-field">
              <input
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                {...register("password")}
                aria-invalid={!!errors.password}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="password-toggle"
                aria-label={t(showPassword ? "hidePassword" : "showPassword")}
                onClick={() => setShowPassword((prev) => !prev)}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </Button>
            </div>
            {errors.password && <span className="form-error">{errors.password.message}</span>}
          </label>

          {mode === "signup" && (
            <label className="form-field">
              <span>{t("confirmPassword")}</span>
              <input
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                {...register("confirmPassword")}
                aria-invalid={!!errors.confirmPassword}
              />
              {errors.confirmPassword && (
                <span className="form-error">{errors.confirmPassword.message}</span>
              )}
            </label>
          )}

          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending && <LoaderCircle className="animate-spin" />}
            {t(mode === "login" ? "signIn" : "signUp")}
          </Button>
        </form>

        <div className="auth-footer">
          <span>{t(mode === "login" ? "noAccountPrompt" : "hasAccountPrompt")}</span>
          <button type="button" onClick={() => switchMode(mode === "login" ? "signup" : "login")}>
            {t(mode === "login" ? "signUp" : "signIn")}
          </button>
        </div>
        <div className="auth-footer">
          <Link href="/">{t("backToHome")}</Link>
          <span>·</span>
          <Link href="/data">{t("openWorkspace")}</Link>
        </div>
      </section>
    </div>
  );
}