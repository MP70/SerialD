#!/usr/bin/env node

// Enterprise Cross-Platform Serial CLI with System User Authentication
// Supports both Linux and macOS users and groups for authentication and authorization

import { SerialPort } from 'serialport';
import WebSocket from 'ws';
import * as readline from 'readline';
import * as os from 'os';

// Dynamic security manager import based on OS
const isMacOS = os.platform() === 'darwin';
const { macSecurityManager, requireAuth: macRequireAuth, requirePermission: macRequirePermission } = isMacOS 
  ? require('./mac-security') 
  : { macSecurityManager: null, requireAuth: null, requirePermission: null };
const { linuxSecurityManager, requireAuth: linuxRequireAuth, requirePermission: linuxRequirePermission } = !isMacOS 
  ? require('./linux-security') 
  : { linuxSecurityManager: null, requireAuth: null, requirePermission: null };
const securityManager = isMacOS ? macSecurityManager : linuxSecurityManager;
const requireAuth = isMacOS ? macRequireAuth : linuxRequireAuth;
const requirePermission = isMacOS ? macRequirePermission : linuxRequirePermission;
interface Config {
  agentHost: string;
  agentPort: number;
  reconnectInterval: number;
  timeout: number;
}

let config: Config = {
  agentHost: process.env.AGENT_HOST || 'localhost',
  agentPort: parseInt(process.env.AGENT_PORT || '8080'),
  reconnectInterval: 5000,
  timeout: 10000
};

// Global state
interface GlobalState {
  agentConnected: boolean;
  lastAgentCheck: Date | null;
  serialPorts: string[];
}

let globalState: GlobalState = {
  agentConnected: false,
  lastAgentCheck: null,
  serialPorts: []
};

// Agent client
class AgentClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;

  async connect(): Promise<boolean> {
    if (!requireAuth()) return false;
    if (!requirePermission('agent', 'write')) return false;

    return new Promise((resolve) => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        resolve(true);
        return;
      }

      const url = `ws://${config.agentHost}:${config.agentPort}/agent`;
      this.ws = new WebSocket(url);

      const timeout = setTimeout(() => {
        this.ws?.close();
        resolve(false);
      }, config.timeout);

      this.ws.on('open', () => {
        clearTimeout(timeout);
        globalState.agentConnected = true;
        globalState.lastAgentCheck = new Date();
        securityManager.logAudit('agent_connect', 'agent', undefined, true);
        resolve(true);
      });

      this.ws.on('error', (err) => {
        clearTimeout(timeout);
        globalState.agentConnected = false;
        securityManager.logAudit('agent_connect', 'agent', undefined, false, { error: err.message });
        resolve(false);
      });

      this.ws.on('close', () => {
        globalState.agentConnected = false;
        securityManager.logAudit('agent_disconnect', 'agent', undefined, true);
        if (this.reconnectTimer) {
          this.reconnectTimer = setTimeout(() => this.connect(), config.reconnectInterval);
        }
      });
    });
  }

  async checkConnection(): Promise<boolean> {
    if (!requireAuth()) return false;
    if (!requirePermission('agent', 'read')) return false;

    const connected = await this.connect();
    if (connected && this.ws) {
      try {
        await this.sendCommand({ cmd: 'ping' });
        securityManager.logAudit('agent_ping', 'agent', undefined, true);
        return true;
      } catch (e) {
        securityManager.logAudit('agent_ping', 'agent', undefined, false, { error: (e as Error).message });
        return false;
      }
    }
    return false;
  }

  async sendCommand(cmd: any): Promise<any> {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error('Not connected to agent'));
        return;
      }

      const messageId = Date.now().toString();
      const message = {
        id: messageId,
        ...cmd,
        timestamp: new Date().toISOString()
      };

      const timeout = setTimeout(() => {
        reject(new Error('Command timeout'));
      }, config.timeout);

      const responseHandler = (data: WebSocket.Data) => {
        try {
          const response = JSON.parse(data.toString());
          if (response.id === messageId) {
            clearTimeout(timeout);
            this.ws!.removeListener('message', responseHandler);
            resolve(response);
          }
        } catch (e) {
          // Ignore parse errors
        }
      };

      this.ws.on('message', responseHandler);
      this.ws.send(JSON.stringify(message));
    });
  }

  disconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    globalState.agentConnected = false;
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  startAutoReconnect(): void {
    if (!requirePermission('agent', 'admin')) return;

    this.reconnectTimer = setInterval(async () => {
      if (!globalState.agentConnected) {
        await this.connect();
      }
    }, config.reconnectInterval);
  }
}

// Serial port manager with Linux security
class SerialManager {
  private activePorts = new Map<string, SerialPort>();

  async listPorts(): Promise<any[]> {
    if (!requireAuth()) return [];
    if (!requirePermission('port', 'read')) return [];

    try {
      const ports = await SerialPort.list();
      const accessiblePorts = ports
        .filter((port: any) =>
          port.path.startsWith('/dev/ttyUSB') ||
          port.path.startsWith('/dev/ttyACM') ||
          port.path.startsWith('/dev/ttyS')
        )
        .filter((port: any) => securityManager.checkPermission('port', 'read', port.path))
        .map((port: any) => ({
          path: port.path,
          manufacturer: port.manufacturer,
          serialNumber: port.serialNumber,
          vendorId: port.vendorId,
          productId: port.productId
        }));

      globalState.serialPorts = accessiblePorts.map(p => p.path);
      securityManager.logAudit('list_ports', 'port', undefined, true, { count: accessiblePorts.length });
      return accessiblePorts;

    } catch (e) {
      securityManager.logAudit('list_ports', 'port', undefined, false, { error: (e as Error).message });
      console.error(`Failed to list ports: ${(e as Error).message}`);
      return [];
    }
  }

  async openPort(port: string, baud: number = 115200): Promise<string> {
    if (!requireAuth()) return '';
    if (!securityManager.checkPermission('port', 'write', port)) {
      console.log(`❌ Access denied to port: ${port}`);
      securityManager.logAudit('open_port', 'port', port, false, { reason: 'access denied' });
      return '';
    }

    try {
      const sessionId = `port-${Date.now()}`;

      const serialPort = new SerialPort({
        path: port,
        baudRate: baud,
        autoOpen: false
      });

      await new Promise<void>((resolve, reject) => {
        serialPort.open((err) => {
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        });
      });

      this.activePorts.set(sessionId, serialPort);
      securityManager.logAudit('open_port', 'port', port, true, { baud, sessionId });

      console.log(`✅ Opened ${port} at ${baud} baud (session: ${sessionId})`);
      return sessionId;

    } catch (e) {
      securityManager.logAudit('open_port', 'port', port, false, { error: (e as Error).message });
      console.error(`Failed to open port: ${(e as Error).message}`);
      return '';
    }
  }

  async closePort(sessionId: string): Promise<boolean> {
    if (!requireAuth()) return false;

    const serialPort = this.activePorts.get(sessionId);
    if (!serialPort) {
      console.log('❌ Session not found');
      return false;
    }

    // Check if user can access this port
    const portPath = (serialPort as any).path;
    if (!securityManager.checkPermission('port', 'write', portPath)) {
      console.log(`❌ Access denied to close port: ${portPath}`);
      securityManager.logAudit('close_port', 'port', portPath, false, { reason: 'access denied' });
      return false;
    }

    try {
      await new Promise<void>((resolve, reject) => {
        serialPort.close((err) => {
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        });
      });

      this.activePorts.delete(sessionId);
      securityManager.logAudit('close_port', 'port', portPath, true, { sessionId });
      console.log(`✅ Closed session ${sessionId}`);
      return true;

    } catch (e) {
      securityManager.logAudit('close_port', 'port', portPath, false, { error: (e as Error).message });
      console.error(`Failed to close port: ${(e as Error).message}`);
      return false;
    }
  }

  getActivePorts(): any[] {
    if (!requireAuth()) return [];
    if (!requirePermission('port', 'read')) return [];

    return Array.from(this.activePorts.entries()).map(([sessionId, serialPort]) => ({
      session_id: sessionId,
      port: (serialPort as any).path,
      baud: (serialPort as any).baudRate,
      openedAt: new Date().toISOString()
    }));
  }

  async cleanup(): Promise<void> {
    for (const [sessionId] of this.activePorts) {
      try {
        await this.closePort(sessionId);
      } catch (e) {
        console.warn(`Failed to close session ${sessionId}: ${(e as Error).message}`);
      }
    }
  }
}

// CLI Commands with Linux security
const commands = {
  // Authentication (Linux-based)
  whoami: async () => {
    if (!requireAuth()) return;

    const user = securityManager.getCurrentUser();
    console.log('Current User:');
    console.log(`  Username: ${user?.username}`);
    console.log(`  UID: ${user?.uid}`);
    console.log(`  GID: ${user?.gid}`);
    console.log(`  Groups: ${user?.groups.join(', ')}`);
    console.log(`  Home: ${user?.homeDir}`);
    console.log(`  Admin: ${user?.isAdmin ? 'Yes' : 'No'}`);
    console.log(`  Operator: ${user?.isOperator ? 'Yes' : 'No'}`);
  },

  logout: async () => {
    if (!requireAuth()) return;

    const user = securityManager.getCurrentUser();
    securityManager.logout();
    console.log(`👋 Goodbye, ${user?.username}!`);
  },

  // User management (admin only)
  'user': {
    add: async (args: string[]) => {
      if (!requireAuth()) return;
      if (!requirePermission('user', 'admin')) return;

      if (args.length < 2) {
        console.log('❌ Usage: user add <username> <groups>');
        console.log('   Example: user add operator1 serial-operator,dialout');
        return;
      }

      const [username, groupsStr] = args;
      const groups = groupsStr ? groupsStr.split(',') : [];

      const success = await securityManager.createSerialUser(username, groups);
      if (success) {
        console.log(`✅ User '${username}' created with groups: ${groups.join(', ')}`);
      } else {
        console.log('❌ Failed to create user');
      }
    },

    delete: async (args: string[]) => {
      if (!requireAuth()) return;
      if (!requirePermission('user', 'admin')) return;

      if (args.length < 1) {
        console.log('❌ Usage: user delete <username>');
        return;
      }

      const success = await securityManager.deleteSerialUser(args[0]);
      if (success) {
        console.log(`✅ User '${args[0]}' deleted`);
      } else {
        console.log('❌ Failed to delete user');
      }
    },

    'add-group': async (args: string[]) => {
      if (!requireAuth()) return;
      if (!requirePermission('user', 'admin')) return;

      if (args.length < 2) {
        console.log('❌ Usage: user add-group <username> <group>');
        return;
      }

      const [username, group] = args;
      const success = await securityManager.addUserToGroup(username, group);
      if (success) {
        console.log(`✅ User '${username}' added to group '${group}'`);
      } else {
        console.log('❌ Failed to add user to group');
      }
    }
  },

  // Show commands
  show: {
    agent: {
      status: async () => {
        if (!requireAuth()) return;
        if (!requirePermission('agent', 'read')) return;

        const agent = new AgentClient();
        const connected = await agent.checkConnection();

        console.log('Agent Status:');
        console.log(`  Connection: ${connected ? '🟢 Connected' : '🔴 Disconnected'}`);
        console.log(`  Host: ${config.agentHost}`);
        console.log(`  Port: ${config.agentPort}`);
        console.log(`  Last Check: ${globalState.lastAgentCheck?.toISOString() || 'Never'}`);

        if (connected) {
          try {
            const response = await agent.sendCommand({ cmd: 'ping' });
            console.log(`  Agent ID: ${response.device_id || 'Unknown'}`);
            console.log(`  Response Time: OK`);
          } catch (e) {
            console.log(`  Agent Info: Unable to retrieve`);
          }
        }

        agent.disconnect();
      },

      config: () => {
        if (!requireAuth()) return;
        if (!requirePermission('system', 'read')) return;

        console.log('Agent Configuration:');
        console.log(`  Host: ${config.agentHost}`);
        console.log(`  Port: ${config.agentPort}`);
        console.log(`  Reconnect Interval: ${config.reconnectInterval}ms`);
        console.log(`  Timeout: ${config.timeout}ms`);
        console.log(`  Auto-reconnect: ${globalState.agentConnected ? 'Enabled' : 'Disabled'}`);
      }
    },

    ports: async () => {
      if (!requireAuth()) return;

      const manager = new SerialManager();
      const ports = await manager.listPorts();

      console.log('Available Serial Ports:');
      if (ports.length === 0) {
        console.log('  No accessible ports found');
      } else {
        ports.forEach((port: any, i: number) => {
          console.log(`  ${i + 1}. ${port.path}`);
          if (port.manufacturer) console.log(`     Manufacturer: ${port.manufacturer}`);
          if (port.serialNumber) console.log(`     Serial: ${port.serialNumber}`);
          console.log(`     Access: ✅ Granted`);
        });
      }
    },

    sessions: async () => {
      if (!requireAuth()) return;
      if (!requirePermission('system', 'read')) return;

      const manager = new SerialManager();
      const sessions = manager.getActivePorts();

      console.log('Active Port Sessions:');
      if (sessions.length === 0) {
        console.log('  No active sessions');
      } else {
        sessions.forEach((session, i) => {
          console.log(`  ${i + 1}. Session ${session.session_id}`);
          console.log(`     Port: ${session.port}`);
          console.log(`     Baud: ${session.baud}`);
          console.log(`     Started: ${session.openedAt}`);
        });
      }
    },

    audit: async (args: string[]) => {
      if (!requireAuth()) return;
      if (!requirePermission('system', 'read')) return;

      const limit = args.length > 0 ? parseInt(args[0]) : 10;
      const logs = securityManager.getAuditLogs(limit);

      console.log(`Recent Audit Logs (last ${limit} entries):`);
      logs.forEach((log: any) => {
        console.log(`  ${log.timestamp.toISOString()} - ${log.username}: ${log.action} on ${log.resource}`);
        if (log.resourceId) console.log(`    Resource ID: ${log.resourceId}`);
        console.log(`    Success: ${log.success ? '✅' : '❌'}`);
      });
    },

    'port-permissions': () => {
      if (!requireAuth()) return;
      if (!requirePermission('system', 'read')) return;

      const permissions = securityManager.getPortPermissions();
      console.log('Port Permissions:');
      permissions.forEach((groups: any, port: any) => {
        console.log(`  ${port}: ${groups.join(', ')}`);
      });
    }
  },

  // Connection commands
  connect: {
    agent: async () => {
      if (!requireAuth()) return;
      if (!requirePermission('agent', 'write')) return;

      const agent = new AgentClient();
      const connected = await agent.connect();
      if (connected) {
        console.log('✅ Connected to agent');
        agent.startAutoReconnect();
      } else {
        console.log('❌ Failed to connect to agent');
      }
    }
  },

  disconnect: {
    agent: () => {
      if (!requireAuth()) return;
      if (!requirePermission('agent', 'write')) return;

      const agent = new AgentClient();
      agent.disconnect();
      console.log('✅ Disconnected from agent');
    }
  },

  // Serial port commands
  open: {
    port: async (args: string[]) => {
      if (!requireAuth()) return;

      if (args.length === 0) {
        console.log('❌ Usage: open port <path> [baud]');
        return;
      }

      const port = args[0];
      const baud = args[1] ? parseInt(args[1]) : 115200;

      const manager = new SerialManager();
      await manager.openPort(port, baud);
    }
  },

  close: {
    port: async (args: string[]) => {
      if (!requireAuth()) return;

      if (args.length === 0) {
        console.log('❌ Usage: close port <sessionId>');
        return;
      }

      const manager = new SerialManager();
      await manager.closePort(args[0]);
    }
  },

  // Configuration commands
  set: {
    agent: {
      host: (args: string[]) => {
        if (!requireAuth()) return;
        if (!requirePermission('system', 'admin')) return;

        if (args.length === 0) {
          console.log('❌ Usage: set agent host <host>');
          return;
        }
        config.agentHost = args[0];
        console.log(`✅ Agent host set to: ${config.agentHost}`);
        securityManager.logAudit('config_change', 'system', 'agentHost', true, { newValue: config.agentHost });
      },

      port: (args: string[]) => {
        if (!requireAuth()) return;
        if (!requirePermission('system', 'admin')) return;

        if (args.length === 0) {
          console.log('❌ Usage: set agent port <port>');
          return;
        }
        const port = parseInt(args[0]);
        if (isNaN(port)) {
          console.log('❌ Invalid port number');
          return;
        }
        config.agentPort = port;
        console.log(`✅ Agent port set to: ${config.agentPort}`);
        securityManager.logAudit('config_change', 'system', 'agentPort', true, { newValue: config.agentPort });
      }
    },

    'port-permissions': async (args: string[]) => {
      if (!requireAuth()) return;
      if (!requirePermission('system', 'admin')) return;

      if (args.length < 2) {
        console.log('❌ Usage: set port-permissions <port-pattern> <groups>');
        console.log('   Example: set port-permissions /dev/ttyUSB* dialout,serial-admin');
        return;
      }

      const [portPattern, groupsStr] = args;
      const groups = groupsStr.split(',');

      const success = securityManager.setPortPermissions(portPattern, groups);
      if (success) {
        console.log(`✅ Port permissions set for ${portPattern}: ${groups.join(', ')}`);
      } else {
        console.log('❌ Failed to set port permissions');
      }
    }
  },

  // Utility commands
  ping: {
    agent: async () => {
      if (!requireAuth()) return;
      if (!requirePermission('agent', 'read')) return;

      const agent = new AgentClient();
      try {
        const start = Date.now();
        const response = await agent.sendCommand({ cmd: 'ping' });
        const latency = Date.now() - start;
        console.log(`✅ Agent responded in ${latency}ms`);
        if (response.device_id) {
          console.log(`   Device ID: ${response.device_id}`);
        }
      } catch (e) {
        console.log(`❌ Agent ping failed: ${(e as Error).message}`);
      }
      agent.disconnect();
    }
  },

  reconnect: {
    agent: async () => {
      if (!requireAuth()) return;
      if (!requirePermission('agent', 'write')) return;

      console.log('🔄 Reconnecting to agent...');
      const agent = new AgentClient();
      agent.disconnect(); // Force disconnect first
      const connected = await agent.connect();
      if (connected) {
        console.log('✅ Reconnected to agent');
        agent.startAutoReconnect();
      } else {
        console.log('❌ Reconnection failed');
      }
    }
  }
};

// Command parser
function parseCommand(input: string): { command: any; args: string[] } | null {
  const parts = input.trim().split(/\s+/);
  if (parts.length === 0) return null;

  let current = commands;
  const args: string[] = [];
  let collectingArgs = false;

  for (const part of parts) {
    if (collectingArgs) {
      args.push(part);
      continue;
    }

    if (typeof current === 'object' && current !== null && part in current) {
      current = (current as any)[part];
    } else {
      // Start collecting arguments
      collectingArgs = true;
      args.push(part);
    }
  }

  return { command: current, args };
}

// Execute command with security
async function executeCommand(input: string): Promise<void> {
  const parsed = parseCommand(input);
  if (!parsed) return;

  const { command, args } = parsed;

  try {
    if (typeof command === 'function') {
      await command(args);
    } else {
      console.log(`❌ Incomplete command. Type 'help' for available commands.`);
    }
  } catch (e) {
    console.log(`❌ Command failed: ${(e as Error).message}`);
  }
}

// Enhanced help system
function showHelp(): void {
  const user = securityManager.getCurrentUser();

  console.log(`
🔐 Enterprise Serial CLI - Linux User Authentication
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);

  if (!user) {
    console.log(`
AUTHENTICATION REQUIRED:
  Run as a valid Linux user with appropriate group membership:
  - dialout: Basic serial port access
  - serial-operator: Port management and agent control
  - serial-admin: Full system administration

  Example: sudo -u operator1 serial-cli
  Or:      serial-cli (if current user has permissions)`);
    return;
  }

  console.log(`
Current User: ${user.username} (${user.groups.join(', ')})
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);

  // Show commands based on permissions
  console.log(`
CORE COMMANDS:
  whoami                     Show current user information
  show agent status          Show agent connection status
  show agent config          Show agent configuration
  show ports                 List accessible serial ports
  show sessions              Show active port sessions

  connect agent              Connect to agent
  disconnect agent           Disconnect from agent

  open port <path> [baud]    Open serial port (default baud: 115200)
  close port <sessionId>     Close port session

  logout                     Logout from system`);

  if (securityManager.checkPermission('system', 'admin')) {
    console.log(`
ADMIN COMMANDS:
  user add <user> <groups>   Add new Linux user with groups
  user delete <username>     Delete Linux user
  user add-group <user> <grp> Add user to group

  set agent host <host>      Set agent host
  set agent port <port>      Set agent port
  set port-permissions <pat> Set port access permissions

  show audit [limit]         Show audit logs
  show port-permissions      Show port permission rules`);
  }

  console.log(`
SYSTEM:
  help, ?                     Show this help
  exit, quit                  Exit CLI
  clear                       Clear screen

EXAMPLES:
  show ports
  open port /dev/ttyUSB0 9600
  show agent status
  user add operator1 serial-operator,dialout
  set port-permissions /dev/ttyUSB* dialout,serial-admin

Security: All actions are logged to /var/log/serial-cli-audit.log
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
}

// Interactive CLI with Linux authentication
async function startInteractive(): Promise<void> {
  // Authenticate on startup
  const authenticated = await securityManager.authenticate();
  if (!authenticated) {
    console.log('❌ Failed to authenticate. Please ensure you are running as a valid Linux user.');
    process.exit(1);
  }

  const user = securityManager.getCurrentUser();
  console.log(`✅ Authenticated as: ${user?.username} (${user?.groups.join(', ')})`);

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: getPrompt()
  });

  console.log(`
🔐 Enterprise Serial CLI - Linux Authentication Active
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Type 'help' for available commands, 'exit' to quit.

Security Features:
• Linux user and group authentication
• Fine-grained port access control
• Comprehensive audit logging
• System user management
• Role-based permissions (dialout, serial-operator, serial-admin)

Ready for commands!
`);

  rl.prompt();

  rl.on('line', async (line) => {
    const input = line.trim();

    if (!input) {
      rl.prompt();
      return;
    }

    if (['exit', 'quit', 'q'].includes(input)) {
      console.log('👋 Goodbye!');
      rl.close();
      return;
    }

    if (['help', '?', 'h'].includes(input)) {
      showHelp();
    } else if (input === 'clear' || input === 'cls') {
      console.clear();
    } else if (input === 'logout') {
      if (requireAuth()) {
        const user = securityManager.getCurrentUser();
        securityManager.logout();
        console.log(`👋 Goodbye, ${user?.username}!`);
        rl.close();
        return;
      }
    } else {
      await executeCommand(input);
    }

    rl.prompt();
  });

  rl.on('close', async () => {
    console.log('\n🧹 Cleaning up...');
    securityManager.logout();

    // Cleanup any active resources
    const manager = new SerialManager();
    await manager.cleanup();

    process.exit(0);
  });

  // Handle Ctrl+C
  process.on('SIGINT', () => {
    console.log('\n👋 Goodbye!');
    rl.close();
  });
}

function getPrompt(): string {
  const user = securityManager.getCurrentUser();
  return user ? `${user.username}@serial> ` : 'serial(login)> ';
}

// Main entry point
async function main(): Promise<void> {
  try {
    await startInteractive();
  } catch (e) {
    console.error('❌ CLI startup failed:', (e as Error).message);
    process.exit(1);
  }
}

// Handle cleanup
process.on('SIGINT', () => {
  console.log('\n🧹 Cleaning up...');
  securityManager.logout();
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('\n🧹 Cleaning up...');
  securityManager.logout();
  process.exit(0);
});

// Start the CLI
main();
