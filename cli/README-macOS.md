# Enterprise Serial CLI - macOS Support

This document describes the macOS support for the Enterprise Serial CLI.

## Overview

The Serial CLI now supports both Linux and macOS platforms with native authentication and user management.

## macOS Features

- **Native macOS Authentication**: Uses `dscl` (Directory Service command line) for user and group management
- **macOS-specific Serial Ports**: Supports macOS serial port naming conventions (`/dev/tty.usbserial-*`, `/dev/tty.usbmodem*`, `/dev/tty.SLAB_USBtoUART*`)
- **macOS Directory Structure**: Uses `/Library/Logs/` and `/Library/Preferences/` for logs and configuration
- **System User Integration**: Works with macOS system users and groups

## Setup

### 1. Setup Users and Groups

Run the macOS setup script to create the necessary users and groups:

```bash
sudo ./setup-mac.sh
```

This will create:
- `serial-admin` group and user (full administrative access)
- `serial-operator` group and user (operator-level access)  
- `serial-user` group and user (basic user access)
- `dialout` group for serial port access

### 2. Build the CLI

```bash
npm run build
```

### 3. Test the Setup

Run the macOS demonstration script:

```bash
./demo-mac-cli.sh
```

## Usage

### Running as Different Users

```bash
# Run as admin user
sudo -u serial-admin ./dist/cli.js

# Run as operator user  
sudo -u serial-operator ./dist/cli.js

# Run as regular user
sudo -u serial-user ./dist/cli.js
```

### Authentication

The CLI automatically detects the platform and uses the appropriate authentication mechanism:

- **macOS**: Uses `dscl` to read user information and group memberships
- **Linux**: Uses `getent passwd` and `groups` commands

### Port Permissions

Default port permissions for macOS:

- `/dev/tty.usbserial-*`: `dialout`, `serial-admin`
- `/dev/tty.usbmodem*`: `dialout`, `serial-admin`  
- `/dev/tty.SLAB_USBtoUART*`: `dialout`, `serial-admin`

## Key Differences from Linux

| Feature | Linux | macOS |
|---------|-------|-------|
| User Info | `getent passwd` | `dscl . read /Users/<user>` |
| Groups | `groups <user>` | `dscl . read /Users/<user> GroupMembership` |
| User Creation | `useradd` | `dscl . create` + `createhomedir` |
| Log Location | `/var/log/` | `/Library/Logs/` |
| Config Location | `/etc/` | `/Library/Preferences/` |
| Serial Ports | `/dev/ttyUSB*`, `/dev/ttyS*` | `/dev/tty.usbserial-*`, `/dev/tty.usbmodem*` |

## Security Features

- **System User Authentication**: No custom passwords - uses system user credentials
- **Role-Based Access Control**: Groups determine permissions (dialout, serial-operator, serial-admin)
- **Audit Logging**: All actions logged to `/Library/Logs/serial-cli-audit.log`
- **Port-Level Permissions**: Granular control over serial port access
- **Session Management**: Tracks user sessions and actions

## Troubleshooting

### Common Issues

1. **"dscl: command not found"**
   - `dscl` is a standard macOS command. If missing, there may be a system issue.

2. **Permission Denied on Serial Ports**
   - Ensure user is in the `dialout` group
   - Check port permissions with: `./dist/cli.js show port-permissions`

3. **Authentication Failed**
   - Verify user exists: `dscl . read /Users/<username>`
   - Check group membership: `dscl . read /Users/<username> GroupMembership`

### Logs

- **Audit Logs**: `/Library/Logs/serial-cli-audit.log`
- **Port Permissions**: `/Library/Preferences/serial-cli/port-permissions.json`

## Commands

All standard CLI commands work on macOS:

```bash
./dist/cli.js whoami                    # Show current user
./dist/cli.js show ports               # List accessible ports  
./dist/cli.js show audit               # Show audit logs
./dist/cli.js open port /dev/tty.usbserial-123 115200
./dist/cli.js connect agent            # Connect to agent
```

## Development

The macOS implementation is in `src/mac-security.ts` and follows the same interface as the Linux version (`src/linux-security.ts`). The CLI automatically detects the platform and loads the appropriate security manager.
