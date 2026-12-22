export type AccountEventStatus = 'pending' | 'approved' | 'denied';

export interface AccountEvent {
  id: string;
  email: string;
  name: string;
  status: AccountEventStatus;
  createdAt: number;
  updatedAt: number;
  approvedAt?: number;
  approvedBy?: string | null;
  deniedAt?: number;
  deniedBy?: string | null;
  authDeleted?: boolean;
  dbDeleted?: boolean;
}
