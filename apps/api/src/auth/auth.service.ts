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
}
