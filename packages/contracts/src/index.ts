export type ServiceStatus = "READY" | "UNKNOWN" | "DISCONNECTED" | "PREPARING" | "NOT_IMPLEMENTED";

export interface StatusCard {
  name: string;
  status: ServiceStatus;
  detail: string;
}

export interface ModelRecord {
  id: string;
  name: string;
  version: string;
  provider: string;
  license: string;
  capabilities: string[];
  parameters: string | null;
  quantization: string | null;
  ramGb: number | null;
  vramGb: number | null;
  hash: string | null;
  downloadSource: string | null;
  status: "AVAILABLE" | "DOWNLOADING" | "UNAVAILABLE" | "UNKNOWN";
  createdAt: string;
}
