import type { Types } from 'mongoose';
import type { Role } from '@kotha/shared';

export interface AuthUser {
  _id: Types.ObjectId;
  name: string;
  email: string;
  role: Role;
  isVerified: boolean;
  isActive: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      id: string;
      user?: AuthUser;
      validated?: {
        body?: unknown;
        query?: unknown;
        params?: unknown;
      };
    }
  }
}

export {};
