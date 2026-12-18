/// <reference types="vite/client" />

declare module 'virtual:x3d-zoo' {
  const zoo: { index: { entries: import('./components/Dialogs').ZooEntry[] }; files: Record<string, string> };
  export default zoo;
}

