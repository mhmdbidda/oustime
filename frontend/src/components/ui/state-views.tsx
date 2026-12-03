"use client";

import { Component, Suspense, type ReactNode } from "react";
import { useEffect as useMountEffect, useState as useMountState } from "react";

function ClientOnly({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const [mounted, setMounted] = useMountState(false);
  useMountEffect(() => setMounted(true), []);
  return <>{mounted ? children : fallback}</>;
}
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Inbox, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { useApp, useErrorText } from "@/hooks/use-app";

export function Skeletons({ compact = false }: { compact?: boolean }) {
  const { t } = useApp();
  return (
    <div
      className={compact ? "skeleton-stat" : "skeleton-list"}
      role="status"
      aria-label={t("loading")}
    >
      <div />
      <div />
      <div />
      {!compact && <div />}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  onAction,
}: {
  title: string;
  description: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className="empty-state">
      <Inbox size={28} strokeWidth={1.7} />
      <h3>{title}</h3>
      <p>{description}</p>
      {action && (
        <Button variant="outline" onClick={onAction}>
          {action}
        </Button>
      )}
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
  compact = false,
}: {
  error: unknown;
  onRetry: () => void;
  compact?: boolean;
}) {
  const { t } = useApp();
  const errorText = useErrorText();
  return (
    <div className={compact ? "error-state compact" : "error-state"} role="alert">
      <AlertCircle size={compact ? 19 : 28} />
      <div>
        <h3>
          {t(error instanceof ApiError && error.status === 0 ? "connectionTitle" : "errorTitle")}
        </h3>
        <p>{errorText(error)}</p>
      </div>
      <Button variant="outline" onClick={onRetry}>
        <RefreshCw />
        {t("retry")}
      </Button>
    </div>
  );
}

class ErrorBoundary extends Component<
  {
    children: ReactNode;
    renderError: (error: unknown, retry: () => void) => ReactNode;
    onRetry: () => Promise<void>;
  },
  { error: unknown }
> {
  override state: { error: unknown } = { error: null };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  override render() {
    if (this.state.error) {
      return this.props.renderError(this.state.error, () => {
        void this.props.onRetry().then(() => this.setState({ error: null }));
      });
    }
    return this.props.children;
  }
}

export function Resource({
  children,
  compact = false,
  errorExtra,
}: {
  children: ReactNode;
  compact?: boolean;
  errorExtra?: ReactNode;
}) {
  const client = useQueryClient();
  const { t } = useApp();
  return (
    <ClientOnly fallback={<Skeletons compact={compact} />}>
      <ErrorBoundary
        onRetry={async () => {
          await client.resetQueries();
        }}
        renderError={(error, retry) =>
          compact ? (
            <span className="stat-unavailable">
              {t("noDataStats")}
              <Button variant="ghost" size="icon" aria-label={t("retry")} onClick={retry}>
                <RefreshCw size={12} />
              </Button>
            </span>
          ) : (
            <>
              <ErrorState error={error} onRetry={retry} compact={!!errorExtra} />
              {errorExtra}
            </>
          )
        }
      >
        <Suspense fallback={<Skeletons compact={compact} />}>{children}</Suspense>
      </ErrorBoundary>
    </ClientOnly>
  );
}