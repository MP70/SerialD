#!/bin/bash

# Enterprise Serial CLI - Linux Setup Script
echo "🔐 Setting up Enterprise Serial CLI for Linux..."

# Create serial management groups
echo "📝 Creating serial management groups..."
groupadd -f serial-admin 2>/dev/null || echo "Group serial-admin exists"
groupadd -f serial-operator 2>/dev/null || echo "Group serial-operator exists"
groupadd -f dialout 2>/dev/null || echo "Group dialout exists"
echo "✅ Groups created"

# Create example users
echo "👤 Creating example users..."
useradd -m -G serial-admin,dialout -s /bin/bash serial-admin 2>/dev/null && echo "serial-admin:admin123" | chpasswd && echo "✅ Created admin user"
useradd -m -G serial-operator,dialout -s /bin/bash serial-operator 2>/dev/null && echo "serial-operator:operator123" | chpasswd && echo "✅ Created operator user"
useradd -m -G dialout -s /bin/bash serial-user 2>/dev/null && echo "serial-user:user123" | chpasswd && echo "✅ Created regular user"

# Configure directories
echo "🔧 Configuring directories..."
mkdir -p /etc/serial-cli /var/log/serial-cli
chmod 755 /var/log/serial-cli

echo "✅ Setup complete! Run: sudo -u serial-admin serial-cli"

# Add root to serial-admin group
echo "👑 Adding root to serial-admin group..."
usermod -a -G serial-admin root 2>/dev/null || echo "Root already in serial-admin group"
