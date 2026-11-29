import type { Auth } from 'firebase/auth';
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import type {
  AccessRequest,
  ApplicationOrder,
  DailyWeatherSlot,
  FarmState,
  FarmWeatherForecast,
  FieldPlot,
  HarvestRecord,
  HourlyWeatherSlot,
  InventoryItem,
  Machine,
  MachineStatus,
  PurchaseOrder,
  PurchaseOrderStatus,
  SprayWindowStatus,
  StockMovement,
  StockNotification,
  Supplier,
  WeatherConditionType,
} from '../types/agro';
import {
  getFarmPermissions,
  isEndpointAllowedForRole,
  type FarmPermissions,
} from './permissions';
import {
  DEFAULT_FARM_CENTER,
  calculateGeoPolygonAreaHa,
  calculatePolygonAreaHa,
  generateVariableRateZones,
  geoPointsToSvg,
  getGeoPolygonCentroid,
  svgPointsToGeo,
} from './geometry';

const WORKSPACE_COLLECTION = 'farmState';
const WORKSPACE_DOC_ID = 'main';
const CLOUD_MANAGER_EMAIL = 'joseluisblaskowskitavares@gmail.com';

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return value;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

async function resolveCloudUserPermissions(db: Firestore, auth: Auth): Promise<FarmPermissions> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    return getFarmPermissions('Pendente', false);
  }
  const email = (user.email || '').trim().toLowerCase();
  if (email === CLOUD_MANAGER_EMAIL) {
    return getFarmPermissions('Gestor', true);
  }
  const snap = await getDoc(doc(db, 'accessRequests', user.uid));
  if (!snap.exists()) {
    return getFarmPermissions('Pendente', false);
  }
  const record = snap.data() as AccessRequest;
  if (record.status !== 'approved') {
    return getFarmPermissions('Pendente', false);
  }
  return getFarmPermissions(record.approvedRole, false);
}

function ensurePlotGeoCoordinates(plots: FieldPlot[]) {
  for (const plot of plots) {
    if (!Array.isArray(plot.geoPolygon) || plot.geoPolygon.length < 3) {
      plot.geoPolygon = svgPointsToGeo(plot.polygon || []);
    }
    if (!Array.isArray(plot.polygon) || plot.polygon.length < 3) {
      plot.polygon = geoPointsToSvg(plot.geoPolygon);
    }
    if (Array.isArray(plot.zones) && plot.zones.length > 0) {
      const missingZoneGeo = plot.zones.some(
        (z) => !Array.isArray(z.geoPolygon) || z.geoPolygon.length < 3
      );
      if (missingZoneGeo) {
        plot.zones = generateVariableRateZones(
          plot.id,
          plot.polygon,
          plot.areaHa,
          plot.geoPolygon
        );
      }
    }
  }
}

function syncStockAlerts(targetState: FarmState) {
  if (!Array.isArray(targetState.notifications)) {
    targetState.notifications = [];
  }
  const nowIso = new Date().toISOString();

  for (const item of targetState.inventory) {
    const enabled = item.alertEnabled !== false;
    const atOrBelow = item.stock <= item.minStock;

    if (!enabled || !atOrBelow) {
      for (const notif of targetState.notifications) {
        if (notif.itemId === item.id && !notif.read) {
          notif.read = true;
        }
      }
      continue;
    }

    const severity: StockNotification['severity'] =
      item.stock <= item.minStock * 0.6 ? 'critical' : 'warning';

    const existingUnread = targetState.notifications.find(
      (n) => n.itemId === item.id && !n.read
    );

    if (existingUnread) {
      existingUnread.currentStock = item.stock;
      existingUnread.minStock = item.minStock;
      existingUnread.severity = severity;
      existingUnread.message = `${item.name} atingiu ${item.stock} ${item.unit} (limite mínimo: ${item.minStock} ${item.unit}).`;
    } else {
      targetState.notifications.unshift({
        id: `notif-${item.id}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        itemId: item.id,
        itemName: item.name,
        unit: item.unit,
        currentStock: item.stock,
        minStock: item.minStock,
        severity,
        createdAt: nowIso,
        read: false,
        message: `${item.name} atingiu ${item.stock} ${item.unit} (limite mínimo: ${item.minStock} ${item.unit}).`,
      });
    }
  }

  if (targetState.notifications.length > 40) {
    targetState.notifications = targetState.notifications.slice(0, 40);
  }
}

export function buildInitialFarmState(): FarmState {
  const now = Date.now();
  const hoursAgo = (h: number) => new Date(now - h * 3600 * 1000).toISOString();

  const state: FarmState = {
    farmName: 'Fazenda Santa Helena',
    season: 'Safra 2026/27',
    lastUpdated: new Date(now).toISOString(),
    plots: [
      {
        id: 'plot-t1',
        code: 'T-01',
        name: 'Talhão Norte · Chapadão',
        crop: 'Soja',
        variety: 'Brasmax Fibra IPRO',
        areaHa: 68.4,
        polygon: [
          { x: 65, y: 45 },
          { x: 315, y: 38 },
          { x: 268, y: 205 },
          { x: 48, y: 185 },
        ],
        soilPh: 6.1,
        moisturePct: 21.4,
        targetYieldScHa: 72,
        status: 'Em Cultivo',
        lastApplication: 'Glifosato 480 SL · 2,5 L/ha',
        zones: [
          {
            id: 'plot-t1-z1',
            name: 'Zona A · Baixada Fértil',
            rateMultiplier: 0.85,
            label: 'Dose Reduzida',
            areaHa: 22.0,
            color: '#16A34A',
            polygon: [
              { x: 48, y: 38 },
              { x: 142, y: 38 },
              { x: 142, y: 205 },
              { x: 48, y: 205 },
            ],
          },
          {
            id: 'plot-t1-z2',
            name: 'Zona B · Platô Central',
            rateMultiplier: 1.0,
            label: 'Taxa Padrão',
            areaHa: 26.4,
            color: '#CA8A04',
            polygon: [
              { x: 142, y: 38 },
              { x: 235, y: 38 },
              { x: 235, y: 205 },
              { x: 142, y: 205 },
            ],
          },
          {
            id: 'plot-t1-z3',
            name: 'Zona C · Cabeceira Arenosa',
            rateMultiplier: 1.25,
            label: 'Reforço',
            areaHa: 20.0,
            color: '#DC2626',
            polygon: [
              { x: 235, y: 38 },
              { x: 315, y: 38 },
              { x: 315, y: 205 },
              { x: 235, y: 205 },
            ],
          },
        ],
      },
      {
        id: 'plot-t2',
        code: 'T-02',
        name: 'Talhão Central · Curva Nível',
        crop: 'Soja',
        variety: 'TMG 2383 IPRO',
        areaHa: 54.2,
        polygon: [
          { x: 272, y: 218 },
          { x: 492, y: 228 },
          { x: 465, y: 405 },
          { x: 235, y: 365 },
        ],
        soilPh: 5.8,
        moisturePct: 19.8,
        targetYieldScHa: 68,
        status: 'Aplicação Pendente',
        lastApplication: 'NPK 08-28-16 · 320 kg/ha',
        zones: [
          {
            id: 'plot-t2-z1',
            name: 'Zona A · Alta Fertilidade',
            rateMultiplier: 0.9,
            label: 'Dose Reduzida',
            areaHa: 18.2,
            color: '#16A34A',
            polygon: [
              { x: 235, y: 218 },
              { x: 325, y: 218 },
              { x: 325, y: 405 },
              { x: 235, y: 405 },
            ],
          },
          {
            id: 'plot-t2-z2',
            name: 'Zona B · Padrão',
            rateMultiplier: 1.0,
            label: 'Taxa Padrão',
            areaHa: 21.0,
            color: '#CA8A04',
            polygon: [
              { x: 325, y: 218 },
              { x: 412, y: 218 },
              { x: 412, y: 405 },
              { x: 325, y: 405 },
            ],
          },
          {
            id: 'plot-t2-z3',
            name: 'Zona C · Reforço K2O',
            rateMultiplier: 1.2,
            label: 'Reforço',
            areaHa: 15.0,
            color: '#DC2626',
            polygon: [
              { x: 412, y: 218 },
              { x: 492, y: 218 },
              { x: 492, y: 405 },
              { x: 412, y: 405 },
            ],
          },
        ],
      },
      {
        id: 'plot-t3',
        code: 'T-03',
        name: 'Talhão Leste · Retângulo Alto',
        crop: 'Milho',
        variety: 'Agroceres AG 8700 PRO3',
        areaHa: 62.0,
        polygon: [
          { x: 755, y: 42 },
          { x: 960, y: 42 },
          { x: 958, y: 215 },
          { x: 752, y: 212 },
        ],
        soilPh: 6.2,
        moisturePct: 17.5,
        targetYieldScHa: 145,
        status: 'Em Cultivo',
        lastApplication: 'Ureia Protegida · 180 kg/ha',
        zones: [],
      },
      {
        id: 'plot-t4',
        code: 'T-04',
        name: 'Talhão Sudoeste · Barreiro',
        crop: 'Algodão',
        variety: 'FM 985 GLTP',
        areaHa: 48.6,
        polygon: [
          { x: 42, y: 268 },
          { x: 218, y: 298 },
          { x: 185, y: 515 },
          { x: 30, y: 488 },
        ],
        soilPh: 6.0,
        moisturePct: 18.2,
        targetYieldScHa: 295,
        status: 'Em Cultivo',
        lastApplication: 'Azoxistrobina + Ciproconazol · 0,4 L/ha',
        zones: [],
      },
      {
        id: 'plot-t5',
        code: 'T-05',
        name: 'Talhão Sudeste · Terra Roxa',
        crop: 'Milho',
        variety: 'Pioneer P3707 VYH',
        areaHa: 51.5,
        polygon: [
          { x: 765, y: 228 },
          { x: 958, y: 230 },
          { x: 952, y: 392 },
          { x: 762, y: 388 },
        ],
        soilPh: 6.3,
        moisturePct: 14.2,
        targetYieldScHa: 138,
        status: 'Colhido',
        lastApplication: 'Dessecação Pré-Colheita · 1,5 L/ha',
        zones: [],
      },
    ],
    inventory: [
      {
        id: 'inv-1',
        name: 'Glifosato 480 SL',
        activeIngredient: 'Glifosato Sal Isopropilamina',
        category: 'Defensivos',
        unit: 'L',
        batch: 'LT-2608-A',
        stock: 640,
        minStock: 250,
        unitCost: 34.5,
        warehouse: 'Galpão Defensivos A',
        updatedAt: hoursAgo(4),
      },
      {
        id: 'inv-2',
        name: 'NPK 08-28-16 + Zn',
        activeIngredient: 'Fósforo / Potássio / Nitrogênio',
        category: 'Fertilizantes',
        unit: 'kg',
        batch: 'FT-9941',
        stock: 18500,
        minStock: 10000,
        unitCost: 4.15,
        warehouse: 'Barracão Granel 1',
        updatedAt: hoursAgo(9),
      },
      {
        id: 'inv-3',
        name: 'Ureia Protegida 45% N',
        activeIngredient: 'Nitrogênio + NBPT',
        category: 'Fertilizantes',
        unit: 'kg',
        batch: 'UR-4410',
        stock: 6200,
        minStock: 8000,
        unitCost: 3.8,
        warehouse: 'Barracão Granel 1',
        updatedAt: hoursAgo(12),
      },
      {
        id: 'inv-4',
        name: 'Fungicida Azoxistrobina Duo',
        activeIngredient: 'Azoxistrobina + Ciproconazol',
        category: 'Defensivos',
        unit: 'L',
        batch: 'FG-1129',
        stock: 92,
        minStock: 120,
        unitCost: 185.0,
        warehouse: 'Galpão Defensivos A',
        updatedAt: hoursAgo(18),
      },
      {
        id: 'inv-5',
        name: 'Semente Soja Brasmax Fibra',
        activeIngredient: 'Tratamento TSI Industrial (60 mil sem/sc)',
        category: 'Sementes',
        unit: 'sc',
        batch: 'SM-7704',
        stock: 145,
        minStock: 60,
        unitCost: 620.0,
        warehouse: 'Câmara Fria Sementes',
        updatedAt: hoursAgo(36),
      },
      {
        id: 'inv-6',
        name: 'Óleo Diesel S10 Aditivado',
        activeIngredient: 'Combustível Agrícola',
        category: 'Combustível',
        unit: 'L',
        batch: 'DS-0926',
        stock: 4850,
        minStock: 3000,
        unitCost: 6.12,
        warehouse: 'Tanque Central 15.000 L',
        updatedAt: hoursAgo(2),
      },
    ],
    machines: [
      {
        id: 'mac-1',
        name: 'Pulverizador Uniport 3030',
        brandModel: 'Jacto Uniport 3030 · Barra 32m',
        type: 'Pulverizador',
        code: 'MQ-01',
        status: 'Em Operação',
        hourMeter: 1842.5,
        nextServiceHours: 2000,
        fuelRateLh: 28.5,
        assignedPlotId: 'plot-t1',
        assignedPlotName: 'Talhão Norte · Chapadão',
        operator: 'Carlos Eduardo',
      },
      {
        id: 'mac-2',
        name: 'Trator John Deere 8R 370',
        brandModel: 'John Deere 8R 370 · 370 cv',
        type: 'Trator',
        code: 'MQ-02',
        status: 'Disponível',
        hourMeter: 3120.0,
        nextServiceHours: 3250,
        fuelRateLh: 42.0,
        assignedPlotId: 'plot-t2',
        assignedPlotName: 'Talhão Central · Curva Nível',
        operator: 'Marcos Vinícius',
      },
      {
        id: 'mac-3',
        name: 'Colhedora Axial-Flow 8250',
        brandModel: 'Case IH Axial-Flow 8250 · 45 pés',
        type: 'Colhedora',
        code: 'MQ-03',
        status: 'Em Operação',
        hourMeter: 965.4,
        nextServiceHours: 1000,
        fuelRateLh: 58.0,
        assignedPlotId: 'plot-t5',
        assignedPlotName: 'Talhão Sudeste · Terra Roxa',
        operator: 'Roberto Silva',
      },
      {
        id: 'mac-4',
        name: 'Plantadeira Stara Princesa',
        brandModel: 'Stara Princesa 18 Linhas',
        type: 'Plantadeira',
        code: 'MQ-04',
        status: 'Manutenção',
        hourMeter: 640.0,
        nextServiceHours: 650,
        fuelRateLh: 0,
        operator: 'Equipe Oficina',
      },
    ],
    movements: [
      {
        id: 'mov-1',
        timestamp: hoursAgo(2),
        type: 'Abastecimento',
        itemId: 'inv-6',
        itemName: 'Óleo Diesel S10 Aditivado',
        unit: 'L',
        quantity: 320,
        machineId: 'mac-3',
        machineName: 'Pulverizador Uniport 3030',
        plotId: 'plot-t1',
        plotName: 'Talhão Norte · Chapadão',
        operator: 'Carlos Eduardo',
        notes: 'Abastecimento de turno manhã via comboio',
        totalCost: 320 * 6.12,
      },
      {
        id: 'mov-2',
        timestamp: hoursAgo(4),
        type: 'Aplicação',
        itemId: 'inv-1',
        itemName: 'Glifosato 480 SL',
        unit: 'L',
        quantity: 171,
        plotId: 'plot-t1',
        plotName: 'Talhão Norte · Chapadão',
        machineId: 'mac-1',
        machineName: 'Pulverizador Uniport 3030',
        operator: 'Carlos Eduardo',
        notes: 'Aplicação pós-emergente taxa variável',
        totalCost: 171 * 34.5,
      },
      {
        id: 'mov-3',
        timestamp: hoursAgo(12),
        type: 'Aplicação',
        itemId: 'inv-3',
        itemName: 'Ureia Protegida 45% N',
        unit: 'kg',
        quantity: 11160,
        plotId: 'plot-t3',
        plotName: 'Talhão Leste · Retângulo Alto',
        machineId: 'mac-2',
        machineName: 'Trator John Deere 8R 370',
        operator: 'Marcos Vinícius',
        notes: 'Cobertura nitrogenada V4 no milho',
        totalCost: 11160 * 3.8,
      },
      {
        id: 'mov-4',
        timestamp: hoursAgo(26),
        type: 'Entrada',
        itemId: 'inv-2',
        itemName: 'NPK 08-28-16 + Zn',
        unit: 'kg',
        quantity: 24000,
        operator: 'Almoxarifado Central',
        notes: 'Recebimento NF 48291 · Coopavel Insumos',
        totalCost: 24000 * 4.15,
      },
    ],
    applications: [
      {
        id: 'app-1',
        createdAt: hoursAgo(4),
        plotId: 'plot-t1',
        plotName: 'Talhão Norte · Chapadão',
        areaAppliedHa: 68.4,
        itemId: 'inv-1',
        itemName: 'Glifosato 480 SL',
        unit: 'L',
        dosePerHa: 2.5,
        totalQuantity: 171,
        machineId: 'mac-1',
        machineName: 'Pulverizador Uniport 3030',
        operator: 'Carlos Eduardo',
        status: 'Concluída',
        useVariableRate: true,
        zoneBreakdown: [
          { zoneName: 'Zona A · Baixada Fértil', rateMultiplier: 0.85, dosePerHa: 2.13, areaHa: 22.0, quantity: 46.8 },
          { zoneName: 'Zona B · Platô Central', rateMultiplier: 1.0, dosePerHa: 2.5, areaHa: 26.4, quantity: 66.0 },
          { zoneName: 'Zona C · Cabeceira Arenosa', rateMultiplier: 1.25, dosePerHa: 3.13, areaHa: 20.0, quantity: 58.2 },
        ],
        notes: 'Aplicação com controle de deriva, vento 6 km/h',
      },
      {
        id: 'app-2',
        createdAt: hoursAgo(12),
        plotId: 'plot-t3',
        plotName: 'Talhão Leste · Retângulo Alto',
        areaAppliedHa: 62.0,
        itemId: 'inv-3',
        itemName: 'Ureia Protegida 45% N',
        unit: 'kg',
        dosePerHa: 180,
        totalQuantity: 11160,
        machineId: 'mac-2',
        machineName: 'Trator John Deere 8R 370',
        operator: 'Marcos Vinícius',
        status: 'Concluída',
        useVariableRate: false,
        notes: 'Adubação de cobertura em estádio V4',
      },
    ],
    harvests: [
      {
        id: 'harv-1',
        date: hoursAgo(16),
        plotId: 'plot-t5',
        plotName: 'Talhão Sudeste · Terra Roxa',
        crop: 'Milho',
        harvestedHa: 51.5,
        totalBags: 7416,
        yieldScHa: 144.0,
        moisturePct: 14.2,
        silo: 'Silo Graneleiro 02',
        notes: 'Grão limpo, excelente uniformidade de espiga',
      },
      {
        id: 'harv-2',
        date: hoursAgo(72),
        plotId: 'plot-t1',
        plotName: 'Talhão Norte · Chapadão',
        crop: 'Soja',
        harvestedHa: 24.0,
        totalBags: 1788,
        yieldScHa: 74.5,
        moisturePct: 13.8,
        silo: 'Silo Graneleiro 01',
        notes: 'Talhão piloto colheita precoce (referência safra anterior)',
      },
    ],
    notifications: [],
    suppliers: [
      {
        id: 'sup-1',
        name: 'AgroSul Insumos Agrícolas Ltda',
        cnpj: '14.820.391/0001-42',
        contactName: 'Marcelo Tavares',
        whatsapp: '66999124580',
        email: 'vendas@agrosulinsumos.com.br',
        category: 'Defensivos',
        paymentTerms: '28/56 dias · Boleto Safra',
        city: 'Sorriso - MT',
      },
      {
        id: 'sup-2',
        name: 'Fertilizantes Cerrado Forte S.A.',
        cnpj: '29.514.082/0003-19',
        contactName: 'Juliana Freitas',
        whatsapp: '66996441120',
        email: 'cotacoes@cerradoforte.com.br',
        category: 'Fertilizantes',
        paymentTerms: '30/60/90 dias · Safra Soja',
        city: 'Sinop - MT',
      },
      {
        id: 'sup-3',
        name: 'Cooperativa Semente Boa Esperança',
        cnpj: '08.332.710/0001-85',
        contactName: 'Henrique Bastos',
        whatsapp: '66992187734',
        email: 'comercial@coopboaesperanca.com.br',
        category: 'Sementes',
        paymentTerms: 'Prazo Safra · Troca / Barter',
        city: 'Lucas do Rio Verde - MT',
      },
      {
        id: 'sup-4',
        name: 'PetroCampo Combustíveis & Lubrificantes',
        cnpj: '33.190.445/0002-60',
        contactName: 'Fábio Nascimento',
        whatsapp: '66999853010',
        email: 'pedidos@petrocampo.com.br',
        category: 'Combustível',
        paymentTerms: '21 dias · Faturado',
        city: 'Sorriso - MT',
      },
    ],
    purchaseOrders: [],
  };

  ensurePlotGeoCoordinates(state.plots);
  syncStockAlerts(state);
  return state;
}

function docToFarmState(raw: Record<string, unknown>): FarmState {
  const initial = buildInitialFarmState();
  const parsed: FarmState = {
    farmName: typeof raw.farmName === 'string' ? raw.farmName : initial.farmName,
    season: typeof raw.season === 'string' ? raw.season : initial.season,
    lastUpdated: typeof raw.lastUpdated === 'string' ? raw.lastUpdated : new Date().toISOString(),
    plots: Array.isArray(raw.plots) ? (raw.plots as FieldPlot[]) : initial.plots,
    inventory: Array.isArray(raw.inventory) ? (raw.inventory as InventoryItem[]) : initial.inventory,
    machines: Array.isArray(raw.machines) ? (raw.machines as Machine[]) : initial.machines,
    movements: Array.isArray(raw.movements) ? (raw.movements as StockMovement[]) : initial.movements,
    applications: Array.isArray(raw.applications)
      ? (raw.applications as ApplicationOrder[])
      : initial.applications,
    harvests: Array.isArray(raw.harvests) ? (raw.harvests as HarvestRecord[]) : initial.harvests,
    notifications: Array.isArray(raw.notifications)
      ? (raw.notifications as StockNotification[])
      : [],
    suppliers:
      Array.isArray(raw.suppliers) && raw.suppliers.length > 0
        ? (raw.suppliers as Supplier[])
        : initial.suppliers,
    purchaseOrders: Array.isArray(raw.purchaseOrders)
      ? (raw.purchaseOrders as PurchaseOrder[])
      : [],
  };
  ensurePlotGeoCoordinates(parsed.plots);
  return parsed;
}

async function loadOrSeedCloudState(db: Firestore, auth: Auth): Promise<{ state: FarmState; exists: boolean }> {
  const ref = doc(db, WORKSPACE_COLLECTION, WORKSPACE_DOC_ID);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    return { state: docToFarmState(snap.data() as Record<string, unknown>), exists: true };
  }

  const seeded = buildInitialFarmState();
  const uid = auth.currentUser?.uid;
  if (uid) {
    const cleanData = stripUndefined({
      id: WORKSPACE_DOC_ID,
      farmName: seeded.farmName,
      season: seeded.season,
      lastUpdated: seeded.lastUpdated,
      plots: seeded.plots,
      inventory: seeded.inventory,
      machines: seeded.machines,
      movements: seeded.movements,
      applications: seeded.applications,
      harvests: seeded.harvests,
      notifications: seeded.notifications,
      suppliers: seeded.suppliers,
      purchaseOrders: seeded.purchaseOrders,
      updatedByUid: uid,
    });
    await setDoc(ref, {
      ...cleanData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  return { state: seeded, exists: true };
}

async function saveCloudState(
  db: Firestore,
  auth: Auth,
  nextState: FarmState,
  skipAlertSync = false
): Promise<FarmState> {
  if (!skipAlertSync) {
    syncStockAlerts(nextState);
  }
  nextState.lastUpdated = new Date().toISOString();
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Sessão expirada. Faça login novamente.');
  }
  const ref = doc(db, WORKSPACE_COLLECTION, WORKSPACE_DOC_ID);
  const cleanPayload = stripUndefined({
    farmName: nextState.farmName,
    season: nextState.season,
    lastUpdated: nextState.lastUpdated,
    plots: nextState.plots,
    inventory: nextState.inventory,
    machines: nextState.machines,
    movements: nextState.movements,
    applications: nextState.applications,
    harvests: nextState.harvests,
    notifications: nextState.notifications,
    suppliers: nextState.suppliers,
    purchaseOrders: nextState.purchaseOrders,
    updatedByUid: uid,
  });
  await updateDoc(ref, {
    ...cleanPayload,
    updatedAt: serverTimestamp(),
  });
  return nextState;
}

export function subscribeCloudFarmState(
  db: Firestore,
  onState: (state: FarmState) => void,
  onError?: (err: unknown) => void
) {
  const ref = doc(db, WORKSPACE_COLLECTION, WORKSPACE_DOC_ID);
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        onState(docToFarmState(snap.data() as Record<string, unknown>));
      }
    },
    (err) => {
      onError?.(err);
    }
  );
}

// Direct browser weather query (Open-Meteo supports CORS) when backend is absent
const clientWeatherCache = new Map<string, { expiresAt: number; data: FarmWeatherForecast }>();

function describeWmoCode(code: number): { label: string; type: WeatherConditionType } {
  if (code === 0) return { label: 'Céu limpo', type: 'clear' };
  if (code === 1 || code === 2) return { label: 'Parcialmente nublado', type: 'partly_cloudy' };
  if (code === 3) return { label: 'Nublado', type: 'cloudy' };
  if (code === 45 || code === 48) return { label: 'Neblina', type: 'fog' };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return { label: code >= 63 || code >= 81 ? 'Chuva moderada' : 'Chuva leve', type: 'rain' };
  }
  if (code >= 95) return { label: 'Tempestade', type: 'storm' };
  return { label: 'Tempo instável', type: 'cloudy' };
}

function windCardinalPt(deg: number): string {
  const dirs = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

function evaluateSprayWindow(params: {
  tempC: number;
  humidityPct: number;
  windKmh: number;
  deltaTC: number;
  rainMm: number;
  rainProbPct: number;
}): { status: SprayWindowStatus; headline: string; reasons: string[] } {
  const { tempC, humidityPct, windKmh, deltaTC, rainMm, rainProbPct } = params;
  const blocking: string[] = [];
  const cautions: string[] = [];

  if (rainMm > 0.2) {
    blocking.push(`Chuva ativa (${rainMm.toFixed(1)} mm) — risco imediato de lavagem do produto`);
  } else if (rainProbPct >= 65) {
    blocking.push(`Alta probabilidade de chuva (${Math.round(rainProbPct)}%) nas próximas horas`);
  } else if (rainProbPct >= 35) {
    cautions.push(`Probabilidade moderada de chuva (${Math.round(rainProbPct)}%)`);
  }

  if (windKmh > 15) {
    blocking.push(`Vento forte (${Math.round(windKmh)} km/h) — alto risco de deriva`);
  } else if (windKmh > 10) {
    cautions.push(`Vento moderado (${Math.round(windKmh)} km/h) — usar bico anti-deriva`);
  } else if (windKmh < 2.5) {
    cautions.push(`Vento muito calmo (${windKmh.toFixed(1)} km/h) — atenção à inversão térmica`);
  }

  if (humidityPct < 50) {
    blocking.push(`Umidade relativa baixa (${Math.round(humidityPct)}%) — evaporação rápida das gotas`);
  } else if (humidityPct < 55) {
    cautions.push(`Umidade em faixa limítrofe (${Math.round(humidityPct)}%)`);
  }

  if (tempC > 32) {
    blocking.push(`Temperatura elevada (${tempC.toFixed(1)} °C) — risco de perda por volatilização`);
  } else if (tempC > 30) {
    cautions.push(`Temperatura próxima ao limite (${tempC.toFixed(1)} °C)`);
  }

  if (deltaTC > 10) {
    blocking.push(`Delta-T elevado (${deltaTC.toFixed(1)} °C) — evitar pulverização`);
  } else if (deltaTC < 1.8) {
    cautions.push(`Delta-T baixo (${deltaTC.toFixed(1)} °C) — possível inversão térmica`);
  } else if (deltaTC > 8) {
    cautions.push(`Delta-T em atenção (${deltaTC.toFixed(1)} °C)`);
  }

  if (blocking.length > 0) {
    return {
      status: 'Inadequada',
      headline: 'Pulverização não recomendada neste momento',
      reasons: [...blocking, ...cautions],
    };
  }
  if (cautions.length > 0) {
    return {
      status: 'Atenção',
      headline: 'Janela restrita — operar com ajustes de ponta e pressão',
      reasons: cautions,
    };
  }
  return {
    status: 'Favorável',
    headline: 'Condições ideais para pulverização e aplicação foliar',
    reasons: [
      `Vento estável (${Math.round(windKmh)} km/h), umidade de ${Math.round(humidityPct)}% e Delta-T de ${deltaTC.toFixed(1)} °C dentro da faixa agronômica ideal.`,
    ],
  };
}

async function fetchDirectWeather(urlObj: URL, state?: FarmState): Promise<Response> {
  const parsedLat = Number(urlObj.searchParams.get('lat'));
  const parsedLng = Number(urlObj.searchParams.get('lng'));
  const forceRefresh = urlObj.searchParams.get('refresh') === '1';

  let targetLat = Number.isFinite(parsedLat) ? parsedLat : NaN;
  let targetLng = Number.isFinite(parsedLng) ? parsedLng : NaN;

  if (!Number.isFinite(targetLat) || !Number.isFinite(targetLng) || Math.abs(targetLat) > 90 || Math.abs(targetLng) > 180) {
    const allGeo = (state?.plots || []).flatMap((p) =>
      p.geoPolygon && p.geoPolygon.length >= 3 ? p.geoPolygon : svgPointsToGeo(p.polygon)
    );
    const centroid = allGeo.length > 0 ? getGeoPolygonCentroid(allGeo) : DEFAULT_FARM_CENTER;
    targetLat = centroid.lat;
    targetLng = centroid.lng;
  }

  const latRounded = Math.round(targetLat * 1000) / 1000;
  const lngRounded = Math.round(targetLng * 1000) / 1000;
  const cacheKey = `${latRounded},${lngRounded}`;
  const cached = clientWeatherCache.get(cacheKey);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return jsonResponse(cached.data);
  }

  const upstreamUrl = new URL('https://api.open-meteo.com/v1/forecast');
  upstreamUrl.searchParams.set('latitude', String(latRounded));
  upstreamUrl.searchParams.set('longitude', String(lngRounded));
  upstreamUrl.searchParams.set(
    'current',
    'temperature_2m,relative_humidity_2m,dew_point_2m,apparent_temperature,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m'
  );
  upstreamUrl.searchParams.set(
    'hourly',
    'temperature_2m,relative_humidity_2m,dew_point_2m,precipitation_probability,precipitation,wind_speed_10m,wind_gusts_10m,weather_code'
  );
  upstreamUrl.searchParams.set(
    'daily',
    'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max'
  );
  upstreamUrl.searchParams.set('timezone', 'auto');
  upstreamUrl.searchParams.set('forecast_days', '5');

  const upstream = await fetch(upstreamUrl.toString());
  if (!upstream.ok) {
    return jsonResponse({ error: 'Serviço meteorológico temporariamente indisponível.' }, 502);
  }
  const raw = await upstream.json();
  const cur = raw.current;
  if (!cur || !raw.hourly || !raw.daily) {
    return jsonResponse({ error: 'Dados meteorológicos incompletos.' }, 502);
  }

  const curCond = describeWmoCode(cur.weather_code);
  const curDeltaT = Math.max(0, Math.round((cur.temperature_2m - cur.dew_point_2m) * 10) / 10);
  const currentHourKey = cur.time.slice(0, 13);
  let startIdx = raw.hourly.time.findIndex((t: string) => t.slice(0, 13) >= currentHourKey);
  if (startIdx < 0) startIdx = 0;

  const hourlySlots: HourlyWeatherSlot[] = [];
  for (let offset = 1; offset <= 18 && hourlySlots.length < 6; offset += 3) {
    const i = startIdx + offset;
    if (i >= raw.hourly.time.length) break;
    const tempC = raw.hourly.temperature_2m[i] ?? cur.temperature_2m;
    const dewC = raw.hourly.dew_point_2m[i] ?? cur.dew_point_2m;
    const hum = raw.hourly.relative_humidity_2m[i] ?? cur.relative_humidity_2m;
    const wind = raw.hourly.wind_speed_10m[i] ?? cur.wind_speed_10m;
    const gust = raw.hourly.wind_gusts_10m[i] ?? cur.wind_gusts_10m;
    const rainProb = raw.hourly.precipitation_probability[i] ?? 0;
    const rainMm = raw.hourly.precipitation[i] ?? 0;
    const code = raw.hourly.weather_code[i] ?? cur.weather_code;
    const deltaT = Math.max(0, Math.round((tempC - dewC) * 10) / 10);
    const cond = describeWmoCode(code);
    const spray = evaluateSprayWindow({
      tempC,
      humidityPct: hum,
      windKmh: wind,
      deltaTC: deltaT,
      rainMm,
      rainProbPct: rainProb,
    });

    hourlySlots.push({
      timeIso: raw.hourly.time[i],
      hourLabel: `${raw.hourly.time[i].slice(11, 13)}h`,
      temperatureC: Math.round(tempC * 10) / 10,
      humidityPct: Math.round(hum),
      windSpeedKmh: Math.round(wind),
      windGustKmh: Math.round(gust),
      rainProbPct: Math.round(rainProb),
      precipitationMm: Math.round(rainMm * 10) / 10,
      deltaTC: deltaT,
      conditionType: cond.type,
      conditionLabel: cond.label,
      sprayStatus: spray.status,
    });
  }

  const next3hRainProb = hourlySlots[0]?.rainProbPct ?? 0;
  const sprayWindow = evaluateSprayWindow({
    tempC: cur.temperature_2m,
    humidityPct: cur.relative_humidity_2m,
    windKmh: cur.wind_speed_10m,
    deltaTC: curDeltaT,
    rainMm: cur.precipitation,
    rainProbPct: next3hRainProb,
  });

  const weekdayFmt = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' });
  const dailySlots: DailyWeatherSlot[] = raw.daily.time.map((dateStr: string, idx: number) => {
    const cond = describeWmoCode(raw.daily.weather_code[idx] ?? 0);
    let dayLabel = 'Hoje';
    if (idx === 1) {
      dayLabel = 'Amanhã';
    } else if (idx > 1) {
      const d = new Date(`${dateStr}T12:00:00`);
      const rawDay = weekdayFmt.format(d).replace('.', '');
      dayLabel = rawDay.charAt(0).toUpperCase() + rawDay.slice(1);
    }
    return {
      dateIso: dateStr,
      dayLabel,
      tempMinC: Math.round((raw.daily.temperature_2m_min[idx] ?? 0) * 10) / 10,
      tempMaxC: Math.round((raw.daily.temperature_2m_max[idx] ?? 0) * 10) / 10,
      rainProbPct: Math.round(raw.daily.precipitation_probability_max[idx] ?? 0),
      precipitationMm: Math.round((raw.daily.precipitation_sum[idx] ?? 0) * 10) / 10,
      windMaxKmh: Math.round(raw.daily.wind_speed_10m_max[idx] ?? 0),
      conditionType: cond.type,
      conditionLabel: cond.label,
    };
  });

  const payload: FarmWeatherForecast = {
    source: 'Open-Meteo',
    location: {
      lat: latRounded,
      lng: lngRounded,
      timezone: raw.timezone || 'America/Cuiaba',
    },
    updatedAt: new Date().toISOString(),
    current: {
      temperatureC: Math.round(cur.temperature_2m * 10) / 10,
      apparentTempC: Math.round(cur.apparent_temperature * 10) / 10,
      humidityPct: Math.round(cur.relative_humidity_2m),
      dewPointC: Math.round(cur.dew_point_2m * 10) / 10,
      deltaTC: curDeltaT,
      windSpeedKmh: Math.round(cur.wind_speed_10m),
      windGustKmh: Math.round(cur.wind_gusts_10m),
      windDirectionDeg: Math.round(cur.wind_direction_10m),
      windDirectionLabel: windCardinalPt(cur.wind_direction_10m),
      precipitationMm: Math.round(cur.precipitation * 10) / 10,
      cloudCoverPct: Math.round(cur.cloud_cover),
      conditionType: curCond.type,
      conditionLabel: curCond.label,
    },
    sprayWindow,
    hourly: hourlySlots,
    daily: dailySlots,
  };

  clientWeatherCache.set(cacheKey, { expiresAt: Date.now() + 10 * 60 * 1000, data: payload });
  return jsonResponse(payload);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function parseJsonBody(init?: RequestInit): Record<string, unknown> {
  if (!init?.body || typeof init.body !== 'string') return {};
  try {
    return JSON.parse(init.body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export async function handleCloudApiRequest(
  db: Firestore,
  auth: Auth,
  urlPath: string,
  init: RequestInit = {}
): Promise<Response> {
  const method = (init.method || 'GET').toUpperCase();
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
  const urlObj = new URL(urlPath, origin);
  const pathname = urlObj.pathname;

  if (pathname === '/api/health') {
    return jsonResponse({ ok: true, mode: 'cloud' });
  }

  if (pathname === '/api/maps-config') {
    return jsonResponse({
      apiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '',
    });
  }

  const permissions = await resolveCloudUserPermissions(db, auth);
  if (permissions.effectiveRole === 'Pendente') {
    return jsonResponse({ error: 'Acesso aguardando aprovação do gestor.' }, 403);
  }

  if (!isEndpointAllowedForRole(pathname, method, permissions)) {
    return jsonResponse(
      { error: `Perfil "${permissions.effectiveRole}" não possui permissão para esta operação.` },
      403
    );
  }

  if (pathname === '/api/access/sync' && method === 'POST') {
    const body = parseJsonBody(init);
    return jsonResponse({ approvedEmails: body.approvedEmails || [] });
  }

  if (pathname === '/api/stream-ticket' && method === 'POST') {
    return jsonResponse({ cloudMode: true });
  }

  if (pathname === '/api/weather' && method === 'GET') {
    const { state } = await loadOrSeedCloudState(db, auth).catch(() => ({
      state: undefined,
    }));
    return fetchDirectWeather(urlObj, state);
  }

  const { state } = await loadOrSeedCloudState(db, auth);
  const body = parseJsonBody(init);

  if (pathname === '/api/state' && method === 'GET') {
    return jsonResponse(state);
  }

  // --- Plots ---
  if (pathname === '/api/plots' && method === 'POST') {
    const pBody = body as Partial<FieldPlot>;
    const hasGeo = Array.isArray(pBody.geoPolygon) && pBody.geoPolygon.length >= 3;
    const hasSvg = Array.isArray(pBody.polygon) && pBody.polygon.length >= 3;
    if (!pBody.name || (!hasGeo && !hasSvg)) {
      return jsonResponse({ error: 'Dados do talhão inválidos.' }, 400);
    }
    const geoPolygon = hasGeo ? pBody.geoPolygon! : svgPointsToGeo(pBody.polygon!);
    const polygon = hasSvg ? pBody.polygon! : geoPointsToSvg(geoPolygon);
    const computedArea = hasGeo
      ? calculateGeoPolygonAreaHa(geoPolygon)
      : calculatePolygonAreaHa(polygon);
    const areaHa = Math.max(0.1, Number(pBody.areaHa || computedArea || 1));
    const nextIdx = state.plots.length + 1;
    const newPlot: FieldPlot = {
      id: `plot-${Date.now()}`,
      code: pBody.code || `T-${String(nextIdx).padStart(2, '0')}`,
      name: pBody.name.trim(),
      crop: pBody.crop || 'Soja',
      variety: pBody.variety?.trim() || 'Cultivar Padrão',
      areaHa,
      polygon,
      geoPolygon,
      soilPh: Number(pBody.soilPh ?? 6.0),
      moisturePct: Number(pBody.moisturePct ?? 18.0),
      targetYieldScHa: Number(pBody.targetYieldScHa ?? 70),
      status: pBody.status || 'Preparo',
      zones: pBody.zones || [],
      notes: pBody.notes,
    };
    state.plots.push(newPlot);
    await saveCloudState(db, auth, state);
    return jsonResponse(newPlot, 201);
  }

  const plotMatch = pathname.match(/^\/api\/plots\/([^/]+)$/);
  if (plotMatch) {
    const plotId = decodeURIComponent(plotMatch[1]);
    if (method === 'PATCH') {
      const plot = state.plots.find((p) => p.id === plotId);
      if (!plot) return jsonResponse({ error: 'Talhão não encontrado.' }, 404);
      const pBody = body as Partial<FieldPlot>;
      Object.assign(plot, pBody);
      if (Array.isArray(pBody.geoPolygon) && pBody.geoPolygon.length >= 3) {
        plot.geoPolygon = pBody.geoPolygon;
        plot.polygon = geoPointsToSvg(pBody.geoPolygon);
        if (pBody.areaHa === undefined) {
          plot.areaHa = Math.max(0.1, calculateGeoPolygonAreaHa(pBody.geoPolygon));
        }
        if (plot.zones.length > 0 && pBody.zones === undefined) {
          plot.zones = generateVariableRateZones(
            plot.id,
            plot.polygon,
            plot.areaHa,
            plot.geoPolygon
          );
        }
      }
      await saveCloudState(db, auth, state);
      return jsonResponse(plot);
    }
    if (method === 'DELETE') {
      const idx = state.plots.findIndex((p) => p.id === plotId);
      if (idx === -1) return jsonResponse({ error: 'Talhão não encontrado.' }, 404);
      state.plots.splice(idx, 1);
      await saveCloudState(db, auth, state);
      return jsonResponse({ deleted: true });
    }
  }

  // --- Inventory ---
  if (pathname === '/api/inventory' && method === 'POST') {
    const iBody = body as Partial<InventoryItem>;
    if (!iBody.name || !iBody.category || !iBody.unit) {
      return jsonResponse({ error: 'Campos obrigatórios ausentes para o insumo.' }, 400);
    }
    const initialStock = Math.max(0, Number(iBody.stock ?? 0));
    const item: InventoryItem = {
      id: `inv-${Date.now()}`,
      name: iBody.name.trim(),
      activeIngredient: iBody.activeIngredient?.trim() || '-',
      category: iBody.category,
      unit: iBody.unit,
      batch: iBody.batch?.trim() || `LT-${Math.floor(1000 + Math.random() * 9000)}`,
      stock: initialStock,
      minStock: Math.max(0, Number(iBody.minStock ?? 50)),
      unitCost: Math.max(0, Number(iBody.unitCost ?? 0)),
      warehouse: iBody.warehouse?.trim() || 'Almoxarifado Central',
      updatedAt: new Date().toISOString(),
    };
    state.inventory.unshift(item);
    if (initialStock > 0) {
      state.movements.unshift({
        id: `mov-${Date.now()}`,
        timestamp: new Date().toISOString(),
        type: 'Entrada',
        itemId: item.id,
        itemName: item.name,
        unit: item.unit,
        quantity: initialStock,
        operator: 'Almoxarifado Central',
        notes: 'Saldo inicial de cadastro',
        totalCost: initialStock * item.unitCost,
      });
    }
    await saveCloudState(db, auth, state);
    return jsonResponse(item, 201);
  }

  if (pathname === '/api/inventory/thresholds' && method === 'PATCH') {
    const thresholds = body.thresholds as Array<{
      id: string;
      minStock: number;
      alertEnabled: boolean;
    }>;
    if (!Array.isArray(thresholds)) {
      return jsonResponse({ error: 'Lista de limites inválida.' }, 400);
    }
    for (const entry of thresholds) {
      const item = state.inventory.find((i) => i.id === entry.id);
      if (!item) continue;
      const min = Number(entry.minStock);
      if (Number.isFinite(min) && min >= 0) {
        item.minStock = Math.round(min * 100) / 100;
      }
      item.alertEnabled = Boolean(entry.alertEnabled);
      item.updatedAt = new Date().toISOString();
    }
    await saveCloudState(db, auth, state);
    return jsonResponse({ updated: thresholds.length, inventory: state.inventory });
  }

  const invMatch = pathname.match(/^\/api\/inventory\/([^/]+)$/);
  if (invMatch && method === 'PATCH') {
    const item = state.inventory.find((i) => i.id === decodeURIComponent(invMatch[1]));
    if (!item) return jsonResponse({ error: 'Insumo não encontrado.' }, 404);
    const iBody = body as Partial<InventoryItem>;
    if (iBody.unitCost !== undefined) {
      const cost = Number(iBody.unitCost);
      if (!Number.isFinite(cost) || cost < 0) {
        return jsonResponse({ error: 'Valor unitário inválido.' }, 400);
      }
      item.unitCost = Math.round(cost * 100) / 100;
    }
    if (iBody.minStock !== undefined) {
      const min = Number(iBody.minStock);
      if (Number.isFinite(min) && min >= 0) item.minStock = min;
    }
    if (iBody.alertEnabled !== undefined) item.alertEnabled = Boolean(iBody.alertEnabled);
    if (iBody.name?.trim()) item.name = iBody.name.trim();
    if (iBody.activeIngredient !== undefined) item.activeIngredient = iBody.activeIngredient.trim() || '-';
    if (iBody.batch?.trim()) item.batch = iBody.batch.trim();
    if (iBody.warehouse?.trim()) item.warehouse = iBody.warehouse.trim();
    item.updatedAt = new Date().toISOString();
    await saveCloudState(db, auth, state);
    return jsonResponse(item);
  }

  // --- Notifications ---
  if (pathname === '/api/notifications/read-all' && method === 'POST') {
    for (const notif of state.notifications) {
      notif.read = true;
    }
    await saveCloudState(db, auth, state, true);
    return jsonResponse({ ok: true });
  }

  const notifMatch = pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
  if (notifMatch && method === 'PATCH') {
    const notif = state.notifications.find((n) => n.id === decodeURIComponent(notifMatch[1]));
    if (!notif) return jsonResponse({ error: 'Notificação não encontrada.' }, 404);
    notif.read = true;
    await saveCloudState(db, auth, state, true);
    return jsonResponse(notif);
  }

  // --- Movements ---
  if (pathname === '/api/movements' && method === 'POST') {
    const {
      itemId,
      type,
      quantity,
      operator,
      notes,
      plotId,
      machineId,
      unitCost,
      updateItemCost,
      costMode,
    } = body as {
      itemId: string;
      type: StockMovement['type'];
      quantity: number;
      operator?: string;
      notes?: string;
      plotId?: string;
      machineId?: string;
      unitCost?: number;
      updateItemCost?: boolean;
      costMode?: 'weighted' | 'replace';
    };
    const qty = Number(quantity);
    if (!itemId || !type || !Number.isFinite(qty) || qty <= 0) {
      return jsonResponse({ error: 'Quantidade e insumo inválidos.' }, 400);
    }
    const item = state.inventory.find((i) => i.id === itemId);
    if (!item) return jsonResponse({ error: 'Insumo não encontrado.' }, 404);
    if (type !== 'Entrada' && item.stock < qty) {
      return jsonResponse(
        { error: `Estoque insuficiente de ${item.name}. Disponível: ${item.stock} ${item.unit}.` },
        400
      );
    }
    const oldStock = item.stock;
    const hasCustomUnitCost =
      type === 'Entrada' &&
      unitCost !== undefined &&
      unitCost !== null &&
      Number.isFinite(Number(unitCost)) &&
      Number(unitCost) >= 0;
    const effectiveUnitCost = hasCustomUnitCost ? Number(unitCost) : item.unitCost;

    item.stock =
      type === 'Entrada'
        ? Math.round((oldStock + qty) * 100) / 100
        : Math.round((oldStock - qty) * 100) / 100;

    if (type === 'Entrada' && hasCustomUnitCost && updateItemCost !== false) {
      if (costMode === 'replace' || oldStock <= 0) {
        item.unitCost = Math.round(effectiveUnitCost * 100) / 100;
      } else {
        const weighted = (oldStock * item.unitCost + qty * effectiveUnitCost) / (oldStock + qty);
        item.unitCost = Math.round(weighted * 100) / 100;
      }
    }
    item.updatedAt = new Date().toISOString();

    const plot = plotId ? state.plots.find((p) => p.id === plotId) : undefined;
    const machine = machineId ? state.machines.find((m) => m.id === machineId) : undefined;
    const movement: StockMovement = {
      id: `mov-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type,
      itemId: item.id,
      itemName: item.name,
      unit: item.unit,
      quantity: qty,
      plotId: plot?.id,
      plotName: plot?.name,
      machineId: machine?.id,
      machineName: machine?.name,
      operator: operator?.trim() || 'Equipe de Campo',
      notes: notes?.trim() || `${type} manual registrada`,
      totalCost: Math.round(qty * effectiveUnitCost * 100) / 100,
    };
    state.movements.unshift(movement);
    await saveCloudState(db, auth, state);
    return jsonResponse(movement, 201);
  }

  // --- Applications ---
  if (pathname === '/api/applications' && method === 'POST') {
    const aBody = body as Partial<ApplicationOrder> & { estimatedHours?: number };
    const plot = state.plots.find((p) => p.id === aBody.plotId);
    const item = state.inventory.find((i) => i.id === aBody.itemId);
    const machine = aBody.machineId
      ? state.machines.find((m) => m.id === aBody.machineId)
      : undefined;
    if (!plot || !item) return jsonResponse({ error: 'Talhão ou insumo inválido.' }, 400);

    const totalQty = Math.round(Number(aBody.totalQuantity ?? 0) * 100) / 100;
    const dosePerHa = Math.round(Number(aBody.dosePerHa ?? 0) * 100) / 100;
    const areaAppliedHa = Number(aBody.areaAppliedHa ?? plot.areaHa);
    const status = aBody.status === 'Programada' ? 'Programada' : 'Concluída';

    if (totalQty <= 0 || dosePerHa <= 0) {
      return jsonResponse({ error: 'Informe uma dosagem válida maior que zero.' }, 400);
    }
    if (status === 'Concluída' && item.stock < totalQty) {
      return jsonResponse(
        {
          error: `Estoque insuficiente de ${item.name} (${item.stock} ${item.unit} disponíveis para ${totalQty} ${item.unit} necessários).`,
        },
        400
      );
    }

    const nowIso = new Date().toISOString();
    if (status === 'Concluída') {
      item.stock = Math.round((item.stock - totalQty) * 100) / 100;
      item.updatedAt = nowIso;
      plot.lastApplication = `${item.name} · ${dosePerHa} ${item.unit}/ha`;
      if (plot.status === 'Aplicação Pendente' || plot.status === 'Preparo') {
        plot.status = 'Em Cultivo';
      }
      state.movements.unshift({
        id: `mov-${Date.now()}`,
        timestamp: nowIso,
        type: 'Aplicação',
        itemId: item.id,
        itemName: item.name,
        unit: item.unit,
        quantity: totalQty,
        plotId: plot.id,
        plotName: plot.name,
        machineId: machine?.id,
        machineName: machine?.name,
        operator: aBody.operator?.trim() || machine?.operator || 'Operador de Campo',
        notes:
          aBody.notes?.trim() ||
          `Aplicação em ${plot.code} (${areaAppliedHa} ha)${aBody.useVariableRate ? ' com Taxa Variável' : ''}`,
        totalCost: Math.round(totalQty * item.unitCost * 100) / 100,
      });
      if (machine) {
        machine.assignedPlotId = plot.id;
        machine.assignedPlotName = plot.name;
        machine.status = 'Em Operação';
        const addedHours = Number(aBody.estimatedHours ?? 0);
        if (addedHours > 0) {
          machine.hourMeter = Math.round((machine.hourMeter + addedHours) * 10) / 10;
        }
      }
    }

    const order: ApplicationOrder = {
      id: `app-${Date.now()}`,
      createdAt: nowIso,
      plotId: plot.id,
      plotName: plot.name,
      areaAppliedHa,
      itemId: item.id,
      itemName: item.name,
      unit: item.unit,
      dosePerHa,
      totalQuantity: totalQty,
      machineId: machine?.id,
      machineName: machine?.name,
      operator: aBody.operator?.trim() || machine?.operator || 'Operador de Campo',
      status,
      useVariableRate: Boolean(aBody.useVariableRate),
      zoneBreakdown: aBody.zoneBreakdown,
      notes: aBody.notes?.trim(),
    };
    state.applications.unshift(order);
    await saveCloudState(db, auth, state);
    return jsonResponse(order, 201);
  }

  // --- Machines ---
  if (pathname === '/api/machines' && method === 'POST') {
    const mBody = body as Partial<Machine>;
    if (!mBody.name || !mBody.type) {
      return jsonResponse({ error: 'Nome e tipo da máquina são obrigatórios.' }, 400);
    }
    const nextIdx = state.machines.length + 1;
    const machine: Machine = {
      id: `mac-${Date.now()}`,
      name: mBody.name.trim(),
      brandModel: mBody.brandModel?.trim() || mBody.name.trim(),
      type: mBody.type,
      code: mBody.code?.trim() || `MQ-${String(nextIdx).padStart(2, '0')}`,
      status: mBody.status || 'Disponível',
      hourMeter: Number(mBody.hourMeter ?? 0),
      nextServiceHours: Number(mBody.nextServiceHours ?? 500),
      fuelRateLh: Number(mBody.fuelRateLh ?? 25),
      operator: mBody.operator?.trim() || 'Operador Padrão',
    };
    state.machines.push(machine);
    await saveCloudState(db, auth, state);
    return jsonResponse(machine, 201);
  }

  const machineActionMatch = pathname.match(/^\/api\/machines\/([^/]+)\/(log|status|service)$/);
  if (machineActionMatch) {
    const macId = decodeURIComponent(machineActionMatch[1]);
    const action = machineActionMatch[2];
    const machine = state.machines.find((m) => m.id === macId);
    if (!machine) return jsonResponse({ error: 'Máquina não encontrada.' }, 404);

    if (action === 'log' && method === 'POST') {
      const { hoursWorked, fuelLiters, plotId, operator, status } = body as {
        hoursWorked: number;
        fuelLiters?: number;
        plotId?: string;
        operator?: string;
        status?: MachineStatus;
      };
      const hrs = Math.max(0, Number(hoursWorked ?? 0));
      const fuel = Math.max(0, Number(fuelLiters ?? 0));
      const plot = plotId ? state.plots.find((p) => p.id === plotId) : undefined;

      if (fuel > 0) {
        const diesel = state.inventory.find((i) => i.category === 'Combustível');
        if (diesel) {
          if (diesel.stock < fuel) {
            return jsonResponse(
              { error: `Diesel insuficiente no tanque (${diesel.stock} L disponíveis).` },
              400
            );
          }
          diesel.stock = Math.round((diesel.stock - fuel) * 100) / 100;
          diesel.updatedAt = new Date().toISOString();
          state.movements.unshift({
            id: `mov-${Date.now()}`,
            timestamp: new Date().toISOString(),
            type: 'Abastecimento',
            itemId: diesel.id,
            itemName: diesel.name,
            unit: diesel.unit,
            quantity: fuel,
            machineId: machine.id,
            machineName: machine.name,
            plotId: plot?.id,
            plotName: plot?.name,
            operator: operator?.trim() || machine.operator,
            notes: `Apontamento de ${hrs}h em operação`,
            totalCost: Math.round(fuel * diesel.unitCost * 100) / 100,
          });
        }
      }

      machine.hourMeter = Math.round((machine.hourMeter + hrs) * 10) / 10;
      if (plot) {
        machine.assignedPlotId = plot.id;
        machine.assignedPlotName = plot.name;
      }
      if (operator?.trim()) machine.operator = operator.trim();
      if (status) machine.status = status;

      await saveCloudState(db, auth, state);
      return jsonResponse(machine);
    }

    if (action === 'status' && method === 'PATCH') {
      const { status } = body as { status: MachineStatus };
      if (status) machine.status = status;
      await saveCloudState(db, auth, state);
      return jsonResponse(machine);
    }

    if (action === 'service' && method === 'POST') {
      const { intervalHours, releaseToAvailable } = body as {
        intervalHours?: number;
        releaseToAvailable?: boolean;
      };
      const interval = Math.max(50, Number(intervalHours ?? 250));
      machine.nextServiceHours = Math.round((machine.hourMeter + interval) * 10) / 10;
      if (releaseToAvailable !== false && machine.status === 'Manutenção') {
        machine.status = 'Disponível';
      }
      await saveCloudState(db, auth, state);
      return jsonResponse(machine);
    }
  }

  // --- Harvests ---
  if (pathname === '/api/harvests' && method === 'POST') {
    const hBody = body as Partial<HarvestRecord> & { markPlotHarvested?: boolean };
    const plot = state.plots.find((p) => p.id === hBody.plotId);
    if (!plot) return jsonResponse({ error: 'Talhão não encontrado.' }, 400);
    const harvestedHa = Math.max(0.1, Number(hBody.harvestedHa ?? plot.areaHa));
    const totalBags = Math.max(1, Number(hBody.totalBags ?? 0));
    const yieldScHa = Math.round((totalBags / harvestedHa) * 10) / 10;
    const record: HarvestRecord = {
      id: `harv-${Date.now()}`,
      date: new Date().toISOString(),
      plotId: plot.id,
      plotName: plot.name,
      crop: plot.crop,
      harvestedHa,
      totalBags,
      yieldScHa,
      moisturePct: Number(hBody.moisturePct ?? 14.0),
      silo: hBody.silo?.trim() || 'Silo Graneleiro 01',
      notes: hBody.notes?.trim(),
    };
    if (hBody.markPlotHarvested) plot.status = 'Colhido';
    state.harvests.unshift(record);
    await saveCloudState(db, auth, state);
    return jsonResponse(record, 201);
  }

  // --- Suppliers ---
  if (pathname === '/api/suppliers' && method === 'POST') {
    const sBody = body as Partial<Supplier>;
    if (!sBody.name?.trim()) {
      return jsonResponse({ error: 'Razão social / nome do fornecedor é obrigatório.' }, 400);
    }
    const supplier: Supplier = {
      id: `sup-${Date.now()}`,
      name: sBody.name.trim(),
      cnpj: sBody.cnpj?.trim() || '-',
      contactName: sBody.contactName?.trim() || 'Departamento Comercial',
      whatsapp: (sBody.whatsapp || '').replace(/\D/g, ''),
      email: sBody.email?.trim() || '',
      category: sBody.category || 'Geral',
      paymentTerms: sBody.paymentTerms?.trim() || '28 dias',
      city: sBody.city?.trim() || 'Região',
    };
    state.suppliers.unshift(supplier);
    await saveCloudState(db, auth, state, true);
    return jsonResponse(supplier, 201);
  }

  const supMatch = pathname.match(/^\/api\/suppliers\/([^/]+)$/);
  if (supMatch) {
    const supId = decodeURIComponent(supMatch[1]);
    if (method === 'PATCH') {
      const supplier = state.suppliers.find((s) => s.id === supId);
      if (!supplier) return jsonResponse({ error: 'Fornecedor não encontrado.' }, 404);
      const sBody = body as Partial<Supplier>;
      if (sBody.name?.trim()) supplier.name = sBody.name.trim();
      if (sBody.cnpj !== undefined) supplier.cnpj = sBody.cnpj.trim() || '-';
      if (sBody.contactName !== undefined) supplier.contactName = sBody.contactName.trim() || '-';
      if (sBody.whatsapp !== undefined) supplier.whatsapp = sBody.whatsapp.replace(/\D/g, '');
      if (sBody.email !== undefined) supplier.email = sBody.email.trim();
      if (sBody.category !== undefined) supplier.category = sBody.category;
      if (sBody.paymentTerms !== undefined) supplier.paymentTerms = sBody.paymentTerms.trim() || '-';
      if (sBody.city !== undefined) supplier.city = sBody.city.trim() || '-';
      await saveCloudState(db, auth, state, true);
      return jsonResponse(supplier);
    }
    if (method === 'DELETE') {
      const idx = state.suppliers.findIndex((s) => s.id === supId);
      if (idx === -1) return jsonResponse({ error: 'Fornecedor não encontrado.' }, 404);
      state.suppliers.splice(idx, 1);
      await saveCloudState(db, auth, state, true);
      return jsonResponse({ deleted: true });
    }
  }

  // --- Purchase Orders ---
  if (pathname === '/api/purchase-orders' && method === 'POST') {
    const poBody = body as Partial<PurchaseOrder>;
    const item = state.inventory.find((i) => i.id === poBody.itemId);
    const supplier = state.suppliers.find((s) => s.id === poBody.supplierId);
    if (!item || !supplier) {
      return jsonResponse({ error: 'Selecione um insumo e um fornecedor válidos.' }, 400);
    }
    const quantity = Math.max(0.1, Number(poBody.quantity ?? 0));
    const unitCost = Math.max(0, Number(poBody.unitCost ?? item.unitCost));
    const totalCost = Math.round(quantity * unitCost * 100) / 100;
    const nowIso = new Date().toISOString();
    const year = new Date().getFullYear();
    const seq = state.purchaseOrders.length + 1;
    const status: PurchaseOrderStatus = poBody.status || 'Orçamento';
    const order: PurchaseOrder = {
      id: `po-${Date.now()}`,
      orderNumber: `OC-${year}-${String(seq).padStart(3, '0')}`,
      createdAt: nowIso,
      updatedAt: nowIso,
      itemId: item.id,
      itemName: item.name,
      unit: item.unit,
      quantity,
      unitCost: Math.round(unitCost * 100) / 100,
      totalCost,
      supplierId: supplier.id,
      supplierName: supplier.name,
      supplierCnpj: supplier.cnpj,
      supplierWhatsapp: supplier.whatsapp,
      supplierEmail: supplier.email,
      paymentTerms: poBody.paymentTerms?.trim() || supplier.paymentTerms || '28 dias',
      quoteNotes: poBody.quoteNotes?.trim(),
      buyerName: poBody.buyerName?.trim() || 'Roberto Mendes · Compras',
      buyerContact: poBody.buyerContact?.trim() || '',
      sentToBuyerAt: status === 'Aguardando Responsável' || status === 'Ordem Emitida' ? nowIso : undefined,
      issuedAt: status === 'Ordem Emitida' ? nowIso : undefined,
      deliveryLocation: poBody.deliveryLocation?.trim() || item.warehouse || 'Almoxarifado Central',
      status,
    };
    state.purchaseOrders.unshift(order);
    await saveCloudState(db, auth, state, true);
    return jsonResponse(order, 201);
  }

  const poReceiveMatch = pathname.match(/^\/api\/purchase-orders\/([^/]+)\/receive$/);
  if (poReceiveMatch && method === 'POST') {
    const order = state.purchaseOrders.find((o) => o.id === decodeURIComponent(poReceiveMatch[1]));
    if (!order) return jsonResponse({ error: 'Ordem de compra não encontrada.' }, 404);
    if (order.status === 'Recebida') {
      return jsonResponse({ error: 'Esta ordem de compra já foi recebida no estoque.' }, 400);
    }
    const item = state.inventory.find((i) => i.id === order.itemId);
    if (!item) return jsonResponse({ error: 'Insumo vinculado à ordem não encontrado.' }, 404);

    const nowIso = new Date().toISOString();
    const oldStock = item.stock;
    const qty = order.quantity;
    const incomingUnitCost = order.unitCost > 0 ? order.unitCost : item.unitCost;

    item.stock = Math.round((oldStock + qty) * 100) / 100;
    if (incomingUnitCost > 0) {
      if (oldStock <= 0) {
        item.unitCost = Math.round(incomingUnitCost * 100) / 100;
      } else {
        const weighted = (oldStock * item.unitCost + qty * incomingUnitCost) / (oldStock + qty);
        item.unitCost = Math.round(weighted * 100) / 100;
      }
    }
    item.updatedAt = nowIso;
    order.status = 'Recebida';
    if (!order.issuedAt) order.issuedAt = nowIso;
    order.receivedAt = nowIso;
    order.updatedAt = nowIso;

    state.movements.unshift({
      id: `mov-${Date.now()}`,
      timestamp: nowIso,
      type: 'Entrada',
      itemId: item.id,
      itemName: item.name,
      unit: item.unit,
      quantity: qty,
      operator: order.buyerName || 'Compras / Almoxarifado',
      notes: `${order.orderNumber} · ${order.supplierName}`,
      totalCost: Math.round(qty * incomingUnitCost * 100) / 100,
    });
    await saveCloudState(db, auth, state);
    return jsonResponse({ order, item });
  }

  const poMatch = pathname.match(/^\/api\/purchase-orders\/([^/]+)$/);
  if (poMatch && method === 'PATCH') {
    const order = state.purchaseOrders.find((o) => o.id === decodeURIComponent(poMatch[1]));
    if (!order) return jsonResponse({ error: 'Ordem de compra não encontrada.' }, 404);
    const poBody = body as Partial<PurchaseOrder>;
    const nowIso = new Date().toISOString();

    if (poBody.supplierId && poBody.supplierId !== order.supplierId) {
      const sup = state.suppliers.find((s) => s.id === poBody.supplierId);
      if (sup) {
        order.supplierId = sup.id;
        order.supplierName = sup.name;
        order.supplierCnpj = sup.cnpj;
        order.supplierWhatsapp = sup.whatsapp;
        order.supplierEmail = sup.email;
      }
    }
    if (poBody.quantity !== undefined && Number(poBody.quantity) > 0) {
      order.quantity = Math.round(Number(poBody.quantity) * 100) / 100;
    }
    if (poBody.unitCost !== undefined && Number(poBody.unitCost) >= 0) {
      order.unitCost = Math.round(Number(poBody.unitCost) * 100) / 100;
    }
    order.totalCost = Math.round(order.quantity * order.unitCost * 100) / 100;
    if (poBody.paymentTerms !== undefined) order.paymentTerms = poBody.paymentTerms.trim();
    if (poBody.quoteNotes !== undefined) order.quoteNotes = poBody.quoteNotes.trim();
    if (poBody.buyerName !== undefined) order.buyerName = poBody.buyerName.trim();
    if (poBody.buyerContact !== undefined) order.buyerContact = poBody.buyerContact.trim();
    if (poBody.deliveryLocation !== undefined) order.deliveryLocation = poBody.deliveryLocation.trim();
    if (poBody.status) {
      order.status = poBody.status;
      if (poBody.status === 'Aguardando Responsável' && !order.sentToBuyerAt) {
        order.sentToBuyerAt = nowIso;
      }
      if (poBody.status === 'Ordem Emitida' && !order.issuedAt) {
        order.issuedAt = nowIso;
      }
    }
    order.updatedAt = nowIso;
    await saveCloudState(db, auth, state, true);
    return jsonResponse(order);
  }

  return jsonResponse({ error: 'Rota não disponível no modo nuvem.' }, 404);
}
