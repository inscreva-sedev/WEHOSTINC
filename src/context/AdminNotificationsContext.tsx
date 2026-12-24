'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdminNotification,
  getAdminNotifications,
  markAdminNotificationRead,
  markAllAdminNotificationsRead,
  clearAdminNotifications,
} from '@/lib/notifications';

interface AdminNotificationsContextValue {
  notifications: AdminNotification[];
  unreadCount: number;
  loading: boolean;
  sseConnected: boolean;
  refresh: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  clearAll: () => Promise<void>;
}

const AdminNotificationsContext = createContext<AdminNotificationsContextValue | null>(null);

export function AdminNotificationsProvider({ children }: { children: React.ReactNode }) {
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [sseConnected, setSseConnected] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async () => {
    try {
      const data = await getAdminNotifications();
      setNotifications(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();

    let eventSource: EventSource | null = null;
    let unmounted = false;

    const startPolling = () => {
      if (pollRef.current || unmounted) return;
      pollRef.current = setInterval(() => {
        refresh();
      }, 15000);
    };

    try {
      eventSource = new EventSource('/api/admin/notifications/stream');

      eventSource.onopen = () => {
        if (unmounted) return;
        setSseConnected(true);
        if (pollRef.current) {
          clearInterval(pollRef.current);
          pollRef.current = null;
        }
      };

      eventSource.onmessage = (event) => {
        if (unmounted) return;
        try {
          const payload = JSON.parse(event.data);
          if (payload.type === 'notifications' && Array.isArray(payload.data)) {
            setNotifications(payload.data);
            setLoading(false);
          }
        } catch (err) {
          console.error('[AdminNotifications] Erro ao processar SSE:', err);
        }
      };

      eventSource.onerror = () => {
        if (unmounted) return;
        setSseConnected(false);
        eventSource?.close();
        eventSource = null;
        startPolling();
      };
    } catch {
      setSseConnected(false);
      startPolling();
    }

    return () => {
      unmounted = true;
      eventSource?.close();
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [refresh]);

  const markRead = useCallback(async (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    await markAdminNotificationRead(id);
    await refresh();
  }, [refresh]);

  const markAllRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    await markAllAdminNotificationsRead();
    await refresh();
  }, [refresh]);

  const clearAll = useCallback(async () => {
    setNotifications([]);
    await clearAdminNotifications();
    await refresh();
  }, [refresh]);

  const unreadCount = useMemo(
    () => notifications.reduce((acc, n) => acc + (n.read ? 0 : 1), 0),
    [notifications]
  );

  const value = useMemo<AdminNotificationsContextValue>(
    () => ({
      notifications,
      unreadCount,
      loading,
      sseConnected,
      refresh,
      markRead,
      markAllRead,
      clearAll,
    }),
    [notifications, unreadCount, loading, sseConnected, refresh, markRead, markAllRead, clearAll]
  );

  return (
    <AdminNotificationsContext.Provider value={value}>
      {children}
    </AdminNotificationsContext.Provider>
  );
}

/**
 * Hook partilhado entre AdminNotificationCenter e AdminPushBanner.
 * Mantém uma única ligação SSE no layout /admin.
 */
export function useAdminNotifications(): AdminNotificationsContextValue {
  const ctx = useContext(AdminNotificationsContext);
  if (!ctx) {
    throw new Error('useAdminNotifications deve ser usado dentro de AdminNotificationsProvider');
  }
  return ctx;
}
