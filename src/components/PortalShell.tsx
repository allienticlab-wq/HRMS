import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  FileSpreadsheet,
  FolderLock,
  Home,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Receipt,
  Settings,
  Shield,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { isAdminPortalRole, ROLE_LABELS } from '../lib/rbac';
import { PWAInstallButton } from './PWAInstallButton';
import { ThemeToggleSwitch } from './ThemeToggleSwitch';
import { AdminDashboardView } from './modules/AdminDashboardView';
import { EmployeeDashboardView } from './modules/EmployeeDashboardView';
import { EmployeesModule, OffboardingModule, OnboardingModule, OrganizationModule } from './modules/PeopleModules';
import { AttendanceModule, DocumentsModule, ExpensesModule, LeavesModule } from './modules/OperationsModules';
import { CommunicationModule, PerformanceModule, TasksModule } from './modules/TalentCommModules';
import {
  AuditLogsModule,
  PayrollZohoModule,
  ReportsModule,
  SecurityMfaModule,
  SystemSettingsModule,
  UsersRolesModule,
} from './modules/PayrollGovernanceModules';

export type PortalVariant = 'admin' | 'employee';

interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  module?: string;
}

const PORTAL_NAV: Record<PortalVariant, NavItem[]> = {
  admin: [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
    { id: 'employees', label: 'Employees', icon: Users, module: 'employees' },
    { id: 'onboarding', label: 'Onboarding', icon: UserCheck, module: 'onboarding' },
    { id: 'offboarding', label: 'Offboarding', icon: UserMinus, module: 'offboarding' },
    { id: 'organization', label: 'Org & Shifts', icon: Building2, module: 'organization' },
    { id: 'attendance', label: 'Attendance', icon: Clock, module: 'attendance' },
    { id: 'leaves', label: 'Leaves & Holidays', icon: CalendarDays, module: 'leaves' },
    { id: 'zoho_payroll', label: 'Payroll & Zoho', icon: CreditCard, module: 'payroll' },
    { id: 'expenses', label: 'Expenses', icon: Receipt, module: 'expenses' },
    { id: 'documents', label: 'Documents', icon: FolderLock, module: 'documents' },
    { id: 'performance', label: 'Performance', icon: TrendingUp, module: 'performance' },
    { id: 'tasks', label: 'Tasks & Projects', icon: CheckSquare, module: 'tasks' },
    { id: 'communication', label: 'Comms & Tickets', icon: Megaphone, module: 'communication' },
    { id: 'reports', label: 'Reports', icon: FileSpreadsheet, module: 'reports' },
    { id: 'users_roles', label: 'Users & RBAC', icon: Shield, module: 'users_roles' },
    { id: 'audit_logs', label: 'Audit Logs', icon: BarChart3, module: 'audit_logs' },
    { id: 'settings', label: 'Integrations & Whitelabel', icon: Settings, module: 'settings' },
    { id: 'security', label: 'My MFA & Security', icon: ShieldCheck },
  ],
  employee: [
    { id: 'emp_home', label: 'Home', icon: Home },
    { id: 'attendance', label: 'Attendance', icon: Clock },
    { id: 'leaves', label: 'Leaves', icon: CalendarDays },
    { id: 'payroll', label: 'Payslips', icon: CreditCard },
    { id: 'expenses', label: 'Expenses', icon: Receipt },
    { id: 'documents', label: 'Documents', icon: FolderLock },
    { id: 'tasks', label: 'Tasks', icon: CheckSquare },
    { id: 'performance', label: 'Reviews & Learning', icon: TrendingUp },
    { id: 'communication', label: 'Notices & Helpdesk', icon: Megaphone },
    { id: 'offboarding', label: 'Resignation', icon: UserMinus },
    { id: 'profile', label: 'My Profile', icon: Users },
    { id: 'security', label: 'Password & MFA', icon: ShieldCheck },
  ],
};

const PORTAL_DEFAULT_TAB: Record<PortalVariant, string> = {
  admin: 'dashboard',
  employee: 'emp_home',
};

const PORTAL_TITLE: Record<PortalVariant, string> = {
  admin: 'Admin Portal',
  employee: 'Employee Portal',
};

export const PortalShell: React.FC<{ variant: PortalVariant }> = ({ variant }) => {
  const { user, whitelabel, signOut, hasPermission, apiFetch } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<string>(PORTAL_DEFAULT_TAB[variant]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<Array<{ id: number; title: string; message: string; isRead: boolean; createdAt: string }>>([]);

  useEffect(() => {
    setActiveTab(PORTAL_DEFAULT_TAB[variant]);
  }, [variant, location.pathname]);

  const navItems = PORTAL_NAV[variant].filter(
    (item) => !item.module || hasPermission(item.module, 'canView') || variant === 'employee'
  );

  const loadNotifications = async () => {
    try {
      const list = await apiFetch<typeof notifications>('/api/notifications');
      setNotifications(list);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadNotifications();
  }, []);

  const markAllRead = async () => {
    await apiFetch('/api/notifications/mark-read', { method: 'POST' });
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const renderContent = () => {
    switch (activeTab) {
      case 'dashboard':
        return <AdminDashboardView onNavigate={setActiveTab} />;
      case 'emp_home':
        return <EmployeeDashboardView onNavigate={setActiveTab} />;
      case 'employees':
      case 'profile':
        return <EmployeesModule />;
      case 'onboarding':
        return <OnboardingModule />;
      case 'offboarding':
        return <OffboardingModule />;
      case 'organization':
        return <OrganizationModule />;
      case 'attendance':
        return <AttendanceModule />;
      case 'leaves':
        return <LeavesModule />;
      case 'payroll':
      case 'zoho_payroll':
        return <PayrollZohoModule />;
      case 'expenses':
        return <ExpensesModule />;
      case 'documents':
        return <DocumentsModule />;
      case 'performance':
        return <PerformanceModule />;
      case 'tasks':
        return <TasksModule />;
      case 'communication':
        return <CommunicationModule />;
      case 'reports':
        return <ReportsModule />;
      case 'users_roles':
        return <UsersRolesModule />;
      case 'audit_logs':
        return <AuditLogsModule />;
      case 'settings':
        return <SystemSettingsModule />;
      case 'security':
        return <SecurityMfaModule />;
      default:
        return variant === 'employee' ? (
          <EmployeeDashboardView onNavigate={setActiveTab} />
        ) : (
          <AdminDashboardView onNavigate={setActiveTab} />
        );
    }
  };

  const currentLabel = navItems.find((n) => n.id === activeTab)?.label || PORTAL_TITLE[variant];

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden md:flex flex-col shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 transition-all duration-150 ${
          sidebarCollapsed ? 'w-[68px]' : 'w-60'
        }`}
      >
        <div className="h-14 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          {!sidebarCollapsed && (
            <Link to="/" className="flex items-center gap-2 min-w-0">
              <img
                src={whitelabel.logoUrl || '/icon.svg'}
                alt={whitelabel.brandName}
                className="w-6 h-6 rounded object-contain shrink-0"
              />
              <span className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-white truncate">
                {whitelabel.brandName}
              </span>
            </Link>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        {/* Strict 2-Portal Switcher (Admin Portal & Employee Portal only) */}
        {!sidebarCollapsed && user && isAdminPortalRole(user.role) && (
          <div className="px-3 pt-3 pb-2 border-b border-slate-100 dark:border-slate-800">
            <div className="text-[11px] font-medium text-slate-400 px-1 mb-1.5">Portal</div>
            <div className="grid grid-cols-2 gap-1 text-[11px]">
              <button
                type="button"
                onClick={() => navigate('/admin')}
                className={`px-2 py-1.5 rounded-md text-center font-medium cursor-pointer transition-colors ${
                  variant === 'admin'
                    ? 'bg-[var(--brand-primary)] text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Admin
              </button>
              <button
                type="button"
                onClick={() => navigate('/employee')}
                className={`px-2 py-1.5 rounded-md text-center font-medium cursor-pointer transition-colors ${
                  variant === 'employee'
                    ? 'bg-[var(--brand-primary)] text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Employee
              </button>
            </div>
          </div>
        )}

        <nav className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[var(--brand-primary)] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          {!sidebarCollapsed && user && (
            <div className="px-2">
              <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{user.fullName}</div>
              <div className="text-[11px] text-slate-500 truncate">{ROLE_LABELS[user.role]}</div>
            </div>
          )}
          <button
            type="button"
            onClick={signOut}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-[52px] md:h-14 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400 truncate">
              <span className="hidden sm:inline">{PORTAL_TITLE[variant]} / </span>
              <span className="text-slate-900 dark:text-white font-semibold">{currentLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />

            <Link
              to="/api-docs"
              className="hidden lg:inline-flex items-center px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              API Docs
            </Link>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                aria-label="Notifications"
                className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 text-[10px] font-mono font-bold text-[var(--brand-primary)]">
                    {unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg p-4 z-50">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">Notifications</span>
                    <button type="button" onClick={markAllRead} className="text-[11px] text-[var(--brand-primary)] hover:underline cursor-pointer">
                      Mark all read
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto text-xs">
                    {notifications.length === 0 ? (
                      <div className="py-4 text-slate-400 text-center">You are all caught up.</div>
                    ) : (
                      notifications.map((n) => (
                        <div key={n.id} className="py-2.5">
                          <div className="font-medium text-slate-800 dark:text-slate-200">{n.title}</div>
                          <div className="text-slate-500 mt-0.5">{n.message}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <ThemeToggleSwitch />
          </div>
        </header>

        <main className={`flex-1 max-w-7xl w-full mx-auto px-4 lg:px-8 py-6 ${variant === 'employee' ? 'pb-24 md:pb-10' : 'pb-10'}`}>
          {renderContent()}
        </main>
      </div>

      {/* Mobile Slide-Over Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-72 max-w-[85vw] bg-white dark:bg-slate-900 h-full flex flex-col border-r border-slate-200 dark:border-slate-800">
            <div className="h-14 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <img src={whitelabel.logoUrl || '/icon.svg'} alt={whitelabel.brandName} className="w-6 h-6 rounded object-contain" />
                <span className="font-display font-bold text-sm text-slate-900 dark:text-white truncate">{whitelabel.brandName}</span>
              </div>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-2 text-slate-500">
                <X className="w-5 h-5" />
              </button>
            </div>
            {user && isAdminPortalRole(user.role) && (
              <div className="p-3 border-b border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigate('/admin');
                    setMobileMenuOpen(false);
                  }}
                  className={`py-2 rounded-lg text-xs font-medium ${variant === 'admin' ? 'bg-[var(--brand-primary)] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'}`}
                >
                  Admin Portal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigate('/employee');
                    setMobileMenuOpen(false);
                  }}
                  className={`py-2 rounded-lg text-xs font-medium ${variant === 'employee' ? 'bg-[var(--brand-primary)] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'}`}
                >
                  Employee Portal
                </button>
              </div>
            )}
            <div className="flex-1 overflow-y-auto p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full min-h-[44px] flex items-center gap-3 px-3 rounded-lg text-sm font-medium ${
                      activeTab === item.id ? 'bg-[var(--brand-primary)] text-white' : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between px-3 py-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Appearance</span>
                <ThemeToggleSwitch showLabel />
              </div>
              <button
                type="button"
                onClick={signOut}
                className="w-full min-h-[44px] flex items-center gap-2 px-3 rounded-lg text-sm font-medium text-red-600"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Native Bottom Tab Navigation for Employee Portal */}
      {variant === 'employee' && (
        <nav
          aria-label="Employee mobile navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
        >
          <div className="grid grid-cols-5 h-14 items-center">
            {[
              { id: 'emp_home', label: 'Home', icon: Home },
              { id: 'attendance', label: 'Clock', icon: Clock },
              { id: 'leaves', label: 'Leave', icon: CalendarDays },
              { id: 'payroll', label: 'Pay', icon: CreditCard },
              { id: 'expenses', label: 'Claims', icon: Receipt },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex flex-col items-center justify-center min-h-[44px] text-[10px] font-medium ${
                    active ? 'text-[var(--brand-primary)]' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="mt-0.5">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
};
