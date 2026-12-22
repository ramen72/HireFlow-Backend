export type Role =
  | "SUPER_ADMIN"
  | "ORGANIZATION_ADMIN"
  | "RECRUITER"
  | "HR"
  | "HIRING_MANAGER"
  | "INTERVIEWER"
  | "CANDIDATE";

export type AccountStatus = "ACTIVE" | "BLOCKED" | "DELETED";

export interface JwtPayload {
  sub: string;
  role: Role;
  sid?: string;
  type: "access" | "refresh";
  iat?: number;
  exp?: number;
}

export interface SafeUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: AccountStatus;
  emailVerifiedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
