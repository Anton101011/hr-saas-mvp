import type { components } from './generated';
export type { paths, components } from './generated';

export type UUID = string;
export type ApiPage<T> = { items: T[]; page: number; pageSize: number; total: number };
export type ApiErrorCode = 'VALIDATION_ERROR' | 'UNAUTHENTICATED' | 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT' | 'RATE_LIMITED' | 'INTERNAL_ERROR' | 'REQUEST_ERROR';
export type ApiFieldError = { field: string; rules: string[] };
export type ApiError = { statusCode: number; code: ApiErrorCode; message: string | string[]; fieldErrors?: ApiFieldError[]; requestId: string };
export type WorkflowStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type WorkflowBusinessType = 'HC_REQUEST' | 'LEAVE_REQUEST' | 'EMPLOYEE_TRANSFER' | 'EMPLOYEE_SEPARATION' | 'ATTENDANCE_CORRECTION' | 'SALARY_CHANGE' | 'LEARNING_NOMINATION';
export type UserSummary = { id: UUID; displayName: string; email: string; roleCodes: string[] };
export type OrgUnitType = 'GROUP' | 'COMPANY' | 'BUSINESS_UNIT' | 'BUSINESS_DIVISION' | 'DEPARTMENT' | 'TEAM' | 'OTHER';
export type OrgUnit = { id: UUID; parentId?: UUID | null; type: OrgUnitType; code: string; name: string; active: boolean; level: number; costCenterId?: UUID | null; costCenter?: CostCenter | null; leadership?: OrganizationLeadershipBinding[]; directCount?: number; subtreeCount?: number };
export type Job = { id: UUID; code: string; title: string; description: string; active: boolean };
export type Position = { id: UUID; orgUnitId: UUID; jobId?: UUID | null; code: string; title: string; active: boolean; maxOccupants: number; job?: Job | null; gradeId?: UUID | null; costCenterId?: UUID | null; versionId?: UUID; jobVersionId?: UUID | null; approvedHc?: number; approvedFte?: number; allowMultipleHolders?: boolean };
export type ReportingLine = { type: 'SOLID' | 'DOTTED' | 'PROJECT'; source: 'POSITION' | 'ASSIGNMENT' | 'DEPARTMENT'; contextLabel: string | null; targetPositionId: UUID; targetPositionTitle: string; holders: { id: UUID; fullName: string; status: string }[] };
export type EmploymentAssignment = { id: UUID; employeeId: UUID; positionId: UUID; kind: 'PRIMARY' | 'SECONDARY'; validFrom: string; validTo: string | null; cancelledAt: string | null; reason: string; workloadFte: number | string; hcUnits: number; position?: (Position & { orgUnit: OrgUnit }) | null; positionHistoryAvailable?: boolean; reporting?: ReportingLine[] };
export type PositionRoleMapping = { id: UUID; positionId: UUID; roleId: UUID; assignmentKinds: ('PRIMARY' | 'SECONDARY')[]; validFrom: string; validTo: string | null; cancelledAt: string | null; reason: string };
export type RoleGrant = { roleCode: string; dataScope: string; orgUnitIds: UUID[]; permissionCodes: string[]; source: 'DIRECT' | 'POSITION'; sourceId: UUID };
export type UiLocale = 'pt-BR' | 'zh-CN';
export type UserContext = { user: { id: UUID; displayName: string; employeeId: UUID | null; orgUnitId: UUID | null; roleCodes: string[]; uiLocale: UiLocale | null }; permissionCodes: string[]; dataScopes: string[]; grants: RoleGrant[] };
export type EmploymentSnapshot = { employee: (EmployeeSummary & { position: Position; supervisor: { displayName: string } | null }) | null; assignments: EmploymentAssignment[]; organizationPath: OrgUnit[]; asOf: string; totalWorkloadFte?: number; profileIsCurrent?: boolean; organizationPathUsesCurrentMaster: boolean };
export type DirectoryEntry = { id: UUID; fullName: string; orgUnitId: UUID | null; organizationName: string | null; positionTitle: string | null; positionHistoryAvailable?: boolean };
export type EmployeeSummary = { id: UUID; employeeNo: string; fullName: string; orgUnitId: UUID | null; positionId: UUID | null; status: string; orgUnit?: OrgUnit | null; position?: Position | null; positionHistoryAvailable?: boolean };
export type EmployeeDetail = EmployeeSummary & { email?: string | null; phone?: string | null; hireDate?: string | null; supervisor?: { id: UUID; displayName: string } | null; profileVersion: number; canEditProfile: boolean; canConfirmArrival: boolean; canManageAccount: boolean; fieldAccess: { email: EmployeeFieldAccess; phone: EmployeeFieldAccess } };
export type WorkflowTask = { id: UUID; instanceId: UUID; stepOrder: number; status: string; assignedAt: string; instance: { id: UUID; businessType: WorkflowBusinessType; businessId: UUID; requesterUserId: UUID; submittedAt: string; status: WorkflowStatus } };

export type CostCenter = { id: UUID; code: string; name: string; active: boolean };
export type OrgLeadership = { id: UUID; orgUnitId: UUID; employeeId: UUID; kind: 'PRIMARY' | 'ACTING'; validFrom: string; validTo: string | null; cancelledAt: string | null; reason: string; employee: { id: UUID; fullName: string; status: string } };
export type HCBudget = { id: UUID; orgUnitId: UUID; positionId: UUID; fiscalYear: number; plannedCount: number; occupiedCount: number | null; remainingCount: number | null; orgUnit: { id: UUID; name: string }; position: Position };
export type HCRequest = { id: UUID; requestNo: string; budgetId: UUID; orgUnitId: UUID; positionId: UUID; requestedCount: number; reason: string; neededBy: string; status: string; requesterUserId: UUID; orgUnit: { name: string }; position: Position };
export type WorkAccount = { id: UUID; displayName: string; email: string };
export type WorkflowTemplate = { id: UUID; name: string; businessType: WorkflowBusinessType; version: number; active: boolean; steps: { name?: string; stepOrder: number; approverUserId: UUID | null; approverRoleId: UUID | null; approverOrgLeader?: boolean }[]; ccUserIds?: UUID[]; ccRoleIds?: UUID[]; ccSupervisor?: boolean };
export type WorkflowCcItem = { id: UUID; instanceId: UUID; businessType: WorkflowBusinessType; businessId: UUID; status: WorkflowStatus; submittedAt: string; requesterName: string; readAt: string | null };
export type ApprovalTaskDetail = { task: WorkflowTask; requesterName: string; business: { requestNo?: string; requestedCount?: number; reason?: string; neededBy?: string; orgUnit?: { name: string }; position?: { title: string }; startAt?: string; endAt?: string; requestedAt?: string; leaveType?: { name: string }; attachment?: { mime: string; size: number } | null; currency?: string; amount?: string | number; effectiveOn?: string } | null };

export type RoleDefinition = { fieldPolicies?: RoleFieldPolicy[]; id: UUID; code: string; name: string; version: number; isSystem: boolean; active: boolean; dataScope: 'TENANT' | 'ORG_SUBTREE' | 'SELECTED_ORGS' | 'SELF'; permissionCodes: string[]; orgUnitIds: UUID[]; references: { assignments: number; positionMappings: number; workflowSteps: number } };
export type RoleImpactPreview = { roleId: UUID; version: number; active: boolean; permissionCodes: string[]; dataScope: RoleDefinition['dataScope']; orgUnitIds: UUID[]; directUsers: { userId: UUID; displayName: string; employeeNo: string | null; status: string }[]; derivedUsers: { userId: UUID; displayName: string; employeeNo: string | null; assignmentId: UUID; positionId: UUID; orgUnitId: UUID; kind: string }[]; workflowReferences: { stepId: UUID; templateId: UUID; name: string; active: boolean; version: number; stepOrder: number }[]; pendingTasks: { id: UUID; instanceId: UUID; assigneeUserId: UUID; stepOrder: number }[]; impactToken: string };
export type PermissionDefinition = { code: string; module: string; description: string };
export type DirectRoleAssignment = { userId: UUID; version: number; roleIds: UUID[] };

export type OrganizationChart = components['schemas']['OrganizationChart'];
export type OrganizationChartPosition = components['schemas']['OrganizationChartPosition'];
export type OrganizationChartNode = components['schemas']['OrganizationChartNode'];
export type OrganizationChartCapacityMode = components['schemas']['OrganizationChartCapacityMode'];
export type OrganizationSnapshot = components['schemas']['OrganizationSnapshot'];
export type OrganizationCapacitySummary = components['schemas']['OrganizationCapacitySummary'];
export type OrganizationVersion = components['schemas']['OrganizationVersion'];
export type OrgVersion = components['schemas']['OrganizationVersion'];
export type OrganizationSnapshotUnit = components['schemas']['OrganizationSnapshotUnit'];
export type OrganizationSnapshotPosition = components['schemas']['OrganizationSnapshotPosition'];
export type OrganizationLeadershipBinding = components['schemas']['OrganizationLeadershipBinding'];
export type OrganizationMigrationIssue = components['schemas']['OrganizationMigrationIssue'];
export type OrganizationCatalog = components['schemas']['OrganizationCatalog'];
export type OrganizationCatalogItem = components['schemas']['OrganizationCatalogItem'];
export type OrganizationSalaryBand = components['schemas']['OrganizationSalaryBand'];
export type OrganizationChange = components['schemas']['OrganizationChange'];
export type OrganizationChangeInput = components['schemas']['OrganizationChangeInput'];
export type OrganizationDecisionInput = components['schemas']['OrganizationDecisionInput'];
export type OrganizationJDVersion = components['schemas']['OrganizationJDVersion'];
export type OrganizationPositionJD = components['schemas']['OrganizationPositionJD'];
export type OrganizationVirtualMembership = components['schemas']['OrganizationVirtualMembership'];

export type CapacitySummary = OrganizationCapacitySummary;
export type Catalog = OrganizationCatalog;
export type Change = OrganizationChange;
export type WorkflowTemplateStep = { name?: string; stepOrder: number; approverUserId?: UUID | null; approverRoleId?: UUID | null; approverOrgLeader?: boolean };

export type RoleFieldPolicy = components['schemas']['RoleFieldPolicy'];
export type EmployeeFieldAccess = components['schemas']['EmployeeFieldAccess'];
export type AuthorizationGrant = components['schemas']['AuthorizationGrant'];
export type CurrentAuthorizationView = components['schemas']['CurrentAuthorizationView'];
export type AuthorizationEvent = components['schemas']['AuthorizationEvent'];
export type AuthorizationEventPage = components['schemas']['AuthorizationEventPage'];

export type OrganizationTypeRulesView = components['schemas']['OrganizationTypeRulesView'];
export type OrganizationTypeAuditView = components['schemas']['OrganizationTypeAuditView'];

export type OrganizationIdentityBrief = components['schemas']['OrganizationIdentityBrief'];

export type OrganizationIdentityVersion = components['schemas']['OrganizationIdentityVersion'];

export type OrganizationIdentity = components['schemas']['OrganizationIdentity'];

export type OrganizationIdentityList = components['schemas']['OrganizationIdentityList'];

export type OrganizationIdentityHistory = components['schemas']['OrganizationIdentityHistory'];

export type OrganizationIdentityCreateInput = components['schemas']['OrganizationIdentityCreateInput'];

export type MyVirtualOrganizationsView = components['schemas']['MyVirtualOrganizationsView'];
export type MyVirtualOrganizationMembership = components['schemas']['MyVirtualOrganizationMembership'];

export type ProjectAllocationSummary = components['schemas']['ProjectAllocationSummary'];
export type ProjectAllocationInput = components['schemas']['ProjectAllocationInput'];

export type CostAllocationRecord = components['schemas']['CostAllocationRecord'];
export type EmployeeCostAllocationView = components['schemas']['EmployeeCostAllocationView'];
export type MyCostAllocationView = components['schemas']['MyCostAllocationView'];

export type Notification = components['schemas']['Notification'];
export type NotificationPage = components['schemas']['NotificationPage'];

export type AttendanceSettings = components['schemas']['AttendanceSettings'];

export type LeaveType = components['schemas']['LeaveType'];
export type WorkCalendar = components['schemas']['WorkCalendar'];
export type WorkCalendarInput = components['schemas']['WorkCalendarInput'];
export type LeavePolicyVersion = components['schemas']['LeavePolicyVersion'];
export type LeavePolicyInput = components['schemas']['LeavePolicyInput'];

export type AttendanceEmployee = components['schemas']['AttendanceEmployee'];



export type LeaveRequestInput = components['schemas']['LeaveRequestInput'];

export type LeaveRequest = components['schemas']['LeaveRequest'];

export type LeaveRequestPage = components['schemas']['LeaveRequestPage'];

export type AttendanceCorrectionInput = components['schemas']['AttendanceCorrectionInput'];

export type AttendanceCorrection = components['schemas']['AttendanceCorrection'];

export type AttendanceCorrectionPage = components['schemas']['AttendanceCorrectionPage'];

export type LearningEmployee = components['schemas']['LearningEmployee'];

export type LearningAssignmentInput = components['schemas']['LearningAssignmentInput'];

export type LearningAssignment = components['schemas']['LearningAssignment'];

export type LearningAssignmentPage = components['schemas']['LearningAssignmentPage'];

export type MyLearningAssignmentPage = components['schemas']['MyLearningAssignmentPage'];

export type BlacklistInput = components['schemas']['BlacklistInput'];

export type BlacklistEntry = components['schemas']['BlacklistEntry'];

export type BlacklistPage = components['schemas']['BlacklistPage'];

export type UserDisplay = components['schemas']['UserDisplay'];

export type ServiceRequestInput = components['schemas']['ServiceRequestInput'];

export type ServiceRequest = components['schemas']['ServiceRequest'];

export type ServiceRequestMessage = components['schemas']['ServiceRequestMessage'];

export type ServiceRequestPage = components['schemas']['ServiceRequestPage'];

export type ServiceMessagePage = components['schemas']['ServiceMessagePage'];

export type ServiceReplyResult = components['schemas']['ServiceReplyResult'];

export type AuditLogItem = components['schemas']['AuditLogItem'];

export type AuditLogPage = components['schemas']['AuditLogPage'];

export type LoginResult = components['schemas']['LoginResult'];
export type ChangePasswordInput = components['schemas']['ChangePasswordInput'];
export type ChangePasswordResult = components['schemas']['ChangePasswordResult'];
export type EmployeeAccount = components['schemas']['EmployeeAccount'];
export type EmployeeAccountView = components['schemas']['EmployeeAccountView'];
export type AccountCredentialResult = components['schemas']['AccountCredentialResult'];
export type AccountLinkResult = components['schemas']['AccountLinkResult'];
export type AccountProvisionInput = components['schemas']['AccountProvisionInput'];
export type AccountLinkInput = components['schemas']['AccountLinkInput'];
export type AccountResetPasswordInput = components['schemas']['AccountResetPasswordInput'];
export type EmployeeFormMetadata = components['schemas']['EmployeeFormMetadata'];
export type EmployeeFormOptions = components['schemas']['EmployeeFormOptions'];
export type EmployeeProfileUpdateInput = components['schemas']['EmployeeProfileUpdateInput'];
export type EmployeeProfileUpdateResult = components['schemas']['EmployeeProfileUpdateResult'];
export type MyEmployeeProfile = components['schemas']['MyEmployeeProfile'];
export type MyEmployeeProfileView = components['schemas']['MyEmployeeProfileView'];
export type RecruitingCandidate = components['schemas']['RecruitingCandidate'];
export type RecruitingCandidateInput = components['schemas']['RecruitingCandidateInput'];
export type RecruitingCandidateUpdate = components['schemas']['RecruitingCandidateUpdate'];
export type RecruitingOfferInput = components['schemas']['RecruitingOfferInput'];
export type RecruitingOffer = components['schemas']['RecruitingOffer'];
export type RecruitingOfferStatusInput = components['schemas']['RecruitingOfferStatusInput'];
export type RecruitingHCOption = components['schemas']['RecruitingHCOption'];
export type RecruitingCandidatePage = components['schemas']['RecruitingCandidatePage'];
export type RecruitingOfferPage = components['schemas']['RecruitingOfferPage'];
export type RecruitingHCOptionPage = components['schemas']['RecruitingHCOptionPage'];
export type LearningAudienceRule = components['schemas']['LearningAudienceRule'];
export type LearningAudienceSegment = components['schemas']['LearningAudienceSegment'];
export type LearningAudienceSegmentInput = components['schemas']['LearningAudienceSegmentInput'];

// ---- Time clock: REP-C devices and our REP-P (Portaria MTP 671/2021) ----
export type TimeMarkSource = 'MOBILE' | 'WEB' | 'DEVICE' | 'KIOSK' | 'IMPORT' | 'ADJUSTMENT';
export type TimeMarkWarning = 'OFFLINE' | 'NO_LOCATION' | 'OUTSIDE_FENCE' | 'LOW_GPS_ACCURACY' | 'UNKNOWN_EMPLOYEE';
export type TimeMark = { id: UUID; nsr: number | null; timeClockId: UUID; document: string | null; markedAt: string; recordedAt: string; timeZone: string; source: TimeMarkSource; online: boolean; latitude: number | null; longitude: number | null; accuracyMeters: number | null; siteId: UUID | null; distanceMeters: number | null; withinFence: boolean | null; warnings: TimeMarkWarning[]; hash: string; status: 'VALID' | 'DISREGARDED'; reason: string | null; disregardReason: string | null; disregardedAt: string | null; employee: { id: UUID; employeeNo: string; fullName: string } | null };
export type TimeMarkReceipt = TimeMark & { receipt: { employerName: string | null; employerDocument: string | null; inpiRegistration: string | null; clockCode: string | null; employeeName: string; employeeDocument: string | null; nsr: number | null; localTime: string; hash: string } };
export type TimeMarkInput = { idempotencyKey: UUID; markedAt?: string; offline?: boolean; latitude?: number; longitude?: number; accuracyMeters?: number; deviceId?: string; source?: 'MOBILE' | 'WEB' };
export type TimeMarkSyncResult = { results: { idempotencyKey: UUID; ok: boolean; mark?: TimeMarkReceipt; error?: string }[]; accepted: number; rejected: number };
export type AttendanceSite = { id: UUID; code: string; name: string; latitude: number; longitude: number; radiusMeters: number; timeZone: string; countryCode?: string; stateCode?: string; cityCode?: string; orgUnitId?: UUID | null; active?: boolean; version?: number };
export type ShiftDefinition = { id: UUID; code: string; name: string; startTime: string; endTime: string; breakMinutes: number; breakStartTime: string | null; active: boolean; version: number };
export type MyTimeProfile = { linked: boolean; timeZone: string; profile: { siteId: UUID | null; geofenceMode: string; fieldWork: boolean; allowOffline: boolean; workPattern: string; defaultShift: Pick<ShiftDefinition, 'code' | 'name' | 'startTime' | 'endTime' | 'breakMinutes'> | null } | null; sites: AttendanceSite[] };
export type AttendanceDayStatus = 'NORMAL' | 'IRREGULAR' | 'ABSENT' | 'MISSING_MARK' | 'REST' | 'HOLIDAY' | 'LEAVE' | 'UNSCHEDULED';
export type AttendanceViolation = { code: 'INTERJORNADA' | 'INTRAJORNADA' | 'EXCESS_OVERTIME' | 'ODD_MARKS' | 'WORK_ON_REST_DAY' | 'CONSECUTIVE_DAYS' | 'NO_SUNDAY_REST' | 'WEEKLY_OVER_CONTRACT'; minutes?: number };
export type AttendanceDayResult = { workDate: string; dayType: 'WORK' | 'REST' | 'DSR' | 'HOLIDAY' | 'COMPENSATION' | null; shiftId: UUID | null; status: AttendanceDayStatus; scheduledMinutes: number; workedMinutes: number; breakMinutes: number; nightMinutes: number; nightReducedMinutes: number; lateMinutes: number; earlyLeaveMinutes: number; overtimeMinutes: number; absenceMinutes: number; restDayWorkMinutes: number; interjornadaDeficitMinutes: number; suppressedBreakMinutes: number; markCount: number; firstMarkAt: string | null; lastMarkAt: string | null; violations: AttendanceViolation[]; locked: boolean; computedAt: string; employee?: { id: UUID; employeeNo: string; fullName: string } };
export type AttendancePeriodSummary = { workedMinutes: number; overtimeMinutes: number; nightMinutes: number; nightReducedMinutes: number; restDayWorkMinutes: number; absenceMinutes: number; lateMinutes: number; earlyLeaveMinutes: number; interjornadaDeficitMinutes: number; suppressedBreakMinutes: number; absentDays: number; missingMarkDays: number; dsrLossWeeks: number };
export type AttendanceDayPage = ApiPage<AttendanceDayResult> & { statusCounts: Partial<Record<AttendanceDayStatus, number>> };
export type MyAttendanceDays = { items: AttendanceDayResult[]; linked: boolean; summary: AttendancePeriodSummary | null };
export type AttendancePeriod = { id: UUID; code: string; startDate: string; endDate: string; status: 'OPEN' | 'REVIEW' | 'CLOSED' | 'EXPORTED'; version: number; closedAt: string | null };
export type AttendanceRuleSet = { id: UUID; code: string; effectiveFrom: string; params: Record<string, unknown>; legalReview: string; name: string | null; unionName: string | null; agreementRef: string | null; validUntil: string | null; current: boolean; expired: boolean; employees: number; version: number };
export type AttendanceRuleSetList = { defaults: Record<string, unknown>; items: AttendanceRuleSet[]; unconfigured: { code: string; employees: number }[] };
export type ClockKind = 'REP_P' | 'REP_C';
export type ClockImportRow = { code: string; name: string; kind?: ClockKind; serialNumber?: string; timeZone?: string; employerDocument?: string; employerName?: string; inpiRegistration?: string; orgUnitCode?: string; ruleSetCode?: string; active?: boolean };
export type ClockImportResult = { dryRun: boolean; valid: boolean; created: number; updated: number; assignedEmployees: number; errors: { row: number; code: string; error: string }[]; rows: { row: number; code: string; action: 'CREATE' | 'UPDATE' }[] };
export type TimeClock = { id: UUID; code: string; name: string; kind: ClockKind; serialNumber: string | null; employerDocument: string | null; employerName: string | null; inpiRegistration: string | null; timeZone: string; lastNsr: number; lastSeenAt: string | null; hasPushToken: boolean; orgUnitId: UUID | null; unmatchedMarks: number; active: boolean; version: number };
/** Result of a REP-C AFD import or push: idempotent per (device, NSR). */
export type DeviceIngestResult = { clockCode: string; format: '671' | '1510' | null; records: number; marks: number; inserted: number; duplicates: number; conflicts: number[]; unmatchedDocuments: number; rejected: { line: number; code: string }[]; warnings: { code: 'CRC_MISMATCH' | 'NSR_GAP' | 'NSR_SEQUENCE' | 'CLOSED_PERIOD'; count?: number; from?: number; to?: number }[]; recomputedDays: number };
export type DevicePushToken = { clockCode: string; token: string };
/** Espelho de ponto: a closed period's days and totals as the employee sees them, and their acknowledgement. */
export type TimesheetPeriod = { id: UUID; code: string; startDate: string; endDate: string; status: string };
export type MyTimesheet = { period: TimesheetPeriod; summary: AttendancePeriodSummary; days: AttendanceDayResult[]; contentHash: string; ack: { agreed: boolean; comment: string | null; ackedAt: string; stale: boolean } | null };
export type MyTimesheets = { linked: boolean; items: MyTimesheet[] };
export type TimesheetAckState = 'PENDING' | 'AGREED' | 'DISPUTED' | 'STALE';
export type TimesheetStatus = { period: TimesheetPeriod; counts: { employees: number; agreed: number; disputed: number; stale: number; pending: number }; items: { employee: { id: UUID; employeeNo: string; fullName: string }; state: TimesheetAckState; comment: string | null; ackedAt: string | null }[] };
export type PresenceState = 'PRESENT' | 'LEFT' | 'ON_LEAVE' | 'NOT_ARRIVED';
export type PresenceCounts = { headcount: number } & Record<PresenceState, number>;
/** Live presence per org unit from today's marks (in = odd count). */
export type AttendancePresence = { date: string; at: string; timeZone: string; totals: PresenceCounts; units: ({ orgUnit: { id: UUID; code: string; name: string } } & PresenceCounts)[]; people: { employee: { id: UUID; employeeNo: string; fullName: string }; state: PresenceState; lastMarkAt: string | null }[] };
export type AttendanceExceptionStatus = 'MISSING_MARK' | 'ABSENT' | 'IRREGULAR';
/** Manager inbox of "inconsistências": exception days with their marks and the likely missing mark. */
export type AttendanceExceptionInbox = { from: string; to: string; page: number; pageSize: number; total: number; counts: Record<AttendanceExceptionStatus, number>; items: (AttendanceDayResult & { employee: { id: UUID; employeeNo: string; fullName: string }; timeZone: string; shift: { startTime: string; endTime: string } | null; marks: { id: UUID; markedAt: string; source: string; nsr: number | null }[]; suggestedMarkAt: string | null })[] };
export type AttendanceExceptionResolveResult = { applied: number; failed: number; results: { employeeId: UUID; markedAt: string; ok: boolean; error?: string }[] };
/** How attendance totals go to an external TOTVS payroll: event code (verba) per total, branch (filial) per org unit. */
export type TimePayrollLayout = { system: 'PROTHEUS' | 'RM'; codes: Record<string, string>; branches: Record<string, string>; defaultBranch: string; hoursFormat: 'DECIMAL' | 'SEXAGESIMAL'; version: number; totals: Record<string, string> };
export type TimeBankMode = 'NONE' | 'MONTHLY' | 'INDIVIDUAL_6M' | 'COLLECTIVE_12M';
export type TimeBankLot = { earnedOn: string; expiresOn: string; remaining: number };
export type TimeBankEntry = { id: UUID; workDate: string; kind: 'CREDIT' | 'DEBIT' | 'PAYOUT' | 'ADJUST'; minutes: number; expiresOn: string | null; periodId: UUID | null; reason: string | null; createdAt: string };
export type TimeBankStatement = { timeBankMode: TimeBankMode; balanceMinutes: number; deficitMinutes: number; lots: TimeBankLot[]; expiringWithin30DaysMinutes: number; entries: TimeBankEntry[] };
export type EmployeeTimeBank = TimeBankStatement & { employee: { id: UUID; employeeNo: string; fullName: string }; agreementRef: string | null };
export type MyTimeBank = TimeBankStatement & { linked: boolean };
/** Pay vs bank split added to each employee's period summary for payroll. */
/** CCT pay premiums in percent, in force at the period end. */
export type PayPremiums = { overtime: number; overtimeTier2: number; overtimeTier2AfterMinutes: number; restDay: number; night: number };
export type PeriodPayableSplit = { ruleSetCode: string; premiums: PayPremiums; timeBankMode: TimeBankMode; payOvertimeMinutes: number; payOvertimeTier2Minutes: number; payRestDayMinutes: number; bankedMinutes: number; bankDebitedMinutes: number; bankPayoutMinutes: number; unpaidShortfallMinutes: number; bankBalanceMinutes: number; unauthorizedOvertimeDays: number };

// ---------- Brazil payroll (CLT) ----------
export type SalaryType = 'MONTHLY' | 'HOURLY';
export type EmployeeCompensation = { id: UUID; effectiveFrom: string; salaryType: SalaryType; amount: string; currency: string; monthlyHours: number; reason: string | null; salaryChangeId: UUID | null; createdAt: string };
export type EmployeePayrollProfile = { irrfDependents: number; salarioFamiliaChildren: number; transportVoucher: boolean; transportVoucherCost: string | null; alimonyPercent: number; version: number };
export type PayrollEmployeeRow = { id: UUID; employeeNo: string; fullName: string; hireDate: string | null; salary: EmployeeCompensation | null; profile: EmployeePayrollProfile | null };
export type PayrollRunStatus = 'DRAFT' | 'CALCULATED' | 'APPROVED' | 'CANCELLED';
export type PayrollRunTotals = { employees: number; withWarnings: number; gross: string; deductions: string; net: string; inss: string; irrf: string; fgts: string; missingSalary: number; missingSalarySample: string[]; attendanceStatus: string | null; calendar: { businessDays: number; restDays: number } | null; firstInstallmentRunId?: UUID | null; terminated?: number; durationMs: number };
export type PayrollRunKind = 'MONTHLY' | 'THIRTEENTH_FIRST' | 'THIRTEENTH_SECOND';
export type VacationPeriod = { start: string; end: string; concessionEnd: string; complete: boolean; entitled: number; used: number; balance: number; abonoUsed: number; fractions: number; longestFraction: number; absences: number | null; overdue: boolean; settled: boolean };
export type VacationGrant = { id: UUID; employeeId: UUID; employeeNo: string | null; fullName: string | null; acquisitionStart: string; acquisitionEnd: string; startDate: string; endDate: string; returnDate: string; days: number; abonoDays: number; unjustifiedAbsences: number; double: boolean; imported: boolean; paymentDate: string; status: 'CALCULATED' | 'APPROVED' | 'CANCELLED'; version: number; gross: string; deductions: string; net: string; inss: string; irrf: string; fgts: string; lines: PayrollLine[]; inputs: Record<string, unknown>; competences: { period: string; days: number; remuneration: string; inss: string }[]; warnings: string[]; batchId: UUID | null; approvedAt: string | null; createdAt: string };
export type EmployeeVacations = { employee: { id: UUID; employeeNo: string; fullName: string; hireDate: string | null }; settledBefore: string | null; periods: VacationPeriod[]; grants: VacationGrant[] };
export type PayrollRun = { id: UUID; period: string; kind: PayrollRunKind; attendancePeriodId: UUID | null; status: PayrollRunStatus; version: number; tablesEffectiveFrom: string | null; tablesSource: 'TENANT' | 'DEFAULT' | null; totals: PayrollRunTotals | null; batchId: UUID | null; calculatedAt: string | null; approvedAt: string | null; createdAt: string };
export type PayrollLine = { code: string; kind: 'EARNING' | 'DEDUCTION' | 'INFO'; reference: string | null; amount: string };
export type PayrollRunItem = { id: UUID; employeeId: UUID; employeeNo: string; fullName: string; gross: string; deductions: string; net: string; inss: string; irrf: string; fgts: string; lines: PayrollLine[]; inputs: Record<string, unknown>; warnings: string[] };
export type PayrollRunDetail = { run: PayrollRun; items: PayrollRunItem[]; page: number; pageSize: number; total: number };
export type PayrollTaxTables = { current: { effectiveFrom: string; source: 'TENANT' | 'DEFAULT' } | null; defaults: { effectiveFrom: string; source: string; tables: Record<string, unknown> }[]; overrides: { id: UUID; effectiveFrom: string; tables: Record<string, unknown>; legalReview: string; note: string | null; version: number }[] };
export type VacationHistoryImportResult = { valid: boolean; dryRun: boolean; rows: number; settlements: number; vacations: number; saved: number; errors: { row: number; employeeNo: string; error: string }[] };
export type BrTerminationType = 'SEM_JUSTA_CAUSA' | 'PEDIDO_DEMISSAO' | 'JUSTA_CAUSA' | 'ACORDO' | 'FIM_CONTRATO';
export type BrNoticeType = 'INDEMNIFIED' | 'WORKED' | 'WAIVED' | 'NOT_FULFILLED' | 'NONE';
export type PayrollTermination = { id: UUID; employeeId: UUID; employeeNo: string; fullName: string; hireDate: string | null; employeeStatus: string; type: BrTerminationType; notice: BrNoticeType; lastDay: string; noticeDays: number; indemnifiedDays: number; projectedEnd: string; paymentDeadline: string; unjustifiedAbsences: number; fgtsBalance: string; fgtsFine: string; reason: string | null; status: 'CALCULATED' | 'APPROVED' | 'CANCELLED'; version: number; gross: string; deductions: string; net: string; inss: string; irrf: string; fgts: string; lines: PayrollLine[]; inputs: Record<string, unknown>; warnings: string[]; batchId: UUID | null; approvedAt: string | null; createdAt: string };
export type CompensationImportResult = { valid: boolean; dryRun: boolean; rows: number; saved: number; errors: { row: number; employeeNo: string; error: string }[] };
export type PayeeMethod = 'ACCOUNT' | 'PIX';
export type PayeeAccountType = 'CHECKING' | 'SAVINGS' | 'PAYMENT';
export type PixKeyType = 'PHONE' | 'EMAIL' | 'CPF_CNPJ' | 'RANDOM';
export type EmployeeBankAccount = { method: PayeeMethod; bankCode: string | null; ispb: string | null; branch: string | null; account: string | null; accountDigit: string | null; accountType: PayeeAccountType | null; pixKeyType: PixKeyType | null; pixKey: string | null; version: number; changedAt: string };
export type EmployeeBankAccountView = { employeeId: UUID; cpf: string | null; account: EmployeeBankAccount | null; openPayments: number };
export type PayrollBankConfig = { bankCode: string; companyDocument: string; companyName: string; branch: string; account: string; accountDigit: string; street: string | null; addressNumber: string | null; complement: string | null; city: string | null; zip: string | null; state: string | null; itauPaymentType: string; tedPaymentType: string; pixPaymentType: string; otherBanksVia: 'TED' | 'PIX'; statementHistory: boolean; lastSequence: number; version: number };
export type PayableBatch = { id: UUID; period: string; status: string; createdAt: string; payslips: number; total: string; queued: number; paid: number; pending: number };
export type BankPaymentStatus = 'GENERATED' | 'SCHEDULED' | 'PAID' | 'REJECTED' | 'RETURNED' | 'CANCELLED';
export type BankFilePlan = {
  dryRun: boolean; paymentDate: string; warnings: string[]; recentBankChange: string[]; noAccount: { employeeNo: string; fullName: string; amount: string }[]; invalid: { employeeNo: string; error: string }[]; zeroNet: number; alreadyQueued: number;
  files: { channel: 'ACCOUNT' | 'PIX'; payments: number; total: string; lots: { form: string; paymentType: string; payments: number; total: string }[] }[];
  created: { id: UUID; sequence: number; fileName: string; channel: string; payments: number; total: string }[];
};
export type PayrollBankFile = { id: UUID; sequence: number; channel: 'ACCOUNT' | 'PIX'; paymentDate: string; status: 'GENERATED' | 'PROCESSED' | 'CANCELLED'; version: number; fileName: string; sha256: string; payments: number; total: string; warnings: string[]; returnImportedAt: string | null; createdAt: string; counts: Partial<Record<BankPaymentStatus, number>> };
export type BankOccurrence = { code: string; text: string | null };
export type PayrollBankPayment = { id: UUID; ref: string; form: string; amount: string; payee: Record<string, unknown>; status: BankPaymentStatus; occurrences: BankOccurrence[]; bankRef: string | null; effectiveDate: string | null; employeeNo: string; fullName: string };
export type EsocialRubricFields = { codRubr: string; dscRubr: string; natRubr: string; tpRubr: '1' | '2' | '3' | '4'; codIncCP: string; codIncIRRF: string; codIncFGTS: string };
export type EsocialConfig = { employerDocument: string; establishmentDocument: string; lotacaoCode: string; rubricTable: string; environment: 1 | 2; categoryCode: string; exposureGrade: number; rubricOverrides: Record<string, Partial<EsocialRubricFields>>; version: number };
export type EsocialRubric = EsocialRubricFields & { key: string; code: string; context: 'MONTHLY' | 'THIRTEENTH' | 'VACATION' | null; label: string; overridden: boolean };
export type EsocialExportKind = 'RUBRICS' | 'REMUNERATION' | 'PAYMENTS';
export type EsocialSkip = { employeeNo: string | null; reference: string; reason: string };
export type EsocialExportPlan = { kind: EsocialExportKind; perApur: string | null; environment: 1 | 2; events: number; byType: Record<string, number>; skippedCount: number; skipped: EsocialSkip[]; warnings: string[]; dryRun: boolean; id: UUID | null; sample: string | null };
export type EsocialExport = { id: UUID; kind: EsocialExportKind; perApur: string | null; environment: 1 | 2; events: number; skippedCount: number; warnings: string[]; createdAt: string };
export type BankReturnResult = { payments: number; matched: number; unchanged: number; PAID: number; SCHEDULED: number; REJECTED: number; RETURNED: number; CANCELLED: number; unknown: number; amountMismatch: number; problems: { ref: string; employeeNo: string | null; fullName: string | null; status: string; occurrences: BankOccurrence[]; note?: string }[]; unknownRefs: string[]; lotErrors: { lot: number; occurrences: BankOccurrence[] }[] };export type PayslipLineItem = { id: UUID; itemName: string; amount: string; sortOrder: number | null; createdAt: string | null };
export type MyPayslip = { id: UUID; employeeId: UUID; period: string; currency: string; netAmount: string; status: string; publishedAt: string | null; createdAt: string | null; snapshotTakenAt: string | null; employeeNoSnapshot: string; fullNameSnapshot: string; organizationNameSnapshot: string | null; positionTitleSnapshot: string | null; lines: PayslipLineItem[] };
export type MyPayslipPage = { linked: boolean; items: MyPayslip[]; page: number; pageSize: number; total: number };
export type HoleriteLine = { code: string; label: string; reference: string | null; amount: string };
/** Brazilian payslip behind a published slip of a payroll run; null for imported slips. */
export type PayslipHolerite = { kind: 'MONTHLY' | 'THIRTEENTH_FIRST' | 'THIRTEENTH_SECOND'; competence: string; earnings: HoleriteLine[]; deductions: HoleriteLine[]; info: HoleriteLine[]; gross: string; totalDeductions: string; net: string; inssBase: string; inss: string; irrfBase: string; irrf: string; fgtsBase: string; fgts: string };
export type MyPayslipDetail = MyPayslip & { br: PayslipHolerite | null };

export type EsocialCertificate = { configured: boolean; subject: string | null; cnpj: string | null; validTo: string | null; problem: string | null };
