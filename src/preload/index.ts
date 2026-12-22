/**
 * Preload script — the one bridge between renderer (Vue) and main process (Node).
 * Owns: the contextBridge API surface exposed to the renderer.
 * Does NOT own: the contract it is typed against (@/schemas/electron), the
 * handlers behind the channels (src/main/services), UI (src/renderer).
 * Every channel is a string literal on purpose. Taking a channel name as an
 * argument would turn this allowlist into "the renderer may call anything",
 * which is the boundary contextIsolation exists to create.
 */

import { contextBridge, ipcRenderer, webUtils } from 'electron';

import type { ElectronAPI } from '@/schemas/electron';
import type { ConfirmDialogOptions } from '@/schemas/file';
import type { LogEntry } from '@/schemas/log';

const LOCALE_ARG = '--locale=';

const api: ElectronAPI = {
    // ── Logging ──────────────────────────────────────────────────────────────
    log: {
        error: (message: string, details?: LogEntry['details']) => ipcRenderer.send('log:error', { message, details }),
    },

    // ── File operations ──────────────────────────────────────────────────────
    showSaveDialog: (defaultPath?: string) => ipcRenderer.invoke('dialog:save', defaultPath),
    showOpenDialog: () => ipcRenderer.invoke('dialog:open'),
    showConfirmDialog: (options: ConfirmDialogOptions) => ipcRenderer.invoke('dialog:confirm', options),
    writeFile: (filePath: string, content: string) => ipcRenderer.invoke('file:write', filePath, content),
    readFile: (filePath: string) => ipcRenderer.invoke('file:read', filePath),
    importCsv: () => ipcRenderer.invoke('file:importCsv'),
    readCsv: (filePath: string) => ipcRenderer.invoke('file:readCsv', filePath),
    // Electron 32 removed File.path; this is its replacement, and only the preload can call it
    pathForFile: (file: File) => webUtils.getPathForFile(file),

    // ── Files opened via OS file association ─────────────────────────────────
    onOpenFile: (callback: (filePath: string) => void) => {
        const handler = (_event: Electron.IpcRendererEvent, filePath: string): void => callback(filePath);
        ipcRenderer.on('file:opened', handler);
        return () => ipcRenderer.removeListener('file:opened', handler);
    },

    // ── External URLs ────────────────────────────────────────────────────────
    openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),

    // ── System locale ────────────────────────────────────────────────────────
    // Handed over by main as a launch argument, so it is there before any cell is read.
    locale: process.argv.find((arg) => arg.startsWith(LOCALE_ARG))?.slice(LOCALE_ARG.length) ?? '',
};

contextBridge.exposeInMainWorld('electronAPI', api);
