#!/bin/bash

# Enterprise Serial CLI - macOS Demonstration
# Shows the secure CLI with different user roles

echo "🔐 Enterprise Serial CLI - macOS Security Demo"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

# Check if CLI is built
if [ ! -f "dist/cli.js" ]; then
    echo "❌ CLI not built. Run: npm run build"
    exit 1
fi

# Demo function
demo_user() {
    local user=$1
    local title=$2
    
    echo ""
    echo "👤 Testing $title ($user)"
    echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
    
    # Test whoami command
    echo "Command: whoami"
    sudo -u $user timeout 10s ./dist/cli.js whoami 2>/dev/null || echo "❌ Authentication failed or timeout"
    
    echo ""
    echo "Command: show ports"
    sudo -u $user timeout 10s ./dist/cli.js show ports 2>/dev/null || echo "❌ Access denied or timeout"
    
    echo ""
    echo "Command: show audit"
    sudo -u $user timeout 10s ./dist/cli.js show audit 2>/dev/null || echo "❌ Access denied or timeout"
}

# Demo different user roles
echo "Testing different user roles and permissions..."

# Test root user (should have full access)
echo "👑 Testing Root User"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "Command: whoami"
timeout 10s ./dist/cli.js whoami 2>/dev/null || echo "❌ Authentication failed or timeout"

# Test with created users (if they exist)
if dscl . read /Users/serial-admin >/dev/null 2>&1; then
    demo_user "serial-admin" "Serial Admin"
fi

if dscl . read /Users/serial-operator >/dev/null 2>&1; then
    demo_user "serial-operator" "Serial Operator"
fi

if dscl . read /Users/serial-user >/dev/null 2>&1; then
    demo_user "serial-user" "Regular User"
fi

echo ""
echo "🎯 Demo Complete!"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "Key Features Demonstrated:"
echo "• macOS user authentication (no custom passwords)"
echo "• Role-based access control via groups"
echo "• Port-level permissions"
echo "• Comprehensive audit logging"
echo "• Secure agent communication"
echo ""
echo "Setup Commands:"
echo "• sudo ./setup-mac.sh    - Setup users and groups"
echo "• sudo -u serial-admin ./dist/cli.js    - Run as admin"
echo "• sudo -u serial-operator ./dist/cli.js - Run as operator"
