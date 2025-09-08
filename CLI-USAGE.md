# Serial Agent CLI Usage Guide

This guide shows you how to connect to and use the Serial Device Agent CLI.

## 🔐 Authentication Setup

First, you need to set up operator authentication:

```bash
# 1. Generate operator keys
chmod +x setup-operator-key.sh
./setup-operator-key.sh admin

# 2. Set environment variables
export OPERATOR_KEY=./operator-keys/admin.pem
export OPERATOR_ID=admin
```

## 🚀 CLI Commands

### List Devices and Sessions

```bash
serial-agent-cli list
```

**Output:**
```
📋 Available Serial Devices:
  1. /dev/ttyUSB0
     Manufacturer: FTDI
     Serial: A1234567
  2. /dev/ttyUSB1
     Manufacturer: Prolific
     Serial: B7654321

🔗 Active Sessions:
  1. Session abc-123-def
     Port: /dev/ttyUSB0
     Baud: 115200
     Last Activity: 2024-01-15T10:30:00Z
```

### Open Serial Port

```bash
# Open with default baud rate (115200)
serial-agent-cli open /dev/ttyUSB0

# Open with custom baud rate
serial-agent-cli open /dev/ttyUSB0 --baud 9600
```

**Output:**
```
✅ Serial port opened successfully!
   Port: /dev/ttyUSB0
   Session ID: abc-123-def
   Baud Rate: 115200
```

### Close Serial Session

```bash
serial-agent-cli close abc-123-def
```

**Output:**
```
✅ Serial port closed successfully!
   Session ID: abc-123-def
```

### Check Agent Status

```bash
serial-agent-cli status
```

**Output:**
```
📊 Agent Status:
   Device ID: device-001
   Operator: admin
   WebSocket: 🟢 Connected
   Active Sessions: 2
   Uptime: 2h 15m
   Memory: RSS 45.2MB, Heap 32.1MB
```

## 🔧 Programmatic Usage

### Using the CLI Client Example

```javascript
const SerialAgentClient = require('./cli-client-example.js');

async function example() {
  const client = new SerialAgentClient();
  
  try {
    // List devices
    const devices = await client.listDevices();
    console.log('Devices:', devices);
    
    // Open port
    const result = await client.openPort('/dev/ttyUSB0', 115200);
    console.log('Open result:', result);
    
    // Get status
    const status = await client.getStatus();
    console.log('Status:', status);
    
  } catch (error) {
    console.error('Error:', error.message);
  }
}

example();
```

### Direct Socket Connection

```javascript
const net = require('net');
const crypto = require('crypto');
const fs = require('fs');

const SOCKET_PATH = '/var/run/serial-agent.sock';
const OPERATOR_KEY = fs.readFileSync('./operator-keys/admin.pem', 'utf8');

// Create signed command
function createSignedCommand(cmd) {
  const nonce = crypto.randomBytes(12).toString('hex');
  const ts = new Date().toISOString();
  
  const payload = JSON.stringify({
    ...cmd,
    operator_id: 'admin',
    ts,
    nonce
  });
  
  const signer = crypto.createSign('ed25519');
  signer.update(payload);
  signer.end();
  const signature = signer.sign(OPERATOR_KEY, 'base64');
  
  return JSON.stringify({ ...JSON.parse(payload), signature });
}

// Send command
const client = net.createConnection(SOCKET_PATH, () => {
  const command = createSignedCommand({ cmd: 'list' });
  client.write(command + '\n');
});

client.on('data', (data) => {
  console.log('Response:', JSON.parse(data.toString()));
  client.end();
});

client.on('error', (err) => {
  console.error('Connection error:', err.message);
});
```

### Using cURL-like tools

```bash
# Using socat (if installed)
echo '{"cmd":"list","operator_id":"admin","ts":"2024-01-15T10:00:00Z","nonce":"test123","signature":"..."}' | \
  socat - UNIX-CONNECT:/var/run/serial-agent.sock

# Using netcat (if socket is accessible)
echo '{"cmd":"status","operator_id":"admin","ts":"2024-01-15T10:00:00Z","nonce":"test123","signature":"..."}' | \
  nc -U /var/run/serial-agent.sock
```

## 🔍 CLI Options

```bash
# Show help
serial-agent-cli --help

# Use custom socket path
serial-agent-cli --socket /custom/path/to/socket list

# Use custom operator key
serial-agent-cli --key /path/to/operator/key.pem list

# Use custom operator ID
serial-agent-cli --operator-id myuser list
```

## 🐛 Troubleshooting

### Connection Issues

```bash
# Check if agent is running
sudo systemctl status serial-agent

# Check socket exists and permissions
ls -la /var/run/serial-agent.sock

# Check operator key exists
ls -la ~/.serial-agent-key.pem

# View agent logs
sudo journalctl -u serial-agent -f
```

### Authentication Errors

```bash
# Verify operator key format
openssl pkey -in ~/.serial-agent-key.pem -text

# Check operator directory
ls -la /etc/serial-agent/operators/

# Test key loading
node -e "console.log(require('fs').readFileSync('./operator-keys/admin.pem', 'utf8').substring(0, 50))"
```

### Permission Issues

```bash
# Check socket permissions
ls -la /var/run/serial-agent.sock

# Check if user can access socket
sudo -u youruser ls -la /var/run/serial-agent.sock

# Fix permissions if needed
sudo chmod 660 /var/run/serial-agent.sock
sudo chown serialsvc:serialsvc /var/run/serial-agent.sock
```

## 📊 Response Format

All CLI responses follow this JSON format:

```json
{
  "error": "Optional error message",
  "devices": [
    {
      "path": "/dev/ttyUSB0",
      "manufacturer": "FTDI",
      "serialNumber": "A1234567"
    }
  ],
  "activeSessions": [
    {
      "session_id": "abc-123-def",
      "port": "/dev/ttyUSB0",
      "baud": 115200,
      "lastActivity": "2024-01-15T10:30:00Z"
    }
  ],
  "status": "command_sent|opened|closed",
  "cmd_id": "uuid-of-command",
  "device_id": "device-001",
  "operator_id": "admin",
  "uptime": 1234.56,
  "memory": {
    "rss": 47239168,
    "heapUsed": 32500000
  }
}
```

## 🔒 Security

- Commands are signed with Ed25519 keys
- Each command includes timestamp and nonce for replay protection
- Socket permissions are restricted to authorized users
- All operations are logged for audit purposes

## 📈 Performance

- CLI responses are typically < 100ms
- Memory overhead per CLI connection is minimal
- Socket handles multiple concurrent connections
- Commands are processed asynchronously
