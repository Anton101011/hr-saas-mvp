import { Prisma } from '@northstar/database';
import { BadRequestException } from '@nestjs/common';

export const DEFAULT_LEARNING_REMINDER_OFFSETS = [7, 3, 1, 0, -1, -3, -7];
type ReminderPlan = { tenantId: string; id: string; dueDate: Date | null | undefined; reminderOffsets?: number[] };

export function normalizeLearningReminderOffsets(offsets?: number[]) {
  const value = offsets ?? DEFAULT_LEARNING_REMINDER_OFFSETS;
  if (value.length > 12 || value.some(offset => !Number.isInteger(offset) || offset < -365 || offset > 365) || new Set(value).size !== value.length) {
    throw new BadRequestException('Reminder offsets must be up to 12 unique integers from -365 to 365');
  }
  return value;
}

export async function createLearningReminderPlans(tx: Prisma.TransactionClient, assignments: ReminderPlan[]) {
  const data = assignments.flatMap(assignment => assignment.dueDate
    ? (assignment.reminderOffsets ?? DEFAULT_LEARNING_REMINDER_OFFSETS).map(offsetDays => ({
      tenantId: assignment.tenantId,
      assignmentId: assignment.id,
      offsetDays,
      scheduledOn: new Date(assignment.dueDate!.getTime() - offsetDays * 86_400_000),
    }))
      : []);
  if (data.length) await tx.learningAssignmentReminder.createMany({ data });
}
