import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { WebRtpPeerRecord, WebRtpRoomSnapshot } from "@genai-sandwich/contracts";
import { Activity, Mic, MicOff, Radio, Send, Shield, Wifi, WifiOff } from "lucide-react";
import { api } from "../lib/api";
import { StatusTag } from "../components/StatusTag";
import { ThemeSwitcher } from "../components/ThemeSwitcher";

interface LogEntry {
  id: string;
  time: string;
  kind: "ws" | "rtc" | "adaptive" | "data" | "error";
  text: string;
}

export function WebRtpPage() {
  const queryClient = useQueryClient();
  const [roomId, setRoomId] = useState("sandwich-mesh");
  const [peerLabel, setPeerLabel] = useState("Operator-Node");
  const [loopbackTwin, setLoopbackTwin] = useState(true);
  const [wsState, setWsState] = useState<"DISCONNECTED" | "CONNECTING" | "CONNECTED">("DISCONNECTED");
  const [rtcState, setRtcState] = useState<string>("new");
  const [dcState, setDcState] = useState<string>("closed");
  const [micActive, setMicActive] = useState(false);
  const [micNote, setMicNote] = useState<string | null>(null);

  // Telemetry & network condition controls (real stats + condition presets)
  const [rttMs, setRttMs] = useState(22);
  const [packetLossPct, setPacketLossPct] = useState(0);
  const [jitterMs, setJitterMs] = useState(3);
  const [bandwidthKbps, setBandwidthKbps] = useState(2400);

  const [dataMessage, setDataMessage] = useState("agent.telemetry.sync: ping");
  const [roomSnapshot, setRoomSnapshot] = useState<WebRtpRoomSnapshot | null>(null);
  const [localPeer, setLocalPeer] = useState<WebRtpPeerRecord | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  const wsPrimaryRef = useRef<WebSocket | null>(null);
  const wsTwinRef = useRef<WebSocket | null>(null);
  const pcPrimaryRef = useRef<RTCPeerConnection | null>(null);
  const pcTwinRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const statsIntervalRef = useRef<number | null>(null);
  const primaryPeerIdRef = useRef<string>("");
  const twinPeerIdRef = useRef<string>("");
  const overrideMetricsRef = useRef<{ active: boolean; rttMs: number; packetLossPct: number; jitterMs: number; bwKbps: number }>({
    active: false,
    rttMs: 22,
    packetLossPct: 0,
    jitterMs: 3,
    bwKbps: 2400
  });

  const roomsQuery = useQuery({
    queryKey: ["webrtp-rooms"],
    queryFn: () =>
      api<{ summary: { activeRooms: number; activePeers: number; totalSignals: number; avgBitrateKbps: number }; rooms: WebRtpRoomSnapshot[] }>(
        "/api/webrtp/rooms"
      ),
    refetchInterval: 4000
  });

  const pushLog = (kind: LogEntry["kind"], text: string) => {
    setLogs((prev) =>
      [{ id: crypto.randomUUID(), time: new Date().toLocaleTimeString(), kind, text }, ...prev].slice(0, 45)
    );
  };

  const cleanupMesh = () => {
    if (statsIntervalRef.current !== null) {
      window.clearInterval(statsIntervalRef.current);
      statsIntervalRef.current = null;
    }
    if (dcRef.current) {
      try {
        dcRef.current.close();
      } catch {
        // ignore
      }
      dcRef.current = null;
    }
    if (pcPrimaryRef.current) {
      pcPrimaryRef.current.close();
      pcPrimaryRef.current = null;
    }
    if (pcTwinRef.current) {
      pcTwinRef.current.close();
      pcTwinRef.current = null;
    }
    if (wsPrimaryRef.current) {
      wsPrimaryRef.current.close();
      wsPrimaryRef.current = null;
    }
    if (wsTwinRef.current) {
      wsTwinRef.current.close();
      wsTwinRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    setMicActive(false);
    setWsState("DISCONNECTED");
    setRtcState("closed");
    setDcState("closed");
    void queryClient.invalidateQueries({ queryKey: ["webrtp-rooms"] });
  };

  useEffect(() => {
    return () => {
      cleanupMesh();
    };
  }, []);

  const connectMesh = async () => {
    cleanupMesh();
    overrideMetricsRef.current.active = false;
    setWsState("CONNECTING");
    setMicNote(null);

    const cleanRoom = roomId.trim() || "sandwich-mesh";
    const peerId = `peer-${crypto.randomUUID().slice(0, 8)}`;
    const twinId = `${peerId}-twin`;
    primaryPeerIdRef.current = peerId;
    twinPeerIdRef.current = twinId;

    const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${wsProto}//${window.location.host}/api/webrtp/ws?roomId=${encodeURIComponent(cleanRoom)}&peerId=${encodeURIComponent(peerId)}`;

    const pcPrimary = new RTCPeerConnection({ iceServers: [] });
    pcPrimaryRef.current = pcPrimary;

    const dc = pcPrimary.createDataChannel("webrtp-adaptive", { ordered: true });
    dcRef.current = dc;
    dc.onopen = () => {
      setDcState("open");
      pushLog("data", "RTCDataChannel 'webrtp-adaptive' opened cleanly");
    };
    dc.onclose = () => {
      setDcState("closed");
    };
    dc.onmessage = (evt) => {
      pushLog("data", `Primary received DataChannel frame: ${String(evt.data)}`);
    };

    pcPrimary.onconnectionstatechange = () => {
      setRtcState(pcPrimary.connectionState);
      pushLog("rtc", `Primary RTCPeerConnection -> ${pcPrimary.connectionState}`);
    };

    const wsPrimary = new WebSocket(wsUrl);
    wsPrimaryRef.current = wsPrimary;

    pcPrimary.onicecandidate = (evt) => {
      if (evt.candidate && wsPrimary.readyState === WebSocket.OPEN) {
        wsPrimary.send(
          JSON.stringify({
            type: "signal",
            targetPeerId: loopbackTwin ? twinId : undefined,
            signalType: "candidate",
            data: evt.candidate.toJSON()
          })
        );
      }
    };

    const pendingPrimaryCandidates: RTCIceCandidateInit[] = [];
    const pendingTwinCandidates: RTCIceCandidateInit[] = [];

    wsPrimary.onopen = async () => {
      setWsState("CONNECTED");
      pushLog("ws", `WebSocket signaling joined room '${cleanRoom}' as ${peerId}`);
      wsPrimary.send(
        JSON.stringify({
          type: "join",
          roomId: cleanRoom,
          peerId,
          label: peerLabel.trim() || "Operator-Node",
          role: "browser-client"
        })
      );

      if (loopbackTwin) {
        setupTwinAndHandshake(cleanRoom, peerId, twinId, wsProto, pcPrimary, wsPrimary, pendingTwinCandidates);
      } else {
        const offer = await pcPrimary.createOffer();
        await pcPrimary.setLocalDescription(offer);
        wsPrimary.send(JSON.stringify({ type: "signal", signalType: "offer", data: offer }));
      }

      statsIntervalRef.current = window.setInterval(() => {
        void harvestAndPushTelemetry();
      }, 2500);
    };

    wsPrimary.onmessage = async (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        if (msg.type === "joined" || msg.type === "room:state") {
          const rm = msg.room as WebRtpRoomSnapshot;
          setRoomSnapshot(rm);
          const mine = rm.peers.find((p) => p.peerId === peerId);
          if (mine) setLocalPeer(mine);
          void queryClient.invalidateQueries({ queryKey: ["webrtp-rooms"] });
        } else if (msg.type === "adaptive:update") {
          const peer = msg.peer as WebRtpPeerRecord;
          setLocalPeer(peer);
          pushLog(
            "adaptive",
            `Adaptive policy -> ${peer.adaptive.profile} (${peer.adaptive.codec}, ${peer.adaptive.targetBitrateKbps} kbps)`
          );
        } else if (msg.type === "signal") {
          const sigType = String(msg.signalType ?? "");
          if (sigType === "answer" && msg.data && pcPrimary.signalingState !== "stable") {
            await pcPrimary.setRemoteDescription(new RTCSessionDescription(msg.data as RTCSessionDescriptionInit));
            while (pendingPrimaryCandidates.length > 0) {
              const cand = pendingPrimaryCandidates.shift()!;
              await pcPrimary.addIceCandidate(new RTCIceCandidate(cand));
            }
            pushLog("rtc", "Primary applied SDP answer via WebSocket signaling");
          } else if (sigType === "candidate" && msg.data) {
            const cand = msg.data as RTCIceCandidateInit;
            if (pcPrimary.remoteDescription) {
              await pcPrimary.addIceCandidate(new RTCIceCandidate(cand));
            } else {
              pendingPrimaryCandidates.push(cand);
            }
          } else if (sigType === "offer" && msg.data) {
            await pcPrimary.setRemoteDescription(new RTCSessionDescription(msg.data as RTCSessionDescriptionInit));
            while (pendingPrimaryCandidates.length > 0) {
              const cand = pendingPrimaryCandidates.shift()!;
              await pcPrimary.addIceCandidate(new RTCIceCandidate(cand));
            }
            const answer = await pcPrimary.createAnswer();
            await pcPrimary.setLocalDescription(answer);
            wsPrimary.send(
              JSON.stringify({
                type: "signal",
                targetPeerId: msg.fromPeerId,
                signalType: "answer",
                data: answer
              })
            );
          }
        }
      } catch (err) {
        pushLog("error", err instanceof Error ? err.message : "Failed to handle signaling message");
      }
    };

    wsPrimary.onerror = () => {
      pushLog("error", "WebSocket signaling connection error");
      setWsState("DISCONNECTED");
    };

    wsPrimary.onclose = () => {
      setWsState("DISCONNECTED");
    };
  };

  const setupTwinAndHandshake = (
    cleanRoom: string,
    peerId: string,
    twinId: string,
    wsProto: string,
    pcPrimary: RTCPeerConnection,
    wsPrimary: WebSocket,
    pendingTwinCandidates: RTCIceCandidateInit[]
  ) => {
    const twinUrl = `${wsProto}//${window.location.host}/api/webrtp/ws?roomId=${encodeURIComponent(cleanRoom)}&peerId=${encodeURIComponent(twinId)}`;
    const wsTwin = new WebSocket(twinUrl);
    wsTwinRef.current = wsTwin;

    const pcTwin = new RTCPeerConnection({ iceServers: [] });
    pcTwinRef.current = pcTwin;

    pcTwin.ondatachannel = (evt) => {
      const twinChannel = evt.channel;
      twinChannel.onmessage = (msgEvt) => {
        pushLog("data", `Agent Relay Twin received DataChannel frame: ${String(msgEvt.data)}`);
        twinChannel.send(`ack:${String(msgEvt.data)}`);
      };
    };

    pcTwin.onicecandidate = (evt) => {
      if (evt.candidate && wsTwin.readyState === WebSocket.OPEN) {
        wsTwin.send(
          JSON.stringify({
            type: "signal",
            targetPeerId: peerId,
            signalType: "candidate",
            data: evt.candidate.toJSON()
          })
        );
      }
    };

    wsTwin.onopen = async () => {
      wsTwin.send(
        JSON.stringify({
          type: "join",
          roomId: cleanRoom,
          peerId: twinId,
          label: "Agent-Relay-Twin",
          role: "agent-node"
        })
      );
      const offer = await pcPrimary.createOffer();
      await pcPrimary.setLocalDescription(offer);
      wsPrimary.send(
        JSON.stringify({
          type: "signal",
          targetPeerId: twinId,
          signalType: "offer",
          data: offer
        })
      );
      pushLog("rtc", "Primary sent SDP offer -> Agent-Relay-Twin via WS");
    };

    wsTwin.onmessage = async (event) => {
      const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
      if (msg.type === "signal") {
        const sigType = String(msg.signalType ?? "");
        if (sigType === "offer" && msg.data) {
          await pcTwin.setRemoteDescription(new RTCSessionDescription(msg.data as RTCSessionDescriptionInit));
          while (pendingTwinCandidates.length > 0) {
            const cand = pendingTwinCandidates.shift()!;
            await pcTwin.addIceCandidate(new RTCIceCandidate(cand));
          }
          const answer = await pcTwin.createAnswer();
          await pcTwin.setLocalDescription(answer);
          wsTwin.send(
            JSON.stringify({
              type: "signal",
              targetPeerId: peerId,
              signalType: "answer",
              data: answer
            })
          );
          pushLog("rtc", "Agent-Relay-Twin replied with SDP answer");
        } else if (sigType === "candidate" && msg.data) {
          const cand = msg.data as RTCIceCandidateInit;
          if (pcTwin.remoteDescription) {
            await pcTwin.addIceCandidate(new RTCIceCandidate(cand));
          } else {
            pendingTwinCandidates.push(cand);
          }
        }
      }
    };
  };

  const harvestAndPushTelemetry = async () => {
    const pc = pcPrimaryRef.current;
    const ws = wsPrimaryRef.current;
    if (!pc || !ws || ws.readyState !== WebSocket.OPEN) return;

    let measuredRtt = overrideMetricsRef.current.active ? overrideMetricsRef.current.rttMs : rttMs;
    const measuredLoss = overrideMetricsRef.current.active ? overrideMetricsRef.current.packetLossPct : packetLossPct;
    const measuredJitter = overrideMetricsRef.current.active ? overrideMetricsRef.current.jitterMs : jitterMs;
    const measuredBw = overrideMetricsRef.current.active ? overrideMetricsRef.current.bwKbps : bandwidthKbps;

    if (!overrideMetricsRef.current.active) {
      try {
        const stats = await pc.getStats();
        stats.forEach((report) => {
          if (report.type === "candidate-pair" && report.state === "succeeded" && typeof report.currentRoundTripTime === "number") {
            measuredRtt = Math.max(1, Math.round(report.currentRoundTripTime * 1000));
            setRttMs(measuredRtt);
          }
        });
      } catch {
        // Keep current RTT
      }
    }

    ws.send(
      JSON.stringify({
        type: "telemetry",
        rttMs: measuredRtt,
        packetLossPct: measuredLoss,
        jitterMs: measuredJitter,
        availableBandwidthKbps: measuredBw
      })
    );
  };

  const applyConditionPreset = async (
    label: string,
    nextRtt: number,
    nextLoss: number,
    nextJitter: number,
    nextBw: number
  ) => {
    setRttMs(nextRtt);
    setPacketLossPct(nextLoss);
    setJitterMs(nextJitter);
    setBandwidthKbps(nextBw);
    overrideMetricsRef.current = {
      active: true,
      rttMs: nextRtt,
      packetLossPct: nextLoss,
      jitterMs: nextJitter,
      bwKbps: nextBw
    };

    const ws = wsPrimaryRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: "telemetry",
          rttMs: nextRtt,
          packetLossPct: nextLoss,
          jitterMs: nextJitter,
          availableBandwidthKbps: nextBw
        })
      );
      pushLog("adaptive", `Condition profile '${label}' sent via WebSocket telemetry`);
    } else {
      const peerId = primaryPeerIdRef.current || `probe-${peerLabel.toLowerCase().replace(/\s+/g, "-")}`;
      primaryPeerIdRef.current = peerId;
      const updated = await api<WebRtpPeerRecord>("/api/webrtp/telemetry", {
        method: "POST",
        body: JSON.stringify({
          roomId: roomId.trim() || "sandwich-mesh",
          peerId,
          label: peerLabel.trim() || "Operator-Node",
          rttMs: nextRtt,
          packetLossPct: nextLoss,
          jitterMs: nextJitter,
          availableBandwidthKbps: nextBw
        })
      });
      setLocalPeer(updated);
      void queryClient.invalidateQueries({ queryKey: ["webrtp-rooms"] });
      pushLog("adaptive", `Condition profile '${label}' evaluated via REST telemetry`);
    }
  };

  const sendDataChannelPacket = () => {
    const text = dataMessage.trim();
    if (!text) return;
    if (dcRef.current && dcRef.current.readyState === "open") {
      dcRef.current.send(text);
      pushLog("data", `Sent over RTCDataChannel: ${text}`);
    } else if (wsPrimaryRef.current && wsPrimaryRef.current.readyState === WebSocket.OPEN) {
      wsPrimaryRef.current.send(JSON.stringify({ type: "datachannel:relay", payload: text }));
      pushLog("data", `Sent over WS fallback relay: ${text}`);
    }
  };

  const toggleMicrophone = async () => {
    if (micActive) {
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
      setMicActive(false);
      setMicNote("Audio track detached.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      if (pcPrimaryRef.current) {
        stream.getTracks().forEach((track) => pcPrimaryRef.current!.addTrack(track, stream));
      }
      setMicActive(true);
      setMicNote("Live Opus audio track attached to RTCPeerConnection.");
      pushLog("rtc", "Attached live microphone audio track");
    } catch (err) {
      setMicNote(err instanceof Error ? `Mic unavailable: ${err.message}` : "Microphone permission unavailable");
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--text-muted)] mb-1">
            Real-Time WebSocket Signaling · Peer-to-Peer WebRTC DataChannel · Server-Authoritative Bitrate/Codec Adaptation
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] m-0">Adaptive WebRTP Mesh</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <StatusTag status={wsState === "CONNECTED" ? "CONNECTED" : wsState === "CONNECTING" ? "PREPARING" : "IDLE"} />
          <ThemeSwitcher compact />
        </div>
      </div>

      {/* Mesh Connection Controls */}
      <section className="os-surface flex flex-col gap-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <label className="text-xs text-[var(--text-secondary)] flex flex-col gap-1">
            Mesh Room ID
            <input className="os-input font-mono" value={roomId} onChange={(e) => setRoomId(e.target.value)} />
          </label>
          <label className="text-xs text-[var(--text-secondary)] flex flex-col gap-1">
            Peer Label
            <input className="os-input" value={peerLabel} onChange={(e) => setPeerLabel(e.target.value)} />
          </label>
          <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] pb-2 cursor-pointer">
            <input
              type="checkbox"
              checked={loopbackTwin}
              onChange={(e) => setLoopbackTwin(e.target.checked)}
              className="accent-[var(--accent-primary)]"
            />
            Spawn Agent-Relay-Twin Peer
          </label>
          <div className="flex items-center gap-2 justify-end">
            {wsState !== "CONNECTED" ? (
              <button type="button" className="os-btn-primary" onClick={() => void connectMesh()}>
                <Wifi size={14} /> Connect WebRTP Mesh
              </button>
            ) : (
              <button type="button" className="os-btn-danger" onClick={cleanupMesh}>
                <WifiOff size={14} /> Disconnect Mesh
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
          {[
            { label: "Signaling WS", value: wsState },
            { label: "RTCPeerConnection", value: rtcState },
            { label: "RTCDataChannel", value: dcState },
            { label: "Active Room Peers", value: roomSnapshot?.peers.length ?? roomsQuery.data?.summary.activePeers ?? 0 },
            { label: "Room Signals", value: roomSnapshot?.signalCount ?? roomsQuery.data?.summary.totalSignals ?? 0 }
          ].map((item) => (
            <div
              key={item.label}
              className="bg-[var(--bg-input)] border border-[var(--border-hairline)] rounded-lg p-3 flex flex-col gap-0.5"
            >
              <span className="text-[11px] text-[var(--text-muted)]">{item.label}</span>
              <span className="text-sm font-mono font-semibold tabular-nums text-[var(--text-primary)]">{item.value}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Server-Authoritative Adaptive Controller + Real-Time Packet & Audio Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-7 os-surface flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)] m-0 flex items-center gap-2">
                <Activity size={16} className="text-[var(--accent-primary)]" /> Server-Authoritative Adaptive Controller
              </h2>
              <p className="text-xs text-[var(--text-muted)] m-0 mt-0.5">
                Adjust link conditions or inspect live ICE RTT stats to verify automatic bitrate, codec, FEC, and pacing adaptation.
              </p>
            </div>
            {localPeer && <StatusTag status={localPeer.adaptive.profile} />}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="os-btn-secondary text-xs py-1.5 px-3"
              onClick={() => void applyConditionPreset("Optimal Fiber", 18, 0, 2, 2600)}
            >
              Optimal Fiber (18ms · 0% loss)
            </button>
            <button
              type="button"
              className="os-btn-secondary text-xs py-1.5 px-3"
              onClick={() => void applyConditionPreset("Mobile 4G Jitter", 115, 1.8, 34, 900)}
            >
              Mobile 4G Jitter (115ms · 1.8% loss)
            </button>
            <button
              type="button"
              className="os-btn-secondary text-xs py-1.5 px-3"
              onClick={() => void applyConditionPreset("Congested 3G Loss", 290, 6.5, 58, 160)}
            >
              Congested 3G Loss (290ms · 6.5% loss)
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="text-xs text-[var(--text-secondary)] flex flex-col gap-1">
              RTT (ms)
              <input
                type="number"
                className="os-input font-mono"
                value={rttMs}
                onChange={(e) => setRttMs(Number(e.target.value))}
              />
            </label>
            <label className="text-xs text-[var(--text-secondary)] flex flex-col gap-1">
              Packet Loss (%)
              <input
                type="number"
                step="0.1"
                className="os-input font-mono"
                value={packetLossPct}
                onChange={(e) => setPacketLossPct(Number(e.target.value))}
              />
            </label>
            <label className="text-xs text-[var(--text-secondary)] flex flex-col gap-1">
              Jitter (ms)
              <input
                type="number"
                className="os-input font-mono"
                value={jitterMs}
                onChange={(e) => setJitterMs(Number(e.target.value))}
              />
            </label>
            <label className="text-xs text-[var(--text-secondary)] flex flex-col gap-1">
              Bandwidth (kbps)
              <input
                type="number"
                className="os-input font-mono"
                value={bandwidthKbps}
                onChange={(e) => setBandwidthKbps(Number(e.target.value))}
              />
            </label>
          </div>

          <button
            type="button"
            className="os-btn-primary self-start"
            onClick={() => void applyConditionPreset("Custom Telemetry", rttMs, packetLossPct, jitterMs, bandwidthKbps)}
          >
            Apply Telemetry & Recalculate Profile
          </button>

          {localPeer ? (
            <div className="bg-[var(--bg-input)] border border-[var(--border-hairline)] rounded-lg p-3.5 flex flex-col gap-2">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
                <div>
                  <span className="text-[var(--text-muted)] block text-[10px]">Active Profile</span>
                  <span className="text-[var(--accent-primary)] font-semibold">{localPeer.adaptive.profile}</span>
                </div>
                <div>
                  <span className="text-[var(--text-muted)] block text-[10px]">Target Bitrate</span>
                  <span className="text-[var(--text-primary)]">{localPeer.adaptive.targetBitrateKbps} kbps</span>
                </div>
                <div>
                  <span className="text-[var(--text-muted)] block text-[10px]">Negotiated Codec</span>
                  <span className="text-[var(--text-primary)]">{localPeer.adaptive.codec}</span>
                </div>
                <div>
                  <span className="text-[var(--text-muted)] block text-[10px]">FEC / Pacing</span>
                  <span className="text-[var(--text-primary)]">
                    {localPeer.adaptive.fecEnabled ? "FEC ON" : "FEC OFF"} · {localPeer.adaptive.packetPacingMs}ms
                  </span>
                </div>
              </div>
              <p className="text-xs text-[var(--text-secondary)] m-0 font-mono">{localPeer.adaptive.reason}</p>
            </div>
          ) : (
            <p className="text-xs text-[var(--text-muted)] m-0">
              Connect the WebRTP Mesh or trigger a link preset above to inspect server-authoritative adaptation state.
            </p>
          )}
        </section>

        <section className="lg:col-span-5 os-surface flex flex-col gap-4">
          <h2 className="text-base font-semibold text-[var(--text-primary)] m-0 flex items-center gap-2">
            <Radio size={16} className="text-[var(--accent-primary)]" /> DataChannel Frame & Audio Track
          </h2>

          <div className="flex items-center gap-2">
            <input
              aria-label="DataChannel payload"
              className="os-input font-mono text-xs"
              value={dataMessage}
              onChange={(e) => setDataMessage(e.target.value)}
            />
            <button
              type="button"
              className="os-btn-primary text-xs py-2 px-3"
              disabled={wsState !== "CONNECTED"}
              onClick={sendDataChannelPacket}
            >
              <Send size={13} /> Send
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-input)] border border-[var(--border-hairline)] rounded-lg p-3">
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <Shield size={14} className="text-[var(--accent-primary)]" />
              <span>Optional Opus Mic Stream</span>
            </div>
            <button type="button" className="os-btn-secondary text-xs py-1.5 px-3" onClick={() => void toggleMicrophone()}>
              {micActive ? <MicOff size={13} /> : <Mic size={13} />}
              {micActive ? "Detach Audio" : "Attach Audio"}
            </button>
          </div>
          {micNote && <p className="text-xs text-[var(--text-muted)] m-0">{micNote}</p>}

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-[var(--text-primary)]">Signaling & DataChannel Trace</span>
            <div className="max-h-52 overflow-y-auto bg-[var(--bg-input)] border border-[var(--border-hairline)] rounded-lg px-3 divide-y divide-[var(--border-hairline)]">
              {logs.length === 0 && (
                <p className="text-xs text-[var(--text-muted)] py-5 text-center m-0">
                  No signaling frames recorded yet.
                </p>
              )}
              {logs.map((entry) => (
                <div key={entry.id} className="py-1.5 text-xs font-mono flex items-start justify-between gap-2">
                  <span className="text-[var(--text-secondary)] break-words">
                    <span className="text-[var(--accent-primary)]">[{entry.kind}]</span> {entry.text}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)] shrink-0 tabular-nums">{entry.time}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Active Rooms & Peers Table */}
      <section className="os-surface flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-[var(--text-primary)] m-0">Active WebRTP Mesh Rooms & Peers</h2>
          <span className="font-mono text-xs text-[var(--text-muted)] tabular-nums">
            {roomsQuery.data?.summary.activeRooms ?? 0} rooms · {roomsQuery.data?.summary.activePeers ?? 0} peers · avg{" "}
            {roomsQuery.data?.summary.avgBitrateKbps ?? 0} kbps
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="os-table">
            <thead>
              <tr>
                <th>Room</th>
                <th>Peer</th>
                <th>Role</th>
                <th className="text-right">RTT / Loss</th>
                <th>Codec</th>
                <th className="text-right">Target Bitrate</th>
                <th>Profile</th>
              </tr>
            </thead>
            <tbody>
              {(roomsQuery.data?.rooms ?? []).flatMap((room) => room.peers).length === 0 && (
                <tr>
                  <td colSpan={7} className="text-center py-4 text-[var(--text-muted)]">
                    No active WebRTP peers registered yet. Click Connect WebRTP Mesh above to establish a live session.
                  </td>
                </tr>
              )}
              {(roomsQuery.data?.rooms ?? []).flatMap((room) =>
                room.peers.map((peer) => (
                  <tr key={`${room.roomId}-${peer.peerId}`}>
                    <td className="font-mono text-xs">{room.roomId}</td>
                    <td className="font-medium text-[var(--text-primary)]">{peer.label}</td>
                    <td className="font-mono text-xs">{peer.role}</td>
                    <td className="text-right font-mono text-xs tabular-nums">
                      {peer.rttMs}ms / {peer.packetLossPct}%
                    </td>
                    <td className="font-mono text-xs">{peer.adaptive.codec}</td>
                    <td className="text-right font-mono text-xs tabular-nums text-[var(--accent-primary)]">
                      {peer.adaptive.targetBitrateKbps} kbps
                    </td>
                    <td>
                      <StatusTag status={peer.adaptive.profile} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
