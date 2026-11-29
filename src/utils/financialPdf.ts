import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { CropType, FarmState, FieldPlot, StockMovement } from '../types/agro';
import { formatCurrencyBRL, formatDateTimeBR, formatNumberBR } from './geometry';

export interface PlotFinancialRow {
  plot: FieldPlot;
  realizedInputCost: number;
  estimatedInputCost: number;
  machineryAndLaborCost: number;
  totalOpCost: number;
  estimatedReturn: number;
  margin: number;
  breakEvenScHa: number;
}

export interface MonthlyFinancialRow {
  month: string;
  custoOperacional: number;
  retornoEstimado: number;
  retornoSafraAnterior: number;
  custoInsumos: number;
  custoMaquinario: number;
  margemLiquida: number;
}

export interface FinancialExportPayload {
  state: FarmState;
  cropFilter: 'Todas' | CropType;
  viewMode: 'cumulative' | 'monthly';
  totals: {
    totalCost: number;
    totalInputs: number;
    totalMachinery: number;
    totalReturn: number;
    netMargin: number;
    roiPct: number;
  };
  plotFinancials: PlotFinancialRow[];
  monthlySeries: MonthlyFinancialRow[];
}

export function generateFinancialReportPdf(payload: FinancialExportPayload): string {
  const { state, cropFilter, viewMode, totals, plotFinancials, monthlySeries } = payload;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;

  const now = new Date();
  const emittedAt = new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(now);

  // Filter movements relevant to the selected crop (keeping warehouse Entradas visible)
  const filteredPlotIds = new Set(plotFinancials.map((r) => r.plot.id));
  const relevantMovements: StockMovement[] = [...state.movements]
    .filter((m) => {
      if (cropFilter === 'Todas') return true;
      if (m.plotId) return filteredPlotIds.has(m.plotId);
      return m.type === 'Entrada';
    })
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  const entryMovements = relevantMovements.filter((m) => m.type === 'Entrada');
  const exitMovements = relevantMovements.filter((m) => m.type !== 'Entrada');

  const totalEntriesValue = entryMovements.reduce((sum, m) => sum + m.totalCost, 0);
  const totalExitsValue = exitMovements.reduce((sum, m) => sum + m.totalCost, 0);

  // --- Header Banner ---
  doc.setFillColor(6, 95, 70); // Emerald 800
  doc.rect(0, 0, pageWidth, 28, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('OperacaoSafra - Relatorio Financeiro da Safra', marginX, 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `${state.farmName}  |  ${state.season}  |  Cultura: ${
      cropFilter === 'Todas' ? 'Todas as Culturas' : cropFilter
    }`,
    marginX,
    18.5
  );
  doc.setFontSize(8.5);
  doc.setTextColor(209, 250, 229);
  doc.text(`Emitido em ${emittedAt}`, marginX, 24);

  // --- Section 1: KPI Executive Summary Cards ---
  let cursorY = 35;
  doc.setTextColor(17, 24, 39);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('1. Resumo Executivo de Custos, Retorno e Fluxo de Insumos', marginX, cursorY);
  cursorY += 4;

  const cardGap = 3;
  const cardWidth = (contentWidth - cardGap * 2) / 3;
  const cardHeight = 20;

  const topCards = [
    {
      label: 'Custo Operacional Total (12M)',
      value: formatCurrencyBRL(totals.totalCost, 2),
      sub: `Insumos ${formatCurrencyBRL(totals.totalInputs, 0)} | Frota ${formatCurrencyBRL(
        totals.totalMachinery,
        0
      )}`,
      accent: [185, 28, 28] as [number, number, number],
    },
    {
      label: `Retorno Estimado (${state.season})`,
      value: formatCurrencyBRL(totals.totalReturn, 2),
      sub: `${plotFinancials.length} talhoes | ${formatNumberBR(
        plotFinancials.reduce((s, r) => s + r.plot.areaHa, 0),
        1
      )} ha`,
      accent: [21, 128, 61] as [number, number, number],
    },
    {
      label: 'Margem Operacional e ROI',
      value: formatCurrencyBRL(totals.netMargin, 2),
      sub: `ROI projetado: ${totals.roiPct >= 0 ? '+' : ''}${formatNumberBR(totals.roiPct, 1)}%`,
      accent: totals.netMargin >= 0 ? ([17, 24, 39] as [number, number, number]) : ([185, 28, 28] as [number, number, number]),
    },
  ];

  topCards.forEach((card, i) => {
    const x = marginX + i * (cardWidth + cardGap);
    doc.setFillColor(249, 250, 251);
    doc.setDrawColor(229, 231, 235);
    doc.roundedRect(x, cursorY, cardWidth, cardHeight, 2, 2, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(107, 114, 128);
    doc.text(card.label, x + 3, cursorY + 5.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...card.accent);
    doc.text(card.value, x + 3, cursorY + 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(75, 85, 99);
    doc.text(card.sub, x + 3, cursorY + 17);
  });

  cursorY += cardHeight + 3;

  // Entradas vs Saidas summary row (2 wide cards)
  const halfCardW = (contentWidth - cardGap) / 2;
  const movementCards = [
    {
      label: 'Entradas no Periodo (Compras / Recebimentos)',
      value: formatCurrencyBRL(totalEntriesValue, 2),
      sub: `${entryMovements.length} lancamento(s) de entrada no almoxarifado`,
      accent: [6, 95, 70] as [number, number, number],
    },
    {
      label: 'Saidas no Periodo (Aplicacoes, Saidas e Abastecimentos)',
      value: formatCurrencyBRL(totalExitsValue, 2),
      sub: `${exitMovements.length} lancamento(s) aplicados em campo e frota`,
      accent: [180, 83, 9] as [number, number, number],
    },
  ];

  movementCards.forEach((card, i) => {
    const x = marginX + i * (halfCardW + cardGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(209, 213, 219);
    doc.roundedRect(x, cursorY, halfCardW, 18, 2, 2, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(107, 114, 128);
    doc.text(card.label, x + 3, cursorY + 5.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...card.accent);
    doc.text(card.value, x + 3, cursorY + 11.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(75, 85, 99);
    doc.text(card.sub, x + 3, cursorY + 15.8);
  });

  cursorY += 24;

  // --- Section 2: Financial Breakdown by Plot ---
  doc.setTextColor(17, 24, 39);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('2. Demonstrativo de Custos e Retorno por Talhao', marginX, cursorY);

  autoTable(doc, {
    startY: cursorY + 3,
    margin: { left: marginX, right: marginX },
    head: [
      [
        'Talhao',
        'Cultura / Area',
        'Insumos',
        'Frota / Ops.',
        'Custo Total',
        'Retorno Est.',
        'Margem',
        'Equil.',
      ],
    ],
    body: plotFinancials.map((row) => [
      `${row.plot.code} - ${row.plot.name}`,
      `${row.plot.crop} (${formatNumberBR(row.plot.areaHa, 1)} ha)`,
      formatCurrencyBRL(row.estimatedInputCost, 0),
      formatCurrencyBRL(row.machineryAndLaborCost, 0),
      formatCurrencyBRL(row.totalOpCost, 0),
      formatCurrencyBRL(row.estimatedReturn, 0),
      formatCurrencyBRL(row.margin, 0),
      `${formatNumberBR(row.breakEvenScHa, 1)} sc/ha`,
    ]),
    foot: [
      [
        'TOTAL GERAL',
        `${formatNumberBR(
          plotFinancials.reduce((s, r) => s + r.plot.areaHa, 0),
          1
        )} ha`,
        formatCurrencyBRL(totals.totalInputs, 0),
        formatCurrencyBRL(totals.totalMachinery, 0),
        formatCurrencyBRL(totals.totalCost, 0),
        formatCurrencyBRL(totals.totalReturn, 0),
        formatCurrencyBRL(totals.netMargin, 0),
        '-',
      ],
    ],
    styles: {
      fontSize: 7.5,
      cellPadding: 2.2,
      textColor: [31, 41, 55],
      lineColor: [229, 231, 235],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [6, 95, 70],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.5,
    },
    footStyles: {
      fillColor: [243, 244, 246],
      textColor: [17, 24, 39],
      fontStyle: 'bold',
      fontSize: 7.5,
    },
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
    },
  });

  // --- Section 3: Stock Entries & Exits (Movimentacoes) ---
  const afterPlotTableY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 40;
  let movStartY = afterPlotTableY + 9;
  if (movStartY > pageHeight - 48) {
    doc.addPage();
    movStartY = 18;
  }

  doc.setTextColor(17, 24, 39);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('3. Entradas e Saidas do Periodo (Movimentacoes da Safra)', marginX, movStartY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(75, 85, 99);
  doc.text(
    `Entradas: ${entryMovements.length} (${formatCurrencyBRL(
      totalEntriesValue,
      2
    )})   |   Saidas / Aplicacoes / Abastecimentos: ${exitMovements.length} (${formatCurrencyBRL(
      totalExitsValue,
      2
    )})`,
    marginX,
    movStartY + 4.5
  );

  autoTable(doc, {
    startY: movStartY + 7,
    margin: { left: marginX, right: marginX },
    head: [['Data/Hora', 'Tipo', 'Insumo', 'Quantidade', 'Talhao / Maquina', 'Responsavel', 'Total (R$)']],
    body:
      relevantMovements.length > 0
        ? relevantMovements.map((m) => [
            formatDateTimeBR(m.timestamp),
            m.type,
            m.itemName,
            `${formatNumberBR(m.quantity, 1)} ${m.unit}`,
            m.plotName || m.machineName || 'Almoxarifado',
            m.operator,
            formatCurrencyBRL(m.totalCost, 2),
          ])
        : [['-', '-', 'Nenhuma movimentacao registrada no filtro selecionado', '-', '-', '-', '-']],
    styles: {
      fontSize: 7.2,
      cellPadding: 2,
      textColor: [31, 41, 55],
      lineColor: [229, 231, 235],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [31, 41, 55],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.2,
    },
    alternateRowStyles: {
      fillColor: [249, 250, 251],
    },
    columnStyles: {
      3: { halign: 'right' },
      6: { halign: 'right' },
    },
  });

  // --- Section 4: 12-Month Evolution Table ---
  const afterMovTableY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? movStartY + 40;
  let monthStartY = afterMovTableY + 9;
  if (monthStartY > pageHeight - 55) {
    doc.addPage();
    monthStartY = 18;
  }

  doc.setTextColor(17, 24, 39);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(
    `4. Evolucao dos Ultimos 12 Meses (${
      viewMode === 'cumulative' ? 'Visao Acumulada' : 'Fluxo Mensal'
    })`,
    marginX,
    monthStartY
  );

  autoTable(doc, {
    startY: monthStartY + 3,
    margin: { left: marginX, right: marginX },
    head: [
      [
        'Mes',
        'Custo Insumos',
        'Custo Maquinario',
        'Custo Operacional',
        'Retorno Estimado',
        'Margem Liquida',
      ],
    ],
    body: monthlySeries.map((row) => [
      row.month,
      formatCurrencyBRL(row.custoInsumos, 0),
      formatCurrencyBRL(row.custoMaquinario, 0),
      formatCurrencyBRL(row.custoOperacional, 0),
      formatCurrencyBRL(row.retornoEstimado, 0),
      formatCurrencyBRL(row.margemLiquida, 0),
    ]),
    styles: {
      fontSize: 7.5,
      cellPadding: 2,
      textColor: [31, 41, 55],
      lineColor: [229, 231, 235],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [6, 95, 70],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.5,
    },
    alternateRowStyles: {
      fillColor: [249, 250, 251],
    },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
    },
  });

  // --- Page Footer on all pages ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(107, 114, 128);
    doc.text(
      `OperacaoSafra | ${state.farmName} | ${state.season}`,
      marginX,
      pageHeight - 8
    );
    doc.text(`Pagina ${p} de ${totalPages}`, pageWidth - marginX, pageHeight - 8, {
      align: 'right',
    });
  }

  const safeSeason = state.season.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const fileName = `OperacaoSafra_Relatorio_Financeiro_${safeSeason}.pdf`;
  doc.save(fileName);
  return fileName;
}
