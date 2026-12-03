import { getWebSocketUrl } from '../config/apiConfig';

export interface WsMessage {
  type: string;
  data: unknown;
}

type Listener = (msg: WsMessage) => void;

class MonitoringWebSocket {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private connectTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private shouldReconnect = true;

  connect(): void {
    this.shouldReconnect = true;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    if (this.connectTimer) window.clearTimeout(this.connectTimer);

    // Brief defer avoids StrictMode mount/unmount aborting an in-flight WS handshake
    this.connectTimer = window.setTimeout(() => {
      this.connectTimer = null;
      if (!this.shouldReconnect) return;

      const url = getWebSocketUrl();
      try {
        this.ws = new WebSocket(url);
      } catch {
        this.scheduleReconnect();
        return;
      }

      this.ws.onopen = () => {
        this.notify({ type: 'ws_state', data: { connected: true } });
        if (this.heartbeatTimer) window.clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = window.setInterval(() => {
          if (this.ws?.readyState === WebSocket.OPEN) {
            this.ws.send('ping');
          }
        }, 20000);
      };

      this.ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as WsMessage;
          this.notify(parsed);
        } catch {
          // ignore malformed frames
        }
      };

      this.ws.onclose = () => {
        this.notify({ type: 'ws_state', data: { connected: false } });
        if (this.heartbeatTimer) window.clearInterval(this.heartbeatTimer);
        if (this.shouldReconnect) {
          this.scheduleReconnect();
        }
      };

      this.ws.onerror = () => {
        this.ws?.close();
      };
    }, 60);
  }

  disconnect(): void {
    this.shouldReconnect = false;
    if (this.connectTimer) {
      window.clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
    if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
    if (this.heartbeatTimer) window.clearInterval(this.heartbeatTimer);
    this.ws?.close();
    this.ws = null;
  }

  reconnect(): void {
    this.disconnect();
    this.connect();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(msg: WsMessage): void {
    this.listeners.forEach((fn) => fn(msg));
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = window.setTimeout(() => {
      this.connect();
    }, 3000);
  }
}

export const monitoringWs = new MonitoringWebSocket();
