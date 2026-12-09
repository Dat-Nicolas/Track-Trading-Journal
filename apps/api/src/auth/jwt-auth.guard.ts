import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { User } from '@prisma/client';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { extractBearerOrCookieToken } from './password.util';

export interface AuthenticatedRequest extends Request {
  user?: User;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearerOrCookieToken(req.headers);
    const user = await this.authService.verifyAndLoadUser(token);
    if (!user) {
      throw new UnauthorizedException('Vui lòng đăng nhập để tiếp tục');
    }
    req.user = user;
    return true;
  }
}
