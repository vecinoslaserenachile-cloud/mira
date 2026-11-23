import { jsPDF } from 'jspdf';
import type { DashboardPayload } from '../types/intel.ts';

export function exportExecutivePng(payload: DashboardPayload, activeSheetTitle: string): void {
  // Prefer capturing WebGL canvas if mounted on Lámina 2, plus header metadata overlay
  const webglCanvas = document.querySelector('canvas[data-p4-webgl="true"]') as HTMLCanvasElement | null;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = 1600;
  outCanvas.height = 960;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return;

  // Deep institutional background
  ctx.fillStyle = '#070D1B';
  ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);

  // Subtle grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
  ctx.lineWidth = 1;
  for (let x = 0; x < outCanvas.width; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, outCanvas.height);
    ctx.stroke();
  }
  for (let y = 0; y < outCanvas.height; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(outCanvas.width, y);
    ctx.stroke();
  }

  // Header strip
  ctx.fillStyle = '#0D162B';
  ctx.fillRect(0, 0, outCanvas.width, 96);
  ctx.fillStyle = '#00F0FF';
  ctx.fillRect(0, 94, outCanvas.width, 2);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText('Proyecto 4 · Plataforma de Inteligencia Digital y Monitoreo Continuo', 48, 46);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '16px sans-serif';
  ctx.fillText(
    `${activeSheetTitle}  ·  Corte: ${new Date().toLocaleString('es-419')}  ·  Cuentas: ${payload.global_kpis.total_accounts}  ·  ER% Prom: ${payload.global_kpis.avg_er}%  ·  PPI Medio: ${payload.global_kpis.avg_ppi}`,
    48,
    74
  );

  if (webglCanvas) {
    try {
      ctx.drawImage(webglCanvas, 48, 124, 960, 580);
    } catch {
      // ignore if canvas tainted
    }
  } else {
    // Draw clean KPI cards on left side when not on 3D view
    const kpis = [
      { label: 'Cuentas Monitoreadas', val: String(payload.global_kpis.total_accounts), color: '#00F0FF' },
      { label: 'Publicaciones Analizadas', val: String(payload.global_kpis.total_posts), color: '#38BDF8' },
      { label: 'ER% Promedio Global', val: `${payload.global_kpis.avg_er}%`, color: '#10B981' },
      { label: 'Índice PPI Medio', val: `${payload.global_kpis.avg_ppi} pts`, color: '#F59E0B' },
    ];
    kpis.forEach((k, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = 48 + col * 470;
      const y = 136 + row * 150;
      ctx.fillStyle = '#0D162B';
      ctx.fillRect(x, y, 440, 126);
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.strokeRect(x, y, 440, 126);
      ctx.fillStyle = '#94A3B8';
      ctx.font = '18px sans-serif';
      ctx.fillText(k.label, x + 28, y + 46);
      ctx.fillStyle = k.color;
      ctx.font = 'bold 42px monospace';
      ctx.fillText(k.val, x + 28, y + 98);
    });
  }

  // Right column ranking summary
  const rx = 1040;
  ctx.fillStyle = '#0D162B';
  ctx.fillRect(rx, 124, 512, 780);
  ctx.strokeStyle = 'rgba(255,255,255,0.1)';
  ctx.strokeRect(rx, 124, 512, 780);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('Podio de Rendimiento (PPI y ER%)', rx + 24, 166);

  payload.accounts.slice(0, 10).forEach((acc, i) => {
    const y = 204 + i * 68;
    ctx.fillStyle = i < 3 ? '#131F3A' : '#0A1224';
    ctx.fillRect(rx + 20, y, 472, 56);
    ctx.fillStyle = i === 0 ? '#00F0FF' : i === 1 ? '#10B981' : i === 2 ? '#F59E0B' : '#94A3B8';
    ctx.font = 'bold 18px monospace';
    ctx.fillText(`#${acc.rank}`, rx + 34, y + 34);

    ctx.fillStyle = '#F1F5F9';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(acc.name.slice(0, 26), rx + 82, y + 26);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '13px monospace';
    ctx.fillText(acc.handle, rx + 82, y + 45);

    ctx.fillStyle = '#00F0FF';
    ctx.font = 'bold 14px monospace';
    ctx.fillText(`ER ${acc.latest_er.toFixed(2)}%`, rx + 315, y + 34);

    ctx.fillStyle = '#F59E0B';
    ctx.fillText(`PPI ${acc.latest_ppi.toFixed(1)}`, rx + 412, y + 34);
  });

  const url = outCanvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = url;
  link.download = `proyecto4_reporte_${new Date().toISOString().slice(0, 10)}.png`;
  link.click();
}

export function exportExecutivePdf(payload: DashboardPayload): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFillColor(7, 13, 27);
  doc.rect(0, 0, 210, 36, 'F');
  doc.setTextColor(0, 240, 255);
  doc.setFontSize(15);
  doc.text('Proyecto 4 · Inteligencia Digital y Monitoreo Continuo', 14, 16);
  doc.setTextColor(203, 213, 225);
  doc.setFontSize(9.5);
  doc.text(`Reporte Ejecutivo Institucional · Generado el ${new Date().toLocaleString('es-419')}`, 14, 24);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(12);
  doc.text('1. Indicadores Globales del Ciclo', 14, 48);

  doc.setFontSize(10);
  doc.text(
    `Cuentas monitoreadas: ${payload.global_kpis.total_accounts}   |   Publicaciones analizadas: ${payload.global_kpis.total_posts}`,
    14,
    56
  );
  doc.text(
    `ER% Promedio: ${payload.global_kpis.avg_er}% (${payload.global_kpis.er_change_pts >= 0 ? '+' : ''}${payload.global_kpis.er_change_pts} pts)   |   PPI Medio: ${payload.global_kpis.avg_ppi} pts`,
    14,
    63
  );
  doc.text(`Menciones semánticas indexadas: ${payload.global_kpis.total_mentions_indexed}`, 14, 70);

  doc.setFontSize(12);
  doc.text('2. Ranking Institucional Completo (ER% y PPI)', 14, 84);

  let y = 92;
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('#', 14, y);
  doc.text('Actor / Cuenta', 24, y);
  doc.text('Handle', 92, y);
  doc.text('Seguidores', 128, y);
  doc.text('ER%', 158, y);
  doc.text('PPI', 178, y);
  y += 4;
  doc.line(14, y, 196, y);
  y += 5;

  doc.setTextColor(15, 23, 42);
  for (const acc of payload.accounts) {
    doc.text(String(acc.rank), 14, y);
    doc.text(acc.name.slice(0, 32), 24, y);
    doc.text(acc.handle, 92, y);
    doc.text(acc.followers.toLocaleString('es-419'), 128, y);
    doc.text(`${acc.latest_er.toFixed(2)}%`, 158, y);
    doc.text(`${acc.latest_ppi.toFixed(1)}`, 178, y);
    y += 6.5;
  }

  y += 6;
  doc.setFontSize(12);
  doc.text('3. Eficiencia por Formato de Contenido', 14, y);
  y += 7;
  doc.setFontSize(9);
  for (const fmt of payload.format_efficiency) {
    doc.text(
      `${fmt.format}: ${fmt.total_posts} publicaciones (${fmt.share_percent}%) · ER% Promedio: ${fmt.avg_er}% · PPI: ${fmt.avg_ppi} pts`,
      14,
      y
    );
    y += 6;
  }

  y += 6;
  doc.setFontSize(11);
  doc.text('4. Definición Metodológica (ER% y PPI)', 14, y);
  y += 6;
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('ER% (Engagement Rate): ((Me gusta + Comentarios) / Seguidores totales) x 100.', 14, y);
  y += 5;
  doc.text('PPI (Page Performance Index): Índice compuesto 0-100 de ER%, velocidad semanal y crecimiento relativo.', 14, y);

  doc.save(`proyecto4_informe_ejecutivo_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function buildNarrationText(sheetIndex: number, payload: DashboardPayload): string {
  const leader = payload.accounts[0];
  const topFormat = [...payload.format_efficiency].sort((a, b) => b.avg_er - a.avg_er)[0];
  const topTerm = payload.terms[0];

  const avgErStr = payload.global_kpis.avg_er.toFixed(2).replace('.', ' coma ');
  const avgPpiStr = payload.global_kpis.avg_ppi.toFixed(1).replace('.', ' coma ');
  const leaderPpiStr = (leader?.latest_ppi ?? 0).toFixed(1).replace('.', ' coma ');
  const leaderErStr = (leader?.latest_er ?? 0).toFixed(2).replace('.', ' coma ');
  const leaderDeltaStr = (leader?.er_delta_pts ?? 0).toFixed(2).replace('.', ' coma ');
  const topFmtErStr = (topFormat?.avg_er ?? 0).toFixed(2).replace('.', ' coma ');
  const topFmtPpiStr = (topFormat?.avg_ppi ?? 0).toFixed(1).replace('.', ' coma ');
  const topTermErStr = (topTerm?.avg_er ?? 0).toFixed(2).replace('.', ' coma ');

  switch (sheetIndex) {
    case 1:
      return `Resumen Ejecutivo de Proyecto cuatro. Monitoreamos ${payload.global_kpis.total_accounts} cuentas institucionales y ${payload.global_kpis.total_posts} publicaciones registradas. La tasa de interacción promedio alcanza el ${avgErStr} por ciento, y el índice de rendimiento promedio es de ${avgPpiStr} puntos. En el primer lugar lidera ${leader?.name ?? 'la cuenta principal'} con ${leaderPpiStr} puntos.`;
    case 2:
      return `Podio en Escalera Espiral y Serie Temporal Histórica. En la cima destaca ${leader?.name ?? 'el primer lugar'}, con una tasa de interacción del ${leaderErStr} por ciento y una variación semanal de ${leaderDeltaStr} puntos porcentuales frente al ciclo anterior. Puedes cambiar entre escalera, barras, líneas o torta tridimensional, y tocar cualquier actor inferior para enfocar su peldaño.`;
    case 3:
      return `Eficiencia Algorítmica y Rentabilidad por Formato. El formato con mejor tracción es ${topFormat?.format ?? 'Reel'}, alcanzando un promedio de ${topFmtErStr} por ciento en interacción y ${topFmtPpiStr} puntos de rendimiento.`;
    case 4:
      return `Comparativa Directa entre Actores. Esta vista permite contrastar frente a frente la tasa de interacción, el índice de rendimiento, la evolución semanal de las últimas cuatro semanas y el balance de formatos entre dos cuentas seleccionadas.`;
    case 5:
    default:
      return `Ranking Completo, Glosario Metodológico y Red Semántica. El motor de indexación registra ${payload.global_kpis.total_mentions_indexed} coincidencias activas. El concepto con mayor conversación es ${topTerm?.term ?? 'seguridad'}, con ${topTerm?.mention_count ?? 0} menciones y un promedio de ${topTermErStr} por ciento de interacción.`;
  }
}
