import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import type {
  ApplicationOrder,
  ApprovedFarmRole,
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
} from './src/types/agro';
import {
  DEFAULT_FARM_CENTER,
  calculateGeoPolygonAreaHa,
  calculatePolygonAreaHa,
  generateVariableRateZones,
  geoPointsToSvg,
  getGeoPolygonCentroid,
  svgPointsToGeo,
} from './src/utils/geometry.ts';
import { getFarmPermissions, isEndpointAllowedForRole } from './src/utils/permissions.ts';

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'agro_state.json');
const MANAGER_EMAIL = 'joseluisblaskowskitavares@gmail.com';

const firebaseConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfigJson = fs.existsSync(firebaseConfigPath)
  ? (JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8')) as { projectId?: string })
  : {};
const adminApp = getApps().length
  ? getApp()
  : initializeApp(
      firebaseConfigJson.projectId
        ? { projectId: firebaseConfigJson.projectId }
        : undefined
    );

interface AuthedUser {
  uid: string;
  email: string;
  isManager: boolean;
  role: ApprovedFarmRole;
}

type AuthedRequest = express.Request & { authUser?: AuthedUser };

function buildInitialState(): FarmState {
  const now = Date.now();
  const hoursAgo = (h: number) => new Date(now - h * 3600 * 1000).toISOString();

  return {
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
      // Mark existing unread notifications for this item as resolved/read when replenished or disabled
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

  // Keep latest 40 notifications
  if (targetState.notifications.length > 40) {
    targetState.notifications = targetState.notifications.slice(0, 40);
  }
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

function loadState(): FarmState {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    const initial = buildInitialState();
    ensurePlotGeoCoordinates(initial.plots);
    syncStockAlerts(initial);
    fs.writeFileSync(DATA_FILE, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as FarmState;
    if (!Array.isArray(parsed.notifications)) {
      parsed.notifications = [];
      syncStockAlerts(parsed);
    }
    if (!Array.isArray(parsed.suppliers) || parsed.suppliers.length === 0) {
      parsed.suppliers = buildInitialState().suppliers;
    }
    if (!Array.isArray(parsed.purchaseOrders)) {
      parsed.purchaseOrders = [];
    }
    if (Array.isArray(parsed.plots)) {
      ensurePlotGeoCoordinates(parsed.plots);
    }
    return parsed;
  } catch {
    const fallback = buildInitialState();
    ensurePlotGeoCoordinates(fallback.plots);
    syncStockAlerts(fallback);
    fs.writeFileSync(DATA_FILE, JSON.stringify(fallback, null, 2), 'utf-8');
    return fallback;
  }
}

let state: FarmState = loadState();
const sseClients = new Set<express.Response>();

function persistAndBroadcast(skipAlertSync = false) {
  if (!skipAlertSync) {
    syncStockAlerts(state);
  }
  state.lastUpdated = new Date().toISOString();
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2), 'utf-8');
  const payload = `event: state_update\ndata: ${JSON.stringify(state)}\n\n`;
  for (const client of sseClients) {
    client.write(payload);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, farmName: state.farmName });
  });

  const sseTickets = new Map<string, { email: string; expiresAt: number }>();

  app.use('/api', async (req, res, next) => {
    if (req.path === '/health') {
      next();
      return;
    }

    if (req.path === '/stream') {
      const ticket = typeof req.query.ticket === 'string' ? req.query.ticket : '';
      const entry = ticket ? sseTickets.get(ticket) : undefined;
      if (ticket) sseTickets.delete(ticket);

      if (!entry || entry.expiresAt < Date.now()) {
        res.status(401).json({ error: 'Sessão de streaming expirada ou inválida.' });
        return;
      }
      const isAllowed =
        entry.email === MANAGER_EMAIL ||
        (Array.isArray(state.approvedEmails) && state.approvedEmails.includes(entry.email));
      if (!isAllowed) {
        res.status(403).json({ error: 'Acesso aguardando aprovação do gestor.' });
        return;
      }
      next();
      return;
    }

    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Autenticação necessária.' });
      return;
    }

    try {
      const decoded = await getAdminAuth(adminApp).verifyIdToken(token);
      const email = (decoded.email || '').trim().toLowerCase();
      if (!email || decoded.email_verified !== true) {
        res.status(403).json({ error: 'Conta com e-mail verificado necessária.' });
        return;
      }

      const isManager = email === MANAGER_EMAIL;
      const isApproved =
        isManager ||
        (Array.isArray(state.approvedEmails) && state.approvedEmails.includes(email));

      if (!isApproved) {
        res.status(403).json({ error: 'Acesso aguardando aprovação do gestor.' });
        return;
      }

      const role: ApprovedFarmRole = isManager
        ? 'Gestor'
        : state.approvedRoles?.[email] || 'Consultor';
      const permissions = getFarmPermissions(role, isManager);
      const apiPath = `/api${req.path}`;
      if (!isEndpointAllowedForRole(apiPath, req.method, permissions)) {
        res.status(403).json({
          error: `Perfil "${permissions.effectiveRole}" não possui permissão para esta operação.`,
        });
        return;
      }

      (req as AuthedRequest).authUser = {
        uid: decoded.uid,
        email,
        isManager,
        role,
      };
      next();
    } catch {
      res.status(401).json({ error: 'Token de autenticação inválido ou expirado.' });
    }
  });

  app.post('/api/stream-ticket', (req, res) => {
    const authUser = (req as AuthedRequest).authUser;
    if (!authUser) {
      res.status(401).json({ error: 'Não autenticado.' });
      return;
    }
    const now = Date.now();
    for (const [k, v] of sseTickets.entries()) {
      if (v.expiresAt < now) sseTickets.delete(k);
    }
    const ticket = crypto.randomBytes(24).toString('hex');
    sseTickets.set(ticket, {
      email: authUser.email,
      expiresAt: now + 30_000,
    });
    res.json({ ticket });
  });

  app.post('/api/access/sync', (req, res) => {
    const authUser = (req as AuthedRequest).authUser;
    if (!authUser?.isManager) {
      res.status(403).json({ error: 'Apenas o gestor pode sincronizar acessos.' });
      return;
    }
    const body = req.body as {
      approvedEmails?: unknown;
      approvedRoles?: Record<string, unknown>;
    };
    if (!Array.isArray(body.approvedEmails)) {
      res.status(400).json({ error: 'Lista de e-mails aprovados inválida.' });
      return;
    }
    const cleaned = Array.from(
      new Set(
        body.approvedEmails
          .filter((e): e is string => typeof e === 'string')
          .map((e) => e.trim().toLowerCase())
          .filter((e) => e.includes('@') && e.length <= 160)
      )
    );
    const validRoles = new Set<ApprovedFarmRole>([
      'Gestor',
      'Engenheiro Agrônomo',
      'Operador de Máquinas',
      'Almoxarife',
      'Consultor',
    ]);
    const cleanedRoles: Record<string, ApprovedFarmRole> = {};
    if (body.approvedRoles && typeof body.approvedRoles === 'object') {
      for (const [k, v] of Object.entries(body.approvedRoles)) {
        const cleanEmail = k.trim().toLowerCase();
        if (cleanEmail.includes('@') && typeof v === 'string' && validRoles.has(v as ApprovedFarmRole)) {
          cleanedRoles[cleanEmail] = v as ApprovedFarmRole;
        }
      }
    }
    state.approvedEmails = cleaned;
    state.approvedRoles = cleanedRoles;
    persistAndBroadcast(true);
    res.json({ approvedEmails: state.approvedEmails, approvedRoles: state.approvedRoles });
  });

  app.get('/api/maps-config', (_req, res) => {
    const apiKey =
      process.env.VITE_GOOGLE_MAPS_API_KEY ||
      process.env.GOOGLE_MAPS_API_KEY ||
      '';
    res.json({ apiKey });
  });

  const weatherCache = new Map<
    string,
    { expiresAt: number; data: FarmWeatherForecast }
  >();

  const describeWmoCode = (
    code: number
  ): { label: string; type: WeatherConditionType } => {
    if (code === 0) return { label: 'Céu limpo', type: 'clear' };
    if (code === 1 || code === 2)
      return { label: 'Parcialmente nublado', type: 'partly_cloudy' };
    if (code === 3) return { label: 'Nublado', type: 'cloudy' };
    if (code === 45 || code === 48) return { label: 'Neblina', type: 'fog' };
    if (
      (code >= 51 && code <= 67) ||
      (code >= 80 && code <= 82)
    ) {
      return {
        label: code >= 63 || code >= 81 ? 'Chuva moderada' : 'Chuva leve',
        type: 'rain',
      };
    }
    if (code >= 95) return { label: 'Tempestade', type: 'storm' };
    return { label: 'Tempo instável', type: 'cloudy' };
  };

  const windCardinalPt = (deg: number): string => {
    const dirs = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'];
    const idx = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
    return dirs[idx];
  };

  const evaluateSprayWindow = (params: {
    tempC: number;
    humidityPct: number;
    windKmh: number;
    deltaTC: number;
    rainMm: number;
    rainProbPct: number;
  }): { status: SprayWindowStatus; headline: string; reasons: string[] } => {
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
        `Vento estável (${Math.round(windKmh)} km/h), umidade de ${Math.round(
          humidityPct
        )}% e Delta-T de ${deltaTC.toFixed(1)} °C dentro da faixa agronômica ideal.`,
      ],
    };
  };

  app.get('/api/weather', async (req, res) => {
    try {
      const parsedLat = Number(req.query.lat);
      const parsedLng = Number(req.query.lng);
      const forceRefresh = req.query.refresh === '1';

      let targetLat = Number.isFinite(parsedLat) ? parsedLat : NaN;
      let targetLng = Number.isFinite(parsedLng) ? parsedLng : NaN;

      if (
        !Number.isFinite(targetLat) ||
        !Number.isFinite(targetLng) ||
        Math.abs(targetLat) > 90 ||
        Math.abs(targetLng) > 180
      ) {
        const allGeo = state.plots.flatMap((p) =>
          p.geoPolygon && p.geoPolygon.length >= 3
            ? p.geoPolygon
            : svgPointsToGeo(p.polygon)
        );
        const centroid =
          allGeo.length > 0 ? getGeoPolygonCentroid(allGeo) : DEFAULT_FARM_CENTER;
        targetLat = centroid.lat;
        targetLng = centroid.lng;
      }

      const latRounded = Math.round(targetLat * 1000) / 1000;
      const lngRounded = Math.round(targetLng * 1000) / 1000;
      const cacheKey = `${latRounded},${lngRounded}`;
      const cached = weatherCache.get(cacheKey);
      if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
        res.json(cached.data);
        return;
      }

      const url = new URL('https://api.open-meteo.com/v1/forecast');
      url.searchParams.set('latitude', String(latRounded));
      url.searchParams.set('longitude', String(lngRounded));
      url.searchParams.set(
        'current',
        'temperature_2m,relative_humidity_2m,dew_point_2m,apparent_temperature,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m'
      );
      url.searchParams.set(
        'hourly',
        'temperature_2m,relative_humidity_2m,dew_point_2m,precipitation_probability,precipitation,wind_speed_10m,wind_gusts_10m,weather_code'
      );
      url.searchParams.set(
        'daily',
        'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max'
      );
      url.searchParams.set('timezone', 'auto');
      url.searchParams.set('forecast_days', '5');

      const upstream = await fetch(url.toString());
      if (!upstream.ok) {
        res
          .status(502)
          .json({ error: 'Serviço meteorológico temporariamente indisponível.' });
        return;
      }

      const raw = (await upstream.json()) as {
        timezone?: string;
        current?: {
          time: string;
          temperature_2m: number;
          relative_humidity_2m: number;
          dew_point_2m: number;
          apparent_temperature: number;
          precipitation: number;
          weather_code: number;
          cloud_cover: number;
          wind_speed_10m: number;
          wind_direction_10m: number;
          wind_gusts_10m: number;
        };
        hourly?: {
          time: string[];
          temperature_2m: number[];
          relative_humidity_2m: number[];
          dew_point_2m: number[];
          precipitation_probability: number[];
          precipitation: number[];
          wind_speed_10m: number[];
          wind_gusts_10m: number[];
          weather_code: number[];
        };
        daily?: {
          time: string[];
          weather_code: number[];
          temperature_2m_max: number[];
          temperature_2m_min: number[];
          precipitation_sum: number[];
          precipitation_probability_max: number[];
          wind_speed_10m_max: number[];
        };
      };

      const cur = raw.current;
      if (!cur || !raw.hourly || !raw.daily) {
        res.status(502).json({ error: 'Dados meteorológicos incompletos.' });
        return;
      }

      const curCond = describeWmoCode(cur.weather_code);
      const curDeltaT = Math.max(
        0,
        Math.round((cur.temperature_2m - cur.dew_point_2m) * 10) / 10
      );

      // Select upcoming hourly windows (next 18h in 3h steps -> 6 slots)
      const currentHourKey = cur.time.slice(0, 13);
      let startIdx = raw.hourly.time.findIndex((t) => t.slice(0, 13) >= currentHourKey);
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
      const dailySlots: DailyWeatherSlot[] = raw.daily.time.map((dateStr, idx) => {
        const cond = describeWmoCode(raw.daily!.weather_code[idx] ?? 0);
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
          tempMinC: Math.round((raw.daily!.temperature_2m_min[idx] ?? 0) * 10) / 10,
          tempMaxC: Math.round((raw.daily!.temperature_2m_max[idx] ?? 0) * 10) / 10,
          rainProbPct: Math.round(raw.daily!.precipitation_probability_max[idx] ?? 0),
          precipitationMm: Math.round((raw.daily!.precipitation_sum[idx] ?? 0) * 10) / 10,
          windMaxKmh: Math.round(raw.daily!.wind_speed_10m_max[idx] ?? 0),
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

      weatherCache.set(cacheKey, {
        expiresAt: Date.now() + 10 * 60 * 1000,
        data: payload,
      });

      res.json(payload);
    } catch (err) {
      console.error('Weather API error:', err);
      res
        .status(500)
        .json({ error: 'Erro ao consultar previsão do tempo para a fazenda.' });
    }
  });

  app.get('/api/state', (_req, res) => {
    res.json(state);
  });

  app.get('/api/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    res.write(`event: state_update\ndata: ${JSON.stringify(state)}\n\n`);
    sseClients.add(res);

    const keepAlive = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  // Create new FieldPlot
  app.post('/api/plots', (req, res) => {
    const body = req.body as Partial<FieldPlot>;
    const hasGeo = Array.isArray(body.geoPolygon) && body.geoPolygon.length >= 3;
    const hasSvg = Array.isArray(body.polygon) && body.polygon.length >= 3;

    if (!body.name || (!hasGeo && !hasSvg)) {
      res.status(400).json({ error: 'Dados do talhão inválidos.' });
      return;
    }

    const geoPolygon = hasGeo
      ? body.geoPolygon!
      : svgPointsToGeo(body.polygon!);
    const polygon = hasSvg
      ? body.polygon!
      : geoPointsToSvg(geoPolygon);
    const computedArea = hasGeo
      ? calculateGeoPolygonAreaHa(geoPolygon)
      : calculatePolygonAreaHa(polygon);
    const areaHa = Math.max(0.1, Number(body.areaHa || computedArea || 1));

    const nextIdx = state.plots.length + 1;
    const newPlot: FieldPlot = {
      id: `plot-${Date.now()}`,
      code: body.code || `T-${String(nextIdx).padStart(2, '0')}`,
      name: body.name.trim(),
      crop: body.crop || 'Soja',
      variety: body.variety?.trim() || 'Cultivar Padrão',
      areaHa,
      polygon,
      geoPolygon,
      soilPh: Number(body.soilPh ?? 6.0),
      moisturePct: Number(body.moisturePct ?? 18.0),
      targetYieldScHa: Number(body.targetYieldScHa ?? 70),
      status: body.status || 'Preparo',
      zones: body.zones || [],
      notes: body.notes,
    };
    state.plots.push(newPlot);
    persistAndBroadcast();
    res.status(201).json(newPlot);
  });

  // Update existing plot (geoPolygon, zones, crop, status, etc.)
  app.patch('/api/plots/:id', (req, res) => {
    const plot = state.plots.find((p) => p.id === req.params.id);
    if (!plot) {
      res.status(404).json({ error: 'Talhão não encontrado.' });
      return;
    }
    const body = req.body as Partial<FieldPlot>;
    Object.assign(plot, body);

    if (Array.isArray(body.geoPolygon) && body.geoPolygon.length >= 3) {
      plot.geoPolygon = body.geoPolygon;
      plot.polygon = geoPointsToSvg(body.geoPolygon);
      if (body.areaHa === undefined) {
        plot.areaHa = Math.max(0.1, calculateGeoPolygonAreaHa(body.geoPolygon));
      }
      if (plot.zones.length > 0 && body.zones === undefined) {
        plot.zones = generateVariableRateZones(
          plot.id,
          plot.polygon,
          plot.areaHa,
          plot.geoPolygon
        );
      }
    }

    persistAndBroadcast();
    res.json(plot);
  });

  // Delete plot
  app.delete('/api/plots/:id', (req, res) => {
    const idx = state.plots.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Talhão não encontrado.' });
      return;
    }
    state.plots.splice(idx, 1);
    persistAndBroadcast();
    res.json({ deleted: true });
  });

  // Create inventory item
  app.post('/api/inventory', (req, res) => {
    const body = req.body as Partial<InventoryItem>;
    if (!body.name || !body.category || !body.unit) {
      res.status(400).json({ error: 'Campos obrigatórios ausentes para o insumo.' });
      return;
    }
    const initialStock = Math.max(0, Number(body.stock ?? 0));
    const item: InventoryItem = {
      id: `inv-${Date.now()}`,
      name: body.name.trim(),
      activeIngredient: body.activeIngredient?.trim() || '-',
      category: body.category,
      unit: body.unit,
      batch: body.batch?.trim() || `LT-${Math.floor(1000 + Math.random() * 9000)}`,
      stock: initialStock,
      minStock: Math.max(0, Number(body.minStock ?? 50)),
      unitCost: Math.max(0, Number(body.unitCost ?? 0)),
      warehouse: body.warehouse?.trim() || 'Almoxarifado Central',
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

    persistAndBroadcast();
    res.status(201).json(item);
  });

  // Batch update custom minStock thresholds & alert toggles
  app.patch('/api/inventory/thresholds', (req, res) => {
    const { thresholds } = req.body as {
      thresholds: Array<{ id: string; minStock: number; alertEnabled: boolean }>;
    };
    if (!Array.isArray(thresholds)) {
      res.status(400).json({ error: 'Lista de limites inválida.' });
      return;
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

    persistAndBroadcast();
    res.json({ updated: thresholds.length, inventory: state.inventory });
  });

  // Update inventory item (unitCost, minStock, batch, warehouse, alertEnabled, etc.)
  app.patch('/api/inventory/:id', (req, res) => {
    const item = state.inventory.find((i) => i.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Insumo não encontrado.' });
      return;
    }

    const body = req.body as Partial<InventoryItem>;
    if (body.unitCost !== undefined) {
      const cost = Number(body.unitCost);
      if (!Number.isFinite(cost) || cost < 0) {
        res.status(400).json({ error: 'Valor unitário inválido.' });
        return;
      }
      item.unitCost = Math.round(cost * 100) / 100;
    }
    if (body.minStock !== undefined) {
      const min = Number(body.minStock);
      if (Number.isFinite(min) && min >= 0) {
        item.minStock = min;
      }
    }
    if (body.alertEnabled !== undefined) {
      item.alertEnabled = Boolean(body.alertEnabled);
    }
    if (body.name?.trim()) item.name = body.name.trim();
    if (body.activeIngredient !== undefined) item.activeIngredient = body.activeIngredient.trim() || '-';
    if (body.batch?.trim()) item.batch = body.batch.trim();
    if (body.warehouse?.trim()) item.warehouse = body.warehouse.trim();
    item.updatedAt = new Date().toISOString();

    persistAndBroadcast();
    res.json(item);
  });

  // Dismiss single stock alert notification
  app.patch('/api/notifications/:id/read', (req, res) => {
    const notif = state.notifications.find((n) => n.id === req.params.id);
    if (!notif) {
      res.status(404).json({ error: 'Notificação não encontrada.' });
      return;
    }
    notif.read = true;
    persistAndBroadcast(true);
    res.json(notif);
  });

  // Dismiss all unread notifications
  app.post('/api/notifications/read-all', (_req, res) => {
    for (const notif of state.notifications) {
      notif.read = true;
    }
    persistAndBroadcast(true);
    res.json({ ok: true });
  });

  // Stock movement (Entrada / Saída / Abastecimento)
  app.post('/api/movements', (req, res) => {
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
    } = req.body as {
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
      res.status(400).json({ error: 'Quantidade e insumo inválidos.' });
      return;
    }

    const item = state.inventory.find((i) => i.id === itemId);
    if (!item) {
      res.status(404).json({ error: 'Insumo não encontrado.' });
      return;
    }

    if (type !== 'Entrada' && item.stock < qty) {
      res.status(400).json({
        error: `Estoque insuficiente de ${item.name}. Disponível: ${item.stock} ${item.unit}.`,
      });
      return;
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
    persistAndBroadcast();
    res.status(201).json(movement);
  });

  // Execute or schedule field application directly from map / operations
  app.post('/api/applications', (req, res) => {
    const body = req.body as Partial<ApplicationOrder> & { estimatedHours?: number };
    const plot = state.plots.find((p) => p.id === body.plotId);
    const item = state.inventory.find((i) => i.id === body.itemId);
    const machine = body.machineId
      ? state.machines.find((m) => m.id === body.machineId)
      : undefined;

    if (!plot || !item) {
      res.status(400).json({ error: 'Talhão ou insumo inválido.' });
      return;
    }

    const totalQty = Math.round(Number(body.totalQuantity ?? 0) * 100) / 100;
    const dosePerHa = Math.round(Number(body.dosePerHa ?? 0) * 100) / 100;
    const areaAppliedHa = Number(body.areaAppliedHa ?? plot.areaHa);
    const status = body.status === 'Programada' ? 'Programada' : 'Concluída';

    if (totalQty <= 0 || dosePerHa <= 0) {
      res.status(400).json({ error: 'Informe uma dosagem válida maior que zero.' });
      return;
    }

    if (status === 'Concluída' && item.stock < totalQty) {
      res.status(400).json({
        error: `Estoque insuficiente de ${item.name} (${item.stock} ${item.unit} disponíveis para ${totalQty} ${item.unit} necessários).`,
      });
      return;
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
        operator: body.operator?.trim() || machine?.operator || 'Operador de Campo',
        notes:
          body.notes?.trim() ||
          `Aplicação em ${plot.code} (${areaAppliedHa} ha)${body.useVariableRate ? ' com Taxa Variável' : ''}`,
        totalCost: Math.round(totalQty * item.unitCost * 100) / 100,
      });

      if (machine) {
        machine.assignedPlotId = plot.id;
        machine.assignedPlotName = plot.name;
        machine.status = 'Em Operação';
        const addedHours = Number(body.estimatedHours ?? 0);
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
      operator: body.operator?.trim() || machine?.operator || 'Operador de Campo',
      status,
      useVariableRate: Boolean(body.useVariableRate),
      zoneBreakdown: body.zoneBreakdown,
      notes: body.notes?.trim(),
    };

    state.applications.unshift(order);
    persistAndBroadcast();
    res.status(201).json(order);
  });

  // Register machine
  app.post('/api/machines', (req, res) => {
    const body = req.body as Partial<Machine>;
    if (!body.name || !body.type) {
      res.status(400).json({ error: 'Nome e tipo da máquina são obrigatórios.' });
      return;
    }
    const nextIdx = state.machines.length + 1;
    const machine: Machine = {
      id: `mac-${Date.now()}`,
      name: body.name.trim(),
      brandModel: body.brandModel?.trim() || body.name.trim(),
      type: body.type,
      code: body.code?.trim() || `MQ-${String(nextIdx).padStart(2, '0')}`,
      status: body.status || 'Disponível',
      hourMeter: Number(body.hourMeter ?? 0),
      nextServiceHours: Number(body.nextServiceHours ?? 500),
      fuelRateLh: Number(body.fuelRateLh ?? 25),
      operator: body.operator?.trim() || 'Operador Padrão',
    };
    state.machines.push(machine);
    persistAndBroadcast();
    res.status(201).json(machine);
  });

  // Log machine hours + optional diesel deduction
  app.post('/api/machines/:id/log', (req, res) => {
    const machine = state.machines.find((m) => m.id === req.params.id);
    if (!machine) {
      res.status(404).json({ error: 'Máquina não encontrada.' });
      return;
    }
    const { hoursWorked, fuelLiters, plotId, operator, status } = req.body as {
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
          res.status(400).json({
            error: `Diesel insuficiente no tanque (${diesel.stock} L disponíveis).`,
          });
          return;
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
    if (operator?.trim()) {
      machine.operator = operator.trim();
    }
    if (status) {
      machine.status = status;
    }

    persistAndBroadcast();
    res.json(machine);
  });

  app.patch('/api/machines/:id/status', (req, res) => {
    const machine = state.machines.find((m) => m.id === req.params.id);
    if (!machine) {
      res.status(404).json({ error: 'Máquina não encontrada.' });
      return;
    }
    const { status } = req.body as { status: MachineStatus };
    if (status) {
      machine.status = status;
    }
    persistAndBroadcast();
    res.json(machine);
  });

  app.post('/api/machines/:id/service', (req, res) => {
    const machine = state.machines.find((m) => m.id === req.params.id);
    if (!machine) {
      res.status(404).json({ error: 'Máquina não encontrada.' });
      return;
    }
    const { intervalHours, releaseToAvailable } = req.body as {
      intervalHours?: number;
      releaseToAvailable?: boolean;
    };
    const interval = Math.max(50, Number(intervalHours ?? 250));
    machine.nextServiceHours = Math.round((machine.hourMeter + interval) * 10) / 10;
    if (releaseToAvailable !== false && machine.status === 'Manutenção') {
      machine.status = 'Disponível';
    }
    persistAndBroadcast();
    res.json(machine);
  });

  // Register harvest productivity
  app.post('/api/harvests', (req, res) => {
    const body = req.body as Partial<HarvestRecord> & { markPlotHarvested?: boolean };
    const plot = state.plots.find((p) => p.id === body.plotId);
    if (!plot) {
      res.status(400).json({ error: 'Talhão não encontrado.' });
      return;
    }

    const harvestedHa = Math.max(0.1, Number(body.harvestedHa ?? plot.areaHa));
    const totalBags = Math.max(1, Number(body.totalBags ?? 0));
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
      moisturePct: Number(body.moisturePct ?? 14.0),
      silo: body.silo?.trim() || 'Silo Graneleiro 01',
      notes: body.notes?.trim(),
    };

    if (body.markPlotHarvested) {
      plot.status = 'Colhido';
    }

    state.harvests.unshift(record);
    persistAndBroadcast();
    res.status(201).json(record);
  });

  // --- Suppliers CRUD ---
  app.post('/api/suppliers', (req, res) => {
    const body = req.body as Partial<Supplier>;
    if (!body.name?.trim()) {
      res.status(400).json({ error: 'Razão social / nome do fornecedor é obrigatório.' });
      return;
    }
    const supplier: Supplier = {
      id: `sup-${Date.now()}`,
      name: body.name.trim(),
      cnpj: body.cnpj?.trim() || '-',
      contactName: body.contactName?.trim() || 'Departamento Comercial',
      whatsapp: (body.whatsapp || '').replace(/\D/g, ''),
      email: body.email?.trim() || '',
      category: body.category || 'Geral',
      paymentTerms: body.paymentTerms?.trim() || '28 dias',
      city: body.city?.trim() || 'Região',
    };
    state.suppliers.unshift(supplier);
    persistAndBroadcast(true);
    res.status(201).json(supplier);
  });

  app.patch('/api/suppliers/:id', (req, res) => {
    const supplier = state.suppliers.find((s) => s.id === req.params.id);
    if (!supplier) {
      res.status(404).json({ error: 'Fornecedor não encontrado.' });
      return;
    }
    const body = req.body as Partial<Supplier>;
    if (body.name?.trim()) supplier.name = body.name.trim();
    if (body.cnpj !== undefined) supplier.cnpj = body.cnpj.trim() || '-';
    if (body.contactName !== undefined) supplier.contactName = body.contactName.trim() || '-';
    if (body.whatsapp !== undefined) supplier.whatsapp = body.whatsapp.replace(/\D/g, '');
    if (body.email !== undefined) supplier.email = body.email.trim();
    if (body.category !== undefined) supplier.category = body.category;
    if (body.paymentTerms !== undefined) supplier.paymentTerms = body.paymentTerms.trim() || '-';
    if (body.city !== undefined) supplier.city = body.city.trim() || '-';

    persistAndBroadcast(true);
    res.json(supplier);
  });

  app.delete('/api/suppliers/:id', (req, res) => {
    const idx = state.suppliers.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Fornecedor não encontrado.' });
      return;
    }
    state.suppliers.splice(idx, 1);
    persistAndBroadcast(true);
    res.json({ deleted: true });
  });

  // --- Purchase Orders & Replenishment Workflow ---
  app.post('/api/purchase-orders', (req, res) => {
    const body = req.body as Partial<PurchaseOrder>;
    const item = state.inventory.find((i) => i.id === body.itemId);
    const supplier = state.suppliers.find((s) => s.id === body.supplierId);

    if (!item || !supplier) {
      res.status(400).json({ error: 'Selecione um insumo e um fornecedor válidos.' });
      return;
    }

    const quantity = Math.max(0.1, Number(body.quantity ?? 0));
    const unitCost = Math.max(0, Number(body.unitCost ?? item.unitCost));
    const totalCost = Math.round(quantity * unitCost * 100) / 100;
    const nowIso = new Date().toISOString();
    const year = new Date().getFullYear();
    const seq = state.purchaseOrders.length + 1;
    const status: PurchaseOrderStatus = body.status || 'Orçamento';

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
      paymentTerms: body.paymentTerms?.trim() || supplier.paymentTerms || '28 dias',
      quoteNotes: body.quoteNotes?.trim(),
      buyerName: body.buyerName?.trim() || 'Roberto Mendes · Compras',
      buyerContact: body.buyerContact?.trim() || '',
      sentToBuyerAt: status === 'Aguardando Responsável' || status === 'Ordem Emitida' ? nowIso : undefined,
      issuedAt: status === 'Ordem Emitida' ? nowIso : undefined,
      deliveryLocation: body.deliveryLocation?.trim() || item.warehouse || 'Almoxarifado Central',
      status,
    };

    state.purchaseOrders.unshift(order);
    persistAndBroadcast(true);
    res.status(201).json(order);
  });

  app.patch('/api/purchase-orders/:id', (req, res) => {
    const order = state.purchaseOrders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Ordem de compra não encontrada.' });
      return;
    }
    const body = req.body as Partial<PurchaseOrder>;
    const nowIso = new Date().toISOString();

    if (body.supplierId && body.supplierId !== order.supplierId) {
      const sup = state.suppliers.find((s) => s.id === body.supplierId);
      if (sup) {
        order.supplierId = sup.id;
        order.supplierName = sup.name;
        order.supplierCnpj = sup.cnpj;
        order.supplierWhatsapp = sup.whatsapp;
        order.supplierEmail = sup.email;
      }
    }

    if (body.quantity !== undefined && Number(body.quantity) > 0) {
      order.quantity = Math.round(Number(body.quantity) * 100) / 100;
    }
    if (body.unitCost !== undefined && Number(body.unitCost) >= 0) {
      order.unitCost = Math.round(Number(body.unitCost) * 100) / 100;
    }
    order.totalCost = Math.round(order.quantity * order.unitCost * 100) / 100;

    if (body.paymentTerms !== undefined) order.paymentTerms = body.paymentTerms.trim();
    if (body.quoteNotes !== undefined) order.quoteNotes = body.quoteNotes.trim();
    if (body.buyerName !== undefined) order.buyerName = body.buyerName.trim();
    if (body.buyerContact !== undefined) order.buyerContact = body.buyerContact.trim();
    if (body.deliveryLocation !== undefined) order.deliveryLocation = body.deliveryLocation.trim();

    if (body.status) {
      order.status = body.status;
      if (body.status === 'Aguardando Responsável' && !order.sentToBuyerAt) {
        order.sentToBuyerAt = nowIso;
      }
      if (body.status === 'Ordem Emitida' && !order.issuedAt) {
        order.issuedAt = nowIso;
      }
    }
    order.updatedAt = nowIso;

    persistAndBroadcast(true);
    res.json(order);
  });

  app.post('/api/purchase-orders/:id/receive', (req, res) => {
    const order = state.purchaseOrders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Ordem de compra não encontrada.' });
      return;
    }
    if (order.status === 'Recebida') {
      res.status(400).json({ error: 'Esta ordem de compra já foi recebida no estoque.' });
      return;
    }

    const item = state.inventory.find((i) => i.id === order.itemId);
    if (!item) {
      res.status(404).json({ error: 'Insumo vinculado à ordem não encontrado.' });
      return;
    }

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

    persistAndBroadcast();
    res.json({ order, item });
  });

  app.get('/google1b0ca4907f427b17.html', (_req, res) => {
    const verificationFile = path.resolve(
      process.cwd(),
      'public',
      'google1b0ca4907f427b17.html'
    );
    if (fs.existsSync(verificationFile)) {
      res.type('text/html; charset=utf-8').sendFile(verificationFile);
      return;
    }
    res.status(404).end();
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distPath, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      if (req.path.startsWith('/assets/')) {
        res.status(404).end();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`OperaçãoSafra server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
