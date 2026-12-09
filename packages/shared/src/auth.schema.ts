import { z } from 'zod';

export const RegisterSchema = z.object({
  name: z.string().trim().min(1, 'Vui lòng nhập tên hiển thị').max(80),
  email: z.string().trim().toLowerCase().email('Email không hợp lệ').max(160),
  password: z.string().min(6, 'Mật khẩu tối thiểu 6 ký tự').max(128),
  displayTimezone: z.string().trim().min(1).default('Asia/Ho_Chi_Minh'),
});
export type RegisterInput = z.infer<typeof RegisterSchema>;

export const LoginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Email không hợp lệ'),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu').max(128),
});
export type LoginInput = z.infer<typeof LoginSchema>;

export const UpdateProfileSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  displayTimezone: z.string().trim().min(1).max(64).optional(),
});
export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;

export interface AuthUserDto {
  id: string;
  email: string;
  name: string;
  displayTimezone: string;
  webhookKey: string;
  createdAt: string;
}

export interface AuthResponseDto {
  user: AuthUserDto;
  token: string;
}
