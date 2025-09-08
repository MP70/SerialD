#!/bin/bash

# Enterprise Serial CLI - macOS Setup Script
echo "🔐 Setting up Enterprise Serial CLI for macOS..."

# Create serial management groups
echo "📝 Creating serial management groups..."
sudo dscl . create /Groups/serial-admin 2>/dev/null || echo "Group serial-admin exists"
sudo dscl . create /Groups/serial-admin PrimaryGroupID 400 2>/dev/null || echo "Group ID exists"
sudo dscl . create /Groups/serial-admin RealName "Serial Administrators" 2>/dev/null

sudo dscl . create /Groups/serial-operator 2>/dev/null || echo "Group serial-operator exists"
sudo dscl . create /Groups/serial-operator PrimaryGroupID 401 2>/dev/null || echo "Group ID exists"
sudo dscl . create /Groups/serial-operator RealName "Serial Operators" 2>/dev/null

sudo dscl . create /Groups/dialout 2>/dev/null || echo "Group dialout exists"
sudo dscl . create /Groups/dialout PrimaryGroupID 402 2>/dev/null || echo "Group ID exists"
sudo dscl . create /Groups/dialout RealName "Dialout Access" 2>/dev/null

echo "✅ Groups created"

# Create example users
echo "👤 Creating example users..."

# Create serial-admin user
sudo dscl . create /Users/serial-admin 2>/dev/null || echo "User serial-admin exists"
sudo dscl . create /Users/serial-admin UniqueID 1000 2>/dev/null
sudo dscl . create /Users/serial-admin PrimaryGroupID 20 2>/dev/null
sudo dscl . create /Users/serial-admin NFSHomeDirectory /Users/serial-admin 2>/dev/null
sudo dscl . create /Users/serial-admin UserShell /bin/bash 2>/dev/null
sudo dscl . append /Users/serial-admin GroupMembership admin 2>/dev/null
sudo dscl . append /Users/serial-admin GroupMembership serial-admin 2>/dev/null
sudo dscl . append /Users/serial-admin GroupMembership dialout 2>/dev/null
sudo createhomedir -u serial-admin 2>/dev/null && echo "✅ Created admin user" || echo "Admin user setup complete"

# Create serial-operator user
sudo dscl . create /Users/serial-operator 2>/dev/null || echo "User serial-operator exists"
sudo dscl . create /Users/serial-operator UniqueID 1001 2>/dev/null
sudo dscl . create /Users/serial-operator PrimaryGroupID 20 2>/dev/null
sudo dscl . create /Users/serial-operator NFSHomeDirectory /Users/serial-operator 2>/dev/null
sudo dscl . create /Users/serial-operator UserShell /bin/bash 2>/dev/null
sudo dscl . append /Users/serial-operator GroupMembership serial-operator 2>/dev/null
sudo dscl . append /Users/serial-operator GroupMembership dialout 2>/dev/null
sudo createhomedir -u serial-operator 2>/dev/null && echo "✅ Created operator user" || echo "Operator user setup complete"

# Create serial-user (regular user)
sudo dscl . create /Users/serial-user 2>/dev/null || echo "User serial-user exists"
sudo dscl . create /Users/serial-user UniqueID 1002 2>/dev/null
sudo dscl . create /Users/serial-user PrimaryGroupID 20 2>/dev/null
sudo dscl . create /Users/serial-user NFSHomeDirectory /Users/serial-user 2>/dev/null
sudo dscl . create /Users/serial-user UserShell /bin/bash 2>/dev/null
sudo dscl . append /Users/serial-user GroupMembership dialout 2>/dev/null
sudo createhomedir -u serial-user 2>/dev/null && echo "✅ Created regular user" || echo "Regular user setup complete"

# Configure directories
echo "🔧 Configuring directories..."
sudo mkdir -p /Library/Logs/serial-cli
sudo mkdir -p /Library/Preferences/serial-cli
sudo chmod 755 /Library/Logs/serial-cli
sudo chmod 755 /Library/Preferences/serial-cli

echo "✅ Setup complete! Run: sudo -u serial-admin ./dist/cli.js"

# Add root to serial-admin group
echo "👑 Adding root to serial-admin group..."
sudo dscl . append /Users/root GroupMembership serial-admin 2>/dev/null || echo "Root already in serial-admin group"

# Create serialsvc user for agent (macOS)
echo "🤖 Creating serialsvc user for agent..."
sudo dscl . create /Users/serialsvc 2>/dev/null || echo "User serialsvc exists"
sudo dscl . create /Users/serialsvc UniqueID 499 2>/dev/null
sudo dscl . create /Users/serialsvc PrimaryGroupID 20 2>/dev/null
sudo dscl . create /Users/serialsvc NFSHomeDirectory /var/empty 2>/dev/null
sudo dscl . create /Users/serialsvc UserShell /usr/bin/false 2>/dev/null
sudo dscl . append /Users/serialsvc GroupMembership dialout 2>/dev/null
sudo dscl . append /Users/serialsvc GroupMembership serial-admin 2>/dev/null
sudo createhomedir -u serialsvc 2>/dev/null && echo "✅ Created serialsvc user" || echo "Serialsvc user setup complete"
