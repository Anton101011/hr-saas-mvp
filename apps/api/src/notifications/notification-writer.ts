import { Prisma } from '@northstar/database';
import { t, type Locale } from '@northstar/i18n';

type Tx = Prisma.TransactionClient;
type NotificationInput = {
  tenantId: string;
  recipientUserId: string;
  eventType: string;
  businessType: string;
  businessId: string;
  variant?: string;
};

const businessLabels: Record<string, string> = {
  HC_REQUEST: 'notification.business.hc',
  LEAVE_REQUEST: 'notification.business.leave',
  ATTENDANCE_CORRECTION: 'notification.business.correction',
  EMPLOYEE_TRANSFER: 'notification.business.transfer',
  EMPLOYEE_SEPARATION: 'notification.business.separation',
  SALARY_CHANGE: 'notification.business.salary',
  LEARNING_NOMINATION: 'notification.business.learning_nomination',
};

function notificationKeys(eventType: string, businessType: string, variant?: string) {
  const businessKey = businessLabels[businessType] ?? 'notification.business.hc';
  if (eventType === 'APPROVAL_REQUIRED') return variant === 'REASSIGNED' ? ['notification.approval_reassigned.title', 'notification.approval_reassigned.body', businessKey] : ['notification.approval_required.title', 'notification.approval_required.body', businessKey];
  if (eventType === 'APPROVAL_FINISHED') return variant === 'REJECTED' ? ['notification.approval_rejected.title', 'notification.approval_rejected.body', businessKey] : ['notification.approval_approved.title', 'notification.approval_approved.body', businessKey];
  if (eventType === 'APPROVAL_CC') return ['notification.approval_cc.title', 'notification.approval_cc.body', businessKey];
  if (eventType === 'APPROVAL_WITHDRAWN') return ['notification.approval_withdrawn.title', 'notification.approval_withdrawn.body', businessKey];
  if (eventType === 'PAYSLIP_PUBLISHED') return ['notification.payroll.title', 'notification.payroll.body'];
  if (eventType === 'TIMESHEET_READY') return variant === 'REMINDER' ? ['notification.timesheet_reminder.title', 'notification.timesheet_reminder.body'] : ['notification.timesheet.title', 'notification.timesheet.body'];
  if (eventType === 'SERVICE_REQUEST_CREATED') return ['notification.service_created.title', 'notification.service_created.body'];
  if (eventType === 'SERVICE_REQUEST_REPLIED') return ['notification.service_replied.title', 'notification.service_replied.body'];
  if (eventType === 'SERVICE_REQUEST_CLAIMED') return ['notification.service_claimed.title', 'notification.service_claimed.body'];
  if (eventType === 'SERVICE_REQUEST_STATUS_CHANGED') return variant === 'CLOSED' ? ['notification.service_closed.title', 'notification.service_closed.body'] : ['notification.service_updated.title', 'notification.service_updated.body'];
  if (eventType === 'LEARNING_ASSIGNED') return ['notification.learning_assigned.title', 'notification.learning_assigned.body'];
  if (eventType === 'LEARNING_REMINDER') return ['notification.learning_reminder.title', 'notification.learning_reminder.body'];
  if (eventType === 'LEARNING_COMPLETED') return ['notification.learning_completed.title', 'notification.learning_completed.body'];
  if (eventType === 'LEARNING_CANCELLED') return ['notification.learning_cancelled.title', 'notification.learning_cancelled.body'];
  if (eventType === 'LEARNING_SESSION_PROMOTED') return ['notification.learning_session_promoted.title', 'notification.learning_session_promoted.body'];
  if (eventType === 'LEARNING_SESSION_UPDATED') return ['notification.learning_session_updated.title', 'notification.learning_session_updated.body'];
  if (eventType === 'LEARNING_SESSION_CANCELLED') return ['notification.learning_session_cancelled.title', 'notification.learning_session_cancelled.body'];
  if (eventType === 'LEARNING_COURSE_APPROVED') return ['notification.learning_course_approved.title', 'notification.learning_course_approved.body'];
  if (eventType === 'LEARNING_COURSE_CHANGES_REQUESTED') return ['notification.learning_course_changes_requested.title', 'notification.learning_course_changes_requested.body'];
  if (eventType === 'LEARNING_COURSE_REVIEW_REQUESTED') return ['notification.learning_course_review_requested.title', 'notification.learning_course_review_requested.body'];
  if (eventType === 'PRIVATE_HR_RECORD') return ['notification.private_record.title', 'notification.private_record.body'];
  if (eventType === 'ORGANIZATION_REVIEW_REQUIRED') return ['notification.organization_review.title', 'notification.organization_review.body'];
  if (eventType === 'ORGANIZATION_PLAN_REVIEW_REQUIRED') return ['notification.plan_review.title', 'notification.plan_review.body'];
  if (eventType.startsWith('ORGANIZATION_PLAN_')) {
    const action = eventType.slice('ORGANIZATION_PLAN_'.length);
    if (action === 'APPROVE' || action === 'APPROVED' || variant === 'APPROVED') return ['notification.plan_approved.title', 'notification.plan_approved.body'];
    if (action === 'REJECT' || action === 'REJECTED' || variant === 'REJECTED') return ['notification.plan_rejected.title', 'notification.plan_rejected.body'];
    if (action === 'WITHDRAW' || action === 'WITHDRAWN' || variant === 'WITHDRAWN') return ['notification.plan_withdrawn.title', 'notification.plan_withdrawn.body'];
  }
  if (eventType.startsWith('ORGANIZATION_')) {
    if (variant === 'APPROVED' || variant === 'PUBLISHED' || eventType.endsWith('_APPROVED') || eventType.endsWith('_PUBLISHED')) return ['notification.organization_approved.title', 'notification.organization_approved.body'];
    if (variant === 'REJECTED' || eventType.endsWith('_REJECTED')) return ['notification.organization_rejected.title', 'notification.organization_rejected.body'];
    if (variant === 'WITHDRAWN' || eventType.endsWith('_WITHDRAWN')) return ['notification.organization_withdrawn.title', 'notification.organization_withdrawn.body'];
  }
  const label = businessLabels[businessType] ?? 'notification.business.hc';
  return ['notification.approval_required.title', 'notification.approval_required.body', label] as const;
}

export function notificationCopy(locale: Locale, eventType: string, businessType: string, variant?: string) {
  const [titleKey, bodyKey, businessTypeKey] = notificationKeys(eventType, businessType, variant);
  return {
    title: t(locale, titleKey),
    body: t(locale, bodyKey, businessTypeKey ? { businessType: t(locale, businessTypeKey) } : {}),
  };
}

export async function writeLocalizedNotifications(tx: Tx, inputs: NotificationInput[]) {
  if (!inputs.length) return;
  const tenantId = inputs[0].tenantId;
  if (inputs.some(input => input.tenantId !== tenantId)) throw new Error('Notifications in one batch must belong to one tenant');
  const recipients = [...new Set(inputs.map(input => input.recipientUserId))];
  const users = await tx.user.findMany({ where: { tenantId, id: { in: recipients } }, select: { id: true, uiLocale: true } });
  const localeByUser = new Map(users.map(user => [user.id, user.uiLocale]));
  const data = inputs.map(({ variant, ...input }) => {
    const preference = localeByUser.get(input.recipientUserId);
    const locale: Locale = preference === 'ZH_CN' ? 'zh-CN' : 'pt-BR';
    return { ...input, ...notificationCopy(locale, input.eventType, input.businessType, variant) };
  });
  return data.length === 1 ? tx.notification.create({ data: data[0] }) : tx.notification.createMany({ data });
}
