import { Module } from '@nestjs/common';
import { LeakReportsController } from './leak-reports.controller';
import { LeakReportsService } from './leak-reports.service';

@Module({ controllers: [LeakReportsController], providers: [LeakReportsService], exports: [LeakReportsService] })
export class LeakReportsModule {}
