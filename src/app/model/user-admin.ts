/** 0086-FEAT: one user as listUsers and updateUser show it to an ADMIN (never the password hash). */
export interface UserSummary {
  id: number;
  version: number;
  username: string;
  firstName: string;
  lastName: string;
  knownas: string;
  email: string;
  status: 'PENDING' | 'ACTIVE' | 'DISABLED' | string;
  role: 'READER' | 'EDITOR' | 'ADMIN' | string | null;
}

/** 0086-FEAT: the change an ADMIN asks for; at least one of status and role. */
export interface UpdateUserRequest {
  id: number;
  version: number;
  status?: 'ACTIVE' | 'DISABLED';
  role?: 'READER' | 'EDITOR';
}

/** 0086-FEAT: new tokens for the session that changed its password. */
export interface ChangePasswordReply {
  accessToken: string;
  refreshToken: string;
  refreshPeriod: number;
}
