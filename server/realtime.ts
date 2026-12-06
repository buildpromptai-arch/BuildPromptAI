import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { db } from './db.ts';
import { resolveAuthenticatedUser } from './security.ts';

interface ConnectedClient {
  ws: WebSocket;
  userId: string;
  role: 'customer' | 'staff' | 'owner';
  subscribedProjects: Set<string>;
}

const clients = new Set<ConnectedClient>();

export function setupWebSocketServer(httpServer: HttpServer): void {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (ws, req) => {
    let token: string | null = null;
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      token = url.searchParams.get('token');
    } catch {
      token = null;
    }

    if (!token && req.headers.cookie) {
      const cookies = req.headers.cookie.split(';');
      for (const c of cookies) {
        const [k, ...rest] = c.trim().split('=');
        if (k === 'bp_session') {
          token = decodeURIComponent(rest.join('=').trim());
          break;
        }
      }
    }

    const user = resolveAuthenticatedUser(token);
    if (!user) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    const client: ConnectedClient = {
      ws,
      userId: user.id,
      role: user.role,
      subscribedProjects: new Set(),
    };
    clients.add(client);

    ws.send(JSON.stringify({ type: 'connected', userId: user.id, role: user.role }));

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'subscribe_project' && typeof msg.projectId === 'string') {
          const project = db
            .prepare('SELECT customer_id FROM projects WHERE id = ?')
            .get(msg.projectId) as { customer_id: string } | undefined;
          if (!project) return;
          if (client.role === 'owner' || client.role === 'staff' || project.customer_id === client.userId) {
            client.subscribedProjects.add(msg.projectId);
          }
        } else if (msg.type === 'unsubscribe_project' && typeof msg.projectId === 'string') {
          client.subscribedProjects.delete(msg.projectId);
        } else if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong' }));
        }
      } catch {
        // Ignore malformed packets
      }
    });

    ws.on('close', () => {
      clients.delete(client);
    });
  });
}

export function broadcastToUser(userId: string, event: Record<string, unknown>): void {
  const payload = JSON.stringify(event);
  for (const client of clients) {
    if (client.userId === userId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

export function broadcastToOwners(event: Record<string, unknown>): void {
  const payload = JSON.stringify(event);
  for (const client of clients) {
    if ((client.role === 'owner' || client.role === 'staff') && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

export function broadcastToProject(projectId: string, customerId: string, event: Record<string, unknown>): void {
  const payload = JSON.stringify(event);
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    const isOwner = client.role === 'owner' || client.role === 'staff';
    const isProjectOwner = client.userId === customerId;
    if (isOwner || isProjectOwner) {
      client.ws.send(payload);
    }
  }
}
