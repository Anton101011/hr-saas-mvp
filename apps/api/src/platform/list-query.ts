import { BadRequestException } from '@nestjs/common';

type EmployeeSummary = { id: string; employeeNo: string; fullName: string };
export const publicEmployee = ({ id, employeeNo, fullName }: EmployeeSummary): EmployeeSummary => ({ id, employeeNo, fullName });

export function pagination(query: { page?: unknown; pageSize?: unknown }): { page: number; pageSize: number; skip: number } {
  const integer = (value: unknown, fallback: number): number => value === undefined ? fallback : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  const page = integer(query.page, 1), pageSize = integer(query.pageSize, 20), skip = (page - 1) * pageSize;
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100 || !Number.isSafeInteger(skip) || skip > 2147483647) throw new BadRequestException('Invalid pagination');
  return { page, pageSize, skip };
}
