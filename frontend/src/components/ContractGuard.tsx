'use client';

import React from 'react';

interface ContractGuardProps {
  /** Name of the contract (e.g. "Vault", "Stream", "DCA"). */
  contractName: string;
  /** The contract ID string from config — empty/falsy means unconfigured. */
  contractId: string | undefined | null;
  /** Rendered when the contract is configured. */
  children: React.ReactNode;
  /** Optional: allow reading detail content in read-only mode when true. */
  readOnly?: boolean;
}

/**
 * Renders a clear configuration notice when a required contract ID is absent,
 * preventing any action button from appearing (and therefore no signing flow
 * from being initiated). When configured, renders children as normal.
 *
 * In read-only mode the children are still rendered, but callers are expected
 * to disable action buttons themselves.
 */
export function ContractGuard({
  contractName,
  contractId,
  children,
  readOnly = false,
}: ContractGuardProps) {
  if (!contractId) {
    if (readOnly) {
      return (
        <>
          <div
            role="status"
            aria-label={`${contractName} contract not configured`}
            className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-400"
          >
            <strong>{contractName} contract is not configured.</strong>{' '}
            Transaction actions are disabled. Contact the administrator or check the{' '}
            <a
              href="/DEPLOY.md"
              className="underline hover:no-underline"
              target="_blank"
              rel="noopener noreferrer"
            >
              deployment guide
            </a>{' '}
            to set up <code>NEXT_PUBLIC_{contractName.toUpperCase()}_CONTRACT_ID</code>.
          </div>
          {children}
        </>
      );
    }

    return (
      <div
        role="alert"
        aria-label={`${contractName} contract not configured`}
        className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-6 text-center"
      >
        <div className="text-2xl mb-2" aria-hidden="true">⚙️</div>
        <h2 className="text-base font-heading font-bold text-text-primary mb-1">
          {contractName} contract not configured
        </h2>
        <p className="text-sm text-text-muted mb-3">
          The <code>NEXT_PUBLIC_{contractName.toUpperCase()}_CONTRACT_ID</code> environment
          variable is not set. Transaction actions are disabled until the contract is configured.
        </p>
        <a
          href="/DEPLOY.md"
          className="text-sm text-accent-blue hover:underline"
          target="_blank"
          rel="noopener noreferrer"
        >
          View deployment guide →
        </a>
      </div>
    );
  }

  return <>{children}</>;
}
