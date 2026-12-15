import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../common/prisma.service';
import { AuthUser, CurrentUser, Permissions } from '../common/decorators';
import { PERMISSIONS } from './permissions';
import { AuthService } from './auth.service';

class CreateUserDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(2) @MaxLength(80) name!: string;
  @IsString() @MinLength(10) @MaxLength(128) password!: string;
  @IsIn(['ADMIN', 'SUPERVISOR', 'AGENT']) role!: string;
}
class UpdateUserDto {
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsIn(['ADMIN', 'SUPERVISOR', 'AGENT']) role?: string;
}

@ApiTags('Administration')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly prisma: PrismaService, private readonly auth: AuthService) {}

  private select = { id: true, email: true, name: true, active: true, lastLoginAt: true, createdAt: true, role: { select: { name: true, label: true } } };

  @Get()
  @Permissions(PERMISSIONS.USERS_MANAGE)
  @ApiOperation({ summary: 'Liste des comptes agents' })
  list() {
    return this.prisma.user.findMany({ select: this.select, orderBy: { createdAt: 'asc' } });
  }

  @Post()
  @Permissions(PERMISSIONS.USERS_MANAGE)
  @ApiOperation({ summary: 'Créer un compte (mot de passe haché bcrypt)' })
  async create(@Body() dto: CreateUserDto) {
    const exists = await this.prisma.user.findUnique({ where: { email: dto.email.toLowerCase() } });
    if (exists) throw new ConflictException({ code: 'EMAIL_EXISTS', message: 'Un compte existe déjà avec cet e-mail' });
    const role = await this.prisma.role.findUniqueOrThrow({ where: { name: dto.role } });
    return this.prisma.user.create({
      data: { email: dto.email.toLowerCase(), name: dto.name, passwordHash: await bcrypt.hash(dto.password, 10), roleId: role.id },
      select: this.select,
    });
  }

  @Patch(':id')
  @Permissions(PERMISSIONS.USERS_MANAGE)
  @ApiOperation({ summary: 'Activer/désactiver un compte ou changer son rôle' })
  async update(@Param('id') id: string, @Body() dto: UpdateUserDto, @CurrentUser() me: AuthUser) {
    const u = await this.prisma.user.findUnique({ where: { id } });
    if (!u) throw new NotFoundException();
    // Se désactiver ou se retirer le rôle d'administrateur fermerait sa propre session et pourrait laisser l'application sans administrateur.
    if (id === me.id && (dto.active === false || (dto.role && dto.role !== me.role))) {
      throw new BadRequestException({ code: 'SELF_CHANGE_FORBIDDEN', message: 'Vous ne pouvez pas désactiver votre propre compte ni changer votre propre rôle' });
    }
    const data: Record<string, unknown> = {};
    if (dto.active !== undefined) data.active = dto.active;
    if (dto.role) data.roleId = (await this.prisma.role.findUniqueOrThrow({ where: { name: dto.role } })).id;
    const updated = await this.prisma.user.update({ where: { id }, data, select: this.select });
    // Compte désactivé ou rôle changé : les sessions ouvertes portent les anciens droits, on les ferme.
    if (dto.active === false || (data.roleId && data.roleId !== u.roleId)) await this.auth.revokeUserSessions(id);
    return updated;
  }
}
