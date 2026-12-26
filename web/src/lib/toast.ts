import { useSyncExternalStore } from 'react';

export type ToastKind = 'info' | 'success' | 'error';

export interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
}

let toasts: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function notify() {
  for (const l of listeners) l();
}

export function toast(message: string, kind: ToastKind = 'info'): void {
  const id = nextId++;
  toasts = [...toasts, { id, message, kind }];
  notify();
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id);
    notify();
  }, kind === 'error' ? 5000 : 3200);
}

export function subscribeToasts(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function useToasts(): ToastItem[] {
  return useSyncExternalStore(subscribeToasts, () => toasts);
}
