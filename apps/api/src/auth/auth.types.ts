export type ActorRole = {
  code: string;
  dataScope: string;
  orgUnitIds: string[];
  permissionCodes: string[];
  source: 'DIRECT' | 'POSITION';
  sourceId: string;
  roleId?: string;
  roleName?: string;
  roleVersion?: number;
  mappingId?: string;
  positionId?: string;
  assignmentId?: string;
  validFrom?: string;
  validTo?: string | null;
  fieldPolicies?: { resource: string; field: string; readMode: string; editable: boolean }[];
};

export const PASSWORD_CHANGE_ALLOWED = 'northstar:password-change-allowed';

export type ActorContext = {
  sessionVersion?: number;
  userId: string;
  tenantId: string;
  displayName: string;
  employeeId: string | null;
  orgUnitId: string | null;
  permissionCodes: string[];
  roles: ActorRole[];
};

export type AccessTokenClaims = {
  sub: string;
  tenantId: string;
  ver?: number;
  purpose?: 'ACCESS' | 'PASSWORD_CHANGE';
};
