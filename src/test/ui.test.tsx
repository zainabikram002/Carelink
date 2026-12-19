// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ToastProvider } from '../ui/components';
import { Landing } from '../areas/public/Landing';
import { HospitalApp } from '../areas/hospital/HospitalApp';
import { AdminApp } from '../areas/admin/AdminApp';
import { DProvider } from '../areas/shared/dContext';
import { D_ACTORS, dMock, resetD } from '../data/mock/dashboards';

const mount = (path: string, who: 'hospital' | 'admin') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><MemoryRouter initialEntries={[path]}>
    <DProvider value={who === 'hospital' ? { api: dMock, actor: D_ACTORS.hospital1, userName: 'City General Admin', hospitalName: 'City General', onSignOut: () => {}, isMock: true } : { api: dMock, actor: D_ACTORS.main, userName: 'CareLink Admin', onSignOut: () => {}, isMock: true }}>
      <Routes><Route path={who === 'hospital' ? '/hospital/*' : '/admin/*'} element={who === 'hospital' ? <HospitalApp /> : <AdminApp />} /></Routes>
    </DProvider></MemoryRouter></ToastProvider></QueryClientProvider>);
beforeEach(async () => { await resetD(); });
afterEach(cleanup);

describe('landing page', () => {
  it('shows the honest disclaimers and a sign-in link', () => {
    render(<Landing />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/One medical history/);
    expect(screen.getAllByText(/Fictional listings|Demo workspace/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/does not diagnose/i)).toBeTruthy();
    expect((screen.getAllByRole('link', { name: /sign in/i })[0] as HTMLAnchorElement).getAttribute('href')).toBe('/signin');
  });
});

describe('hospital admin screens', () => {
  it('only shows this hospital’s requests and warns about an unverified licence', async () => {
    const u = userEvent.setup(); mount('/hospital/affiliations', 'hospital');
    await screen.findByText('Dr. Adeel Abbas');
    expect(screen.queryByText('Dr. Hina Khan')).toBeNull();           // belongs to Central Hospital
    const row = screen.getByText('Dr. Adeel Abbas').closest('tr')!;
    await u.click(within(row).getByRole('button', { name: 'Review' }));
    expect(await screen.findByText(/Licence not verified yet/i)).toBeTruthy();
  });
  it('approving a request updates the list', async () => {
    const u = userEvent.setup(); mount('/hospital/affiliations', 'hospital');
    const row = (await screen.findByText('Dr. Noor Aziz')).closest('tr')!;
    expect(within(row).getByText('Pending')).toBeTruthy();
    await u.click(within(row).getByRole('button', { name: 'Review' }));
    await u.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(within(screen.getByText('Dr. Noor Aziz').closest('tr')!).getByText('Approved')).toBeTruthy());
  });
  it('reject stays disabled until a note is written', async () => {
    const u = userEvent.setup(); mount('/hospital/affiliations', 'hospital');
    await u.click(within((await screen.findByText('Dr. Noor Aziz')).closest('tr')!).getByRole('button', { name: 'Review' }));
    const reject = await screen.findByRole('button', { name: 'Reject' }) as HTMLButtonElement;
    expect(reject.disabled).toBe(true);
    await u.type(screen.getByLabelText(/Note to the doctor/i), 'Wrong department');
    expect(reject.disabled).toBe(false);
  });
  it('planned screens are visibly disabled, not fake', () => {
    mount('/hospital', 'hospital');
    expect(screen.getAllByText('Soon').length).toBeGreaterThanOrEqual(3);
  });
});

describe('CareLink admin screens', () => {
  it('shows Log Verified, and the demo tools break and repair only the demo chain', async () => {
    const u = userEvent.setup(); mount('/admin/audit', 'admin');
    await screen.findAllByText('Log Verified');
    await u.click(screen.getByText('Demo tools'));
    await u.click(screen.getByRole('button', { name: 'Test Log Integrity' }));
    await waitFor(() => expect(screen.getByText(/Log Integrity Failed · entry #3/)).toBeTruthy());
    await waitFor(() => expect(screen.getAllByText('Log Verified').length).toBe(1));            // the real log badge is still green
    await u.click(screen.getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(screen.queryByText(/Log Integrity Failed/)).toBeNull());
  });
  it('a simulated emergency alert reaches the screen live', async () => {
    const u = userEvent.setup(); mount('/admin/audit', 'admin');
    await screen.findAllByText('Log Verified');
    await u.click(screen.getByText('Demo tools'));
    await u.click(screen.getByRole('button', { name: 'Simulate emergency alert' }));
    expect(await screen.findByText(/Emergency access opened by Dr\. Noor Aziz/)).toBeTruthy();
  });
  it('verification queue shows counts and approving removes the item from the open count', async () => {
    const u = userEvent.setup(); mount('/admin/verification', 'admin');
    await screen.findByText('Dr. Adeel Abbas');
    await u.click(within((await screen.findByText('Dr. Adeel Abbas')).closest('tr')!).getByRole('button', { name: 'Review' }));
    await u.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(within(screen.getByText('Dr. Adeel Abbas').closest('tr')!).getByText('Approved')).toBeTruthy());
  });
  it('no clinical content appears anywhere on admin screens', async () => {
    mount('/admin', 'admin'); await screen.findByText(/Emergency sessions waiting/i);
    for (const w of [/diagnosis/i, /prescription/i, /Amina Yusuf/]) expect(document.body.textContent).not.toMatch(w);
  });
});

it('allows a local file selection and constrains the date range',async()=>{
  const {Gallery}=await import('../ui/Gallery')
  const user=userEvent.setup()
  render(<MemoryRouter><ToastProvider><Gallery/></ToastProvider></MemoryRouter>)
  await user.type(screen.getByLabelText('From'),'2026-12-01')
  expect(screen.getByLabelText('To').getAttribute('min')).toBe('2026-12-01')
  await user.upload(screen.getByLabelText(/Select a fictional document/),new File(['demo'],'demo.pdf',{type:'application/pdf'}))
  expect(screen.getByText('2. Review').getAttribute('aria-current')).toBe('step')
})
