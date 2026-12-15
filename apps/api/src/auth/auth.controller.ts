import {
  Body,
  Controller,
  Get,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { User } from '@prisma/client';
import type { Request, Response } from 'express';
import {
  LoginInput,
  LoginSchema,
  RegisterInput,
  RegisterSchema,
  UpdateProfileInput,
  UpdateProfileSchema,
} from '@trackdailytrade/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthService } from './auth.service';
import { CurrentUser } from './current-user.decorator';
import { JwtAuthGuard } from './jwt-auth.guard';
import {
  SESSION_COOKIE_NAME,
  signOAuthState,
  verifyOAuthState,
} from './password.util';

const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  private setSessionCookie(res: Response, token: string) {
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: COOKIE_MAX_AGE_MS,
    });
  }

  @Post('register')
  async register(
    @Body(new ZodValidationPipe(RegisterSchema)) body: RegisterInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.register(body);
    this.setSessionCookie(res, result.token);
    return result;
  }

  @Post('login')
  async login(
    @Body(new ZodValidationPipe(LoginSchema)) body: LoginInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(body);
    this.setSessionCookie(res, result.token);
    return result;
  }

  @Post('logout')
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return { ok: true };
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@CurrentUser() user: User) {
    return this.authService.serializeUser(user);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me')
  updateProfile(
    @CurrentUser() user: User,
    @Body(new ZodValidationPipe(UpdateProfileSchema)) body: UpdateProfileInput,
  ) {
    return this.authService.updateProfile(user.id, body);
  }

  @UseGuards(JwtAuthGuard)
  @Post('rotate-webhook-key')
  rotateWebhookKey(@CurrentUser() user: User) {
    return this.authService.rotateWebhookKey(user.id);
  }

  private getRequestOrigin(req: Request): string | undefined {
    const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
    if (!host) return undefined;
    const proto =
      (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim() ||
      req.protocol ||
      'http';
    return `${proto}://${host}`;
  }

  @Get('providers')
  providers(@Req() req: Request) {
    const google = this.authService.getGoogleOAuthConfig(this.getRequestOrigin(req));
    return { google: google.enabled };
  }

  @Get('google')
  googleStart(@Req() req: Request, @Res() res: Response) {
    const cfg = this.authService.getGoogleOAuthConfig(this.getRequestOrigin(req));
    if (!cfg.enabled) {
      return res.redirect(`${cfg.frontendOrigin}/login?error=google_not_configured`);
    }

    const state = signOAuthState();
    const params = new URLSearchParams({
      client_id: cfg.clientId,
      redirect_uri: cfg.callbackUrl,
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'online',
      prompt: 'select_account',
      state,
    });
    return res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  }

  @Get('google/callback')
  async googleCallback(
    @Req() req: Request,
    @Res() res: Response,
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('error') oauthError?: string,
  ) {
    const cfg = this.authService.getGoogleOAuthConfig(this.getRequestOrigin(req));
    if (!cfg.enabled) {
      return res.redirect(`${cfg.frontendOrigin}/login?error=google_not_configured`);
    }
    if (oauthError || !code || !verifyOAuthState(state)) {
      return res.redirect(`${cfg.frontendOrigin}/login?error=google_failed`);
    }

    try {
      const profile = await this.authService.exchangeGoogleCode(
        code,
        cfg.clientId,
        cfg.clientSecret,
        cfg.callbackUrl,
      );
      const result = await this.authService.loginWithGoogleProfile(profile);
      this.setSessionCookie(res, result.token);
      return res.redirect(
        `${cfg.frontendOrigin}/login#oauthToken=${encodeURIComponent(result.token)}`,
      );
    } catch {
      return res.redirect(`${cfg.frontendOrigin}/login?error=google_failed`);
    }
  }
}
