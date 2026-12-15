import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CreateLeakDto, LeakQuery, LeakReportsService, UpdateLeakDto } from './leak-reports.service';
import { AuthUser, CurrentUser, Permissions } from '../common/decorators';
import { PERMISSIONS } from '../auth/permissions';

@ApiTags('Signalements de fuites')
@ApiBearerAuth()
@Controller('leak-reports')
export class LeakReportsController {
  constructor(private readonly svc: LeakReportsService) {}

  @Get()
  @Permissions(PERMISSIONS.LEAKS_READ)
  @ApiOperation({ summary: 'Liste des signalements (filtre par statut)' })
  list(@Query() q: LeakQuery) {
    return this.svc.list(q);
  }

  @Post()
  @Permissions(PERMISSIONS.LEAKS_WRITE)
  @ApiOperation({ summary: 'Enregistrer un signalement (au guichet ; via USSD il est créé automatiquement)' })
  create(@Body() dto: CreateLeakDto) {
    return this.svc.create(dto);
  }

  @Put(':id')
  @Permissions(PERMISSIONS.LEAKS_WRITE)
  @ApiOperation({ summary: 'Changer le statut et/ou commenter' })
  update(@Param('id') id: string, @Body() dto: UpdateLeakDto, @CurrentUser() user: AuthUser) {
    return this.svc.update(id, dto, user.email);
  }
}
