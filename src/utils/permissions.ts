import type { ActiveTab, ApprovedFarmRole } from '../types/agro';

export interface FarmPermissions {
  effectiveRole: ApprovedFarmRole;
  allowedTabs: ActiveTab[];
  canManageAccess: boolean;
  canViewFinancial: boolean;
  canManagePlots: boolean;
  canLogApplications: boolean;
  canManageInventory: boolean;
  canUseQuickMovement: boolean;
  canOperateMachinery: boolean;
  canCreateMachinery: boolean;
  canLogHarvest: boolean;
}

export interface RoleCapabilitySummary {
  role: Exclude<ApprovedFarmRole, 'Pendente'>;
  summary: string;
}

export const ROLE_CAPABILITY_SUMMARIES: RoleCapabilitySummary[] = [
  {
    role: 'Gestor',
    summary:
      'Acesso total: cadastros, aprovações de acesso, talhões, estoque, compras, frota, colheitas e relatórios financeiros.',
  },
  {
    role: 'Almoxarife',
    summary:
      'Lançamentos de produtos (entradas, saídas, abastecimentos), cadastro de insumos, limites mínimos, fornecedores, compras e relatórios.',
  },
  {
    role: 'Operador de Máquinas',
    summary:
      'Lançamento de aplicações em campo, apontamento de horas/diesel, status e revisões da frota e registro de colheitas.',
  },
  {
    role: 'Engenheiro Agrônomo',
    summary:
      'Mapeamento de talhões e zonas VRA, prescrição/lançamento de aplicações, registro de colheitas e consulta a estoque, frota e financeiro.',
  },
  {
    role: 'Consultor',
    summary:
      'Visualização completa de indicadores, mapas, estoque, frota, produtividade e exportação de relatórios financeiros (somente leitura).',
  },
];

export function getFarmPermissions(
  role?: ApprovedFarmRole | null,
  isGestor = false
): FarmPermissions {
  const effectiveRole: ApprovedFarmRole = isGestor ? 'Gestor' : role || 'Pendente';

  switch (effectiveRole) {
    case 'Gestor':
      return {
        effectiveRole: 'Gestor',
        allowedTabs: [
          'overview',
          'map',
          'inventory',
          'machinery',
          'productivity',
          'financial',
          'access',
        ],
        canManageAccess: true,
        canViewFinancial: true,
        canManagePlots: true,
        canLogApplications: true,
        canManageInventory: true,
        canUseQuickMovement: true,
        canOperateMachinery: true,
        canCreateMachinery: true,
        canLogHarvest: true,
      };

    case 'Almoxarife':
      return {
        effectiveRole: 'Almoxarife',
        allowedTabs: ['overview', 'inventory', 'financial'],
        canManageAccess: false,
        canViewFinancial: true,
        canManagePlots: false,
        canLogApplications: false,
        canManageInventory: true,
        canUseQuickMovement: true,
        canOperateMachinery: false,
        canCreateMachinery: false,
        canLogHarvest: false,
      };

    case 'Operador de Máquinas':
      return {
        effectiveRole: 'Operador de Máquinas',
        allowedTabs: ['overview', 'map', 'machinery', 'productivity'],
        canManageAccess: false,
        canViewFinancial: false,
        canManagePlots: false,
        canLogApplications: true,
        canManageInventory: false,
        canUseQuickMovement: false,
        canOperateMachinery: true,
        canCreateMachinery: false,
        canLogHarvest: true,
      };

    case 'Engenheiro Agrônomo':
      return {
        effectiveRole: 'Engenheiro Agrônomo',
        allowedTabs: [
          'overview',
          'map',
          'inventory',
          'machinery',
          'productivity',
          'financial',
        ],
        canManageAccess: false,
        canViewFinancial: true,
        canManagePlots: true,
        canLogApplications: true,
        canManageInventory: false,
        canUseQuickMovement: false,
        canOperateMachinery: false,
        canCreateMachinery: false,
        canLogHarvest: true,
      };

    case 'Consultor':
      return {
        effectiveRole: 'Consultor',
        allowedTabs: [
          'overview',
          'map',
          'inventory',
          'machinery',
          'productivity',
          'financial',
        ],
        canManageAccess: false,
        canViewFinancial: true,
        canManagePlots: false,
        canLogApplications: false,
        canManageInventory: false,
        canUseQuickMovement: false,
        canOperateMachinery: false,
        canCreateMachinery: false,
        canLogHarvest: false,
      };

    default:
      return {
        effectiveRole: 'Pendente',
        allowedTabs: ['overview'],
        canManageAccess: false,
        canViewFinancial: false,
        canManagePlots: false,
        canLogApplications: false,
        canManageInventory: false,
        canUseQuickMovement: false,
        canOperateMachinery: false,
        canCreateMachinery: false,
        canLogHarvest: false,
      };
  }
}

export function isEndpointAllowedForRole(
  pathname: string,
  method: string,
  permissions: FarmPermissions
): boolean {
  const m = method.toUpperCase();

  if (
    pathname === '/api/health' ||
    pathname === '/api/maps-config' ||
    pathname === '/api/weather' ||
    pathname === '/api/state' ||
    pathname === '/api/stream-ticket' ||
    pathname === '/api/stream'
  ) {
    return permissions.effectiveRole !== 'Pendente';
  }

  if (pathname === '/api/access/sync') {
    return permissions.canManageAccess;
  }

  if (pathname === '/api/plots' || /^\/api\/plots\/[^/]+$/.test(pathname)) {
    return m === 'GET' ? permissions.effectiveRole !== 'Pendente' : permissions.canManagePlots;
  }

  if (pathname === '/api/applications' && m === 'POST') {
    return permissions.canLogApplications;
  }

  if (
    pathname === '/api/inventory' ||
    pathname === '/api/inventory/thresholds' ||
    /^\/api\/inventory\/[^/]+$/.test(pathname) ||
    pathname === '/api/movements' ||
    pathname === '/api/notifications/read-all' ||
    /^\/api\/notifications\/[^/]+\/read$/.test(pathname) ||
    pathname === '/api/suppliers' ||
    /^\/api\/suppliers\/[^/]+$/.test(pathname) ||
    pathname === '/api/purchase-orders' ||
    /^\/api\/purchase-orders\/[^/]+$/.test(pathname) ||
    /^\/api\/purchase-orders\/[^/]+\/receive$/.test(pathname)
  ) {
    return permissions.canManageInventory;
  }

  if (pathname === '/api/machines' && m === 'POST') {
    return permissions.canCreateMachinery;
  }

  if (/^\/api\/machines\/[^/]+\/(log|status|service)$/.test(pathname)) {
    return permissions.canOperateMachinery;
  }

  if (pathname === '/api/harvests' && m === 'POST') {
    return permissions.canLogHarvest;
  }

  return false;
}
