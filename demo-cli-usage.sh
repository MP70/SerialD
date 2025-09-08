#!/bin/bash

# Demo: How to connect to and use the Serial Agent CLI
# This shows the complete workflow from setup to usage

echo "�� Serial Agent CLI Usage Demo"
echo "================================"

# 1. Setup operator authentication
echo ""
echo "1️⃣ Setup Operator Authentication"
echo "----------------------------------"
echo "# Generate operator keys (run once)"
echo "chmod +x setup-operator-key.sh"
echo "./setup-operator-key.sh admin"
echo ""
echo "# This creates:"
echo "# - ./operator-keys/admin.pem (private key - keep secure!)"
echo "# - ./operator-keys/admin.pub (public key)"
echo "# - /etc/serial-agent/operators/admin.pub (installed)"

# 2. Environment setup
echo ""
echo "2️⃣ Environment Setup"
echo "----------------------"
echo "# Set environment variables"
echo "export OPERATOR_KEY=./operator-keys/admin.pem"
echo "export OPERATOR_ID=admin"
echo "export CLI_SOCKET_PATH=/var/run/serial-agent.sock"
echo ""

# 3. Build and start the agent
echo ""
echo "3️⃣ Build and Start Agent"
echo "-------------------------"
echo "# Build the agent (if using TypeScript)"
echo "cd agent && npm install && npm run build"
echo ""
echo "# Start the agent"
echo "sudo systemctl start serial-agent"
echo "# or manually:"
echo "cd agent && npm start"
echo ""

# 4. CLI Commands
echo ""
echo "4️⃣ CLI Commands"
echo "----------------"

echo "# List available devices and sessions"
echo "serial-agent-cli list"
echo ""
echo "# Output:"
echo "📋 Available Serial Devices:"
echo "  1. /dev/ttyUSB0"
echo "     Manufacturer: FTDI"
echo "     Serial: A1234567"
echo "  2. /dev/ttyUSB1"
echo "     Manufacturer: Prolific"
echo "     Serial: B7654321"
echo ""
echo "🔗 Active Sessions:"
echo "  1. Session abc-123-def"
echo "     Port: /dev/ttyUSB0"
echo "     Baud: 115200"
echo "     Last Activity: 2024-01-15T10:30:00Z"
echo ""

echo "# Open a serial port"
echo "serial-agent-cli open /dev/ttyUSB0 --baud 115200"
echo "# Output: ✅ Serial port opened successfully!"
echo ""

echo "# Check agent status"
echo "serial-agent-cli status"
echo "# Output:"
echo "📊 Agent Status:"
echo "   Device ID: device-001"
echo "   Operator: admin"
echo "   WebSocket: 🟢 Connected"
echo "   Active Sessions: 2"
echo "   Uptime: 2h 15m"
echo "   Memory: RSS 45.2MB, Heap 32.1MB"
echo ""

echo "# Close a session"
echo "serial-agent-cli close abc-123-def"
echo "# Output: ✅ Serial port closed successfully!"
echo ""

# 5. Programmatic usage
echo ""
echo "5️⃣ Programmatic Usage (Node.js)"
echo "---------------------------------"
echo "# Create a simple script to interact with the agent"
cat << 'NODE_EOF'
const net = require('net');
const crypto = require('crypto');
const fs = require('fs');

// Configuration
const SOCKET_PATH = '/var/run/serial-agent.sock';
const OPERATOR_KEY_PATH = './operator-keys/admin.pem';
const OPERATOR_ID = 'admin';

// Load and sign command
function sendCommand(cmd) {
  const key = fs.readFileSync(OPERATOR_KEY_PATH, 'utf8');
  const nonce = crypto.randomBytes(12).toString('hex');
  const ts = new Date().toISOString();
  
  const payload = JSON.stringify({
    ...cmd,
    operator_id: OPERATOR_ID,
    ts,
    nonce
  });
  
  const signer = crypto.createSign('ed25519');
  signer.update(payload);
  signer.end();
  
  const signature = signer.sign(key, 'base64');
  const signedCmd = { ...JSON.parse(payload), signature };
  
  return new Promise((resolve, reject) => {
    const client = net.createConnection(SOCKET_PATH, () => {
      client.write(JSON.stringify(signedCmd) + '\n');
    });
    
    client.on('data', (data) => {
      const response = JSON.parse(data.toString());
      resolve(response);
      client.end();
    });
    
    client.on('error', reject);
  });
}

// Usage examples
async function demo() {
  try {
    // List devices
    const devices = await sendCommand({ cmd: 'list' });
    console.log('Devices:', devices);
    
    // Open port
    const result = await sendCommand({ 
      cmd: 'open', 
      port: '/dev/ttyUSB0', 
      baud: 115200 
    });
    console.log('Open result:', result);
    
    // Get status
    const status = await sendCommand({ cmd: 'status' });
    console.log('Status:', status);
    
  } catch (error) {
    console.error('Error:', error.message);
  }
}

demo();
NODE_EOF

echo ""
echo "# Run the script:"
echo "node programmatic-example.js"
echo ""

# 6. Troubleshooting
echo ""
echo "6️⃣ Troubleshooting"
echo "-------------------"

echo "# Check if agent is running"
echo "sudo systemctl status serial-agent"
echo ""

echo "# Check CLI socket exists"
echo "ls -la /var/run/serial-agent.sock"
echo ""

echo "# Test socket connection"
echo "echo '{\"cmd\":\"status\",\"operator_id\":\"admin\",\"ts\":\"$(date -Iseconds)\",\"nonce\":\"test\"}' | socat - UNIX-CONNECT:/var/run/serial-agent.sock"
echo ""

echo "# View agent logs"
echo "sudo journalctl -u serial-agent -f"
echo ""

echo "# Check operator key permissions"
echo "ls -la ~/.serial-agent-key.pem"
echo "ls -la /etc/serial-agent/operators/"
echo ""

# 7. Security notes
echo ""
echo "7️⃣ Security Notes"
echo "------------------"
echo "�� Private keys should be kept secure and never shared"
echo "🔒 Use strong passphrases for private keys"
echo "🔒 Rotate operator keys periodically"
echo "🔒 Monitor /var/log/serial-agent/ for audit logs"
echo "🔒 Ensure /var/run/serial-agent.sock has proper permissions (660)"
echo ""

echo "✅ Demo complete! The CLI is ready to use."
