import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ContractGuard } from './ContractGuard';

const VALID_CONTRACT = 'C' + 'A'.repeat(55);

describe('ContractGuard', () => {
  describe('when contractId is configured', () => {
    it('renders children', () => {
      render(
        <ContractGuard contractName="Vault" contractId={VALID_CONTRACT}>
          <button>Create Vault</button>
        </ContractGuard>,
      );
      expect(screen.getByText('Create Vault')).toBeTruthy();
    });

    it('does not render a warning or alert', () => {
      render(
        <ContractGuard contractName="Vault" contractId={VALID_CONTRACT}>
          <span>content</span>
        </ContractGuard>,
      );
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.queryByRole('status')).toBeNull();
    });
  });

  describe('when contractId is empty (unconfigured)', () => {
    it('renders an alert with the contract name', () => {
      render(
        <ContractGuard contractName="Vault" contractId="">
          <button>Create Vault</button>
        </ContractGuard>,
      );
      expect(screen.getByRole('alert')).toBeTruthy();
      expect(screen.getByText(/Vault contract not configured/i)).toBeTruthy();
    });

    it('does not render children when not in read-only mode', () => {
      render(
        <ContractGuard contractName="Vault" contractId="">
          <button>Create Vault</button>
        </ContractGuard>,
      );
      expect(screen.queryByText('Create Vault')).toBeNull();
    });

    it('shows the env var name in the message', () => {
      render(
        <ContractGuard contractName="Stream" contractId={null}>
          <div />
        </ContractGuard>,
      );
      expect(screen.getByText(/NEXT_PUBLIC_STREAM_CONTRACT_ID/)).toBeTruthy();
    });
  });

  describe('when contractId is missing and readOnly=true', () => {
    it('renders children alongside a status notice', () => {
      render(
        <ContractGuard contractName="Vault" contractId="" readOnly>
          <div>Vault detail content</div>
        </ContractGuard>,
      );
      expect(screen.getByRole('status')).toBeTruthy();
      expect(screen.getByText('Vault detail content')).toBeTruthy();
    });

    it('shows a warning not an alert', () => {
      render(
        <ContractGuard contractName="DCA" contractId={undefined} readOnly>
          <div />
        </ContractGuard>,
      );
      expect(screen.getByRole('status')).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });
});
