import { create } from 'zustand';
import type { ReactNode } from 'react';
import type { Notification, NotificationType } from '@/types';
import { generateId } from '@/utils/helpers';
import { NOTIFICATION_DURATION_MS } from '@/utils/constants';

interface ConfirmationOptions {
  title?: string;
  message: ReactNode;
  confirmText?: string;
  cancelText?: string;
  variant?: 'danger' | 'primary' | 'secondary';
  onConfirm: () => void | Promise<void>;
  onCancel?: () => void;
}

type Confirmation = Readonly<{
  isOpen: boolean;
  isLoading: boolean;
  options: ConfirmationOptions | null;
}>;

interface NotificationState {
  notifications: Notification[];
  confirmation: Confirmation;
  showNotification: (message: string, type?: NotificationType, duration?: number) => void;
  removeNotification: (id: string) => void;
  clearAll: () => void;
  showConfirmation: (options: ConfirmationOptions) => void;
  hideConfirmation: () => void;
  confirm: (prompt: Confirmation) => Promise<void>;
  cancel: (prompt: Confirmation) => void;
  retireSession: () => void;
}

const closed: Confirmation = { isOpen: false, isLoading: false, options: null };

export const useNotificationStore = create<NotificationState>((set, get) => {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  function cancelTimers() {
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  }
  if (import.meta.hot) import.meta.hot.dispose(cancelTimers);
  return {
    notifications: [],
    confirmation: closed,
    showNotification(message, type = 'info', duration = NOTIFICATION_DURATION_MS) {
      const id = generateId();
      const notification = { id, message, type, duration };
      if (duration > 0)
        timers.set(
          id,
          setTimeout(() => get().removeNotification(id), duration)
        );
      set((state) => ({ notifications: [...state.notifications, notification] }));
    },
    removeNotification(id) {
      clearTimeout(timers.get(id));
      timers.delete(id);
      set((state) => ({ notifications: state.notifications.filter((item) => item.id !== id) }));
    },
    clearAll() {
      cancelTimers();
      set({ notifications: [] });
    },
    showConfirmation(options) {
      set({ confirmation: { isOpen: true, isLoading: false, options } });
    },
    hideConfirmation() {
      set({ confirmation: closed });
    },
    async confirm(prompt) {
      if (get().confirmation !== prompt || prompt.isLoading || !prompt.options) return;
      // Claim synchronously. A replacement or a connection change retires
      // the old completion, including failure and loading state.
      const running = { ...prompt, isLoading: true };
      set({ confirmation: running });
      if (get().confirmation !== running) return;
      try {
        await prompt.options.onConfirm();
        if (get().confirmation === running) set({ confirmation: closed });
      } catch {
        // The feature owns its error message and may offer a retry.
        if (get().confirmation === running) set({ confirmation: { ...prompt, isLoading: false } });
      }
    },
    cancel(prompt) {
      if (get().confirmation !== prompt || prompt.isLoading || !prompt.options) return;
      set({ confirmation: closed });
      prompt.options.onCancel?.();
    },
    retireSession() {
      cancelTimers();
      set({ notifications: [], confirmation: closed });
    },
  };
});
