import { extractProfileFromPayload } from './oidcAuthenticator';
import { tokenUserEmail } from './tokenProvider';

describe('tokenUserEmail', () => {
  it.each([
    [{ email: 'alice@example.com', username: 'alice' }],
    [{ preferred_username: 'alice' }],
    [{ username: 'alice' }],
    [{ email: '', username: 'alice' }],
  ])('picks the same user as browser sign-in for %j', payload => {
    const browser = extractProfileFromPayload(payload as any).email;
    expect(tokenUserEmail(payload as any)).toBe(browser);
    expect(browser).toBeTruthy();
  });

  it('falls back to the userinfo email', () => {
    expect(tokenUserEmail({} as any, { email: 'alice@example.com' })).toBe(
      'alice@example.com',
    );
  });

  it('is undefined when nothing identifies the user', () => {
    expect(tokenUserEmail({ email: '' } as any, { email: '' })).toBeUndefined();
  });
});
