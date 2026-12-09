// Who is signed in, shared with every screen.
import { createContext, useContext } from 'react';

export interface AdminUser {
  id: number;
  name: string;
  email: string;
  role: 'owner' | 'editor';
  mustChangePassword: boolean;
}

export interface SessionValue {
  user: AdminUser;
  isOwner: boolean;
  signOut: () => void;
  refreshCounts: () => void;
  newEnquiries: number;
}

export const SessionContext = createContext<SessionValue | null>(null);

export function useSession(): SessionValue {
  const v = useContext(SessionContext);
  if (!v) throw new Error('no session');
  return v;
}
