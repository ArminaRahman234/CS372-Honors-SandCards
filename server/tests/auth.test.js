import { jest } from '@jest/globals';
import request from 'supertest';

const mockVerifyIdToken = jest.fn();
const mockUserUpsert = jest.fn();

jest.unstable_mockModule('google-auth-library', () => ({
  OAuth2Client: jest.fn(function MockOAuth2Client() {
    return {
      verifyIdToken: mockVerifyIdToken,
    };
  }),
}));

jest.unstable_mockModule('@prisma/client', () => ({
  PrismaClient: jest.fn(function MockPrismaClient() {
    return {
      user: {
        upsert: mockUserUpsert,
      },
    };
  }),
}));

const { default: express } = await import('express');
const { default: authRouter } = await import('../routes/auth.js');

const app = express();
app.use(express.json());
app.use('/api/auth', authRouter);

describe('POST /api/auth/google', () => {
  const originalClientId = process.env.GOOGLE_CLIENT_ID;
  let consoleErrorSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
    if (originalClientId === undefined) {
      delete process.env.GOOGLE_CLIENT_ID;
    } else {
      process.env.GOOGLE_CLIENT_ID = originalClientId;
    }
  });

  test('returns 400 when credential is missing or not a string', async () => {
    const missingRes = await request(app).post('/api/auth/google').send({});
    expect(missingRes.status).toBe(400);
    expect(missingRes.body).toEqual({
      success: false,
      message: 'Missing Google credential token.',
    });

    const nonStringRes = await request(app)
      .post('/api/auth/google')
      .send({ credential: 12345 });
    expect(nonStringRes.status).toBe(400);
    expect(nonStringRes.body).toEqual({
      success: false,
      message: 'Missing Google credential token.',
    });

    expect(mockVerifyIdToken).not.toHaveBeenCalled();
  });

  test('returns 500 when server GOOGLE_CLIENT_ID is not configured', async () => {
    delete process.env.GOOGLE_CLIENT_ID;

    const res = await request(app)
      .post('/api/auth/google')
      .send({ credential: 'valid-looking-token' });

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      success: false,
      message: 'Server Google OAuth client ID is not configured.',
    });
    expect(mockVerifyIdToken).not.toHaveBeenCalled();
  });

  test('returns 401 when token payload is missing sub', async () => {
    mockVerifyIdToken.mockResolvedValueOnce({
      getPayload: () => ({ email: 'no-sub@example.com', email_verified: true }),
    });

    const res = await request(app)
      .post('/api/auth/google')
      .send({ credential: 'token-without-sub' });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      success: false,
      message: 'Invalid Google token payload.',
    });
    expect(mockUserUpsert).not.toHaveBeenCalled();
  });

  test('returns 401 when verifyIdToken throws or rejects', async () => {
    mockVerifyIdToken.mockRejectedValueOnce(new Error('Invalid token signature'));

    const res = await request(app)
      .post('/api/auth/google')
      .send({ credential: 'bad-token' });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      success: false,
      message: 'Failed to verify Google account.',
    });
    expect(mockUserUpsert).not.toHaveBeenCalled();
  });

  test('verifies token, upserts user in Prisma, and returns 200 with user profile', async () => {
    mockVerifyIdToken.mockResolvedValueOnce({
      getPayload: () => ({
        sub: 'google-sub-12345',
        email: 'armina@example.com',
        email_verified: true,
        name: 'Armina Rahman',
        picture: 'https://lh3.googleusercontent.com/a/avatar.png',
      }),
    });

    mockUserUpsert.mockResolvedValueOnce({
      id: 'user-cuid-1',
      googleSub: 'google-sub-12345',
      email: 'armina@example.com',
      name: 'Armina Rahman',
      avatarUrl: 'https://lh3.googleusercontent.com/a/avatar.png',
    });

    const res = await request(app)
      .post('/api/auth/google')
      .send({ credential: 'good-id-token' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      user: {
        id: 'user-cuid-1',
        email: 'armina@example.com',
        name: 'Armina Rahman',
        avatarUrl: 'https://lh3.googleusercontent.com/a/avatar.png',
      },
    });

    expect(mockVerifyIdToken).toHaveBeenCalledWith({
      idToken: 'good-id-token',
      audience: 'test-google-client-id.apps.googleusercontent.com',
    });

    expect(mockUserUpsert).toHaveBeenCalledWith({
      where: { googleId: 'google-sub-12345' },
      update: {
        email: 'armina@example.com',
        name: 'Armina Rahman',
        avatarUrl: 'https://lh3.googleusercontent.com/a/avatar.png',
      },
      create: {
        googleId: 'google-sub-12345',
        email: 'armina@example.com',
        name: 'Armina Rahman',
        avatarUrl: 'https://lh3.googleusercontent.com/a/avatar.png',
      },
    });
  });

  test('omits unverified email and falls back to email or Google Player when name is absent', async () => {
    mockVerifyIdToken.mockResolvedValueOnce({
      getPayload: () => ({
        sub: 'google-sub-999',
        email: 'unverified@example.com',
        email_verified: false,
      }),
    });

    mockUserUpsert.mockResolvedValueOnce({
      id: 'user-cuid-2',
      googleSub: 'google-sub-999',
      email: 'unverified@example.com',
      name: 'Google Player',
      avatarUrl: null,
    });

    const res = await request(app)
      .post('/api/auth/google')
      .send({ credential: 'unverified-email-token' });

    expect(res.status).toBe(200);
    expect(mockUserUpsert).toHaveBeenCalledWith({
      where: { googleId: 'google-sub-999' },
      update: {
        email: 'unverified@example.com',
        name: 'Google Player',
        avatarUrl: null,
      },
      create: {
        googleId: 'google-sub-999',
        email: 'unverified@example.com',
        name: 'Google Player',
        avatarUrl: null,
      },
    });
  });
});