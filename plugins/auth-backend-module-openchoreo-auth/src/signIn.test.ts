import { mockServices } from '@backstage/backend-test-utils';
import { openChoreoGroups, resolveOpenChoreoSignIn } from './signIn';

function jwt(payload: Record<string, unknown>): string {
  const enc = (o: object) =>
    Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${enc({ alg: 'none' })}.${enc(payload)}.sig`;
}

const logger = mockServices.logger.mock();
const deps = () => ({
  logger,
  discovery: mockServices.discovery(),
  auth: mockServices.auth(),
});

describe('openChoreoGroups', () => {
  it('merges groups from the access token and userinfo without duplicates', () => {
    expect(
      openChoreoGroups(
        {
          accessToken: jwt({ groups: ['Admins', 'devs'] }),
          userinfo: { groups: ['devs', 'qa'] },
        },
        logger,
      ),
    ).toEqual(['Admins', 'devs', 'qa']);
  });

  it('reads a single userinfo group', () => {
    expect(openChoreoGroups({ userinfo: { group: 'devs' } }, logger)).toEqual([
      'devs',
    ]);
  });

  it('returns no groups when neither source has any', () => {
    expect(openChoreoGroups({ accessToken: jwt({}) }, logger)).toEqual([]);
  });
});

describe('resolveOpenChoreoSignIn', () => {
  afterEach(() => jest.restoreAllMocks());

  it('refuses a sign-in without an email', async () => {
    await expect(resolveOpenChoreoSignIn({}, deps())).rejects.toThrow(
      /email is undefined/,
    );
  });

  it('maps the user and lower-cased groups to entity refs', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response('{}'));
    const claims = await resolveOpenChoreoSignIn(
      {
        email: 'a@b.c',
        accessToken: jwt({ groups: ['Admins'] }),
        userinfo: { groups: ['devs'] },
      },
      deps(),
    );
    expect(claims).toEqual({
      sub: 'user:default/a@b.c',
      ent: ['user:default/a@b.c', 'group:default/admins', 'group:default/devs'],
    });
  });

  it('pre-caches capabilities with a service token', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response('{}'));
    const accessToken = jwt({});
    await resolveOpenChoreoSignIn({ email: 'a@b.c', accessToken }, deps());

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/permission\/cache-capabilities$/);
    expect((init.headers as Record<string, string>).Authorization).toMatch(
      /^Bearer /,
    );
    expect(JSON.parse(init.body as string)).toEqual({
      userEntityRef: 'user:default/a@b.c',
      accessToken,
    });
  });

  it('still signs in when the pre-cache fails', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('down'));
    await expect(
      resolveOpenChoreoSignIn({ email: 'a@b.c', accessToken: jwt({}) }, deps()),
    ).resolves.toEqual({
      sub: 'user:default/a@b.c',
      ent: ['user:default/a@b.c'],
    });
  });

  it('skips the pre-cache without an access token', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    await resolveOpenChoreoSignIn({ email: 'a@b.c' }, deps());
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
