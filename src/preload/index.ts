import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

// One small, generic bridge. Channel names and payloads are typed in src/shared/ipc.ts.
const api = {
  send: (channel: string, ...args: unknown[]) => ipcRenderer.send(channel, ...args),
  invoke: (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args),
  on: (channel: string, listener: (...args: unknown[]) => void) => {
    const wrapped = (_event: IpcRendererEvent, ...args: unknown[]) => listener(...args);
    ipcRenderer.on(channel, wrapped);
    return () => {
      ipcRenderer.removeListener(channel, wrapped);
    };
  },
};

contextBridge.exposeInMainWorld("t3annotate", api);

export type T3AnnotateBridge = typeof api;
