import { SetMetadata, createParamDecorator, ExecutionContext } from '@nestjs/common';

export const IS_PUBLIC = 'isPublic';
export const PERMS_KEY = 'permissions';

/** Route sans JWT (webhooks signés, passerelle USSD, fournisseur simulé, login). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Permissions requises (toutes). Le rôle ADMIN possède "*". */
export const Permissions = (...perms: string[]) => SetMetadata(PERMS_KEY, perms);

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
  permissions: string[];
  jti: string;
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser | undefined => {
  return ctx.switchToHttp().getRequest().user;
});
