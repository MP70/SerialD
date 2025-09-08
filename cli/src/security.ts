// Security and Access Control System for Serial CLI
// Implements role-based access control, user authentication, and audit logging

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export interface User {
  id: string;
  username: string;
  role: 'admin' | 'operator' | 'user';
  hashedPassword: string;
  salt: string;
  permissions: Permission[];
  created: Date;
  lastLogin?: Date;
  active: boolean;
}

export interface Permission {
  resource: 'user' | 'port' | 'agent' | 'system';
  action: 'read' | 'write' | 'admin';
  resourceId?: string; // specific port path or user ID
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
  ip?: string;
  sessionId: string;
}

export interface Session {
  id: string;
  userId: string;
  username: string;
  startTime: Date;
  lastActivity: Date;
  active: boolean;
  permissions: Permission[];
}

class SecurityManager {
  private users: Map<string, User> = new Map();
  private sessions: Map<string, Session> = new Map();
  private auditLogs: AuditLog[] = [];
  private configPath: string;
  private auditPath: string;
  private currentUser: User | null = null;
  private currentSession: Session | null = null;

  constructor() {
    this.configPath = path.join(process.env.HOME || '.', '.serial-cli', 'users.json');
    this.auditPath = path.join(process.env.HOME || '.', '.serial-cli', 'audit.log');
    this.initializeSecurity();
  }

  private initializeSecurity(): void {
    // Create config directory
    const configDir = path.dirname(this.configPath);
    if (!fs.existsSync(configDir)) {
      fs.mkdirSync(configDir, { recursive: true });
    }

    // Load users or create default admin
    this.loadUsers();

    // Load audit logs
    this.loadAuditLogs();

    // Create default admin user if no users exist
    if (this.users.size === 0) {
      this.createDefaultAdmin();
    }
  }

  private loadUsers(): void {
    try {
      if (fs.existsSync(this.configPath)) {
        const data = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
        for (const [id, user] of Object.entries(data)) {
          this.users.set(id, {
            ...user as User,
            created: new Date((user as any).created),
            lastLogin: (user as any).lastLogin ? new Date((user as any).lastLogin) : undefined
          });
        }
      }
    } catch (e) {
      console.error('Failed to load users:', (e as Error).message);
    }
  }

  private saveUsers(): void {
    try {
      const data: Record<string, any> = {};
      for (const [id, user] of this.users) {
        data[id] = {
          ...user,
          created: user.created.toISOString(),
          lastLogin: user.lastLogin?.toISOString()
        };
      }
      fs.writeFileSync(this.configPath, JSON.stringify(data, null, 2));
    } catch (e) {
      console.error('Failed to save users:', (e as Error).message);
    }
  }

  private loadAuditLogs(): void {
    try {
      if (fs.existsSync(this.auditPath)) {
        const lines = fs.readFileSync(this.auditPath, 'utf8').split('\n').filter(line => line.trim());
        this.auditLogs = lines.map(line => JSON.parse(line)).slice(-1000); // Keep last 1000 entries
      }
    } catch (e) {
      console.error('Failed to load audit logs:', (e as Error).message);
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
      console.error('Failed to save audit log:', (e as Error).message);
    }
  }

  // Public audit logging method
  logAudit(action: string, resource: string, resourceId?: string, success: boolean = true, details?: any): void {
    if (!this.currentUser || !this.currentSession) return;

    const auditLog: AuditLog = {
      id: crypto.randomBytes(16).toString('hex'),
      timestamp: new Date(),
      userId: this.currentUser.id,
      username: this.currentUser.username,
      action,
      resource,
      resourceId,
      success,
      details,
      sessionId: this.currentSession.id
    };

    this.saveAuditLog(auditLog);
  }

  private createDefaultAdmin(): void {
    const adminUser: User = {
      id: 'admin',
      username: 'admin',
      role: 'admin',
      hashedPassword: this.hashPassword('admin'),
      salt: 'default-salt',
      permissions: [
        { resource: 'system', action: 'admin' },
        { resource: 'agent', action: 'admin' },
        { resource: 'user', action: 'admin' },
        { resource: 'port', action: 'admin' }
      ],
      created: new Date(),
      active: true
    };

    this.users.set(adminUser.id, adminUser);
    this.saveUsers();

    console.log('🔐 Default admin user created:');
    console.log('   Username: admin');
    console.log('   Password: admin');
    console.log('   Please change the default password immediately!');
  }

  private hashPassword(password: string, salt?: string): string {
    const useSalt = salt || crypto.randomBytes(16).toString('hex');
    return crypto.pbkdf2Sync(password, useSalt, 100000, 64, 'sha512').toString('hex');
  }

  private verifyPassword(password: string, hashedPassword: string, salt: string): boolean {
    const hash = this.hashPassword(password, salt);
    return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(hashedPassword));
  }

  private generateSessionId(): string {
    return crypto.randomBytes(32).toString('hex');
  }

  private hasPermission(user: User, resource: Permission['resource'], action: Permission['action'], resourceId?: string): boolean {
    return user.permissions.some(perm => {
      if (perm.resource !== resource || perm.action !== action) return false;
      if (resourceId && perm.resourceId && perm.resourceId !== resourceId) return false;
      return true;
    });
  }

  // Public API methods

  async authenticate(username: string, password: string): Promise<boolean> {
    const user = Array.from(this.users.values()).find(u => u.username === username && u.active);

    if (!user) {
      this.logAudit('login', 'system', undefined, false, { username, reason: 'user not found' });
      return false;
    }

    if (!this.verifyPassword(password, user.hashedPassword, user.salt)) {
      this.logAudit('login', 'system', undefined, false, { username, reason: 'invalid password' });
      return false;
    }

    // Create session
    const session: Session = {
      id: this.generateSessionId(),
      userId: user.id,
      username: user.username,
      startTime: new Date(),
      lastActivity: new Date(),
      active: true,
      permissions: user.permissions
    };

    this.sessions.set(session.id, session);
    this.currentUser = user;
    this.currentSession = session;

    // Update last login
    user.lastLogin = new Date();
    this.saveUsers();

    this.logAudit('login', 'system', undefined, true);
    return true;
  }

  logout(): void {
    if (this.currentSession) {
      this.currentSession.active = false;
      this.logAudit('logout', 'system', undefined, true);
    }
    this.currentUser = null;
    this.currentSession = null;
  }

  isAuthenticated(): boolean {
    return this.currentUser !== null && this.currentSession !== null;
  }

  getCurrentUser(): User | null {
    return this.currentUser;
  }

  getCurrentSession(): Session | null {
    return this.currentSession;
  }

  checkPermission(resource: Permission['resource'], action: Permission['action'], resourceId?: string): boolean {
    if (!this.currentUser) return false;

    // Admins have all permissions
    if (this.currentUser.role === 'admin') return true;

    return this.hasPermission(this.currentUser, resource, action, resourceId);
  }

  // User management (admin only)
  createUser(username: string, password: string, role: 'admin' | 'operator' | 'user', permissions: Permission[]): boolean {
    if (!this.checkPermission('user', 'admin')) {
      this.logAudit('create_user', 'user', undefined, false, { reason: 'insufficient permissions' });
      return false;
    }

    if (this.users.has(username)) {
      this.logAudit('create_user', 'user', undefined, false, { username, reason: 'user exists' });
      return false;
    }

    const user: User = {
      id: crypto.randomBytes(8).toString('hex'),
      username,
      role,
      hashedPassword: this.hashPassword(password),
      salt: crypto.randomBytes(16).toString('hex'),
      permissions,
      created: new Date(),
      active: true
    };

    this.users.set(user.id, user);
    this.saveUsers();

    this.logAudit('create_user', 'user', user.id, true, { username, role });
    return true;
  }

  deleteUser(userId: string): boolean {
    if (!this.checkPermission('user', 'admin')) {
      this.logAudit('delete_user', 'user', userId, false, { reason: 'insufficient permissions' });
      return false;
    }

    if (!this.users.has(userId)) {
      this.logAudit('delete_user', 'user', userId, false, { reason: 'user not found' });
      return false;
    }

    // Prevent deleting self
    if (this.currentUser?.id === userId) {
      this.logAudit('delete_user', 'user', userId, false, { reason: 'cannot delete self' });
      return false;
    }

    this.users.delete(userId);
    this.saveUsers();

    this.logAudit('delete_user', 'user', userId, true);
    return true;
  }

  listUsers(): User[] {
    if (!this.checkPermission('user', 'read')) {
      this.logAudit('list_users', 'user', undefined, false, { reason: 'insufficient permissions' });
      return [];
    }

    this.logAudit('list_users', 'user', undefined, true);
    return Array.from(this.users.values()).map(user => ({
      ...user,
      hashedPassword: '[REDACTED]',
      salt: '[REDACTED]'
    }));
  }

  // Port access control
  canAccessPort(portPath: string): boolean {
    if (!this.checkPermission('port', 'read')) return false;

    // Check for specific port permission
    const hasGeneralPortAccess = this.hasPermission(this.currentUser!, 'port', 'read');
    const hasSpecificPortAccess = this.hasPermission(this.currentUser!, 'port', 'read', portPath);

    return hasGeneralPortAccess || hasSpecificPortAccess;
  }

  canWritePort(portPath: string): boolean {
    if (!this.checkPermission('port', 'write')) return false;

    const hasGeneralPortAccess = this.hasPermission(this.currentUser!, 'port', 'write');
    const hasSpecificPortAccess = this.hasPermission(this.currentUser!, 'port', 'write', portPath);

    return hasGeneralPortAccess || hasSpecificPortAccess;
  }

  // Audit logging
  getAuditLogs(limit: number = 50): AuditLog[] {
    if (!this.checkPermission('system', 'read')) return [];

    return this.auditLogs.slice(-limit);
  }

  // Session management
  listSessions(): Session[] {
    if (!this.checkPermission('system', 'read')) return [];

    return Array.from(this.sessions.values());
  }

  killSession(sessionId: string): boolean {
    if (!this.checkPermission('system', 'admin')) return false;

    const session = this.sessions.get(sessionId);
    if (session) {
      session.active = false;
      this.logAudit('kill_session', 'system', sessionId, true);
      return true;
    }

    return false;
  }
}

// Export singleton instance
export const securityManager = new SecurityManager();

// Helper functions for CLI
export function requireAuth(): boolean {
  if (!securityManager.isAuthenticated()) {
    console.log('❌ Authentication required. Please login first.');
    console.log('   Use: login <username> <password>');
    return false;
  }
  return true;
}

export function requirePermission(resource: Permission['resource'], action: Permission['action'], resourceId?: string): boolean {
  if (!securityManager.checkPermission(resource, action, resourceId)) {
    console.log(`❌ Insufficient permissions for ${resource}:${action}`);
    securityManager.logAudit(`access_denied`, resource, resourceId, false, { action });
    return false;
  }
  return true;
}
