// macOS-based Security System for Serial CLI
// Uses system users and groups for authentication and authorization

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as child_process from 'child_process';

export interface User {
  username: string;
  uid: number;
  gid: number;
  groups: string[];
  homeDir: string;
  shell: string;
  isAdmin: boolean;
  isOperator: boolean;
  isUser: boolean;
}

export interface AuditLog {
  id: string;
  timestamp: Date;
  userId: string;
  username: string;
  action: string;
  resource: string;
  resourceId?: string;
  success: boolean;
  details?: any;
  pid: number;
  sessionId: string;
}

export interface Permission {
  resource: 'user' | 'port' | 'agent' | 'system';
  action: 'read' | 'write' | 'admin';
  resourceId?: string; // specific port path or user ID
}

class MacSecurityManager {
  private auditLogs: AuditLog[] = [];
  private auditPath: string;
  private currentUser: User | null = null;
  private sessionId: string;
  private portPermissionsPath: string;
  private portPermissions: Map<string, string[]> = new Map(); // port -> allowed groups

  constructor() {
    this.sessionId = crypto.randomBytes(16).toString('hex');
    // Use macOS Library directory instead of /var/log
    this.auditPath = path.join('/Library/Logs', 'serial-cli-audit.log');
    this.portPermissionsPath = '/Library/Preferences/serial-cli/port-permissions.json';
    this.initializeSecurity();
  }

  private initializeSecurity(): void {
    // Ensure audit directory exists
    const auditDir = path.dirname(this.auditPath);
    try {
      if (!fs.existsSync(auditDir)) {
        fs.mkdirSync(auditDir, { recursive: true });
      }
    } catch (e) {
      console.warn('Cannot create audit directory, using home directory');
      this.auditPath = path.join(process.env.HOME || '.', '.serial-cli-audit.log');
    }

    // Ensure preferences directory exists
    const prefsDir = path.dirname(this.portPermissionsPath);
    try {
      if (!fs.existsSync(prefsDir)) {
        fs.mkdirSync(prefsDir, { recursive: true });
      }
    } catch (e) {
      console.warn('Cannot create preferences directory');
    }

    // Load port permissions
    this.loadPortPermissions();

    // Load audit logs
    this.loadAuditLogs();
  }

  private loadPortPermissions(): void {
    try {
      if (fs.existsSync(this.portPermissionsPath)) {
        const data = JSON.parse(fs.readFileSync(this.portPermissionsPath, 'utf8'));
        this.portPermissions = new Map(Object.entries(data));
      } else {
        // Create default permissions for macOS
        this.portPermissions = new Map([
          ['/dev/tty.usbserial-*', ['dialout', 'serial-admin']],
          ['/dev/tty.usbmodem*', ['dialout', 'serial-admin']],
          ['/dev/tty.SLAB_USBtoUART*', ['dialout', 'serial-admin']]
        ]);
        this.savePortPermissions();
      }
    } catch (e) {
      console.warn('Failed to load port permissions, using defaults');
      this.portPermissions = new Map([
        ['/dev/tty.usbserial-*', ['dialout']],
        ['/dev/tty.usbmodem*', ['dialout']],
        ['/dev/tty.SLAB_USBtoUART*', ['dialout']]
      ]);
    }
  }

  private savePortPermissions(): void {
    try {
      const data = Object.fromEntries(this.portPermissions);
      fs.writeFileSync(this.portPermissionsPath, JSON.stringify(data, null, 2));
    } catch (e) {
      console.error('Failed to save port permissions');
    }
  }

  private loadAuditLogs(): void {
    try {
      if (fs.existsSync(this.auditPath)) {
        const lines = fs.readFileSync(this.auditPath, 'utf8').split('\n').filter(line => line.trim());
        this.auditLogs = lines.map(line => JSON.parse(line)).slice(-1000); // Keep last 1000 entries
      }
    } catch (e) {
      console.error('Failed to load audit logs');
    }
  }

  private saveAuditLog(log: AuditLog): void {
    try {
      const logLine = JSON.stringify({
        ...log,
        timestamp: log.timestamp.toISOString()
      }) + '\n';
      fs.appendFileSync(this.auditPath, logLine);
      this.auditLogs.push(log);

      // Keep only last 1000 entries in memory
      if (this.auditLogs.length > 1000) {
        this.auditLogs = this.auditLogs.slice(-1000);
      }
    } catch (e) {
      console.error('Failed to save audit log');
    }
  }

  // Public audit logging method
  logAudit(action: string, resource: string, resourceId?: string, success: boolean = true, details?: any): void {
    if (!this.currentUser) return;

    const auditLog: AuditLog = {
      id: crypto.randomBytes(16).toString('hex'),
      timestamp: new Date(),
      userId: this.currentUser.uid.toString(),
      username: this.currentUser.username,
      action,
      resource,
      resourceId,
      success,
      details,
      pid: process.pid,
      sessionId: this.sessionId
    };

    this.saveAuditLog(auditLog);
  }

  // Get current user from macOS system
  async authenticate(): Promise<boolean> {
    try {
      const userInfo = await this.getUserInfo();
      if (!userInfo) {
        this.logAudit('login', 'system', undefined, false, { reason: 'user not found' });
        return false;
      }

      this.currentUser = userInfo;
      this.logAudit('login', 'system', undefined, true);
      return true;
    } catch (e) {
      this.logAudit('login', 'system', undefined, false, { error: (e as Error).message });
      return false;
    }
  }

  private async getUserInfo(): Promise<User | null> {
    try {
      const username = process.env.USER || process.env.USERNAME;
      if (!username) {
        throw new Error('Cannot determine current user');
      }

      // Use dscl for macOS user info
      const userInfo = child_process.execSync(`dscl . read /Users/${username}`, { encoding: 'utf8' });
      
      // Parse dscl output
      const uidMatch = userInfo.match(/UniqueID:\s+(\d+)/);
      const gidMatch = userInfo.match(/PrimaryGroupID:\s+(\d+)/);
      const homeMatch = userInfo.match(/NFSHomeDirectory:\s+([^\n]+)/);
      const shellMatch = userInfo.match(/UserShell:\s+([^\n]+)/);

      if (!uidMatch || !gidMatch) {
        throw new Error('Cannot parse user information');
      }

      const uid = parseInt(uidMatch[1]);
      const gid = parseInt(gidMatch[1]);
      const homeDir = homeMatch ? homeMatch[1].trim() : `/Users/${username}`;
      const shell = shellMatch ? shellMatch[1].trim() : '/bin/bash';

      // Get user groups using dscl
      const groupInfo = child_process.execSync(`dscl . read /Users/${username} GroupMembership`, { encoding: 'utf8' });
      const groupMatch = groupInfo.match(/GroupMembership:\s+(.+)/);
      const groups = groupMatch ? groupMatch[1].trim().split(/\s+/) : [];

      const userInfoObj: User = {
        username: username,
        uid: uid,
        gid: gid,
        groups: groups,
        homeDir: homeDir,
        shell: shell,
        isAdmin: groups.includes('admin') || groups.includes('serial-admin') || groups.includes('wheel') || uid === 0,
        isOperator: groups.includes('serial-operator') || groups.includes('dialout'),
        isUser: true
      };

      return userInfoObj;
    } catch (e) {
      console.error('Failed to get user info:', (e as Error).message);
      return null;
    }
  }

  isAuthenticated(): boolean {
    return this.currentUser !== null;
  }

  getCurrentUser(): User | null {
    return this.currentUser;
  }

  logout(): void {
    if (this.currentUser) {
      this.logAudit('logout', 'system', undefined, true);
      this.currentUser = null;
    }
  }

  checkPermission(resource: Permission['resource'], action: Permission['action'], resourceId?: string): boolean {
    if (!this.currentUser) return false;

    // Root/admin users have all permissions
    if (this.currentUser.uid === 0 || this.currentUser.isAdmin) {
      return true;
    }

    switch (resource) {
      case 'system':
        return this.checkSystemPermission(action);

      case 'agent':
        return this.checkAgentPermission(action);

      case 'port':
        return this.checkPortPermission(action, resourceId);

      case 'user':
        return this.checkUserPermission(action);

      default:
        return false;
    }
  }

  private checkSystemPermission(action: Permission['action']): boolean {
    if (!this.currentUser) return false;

    switch (action) {
      case 'read':
        return this.currentUser.isOperator || this.currentUser.isAdmin;
      case 'write':
        return this.currentUser.isOperator || this.currentUser.isAdmin;
      case 'admin':
        return this.currentUser.isAdmin;
      default:
        return false;
    }
  }

  private checkAgentPermission(action: Permission['action']): boolean {
    if (!this.currentUser) return false;

    // Operators and admins can manage agents
    return this.currentUser.isOperator || this.currentUser.isAdmin;
  }

  private checkPortPermission(action: Permission['action'], portPath?: string): boolean {
    if (!this.currentUser) return false;

    // Check if user is in required groups for this port
    if (portPath) {
      const requiredGroups = this.getRequiredGroupsForPort(portPath);
      const userGroups = this.currentUser.groups;

      const hasAccess = requiredGroups.some(group => userGroups.includes(group));
      if (!hasAccess) return false;
    }

    // All users with dialout can read ports
    if (action === 'read') {
      return this.currentUser.groups.includes('dialout') || this.currentUser.isOperator || this.currentUser.isAdmin;
    }

    // Only operators and admins can write to ports
    if (action === 'write' || action === 'admin') {
      return this.currentUser.isOperator || this.currentUser.isAdmin;
    }

    return false;
  }

  private checkUserPermission(action: Permission['action']): boolean {
    if (!this.currentUser) return false;

    // Only admins can manage users
    return this.currentUser.isAdmin;
  }

  private getRequiredGroupsForPort(portPath: string): string[] {
    // Check for exact match first
    if (this.portPermissions.has(portPath)) {
      return this.portPermissions.get(portPath) || [];
    }

    // Check for pattern matches
    for (const [pattern, groups] of this.portPermissions) {
      if (pattern.includes('*')) {
        const regex = new RegExp(pattern.replace(/\*/g, '.*'));
        if (regex.test(portPath)) {
          return groups;
        }
      }
    }

    // Default to dialout group
    return ['dialout'];
  }

  // Port permission management (admin only)
  setPortPermissions(portPath: string, groups: string[]): boolean {
    if (!this.checkPermission('system', 'admin')) {
      this.logAudit('set_port_permissions', 'port', portPath, false, { reason: 'insufficient permissions' });
      return false;
    }

    this.portPermissions.set(portPath, groups);
    this.savePortPermissions();
    this.logAudit('set_port_permissions', 'port', portPath, true, { groups });
    return true;
  }

  getPortPermissions(): Map<string, string[]> {
    return new Map(this.portPermissions);
  }

  // Audit logging
  getAuditLogs(limit: number = 50): AuditLog[] {
    if (!this.checkPermission('system', 'read')) return [];

    return this.auditLogs.slice(-limit);
  }

  // System user management (admin only) - macOS version
  async createSerialUser(username: string, groups: string[]): Promise<boolean> {
    if (!this.checkPermission('user', 'admin')) {
      this.logAudit('create_user', 'user', username, false, { reason: 'insufficient permissions' });
      return false;
    }

    try {
      // Use dscl to create user on macOS
      const uid = Math.floor(Math.random() * 1000) + 1000; // Random UID between 1000-1999
      const gid = 20; // staff group
      
      // Create the user
      child_process.execSync(`sudo dscl . create /Users/${username}`, { stdio: 'inherit' });
      child_process.execSync(`sudo dscl . create /Users/${username} UniqueID ${uid}`, { stdio: 'inherit' });
      child_process.execSync(`sudo dscl . create /Users/${username} PrimaryGroupID ${gid}`, { stdio: 'inherit' });
      child_process.execSync(`sudo dscl . create /Users/${username} NFSHomeDirectory /Users/${username}`, { stdio: 'inherit' });
      child_process.execSync(`sudo dscl . create /Users/${username} UserShell /bin/bash`, { stdio: 'inherit' });
      
      // Create home directory
      child_process.execSync(`sudo createhomedir -u ${username}`, { stdio: 'inherit' });
      
      // Add to groups
      for (const group of groups) {
        try {
          child_process.execSync(`sudo dscl . append /Users/${username} GroupMembership ${group}`, { stdio: 'inherit' });
        } catch (e) {
          console.warn(`Could not add user to group ${group}: ${(e as Error).message}`);
        }
      }

      this.logAudit('create_user', 'user', username, true, { groups });
      return true;
    } catch (e) {
      this.logAudit('create_user', 'user', username, false, { error: (e as Error).message });
      return false;
    }
  }

  async deleteSerialUser(username: string): Promise<boolean> {
    if (!this.checkPermission('user', 'admin')) {
      this.logAudit('delete_user', 'user', username, false, { reason: 'insufficient permissions' });
      return false;
    }

    try {
      // Use dscl to delete user on macOS
      child_process.execSync(`sudo dscl . delete /Users/${username}`, { stdio: 'inherit' });
      
      this.logAudit('delete_user', 'user', username, true);
      return true;
    } catch (e) {
      this.logAudit('delete_user', 'user', username, false, { error: (e as Error).message });
      return false;
    }
  }

  async addUserToGroup(username: string, group: string): Promise<boolean> {
    if (!this.checkPermission('user', 'admin')) {
      this.logAudit('add_user_to_group', 'user', username, false, { reason: 'insufficient permissions', group });
      return false;
    }

    try {
      child_process.execSync(`sudo dscl . append /Users/${username} GroupMembership ${group}`, { stdio: 'inherit' });
      this.logAudit('add_user_to_group', 'user', username, true, { group });
      return true;
    } catch (e) {
      this.logAudit('add_user_to_group', 'user', username, false, { error: (e as Error).message, group });
      return false;
    }
  }

  // Session management
  getSessionId(): string {
    return this.sessionId;
  }
}

// Export singleton instance
export const macSecurityManager = new MacSecurityManager();

// Helper functions for CLI
export function requireAuth(): boolean {
  if (!macSecurityManager.isAuthenticated()) {
    console.log('❌ Authentication required. Please ensure you are running as a valid macOS user.');
    console.log('   Use: sudo -u <username> serial-cli');
    return false;
  }
  return true;
}

export function requirePermission(resource: Permission['resource'], action: Permission['action'], resourceId?: string): boolean {
  if (!macSecurityManager.checkPermission(resource, action, resourceId)) {
    console.log(`❌ Insufficient permissions for ${resource}:${action}`);
    macSecurityManager.logAudit(`access_denied`, resource, resourceId, false, { action });
    return false;
  }
  return true;
}
