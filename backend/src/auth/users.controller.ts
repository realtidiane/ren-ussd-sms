import { Body, ConflictException, Controller, Get, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../common/prisma.service';
import { Permissions } from '../common/decorators';
import { PERMISSIONS } from './permissions';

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
  constructor(private readonly prisma: PrismaService) {}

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
  async update(@Param('id') id: string, @Body() dto: UpdateUserDto) {
    const u = await this.prisma.user.findUnique({ where: { id } });
    if (!u) throw new NotFoundException();
    const data: Record<string, unknown> = {};
    if (dto.active !== undefined) data.active = dto.active;
    if (dto.role) data.roleId = (await this.prisma.role.findUniqueOrThrow({ where: { name: dto.role } })).id;
    return this.prisma.user.update({ where: { id }, data, select: this.select });
  }
}
