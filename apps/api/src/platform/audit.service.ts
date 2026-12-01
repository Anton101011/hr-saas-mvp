import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';

export type AuditRecord = {
  tenantId: string;
  actorUserId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  summary: string;
  ipAddress?: string;
};

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  record(input: AuditRecord) {
    return this.prisma.auditLog.create({ data: input });
  }
}
