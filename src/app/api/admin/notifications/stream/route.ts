import { NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/serverAuth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const adminAuth = await requireAdmin(req);
  if (adminAuth.error) return adminAuth.error;

  const headers = new Headers({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
  });

  const encoder = new TextEncoder();

  // Criar stream SSE
  const stream = new ReadableStream({
    async start(controller) {
      let lastSignature = '';
      let isClosed = false;
      
      const sendEvent = (data: any) => {
        if (isClosed) return;
        try {
          const message = `data: ${JSON.stringify(data)}\n\n`;
          controller.enqueue(encoder.encode(message));
        } catch {
          isClosed = true;
        }
      };

      // Função para verificar novas notificações sem depender apenas de length <= 200
      const checkNotifications = async () => {
        if (isClosed) return;
        try {
          const AdminNotification = (await import('@/lib/models/AdminNotification')).default;
          const { connectDB } = await import('@/lib/mongodb');
          await connectDB();

          const [totalCount, unreadCount, latestDoc] = await Promise.all([
            AdminNotification.countDocuments({}),
            AdminNotification.countDocuments({ read: false }),
            AdminNotification.findOne({}).sort({ updatedAt: -1, createdAt: -1 }).select('_id createdAt updatedAt').lean() as Promise<any>,
          ]);

          const latestKey = latestDoc
            ? `${latestDoc._id?.toString() || ''}:${latestDoc.updatedAt ? new Date(latestDoc.updatedAt).getTime() : ''}:${latestDoc.createdAt ? new Date(latestDoc.createdAt).getTime() : ''}`
            : 'empty';
          const currentSignature = `${totalCount}|${unreadCount}|${latestKey}`;

          if (currentSignature !== lastSignature) {
            const notifications = await AdminNotification.find({})
              .sort({ createdAt: -1 })
              .limit(200)
              .lean();

            const mappedNotifications = notifications.map((n: any) => ({
              id: n._id?.toString() || n.id,
              title: n.title,
              message: n.message,
              type: n.type,
              read: n.read,
              createdAt: n.createdAt,
              link: n.link,
              userEmail: n.userEmail,
              userName: n.userName,
              metadata: n.metadata
            }));
            
            sendEvent({
              type: 'notifications',
              data: mappedNotifications,
              count: totalCount,
              unreadCount
            });
            
            lastSignature = currentSignature;
          }
        } catch (error) {
          console.error('[SSE] Erro ao verificar notificações:', error);
        }
      };

      // Enviar heartbeat para manter conexão viva
      const sendHeartbeat = () => {
        sendEvent({ type: 'heartbeat', timestamp: Date.now() });
      };

      // Verificar notificações imediatamente
      await checkNotifications();
      sendHeartbeat();

      // Intervalo leve para verificar alterações (a cada 8 segundos)
      const notificationInterval = setInterval(checkNotifications, 8000);
      
      // Intervalo para heartbeat (a cada 30 segundos)
      const heartbeatInterval = setInterval(sendHeartbeat, 30000);

      // Limpar quando cliente desconectar
      req.signal.addEventListener('abort', () => {
        isClosed = true;
        clearInterval(notificationInterval);
        clearInterval(heartbeatInterval);
        try {
          controller.close();
        } catch {}
      });
    },
  });

  return new Response(stream, { headers });
}
