import { Role, UserStatus } from '@prisma/client';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  status: UserStatus;
  branch_id: string | null;
  managerial_access: boolean;
  photo_url?: string | null;
  id_number?: string | null;
  position?: string | null;
  phone?: string | null;
  address?: string | null;
  licence_number?: string | null;
  licence_expiry_date?: string | null;
  brp_expiry_date?: string | null;
  branch?: any;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      branchId?: string | null;
    }
  }
}
