export type CropType = 'Soja' | 'Milho' | 'Algodão' | 'Trigo' | 'Café' | 'Pastagem';

export type PlotStatus = 'Em Cultivo' | 'Preparo' | 'Aplicação Pendente' | 'Colhido';

export interface Point2D {
  x: number;
  y: number;
}

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface PlotZone {
  id: string;
  name: string;
  rateMultiplier: number; // e.g. 0.8, 1.0, 1.25
  label: 'Dose Reduzida' | 'Taxa Padrão' | 'Reforço';
  polygon: Point2D[];
  geoPolygon?: GeoPoint[];
  areaHa: number;
  color: string;
}

export interface FieldPlot {
  id: string;
  code: string;
  name: string;
  crop: CropType;
  variety: string;
  areaHa: number;
  polygon: Point2D[];
  geoPolygon?: GeoPoint[];
  soilPh: number;
  moisturePct: number;
  targetYieldScHa: number;
  status: PlotStatus;
  zones: PlotZone[];
  lastApplication?: string;
  notes?: string;
}

export type InputCategory = 'Sementes' | 'Fertilizantes' | 'Defensivos' | 'Combustível';

export type InputUnit = 'L' | 'kg' | 'sc' | 'un';

export interface InventoryItem {
  id: string;
  name: string;
  activeIngredient: string;
  category: InputCategory;
  unit: InputUnit;
  batch: string;
  stock: number;
  minStock: number;
  alertEnabled?: boolean;
  unitCost: number;
  warehouse: string;
  updatedAt: string;
}

export interface StockNotification {
  id: string;
  itemId: string;
  itemName: string;
  unit: InputUnit;
  currentStock: number;
  minStock: number;
  severity: 'critical' | 'warning';
  createdAt: string;
  read: boolean;
  message: string;
}

export type MovementType = 'Entrada' | 'Saída' | 'Aplicação' | 'Abastecimento';

export interface StockMovement {
  id: string;
  timestamp: string;
  type: MovementType;
  itemId: string;
  itemName: string;
  unit: InputUnit;
  quantity: number;
  plotId?: string;
  plotName?: string;
  machineId?: string;
  machineName?: string;
  operator: string;
  notes: string;
  totalCost: number;
}

export type MachineType = 'Trator' | 'Pulverizador' | 'Colhedora' | 'Plantadeira';

export type MachineStatus = 'Em Operação' | 'Disponível' | 'Manutenção';

export interface Machine {
  id: string;
  name: string;
  brandModel: string;
  type: MachineType;
  code: string;
  status: MachineStatus;
  hourMeter: number;
  nextServiceHours: number;
  fuelRateLh: number;
  assignedPlotId?: string;
  assignedPlotName?: string;
  operator: string;
}

export interface ZoneDoseBreakdown {
  zoneName: string;
  rateMultiplier: number;
  dosePerHa: number;
  areaHa: number;
  quantity: number;
}

export interface ApplicationOrder {
  id: string;
  createdAt: string;
  plotId: string;
  plotName: string;
  areaAppliedHa: number;
  itemId: string;
  itemName: string;
  unit: InputUnit;
  dosePerHa: number;
  totalQuantity: number;
  machineId?: string;
  machineName?: string;
  operator: string;
  status: 'Concluída' | 'Programada';
  useVariableRate: boolean;
  zoneBreakdown?: ZoneDoseBreakdown[];
  notes?: string;
}

export interface HarvestRecord {
  id: string;
  date: string;
  plotId: string;
  plotName: string;
  crop: CropType;
  harvestedHa: number;
  totalBags: number;
  yieldScHa: number;
  moisturePct: number;
  silo: string;
  notes?: string;
}

export type SupplierCategory = InputCategory | 'Geral';

export interface Supplier {
  id: string;
  name: string;
  cnpj: string;
  contactName: string;
  whatsapp: string;
  email: string;
  category: SupplierCategory;
  paymentTerms: string;
  city: string;
}

export type PurchaseOrderStatus =
  | 'Orçamento'
  | 'Aguardando Responsável'
  | 'Ordem Emitida'
  | 'Recebida';

export interface PurchaseOrder {
  id: string;
  orderNumber: string;
  createdAt: string;
  updatedAt: string;
  itemId: string;
  itemName: string;
  unit: InputUnit;
  quantity: number;
  unitCost: number;
  totalCost: number;
  supplierId: string;
  supplierName: string;
  supplierCnpj?: string;
  supplierWhatsapp?: string;
  supplierEmail?: string;
  paymentTerms: string;
  quoteNotes?: string;
  buyerName: string;
  buyerContact?: string;
  sentToBuyerAt?: string;
  issuedAt?: string;
  receivedAt?: string;
  deliveryLocation: string;
  status: PurchaseOrderStatus;
}

export interface FarmState {
  farmName: string;
  season: string;
  plots: FieldPlot[];
  inventory: InventoryItem[];
  movements: StockMovement[];
  machines: Machine[];
  applications: ApplicationOrder[];
  harvests: HarvestRecord[];
  notifications: StockNotification[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  approvedEmails?: string[];
  approvedRoles?: Record<string, ApprovedFarmRole>;
  lastUpdated: string;
}

export type ActiveTab =
  | 'overview'
  | 'map'
  | 'inventory'
  | 'machinery'
  | 'productivity'
  | 'financial'
  | 'access';

export type AccessStatus = 'pending' | 'approved' | 'rejected';

export type UserFarmRole =
  | 'Gestor'
  | 'Engenheiro Agrônomo'
  | 'Operador de Máquinas'
  | 'Almoxarife'
  | 'Consultor';

export type ApprovedFarmRole = 'Pendente' | UserFarmRole;

export interface AccessRequest {
  uid: string;
  email: string;
  fullName: string;
  requestedRole: UserFarmRole;
  approvedRole: ApprovedFarmRole;
  phone: string;
  justification: string;
  status: AccessStatus;
  rejectionReason: string;
  reviewedBy: string;
  reviewedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type WeatherConditionType =
  | 'clear'
  | 'partly_cloudy'
  | 'cloudy'
  | 'fog'
  | 'rain'
  | 'storm';

export type SprayWindowStatus = 'Favorável' | 'Atenção' | 'Inadequada';

export interface HourlyWeatherSlot {
  timeIso: string;
  hourLabel: string;
  temperatureC: number;
  humidityPct: number;
  windSpeedKmh: number;
  windGustKmh: number;
  rainProbPct: number;
  precipitationMm: number;
  deltaTC: number;
  conditionType: WeatherConditionType;
  conditionLabel: string;
  sprayStatus: SprayWindowStatus;
}

export interface DailyWeatherSlot {
  dateIso: string;
  dayLabel: string;
  tempMinC: number;
  tempMaxC: number;
  rainProbPct: number;
  precipitationMm: number;
  windMaxKmh: number;
  conditionType: WeatherConditionType;
  conditionLabel: string;
}

export interface FarmWeatherForecast {
  source: string;
  location: {
    lat: number;
    lng: number;
    timezone: string;
  };
  updatedAt: string;
  current: {
    temperatureC: number;
    apparentTempC: number;
    humidityPct: number;
    dewPointC: number;
    deltaTC: number;
    windSpeedKmh: number;
    windGustKmh: number;
    windDirectionDeg: number;
    windDirectionLabel: string;
    precipitationMm: number;
    cloudCoverPct: number;
    conditionType: WeatherConditionType;
    conditionLabel: string;
  };
  sprayWindow: {
    status: SprayWindowStatus;
    headline: string;
    reasons: string[];
  };
  hourly: HourlyWeatherSlot[];
  daily: DailyWeatherSlot[];
}
