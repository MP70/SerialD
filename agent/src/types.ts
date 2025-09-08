// Type definitions for Serial Device Agent

export interface Config {
  CENTRAL: {
    host: string;
    port: number;
  };
  DEVICE_ID: string;
  CERT_PATHS: {
    key: string;
    cert: string;
    ca: string;
  };
  SERVER_PUBKEY_PATH: string;
  RECONNECT: {
    initial: number;
    max: number;
  };
  NONCE_DB: string;
  MAX_NONCES: number;
  DISCOVER_INTERVAL_MS: number;
  LOG_LEVEL: string;
}

export interface SerialDevice {
  path: string;
  manufacturer?: string;
  serialNumber?: string;
  vendorId?: string;
  productId?: string;
  pnpId?: string;
}

export interface SerialSession {
  portPath: string;
  portStream: any; // SerialPortStream
  reader: ReadableStreamDefaultReader<Uint8Array>;
  session_id: string;
  baud: number;
  lastActivity: number;
  close: () => Promise<void>;
}

export interface NonceDB {
  nonces: string[];
}

export interface SignedCommand {
  cmd: string;
  port?: string;
  baud?: number;
  session_id?: string;
  cmd_id: string;
  issued_at: string;
  expires_at: string;
  nonce: string;
  sender: string;
  signature?: string;
}

export interface CommandResult {
  cmd_id: string;
  status: string;
  info?: any;
  ts: string;
}

export interface CliCommand {
  cmd: string;
  port?: string;
  baud?: number;
  session_id?: string;
  operator_id: string;
  ts: string;
  nonce: string;
  signature?: string;
}

export type LogLevel = 'error' | 'warn' | 'info' | 'debug';

export interface WebSocketMessage {
  type: string;
  body?: SignedCommand;
  ts?: string;
  caps?: any;
  cmd_id?: string;
  status?: string;
  info?: any;
  port?: string;
  session_id?: string;
  data?: string;
  message?: string;
  level?: LogLevel;
  device?: SerialDevice;
  action?: 'added' | 'removed';
  devices?: SerialDevice[];
  activeSessions?: any[];
  reason?: string;
}
