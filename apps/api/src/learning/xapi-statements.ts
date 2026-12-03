import { randomUUID } from 'node:crypto';
import { Prisma } from '@northstar/database';

type XapiInput = {
  tenantId: string;
  employeeId: string;
  verb: 'launched' | 'completed' | 'experienced' | 'attempted' | 'attended' | 'achieved';
  verbDisplay: string;
  objectId: string;
  objectName: string;
  objectType: 'course' | 'assessment' | 'survey' | 'meeting' | 'learning-activity' | 'credential';
  occurredAt: Date;
  assignmentId?: string | null;
  courseVersionId?: string | null;
  result?: Record<string, unknown>;
  contextExtensions?: Record<string, unknown>;
};

const verbBase = 'http://adlnet.gov/expapi/verbs/';
const activityBase = 'http://adlnet.gov/expapi/activities/';
const verbDisplayZh: Record<XapiInput['verb'], string> = { launched: '已启动', completed: '已完成', experienced: '已学习', attempted: '已尝试', attended: '已参加', achieved: '已获得' };

export async function recordXapiStatement(tx: Prisma.TransactionClient, input: XapiInput) {
  const id = randomUUID();
  const courseIri = input.courseVersionId ? `urn:uuid:${input.courseVersionId}` : undefined;
  const statement = {
    id,
    actor: { objectType: 'Agent', account: { homePage: `urn:uuid:${input.tenantId}`, name: input.employeeId } },
    verb: { id: `${verbBase}${input.verb}`, display: { 'en-US': input.verbDisplay, 'zh-CN': verbDisplayZh[input.verb] } },
    object: {
      objectType: 'Activity',
      id: input.objectId.startsWith('urn:') ? input.objectId : `urn:uuid:${input.objectId}`,
      definition: { name: { 'en-US': input.objectName, 'zh-CN': input.objectName }, type: input.objectType === 'credential' ? 'https://w3id.org/xapi/cred/activities/credential' : `${activityBase}${input.objectType}` },
    },
    ...(input.result ? { result: input.result } : {}),
    ...((input.assignmentId || courseIri || input.contextExtensions) ? { context: {
      ...(input.assignmentId ? { registration: input.assignmentId } : {}),
      ...(courseIri ? { contextActivities: { parent: [{ objectType: 'Activity', id: courseIri, definition: { type: `${activityBase}course` } }] } } : {}),
      ...(input.contextExtensions ? { extensions: input.contextExtensions } : {}),
    } } : {}),
    timestamp: input.occurredAt.toISOString(),
  };
  await tx.learningXapiStatement.create({ data: { id, tenantId: input.tenantId, employeeId: input.employeeId, occurredAt: input.occurredAt, statement: statement as Prisma.InputJsonValue } });
}

export function learningActivityIri(courseVersionId: string, activityId: string) {
  return `urn:uuid:${courseVersionId}#${encodeURIComponent(activityId)}`;
}
