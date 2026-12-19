"use client";

import { useEffect, useState } from "react";

interface ServiceUnavailableStateProps {
  retryAfter?: number | null;
  onRetry: () => void;
}

export function ServiceUnavailableState({
  retryAfter,
  onRetry,
}: ServiceUnavailableStateProps) {
  const [countdown, setCountdown] = useState<number | null>(
    retryAfter != null && Number.isFinite(retryAfter) && retryAfter > 0
      ? retryAfter
      : null,
  );

  useEffect(() => {
    if (countdown === null || countdown <= 0) return;
    const id = setInterval(() => {
      setCountdown((c) => {
        if (c === null || c <= 1) {
          clearInterval(id);
          return null;
        }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [countdown]);

  const retryDisabled = countdown !== null && countdown > 0;

  return (
    <div className="text-center py-16 px-4" role="alert" aria-live="polite">
      <div className="text-5xl mb-4" aria-hidden="true">🔧</div>
      <h2 className="text-xl font-heading font-bold text-text-primary mb-2">
        Service Unavailable
      </h2>
      <p className="text-text-muted text-sm mb-2 max-w-sm mx-auto">
        The ChronoStar backend is temporarily unavailable — this is usually a
        configuration or upstream dependency issue.
      </p>
      {countdown !== null && countdown > 0 && (
        <p className="text-text-muted text-xs mb-4">
          Suggested retry in{" "}
          <span className="font-mono font-semibold text-text-primary">
            {countdown}s
          </span>
        </p>
      )}
      <button
        onClick={onRetry}
        disabled={retryDisabled}
        className={`px-5 py-2 rounded-lg text-sm font-medium transition-opacity ${
          retryDisabled
            ? "bg-accent-blue/40 text-white cursor-not-allowed"
            : "bg-accent-blue text-white hover:opacity-90"
        }`}
      >
        {retryDisabled ? `Retry in ${countdown}s` : "Try again"}
      </button>
    </div>
  );
}
