import type { Response } from "express";

export type RealtimeEventType =
  | "message.created"
  | "message.updated"
  | "conversation.updated"
  | "customer.updated"
  | "campaign.updated"
  | "notification.alert"
  | "backup.completed"
  | "import.completed";

export interface RealtimeEvent {
  type: RealtimeEventType;
  payload: Record<string, unknown>;
  timestamp: string;
}

export class RealtimeBus {
  private clients = new Set<Response>();

  addClient(res: Response): () => void {
    this.clients.add(res);
    return () => {
      this.clients.delete(res);
    };
  }

  emit(type: RealtimeEventType, payload: Record<string, unknown>): void {
    const event: RealtimeEvent = {
      type,
      payload,
      timestamp: new Date().toISOString()
    };
    const serialized = `event: ${type}\ndata: ${JSON.stringify(event)}\n\n`;
    for (const res of this.clients) {
      try {
        res.write(serialized);
      } catch {
        this.clients.delete(res);
      }
    }
  }

  get clientCount(): number {
    return this.clients.size;
  }
}
