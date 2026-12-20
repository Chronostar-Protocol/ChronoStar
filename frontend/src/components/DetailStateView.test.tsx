import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DetailErrorView, DetailNotFoundView } from './DetailStateView';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));

describe('DetailErrorView', () => {
  it('renders the error message', () => {
    render(<DetailErrorView message="Network timeout" onRetry={() => {}} />);
    expect(screen.getByText('Network timeout')).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('calls onRetry when Try again is clicked', async () => {
    const onRetry = vi.fn();
    render(<DetailErrorView message="oops" onRetry={onRetry} />);
    await userEvent.click(screen.getByText('Try again'));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('shows a Dashboard back link with default href', () => {
    render(<DetailErrorView message="oops" onRetry={() => {}} />);
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe('/dashboard');
  });

  it('uses custom backHref when provided', () => {
    render(<DetailErrorView message="oops" onRetry={() => {}} backHref="/vault" />);
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe('/vault');
  });
});

describe('DetailNotFoundView', () => {
  it('renders the entity label in heading and description', () => {
    render(<DetailNotFoundView label="Vault" />);
    expect(screen.getByText('Vault not found')).toBeTruthy();
    expect(screen.getByText(/vault may have been removed/i)).toBeTruthy();
    expect(screen.getByRole('status')).toBeTruthy();
  });

  it('renders with Stream label', () => {
    render(<DetailNotFoundView label="Stream" />);
    expect(screen.getByText('Stream not found')).toBeTruthy();
  });

  it('renders with DCA Policy label', () => {
    render(<DetailNotFoundView label="DCA Policy" />);
    expect(screen.getByText('DCA Policy not found')).toBeTruthy();
  });

  it('shows Dashboard back link with default href', () => {
    render(<DetailNotFoundView label="Vault" />);
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe('/dashboard');
  });

  it('uses custom backHref when provided', () => {
    render(<DetailNotFoundView label="Vault" backHref="/custom" />);
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe('/custom');
  });
});
