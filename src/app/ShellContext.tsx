import { createContext, useContext } from 'react';
import type { DialogRequest } from '../components/SupportDialog';

export interface ShellApi {
  /** Opens the engineering-support dialog; false if it can't (then follow the link). */
  openSupport: () => boolean;
  openDialog: (req: DialogRequest) => boolean;
}

export const ShellCtx = createContext<ShellApi>({ openSupport: () => false, openDialog: () => false });

export function useShell(): ShellApi {
  return useContext(ShellCtx);
}
