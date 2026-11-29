// @vitest-environment jsdom
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import App from '../src/App.jsx';
import ErrorBoundary from '../src/components/ErrorBoundary.jsx';

const rawJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'public/data.json'), 'utf8'));

const mockFetchJson = (body, ok = true) => {
  globalThis.fetch = vi.fn(() => Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) }));
};

const renderApp = () => render(<ErrorBoundary><App /></ErrorBoundary>);

describe('App smoke test (jsdom)', () => {
  beforeEach(() => {
    window.matchMedia = window.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {} }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('loads the dataset and renders every tab without hitting the error boundary', async () => {
    mockFetchJson(rawJson);
    renderApp();
    const tabs = await screen.findAllByRole('tab');
    expect(tabs.length).toBe(7);
    for (const tab of tabs) {
      fireEvent.click(tab);
      expect(screen.queryByText(/Something went wrong rendering the dashboard/)).toBeNull();
      expect(screen.getByRole('tabpanel')).toBeTruthy();
    }
  });

  it('keeps projections inside the chart when age is past the selected horizon', async () => {
    mockFetchJson({ ...rawJson, defaultProfile: { ...rawJson.defaultProfile, age: 80 } });
    renderApp();
    fireEvent.click(await screen.findByRole('tab', { name: /Projections/ }));
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByRole('button', { name: 'Age 70' }).disabled).toBe(true);
    expect(within(panel).getByText(/ANB 81 → 86/)).toBeTruthy();
  });

  it('expands a coverage-matrix row from the keyboard-accessible plan button', async () => {
    mockFetchJson(rawJson);
    renderApp();
    fireEvent.click(await screen.findByRole('tab', { name: /Coverage Matrix/ }));
    const toggles = screen.getAllByRole('button', { expanded: false }).filter((b) => b.getAttribute('aria-controls')?.startsWith('plan-detail-'));
    expect(toggles.length).toBeGreaterThan(0);
    fireEvent.click(toggles[0]);
    expect(toggles[0].getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(toggles[0].getAttribute('aria-controls'))).not.toBeNull();
  });

  it('does not persist a theme until the user explicitly toggles it', async () => {
    mockFetchJson(rawJson);
    renderApp();
    await screen.findAllByRole('tab');
    expect(localStorage.getItem('sg-ins-theme')).toBeNull();
  });

  it('shows a retry action when the dataset fails schema validation', async () => {
    mockFetchJson({ plans: [] });
    renderApp();
    expect(await screen.findByText(/Unable to Load Insurance Dataset/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});
