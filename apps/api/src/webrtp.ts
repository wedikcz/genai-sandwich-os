import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import type {
  WebRtpAdaptiveState,
  WebRtpPeerRecord,
  WebRtpRoomSnapshot,
  WebRtpTelemetryReport
} from "@genai-sandwich/contracts";

export function computeAdaptiveTransport(metrics: {
  rttMs: number;
  packetLossPct: number;
  jitterMs: number;
  availableBandwidthKbps: number;
}): WebRtpAdaptiveState {
  const rtt = Math.max(0, Number.isFinite(metrics.rttMs) ? metrics.rttMs : 35);
  const loss = Math.max(0, Math.min(100, Number.isFinite(metrics.packetLossPct) ? metrics.packetLossPct : 0));
  const jitter = Math.max(0, Number.isFinite(metrics.jitterMs) ? metrics.jitterMs : 4);
  const bw = Math.max(64, Number.isFinite(metrics.availableBandwidthKbps) ? metrics.availableBandwidthKbps : 2000);

  if (loss >= 4 || rtt >= 250 || bw < 350) {
    const safeBitrate = Math.max(128, Math.min(320, Math.round(bw * 0.65)));
    return {
      profile: "congested-fallback",
      targetBitrateKbps: safeBitrate,
      codec: bw < 180 ? "datachannel-binary" : "opus+vp8",
      fecEnabled: true,
      packetPacingMs: 40,
      reason: `High congestion/loss (${loss.toFixed(1)}% loss, ${Math.round(rtt)}ms RTT) -> FEC enabled, bitrate throttled to ${safeBitrate} kbps`
    };
  }

  if (loss >= 1 || rtt >= 95 || jitter >= 28 || bw < 1200) {
    const balancedBitrate = Math.max(450, Math.min(1250, Math.round(bw * 0.75)));
    return {
      profile: "balanced",
      targetBitrateKbps: balancedBitrate,
      codec: "opus+vp8",
      fecEnabled: true,
      packetPacingMs: 20,
      reason: `Moderate link (${Math.round(rtt)}ms RTT, ${jitter.toFixed(1)}ms jitter) -> balanced VP8 + FEC at ${balancedBitrate} kbps`
    };
  }

  if (rtt <= 35 && jitter <= 10 && bw >= 1600 && loss < 0.4) {
    const targetBitrate = Math.min(2800, Math.round(bw * 0.8));
    return {
      profile: "ultra-low-latency",
      targetBitrateKbps: targetBitrate,
      codec: "opus+vp9",
      fecEnabled: false,
      packetPacingMs: 5,
      reason: `Sub-35ms low-jitter transport (${Math.round(rtt)}ms RTT, ${bw} kbps) -> ultra-low-latency pacing (5ms)`
    };
  }

  const hiBitrate = Math.min(3400, Math.round(bw * 0.82));
  return {
    profile: "high-fidelity",
    targetBitrateKbps: hiBitrate,
    codec: bw >= 2400 ? "opus+av1" : "opus+vp9",
    fecEnabled: false,
    packetPacingMs: 10,
    reason: `Clean broadband path (${Math.round(rtt)}ms RTT, ${loss.toFixed(1)}% loss) -> high-fidelity AV1/VP9 at ${hiBitrate} kbps`
  };
}

interface InternalPeer extends WebRtpPeerRecord {
  socket?: WebSocket;
}

interface InternalRoom {
  roomId: string;
  createdAt: string;
  peers: Map<string, InternalPeer>;
  signalCount: number;
}

type EventPublisher = (channel: string, eventType: string, payload: Record<string, unknown>) => Promise<number> | void;

export class WebRtpSignalingHub {
  private readonly wss: WebSocketServer;
  private readonly rooms = new Map<string, InternalRoom>();
  private totalSignals = 0;

  constructor(
    private readonly publishEvent: EventPublisher,
    private readonly isOriginAllowed: (origin: string | undefined, hostHeader: string | undefined) => boolean
  ) {
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
    this.wss.on("connection", (socket, request) => {
      this.handleConnection(socket, request);
    });
  }

  attachToServer(server: Server) {
    server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      const reqUrl = request.url ?? "/";
      if (!reqUrl.startsWith("/api/webrtp/ws")) {
        return;
      }

      const origin = typeof request.headers.origin === "string" ? request.headers.origin : undefined;
      const host = typeof request.headers.host === "string" ? request.headers.host : undefined;
      if (origin && !this.isOriginAllowed(origin, host)) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }

      this.wss.handleUpgrade(request, socket, head, (ws) => {
        this.wss.emit("connection", ws, request);
      });
    });
  }

  close() {
    this.wss.close();
  }

  private getOrCreateRoom(roomId: string): InternalRoom {
    const cleanRoom = roomId.trim().slice(0, 64) || "default-mesh";
    let room = this.rooms.get(cleanRoom);
    if (!room) {
      room = {
        roomId: cleanRoom,
        createdAt: new Date().toISOString(),
        peers: new Map(),
        signalCount: 0
      };
      this.rooms.set(cleanRoom, room);
    }
    return room;
  }

  private stripPeer(peer: InternalPeer): WebRtpPeerRecord {
    return {
      peerId: peer.peerId,
      roomId: peer.roomId,
      label: peer.label,
      role: peer.role,
      joinedAt: peer.joinedAt,
      lastSeenAt: peer.lastSeenAt,
      rttMs: peer.rttMs,
      packetLossPct: peer.packetLossPct,
      jitterMs: peer.jitterMs,
      availableBandwidthKbps: peer.availableBandwidthKbps,
      adaptive: peer.adaptive
    };
  }

  private toRoomSnapshot(room: InternalRoom): WebRtpRoomSnapshot {
    const peers = Array.from(room.peers.values()).map((p) => this.stripPeer(p));
    const avgRttMs = peers.length ? Math.round((peers.reduce((s, p) => s + p.rttMs, 0) / peers.length) * 10) / 10 : 0;
    const avgBitrateKbps = peers.length ? Math.round(peers.reduce((s, p) => s + p.adaptive.targetBitrateKbps, 0) / peers.length) : 0;
    return {
      roomId: room.roomId,
      createdAt: room.createdAt,
      peers,
      signalCount: room.signalCount,
      avgRttMs,
      avgBitrateKbps
    };
  }

  listRooms(): WebRtpRoomSnapshot[] {
    return Array.from(this.rooms.values()).map((r) => this.toRoomSnapshot(r));
  }

  getRoom(roomId: string): WebRtpRoomSnapshot | undefined {
    const room = this.rooms.get(roomId);
    return room ? this.toRoomSnapshot(room) : undefined;
  }

  getSummaryStats() {
    const rooms = this.listRooms();
    const allPeers = rooms.flatMap((r) => r.peers);
    const avgBitrateKbps = allPeers.length
      ? Math.round(allPeers.reduce((sum, p) => sum + p.adaptive.targetBitrateKbps, 0) / allPeers.length)
      : 0;
    return {
      activeRooms: rooms.length,
      activePeers: allPeers.length,
      totalSignals: this.totalSignals,
      avgBitrateKbps
    };
  }

  ingestTelemetry(report: WebRtpTelemetryReport, label?: string, role?: WebRtpPeerRecord["role"]): WebRtpPeerRecord {
    const room = this.getOrCreateRoom(report.roomId);
    const now = new Date().toISOString();
    const existing = room.peers.get(report.peerId);
    const adaptive = computeAdaptiveTransport(report);
    const prevProfile = existing?.adaptive.profile;

    const peer: InternalPeer = {
      peerId: report.peerId,
      roomId: room.roomId,
      label: label?.trim().slice(0, 64) || existing?.label || report.peerId,
      role: role ?? existing?.role ?? "browser-client",
      joinedAt: existing?.joinedAt ?? now,
      lastSeenAt: now,
      rttMs: Math.round(report.rttMs * 10) / 10,
      packetLossPct: Math.round(report.packetLossPct * 100) / 100,
      jitterMs: Math.round(report.jitterMs * 10) / 10,
      availableBandwidthKbps: Math.round(report.availableBandwidthKbps),
      adaptive,
      socket: existing?.socket
    };
    room.peers.set(report.peerId, peer);

    this.broadcastRoom(room, {
      type: "room:state",
      room: this.toRoomSnapshot(room)
    });

    if (prevProfile !== adaptive.profile) {
      void this.publishEvent("webrtp.mesh", "webrtp.adaptive.adjusted", {
        roomId: room.roomId,
        peerId: peer.peerId,
        profile: adaptive.profile,
        targetBitrateKbps: adaptive.targetBitrateKbps,
        codec: adaptive.codec,
        rttMs: peer.rttMs,
        packetLossPct: peer.packetLossPct
      });
    }

    return this.stripPeer(peer);
  }

  private broadcastRoom(room: InternalRoom, message: unknown, excludePeerId?: string) {
    const encoded = JSON.stringify(message);
    for (const [id, peer] of room.peers.entries()) {
      if (id === excludePeerId) continue;
      if (peer.socket && peer.socket.readyState === WebSocket.OPEN) {
        peer.socket.send(encoded);
      }
    }
  }

  private handleConnection(ws: WebSocket, request: IncomingMessage) {
    const url = new URL(request.url ?? "/api/webrtp/ws", "http://localhost");
    const roomId = (url.searchParams.get("roomId") ?? "sandwich-mesh").trim().slice(0, 64) || "sandwich-mesh";
    const initialPeerId = (url.searchParams.get("peerId") ?? "").trim().slice(0, 64);

    let boundPeerId: string | null = initialPeerId || null;
    let boundRoomId: string = roomId;

    const sendSafe = (payload: unknown) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    };

    ws.on("message", (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        sendSafe({ type: "error", message: "Invalid JSON signaling frame" });
        return;
      }

      const type = typeof msg.type === "string" ? msg.type : "";

      if (type === "join") {
        const requestedRoom = typeof msg.roomId === "string" && msg.roomId.trim() ? msg.roomId.trim().slice(0, 64) : boundRoomId;
        const peerId = typeof msg.peerId === "string" && msg.peerId.trim() ? msg.peerId.trim().slice(0, 64) : boundPeerId;
        if (!peerId) {
          sendSafe({ type: "error", message: "peerId is required to join" });
          return;
        }
        boundRoomId = requestedRoom;
        boundPeerId = peerId;
        const room = this.getOrCreateRoom(requestedRoom);
        const now = new Date().toISOString();
        const role: WebRtpPeerRecord["role"] =
          msg.role === "agent-node" || msg.role === "media-relay" ? msg.role : "browser-client";
        const label = typeof msg.label === "string" && msg.label.trim() ? msg.label.trim().slice(0, 64) : peerId;
        const initialAdaptive = computeAdaptiveTransport({
          rttMs: 24,
          packetLossPct: 0,
          jitterMs: 3,
          availableBandwidthKbps: 2400
        });

        room.peers.set(peerId, {
          peerId,
          roomId: room.roomId,
          label,
          role,
          joinedAt: now,
          lastSeenAt: now,
          rttMs: 24,
          packetLossPct: 0,
          jitterMs: 3,
          availableBandwidthKbps: 2400,
          adaptive: initialAdaptive,
          socket: ws
        });

        const snapshot = this.toRoomSnapshot(room);
        sendSafe({ type: "joined", room: snapshot, peerId });
        this.broadcastRoom(room, { type: "room:state", room: snapshot }, peerId);
        void this.publishEvent("webrtp.mesh", "webrtp.peer.joined", {
          roomId: room.roomId,
          peerId,
          label,
          role
        });
        return;
      }

      if (!boundPeerId) {
        sendSafe({ type: "error", message: "Send join frame before signaling" });
        return;
      }

      const room = this.getOrCreateRoom(boundRoomId);

      if (type === "telemetry") {
        const updated = this.ingestTelemetry({
          peerId: boundPeerId,
          roomId: room.roomId,
          rttMs: typeof msg.rttMs === "number" ? msg.rttMs : 25,
          packetLossPct: typeof msg.packetLossPct === "number" ? msg.packetLossPct : 0,
          jitterMs: typeof msg.jitterMs === "number" ? msg.jitterMs : 4,
          availableBandwidthKbps: typeof msg.availableBandwidthKbps === "number" ? msg.availableBandwidthKbps : 2000
        });
        sendSafe({ type: "adaptive:update", peer: updated });
        return;
      }

      if (type === "signal") {
        room.signalCount += 1;
        this.totalSignals += 1;
        const targetPeerId = typeof msg.targetPeerId === "string" ? msg.targetPeerId.trim() : "";
        const relayEnvelope = {
          type: "signal",
          fromPeerId: boundPeerId,
          signalType: typeof msg.signalType === "string" ? msg.signalType : "offer",
          data: msg.data ?? null,
          timestamp: new Date().toISOString()
        };
        if (targetPeerId) {
          const target = room.peers.get(targetPeerId);
          if (target?.socket && target.socket.readyState === WebSocket.OPEN) {
            target.socket.send(JSON.stringify(relayEnvelope));
          }
        } else {
          this.broadcastRoom(room, relayEnvelope, boundPeerId);
        }
        return;
      }

      if (type === "datachannel:relay") {
        room.signalCount += 1;
        this.totalSignals += 1;
        this.broadcastRoom(
          room,
          {
            type: "datachannel:relay",
            fromPeerId: boundPeerId,
            payload: typeof msg.payload === "string" ? msg.payload.slice(0, 8192) : msg.payload,
            timestamp: new Date().toISOString()
          },
          boundPeerId
        );
      }
    });

    ws.on("close", () => {
      if (!boundPeerId) return;
      const room = this.rooms.get(boundRoomId);
      if (!room) return;
      if (room.peers.delete(boundPeerId)) {
        const snapshot = this.toRoomSnapshot(room);
        this.broadcastRoom(room, { type: "room:state", room: snapshot });
        void this.publishEvent("webrtp.mesh", "webrtp.peer.left", {
          roomId: room.roomId,
          peerId: boundPeerId
        });
        if (room.peers.size === 0) {
          this.rooms.delete(boundRoomId);
        }
      }
    });
  }
}
