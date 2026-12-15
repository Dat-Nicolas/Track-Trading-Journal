import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, User } from '@prisma/client';
import { randomBytes } from 'crypto';
import {
  AuthResponseDto,
  AuthUserDto,
  LoginInput,
  RegisterInput,
  UpdateProfileInput,
} from '@trackdailytrade/shared';
import { PrismaService } from '../prisma/prisma.service';
import {
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './password.util';

const DEFAULT_TAGS = [
  { name: 'BB Tier 3', color: '#3b82f6' },
  { name: 'SMC MTF', color: '#8b5cf6' },
  { name: 'Tier SSS', color: '#10b981' },
  { name: 'FOMO', color: '#ef4444' },
  { name: 'News Event', color: '#f59e0b' },
];

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  serializeUser(user: User): AuthUserDto {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      displayTimezone: user.displayTimezone,
      webhookKey: user.webhookKey,
      createdAt: user.createdAt.toISOString(),
    };
  }

  private generateWebhookKey(): string {
    return `whk_${randomBytes(16).toString('hex')}`;
  }

  async register(input: RegisterInput): Promise<AuthResponseDto> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('Email này đã được đăng ký');
    }

    const passwordHash = hashPassword(input.password);
    const webhookKey = this.generateWebhookKey();

    try {
      const user = await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email,
            name: input.name.trim(),
            passwordHash,
            webhookKey,
            displayTimezone: input.displayTimezone || 'Asia/Ho_Chi_Minh',
          },
        });

        await tx.tag.createMany({
          data: DEFAULT_TAGS.map((t) => ({
            userId: created.id,
            name: t.name,
            color: t.color,
          })),
          skipDuplicates: true,
        });

        return created;
      });

      const token = signSessionToken({ id: user.id, email: user.email });
      return {
        user: this.serializeUser(user),
        token,
      };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Email này đã được đăng ký');
      }
      throw err;
    }
  }

  async login(input: LoginInput): Promise<AuthResponseDto> {
    const email = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || !verifyPassword(input.password, user.passwordHash)) {
      throw new UnauthorizedException('Email hoặc mật khẩu không đúng');
    }

    const token = signSessionToken({ id: user.id, email: user.email });
    return {
      user: this.serializeUser(user),
      token,
    };
  }

  async verifyAndLoadUser(token: string | null | undefined): Promise<User | null> {
    const payload = verifySessionToken(token);
    if (!payload) return null;
    return this.prisma.user.findUnique({ where: { id: payload.sub } });
  }

  async findByWebhookKey(webhookKey: string): Promise<User | null> {
    const cleaned = webhookKey.trim();
    if (!cleaned) return null;
    return this.prisma.user.findUnique({ where: { webhookKey: cleaned } });
  }

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<AuthUserDto> {
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.displayTimezone !== undefined
          ? { displayTimezone: input.displayTimezone.trim() }
          : {}),
      },
    });
    return this.serializeUser(updated);
  }

  async rotateWebhookKey(userId: string): Promise<AuthUserDto> {
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { webhookKey: this.generateWebhookKey() },
    });
    return this.serializeUser(updated);
  }

  getGoogleOAuthConfig(requestOrigin?: string) {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || '';
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() || '';
    const frontendOrigin =
      process.env.APP_URL?.trim() ||
      process.env.CORS_ORIGIN?.split(',')[0]?.trim() ||
      requestOrigin ||
      'http://localhost:3000';
    const callbackUrl =
      process.env.GOOGLE_CALLBACK_URL?.trim() ||
      `${(requestOrigin || frontendOrigin).replace(/\/$/, '')}/api/auth/google/callback`;

    return {
      enabled: Boolean(clientId && clientSecret),
      clientId,
      clientSecret,
      callbackUrl,
      frontendOrigin: frontendOrigin.replace(/\/$/, ''),
    };
  }

  async exchangeGoogleCode(
    code: string,
    clientId: string,
    clientSecret: string,
    redirectUri: string,
  ): Promise<{ email: string; name: string }> {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!tokenRes.ok) {
      throw new UnauthorizedException('Không thể xác thực mã đăng nhập Google');
    }

    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) {
      throw new UnauthorizedException('Thiếu access_token từ Google');
    }

    const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
      signal: AbortSignal.timeout(10_000),
    });

    if (!userRes.ok) {
      throw new UnauthorizedException('Không thể lấy thông tin tài khoản Google');
    }

    const profile = (await userRes.json()) as {
      email?: string;
      email_verified?: boolean;
      name?: string;
    };

    if (!profile.email || profile.email_verified === false) {
      throw new UnauthorizedException('Tài khoản Google chưa xác minh email');
    }

    const fallbackName = profile.email.split('@')[0] || 'Google User';
    return {
      email: profile.email.trim().toLowerCase(),
      name: (profile.name?.trim() || fallbackName).slice(0, 80),
    };
  }

  async loginWithGoogleProfile(profile: {
    email: string;
    name?: string;
  }): Promise<AuthResponseDto> {
    const email = profile.email.trim().toLowerCase();
    let user = await this.prisma.user.findUnique({ where: { email } });

    if (!user) {
      const displayName = (profile.name?.trim() || email.split('@')[0] || 'Google User').slice(0, 80);
      const webhookKey = this.generateWebhookKey();
      user = await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email,
            name: displayName,
            passwordHash: null,
            webhookKey,
            displayTimezone: 'Asia/Ho_Chi_Minh',
          },
        });
        await tx.tag.createMany({
          data: DEFAULT_TAGS.map((t) => ({
            userId: created.id,
            name: t.name,
            color: t.color,
          })),
          skipDuplicates: true,
        });
        return created;
      });
    }

    const token = signSessionToken({ id: user.id, email: user.email });
    return {
      user: this.serializeUser(user),
      token,
    };
  }
}
