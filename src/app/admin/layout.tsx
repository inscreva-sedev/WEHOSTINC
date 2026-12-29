'use client';

import React from 'react';
import { useAdminGuard } from '@/hooks/useAdminGuard';
import PageLoader from '@/components/PageLoader';
import { AdminNotificationsProvider } from '@/context/AdminNotificationsContext';
import ShopifySalesToast from '@/components/admin/ShopifySalesToast';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { authorized, loading } = useAdminGuard();

  if (loading || !authorized) {
    return <PageLoader message="A validar permissões de administrador..." />;
  }

  return (
    <AdminNotificationsProvider>
      {children}
      <ShopifySalesToast />
    </AdminNotificationsProvider>
  );
}
