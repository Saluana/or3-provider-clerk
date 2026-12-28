import { afterEach, describe, expect, it, vi } from 'vitest';
import { finishAppSignIn } from '../finish-app-sign-in.client';

const order: string[] = [];
function clerk({ status = 'complete', session = null as { id: string } | null } = {}) {
  const create = vi.fn(async () => { order.push('create'); return { status, createdSessionId: 'sess_new' }; });
  const setActive = vi.fn(async () => { order.push('active'); });
  // Like Clerk: with no callback, signing out leaves the page.
  const signOut = vi.fn(async (callback?: () => void) => { order.push(callback ? 'out' : 'left the page'); callback?.(); });
  Object.assign(window, { Clerk: { loaded: true, session, client: { signIn: { create } }, setActive, signOut } });
  return { create, setActive };
}
afterEach(() => {
  order.length = 0;
  delete (window as { Clerk?: unknown }).Clerk;
});

describe('finishAppSignIn', () => {
  it('uses the ticket and makes the new session the active one', async () => {
    const { create, setActive } = clerk();
    await finishAppSignIn('one-time');
    expect(create).toHaveBeenCalledWith({ strategy: 'ticket', ticket: 'one-time' });
    expect(setActive).toHaveBeenCalledWith({ session: 'sess_new' });
  });

  it('signs out whoever was there first', async () => {
    clerk({ session: { id: 'sess_old' } });
    await finishAppSignIn('one-time');
    expect(order).toEqual(['out', 'create', 'active']);
  });

  it('rejects when Clerk wants more, and signs nobody in', async () => {
    const { setActive } = clerk({ status: 'needs_second_factor' });
    await expect(finishAppSignIn('one-time')).rejects.toThrow();
    expect(setActive).not.toHaveBeenCalled();
  });
});
