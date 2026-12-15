import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import {
  extractBearerOrCookieToken,
  hashPassword,
  SESSION_COOKIE_NAME,
  signOAuthState,
  signSessionToken,
  verifyOAuthState,
  verifyPassword,
  verifySessionToken,
} from './password.util';

describe('Auth utilities & AuthService', () => {
  describe('password.util', () => {
    it('hashes and verifies passwords with per-password random salt', () => {
      const hash1 = hashPassword('MySecret123!');
      const hash2 = hashPassword('MySecret123!');

      expect(hash1).not.toBe(hash2);
      expect(verifyPassword('MySecret123!', hash1)).toBe(true);
      expect(verifyPassword('WrongPass', hash1)).toBe(false);
      expect(verifyPassword('MySecret123!', null)).toBe(false);
      expect(verifyPassword('MySecret123!', 'malformed-hash')).toBe(false);
    });

    it('signs and verifies HS256 JWT tokens and rejects tampered or expired tokens', () => {
      const token = signSessionToken({ id: 'user_1', email: 'a@example.com' }, 3600);
      const payload = verifySessionToken(token);
      expect(payload).not.toBeNull();
      expect(payload?.sub).toBe('user_1');
      expect(payload?.email).toBe('a@example.com');

      // Tamper with payload
      const [h, p, s] = token.split('.');
      const tampered = `${h}.${p}x.${s}`;
      expect(verifySessionToken(tampered)).toBeNull();

      // Expired token
      const expired = signSessionToken({ id: 'user_1', email: 'a@example.com' }, -10);
      expect(verifySessionToken(expired)).toBeNull();
    });

    it('extracts token from Authorization Bearer header or session cookie', () => {
      expect(extractBearerOrCookieToken({ authorization: 'Bearer abc.def.ghi' })).toBe('abc.def.ghi');
      expect(
        extractBearerOrCookieToken({ cookie: `foo=1; ${SESSION_COOKIE_NAME}=tok123; bar=2` }),
      ).toBe('tok123');
      expect(extractBearerOrCookieToken({})).toBeNull();
    });
  });

  describe('AuthService', () => {
    function createMockPrisma() {
      const users = new Map<string, any>();
      const tx = {
        user: {
          create: jest.fn(async ({ data }: any) => {
            const record = {
              id: `usr_${users.size + 1}`,
              createdAt: new Date('2026-01-01T00:00:00.000Z'),
              updatedAt: new Date('2026-01-01T00:00:00.000Z'),
              ...data,
            };
            users.set(record.email, record);
            return record;
          }),
        },
        tag: {
          createMany: jest.fn(async () => ({ count: 5 })),
        },
      };

      const prisma = {
        user: {
          findUnique: jest.fn(async ({ where }: any) => {
            if (where.email) return users.get(where.email) ?? null;
            if (where.id) return [...users.values()].find((u) => u.id === where.id) ?? null;
            if (where.webhookKey) {
              return [...users.values()].find((u) => u.webhookKey === where.webhookKey) ?? null;
            }
            return null;
          }),
          update: jest.fn(async ({ where, data }: any) => {
            const found = [...users.values()].find((u) => u.id === where.id);
            const updated = { ...found, ...data };
            users.set(updated.email, updated);
            return updated;
          }),
        },
        $transaction: jest.fn(async (fn: any) => fn(tx)),
      };

      return { prisma, tx };
    }

    it('registers a new user, seeds default tags, and rejects duplicate email', async () => {
      const { prisma, tx } = createMockPrisma();
      const service = new AuthService(prisma as any);

      const res = await service.register({
        name: 'Nguyen Van A',
        email: 'TraderA@Example.com',
        password: 'password123',
        displayTimezone: 'Asia/Ho_Chi_Minh',
      });

      expect(res.user.email).toBe('tradera@example.com');
      expect(res.user.name).toBe('Nguyen Van A');
      expect(res.user.webhookKey).toMatch(/^whk_/);
      expect(verifySessionToken(res.token)?.sub).toBe(res.user.id);
      expect(tx.tag.createMany).toHaveBeenCalledTimes(1);

      await expect(
        service.register({
          name: 'Duplicate',
          email: 'tradera@example.com',
          password: 'password123',
          displayTimezone: 'Asia/Ho_Chi_Minh',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('logs in with valid credentials and rejects invalid password', async () => {
      const { prisma } = createMockPrisma();
      const service = new AuthService(prisma as any);

      await service.register({
        name: 'Trader B',
        email: 'b@example.com',
        password: 'secret999',
        displayTimezone: 'Asia/Ho_Chi_Minh',
      });

      const loggedIn = await service.login({ email: 'B@example.com', password: 'secret999' });
      expect(loggedIn.user.email).toBe('b@example.com');
      expect(verifySessionToken(loggedIn.token)?.sub).toBe(loggedIn.user.id);

      await expect(
        service.login({ email: 'b@example.com', password: 'wrongpassword' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('signs and verifies OAuth state tokens and rejects tampered/expired state', () => {
      const state = signOAuthState(60);
      expect(verifyOAuthState(state)).toBe(true);
      expect(verifyOAuthState(`${state}x`)).toBe(false);
      expect(verifyOAuthState(signOAuthState(-5))).toBe(false);
    });

    it('rotates webhook key to a new distinct value', async () => {
      const { prisma } = createMockPrisma();
      const service = new AuthService(prisma as any);

      const created = await service.register({
        name: 'Trader C',
        email: 'c@example.com',
        password: 'secret999',
        displayTimezone: 'Asia/Ho_Chi_Minh',
      });

      const rotated = await service.rotateWebhookKey(created.user.id);
      expect(rotated.webhookKey).toMatch(/^whk_/);
      expect(rotated.webhookKey).not.toBe(created.user.webhookKey);
    });

    it('creates a new user on first Google login and reuses existing user afterwards', async () => {
      const { prisma, tx } = createMockPrisma();
      const service = new AuthService(prisma as any);

      const first = await service.loginWithGoogleProfile({
        email: 'GoogleUser@Gmail.com',
        name: 'Google Trader',
      });
      expect(first.user.email).toBe('googleuser@gmail.com');
      expect(first.user.webhookKey).toMatch(/^whk_/);
      expect(tx.tag.createMany).toHaveBeenCalledTimes(1);

      const second = await service.loginWithGoogleProfile({
        email: 'googleuser@gmail.com',
        name: 'Google Trader',
      });
      expect(second.user.id).toBe(first.user.id);
      expect(tx.tag.createMany).toHaveBeenCalledTimes(1);
    });
  });
});
