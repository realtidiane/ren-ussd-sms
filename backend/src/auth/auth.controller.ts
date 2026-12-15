import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { AuthService } from './auth.service';
import { AuthUser, CurrentUser, Public } from '../common/decorators';
import { clientIp } from '../common/utils';

class LoginDto {
  @IsEmail() @MaxLength(120) email!: string;
  @IsString() @MinLength(6) @MaxLength(128) password!: string;
}

@ApiTags('Authentification')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  @Throttle({ default: { limit: Number(process.env.LOGIN_THROTTLE_LIMIT ?? 10), ttl: 60_000 } })
  @ApiOperation({ summary: 'Connexion d’un agent (JWT + session Redis)' })
  login(@Body() dto: LoginDto, @Req() req: any) {
    return this.auth.login(dto.email, dto.password, clientIp(req));
  }

  @Post('logout')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Déconnexion : révoque immédiatement la session' })
  logout(@CurrentUser() user: AuthUser, @Req() req: any) {
    return this.auth.logout(user, clientIp(req));
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Profil et permissions de l’utilisateur connecté' })
  me(@CurrentUser() user: AuthUser) {
    return this.auth.publicUser(user);
  }
}
