import { contextBridge, ipcRenderer } from 'electron';

const api = {
  info: () => ipcRenderer.invoke('app:info'),
  status: () => ipcRenderer.invoke('vault:status'),
  create: (password: string) => ipcRenderer.invoke('vault:create', password),
  unlock: (password: string) => ipcRenderer.invoke('vault:unlock', password),
  lock: () => ipcRenderer.invoke('vault:lock'),
  listEntries: () => ipcRenderer.invoke('entries:list'),
  addEntry: (input: unknown) => ipcRenderer.invoke('entries:add', input),
  updateEntry: (id: string, input: unknown) => ipcRenderer.invoke('entries:update', id, input),
  deleteEntry: (id: string) => ipcRenderer.invoke('entries:delete', id),
  changeMasterPassword: (current: string, next: string) =>
    ipcRenderer.invoke('vault:changePassword', current, next),
  exportBackup: () => ipcRenderer.invoke('vault:export'),
  pickImportFile: () => ipcRenderer.invoke('vault:importPick'),
  // The source path is remembered in the main process from the native open dialog;
  // the renderer only supplies the backup password.
  importBackup: (password: string) => ipcRenderer.invoke('vault:importCommit', password),
  restoreBackup: () => ipcRenderer.invoke('vault:restoreBackup'),
  setSettings: (partial: unknown) => ipcRenderer.invoke('settings:set', partial),
  copy: (text: string, sensitive: boolean) => ipcRenderer.invoke('clipboard:copy', text, sensitive),
  revealVault: () => ipcRenderer.invoke('vault:reveal'),
  activity: () => ipcRenderer.send('session:activity'),
  onLocked: (callback: (reason: string) => void) => {
    const listener = (_event: unknown, reason: string) => callback(reason);
    ipcRenderer.on('vault:locked', listener);
    return () => ipcRenderer.removeListener('vault:locked', listener);
  },
};

contextBridge.exposeInMainWorld('vaultApi', api);
